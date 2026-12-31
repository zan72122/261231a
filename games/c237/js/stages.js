/**
 * stages.js
 * 台のレイアウト（ギミックの種類・位置・段階条件）を宣言するデータ表モジュール
 * 文字・数字・記号UIに一切依存せず、物理機構と3Dシーンの双方から参照される。
 */
(function (root) {
  'use strict';

  /**
   * 盤面座標系 (Board Local Plane):
   *   x ∈ [-5.20, +5.55]  (メイン盤面: [-5.20, +4.35], 右端発射レーン: [+4.45, +5.55])
   *   y ∈ [-7.60, +7.78]  (下部アウト溝: -7.60, 上部アーチ頂点: +7.78)
   */
  var BOARD_METRICS = {
    leftX: -5.20,
    dividerX: 4.35,
    outerRightX: 5.55,
    shooterCenterX: 4.96,
    bottomY: -7.60,
    dividerTopY: 2.35,
    archCenterX: 0.175,
    archCenterY: 2.40,
    archRadius: 5.375,
    ballRadius: 0.28,
    plungerRestY: -6.35,
    plungerMaxPull: 2.10,
    flapPivotX: 4.38,
    flapPivotY: 3.72,
    reliefDamperX: -4.86,
    reliefDamperY: 3.10,
    reliefDamperRadius: 0.44,
    boardTiltDeg: 26.0
  };

  /**
   * 3段階の台レイアウト宣言データ表
   *   Stage 1: 決まった台（基本の固定ピン＋固定ハネ＋初期可動ガイドピン1基、入賞3個で次段階解放）
   *   Stage 2: 置けるギミックが増える台（可動ピン・可動ハネが追加され計5基を自由配置、累計7個で次段階解放）
   *   Stage 3: 回る仕掛けのある台（中央回転風車＋可動回転風車2基が加わり計7基を自由配置、累計12個で満願演出）
   *
   * visualRole（物理演算に影響しない3D造形役割キー）:
   *   'guide'  : 上段誘導フィニアルピン（全高 0.76）
   *   'bumper' : 中段加硫黒ゴムOリング付きバンパーピン（全高 0.62）
   *   'king'   : 中央琥珀宝珠カボション付き親ピン（全高 0.88）
   *   'guard'  : 下段黒染め鍛造鋼＋赤銅ドームガードポスト（全高 0.46）
   */
  var STAGE_TABLES = [
    {
      id: 'stage_1_fixed',
      stageIndex: 0,
      boardTiltDeg: 26.0,
      unlockBallTarget: 3,
      resonanceTarget: 2,
      fixedElements: [
        // 上段ガイドピン列
        { id: 's1_fp1', type: 'pin', visualRole: 'guide', x: -1.85, y: 4.85, radius: 0.17, restitution: 0.72 },
        { id: 's1_fp2', type: 'pin', visualRole: 'guide', x: -0.10, y: 5.10, radius: 0.17, restitution: 0.72 },
        { id: 's1_fp3', type: 'pin', visualRole: 'guide', x: 1.65, y: 4.70, radius: 0.17, restitution: 0.72 },
        // 中上段ダイヤモンドピン群
        { id: 's1_fp4', type: 'pin', visualRole: 'bumper', x: -3.10, y: 3.15, radius: 0.18, restitution: 0.74 },
        { id: 's1_fp5', type: 'pin', visualRole: 'bumper', x: -1.05, y: 3.35, radius: 0.18, restitution: 0.74 },
        { id: 's1_fp6', type: 'pin', visualRole: 'bumper', x: 0.95, y: 3.35, radius: 0.18, restitution: 0.74 },
        { id: 's1_fp7', type: 'pin', visualRole: 'bumper', x: 2.75, y: 2.95, radius: 0.18, restitution: 0.74 },
        // 中央振り分けピン群（中央 s1_fp9 は琥珀宝珠付き親ピン）
        { id: 's1_fp8', type: 'pin', visualRole: 'bumper', x: -2.15, y: 1.60, radius: 0.18, restitution: 0.75 },
        { id: 's1_fp9', type: 'pin', visualRole: 'king', x: -0.05, y: 1.85, radius: 0.20, restitution: 0.76 },
        { id: 's1_fp10', type: 'pin', visualRole: 'bumper', x: 1.95, y: 1.55, radius: 0.18, restitution: 0.75 },
        // 左右誘導の固定ハネ（フリッパー状バネ羽根）
        { id: 's1_ff1', type: 'flipper', x: -1.55, y: 0.35, restAngle: -0.46, length: 1.28, stiffness: 52.0, damping: 4.4 },
        { id: 's1_ff2', type: 'flipper', x: 1.35, y: 0.35, restAngle: 0.46, length: 1.28, stiffness: 52.0, damping: 4.4 },
        // 下段ポケット脇ガードピン
        { id: 's1_fp11', type: 'pin', visualRole: 'guard', x: -3.85, y: -1.35, radius: 0.17, restitution: 0.70 },
        { id: 's1_fp12', type: 'pin', visualRole: 'guard', x: -1.45, y: -1.55, radius: 0.17, restitution: 0.70 },
        { id: 's1_fp13', type: 'pin', visualRole: 'guard', x: 1.25, y: -1.55, radius: 0.17, restitution: 0.70 },
        { id: 's1_fp14', type: 'pin', visualRole: 'guard', x: 3.45, y: -1.35, radius: 0.17, restitution: 0.70 }
      ],
      placeableGimmicks: [
        // 段階1では盤面にあらかじめ組まれた可動ノブピン1基のみ（そのまま打っても入賞可能・微調整も可）
        { id: 'mv_pin_1', type: 'pin', placed: true, x: -0.58, y: 0.68, trayX: -6.95, trayY: 3.80, radius: 0.22, restitution: 0.78 }
      ],
      pockets: [
        { id: 'pocket_center', x: -0.10, y: -2.45, radius: 0.68, hasWingGate: true },
        { id: 'pocket_left', x: -2.75, y: -3.65, radius: 0.62, hasWingGate: false },
        { id: 'pocket_right', x: 2.35, y: -3.65, radius: 0.62, hasWingGate: false }
      ]
    },
    {
      id: 'stage_2_expand',
      stageIndex: 1,
      boardTiltDeg: 26.0,
      unlockBallTarget: 7,
      resonanceTarget: 2,
      fixedElements: [
        // 中央が大きく開いた配置：自分でギミックを置いて流路を作ると連続入賞しやすい設計
        { id: 's2_fp1', type: 'pin', visualRole: 'guide', x: -2.20, y: 4.90, radius: 0.17, restitution: 0.74 },
        { id: 's2_fp2', type: 'pin', visualRole: 'king', x: 0.15, y: 5.15, radius: 0.17, restitution: 0.74 },
        { id: 's2_fp3', type: 'pin', visualRole: 'guide', x: 2.10, y: 4.55, radius: 0.17, restitution: 0.74 },
        { id: 's2_fp4', type: 'pin', visualRole: 'bumper', x: -3.45, y: 2.90, radius: 0.18, restitution: 0.75 },
        { id: 's2_fp5', type: 'pin', visualRole: 'bumper', x: -0.95, y: 3.50, radius: 0.18, restitution: 0.75 },
        { id: 's2_fp6', type: 'pin', visualRole: 'bumper', x: 1.15, y: 3.40, radius: 0.18, restitution: 0.75 },
        { id: 's2_fp7', type: 'pin', visualRole: 'bumper', x: 3.05, y: 2.75, radius: 0.18, restitution: 0.75 },
        { id: 's2_fp8', type: 'pin', visualRole: 'bumper', x: -3.90, y: 0.55, radius: 0.18, restitution: 0.72 },
        { id: 's2_fp9', type: 'pin', visualRole: 'bumper', x: 3.55, y: 0.55, radius: 0.18, restitution: 0.72 },
        { id: 's2_fp10', type: 'pin', visualRole: 'guard', x: -3.95, y: -1.85, radius: 0.17, restitution: 0.70 },
        { id: 's2_fp11', type: 'pin', visualRole: 'guard', x: 3.60, y: -1.85, radius: 0.17, restitution: 0.70 }
      ],
      placeableGimmicks: [
        { id: 'mv_pin_1', type: 'pin', placed: true, x: -0.58, y: 0.68, trayX: -6.95, trayY: 3.80, radius: 0.22, restitution: 0.78 },
        { id: 'mv_pin_2', type: 'pin', placed: false, x: -6.95, y: 2.35, trayX: -6.95, trayY: 2.35, radius: 0.22, restitution: 0.78 },
        { id: 'mv_pin_3', type: 'pin', placed: false, x: -6.95, y: 0.90, trayX: -6.95, trayY: 0.90, radius: 0.22, restitution: 0.78 },
        { id: 'mv_wing_1', type: 'flipper', placed: false, x: -6.95, y: -0.65, trayX: -6.95, trayY: -0.65, restAngle: -0.44, length: 1.32, stiffness: 50.0, damping: 4.2 },
        { id: 'mv_wing_2', type: 'flipper', placed: false, x: -6.95, y: -2.25, trayX: -6.95, trayY: -2.25, restAngle: 0.44, length: 1.32, stiffness: 50.0, damping: 4.2 }
      ],
      pockets: [
        { id: 'pocket_center', x: -0.10, y: -2.55, radius: 0.68, hasWingGate: true },
        { id: 'pocket_left', x: -2.85, y: -3.75, radius: 0.62, hasWingGate: false },
        { id: 'pocket_right', x: 2.45, y: -3.75, radius: 0.62, hasWingGate: false }
      ]
    },
    {
      id: 'stage_3_rotors',
      stageIndex: 2,
      boardTiltDeg: 26.0,
      unlockBallTarget: 12,
      resonanceTarget: 2,
      fixedElements: [
        // 中央に大型4枚羽根ローター（回転する仕掛け）を据えた本格ハネモノ盤面
        { id: 's3_rotor_center', type: 'rotor', x: -0.10, y: 2.15, bladeLength: 1.12, bladeCount: 4, inertia: 0.46, damping: 0.26 },
        { id: 's3_fp1', type: 'pin', visualRole: 'guide', x: -2.15, y: 4.95, radius: 0.17, restitution: 0.75 },
        { id: 's3_fp2', type: 'pin', visualRole: 'guide', x: 0.05, y: 5.20, radius: 0.17, restitution: 0.75 },
        { id: 's3_fp3', type: 'pin', visualRole: 'guide', x: 2.05, y: 4.65, radius: 0.17, restitution: 0.75 },
        { id: 's3_fp4', type: 'pin', visualRole: 'bumper', x: -3.35, y: 3.25, radius: 0.18, restitution: 0.76 },
        { id: 's3_fp5', type: 'pin', visualRole: 'bumper', x: 2.95, y: 3.10, radius: 0.18, restitution: 0.76 },
        { id: 's3_ff1', type: 'flipper', x: -2.85, y: 0.35, restAngle: -0.40, length: 1.25, stiffness: 52.0, damping: 4.3 },
        { id: 's3_ff2', type: 'flipper', x: 2.55, y: 0.35, restAngle: 0.40, length: 1.25, stiffness: 52.0, damping: 4.3 },
        { id: 's3_fp6', type: 'pin', visualRole: 'guard', x: -3.95, y: -1.75, radius: 0.17, restitution: 0.70 },
        { id: 's3_fp7', type: 'pin', visualRole: 'guard', x: 3.60, y: -1.75, radius: 0.17, restitution: 0.70 }
      ],
      placeableGimmicks: [
        { id: 'mv_pin_1', type: 'pin', placed: true, x: -0.65, y: 0.45, trayX: -6.95, trayY: 3.80, radius: 0.22, restitution: 0.78 },
        { id: 'mv_pin_2', type: 'pin', placed: false, x: -6.95, y: 2.35, trayX: -6.95, trayY: 2.35, radius: 0.22, restitution: 0.78 },
        { id: 'mv_pin_3', type: 'pin', placed: false, x: -6.95, y: 0.90, trayX: -6.95, trayY: 0.90, radius: 0.22, restitution: 0.78 },
        { id: 'mv_wing_1', type: 'flipper', placed: false, x: -6.95, y: -0.65, trayX: -6.95, trayY: -0.65, restAngle: -0.44, length: 1.32, stiffness: 50.0, damping: 4.2 },
        { id: 'mv_wing_2', type: 'flipper', placed: false, x: -6.95, y: -2.25, trayX: -6.95, trayY: -2.25, restAngle: 0.44, length: 1.32, stiffness: 50.0, damping: 4.2 },
        { id: 'mv_rotor_1', type: 'rotor', placed: false, x: -6.95, y: -3.95, trayX: -6.95, trayY: -3.95, bladeLength: 0.98, bladeCount: 4, inertia: 0.40, damping: 0.25 },
        { id: 'mv_rotor_2', type: 'rotor', placed: false, x: -6.95, y: -5.65, trayX: -6.95, trayY: -5.65, bladeLength: 0.98, bladeCount: 4, inertia: 0.40, damping: 0.25 }
      ],
      pockets: [
        { id: 'pocket_center', x: -0.10, y: -2.55, radius: 0.68, hasWingGate: true },
        { id: 'pocket_left', x: -2.85, y: -3.75, radius: 0.62, hasWingGate: false },
        { id: 'pocket_right', x: 2.45, y: -3.75, radius: 0.62, hasWingGate: false }
      ]
    }
  ];

  var exportsObj = {
    BOARD_METRICS: BOARD_METRICS,
    STAGE_TABLES: STAGE_TABLES
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  root.HanesumaStages = exportsObj;
})(typeof window !== 'undefined' ? window : globalThis);
