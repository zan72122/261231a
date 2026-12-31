/**
 * js/balancePhysicsGrowth.js
 * 【手法指定・独立モジュール】
 * 1. 天びんの傾き物理計算：両皿の重さの差から生まれる重力駆動トルク、支点下重心の振り子復元トルク、
 *    載荷質量を含む慣性モーメント、軸受粘性減衰、および吊り皿の二次振り子減衰を積分計算する。
 * 2. けんじゃの石の成長モデル：傾きの持続時間と傾斜角強度の非線形微分成長式により原石の成長量と
 *    成長段階（小粒の丸石 / 中粒の多面石 / 大粒の輝く結晶石）および色エッセンス比率を進め、
 *    限界角超過時のこぼれ落ち破綻と水平復帰時の収穫成立を判定する。
 */
(function (global) {
  'use strict';

  var GRAVITY = 9.8;

  // 核の指示文の物量数値（3段階：小さな天びん → 大きな天びん → 玉の色が増えた天びん）
  var STAGE_CONFIGS = [
    {
      stageIndex: 0,
      id: 'SMALL_SCALE',
      colorCount: 3,       // 赤・青・黄
      maxPanOrbs: 4,       // 片皿最大4個
      shelfSlots: 4,       // 下段4枠（累計4個で次段階）
      armLength: 1.85,
      beamInertia: 10.5,
      restoringTorque: 82.0,
      pivotStiffness: 48.0,
      damping: 68.0,
      warnAngle: 0.35,     // 警告域開始角（rad）: |dM|=3 で突入
      spillAngle: 0.485    // 限界こぼれ落ち角（rad）: |dM|>=4 で超過破綻
    },
    {
      stageIndex: 1,
      id: 'LARGE_SCALE',
      colorCount: 3,       // 赤・青・黄
      maxPanOrbs: 7,       // 片皿最大7個
      shelfSlots: 6,       // 中段6枠（累計10個で次段階）
      armLength: 2.45,
      beamInertia: 17.5,
      restoringTorque: 136.0,
      pivotStiffness: 80.0,
      damping: 112.0,
      warnAngle: 0.37,     // |dM|=4 で突入
      spillAngle: 0.515    // |dM|>=5 で超過破綻
    },
    {
      stageIndex: 2,
      id: 'CHROMATIC_GRAND_SCALE',
      colorCount: 5,       // 赤・青・黄・緑・紫
      maxPanOrbs: 8,       // 片皿最大8個
      shelfSlots: 8,       // 上段8枠（全18枠）
      armLength: 2.85,
      beamInertia: 24.0,
      restoringTorque: 186.0,
      pivotStiffness: 110.0,
      damping: 152.0,
      warnAngle: 0.38,     // |dM|=4..5 で突入
      spillAngle: 0.530    // |dM|>=6 で超過破綻
    }
  ];

  var GROWTH_CONSTANTS = {
    TILT_DEADZONE: 0.055,     // 石が育ち始める最小傾斜角（rad）
    LEVEL_ANGLE_EPS: 0.045,   // 水平復帰とみなす角度許容幅（rad）
    LEVEL_OMEGA_EPS: 0.095,   // 水平静止とみなす角速度許容幅（rad/s）
    LEVEL_HOLD_SEC: 0.16,     // 水平確定に必要な静止持続時間（秒）
    BASE_GROWTH_RATE: 0.48,   // 基準成長速度
    SUSTAIN_ACCEL: 0.34,      // 傾き持続時間による成長加速係数
    SUSTAIN_CAP_SEC: 8.0,     // 持続加速の上限秒数
    ANGLE_EXPONENT: 1.32,     // 深い傾きほど速く育つ角度非線形指数
    TAP_PULSE_GAIN: 0.24,     // 熟成タップ1回あたりの成長ゲイン
    TIER1_MIN: 0.18,          // 第1成長：小粒の丸石
    TIER2_MIN: 1.15,          // 第2成長：中粒の多面石
    TIER3_MIN: 2.40,          // 第3成長：大粒の輝く結晶石
    MAX_GROWTH: 3.60
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function computeStoneTier(growthValue) {
    if (growthValue >= GROWTH_CONSTANTS.TIER3_MIN) return 3;
    if (growthValue >= GROWTH_CONSTANTS.TIER2_MIN) return 2;
    if (growthValue >= GROWTH_CONSTANTS.TIER1_MIN) return 1;
    return 0;
  }

  function createBalancePhysicsEngine(initialStageIndex) {
    var stageIdx = clamp(initialStageIndex || 0, 0, STAGE_CONFIGS.length - 1);

    var state = {
      stageIndex: stageIdx,
      theta: 0.0,               // 竿の傾斜角（rad、右皿下がりが正）
      omega: 0.0,               // 竿の角速度（rad/s）
      alpha: 0.0,               // 竿の角加速度（rad/s^2）
      panSwingLeft: 0.0,        // 左吊り皿の二次振り子角
      panOmegaLeft: 0.0,
      panSwingRight: 0.0,       // 右吊り皿の二次振り子角
      panOmegaRight: 0.0,
      massLeft: 0.0,
      massRight: 0.0,
      tiltDuration: 0.0,        // 現在の傾斜持続時間（秒）
      peakTiltRatio: 0.0,       // 育成中に到達した最大傾斜率
      levelSettleTimer: 0.0,    // 水平静止持続タイマー（秒）
      growthValue: 0.0,         // けんじゃの石の連続成長値 G
      stoneTier: 0,             // 0:未形成, 1:小粒丸石, 2:中粒多面石, 3:大粒結晶石
      hasSeedCore: false,       // 原石核が出現しているか
      inWarningZone: false,     // 限界寸前の危うい傾き域にあるか
      warningTremor: 0.0,       // 警告域でのガタつき振幅
      colorEssence: { red: 0, blue: 0, yellow: 0, green: 0, purple: 0 },
      dominantColor: 'yellow'
    };

    function getStageConfig() {
      return STAGE_CONFIGS[state.stageIndex];
    }

    function setStage(newStageIndex) {
      state.stageIndex = clamp(newStageIndex, 0, STAGE_CONFIGS.length - 1);
      state.theta = 0.0;
      state.omega = 0.0;
      state.alpha = 0.0;
      state.panSwingLeft = 0.0;
      state.panOmegaLeft = 0.0;
      state.panSwingRight = 0.0;
      state.panOmegaRight = 0.0;
      resetCrystalGrowth();
    }

    function resetCrystalGrowth() {
      state.tiltDuration = 0.0;
      state.peakTiltRatio = 0.0;
      state.levelSettleTimer = 0.0;
      state.growthValue = 0.0;
      state.stoneTier = 0;
      state.hasSeedCore = false;
      state.inWarningZone = false;
      state.warningTremor = 0.0;
      state.colorEssence = { red: 0, blue: 0, yellow: 0, green: 0, purple: 0 };
    }

    function dominantColorFromEssence() {
      var best = state.dominantColor || 'yellow';
      var bestVal = -1;
      var keys = ['red', 'blue', 'yellow', 'green', 'purple'];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (state.colorEssence[k] > bestVal) {
          bestVal = state.colorEssence[k];
          best = k;
        }
      }
      return best;
    }

    function accumulateColorWeights(colorWeights, amount) {
      if (!colorWeights) return;
      var keys = ['red', 'blue', 'yellow', 'green', 'purple'];
      var total = 0;
      for (var i = 0; i < keys.length; i++) {
        total += (colorWeights[keys[i]] || 0);
      }
      if (total <= 0) return;
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        var w = (colorWeights[k] || 0) / total;
        state.colorEssence[k] += w * amount;
      }
      state.dominantColor = dominantColorFromEssence();
    }

    function applyRipenTapPulse(colorWeights) {
      var cfg = getStageConfig();
      var absTheta = Math.abs(state.theta);
      if (absTheta <= GROWTH_CONSTANTS.TILT_DEADZONE) {
        state.omega += 0.04;
        return { pulsed: false, growthAdded: 0 };
      }
      var dir = state.theta >= 0 ? 1.0 : -1.0;
      var normTilt = clamp(
        (absTheta - GROWTH_CONSTANTS.TILT_DEADZONE) / (cfg.spillAngle - GROWTH_CONSTANTS.TILT_DEADZONE),
        0.0,
        1.0
      );
      state.omega += dir * (0.055 + 0.035 * normTilt);
      if (dir > 0) state.panOmegaRight += 0.20;
      else state.panOmegaLeft -= 0.20;

      var deltaG = GROWTH_CONSTANTS.TAP_PULSE_GAIN * (0.45 + 0.85 * normTilt);
      state.growthValue = Math.min(GROWTH_CONSTANTS.MAX_GROWTH, state.growthValue + deltaG);
      state.tiltDuration += 0.45;
      state.hasSeedCore = true;
      state.stoneTier = computeStoneTier(state.growthValue);
      accumulateColorWeights(colorWeights, deltaG);
      return { pulsed: true, growthAdded: deltaG, stoneTier: state.stoneTier };
    }

    function applyPanDropImpulse(side, impulseStrength) {
      var s = impulseStrength || 0.10;
      if (side === 'left') {
        state.omega -= s;
        state.panOmegaLeft += s * 1.8;
      } else if (side === 'right') {
        state.omega += s;
        state.panOmegaRight -= s * 1.8;
      }
    }

    function step(dt, massLeft, massRight, colorWeights, interactionLocked) {
      var cfg = getStageConfig();
      var clampedDt = clamp(dt, 0.0005, 0.05);
      var substeps = 4;
      var h = clampedDt / substeps;

      state.massLeft = massLeft;
      state.massRight = massRight;

      for (var s = 0; s < substeps; s++) {
        var totalInertia = cfg.beamInertia + (massLeft + massRight) * cfg.armLength * cfg.armLength;
        var driveTorque = (massRight - massLeft) * GRAVITY * cfg.armLength * Math.cos(state.theta);
        var restoreTorque = -cfg.restoringTorque * Math.sin(state.theta) - cfg.pivotStiffness * state.theta;
        var dampingTorque = -cfg.damping * state.omega;

        state.alpha = (driveTorque + restoreTorque + dampingTorque) / Math.max(1.0, totalInertia);
        state.omega += state.alpha * h;
        state.theta += state.omega * h;
        state.theta = clamp(state.theta, -0.82, 0.82);

        var panAccelL = -26.0 * state.panSwingLeft - 6.0 * state.panOmegaLeft - 0.30 * state.alpha;
        var panAccelR = -26.0 * state.panSwingRight - 6.0 * state.panOmegaRight - 0.30 * state.alpha;
        state.panOmegaLeft += panAccelL * h;
        state.panSwingLeft += state.panOmegaLeft * h;
        state.panOmegaRight += panAccelR * h;
        state.panSwingRight += state.panOmegaRight * h;
      }

      var absTheta = Math.abs(state.theta);

      if (!interactionLocked && absTheta >= cfg.spillAngle) {
        var spillSide = state.theta > 0 ? 'right' : 'left';
        return {
          event: 'SPILL_SHATTER',
          spillSide: spillSide,
          lostGrowth: state.growthValue,
          lostTier: state.stoneTier,
          theta: state.theta
        };
      }

      state.inWarningZone = absTheta >= cfg.warnAngle;
      if (state.inWarningZone) {
        var warnProgress = clamp((absTheta - cfg.warnAngle) / Math.max(0.02, cfg.spillAngle - cfg.warnAngle), 0.0, 1.0);
        state.warningTremor = warnProgress;
      } else {
        state.warningTremor = Math.max(0.0, state.warningTremor - clampedDt * 4.0);
      }

      if (!interactionLocked && absTheta > GROWTH_CONSTANTS.TILT_DEADZONE && massLeft !== massRight) {
        state.levelSettleTimer = 0.0;
        state.tiltDuration += clampedDt;
        state.hasSeedCore = true;

        var normAngle = clamp(
          (absTheta - GROWTH_CONSTANTS.TILT_DEADZONE) / (cfg.spillAngle - GROWTH_CONSTANTS.TILT_DEADZONE),
          0.0,
          1.0
        );
        if (normAngle > state.peakTiltRatio) {
          state.peakTiltRatio = normAngle;
        }

        var angleFactor = Math.pow(Math.max(0.0, normAngle), GROWTH_CONSTANTS.ANGLE_EXPONENT);
        var sustainFactor = 1.0 + GROWTH_CONSTANTS.SUSTAIN_ACCEL * Math.min(state.tiltDuration, GROWTH_CONSTANTS.SUSTAIN_CAP_SEC);
        var dG = GROWTH_CONSTANTS.BASE_GROWTH_RATE * angleFactor * sustainFactor * clampedDt;

        if (state.growthValue < 0.06) {
          dG += 0.08 * normAngle;
        }

        state.growthValue = Math.min(GROWTH_CONSTANTS.MAX_GROWTH, state.growthValue + dG);
        state.stoneTier = computeStoneTier(state.growthValue);
        accumulateColorWeights(colorWeights, dG);
      }

      if (
        !interactionLocked &&
        massLeft === massRight &&
        absTheta <= GROWTH_CONSTANTS.LEVEL_ANGLE_EPS &&
        Math.abs(state.omega) <= GROWTH_CONSTANTS.LEVEL_OMEGA_EPS
      ) {
        state.levelSettleTimer += clampedDt;
        if (state.levelSettleTimer >= GROWTH_CONSTANTS.LEVEL_HOLD_SEC && state.stoneTier >= 1) {
          var harvested = {
            event: 'HARVEST_STONE',
            tier: state.stoneTier,
            growthValue: state.growthValue,
            tiltDuration: state.tiltDuration,
            peakTiltRatio: state.peakTiltRatio,
            dominantColor: dominantColorFromEssence(),
            colorEssence: {
              red: state.colorEssence.red,
              blue: state.colorEssence.blue,
              yellow: state.colorEssence.yellow,
              green: state.colorEssence.green,
              purple: state.colorEssence.purple
            }
          };
          resetCrystalGrowth();
          return harvested;
        } else if (state.levelSettleTimer >= GROWTH_CONSTANTS.LEVEL_HOLD_SEC && state.hasSeedCore && state.stoneTier === 0) {
          resetCrystalGrowth();
          return { event: 'CORE_FADED_UNRIPE' };
        }
      } else {
        state.levelSettleTimer = 0.0;
      }

      return { event: 'NONE' };
    }

    return {
      state: state,
      getStageConfig: getStageConfig,
      setStage: setStage,
      resetCrystalGrowth: resetCrystalGrowth,
      applyRipenTapPulse: applyRipenTapPulse,
      applyPanDropImpulse: applyPanDropImpulse,
      step: step
    };
  }

  var api = {
    STAGE_CONFIGS: STAGE_CONFIGS,
    GROWTH_CONSTANTS: GROWTH_CONSTANTS,
    computeStoneTier: computeStoneTier,
    createBalancePhysicsEngine: createBalancePhysicsEngine
  };

  global.BalancePhysicsGrowth = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
