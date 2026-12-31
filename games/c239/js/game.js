/**
 * js/game.js
 * 「けんじゃの たまご」メインゲームループ・状態伝播エンジン・タップ＆ドラッグ吸着操作・
 * 透視投影オービット＆視差カメラ・決定論的3分岐検証モジュール
 */
(function (global) {
  'use strict';

  var ALL_COLORS = ['red', 'blue', 'yellow', 'green', 'purple'];

  /**
   * 描画に依存しない純粋ロジック＆物理シミュレーション検証も可能なコア状態エンジン
   * （実ゲーム描画と window.__verifyInteractiveStates() の両方で同一コードを実行）
   */
  function createGameCore(callbacks) {
    var cb = callbacks || {};
    var physics = global.BalancePhysicsGrowth.createBalancePhysicsEngine(0);

    var state = {
      stageIndex: 0,               // 0:小さな天びん, 1:大きな天びん, 2:玉の色が増えた天びん
      leftPanOrbs: [],             // [{ id, color }]
      rightPanOrbs: [],            // [{ id, color }]
      traySlots: [null, null, null, null, null, null], // 6スロット
      harvestedStones: [],         // 最大18個 [{ slotIndex, tier, color, growthValue }]
      eggState: {
        totalEssence: 0,
        gentleScore: 0,            // 小粒・中粒による穏やか成長蓄積
        viceCrystalScore: 0,       // 大粒結晶による背徳成長蓄積
        scaleFactor: 1.0,
        morphology: 'NASCENT',     // 'NASCENT' | 'PEARL_SMOOTH' | 'CRYSTAL_CROWNED'
        crownSpursActive: 0,
        dominantColor: 'yellow'
      },
      matchingLockTimer: 0.0,      // 同色3個吸着消滅アニメーション中タイマー
      pendingMatchClear: null,     // { side, orbIds, color }
      spillLockTimer: 0.0,         // こぼれ落ち破綻クールダウン中（皿投入ロック）
      lastOutcomeId: 'STATE_IDLE_EQUILIBRIUM',
      nextOrbUid: 1,
      rngState: 2463534242
    };

    function nextRand() {
      var x = state.rngState >>> 0;
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      state.rngState = x >>> 0;
      return (state.rngState >>> 0) / 4294967296.0;
    }

    function activePalette() {
      var cfg = physics.getStageConfig();
      return ALL_COLORS.slice(0, cfg.colorCount);
    }

    function makeOrbData(color) {
      return { id: 'orb_' + (state.nextOrbUid++), color: color };
    }

    function countColorsAll() {
      var counts = { red: 0, blue: 0, yellow: 0, green: 0, purple: 0 };
      var i;
      for (i = 0; i < state.leftPanOrbs.length; i++) counts[state.leftPanOrbs[i].color]++;
      for (i = 0; i < state.rightPanOrbs.length; i++) counts[state.rightPanOrbs[i].color]++;
      for (i = 0; i < state.traySlots.length; i++) {
        if (state.traySlots[i]) counts[state.traySlots[i].color]++;
      }
      return counts;
    }

    function pickSmartOrbColor() {
      var pal = activePalette();
      var counts = countColorsAll();
      // 盤面＋控え台で3つそろう色が1つも無い場合は、2個ある色を優先補充して手詰まりを防ぐ
      var hasTrioPossible = false;
      var pairCandidates = [];
      for (var i = 0; i < pal.length; i++) {
        var c = pal[i];
        if (counts[c] >= 3) hasTrioPossible = true;
        if (counts[c] === 2 || counts[c] === 1) pairCandidates.push(c);
      }
      if (!hasTrioPossible && pairCandidates.length > 0) {
        return pairCandidates[Math.floor(nextRand() * pairCandidates.length)];
      }
      return pal[Math.floor(nextRand() * pal.length)];
    }

    function refillTray() {
      var spawned = [];
      for (var i = 0; i < state.traySlots.length; i++) {
        if (!state.traySlots[i]) {
          var orb = makeOrbData(pickSmartOrbColor());
          state.traySlots[i] = orb;
          spawned.push({ slotIndex: i, orb: orb });
        }
      }
      if (spawned.length > 0 && cb.onTraySpawned) {
        cb.onTraySpawned(spawned);
      }
    }

    function populateBalancedStarterPans() {
      state.leftPanOrbs = [];
      state.rightPanOrbs = [];
      var pal = activePalette();
      var cA = pal[0]; // red
      var cB = pal[2 % pal.length]; // yellow
      var cC = pal[1 % pal.length]; // blue

      // 初期状態：左右とも3個ずつ（3 = 3 の完全水平）かつ、控えの赤または黄を1個乗せれば即3つそろって傾く配置
      state.leftPanOrbs.push(makeOrbData(cA), makeOrbData(cA), makeOrbData(cC));
      state.rightPanOrbs.push(makeOrbData(cB), makeOrbData(cB), makeOrbData(cC));

      // 控えトレイ最初の2枠に確実に cA と cB を含める
      state.traySlots = [
        makeOrbData(cA),
        makeOrbData(cB),
        null, null, null, null
      ];
      refillTray();
      if (cb.onBoardResetOrStageInit) {
        cb.onBoardResetOrStageInit(state);
      }
    }

    function initTrial(seed) {
      state.rngState = (seed || 2463534242) >>> 0;
      state.stageIndex = 0;
      state.harvestedStones = [];
      state.eggState = {
        totalEssence: 0,
        gentleScore: 0,
        viceCrystalScore: 0,
        scaleFactor: 1.0,
        morphology: 'NASCENT',
        crownSpursActive: 0,
        dominantColor: 'yellow'
      };
      state.matchingLockTimer = 0.0;
      state.pendingMatchClear = null;
      state.spillLockTimer = 0.0;
      state.lastOutcomeId = 'STATE_IDLE_EQUILIBRIUM';
      physics.setStage(0);
      populateBalancedStarterPans();
    }

    function getPanColorWeights() {
      var w = { red: 0, blue: 0, yellow: 0, green: 0, purple: 0 };
      var i;
      for (i = 0; i < state.leftPanOrbs.length; i++) w[state.leftPanOrbs[i].color] += 1;
      for (i = 0; i < state.rightPanOrbs.length; i++) w[state.rightPanOrbs[i].color] += 1;
      return w;
    }

    function getExecutableActions() {
      if (state.spillLockTimer > 0) {
        return ['WAIT_SPILL_RECOVERY_SETTLE', 'ORBIT_CAMERA', 'FLIP_HOURGLASS'];
      }
      var acts = ['DRAG_ORB_TO_PAN', 'TAP_ORB_SELECT', 'ORBIT_CAMERA', 'FLIP_HOURGLASS'];
      if (physics.state.hasSeedCore) {
        acts.push('TAP_CRYSTAL_RIPEN');
      }
      if (state.eggState.morphology === 'CRYSTAL_CROWNED') {
        acts.push('TAP_EGG_CROWN_HARMONIC');
      } else {
        acts.push('TAP_EGG_PEARL_CHIME');
      }
      return acts;
    }

    function findMatchTrio(panList) {
      var byColor = {};
      for (var i = 0; i < panList.length; i++) {
        var o = panList[i];
        if (!byColor[o.color]) byColor[o.color] = [];
        byColor[o.color].push(o);
        if (byColor[o.color].length === 3) {
          return { color: o.color, orbs: byColor[o.color] };
        }
      }
      return null;
    }

    /**
     * 入力座標 (dropX, dropZ) からドロップ先ゾーンを評価（緩やかな吸着範囲）
     */
    function evaluateDropZoneFromCoords(dropX, dropZ, armSpan, panRadius) {
      var span = armSpan || (state.stageIndex === 0 ? 1.54 : (state.stageIndex === 1 ? 1.98 : 2.22));
      var pRad = (panRadius || 0.62) + 0.78; // 見た目より一回り以上広い吸着半径

      var distL = Math.hypot(dropX - (-span), dropZ - 0.12);
      var distR = Math.hypot(dropX - span, dropZ - 0.12);

      if (dropZ > 1.05 && Math.abs(dropX) < 2.65) {
        // 控え玉トレイ領域
        var slotXs = [-1.75, -1.05, -0.35, 0.35, 1.05, 1.75];
        var bestSlot = 0;
        var bestD = 999;
        for (var i = 0; i < slotXs.length; i++) {
          var d = Math.abs(dropX - slotXs[i]);
          if (d < bestD) { bestD = d; bestSlot = i; }
        }
        return { zone: 'tray', trayIndex: bestSlot, distance: bestD };
      }
      if (distL <= pRad && distL <= distR) {
        return { zone: 'left', distance: distL };
      }
      if (distR <= pRad) {
        return { zone: 'right', distance: distR };
      }
      return { zone: 'none', distance: Math.min(distL, distR) };
    }

    function removeOrbFromSource(orbId) {
      var i;
      for (i = 0; i < state.traySlots.length; i++) {
        if (state.traySlots[i] && state.traySlots[i].id === orbId) {
          var o = state.traySlots[i];
          state.traySlots[i] = null;
          return { from: 'tray', index: i, orb: o };
        }
      }
      for (i = 0; i < state.leftPanOrbs.length; i++) {
        if (state.leftPanOrbs[i].id === orbId) {
          return { from: 'left', index: i, orb: state.leftPanOrbs.splice(i, 1)[0] };
        }
      }
      for (i = 0; i < state.rightPanOrbs.length; i++) {
        if (state.rightPanOrbs[i].id === orbId) {
          return { from: 'right', index: i, orb: state.rightPanOrbs.splice(i, 1)[0] };
        }
      }
      return null;
    }

    /**
     * プレイヤーの玉ドロップ入力を評価して状態遷移を実行
     */
    function applyOrbDropInput(orbId, dropX, dropZ, armSpan, panRadius) {
      if (state.spillLockTimer > 0 || state.matchingLockTimer > 0) {
        return { accepted: false, reason: 'LOCKED' };
      }

      var target = evaluateDropZoneFromCoords(dropX, dropZ, armSpan, panRadius);
      if (target.zone === 'none') {
        return { accepted: false, reason: 'OUT_OF_ZONE' };
      }

      var cfg = physics.getStageConfig();

      // 移動元を特定（まだ削除しない）
      var srcType = null, srcIdx = -1, orbObj = null;
      var i;
      for (i = 0; i < state.traySlots.length; i++) {
        if (state.traySlots[i] && state.traySlots[i].id === orbId) {
          srcType = 'tray'; srcIdx = i; orbObj = state.traySlots[i]; break;
        }
      }
      if (!orbObj) {
        for (i = 0; i < state.leftPanOrbs.length; i++) {
          if (state.leftPanOrbs[i].id === orbId) {
            srcType = 'left'; srcIdx = i; orbObj = state.leftPanOrbs[i]; break;
          }
        }
      }
      if (!orbObj) {
        for (i = 0; i < state.rightPanOrbs.length; i++) {
          if (state.rightPanOrbs[i].id === orbId) {
            srcType = 'right'; srcIdx = i; orbObj = state.rightPanOrbs[i]; break;
          }
        }
      }
      if (!orbObj) return { accepted: false, reason: 'ORB_NOT_FOUND' };
      if (srcType === target.zone && target.zone !== 'tray') {
        return { accepted: false, reason: 'SAME_PAN' };
      }

      if (target.zone === 'left' || target.zone === 'right') {
        var destPan = target.zone === 'left' ? state.leftPanOrbs : state.rightPanOrbs;
        var sameColorOnPan = 0;
        for (i = 0; i < destPan.length; i++) {
          if (destPan[i].color === orbObj.color) sameColorOnPan++;
        }
        var willMatchThree = sameColorOnPan >= 2;
        // 皿の最大容量チェック（ただし3つそろって即消滅する場合は投入可能、または過負荷4個目で限界角破綻を試す場合は物理こぼれ落ちへ渡す）
        if (!willMatchThree && destPan.length >= cfg.maxPanOrbs + 1) {
          if (cb.onPanCapacityBounce) cb.onPanCapacityBounce(target.zone, orbObj);
          return { accepted: false, reason: 'PAN_CAPACITY_FULL' };
        }

        removeOrbFromSource(orbId);
        destPan.push(orbObj);
        physics.applyPanDropImpulse(target.zone, 0.11);
        refillTray();

        if (cb.onOrbMoved) cb.onOrbMoved(orbObj, srcType, target.zone);

        // 同色3個吸着チェック（要素Aの状態変化 → 3個吸着消滅発火）
        var trio = findMatchTrio(destPan);
        if (trio) {
          var ids = [trio.orbs[0].id, trio.orbs[1].id, trio.orbs[2].id];
          state.matchingLockTimer = 0.22;
          state.pendingMatchClear = { side: target.zone, orbIds: ids, color: trio.color };
          if (cb.onMatchSnapStart) cb.onMatchSnapStart(target.zone, trio.orbs, trio.color);
        }
        return { accepted: true, zone: target.zone, matched: !!trio };
      }

      if (target.zone === 'tray') {
        if (srcType === 'tray') return { accepted: false, reason: 'SAME_TRAY' };
        var tIdx = target.trayIndex;
        var existingTrayOrb = state.traySlots[tIdx];
        removeOrbFromSource(orbId);
        if (existingTrayOrb) {
          // 皿の玉と控え台の玉を入れ替え（詰み防止の柔軟な調整）
          var srcPan = srcType === 'left' ? state.leftPanOrbs : state.rightPanOrbs;
          srcPan.push(existingTrayOrb);
          state.traySlots[tIdx] = orbObj;
          if (cb.onOrbSwappedWithTray) cb.onOrbSwappedWithTray(orbObj, existingTrayOrb, srcType, tIdx);
          var swapTrio = findMatchTrio(srcPan);
          if (swapTrio) {
            state.matchingLockTimer = 0.22;
            state.pendingMatchClear = {
              side: srcType,
              orbIds: [swapTrio.orbs[0].id, swapTrio.orbs[1].id, swapTrio.orbs[2].id],
              color: swapTrio.color
            };
            if (cb.onMatchSnapStart) cb.onMatchSnapStart(srcType, swapTrio.orbs, swapTrio.color);
          }
        } else {
          state.traySlots[tIdx] = orbObj;
          if (cb.onOrbMoved) cb.onOrbMoved(orbObj, srcType, 'tray', tIdx);
        }
        return { accepted: true, zone: 'tray' };
      }

      return { accepted: false, reason: 'UNHANDLED' };
    }

    function executePendingMatchClear() {
      if (!state.pendingMatchClear) return;
      var pm = state.pendingMatchClear;
      var pan = pm.side === 'left' ? state.leftPanOrbs : state.rightPanOrbs;
      var removed = [];
      for (var i = pan.length - 1; i >= 0; i--) {
        if (pm.orbIds.indexOf(pan[i].id) !== -1) {
          removed.push(pan.splice(i, 1)[0]);
        }
      }
      state.pendingMatchClear = null;
      physics.applyPanDropImpulse(pm.side === 'left' ? 'right' : 'left', 0.14);
      if (cb.onMatchCleared) cb.onMatchCleared(pm.side, removed, pm.color);
    }

    function ensurePansNotBarrenWhenIdle() {
      if (
        !physics.state.hasSeedCore &&
        state.matchingLockTimer <= 0 &&
        state.spillLockTimer <= 0 &&
        state.leftPanOrbs.length === 0 &&
        state.rightPanOrbs.length === 0
      ) {
        var pal = activePalette();
        var c1 = pal[Math.floor(nextRand() * pal.length)];
        var c2 = pal[Math.floor(nextRand() * pal.length)];
        var cShared = pal[(pal.indexOf(c1) + 1) % pal.length];
        state.leftPanOrbs.push(makeOrbData(c1), makeOrbData(cShared));
        state.rightPanOrbs.push(makeOrbData(c2), makeOrbData(cShared));
        if (cb.onStarterPairReplenished) {
          cb.onStarterPairReplenished(state.leftPanOrbs, state.rightPanOrbs);
        }
      }
    }

    function applyHarvestToAccumulations(harvest) {
      if (state.harvestedStones.length >= 18) {
        // 全18枠満杯後もタマゴへのエッセンス注入は継続
      }
      var slotIdx = Math.min(17, state.harvestedStones.length);
      var stoneRecord = {
        slotIndex: slotIdx,
        tier: harvest.tier,
        color: harvest.dominantColor,
        growthValue: harvest.growthValue,
        tiltDuration: harvest.tiltDuration
      };
      if (state.harvestedStones.length < 18) {
        state.harvestedStones.push(stoneRecord);
      }

      // タマゴの成長と形態分岐更新（蓄積②）
      state.eggState.totalEssence += harvest.growthValue;
      state.eggState.dominantColor = harvest.dominantColor;
      if (harvest.tier === 3) {
        state.eggState.viceCrystalScore += 3;
        state.eggState.crownSpursActive = Math.min(6, state.eggState.crownSpursActive + 2);
      } else if (harvest.tier === 2) {
        state.eggState.gentleScore += 1.5;
        state.eggState.viceCrystalScore += 1;
        state.eggState.crownSpursActive = Math.min(6, state.eggState.crownSpursActive + 1);
      } else {
        state.eggState.gentleScore += 2.0;
      }

      state.eggState.scaleFactor = Math.min(1.52, 1.0 + state.harvestedStones.length * 0.026 + (harvest.tier - 1) * 0.015);

      if (state.eggState.viceCrystalScore >= 2.5 && state.eggState.viceCrystalScore >= state.eggState.gentleScore) {
        state.eggState.morphology = 'CRYSTAL_CROWNED';
      } else {
        state.eggState.morphology = 'PEARL_SMOOTH';
      }

      // 排他的到達状態IDの記録
      if (harvest.tier >= 3) {
        state.lastOutcomeId = 'STATE_HARVEST_CRYSTAL_CROWN';
      } else if (harvest.tier === 2) {
        state.lastOutcomeId = 'STATE_HARVEST_POLYHEDRON_GEM';
      } else {
        state.lastOutcomeId = 'STATE_HARVEST_PEBBLE_GENTLE';
      }

      if (cb.onStoneHarvested) {
        cb.onStoneHarvested(stoneRecord, state.eggState, state.lastOutcomeId);
      }

      // 段階昇格チェック（核の指示文どおり：下段4枠完了→第2段階「大きな天びん」、中段6枠＝累計10枠完了→第3段階「玉の色が増えた天びん」）
      var totalCount = state.harvestedStones.length;
      if (state.stageIndex === 0 && totalCount >= 4) {
        advanceToStage(1);
      } else if (state.stageIndex === 1 && totalCount >= 10) {
        advanceToStage(2);
      } else {
        ensurePansNotBarrenWhenIdle();
      }
    }

    function advanceToStage(newStageIdx) {
      state.stageIndex = newStageIdx;
      physics.setStage(newStageIdx);
      populateBalancedStarterPans();
      if (cb.onStageUpgraded) {
        cb.onStageUpgraded(newStageIdx, state);
      }
    }

    function handleSpillShatter(spillEvent) {
      // 自動補正なしの目標不成立状態：重い側の皿から玉がこぼれ落ち、育てかけの原石核も霧散する
      var heavyPan = spillEvent.spillSide === 'right' ? state.rightPanOrbs : state.leftPanOrbs;
      var lightPan = spillEvent.spillSide === 'right' ? state.leftPanOrbs : state.rightPanOrbs;

      var targetRemain = Math.min(heavyPan.length, lightPan.length);
      var spillCount = Math.max(2, heavyPan.length - targetRemain);
      var spilledOrbs = heavyPan.splice(Math.max(0, heavyPan.length - spillCount), spillCount);

      physics.resetCrystalGrowth();
      // こぼれ落ち反動で竿が跳ね返る
      physics.state.omega = (spillEvent.spillSide === 'right' ? -0.35 : 0.35);
      state.spillLockTimer = 1.15;
      state.lastOutcomeId = 'STATE_OVERLOAD_SPILL_SHATTER';

      if (cb.onSpillShatter) {
        cb.onSpillShatter(spillEvent.spillSide, spilledOrbs, spillEvent);
      }
    }

    function step(dt) {
      if (state.matchingLockTimer > 0) {
        state.matchingLockTimer -= dt;
        if (state.matchingLockTimer <= 0) {
          state.matchingLockTimer = 0;
          executePendingMatchClear();
        }
      }

      if (state.spillLockTimer > 0) {
        state.spillLockTimer = Math.max(0, state.spillLockTimer - dt);
        if (state.spillLockTimer === 0) {
          ensurePansNotBarrenWhenIdle();
        }
      }

      var prevTier = physics.state.stoneTier;
      var locked = state.matchingLockTimer > 0 || state.spillLockTimer > 0;
      var res = physics.step(
        dt,
        state.leftPanOrbs.length,
        state.rightPanOrbs.length,
        getPanColorWeights(),
        locked
      );

      if (physics.state.stoneTier > prevTier && cb.onStoneTierChanged) {
        cb.onStoneTierChanged(physics.state.stoneTier, physics.state.dominantColor);
      }

      if (res.event === 'HARVEST_STONE') {
        applyHarvestToAccumulations(res);
      } else if (res.event === 'SPILL_SHATTER') {
        handleSpillShatter(res);
      }

      return res;
    }

    return {
      state: state,
      physics: physics,
      initTrial: initTrial,
      evaluateDropZoneFromCoords: evaluateDropZoneFromCoords,
      applyOrbDropInput: applyOrbDropInput,
      tapRipenPulse: function () {
        if (state.spillLockTimer > 0 || state.matchingLockTimer > 0) return { pulsed: false };
        return physics.applyRipenTapPulse(getPanColorWeights());
      },
      getExecutableActions: getExecutableActions,
      step: step
    };
  }

  /**
   * 【インタラクティブ実装の完了条件 検証関数】
   * 有効入力範囲内の3つの異なる具体的入力値を実際の状態遷移・物理計算エンジンに代入し、
   * 3種類の排他的な到達状態IDと表示要素・論理ステータス・次操作の構造変化を検証する。
   */
  function verifyInteractiveStates() {
    var results = [];

    // ケース1：短期傾斜＋即水平復帰入力（左皿 dropX=-1.54 で赤3個消滅 → 1.40秒保持 → 右皿 dropX=+1.54 で黄3個消滅）
    (function () {
      var core = createGameCore();
      core.initTrial(1001);
      var redTrayOrb = core.state.traySlots[0];   // color: 'red'
      var yellowTrayOrb = core.state.traySlots[1]; // color: 'yellow'

      var r1 = core.applyOrbDropInput(redTrayOrb.id, -1.54, 0.12, 1.54, 0.58);
      // 0.25s マッチ消滅 + 1.40s 短期傾斜育成
      for (var i = 0; i < 100; i++) core.step(1 / 60);
      var gBeforeLevel = core.physics.state.growthValue;

      var r2 = core.applyOrbDropInput(yellowTrayOrb.id, 1.54, 0.12, 1.54, 0.58);
      for (var j = 0; j < 140; j++) core.step(1 / 60);

      results.push({
        caseName: 'CASE_1_QUICK_REBALANCE_PEBBLE',
        concreteInput: { firstDropX: -1.54, secondDropX: 1.54, dropZ: 0.12, tiltHoldSeconds: 1.40 },
        triggerCondition: 'massLeft === massRight && |theta| <= 0.045 && |omega| <= 0.095 && 0.18 <= growthValue < 1.15',
        outcomeStateId: core.state.lastOutcomeId,
        growthAtRebalance: +gBeforeLevel.toFixed(3),
        structuralChanges: {
          shelfStoneCount: core.state.harvestedStones.length,
          harvestedStoneTier: core.state.harvestedStones[0] ? core.state.harvestedStones[0].tier : 0,
          eggMorphology: core.state.eggState.morphology,
          crownSpursActive: core.state.eggState.crownSpursActive,
          nextExecutableActions: core.getExecutableActions()
        },
        passed: (
          r1.accepted && r2.accepted &&
          core.state.lastOutcomeId === 'STATE_HARVEST_PEBBLE_GENTLE' &&
          core.state.harvestedStones.length === 1 &&
          core.state.harvestedStones[0].tier === 1 &&
          core.state.eggState.morphology === 'PEARL_SMOOTH'
        )
      });
    })();

    // ケース2：限界寸前の深傾維持＋熟成タップからの水平復帰入力（右皿へ異色玉追加 dropX=+1.54 で |dM|=3 警告域維持 5.2秒 → 水平復帰）
    (function () {
      var core = createGameCore();
      core.initTrial(1001);
      var redTrayOrb = core.state.traySlots[0];
      var yellowTrayOrb = core.state.traySlots[1];

      // 左皿の赤3個を消して massLeft=1, massRight=3
      core.applyOrbDropInput(redTrayOrb.id, -1.54, 0.12, 1.54, 0.58);
      for (var i = 0; i < 45; i++) core.step(1 / 60);

      // さらに控え台から黄以外の玉（赤または青）を右皿へ1個積んで massLeft=1, massRight=4 (|dM|=3 警告域ギリギリ)
      var nonYellowOrb = null;
      for (var s = 0; s < core.state.traySlots.length; s++) {
        if (core.state.traySlots[s] && core.state.traySlots[s].color !== 'yellow' && core.state.traySlots[s].id !== yellowTrayOrb.id) {
          nonYellowOrb = core.state.traySlots[s];
          break;
        }
      }
      if (!nonYellowOrb) {
        // 万一全て黄なら青を生成セット
        core.state.traySlots[2] = { id: 'orb_brink_blue', color: 'blue' };
        nonYellowOrb = core.state.traySlots[2];
      }
      core.applyOrbDropInput(nonYellowOrb.id, 1.54, 0.12, 1.54, 0.58);

      // 5.2秒間深い傾きを維持＋能動熟成タップ2回
      for (var k = 0; k < 312; k++) {
        if (k === 90 || k === 180) core.tapRipenPulse();
        core.step(1 / 60);
      }
      var gPeak = core.physics.state.growthValue;

      // 右皿の黄3個を消滅させて massLeft=1, massRight=2 とし、左皿へ1個乗せて massLeft=2, massRight=2 で水平復帰
      core.applyOrbDropInput(yellowTrayOrb.id, 1.54, 0.12, 1.54, 0.58);
      for (var m = 0; m < 25; m++) core.step(1 / 60);

      // 左皿の既存色（blue）と3個揃わない玉を左皿へ1個追加して 2 === 2 に釣り合わせる
      var balancerOrb = null;
      var leftColor = core.state.leftPanOrbs[0] ? core.state.leftPanOrbs[0].color : '';
      for (var t = 0; t < core.state.traySlots.length; t++) {
        if (core.state.traySlots[t]) {
          balancerOrb = core.state.traySlots[t];
          if (balancerOrb.color !== leftColor) break;
        }
      }
      core.applyOrbDropInput(balancerOrb.id, -1.54, 0.12, 1.54, 0.58);
      for (var n = 0; n < 150; n++) core.step(1 / 60);

      results.push({
        caseName: 'CASE_2_BRINK_TILT_GRAND_CRYSTAL',
        concreteInput: { firstDropX: -1.54, brinkLoadDropX: 1.54, ripenTaps: 2, tiltHoldSeconds: 5.20, rebalanceDropX: -1.54 },
        triggerCondition: 'massLeft === massRight && |theta| <= 0.045 && |omega| <= 0.095 && growthValue >= 2.40',
        outcomeStateId: core.state.lastOutcomeId,
        growthAtRebalance: +gPeak.toFixed(3),
        structuralChanges: {
          shelfStoneCount: core.state.harvestedStones.length,
          harvestedStoneTier: core.state.harvestedStones[0] ? core.state.harvestedStones[0].tier : 0,
          eggMorphology: core.state.eggState.morphology,
          crownSpursActive: core.state.eggState.crownSpursActive,
          nextExecutableActions: core.getExecutableActions()
        },
        passed: (
          core.state.lastOutcomeId === 'STATE_HARVEST_CRYSTAL_CROWN' &&
          core.state.harvestedStones.length === 1 &&
          core.state.harvestedStones[0].tier === 3 &&
          core.state.eggState.morphology === 'CRYSTAL_CROWNED' &&
          core.state.eggState.crownSpursActive >= 2
        )
      });
    })();

    // ケース3：片皿への過負荷積み増し入力（自動補正なしの目標不成立状態：限界角超過による玉こぼれ落ち＆原石核霧散破綻）
    (function () {
      var core = createGameCore();
      core.initTrial(1001);
      var redTrayOrb = core.state.traySlots[0];

      // 左皿の赤3個を消滅させて massLeft=1, massRight=3
      core.applyOrbDropInput(redTrayOrb.id, -1.54, 0.12, 1.54, 0.58);
      for (var i = 0; i < 35; i++) core.step(1 / 60);

      // 左皿に残った1個（青）まで右皿 dropX=+1.58 へ移して massLeft=0, massRight=4 (|dM|=4 過負荷!)
      var lastLeftOrb = core.state.leftPanOrbs[0];
      core.applyOrbDropInput(lastLeftOrb.id, 1.58, 0.12, 1.54, 0.58);

      var spillDetected = false;
      for (var j = 0; j < 90; j++) {
        var ev = core.step(1 / 60);
        if (ev.event === 'SPILL_SHATTER') {
          spillDetected = true;
          break;
        }
      }

      results.push({
        caseName: 'CASE_3_OVERLOAD_SPILL_SHATTER_FAILURE',
        concreteInput: { firstDropX: -1.54, transferLeftToRightDropX: 1.58, dropZ: 0.12, massDiff: 4 },
        triggerCondition: '|theta| >= cfg.spillAngle (0.485)',
        outcomeStateId: core.state.lastOutcomeId,
        structuralChanges: {
          shelfStoneCount: core.state.harvestedStones.length,
          crystalGrowthResetTo: core.physics.state.growthValue,
          panInputLockedDuringCooldown: core.state.spillLockTimer > 0,
          nextExecutableActions: core.getExecutableActions()
        },
        passed: (
          spillDetected &&
          core.state.lastOutcomeId === 'STATE_OVERLOAD_SPILL_SHATTER' &&
          core.state.harvestedStones.length === 0 &&
          core.physics.state.growthValue === 0 &&
          core.state.spillLockTimer > 0
        )
      });
    })();

    var allPassed = results.every(function (r) { return r.passed; });
    return { allPassed: allPassed, branches: results };
  }

  // ===== Three.js 3Dブラウザ実行部 =====
  function startBrowserGame() {
    if (typeof document === 'undefined' || typeof THREE === 'undefined') return;
    var container = document.getElementById('canvas-host');
    if (!container) return;

    var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1b1626, 0.0145);

    var camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 150);

    // ライティング：斜め窓からの主光（影生成）＋暖色工房ランプ＋落ち着いた空地面半球光
    var hemiLight = new THREE.HemisphereLight(0x8aa4d6, 0x3a261c, 0.52);
    scene.add(hemiLight);

    var keyLight = new THREE.DirectionalLight(0xffe6c2, 1.42);
    keyLight.position.set(-5.8, 8.6, 5.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 1.0;
    keyLight.shadow.camera.far = 26.0;
    keyLight.shadow.camera.left = -6.5;
    keyLight.shadow.camera.right = 6.5;
    keyLight.shadow.camera.top = 6.0;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0x7c9eff, 0.58);
    rimLight.position.set(4.5, 5.0, -6.5);
    scene.add(rimLight);

    var lampLightL = new THREE.PointLight(0xffad5c, 0.65, 11.0);
    lampLightL.position.set(-4.6, 3.2, 1.8);
    scene.add(lampLightL);

    var textures = global.KenjaTextures.createAllProceduralTextures();
    var world = global.KenjaModels.createWorldModels(scene, textures);
    var audio = global.KenjaAudio.createAlchemyAudio();

    // 実在メッシュ管理マップ
    var orbMeshMap = {};          // orb.id -> THREE.Group
    var orbLocalOffsets = {};     // orb.id -> { x, z, vx, vz } 皿上の磁力クラスタ座標
    var shelfStoneMeshes = [];
    var activeCrystalMesh = null;
    var activeCrystalTierRendered = -1;
    var activeCrystalColorRendered = '';

    // 飛翔・破片・エッセンス演出配列
    var flyingHarvestStones = []; // 結晶座 -> 棚スロットへの3D放物線飛翔
    var essenceStreams = [];      // 結晶座/石 -> タマゴへの光雫ストリーム
    var fallingSpillOrbs = [];    // 限界角超過で皿からこぼれ落ちる玉
    var particleBursts = [];      // 3つそろえ消滅＆原石砕け散り粒子

    var hoveredZoneRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.64, 0.024, 12, 36),
      world.mats.alignmentJewel.clone()
    );
    hoveredZoneRing.rotation.x = Math.PI * 0.5;
    hoveredZoneRing.visible = false;
    scene.add(hoveredZoneRing);

    var eggWobblePhase = 0.0;
    var eggWobbleAmp = 0.0;
    var hourglassTargetRotZ = 0.0;
    var stageTransitionPulse = 0.0;

    function spawnBurstParticles(worldPos, colorId, count, isShatter) {
      var pal = world.COLOR_PALETTE[colorId] || world.COLOR_PALETTE.yellow;
      var geo = isShatter ? new THREE.OctahedronGeometry(0.065, 0) : new THREE.SphereGeometry(0.048, 10, 8);
      var mat = world.mats.orbCoreMaterials[colorId] || world.mats.orbCoreMaterials.yellow;
      for (var i = 0; i < count; i++) {
        var m = new THREE.Mesh(geo, mat);
        m.position.copy(worldPos);
        var ang = (i / count) * Math.PI * 2.0 + Math.random() * 0.5;
        var spd = (isShatter ? 1.8 : 1.3) + Math.random() * 1.4;
        scene.add(m);
        particleBursts.push({
          mesh: m,
          vel: new THREE.Vector3(Math.cos(ang) * spd, 1.2 + Math.random() * 1.6, Math.sin(ang) * spd),
          life: 0.65 + Math.random() * 0.25,
          maxLife: 0.85,
          gravity: isShatter ? 5.8 : 2.2
        });
      }
    }

    function spawnEssenceStream(fromPos, toPos, colorId, tier) {
      var count = 8 + tier * 5;
      var mat = world.mats.orbCoreMaterials[colorId] || world.mats.orbCoreMaterials.yellow;
      var geo = new THREE.SphereGeometry(0.052 + tier * 0.01, 12, 10);
      for (var i = 0; i < count; i++) {
        var m = new THREE.Mesh(geo, mat);
        m.position.copy(fromPos);
        m.visible = false;
        scene.add(m);
        essenceStreams.push({
          mesh: m,
          p0: fromPos.clone(),
          p2: toPos.clone(),
          delay: i * 0.035,
          t: 0.0,
          speed: 1.35,
          arcHeight: 1.1 + (i % 3) * 0.25
        });
      }
    }

    function ensureOrbMesh(orb) {
      if (!orbMeshMap[orb.id]) {
        var m = world.createOrbMesh(orb.color);
        m.userData.orbId = orb.id;
        scene.add(m);
        orbMeshMap[orb.id] = m;
        var jitterAng = (orb.id.charCodeAt(orb.id.length - 1) * 2.1);
        orbLocalOffsets[orb.id] = {
          x: Math.cos(jitterAng) * 0.16,
          z: Math.sin(jitterAng) * 0.16
        };
      }
      return orbMeshMap[orb.id];
    }

    function clearAllOrbMeshes() {
      var ids = Object.keys(orbMeshMap);
      for (var i = 0; i < ids.length; i++) {
        scene.remove(orbMeshMap[ids[i]]);
      }
      orbMeshMap = {};
      orbLocalOffsets = {};
    }

    function syncAllBoardMeshes(gameState) {
      var activeIds = {};
      var i, o;
      for (i = 0; i < gameState.leftPanOrbs.length; i++) {
        o = gameState.leftPanOrbs[i];
        activeIds[o.id] = true;
        ensureOrbMesh(o);
      }
      for (i = 0; i < gameState.rightPanOrbs.length; i++) {
        o = gameState.rightPanOrbs[i];
        activeIds[o.id] = true;
        ensureOrbMesh(o);
      }
      for (i = 0; i < gameState.traySlots.length; i++) {
        o = gameState.traySlots[i];
        if (o) {
          activeIds[o.id] = true;
          ensureOrbMesh(o);
        }
      }
      var existing = Object.keys(orbMeshMap);
      for (i = 0; i < existing.length; i++) {
        var eid = existing[i];
        if (!activeIds[eid]) {
          scene.remove(orbMeshMap[eid]);
          delete orbMeshMap[eid];
          delete orbLocalOffsets[eid];
        }
      }
    }

    function clearShelfVisuals() {
      for (var i = 0; i < shelfStoneMeshes.length; i++) {
        scene.remove(shelfStoneMeshes[i]);
      }
      shelfStoneMeshes = [];
    }

    function updateEggVisuals(eggState) {
      var s = eggState.scaleFactor;
      world.eggPivot.scale.set(s, s, s);
      var pal = world.COLOR_PALETTE[eggState.dominantColor] || world.COLOR_PALETTE.yellow;
      world.eggPointLight.color.setHex(pal.lightHex);
      world.eggPointLight.intensity = 0.55 + Math.min(1.1, eggState.totalEssence * 0.08);

      if (eggState.morphology === 'CRYSTAL_CROWNED') {
        world.eggCrystalCrownGroup.visible = true;
        world.eggPearlHaloGroup.visible = eggState.gentleScore >= 2.0;
        var cMat = world.mats.crystalMaterials[eggState.dominantColor] || world.mats.crystalMaterials.yellow;
        for (var i = 0; i < world.crownSpireMeshes.length; i++) {
          world.crownSpireMeshes[i].material = cMat;
        }
        for (var f = 0; f < world.flankCrystalGroups.length; f++) {
          var fg = world.flankCrystalGroups[f];
          fg.group.visible = f < eggState.crownSpursActive;
          if (fg.group.visible) {
            fg.meshes[0].material = cMat;
            fg.meshes[1].material = cMat;
          }
        }
        world.mats.eggShell.emissive.setHex(pal.emissive);
        world.mats.eggShell.emissiveIntensity = 0.48;
      } else if (eggState.morphology === 'PEARL_SMOOTH') {
        world.eggPearlHaloGroup.visible = true;
        world.eggCrystalCrownGroup.visible = eggState.crownSpursActive > 0;
        for (var f2 = 0; f2 < world.flankCrystalGroups.length; f2++) {
          world.flankCrystalGroups[f2].group.visible = f2 < eggState.crownSpursActive;
        }
        world.mats.eggShell.emissive.setHex(0x4a3520);
        world.mats.eggShell.emissiveIntensity = 0.34;
      } else {
        world.eggPearlHaloGroup.visible = false;
        world.eggCrystalCrownGroup.visible = false;
        world.mats.eggShell.emissive.setHex(0x2a180c);
        world.mats.eggShell.emissiveIntensity = 0.22;
      }
    }

    var core = createGameCore({
      onBoardResetOrStageInit: function (gs) {
        syncAllBoardMeshes(gs);
      },
      onTraySpawned: function (spawned) {
        for (var i = 0; i < spawned.length; i++) {
          var m = ensureOrbMesh(spawned[i].orb);
          var sock = world.traySocketPositions[spawned[i].slotIndex];
          m.position.set(sock.x, sock.y + 0.55, sock.z + 0.35);
        }
      },
      onOrbMoved: function (orb, fromZone, toZone) {
        audio.playOrbPlace(toZone === 'left' ? core.state.leftPanOrbs.length : core.state.rightPanOrbs.length);
      },
      onOrbSwappedWithTray: function () {
        audio.playOrbPlace(2);
      },
      onPanCapacityBounce: function () {
        audio.playOrbPick();
      },
      onMatchSnapStart: function (side, trioOrbs, colorId) {
        audio.playMatchSnap();
      },
      onMatchCleared: function (side, removedOrbs, colorId) {
        var panGrp = side === 'left' ? world.panLeftGroup : world.panRightGroup;
        var burstPos = new THREE.Vector3();
        panGrp.getWorldPosition(burstPos);
        burstPos.y += 0.22;
        spawnBurstParticles(burstPos, colorId, 16, false);
        for (var i = 0; i < removedOrbs.length; i++) {
          var oid = removedOrbs[i].id;
          if (orbMeshMap[oid]) {
            scene.remove(orbMeshMap[oid]);
            delete orbMeshMap[oid];
            delete orbLocalOffsets[oid];
          }
        }
      },
      onStarterPairReplenished: function () {
        syncAllBoardMeshes(core.state);
      },
      onStoneTierChanged: function (newTier) {
        audio.playTierUp(newTier);
      },
      onStoneHarvested: function (stoneRecord, eggState) {
        audio.playHarvestLevel(stoneRecord.tier);
        var seatPos = new THREE.Vector3();
        world.crystalCoreAnchor.getWorldPosition(seatPos);

        // 結晶座から奥の18枠飾り棚へ石メッシュが飛翔して格納される（蓄積①）
        if (stoneRecord.slotIndex < 18 && shelfStoneMeshes.length < 18) {
          var stoneMesh = world.createPhilosopherStoneMesh(stoneRecord.tier, stoneRecord.color);
          stoneMesh.position.copy(seatPos);
          scene.add(stoneMesh);
          shelfStoneMeshes.push(stoneMesh);
          flyingHarvestStones.push({
            mesh: stoneMesh,
            p0: seatPos.clone(),
            p1: world.shelfSlotWorldPositions[stoneRecord.slotIndex].clone(),
            t: 0.0
          });
        }

        // 同時に光のエッセンスが右脇のタマゴへ注ぎ込まれる（蓄積②）
        var eggTarget = new THREE.Vector3();
        world.eggPivot.getWorldPosition(eggTarget);
        eggTarget.y += 0.65 * eggState.scaleFactor;
        spawnEssenceStream(seatPos, eggTarget, stoneRecord.color, stoneRecord.tier);

        eggWobbleAmp = 0.14 + stoneRecord.tier * 0.04;
        updateEggVisuals(eggState);
      },
      onStageUpgraded: function (newStageIdx, gs) {
        audio.playStageUpgrade();
        stageTransitionPulse = 1.0;
        world.rebuildScaleForStage(newStageIdx);
        clearAllOrbMeshes();
        syncAllBoardMeshes(gs);
      },
      onSpillShatter: function (spillSide, spilledOrbs) {
        audio.playSpillShatter();
        var panGrp = spillSide === 'right' ? world.panRightGroup : world.panLeftGroup;
        var panPos = new THREE.Vector3();
        panGrp.getWorldPosition(panPos);
        var dirSign = spillSide === 'right' ? 1.0 : -1.0;

        for (var i = 0; i < spilledOrbs.length; i++) {
          var oid = spilledOrbs[i].id;
          var m = orbMeshMap[oid];
          if (m) {
            delete orbMeshMap[oid];
            delete orbLocalOffsets[oid];
            if (m.userData.aoMesh) m.userData.aoMesh.visible = false;
            fallingSpillOrbs.push({
              mesh: m,
              vel: new THREE.Vector3(dirSign * (1.4 + i * 0.55), 0.9 + i * 0.3, 0.8 + (i % 2) * 0.7),
              life: 1.5
            });
          }
        }

        // 育てかけの原石核が砕け散る演出
        var seatPos = new THREE.Vector3();
        world.crystalCoreAnchor.getWorldPosition(seatPos);
        spawnBurstParticles(seatPos, core.physics.state.dominantColor || 'yellow', 18, true);
      }
    });

    core.initTrial(20261231);
    updateEggVisuals(core.state.eggState);

    // ===== 透視投影オービット＆アクション連動視差カメラ =====
    var camControl = {
      azimuth: 0.0,
      targetAzimuth: 0.0,
      elevation: 0.43,
      targetElevation: 0.43,
      baseRadius: 9.4,
      targetRadius: 9.4,
      lookOffset: new THREE.Vector3(0, 1.18, -0.22)
    };

    // ===== タップ＆ドラッグ入力処理（文字なし・広い当たり判定） =====
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.05);
    var planeHit = new THREE.Vector3();

    var pointerState = {
      isDown: false,
      pointerId: null,
      mode: 'none',       // 'orb' | 'orbit'
      downClientX: 0,
      downClientY: 0,
      movedPixels: 0,
      draggedOrbId: null,
      selectedOrbId: null,
      dragWorldPos: new THREE.Vector3(),
      orbitStartAz: 0,
      orbitStartEl: 0
    };

    function updatePointerNDC(ev) {
      var rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2.0 - 1.0;
      pointerNDC.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2.0 + 1.0;
    }

    function pickNearestOrb() {
      raycaster.setFromCamera(pointerNDC, camera);
      var orbIds = Object.keys(orbMeshMap);
      var meshes = [];
      for (var i = 0; i < orbIds.length; i++) {
        meshes.push(orbMeshMap[orbIds[i]].userData.outerMesh);
      }
      var hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0 && hits[0].object.parent) {
        return hits[0].object.parent.userData.orbId;
      }
      // 緩やかな近接アシスト判定（指が少しずれても最も近い玉を拾う）
      var bestId = null;
      var bestRayDist = 0.44;
      var wp = new THREE.Vector3();
      for (var j = 0; j < orbIds.length; j++) {
        var m = orbMeshMap[orbIds[j]];
        m.getWorldPosition(wp);
        var d = raycaster.ray.distanceToPoint(wp);
        if (d < bestRayDist) {
          bestRayDist = d;
          bestId = orbIds[j];
        }
      }
      return bestId;
    }

    function projectPointerToWorkPlane(planeY) {
      dragPlane.constant = -(planeY !== undefined ? planeY : 1.08);
      raycaster.setFromCamera(pointerNDC, camera);
      if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
        return planeHit.clone();
      }
      return new THREE.Vector3(0, 1.08, 0.5);
    }

    function onPointerDown(ev) {
      audio.unlock();
      if (pointerState.isDown) return;
      updatePointerNDC(ev);

      pointerState.isDown = true;
      pointerState.pointerId = ev.pointerId;
      pointerState.downClientX = ev.clientX;
      pointerState.downClientY = ev.clientY;
      pointerState.movedPixels = 0;

      if (core.state.spillLockTimer <= 0 && core.state.matchingLockTimer <= 0) {
        var pickedOrbId = pickNearestOrb();
        if (pickedOrbId) {
          pointerState.mode = 'orb';
          pointerState.draggedOrbId = pickedOrbId;
          var m = orbMeshMap[pickedOrbId];
          pointerState.dragWorldPos.copy(m.position);
          audio.playOrbPick();
          return;
        }
      }

      // 玉以外の領域ドラッグは3D透視投影オービットカメラ回転
      pointerState.mode = 'orbit';
      pointerState.draggedOrbId = null;
      pointerState.orbitStartAz = camControl.targetAzimuth;
      pointerState.orbitStartEl = camControl.targetElevation;
    }

    function onPointerMove(ev) {
      if (!pointerState.isDown || ev.pointerId !== pointerState.pointerId) return;
      updatePointerNDC(ev);

      var dx = ev.clientX - pointerState.downClientX;
      var dy = ev.clientY - pointerState.downClientY;
      pointerState.movedPixels = Math.hypot(dx, dy);

      if (pointerState.mode === 'orb' && pointerState.draggedOrbId) {
        var wp = projectPointerToWorkPlane(1.25);
        wp.x = Math.max(-3.3, Math.min(3.3, wp.x));
        wp.z = Math.max(-0.9, Math.min(2.3, wp.z));
        pointerState.dragWorldPos.copy(wp);

        // 吸着先リングのプレビュー表示
        var zoneInfo = core.evaluateDropZoneFromCoords(wp.x, wp.z, world.getVisualArmSpan(), world.getPanRadius());
        if (zoneInfo.zone === 'left' || zoneInfo.zone === 'right') {
          var panG = zoneInfo.zone === 'left' ? world.panLeftGroup : world.panRightGroup;
          var pPos = new THREE.Vector3();
          panG.getWorldPosition(pPos);
          hoveredZoneRing.visible = true;
          hoveredZoneRing.scale.setScalar((world.getPanRadius() + 0.08) / 0.64);
          hoveredZoneRing.position.set(pPos.x, pPos.y + 0.08, pPos.z);
        } else if (zoneInfo.zone === 'tray') {
          var sock = world.traySocketPositions[zoneInfo.trayIndex];
          hoveredZoneRing.visible = true;
          hoveredZoneRing.scale.setScalar(0.45);
          hoveredZoneRing.position.set(sock.x, sock.y - 0.12, sock.z);
        } else {
          hoveredZoneRing.visible = false;
        }
      } else if (pointerState.mode === 'orbit') {
        camControl.targetAzimuth = Math.max(-0.82, Math.min(0.82, pointerState.orbitStartAz - dx * 0.0045));
        camControl.targetElevation = Math.max(0.20, Math.min(0.78, pointerState.orbitStartEl + dy * 0.0036));
      }
    }

    function handleSceneTap() {
      raycaster.setFromCamera(pointerNDC, camera);

      // 1. すでに玉がタップ選択中なら、タップした皿または控え台へ移動
      if (pointerState.selectedOrbId && orbMeshMap[pointerState.selectedOrbId]) {
        var tapPos = projectPointerToWorkPlane(1.0);
        var zoneCheck = core.evaluateDropZoneFromCoords(tapPos.x, tapPos.z, world.getVisualArmSpan(), world.getPanRadius());
        if (zoneCheck.zone !== 'none') {
          core.applyOrbDropInput(pointerState.selectedOrbId, tapPos.x, tapPos.z, world.getVisualArmSpan(), world.getPanRadius());
          pointerState.selectedOrbId = null;
          return;
        }
        pointerState.selectedOrbId = null;
      }

      // 2. タマゴのタップ共鳴
      var eggHits = raycaster.intersectObject(world.eggMesh, false);
      if (eggHits.length > 0) {
        eggWobbleAmp = 0.20;
        audio.playEggResonance(
          core.state.eggState.morphology === 'CRYSTAL_CROWNED',
          core.state.harvestedStones.length
        );
        var ePos = new THREE.Vector3();
        world.eggPivot.getWorldPosition(ePos);
        ePos.y += 0.65;
        spawnBurstParticles(ePos, core.state.eggState.dominantColor, 10, false);
        return;
      }

      // 3. 左端の真鍮砂時計タップ（180度回転して最初から別ルートで遊ぶ）
      var hgHits = raycaster.intersectObjects(world.hourglassFlipPivot.children, true);
      if (hgHits.length > 0) {
        hourglassTargetRotZ += Math.PI;
        audio.playStageUpgrade();
        clearShelfVisuals();
        clearAllOrbMeshes();
        world.rebuildScaleForStage(0);
        core.initTrial((Date.now() & 0x7fffffff) || 20261231);
        updateEggVisuals(core.state.eggState);
        return;
      }

      // 4. 傾いている皿または結晶座のタップ → 能動熟成パルス
      var crystalPos = new THREE.Vector3();
      world.crystalSeatGroup.getWorldPosition(crystalPos);
      var panLPos = new THREE.Vector3();
      var panRPos = new THREE.Vector3();
      world.panLeftGroup.getWorldPosition(panLPos);
      world.panRightGroup.getWorldPosition(panRPos);

      if (
        raycaster.ray.distanceToPoint(crystalPos) < 0.72 ||
        raycaster.ray.distanceToPoint(panLPos) < world.getPanRadius() + 0.25 ||
        raycaster.ray.distanceToPoint(panRPos) < world.getPanRadius() + 0.25
      ) {
        var pulseRes = core.tapRipenPulse();
        if (pulseRes.pulsed) {
          var cfg = core.physics.getStageConfig();
          var normT = Math.abs(core.physics.state.theta) / cfg.spillAngle;
          audio.playRipenPulse(normT);
          var cPos = new THREE.Vector3();
          world.crystalCoreAnchor.getWorldPosition(cPos);
          spawnBurstParticles(cPos, core.physics.state.dominantColor, 6, false);
        }
      }
    }

    function onPointerUp(ev) {
      if (!pointerState.isDown || ev.pointerId !== pointerState.pointerId) return;
      hoveredZoneRing.visible = false;

      if (pointerState.mode === 'orb' && pointerState.draggedOrbId) {
        if (pointerState.movedPixels < 12) {
          // 短いタップ：玉を浮遊選択（または選択解除）
          if (pointerState.selectedOrbId === pointerState.draggedOrbId) {
            pointerState.selectedOrbId = null;
          } else {
            pointerState.selectedOrbId = pointerState.draggedOrbId;
          }
        } else {
          // ドラッグ＆ドロップ：離した3D座標で皿・控え台への吸着評価
          core.applyOrbDropInput(
            pointerState.draggedOrbId,
            pointerState.dragWorldPos.x,
            pointerState.dragWorldPos.z,
            world.getVisualArmSpan(),
            world.getPanRadius()
          );
          pointerState.selectedOrbId = null;
        }
      } else if (pointerState.mode === 'orbit' && pointerState.movedPixels < 10) {
        handleSceneTap();
      }

      pointerState.isDown = false;
      pointerState.pointerId = null;
      pointerState.mode = 'none';
      pointerState.draggedOrbId = null;
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    renderer.domElement.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      camControl.targetRadius = Math.max(7.4, Math.min(12.4, camControl.targetRadius + ev.deltaY * 0.004));
    }, { passive: false });

    function onResize() {
      var w = window.innerWidth;
      var h = window.innerHeight;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

    // ===== 皿の上での同色磁力クラスタリングと天びん・原石3D更新 =====
    function updatePanOrbsLayout(panList, panGroup, dt, elapsed) {
      var panWorld = new THREE.Vector3();
      panGroup.getWorldPosition(panWorld);
      var maxR = Math.max(0.18, world.getPanRadius() - 0.25);
      var matchingIds = core.state.pendingMatchClear ? core.state.pendingMatchClear.orbIds : null;

      // 同色玉は互いに引き合い、異色玉は適度に離れる磁力アシストレイアウト
      for (var i = 0; i < panList.length; i++) {
        var oi = panList[i];
        var offI = orbLocalOffsets[oi.id] || (orbLocalOffsets[oi.id] = { x: (i - 1) * 0.14, z: 0.06 * ((i % 2) ? 1 : -1) });
        var fx = -offI.x * 1.4;
        var fz = -offI.z * 1.4;

        for (var j = 0; j < panList.length; j++) {
          if (i === j) continue;
          var oj = panList[j];
          var offJ = orbLocalOffsets[oj.id] || { x: 0, z: 0 };
          var dx = offJ.x - offI.x;
          var dz = offJ.z - offI.z;
          var dist = Math.hypot(dx, dz) || 0.001;
          var nx = dx / dist;
          var nz = dz / dist;

          if (oi.color === oj.color) {
            // 同色はピタッと寄り添う吸着引力（中心距離 0.36m へ収束）
            var targetD = (matchingIds && matchingIds.indexOf(oi.id) !== -1) ? 0.04 : 0.37;
            var pull = (dist - targetD) * (matchingIds ? 18.0 : 7.5);
            fx += nx * pull;
            fz += nz * pull;
          } else if (dist < 0.44) {
            // 異色は重ならないよう反発
            var push = (0.44 - dist) * 12.0;
            fx -= nx * push;
            fz -= nz * push;
          }
        }

        // 警告域では下がっている皿の縁側へ玉がじわりと滑り寄る危うさ予兆
        if (core.physics.state.inWarningZone) {
          var isHeavySide = (panGroup === world.panRightGroup && core.physics.state.theta > 0) ||
                            (panGroup === world.panLeftGroup && core.physics.state.theta < 0);
          if (isHeavySide) {
            var slideDir = panGroup === world.panRightGroup ? 1.0 : -1.0;
            fx += slideDir * core.physics.state.warningTremor * 1.15;
          }
        }

        offI.x += fx * Math.min(0.05, dt);
        offI.z += fz * Math.min(0.05, dt);
        var rad = Math.hypot(offI.x, offI.z);
        if (rad > maxR) {
          offI.x = (offI.x / rad) * maxR;
          offI.z = (offI.z / rad) * maxR;
        }

        var mesh = orbMeshMap[oi.id];
        if (!mesh) continue;
        if (pointerState.draggedOrbId === oi.id && pointerState.movedPixels >= 12) {
          mesh.position.lerp(pointerState.dragWorldPos, 0.42);
          mesh.userData.aoMesh.visible = false;
        } else {
          var lift = (pointerState.selectedOrbId === oi.id) ? (0.38 + Math.sin(elapsed * 6.0) * 0.06) : 0.0;
          var bowlDip = -0.05 * (1.0 - (rad / (maxR + 0.1)));
          var targetPos = new THREE.Vector3(
            panWorld.x + offI.x,
            panWorld.y + 0.21 + bowlDip + lift,
            panWorld.z + offI.z
          );
          mesh.position.lerp(targetPos, 0.34);
          mesh.userData.aoMesh.visible = lift < 0.05;
          mesh.userData.coreMesh.rotation.y += dt * 1.4;
        }
      }
    }

    function updateTrayOrbsLayout(dt, elapsed) {
      for (var i = 0; i < core.state.traySlots.length; i++) {
        var orb = core.state.traySlots[i];
        if (!orb) continue;
        var mesh = orbMeshMap[orb.id];
        if (!mesh) continue;
        var sock = world.traySocketPositions[i];
        if (pointerState.draggedOrbId === orb.id && pointerState.movedPixels >= 12) {
          mesh.position.lerp(pointerState.dragWorldPos, 0.42);
          mesh.userData.aoMesh.visible = false;
        } else {
          var lift = (pointerState.selectedOrbId === orb.id) ? (0.36 + Math.sin(elapsed * 6.0) * 0.06) : 0.0;
          var tPos = new THREE.Vector3(sock.x, sock.y + lift, sock.z);
          mesh.position.lerp(tPos, 0.28);
          mesh.userData.aoMesh.visible = lift < 0.05;
          mesh.userData.coreMesh.rotation.y += dt * 1.1;
        }
      }
    }

    function updateActiveCrystalVisual(dt, elapsed) {
      var ps = core.physics.state;
      if (!ps.hasSeedCore || ps.growthValue <= 0.01) {
        if (activeCrystalMesh) {
          world.crystalCoreAnchor.remove(activeCrystalMesh);
          activeCrystalMesh = null;
          activeCrystalTierRendered = -1;
        }
        world.growthOrbitRing.visible = false;
        world.crystalGlowLight.intensity = 0.0;
        return;
      }

      var displayTier = Math.max(1, ps.stoneTier);
      var domColor = ps.dominantColor || 'yellow';
      if (!activeCrystalMesh || activeCrystalTierRendered !== displayTier || activeCrystalColorRendered !== domColor) {
        if (activeCrystalMesh) world.crystalCoreAnchor.remove(activeCrystalMesh);
        activeCrystalMesh = world.createPhilosopherStoneMesh(displayTier, domColor);
        world.crystalCoreAnchor.add(activeCrystalMesh);
        activeCrystalTierRendered = displayTier;
        activeCrystalColorRendered = domColor;
      }

      var gNorm = Math.min(1.0, ps.growthValue / 2.8);
      var pulse = 1.0 + Math.sin(elapsed * (3.5 + gNorm * 6.0)) * (0.04 + gNorm * 0.05);
      var baseScale = (ps.stoneTier === 0 ? 0.55 : (0.86 + gNorm * 0.36)) * pulse;
      activeCrystalMesh.scale.setScalar(baseScale);
      activeCrystalMesh.rotation.y += dt * (0.9 + gNorm * 2.2);
      activeCrystalMesh.position.y = Math.sin(elapsed * 2.8) * 0.03;

      world.growthOrbitRing.visible = true;
      world.growthOrbitRing.rotation.z += dt * (1.5 + gNorm * 3.5);
      world.growthOrbitRing.scale.setScalar(0.75 + gNorm * 0.45);

      var pal = world.COLOR_PALETTE[domColor] || world.COLOR_PALETTE.yellow;
      world.crystalGlowLight.color.setHex(pal.lightHex);
      world.crystalGlowLight.intensity = 0.45 + gNorm * 1.65;
    }

    var lastTime = performance.now();
    var elapsedTotal = 0.0;

    function animate(now) {
      requestAnimationFrame(animate);
      var dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;
      elapsedTotal += dt;

      core.step(dt);

      var ps = core.physics.state;
      var armSpan = world.getVisualArmSpan();
      var hangH = world.getHangHeight();
      var fulcrumY = world.fulcrumGroup.position.y;

      // 警告域のきしみ微振動
      var tremor = ps.inWarningZone ? Math.sin(elapsedTotal * 44.0) * 0.011 * ps.warningTremor : 0.0;
      var rotZ = -ps.theta + tremor;
      world.beamPivot.rotation.z = rotZ;

      // 左右の皿を竿の先端回転位置から鉛直下向きに懸垂＋二次振り子揺れ
      var cosT = Math.cos(ps.theta);
      var sinT = Math.sin(ps.theta);
      world.panLeftGroup.position.set(-armSpan * cosT, fulcrumY + armSpan * sinT - hangH, 0);
      world.panRightGroup.position.set(armSpan * cosT, fulcrumY - armSpan * sinT - hangH, 0);
      world.panLeftGroup.rotation.z = ps.panSwingLeft + tremor * 1.8;
      world.panRightGroup.rotation.z = ps.panSwingRight - tremor * 1.8;

      // 水平一致宝珠の輝き（|theta| <= 0.045 で白く澄んだ輝き）
      var isLevel = Math.abs(ps.theta) <= 0.045;
      world.mats.alignmentJewel.emissive.setHex(isLevel ? 0xfff4d8 : (ps.inWarningZone ? 0x991818 : 0x2b2218));
      world.mats.alignmentJewel.emissiveIntensity = isLevel ? 1.15 : (ps.inWarningZone ? 0.9 : 0.25);
      world.levelJewelMesh.rotation.y += dt * (isLevel ? 2.4 : 0.7);

      if (world.stage3ArmillaryGroup.visible) {
        world.stage3ArmillaryGroup.children[0].rotation.y += dt * 0.45;
        world.stage3ArmillaryGroup.children[1].rotation.x += dt * 0.32;
      }

      // 玉・原石・水盤・砂時計・タマゴのアニメーション更新
      updatePanOrbsLayout(core.state.leftPanOrbs, world.panLeftGroup, dt, elapsedTotal);
      updatePanOrbsLayout(core.state.rightPanOrbs, world.panRightGroup, dt, elapsedTotal);
      updateTrayOrbsLayout(dt, elapsedTotal);
      updateActiveCrystalVisual(dt, elapsedTotal);

      // 水盤のゆらぎ回転
      textures.waterBasin.map.offset.x = Math.sin(elapsedTotal * 0.35) * 0.03;
      textures.waterBasin.bumpMap.offset.y = Math.cos(elapsedTotal * 0.42) * 0.03;

      // 砂時計のスムーズ反転
      world.hourglassFlipPivot.rotation.z += (hourglassTargetRotZ - world.hourglassFlipPivot.rotation.z) * Math.min(1.0, dt * 8.0);

      // タマゴの呼吸・オーラ回転・タップ揺れ
      if (eggWobbleAmp > 0.001) {
        eggWobblePhase += dt * 18.0;
        eggWobbleAmp *= Math.pow(0.08, dt);
        world.eggPivot.rotation.z = Math.sin(eggWobblePhase) * eggWobbleAmp;
        world.eggPivot.rotation.x = Math.cos(eggWobblePhase * 0.7) * eggWobbleAmp * 0.5;
      } else {
        world.eggPivot.rotation.z = Math.sin(elapsedTotal * 1.4) * 0.015;
        world.eggPivot.rotation.x = 0;
      }
      if (world.eggPearlHaloGroup.visible) {
        world.eggPearlHaloGroup.rotation.y += dt * 0.85;
      }
      if (world.eggCrystalCrownGroup.visible) {
        world.eggCrystalCrownGroup.children[0].position.y = 1.22 + Math.sin(elapsedTotal * 2.5) * 0.025;
      }

      // 収穫石の棚への飛翔アニメーション
      for (var fi = flyingHarvestStones.length - 1; fi >= 0; fi--) {
        var fs = flyingHarvestStones[fi];
        fs.t = Math.min(1.0, fs.t + dt * 1.55);
        var e = 1.0 - Math.pow(1.0 - fs.t, 3);
        fs.mesh.position.lerpVectors(fs.p0, fs.p1, e);
        fs.mesh.position.y += Math.sin(fs.t * Math.PI) * 0.95;
        fs.mesh.rotation.y += dt * 4.0;
        if (fs.t >= 1.0) {
          flyingHarvestStones.splice(fi, 1);
        }
      }
      // 棚に並んだ石のゆったりした煌めき回転
      for (var si = 0; si < shelfStoneMeshes.length; si++) {
        shelfStoneMeshes[si].rotation.y += dt * 0.55;
      }

      // タマゴへのエッセンス雫ストリーム
      for (var ei = essenceStreams.length - 1; ei >= 0; ei--) {
        var es = essenceStreams[ei];
        if (es.delay > 0) {
          es.delay -= dt;
          continue;
        }
        es.mesh.visible = true;
        es.t += dt * es.speed;
        if (es.t >= 1.0) {
          scene.remove(es.mesh);
          essenceStreams.splice(ei, 1);
          continue;
        }
        es.mesh.position.lerpVectors(es.p0, es.p2, es.t);
        es.mesh.position.y += Math.sin(es.t * Math.PI) * es.arcHeight;
      }

      // こぼれ落ちる玉の物理落下
      for (var spi = fallingSpillOrbs.length - 1; spi >= 0; spi--) {
        var sp = fallingSpillOrbs[spi];
        sp.vel.y -= 9.2 * dt;
        sp.mesh.position.addScaledVector(sp.vel, dt);
        sp.mesh.rotation.x += dt * 5.0;
        sp.mesh.rotation.z += dt * 4.0;
        sp.life -= dt;
        if (sp.life <= 0) {
          scene.remove(sp.mesh);
          fallingSpillOrbs.splice(spi, 1);
        }
      }

      // パーティクル更新
      for (var bi = particleBursts.length - 1; bi >= 0; bi--) {
        var pb = particleBursts[bi];
        pb.vel.y -= pb.gravity * dt;
        pb.mesh.position.addScaledVector(pb.vel, dt);
        pb.life -= dt;
        var sRatio = Math.max(0.01, pb.life / pb.maxLife);
        pb.mesh.scale.setScalar(sRatio);
        if (pb.life <= 0) {
          scene.remove(pb.mesh);
          particleBursts.splice(bi, 1);
        }
      }

      // 透視投影カメラの遠近・視差動的更新（操作・傾き・アスペクト比連動）
      if (stageTransitionPulse > 0) {
        stageTransitionPulse = Math.max(0, stageTransitionPulse - dt * 0.9);
      }
      var aspectFit = camera.aspect < 1.28 ? (1.28 / Math.max(0.62, camera.aspect)) : 1.0;
      var stageZoom = 1.0 + core.state.stageIndex * 0.055;
      var desiredR = camControl.targetRadius * aspectFit * stageZoom - stageTransitionPulse * 0.45;
      camControl.baseRadius += (desiredR - camControl.baseRadius) * Math.min(1.0, dt * 5.0);

      // ドラッグ中や傾きに応じてカメラ方位と注視点が滑らかにシフトし、実際の遠近が変化する
      var dragParallaxAz = (pointerState.mode === 'orb') ? (-pointerState.dragWorldPos.x * 0.038) : (-ps.theta * 0.14);
      camControl.azimuth += ((camControl.targetAzimuth + dragParallaxAz) - camControl.azimuth) * Math.min(1.0, dt * 5.5);
      camControl.elevation += (camControl.targetElevation - camControl.elevation) * Math.min(1.0, dt * 5.5);

      var targetLookX = ps.theta * 0.35 + (pointerState.mode === 'orb' ? pointerState.dragWorldPos.x * 0.12 : 0);
      var targetLookY = 1.18 + core.state.stageIndex * 0.08;
      camControl.lookOffset.x += (targetLookX - camControl.lookOffset.x) * Math.min(1.0, dt * 4.5);
      camControl.lookOffset.y += (targetLookY - camControl.lookOffset.y) * Math.min(1.0, dt * 4.5);

      var cosEl = Math.cos(camControl.elevation);
      camera.position.set(
        camControl.lookOffset.x + Math.sin(camControl.azimuth) * cosEl * camControl.baseRadius,
        camControl.lookOffset.y + Math.sin(camControl.elevation) * camControl.baseRadius,
        camControl.lookOffset.z + Math.cos(camControl.azimuth) * cosEl * camControl.baseRadius
      );
      camera.lookAt(camControl.lookOffset);

      renderer.render(scene, camera);
    }

    requestAnimationFrame(animate);
    global.__kenjaRuntime = { core: core, world: world, camera: camera, scene: scene };
  }

  global.__verifyInteractiveStates = verifyInteractiveStates;
  global.KenjaGame = {
    createGameCore: createGameCore,
    verifyInteractiveStates: verifyInteractiveStates,
    startBrowserGame: startBrowserGame
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('load', startBrowserGame);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.KenjaGame;
  }
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【インタラクティブ実装の完了条件：3件の具体的入力値・発火条件式・到達状態ID・構造変化】
--------------------------------------------------------------------------------
1. ケース1（目標成立状態①：短期浅傾＋即水平復帰による小粒丸石収穫＆穏やか真珠オーラ形態）
   - 具体的入力値:
     { firstDropX: -1.54, secondDropX: +1.54, dropZ: 0.12, tiltHoldSeconds: 1.40 }
     （控えの赤玉を左皿へドロップして赤3個消滅・傾斜開始 → 1.40秒後に控えの黄玉を右皿へドロップして水平復帰）
   - 発火条件式:
     massLeft === massRight && Math.abs(theta) <= 0.045 && Math.abs(omega) <= 0.095 &&
     levelSettleTimer >= 0.16 && growthValue >= 0.18 && growthValue < 1.15
   - 到達状態ID:
     STATE_HARVEST_PEBBLE_GENTLE
   - 発生する構造変化:
     ・表示要素の構成: 結晶座の原石核が外れて奥の18枠棚に「小粒カボション丸石メッシュ（tier=1）」が格納され、
       右脇のタマゴ周囲に「真珠オーラリング＆8連真珠粒（eggPearlHaloGroup）」が出現（結晶冠は非表示）。
     ・物理・論理ステータス: harvestedStones.length = 1 (tier: 1), eggState.morphology = "PEARL_SMOOTH",
       physics.state.hasSeedCore = false。
     ・次に実行可能な操作: ["DRAG_ORB_TO_PAN", "TAP_ORB_SELECT", "ORBIT_CAMERA", "FLIP_HOURGLASS", "TAP_EGG_PEARL_CHIME"]

2. ケース2（目標成立状態②：限界寸前の深傾維持＋熟成タップからの水平復帰による大粒複合結晶収穫＆背徳結晶冠形態）
   - 具体的入力値:
     { firstDropX: -1.54, brinkLoadDropX: +1.54, ripenTaps: 2, tiltHoldSeconds: 5.20, rebalanceDropX: -1.54 }
     （左皿3個消滅後、さらに右皿へ異色玉を1個積んで |dM|=3 の警告域深傾を5.20秒＆熟成タップ2回維持 → 左右均等化）
   - 発火条件式:
     massLeft === massRight && Math.abs(theta) <= 0.045 && Math.abs(omega) <= 0.095 &&
     levelSettleTimer >= 0.16 && growthValue >= 2.40
   - 到達状態ID:
     STATE_HARVEST_CRYSTAL_CROWN
   - 発生する構造変化:
     ・表示要素の構成: 奥の18枠棚に「5連六角柱の大粒複合結晶メッシュ（tier=3）」が格納され、
       タマゴ頂部と側面から立体的な「鉱石の結晶冠＆側面結晶稜線（eggCrystalCrownGroup / flankCrystalGroups）」が隆起出現。
     ・物理・論理ステータス: harvestedStones.length = 1 (tier: 3), eggState.morphology = "CRYSTAL_CROWNED",
       eggState.crownSpursActive >= 2。
     ・次に実行可能な操作: ["DRAG_ORB_TO_PAN", "TAP_ORB_SELECT", "ORBIT_CAMERA", "FLIP_HOURGLASS", "TAP_EGG_CROWN_HARMONIC"]

3. ケース3（自動補正なしの目標不成立状態：片皿への過負荷積み増しによる限界角超過・玉こぼれ落ち＆原石核霧散破綻）
   - 具体的入力値:
     { firstDropX: -1.54, transferLeftToRightDropX: +1.58, dropZ: 0.12, massDiff: 4 }
     （右下がり傾斜中に水平へ戻さず、さらに重い右皿へ玉を積み増して質量差 |dM|=4 とする過負荷入力）
   - 発火条件式:
     Math.abs(theta) >= cfg.spillAngle (0.485)
   - 到達状態ID:
     STATE_OVERLOAD_SPILL_SHATTER
   - 発生する構造変化:
     ・表示要素の構成: 自動補正や救済収穫は一切行われず（棚への石追加 0 個）、下がりきった右皿から玉メッシュ群が
       放物線を描いて机外へこぼれ落ち、結晶座の原石核メッシュが18個の破片粒子に砕けて霧散消滅。
     ・物理・論理ステータス: physics.state.growthValue = 0, physics.state.stoneTier = 0,
       spillLockTimer = 1.15（クールダウン中は皿への玉ドロップ操作がロック）。
     ・次に実行可能な操作: ["WAIT_SPILL_RECOVERY_SETTLE", "ORBIT_CAMERA", "FLIP_HOURGLASS"]
================================================================================
*/
