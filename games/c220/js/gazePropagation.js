/**
 * gazePropagation.js
 * 独立モジュール：大人の「視線と気づき」計算および近隣大人への注意伝播ルール
 *
 * - 視線方向ベクトル (dirX, dirZ) と注意範囲（視野半角 halfFov・視認距離 range）から直接気づき度を算出
 * - 遮蔽物（植え込み・石柱・ベンチ・荷車・建物壁）の線分／円形オクルージョン判定
 * - ある大人が NOTICE（不審）または CAUGHT（発覚）に達した際、伝播半径内の別の大人へ注意が連鎖し、
 *   伝播を受けた大人が不審地点へ視線を向け、視野角・注意距離を拡大させる2段階以上の状態伝播ルール
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GazePropagation = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var NOTICE_THRESHOLD = 0.35;
  var CAUGHT_THRESHOLD = 1.0;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function lerpAngle(current, target, t) {
    var diff = normalizeAngle(target - current);
    return normalizeAngle(current + diff * clamp(t, 0, 1));
  }

  /**
   * 点P(px, pz) と 線分AB(ax, az)-(bx, bz) の最短距離の二乗を返し、円形遮蔽物との交差を判定
   */
  function isSegmentBlockedByCircle(ax, az, bx, bz, cx, cz, radius) {
    var vx = bx - ax;
    var vz = bz - az;
    var wx = cx - ax;
    var wz = cz - az;
    var lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-6) return false;
    var t = (wx * vx + wz * vz) / lenSq;
    if (t <= 0.05 || t >= 0.96) return false;
    var projX = ax + t * vx;
    var projZ = az + t * vz;
    var dx = cx - projX;
    var dz = cz - projZ;
    return dx * dx + dz * dz <= radius * radius;
  }

  /**
   * 矩形AABB遮蔽物（パン屋建物やエレベーター側壁など）との2D線分交差判定
   */
  function isSegmentBlockedByBox(ax, az, bx, bz, minX, maxX, minZ, maxZ) {
    var dx = bx - ax;
    var dz = bz - az;
    var t0 = 0.04;
    var t1 = 0.96;
    var p = [-dx, dx, -dz, dz];
    var q = [ax - minX, maxX - ax, az - minZ, maxZ - az];
    for (var i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-8) {
        if (q[i] < 0) return false;
      } else {
        var r = q[i] / p[i];
        if (p[i] < 0) {
          if (r > t1) return false;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return false;
          if (r < t1) t1 = r;
        }
      }
    }
    return t0 < t1;
  }

  /**
   * 視線が遮蔽物群やエレベーター扉によって遮られているかを判定
   */
  function isLineOfSightOccluded(adult, target, occluders, envState) {
    var ax = adult.x;
    var az = adult.z;
    var tx = target.x;
    var tz = target.z;

    if (occluders && occluders.length) {
      for (var i = 0; i < occluders.length; i++) {
        var occ = occluders[i];
        if (occ.type === 'box') {
          if (isSegmentBlockedByBox(ax, az, tx, tz, occ.minX, occ.maxX, occ.minZ, occ.maxZ)) {
            return true;
          }
        } else {
          var effR = occ.blockRadius || occ.radius || 0.9;
          if (isSegmentBlockedByCircle(ax, az, tx, tz, occ.x, occ.z, effR)) {
            return true;
          }
        }
      }
    }

    // エレベーター内部にいる主人公に対し、扉がほぼ閉まりきっている場合は視線遮断
    if (envState && envState.playerInElevator && envState.doorCloseProgress >= 0.90) {
      return true;
    }

    return false;
  }

  /**
   * 主人公の現在の振る舞いに応じた「セコさ露見係数（conspicuity）」を返す
   * 物陰潜伏中・行列最後尾での通常待機・エレベーター内のすまし顔待機は 0（不審がられない）
   */
  function getActionConspicuity(playerState) {
    if (!playerState) return 0;
    if (playerState.isHidden) return 0;
    if (playerState.isSafeTailZone && playerState.actionMode === 'IDLE') return 0;
    if (playerState.inElevator && playerState.actionMode === 'INNOCENT_IDLE') return 0;

    switch (playerState.actionMode) {
      case 'CUTTING_QUEUE':
        return 2.25;
      case 'SWAPPING_UMBRELLA':
        return 2.20;
      case 'MASHING_BUTTON':
        return 2.35;
      case 'SNEAKING_MOVE':
        return 1.25;
      case 'EXPOSED_STAND':
        return 0.72;
      default:
        return 0;
    }
  }

  /**
   * 単一の大人の視線コーン内に主人公が入っているか、および瞬間露見強度を計算
   */
  function evaluateAdultDirectGaze(adult, playerState, occluders, envState) {
    var conspicuity = getActionConspicuity(playerState);
    if (conspicuity <= 0) {
      return { seen: false, intensity: 0, dist: Infinity, angleDiff: Math.PI };
    }

    var dx = playerState.x - adult.x;
    var dz = playerState.z - adult.z;
    var dist = Math.hypot(dx, dz);

    var alertBoost = adult.alertState === 'NOTICE' || adult.alertState === 'PROPAGATED' ? 1.28 : 1.0;
    var effRange = (adult.baseRange || 5.2) * alertBoost * (envState && envState.roundAlertScale ? envState.roundAlertScale : 1.0);
    var effHalfFov = (adult.baseHalfFov || 0.52) * (adult.alertState === 'PROPAGATED' ? 1.22 : 1.0);

    if (dist > effRange || dist < 0.001) {
      return { seen: false, intensity: 0, dist: dist, angleDiff: Math.PI };
    }

    var dirX = Math.cos(adult.gazeAngle);
    var dirZ = Math.sin(adult.gazeAngle);
    var nx = dx / dist;
    var nz = dz / dist;
    var dot = clamp(dirX * nx + dirZ * nz, -1, 1);
    var angleDiff = Math.acos(dot);

    if (angleDiff > effHalfFov) {
      return { seen: false, intensity: 0, dist: dist, angleDiff: angleDiff };
    }

    if (isLineOfSightOccluded(adult, playerState, occluders, envState)) {
      return { seen: false, intensity: 0, dist: dist, angleDiff: angleDiff };
    }

    // 中心視野ほど・近距離ほど素早く気づく
    var distFactor = 1.0 - (dist / effRange) * 0.72;
    var angleFactor = 1.0 - (angleDiff / effHalfFov) * 0.55;
    var intensity = conspicuity * distFactor * angleFactor * (adult.sensitivity || 1.0);

    return {
      seen: true,
      intensity: intensity,
      dist: dist,
      angleDiff: angleDiff
    };
  }

  /**
   * 複数人の大人に対する現時点の最大露見強度を算出（入力判定・条件分岐用）
   */
  function computeInstantExposure(playerState, adults, occluders, envState) {
    var maxIntensity = 0;
    var primaryWitnessId = null;
    var witnessCount = 0;

    for (var i = 0; i < adults.length; i++) {
      var res = evaluateAdultDirectGaze(adults[i], playerState, occluders, envState);
      if (res.seen) {
        witnessCount++;
        if (res.intensity > maxIntensity) {
          maxIntensity = res.intensity;
          primaryWitnessId = adults[i].id;
        }
      }
    }
    return {
      maxIntensity: maxIntensity,
      witnessCount: witnessCount,
      primaryWitnessId: primaryWitnessId
    };
  }

  /**
   * 近隣の大人への注意伝播ルール（2段階以上の状態伝播）
   * 要素A（主人公の露見入力）→ 要素B（目撃した大人iのNOTICE/CAUGHT発火）→ 要素C（伝播半径内の大人jのPROPAGATED/OUTRAGED遷移と視線誘導）
   */
  function propagateAttention(adults, occluders, dt, propagationRadius) {
    var propRadius = propagationRadius || 6.6;
    var events = [];

    for (var i = 0; i < adults.length; i++) {
      var src = adults[i];
      if (src.suspicion < NOTICE_THRESHOLD) continue;

      var isCaughtSource = src.suspicion >= CAUGHT_THRESHOLD;
      var targetPoint = src.focusPoint || { x: src.x + Math.cos(src.gazeAngle) * 2, z: src.z + Math.sin(src.gazeAngle) * 2 };

      for (var j = 0; j < adults.length; j++) {
        if (i === j) continue;
        var dst = adults[j];
        var d = Math.hypot(dst.x - src.x, dst.z - src.z);
        if (d > propRadius) continue;

        // 建物壁越しでなければ注意が伝わる
        var wallOnly = occluders
          ? occluders.filter(function (o) {
              return o.type === 'box';
            })
          : [];
        if (isLineOfSightOccluded(src, dst, wallOnly, null)) continue;

        var falloff = 1.0 - d / propRadius;
        if (isCaughtSource) {
          var prevOutraged = dst.alertState === 'OUTRAGED';
          dst.suspicion = Math.max(dst.suspicion, 0.88 + 0.12 * falloff);
          dst.alertState = 'OUTRAGED';
          dst.propagatedFromId = src.id;
          dst.focusPoint = { x: targetPoint.x, z: targetPoint.z };
          dst.propagationTimer = 1.6;
          if (!prevOutraged) {
            events.push({ fromId: src.id, toId: dst.id, kind: 'OUTRAGE_CHAIN', distance: d });
          }
        } else {
          var gain = (0.58 * falloff * src.suspicion) * dt * 2.4;
          var beforeState = dst.alertState;
          var propVal = clamp(Math.max(dst.suspicion + gain, NOTICE_THRESHOLD + 0.05 * falloff), 0, 0.96);
          dst.suspicion = Math.max(dst.suspicion, propVal);
          if (dst.alertState === 'CALM') {
            dst.alertState = 'PROPAGATED';
            dst.propagatedFromId = src.id;
            events.push({ fromId: src.id, toId: dst.id, kind: 'ATTENTION_RIPPLE', distance: d });
          }
          dst.focusPoint = { x: targetPoint.x, z: targetPoint.z };
          dst.propagationTimer = Math.max(dst.propagationTimer || 0, 1.35);
          if (beforeState !== dst.alertState) {
            dst.justAlerted = true;
          }
        }
      }
    }

    return events;
  }

  /**
   * 1フレーム分の全大人の視線回転・気づき増減・近隣伝播を更新
   */
  function stepGazeSystem(adults, playerState, occluders, envState, dt) {
    var safeDt = clamp(dt, 0.001, 0.12);
    var directWitnessIds = [];
    var maxSuspicion = 0;
    var caughtById = null;

    // Step 1: 各大人の直接視線評価
    for (var i = 0; i < adults.length; i++) {
      var a = adults[i];
      a.justAlerted = false;
      var evalRes = evaluateAdultDirectGaze(a, playerState, occluders, envState);
      a.currentlySeeingPlayer = evalRes.seen;

      if (evalRes.seen) {
        directWitnessIds.push(a.id);
        var prevSusp = a.suspicion;
        a.suspicion = clamp(a.suspicion + evalRes.intensity * safeDt * 1.32, 0, 1.05);
        a.focusPoint = { x: playerState.x, z: playerState.z };
        a.propagationTimer = 1.5;

        if (a.suspicion >= CAUGHT_THRESHOLD) {
          a.alertState = 'CAUGHT';
          if (!caughtById) caughtById = a.id;
        } else if (a.suspicion >= NOTICE_THRESHOLD) {
          if (prevSusp < NOTICE_THRESHOLD) a.justAlerted = true;
          a.alertState = 'NOTICE';
        }
      } else {
        if (a.propagationTimer > 0) {
          a.propagationTimer = Math.max(0, a.propagationTimer - safeDt);
        }
        var decayRate = playerState.isHidden ? 0.56 : 0.34;
        if (a.propagationTimer <= 0) {
          a.suspicion = clamp(a.suspicion - decayRate * safeDt, 0, 1.0);
        } else {
          a.suspicion = clamp(a.suspicion - decayRate * 0.35 * safeDt, 0, 1.0);
        }

        if (a.suspicion < NOTICE_THRESHOLD * 0.75) {
          a.alertState = 'CALM';
          a.propagatedFromId = null;
          a.focusPoint = null;
        }
      }
    }

    // Step 2: 近隣の大人への注意・怒り伝播ルール適用
    var propagationEvents = propagateAttention(
      adults,
      occluders,
      safeDt,
      envState && envState.propagationRadius ? envState.propagationRadius : 6.6
    );

    // Step 3: 視線角度の追従回転と最大気づき集計
    for (var k = 0; k < adults.length; k++) {
      var ad = adults[k];
      var desiredAngle = ad.scheduledGazeAngle !== undefined ? ad.scheduledGazeAngle : ad.gazeAngle;

      if ((ad.alertState === 'NOTICE' || ad.alertState === 'PROPAGATED' || ad.alertState === 'CAUGHT' || ad.alertState === 'OUTRAGED') && ad.focusPoint) {
        desiredAngle = Math.atan2(ad.focusPoint.z - ad.z, ad.focusPoint.x - ad.x);
      }

      var turnSpeed = ad.alertState === 'CALM' ? 3.4 : 7.2;
      ad.gazeAngle = lerpAngle(ad.gazeAngle, desiredAngle, turnSpeed * safeDt);

      if (ad.suspicion > maxSuspicion) {
        maxSuspicion = ad.suspicion;
      }
      if (ad.suspicion >= CAUGHT_THRESHOLD && !caughtById) {
        caughtById = ad.id;
      }
    }

    return {
      maxSuspicion: maxSuspicion,
      isCaught: caughtById !== null,
      caughtById: caughtById,
      directWitnessIds: directWitnessIds,
      propagationEvents: propagationEvents
    };
  }

  return {
    NOTICE_THRESHOLD: NOTICE_THRESHOLD,
    CAUGHT_THRESHOLD: CAUGHT_THRESHOLD,
    normalizeAngle: normalizeAngle,
    lerpAngle: lerpAngle,
    isLineOfSightOccluded: isLineOfSightOccluded,
    getActionConspicuity: getActionConspicuity,
    evaluateAdultDirectGaze: evaluateAdultDirectGaze,
    computeInstantExposure: computeInstantExposure,
    propagateAttention: propagateAttention,
    stepGazeSystem: stepGazeSystem
  };
});
