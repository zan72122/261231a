/**
 * heat_sim.js
 * 独立シミュレーションモジュール：2次元熱伝導・水分蒸発・シワ高さ場（Height-Field）緩和および状態伝播エンジン
 *
 * 【物理モデル】
 * 1. 熱伝導 (2D Heat Conduction PDE):
 *    ∂T/∂t = α_eff * ∇²T + Q_iron(u,v) - k_cool * T - L_vap * E_steam(T, m)
 * 2. 水分と湯気粒子放出 (Moisture & Steam Particle Emission):
 *    熱い格子 (T > T_steam) かつ水分 m > 0 から蒸発フラックス E_steam が発生し、3D湯気粒子を生成。
 * 3. 熱・圧力・滑走ベクトルによるシワ緩和と移流 (Wrinkle Flattening, Magnetic Assist & Advection):
 *    - 通常速度域 (0.04 <= speed <= 1.80) では広めの許容角と外縁方向への吸着アシストにより、
 *      熱と圧力で高さ場 h(i,j) が滑らかに平らになり外縁へ抜ける。
 *    - 極端な無移動過熱 (speed < 0.04 の連続静止押し付け) では水分が枯渇し T >= 1.0 で熱過負荷ロック破綻へ遷移。
 *    - 極端な高速逆走押し込み (speed > 1.85 かつ中央向き内向きベクトル) ではシワが前方に堆積し二重折れジワ破綻へ遷移。
 * 4. 2種類の蓄積と2段階以上の連鎖伝播:
 *    - 蓄積1: totalCrispAreaAccum（ピシッと伸びた張力面積の蓄積）
 *    - 蓄積2: roomSteamAccum（上昇した湯気粒子が空間上層に満ちる蒸気層・光散乱の蓄積）
 *    - 連鎖系A: アイロン入力による格子温度・張力変化(要素A) → 隣接予熱格子への張力解放波の発火(要素B) → 周辺中程度シワの一斉平滑化と湯気リング放出(要素C)
 *    - 連鎖系B: 格子からの湯気粒子上昇(要素A) → 空間蒸気層 roomSteamAccum >= 0.35 の湿潤天蓋発火(要素B) → 乾燥布格子の湿潤還流・熱伝導率1.45倍化による軟化状態遷移(要素C)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HeatClothSim = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 排他的到達状態ID
  var STATE_IDS = {
    ACTIVE_IRONING: 'STATE_ACTIVE_IRONING',
    STAGE_CLEAR_CASCADE: 'STATE_STAGE_CLEAR_CASCADE',       // 目標成立状態
    THERMAL_OVERLOAD_LOCK: 'STATE_THERMAL_OVERLOAD_LOCK',   // 目標不成立状態①（過負荷破綻・自動補正なし）
    CREASE_JAM_BREAKDOWN: 'STATE_CREASE_JAM_BREAKDOWN',     // 目標不成立状態②（制約違反折れ込み・自動補正なし）
    MISS_OFF_CLOTH: 'STATE_MISS_OFF_CLOTH'                  // 目標不成立状態③（布外空振り・待機状態）
  };

  // 核の指示文の3段階設定（1. 小さなシーツ → 2. 大きなベッドシーツ → 3. カーテン）
  var STAGE_CONFIGS = [
    {
      index: 0,
      id: 'small_sheet',
      nx: 44,
      ny: 34,
      worldWidth: 1.24,
      worldHeight: 0.92,
      orientation: 'horizontal', // 1. 小さなシーツ（キルティング布張りアイロン台上）
      ironRadiusUV: 0.155,
      wrinkleAmp: 0.054,
      wrinkleFreq: 2.6,
      initialMoisture: 0.42,
      clearThreshold: 0.91,
      gravityBiasV: 0.0
    },
    {
      index: 1,
      id: 'large_bed_sheet',
      nx: 56,
      ny: 40,
      worldWidth: 2.16,
      worldHeight: 1.54,
      orientation: 'horizontal', // 2. 大きなベッドシーツ（木製ベッド上）
      ironRadiusUV: 0.112,
      wrinkleAmp: 0.064,
      wrinkleFreq: 3.4,
      initialMoisture: 0.40,
      clearThreshold: 0.91,
      gravityBiasV: 0.0
    },
    {
      index: 2,
      id: 'window_curtain',
      nx: 46,
      ny: 54,
      worldWidth: 1.72,
      worldHeight: 2.12,
      orientation: 'vertical', // 3. カーテン（窓辺に吊るされた縦ドレープ布地）
      ironRadiusUV: 0.115,
      wrinkleAmp: 0.068,
      wrinkleFreq: 3.8,
      initialMoisture: 0.39,
      clearThreshold: 0.91,
      gravityBiasV: 0.32
    }
  ];

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function smoothstep(e0, e1, x) {
    var t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function hash2D(ix, iy, seed) {
    var h = Math.imul(ix + 374761393, 668265263) ^ Math.imul(iy + 1274126177, 3266489917) ^ Math.imul(seed + 1013904223, 374761393);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function valueNoise2D(x, y, seed) {
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = x - ix;
    var fy = y - iy;
    var ux = fx * fx * (3 - 2 * fx);
    var uy = fy * fy * (3 - 2 * fy);
    var a = hash2D(ix, iy, seed);
    var b = hash2D(ix + 1, iy, seed);
    var c = hash2D(ix, iy + 1, seed);
    var d = hash2D(ix + 1, iy + 1, seed);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  }

  function HeatClothSim(options) {
    options = options || {};
    this.stageIndex = 0;
    this.roomSteamAccum = 0;        // 蓄積2：空間の湯気層・光散乱の蓄積 (0..1.5)
    this.totalCrispAreaAccum = 0;   // 蓄積1：累計ピシッと伸びた面積 (m^2)
    this.humidCanopyActive = false; // 連鎖系Bの要素B発火フラグ
    this.fiberSoftenedMode = false; // 連鎖系Bの要素C遷移フラグ
    this.chainCascadeCount = 0;     // 発火した張力連鎖の回数
    this.activeTensionWaves = [];   // 伝播中の張力波リング

    this.stateId = STATE_IDS.ACTIVE_IRONING;
    this.ironStatus = 'READY_ON_CLOTH';
    this.allowedActions = {
      canDragCloth: true,
      canSteamTapCloth: true,
      canTapWaterCarafe: true,
      canAdvanceStage: false
    };
    this.structuralFlags = {
      sunbeamHaloVisible: false,
      foldedStackAdded: false,
      safetyValvePopped: false,
      scorchHaloVisible: false,
      creaseRidgeMeshActive: false,
      ironDockedOnStand: false,
      humidMistCanopyVisible: false
    };

    this.ironU = 0.5;
    this.ironV = 0.5;
    this.ironAngle = 0;
    this.ironSpeed = 0;
    this.isPressing = false;
    this.stationaryDwell = 0;
    this.bunchedWaveMass = 0;

    this.initStage(typeof options.stageIndex === 'number' ? options.stageIndex : 0, true);
  }

  HeatClothSim.STATE_IDS = STATE_IDS;
  HeatClothSim.STAGE_CONFIGS = STAGE_CONFIGS;

  HeatClothSim.prototype.initStage = function (stageIndex, preserveRoomAccum) {
    var idx = clamp(stageIndex | 0, 0, STAGE_CONFIGS.length - 1);
    this.stageIndex = idx;
    var cfg = STAGE_CONFIGS[idx];
    this.config = cfg;
    this.nx = cfg.nx;
    this.ny = cfg.ny;
    var count = cfg.nx * cfg.ny;
    this.count = count;

    this.temp = new Float32Array(count);
    this.nextTemp = new Float32Array(count);
    this.height = new Float32Array(count);
    this.nextHeight = new Float32Array(count);
    this.moisture = new Float32Array(count);
    this.crisp = new Float32Array(count);
    this.jammed = new Uint8Array(count);
    this.overheated = new Uint8Array(count);
    this.steamFlux = new Float32Array(count);

    if (!preserveRoomAccum) {
      this.roomSteamAccum = 0;
      this.totalCrispAreaAccum = 0;
      this.humidCanopyActive = false;
      this.fiberSoftenedMode = false;
      this.chainCascadeCount = 0;
    }

    this.stageCrispRatio = 0;
    this.stageBaseAccumCommitted = 0;
    this.jammedCellCount = 0;
    this.overheatedCellCount = 0;
    this.maxCellTemp = 0;
    this.activeTensionWaves = [];
    this.pendingSteamParticles = [];

    this.ironU = 0.24;
    this.ironV = 0.50;
    this.ironAngle = 0;
    this.ironSpeed = 0;
    this.isPressing = false;
    this.stationaryDwell = 0;
    this.bunchedWaveMass = 0;

    var seed = 101 + idx * 73;

    // 水平ステージ用 第1階層：主たたみジワ・干し折れ線 3本
    var foldLines = [
      { nx: 0.94, ny: 0.34, c: 0.44 + idx * 0.05, w: 0.068, amp: 0.74 },
      { nx: -0.28, ny: 0.96, c: 0.36 - idx * 0.04, w: 0.062, amp: 0.68 },
      { nx: 0.82, ny: -0.57, c: 0.24 + idx * 0.06, w: 0.072, amp: 0.56 }
    ];
    // 水平ステージ用 第2階層：洗濯乾燥後の枝分かれクシャジワ畝 4系統（Ridged Multifractal）
    var crinkleAxes = [
      { ax: 4.6, ay: 1.7, ph: 0.5 + idx * 0.8, w: 0.34 },
      { ax: -3.2, ay: 4.4, ph: 1.9 + idx * 1.1, w: 0.30 },
      { ax: 5.4, ay: -2.8, ph: 3.1 + idx * 0.7, w: 0.24 },
      { ax: 1.6, ay: 5.8, ph: 4.3 + idx * 1.2, w: 0.20 }
    ];

    for (var j = 0; j < cfg.ny; j++) {
      var v = j / (cfg.ny - 1);
      for (var i = 0; i < cfg.nx; i++) {
        var u = i / (cfg.nx - 1);
        var k = j * cfg.nx + i;

        var h = 0;
        if (cfg.orientation === 'vertical') {
          // Stage 2 カーテン：縦12山プリーツ（非対称裾広がりドレープ）＋先鋭化した横たたみジワ3本＋斜め引っ張りジワ
          var sway = (valueNoise2D(u * 2.6, v * 2.4, seed + 11) - 0.5) * 0.38;
          var asymDrift = Math.sin(u * Math.PI * 3.0 + 0.6) * 0.08 * v;
          var pleat12 = Math.cos((u * 24.0 + sway * 0.82 + asymDrift) * Math.PI);
          var headerPinch = 0.78 + 0.22 * smoothstep(0.0, 0.14, v);
          var bottomFlare = (0.56 + 0.48 * smoothstep(0.06, 1.0, v)) * (0.92 + 0.16 * Math.sin(u * 5.2 + 0.4));
          var pleatWave = (0.16 + 0.50 * pleat12) * headerPinch * bottomFlare;

          // 先鋭化した横方向のたたみ折れ線3本（半値幅 0.038〜0.045）
          var fold1 = Math.exp(-Math.pow((v - 0.30 + sway * 0.045) / 0.040, 2)) * 0.42;
          var fold2 = Math.exp(-Math.pow((v - 0.61 - sway * 0.040) / 0.045, 2)) * 0.38;
          var fold3 = Math.exp(-Math.pow((v - 0.84 + sway * 0.035) / 0.038, 2)) * 0.32;

          // 斜め引っ張りジワ（リッジ波形）
          var diagPh = (u * 3.8 - v * 2.9 + sway * 0.7) * Math.PI;
          var diagPull = Math.pow(1.0 - Math.abs(Math.sin(diagPh)), 3.2) * 0.24 * smoothstep(0.08, 0.65, v);
          var billowV = valueNoise2D(u * cfg.wrinkleFreq * 1.4, v * cfg.wrinkleFreq * 1.5, seed + 29);

          var rawV = (pleatWave * 0.72 + (fold1 + fold2 + fold3) + diagPull + (billowV - 0.42) * 0.28) * cfg.wrinkleAmp;
          h = clamp(rawV, -0.032, 0.066);
        } else {
          // 水平ステージ（Stage 0 / Stage 1）：台面に密着する平坦な谷（35〜40%）＋鋭いたたみ尾根＋クシャジワの3階層合成
          var w1 = valueNoise2D(u * 3.2, v * 3.2, seed) - 0.5;
          var w2 = valueNoise2D(u * 6.8 + 4.1, v * 6.5 + 2.3, seed + 17) - 0.5;

          // 第1階層：主たたみジワ・干し折れ線 3本（テント尾根断面、最大尾根＋交差0.22倍合成）
          var maxFold = 0.0;
          var sumFold = 0.0;
          for (var fIdx = 0; fIdx < 3; fIdx++) {
            var fd = foldLines[fIdx];
            var distF = Math.abs(u * fd.nx + v * fd.ny - fd.c + w1 * 0.055 + w2 * 0.022);
            if (distF < fd.w) {
              var rf = Math.pow(Math.max(0.0, 1.0 - distF / fd.w), 1.55) * fd.amp;
              sumFold += rf;
              if (rf > maxFold) maxFold = rf;
            }
          }
          var foldH = maxFold + (sumFold - maxFold) * 0.22;

          // 第2階層：洗濯乾燥後の枝分かれクシャジワ畝 4系統（Ridged Multifractal：谷が0に落ち尾根が鋭く立つ）
          var envC = 0.45 + 0.55 * valueNoise2D(u * 2.4 + 1.7, v * 2.4 + 3.1, seed + 29);
          var crinkleH = 0.0;
          for (var cIdx = 0; cIdx < 4; cIdx++) {
            var ca = crinkleAxes[cIdx];
            var ph = (u * ca.ax + v * ca.ay) * Math.PI + ca.ph + w1 * 1.85 + w2 * 0.72;
            var ridgeTerm = 1.0 - Math.abs(Math.sin(ph));
            crinkleH += (ridgeTerm * ridgeTerm * ridgeTerm) * ca.w * envC;
          }

          // 第3階層：外縁ヘム寄りのギャザー波と微細パッカリング
          var edgeDist = Math.min(Math.min(u, 1.0 - u), Math.min(v, 1.0 - v));
          var edgeGather = (1.0 - smoothstep(0.0, 0.16, edgeDist)) *
                           (0.5 + 0.5 * Math.sin((u * 13.0 + v * 11.0 + w1 * 2.0) * Math.PI)) * 0.22;
          var micro = Math.max(0.0, valueNoise2D(u * 9.5 + 2.1, v * 9.2 + 5.7, seed + 53) - 0.42) * 0.20;

          h = clamp(0.006 + foldH + crinkleH * 0.62 + edgeGather + micro, 0.0, 1.08) * cfg.wrinkleAmp;
        }

        this.height[k] = h;
        this.moisture[k] = cfg.initialMoisture + (this.humidCanopyActive ? 0.10 : 0.0);
        this.temp[k] = 0;
        this.crisp[k] = 0;
        this.jammed[k] = 0;
        this.overheated[k] = 0;
      }
    }

    this.stateId = STATE_IDS.ACTIVE_IRONING;
    this.ironStatus = 'READY_ON_CLOTH';
    this._recomputeMetrics();
    this._syncStructuralAndActionState();
    return this.getSnapshot();
  };

  HeatClothSim.prototype._syncStructuralAndActionState = function () {
    var st = this.stateId;

    this.structuralFlags.sunbeamHaloVisible = (st === STATE_IDS.STAGE_CLEAR_CASCADE);
    this.structuralFlags.foldedStackAdded = (st === STATE_IDS.STAGE_CLEAR_CASCADE);
    this.structuralFlags.safetyValvePopped = (st === STATE_IDS.THERMAL_OVERLOAD_LOCK);
    this.structuralFlags.scorchHaloVisible = (st === STATE_IDS.THERMAL_OVERLOAD_LOCK || this.overheatedCellCount > 0);
    this.structuralFlags.creaseRidgeMeshActive = (st === STATE_IDS.CREASE_JAM_BREAKDOWN || this.jammedCellCount > 0);
    this.structuralFlags.ironDockedOnStand = (st === STATE_IDS.MISS_OFF_CLOTH || st === STATE_IDS.STAGE_CLEAR_CASCADE);
    this.structuralFlags.humidMistCanopyVisible = this.humidCanopyActive;

    if (st === STATE_IDS.STAGE_CLEAR_CASCADE) {
      this.ironStatus = 'STAGE_COMPLETE_REST';
      this.allowedActions.canDragCloth = false;
      this.allowedActions.canSteamTapCloth = false;
      this.allowedActions.canTapWaterCarafe = false;
      this.allowedActions.canAdvanceStage = true;
    } else if (st === STATE_IDS.THERMAL_OVERLOAD_LOCK) {
      this.ironStatus = 'SAFETY_LOCKED';
      this.allowedActions.canDragCloth = false;
      this.allowedActions.canSteamTapCloth = false;
      this.allowedActions.canTapWaterCarafe = true;
      this.allowedActions.canAdvanceStage = false;
    } else if (st === STATE_IDS.CREASE_JAM_BREAKDOWN) {
      this.ironStatus = 'CREASE_BLOCKED';
      this.allowedActions.canDragCloth = true;
      this.allowedActions.canSteamTapCloth = true;
      this.allowedActions.canTapWaterCarafe = true;
      this.allowedActions.canAdvanceStage = false;
    } else if (st === STATE_IDS.MISS_OFF_CLOTH) {
      this.ironStatus = 'DOCKED_IDLE';
      this.allowedActions.canDragCloth = true;
      this.allowedActions.canSteamTapCloth = true;
      this.allowedActions.canTapWaterCarafe = true;
      this.allowedActions.canAdvanceStage = false;
    } else {
      this.ironStatus = this.isPressing ? 'GLIDING' : 'READY_ON_CLOTH';
      this.allowedActions.canDragCloth = true;
      this.allowedActions.canSteamTapCloth = true;
      this.allowedActions.canTapWaterCarafe = true;
      this.allowedActions.canAdvanceStage = false;
    }
  };

  HeatClothSim.prototype.applyPointerInput = function (input) {
    if (!input) return this.getSnapshot();
    var dt = clamp(input.dt || 0.016, 0.001, 0.1);

    if (this.stateId === STATE_IDS.STAGE_CLEAR_CASCADE || this.stateId === STATE_IDS.THERMAL_OVERLOAD_LOCK) {
      this.isPressing = false;
      this.ironSpeed = 0;
      this._syncStructuralAndActionState();
      return this.getSnapshot();
    }

    var outOfBounds = (!input.onCloth) || input.u < 0 || input.u > 1 || input.v < 0 || input.v > 1;
    if (outOfBounds) {
      this.isPressing = false;
      this.ironSpeed = 0;
      this.stationaryDwell = 0;
      this.bunchedWaveMass = 0;
      this.stateId = STATE_IDS.MISS_OFF_CLOTH;
      this._syncStructuralAndActionState();
      this.stepPhysics(dt, null);
      return this.getSnapshot();
    }

    var u = clamp(input.u, 0, 1);
    var v = clamp(input.v, 0, 1);
    var du = typeof input.du === 'number' ? input.du : (u - this.ironU);
    var dv = typeof input.dv === 'number' ? input.dv : (v - this.ironV);

    var worldDx = du * this.config.worldWidth;
    var worldDy = dv * this.config.worldHeight;
    var speed = Math.sqrt(worldDx * worldDx + worldDy * worldDy) / dt;

    // 広めの許容と吸着アシスト（通常速度域 0.04 <= speed <= 1.80）
    var assistedU = u;
    var assistedV = v;
    if (input.isDown && speed >= 0.04 && speed <= 1.80) {
      var outX = u - 0.5;
      var outY = v - 0.5 + this.config.gravityBiasV * 0.45;
      var outLen = Math.sqrt(outX * outX + outY * outY) || 1;
      outX /= outLen;
      outY /= outLen;

      var dirLen = Math.sqrt(du * du + dv * dv) || 1;
      var dirX = du / dirLen;
      var dirY = dv / dirLen;
      var alignOut = dirX * outX + dirY * outY;

      if (alignOut > -0.45) {
        var magnet = 0.16 * Math.min(0.035, dirLen);
        assistedU = clamp(u + outX * magnet, 0, 1);
        assistedV = clamp(v + outY * magnet, 0, 1);
      }
    }

    if (Math.abs(du) + Math.abs(dv) > 1e-5) {
      this.ironAngle = Math.atan2(worldDy, worldDx);
    }

    this.ironU = assistedU;
    this.ironV = assistedV;
    this.ironSpeed = speed;
    this.isPressing = !!input.isDown;

    if (this.isPressing && speed < 0.04) {
      this.stationaryDwell += dt;
    } else {
      this.stationaryDwell = Math.max(0, this.stationaryDwell - dt * 2.2);
    }

    if (this.stateId === STATE_IDS.MISS_OFF_CLOTH && this.isPressing) {
      this.stateId = this.jammedCellCount > 0 ? STATE_IDS.CREASE_JAM_BREAKDOWN : STATE_IDS.ACTIVE_IRONING;
    }

    this.stepPhysics(dt, {
      u: this.ironU,
      v: this.ironV,
      du: du,
      dv: dv,
      speed: speed,
      isDown: this.isPressing
    });

    return this.getSnapshot();
  };

  HeatClothSim.prototype.applyTapInput = function (tap) {
    if (!tap) return this.getSnapshot();

    if (tap.target === 'next_stage') {
      if (this.stateId === STATE_IDS.STAGE_CLEAR_CASCADE && this.allowedActions.canAdvanceStage) {
        var nextIdx = (this.stageIndex + 1) % STAGE_CONFIGS.length;
        return this.initStage(nextIdx, true);
      }
      return this.getSnapshot();
    }

    if (tap.target === 'carafe') {
      for (var k = 0; k < this.count; k++) {
        this.temp[k] *= 0.25;
        this.moisture[k] = clamp(this.moisture[k] + 0.42, 0.30, 0.92);
        if (this.overheated[k]) {
          this.overheated[k] = 0;
          this.crisp[k] *= 0.5;
        }
        if (this.jammed[k]) {
          this.jammed[k] = 0;
          this.height[k] *= 0.45;
        }
      }
      this.overheatedCellCount = 0;
      this.jammedCellCount = 0;
      this.stationaryDwell = 0;
      this.bunchedWaveMass = 0;
      this.stateId = STATE_IDS.ACTIVE_IRONING;
      this._recomputeMetrics();
      this._syncStructuralAndActionState();
      return this.getSnapshot();
    }

    if (tap.target === 'off_cloth' || tap.u < 0 || tap.u > 1 || tap.v < 0 || tap.v > 1) {
      if (this.stateId !== STATE_IDS.STAGE_CLEAR_CASCADE && this.stateId !== STATE_IDS.THERMAL_OVERLOAD_LOCK) {
        this.isPressing = false;
        this.stateId = STATE_IDS.MISS_OFF_CLOTH;
        this._syncStructuralAndActionState();
      }
      return this.getSnapshot();
    }

    if (this.stateId === STATE_IDS.STAGE_CLEAR_CASCADE || this.stateId === STATE_IDS.THERMAL_OVERLOAD_LOCK) {
      return this.getSnapshot();
    }

    var u = clamp(tap.u, 0, 1);
    var v = clamp(tap.v, 0, 1);
    this.ironU = u;
    this.ironV = v;
    var rad = this.config.ironRadiusUV * 1.45;
    var radSq = rad * rad;
    var releasedJam = false;

    for (var j = 0; j < this.ny; j++) {
      var cv = j / (this.ny - 1);
      for (var i = 0; i < this.nx; i++) {
        var cu = i / (this.nx - 1);
        var dx = cu - u;
        var dy = (cv - v) * (this.config.worldHeight / this.config.worldWidth);
        var d2 = dx * dx + dy * dy;
        if (d2 <= radSq) {
          var falloff = 1 - Math.sqrt(d2) / rad;
          var idx = j * this.nx + i;
          this.moisture[idx] = clamp(this.moisture[idx] + 0.58 * falloff, 0, 1);
          this.temp[idx] = clamp(this.temp[idx] + 0.24 * falloff, 0, 0.78);
          if (this.jammed[idx] && this.moisture[idx] >= 0.42) {
            this.jammed[idx] = 0;
            this.height[idx] *= 0.42;
            releasedJam = true;
          } else {
            this.height[idx] *= (1 - 0.28 * falloff);
          }
          if (falloff > 0.25) {
            this.pendingSteamParticles.push({
              u: cu,
              v: cv,
              intensity: 0.85 * falloff,
              burst: true
            });
          }
        }
      }
    }

    this._addRoomSteam(0.055);
    this._recomputeMetrics();

    if (releasedJam && this.jammedCellCount === 0 && this.stateId === STATE_IDS.CREASE_JAM_BREAKDOWN) {
      this.stateId = STATE_IDS.ACTIVE_IRONING;
    } else if (this.stateId === STATE_IDS.MISS_OFF_CLOTH) {
      this.stateId = this.jammedCellCount > 0 ? STATE_IDS.CREASE_JAM_BREAKDOWN : STATE_IDS.ACTIVE_IRONING;
    }
    this._syncStructuralAndActionState();
    return this.getSnapshot();
  };

  HeatClothSim.prototype._addRoomSteam = function (amount) {
    if (amount <= 0) return;
    this.roomSteamAccum = clamp(this.roomSteamAccum + amount, 0, 1.5);
    if (!this.humidCanopyActive && this.roomSteamAccum >= 0.35) {
      this.humidCanopyActive = true;
      this.fiberSoftenedMode = true;
      for (var k = 0; k < this.count; k++) {
        if (!this.overheated[k] && this.temp[k] < 0.75 && this.moisture[k] < 0.26) {
          this.moisture[k] = 0.26;
        }
      }
    }
  };

  HeatClothSim.prototype._triggerTensionCascade = function (originU, originV) {
    this.chainCascadeCount += 1;
    this.activeTensionWaves.push({
      u: originU,
      v: originV,
      radius: 0.04,
      maxRadius: 0.38,
      strength: 1.0
    });

    var maxR2 = 0.34 * 0.34;
    var crispEps = this.config.wrinkleAmp * 0.15;
    for (var j = 0; j < this.ny; j++) {
      var cv = j / (this.ny - 1);
      for (var i = 0; i < this.nx; i++) {
        var cu = i / (this.nx - 1);
        var dx = cu - originU;
        var dy = cv - originV;
        var d2 = dx * dx + dy * dy;
        if (d2 <= maxR2) {
          var k = j * this.nx + i;
          if (this.temp[k] >= 0.14 && !this.jammed[k] && !this.overheated[k]) {
            var w = 1 - Math.sqrt(d2) / 0.34;
            if (Math.abs(this.height[k]) < this.config.wrinkleAmp * 0.72) {
              this.height[k] *= (1 - 0.72 * w);
              if (Math.abs(this.height[k]) < crispEps) {
                this.crisp[k] = Math.max(this.crisp[k], 0.15 * w);
              }
              if ((i + j) % 4 === 0) {
                this.pendingSteamParticles.push({
                  u: cu,
                  v: cv,
                  intensity: 0.55 * w,
                  burst: false
                });
              }
            }
          }
        }
      }
    }
    this._addRoomSteam(0.035);
  };

  HeatClothSim.prototype.stepPhysics = function (dt, stroke) {
    dt = clamp(dt || 0.016, 0.001, 0.05);
    var nx = this.nx;
    var ny = this.ny;
    var cfg = this.config;
    var aspect = cfg.worldHeight / cfg.worldWidth;

    var baseAlpha = this.fiberSoftenedMode ? 0.24 : 0.165;
    var coolRate = 0.085;
    var crispEps = cfg.wrinkleAmp * 0.15;

    // 1. 熱伝導拡散 (5点ラプラシアン)
    for (var j = 0; j < ny; j++) {
      var jm = j > 0 ? j - 1 : j;
      var jp = j < ny - 1 ? j + 1 : j;
      for (var i = 0; i < nx; i++) {
        var im = i > 0 ? i - 1 : i;
        var ip = i < nx - 1 ? i + 1 : i;
        var k = j * nx + i;

        var cT = this.temp[k];
        var lap = this.temp[j * nx + im] + this.temp[j * nx + ip] +
                  this.temp[jm * nx + i] + this.temp[jp * nx + i] - 4 * cT;

        var alphaCell = baseAlpha * (1 + 0.35 * this.moisture[k]);
        var nT = cT + (alphaCell * lap * 16.0 - coolRate * cT) * dt;
        this.nextTemp[k] = nT > 0 ? nT : 0;
        this.nextHeight[k] = this.height[k];
        this.steamFlux[k] = 0;
      }
    }

    // 2. アイロン接触領域での熱注入・圧力緩和・方向別シワ移流
    var newlyCrispedAtEdge = 0;
    var edgeCascadeU = this.ironU;
    var edgeCascadeV = this.ironV;

    if (stroke && stroke.isDown && this.stateId !== STATE_IDS.THERMAL_OVERLOAD_LOCK && this.stateId !== STATE_IDS.STAGE_CLEAR_CASCADE) {
      var rad = cfg.ironRadiusUV;
      var radSq = rad * rad;
      var speed = stroke.speed || 0;

      var centerVecX = 0.5 - stroke.u;
      var centerVecY = (0.5 - stroke.v) * aspect;
      var centerLen = Math.sqrt(centerVecX * centerVecX + centerVecY * centerVecY) || 1;
      centerVecX /= centerLen;
      centerVecY /= centerLen;

      var moveX = stroke.du || 0;
      var moveY = (stroke.dv || 0) * aspect;
      var moveLen = Math.sqrt(moveX * moveX + moveY * moveY);
      var dirX = moveLen > 1e-6 ? moveX / moveLen : Math.cos(this.ironAngle);
      var dirY = moveLen > 1e-6 ? moveY / moveLen : Math.sin(this.ironAngle);

      var inwardDot = (centerLen > 0.06 && moveLen > 1e-5) ? (dirX * centerVecX + dirY * centerVecY) : -0.5;
      var isHighSpeedInwardRam = (speed > 1.85 && inwardDot > 0.55);
      var isStationaryOverheatPress = (speed < 0.04);
      if (isHighSpeedInwardRam) {
        this.bunchedWaveMass = Math.min(2.2, (this.bunchedWaveMass || 0) + (speed - 1.55) * inwardDot * 7.6 * dt);
      } else {
        this.bunchedWaveMass = Math.max(0, (this.bunchedWaveMass || 0) - 3.5 * dt);
      }

      for (var jj = 0; jj < ny; jj++) {
        var cv = jj / (ny - 1);
        for (var ii = 0; ii < nx; ii++) {
          var cu = ii / (nx - 1);
          var dx = cu - stroke.u;
          var dy = (cv - stroke.v) * aspect;
          var along = dx * dirX + dy * dirY;
          var perp = -dx * dirY + dy * dirX;
          var shapeDistSq = (along > 0 ? (along * along * 0.72) : (along * along * 1.15)) + perp * perp * 1.25;

          if (shapeDistSq <= radSq) {
            var contact = 1 - Math.sqrt(shapeDistSq) / rad;
            var kk = jj * nx + ii;

            if (isStationaryOverheatPress) {
              // 同一点への長時間連続静止押し付け：対流冷却が遮断されソールプレート直下に蓄熱し水分が枯渇する
              var dwellGain = 1.0 + 1.15 * Math.min(2.5, this.stationaryDwell);
              this.nextTemp[kk] += 0.92 * dwellGain * (0.45 + 0.55 * contact) * dt;
              this.moisture[kk] = Math.max(0, this.moisture[kk] - 0.42 * dwellGain * (0.45 + 0.55 * contact) * dt);
              if (this.stationaryDwell >= 1.65 && this.nextTemp[kk] >= 1.0 && this.moisture[kk] < 0.08) {
                this.overheated[kk] = 1;
              }
            } else if (isHighSpeedInwardRam) {
              // 高速内向き押し込み：ソールプレート後方の布余りが先端ノーズ前方に連続移流・堆積し二重折れジワ破綻へ
              this.nextTemp[kk] = Math.min(0.82, this.nextTemp[kk] + 0.42 * contact * dt);
              if (along > 0.25 * rad) {
                var pileSign = this.nextHeight[kk] >= 0 ? 1 : -1;
                var advectedHeight = cfg.wrinkleAmp * (0.45 + 1.15 * this.bunchedWaveMass) * (0.55 + 0.45 * contact);
                if (Math.abs(this.nextHeight[kk]) < advectedHeight) {
                  this.nextHeight[kk] = pileSign * advectedHeight;
                }
                if (Math.abs(this.nextHeight[kk]) >= cfg.wrinkleAmp * 1.32) {
                  this.nextHeight[kk] = pileSign * cfg.wrinkleAmp * 1.45;
                  this.jammed[kk] = 1;
                }
              } else if (!this.jammed[kk]) {
                this.nextHeight[kk] *= Math.exp(-3.0 * contact * dt);
              }
            } else {
              // 通常滑走域：熱と圧力と水分でシワ高さ場が滑らかに伸びる
              this.nextTemp[kk] = Math.min(0.88, this.nextTemp[kk] + (1.05 + 0.35 * Math.min(1.4, speed)) * contact * dt);

              if (!this.jammed[kk] && !this.overheated[kk]) {
                var dirBonus = 1.0 + 0.25 * (-inwardDot);
                if (cfg.orientation === 'vertical' && dirY > 0) {
                  dirBonus += 0.22 * dirY;
                }
                var speedFactor = (speed < 0.45) ? 1.28 : (speed <= 1.45 ? 1.15 : 0.88);
                var moistFactor = 0.60 + 0.90 * this.moisture[kk] + (this.fiberSoftenedMode ? 0.25 : 0);
                var heatFactor = smoothstep(0.12, 0.48, this.nextTemp[kk]);
                var flattenRate = 11.2 * contact * dirBonus * speedFactor * moistFactor * (0.38 + 0.62 * heatFactor);

                var prevAbs = Math.abs(this.nextHeight[kk]);
                this.nextHeight[kk] *= Math.exp(-flattenRate * dt);

                var isNearEdge = (ii <= 2 || ii >= nx - 3 || jj <= 2 || jj >= ny - 3);
                if (isNearEdge) {
                  this.nextHeight[kk] *= Math.exp(-8.5 * contact * dt);
                  if (prevAbs >= crispEps && Math.abs(this.nextHeight[kk]) < crispEps) {
                    newlyCrispedAtEdge++;
                    edgeCascadeU = cu;
                    edgeCascadeV = cv;
                  }
                }
              }
            }
          }
        }
      }
    }

    // 3. 熱い格子からの湯気粒子生成と水分蒸発、ピシッと張力面積の評価
    var isStationaryPressNow = (stroke && stroke.isDown && (stroke.speed || 0) < 0.04);
    var totalSteamStep = 0;

    for (var idx = 0; idx < this.count; idx++) {
      var T = this.nextTemp[idx];
      this.temp[idx] = T;
      this.height[idx] = this.nextHeight[idx];

      if (T > 0.32 && this.moisture[idx] > 0.01 && !this.overheated[idx]) {
        var speedBoost = 1 + 0.95 * clamp(this.ironSpeed, 0, 1.8);
        var evap = (T - 0.32) * this.moisture[idx] * 0.45 * speedBoost * dt;
        var minMoistFloor = isStationaryPressNow ? 0.0 : 0.03;
        this.moisture[idx] = Math.max(minMoistFloor, this.moisture[idx] - evap * 0.60);
        this.steamFlux[idx] = evap;
        totalSteamStep += evap;

        if (evap > 0.0008 && this.pendingSteamParticles.length < 48) {
          var cellI = idx % nx;
          var cellJ = (idx / nx) | 0;
          if (((cellI * 7 + cellJ * 13) % 3) === 0) {
            this.pendingSteamParticles.push({
              u: cellI / (nx - 1),
              v: cellJ / (ny - 1),
              intensity: clamp(evap * 240, 0.25, 1.0),
              burst: false
            });
          }
        }
      } else if (this.humidCanopyActive && !isStationaryPressNow && !this.overheated[idx] && T < 0.72 && this.moisture[idx] < 0.24) {
        this.moisture[idx] = Math.min(0.24, this.moisture[idx] + 0.03 * dt);
      }

      // 温度・接触（または既に開始した平滑化）を条件に含め、開始待機時の未接触平坦谷での crisp 自動上昇を防止
      if (!this.jammed[idx] && !this.overheated[idx] && Math.abs(this.height[idx]) < crispEps && (T > 0.035 || this.crisp[idx] > 0.01)) {
        this.crisp[idx] = Math.min(1.0, this.crisp[idx] + 5.2 * dt + (T > 0.18 ? 0.40 : 0));
      } else if (this.jammed[idx] || this.overheated[idx]) {
        this.crisp[idx] = Math.max(0, this.crisp[idx] - 3.0 * dt);
      }
    }

    if (totalSteamStep > 0) {
      this._addRoomSteam(totalSteamStep * 0.45);
    }

    if (newlyCrispedAtEdge >= 2) {
      this._triggerTensionCascade(edgeCascadeU, edgeCascadeV);
    }

    for (var w = this.activeTensionWaves.length - 1; w >= 0; w--) {
      var wave = this.activeTensionWaves[w];
      wave.radius += 0.65 * dt;
      wave.strength = clamp(1 - wave.radius / wave.maxRadius, 0, 1);
      if (wave.radius >= wave.maxRadius) {
        this.activeTensionWaves.splice(w, 1);
      }
    }

    this._recomputeMetrics();
    this._evaluateStateTransitions();
    this._syncStructuralAndActionState();
  };

  HeatClothSim.prototype._recomputeMetrics = function () {
    var crispSum = 0;
    var jammedCount = 0;
    var overheatedCount = 0;
    var maxTemp = 0;

    for (var k = 0; k < this.count; k++) {
      crispSum += this.crisp[k];
      if (this.jammed[k]) jammedCount++;
      if (this.overheated[k]) overheatedCount++;
      if (this.temp[k] > maxTemp) maxTemp = this.temp[k];
    }

    this.stageCrispRatio = crispSum / this.count;
    this.jammedCellCount = jammedCount;
    this.overheatedCellCount = overheatedCount;
    this.maxCellTemp = maxTemp;

    var stageAreaM2 = this.config.worldWidth * this.config.worldHeight;
    var currentStageCrispM2 = this.stageCrispRatio * stageAreaM2;
    if (currentStageCrispM2 > this.stageBaseAccumCommitted) {
      this.totalCrispAreaAccum += (currentStageCrispM2 - this.stageBaseAccumCommitted);
      this.stageBaseAccumCommitted = currentStageCrispM2;
    }
  };

  HeatClothSim.prototype._evaluateStateTransitions = function () {
    if (this.stateId === STATE_IDS.STAGE_CLEAR_CASCADE) {
      return;
    }

    if (this.overheatedCellCount > 0) {
      this.stateId = STATE_IDS.THERMAL_OVERLOAD_LOCK;
      this.isPressing = false;
      return;
    }

    if (this.jammedCellCount > 0) {
      this.stateId = STATE_IDS.CREASE_JAM_BREAKDOWN;
      return;
    }

    if (this.stageCrispRatio >= this.config.clearThreshold) {
      this.stateId = STATE_IDS.STAGE_CLEAR_CASCADE;
      this.isPressing = false;
      this._triggerTensionCascade(0.5, 0.5);
      return;
    }

    if (this.stateId !== STATE_IDS.MISS_OFF_CLOTH) {
      this.stateId = STATE_IDS.ACTIVE_IRONING;
    }
  };

  HeatClothSim.prototype.consumeSteamParticles = function () {
    var out = this.pendingSteamParticles.slice();
    this.pendingSteamParticles.length = 0;
    return out;
  };

  HeatClothSim.prototype.getSnapshot = function () {
    return {
      stateId: this.stateId,
      stageIndex: this.stageIndex,
      stageId: this.config.id,
      orientation: this.config.orientation,
      stageCrispRatio: this.stageCrispRatio,
      totalCrispAreaAccum: this.totalCrispAreaAccum,
      roomSteamAccum: this.roomSteamAccum,
      humidCanopyActive: this.humidCanopyActive,
      fiberSoftenedMode: this.fiberSoftenedMode,
      chainCascadeCount: this.chainCascadeCount,
      jammedCellCount: this.jammedCellCount,
      overheatedCellCount: this.overheatedCellCount,
      maxCellTemp: this.maxCellTemp,
      ironStatus: this.ironStatus,
      allowedActions: Object.assign({}, this.allowedActions),
      structuralFlags: Object.assign({}, this.structuralFlags)
    };
  };

  /**
   * 【インタラクティブ完了条件4 検証用アサーション関数】
   * 有効入力範囲内の3つの異なる具体的入力値を条件式に代入し、
   * 3種類の異なる排他的到達状態IDへ遷移することおよび構造変化を検証する。
   */
  HeatClothSim.verifyInteractiveStateTransitions = function () {
    var results = [];

    // ケース1（範囲中央の外向きスイープ速度 speed ≈ 0.72 m/s）：目標成立状態 STATE_STAGE_CLEAR_CASCADE
    var simClear = new HeatClothSim({ stageIndex: 0 });
    var rowY = [0.08, 0.25, 0.42, 0.58, 0.75, 0.92];
    for (var pass = 0; pass < 2 && simClear.stateId !== STATE_IDS.STAGE_CLEAR_CASCADE; pass++) {
      for (var r = 0; r < rowY.length && simClear.stateId !== STATE_IDS.STAGE_CLEAR_CASCADE; r++) {
        var vRow = rowY[r];
        var prevU = 0.50;
        for (var s = 1; s <= 18 && simClear.stateId !== STATE_IDS.STAGE_CLEAR_CASCADE; s++) {
          var curU = 0.50 + (0.50 * s) / 18;
          simClear.applyPointerInput({
            onCloth: true,
            u: curU,
            v: vRow,
            du: curU - prevU,
            dv: 0,
            dt: 0.048,
            isDown: true
          });
          prevU = curU;
        }
        prevU = 0.52;
        for (var s2 = 1; s2 <= 18 && simClear.stateId !== STATE_IDS.STAGE_CLEAR_CASCADE; s2++) {
          var curU2 = 0.52 - (0.52 * s2) / 18;
          simClear.applyPointerInput({
            onCloth: true,
            u: curU2,
            v: vRow,
            du: curU2 - prevU,
            dv: 0,
            dt: 0.048,
            isDown: true
          });
          prevU = curU2;
        }
      }
    }
    var snap1 = simClear.getSnapshot();
    if (snap1.stateId !== STATE_IDS.STAGE_CLEAR_CASCADE || !snap1.structuralFlags.sunbeamHaloVisible || !snap1.allowedActions.canAdvanceStage) {
      throw new Error('Assertion failed for Case 1 (Expected STATE_STAGE_CLEAR_CASCADE): got ' + snap1.stateId + ' crisp=' + snap1.stageCrispRatio);
    }
    results.push({
      inputDescription: 'onCloth=true, speed≈0.72m/s (du=±0.028/dt=0.048s), 外縁向きスイープ走査',
      conditionExpr: 'overheatedCellCount === 0 && jammedCellCount === 0 && stageCrispRatio >= config.clearThreshold (0.91)',
      reachedStateId: snap1.stateId,
      structuralChange: 'sunbeamHaloVisible=true, foldedStackAdded=true, canDragCloth=false, canAdvanceStage=true'
    });

    // ケース2（最小速度 speed = 0.0 m/s の同一点長時間押し付け過負荷）：目標不成立状態① STATE_THERMAL_OVERLOAD_LOCK
    var simOverload = new HeatClothSim({ stageIndex: 0 });
    for (var step = 0; step < 65 && simOverload.stateId !== STATE_IDS.THERMAL_OVERLOAD_LOCK; step++) {
      simOverload.applyPointerInput({
        onCloth: true,
        u: 0.50,
        v: 0.50,
        du: 0.0,
        dv: 0.0,
        dt: 0.05,
        isDown: true
      });
    }
    var snap2 = simOverload.getSnapshot();
    if (snap2.stateId !== STATE_IDS.THERMAL_OVERLOAD_LOCK || !snap2.structuralFlags.safetyValvePopped || snap2.allowedActions.canDragCloth !== false) {
      throw new Error('Assertion failed for Case 2 (Expected STATE_THERMAL_OVERLOAD_LOCK): got ' + snap2.stateId + ' maxT=' + snap2.maxCellTemp);
    }
    results.push({
      inputDescription: 'onCloth=true, u=0.50, v=0.50, du=0.0, dv=0.0 (speed=0.0m/s 静止連続押下)',
      conditionExpr: 'speed < 0.04 && stationaryDwell >= 1.65 && nextTemp[k] >= 1.0 && moisture[k] < 0.08 -> overheatedCellCount > 0',
      reachedStateId: snap2.stateId,
      structuralChange: 'safetyValvePopped=true, scorchHaloVisible=true, ironStatus=SAFETY_LOCKED, canDragCloth=false (霧吹きタップのみ有効)'
    });

    // ケース3（高速逆方向入力 speed ≈ 2.48 m/s の外縁→中央への急激な押し込み）：目標不成立状態② STATE_CREASE_JAM_BREAKDOWN
    var simJam = new HeatClothSim({ stageIndex: 0 });
    var uPrev = 0.96;
    for (var jStep = 1; jStep <= 10 && simJam.stateId !== STATE_IDS.CREASE_JAM_BREAKDOWN; jStep++) {
      var uCur = 0.96 - jStep * 0.04;
      simJam.applyPointerInput({
        onCloth: true,
        u: uCur,
        v: 0.50,
        du: uCur - uPrev,
        dv: 0.0,
        dt: 0.02,
        isDown: true
      });
      uPrev = uCur;
    }
    var snap3 = simJam.getSnapshot();
    if (snap3.stateId !== STATE_IDS.CREASE_JAM_BREAKDOWN || !snap3.structuralFlags.creaseRidgeMeshActive || snap3.jammedCellCount <= 0) {
      throw new Error('Assertion failed for Case 3 (Expected STATE_CREASE_JAM_BREAKDOWN): got ' + snap3.stateId);
    }
    results.push({
      inputDescription: 'onCloth=true, u:0.96->0.56, du=-0.04, dt=0.02s (speed=2.48m/s, inwardDot=+1.0 外縁から中央へ高速逆走)',
      conditionExpr: 'speed > 1.85 && inwardDot > 0.55 && abs(nextHeight[k]) >= wrinkleAmp * 1.32 -> jammedCellCount > 0',
      reachedStateId: snap3.stateId,
      structuralChange: 'creaseRidgeMeshActive=true, ironStatus=CREASE_BLOCKED, 布頂点の二重折れピンチ尾根隆起（スチームタップまで平滑化不可）'
    });

    return {
      verified: true,
      distinctStates: [snap1.stateId, snap2.stateId, snap3.stateId],
      cases: results
    };
  };

  return HeatClothSim;
});
