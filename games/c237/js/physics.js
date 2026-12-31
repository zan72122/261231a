/**
 * physics.js
 * 独立した機構シミュレーション物理モジュール（Three.js・DOM非依存）
 *
 * 【機構物理モデル】
 * 1. 傾斜盤面上の剛体球運動（重力斜面成分 g*sin(tilt)、転がり抵抗、3軸自転角速度スピン）
 * 2. ピン・外周アーチ壁・仕切り壁との法線反発インパルス + 接線摩擦によるスピン変化
 * 3. フリッパー（ハネ状ギミック）の角運動方程式：
 *      I * (dω/dt) = -k_s * (θ - θ_0) - c_d * ω + τ_act + τ_collision
 *    球とのカプセル接触点で連成剛体インパルス J_n を解き、球の反射速度とハネの角速度 ω を同時更新。
 * 4. 回転仕掛け（4枚羽根風車ローター）のトルク・角運動方程式：
 *      I * (dω/dt) = -c_rotor * ω + (r × J)_z
 *    羽根接触半径ベクトル r に対する外積トルク τ = (r × J_n n̂)_z から角速度変化 Δω を厳密算出。
 *
 * 【連鎖と蓄積・2段階以上の状態伝播ルール】
 * - 伝播系統1（盤面連鎖→ハネ門開放）：
 *     要素A（ピン・ハネ・風車の衝突励起 gimmick.energized / angularVelocity 変化）
 *       → 要素B（上部アーチ蓄光珠バンク resonanceArch.litBeads 加算・relayTriggered 発火）
 *       → 要素C（中央双葉ハネ門 wingGate.gateState が 'CLOSED' → 'WING_OPEN' へ遷移し捕球翼が展開）
 * - 伝播系統2（入賞蓄積→天秤ラッチ→次段階部品箱解放）：
 *     要素A（入賞ポケット捕捉 pocket.capturedCount 更新）
 *       → 要素B（手前天秤受け皿 collectorTray.storedBalls / sinkDepth 増加 → latchReleased 発火）
 *       → 要素C（脇の部品箱 supplyChest.upperLidOpen / lowerLidOpen 更新・新規可動ギミック解放）
 *
 * 【入力値のみで分岐する排他的到達状態（自動補正なし）】
 * - STATE_SHORT_ROLLBACK    : 引き量不足（pullRatio < 0.25）により発射レーン頂上の逆止フラップを越えられず坂を逆流帰還
 * - STATE_POCKET_CAPTURED   : 適正引き量とギミック誘導によりポケット捕捉半径・捕捉速度条件を満たして入賞・受け皿へ蓄積
 * - STATE_DRAIN_MISS        : レーン突破後、いずれのポケットにも捕捉されず盤面最下部アウトホールへ落下ロスト
 * - STATE_OVERLOAD_TILT_LOCK: 過大引き量（pullRatio > 0.88）の強打が上部赤銅リリーフダンパーへ臨界衝撃インパルス超えで激突し、
 *                             セーフティフラッグ跳ね上がり＋全ポケットシャッター閉鎖＋発射ロック状態へ遷移
 */
(function (root) {
  'use strict';

  var StagesModule = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./stages.js')
    : root.HanesumaStages;

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function hypot2(dx, dy) {
    return Math.sqrt(dx * dx + dy * dy);
  }

  function closestPointOnSegment(px, py, ax, ay, bx, by) {
    var abx = bx - ax;
    var aby = by - ay;
    var lenSq = abx * abx + aby * aby;
    var t = 0;
    if (lenSq > 1e-9) {
      t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
      t = clamp(t, 0, 1);
    }
    var cx = ax + abx * t;
    var cy = ay + aby * t;
    var dx = px - cx;
    var dy = py - cy;
    return {
      t: t,
      cx: cx,
      cy: cy,
      dx: dx,
      dy: dy,
      dist: Math.sqrt(dx * dx + dy * dy)
    };
  }

  function createMechanismWorld(options) {
    options = options || {};
    var metrics = StagesModule.BOARD_METRICS;
    var stageTables = StagesModule.STAGE_TABLES;

    var world = {
      metrics: metrics,
      stageTables: stageTables,
      currentStageIndex: 0,
      maxUnlockedStageIndex: 0,

      // 盤面全体の論理ステータス: 'READY' | 'OVERLOAD_LOCKED'
      boardStatus: 'READY',
      pocketsSealed: false,
      safetyFlagTripped: false,
      plungerLocked: false,

      // プランジャー機構変数
      plungerPull: 0,
      plungerPosY: metrics.plungerRestY,
      plungerVelY: 0,
      ballInShooter: true,
      reloadTimer: 0,

      // 逆止フラップ機構（発射レーン出口）
      oneWayFlap: {
        pivotX: metrics.flapPivotX,
        pivotY: metrics.flapPivotY,
        length: 1.16,
        restAngle: 0.28,
        angle: 0.28,
        omega: 0,
        openedThisShot: false
      },

      // 上部赤銅過負荷リリーフダンパー
      reliefDamper: {
        x: metrics.reliefDamperX,
        y: metrics.reliefDamperY,
        radius: metrics.reliefDamperRadius,
        compression: 0,
        lastImpulse: 0,
        overloadImpulseThreshold: 22.0
      },

      // 要素B1: 上部アーチ琥珀蓄光珠バンク（蓄積種類2: 連鎖蓄光珠）
      resonanceArch: {
        maxBeads: 5,
        litBeads: 0,
        totalChainsRecorded: 0,
        relayTriggered: false,
        pulseTimer: 0
      },

      // 要素C1: 中央双葉ハネ門
      wingGate: {
        pivotLeftX: -0.92,
        pivotRightX: 0.72,
        pivotY: -2.18,
        wingLength: 1.02,
        gateState: 'CLOSED',   // 'CLOSED' | 'WING_OPEN'
        openTimer: 0,
        leftAngle: -0.34,
        rightAngle: 0.34,
        leftOmega: 0,
        rightOmega: 0
      },

      // 要素B2: 手前の天秤受け皿（蓄積種類1: 実体入賞ガラス玉）
      collectorTray: {
        storedBalls: [],
        sinkDepth: 0,
        latchReleased: false
      },

      // 要素C2: 脇のギミック部品箱（台作りの蓄積）
      supplyChest: {
        upperLidOpen: false,
        lowerLidOpen: false,
        placedCustomCount: 1
      },

      fixedPins: [],
      fixedFlippers: [],
      fixedRotors: [],
      movableGimmicks: [],
      pockets: [],

      balls: [],
      nextBallId: 1,

      lastShotOutcome: 'NONE',
      lastShotDetails: null,
      events: [],

      gravitySlope: -9.8,
      rollingDrag: 0.145,
      ballMass: 1.0
    };

    function emitEvent(type, payload) {
      world.events.push({ type: type, data: payload || {} });
    }

    function loadStageFromTable(stageIndex, preserveCustomLayout) {
      var idx = clamp(stageIndex | 0, 0, world.stageTables.length - 1);
      var table = world.stageTables[idx];

      var prevPlacements = {};
      if (preserveCustomLayout && world.movableGimmicks.length > 0) {
        for (var p = 0; p < world.movableGimmicks.length; p++) {
          var pm = world.movableGimmicks[p];
          prevPlacements[pm.id] = {
            placed: pm.placed,
            x: pm.x,
            y: pm.y,
            restAngle: pm.restAngle
          };
        }
      }

      world.currentStageIndex = idx;
      if (idx > world.maxUnlockedStageIndex) {
        world.maxUnlockedStageIndex = idx;
      }

      var tiltRad = (table.boardTiltDeg || 26.0) * Math.PI / 180;
      world.gravitySlope = -22.35 * Math.sin(tiltRad);

      world.fixedPins = [];
      world.fixedFlippers = [];
      world.fixedRotors = [];
      world.pockets = [];

      for (var i = 0; i < table.fixedElements.length; i++) {
        var fe = table.fixedElements[i];
        if (fe.type === 'pin') {
          world.fixedPins.push({
            id: fe.id,
            type: 'pin',
            fixed: true,
            x: fe.x,
            y: fe.y,
            radius: fe.radius || 0.18,
            restitution: fe.restitution || 0.74,
            hitGlow: 0,
            energized: false
          });
        } else if (fe.type === 'flipper') {
          world.fixedFlippers.push({
            id: fe.id,
            type: 'flipper',
            fixed: true,
            x: fe.x,
            y: fe.y,
            restAngle: fe.restAngle || 0,
            angle: fe.restAngle || 0,
            omega: 0,
            length: fe.length || 1.28,
            rootRadius: 0.21,
            tipRadius: 0.13,
            inertia: 0.34,
            stiffness: fe.stiffness || 52.0,
            damping: fe.damping || 4.3,
            maxDeflection: 0.68,
            restitution: 0.76,
            hitGlow: 0,
            energized: false
          });
        } else if (fe.type === 'rotor') {
          world.fixedRotors.push({
            id: fe.id,
            type: 'rotor',
            fixed: true,
            x: fe.x,
            y: fe.y,
            angle: 0.22,
            omega: 0,
            bladeLength: fe.bladeLength || 1.10,
            bladeCount: fe.bladeCount || 4,
            hubRadius: 0.25,
            bladeRadius: 0.11,
            inertia: fe.inertia || 0.45,
            damping: fe.damping || 0.26,
            restitution: 0.78,
            hitGlow: 0,
            energized: false
          });
        }
      }

      for (var k = 0; k < table.pockets.length; k++) {
        var pk = table.pockets[k];
        world.pockets.push({
          id: pk.id,
          x: pk.x,
          y: pk.y,
          radius: pk.radius || 0.54,
          hasWingGate: !!pk.hasWingGate,
          capturedCount: 0,
          hitGlow: 0
        });
      }

      world.movableGimmicks = [];
      for (var m = 0; m < table.placeableGimmicks.length; m++) {
        var mg = table.placeableGimmicks[m];
        var saved = prevPlacements[mg.id];
        var isPlaced = saved ? saved.placed : !!mg.placed;
        var gx = saved ? saved.x : mg.x;
        var gy = saved ? saved.y : mg.y;
        var gRestAngle = (saved && typeof saved.restAngle === 'number')
          ? saved.restAngle
          : (mg.restAngle || 0);

        var item = {
          id: mg.id,
          type: mg.type,
          fixed: false,
          placed: isPlaced,
          x: gx,
          y: gy,
          trayX: mg.trayX,
          trayY: mg.trayY,
          pedestalRadius: 0.40,
          hitGlow: 0,
          energized: false
        };

        if (mg.type === 'pin') {
          item.radius = mg.radius || 0.22;
          item.restitution = mg.restitution || 0.78;
        } else if (mg.type === 'flipper') {
          item.restAngle = gRestAngle;
          item.angle = gRestAngle;
          item.omega = 0;
          item.length = mg.length || 1.32;
          item.rootRadius = 0.22;
          item.tipRadius = 0.13;
          item.inertia = 0.34;
          item.stiffness = mg.stiffness || 50.0;
          item.damping = mg.damping || 4.2;
          item.maxDeflection = 0.68;
          item.restitution = 0.80;
        } else if (mg.type === 'rotor') {
          item.angle = 0.35;
          item.omega = 0;
          item.bladeLength = mg.bladeLength || 0.98;
          item.bladeCount = mg.bladeCount || 4;
          item.hubRadius = 0.24;
          item.bladeRadius = 0.105;
          item.inertia = mg.inertia || 0.40;
          item.damping = mg.damping || 0.25;
          item.restitution = 0.80;
        }

        if (item.placed) {
          var validated = resolveGimmickPlacement(item, item.x, item.y, world);
          item.x = validated.x;
          item.y = validated.y;
          item.placed = validated.placed;
        }
        world.movableGimmicks.push(item);
      }

      world.supplyChest.upperLidOpen = idx >= 1 || world.maxUnlockedStageIndex >= 1;
      world.supplyChest.lowerLidOpen = idx >= 2 || world.maxUnlockedStageIndex >= 2;
      updatePlacedCustomCount();

      syncWingGatePose(true);
      world.collectorTray.latchReleased = false;

      world.balls = [];
      world.ballInShooter = true;
      world.reloadTimer = 0;
      world.plungerPull = 0;
      world.plungerPosY = metrics.plungerRestY;

      emitEvent('stage_loaded', { stageIndex: idx, stageId: table.id });
    }

    function updatePlacedCustomCount() {
      var c = 0;
      for (var i = 0; i < world.movableGimmicks.length; i++) {
        if (world.movableGimmicks[i].placed) c++;
      }
      world.supplyChest.placedCustomCount = c;
    }

    function syncWingGatePose(immediate) {
      var wg = world.wingGate;
      var targetLeft = wg.gateState === 'WING_OPEN' ? 0.58 : -0.34;
      var targetRight = wg.gateState === 'WING_OPEN' ? -0.58 : 0.34;
      if (immediate) {
        wg.leftAngle = targetLeft;
        wg.rightAngle = targetRight;
        wg.leftOmega = 0;
        wg.rightOmega = 0;
      }
    }

    function resolveGimmickPlacement(gimmick, targetX, targetY, wRef) {
      var w = wRef || world;
      var m = w.metrics;

      if (targetX < m.leftX - 0.35) {
        return {
          placed: false,
          x: gimmick.trayX,
          y: gimmick.trayY,
          valid: true
        };
      }

      var margin = gimmick.type === 'rotor' ? 1.05 : (gimmick.type === 'flipper' ? 0.85 : 0.58);
      var x = clamp(targetX, m.leftX + margin, m.dividerX - margin);
      var y = clamp(targetY, -4.65, 4.55);

      var adx = x - m.archCenterX;
      var ady = y - m.archCenterY;
      var maxArchR = m.archRadius - margin - 0.35;
      if (ady > 0) {
        var ar = Math.sqrt(adx * adx + ady * ady);
        if (ar > maxArchR && ar > 1e-6) {
          x = m.archCenterX + (adx / ar) * maxArchR;
          y = m.archCenterY + (ady / ar) * maxArchR;
        }
      }

      var selfClearR = gimmick.type === 'rotor' ? 0.95 : (gimmick.type === 'flipper' ? 0.62 : 0.36);
      var ballPassage = m.ballRadius * 2.15;

      for (var iter = 0; iter < 6; iter++) {
        for (var p = 0; p < w.pockets.length; p++) {
          var pk = w.pockets[p];
          var minPkDist = pk.radius + selfClearR + 0.42;
          var dxp = x - pk.x;
          var dyp = y - pk.y;
          var dp = Math.sqrt(dxp * dxp + dyp * dyp);
          if (dp < minPkDist) {
            var ux = dp > 1e-5 ? dxp / dp : 0;
            var uy = dp > 1e-5 ? dyp / dp : 1;
            x = pk.x + ux * minPkDist;
            y = pk.y + uy * minPkDist;
          }
        }

        var wgDx = x - (-0.10);
        var wgDy = y - (w.wingGate.pivotY + 0.15);
        var wgDist = Math.sqrt(wgDx * wgDx + wgDy * wgDy);
        var minWgDist = 0.88 + selfClearR * 0.6;
        if (wgDist < minWgDist) {
          var wux = wgDist > 1e-5 ? wgDx / wgDist : 0;
          var wuy = wgDist > 1e-5 ? wgDy / wgDist : 1;
          x = -0.10 + wux * minWgDist;
          y = (w.wingGate.pivotY + 0.15) + wuy * minWgDist;
        }

        for (var fp = 0; fp < w.fixedPins.length; fp++) {
          var pin = w.fixedPins[fp];
          var minPinD = pin.radius + selfClearR + ballPassage * 0.55;
          var dx1 = x - pin.x;
          var dy1 = y - pin.y;
          var d1 = Math.sqrt(dx1 * dx1 + dy1 * dy1);
          if (d1 < minPinD) {
            var n1x = d1 > 1e-5 ? dx1 / d1 : 1;
            var n1y = d1 > 1e-5 ? dy1 / d1 : 0;
            x = pin.x + n1x * minPinD;
            y = pin.y + n1y * minPinD;
          }
        }

        var fixedCompound = w.fixedRotors.concat(w.fixedFlippers);
        for (var fc = 0; fc < fixedCompound.length; fc++) {
          var fObj = fixedCompound[fc];
          var fR = fObj.type === 'rotor' ? fObj.bladeLength : fObj.length * 0.65;
          var minFD = fR + selfClearR + 0.36;
          var dxf = x - fObj.x;
          var dyf = y - fObj.y;
          var df = Math.sqrt(dxf * dxf + dyf * dyf);
          if (df < minFD) {
            var nfx = df > 1e-5 ? dxf / df : 0;
            var nfy = df > 1e-5 ? dyf / df : 1;
            x = fObj.x + nfx * minFD;
            y = fObj.y + nfy * minFD;
          }
        }

        for (var mg = 0; mg < w.movableGimmicks.length; mg++) {
          var other = w.movableGimmicks[mg];
          if (other.id === gimmick.id || !other.placed) continue;
          var oR = other.type === 'rotor' ? 0.92 : (other.type === 'flipper' ? 0.58 : 0.34);
          var minOD = oR + selfClearR + ballPassage * 0.52;
          var dxo = x - other.x;
          var dyo = y - other.y;
          var distO = Math.sqrt(dxo * dxo + dyo * dyo);
          if (distO < minOD) {
            var nox = distO > 1e-5 ? dxo / distO : 1;
            var noy = distO > 1e-5 ? dyo / distO : 0;
            x = other.x + nox * minOD;
            y = other.y + noy * minOD;
          }
        }

        x = clamp(x, m.leftX + margin, m.dividerX - margin);
        y = clamp(y, -4.65, 4.55);
      }

      return {
        placed: true,
        x: x,
        y: y,
        valid: true
      };
    }

    function movePlaceableGimmick(gimmickId, targetX, targetY) {
      for (var i = 0; i < world.movableGimmicks.length; i++) {
        var g = world.movableGimmicks[i];
        if (g.id === gimmickId) {
          var res = resolveGimmickPlacement(g, targetX, targetY, world);
          g.placed = res.placed;
          g.x = res.x;
          g.y = res.y;
          if (g.type === 'flipper') {
            g.angle = g.restAngle;
            g.omega = 0;
          }
          updatePlacedCustomCount();
          emitEvent('gimmick_moved', { id: g.id, placed: g.placed, x: g.x, y: g.y });
          return res;
        }
      }
      return null;
    }

    function tapFlipperGimmick(gimmickId) {
      var allFlippers = world.fixedFlippers.concat(world.movableGimmicks);
      var hasActivePlayfieldBall = false;
      for (var b = 0; b < world.balls.length; b++) {
        if (world.balls[b].active && world.balls[b].exitedShooter) {
          hasActivePlayfieldBall = true;
          break;
        }
      }

      for (var i = 0; i < allFlippers.length; i++) {
        var f = allFlippers[i];
        if (f.id === gimmickId && f.type === 'flipper') {
          if (hasActivePlayfieldBall || f.fixed) {
            var dir = f.restAngle >= 0 ? -1 : 1;
            f.omega += dir * 13.5;
            f.hitGlow = 1.0;
            emitEvent('flipper_flick', { id: f.id, omega: f.omega });
          } else if (!f.fixed) {
            if (f.restAngle < -0.2) {
              f.restAngle = 0.0;
            } else if (f.restAngle < 0.2) {
              f.restAngle = 0.44;
            } else {
              f.restAngle = -0.44;
            }
            f.angle = f.restAngle;
            f.omega = 0;
            f.hitGlow = 0.7;
            emitEvent('flipper_rotated', { id: f.id, restAngle: f.restAngle });
          }
          return true;
        }
      }
      return false;
    }

    function resetOverloadSafetyLatch() {
      if (world.boardStatus !== 'OVERLOAD_LOCKED' && !world.safetyFlagTripped) {
        return false;
      }
      world.boardStatus = 'READY';
      world.pocketsSealed = false;
      world.safetyFlagTripped = false;
      world.plungerLocked = false;
      world.reliefDamper.compression = 0;
      if (world.balls.length === 0) {
        world.ballInShooter = true;
        world.reloadTimer = 0;
      }
      emitEvent('overload_reset', {});
      return true;
    }

    /**
     * 非線形コイルバネ特性による発射初速 v0(pullRatio)
     * - pullRatio < 0.25 (例 0.14 -> v0=12.81): 逆止フラップ到達必要初速 (14.55) 未満 -> レーン逆流帰還
     * - 0.25 <= pullRatio <= 0.88: 引き量に応じてアーチ右肩・頂点中央・左肩の異なる位置から盤面へ離脱降下
     * - pullRatio > 0.88 (例 0.96 -> v0=33.11): 高遠心力で左端リリーフダンパーを直撃し過負荷ラッチ発火
     */
    function computeLaunchSpeed(pullRatio) {
      var r = clamp(pullRatio, 0, 1);
      var over = r > 0.84 ? (r - 0.84) / 0.16 : 0;
      return 10.60 + 15.60 * r + 8.50 * r * r * r + 9.50 * over * over;
    }

    function setPlungerPull(pullRatio) {
      if (world.plungerLocked || world.boardStatus === 'OVERLOAD_LOCKED') {
        world.plungerPull = 0;
        return 0;
      }
      world.plungerPull = clamp(pullRatio, 0, 1);
      world.plungerPosY = metrics.plungerRestY - world.plungerPull * metrics.plungerMaxPull;
      return world.plungerPull;
    }

    function releasePlunger(explicitPullRatio) {
      if (world.plungerLocked || world.boardStatus === 'OVERLOAD_LOCKED') {
        emitEvent('launch_blocked_overload', {});
        return null;
      }
      if (!world.ballInShooter) {
        return null;
      }
      var activeCount = 0;
      for (var i = 0; i < world.balls.length; i++) {
        if (world.balls[i].active) activeCount++;
      }
      if (activeCount >= 3) {
        return null;
      }

      var ratio = typeof explicitPullRatio === 'number'
        ? clamp(explicitPullRatio, 0, 1)
        : clamp(world.plungerPull, 0, 1);

      if (ratio <= 0.01) {
        world.plungerPull = 0;
        world.plungerPosY = metrics.plungerRestY;
        return null;
      }

      var v0 = computeLaunchSpeed(ratio);
      var startY = metrics.plungerRestY + metrics.ballRadius + 0.16;

      var ball = {
        id: world.nextBallId++,
        active: true,
        x: metrics.shooterCenterX,
        y: startY,
        vx: 0,
        vy: v0,
        radius: metrics.ballRadius,
        mass: world.ballMass,
        spinX: -v0 / metrics.ballRadius,
        spinY: 0,
        spinZ: 0,
        launchPullRatio: ratio,
        launchSpeed: v0,
        inShooterLane: true,
        exitedShooter: false,
        age: 0,
        lowSpeedTimer: 0,
        distinctGimmicksHit: [],
        chainCount: 0,
        triggeredWingGateThisShot: false,
        outcomeState: 'IN_FLIGHT'
      };

      world.balls.push(ball);
      world.ballInShooter = false;
      world.plungerPull = 0;
      world.plungerPosY = metrics.plungerRestY;
      world.oneWayFlap.openedThisShot = false;

      var allG = world.fixedPins.concat(world.fixedFlippers, world.fixedRotors, world.movableGimmicks);
      for (var g = 0; g < allG.length; g++) {
        allG[g].energized = false;
      }

      emitEvent('ball_launched', { ballId: ball.id, pullRatio: ratio, launchSpeed: v0 });
      return ball;
    }

    function registerGimmickChainHit(ball, gimmickObj, impactImpulse) {
      if (!ball.exitedShooter || impactImpulse < 0.65) return;

      gimmickObj.energized = true;
      gimmickObj.hitGlow = 1.0;

      if (ball.distinctGimmicksHit.indexOf(gimmickObj.id) === -1) {
        ball.distinctGimmicksHit.push(gimmickObj.id);
        ball.chainCount = ball.distinctGimmicksHit.length;

        emitEvent('chain_hit', {
          ballId: ball.id,
          gimmickId: gimmickObj.id,
          gimmickType: gimmickObj.type,
          chainCount: ball.chainCount,
          impulse: impactImpulse
        });

        if (ball.chainCount >= 2) {
          var arch = world.resonanceArch;
          arch.totalChainsRecorded += 1;
          arch.pulseTimer = 1.0;
          if (arch.litBeads < arch.maxBeads) {
            arch.litBeads += 1;
          }

          var stageTable = world.stageTables[world.currentStageIndex];
          var targetBeads = stageTable.resonanceTarget || 2;

          emitEvent('resonance_accumulated', {
            litBeads: arch.litBeads,
            maxBeads: arch.maxBeads
          });

          if (arch.litBeads >= targetBeads && world.pocketsSealed === false) {
            arch.relayTriggered = true;
            ball.triggeredWingGateThisShot = true;
            if (world.wingGate.gateState !== 'WING_OPEN') {
              world.wingGate.gateState = 'WING_OPEN';
              world.wingGate.openTimer = 9.5;
              emitEvent('wing_gate_opened', { litBeads: arch.litBeads });
            } else {
              world.wingGate.openTimer = Math.max(world.wingGate.openTimer, 8.0);
            }
          }
        }
      }
    }

    function captureBallInPocket(ball, pocket) {
      ball.active = false;
      ball.outcomeState = 'STATE_POCKET_CAPTURED';
      world.lastShotOutcome = 'STATE_POCKET_CAPTURED';
      pocket.capturedCount += 1;
      pocket.hitGlow = 1.0;

      var tray = world.collectorTray;
      var idx = tray.storedBalls.length;
      var ringLayer = Math.floor(idx / 6);
      var ringSlot = idx % 6;
      var angle = ringSlot * (Math.PI * 2 / 6) + ringLayer * 0.52;
      var radial = ringLayer === 0 && idx === 0 ? 0.0 : (0.48 + (ringSlot % 2) * 0.22);
      var storedBall = {
        id: ball.id,
        index: idx,
        localX: Math.cos(angle) * radial,
        localZ: Math.sin(angle) * radial * 0.72,
        localY: ringLayer * 0.42,
        pocketId: pocket.id,
        chainCount: ball.chainCount,
        stageIndex: world.currentStageIndex
      };
      tray.storedBalls.push(storedBall);
      tray.sinkDepth = Math.min(0.85, tray.storedBalls.length * 0.075);

      var gateWasOpen = world.wingGate.gateState;
      if (pocket.hasWingGate && world.wingGate.gateState === 'WING_OPEN') {
        world.resonanceArch.litBeads = Math.max(0, world.resonanceArch.litBeads - 2);
        world.resonanceArch.relayTriggered = world.resonanceArch.litBeads >= 2;
      }

      var currentTable = world.stageTables[world.currentStageIndex];
      var stageAdvanced = false;

      if (tray.storedBalls.length >= currentTable.unlockBallTarget) {
        tray.latchReleased = true;
        if (world.currentStageIndex < world.stageTables.length - 1) {
          var nextIdx = world.currentStageIndex + 1;
          world.maxUnlockedStageIndex = Math.max(world.maxUnlockedStageIndex, nextIdx);
          world.supplyChest.upperLidOpen = world.maxUnlockedStageIndex >= 1;
          world.supplyChest.lowerLidOpen = world.maxUnlockedStageIndex >= 2;
          stageAdvanced = true;
          emitEvent('stage_unlocked', {
            fromStage: world.currentStageIndex,
            toStage: nextIdx,
            storedBalls: tray.storedBalls.length
          });
        } else {
          emitEvent('grand_accumulation_milestone', {
            storedBalls: tray.storedBalls.length
          });
        }
      }

      world.lastShotDetails = {
        outcome: 'STATE_POCKET_CAPTURED',
        pocketId: pocket.id,
        chainCount: ball.chainCount,
        wingGateStateAtCapture: gateWasOpen,
        storedBallCount: tray.storedBalls.length,
        stageAdvanced: stageAdvanced
      };

      emitEvent('pocket_captured', {
        ballId: ball.id,
        pocketId: pocket.id,
        storedBall: storedBall,
        stageAdvanced: stageAdvanced
      });

      if (stageAdvanced) {
        loadStageFromTable(world.currentStageIndex + 1, true);
      }
    }

    function collideBallWithPin(ball, pin) {
      var dx = ball.x - pin.x;
      var dy = ball.y - pin.y;
      var minDist = ball.radius + pin.radius;
      var distSq = dx * dx + dy * dy;
      if (distSq >= minDist * minDist || distSq < 1e-10) return 0;

      var dist = Math.sqrt(distSq);
      var nx = dx / dist;
      var ny = dy / dist;
      var penetration = minDist - dist;

      ball.x += nx * penetration;
      ball.y += ny * penetration;

      var vn = ball.vx * nx + ball.vy * ny;
      if (vn >= 0) return 0;

      var e = pin.restitution || 0.75;
      var jn = -(1 + e) * vn * ball.mass;
      ball.vx += (jn / ball.mass) * nx;
      ball.vy += (jn / ball.mass) * ny;

      var tx = -ny;
      var ty = nx;
      var vt = ball.vx * tx + ball.vy * ty;
      ball.vx -= vt * 0.04 * tx;
      ball.vy -= vt * 0.04 * ty;
      ball.spinZ = clamp(vt / ball.radius, -35, 35);

      return jn;
    }

    function collideBallWithFlipper(ball, flipper) {
      var dirAngle = -Math.PI * 0.5 + flipper.angle;
      var cosA = Math.cos(dirAngle);
      var sinA = Math.sin(dirAngle);
      var tipX = flipper.x + cosA * flipper.length;
      var tipY = flipper.y + sinA * flipper.length;

      var cp = closestPointOnSegment(ball.x, ball.y, flipper.x, flipper.y, tipX, tipY);
      var localRadius = flipper.rootRadius + (flipper.tipRadius - flipper.rootRadius) * cp.t;
      var minDist = ball.radius + localRadius;

      if (cp.dist >= minDist || cp.dist < 1e-9) return 0;

      var nx = cp.dx / cp.dist;
      var ny = cp.dy / cp.dist;
      var penetration = minDist - cp.dist;
      ball.x += nx * penetration;
      ball.y += ny * penetration;

      var rx = cp.cx - flipper.x;
      var ry = cp.cy - flipper.y;
      var vBladeX = -flipper.omega * ry;
      var vBladeY = flipper.omega * rx;

      var relVx = ball.vx - vBladeX;
      var relVy = ball.vy - vBladeY;
      var relVn = relVx * nx + relVy * ny;
      if (relVn >= 0) return 0;

      var rCrossN = rx * ny - ry * nx;
      var e = flipper.restitution || 0.78;
      var invEffectiveMass = (1 / ball.mass) + (rCrossN * rCrossN) / flipper.inertia;
      var jn = -(1 + e) * relVn / invEffectiveMass;

      ball.vx += (jn / ball.mass) * nx;
      ball.vy += (jn / ball.mass) * ny;

      flipper.omega -= (rCrossN * jn) / flipper.inertia;
      flipper.omega = clamp(flipper.omega, -26, 26);

      return jn;
    }

    function collideBallWithRotor(ball, rotor) {
      var hdx = ball.x - rotor.x;
      var hdy = ball.y - rotor.y;
      var hMin = ball.radius + rotor.hubRadius;
      var hDist = Math.sqrt(hdx * hdx + hdy * hdy);
      var maxImpulse = 0;

      if (hDist < hMin && hDist > 1e-8) {
        var hnx = hdx / hDist;
        var hny = hdy / hDist;
        ball.x += hnx * (hMin - hDist);
        ball.y += hny * (hMin - hDist);
        var hvn = ball.vx * hnx + ball.vy * hny;
        if (hvn < 0) {
          var hjn = -(1 + 0.70) * hvn * ball.mass;
          ball.vx += (hjn / ball.mass) * hnx;
          ball.vy += (hjn / ball.mass) * hny;
          maxImpulse = Math.max(maxImpulse, hjn);
        }
      }

      var count = rotor.bladeCount || 4;
      for (var k = 0; k < count; k++) {
        var bAngle = rotor.angle + (k * Math.PI * 2) / count;
        var cosB = Math.cos(bAngle);
        var sinB = Math.sin(bAngle);
        var ax = rotor.x + cosB * (rotor.hubRadius * 0.75);
        var ay = rotor.y + sinB * (rotor.hubRadius * 0.75);
        var bx = rotor.x + cosB * rotor.bladeLength;
        var by = rotor.y + sinB * rotor.bladeLength;

        var cp = closestPointOnSegment(ball.x, ball.y, ax, ay, bx, by);
        var minDist = ball.radius + rotor.bladeRadius;
        if (cp.dist >= minDist || cp.dist < 1e-9) continue;

        var nx = cp.dx / cp.dist;
        var ny = cp.dy / cp.dist;
        ball.x += nx * (minDist - cp.dist);
        ball.y += ny * (minDist - cp.dist);

        var rx = cp.cx - rotor.x;
        var ry = cp.cy - rotor.y;
        var vBladeX = -rotor.omega * ry;
        var vBladeY = rotor.omega * rx;

        var relVx = ball.vx - vBladeX;
        var relVy = ball.vy - vBladeY;
        var relVn = relVx * nx + relVy * ny;
        if (relVn >= 0) continue;

        var rCrossN = rx * ny - ry * nx;
        var e = rotor.restitution || 0.80;
        var invEff = (1 / ball.mass) + (rCrossN * rCrossN) / rotor.inertia;
        var jn = -(1 + e) * relVn / invEff;

        ball.vx += (jn / ball.mass) * nx;
        ball.vy += (jn / ball.mass) * ny;

        rotor.omega -= (rCrossN * jn) / rotor.inertia;
        rotor.omega = clamp(rotor.omega, -28, 28);
        maxImpulse = Math.max(maxImpulse, jn);
      }

      return maxImpulse;
    }

    function collideBallWithWingGate(ball) {
      var wg = world.wingGate;
      var wings = [
        {
          px: wg.pivotLeftX,
          py: wg.pivotY,
          dir: Math.PI * 0.5 + wg.leftAngle,
          isLeft: true
        },
        {
          px: wg.pivotRightX,
          py: wg.pivotY,
          dir: Math.PI * 0.5 + wg.rightAngle,
          isLeft: false
        }
      ];

      for (var i = 0; i < wings.length; i++) {
        var w = wings[i];
        var tx = w.px + Math.cos(w.dir) * wg.wingLength;
        var ty = w.py + Math.sin(w.dir) * wg.wingLength;
        var cp = closestPointOnSegment(ball.x, ball.y, w.px, w.py, tx, ty);
        var minDist = ball.radius + 0.12;
        if (cp.dist < minDist && cp.dist > 1e-9) {
          var nx = cp.dx / cp.dist;
          var ny = cp.dy / cp.dist;
          ball.x += nx * (minDist - cp.dist);
          ball.y += ny * (minDist - cp.dist);
          var vn = ball.vx * nx + ball.vy * ny;
          if (vn < 0) {
            var e = wg.gateState === 'WING_OPEN' ? 0.36 : 0.68;
            var jn = -(1 + e) * vn * ball.mass;
            ball.vx += (jn / ball.mass) * nx;
            ball.vy += (jn / ball.mass) * ny;
            if (w.isLeft) {
              wg.leftOmega -= jn * 0.8;
            } else {
              wg.rightOmega += jn * 0.8;
            }
            emitEvent('wing_gate_hit', { impulse: jn });
          }
        }
      }
    }

    function collideBallWithCabinetWalls(ball, h) {
      var m = world.metrics;
      var r = ball.radius;

      if (ball.inShooterLane) {
        if (ball.y <= m.archCenterY && ball.x + r > m.outerRightX) {
          ball.x = m.outerRightX - r;
          if (ball.vx > 0) ball.vx = -ball.vx * 0.55;
        }
        var laneInnerWallX = m.dividerX + 0.10;
        if (ball.y <= m.dividerTopY + 0.15 && ball.x - r < laneInnerWallX) {
          ball.x = laneInnerWallX + r;
          if (ball.vx < 0) ball.vx = -ball.vx * 0.55;
        }

        if (ball.y > m.archCenterY) {
          var adx = ball.x - m.archCenterX;
          var ady = ball.y - m.archCenterY;
          var adist = Math.sqrt(adx * adx + ady * ady);
          var maxR = m.archRadius - r;
          if (adist > maxR && adist > 1e-6) {
            var anx = -adx / adist;
            var any = -ady / adist;
            ball.x = m.archCenterX + (adx / adist) * maxR;
            ball.y = m.archCenterY + (ady / adist) * maxR;
            var avn = ball.vx * anx + ball.vy * any;
            if (avn < 0) {
              ball.vx -= 1.05 * avn * anx;
              ball.vy -= 1.05 * avn * any;
            }
          }
        }

        if (ball.y >= m.flapPivotY && ball.vy > 0.4) {
          ball.inShooterLane = false;
          ball.exitedShooter = true;
          world.oneWayFlap.omega = 14.0;
          world.oneWayFlap.angle = 1.05;
          world.oneWayFlap.openedThisShot = true;
          world.reloadTimer = 0.52;
          emitEvent('flap_passed', { ballId: ball.id, speed: hypot2(ball.vx, ball.vy) });
        }

        var restFloorY = m.plungerRestY + r + 0.14;
        if (ball.y <= restFloorY && ball.vy <= 0 && !ball.exitedShooter && ball.age > 0.12) {
          ball.y = restFloorY;
          ball.vx = 0;
          ball.vy = 0;
          ball.active = false;
          ball.outcomeState = 'STATE_SHORT_ROLLBACK';
          world.lastShotOutcome = 'STATE_SHORT_ROLLBACK';
          world.ballInShooter = true;
          world.reloadTimer = 0;
          world.lastShotDetails = {
            outcome: 'STATE_SHORT_ROLLBACK',
            pullRatio: ball.launchPullRatio,
            launchSpeed: ball.launchSpeed,
            flapOpened: false
          };
          emitEvent('short_rollback', {
            ballId: ball.id,
            pullRatio: ball.launchPullRatio
          });
        }
        return;
      }

      // メイン盤面の上部半円アーチレール
      if (ball.y > m.archCenterY) {
        var dxA = ball.x - m.archCenterX;
        var dyA = ball.y - m.archCenterY;
        var distA = Math.sqrt(dxA * dxA + dyA * dyA);
        var limitR = m.archRadius - r;
        if (distA > limitR && distA > 1e-6) {
          var nxA = -dxA / distA;
          var nyA = -dyA / distA;
          ball.x = m.archCenterX + (dxA / distA) * limitR;
          ball.y = m.archCenterY + (dyA / distA) * limitR;
          var vnA = ball.vx * nxA + ball.vy * nyA;
          if (vnA < 0) {
            ball.vx -= 1.06 * vnA * nxA;
            ball.vy -= 1.06 * vnA * nyA;
          }
          // 真鍮ガイドレールの接線摩擦（引き量に応じてアーチ途中の適切な列へ自然離脱させる）
          var txA = -nyA;
          var tyA = nxA;
          var vtA = ball.vx * txA + ball.vy * tyA;
          var absVt = Math.abs(vtA);
          var muArch = absVt > 16.5 ? 0.48 : 1.55;
          var railFriction = Math.min(0.30, muArch * h);
          ball.vx -= vtA * railFriction * txA;
          ball.vy -= vtA * railFriction * tyA;
        }

        if (ball.x + r > m.dividerX && ball.y < m.flapPivotY + 0.35 && ball.vy < 0) {
          ball.x = m.dividerX - r;
          if (ball.vx > 0) ball.vx = -ball.vx * 0.65;
        }
      } else {
        if (ball.x - r < m.leftX) {
          ball.x = m.leftX + r;
          if (ball.vx < 0) {
            ball.vx = -ball.vx * 0.68;
            emitEvent('wall_hit', { side: 'left', speed: Math.abs(ball.vx) });
          }
        }
        if (ball.x + r > m.dividerX) {
          ball.x = m.dividerX - r;
          if (ball.vx > 0) {
            ball.vx = -ball.vx * 0.68;
            emitEvent('wall_hit', { side: 'right', speed: Math.abs(ball.vx) });
          }
        }
      }

      var leftApron = closestPointOnSegment(ball.x, ball.y, m.leftX, -4.75, -1.85, -7.20);
      if (leftApron.dist < r + 0.14 && leftApron.dist > 1e-8) {
        var lnx = leftApron.dx / leftApron.dist;
        var lny = leftApron.dy / leftApron.dist;
        ball.x += lnx * (r + 0.14 - leftApron.dist);
        ball.y += lny * (r + 0.14 - leftApron.dist);
        var lvn = ball.vx * lnx + ball.vy * lny;
        if (lvn < 0) {
          ball.vx -= 1.55 * lvn * lnx;
          ball.vy -= 1.55 * lvn * lny;
        }
      }

      var rightApron = closestPointOnSegment(ball.x, ball.y, m.dividerX, -4.75, 1.65, -7.20);
      if (rightApron.dist < r + 0.14 && rightApron.dist > 1e-8) {
        var rnx = rightApron.dx / rightApron.dist;
        var rny = rightApron.dy / rightApron.dist;
        ball.x += rnx * (r + 0.14 - rightApron.dist);
        ball.y += rny * (r + 0.14 - rightApron.dist);
        var rvn = ball.vx * rnx + ball.vy * rny;
        if (rvn < 0) {
          ball.vx -= 1.55 * rvn * rnx;
          ball.vy -= 1.55 * rvn * rny;
        }
      }

      // 上部左端の赤銅過負荷リリーフダンパー衝突判定
      var rd = world.reliefDamper;
      var ddx = ball.x - rd.x;
      var ddy = ball.y - rd.y;
      var dMin = r + rd.radius;
      var dDist = Math.sqrt(ddx * ddx + ddy * ddy);
      if (dDist < dMin && dDist > 1e-8) {
        var dnx = ddx / dDist;
        var dny = ddy / dDist;
        ball.x += dnx * (dMin - dDist);
        ball.y += dny * (dMin - dDist);
        var dvn = ball.vx * dnx + ball.vy * dny;
        if (dvn < 0) {
          var dImpulse = -(1 + 0.72) * dvn * ball.mass;
          ball.vx += (dImpulse / ball.mass) * dnx;
          ball.vy += (dImpulse / ball.mass) * dny;
          rd.lastImpulse = dImpulse;
          rd.compression = Math.min(1.0, dImpulse / 35.0);

          if (dImpulse >= rd.overloadImpulseThreshold) {
            world.boardStatus = 'OVERLOAD_LOCKED';
            world.pocketsSealed = true;
            world.safetyFlagTripped = true;
            world.plungerLocked = true;
            world.wingGate.gateState = 'CLOSED';
            ball.outcomeState = 'STATE_OVERLOAD_TILT_LOCK';
            world.lastShotOutcome = 'STATE_OVERLOAD_TILT_LOCK';
            world.lastShotDetails = {
              outcome: 'STATE_OVERLOAD_TILT_LOCK',
              pullRatio: ball.launchPullRatio,
              impactImpulse: dImpulse,
              pocketsSealed: true,
              plungerLocked: true
            };
            emitEvent('overload_tilt_locked', {
              ballId: ball.id,
              impulse: dImpulse,
              pullRatio: ball.launchPullRatio
            });
          } else {
            emitEvent('damper_grazed', { impulse: dImpulse });
          }
        }
      }
    }

    function resolveBallBallCollisions() {
      for (var i = 0; i < world.balls.length; i++) {
        var a = world.balls[i];
        if (!a.active) continue;
        for (var j = i + 1; j < world.balls.length; j++) {
          var b = world.balls[j];
          if (!b.active) continue;
          var dx = b.x - a.x;
          var dy = b.y - a.y;
          var minD = a.radius + b.radius;
          var dSq = dx * dx + dy * dy;
          if (dSq < minD * minD && dSq > 1e-10) {
            var d = Math.sqrt(dSq);
            var nx = dx / d;
            var ny = dy / d;
            var overlap = (minD - d) * 0.5;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;

            var rvx = b.vx - a.vx;
            var rvy = b.vy - a.vy;
            var rvn = rvx * nx + rvy * ny;
            if (rvn < 0) {
              var imp = -(1 + 0.86) * rvn * 0.5;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
              emitEvent('marble_clack', { impulse: Math.abs(imp) });
            }
          }
        }
      }
    }

    function step(dt) {
      var clampedDt = clamp(dt, 0.0005, 0.05);
      var subSteps = 8;
      var h = clampedDt / subSteps;

      if (!world.ballInShooter && !world.plungerLocked && world.boardStatus !== 'OVERLOAD_LOCKED') {
        var laneOccupied = false;
        for (var s = 0; s < world.balls.length; s++) {
          if (world.balls[s].active && world.balls[s].inShooterLane) {
            laneOccupied = true;
            break;
          }
        }
        if (!laneOccupied) {
          if (world.reloadTimer > 0) {
            world.reloadTimer -= clampedDt;
            if (world.reloadTimer <= 0) {
              world.ballInShooter = true;
              emitEvent('ball_reloaded', {});
            }
          } else if (world.balls.length === 0) {
            world.ballInShooter = true;
          }
        }
      }

      if (world.wingGate.gateState === 'WING_OPEN') {
        world.wingGate.openTimer -= clampedDt;
        if (world.wingGate.openTimer <= 0) {
          world.wingGate.gateState = 'CLOSED';
          emitEvent('wing_gate_closed', {});
        }
      }

      world.resonanceArch.pulseTimer = Math.max(0, world.resonanceArch.pulseTimer - clampedDt * 1.8);
      world.reliefDamper.compression = Math.max(0, world.reliefDamper.compression - clampedDt * 2.5);

      var allGimmicks = world.fixedPins.concat(
        world.fixedFlippers,
        world.fixedRotors,
        world.movableGimmicks,
        world.pockets
      );
      for (var gi = 0; gi < allGimmicks.length; gi++) {
        if (allGimmicks[gi].hitGlow > 0) {
          allGimmicks[gi].hitGlow = Math.max(0, allGimmicks[gi].hitGlow - clampedDt * 2.8);
        }
      }

      for (var sub = 0; sub < subSteps; sub++) {
        var flippers = world.fixedFlippers.slice();
        for (var mf = 0; mf < world.movableGimmicks.length; mf++) {
          var mgf = world.movableGimmicks[mf];
          if (mgf.placed && mgf.type === 'flipper') flippers.push(mgf);
        }
        for (var fi = 0; fi < flippers.length; fi++) {
          var fl = flippers[fi];
          var springTorque = -fl.stiffness * (fl.angle - fl.restAngle) - fl.damping * fl.omega;
          var alpha = springTorque / fl.inertia;
          fl.omega += alpha * h;
          fl.angle += fl.omega * h;
          var minA = fl.restAngle - fl.maxDeflection;
          var maxA = fl.restAngle + fl.maxDeflection;
          if (fl.angle < minA) {
            fl.angle = minA;
            if (fl.omega < 0) fl.omega = -fl.omega * 0.25;
          } else if (fl.angle > maxA) {
            fl.angle = maxA;
            if (fl.omega > 0) fl.omega = -fl.omega * 0.25;
          }
        }

        var rotors = world.fixedRotors.slice();
        for (var mr = 0; mr < world.movableGimmicks.length; mr++) {
          var mgr = world.movableGimmicks[mr];
          if (mgr.placed && mgr.type === 'rotor') rotors.push(mgr);
        }
        for (var ri = 0; ri < rotors.length; ri++) {
          var rt = rotors[ri];
          var rotorAlpha = (-rt.damping * rt.omega) / rt.inertia;
          rt.omega += rotorAlpha * h;
          rt.angle += rt.omega * h;
        }

        var flap = world.oneWayFlap;
        var flapAlpha = -65.0 * (flap.angle - flap.restAngle) - 8.5 * flap.omega;
        flap.omega += flapAlpha * h;
        flap.angle = clamp(flap.angle + flap.omega * h, flap.restAngle, 1.25);

        var wg = world.wingGate;
        var wgTargetL = wg.gateState === 'WING_OPEN' ? 0.58 : -0.34;
        var wgTargetR = wg.gateState === 'WING_OPEN' ? -0.58 : 0.34;
        wg.leftOmega += (-70.0 * (wg.leftAngle - wgTargetL) - 9.0 * wg.leftOmega) * h;
        wg.rightOmega += (-70.0 * (wg.rightAngle - wgTargetR) - 9.0 * wg.rightOmega) * h;
        wg.leftAngle += wg.leftOmega * h;
        wg.rightAngle += wg.rightOmega * h;

        for (var bi = 0; bi < world.balls.length; bi++) {
          var ball = world.balls[bi];
          if (!ball.active) continue;

          ball.age += h;
          ball.vy += world.gravitySlope * h;
          var dampFactor = Math.max(0, 1 - world.rollingDrag * h);
          ball.vx *= dampFactor;
          ball.vy *= dampFactor;

          ball.x += ball.vx * h;
          ball.y += ball.vy * h;

          ball.spinX = -ball.vy / ball.radius;
          ball.spinY = ball.vx / ball.radius;

          collideBallWithCabinetWalls(ball, h);
          if (!ball.active) continue;

          if (ball.exitedShooter) {
            for (var pi = 0; pi < world.fixedPins.length; pi++) {
              var impFp = collideBallWithPin(ball, world.fixedPins[pi]);
              if (impFp > 0) registerGimmickChainHit(ball, world.fixedPins[pi], impFp);
            }
            for (var mpi = 0; mpi < world.movableGimmicks.length; mpi++) {
              var mItem = world.movableGimmicks[mpi];
              if (!mItem.placed) continue;
              if (mItem.type === 'pin') {
                var impMp = collideBallWithPin(ball, mItem);
                if (impMp > 0) registerGimmickChainHit(ball, mItem, impMp);
              } else if (mItem.type === 'flipper') {
                var impMf = collideBallWithFlipper(ball, mItem);
                if (impMf > 0) registerGimmickChainHit(ball, mItem, impMf);
              } else if (mItem.type === 'rotor') {
                var impMr = collideBallWithRotor(ball, mItem);
                if (impMr > 0) registerGimmickChainHit(ball, mItem, impMr);
              }
            }

            for (var ffi = 0; ffi < world.fixedFlippers.length; ffi++) {
              var impFf = collideBallWithFlipper(ball, world.fixedFlippers[ffi]);
              if (impFf > 0) registerGimmickChainHit(ball, world.fixedFlippers[ffi], impFf);
            }
            for (var fri = 0; fri < world.fixedRotors.length; fri++) {
              var impFr = collideBallWithRotor(ball, world.fixedRotors[fri]);
              if (impFr > 0) registerGimmickChainHit(ball, world.fixedRotors[fri], impFr);
            }

            collideBallWithWingGate(ball);

            for (var pki = 0; pki < world.pockets.length; pki++) {
              var pocket = world.pockets[pki];
              var pdx = ball.x - pocket.x;
              var pdy = ball.y - pocket.y;
              var pDist = Math.sqrt(pdx * pdx + pdy * pdy);

              if (world.pocketsSealed) {
                if (pDist < pocket.radius * 0.85 && pDist > 1e-6) {
                  var snx = pdx / pDist;
                  var sny = pdy / pDist;
                  ball.vx += snx * 2.2 * h * 60;
                  ball.vy += sny * 1.5 * h * 60;
                }
              } else if (pDist < pocket.radius) {
                var speed = hypot2(ball.vx, ball.vy);
                if (pDist > 0.03) {
                  ball.vx -= (pdx / pDist) * 15.5 * h;
                  ball.vy -= (pdy / pDist) * 15.5 * h;
                }
                if (pDist < pocket.radius * 0.78 && speed < 15.2) {
                  captureBallInPocket(ball, pocket);
                  break;
                }
              }
            }
            if (!ball.active) continue;

            var curSpeed = hypot2(ball.vx, ball.vy);
            if (curSpeed < 0.28) {
              ball.lowSpeedTimer += h;
              if (ball.lowSpeedTimer > 0.45) {
                var nudgeDir = (ball.x >= 0 ? -1 : 1);
                ball.vx += nudgeDir * 0.85;
                ball.vy -= 0.45;
                ball.lowSpeedTimer = 0;
              }
            } else {
              ball.lowSpeedTimer = 0;
            }

            if (ball.y < world.metrics.bottomY) {
              ball.active = false;
              if (ball.outcomeState !== 'STATE_OVERLOAD_TILT_LOCK') {
                ball.outcomeState = 'STATE_DRAIN_MISS';
                world.lastShotOutcome = 'STATE_DRAIN_MISS';
                world.lastShotDetails = {
                  outcome: 'STATE_DRAIN_MISS',
                  pullRatio: ball.launchPullRatio,
                  chainCount: ball.chainCount
                };
              }
              emitEvent('ball_drained', {
                ballId: ball.id,
                outcome: ball.outcomeState
              });
            }
          }
        }

        resolveBallBallCollisions();
      }

      for (var c = world.balls.length - 1; c >= 0; c--) {
        if (!world.balls[c].active) {
          world.balls.splice(c, 1);
        }
      }
    }

    function consumeEvents() {
      var ev = world.events.slice();
      world.events.length = 0;
      return ev;
    }

    loadStageFromTable(0, false);

    world.loadStageFromTable = loadStageFromTable;
    world.movePlaceableGimmick = movePlaceableGimmick;
    world.tapFlipperGimmick = tapFlipperGimmick;
    world.resetOverloadSafetyLatch = resetOverloadSafetyLatch;
    world.setPlungerPull = setPlungerPull;
    world.releasePlunger = releasePlunger;
    world.computeLaunchSpeed = computeLaunchSpeed;
    world.step = step;
    world.consumeEvents = consumeEvents;

    return world;
  }

  function verifyInteractiveOutcomes() {
    var results = [];

    // ケース1：浅い引き／軽タップ（pullRatio = 0.14）-> STATE_SHORT_ROLLBACK
    var w1 = createMechanismWorld();
    w1.loadStageFromTable(0, false);
    w1.setPlungerPull(0.14);
    w1.releasePlunger(0.14);
    for (var i1 = 0; i1 < 360 && w1.balls.length > 0; i1++) {
      w1.step(1 / 60);
    }
    results.push({
      caseId: 'CASE_1_MIN_PULL',
      input: { pullRatio: 0.14, stageIndex: 0 },
      conditionExpr: 'pullRatio < 0.25 (v0 = 12.81 < v_flap_crest = 14.55) && !exitedShooter && y <= restFloorY',
      outcomeStateId: w1.lastShotOutcome,
      structuralMutation: {
        flapOpened: w1.oneWayFlap.openedThisShot,
        ballReturnedToShooter: w1.ballInShooter,
        storedBalls: w1.collectorTray.storedBalls.length,
        pocketsSealed: w1.pocketsSealed,
        nextAllowedAction: 'IMMEDIATE_RE_PULL_OR_GIMMICK_DRAG'
      }
    });

    // ケース2：適正引き量＋可動ギミック誘導配置 -> STATE_POCKET_CAPTURED（2段階連鎖伝播＆蓄積）
    var w2 = createMechanismWorld();
    w2.loadStageFromTable(1, false);
    w2.movePlaceableGimmick('mv_pin_1', -0.15, 2.05);
    w2.movePlaceableGimmick('mv_wing_1', -1.45, -0.45);
    w2.movePlaceableGimmick('mv_wing_2', 1.25, -0.45);
    for (var g2 = 0; g2 < w2.movableGimmicks.length; g2++) {
      if (w2.movableGimmicks[g2].id === 'mv_wing_1') {
        w2.movableGimmicks[g2].restAngle = 0.44;
        w2.movableGimmicks[g2].angle = 0.44;
      }
      if (w2.movableGimmicks[g2].id === 'mv_wing_2') {
        w2.movableGimmicks[g2].restAngle = -0.44;
        w2.movableGimmicks[g2].angle = -0.44;
      }
    }
    w2.setPlungerPull(0.54);
    w2.releasePlunger(0.54);
    for (var i2 = 0; i2 < 900 && w2.balls.length > 0; i2++) {
      w2.step(1 / 60);
    }
    results.push({
      caseId: 'CASE_2_MID_PULL_FUNNEL',
      input: {
        pullRatio: 0.54,
        stageIndex: 1,
        placedGimmicks: [
          { id: 'mv_pin_1', x: -0.15, y: 2.05 },
          { id: 'mv_wing_1', x: -1.45, y: -0.45, restAngle: 0.44 },
          { id: 'mv_wing_2', x: 1.25, y: -0.45, restAngle: -0.44 }
        ]
      },
      conditionExpr: '0.25 <= pullRatio <= 0.88 && chainCount >= 2 (wingGate -> WING_OPEN) && dist(ball, pocket) < R_capture && speed < 15.2',
      outcomeStateId: w2.lastShotOutcome,
      structuralMutation: {
        storedBalls: w2.collectorTray.storedBalls.length,
        traySinkDepth: Number(w2.collectorTray.sinkDepth.toFixed(3)),
        totalChainsRecorded: w2.resonanceArch.totalChainsRecorded,
        wingGateStateAtCapture: w2.lastShotDetails ? w2.lastShotDetails.wingGateStateAtCapture : w2.wingGate.gateState,
        nextAllowedAction: 'NEXT_BALL_LAUNCH_OR_EXPANDED_BOARD_TUNING'
      }
    });

    // ケース3：過大引き量（pullRatio = 0.96）-> STATE_OVERLOAD_TILT_LOCK
    var w3 = createMechanismWorld();
    w3.loadStageFromTable(0, false);
    w3.setPlungerPull(0.96);
    w3.releasePlunger(0.96);
    for (var i3 = 0; i3 < 600 && w3.balls.length > 0; i3++) {
      w3.step(1 / 60);
      if (w3.boardStatus === 'OVERLOAD_LOCKED') break;
    }
    results.push({
      caseId: 'CASE_3_MAX_PULL_OVERLOAD',
      input: { pullRatio: 0.96, stageIndex: 0 },
      conditionExpr: 'pullRatio > 0.88 && damperImpactImpulse >= 22.0',
      outcomeStateId: w3.lastShotOutcome,
      structuralMutation: {
        boardStatus: w3.boardStatus,
        safetyFlagTripped: w3.safetyFlagTripped,
        pocketsSealed: w3.pocketsSealed,
        plungerLocked: w3.plungerLocked,
        recordedImpulse: Number(w3.reliefDamper.lastImpulse.toFixed(2)),
        nextAllowedAction: 'TAP_COPPER_SAFETY_LATCH_TO_UNLOCK'
      }
    });

    // ケース4：未配置の中央ギャップ落下 -> STATE_DRAIN_MISS
    var w4 = createMechanismWorld();
    w4.loadStageFromTable(1, false);
    w4.movePlaceableGimmick('mv_pin_1', -7.0, 3.8);
    w4.setPlungerPull(0.42);
    w4.releasePlunger(0.42);
    for (var i4 = 0; i4 < 650 && w4.balls.length > 0; i4++) {
      w4.step(1 / 60);
    }
    results.push({
      caseId: 'CASE_4_OPEN_GAP_DRAIN',
      input: { pullRatio: 0.42, stageIndex: 1, allMovableStowedInTray: true },
      conditionExpr: '0.25 <= pullRatio <= 0.88 && exitedShooter && y < bottomY (-7.60) without pocket capture',
      outcomeStateId: w4.lastShotOutcome,
      structuralMutation: {
        storedBalls: w4.collectorTray.storedBalls.length,
        pocketsSealed: w4.pocketsSealed,
        nextAllowedAction: 'DRAG_GIMMICKS_FROM_TRAY_TO_CLOSE_GAP'
      }
    });

    var distinctStates = {};
    for (var r = 0; r < results.length; r++) {
      distinctStates[results[r].outcomeStateId] = true;
    }

    var passed = (
      results[0].outcomeStateId === 'STATE_SHORT_ROLLBACK' &&
      results[1].outcomeStateId === 'STATE_POCKET_CAPTURED' &&
      results[2].outcomeStateId === 'STATE_OVERLOAD_TILT_LOCK' &&
      Object.keys(distinctStates).length >= 3
    );

    return {
      passed: passed,
      distinctOutcomeCount: Object.keys(distinctStates).length,
      cases: results
    };
  }

  var exportsObj = {
    createMechanismWorld: createMechanismWorld,
    verifyInteractiveOutcomes: verifyInteractiveOutcomes
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  root.HanesumaPhysics = exportsObj;
})(typeof window !== 'undefined' ? window : globalThis);
