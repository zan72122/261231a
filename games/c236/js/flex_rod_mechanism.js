/**
 * js/flex_rod_mechanism.js
 * 独立機構シミュレーションモジュール：多節弾性棒（12節・13ノード）のたわみ角・復元トルク・接触点速度計算
 *
 * 【機構モデル】
 * - 両手で両端を支えた柔らかい棒（全長 L = 2.80）を、左右各6節（計12節・13ノード）の回転関節リンク機構として表現。
 * - 各節 i は相対たわみ角 theta[i] と角速度 omega[i] を状態変数として持つ。
 * - ドラッグ中は指の牽引力 F_pull が各関節にモーメントを与え、ねじりバネ復元トルク
 *   tau_restore = -k_i * theta[i] - k_nl * theta[i]^3 - c * omega[i] と釣り合う弓なりのしなり形状を形成する。
 * - 解放後は外力が消え、各節の復元トルクによって角加速度 alpha[i] が生じ、順運動学ヤコビアンから
 *   各ノードの三次元位置 nodes[j] と線速度 velocities[j] を毎サブステップ算出する。
 * - ボールとの接触時は、最接近節上の接触点 s における線速度ベクトル v_contact と法線 n_contact から
 *   撃力インパルスを計算してボールの飛距離・方向・放物ロフト角を決定し、反作用トルクを棒の各節へ返す。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FlexRodMechanism = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HALF_JOINTS = 6; // 片側6節 × 左右2腕 = 計12節（13ノード）
  var TOTAL_SEGMENTS = HALF_JOINTS * 2;
  var TOTAL_NODES = TOTAL_SEGMENTS + 1;

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function FlexRodMechanism(options) {
    options = options || {};
    this.totalLength = options.totalLength || 2.80;
    this.segLen = this.totalLength / TOTAL_SEGMENTS;
    this.rodRadius = options.rodRadius || 0.09;
    this.restY = options.restY || 0.30;

    // 両手グリップ基準中心（テーブル手前側）
    this.baseAnchorX = options.baseAnchorX || 0.0;
    this.baseAnchorZ = options.baseAnchorZ || 2.22;
    this.gripCenterX = this.baseAnchorX;
    this.gripCenterZ = this.baseAnchorZ;
    this.gripVelX = 0.0;
    this.gripVelZ = 0.0;

    // 両手の向き角 aimAngle (rad): 0 = 正面(-Z), 負 = 左かご方向, 正 = 右かご方向
    this.aimAngle = 0.0;
    this.targetAimAngle = 0.0;
    this.aimAngularVel = 0.0;

    // 左右各6節のたわみ角 theta と角速度 omega
    // theta > 0: 手前(-f方向)への弓なりしなり, theta < 0: 解放後の前方フォロースルーしなり
    this.thetaL = new Float64Array(HALF_JOINTS);
    this.omegaL = new Float64Array(HALF_JOINTS);
    this.thetaR = new Float64Array(HALF_JOINTS);
    this.omegaR = new Float64Array(HALF_JOINTS);

    // 根元（手元）から中央へ向かう各節のねじり剛性と慣性モーメント（引き量 0..0.96 に対して飽和せず線形〜滑らかにしなる）
    this.stiffnessK = new Float64Array(HALF_JOINTS);
    this.inertiaI = new Float64Array(HALF_JOINTS);
    for (var i = 0; i < HALF_JOINTS; i++) {
      this.stiffnessK[i] = 30.0 - i * 2.5;
      this.inertiaI[i] = 0.145 - i * 0.011;
    }
    this.nonlinearK = 26.0;      // 大たわみ時の緩やかな非線形硬化
    this.dampingFree = 0.52;     // 解放スナップ時の粘性減衰（心地よいバネ残響）
    this.dampingDrag = 2.40;     // ドラッグ中の安定減衰
    this.bridgeCouplingK = 48.0; // 中央節の左右連続性結合剛性

    // ドラッグ入力状態
    this.isDragging = false;
    this.pullDistance = 0.0;     // [0.0 .. 0.96] しなり牽引量
    this.pullLateral = 0.0;      // [-0.55 .. +0.55] 棒上の左右牽引オフセット
    this.maxPullDistance = 0.96;
    this.maxAimAngle = 0.96;     // ±約55度

    // 13ノードのワールド座標 (x, y, z) と線速度 (vx, vy, vz)
    this.nodes = [];
    this.velocities = [];
    for (var n = 0; n < TOTAL_NODES; n++) {
      this.nodes.push({ x: 0, y: this.restY, z: this.baseAnchorZ });
      this.velocities.push({ x: 0, y: 0, z: 0 });
    }

    this.currentApexDeflection = 0.0;
    this.peakSnapSpeed = 0.0;
    this.lastContactReport = null;

    this.updateKinematics();
  }

  FlexRodMechanism.prototype.setDragInput = function (pullDistance, aimAngleRad, lateralOffset, shiftX) {
    this.isDragging = true;
    this.pullDistance = clamp(pullDistance, 0.0, this.maxPullDistance);
    this.targetAimAngle = clamp(aimAngleRad, -this.maxAimAngle, this.maxAimAngle);
    this.pullLateral = clamp(lateralOffset || 0.0, -0.55, 0.55);
    var targetX = clamp(this.baseAnchorX + (shiftX || 0.0), -0.85, 0.85);
    this.gripCenterX += (targetX - this.gripCenterX) * 0.35;
  };

  FlexRodMechanism.prototype.release = function () {
    this.isDragging = false;
    this.peakSnapSpeed = 0.0;
    this.lastContactReport = null;
  };

  FlexRodMechanism.prototype.updateKinematics = function () {
    var psi = this.aimAngle;
    var sinPsi = Math.sin(psi);
    var cosPsi = Math.cos(psi);

    var fx = sinPsi;
    var fz = -cosPsi;
    var rx = cosPsi;
    var rz = sinPsi;

    var seg = this.segLen;

    var localLr = new Float64Array(HALF_JOINTS + 1);
    var localLf = new Float64Array(HALF_JOINTS + 1);
    var velLr = new Float64Array(HALF_JOINTS + 1);
    var velLf = new Float64Array(HALF_JOINTS + 1);

    var cumThetaL = 0.0;
    var cumOmegaL = 0.0;
    for (var i = 0; i < HALF_JOINTS; i++) {
      cumThetaL += this.thetaL[i];
      cumOmegaL += this.omegaL[i];
      var cL = Math.cos(cumThetaL);
      var sL = Math.sin(cumThetaL);
      localLr[i + 1] = localLr[i] + seg * cL;
      localLf[i + 1] = localLf[i] - seg * sL;
      velLr[i + 1] = velLr[i] - seg * sL * cumOmegaL;
      velLf[i + 1] = velLf[i] - seg * cL * cumOmegaL;
    }

    var localRr = new Float64Array(HALF_JOINTS + 1);
    var localRf = new Float64Array(HALF_JOINTS + 1);
    var velRr = new Float64Array(HALF_JOINTS + 1);
    var velRf = new Float64Array(HALF_JOINTS + 1);

    var cumThetaR = 0.0;
    var cumOmegaR = 0.0;
    for (var j = 0; j < HALF_JOINTS; j++) {
      cumThetaR += this.thetaR[j];
      cumOmegaR += this.omegaR[j];
      var cR = Math.cos(cumThetaR);
      var sR = Math.sin(cumThetaR);
      localRr[j + 1] = localRr[j] - seg * cR;
      localRf[j + 1] = localRf[j] - seg * sR;
      velRr[j + 1] = velRr[j] + seg * sR * cumOmegaR;
      velRf[j + 1] = velRf[j] - seg * cR * cumOmegaR;
    }

    var apexGapF = localRf[HALF_JOINTS] - localLf[HALF_JOINTS];
    var apexVelGapF = velRf[HALF_JOINTS] - velLf[HALF_JOINTS];

    var leftHandR = -localLr[HALF_JOINTS];
    var rightHandR = -localRr[HALF_JOINTS];
    var midShiftR = 0.5 * (leftHandR + rightHandR);
    leftHandR -= midShiftR;
    rightHandR -= midShiftR;

    var cx = this.gripCenterX;
    var cz = this.gripCenterZ;
    var cvx = this.gripVelX;
    var cvz = this.gripVelZ;
    var psiVel = this.aimAngularVel;

    for (var k = 0; k <= HALF_JOINTS; k++) {
      var blend = (k / HALF_JOINTS) * 0.5;
      var rk = leftHandR + localLr[k];
      var fk = localLf[k] + apexGapF * blend;
      var vrk = velLr[k];
      var vfk = velLf[k] + apexVelGapF * blend;

      var wx = cx + rk * rx + fk * fx;
      var wz = cz + rk * rz + fk * fz;
      var rotVx = psiVel * (rk * (-sinPsi) + fk * cosPsi);
      var rotVz = psiVel * (rk * cosPsi + fk * sinPsi);

      this.nodes[k].x = wx;
      this.nodes[k].y = this.restY;
      this.nodes[k].z = wz;
      this.velocities[k].x = cvx + vrk * rx + vfk * fx + rotVx;
      this.velocities[k].y = 0.0;
      this.velocities[k].z = cvz + vrk * rz + vfk * fz + rotVz;
    }

    for (var m = 0; m < HALF_JOINTS; m++) {
      var nodeIdx = TOTAL_NODES - 1 - m;
      var blendR = (m / HALF_JOINTS) * 0.5;
      var rm = rightHandR + localRr[m];
      var fm = localRf[m] - apexGapF * blendR;
      var vrm = velRr[m];
      var vfm = velRf[m] - apexVelGapF * blendR;

      var wxR = cx + rm * rx + fm * fx;
      var wzR = cz + rm * rz + fm * fz;
      var rotVxR = psiVel * (rm * (-sinPsi) + fm * cosPsi);
      var rotVzR = psiVel * (rm * cosPsi + fm * sinPsi);

      this.nodes[nodeIdx].x = wxR;
      this.nodes[nodeIdx].y = this.restY;
      this.nodes[nodeIdx].z = wzR;
      this.velocities[nodeIdx].x = cvx + vrm * rx + vfm * fx + rotVxR;
      this.velocities[nodeIdx].y = 0.0;
      this.velocities[nodeIdx].z = cvz + vrm * rz + vfm * fz + rotVzR;
    }

    this.currentApexDeflection = -0.5 * (localLf[HALF_JOINTS] + localRf[HALF_JOINTS]);
    var apexSpeed = Math.hypot(this.velocities[HALF_JOINTS].x, this.velocities[HALF_JOINTS].z);
    if (!this.isDragging && apexSpeed > this.peakSnapSpeed) {
      this.peakSnapSpeed = apexSpeed;
    }
  };

  FlexRodMechanism.prototype.stepPhysics = function (dt, balls) {
    var prevAim = this.aimAngle;
    var aimStiff = this.isDragging ? 46.0 : 14.0;
    this.aimAngle += (this.targetAimAngle - this.aimAngle) * Math.min(1.0, aimStiff * dt);
    this.aimAngularVel = dt > 1e-6 ? (this.aimAngle - prevAim) / dt : 0.0;

    // 解放時の両手の手首フォロースルーで打撃ゾーン(z≈1.78)のボールまでしっかり届く
    var targetGripZ = this.isDragging
      ? this.baseAnchorZ + this.pullDistance * 0.14
      : this.baseAnchorZ - Math.min(0.24, this.peakSnapSpeed * 0.03);
    var prevGripZ = this.gripCenterZ;
    var prevGripX = this.gripCenterX;
    this.gripCenterZ += (targetGripZ - this.gripCenterZ) * Math.min(1.0, 18.0 * dt);
    if (!this.isDragging) {
      this.gripCenterX += (this.baseAnchorX - this.gripCenterX) * Math.min(1.0, 6.0 * dt);
    }
    this.gripVelX = dt > 1e-6 ? (this.gripCenterX - prevGripX) / dt : 0.0;
    this.gripVelZ = dt > 1e-6 ? (this.gripCenterZ - prevGripZ) / dt : 0.0;

    // pullDistance ∈ [0..0.96] に対して飽和せず単調増加する牽引荷重
    var pullForce = this.isDragging ? (this.pullDistance * 8.2) : 0.0;
    var biasL = 1.0 - this.pullLateral * 0.40;
    var biasR = 1.0 + this.pullLateral * 0.40;
    var damp = this.isDragging ? this.dampingDrag : this.dampingFree;

    var sumL = 0.0;
    var sumR = 0.0;
    for (var s = 0; s < HALF_JOINTS; s++) {
      sumL += this.thetaL[s];
      sumR += this.thetaR[s];
    }
    var bridgeTorque = this.bridgeCouplingK * (sumR - sumL) * 0.08;

    var cumAngleL = 0.0;
    var cumAngleR = 0.0;
    for (var i = 0; i < HALF_JOINTS; i++) {
      cumAngleL += this.thetaL[i];
      cumAngleR += this.thetaR[i];

      var leverFactor = (HALF_JOINTS - i) * this.segLen;

      var thL = this.thetaL[i];
      var tauRestoreL = -this.stiffnessK[i] * thL - this.nonlinearK * thL * thL * thL - damp * this.omegaL[i];
      var tauPullL = pullForce * biasL * leverFactor * Math.cos(cumAngleL * 0.65);
      var alphaL = (tauRestoreL + tauPullL + bridgeTorque) / this.inertiaI[i];

      this.omegaL[i] += alphaL * dt;
      this.thetaL[i] = clamp(this.thetaL[i] + this.omegaL[i] * dt, -0.45, 0.45);

      var thR = this.thetaR[i];
      var tauRestoreR = -this.stiffnessK[i] * thR - this.nonlinearK * thR * thR * thR - damp * this.omegaR[i];
      var tauPullR = pullForce * biasR * leverFactor * Math.cos(cumAngleR * 0.65);
      var alphaR = (tauRestoreR + tauPullR - bridgeTorque) / this.inertiaI[i];

      this.omegaR[i] += alphaR * dt;
      this.thetaR[i] = clamp(this.thetaR[i] + this.omegaR[i] * dt, -0.45, 0.45);
    }

    this.updateKinematics();

    var contacts = [];
    if (!balls || balls.length === 0) {
      return contacts;
    }

    var aimFx = Math.sin(this.aimAngle);
    var aimFz = -Math.cos(this.aimAngle);

    for (var b = 0; b < balls.length; b++) {
      var ball = balls[b];
      if (!ball.canBeStruck || ball.hitCooldown > 0) continue;
      if (ball.y - ball.radius > this.restY + this.rodRadius * 1.75) continue;

      var bestDistSq = Infinity;
      var bestSeg = -1;
      var bestT = 0.0;
      var bestPx = 0.0;
      var bestPz = 0.0;

      for (var segIdx = 0; segIdx < TOTAL_SEGMENTS; segIdx++) {
        var n0 = this.nodes[segIdx];
        var n1 = this.nodes[segIdx + 1];
        var abx = n1.x - n0.x;
        var abz = n1.z - n0.z;
        var abLenSq = abx * abx + abz * abz;
        var t = abLenSq > 1e-8 ? ((ball.x - n0.x) * abx + (ball.z - n0.z) * abz) / abLenSq : 0.0;
        t = clamp(t, 0.0, 1.0);
        var px = n0.x + abx * t;
        var pz = n0.z + abz * t;
        var dx = ball.x - px;
        var dz = ball.z - pz;
        var dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSeg = segIdx;
          bestT = t;
          bestPx = px;
          bestPz = pz;
        }
      }

      var minSep = ball.radius + this.rodRadius;
      if (bestSeg >= 0 && bestDistSq <= minSep * minSep) {
        var dist = Math.sqrt(bestDistSq);
        var v0 = this.velocities[bestSeg];
        var v1 = this.velocities[bestSeg + 1];
        // 接触点における棒の瞬間線速度ベクトル v_contact
        var vcx = v0.x + (v1.x - v0.x) * bestT;
        var vcz = v0.z + (v1.z - v0.z) * bestT;
        var contactSpeed = Math.hypot(vcx, vcz);

        var nx, nz;
        if (dist > 1e-5) {
          nx = (ball.x - bestPx) / dist;
          nz = (ball.z - bestPz) / dist;
        } else {
          nx = aimFx;
          nz = aimFz;
        }

        var overlap = minSep - dist;
        ball.x += nx * (overlap + 0.004);
        ball.z += nz * (overlap + 0.004);

        var relVx = vcx - ball.vx;
        var relVz = vcz - ball.vz;
        var relAlongNormal = relVx * nx + relVz * nz;

        if (!this.isDragging && (relAlongNormal > 0.12 || contactSpeed > 0.45)) {
          var vDirX = contactSpeed > 0.20 ? vcx / contactSpeed : aimFx;
          var vDirZ = contactSpeed > 0.20 ? vcz / contactSpeed : aimFz;

          // 接触点速度ベクトル(75%)と棒の狙い法線(25%)の合成で方向を決定
          var dirX = vDirX * 0.75 + aimFx * 0.21 + nx * 0.04;
          var dirZ = vDirZ * 0.75 + aimFz * 0.21 + nz * 0.04;
          var dirLen = Math.hypot(dirX, dirZ) || 1.0;
          dirX /= dirLen;
          dirZ /= dirLen;

          // 接触点速度の大きさから飛距離（初速）とロフト角を直接決定
          var restitutionTransfer = 0.70;
          var launchPlanarSpeed = clamp(contactSpeed * restitutionTransfer, 0.25, 13.5);

          ball.vx = dirX * launchPlanarSpeed;
          ball.vz = dirZ * launchPlanarSpeed;
          ball.vy = launchPlanarSpeed > 2.2 ? Math.min(4.2, 0.45 + launchPlanarSpeed * 0.32) : 0.0;
          ball.hitCooldown = 0.18;
          ball.wasStruck = true;
          ball.lastLaunchSpeed = launchPlanarSpeed;
          ball.lastContactSpeed = contactSpeed;

          var recoilFactor = clamp(0.26 / (1.0 + Math.abs(bestSeg - HALF_JOINTS) * 0.2), 0.10, 0.26);
          for (var r = 0; r < HALF_JOINTS; r++) {
            this.omegaL[r] *= (1.0 - recoilFactor);
            this.omegaR[r] *= (1.0 - recoilFactor);
          }

          var report = {
            ballId: ball.id,
            segmentIndex: bestSeg,
            segmentT: bestT,
            contactX: bestPx,
            contactZ: bestPz,
            contactSpeed: contactSpeed,
            launchSpeed: launchPlanarSpeed,
            dirX: dirX,
            dirZ: dirZ
          };
          this.lastContactReport = report;
          contacts.push(report);
        } else if (relAlongNormal > 0 && !this.isDragging) {
          ball.vx += nx * relAlongNormal * 1.1;
          ball.vz += nz * relAlongNormal * 1.1;
        }
      }
    }

    return contacts;
  };

  FlexRodMechanism.prototype.update = function (frameDt, balls) {
    var clampedDt = Math.min(frameDt, 0.05);
    var substeps = 8;
    var subDt = clampedDt / substeps;
    var allContacts = [];
    for (var s = 0; s < substeps; s++) {
      var c = this.stepPhysics(subDt, balls);
      for (var i = 0; i < c.length; i++) {
        allContacts.push(c[i]);
      }
    }
    return allContacts;
  };

  FlexRodMechanism.prototype.getNormalizedBendEnergy = function () {
    return clamp(this.currentApexDeflection / 0.88, 0.0, 1.0);
  };

  return FlexRodMechanism;
});
