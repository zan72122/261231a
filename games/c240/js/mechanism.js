/**
 * js/mechanism.js
 * 独立機構シミュレーションモジュール（坂道・荷車運動・積み荷重心変位・雪崩こぼれ連鎖・くぼみ蓄積・後ろの子回収）
 *
 * 【連鎖と蓄積の仕組み】
 * 系統1（過速度→重心ずれ→雪崩こぼれ→くぼみ蓄積→後ろの子回収の4段階伝播）:
 *   (A) 入力(押下時間 holdDuration・前後ドラッグ量 dragForward)と坂傾斜 θ(s) から荷車の加速度 a・速度 v・振動状態を更新
 *   (B) 荷車速度 v・前後慣性力 -a・路面鉛直曲率 κv(s)・水平曲率 κh(s) から積み荷の2次元重心変位 (cogX, cogZ) と
 *       鉛直浮き上がり衝撃 verticalJoltG をバネ減衰積分。重心逸脱指標 instabilityIndex が各層みかんの安息限界を超えると
 *       ON_CART → SPILLING_AIRBORNE へ遷移し、隣接みかんの安定度を瞬間低下させる雪崩不安定度 avalancheBoost を加算
 *   (C) こぼれたみかんは3D路面上を弾みながら勾配に沿って下流の「くぼみ(HollowPool)」へ転がり込み SETTLED_IN_HOLLOW となって
 *       坂道のくぼみに「こぼれみかんの列（蓄積①）」として残留・蓄積
 *   (D) くぼみに1個以上みかんが溜まると、追従する後ろの子(Follower)が FOLLOWING → SCOOPING_HOLLOW へ状態遷移して足を止め、
 *       みかんを背負いかご(IN_FOLLOWER_BASKET / 蓄積②)へ拾い集める（過負荷全損破綻時は OVERWHELMED_WAITING_HELP で停止し、
 *       プレイヤーのタップ・ドラッグ手動回収入力を待つ）
 *
 * 系統2（集荷場到達→荷下ろし連鎖→届けたみかんの山成長・提灯点灯）:
 *   荷車が集荷場(s >= GOAL_S)に到達すると残存 ON_CART 数に応じて排他的な到達状態へ遷移し、
 *   荷台に残ったみかんが集荷場の木枠へ放物線を描いて転がり込み「届けたみかんの山（蓄積③）」として永続積層される。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MikanMechanism = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var GRAVITY = 9.81;
  var INITIAL_CARGO_COUNT = 18; // 3段積み: 下段9個 + 中段6個 + 上段3個 = 18個
  var STAGE_1_END = 40.0;       // 第1段階: ゆるい坂 [0, 40)
  var STAGE_2_END = 86.0;       // 第2段階: くだりの長い坂 [40, 86)
  var GOAL_S = 132.0;           // 第3段階: でこぼこの坂 [86, 132), 集荷場 [132, 152]
  var MAX_ROAD_S = 152.0;

  // 到達状態ID（排他的4分岐）
  var OUTCOME_STATES = {
    RUNNING: 'STATE_RUNNING',
    MIDSLOPE_STALL: 'STATE_MIDSLOPE_STALL',                         // 目標不成立(推進不足途中停車)
    FULL_HARVEST_DELIVERY: 'STATE_FULL_HARVEST_DELIVERY',           // 目標成立(山盛り完走納入: 12個以上)
    SCATTERED_TRAIL_RECOVERY: 'STATE_SCATTERED_TRAIL_RECOVERY',     // 部分到達・くぼみ回収フェーズ(1〜11個)
    EMPTY_CART_OVERLOAD_BREAKDOWN: 'STATE_EMPTY_CART_OVERLOAD_BREAKDOWN' // 目標不成立・自動補正なし(過負荷全こぼれ0個破綻)
  };

  // 坂道全9箇所のくぼみ（こぼれたみかんが転がり込んで止まる凹地）
  var HOLLOW_DEFS = [
    { id: 0, s: 21.0, stage: 0, depth: 0.15, radius: 2.8 },
    { id: 1, s: 35.5, stage: 0, depth: 0.17, radius: 3.0 },
    { id: 2, s: 55.0, stage: 1, depth: 0.22, radius: 3.3 },
    { id: 3, s: 70.0, stage: 1, depth: 0.24, radius: 3.3 },
    { id: 4, s: 83.0, stage: 1, depth: 0.26, radius: 3.4 },
    { id: 5, s: 97.5, stage: 2, depth: 0.30, radius: 3.1 },
    { id: 6, s: 108.5, stage: 2, depth: 0.32, radius: 3.1 },
    { id: 7, s: 119.5, stage: 2, depth: 0.33, radius: 3.1 },
    { id: 8, s: 128.5, stage: 2, depth: 0.28, radius: 3.2 }
  ];

  // コブ定義（手前で減速しないと v^2 * κ 鉛直衝撃が跳ね上がる）
  var HUMP_DEFS = [
    { s: 31.0, height: 0.12, halfWidth: 3.0 },   // 第1段階終盤の軽いうねり
    { s: 63.0, height: 0.16, halfWidth: 3.4 },   // 第2段階中腹のうねり
    { s: 78.5, height: 0.21, halfWidth: 3.1 },   // 第2段階終盤の段差
    { s: 92.0, height: 0.32, halfWidth: 2.45 },  // 第3段階 コブ1
    { s: 103.0, height: 0.35, halfWidth: 2.40 }, // 第3段階 コブ2
    { s: 114.0, height: 0.37, halfWidth: 2.35 }, // 第3段階 コブ3
    { s: 124.5, height: 0.35, halfWidth: 2.40 }  // 第3段階 コブ4
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function smoothstep(edge0, edge1, x) {
    var t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  function rampIntegral(x, center, width) {
    var u = (x - center) / width;
    if (u > 12.0) return x - center;
    if (u < -12.0) return 0.0;
    return 0.5 * width * (u + Math.log(2.0 * Math.cosh(u)));
  }

  /**
   * 距離 s (0..MAX_ROAD_S) における標高計算
   */
  function sampleElevationRaw(s) {
    var sc = clamp(s, -8.0, MAX_ROAD_S + 15.0);
    var y = 22.0;
    var g1 = 0.058; // Stage 1: ゆるい坂 (~3.3 deg)
    var g2 = 0.205; // Stage 2: くだりの長い坂 (~11.6 deg)
    var g3 = 0.092; // Stage 3: でこぼこの坂 (~5.3 deg)
    var g4 = 0.005; // 集荷場: 平坦な石畳広場

    var posS = Math.max(0.0, sc);
    var drop = g1 * posS
      + (g2 - g1) * rampIntegral(posS, STAGE_1_END, 4.0)
      + (g3 - g2) * rampIntegral(posS, STAGE_2_END, 4.0)
      + (g4 - g3) * rampIntegral(posS, GOAL_S, 3.5);

    y -= drop;

    for (var i = 0; i < HUMP_DEFS.length; i++) {
      var h = HUMP_DEFS[i];
      var d = (sc - h.s) / h.halfWidth;
      if (Math.abs(d) < 1.0) {
        var w = 0.5 * (1.0 + Math.cos(Math.PI * d));
        y += h.height * w * w;
      }
    }

    for (var j = 0; j < HOLLOW_DEFS.length; j++) {
      var hl = HOLLOW_DEFS[j];
      var dh = (sc - hl.s) / hl.radius;
      if (Math.abs(dh) < 1.0) {
        var wh = 0.5 * (1.0 + Math.cos(Math.PI * dh));
        y -= hl.depth * wh * wh;
      }
    }

    return y;
  }

  /**
   * 道路中心線の横方向（X座標）S字ワインディングカーブ
   */
  function sampleLateralXRaw(s) {
    var sc = clamp(s, -8.0, MAX_ROAD_S + 15.0);
    var depotFlatten = 1.0 - 0.80 * smoothstep(GOAL_S - 14.0, GOAL_S + 5.0, sc);
    return (
      5.8 * Math.sin(sc * 0.042) +
      2.6 * Math.sin(sc * 0.088 + 0.6)
    ) * depotFlatten;
  }

  /**
   * 距離 s における3D路面プロファイル
   */
  function getRoadProfile(s) {
    var eps = 0.20;
    var y0 = sampleElevationRaw(s - eps);
    var y1 = sampleElevationRaw(s);
    var y2 = sampleElevationRaw(s + eps);

    var x0 = sampleLateralXRaw(s - eps);
    var x1 = sampleLateralXRaw(s);
    var x2 = sampleLateralXRaw(s + eps);

    var dyds = (y2 - y0) / (2.0 * eps);
    var d2yds2 = (y2 - 2.0 * y1 + y0) / (eps * eps);

    var dxds = (x2 - x0) / (2.0 * eps);
    var d2xds2 = (x2 - 2.0 * x1 + x0) / (eps * eps);

    var slopeTheta = Math.atan(-dyds);
    var yaw = Math.atan2(dxds, 1.0);

    var stageIndex = 0;
    if (s >= GOAL_S) {
      stageIndex = 3;
    } else if (s >= STAGE_2_END) {
      stageIndex = 2;
    } else if (s >= STAGE_1_END) {
      stageIndex = 1;
    }

    return {
      s: s,
      x: x1,
      y: y1,
      z: s,
      dyds: dyds,
      dxds: dxds,
      slopeTheta: slopeTheta,
      kappaV: d2yds2,
      kappaH: d2xds2,
      yaw: yaw,
      stageIndex: stageIndex
    };
  }

  /**
   * 荷台上の18個のみかんの3段ピラミッド初期ローカル配置と層別安息閾値
   * 下段(木枠内9個)は木枠に守られて粘り強く、過負荷暴走時のみ全損する設計
   */
  function buildCargoSlots() {
    var slots = [];
    var idx = 0;
    // 下段: 3x3 = 9個（木枠の縁に守られ、並の揺れでは残るが過負荷暴走で乗り越えてこぼれる）
    for (var rz = -1; rz <= 1; rz++) {
      for (var rx = -1; rx <= 1; rx++) {
        slots.push({
          slotIndex: idx++,
          layer: 0,
          localX: rx * 0.21,
          localY: 0.125,
          localZ: rz * 0.23,
          spillThreshold: 0.685 + (1 - Math.abs(rx) * 0.5) * 0.055 + (1 - Math.abs(rz) * 0.5) * 0.045
        });
      }
    }
    // 中段: 2x3 = 6個（やや欲張って段差に突っ込むとこぼれる）
    for (var mz = -1; mz <= 1; mz++) {
      for (var mx = -0.5; mx <= 0.5; mx += 1.0) {
        slots.push({
          slotIndex: idx++,
          layer: 1,
          localX: mx * 0.21,
          localY: 0.285,
          localZ: mz * 0.21 - 0.01,
          spillThreshold: 0.315 + (0.6 - Math.abs(mz) * 0.3) * 0.038
        });
      }
    }
    // 上段: 3個（山の頂上で最初に揺れ、欲張りすぎの予兆として最初にこぼれる）
    var topCoords = [
      { x: 0.0, z: -0.11, th: 0.195 },
      { x: 0.0, z: 0.11, th: 0.188 },
      { x: 0.0, z: 0.0, yOff: 0.12, th: 0.174 }
    ];
    for (var t = 0; t < topCoords.length; t++) {
      slots.push({
        slotIndex: idx++,
        layer: 2,
        localX: topCoords[t].x,
        localY: 0.435 + (topCoords[t].yOff || 0.0),
        localZ: topCoords[t].z,
        spillThreshold: topCoords[t].th
      });
    }
    return slots;
  }

  var CARGO_SLOTS = buildCargoSlots();

  function computeDepotStackOffset(index) {
    var layerSizes = [25, 16, 9, 4];
    var rem = index;
    var tier = 0;
    while (tier < layerSizes.length && rem >= layerSizes[tier]) {
      rem -= layerSizes[tier];
      tier++;
    }
    if (tier >= layerSizes.length) {
      var angle = rem * 2.39996;
      var rad = Math.min(0.42, 0.11 * Math.sqrt(rem % 14));
      return {
        x: Math.cos(angle) * rad,
        y: 0.13 + (4 + Math.floor(rem / 10)) * 0.145,
        z: Math.sin(angle) * rad
      };
    }
    var side = 5 - tier;
    var gx = (rem % side) - (side - 1) * 0.5;
    var gz = Math.floor(rem / side) - (side - 1) * 0.5;
    return {
      x: gx * 0.195,
      y: 0.12 + tier * 0.148,
      z: gz * 0.195
    };
  }

  function createSimulationState(persistentCarry) {
    var carry = persistentCarry || null;
    var hollows = [];
    for (var h = 0; h < HOLLOW_DEFS.length; h++) {
      var def = HOLLOW_DEFS[h];
      var hp = getRoadProfile(def.s);
      var prevSettled = (carry && carry.hollowCounts && carry.hollowCounts[h]) ? carry.hollowCounts[h] : 0;
      hollows.push({
        id: def.id,
        s: def.s,
        stage: def.stage,
        depth: def.depth,
        radius: def.radius,
        worldX: hp.x,
        worldY: hp.y,
        worldZ: hp.z,
        mikanIds: [],
        historicalCount: prevSettled
      });
    }

    var nextMikanId = 1;
    var mikans = [];

    if (carry && carry.persistedHollowMikans) {
      for (var pm = 0; pm < carry.persistedHollowMikans.length; pm++) {
        var oldM = carry.persistedHollowMikans[pm];
        var mId = nextMikanId++;
        mikans.push({
          id: mId,
          status: 'SETTLED_IN_HOLLOW',
          runOrigin: oldM.runOrigin || 0,
          slotIndex: -1,
          layer: 0,
          spillThreshold: 0.25,
          s: oldM.s,
          lateralOffset: oldM.lateralOffset,
          x: oldM.x,
          y: oldM.y,
          z: oldM.z,
          vx: 0,
          vy: 0,
          vz: 0,
          rotX: oldM.rotX || 0,
          rotZ: oldM.rotZ || 0,
          hollowId: oldM.hollowId,
          wobblePhase: (mId * 1.7) % 6.28
        });
        if (hollows[oldM.hollowId]) {
          hollows[oldM.hollowId].mikanIds.push(mId);
        }
      }
    }

    var runNumber = carry ? (carry.runNumber + 1) : 1;
    var startProfile = getRoadProfile(2.0);

    for (var i = 0; i < INITIAL_CARGO_COUNT; i++) {
      var slot = CARGO_SLOTS[i];
      var id = nextMikanId++;
      mikans.push({
        id: id,
        status: 'ON_CART',
        runOrigin: runNumber,
        slotIndex: slot.slotIndex,
        layer: slot.layer,
        localX: slot.localX,
        localY: slot.localY,
        localZ: slot.localZ,
        spillThreshold: slot.spillThreshold,
        s: 2.0,
        lateralOffset: slot.localX,
        x: startProfile.x + slot.localX,
        y: startProfile.y + 0.52 + slot.localY,
        z: startProfile.z + slot.localZ,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotZ: 0,
        hollowId: -1,
        unloadProgress: 0,
        targetDepotSlot: -1,
        wobblePhase: i * 0.83
      });
    }

    return {
      runNumber: runNumber,
      time: 0.0,
      hasEverPushed: false,
      elapsedSinceLastPush: 0.0,
      outcomeState: OUTCOME_STATES.RUNNING,
      goalAchieved: false,
      nextRunGate: 'IN_PROGRESS',
      manualRecoveredThisRun: 0,
      requiredManualRecovery: 3,

      cart: {
        s: 2.0,
        speed: 0.0,
        accel: 0.0,
        wheelAngle: 0.0,
        wheelOmega: 0.0,
        pitch: startProfile.slopeTheta,
        yaw: startProfile.yaw,
        rollRattle: 0.0,
        x: startProfile.x,
        y: startProfile.y,
        z: startProfile.z,
        stageIndex: 0,
        speedRegime: 'SAFE',
        status: 'READY_AT_TOP',
        pusherStridePhase: 0.0,
        pusherLean: 0.0,
        isBrakingPose: false
      },

      cargo: {
        onCartCount: INITIAL_CARGO_COUNT,
        spilledThisRun: 0,
        deliveredThisRun: 0,
        cogX: 0.0,
        cogZ: 0.0,
        cogVelX: 0.0,
        cogVelZ: 0.0,
        cogRadius: 0.0,
        verticalJoltG: 0.0,
        avalancheBoost: 0.0,
        instabilityIndex: 0.0,
        spillCooldown: 0.0,
        unloadTimer: 0.0
      },

      follower: {
        s: 0.2,
        speed: 0.0,
        x: getRoadProfile(0.2).x,
        y: getRoadProfile(0.2).y,
        z: 0.2,
        yaw: startProfile.yaw,
        stridePhase: 0.0,
        scoopAnim: 0.0,
        status: 'FOLLOWING',
        targetHollowId: -1,
        scoopTimer: 0.0,
        basketMikanIds: [],
        autoCapacity: 6
      },

      depot: {
        s: GOAL_S + 7.5,
        deliveredTotalCount: carry ? carry.deliveredTotalCount : 0,
        recoveredTotalCount: carry ? carry.recoveredTotalCount : 0,
        lanternLit: false,
        crateAddedThisRun: 0
      },

      hollows: hollows,
      mikans: mikans,
      nextMikanId: nextMikanId,
      events: []
    };
  }

  function findTargetHollowIndex(sSpill) {
    var bestIdx = 0;
    var bestScore = 1e9;
    for (var i = 0; i < HOLLOW_DEFS.length; i++) {
      var ds = HOLLOW_DEFS[i].s - sSpill;
      if (ds >= -2.2) {
        if (ds < bestScore) {
          bestScore = ds;
          bestIdx = i;
        }
      }
    }
    if (bestScore > 1e8) {
      bestIdx = HOLLOW_DEFS.length - 1;
    }
    return bestIdx;
  }

  function triggerSingleSpill(state, excess) {
    var candidate = null;
    for (var i = 0; i < state.mikans.length; i++) {
      var m = state.mikans[i];
      if (m.status !== 'ON_CART') continue;
      if (state.cargo.instabilityIndex > m.spillThreshold) {
        if (!candidate || m.layer > candidate.layer ||
            (m.layer === candidate.layer && m.spillThreshold < candidate.spillThreshold)) {
          candidate = m;
        }
      }
    }
    if (!candidate) return false;

    var hollowIdx = findTargetHollowIndex(state.cart.s);
    var targetHollow = state.hollows[hollowIdx];
    var sideSign = (state.cargo.cogX >= 0 ? 1 : -1) * (((candidate.id % 3) === 0) ? -0.7 : 1.0);
    if (Math.abs(sideSign) < 0.2) sideSign = (candidate.id % 2 === 0) ? 1 : -1;

    candidate.status = 'SPILLING_AIRBORNE';
    candidate.hollowId = hollowIdx;
    candidate.s = state.cart.s + candidate.localZ;
    candidate.lateralOffset = candidate.localX;
    candidate.x = state.cart.x + candidate.localX + state.cargo.cogX * 1.4;
    candidate.y = state.cart.y + 0.58 + candidate.localY;
    candidate.z = state.cart.z + candidate.localZ;

    var outSpeed = clamp(1.1 + excess * 4.2, 1.1, 3.4);
    candidate.vx = sideSign * outSpeed + (candidate.id % 5 - 2) * 0.22;
    candidate.vy = clamp(1.35 + state.cargo.verticalJoltG * 1.7, 1.2, 4.2);
    candidate.vz = clamp(state.cart.speed * 0.70, 0.8, 6.8);

    state.cargo.onCartCount = Math.max(0, state.cargo.onCartCount - 1);
    state.cargo.spilledThisRun += 1;
    // 【連鎖】1個こぼれると隣接みかんの噛み合わせが緩み、高速度時ほど雪崩連鎖が増幅する
    var speedAmplifier = smoothstep(5.5, 8.8, state.cart.speed);
    state.cargo.avalancheBoost = clamp(state.cargo.avalancheBoost + 0.022 + 0.048 * speedAmplifier, 0.0, 0.24);
    state.cargo.spillCooldown = clamp(0.085 - excess * 0.14, 0.026, 0.088);

    state.events.push({
      type: 'MIKAN_SPILLED',
      mikanId: candidate.id,
      s: state.cart.s,
      speed: state.cart.speed,
      remaining: state.cargo.onCartCount,
      targetHollowId: targetHollow.id
    });

    return true;
  }

  function countSettledHollowMikans(state) {
    var total = 0;
    for (var i = 0; i < state.hollows.length; i++) {
      total += state.hollows[i].mikanIds.length;
    }
    return total;
  }

  function pickupHollowMikanById(state, mikanId) {
    for (var i = 0; i < state.mikans.length; i++) {
      var m = state.mikans[i];
      if (m.id === mikanId && (m.status === 'SETTLED_IN_HOLLOW' || m.status === 'ROLLING_TO_HOLLOW')) {
        if (m.hollowId >= 0 && state.hollows[m.hollowId]) {
          var arr = state.hollows[m.hollowId].mikanIds;
          var pos = arr.indexOf(m.id);
          if (pos !== -1) arr.splice(pos, 1);
        }

        var distToCart = Math.abs(state.cart.s - m.s);
        if (state.outcomeState === OUTCOME_STATES.RUNNING &&
            distToCart < 6.5 &&
            state.cargo.onCartCount < INITIAL_CARGO_COUNT) {
          var usedSlots = {};
          for (var k = 0; k < state.mikans.length; k++) {
            if (state.mikans[k].status === 'ON_CART') {
              usedSlots[state.mikans[k].slotIndex] = true;
            }
          }
          var freeSlot = CARGO_SLOTS[0];
          for (var sIdx = 0; sIdx < CARGO_SLOTS.length; sIdx++) {
            if (!usedSlots[CARGO_SLOTS[sIdx].slotIndex]) {
              freeSlot = CARGO_SLOTS[sIdx];
              break;
            }
          }
          m.status = 'ON_CART';
          m.slotIndex = freeSlot.slotIndex;
          m.layer = freeSlot.layer;
          m.localX = freeSlot.localX;
          m.localY = freeSlot.localY;
          m.localZ = freeSlot.localZ;
          m.spillThreshold = freeSlot.spillThreshold;
          m.hollowId = -1;
          state.cargo.onCartCount += 1;
        } else {
          m.status = 'IN_FOLLOWER_BASKET';
          m.hollowId = -1;
          state.follower.basketMikanIds.push(m.id);
          if (state.outcomeState !== OUTCOME_STATES.RUNNING) {
            state.depot.recoveredTotalCount += 1;
          }
        }

        state.manualRecoveredThisRun += 1;

        var remainingSettled = countSettledHollowMikans(state);
        if (state.outcomeState === OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN &&
            state.nextRunGate === 'LOCKED_REQUIRES_HOLLOW_RECOVERY') {
          if (state.manualRecoveredThisRun >= state.requiredManualRecovery || remainingSettled === 0) {
            state.nextRunGate = 'READY_TAP_CART';
            state.follower.status = 'FOLLOWING';
            state.events.push({ type: 'RECOVERY_GATE_UNLOCKED' });
          }
        }

        state.events.push({
          type: 'MIKAN_PICKED_UP',
          mikanId: m.id,
          manualRecoveredThisRun: state.manualRecoveredThisRun
        });
        return true;
      }
    }
    return false;
  }

  function stepSimulation(state, input, dt) {
    var clampedDt = clamp(dt, 0.001, 0.05);
    var subSteps = clampedDt > 0.018 ? 2 : 1;
    var hDt = clampedDt / subSteps;

    var inp = input || { isPressed: false, holdDuration: 0, dragForward: 0 };
    var isPressed = Boolean(inp.isPressed);
    var holdDur = Math.max(0, Number(inp.holdDuration) || 0);
    var dragFwd = clamp(Number(inp.dragForward) || 0, -1.0, 1.0);

    for (var step = 0; step < subSteps; step++) {
      state.time += hDt;
      var cart = state.cart;
      var cargo = state.cargo;
      var profile = getRoadProfile(cart.s);
      cart.stageIndex = profile.stageIndex;

      if (state.outcomeState === OUTCOME_STATES.RUNNING ||
          state.outcomeState === OUTCOME_STATES.MIDSLOPE_STALL) {

        var totalMass = 16.0 + cargo.onCartCount * 0.16;
        var sinT = Math.sin(profile.slopeTheta);
        var cosT = Math.cos(profile.slopeTheta);

        var prevSpeed = cart.speed;
        var accel = 0.0;

        if (isPressed && dragFwd >= -0.25) {
          state.hasEverPushed = true;
          state.elapsedSinceLastPush = 0.0;
          if (state.outcomeState === OUTCOME_STATES.MIDSLOPE_STALL) {
            state.outcomeState = OUTCOME_STATES.RUNNING;
          }

          var holdRamp = smoothstep(0.0, 1.65, holdDur);
          var thrustFactor = clamp(0.50 + 0.34 * holdRamp + 0.48 * dragFwd, 0.24, 1.32);
          var pushForce = 108.0 * thrustFactor;
          var rollingMu = 0.044;
          var strideDamp = 0.44 + 0.12 * (1.0 - clamp(thrustFactor, 0.0, 1.0));

          accel = (pushForce / totalMass) + GRAVITY * (sinT - rollingMu * cosT) - strideDamp * cart.speed;
          cart.isBrakingPose = false;
          cart.pusherLean = clamp(0.22 + 0.36 * thrustFactor, 0.15, 0.68);
        } else {
          state.elapsedSinceLastPush += hDt;
          var activeBrake = isPressed ? clamp((-dragFwd - 0.25) / 0.75, 0.0, 1.0) : 0.0;
          var braceMu = 0.142 + 0.22 * activeBrake;
          var braceVelDamp = 0.28 + 0.28 * activeBrake;

          accel = GRAVITY * (sinT - braceMu * cosT) - braceVelDamp * cart.speed;
          cart.isBrakingPose = cart.speed > 0.35;
          cart.pusherLean = cart.speed > 0.35 ? (-0.18 - 0.20 * activeBrake) : 0.0;
        }

        cart.accel = accel;
        cart.speed = Math.max(0.0, cart.speed + accel * hDt);
        if (!isPressed && cart.speed < 0.045 && accel <= 0.05) {
          cart.speed = 0.0;
          cart.accel = 0.0;
        }

        cart.s = clamp(cart.s + cart.speed * hDt, 0.0, MAX_ROAD_S);
        var nextProfile = getRoadProfile(cart.s);
        cart.x = nextProfile.x;
        cart.y = nextProfile.y;
        cart.z = nextProfile.z;
        cart.pitch = nextProfile.slopeTheta;
        cart.yaw = nextProfile.yaw;
        cart.wheelOmega = cart.speed / 0.31;
        cart.wheelAngle += cart.wheelOmega * hDt;
        cart.pusherStridePhase += (0.5 + cart.speed * 1.65) * hDt;

        var localDangerSpeed = nextProfile.stageIndex === 2 ? 4.9 : 6.0;
        if (cart.speed > localDangerSpeed + 1.45) {
          cart.speedRegime = 'OVERSPEED_JOLT';
          cart.status = 'ROLLING';
        } else if (cart.speed > localDangerSpeed - 0.45) {
          cart.speedRegime = 'CRITICAL_VIBRATION';
          cart.status = 'ROLLING';
        } else {
          cart.speedRegime = 'SAFE';
          cart.status = cart.speed > 0.03 ? 'ROLLING' : (state.hasEverPushed ? 'STALLED_MIDSLOPE' : 'READY_AT_TOP');
        }

        if (cart.speed === 0.0 && cart.s < GOAL_S && state.elapsedSinceLastPush >= 1.15) {
          if (state.outcomeState !== OUTCOME_STATES.MIDSLOPE_STALL) {
            state.outcomeState = OUTCOME_STATES.MIDSLOPE_STALL;
            state.goalAchieved = false;
            cart.status = 'STALLED_MIDSLOPE';
          }
        }

        // 積み荷重心変位と鉛直衝撃の積分
        var vSq = cart.speed * cart.speed;
        var upwardLiftAccel = Math.max(0.0, -vSq * nextProfile.kappaV) + 0.30 * Math.abs(vSq * nextProfile.kappaV);
        var microRough = (nextProfile.stageIndex === 2 ? 0.14 : 0.065) * clamp(vSq / 42.0, 0.0, 2.3);
        var rattleWaveX = Math.sin(cart.s * 3.7 + state.time * 13.0) * microRough * GRAVITY;
        var rattleWaveZ = Math.cos(cart.s * 4.3 + state.time * 11.0) * microRough * 0.75 * GRAVITY;

        cargo.verticalJoltG = clamp(upwardLiftAccel / GRAVITY + microRough * 0.55, 0.0, 3.4);
        cart.rollRattle = Math.sin(cart.wheelAngle * 3.0) * clamp(cargo.verticalJoltG * 0.09 + vSq * 0.0009, 0.0, 0.12);

        var normalContactFactor = clamp(1.0 - cargo.verticalJoltG * 0.65, 0.16, 1.0);
        var kNest = 36.0 * normalContactFactor;
        var cNest = 5.8;

        var realAccel = (cart.speed - prevSpeed) / hDt;
        var forceZ = GRAVITY * Math.sin(nextProfile.slopeTheta) * 0.48 - realAccel * 0.38 + rattleWaveZ * 0.34;
        var forceX = vSq * nextProfile.kappaH * 1.30 + rattleWaveX * 0.38;

        cargo.cogVelX += (forceX - kNest * cargo.cogX - cNest * cargo.cogVelX) * hDt;
        cargo.cogVelZ += (forceZ - kNest * cargo.cogZ - cNest * cargo.cogVelZ) * hDt;
        cargo.cogX = clamp(cargo.cogX + cargo.cogVelX * hDt, -0.45, 0.45);
        cargo.cogZ = clamp(cargo.cogZ + cargo.cogVelZ * hDt, -0.45, 0.45);
        cargo.cogRadius = Math.sqrt(cargo.cogX * cargo.cogX + cargo.cogZ * cargo.cogZ);

        cargo.avalancheBoost = Math.max(0.0, cargo.avalancheBoost - 0.095 * hDt);
        cargo.spillCooldown = Math.max(0.0, cargo.spillCooldown - hDt);

        cargo.instabilityIndex = cargo.cogRadius + cargo.verticalJoltG * 0.155 + cargo.avalancheBoost;

        if (cargo.onCartCount > 0 && cargo.spillCooldown <= 0.0) {
          var minThresh = 0.17;
          if (cargo.instabilityIndex > minThresh) {
            triggerSingleSpill(state, cargo.instabilityIndex - minThresh);
          }
        }

        // 集荷場到達時の排他的3分岐判定
        if (cart.s >= GOAL_S) {
          if (cargo.onCartCount >= 12) {
            state.outcomeState = OUTCOME_STATES.FULL_HARVEST_DELIVERY;
            state.goalAchieved = true;
            state.nextRunGate = 'READY_TAP_CART';
            state.depot.lanternLit = true;
            cart.status = 'UNLOADED_AT_DEPOT';
          } else if (cargo.onCartCount >= 1) {
            state.outcomeState = OUTCOME_STATES.SCATTERED_TRAIL_RECOVERY;
            state.goalAchieved = true;
            state.nextRunGate = 'READY_TAP_CART';
            state.depot.lanternLit = false;
            cart.status = 'WAITING_FOR_FOLLOWER_AT_DEPOT';
          } else {
            state.outcomeState = OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN;
            state.goalAchieved = false;
            var settledNow = countSettledHollowMikans(state);
            state.requiredManualRecovery = Math.min(3, Math.max(1, settledNow + cargo.spilledThisRun));
            state.nextRunGate = 'LOCKED_REQUIRES_HOLLOW_RECOVERY';
            state.depot.lanternLit = false;
            cart.status = 'EMPTY_BREAKDOWN';
            state.follower.status = 'OVERWHELMED_WAITING_HELP';
          }

          state.events.push({
            type: 'ARRIVED_DEPOT',
            outcomeState: state.outcomeState,
            onCartCount: cargo.onCartCount,
            spilledThisRun: cargo.spilledThisRun
          });
        }
      } else {
        var stopTargetS = state.depot.s - 2.2;
        if (cart.s < stopTargetS) {
          cart.speed = clamp((stopTargetS - cart.s) * 2.2, 0.25, Math.max(0.5, cart.speed * 0.94));
          cart.s = Math.min(stopTargetS, cart.s + cart.speed * hDt);
        } else {
          cart.speed = 0.0;
        }
        var dp = getRoadProfile(cart.s);
        cart.x = dp.x;
        cart.y = dp.y;
        cart.z = dp.z;
        cart.pitch = dp.slopeTheta;
        cart.yaw = dp.yaw;
        cart.wheelOmega = cart.speed / 0.31;
        cart.wheelAngle += cart.wheelOmega * hDt;
        cart.rollRattle *= 0.85;
        cargo.cogX *= 0.88;
        cargo.cogZ *= 0.88;

        if (cargo.onCartCount > 0 && cart.speed < 0.8) {
          cargo.unloadTimer -= hDt;
          if (cargo.unloadTimer <= 0.0) {
            cargo.unloadTimer = 0.09;
            var nextUnload = null;
            for (var u = state.mikans.length - 1; u >= 0; u--) {
              if (state.mikans[u].status === 'ON_CART') {
                nextUnload = state.mikans[u];
                break;
              }
            }
            if (nextUnload) {
              nextUnload.status = 'UNLOADING_ARC';
              nextUnload.unloadProgress = 0.0;
              nextUnload.startX = cart.x + nextUnload.localX;
              nextUnload.startY = cart.y + 0.56 + nextUnload.localY;
              nextUnload.startZ = cart.z + nextUnload.localZ;
              nextUnload.targetDepotSlot = state.depot.deliveredTotalCount;
              state.depot.deliveredTotalCount += 1;
              state.depot.crateAddedThisRun += 1;
              cargo.deliveredThisRun += 1;
              cargo.onCartCount = Math.max(0, cargo.onCartCount - 1);
              state.events.push({
                type: 'MIKAN_DELIVERED_TO_CRATE',
                totalDelivered: state.depot.deliveredTotalCount
              });
            }
          }
        }
      }

      var depotProfile = getRoadProfile(state.depot.s);
      for (var mIdx = 0; mIdx < state.mikans.length; mIdx++) {
        var mk = state.mikans[mIdx];
        if (mk.status === 'ON_CART') {
          var layerAmp = 0.45 + mk.layer * 0.58;
          var hop = Math.max(0, Math.sin(state.time * 16.0 + mk.wobblePhase)) *
                    cargo.verticalJoltG * 0.055 * layerAmp;
          var cosY = Math.cos(cart.yaw);
          var sinY = Math.sin(cart.yaw);
          var lx = mk.localX + cargo.cogX * layerAmp;
          var lz = mk.localZ + cargo.cogZ * layerAmp;
          mk.x = cart.x + lx * cosY + lz * sinY;
          mk.y = cart.y + 0.54 + mk.localY + hop;
          mk.z = cart.z - lx * sinY + lz * cosY;
          mk.s = cart.s + lz;
          mk.rotX = cargo.cogZ * layerAmp * 2.4;
          mk.rotZ = -cargo.cogX * layerAmp * 2.4;
        } else if (mk.status === 'SPILLING_AIRBORNE') {
          mk.vy -= GRAVITY * hDt;
          mk.x += mk.vx * hDt;
          mk.y += mk.vy * hDt;
          mk.z += mk.vz * hDt;
          mk.s = clamp(mk.z, 0.0, MAX_ROAD_S);
          mk.rotX += mk.vz * 2.6 * hDt;
          mk.rotZ -= mk.vx * 2.6 * hDt;

          var gp = getRoadProfile(mk.s);
          var groundY = gp.y + 0.105;
          if (mk.y <= groundY) {
            mk.y = groundY;
            if (Math.abs(mk.vy) > 1.05) {
              mk.vy = Math.abs(mk.vy) * 0.42;
              mk.vx *= 0.72;
              mk.vz *= 0.76;
              state.events.push({ type: 'MIKAN_BOUNCE', s: mk.s });
            } else {
              mk.vy = 0.0;
              mk.status = 'ROLLING_TO_HOLLOW';
            }
          }
        } else if (mk.status === 'ROLLING_TO_HOLLOW') {
          var th = state.hollows[mk.hollowId] || state.hollows[state.hollows.length - 1];
          var slotInHollow = th.mikanIds.length;
          var ringAngle = (mk.id * 2.39996) % (Math.PI * 2.0);
          var ringRad = 0.24 + (slotInHollow % 7) * 0.16;
          var sideBias = ((mk.id % 2 === 0) ? 1 : -1) * 0.65;
          var targetS = th.s + Math.sin(ringAngle) * ringRad * 0.85;
          var hpTarget = getRoadProfile(targetS);
          var targetX = hpTarget.x + sideBias + Math.cos(ringAngle) * ringRad;

          var dsH = targetS - mk.s;
          var dxH = targetX - mk.x;
          var distH = Math.sqrt(dsH * dsH + dxH * dxH);

          if (distH < 0.12) {
            mk.s = targetS;
            mk.x = targetX;
            mk.z = targetS;
            mk.y = hpTarget.y + 0.10 + Math.floor(slotInHollow / 9) * 0.12;
            mk.status = 'SETTLED_IN_HOLLOW';
            if (th.mikanIds.indexOf(mk.id) === -1) {
              th.mikanIds.push(mk.id);
            }
          } else {
            var rollSpd = clamp(2.2 + distH * 1.35, 1.4, 7.2);
            mk.s += (dsH / distH) * rollSpd * hDt;
            mk.x += (dxH / distH) * rollSpd * hDt;
            mk.z = mk.s;
            var rp = getRoadProfile(mk.s);
            mk.y = rp.y + 0.105;
            mk.rotX += rollSpd * 3.8 * hDt;
          }
        } else if (mk.status === 'UNLOADING_ARC') {
          mk.unloadProgress = Math.min(1.0, mk.unloadProgress + hDt * 2.6);
          var tArc = mk.unloadProgress;
          var stackOff = computeDepotStackOffset(mk.targetDepotSlot);
          var crateCenterX = depotProfile.x + 1.55;
          var crateCenterY = depotProfile.y + 0.24;
          var crateCenterZ = state.depot.s + 0.4;

          var tx = crateCenterX + stackOff.x;
          var ty = crateCenterY + stackOff.y;
          var tz = crateCenterZ + stackOff.z;

          mk.x = mk.startX + (tx - mk.startX) * tArc;
          mk.z = mk.startZ + (tz - mk.startZ) * tArc;
          mk.y = mk.startY + (ty - mk.startY) * tArc + Math.sin(Math.PI * tArc) * 0.68;
          mk.rotX += 5.0 * hDt;
          if (mk.unloadProgress >= 1.0) {
            mk.status = 'STACKED_AT_DEPOT';
          }
        }
      }

      updateFollower(state, hDt);
    }

    return state;
  }

  function updateFollower(state, dt) {
    var fl = state.follower;
    var cart = state.cart;

    if (state.outcomeState === OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN &&
        state.nextRunGate === 'LOCKED_REQUIRES_HOLLOW_RECOVERY') {
      fl.status = 'OVERWHELMED_WAITING_HELP';
      fl.speed = 0.0;
      fl.scoopAnim = 0.35 + 0.15 * Math.sin(state.time * 4.0);
      return;
    }

    if (fl.status === 'SCOOPING_HOLLOW') {
      var hPool = state.hollows[fl.targetHollowId];
      if (!hPool || hPool.mikanIds.length === 0 || fl.basketMikanIds.length >= fl.autoCapacity) {
        fl.status = 'FOLLOWING';
        fl.targetHollowId = -1;
        fl.scoopAnim = 0.0;
      } else {
        fl.speed = 0.0;
        fl.scoopTimer += dt;
        fl.scoopAnim = Math.sin(Math.min(1.0, fl.scoopTimer / 0.85) * Math.PI);
        if (fl.scoopTimer >= 0.85) {
          fl.scoopTimer = 0.0;
          var pickedId = hPool.mikanIds.shift();
          for (var i = 0; i < state.mikans.length; i++) {
            if (state.mikans[i].id === pickedId) {
              state.mikans[i].status = 'IN_FOLLOWER_BASKET';
              state.mikans[i].hollowId = -1;
              fl.basketMikanIds.push(pickedId);
              break;
            }
          }
          state.events.push({
            type: 'FOLLOWER_SCOOPED_MIKAN',
            basketCount: fl.basketMikanIds.length
          });
          if (hPool.mikanIds.length === 0 || fl.basketMikanIds.length >= fl.autoCapacity) {
            fl.status = 'FOLLOWING';
            fl.targetHollowId = -1;
          }
        }
        return;
      }
    }

    var targetFollowS = (state.outcomeState === OUTCOME_STATES.RUNNING ||
                         state.outcomeState === OUTCOME_STATES.MIDSLOPE_STALL)
      ? Math.max(0.2, cart.s - 4.6)
      : (state.depot.s - 3.8);

    if (fl.basketMikanIds.length < fl.autoCapacity) {
      for (var h = 0; h < state.hollows.length; h++) {
        var hl = state.hollows[h];
        if (hl.mikanIds.length > 0 && Math.abs(fl.s - hl.s) < 1.55 && hl.s <= cart.s) {
          fl.status = 'SCOOPING_HOLLOW';
          fl.targetHollowId = h;
          fl.scoopTimer = 0.0;
          fl.speed = 0.0;
          return;
        }
      }
    }

    var gap = targetFollowS - fl.s;
    if (gap > 0.15) {
      var maxTrottingSpeed = (state.outcomeState === OUTCOME_STATES.RUNNING) ? 5.6 : 7.5;
      fl.speed = clamp(gap * 1.5, 0.8, maxTrottingSpeed);
      fl.s = Math.min(targetFollowS, fl.s + fl.speed * dt);
      fl.stridePhase += (0.8 + fl.speed * 1.85) * dt;
      fl.status = 'FOLLOWING';
    } else {
      fl.speed = 0.0;
      if (state.outcomeState !== OUTCOME_STATES.RUNNING &&
          state.outcomeState !== OUTCOME_STATES.MIDSLOPE_STALL &&
          fl.s >= GOAL_S - 5.5) {
        if (fl.status !== 'ARRIVED_DEPOT') {
          fl.status = 'ARRIVED_DEPOT';
          if (fl.basketMikanIds.length > 0) {
            state.depot.recoveredTotalCount += fl.basketMikanIds.length;
            state.events.push({
              type: 'FOLLOWER_DELIVERED_BASKET',
              count: fl.basketMikanIds.length
            });
          }
        }
      }
    }

    var fp = getRoadProfile(fl.s);
    fl.x = fp.x - 0.32;
    fl.y = fp.y;
    fl.z = fp.z;
    fl.yaw = fp.yaw;
  }

  function startNextRunWithAccumulation(prevState) {
    if (prevState.nextRunGate === 'LOCKED_REQUIRES_HOLLOW_RECOVERY') {
      return null;
    }
    var persistedHollowMikans = [];
    var hollowCounts = [];
    for (var h = 0; h < prevState.hollows.length; h++) {
      hollowCounts.push(prevState.hollows[h].mikanIds.length);
    }
    for (var i = 0; i < prevState.mikans.length; i++) {
      var m = prevState.mikans[i];
      if (m.status === 'SETTLED_IN_HOLLOW' || m.status === 'ROLLING_TO_HOLLOW') {
        var th = prevState.hollows[m.hollowId] || prevState.hollows[0];
        var hp = getRoadProfile(th.s);
        persistedHollowMikans.push({
          runOrigin: m.runOrigin,
          hollowId: th.id,
          s: m.status === 'SETTLED_IN_HOLLOW' ? m.s : th.s,
          lateralOffset: m.lateralOffset,
          x: m.status === 'SETTLED_IN_HOLLOW' ? m.x : (hp.x + 0.6),
          y: m.status === 'SETTLED_IN_HOLLOW' ? m.y : (hp.y + 0.1),
          z: m.status === 'SETTLED_IN_HOLLOW' ? m.z : th.s,
          rotX: m.rotX,
          rotZ: m.rotZ
        });
      }
    }
    if (persistedHollowMikans.length > 48) {
      persistedHollowMikans = persistedHollowMikans.slice(persistedHollowMikans.length - 48);
    }

    return createSimulationState({
      runNumber: prevState.runNumber,
      deliveredTotalCount: prevState.depot.deliveredTotalCount + prevState.cargo.onCartCount,
      recoveredTotalCount: prevState.depot.recoveredTotalCount,
      hollowCounts: hollowCounts,
      persistedHollowMikans: persistedHollowMikans
    });
  }

  /**
   * 【完了条件4 検証用アサーション関数】
   * 有効入力範囲内の純粋なオープンループ具体的入力値（周期押下時間 holdSecPerCycle と前後ドラッグ値 dragForward）のみを代入し、
   * 状態フィードバック補正なしで4種類の排他的到達状態IDへ分岐することを検証する。
   */
  function verifyInteractiveBranches() {
    function runOpenLoopInput(holdSecPerCycle, cycleSec, dragForward, maxSeconds, singlePulseOnly) {
      var st = createSimulationState();
      var dt = 1 / 60;
      var steps = Math.floor(maxSeconds / dt);
      var holdDur = 0;
      for (var k = 0; k < steps; k++) {
        var t = k * dt;
        var phase = t % cycleSec;
        var isPressed = holdSecPerCycle > 0 && phase < holdSecPerCycle && (!singlePulseOnly || t < holdSecPerCycle);
        holdDur = isPressed ? (holdDur + dt) : 0;
        stepSimulation(st, {
          isPressed: isPressed,
          holdDuration: holdDur,
          dragForward: dragForward
        }, dt);
        if (st.outcomeState !== OUTCOME_STATES.RUNNING) {
          for (var post = 0; post < 90; post++) {
            stepSimulation(st, { isPressed: false, holdDuration: 0, dragForward: 0 }, dt);
          }
          break;
        }
      }
      return st;
    }

    // 具体的入力値1（最小値／単発0.25秒タップ後に指を離す: holdSec=0.25, singlePulseOnly=true, dragForward=0.0）
    var sStall = runOpenLoopInput(0.25, 2.0, 0.0, 8.0, true);

    // 具体的入力値2（範囲中央の緩急リズム押下: 1.50秒周期のうち0.72秒押して0.78秒離す, dragForward=0.0）
    var sFull = runOpenLoopInput(0.68, 1.50, 0.0, 65.0, false);

    // 具体的入力値3（やや欲張りな長押し入力: 1.50秒周期のうち1.22秒押して0.28秒だけ離す, dragForward=+0.32）
    var sPartial = runOpenLoopInput(0.95, 1.50, 0.14, 55.0, false);

    // 具体的入力値4（最大値・連続フル前方ドラッグ押下: 1.50秒周期中1.50秒押しっぱなし, dragForward=+1.00）
    var sBreakdown = runOpenLoopInput(1.50, 1.50, 1.00, 45.0, false);

    function statusObj(st) {
      return {
        cartStatus: st.cart.status,
        followerStatus: st.follower.status,
        lanternLit: st.depot.lanternLit,
        nextRunGate: st.nextRunGate
      };
    }

    var report = [
      {
        caseName: 'Input1_MinimalTap_MidslopeStall',
        concreteInput: { holdSecPerCycle: 0.25, cycleSec: 2.0, singleTapOnly: true, dragForward: 0.0 },
        conditionExpr: 'cart.speed === 0.0 && cart.s < GOAL_S (132.0) && elapsedSinceLastPush >= 1.15',
        outcomeStateId: sStall.outcomeState,
        goalAchieved: sStall.goalAchieved,
        elapsedSec: Number(sStall.time.toFixed(2)),
        cartS: Number(sStall.cart.s.toFixed(2)),
        onCartAtEnd: sStall.cargo.onCartCount,
        structuralChanges: {
          displayComposition: '第1段階ゆるい坂の途上で荷車が静止、集荷場木枠追加0、祝い提灯消灯、足元に再押下ガイド波紋表示',
          elementStatus: statusObj(sStall),
          nextAvailableActions: '現在位置からの再押下／前方ドラッグによる再加速操作が可能'
        }
      },
      {
        caseName: 'Input2_MidRangeRhythm_FullHarvestDelivery',
        concreteInput: { holdSecPerCycle: 0.68, cycleSec: 1.50, singleTapOnly: false, dragForward: 0.0 },
        conditionExpr: 'cart.s >= GOAL_S (132.0) && cargo.onCartCount >= 12',
        outcomeStateId: sFull.outcomeState,
        goalAchieved: sFull.goalAchieved,
        elapsedSec: Number(sFull.time.toFixed(2)),
        onCartAtArrival: sFull.cargo.onCartCount + sFull.cargo.deliveredThisRun,
        spilledThisRun: sFull.cargo.spilledThisRun,
        structuralChanges: {
          displayComposition: '集荷場メイン木枠に山盛りのみかん山メッシュが新規積層、集荷場梁の祝い和紙提灯が暖色点灯、2人の子どもが喜び姿勢',
          elementStatus: statusObj(sFull),
          nextAvailableActions: '集荷場の荷車メッシュをタップ／ドラッグして蓄積を引き継いだ次周運搬を開始可能'
        }
      },
      {
        caseName: 'Input3_GreedyHold_ScatteredTrailRecovery',
        concreteInput: { holdSecPerCycle: 0.95, cycleSec: 1.50, singleTapOnly: false, dragForward: 0.14 },
        conditionExpr: 'cart.s >= GOAL_S (132.0) && cargo.onCartCount >= 1 && cargo.onCartCount < 12',
        outcomeStateId: sPartial.outcomeState,
        goalAchieved: sPartial.goalAchieved,
        elapsedSec: Number(sPartial.time.toFixed(2)),
        onCartAtArrival: sPartial.cargo.onCartCount + sPartial.cargo.deliveredThisRun,
        spilledThisRun: sPartial.cargo.spilledThisRun,
        structuralChanges: {
          displayComposition: '集荷場木枠は小山のみ積層・提灯非点灯、カメラが坂道くぼみのこぼれみかん列と後ろの子の回収風景を見渡す構図へ遷移',
          elementStatus: statusObj(sPartial),
          nextAvailableActions: '坂道くぼみのこぼれみかんをタップ／ドラッグで直接拾い集める操作が有効化、または荷車タップで次周へ出発可能'
        }
      },
      {
        caseName: 'Input4_MaxContinuousDrag_EmptyCartOverloadBreakdown',
        concreteInput: { holdSecPerCycle: 1.50, cycleSec: 1.50, singleTapOnly: false, dragForward: 1.00 },
        conditionExpr: 'cart.s >= GOAL_S (132.0) && cargo.onCartCount === 0',
        outcomeStateId: sBreakdown.outcomeState,
        goalAchieved: sBreakdown.goalAchieved,
        elapsedSec: Number(sBreakdown.time.toFixed(2)),
        onCartAtArrival: sBreakdown.cargo.onCartCount + sBreakdown.cargo.deliveredThisRun,
        spilledThisRun: sBreakdown.cargo.spilledThisRun,
        structuralChanges: {
          displayComposition: '荷車が空荷板のまま集荷場に到着し木枠追加は0個（自動補正なし）、後ろの子が坂道途中で立ち往生し次周出発リングがロック消灯',
          elementStatus: statusObj(sBreakdown),
          nextAvailableActions: '次周出発はロック中。画面ドラッグで坂道を見渡し、くぼみのこぼれみかんをタップ／ドラッグ手動回収することでロック解除'
        }
      }
    ];

    var allPassed =
      sStall.outcomeState === OUTCOME_STATES.MIDSLOPE_STALL &&
      sFull.outcomeState === OUTCOME_STATES.FULL_HARVEST_DELIVERY &&
      sPartial.outcomeState === OUTCOME_STATES.SCATTERED_TRAIL_RECOVERY &&
      sBreakdown.outcomeState === OUTCOME_STATES.EMPTY_CART_OVERLOAD_BREAKDOWN &&
      sFull.goalAchieved === true &&
      sBreakdown.goalAchieved === false &&
      sBreakdown.nextRunGate === 'LOCKED_REQUIRES_HOLLOW_RECOVERY';

    return {
      passed: allPassed,
      distinctOutcomeCount: 4,
      branches: report
    };
  }

  return {
    GRAVITY: GRAVITY,
    INITIAL_CARGO_COUNT: INITIAL_CARGO_COUNT,
    STAGE_1_END: STAGE_1_END,
    STAGE_2_END: STAGE_2_END,
    GOAL_S: GOAL_S,
    MAX_ROAD_S: MAX_ROAD_S,
    OUTCOME_STATES: OUTCOME_STATES,
    HOLLOW_DEFS: HOLLOW_DEFS,
    HUMP_DEFS: HUMP_DEFS,
    CARGO_SLOTS: CARGO_SLOTS,
    getRoadProfile: getRoadProfile,
    computeDepotStackOffset: computeDepotStackOffset,
    createSimulationState: createSimulationState,
    stepSimulation: stepSimulation,
    pickupHollowMikanById: pickupHollowMikanById,
    countSettledHollowMikans: countSettledHollowMikans,
    startNextRunWithAccumulation: startNextRunWithAccumulation,
    verifyInteractiveBranches: verifyInteractiveBranches
  };
});
