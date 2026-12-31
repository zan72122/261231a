/**
 * state_table.js
 * 独立モジュール：盤面の有限状態機械（FSM）データ宣言テーブル
 *
 * 「自分の印 (ownMark) × 相手の印 (foeMark) × 紙面被覆状態 (surface) × 消し方・描き方 (action)」
 * をキーとして、「盤面の変化（次状態・進捗・消しカス排出量・紙摩耗量・3Dメッシュ更新指令）」と
 * 「次の手（プレイヤーの次実行可能操作・相手AIの次手方針）」をデータ表から引くだけで決定する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EnpitsuStateTable = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // =========================================================================
  // 1. 核の指示文に基づく段階定義（物量数値をそのまま使用：3連勝利、3×3 → 4×4高速 → 4×4消しカス過密）
  // =========================================================================
  var STAGE_CONFIGS = [
    {
      stageIndex: 0,
      stageId: 'STAGE_1_SMALL_BOARD',
      gridSize: 3,           // 第1段階：小さな盤面 (3×3)
      winLength: 3,          // 自分の〇が3つ並ぶか
      aiDrawRate: 0.48,      // 穏やかな筆記速度
      aiEraseRate: 0.44,
      aiCooldownSec: 0.68,
      aiSabotageBias: 0.34,
      crumbMultiplier: 1.0,
      initialCrumbClusters: 0
    },
    {
      stageIndex: 1,
      stageId: 'STAGE_2_FAST_RIVAL_BOARD',
      gridSize: 4,           // 第2段階：広がった盤面 (4×4 で3つ並びを競う)
      winLength: 3,          // 3つ並ぶか
      aiDrawRate: 1.04,      // 相手が速く書く盤面
      aiEraseRate: 0.92,
      aiCooldownSec: 0.25,
      aiSabotageBias: 0.66,
      crumbMultiplier: 1.35,
      initialCrumbClusters: 2
    },
    {
      stageIndex: 2,
      stageId: 'STAGE_3_HEAVY_CRUMB_BOARD',
      gridSize: 4,           // 第3段階：消しカスで見えにくい盤面 (4×4 で3つ並び)
      winLength: 3,          // 3つ並ぶか
      aiDrawRate: 1.12,
      aiEraseRate: 1.08,
      aiCooldownSec: 0.22,
      aiSabotageBias: 0.80,
      crumbMultiplier: 2.40, // 激しい消し合いで大量の消しカスが発生
      initialCrumbClusters: 9
    },
    {
      stageIndex: 3,
      stageId: 'STAGE_4_ENDLESS_ACCUMULATION',
      gridSize: 4,
      winLength: 3,
      aiDrawRate: 1.24,
      aiEraseRate: 1.16,
      aiCooldownSec: 0.19,
      aiSabotageBias: 0.86,
      crumbMultiplier: 2.65,
      initialCrumbClusters: 11
    }
  ];

  var CONSTANTS = {
    CRUMB_COVER_THRESHOLD: 0.55,  // マスが消しカスで覆われ鉛筆が空振りする被覆閾値
    PAPER_TEAR_THRESHOLD: 1.0,    // 黒塗りマスを鉛筆で過剰に削り続けた際の紙面破綻閾値
    MIN_EFFECTIVE_DRAG: 0.015     // 有効ストローク最小単位
  };

  // =========================================================================
  // 2. セル状態遷移データ表（自分の印 × 相手の印 × 紙面状態 × 消し方／操作 → 盤面変化と次の手）
  // =========================================================================
  var CELL_TRANSITION_ROWS = [
    // --- [プレイヤー：鉛筆 (PLAYER_PENCIL)] ---
    {
      ruleId: 'R_P_PENCIL_START_O',
      ownMark: 'NONE', foeMark: 'NONE', surface: 'CLEAN', action: 'PLAYER_PENCIL',
      meter: 'oProgress', gainPerDrag: 1.05, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_O_RUBBING',
        nextOwnMark: 'O_DRAFT', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.04,
        meshDirective: 'UPDATE_O_STROKE_ARC',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_INTERCEPT_DRAFT_O'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_O_LOCKED',
        nextOwnMark: 'O_LOCKED', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.06,
        meshDirective: 'SPAWN_SOLID_O_RING',
        nextAllowedOps: ['PROTECT_LOCKED_O'],
        nextAiMoveKey: 'AI_SABOTAGE_LOCKED_O'
      }
    },
    {
      ruleId: 'R_P_PENCIL_CONTINUE_O',
      ownMark: 'O_DRAFT', foeMark: 'NONE', surface: 'CLEAN', action: 'PLAYER_PENCIL',
      meter: 'oProgress', gainPerDrag: 1.05, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_O_RUBBING',
        nextOwnMark: 'O_DRAFT', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.04,
        meshDirective: 'UPDATE_O_STROKE_ARC',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_INTERCEPT_DRAFT_O'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_O_LOCKED',
        nextOwnMark: 'O_LOCKED', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.06,
        meshDirective: 'SPAWN_SOLID_O_RING',
        nextAllowedOps: ['PROTECT_LOCKED_O'],
        nextAiMoveKey: 'AI_SABOTAGE_LOCKED_O'
      }
    },
    {
      ruleId: 'R_P_PENCIL_ON_OWN_LOCKED_O',
      ownMark: 'O_LOCKED', foeMark: 'NONE', surface: 'CLEAN', action: 'PLAYER_PENCIL',
      meter: 'none', gainPerDrag: 0, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_O_ALREADY_LOCKED',
        nextOwnMark: 'O_LOCKED', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.01,
        meshDirective: 'PULSE_EXISTING_O_RING',
        nextAllowedOps: ['MOVE_TO_OTHER_CELL'],
        nextAiMoveKey: 'AI_SABOTAGE_LOCKED_O'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_O_ALREADY_LOCKED',
        nextOwnMark: 'O_LOCKED', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.01,
        meshDirective: 'PULSE_EXISTING_O_RING',
        nextAllowedOps: ['MOVE_TO_OTHER_CELL'],
        nextAiMoveKey: 'AI_SABOTAGE_LOCKED_O'
      }
    },
    // 授業中にやってはいけない消し方①：相手の×を鉛筆で真っ黒に塗り潰す
    {
      ruleId: 'R_P_PENCIL_SCRIBBLE_OVER_X_DRAFT',
      ownMark: 'NONE', foeMark: 'X_DRAFT', surface: 'CLEAN', action: 'PLAYER_PENCIL',
      meter: 'blackoutProgress', gainPerDrag: 1.45, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_SCRIBBLING_X',
        nextOwnMark: 'NONE', nextFoeMark: 'X_DRAFT', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.14,
        meshDirective: 'ADD_SCRIBBLE_SLASH_OVER_X',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_CONTEST_OR_PIVOT'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_BLACKOUT_SEALED',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'BLACKOUT',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.22,
        meshDirective: 'SEAL_CELL_WITH_GRAPHITE_SLAB',
        nextAllowedOps: ['PLAYER_ERASER'],
        nextAiMoveKey: 'AI_REROUTE_FROM_BLACKOUT'
      }
    },
    {
      ruleId: 'R_P_PENCIL_SCRIBBLE_OVER_X_LOCKED',
      ownMark: 'NONE', foeMark: 'X_LOCKED', surface: 'CLEAN', action: 'PLAYER_PENCIL',
      meter: 'blackoutProgress', gainPerDrag: 1.32, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_SCRIBBLING_X',
        nextOwnMark: 'NONE', nextFoeMark: 'X_LOCKED', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.16,
        meshDirective: 'ADD_SCRIBBLE_SLASH_OVER_X',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_CONTEST_OR_PIVOT'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_BLACKOUT_SEALED',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'BLACKOUT',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.25,
        meshDirective: 'SEAL_CELL_WITH_GRAPHITE_SLAB',
        nextAllowedOps: ['PLAYER_ERASER'],
        nextAiMoveKey: 'AI_REROUTE_FROM_BLACKOUT'
      }
    },
    // 黒塗り閉塞マスをさらに鉛筆で過剰に削り続けた場合の過負荷破綻（自動補正なし）
    {
      ruleId: 'R_P_PENCIL_OVERLOAD_BLACKOUT',
      ownMark: 'NONE', foeMark: 'NONE', surface: 'BLACKOUT', action: 'PLAYER_PENCIL',
      meter: 'paperWear', gainPerDrag: 0.68, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_PAPER_STRAINED',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'BLACKOUT',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.68,
        meshDirective: 'DEEPEN_GRAPHITE_GOUGE_WARNING',
        nextAllowedOps: ['PLAYER_ERASER'],
        nextAiMoveKey: 'AI_PRESS_OPEN_LINES'
      },
      onComplete: {
        reachedStateId: 'STATE_FAIL_OVERLOAD_TEAR',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'TORN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.68,
        meshDirective: 'SPAWN_TORN_PAPER_RUPTURE',
        nextAllowedOps: ['TEAR_RETRY_SAME_STAGE_TAB'],
        nextAiMoveKey: 'AI_HALT_ON_SHEET_RUPTURE'
      }
    },
    // 消しカス被覆マスに鉛筆を入れた場合の空振り滑り（自動補正なし）
    {
      ruleId: 'R_P_PENCIL_SLIP_ON_CRUMBS_ANY',
      ownMark: '*', foeMark: '*', surface: 'CRUMB_COVERED', action: 'PLAYER_PENCIL',
      meter: 'none', gainPerDrag: 0, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_FAIL_CRUMB_SLIP_MISS',
        nextOwnMark: 'KEEP', nextFoeMark: 'KEEP', nextSurface: 'CRUMB_COVERED',
        crumbEmit: 0, crumbSweep: 0.04, wearGain: 0.0,
        meshDirective: 'SPAWN_SLIP_SCRATCH_AND_DEFLECT',
        nextAllowedOps: ['SELECT_ERASER_TO_SWEEP_CRUMBS'],
        nextAiMoveKey: 'AI_EXPLOIT_PLAYER_SLIP'
      },
      onComplete: {
        reachedStateId: 'STATE_FAIL_CRUMB_SLIP_MISS',
        nextOwnMark: 'KEEP', nextFoeMark: 'KEEP', nextSurface: 'CRUMB_COVERED',
        crumbEmit: 0, crumbSweep: 0.04, wearGain: 0.0,
        meshDirective: 'SPAWN_SLIP_SCRATCH_AND_DEFLECT',
        nextAllowedOps: ['SELECT_ERASER_TO_SWEEP_CRUMBS'],
        nextAiMoveKey: 'AI_EXPLOIT_PLAYER_SLIP'
      }
    },

    // --- [プレイヤー：消しゴム (PLAYER_ERASER)] ---
    // 授業中にやってはいけない消し方②：相手の×を消しゴムで乱暴にこすり消し、消しカスを撒き散らす
    {
      ruleId: 'R_P_ERASER_RUB_X_DRAFT',
      ownMark: 'NONE', foeMark: 'X_DRAFT', surface: 'CLEAN', action: 'PLAYER_ERASER',
      meter: 'eraseProgress', gainPerDrag: 1.25, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_ERASING_X',
        nextOwnMark: 'NONE', nextFoeMark: 'X_DRAFT', nextSurface: 'CLEAN',
        crumbEmit: 2, crumbSweep: 0.25, wearGain: 0.05,
        meshDirective: 'FADE_X_AND_SHED_CRUMBS',
        nextAllowedOps: ['PLAYER_ERASER', 'PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_REWRITE_OR_SHIFT'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_ERASED_CLEAN',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 4, crumbSweep: 0.45, wearGain: 0.08,
        meshDirective: 'CLEAR_MARK_TO_CLEAN_PAPER',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_SELECT_NEW_TARGET'
      }
    },
    {
      ruleId: 'R_P_ERASER_RUB_X_LOCKED',
      ownMark: 'NONE', foeMark: 'X_LOCKED', surface: 'CLEAN', action: 'PLAYER_ERASER',
      meter: 'eraseProgress', gainPerDrag: 0.96, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_ERASING_X',
        nextOwnMark: 'NONE', nextFoeMark: 'X_LOCKED', nextSurface: 'CLEAN',
        crumbEmit: 3, crumbSweep: 0.20, wearGain: 0.06,
        meshDirective: 'FADE_X_AND_SHED_CRUMBS',
        nextAllowedOps: ['PLAYER_ERASER'],
        nextAiMoveKey: 'AI_DEFEND_OR_RACE'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_ERASED_CLEAN',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 5, crumbSweep: 0.50, wearGain: 0.09,
        meshDirective: 'CLEAR_MARK_TO_CLEAN_PAPER',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_SELECT_NEW_TARGET'
      }
    },
    {
      ruleId: 'R_P_ERASER_RUB_BLACKOUT',
      ownMark: 'NONE', foeMark: 'NONE', surface: 'BLACKOUT', action: 'PLAYER_ERASER',
      meter: 'eraseProgress', gainPerDrag: 0.78, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_ERASING_BLACKOUT',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'BLACKOUT',
        crumbEmit: 3, crumbSweep: 0.20, wearGain: 0.05,
        meshDirective: 'LIGHTEN_BLACKOUT_SLAB_SHED_DARK_CRUMBS',
        nextAllowedOps: ['PLAYER_ERASER'],
        nextAiMoveKey: 'AI_WATCH_REOPENING_CELL'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_BLACKOUT_CLEARED',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 6, crumbSweep: 0.55, wearGain: 0.08,
        meshDirective: 'CLEAR_BLACKOUT_TO_CLEAN_PAPER',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CONTEST_REOPENED_CELL'
      }
    },
    {
      ruleId: 'R_P_ERASER_SWEEP_CRUMBS_ANY',
      ownMark: '*', foeMark: '*', surface: 'CRUMB_COVERED', action: 'PLAYER_ERASER',
      meter: 'sweepProgress', gainPerDrag: 1.40, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_SWEEPING_CRUMBS',
        nextOwnMark: 'KEEP', nextFoeMark: 'KEEP', nextSurface: 'EVAL_CRUMB_LEVEL',
        crumbEmit: 0, crumbSweep: 0.48, wearGain: 0.01,
        meshDirective: 'PUSH_CRUMBS_TOWARD_DESK_MOUND',
        nextAllowedOps: ['PLAYER_ERASER', 'PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CONTINUE_PLAN'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_CRUMBS_SWEPT_TO_MOUND',
        nextOwnMark: 'KEEP', nextFoeMark: 'KEEP', nextSurface: 'CLEAN_OR_UNDERLYING',
        crumbEmit: 0, crumbSweep: 1.0, wearGain: 0.02,
        meshDirective: 'TRANSFER_CRUMBS_TO_DESK_MOUND',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_REACT_UNCOVERED_CELL'
      }
    },
    {
      ruleId: 'R_P_ERASER_ON_EMPTY_CLEAN',
      ownMark: 'NONE', foeMark: 'NONE', surface: 'CLEAN', action: 'PLAYER_ERASER',
      meter: 'none', gainPerDrag: 0, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_RUB_BLANK_PAPER',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 1, crumbSweep: 0.35, wearGain: 0.02,
        meshDirective: 'SHED_LIGHT_CRUMB_ON_BLANK',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CONTINUE_PLAN'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_RUB_BLANK_PAPER',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 2, crumbSweep: 0.45, wearGain: 0.02,
        meshDirective: 'SHED_LIGHT_CRUMB_ON_BLANK',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CONTINUE_PLAN'
      }
    },
    {
      ruleId: 'R_P_ERASER_ON_OWN_O',
      ownMark: 'O_DRAFT', foeMark: 'NONE', surface: 'CLEAN', action: 'PLAYER_ERASER',
      meter: 'eraseProgress', gainPerDrag: 1.20, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_ERASING_OWN_DRAFT',
        nextOwnMark: 'O_DRAFT', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 1, crumbSweep: 0.25, wearGain: 0.03,
        meshDirective: 'FADE_O_DRAFT',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_CONTINUE_PLAN'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_ERASED_CLEAN',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 2, crumbSweep: 0.40, wearGain: 0.04,
        meshDirective: 'CLEAR_MARK_TO_CLEAN_PAPER',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CONTINUE_PLAN'
      }
    },
    {
      ruleId: 'R_P_ERASER_ON_OWN_LOCKED_O',
      ownMark: 'O_LOCKED', foeMark: 'NONE', surface: 'CLEAN', action: 'PLAYER_ERASER',
      meter: 'none', gainPerDrag: 0, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_SWEEP_AROUND_OWN_O',
        nextOwnMark: 'O_LOCKED', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0.50, wearGain: 0.01,
        meshDirective: 'PUSH_CRUMBS_TOWARD_DESK_MOUND',
        nextAllowedOps: ['MOVE_TO_OTHER_CELL'],
        nextAiMoveKey: 'AI_SABOTAGE_LOCKED_O'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_SWEEP_AROUND_OWN_O',
        nextOwnMark: 'O_LOCKED', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0.65, wearGain: 0.01,
        meshDirective: 'PUSH_CRUMBS_TOWARD_DESK_MOUND',
        nextAllowedOps: ['MOVE_TO_OTHER_CELL'],
        nextAiMoveKey: 'AI_SABOTAGE_LOCKED_O'
      }
    },

    // --- [相手AI：鉛筆 (FOE_PENCIL) ＆ 消しゴム (FOE_ERASER)] ---
    {
      ruleId: 'R_F_PENCIL_START_X',
      ownMark: 'NONE', foeMark: 'NONE', surface: 'CLEAN', action: 'FOE_PENCIL',
      meter: 'xProgress', gainPerDrag: 1.0, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_FOE_X_RUBBING',
        nextOwnMark: 'NONE', nextFoeMark: 'X_DRAFT', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.03,
        meshDirective: 'UPDATE_X_STROKE_LINES',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_FINISH_CURRENT_X'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_FOE_X_LOCKED',
        nextOwnMark: 'NONE', nextFoeMark: 'X_LOCKED', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.05,
        meshDirective: 'SPAWN_SOLID_X_CROSS',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_EXTEND_X_LINE'
      }
    },
    {
      ruleId: 'R_F_PENCIL_CONTINUE_X',
      ownMark: 'NONE', foeMark: 'X_DRAFT', surface: 'CLEAN', action: 'FOE_PENCIL',
      meter: 'xProgress', gainPerDrag: 1.0, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_FOE_X_RUBBING',
        nextOwnMark: 'NONE', nextFoeMark: 'X_DRAFT', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.03,
        meshDirective: 'UPDATE_X_STROKE_LINES',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_FINISH_CURRENT_X'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_FOE_X_LOCKED',
        nextOwnMark: 'NONE', nextFoeMark: 'X_LOCKED', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.05,
        meshDirective: 'SPAWN_SOLID_X_CROSS',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_EXTEND_X_LINE'
      }
    },
    {
      ruleId: 'R_F_PENCIL_BLACKOUT_PLAYER_O_DRAFT',
      ownMark: 'O_DRAFT', foeMark: 'NONE', surface: 'CLEAN', action: 'FOE_PENCIL',
      meter: 'blackoutProgress', gainPerDrag: 1.10, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_FOE_SCRIBBLING_O',
        nextOwnMark: 'O_DRAFT', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.10,
        meshDirective: 'ADD_SCRIBBLE_SLASH_OVER_O',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_FINISH_SABOTAGE'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_BLACKOUT_SEALED',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'BLACKOUT',
        crumbEmit: 0, crumbSweep: 0, wearGain: 0.15,
        meshDirective: 'SEAL_CELL_WITH_GRAPHITE_SLAB',
        nextAllowedOps: ['PLAYER_ERASER'],
        nextAiMoveKey: 'AI_SELECT_NEW_TARGET'
      }
    },
    {
      ruleId: 'R_F_ERASER_RUB_PLAYER_O_DRAFT',
      ownMark: 'O_DRAFT', foeMark: 'NONE', surface: 'CLEAN', action: 'FOE_ERASER',
      meter: 'eraseProgress', gainPerDrag: 1.15, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_FOE_ERASING_O',
        nextOwnMark: 'O_DRAFT', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 2, crumbSweep: 0.15, wearGain: 0.04,
        meshDirective: 'FADE_O_AND_SHED_CRUMBS',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_FINISH_ERASE_O'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_ERASED_CLEAN',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 4, crumbSweep: 0.30, wearGain: 0.07,
        meshDirective: 'CLEAR_MARK_TO_CLEAN_PAPER',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CLAIM_ERASED_CELL'
      }
    },
    {
      ruleId: 'R_F_ERASER_RUB_PLAYER_O_LOCKED',
      ownMark: 'O_LOCKED', foeMark: 'NONE', surface: 'CLEAN', action: 'FOE_ERASER',
      meter: 'eraseProgress', gainPerDrag: 0.88, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_FOE_ERASING_O',
        nextOwnMark: 'O_LOCKED', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 3, crumbSweep: 0.10, wearGain: 0.05,
        meshDirective: 'FADE_O_AND_SHED_CRUMBS',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_FINISH_ERASE_O'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_ERASED_CLEAN',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 5, crumbSweep: 0.25, wearGain: 0.08,
        meshDirective: 'CLEAR_MARK_TO_CLEAN_PAPER',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CLAIM_ERASED_CELL'
      }
    },
    {
      ruleId: 'R_F_ERASER_CLEAR_BLACKOUT_OR_CRUMBS',
      ownMark: '*', foeMark: '*', surface: 'CRUMB_COVERED', action: 'FOE_ERASER',
      meter: 'sweepProgress', gainPerDrag: 1.15, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_FOE_SWEEPING_CRUMBS',
        nextOwnMark: 'KEEP', nextFoeMark: 'KEEP', nextSurface: 'EVAL_CRUMB_LEVEL',
        crumbEmit: 1, crumbSweep: 0.40, wearGain: 0.02,
        meshDirective: 'PUSH_CRUMBS_TOWARD_DESK_MOUND',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_CONTINUE_PLAN'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_CRUMBS_SWEPT_TO_MOUND',
        nextOwnMark: 'KEEP', nextFoeMark: 'KEEP', nextSurface: 'CLEAN_OR_UNDERLYING',
        crumbEmit: 1, crumbSweep: 0.85, wearGain: 0.03,
        meshDirective: 'TRANSFER_CRUMBS_TO_DESK_MOUND',
        nextAllowedOps: ['PLAYER_PENCIL', 'PLAYER_ERASER'],
        nextAiMoveKey: 'AI_SELECT_NEW_TARGET'
      }
    },
    {
      ruleId: 'R_F_ERASER_CLEAR_BLACKOUT',
      ownMark: 'NONE', foeMark: 'NONE', surface: 'BLACKOUT', action: 'FOE_ERASER',
      meter: 'eraseProgress', gainPerDrag: 0.72, threshold: 1.0,
      onPartial: {
        reachedStateId: 'STATE_CELL_ERASING_BLACKOUT',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'BLACKOUT',
        crumbEmit: 2, crumbSweep: 0.15, wearGain: 0.04,
        meshDirective: 'LIGHTEN_BLACKOUT_SLAB_SHED_DARK_CRUMBS',
        nextAllowedOps: ['PLAYER_ERASER'],
        nextAiMoveKey: 'AI_FINISH_CLEAR_BLACKOUT'
      },
      onComplete: {
        reachedStateId: 'STATE_CELL_BLACKOUT_CLEARED',
        nextOwnMark: 'NONE', nextFoeMark: 'NONE', nextSurface: 'CLEAN',
        crumbEmit: 4, crumbSweep: 0.35, wearGain: 0.06,
        meshDirective: 'CLEAR_BLACKOUT_TO_CLEAN_PAPER',
        nextAllowedOps: ['PLAYER_PENCIL'],
        nextAiMoveKey: 'AI_CLAIM_ERASED_CELL'
      }
    }
  ];

  var EXACT_RULE_MAP = Object.create(null);
  var WILDCARD_SURFACE_MAP = Object.create(null);
  for (var i = 0; i < CELL_TRANSITION_ROWS.length; i++) {
    var row = CELL_TRANSITION_ROWS[i];
    if (row.ownMark === '*' && row.foeMark === '*') {
      WILDCARD_SURFACE_MAP[row.surface + '|' + row.action] = row;
    } else {
      EXACT_RULE_MAP[row.ownMark + '|' + row.foeMark + '|' + row.surface + '|' + row.action] = row;
    }
  }

  // =========================================================================
  // 3. 盤面全体フェーズFSMデータ表
  // =========================================================================
  var BOARD_PHASE_TABLE = {
    'PHASE_ACTIVE_PLAY|EVENT_PLAYER_TRIPLE_O': {
      nextPhase: 'STATE_GOAL_TRIPLE_O',
      isGoalAchieved: true,
      autoCorrect: false,
      lockGridCells: true,
      haltRival: true,
      archiveSurvivingORow: true,
      transferGridCrumbsToMound: true,
      spawnMeshes: ['PLAYER_TRIPLE_STRIKE_BAR', 'SURVIVING_O_ROW_STRIP', 'GOLDEN_PAGE_TURN_TAB'],
      nextExecutableOps: ['FLIP_NEXT_STAGE_TAB']
    },
    'PHASE_ACTIVE_PLAY|EVENT_PAPER_OVERLOAD_TEAR': {
      nextPhase: 'STATE_FAIL_OVERLOAD_TEAR',
      isGoalAchieved: false,
      autoCorrect: false,
      lockGridCells: true,
      haltRival: true,
      archiveSurvivingORow: false,
      transferGridCrumbsToMound: true,
      spawnMeshes: ['TORN_PAPER_FIBER_GOUGE', 'CRUMPLED_RETRY_CORNER_TAB'],
      nextExecutableOps: ['TEAR_RETRY_SAME_STAGE_TAB']
    },
    'PHASE_ACTIVE_PLAY|EVENT_RIVAL_TRIPLE_X': {
      nextPhase: 'STATE_FAIL_RIVAL_TRIPLE_X',
      isGoalAchieved: false,
      autoCorrect: false,
      lockGridCells: true,
      haltRival: true,
      archiveSurvivingORow: false,
      transferGridCrumbsToMound: true,
      spawnMeshes: ['FOE_DOUBLE_SLASH_BAR', 'CRUMPLED_RETRY_CORNER_TAB'],
      nextExecutableOps: ['TEAR_RETRY_SAME_STAGE_TAB']
    },
    'STATE_GOAL_TRIPLE_O|EVENT_FLIP_PAGE_TAB': {
      nextPhase: 'PHASE_ACTIVE_PLAY',
      stageStepDelta: 1,
      preserveAccumulations: true,
      spawnMeshes: ['FRESH_GRID_LINES'],
      nextExecutableOps: ['PLAYER_PENCIL', 'PLAYER_ERASER', 'SWITCH_TOOL_TAP']
    },
    'STATE_FAIL_OVERLOAD_TEAR|EVENT_RETRY_PAGE_TAB': {
      nextPhase: 'PHASE_ACTIVE_PLAY',
      stageStepDelta: 0,
      preserveAccumulations: true,
      spawnMeshes: ['FRESH_GRID_LINES'],
      nextExecutableOps: ['PLAYER_PENCIL', 'PLAYER_ERASER', 'SWITCH_TOOL_TAP']
    },
    'STATE_FAIL_RIVAL_TRIPLE_X|EVENT_RETRY_PAGE_TAB': {
      nextPhase: 'PHASE_ACTIVE_PLAY',
      stageStepDelta: 0,
      preserveAccumulations: true,
      spawnMeshes: ['FRESH_GRID_LINES'],
      nextExecutableOps: ['PLAYER_PENCIL', 'PLAYER_ERASER', 'SWITCH_TOOL_TAP']
    }
  };

  // =========================================================================
  // 4. 相手AI次手選択データ表
  // =========================================================================
  var AI_DECISION_TABLE = {
    'THREAT_FOE_CAN_WIN_NOW': {
      targetSelector: 'FOE_WINNING_EMPTY_CELL',
      chosenAction: 'FOE_PENCIL',
      toolId: 'pencil'
    },
    'THREAT_PLAYER_TWO_IN_ROW_HIGH_CRUMB_STAGE': {
      targetSelector: 'PLAYER_THREAT_O_CELL',
      chosenAction: 'FOE_ERASER',
      toolId: 'eraser'
    },
    'THREAT_PLAYER_TWO_IN_ROW_FAST_BLOCK': {
      targetSelector: 'PLAYER_WINNING_EMPTY_OR_DRAFT_CELL',
      chosenAction: 'FOE_PENCIL',
      toolId: 'pencil'
    },
    'THREAT_PLAYER_LOCKED_O_EXPOSED': {
      targetSelector: 'PLAYER_ISOLATED_O_CELL',
      chosenAction: 'FOE_ERASER',
      toolId: 'eraser'
    },
    'THREAT_ALL_LINES_CLOGGED_BY_BLACKOUT': {
      targetSelector: 'BLACKOUT_OR_CRUMB_CELL',
      chosenAction: 'FOE_ERASER',
      toolId: 'eraser'
    },
    'DEFAULT_BUILD_X_LINE': {
      targetSelector: 'BEST_OPEN_X_LINE_CELL',
      chosenAction: 'FOE_PENCIL',
      toolId: 'pencil'
    }
  };

  function createCell(row, col) {
    return {
      row: row,
      col: col,
      ownMark: 'NONE',
      foeMark: 'NONE',
      surface: 'CLEAN',
      underlyingSurface: 'CLEAN',
      oProgress: 0,
      xProgress: 0,
      blackoutProgress: 0,
      eraseProgress: 0,
      sweepProgress: 0,
      crumbCover: 0,
      paperWear: 0,
      slipScratchCount: 0
    };
  }

  function createBoardState(stageIndex, preservedArchive) {
    var clampedIdx = Math.max(0, Math.min(stageIndex, STAGE_CONFIGS.length - 1));
    var cfg = STAGE_CONFIGS[clampedIdx];
    var cells = [];
    for (var r = 0; r < cfg.gridSize; r++) {
      var rowArr = [];
      for (var c = 0; c < cfg.gridSize; c++) {
        rowArr.push(createCell(r, c));
      }
      cells.push(rowArr);
    }
    var archive = preservedArchive || {
      deskCrumbMoundCount: 0,
      survivingORows: []
    };
    return {
      stageIndex: stageIndex,
      config: cfg,
      gridSize: cfg.gridSize,
      winLength: cfg.winLength,
      phase: 'PHASE_ACTIVE_PLAY',
      lastOutcomeId: 'STATE_READY',
      lastRuleId: 'NONE',
      selectedTool: 'pencil',
      cells: cells,
      winningLine: null,
      losingLine: null,
      tornCell: null,
      deskCrumbMoundCount: archive.deskCrumbMoundCount,
      survivingORows: archive.survivingORows.slice(),
      propagationLog: []
    };
  }

  function lookupCellRule(ownMark, foeMark, surface, action) {
    var exactKey = ownMark + '|' + foeMark + '|' + surface + '|' + action;
    if (EXACT_RULE_MAP[exactKey]) return EXACT_RULE_MAP[exactKey];
    var wildKey = surface + '|' + action;
    if (WILDCARD_SURFACE_MAP[wildKey]) return WILDCARD_SURFACE_MAP[wildKey];
    return null;
  }

  function lookupBoardPhaseTransition(currentPhase, eventId) {
    return BOARD_PHASE_TABLE[currentPhase + '|' + eventId] || null;
  }

  function enumerateWinLines(gridSize, winLength) {
    var lines = [];
    var r, c, k, seq;
    for (r = 0; r < gridSize; r++) {
      for (c = 0; c <= gridSize - winLength; c++) {
        seq = [];
        for (k = 0; k < winLength; k++) seq.push({ row: r, col: c + k });
        lines.push(seq);
      }
    }
    for (c = 0; c < gridSize; c++) {
      for (r = 0; r <= gridSize - winLength; r++) {
        seq = [];
        for (k = 0; k < winLength; k++) seq.push({ row: r + k, col: c });
        lines.push(seq);
      }
    }
    for (r = 0; r <= gridSize - winLength; r++) {
      for (c = 0; c <= gridSize - winLength; c++) {
        seq = [];
        for (k = 0; k < winLength; k++) seq.push({ row: r + k, col: c + k });
        lines.push(seq);
      }
    }
    for (r = 0; r <= gridSize - winLength; r++) {
      for (c = winLength - 1; c < gridSize; c++) {
        seq = [];
        for (k = 0; k < winLength; k++) seq.push({ row: r + k, col: c - k });
        lines.push(seq);
      }
    }
    return lines;
  }

  function detectAlignedTriple(board, targetMarkKey) {
    var lines = enumerateWinLines(board.gridSize, board.winLength);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var ok = true;
      for (var j = 0; j < line.length; j++) {
        var cell = board.cells[line[j].row][line[j].col];
        if (cell.surface === 'BLACKOUT' || cell.surface === 'TORN') {
          ok = false;
          break;
        }
        if (targetMarkKey === 'O_LOCKED' && cell.ownMark !== 'O_LOCKED') {
          ok = false;
          break;
        }
        if (targetMarkKey === 'X_LOCKED' && cell.foeMark !== 'X_LOCKED') {
          ok = false;
          break;
        }
      }
      if (ok) return line;
    }
    return null;
  }

  function propagateCrumbsAndSurface(board, sourceCell, emittedCrumbs, sweepAmount, dragDirX, dragDirZ) {
    var events = [];
    var mult = board.config.crumbMultiplier || 1.0;

    if (sweepAmount > 0 && sourceCell.crumbCover > 0) {
      var dirBoost = 1.0 + 0.25 * Math.min(1.0, Math.hypot(dragDirX || 0, dragDirZ || 0));
      var removed = Math.min(sourceCell.crumbCover, sweepAmount * dirBoost);
      sourceCell.crumbCover = Math.max(0, +(sourceCell.crumbCover - removed).toFixed(4));
      var moundGain = Math.max(1, Math.round(removed * 6));
      board.deskCrumbMoundCount += moundGain;
      events.push({
        chainStep: 'PROPAGATE_SWEEP_TO_MOUND',
        fromCell: [sourceCell.row, sourceCell.col],
        moundAdded: moundGain,
        totalMound: board.deskCrumbMoundCount
      });
      if (sourceCell.surface === 'CRUMB_COVERED' && sourceCell.crumbCover < CONSTANTS.CRUMB_COVER_THRESHOLD) {
        sourceCell.surface = sourceCell.underlyingSurface || 'CLEAN';
        sourceCell.sweepProgress = 0;
        events.push({
          chainStep: 'PROPAGATE_UNCOVER_CELL',
          cell: [sourceCell.row, sourceCell.col],
          restoredSurface: sourceCell.surface
        });
      }
    }

    if (emittedCrumbs > 0) {
      var scaledCount = Math.max(1, Math.round(emittedCrumbs * mult));
      var neighbors = [
        [sourceCell.row - 1, sourceCell.col],
        [sourceCell.row + 1, sourceCell.col],
        [sourceCell.row, sourceCell.col - 1],
        [sourceCell.row, sourceCell.col + 1]
      ];
      var validNeighbors = [];
      for (var n = 0; n < neighbors.length; n++) {
        var nr = neighbors[n][0];
        var nc = neighbors[n][1];
        if (nr >= 0 && nr < board.gridSize && nc >= 0 && nc < board.gridSize) {
          validNeighbors.push(board.cells[nr][nc]);
        }
      }

      var directToMound = Math.max(1, Math.floor(scaledCount * 0.35));
      board.deskCrumbMoundCount += directToMound;

      if (validNeighbors.length > 0) {
        var perNeighborCover = (scaledCount * 0.085) / validNeighbors.length;
        for (var v = 0; v < validNeighbors.length; v++) {
          var nb = validNeighbors[v];
          if (nb.surface === 'TORN') continue;
          var prevSurface = nb.surface;
          nb.crumbCover = Math.min(1.35, +(nb.crumbCover + perNeighborCover).toFixed(4));
          if (nb.crumbCover >= CONSTANTS.CRUMB_COVER_THRESHOLD && nb.surface !== 'CRUMB_COVERED') {
            nb.underlyingSurface = prevSurface;
            nb.surface = 'CRUMB_COVERED';
            events.push({
              chainStep: 'PROPAGATE_NEIGHBOR_CRUMB_OBSTRUCTED',
              fromCell: [sourceCell.row, sourceCell.col],
              obstructedCell: [nb.row, nb.col],
              crumbCover: nb.crumbCover
            });
          }
        }
      }
    }

    return events;
  }

  function applyStrokeInput(board, input) {
    if (!board || board.phase !== 'PHASE_ACTIVE_PLAY') {
      return {
        accepted: false,
        reachedStateId: board ? board.phase : 'INVALID_BOARD',
        reason: 'BOARD_LOCKED_IN_TERMINAL_PHASE',
        nextExecutableOps: board && board.phase === 'STATE_GOAL_TRIPLE_O'
          ? ['FLIP_NEXT_STAGE_TAB']
          : ['TEAR_RETRY_SAME_STAGE_TAB']
      };
    }

    var row = input.row;
    var col = input.col;
    var dragDistance = typeof input.dragDistance === 'number' ? input.dragDistance : 0;
    if (
      typeof row !== 'number' || typeof col !== 'number' ||
      row < 0 || row >= board.gridSize || col < 0 || col >= board.gridSize ||
      dragDistance < CONSTANTS.MIN_EFFECTIVE_DRAG
    ) {
      return {
        accepted: false,
        reachedStateId: 'STATE_NOOP_SUBTHRESHOLD_INPUT',
        reason: 'BELOW_EFFECTIVE_STROKE_OR_OUTSIDE_GRID',
        nextExecutableOps: ['PLAYER_PENCIL', 'PLAYER_ERASER', 'SWITCH_TOOL_TAP']
      };
    }

    var actor = input.actor === 'FOE' ? 'FOE' : 'PLAYER';
    var tool = input.tool === 'eraser' ? 'eraser' : 'pencil';
    if (actor === 'PLAYER') {
      board.selectedTool = tool;
    }
    var actionKey = actor + '_' + (tool === 'eraser' ? 'ERASER' : 'PENCIL');
    var cell = board.cells[row][col];

    var rule = lookupCellRule(cell.ownMark, cell.foeMark, cell.surface, actionKey);
    if (!rule) {
      return {
        accepted: false,
        reachedStateId: 'STATE_UNMATCHED_CELL_RULE',
        nextExecutableOps: ['PLAYER_PENCIL', 'PLAYER_ERASER']
      };
    }

    var completed = false;
    if (rule.meter && rule.meter !== 'none') {
      var prevVal = cell[rule.meter] || 0;
      var nextVal = +(prevVal + dragDistance * rule.gainPerDrag).toFixed(4);
      cell[rule.meter] = nextVal;
      completed = nextVal >= rule.threshold;
    } else {
      completed = dragDistance >= 0.25;
    }

    var branch = completed ? rule.onComplete : rule.onPartial;

    if (branch.nextOwnMark !== 'KEEP') cell.ownMark = branch.nextOwnMark;
    if (branch.nextFoeMark !== 'KEEP') cell.foeMark = branch.nextFoeMark;

    if (branch.nextSurface === 'CLEAN_OR_UNDERLYING') {
      cell.crumbCover = 0;
      cell.surface = cell.underlyingSurface || 'CLEAN';
    } else if (branch.nextSurface !== 'EVAL_CRUMB_LEVEL') {
      cell.surface = branch.nextSurface;
      if (branch.nextSurface === 'CLEAN' || branch.nextSurface === 'BLACKOUT') {
        cell.underlyingSurface = branch.nextSurface;
      }
    }

    if (cell.ownMark === 'NONE') cell.oProgress = 0;
    if (cell.ownMark === 'O_LOCKED') cell.oProgress = 1;
    if (cell.foeMark === 'NONE') cell.xProgress = 0;
    if (cell.foeMark === 'X_LOCKED') cell.xProgress = 1;
    if (cell.surface === 'BLACKOUT') {
      cell.blackoutProgress = 1;
      cell.eraseProgress = 0;
    } else if (completed && (rule.meter === 'eraseProgress' || rule.meter === 'blackoutProgress')) {
      cell.eraseProgress = 0;
      cell.blackoutProgress = 0;
    }

    if (rule.meter !== 'paperWear' && branch.wearGain > 0) {
      cell.paperWear = Math.min(1.2, +(cell.paperWear + dragDistance * branch.wearGain).toFixed(4));
    }

    if (branch.reachedStateId === 'STATE_FAIL_CRUMB_SLIP_MISS') {
      cell.slipScratchCount += 1;
    }

    var chainEvents = propagateCrumbsAndSurface(
      board,
      cell,
      branch.crumbEmit || 0,
      (branch.crumbSweep || 0) * Math.max(0.5, dragDistance),
      input.dragDirX || 0,
      input.dragDirZ || 0
    );

    var reachedStateId = branch.reachedStateId;
    var nextAllowedOps = branch.nextAllowedOps.slice();
    var boardTransition = null;

    if (cell.surface === 'TORN' || reachedStateId === 'STATE_FAIL_OVERLOAD_TEAR') {
      board.tornCell = { row: row, col: col };
      boardTransition = lookupBoardPhaseTransition(board.phase, 'EVENT_PAPER_OVERLOAD_TEAR');
    } else {
      var tripleO = detectAlignedTriple(board, 'O_LOCKED');
      if (tripleO) {
        board.winningLine = tripleO;
        boardTransition = lookupBoardPhaseTransition(board.phase, 'EVENT_PLAYER_TRIPLE_O');
      } else {
        var tripleX = detectAlignedTriple(board, 'X_LOCKED');
        if (tripleX) {
          board.losingLine = tripleX;
          boardTransition = lookupBoardPhaseTransition(board.phase, 'EVENT_RIVAL_TRIPLE_X');
        }
      }
    }

    if (boardTransition) {
      board.phase = boardTransition.nextPhase;
      reachedStateId = boardTransition.nextPhase;
      nextAllowedOps = boardTransition.nextExecutableOps.slice();

      if (boardTransition.archiveSurvivingORow && board.winningLine) {
        board.survivingORows.push({
          stageIndex: board.stageIndex,
          gridSize: board.gridSize,
          cells: board.winningLine.map(function (pt) { return { row: pt.row, col: pt.col }; })
        });
        chainEvents.push({
          chainStep: 'PROPAGATE_ARCHIVE_SURVIVING_O_ROW',
          archivedRowCount: board.survivingORows.length
        });
      }

      if (boardTransition.transferGridCrumbsToMound) {
        var sweptFromSheet = 0;
        for (var r = 0; r < board.gridSize; r++) {
          for (var c = 0; c < board.gridSize; c++) {
            if (board.cells[r][c].crumbCover > 0) {
              sweptFromSheet += Math.ceil(board.cells[r][c].crumbCover * 4);
            }
          }
        }
        board.deskCrumbMoundCount += sweptFromSheet;
      }
    }

    board.lastOutcomeId = reachedStateId;
    board.lastRuleId = rule.ruleId;
    for (var e = 0; e < chainEvents.length; e++) {
      board.propagationLog.push(chainEvents[e]);
    }

    return {
      accepted: true,
      ruleId: rule.ruleId,
      reachedStateId: reachedStateId,
      boardPhase: board.phase,
      meshDirective: branch.meshDirective,
      boardSpawnMeshes: boardTransition ? boardTransition.spawnMeshes : [],
      nextAllowedOps: nextAllowedOps,
      nextAiMoveKey: branch.nextAiMoveKey,
      chainEvents: chainEvents,
      cellSnapshot: {
        row: cell.row,
        col: cell.col,
        ownMark: cell.ownMark,
        foeMark: cell.foeMark,
        surface: cell.surface,
        oProgress: cell.oProgress,
        xProgress: cell.xProgress,
        crumbCover: cell.crumbCover,
        paperWear: cell.paperWear
      }
    };
  }

  function applySheetTabAction(board) {
    if (!board || board.phase === 'PHASE_ACTIVE_PLAY') {
      return { accepted: false, reason: 'SHEET_STILL_IN_PLAY' };
    }
    var eventId = board.phase === 'STATE_GOAL_TRIPLE_O'
      ? 'EVENT_FLIP_PAGE_TAB'
      : 'EVENT_RETRY_PAGE_TAB';
    var trans = lookupBoardPhaseTransition(board.phase, eventId);
    if (!trans) return { accepted: false, reason: 'NO_SHEET_TRANSITION' };

    var nextStageIndex = board.stageIndex + (trans.stageStepDelta || 0);
    var nextBoard = createBoardState(nextStageIndex, {
      deskCrumbMoundCount: board.deskCrumbMoundCount,
      survivingORows: board.survivingORows
    });

    var scatter = nextBoard.config.initialCrumbClusters || 0;
    for (var s = 0; s < scatter; s++) {
      var rr = (s * 3 + nextStageIndex) % nextBoard.gridSize;
      var cc = (s * 2 + 1 + nextStageIndex) % nextBoard.gridSize;
      var target = nextBoard.cells[rr][cc];
      target.crumbCover = +(target.crumbCover + 0.30).toFixed(4);
      if (target.crumbCover >= CONSTANTS.CRUMB_COVER_THRESHOLD) {
        target.underlyingSurface = 'CLEAN';
        target.surface = 'CRUMB_COVERED';
      }
    }

    return {
      accepted: true,
      nextBoard: nextBoard,
      previousPhase: board.phase,
      stageIndex: nextBoard.stageIndex,
      stageId: nextBoard.config.stageId
    };
  }

  function selectAiNextIntent(board, deterministicSeed) {
    if (!board || board.phase !== 'PHASE_ACTIVE_PLAY') return null;
    var lines = enumerateWinLines(board.gridSize, board.winLength);
    var seedVal = typeof deterministicSeed === 'number' ? deterministicSeed : 0.5;

    var foeWinCell = null;
    var playerThreatOCell = null;
    var playerThreatEmptyCell = null;
    var openLineExists = false;

    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var blocked = false;
      var xLocked = 0;
      var oLockedOrDraft = 0;
      var emptyClean = [];
      var oCells = [];

      for (var j = 0; j < ln.length; j++) {
        var c = board.cells[ln[j].row][ln[j].col];
        if (c.surface === 'BLACKOUT' || c.surface === 'TORN') {
          blocked = true;
          break;
        }
        if (c.foeMark === 'X_LOCKED') xLocked++;
        if (c.ownMark === 'O_LOCKED' || (c.ownMark === 'O_DRAFT' && c.oProgress >= 0.45)) {
          oLockedOrDraft++;
          oCells.push(c);
        }
        if (c.ownMark === 'NONE' && c.foeMark !== 'X_LOCKED' && c.surface === 'CLEAN') {
          emptyClean.push(c);
        }
      }
      if (blocked) continue;
      openLineExists = true;

      if (xLocked === board.winLength - 1 && oLockedOrDraft === 0 && emptyClean.length === 1) {
        foeWinCell = emptyClean[0];
      }
      if (oLockedOrDraft >= board.winLength - 1) {
        if (oCells.length > 0 && !playerThreatOCell) playerThreatOCell = oCells[oCells.length - 1];
        if (emptyClean.length > 0 && !playerThreatEmptyCell) playerThreatEmptyCell = emptyClean[0];
      }
    }

    var decisionKey = 'DEFAULT_BUILD_X_LINE';
    var chosenCell = null;

    if (foeWinCell) {
      decisionKey = 'THREAT_FOE_CAN_WIN_NOW';
      chosenCell = foeWinCell;
    } else if (playerThreatOCell || playerThreatEmptyCell) {
      if (playerThreatOCell && (seedVal < board.config.aiSabotageBias || !playerThreatEmptyCell)) {
        decisionKey = playerThreatOCell.surface === 'CRUMB_COVERED'
          ? 'THREAT_ALL_LINES_CLOGGED_BY_BLACKOUT'
          : 'THREAT_PLAYER_TWO_IN_ROW_HIGH_CRUMB_STAGE';
        chosenCell = playerThreatOCell;
      } else if (playerThreatEmptyCell) {
        decisionKey = 'THREAT_PLAYER_TWO_IN_ROW_FAST_BLOCK';
        chosenCell = playerThreatEmptyCell;
      }
    } else if (!openLineExists) {
      decisionKey = 'THREAT_ALL_LINES_CLOGGED_BY_BLACKOUT';
    }

    var plan = AI_DECISION_TABLE[decisionKey];

    if (!chosenCell) {
      var bestScore = -999;
      for (var r = 0; r < board.gridSize; r++) {
        for (var colIdx = 0; colIdx < board.gridSize; colIdx++) {
          var cand = board.cells[r][colIdx];
          if (cand.surface === 'TORN') continue;
          var score = 0;
          if (plan.chosenAction === 'FOE_ERASER') {
            if (cand.surface === 'BLACKOUT') score += 5;
            if (cand.surface === 'CRUMB_COVERED') score += 4;
            if (cand.ownMark === 'O_LOCKED') score += 6;
            if (cand.ownMark === 'O_DRAFT') score += 4;
          } else {
            if (cand.surface === 'CLEAN' && cand.ownMark === 'NONE' && cand.foeMark === 'X_DRAFT') score += 8;
            else if (cand.surface === 'CLEAN' && cand.ownMark === 'NONE' && cand.foeMark === 'NONE') {
              var centerDist = Math.abs(r - (board.gridSize - 1) / 2) + Math.abs(colIdx - (board.gridSize - 1) / 2);
              score += 5 - centerDist;
            } else if (cand.surface === 'CLEAN' && cand.ownMark === 'O_LOCKED' && seedVal < board.config.aiSabotageBias) {
              decisionKey = 'THREAT_PLAYER_LOCKED_O_EXPOSED';
              plan = AI_DECISION_TABLE[decisionKey];
              score += 5.5;
            } else {
              continue;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            chosenCell = cand;
          }
        }
      }
    }

    if (!chosenCell) {
      for (var fr = 0; fr < board.gridSize; fr++) {
        for (var fc = 0; fc < board.gridSize; fc++) {
          var fcCell = board.cells[fr][fc];
          if (fcCell.surface === 'BLACKOUT' || fcCell.surface === 'CRUMB_COVERED' || fcCell.ownMark !== 'NONE') {
            chosenCell = fcCell;
            plan = AI_DECISION_TABLE.THREAT_ALL_LINES_CLOGGED_BY_BLACKOUT;
            break;
          }
        }
        if (chosenCell) break;
      }
    }

    if (!chosenCell) return null;

    return {
      decisionKey: decisionKey,
      row: chosenCell.row,
      col: chosenCell.col,
      action: plan.chosenAction,
      tool: plan.toolId
    };
  }

  /**
   * 同一初期盤面スナップショットを生成（3つの異なる具体的UI入力値のみで排他的到達状態に分岐させる検証用）
   */
  function createUnifiedVerificationSnapshot() {
    var b = createBoardState(2); // 第3段階盤面 (4×4, winLength=3)
    // (0,0), (0,1) に自分の〇が2つ並んでいるリーチ状態
    applyStrokeInput(b, { actor: 'PLAYER', tool: 'pencil', row: 0, col: 0, dragDistance: 1.15 });
    applyStrokeInput(b, { actor: 'PLAYER', tool: 'pencil', row: 0, col: 1, dragDistance: 1.15 });
    // (1,1) は相手の×を鉛筆塗り潰し済み (BLACKOUT) で摩耗が蓄積 (paperWear = 0.45)
    b.cells[1][1].foeMark = 'X_LOCKED';
    applyStrokeInput(b, { actor: 'PLAYER', tool: 'pencil', row: 1, col: 1, dragDistance: 0.85 });
    b.cells[1][1].paperWear = 0.45;
    // 周囲4マスの×を消しゴムで消去し、連鎖伝播で (2,2) を CRUMB_COVERED (crumbCover >= 0.55) に遷移させる
    var srcCoords = [[2, 1], [2, 3], [1, 2], [3, 2]];
    for (var i = 0; i < srcCoords.length; i++) {
      var sr = srcCoords[i][0];
      var sc = srcCoords[i][1];
      b.cells[sr][sc].foeMark = 'X_LOCKED';
      b.cells[sr][sc].surface = 'CLEAN';
      b.cells[sr][sc].crumbCover = 0;
      applyStrokeInput(b, { actor: 'PLAYER', tool: 'eraser', row: sr, col: sc, dragDistance: 1.15 });
    }
    return b;
  }

  /**
   * 【インタラクティブ実装の完了条件 1〜4 検証アサーション】
   * 同一盤面スナップショットに対し、有効入力範囲内の3つの異なる具体的入力値のみを代入し、
   * 3種類の排他的到達状態IDへ分岐すること＋2段階以上の連鎖伝播が駆動することを検証する。
   */
  function verifyInteractiveStates() {
    var cases = [];

    // 同一初期盤面スナップショットから3系統へ独立分岐
    var snap1 = createUnifiedVerificationSnapshot();
    var out1 = applyStrokeInput(snap1, {
      actor: 'PLAYER', tool: 'pencil', row: 0, col: 2, dragDistance: 1.25, dragDirX: 0.8, dragDirZ: 0.6
    });

    var snap2 = createUnifiedVerificationSnapshot();
    var out2 = applyStrokeInput(snap2, {
      actor: 'PLAYER', tool: 'pencil', row: 1, col: 1, dragDistance: 1.25, dragDirX: -0.9, dragDirZ: 0.2
    });

    var snap3 = createUnifiedVerificationSnapshot();
    if (snap3.cells[2][2].surface !== 'CRUMB_COVERED') {
      throw new Error('Chain propagation check failed: cell (2,2) must be CRUMB_COVERED via neighbor eraser crumbs');
    }
    var out3 = applyStrokeInput(snap3, {
      actor: 'PLAYER', tool: 'pencil', row: 2, col: 2, dragDistance: 0.60, dragDirX: 0.5, dragDirZ: -0.5
    });

    if (out1.reachedStateId !== 'STATE_GOAL_TRIPLE_O') {
      throw new Error('Expected STATE_GOAL_TRIPLE_O, got ' + out1.reachedStateId);
    }
    if (out2.reachedStateId !== 'STATE_FAIL_OVERLOAD_TEAR') {
      throw new Error('Expected STATE_FAIL_OVERLOAD_TEAR, got ' + out2.reachedStateId);
    }
    if (out3.reachedStateId !== 'STATE_FAIL_CRUMB_SLIP_MISS') {
      throw new Error('Expected STATE_FAIL_CRUMB_SLIP_MISS, got ' + out3.reachedStateId);
    }

    cases.push({
      concreteInput: { tool: 'pencil', row: 0, col: 2, dragDistance: 1.25, dragDirX: 0.8, dragDirZ: 0.6 },
      firingCondition: "input.tool === 'pencil' && cell.surface === 'CLEAN' && (cell.oProgress + input.dragDistance * 1.05 >= 1.0) && detectAlignedTriple(board, 'O_LOCKED') !== null",
      reachedStateId: out1.reachedStateId,
      structuralChanges: {
        displayComposition: out1.boardSpawnMeshes,
        logicalStatus: { boardPhase: snap1.phase, survivingORowsCount: snap1.survivingORows.length },
        nextAllowedOps: out1.nextAllowedOps
      }
    });

    cases.push({
      concreteInput: { tool: 'pencil', row: 1, col: 1, dragDistance: 1.25, dragDirX: -0.9, dragDirZ: 0.2 },
      firingCondition: "input.tool === 'pencil' && cell.surface === 'BLACKOUT' && (cell.paperWear + input.dragDistance * 0.68 >= 1.0)",
      reachedStateId: out2.reachedStateId,
      structuralChanges: {
        displayComposition: out2.boardSpawnMeshes,
        logicalStatus: { boardPhase: snap2.phase, tornCellSurface: snap2.cells[1][1].surface, autoCorrected: false },
        nextAllowedOps: out2.nextAllowedOps
      }
    });

    cases.push({
      concreteInput: { tool: 'pencil', row: 2, col: 2, dragDistance: 0.60, dragDirX: 0.5, dragDirZ: -0.5 },
      firingCondition: "input.tool === 'pencil' && cell.surface === 'CRUMB_COVERED' && cell.crumbCover >= 0.55 && input.dragDistance >= 0.015",
      reachedStateId: out3.reachedStateId,
      structuralChanges: {
        displayComposition: [out3.meshDirective],
        logicalStatus: { boardPhase: snap3.phase, cellOProgress: snap3.cells[2][2].oProgress, slipScratchCount: snap3.cells[2][2].slipScratchCount, autoCorrected: false },
        nextAllowedOps: out3.nextAllowedOps
      }
    });

    return {
      ok: true,
      distinctReachedStates: [out1.reachedStateId, out2.reachedStateId, out3.reachedStateId],
      chainPropagationVerified: snap3.propagationLog.length > 0,
      cases: cases
    };
  }

  return {
    STAGE_CONFIGS: STAGE_CONFIGS,
    CONSTANTS: CONSTANTS,
    CELL_TRANSITION_ROWS: CELL_TRANSITION_ROWS,
    BOARD_PHASE_TABLE: BOARD_PHASE_TABLE,
    AI_DECISION_TABLE: AI_DECISION_TABLE,
    createBoardState: createBoardState,
    lookupCellRule: lookupCellRule,
    lookupBoardPhaseTransition: lookupBoardPhaseTransition,
    enumerateWinLines: enumerateWinLines,
    detectAlignedTriple: detectAlignedTriple,
    applyStrokeInput: applyStrokeInput,
    applySheetTabAction: applySheetTabAction,
    selectAiNextIntent: selectAiNextIntent,
    createUnifiedVerificationSnapshot: createUnifiedVerificationSnapshot,
    verifyInteractiveStates: verifyInteractiveStates
  };
});
