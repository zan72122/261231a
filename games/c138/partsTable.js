/**
 * partsTable.js
 * ちょい足し ピンポン — ラケットパーツ打球特性パラメータ表およびパラメータ合成モジュール（独立ファイル）
 *
 * 【手法指定対応】
 * 各パーツを「打球特性パラメータの集合」としてデータ表（PARTS_TABLE）で保持し、
 * 試合に勝つたびに相手固有パーツのパラメータが自分のラケットへ永久合成される仕組みを提供する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChoitashiParts = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * 初期状態（普通のラケット）の基礎打球特性パラメータ
   */
  const BASE_RACKET_PARAMS = Object.freeze({
    captureHalfWidth: 0.44,   // ボール捕球有効半幅（m）
    captureHalfDepth: 0.42,   // ボール捕球有効奥行き半幅（m）
    speedMultiplier: 1.00,    // 返球速度倍率
    curveForce: 0.08,         // 横回転カーブ強度
    wobbleAmp: 0.00,          // 蛇行スピン振幅（m）
    extraBalls: 0,            // 分裂追加ボール数（総球数 = 1 + extraBalls、最大3球）
    spreadAngle: 0.00,        // 分裂時の左右拡散幅
    powerPush: 0.12,          // 相手守備反応を押し遅らせる重打球係数
    visualScaleBonus: 0.00    // 本体シルエット拡大係数
  });

  /**
   * 自ラケット周囲の装着ソケット定義（6箇所：最大6試合分の全パーツを実体合体可能）
   */
  const RACKET_SLOTS = Object.freeze([
    {
      id: 'slot_left_wing',
      localPos: [-0.36, 0.06, 0.02],
      localRot: [0, 0, 0.24],
      sideBias: -1.0,
      reachBoost: 0.05
    },
    {
      id: 'slot_right_wing',
      localPos: [0.36, 0.06, 0.02],
      localRot: [0, 0, -0.24],
      sideBias: 1.0,
      reachBoost: 0.05
    },
    {
      id: 'slot_top_crown',
      localPos: [0.0, 0.43, 0.02],
      localRot: [0.08, 0, 0],
      sideBias: 0.0,
      speedBoost: 0.06
    },
    {
      id: 'slot_left_upper',
      localPos: [-0.28, 0.31, 0.04],
      localRot: [0.05, -0.18, 0.48],
      sideBias: -0.75,
      curveBoost: 0.12
    },
    {
      id: 'slot_right_upper',
      localPos: [0.28, 0.31, 0.04],
      localRot: [0.05, 0.18, -0.48],
      sideBias: 0.75,
      curveBoost: 0.12
    },
    {
      id: 'slot_center_core',
      localPos: [0.0, 0.14, 0.065],
      localRot: [0, 0, 0],
      sideBias: 0.0,
      speedBoost: 0.08,
      curveBoost: 0.08
    }
  ]);

  /**
   * 全3段階・計6試合のパーツデータ表（打球特性パラメータの集合）
   * - 第1段階（1〜2試合目）：普通のラケット → 大きな面
   * - 第2段階（3〜4試合目）：曲がる面の追加でボールの軌道が変わる
   * - 第3段階（5〜6試合目）：パーツだらけで分裂・加速が炸裂する
   */
  const PARTS_TABLE = Object.freeze([
    {
      id: 'wide_plate',
      matchIndex: 0,
      stage: 1,
      meshKind: 'wide_plate',
      preferredSlot: 'slot_left_wing',
      palette: { primary: 0x1f6feb, accent: 0xf2b938, trim: 0xd8dee9 },
      params: Object.freeze({
        captureHalfWidth: 0.22,
        captureHalfDepth: 0.06,
        speedMultiplier: 0.06,
        curveForce: 0.04,
        wobbleAmp: 0.00,
        extraBalls: 0,
        spreadAngle: 0.00,
        powerPush: 0.16,
        visualScaleBonus: 0.08
      }),
      opponentAuxParts: [],
      opponentAiProfile: Object.freeze({ moveSpeed: 2.35, guardReach: 0.56, returnSpeed: 1.00 })
    },
    {
      id: 'side_wing',
      matchIndex: 1,
      stage: 1,
      meshKind: 'side_wing',
      preferredSlot: 'slot_right_wing',
      palette: { primary: 0xe69a18, accent: 0xc93b2b, trim: 0xdfe5ec },
      params: Object.freeze({
        captureHalfWidth: 0.24,
        captureHalfDepth: 0.08,
        speedMultiplier: 0.08,
        curveForce: 0.08,
        wobbleAmp: 0.00,
        extraBalls: 0,
        spreadAngle: 0.00,
        powerPush: 0.20,
        visualScaleBonus: 0.08
      }),
      opponentAuxParts: ['wide_plate'],
      opponentAiProfile: Object.freeze({ moveSpeed: 2.65, guardReach: 0.62, returnSpeed: 1.05 })
    },
    {
      id: 'curve_cup',
      matchIndex: 2,
      stage: 2,
      meshKind: 'curve_cup',
      preferredSlot: 'slot_left_upper',
      palette: { primary: 0x159967, accent: 0xf4c531, trim: 0xcad3de },
      params: Object.freeze({
        captureHalfWidth: 0.09,
        captureHalfDepth: 0.05,
        speedMultiplier: 0.10,
        curveForce: 0.62,
        wobbleAmp: 0.12,
        extraBalls: 0,
        spreadAngle: 0.00,
        powerPush: 0.18,
        visualScaleBonus: 0.05
      }),
      opponentAuxParts: ['wide_plate'],
      opponentAiProfile: Object.freeze({ moveSpeed: 2.95, guardReach: 0.58, returnSpeed: 1.10 })
    },
    {
      id: 'spin_roller',
      matchIndex: 3,
      stage: 2,
      meshKind: 'spin_roller',
      preferredSlot: 'slot_right_upper',
      palette: { primary: 0xe05d1b, accent: 0x264653, trim: 0xe2e8f0 },
      params: Object.freeze({
        captureHalfWidth: 0.09,
        captureHalfDepth: 0.06,
        speedMultiplier: 0.14,
        curveForce: 0.54,
        wobbleAmp: 0.30,
        extraBalls: 0,
        spreadAngle: 0.00,
        powerPush: 0.22,
        visualScaleBonus: 0.05
      }),
      opponentAuxParts: ['curve_cup'],
      opponentAiProfile: Object.freeze({ moveSpeed: 3.20, guardReach: 0.60, returnSpeed: 1.14 })
    },
    {
      id: 'split_frame',
      matchIndex: 4,
      stage: 3,
      meshKind: 'split_frame',
      preferredSlot: 'slot_top_crown',
      palette: { primary: 0x0d9bb5, accent: 0xffbe2e, trim: 0xe5ecf4 },
      params: Object.freeze({
        captureHalfWidth: 0.12,
        captureHalfDepth: 0.06,
        speedMultiplier: 0.12,
        curveForce: 0.18,
        wobbleAmp: 0.08,
        extraBalls: 1,
        spreadAngle: 0.44,
        powerPush: 0.26,
        visualScaleBonus: 0.06
      }),
      opponentAuxParts: ['wide_plate', 'curve_cup'],
      opponentAiProfile: Object.freeze({ moveSpeed: 3.45, guardReach: 0.63, returnSpeed: 1.18 })
    },
    {
      id: 'turbo_spring',
      matchIndex: 5,
      stage: 3,
      meshKind: 'turbo_spring',
      preferredSlot: 'slot_center_core',
      palette: { primary: 0xc92a6a, accent: 0xf7b801, trim: 0xd9e2ec },
      params: Object.freeze({
        captureHalfWidth: 0.11,
        captureHalfDepth: 0.10,
        speedMultiplier: 0.46,
        curveForce: 0.22,
        wobbleAmp: 0.10,
        extraBalls: 1,
        spreadAngle: 0.26,
        powerPush: 0.38,
        visualScaleBonus: 0.06
      }),
      opponentAuxParts: ['side_wing', 'spin_roller', 'split_frame'],
      opponentAiProfile: Object.freeze({ moveSpeed: 3.68, guardReach: 0.65, returnSpeed: 1.22 })
    }
  ]);

  const PARTS_BY_ID = Object.create(null);
  for (let i = 0; i < PARTS_TABLE.length; i++) {
    PARTS_BY_ID[PARTS_TABLE[i].id] = PARTS_TABLE[i];
  }

  const SLOTS_BY_ID = Object.create(null);
  for (let i = 0; i < RACKET_SLOTS.length; i++) {
    SLOTS_BY_ID[RACKET_SLOTS[i].id] = RACKET_SLOTS[i];
  }

  function getPartById(partId) {
    return PARTS_BY_ID[partId] || null;
  }

  function getSlotById(slotId) {
    return SLOTS_BY_ID[slotId] || RACKET_SLOTS[0];
  }

  /**
   * 自分のラケットへ装着済みの全パーツ（attachedEntries: [{ partId, slotId }, ...]）を走査し、
   * 基礎パラメータへ全パーツの打球特性パラメータと装着スロット補正を合成して返す。
   * あわせて連鎖段階フラグ（大面捕球 → 曲面軌道変化 → 分裂・加速）を算出する。
   */
  function synthesizeRacketParams(attachedEntries, baseOverride) {
    const base = baseOverride || BASE_RACKET_PARAMS;
    const out = {
      captureHalfWidth: base.captureHalfWidth,
      captureHalfDepth: base.captureHalfDepth,
      speedMultiplier: base.speedMultiplier,
      curveForce: base.curveForce,
      wobbleAmp: base.wobbleAmp,
      extraBalls: base.extraBalls,
      spreadAngle: base.spreadAngle,
      powerPush: base.powerPush,
      visualScaleBonus: base.visualScaleBonus,
      curveSideBias: 0.0,
      partCount: 0,
      activeStages: {
        wideSurface: false,
        curveSurface: false,
        splitMechanism: false,
        turboMechanism: false
      },
      chainSequence: []
    };

    const entries = Array.isArray(attachedEntries) ? attachedEntries : [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const part = getPartById(entry.partId);
      if (!part) continue;
      const slot = getSlotById(entry.slotId || part.preferredSlot);
      const p = part.params;

      out.captureHalfWidth += p.captureHalfWidth + (slot.reachBoost || 0);
      out.captureHalfDepth += p.captureHalfDepth;
      out.speedMultiplier += p.speedMultiplier + (slot.speedBoost || 0);
      out.curveForce += p.curveForce + (slot.curveBoost || 0);
      out.wobbleAmp += p.wobbleAmp;
      out.extraBalls += p.extraBalls;
      out.spreadAngle += p.spreadAngle;
      out.powerPush += p.powerPush;
      out.visualScaleBonus += p.visualScaleBonus;
      out.curveSideBias += (slot.sideBias || 0) * (0.12 + p.curveForce * 0.25);
      out.partCount += 1;

      if (part.stage === 1) out.activeStages.wideSurface = true;
      if (part.stage === 2) out.activeStages.curveSurface = true;
      if (part.id === 'split_frame') out.activeStages.splitMechanism = true;
      if (part.id === 'turbo_spring') out.activeStages.turboMechanism = true;
    }

    // 分裂総球数は核の指示文「2〜3個へ分裂」に合わせて最大追加2球（合計3球）にクランプ
    out.extraBalls = Math.min(2, Math.max(0, Math.round(out.extraBalls)));
    out.totalBallsOnChain = 1 + out.extraBalls;

    if (out.activeStages.wideSurface) out.chainSequence.push('WIDE_CAPTURE');
    if (out.activeStages.curveSurface) out.chainSequence.push('CURVE_ORBIT');
    if (out.activeStages.splitMechanism) out.chainSequence.push('MULTI_SPLIT');
    if (out.activeStages.turboMechanism) out.chainSequence.push('TURBO_BOOST');

    return out;
  }

  /**
   * 対戦相手（matchIndex: 0..5, 6以降はマスターエキシビション）のラケット構成を生成する
   */
  function buildOpponentLoadout(matchIndex) {
    const clampedIdx = Math.min(PARTS_TABLE.length - 1, Math.max(0, matchIndex));
    const mainPart = PARTS_TABLE[clampedIdx];
    const isExhibition = matchIndex >= PARTS_TABLE.length;

    const equipped = [
      { partId: mainPart.id, slotId: mainPart.preferredSlot, isPrimaryPrize: !isExhibition }
    ];

    const usedSlots = new Set([mainPart.preferredSlot]);
    for (let i = 0; i < mainPart.opponentAuxParts.length; i++) {
      const auxId = mainPart.opponentAuxParts[i];
      const auxPart = getPartById(auxId);
      if (!auxPart) continue;
      let slotId = auxPart.preferredSlot;
      if (usedSlots.has(slotId)) {
        for (let s = 0; s < RACKET_SLOTS.length; s++) {
          if (!usedSlots.has(RACKET_SLOTS[s].id)) {
            slotId = RACKET_SLOTS[s].id;
            break;
          }
        }
      }
      usedSlots.add(slotId);
      equipped.push({ partId: auxId, slotId: slotId, isPrimaryPrize: false });
    }

    const synthesized = synthesizeRacketParams(equipped);
    return {
      matchIndex: matchIndex,
      stage: mainPart.stage,
      isExhibition: isExhibition,
      primaryPartId: mainPart.id,
      primarySlotId: mainPart.preferredSlot,
      equippedParts: equipped,
      synthesizedParams: synthesized,
      aiProfile: mainPart.opponentAiProfile,
      palette: mainPart.palette
    };
  }

  /**
   * 相手が敗北した際、主要パーツを1つ抜き取って縮小コーナー蓄積状態用の構成データを返す
   */
  function stripOpponentPart(opponentLoadout) {
    const remaining = opponentLoadout.equippedParts.filter(function (item) {
      return !item.isPrimaryPrize;
    });
    return {
      stolenPartId: opponentLoadout.primaryPartId,
      missingSlotId: opponentLoadout.primarySlotId,
      remainingParts: remaining,
      shrunkScale: 0.58,
      synthesizedAfterLoss: synthesizeRacketParams(remaining),
      palette: opponentLoadout.palette
    };
  }

  return {
    BASE_RACKET_PARAMS: BASE_RACKET_PARAMS,
    RACKET_SLOTS: RACKET_SLOTS,
    PARTS_TABLE: PARTS_TABLE,
    getPartById: getPartById,
    getSlotById: getSlotById,
    synthesizeRacketParams: synthesizeRacketParams,
    buildOpponentLoadout: buildOpponentLoadout,
    stripOpponentPart: stripOpponentPart
  };
});
