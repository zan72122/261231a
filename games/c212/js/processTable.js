/**
 * js/processTable.js
 * 独立工程表モジュール：有限状態機械（FSM）データ宣言・加工量数値パラメータ蓄積・連鎖伝播・到達状態検証
 *
 * 核の指示文の物量定数：
 * - BOLTS_PER_CYCLE = 1（丸棒から1本のボルトが生まれ、完成棚へ1本ずつ並び続ける）
 * - ACCUMULATION_KINDS = 2（「完成ボルトの列」と「金属の削りくずの山」の2種類のみを永続蓄積）
 */

export const CORE_SPEC_CONSTANTS = Object.freeze({
  BOLTS_PER_CYCLE: 1,
  ACCUMULATION_KINDS: 2,
  MIN_CUT_POS: 0.24,
  MAX_CUT_POS: 0.88,
  COLD_HEAT_LIMIT: 0.28,
  PLASTIC_HEAT_MIN: 0.45,
  OVERHEAT_LIMIT: 1.12,
  MIN_FORGE_IMPULSE: 0.35,
  HEAVY_FORGE_IMPULSE: 0.78,
  MAX_FORGE_IMPULSE: 1.38,
  MIN_THREAD_BITE: 0.18,
  MIRROR_THREAD_BITE: 0.42,
  MAX_THREAD_BITE: 0.84,
  MIRROR_MAX_FEED_VEL: 0.58,
  SHEAR_FEED_VEL: 0.92,
  THREAD_COMPLETE_PROGRESS: 0.92
});

export const STATE_IDS = Object.freeze({
  STAGE_CUT: 'STAGE_CUT',
  STAGE_HEAT: 'STAGE_HEAT',
  STAGE_FORGE: 'STAGE_FORGE',
  STAGE_THREAD: 'STAGE_THREAD',
  TERMINAL_BOLT_STANDARD: 'TERMINAL_BOLT_STANDARD',
  TERMINAL_BOLT_MIRROR_HEAVY: 'TERMINAL_BOLT_MIRROR_HEAVY',
  TERMINAL_FAIL_SHORT_DROP: 'TERMINAL_FAIL_SHORT_DROP',
  TERMINAL_FAIL_FORGE_CRACK: 'TERMINAL_FAIL_FORGE_CRACK',
  TERMINAL_FAIL_THREAD_SHEAR: 'TERMINAL_FAIL_THREAD_SHEAR'
});

/**
 * 塑性変形効率関数：赤熱温度パラメータから鍛造変形係数を算出
 */
export function computePlasticity(heat) {
  if (heat < 0.20) return 0.14;
  if (heat <= 1.05) {
    return 0.18 + 0.88 * Math.sin(((heat - 0.20) / 0.85) * (Math.PI * 0.5));
  }
  return 1.06 + (heat - 1.05) * 0.6;
}

/**
 * 初期加工ワークピース数値パラメータ生成
 */
export function createInitialWorkpieceParams() {
  return {
    cutPosition: 0.54,
    cutProgress: 0.0,
    billetLength: 0.46,
    billetVolume: 0.0046,
    heatAccumulated: 0.0,
    inFurnaceRatio: 0.0,
    thermalPhase: 'COLD_RIGID',
    forgeImpulseTotal: 0.0,
    forgeBlowCount: 0,
    forgePeakForce: 0.0,
    lastBlowTimestamp: 0,
    rhythmConsistency: 0.75,
    shaftRadius: 0.052,
    headWidth: 0.054,
    headHeight: 0.042,
    grainDensity: 0.30,
    threadBiteDepth: 0.0,
    threadBiteWeightedSum: 0.0,
    threadSampleWeight: 0.0,
    threadBiteAvg: 0.0,
    threadAxialProgress: 0.0,
    threadFeedVelocityPeak: 0.0,
    threadPitch: 0.028,
    threadGrooveDepth: 0.0,
    surfaceLuster: 0.35,
    surfaceRoughness: 0.42
  };
}

/**
 * 連動構成要素（炉・素体・旋盤チャック・真鍮切粉受け皿）の状態モデル
 * 2段階以上の状態伝播ルールを駆動する状態変数群
 */
export function createInitialLinkedElementsState() {
  return {
    furnace: {
      id: 'ForgeFurnace',
      status: 'EMBER_IDLE',
      emberIntensity: 0.42,
      bellowsDraft: 0.0
    },
    workpieceElement: {
      id: 'BilletWorkpiece',
      status: 'RAW_BAR_ATTACHED',
      plasticity: 0.14,
      clampedRadius: 0.052
    },
    latheChuck: {
      id: 'LatheThreeJawChuck',
      status: 'IDLE_OPEN',
      jawApertureRadius: 0.115,
      spindleRpm: 0
    },
    threadingCarriage: {
      id: 'ThreadingToolCarriage',
      status: 'RETRACTED_IDLE',
      engagedBite: 0.0
    },
    brassChipTray: {
      id: 'SpringBrassChipTray',
      status: 'TRAY_LIGHT',
      springCompression: 0.0,
      overflowSpillActive: false
    }
  };
}

/**
 * 永続蓄積モデル（核の指示文の2種類：完成ボルトの列 ＋ 金属の削りくずの山）
 */
export function createInitialAccumulationState() {
  return {
    completedBolts: [],
    shavingsPile: {
      cutDustCount: 0,
      forgeScaleCount: 0,
      threadCoilCount: 0,
      totalMass: 0.0
    }
  };
}

/**
 * 有限状態機械（FSM）のデータ宣言テーブル
 * 各状態の許可入力・パラメータ更新・排他的遷移ガード条件式・構造変化定義
 */
export const PROCESS_FSM_TABLE = Object.freeze({
  [STATE_IDS.STAGE_CUT]: {
    id: STATE_IDS.STAGE_CUT,
    stageIndex: 1,
    isTerminal: false,
    isGoalAchieved: false,
    allowedInputs: ['CUT_AIM', 'CUT_STROKE'],
    meshComposition: 'CONTINUOUS_RAW_BAR_ON_VBLOCK',
    physicalStatus: 'AWAITING_SAW_CUT',
    transitions: [
      {
        id: 'TR_CUT_TO_FAIL_SHORT_OR_CLAMP',
        target: STATE_IDS.TERMINAL_FAIL_SHORT_DROP,
        conditionExpr: 'p.cutProgress >= 1.0 && (p.cutPosition < 0.24 || p.cutPosition > 0.88)',
        guard: (p) =>
          p.cutProgress >= 1.0 &&
          (p.cutPosition < CORE_SPEC_CONSTANTS.MIN_CUT_POS ||
            p.cutPosition > CORE_SPEC_CONSTANTS.MAX_CUT_POS),
        structuralEffect: 'DROP_UNWORKABLE_STUB_TO_SCRAP_CHUTE_AND_LOCK_TOOLS'
      },
      {
        id: 'TR_CUT_TO_HEAT',
        target: STATE_IDS.STAGE_HEAT,
        conditionExpr: 'p.cutProgress >= 1.0 && p.cutPosition >= 0.24 && p.cutPosition <= 0.88',
        guard: (p) =>
          p.cutProgress >= 1.0 &&
          p.cutPosition >= CORE_SPEC_CONSTANTS.MIN_CUT_POS &&
          p.cutPosition <= CORE_SPEC_CONSTANTS.MAX_CUT_POS,
        structuralEffect: 'DETACH_MEASURED_BILLET_AND_UNLOCK_FURNACE_TONGS'
      }
    ]
  },

  [STATE_IDS.STAGE_HEAT]: {
    id: STATE_IDS.STAGE_HEAT,
    stageIndex: 2,
    isTerminal: false,
    isGoalAchieved: false,
    allowedInputs: ['FURNACE_DRAG', 'FURNACE_HEAT_STEP', 'PLACE_ON_ANVIL'],
    meshComposition: 'CUT_CYLINDER_BILLET_FREE_FOR_HEARTH',
    physicalStatus: 'THERMAL_SOAKING',
    transitions: [
      {
        id: 'TR_HEAT_TO_FORGE',
        target: STATE_IDS.STAGE_FORGE,
        conditionExpr: "input.type === 'PLACE_ON_ANVIL' && input.anvilDistance <= 0.62",
        guard: (_p, input) =>
          input && input.type === 'PLACE_ON_ANVIL' && input.anvilDistance <= 0.62,
        structuralEffect: 'SEAT_BILLET_UPRIGHT_IN_ANVIL_BOLSTER_AT_CURRENT_HEAT'
      }
    ]
  },

  [STATE_IDS.STAGE_FORGE]: {
    id: STATE_IDS.STAGE_FORGE,
    stageIndex: 3,
    isTerminal: false,
    isGoalAchieved: false,
    allowedInputs: ['HAMMER_BLOW', 'COOL_STEP', 'RETURN_TO_FURNACE', 'MOUNT_ON_LATHE'],
    meshComposition: 'UPSET_HEX_HEAD_AND_FORGED_SHAFT_ON_ANVIL',
    physicalStatus: 'PLASTIC_UPSETTING',
    transitions: [
      {
        id: 'TR_FORGE_TO_FAIL_CRACK',
        target: STATE_IDS.TERMINAL_FAIL_FORGE_CRACK,
        conditionExpr:
          "(input.type === 'HAMMER_BLOW') && ((p.heatAccumulated < 0.28 && input.strikeForce > 0.62) || p.heatAccumulated > 1.12 || p.forgeImpulseTotal > 1.38)",
        guard: (p, input) =>
          Boolean(
            input &&
              input.type === 'HAMMER_BLOW' &&
              ((p.heatAccumulated < CORE_SPEC_CONSTANTS.COLD_HEAT_LIMIT &&
                input.strikeForce > 0.62) ||
                p.heatAccumulated > CORE_SPEC_CONSTANTS.OVERHEAT_LIMIT ||
                p.forgeImpulseTotal > CORE_SPEC_CONSTANTS.MAX_FORGE_IMPULSE)
          ),
        structuralEffect: 'SPLIT_BILLET_INTO_TWO_FRACTURED_SLAG_PIECES_AND_LOCK_LATHE'
      },
      {
        id: 'TR_FORGE_BACK_TO_HEAT',
        target: STATE_IDS.STAGE_HEAT,
        conditionExpr: "input.type === 'RETURN_TO_FURNACE' && input.furnaceDistance <= 0.62",
        guard: (_p, input) =>
          Boolean(input && input.type === 'RETURN_TO_FURNACE' && input.furnaceDistance <= 0.62),
        structuralEffect: 'LIFT_PARTIAL_FORGING_BACK_TO_HEARTH'
      },
      {
        id: 'TR_FORGE_TO_THREAD',
        target: STATE_IDS.STAGE_THREAD,
        conditionExpr:
          "input.type === 'MOUNT_ON_LATHE' && input.latheDistance <= 0.68 && p.forgeImpulseTotal >= 0.35",
        guard: (p, input) =>
          Boolean(
            input &&
              input.type === 'MOUNT_ON_LATHE' &&
              input.latheDistance <= 0.68 &&
              p.forgeImpulseTotal >= CORE_SPEC_CONSTANTS.MIN_FORGE_IMPULSE
          ),
        structuralEffect: 'CLAMP_THREE_JAW_CHUCK_TO_FORGED_RADIUS_AND_SPIN_SPINDLE'
      }
    ]
  },

  [STATE_IDS.STAGE_THREAD]: {
    id: STATE_IDS.STAGE_THREAD,
    stageIndex: 4,
    isTerminal: false,
    isGoalAchieved: false,
    allowedInputs: ['THREAD_CUT_DRAG'],
    meshComposition: 'SPINNING_FORGED_BOLT_WITH_GROWING_3D_HELICAL_MESH',
    physicalStatus: 'HELICAL_SINGLE_POINT_THREADING',
    transitions: [
      {
        id: 'TR_THREAD_TO_FAIL_SHEAR',
        target: STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR,
        conditionExpr:
          "input.type === 'THREAD_CUT_DRAG' && (input.biteDepth > 0.84 || (input.biteDepth > 0.35 && input.feedVelocity > 0.92))",
        guard: (_p, input) =>
          Boolean(
            input &&
              input.type === 'THREAD_CUT_DRAG' &&
              (input.biteDepth > CORE_SPEC_CONSTANTS.MAX_THREAD_BITE ||
                (input.biteDepth > 0.35 &&
                  input.feedVelocity > CORE_SPEC_CONSTANTS.SHEAR_FEED_VEL))
          ),
        structuralEffect: 'TORSIONAL_SHEAR_BREAK_ON_SHAFT_HALT_SPINDLE_JAM_TRAY'
      },
      {
        id: 'TR_THREAD_TO_MIRROR_HEAVY_BOLT',
        target: STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY,
        conditionExpr:
          'p.threadAxialProgress >= 0.92 && p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadBiteAvg <= 0.84 && p.threadFeedVelocityPeak <= 0.58',
        guard: (p) =>
          p.threadAxialProgress >= CORE_SPEC_CONSTANTS.THREAD_COMPLETE_PROGRESS &&
          p.forgeImpulseTotal >= CORE_SPEC_CONSTANTS.HEAVY_FORGE_IMPULSE &&
          p.threadBiteAvg >= CORE_SPEC_CONSTANTS.MIRROR_THREAD_BITE &&
          p.threadBiteAvg <= CORE_SPEC_CONSTANTS.MAX_THREAD_BITE &&
          p.threadFeedVelocityPeak <= CORE_SPEC_CONSTANTS.MIRROR_MAX_FEED_VEL,
        structuralEffect: 'STORE_HEAVY_DEEP_HELIX_MIRROR_BOLT_ON_RACK_AND_FEED_NEW_BAR'
      },
      {
        id: 'TR_THREAD_TO_STANDARD_BOLT',
        target: STATE_IDS.TERMINAL_BOLT_STANDARD,
        conditionExpr:
          'p.threadAxialProgress >= 0.92 && p.threadBiteAvg >= 0.18 && p.threadBiteAvg <= 0.84 && !(p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadFeedVelocityPeak <= 0.58)',
        guard: (p) =>
          p.threadAxialProgress >= CORE_SPEC_CONSTANTS.THREAD_COMPLETE_PROGRESS &&
          p.threadBiteAvg >= CORE_SPEC_CONSTANTS.MIN_THREAD_BITE &&
          p.threadBiteAvg <= CORE_SPEC_CONSTANTS.MAX_THREAD_BITE &&
          !(
            p.forgeImpulseTotal >= CORE_SPEC_CONSTANTS.HEAVY_FORGE_IMPULSE &&
            p.threadBiteAvg >= CORE_SPEC_CONSTANTS.MIRROR_THREAD_BITE &&
            p.threadFeedVelocityPeak <= CORE_SPEC_CONSTANTS.MIRROR_MAX_FEED_VEL
          ),
        structuralEffect: 'STORE_STANDARD_SATIN_HELIX_BOLT_ON_RACK_AND_FEED_NEW_BAR'
      }
    ]
  },

  [STATE_IDS.TERMINAL_BOLT_STANDARD]: {
    id: STATE_IDS.TERMINAL_BOLT_STANDARD,
    stageIndex: 5,
    isTerminal: true,
    isGoalAchieved: true,
    allowedInputs: ['FEED_NEXT_BAR'],
    meshComposition: 'INTACT_STANDARD_HEX_BOLT_WITH_MEDIUM_HELIX_ON_DISPLAY_SHELF',
    physicalStatus: 'COMPLETED_SATIN_STEEL_RACKED',
    transitions: [
      {
        id: 'TR_STD_DONE_TO_NEXT_BAR',
        target: STATE_IDS.STAGE_CUT,
        conditionExpr: "input.type === 'FEED_NEXT_BAR'",
        guard: (_p, input) => Boolean(input && input.type === 'FEED_NEXT_BAR'),
        structuralEffect: 'KEEP_BOLT_ON_SHELF_AND_ADVANCE_RAW_STEEL_BAR'
      }
    ]
  },

  [STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY]: {
    id: STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY,
    stageIndex: 5,
    isTerminal: true,
    isGoalAchieved: true,
    allowedInputs: ['FEED_NEXT_BAR'],
    meshComposition: 'THICK_FLANGED_HEX_BOLT_WITH_DEEP_HELIX_MIRROR_CHROME_ON_SHELF',
    physicalStatus: 'COMPLETED_MIRROR_HEAVY_RACKED',
    transitions: [
      {
        id: 'TR_MIRROR_DONE_TO_NEXT_BAR',
        target: STATE_IDS.STAGE_CUT,
        conditionExpr: "input.type === 'FEED_NEXT_BAR'",
        guard: (_p, input) => Boolean(input && input.type === 'FEED_NEXT_BAR'),
        structuralEffect: 'KEEP_MIRROR_BOLT_ON_SHELF_AND_ADVANCE_RAW_STEEL_BAR'
      }
    ]
  },

  [STATE_IDS.TERMINAL_FAIL_SHORT_DROP]: {
    id: STATE_IDS.TERMINAL_FAIL_SHORT_DROP,
    stageIndex: 5,
    isTerminal: true,
    isGoalAchieved: false,
    allowedInputs: ['CLEAR_SCRAP'],
    meshComposition: 'DROPPED_SHORT_STUB_RING_IN_SCRAP_CHUTE_NO_BOLT_CREATED',
    physicalStatus: 'SCRAP_JAMMED_IN_CUTTER_CHUTE',
    transitions: [
      {
        id: 'TR_CLEAR_SHORT_SCRAP',
        target: STATE_IDS.STAGE_CUT,
        conditionExpr: "input.type === 'CLEAR_SCRAP' && input.clearGestureMagnitude >= 0.15",
        guard: (_p, input) =>
          Boolean(input && input.type === 'CLEAR_SCRAP' && input.clearGestureMagnitude >= 0.15),
        structuralEffect: 'DISCARD_STUB_SCRAP_AND_RESET_BAR_FEEDER'
      }
    ]
  },

  [STATE_IDS.TERMINAL_FAIL_FORGE_CRACK]: {
    id: STATE_IDS.TERMINAL_FAIL_FORGE_CRACK,
    stageIndex: 5,
    isTerminal: true,
    isGoalAchieved: false,
    allowedInputs: ['CLEAR_SCRAP'],
    meshComposition: 'TWO_SPLIT_FRACTURED_SLAG_FRAGMENTS_ON_ANVIL_BED',
    physicalStatus: 'FRACTURED_ON_ANVIL_LATHE_LOCKED',
    transitions: [
      {
        id: 'TR_CLEAR_FORGE_CRACK_SCRAP',
        target: STATE_IDS.STAGE_CUT,
        conditionExpr: "input.type === 'CLEAR_SCRAP' && input.clearGestureMagnitude >= 0.15",
        guard: (_p, input) =>
          Boolean(input && input.type === 'CLEAR_SCRAP' && input.clearGestureMagnitude >= 0.15),
        structuralEffect: 'SWEEP_CRACKED_FRAGMENTS_OFF_ANVIL_AND_FEED_FRESH_BAR'
      }
    ]
  },

  [STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR]: {
    id: STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR,
    stageIndex: 5,
    isTerminal: true,
    isGoalAchieved: false,
    allowedInputs: ['CLEAR_SCRAP'],
    meshComposition: 'SHEARED_TWISTED_THREAD_STUB_JAMMED_ON_CHIP_TRAY_SPINDLE_STOPPED',
    physicalStatus: 'LATHE_EMERGENCY_HALT_SHEARED_SHAFT',
    transitions: [
      {
        id: 'TR_CLEAR_SHEARED_BOLT_SCRAP',
        target: STATE_IDS.STAGE_CUT,
        conditionExpr: "input.type === 'CLEAR_SCRAP' && input.clearGestureMagnitude >= 0.15",
        guard: (_p, input) =>
          Boolean(input && input.type === 'CLEAR_SCRAP' && input.clearGestureMagnitude >= 0.15),
        structuralEffect: 'REMOVE_SHEARED_STUB_UNLOCK_SPINDLE_AND_FEED_FRESH_BAR'
      }
    ]
  }
});

/**
 * 有限状態機械エンジン（ProcessStateMachine）
 * ユーザー操作の入力変数を直接評価し、パラメータ蓄積・要素間の2段階状態伝播・排他的分岐を実行する
 */
export class ProcessStateMachine {
  constructor() {
    this.stateId = STATE_IDS.STAGE_CUT;
    this.params = createInitialWorkpieceParams();
    this.elements = createInitialLinkedElementsState();
    this.accumulation = createInitialAccumulationState();
    this.lastTransition = null;
  }

  getCurrentStateDef() {
    return PROCESS_FSM_TABLE[this.stateId];
  }

  /**
   * 入力イベントを処理し、蓄積パラメータ更新 → 要素間状態伝播 → 遷移条件式評価を行う
   * @param {Object} input 操作から取得した具体的入力変数オブジェクト
   * @returns {Object} 遷移・伝播・放出パーティクル差分を含む結果
   */
  dispatch(input) {
    if (!input || !input.type) {
      return { transitioned: false, stateId: this.stateId, emitted: null };
    }

    const stateDef = this.getCurrentStateDef();
    if (!stateDef.allowedInputs.includes(input.type)) {
      return {
        transitioned: false,
        rejectedInput: true,
        stateId: this.stateId,
        allowedInputs: stateDef.allowedInputs
      };
    }

    const emitted = {
      cutDust: 0,
      forgeScale: 0,
      threadCoils: 0,
      newCompletedBolt: null
    };

    // 1. 入力変数に基づく加工パラメータの数値蓄積
    this._accumulateParameters(input, emitted);

    // 2. 構成要素間の2段階以上の状態伝播ルール評価（要素A → 要素B → 要素C）
    this._evaluateStatePropagations(input);

    // 3. FSM遷移テーブルの条件分岐式を直接評価
    for (const rule of stateDef.transitions) {
      if (rule.guard(this.params, input)) {
        const prevState = this.stateId;
        this.stateId = rule.target;
        this.lastTransition = {
          from: prevState,
          to: rule.target,
          ruleId: rule.id,
          conditionExpr: rule.conditionExpr,
          structuralEffect: rule.structuralEffect
        };
        this._applyStructuralTransitionSideEffects(rule.target, emitted);
        this._evaluateStatePropagations(input);
        return {
          transitioned: true,
          from: prevState,
          stateId: this.stateId,
          ruleId: rule.id,
          structuralEffect: rule.structuralEffect,
          emitted
        };
      }
    }

    return {
      transitioned: false,
      stateId: this.stateId,
      emitted
    };
  }

  _accumulateParameters(input, emitted) {
    const p = this.params;

    switch (input.type) {
      case 'CUT_AIM': {
        const clampedX = Math.max(0.05, Math.min(0.95, Number(input.cutPosition)));
        if (p.cutProgress < 0.18) {
          p.cutPosition = clampedX;
        } else {
          p.cutPosition = p.cutPosition * 0.92 + clampedX * 0.08;
        }
        break;
      }

      case 'CUT_STROKE': {
        if (typeof input.cutPosition === 'number') {
          const targetPos = Math.max(0.05, Math.min(0.95, input.cutPosition));
          p.cutPosition = p.cutProgress < 0.18 ? targetPos : p.cutPosition * 0.94 + targetPos * 0.06;
        }
        const strokeDelta = Math.max(0, Number(input.strokeMagnitude) || 0);
        const pressure = Math.max(0.15, Math.min(1.5, Number(input.downwardPressure) || 0.75));
        const deltaCut = strokeDelta * pressure;
        if (deltaCut > 0.001) {
          p.cutProgress = Math.min(1.0, p.cutProgress + deltaCut);
          const dustCount = Math.max(1, Math.round(deltaCut * 18));
          emitted.cutDust += dustCount;
          this.accumulation.shavingsPile.cutDustCount += dustCount;
          this.accumulation.shavingsPile.totalMass += dustCount * 0.004;
        }
        break;
      }

      case 'FURNACE_DRAG': {
        const ratio = Math.max(0, Math.min(1, Number(input.inFurnaceRatio) || 0));
        p.inFurnaceRatio = ratio;
        break;
      }

      case 'FURNACE_HEAT_STEP': {
        const dt = Math.max(0, Math.min(0.25, Number(input.dt) || 0.016));
        if (p.inFurnaceRatio > 0.25) {
          // 約2.0〜3.6秒の炉内滞在で最適鍛造赤熱域(0.60〜1.00)に達し、4.5秒超の放置で過熱領域(>1.12)に入る
          const heatRate = 0.20 * p.inFurnaceRatio * (0.65 + this.elements.furnace.emberIntensity);
          p.heatAccumulated = Math.min(1.35, p.heatAccumulated + heatRate * dt);
        } else {
          p.heatAccumulated = Math.max(0.0, p.heatAccumulated - 0.045 * dt);
        }
        break;
      }

      case 'COOL_STEP': {
        const dt = Math.max(0, Math.min(0.25, Number(input.dt) || 0.016));
        p.heatAccumulated = Math.max(0.0, p.heatAccumulated - 0.032 * dt);
        break;
      }

      case 'HAMMER_BLOW': {
        const force = Math.max(0.08, Math.min(1.45, Number(input.strikeForce) || 0.45));
        const now = Number(input.timestamp) || 0;
        if (p.forgeBlowCount > 0 && now > p.lastBlowTimestamp) {
          const interval = (now - p.lastBlowTimestamp) * 0.001;
          const idealDiff = Math.abs(interval - 0.48);
          const cadenceSample = Math.max(0.25, 1.0 - idealDiff * 0.75);
          p.rhythmConsistency = p.rhythmConsistency * 0.65 + cadenceSample * 0.35;
        }
        p.lastBlowTimestamp = now;
        p.forgeBlowCount += 1;
        p.forgePeakForce = Math.max(p.forgePeakForce, force);

        const plasticity = computePlasticity(p.heatAccumulated);
        const impulseDelta = force * plasticity * 0.42;
        p.forgeImpulseTotal += impulseDelta;

        // 体積保存に基づく太さ・六角頭張り出し・鍛造組織密度の連続変化
        const normForge = Math.min(1.35, p.forgeImpulseTotal);
        const lengthFactor = 0.85 + (p.billetLength - 0.36) * 0.65;
        p.shaftRadius = 0.048 + Math.min(0.040, normForge * 0.031 * lengthFactor);
        p.headWidth = p.shaftRadius * (1.25 + Math.min(0.72, normForge * 0.56));
        p.headHeight = 0.042 + Math.min(0.034, normForge * 0.026);
        p.grainDensity = Math.min(1.0, 0.30 + normForge * 0.54 * p.rhythmConsistency);

        // 打撃による放熱と黒皮（酸化皮膜）スケールの剥離蓄積
        p.heatAccumulated = Math.max(0.0, p.heatAccumulated - 0.026 * force);
        const scaleCount = Math.max(2, Math.round(force * 8));
        emitted.forgeScale += scaleCount;
        this.accumulation.shavingsPile.forgeScaleCount += scaleCount;
        this.accumulation.shavingsPile.totalMass += scaleCount * 0.007;
        break;
      }

      case 'THREAD_CUT_DRAG': {
        const bite = Math.max(0.0, Math.min(1.0, Number(input.biteDepth) || 0));
        const axialDelta = Math.max(0.0, Math.min(0.55, Number(input.axialDelta) || 0));
        const feedVel = Math.max(0.0, Math.min(1.5, Number(input.feedVelocity) || 0));
        p.threadBiteDepth = bite;

        // 切り込み深さが最小閾値以上のときのみ実際に金属を削って螺旋ねじ山が進行
        if (bite >= CORE_SPEC_CONSTANTS.MIN_THREAD_BITE && axialDelta > 0.0005) {
          p.threadAxialProgress = Math.min(1.0, p.threadAxialProgress + axialDelta);
          p.threadFeedVelocityPeak = Math.max(p.threadFeedVelocityPeak, feedVel);
          p.threadBiteWeightedSum += bite * axialDelta;
          p.threadSampleWeight += axialDelta;
          p.threadBiteAvg = p.threadBiteWeightedSum / Math.max(0.0001, p.threadSampleWeight);

          // 切り込みと送り速度から螺旋ピッチ・溝深さ・鏡面の輝きを算出
          const smoothness = Math.max(0.1, 1.0 - Math.max(0, feedVel - 0.25) * 0.95);
          p.threadPitch = 0.022 + Math.min(0.018, feedVel * 0.016 + p.shaftRadius * 0.12);
          p.threadGrooveDepth = p.shaftRadius * (0.14 + Math.min(0.24, p.threadBiteAvg * 0.28));
          p.surfaceLuster = Math.min(
            1.0,
            0.22 + p.grainDensity * 0.42 + p.threadBiteAvg * 0.20 + smoothness * 0.24
          );
          p.surfaceRoughness = Math.max(0.08, 0.56 - p.surfaceLuster * 0.48);

          // カールしたリボン・コイル状切粉の発生・永続堆積
          const coilCount = Math.max(1, Math.round(axialDelta * (16 + bite * 22)));
          emitted.threadCoils += coilCount;
          this.accumulation.shavingsPile.threadCoilCount += coilCount;
          this.accumulation.shavingsPile.totalMass += coilCount * 0.016 * (0.6 + bite);
        }
        break;
      }

      default:
        break;
    }
  }

  /**
   * 構成要素間の2段階以上の状態伝播ルール（2系統）
   * 系統1: 炉(要素A)の火勢 → 素体(要素B)の熱可塑ステータス → 旋盤三つ爪チャック(要素C)の径追従把持・回転起動
   * 系統2: バイト台(要素A)の切り込み → 螺旋切粉蓄積(要素B) → 真鍮受け皿(要素C)のバネ沈み込み・溢れ出しモード遷移
   */
  _evaluateStatePropagations(input) {
    const p = this.params;
    const el = this.elements;

    // --- 系統1: 炉(A) → 素体(B) → 旋盤チャック(C) ---
    if (this.stateId === STATE_IDS.STAGE_HEAT && p.inFurnaceRatio > 0.30) {
      el.furnace.bellowsDraft = p.inFurnaceRatio;
      el.furnace.emberIntensity = Math.min(1.0, 0.45 + p.inFurnaceRatio * 0.55);
      el.furnace.status = 'ACTIVE_BLAST_HEATING';
    } else {
      el.furnace.bellowsDraft = Math.max(0, el.furnace.bellowsDraft * 0.9);
      el.furnace.emberIntensity = 0.42;
      el.furnace.status = 'EMBER_IDLE';
    }

    el.workpieceElement.plasticity = computePlasticity(p.heatAccumulated);
    if (p.heatAccumulated > CORE_SPEC_CONSTANTS.OVERHEAT_LIMIT) {
      p.thermalPhase = 'OVERHEATED_BURNT';
      el.workpieceElement.status = 'BURNT_BRITTLE';
    } else if (p.heatAccumulated >= CORE_SPEC_CONSTANTS.PLASTIC_HEAT_MIN) {
      p.thermalPhase = 'AUSTENITE_PLASTIC';
      el.workpieceElement.status =
        p.forgeImpulseTotal >= CORE_SPEC_CONSTANTS.MIN_FORGE_IMPULSE
          ? 'FORGED_HEX_READY'
          : 'AUSTENITE_PLASTIC';
    } else if (p.heatAccumulated >= CORE_SPEC_CONSTANTS.COLD_HEAT_LIMIT) {
      p.thermalPhase = 'WARM_SEMI';
      el.workpieceElement.status =
        p.forgeImpulseTotal >= CORE_SPEC_CONSTANTS.MIN_FORGE_IMPULSE
          ? 'FORGED_HEX_READY'
          : 'WARM_SEMI_RIGID';
    } else {
      p.thermalPhase = 'COLD_RIGID';
      el.workpieceElement.status =
        p.forgeImpulseTotal >= CORE_SPEC_CONSTANTS.MIN_FORGE_IMPULSE
          ? 'FORGED_HEX_READY'
          : 'COLD_RIGID';
    }
    el.workpieceElement.clampedRadius = p.shaftRadius;

    if (this.stateId === STATE_IDS.STAGE_THREAD) {
      el.latheChuck.jawApertureRadius = el.workpieceElement.clampedRadius;
      el.latheChuck.spindleRpm = 240;
      el.latheChuck.status = 'CHUCK_ENGAGED_SPINNING';
    } else if (this.stateId === STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR) {
      el.latheChuck.spindleRpm = 0;
      el.latheChuck.status = 'EMERGENCY_HALT_JAMMED';
    } else if (
      this.stateId === STATE_IDS.STAGE_FORGE &&
      el.workpieceElement.status === 'FORGED_HEX_READY'
    ) {
      el.latheChuck.jawApertureRadius = el.workpieceElement.clampedRadius * 1.18;
      el.latheChuck.spindleRpm = 35;
      el.latheChuck.status = 'CHUCK_PRE_SIZED_READY';
    } else {
      el.latheChuck.jawApertureRadius = 0.115;
      el.latheChuck.spindleRpm = 0;
      el.latheChuck.status = 'IDLE_OPEN';
    }

    // --- 系統2: バイト台(A) → 切粉総質量(B) → ばね付き真鍮受け皿(C) ---
    if (
      this.stateId === STATE_IDS.STAGE_THREAD &&
      input &&
      input.type === 'THREAD_CUT_DRAG' &&
      p.threadBiteDepth >= CORE_SPEC_CONSTANTS.MIN_THREAD_BITE
    ) {
      el.threadingCarriage.status = 'CUTTING_ENGAGED';
      el.threadingCarriage.engagedBite = p.threadBiteDepth;
    } else {
      el.threadingCarriage.status = 'RETRACTED_IDLE';
      el.threadingCarriage.engagedBite = 0.0;
    }

    const totalMass = this.accumulation.shavingsPile.totalMass;
    el.brassChipTray.springCompression = Math.min(1.0, totalMass / 3.2);
    if (totalMass >= 2.2) {
      el.brassChipTray.status = 'TRAY_BRIMMING';
      el.brassChipTray.overflowSpillActive = true;
    } else if (totalMass >= 0.65) {
      el.brassChipTray.status = 'TRAY_WEIGHTED';
      el.brassChipTray.overflowSpillActive = false;
    } else {
      el.brassChipTray.status = 'TRAY_LIGHT';
      el.brassChipTray.overflowSpillActive = false;
    }
  }

  _applyStructuralTransitionSideEffects(targetStateId, emitted) {
    const p = this.params;

    if (targetStateId === STATE_IDS.STAGE_HEAT && p.billetLength > 0) {
      p.billetLength = 0.28 + p.cutPosition * 0.34;
      p.billetVolume = Math.PI * 0.052 * 0.052 * p.billetLength;
    }

    if (
      targetStateId === STATE_IDS.TERMINAL_BOLT_STANDARD ||
      targetStateId === STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY
    ) {
      const isMirror = targetStateId === STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY;
      const boltRecord = {
        index: this.accumulation.completedBolts.length,
        grade: isMirror ? 'MIRROR_HEAVY' : 'STANDARD',
        shaftLength: Math.max(0.20, p.billetLength - p.headHeight * 0.55),
        shaftRadius: p.shaftRadius,
        headWidth: p.headWidth,
        headHeight: p.headHeight,
        threadPitch: p.threadPitch,
        threadGrooveDepth: Math.max(0.008, p.threadGrooveDepth),
        surfaceLuster: isMirror ? Math.max(0.84, p.surfaceLuster) : p.surfaceLuster,
        surfaceRoughness: isMirror ? Math.min(0.13, p.surfaceRoughness) : Math.max(0.20, p.surfaceRoughness),
        warmTint: Math.max(0, 0.35 - p.grainDensity * 0.28)
      };
      for (let i = 0; i < CORE_SPEC_CONSTANTS.BOLTS_PER_CYCLE; i++) {
        this.accumulation.completedBolts.push(boltRecord);
      }
      emitted.newCompletedBolt = boltRecord;
    }

    if (targetStateId === STATE_IDS.STAGE_CUT) {
      this.params = createInitialWorkpieceParams();
    }
  }
}

/**
 * 【インタラクティブ実装の完了条件 4】検証用アサーション関数
 * 有効入力範囲内の具体的な異なる入力値を条件式に代入し、
 * 3種類以上（実際は全5種類）の排他的到達状態IDと2段階状態伝播を自動検証する。
 */
export function verifyInteractiveStateTransitions() {
  function prepareForgedBlankOnLathe(forgeBlows = 3, blowForce = 0.68) {
    const fsm = new ProcessStateMachine();
    fsm.dispatch({ type: 'CUT_AIM', cutPosition: 0.62 });
    fsm.dispatch({ type: 'CUT_STROKE', cutPosition: 0.62, strokeMagnitude: 1.4, downwardPressure: 0.9 });
    fsm.dispatch({ type: 'FURNACE_DRAG', inFurnaceRatio: 0.92 });
    for (let i = 0; i < 13; i++) {
      fsm.dispatch({ type: 'FURNACE_HEAT_STEP', dt: 0.20 });
    }
    fsm.dispatch({ type: 'PLACE_ON_ANVIL', anvilDistance: 0.15 });
    for (let i = 0; i < forgeBlows; i++) {
      fsm.dispatch({
        type: 'HAMMER_BLOW',
        strikeForce: blowForce,
        timestamp: 1000 + i * 480
      });
    }
    fsm.dispatch({ type: 'MOUNT_ON_LATHE', latheDistance: 0.18 });
    return fsm;
  }

  // 検証1: 有効入力範囲の低域値（浅切り biteDepth = 0.25） → TERMINAL_BOLT_STANDARD
  const fsmCase1 = prepareForgedBlankOnLathe(3, 0.68);
  const clampedRadiusBeforeCut = fsmCase1.elements.latheChuck.jawApertureRadius;
  const expectedClampedRadius = fsmCase1.params.shaftRadius;
  for (let i = 0; i < 5; i++) {
    fsmCase1.dispatch({
      type: 'THREAD_CUT_DRAG',
      biteDepth: 0.25,
      axialDelta: 0.22,
      feedVelocity: 0.40
    });
  }

  // 検証2: 有効入力範囲の中央値（適正深切り biteDepth = 0.56） → TERMINAL_BOLT_MIRROR_HEAVY
  const fsmCase2 = prepareForgedBlankOnLathe(3, 0.68);
  for (let i = 0; i < 5; i++) {
    fsmCase2.dispatch({
      type: 'THREAD_CUT_DRAG',
      biteDepth: 0.56,
      axialDelta: 0.22,
      feedVelocity: 0.34
    });
  }

  // 検証3: 有効入力範囲の最大域値（過負荷切り込み biteDepth = 0.93） → TERMINAL_FAIL_THREAD_SHEAR
  const fsmCase3 = prepareForgedBlankOnLathe(3, 0.68);
  fsmCase3.dispatch({
    type: 'THREAD_CUT_DRAG',
    biteDepth: 0.93,
    axialDelta: 0.15,
    feedVelocity: 0.45
  });

  // 追加検証4: 切断位置の最小端値（cutPosition = 0.12） → TERMINAL_FAIL_SHORT_DROP
  const fsmCase4 = new ProcessStateMachine();
  fsmCase4.dispatch({
    type: 'CUT_STROKE',
    cutPosition: 0.12,
    strokeMagnitude: 1.4,
    downwardPressure: 0.9
  });

  // 追加検証5: 未加熱冷間強打（heat = 0.0, strikeForce = 0.85） → TERMINAL_FAIL_FORGE_CRACK
  const fsmCase5 = new ProcessStateMachine();
  fsmCase5.dispatch({
    type: 'CUT_STROKE',
    cutPosition: 0.54,
    strokeMagnitude: 1.4,
    downwardPressure: 0.9
  });
  fsmCase5.dispatch({ type: 'PLACE_ON_ANVIL', anvilDistance: 0.12 });
  fsmCase5.dispatch({ type: 'HAMMER_BLOW', strikeForce: 0.85, timestamp: 1000 });

  // 無操作/極小切り込み検証（biteDepth = 0.04 では単一分岐に吸収されず STAGE_THREAD に留まる）
  const fsmNoOp = prepareForgedBlankOnLathe(2, 0.58);
  fsmNoOp.dispatch({
    type: 'THREAD_CUT_DRAG',
    biteDepth: 0.04,
    axialDelta: 0.30,
    feedVelocity: 0.30
  });

  const cases = [
    {
      inputSummary: 'biteDepth = 0.25 (有効範囲[0.0, 1.0]の浅切り域), feedVelocity = 0.40',
      conditionExpr:
        'p.threadAxialProgress >= 0.92 && p.threadBiteAvg >= 0.18 && p.threadBiteAvg <= 0.84 && !(p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadFeedVelocityPeak <= 0.58)',
      reachedStateId: fsmCase1.stateId,
      expectedStateId: STATE_IDS.TERMINAL_BOLT_STANDARD,
      isGoalAchieved: fsmCase1.getCurrentStateDef().isGoalAchieved,
      nextAllowedInputs: fsmCase1.getCurrentStateDef().allowedInputs,
      structuralChange:
        '中溝螺旋実メッシュ＋サテン鋼光沢ボルトが生成され完成棚へ1本格納(completedBolts=1)、次操作はFEED_NEXT_BAR'
    },
    {
      inputSummary: 'biteDepth = 0.56 (有効範囲[0.0, 1.0]の中央深切り域), feedVelocity = 0.34',
      conditionExpr:
        'p.threadAxialProgress >= 0.92 && p.forgeImpulseTotal >= 0.78 && p.threadBiteAvg >= 0.42 && p.threadBiteAvg <= 0.84 && p.threadFeedVelocityPeak <= 0.58',
      reachedStateId: fsmCase2.stateId,
      expectedStateId: STATE_IDS.TERMINAL_BOLT_MIRROR_HEAVY,
      isGoalAchieved: fsmCase2.getCurrentStateDef().isGoalAchieved,
      nextAllowedInputs: fsmCase2.getCurrentStateDef().allowedInputs,
      structuralChange:
        '太軸・大六角頭・深溝螺旋実メッシュ＋鏡面高反射(roughness<=0.13)重厚ボルトが完成棚へ1本格納、大径切粉大量堆積'
    },
    {
      inputSummary: 'biteDepth = 0.93 (有効範囲[0.0, 1.0]の最大過負荷域), feedVelocity = 0.45',
      conditionExpr:
        "input.type === 'THREAD_CUT_DRAG' && (input.biteDepth > 0.84 || (input.biteDepth > 0.35 && input.feedVelocity > 0.92))",
      reachedStateId: fsmCase3.stateId,
      expectedStateId: STATE_IDS.TERMINAL_FAIL_THREAD_SHEAR,
      isGoalAchieved: fsmCase3.getCurrentStateDef().isGoalAchieved,
      nextAllowedInputs: fsmCase3.getCurrentStateDef().allowedInputs,
      structuralChange:
        '自動補正なし：ボルト軸がせん断破断して受け皿上に噛み込み落下、旋盤主軸緊急停止(spindleRpm=0)、完成棚不増加(0)、次操作はCLEAR_SCRAPのみ'
    }
  ];

  const distinctStates = new Set(cases.map((c) => c.reachedStateId));
  const passed =
    cases.every((c) => c.reachedStateId === c.expectedStateId) &&
    distinctStates.size === 3 &&
    fsmCase4.stateId === STATE_IDS.TERMINAL_FAIL_SHORT_DROP &&
    fsmCase5.stateId === STATE_IDS.TERMINAL_FAIL_FORGE_CRACK &&
    fsmNoOp.stateId === STATE_IDS.STAGE_THREAD &&
    clampedRadiusBeforeCut === expectedClampedRadius &&
    fsmCase2.elements.brassChipTray.springCompression > 0;

  if (!passed) {
    throw new Error(
      'Interactive FSM verification failed: ' +
        JSON.stringify({
          cases,
          shortDrop: fsmCase4.stateId,
          forgeCrack: fsmCase5.stateId,
          noOp: fsmNoOp.stateId,
          clampedRadiusBeforeCut,
          expectedClampedRadius
        })
    );
  }

  return {
    passed,
    distinctTerminalStatesVerified: [
      fsmCase1.stateId,
      fsmCase2.stateId,
      fsmCase3.stateId,
      fsmCase4.stateId,
      fsmCase5.stateId
    ],
    noOpStayedInStageThread: fsmNoOp.stateId === STATE_IDS.STAGE_THREAD,
    propagationVerified: {
      furnaceToWorkpieceToChuckRadius: clampedRadiusBeforeCut,
      shavingsMassToTraySpring: fsmCase2.elements.brassChipTray.springCompression
    },
    threeInputCorrespondenceTable: cases
  };
}
