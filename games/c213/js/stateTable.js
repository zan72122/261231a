/**
 * stateTable.js
 * 独立モジュール：有限状態機械（FSM）宣言・「具の種類×取った量→お椀の山の形と会計のコインの山」データ表・状態伝播ルール
 * 文字・数字・記号・看板に一切頼らない非言語3Dゲーム用データ駆動状態表
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MalatangStateTable = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ============================================================================
  // 1. 具材カタログ宣言（核の指示文の具材構成そのまま：第1段階5種＋第2段階6種＝計11種）
  //    グロテスク表現なし・寄生虫表現なし・清潔で美味しそうなデフォルメ具材のみ
  // ============================================================================
  var INGREDIENT_CATALOG = {
    // --- 第1段階：野菜・きのこの棚（土台を形成し構造安定度を高める・軽め） ---
    qingcai: {
      id: 'qingcai',
      stage: 1,
      category: 'VEG',
      unitCoins: 2,
      mass: 1.0,
      volume: 1.22,
      pieceRadius: 0.23,
      pieceHeight: 0.13,
      supportBonus: 0.26,
      instabilityCost: 0.030,
      traySlot: 0
    },
    hakusai: {
      id: 'hakusai',
      stage: 1,
      category: 'VEG',
      unitCoins: 2,
      mass: 1.15,
      volume: 1.30,
      pieceRadius: 0.24,
      pieceHeight: 0.14,
      supportBonus: 0.28,
      instabilityCost: 0.030,
      traySlot: 1
    },
    kinoko: {
      id: 'kinoko',
      stage: 1,
      category: 'VEG',
      unitCoins: 3,
      mass: 0.95,
      volume: 1.08,
      pieceRadius: 0.19,
      pieceHeight: 0.13,
      supportBonus: 0.22,
      instabilityCost: 0.035,
      traySlot: 2
    },
    renkon: {
      id: 'renkon',
      stage: 1,
      category: 'VEG',
      unitCoins: 3,
      mass: 1.05,
      volume: 1.05,
      pieceRadius: 0.20,
      pieceHeight: 0.08,
      supportBonus: 0.30,
      instabilityCost: 0.028,
      traySlot: 3
    },
    tofu: {
      id: 'tofu',
      stage: 1,
      category: 'VEG',
      unitCoins: 3,
      mass: 1.30,
      volume: 1.18,
      pieceRadius: 0.20,
      pieceHeight: 0.15,
      supportBonus: 0.24,
      instabilityCost: 0.038,
      traySlot: 4
    },

    // --- 第2段階：麺・肉・団子の棚（高密度・高単価・重量と過負荷を一気に押し上げる） ---
    harusame: {
      id: 'harusame',
      stage: 2,
      category: 'MEAT_NOODLE',
      unitCoins: 5,
      mass: 1.85,
      volume: 1.42,
      pieceRadius: 0.25,
      pieceHeight: 0.15,
      supportBonus: 0.06,
      instabilityCost: 0.075,
      traySlot: 0
    },
    chukamen: {
      id: 'chukamen',
      stage: 2,
      category: 'MEAT_NOODLE',
      unitCoins: 6,
      mass: 2.10,
      volume: 1.50,
      pieceRadius: 0.26,
      pieceHeight: 0.16,
      supportBonus: 0.05,
      instabilityCost: 0.082,
      traySlot: 1
    },
    sliced_meat: {
      id: 'sliced_meat',
      stage: 2,
      category: 'MEAT_NOODLE',
      unitCoins: 9,
      mass: 2.65,
      volume: 1.24,
      pieceRadius: 0.24,
      pieceHeight: 0.11,
      supportBonus: 0.00,
      instabilityCost: 0.125,
      traySlot: 2
    },
    meatball: {
      id: 'meatball',
      stage: 2,
      category: 'MEAT_NOODLE',
      unitCoins: 8,
      mass: 2.85,
      volume: 1.28,
      pieceRadius: 0.18,
      pieceHeight: 0.18,
      supportBonus: -0.02,
      instabilityCost: 0.145,
      traySlot: 3
    },
    shrimp: {
      id: 'shrimp',
      stage: 2,
      category: 'MEAT_NOODLE',
      unitCoins: 10,
      mass: 2.40,
      volume: 1.18,
      pieceRadius: 0.22,
      pieceHeight: 0.12,
      supportBonus: 0.00,
      instabilityCost: 0.120,
      traySlot: 4
    },
    yuba: {
      id: 'yuba',
      stage: 2,
      category: 'MEAT_NOODLE',
      unitCoins: 6,
      mass: 1.60,
      volume: 1.26,
      pieceRadius: 0.22,
      pieceHeight: 0.13,
      supportBonus: 0.04,
      instabilityCost: 0.072,
      traySlot: 5
    }
  };

  // ============================================================================
  // 2. 数量バケット区分と「具の種類×取った量→お椀の山の形と会計のコインの山」2次元データ表
  //    行: 野菜・きのこ個数バケット (V0=0, V1=1..2, V2=3..5, V3=6..9, V4=10+)
  //    列: 麺・肉・団子個数バケット (M0=0, M1=1..2, M2=3..5, M3=6..10, M4=11+)
  // ============================================================================
  var VEG_BUCKETS = [
    { id: 0, code: 'V0_NONE',    min: 0,  max: 0 },
    { id: 1, code: 'V1_LIGHT',   min: 1,  max: 2 },
    { id: 2, code: 'V2_MEDIUM',  min: 3,  max: 5 },
    { id: 3, code: 'V3_SOLID',   min: 6,  max: 9 },
    { id: 4, code: 'V4_FORTRESS',min: 10, max: 999 }
  ];

  var MEAT_BUCKETS = [
    { id: 0, code: 'M0_NONE',    min: 0,  max: 0 },
    { id: 1, code: 'M1_LIGHT',   min: 1,  max: 2 },
    { id: 2, code: 'M2_MEDIUM',  min: 3,  max: 5 },
    { id: 3, code: 'M3_HEAVY',   min: 6,  max: 11 },
    { id: 4, code: 'M4_EXTREME', min: 12, max: 999 }
  ];

  function getBucketIndex(buckets, count) {
    for (var i = 0; i < buckets.length; i++) {
      if (count >= buckets[i].min && count <= buckets[i].max) {
        return buckets[i].id;
      }
    }
    return 4;
  }

  /**
   * PILE_AND_COIN_MATRIX[vegBucket][meatBucket]
   */
  var PILE_AND_COIN_MATRIX = [
    // V0 (野菜0個：土台なし！麺・肉ばかり積むと頭でっかちになり崩落破綻しやすい)
    [
      { pileShape: 'EMPTY',          heightScale: 0.00, crownSpread: 0.50, bowlSink: 0.00, coinBaseBonus: 0,  coinColumns: 0,  coinIntervalMs: 120, extraCoinTray: false, baseInstability: 0.00 },
      { pileShape: 'FLAT_BED',       heightScale: 0.42, crownSpread: 0.62, bowlSink: 0.03, coinBaseBonus: 2,  coinColumns: 2,  coinIntervalMs: 95,  extraCoinTray: false, baseInstability: 0.30 },
      { pileShape: 'TOP_HEAVY_RISK', heightScale: 0.86, crownSpread: 0.78, bowlSink: 0.07, coinBaseBonus: 6,  coinColumns: 4,  coinIntervalMs: 65,  extraCoinTray: false, baseInstability: 0.68 },
      { pileShape: 'TOP_HEAVY_RISK', heightScale: 1.32, crownSpread: 0.92, bowlSink: 0.12, coinBaseBonus: 12, coinColumns: 7,  coinIntervalMs: 34,  extraCoinTray: true,  baseInstability: 0.92 },
      { pileShape: 'TOP_HEAVY_RISK', heightScale: 1.72, crownSpread: 1.04, bowlSink: 0.16, coinBaseBonus: 18, coinColumns: 10, coinIntervalMs: 20,  extraCoinTray: true,  baseInstability: 1.24 }
    ],
    // V1 (野菜1〜2個：小さな土台)
    [
      { pileShape: 'FLAT_BED',       heightScale: 0.34, crownSpread: 0.68, bowlSink: 0.02, coinBaseBonus: 0,  coinColumns: 1,  coinIntervalMs: 110, extraCoinTray: false, baseInstability: 0.08 },
      { pileShape: 'GARDEN_MOUND',   heightScale: 0.64, crownSpread: 0.74, bowlSink: 0.05, coinBaseBonus: 2,  coinColumns: 2,  coinIntervalMs: 88,  extraCoinTray: false, baseInstability: 0.22 },
      { pileShape: 'DENSE_CONE',     heightScale: 1.02, crownSpread: 0.80, bowlSink: 0.08, coinBaseBonus: 6,  coinColumns: 4,  coinIntervalMs: 56,  extraCoinTray: false, baseInstability: 0.46 },
      { pileShape: 'TOP_HEAVY_RISK', heightScale: 1.44, crownSpread: 0.90, bowlSink: 0.13, coinBaseBonus: 13, coinColumns: 8,  coinIntervalMs: 28,  extraCoinTray: true,  baseInstability: 0.74 },
      { pileShape: 'TOP_HEAVY_RISK', heightScale: 1.84, crownSpread: 1.00, bowlSink: 0.17, coinBaseBonus: 20, coinColumns: 11, coinIntervalMs: 18,  extraCoinTray: true,  baseInstability: 1.06 }
    ],
    // V2 (野菜3〜5個：安定した野菜の土台)
    [
      { pileShape: 'GARDEN_MOUND',   heightScale: 0.62, crownSpread: 0.78, bowlSink: 0.04, coinBaseBonus: 1,  coinColumns: 2,  coinIntervalMs: 100, extraCoinTray: false, baseInstability: 0.12 },
      { pileShape: 'GARDEN_MOUND',   heightScale: 0.88, crownSpread: 0.82, bowlSink: 0.06, coinBaseBonus: 3,  coinColumns: 3,  coinIntervalMs: 78,  extraCoinTray: false, baseInstability: 0.22 },
      { pileShape: 'DENSE_CONE',     heightScale: 1.20, crownSpread: 0.84, bowlSink: 0.10, coinBaseBonus: 7,  coinColumns: 5,  coinIntervalMs: 48,  extraCoinTray: false, baseInstability: 0.36 },
      { pileShape: 'PAGODA_TOWER',   heightScale: 1.60, crownSpread: 0.88, bowlSink: 0.14, coinBaseBonus: 14, coinColumns: 8,  coinIntervalMs: 24,  extraCoinTray: true,  baseInstability: 0.56 },
      { pileShape: 'MONUMENT_PEAK',  heightScale: 1.98, crownSpread: 0.95, bowlSink: 0.18, coinBaseBonus: 22, coinColumns: 11, coinIntervalMs: 16,  extraCoinTray: true,  baseInstability: 0.82 }
    ],
    // V3 (野菜6〜9個：盤石な山盛り土台→欲望限界の超山盛りを存分に積める黄金帯)
    [
      { pileShape: 'GARDEN_MOUND',   heightScale: 0.92, crownSpread: 0.86, bowlSink: 0.06, coinBaseBonus: 2,  coinColumns: 3,  coinIntervalMs: 85,  extraCoinTray: false, baseInstability: 0.16 },
      { pileShape: 'DENSE_CONE',     heightScale: 1.16, crownSpread: 0.88, bowlSink: 0.09, coinBaseBonus: 5,  coinColumns: 4,  coinIntervalMs: 64,  extraCoinTray: false, baseInstability: 0.25 },
      { pileShape: 'PAGODA_TOWER',   heightScale: 1.48, crownSpread: 0.88, bowlSink: 0.12, coinBaseBonus: 9,  coinColumns: 6,  coinIntervalMs: 40,  extraCoinTray: true,  baseInstability: 0.38 },
      { pileShape: 'MONUMENT_PEAK',  heightScale: 1.88, crownSpread: 0.90, bowlSink: 0.16, coinBaseBonus: 16, coinColumns: 9,  coinIntervalMs: 20,  extraCoinTray: true,  baseInstability: 0.52 },
      { pileShape: 'MONUMENT_PEAK',  heightScale: 2.24, crownSpread: 0.94, bowlSink: 0.20, coinBaseBonus: 26, coinColumns: 11, coinIntervalMs: 14,  extraCoinTray: true,  baseInstability: 0.72 }
    ],
    // V4 (野菜10個以上：巨大な緑の要塞。ただし総数25個超まで欲張りすぎると物理限界で崩落)
    [
      { pileShape: 'DENSE_CONE',     heightScale: 1.24, crownSpread: 0.92, bowlSink: 0.09, coinBaseBonus: 4,  coinColumns: 4,  coinIntervalMs: 70,  extraCoinTray: false, baseInstability: 0.28 },
      { pileShape: 'PAGODA_TOWER',   heightScale: 1.50, crownSpread: 0.92, bowlSink: 0.12, coinBaseBonus: 7,  coinColumns: 5,  coinIntervalMs: 52,  extraCoinTray: false, baseInstability: 0.38 },
      { pileShape: 'MONUMENT_PEAK',  heightScale: 1.84, crownSpread: 0.92, bowlSink: 0.15, coinBaseBonus: 12, coinColumns: 7,  coinIntervalMs: 30,  extraCoinTray: true,  baseInstability: 0.50 },
      { pileShape: 'MONUMENT_PEAK',  heightScale: 2.18, crownSpread: 0.94, bowlSink: 0.19, coinBaseBonus: 20, coinColumns: 10, coinIntervalMs: 16,  extraCoinTray: true,  baseInstability: 0.66 },
      { pileShape: 'TOP_HEAVY_RISK', heightScale: 2.50, crownSpread: 1.02, bowlSink: 0.23, coinBaseBonus: 30, coinColumns: 11, coinIntervalMs: 13,  extraCoinTray: true,  baseInstability: 0.86 }
    ]
  ];

  // ============================================================================
  // 3. 会計コイン数→震え方・青ざめ度・到達状態IDの宣言的データ表
  // ============================================================================
  var CHECKOUT_OUTCOME_TABLE = [
    {
      tierId: 'TIER_MODEST',
      minCoins: 1,
      maxCoins: 18,
      outcomeStateId: 'STATE_END_MODEST_RELIEF',
      pallorBlend: 0.00,
      sweatDropCount: 0,
      bodyTremorAmp: 0.000,
      bodyTremorFreq: 0,
      cameraShakeAmp: 0.000,
      utensilsSpawned: true,
      soupPourEnabled: true
    },
    {
      tierId: 'TIER_MID_SHIVER',
      minCoins: 19,
      maxCoins: 44,
      outcomeStateId: 'STATE_END_MID_SHIVER',
      pallorBlend: 0.56,
      sweatDropCount: 3,
      bodyTremorAmp: 0.026,
      bodyTremorFreq: 26,
      cameraShakeAmp: 0.003,
      utensilsSpawned: false,
      soupPourEnabled: true
    },
    {
      tierId: 'TIER_EXTREME_TREMOR',
      minCoins: 45,
      maxCoins: 9999,
      outcomeStateId: 'STATE_END_EXTREME_TREMOR',
      pallorBlend: 1.00,
      sweatDropCount: 7,
      bodyTremorAmp: 0.082,
      bodyTremorFreq: 46,
      cameraShakeAmp: 0.025,
      utensilsSpawned: false,
      soupPourEnabled: true
    }
  ];

  var LIVE_DREAD_STEP_TABLE = [
    { minCoins: 0,  maxCoins: 11, status: 'HAPPY_EXPECTANT', pallor: 0.00, sweat: 0, tremorAmp: 0.000, tremorFreq: 0,  camShake: 0.000 },
    { minCoins: 12, maxCoins: 18, status: 'FROZEN_SMILE',    pallor: 0.22, sweat: 1, tremorAmp: 0.007, tremorFreq: 16, camShake: 0.000 },
    { minCoins: 19, maxCoins: 44, status: 'PALE_SHIVER',     pallor: 0.58, sweat: 3, tremorAmp: 0.026, tremorFreq: 26, camShake: 0.003 },
    { minCoins: 45, maxCoins: 9999, status: 'EXTREME_QUAKE', pallor: 1.00, sweat: 7, tremorAmp: 0.082, tremorFreq: 46, camShake: 0.025 }
  ];

  function lookupLiveDreadStep(currentCoins) {
    for (var i = 0; i < LIVE_DREAD_STEP_TABLE.length; i++) {
      var row = LIVE_DREAD_STEP_TABLE[i];
      if (currentCoins >= row.minCoins && currentCoins <= row.maxCoins) {
        return row;
      }
    }
    return LIVE_DREAD_STEP_TABLE[LIVE_DREAD_STEP_TABLE.length - 1];
  }

  function lookupCheckoutOutcomeByCoins(totalCoins) {
    for (var i = 0; i < CHECKOUT_OUTCOME_TABLE.length; i++) {
      var row = CHECKOUT_OUTCOME_TABLE[i];
      if (totalCoins >= row.minCoins && totalCoins <= row.maxCoins) {
        return row;
      }
    }
    return CHECKOUT_OUTCOME_TABLE[CHECKOUT_OUTCOME_TABLE.length - 1];
  }

  function lookupPileAndCheckoutSpec(countsById, eccentricityAccum) {
    var vegCount = 0;
    var meatCount = 0;
    var rawCoins = 0;
    var totalMass = 0;
    var totalVolume = 0;
    var netInstabilityDelta = 0;

    var ids = Object.keys(INGREDIENT_CATALOG);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var qty = countsById[id] || 0;
      if (qty <= 0) continue;
      var spec = INGREDIENT_CATALOG[id];
      if (spec.category === 'VEG') {
        vegCount += qty;
      } else {
        meatCount += qty;
      }
      rawCoins += qty * spec.unitCoins;
      totalMass += qty * spec.mass;
      totalVolume += qty * spec.volume;
      netInstabilityDelta += qty * (spec.instabilityCost - spec.supportBonus * 0.42);
    }

    var vBucket = getBucketIndex(VEG_BUCKETS, vegCount);
    var mBucket = getBucketIndex(MEAT_BUCKETS, meatCount);
    var cell = PILE_AND_COIN_MATRIX[vBucket][mBucket];

    var totalQty = vegCount + meatCount;
    var avgEccentricity = totalQty > 0 ? (eccentricityAccum / totalQty) : 0;

    var foundationDamping = Math.max(0.45, 1.0 - vegCount * 0.06);
    var eccentricityPenalty = avgEccentricity * (0.12 + meatCount * 0.026) * foundationDamping;
    var excessCountPenalty = totalQty > 23 ? (totalQty - 23) * 0.11 : 0;
    var overloadRatio = totalQty === 0
      ? 0
      : Math.max(0, cell.baseInstability + Math.max(0, netInstabilityDelta * 0.16) + eccentricityPenalty + excessCountPenalty);

    var targetCoins = totalQty === 0 ? 0 : Math.min(165, rawCoins + cell.coinBaseBonus);
    var outcomeRow = totalQty === 0 ? null : lookupCheckoutOutcomeByCoins(targetCoins);

    return {
      vegCount: vegCount,
      meatCount: meatCount,
      totalCount: totalQty,
      vegBucket: vBucket,
      meatBucket: mBucket,
      totalMass: Number(totalMass.toFixed(3)),
      totalVolume: Number(totalVolume.toFixed(3)),
      pileShape: overloadRatio >= 1.0 ? 'COLLAPSED_SPILL' : cell.pileShape,
      heightScale: cell.heightScale,
      crownSpread: cell.crownSpread,
      bowlSink: cell.bowlSink,
      overloadRatio: Number(overloadRatio.toFixed(4)),
      isPrecarious: overloadRatio >= 0.72 && overloadRatio < 1.0,
      isCollapsed: overloadRatio >= 1.0,
      targetCoins: targetCoins,
      coinColumns: cell.coinColumns,
      coinIntervalMs: cell.coinIntervalMs,
      extraCoinTray: cell.extraCoinTray || targetCoins >= 45,
      outcomeSpec: overloadRatio >= 1.0
        ? {
            tierId: 'TIER_OVERLOAD_FAIL',
            outcomeStateId: 'STATE_FAIL_OVERLOAD_COLLAPSE',
            pallorBlend: 0.72,
            sweatDropCount: 4,
            bodyTremorAmp: 0.012,
            bodyTremorFreq: 18,
            cameraShakeAmp: 0.000,
            utensilsSpawned: false,
            soupPourEnabled: false
          }
        : outcomeRow
    };
  }

  // ============================================================================
  // 4. 有限状態機械（FSM）状態宣言（3つの進行段階＋4つの排他的到達状態）
  // ============================================================================
  var FSM_STATES = {
    STAGE_1_VEG: {
      id: 'STAGE_1_VEG',
      phaseOrder: 1,
      isTerminal: false,
      isGoalAchieved: false,
      bowlAnchorX: -2.15,
      bowlAnchorZ: 0.72,
      cameraPreset: { posX: -2.05, posY: 2.55, posZ: 4.55, lookX: -1.85, lookY: 0.92, lookZ: 0.10, fov: 44 },
      allowedActions: ['ADD_VEG_INGREDIENT', 'ADVANCE_TO_STAGE_2', 'ORBIT_CAMERA', 'RESET_NEW_BOWL']
    },
    STAGE_2_MEAT_NOODLE: {
      id: 'STAGE_2_MEAT_NOODLE',
      phaseOrder: 2,
      isTerminal: false,
      isGoalAchieved: false,
      bowlAnchorX: 0.15,
      bowlAnchorZ: 0.72,
      cameraPreset: { posX: 0.25, posY: 2.65, posZ: 4.65, lookX: 0.20, lookY: 0.98, lookZ: 0.10, fov: 44 },
      allowedActions: ['ADD_MEAT_NOODLE_INGREDIENT', 'RETURN_TO_STAGE_1', 'COMMIT_TO_CHECKOUT', 'ORBIT_CAMERA', 'RESET_NEW_BOWL']
    },
    STAGE_3_CHECKOUT: {
      id: 'STAGE_3_CHECKOUT',
      phaseOrder: 3,
      isTerminal: false,
      isGoalAchieved: false,
      bowlAnchorX: 2.38,
      bowlAnchorZ: 0.56,
      cameraPreset: { posX: 2.55, posY: 2.48, posZ: 4.45, lookX: 2.75, lookY: 1.05, lookZ: 0.18, fov: 43 },
      allowedActions: ['ORBIT_CAMERA']
    },

    STATE_END_MODEST_RELIEF: {
      id: 'STATE_END_MODEST_RELIEF',
      phaseOrder: 4,
      isTerminal: true,
      isGoalAchieved: true,
      bowlAnchorX: 2.38,
      bowlAnchorZ: 0.56,
      cameraPreset: { posX: 2.48, posY: 2.32, posZ: 4.10, lookX: 2.65, lookY: 0.98, lookZ: 0.22, fov: 42 },
      allowedActions: ['SIP_SOUP', 'ORBIT_CAMERA', 'RESET_NEW_BOWL'],
      structuralSignature: {
        soupVisible: true,
        utensilsVisible: true,
        extraCoinTrayVisible: false,
        spilledDebrisVisible: false,
        bowlPhysicalStatus: 'COOKED_SAFE',
        protagonistLogicalStatus: 'RELIEVED_SMILE',
        registerLogicalStatus: 'PAID_CALM'
      }
    },

    STATE_END_MID_SHIVER: {
      id: 'STATE_END_MID_SHIVER',
      phaseOrder: 4,
      isTerminal: true,
      isGoalAchieved: true,
      bowlAnchorX: 2.38,
      bowlAnchorZ: 0.56,
      cameraPreset: { posX: 2.62, posY: 2.46, posZ: 4.35, lookX: 2.75, lookY: 1.06, lookZ: 0.20, fov: 43 },
      allowedActions: ['POKE_COIN_STACK', 'ORBIT_CAMERA', 'RESET_NEW_BOWL'],
      structuralSignature: {
        soupVisible: true,
        utensilsVisible: false,
        extraCoinTrayVisible: false,
        spilledDebrisVisible: false,
        bowlPhysicalStatus: 'COOKED_HEAVY',
        protagonistLogicalStatus: 'PALE_SHIVERING',
        registerLogicalStatus: 'PAID_SHAKEN'
      }
    },

    STATE_END_EXTREME_TREMOR: {
      id: 'STATE_END_EXTREME_TREMOR',
      phaseOrder: 4,
      isTerminal: true,
      isGoalAchieved: true,
      bowlAnchorX: 2.38,
      bowlAnchorZ: 0.56,
      cameraPreset: { posX: 2.72, posY: 2.68, posZ: 4.72, lookX: 2.82, lookY: 1.18, lookZ: 0.18, fov: 45 },
      allowedActions: ['QUAKE_COIN_TOWER', 'ORBIT_CAMERA', 'RESET_NEW_BOWL'],
      structuralSignature: {
        soupVisible: true,
        utensilsVisible: false,
        extraCoinTrayVisible: true,
        spilledDebrisVisible: false,
        bowlPhysicalStatus: 'COOKED_MONUMENT',
        protagonistLogicalStatus: 'EXTREME_TREMOR_PALE',
        registerLogicalStatus: 'OVERCHARGED_TOWER'
      }
    },

    STATE_FAIL_OVERLOAD_COLLAPSE: {
      id: 'STATE_FAIL_OVERLOAD_COLLAPSE',
      phaseOrder: 4,
      isTerminal: true,
      isGoalAchieved: false,
      bowlAnchorX: 0.15,
      bowlAnchorZ: 0.78,
      cameraPreset: { posX: 0.25, posY: 2.55, posZ: 4.25, lookX: 0.18, lookY: 0.72, lookZ: 0.45, fov: 44 },
      allowedActions: ['ORBIT_CAMERA', 'RESET_NEW_BOWL'],
      structuralSignature: {
        soupVisible: false,
        utensilsVisible: false,
        extraCoinTrayVisible: false,
        spilledDebrisVisible: true,
        bowlPhysicalStatus: 'TIPPED_COLLAPSED',
        protagonistLogicalStatus: 'STUNNED_HEAD_CLUTCH',
        registerLogicalStatus: 'LOCKED_UNWEIGHED'
      }
    }
  };

  // ============================================================================
  // 5. FSM 状態遷移表（入力変数を直接評価する宣言的ガード条件式）
  // ============================================================================
  var FSM_TRANSITIONS = [
    {
      id: 'TR_STAGE1_TO_STAGE2',
      from: 'STAGE_1_VEG',
      event: 'MOVE_STATION',
      guardDesc: 'input.targetStage === 2 && input.dropDistance <= 1.25 && ctx.elements.bowlCarrier.status !== "TIPPING_RUPTURE"',
      guard: function (ctx, input) {
        return Boolean(
          input &&
          input.targetStage === 2 &&
          typeof input.dropDistance === 'number' &&
          input.dropDistance <= 1.25 &&
          ctx.elements.bowlCarrier.status !== 'TIPPING_RUPTURE'
        );
      },
      to: 'STAGE_2_MEAT_NOODLE'
    },
    {
      id: 'TR_STAGE2_TO_STAGE1',
      from: 'STAGE_2_MEAT_NOODLE',
      event: 'MOVE_STATION',
      guardDesc: 'input.targetStage === 1 && input.dropDistance <= 1.25 && ctx.elements.bowlCarrier.status !== "TIPPING_RUPTURE"',
      guard: function (ctx, input) {
        return Boolean(
          input &&
          input.targetStage === 1 &&
          typeof input.dropDistance === 'number' &&
          input.dropDistance <= 1.25 &&
          ctx.elements.bowlCarrier.status !== 'TIPPING_RUPTURE'
        );
      },
      to: 'STAGE_1_VEG'
    },
    {
      id: 'TR_STAGE2_DRAG_OVER_SPEED_COLLAPSE',
      from: 'STAGE_2_MEAT_NOODLE',
      event: 'MOVE_STATION',
      guardDesc: 'ctx.elements.bowlPile.overloadRatio >= 0.85 && input.dragSpeed >= 2.8',
      guard: function (ctx, input) {
        return Boolean(
          input &&
          typeof input.dragSpeed === 'number' &&
          ctx.elements.bowlPile.overloadRatio >= 0.85 &&
          input.dragSpeed >= 2.8
        );
      },
      to: 'STATE_FAIL_OVERLOAD_COLLAPSE'
    },
    {
      id: 'TR_STAGE2_TO_CHECKOUT',
      from: 'STAGE_2_MEAT_NOODLE',
      event: 'MOVE_STATION',
      guardDesc: 'input.targetStage === 3 && input.dropDistance <= 1.25 && ctx.elements.bowlPile.totalCount >= 1 && ctx.elements.bowlPile.overloadRatio < 1.0 && (input.dragSpeed || 0) < 2.8',
      guard: function (ctx, input) {
        return Boolean(
          input &&
          input.targetStage === 3 &&
          typeof input.dropDistance === 'number' &&
          input.dropDistance <= 1.25 &&
          ctx.elements.bowlPile.totalCount >= 1 &&
          ctx.elements.bowlPile.overloadRatio < 1.0 &&
          (input.dragSpeed || 0) < 2.8
        );
      },
      to: 'STAGE_3_CHECKOUT'
    },
    {
      id: 'TR_OVERLOAD_RUPTURE_STAGE1',
      from: 'STAGE_1_VEG',
      event: 'CARRIER_RUPTURE',
      guardDesc: 'ctx.elements.bowlCarrier.status === "TIPPING_RUPTURE" && ctx.elements.bowlPile.overloadRatio >= 1.0',
      guard: function (ctx) {
        return ctx.elements.bowlCarrier.status === 'TIPPING_RUPTURE' &&
          ctx.elements.bowlPile.overloadRatio >= 1.0;
      },
      to: 'STATE_FAIL_OVERLOAD_COLLAPSE'
    },
    {
      id: 'TR_OVERLOAD_RUPTURE_STAGE2',
      from: 'STAGE_2_MEAT_NOODLE',
      event: 'CARRIER_RUPTURE',
      guardDesc: 'ctx.elements.bowlCarrier.status === "TIPPING_RUPTURE" && ctx.elements.bowlPile.overloadRatio >= 1.0',
      guard: function (ctx) {
        return ctx.elements.bowlCarrier.status === 'TIPPING_RUPTURE' &&
          ctx.elements.bowlPile.overloadRatio >= 1.0;
      },
      to: 'STATE_FAIL_OVERLOAD_COLLAPSE'
    },
    {
      id: 'TR_CHECKOUT_TO_MODEST_RELIEF',
      from: 'STAGE_3_CHECKOUT',
      event: 'COIN_STACK_COMPLETE',
      guardDesc: 'ctx.elements.coinStacker.status === "DISPENSE_COMPLETE" && ctx.elements.coinStacker.spawnedCoins >= 1 && ctx.elements.coinStacker.spawnedCoins <= 18',
      guard: function (ctx) {
        return ctx.elements.coinStacker.status === 'DISPENSE_COMPLETE' &&
          ctx.elements.coinStacker.spawnedCoins >= 1 &&
          ctx.elements.coinStacker.spawnedCoins <= 18;
      },
      to: 'STATE_END_MODEST_RELIEF'
    },
    {
      id: 'TR_CHECKOUT_TO_MID_SHIVER',
      from: 'STAGE_3_CHECKOUT',
      event: 'COIN_STACK_COMPLETE',
      guardDesc: 'ctx.elements.coinStacker.status === "DISPENSE_COMPLETE" && ctx.elements.coinStacker.spawnedCoins >= 19 && ctx.elements.coinStacker.spawnedCoins <= 44',
      guard: function (ctx) {
        return ctx.elements.coinStacker.status === 'DISPENSE_COMPLETE' &&
          ctx.elements.coinStacker.spawnedCoins >= 19 &&
          ctx.elements.coinStacker.spawnedCoins <= 44;
      },
      to: 'STATE_END_MID_SHIVER'
    },
    {
      id: 'TR_CHECKOUT_TO_EXTREME_TREMOR',
      from: 'STAGE_3_CHECKOUT',
      event: 'COIN_STACK_COMPLETE',
      guardDesc: 'ctx.elements.coinStacker.status === "DISPENSE_COMPLETE" && ctx.elements.coinStacker.spawnedCoins >= 45',
      guard: function (ctx) {
        return ctx.elements.coinStacker.status === 'DISPENSE_COMPLETE' &&
          ctx.elements.coinStacker.spawnedCoins >= 45;
      },
      to: 'STATE_END_EXTREME_TREMOR'
    },
    {
      id: 'TR_RESET_ANY_TO_STAGE1',
      from: '*',
      event: 'RESET_NEW_BOWL',
      guardDesc: 'input.hitResetStack === true',
      guard: function (_ctx, input) {
        return Boolean(input && input.hitResetStack === true);
      },
      to: 'STAGE_1_VEG'
    }
  ];

  // ============================================================================
  // 6. 連鎖と蓄積の2段階以上状態伝播ルール宣言（2系統）
  // ============================================================================
  var PROPAGATION_RULES_DECLARATION = [
    {
      chainId: 'CHAIN_1_PILE_TO_CARRIER_TO_COLLAPSE',
      summary: '具材投入入力による要素A(bowlPile: お椀の山蓄積)の過負荷更新 → 要素B(bowlCarrier: 支持台)の動揺/破断発火 → 要素C(FSM・散乱具材群・主人公)の崩落破綻状態への遷移',
      steps: [
        'Step 1 (Input -> Element A bowlPile): 投入具材IDと落下偏心座標 radialOffsetRatio (0..1) から蓄積質量 totalMass と過負荷度 overloadRatio を更新（ボウル外 radialOffsetRatio > 1.0 は自動補正せず空振り落下）',
        'Step 2 (Element A -> Element B bowlCarrier): bowlPile.overloadRatio >= 0.72 で PRECARIOUS_TILT 発火、>= 1.0 で TIPPING_RUPTURE 発火',
        'Step 3 (Element B -> Element C FSM & Protagonist): bowlCarrier.status === "TIPPING_RUPTURE" を参照し FSM が STATE_FAIL_OVERLOAD_COLLAPSE へ遷移、具材が散乱し主人公が頭を抱えて硬直'
      ]
    },
    {
      chainId: 'CHAIN_2_SCALE_TO_COINS_TO_DREAD_AND_SOUP',
      summary: '会計配置入力による要素A(weighingScale: レジ秤)の沈み込みロック → 要素B(coinStacker: コイン山蓄積)の段階積層発火 → 要素C(protagonist/soupStation/FSM)の青ざめ震え遷移と麻辣湯完成分岐',
      steps: [
        'Step 1 (Input -> Element A weighingScale): お椀配置で weighingScale.compression が bowlPile.totalMass に応じて沈下し WEIGH_LOCKED を発火',
        'Step 2 (Element A -> Element B coinStacker): weighingScale.status === "WEIGH_LOCKED" を検知してコイン射出を開始し spawnedCoins 蓄積と towerTier を更新、目標到達で DISPENSE_COMPLETE を発火',
        'Step 3 (Element B -> Element C protagonist & soupStation & FSM): coinStacker.spawnedCoins を参照して主人公の青ざめ・冷や汗・震え振幅が4段階遷移し、DISPENSE_COMPLETE 発火で赤いスープ注入と3種の排他的成立到達状態への分岐遷移が発火'
      ]
    }
  ];

  // ============================================================================
  // 7. ランタイム状態コンテキスト生成と純粋状態遷移・伝播エンジン
  // ============================================================================
  function createInitialContext() {
    var counts = {};
    var keys = Object.keys(INGREDIENT_CATALOG);
    for (var i = 0; i < keys.length; i++) {
      counts[keys[i]] = 0;
    }

    return {
      currentState: 'STAGE_1_VEG',
      transitionHistory: ['STAGE_1_VEG'],
      bowlCaptureRadius: 0.72,
      countsById: counts,
      placedPieces: [],
      missedDrops: 0,
      eccentricityAccum: 0,
      sipCount: 0,
      coinPokeCount: 0,
      elements: {
        bowlPile: {
          totalCount: 0,
          vegCount: 0,
          meatCount: 0,
          totalMass: 0,
          pileShape: 'EMPTY',
          heightScale: 0,
          bowlSink: 0,
          overloadRatio: 0
        },
        bowlCarrier: {
          status: 'STABLE',
          swayAngle: 0
        },
        weighingScale: {
          status: 'IDLE',
          compression: 0,
          targetCompression: 0
        },
        coinStacker: {
          status: 'IDLE',
          spawnedCoins: 0,
          targetCoins: 0,
          coinColumns: 0,
          coinIntervalMs: 100,
          extraTrayActive: false,
          towerTier: 'NONE'
        },
        protagonist: {
          status: 'HAPPY_EXPECTANT',
          pallorBlend: 0,
          sweatDrops: 0,
          tremorAmp: 0,
          tremorFreq: 0,
          cameraShakeAmp: 0
        },
        soupStation: {
          status: 'UNCOOKED',
          soupLevel: 0,
          utensilsPlaced: false
        }
      }
    };
  }

  function dispatchTransition(ctx, eventName, input) {
    for (var i = 0; i < FSM_TRANSITIONS.length; i++) {
      var tr = FSM_TRANSITIONS[i];
      if ((tr.from === '*' || tr.from === ctx.currentState) && tr.event === eventName) {
        if (tr.guard(ctx, input || {})) {
          if (eventName === 'RESET_NEW_BOWL') {
            var fresh = createInitialContext();
            Object.assign(ctx, fresh);
            return { transitioned: true, ruleId: tr.id, to: ctx.currentState };
          }
          ctx.currentState = tr.to;
          ctx.transitionHistory.push(tr.to);
          onEnterState(ctx, tr.to);
          return { transitioned: true, ruleId: tr.id, to: tr.to };
        }
      }
    }
    return { transitioned: false, ruleId: null, to: ctx.currentState };
  }

  function onEnterState(ctx, stateId) {
    if (stateId === 'STAGE_3_CHECKOUT') {
      var spec = lookupPileAndCheckoutSpec(ctx.countsById, ctx.eccentricityAccum);
      ctx.elements.weighingScale.status = 'COMPRESSING';
      ctx.elements.weighingScale.compression = 0;
      ctx.elements.weighingScale.targetCompression = Math.min(0.24, 0.04 + spec.totalMass * 0.0052);
      ctx.elements.coinStacker.targetCoins = spec.targetCoins;
      ctx.elements.coinStacker.coinColumns = spec.coinColumns;
      ctx.elements.coinStacker.coinIntervalMs = spec.coinIntervalMs;
      ctx.elements.coinStacker.extraTrayActive = spec.extraCoinTray;
    } else if (stateId === 'STATE_FAIL_OVERLOAD_COLLAPSE') {
      ctx.elements.protagonist.status = 'STUNNED_HEAD_CLUTCH';
      ctx.elements.protagonist.pallorBlend = 0.72;
      ctx.elements.protagonist.sweatDrops = 4;
      ctx.elements.protagonist.tremorAmp = 0.012;
      ctx.elements.protagonist.tremorFreq = 18;
      ctx.elements.protagonist.cameraShakeAmp = 0;
      ctx.elements.soupStation.status = 'UNCOOKED';
      ctx.elements.soupStation.utensilsPlaced = false;
    } else if (
      stateId === 'STATE_END_MODEST_RELIEF' ||
      stateId === 'STATE_END_MID_SHIVER' ||
      stateId === 'STATE_END_EXTREME_TREMOR'
    ) {
      var outSpec = lookupCheckoutOutcomeByCoins(ctx.elements.coinStacker.spawnedCoins);
      ctx.elements.soupStation.status = 'POURED';
      ctx.elements.soupStation.soupLevel = 1.0;
      ctx.elements.soupStation.utensilsPlaced = outSpec.utensilsSpawned;
      ctx.elements.protagonist.pallorBlend = outSpec.pallorBlend;
      ctx.elements.protagonist.sweatDrops = outSpec.sweatDropCount;
      ctx.elements.protagonist.tremorAmp = outSpec.bodyTremorAmp;
      ctx.elements.protagonist.tremorFreq = outSpec.bodyTremorFreq;
      ctx.elements.protagonist.cameraShakeAmp = outSpec.cameraShakeAmp;
      ctx.elements.protagonist.status =
        stateId === 'STATE_END_MODEST_RELIEF'
          ? 'RELIEVED_SMILE'
          : stateId === 'STATE_END_MID_SHIVER'
          ? 'PALE_SHIVERING'
          : 'EXTREME_TREMOR_PALE';
    }
  }

  function applyIngredientDropInput(ctx, input) {
    var itemSpec = INGREDIENT_CATALOG[input.ingredientId];
    if (!itemSpec) {
      return { accepted: false, reason: 'UNKNOWN_INGREDIENT' };
    }
    if (
      (ctx.currentState === 'STAGE_1_VEG' && itemSpec.stage !== 1) ||
      (ctx.currentState === 'STAGE_2_MEAT_NOODLE' && itemSpec.stage !== 2) ||
      (ctx.currentState !== 'STAGE_1_VEG' && ctx.currentState !== 'STAGE_2_MEAT_NOODLE')
    ) {
      return { accepted: false, reason: 'WRONG_STAGE' };
    }

    var dx = typeof input.dropOffsetX === 'number' ? input.dropOffsetX : 0;
    var dz = typeof input.dropOffsetZ === 'number' ? input.dropOffsetZ : 0;
    var radialDist = Math.hypot(dx, dz);
    var radialRatio = radialDist / ctx.bowlCaptureRadius;

    if (radialRatio > 1.0) {
      ctx.missedDrops += 1;
      return { accepted: false, reason: 'MISSED_BOWL_RIM', radialRatio: radialRatio };
    }

    ctx.countsById[itemSpec.id] = (ctx.countsById[itemSpec.id] || 0) + 1;
    var weightedEcc = radialRatio * (itemSpec.category === 'MEAT_NOODLE' ? 1.35 : 0.72);
    ctx.eccentricityAccum += weightedEcc;

    var lookup = lookupPileAndCheckoutSpec(ctx.countsById, ctx.eccentricityAccum);
    ctx.placedPieces.push({
      id: itemSpec.id,
      category: itemSpec.category,
      offsetX: dx,
      offsetZ: dz,
      radialRatio: radialRatio,
      index: ctx.placedPieces.length
    });

    ctx.elements.bowlPile.totalCount = lookup.totalCount;
    ctx.elements.bowlPile.vegCount = lookup.vegCount;
    ctx.elements.bowlPile.meatCount = lookup.meatCount;
    ctx.elements.bowlPile.totalMass = lookup.totalMass;
    ctx.elements.bowlPile.pileShape = lookup.pileShape;
    ctx.elements.bowlPile.heightScale = lookup.heightScale;
    ctx.elements.bowlPile.bowlSink = lookup.bowlSink;
    ctx.elements.bowlPile.overloadRatio = lookup.overloadRatio;

    if (lookup.overloadRatio >= 1.0) {
      ctx.elements.bowlCarrier.status = 'TIPPING_RUPTURE';
      ctx.elements.bowlCarrier.swayAngle = 0.55;
    } else if (lookup.overloadRatio >= 0.72) {
      ctx.elements.bowlCarrier.status = 'PRECARIOUS_TILT';
      ctx.elements.bowlCarrier.swayAngle = 0.14 * ((lookup.overloadRatio - 0.72) / 0.28 + 0.35);
    } else {
      ctx.elements.bowlCarrier.status = 'STABLE';
      ctx.elements.bowlCarrier.swayAngle = 0.02;
    }

    var ruptureTr = dispatchTransition(ctx, 'CARRIER_RUPTURE', input);

    return {
      accepted: true,
      lookup: lookup,
      carrierStatus: ctx.elements.bowlCarrier.status,
      collapsedTransition: ruptureTr.transitioned,
      currentState: ctx.currentState
    };
  }

  function stepCheckoutPropagation(ctx, dtMs, accumTimerRef) {
    if (ctx.currentState !== 'STAGE_3_CHECKOUT') {
      return { spawnedThisTick: 0, stateChanged: false };
    }

    var scale = ctx.elements.weighingScale;
    var stacker = ctx.elements.coinStacker;
    var spawnedNow = 0;

    if (scale.status === 'COMPRESSING') {
      var step = (dtMs / 320) * scale.targetCompression;
      scale.compression = Math.min(scale.targetCompression, scale.compression + Math.max(0.002, step));
      if (scale.compression >= scale.targetCompression - 1e-4) {
        scale.compression = scale.targetCompression;
        scale.status = 'WEIGH_LOCKED';
      }
    }

    if (scale.status === 'WEIGH_LOCKED') {
      if (stacker.status === 'IDLE') {
        stacker.status = 'DISPENSING';
        accumTimerRef.ms = 0;
      }
      if (stacker.status === 'DISPENSING') {
        accumTimerRef.ms += dtMs;
        while (accumTimerRef.ms >= stacker.coinIntervalMs && stacker.spawnedCoins < stacker.targetCoins) {
          accumTimerRef.ms -= stacker.coinIntervalMs;
          stacker.spawnedCoins += 1;
          spawnedNow += 1;
        }
        if (stacker.spawnedCoins <= 18) {
          stacker.towerTier = 'SMALL_MOUND';
        } else if (stacker.spawnedCoins <= 44) {
          stacker.towerTier = 'MULTI_ROW';
        } else {
          stacker.towerTier = 'SKY_TOWER';
        }

        var dread = lookupLiveDreadStep(stacker.spawnedCoins);
        ctx.elements.protagonist.status = dread.status;
        ctx.elements.protagonist.pallorBlend = dread.pallor;
        ctx.elements.protagonist.sweatDrops = dread.sweat;
        ctx.elements.protagonist.tremorAmp = dread.tremorAmp;
        ctx.elements.protagonist.tremorFreq = dread.tremorFreq;
        ctx.elements.protagonist.cameraShakeAmp = dread.camShake;

        if (stacker.spawnedCoins >= stacker.targetCoins) {
          stacker.status = 'DISPENSE_COMPLETE';
        }
      }
    }

    var tr = { transitioned: false };
    if (stacker.status === 'DISPENSE_COMPLETE') {
      tr = dispatchTransition(ctx, 'COIN_STACK_COMPLETE', {});
    }

    return {
      spawnedThisTick: spawnedNow,
      stateChanged: tr.transitioned,
      newState: ctx.currentState
    };
  }

  function applyTerminalAction(ctx, actionName) {
    var stateDef = FSM_STATES[ctx.currentState];
    if (!stateDef || stateDef.allowedActions.indexOf(actionName) === -1) {
      return { executed: false, reason: 'ACTION_NOT_ALLOWED_IN_STATE' };
    }
    if (actionName === 'SIP_SOUP') {
      ctx.sipCount += 1;
      ctx.elements.soupStation.soupLevel = Math.max(0.25, ctx.elements.soupStation.soupLevel - 0.18);
      return { executed: true, action: 'SIP_SOUP', sipCount: ctx.sipCount, soupLevel: ctx.elements.soupStation.soupLevel };
    }
    if (actionName === 'POKE_COIN_STACK' || actionName === 'QUAKE_COIN_TOWER') {
      ctx.coinPokeCount += 1;
      return { executed: true, action: actionName, coinPokeCount: ctx.coinPokeCount };
    }
    return { executed: false, reason: 'UNHANDLED_ACTION' };
  }

  function runScenarioSimulation(vegDrops, meatDrops, fastDragSpeed) {
    var ctx = createInitialContext();
    for (var i = 0; i < vegDrops.length; i++) {
      applyIngredientDropInput(ctx, vegDrops[i]);
      if (FSM_STATES[ctx.currentState].isTerminal) return ctx;
    }
    dispatchTransition(ctx, 'MOVE_STATION', { targetStage: 2, dropDistance: 0.25, dragSpeed: 0.8 });
    for (var j = 0; j < meatDrops.length; j++) {
      applyIngredientDropInput(ctx, meatDrops[j]);
      if (FSM_STATES[ctx.currentState].isTerminal) return ctx;
    }
    dispatchTransition(ctx, 'MOVE_STATION', {
      targetStage: 3,
      dropDistance: 0.30,
      dragSpeed: fastDragSpeed || 0.9
    });
    var timer = { ms: 0 };
    var guardSteps = 0;
    while (ctx.currentState === 'STAGE_3_CHECKOUT' && guardSteps < 600) {
      stepCheckoutPropagation(ctx, 50, timer);
      guardSteps++;
    }
    return ctx;
  }

  function verifyInteractiveStates() {
    var ctxCase1 = runScenarioSimulation(
      [
        { ingredientId: 'qingcai', dropOffsetX: 0.06, dropOffsetZ: 0.04 },
        { ingredientId: 'hakusai', dropOffsetX: -0.05, dropOffsetZ: 0.06 }
      ],
      [
        { ingredientId: 'harusame', dropOffsetX: 0.04, dropOffsetZ: -0.03 }
      ],
      0.8
    );

    var ctxCase2 = runScenarioSimulation(
      [
        { ingredientId: 'qingcai', dropOffsetX: 0.10, dropOffsetZ: 0.08 },
        { ingredientId: 'hakusai', dropOffsetX: -0.12, dropOffsetZ: 0.06 },
        { ingredientId: 'kinoko',  dropOffsetX: 0.08, dropOffsetZ: -0.10 },
        { ingredientId: 'renkon',  dropOffsetX: -0.09, dropOffsetZ: -0.08 },
        { ingredientId: 'tofu',    dropOffsetX: 0.04, dropOffsetZ: 0.05 },
        { ingredientId: 'qingcai', dropOffsetX: -0.06, dropOffsetZ: 0.09 }
      ],
      [
        { ingredientId: 'harusame',    dropOffsetX: 0.05, dropOffsetZ: 0.04 },
        { ingredientId: 'chukamen',    dropOffsetX: -0.06, dropOffsetZ: 0.05 },
        { ingredientId: 'sliced_meat', dropOffsetX: 0.12, dropOffsetZ: -0.06 },
        { ingredientId: 'meatball',    dropOffsetX: -0.10, dropOffsetZ: -0.08 },
        { ingredientId: 'shrimp',      dropOffsetX: 0.09, dropOffsetZ: 0.10 },
        { ingredientId: 'sliced_meat', dropOffsetX: -0.08, dropOffsetZ: 0.07 },
        { ingredientId: 'shrimp',      dropOffsetX: 0.07, dropOffsetZ: -0.09 },
        { ingredientId: 'yuba',        dropOffsetX: 0.00, dropOffsetZ: 0.04 },
        { ingredientId: 'meatball',    dropOffsetX: 0.05, dropOffsetZ: -0.04 },
        { ingredientId: 'chukamen',    dropOffsetX: -0.04, dropOffsetZ: 0.06 }
      ],
      0.9
    );

    var ctxCase3 = runScenarioSimulation(
      [],
      [
        { ingredientId: 'meatball',    dropOffsetX: 0.44, dropOffsetZ: 0.36 },
        { ingredientId: 'sliced_meat', dropOffsetX: 0.42, dropOffsetZ: 0.38 },
        { ingredientId: 'meatball',    dropOffsetX: 0.45, dropOffsetZ: 0.35 },
        { ingredientId: 'shrimp',      dropOffsetX: 0.43, dropOffsetZ: 0.37 },
        { ingredientId: 'meatball',    dropOffsetX: 0.44, dropOffsetZ: 0.36 },
        { ingredientId: 'sliced_meat', dropOffsetX: 0.41, dropOffsetZ: 0.39 },
        { ingredientId: 'meatball',    dropOffsetX: 0.45, dropOffsetZ: 0.35 }
      ],
      1.0
    );

    var ctxCaseMid = runScenarioSimulation(
      [
        { ingredientId: 'qingcai', dropOffsetX: 0.08, dropOffsetZ: 0.06 },
        { ingredientId: 'kinoko',  dropOffsetX: -0.08, dropOffsetZ: 0.05 },
        { ingredientId: 'tofu',    dropOffsetX: 0.05, dropOffsetZ: -0.07 }
      ],
      [
        { ingredientId: 'chukamen',    dropOffsetX: 0.06, dropOffsetZ: 0.05 },
        { ingredientId: 'sliced_meat', dropOffsetX: -0.07, dropOffsetZ: 0.06 },
        { ingredientId: 'yuba',        dropOffsetX: 0.04, dropOffsetZ: -0.05 }
      ],
      0.85
    );

    var passed =
      ctxCase1.currentState === 'STATE_END_MODEST_RELIEF' &&
      ctxCase2.currentState === 'STATE_END_EXTREME_TREMOR' &&
      ctxCase3.currentState === 'STATE_FAIL_OVERLOAD_COLLAPSE' &&
      ctxCaseMid.currentState === 'STATE_END_MID_SHIVER';

    if (!passed) {
      throw new Error(
        'FSM verification failed: ' +
          JSON.stringify({
            c1: ctxCase1.currentState,
            c2: ctxCase2.currentState,
            c3: ctxCase3.currentState,
            cMid: ctxCaseMid.currentState
          })
      );
    }

    return {
      passed: true,
      cases: [
        {
          caseLabel: 'Case 1 (控えめ入力)',
          concreteInput: '第1段階: qingcai×1, hakusai×1 (offset≤0.08) → 第2段階: harusame×1 (offset 0.05) → 第3段階移動(dropDistance=0.30)',
          firingGuardExpr: 'coinStacker.status === "DISPENSE_COMPLETE" && spawnedCoins >= 1 && spawnedCoins <= 18 (spawnedCoins=' + ctxCase1.elements.coinStacker.spawnedCoins + ', overloadRatio=' + ctxCase1.elements.bowlPile.overloadRatio + ' < 1.0)',
          terminalStateId: ctxCase1.currentState,
          structuralChanges: '赤い麻辣スープ面とレンゲ・木箸メッシュが出現し、コインは2列11枚の小山のみ。主人公はRELIEVED_SMILE（青ざめ0・震え0）。次操作としてお椀タップ摂食(SIP_SOUP)および空ボウルリセットが有効。'
        },
        {
          caseLabel: 'Case 2 (山盛り入力)',
          concreteInput: '第1段階: 野菜6個で土台形成 → 第2段階: 麺・肉・団子・エビ・湯葉10個投入 → 第3段階移動(dropDistance=0.30)',
          firingGuardExpr: 'coinStacker.status === "DISPENSE_COMPLETE" && spawnedCoins >= 45 (spawnedCoins=' + ctxCase2.elements.coinStacker.spawnedCoins + ', overloadRatio=' + ctxCase2.elements.bowlPile.overloadRatio + ' < 1.0)',
          terminalStateId: ctxCase2.currentState,
          structuralChanges: '拡張真鍮コイントレイが出現し9列・' + ctxCase2.elements.coinStacker.spawnedCoins + '枚の巨大コイン塔がそびえ、主人公が真っ青(pallor=1.0)・冷や汗7粒・全身激震(amp=0.082)+カメラ微振動へ変化。レンゲは非表示でSIP_SOUPは不可、巨大コイン塔タップ共鳴(QUAKE_COIN_TOWER)と空ボウルリセットのみ有効。'
        },
        {
          caseLabel: 'Case 3 (過負荷破綻入力・目標不成立)',
          concreteInput: '第1段階: 野菜0個(土台なし)のまま第2段階へ移動 → 重い meatball/sliced_meat/shrimp 7個を縁寄り座標(offsetX=0.41..0.45, offsetZ=0.35..0.39, radialRatio≈0.79)へ連続投入',
          firingGuardExpr: 'bowlCarrier.status === "TIPPING_RUPTURE" && bowlPile.overloadRatio >= 1.0 (overloadRatio=' + ctxCase3.elements.bowlPile.overloadRatio + ')',
          terminalStateId: ctxCase3.currentState,
          structuralChanges: '自動補正を行わずお椀が横転(TIPPED_COLLAPSED)し具材メッシュがカウンター上に物理散乱。スープ未注入・コイン積算0枚・レジ未計量ロック。具材追加・会計・摂食すべて無効化され、空ボウル置き場タップ(RESET_NEW_BOWL)のみ実行可能。'
        }
      ],
      midTierBonusCase: {
        terminalStateId: ctxCaseMid.currentState,
        spawnedCoins: ctxCaseMid.elements.coinStacker.spawnedCoins
      }
    };
  }

  return {
    INGREDIENT_CATALOG: INGREDIENT_CATALOG,
    VEG_BUCKETS: VEG_BUCKETS,
    MEAT_BUCKETS: MEAT_BUCKETS,
    PILE_AND_COIN_MATRIX: PILE_AND_COIN_MATRIX,
    CHECKOUT_OUTCOME_TABLE: CHECKOUT_OUTCOME_TABLE,
    LIVE_DREAD_STEP_TABLE: LIVE_DREAD_STEP_TABLE,
    FSM_STATES: FSM_STATES,
    FSM_TRANSITIONS: FSM_TRANSITIONS,
    PROPAGATION_RULES_DECLARATION: PROPAGATION_RULES_DECLARATION,
    lookupPileAndCheckoutSpec: lookupPileAndCheckoutSpec,
    lookupLiveDreadStep: lookupLiveDreadStep,
    lookupCheckoutOutcomeByCoins: lookupCheckoutOutcomeByCoins,
    createInitialContext: createInitialContext,
    dispatchTransition: dispatchTransition,
    applyIngredientDropInput: applyIngredientDropInput,
    stepCheckoutPropagation: stepCheckoutPropagation,
    applyTerminalAction: applyTerminalAction,
    verifyInteractiveStates: verifyInteractiveStates
  };
});
