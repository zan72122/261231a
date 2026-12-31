/**
 * UmatobiMechanism - うまとび 100にん 独立機構シミュレーションモジュール
 *
 * ボタンの押し時間（footPressDuration, handHoldDuration）・離すタイミング（takeoffDistance, handReleaseOffset）・
 * ドラッグ横移動量（steerInput）から、走行速度・跳躍の放物線・手をつく位置と弾性反発・
 * 馬の回避／マットの受け止め・連鎖と2種類以上の蓄積を連続物理計算する独立モジュール。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UmatobiMechanism = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TOTAL_HORSES = 100;
  var TRACK_RADIUS = 42.0; // 円周約263.9mの公園トラック（真の3D遠近変化と中央広場への100人蓄積を両立）
  var GRAVITY = 17.5;      // m/s^2（小気味よい着地と次助走へのテンポを生む重力加速度）

  // 排他的到達状態ID（インタラクティブ実装の完了条件準拠）
  var ARRIVAL_STATES = {
    ACRO_CHAIN_CLEAR: 'ARRIVAL_ACRO_CHAIN_CLEAR',       // 目標成立①：手つき＆払い出し成功による連鎖クリア
    RESCUE_BOUNCE_CLEAR: 'ARRIVAL_RESCUE_BOUNCE_CLEAR', // 目標成立②：馬の回避・体操マット反発による救済クリア
    FAIL_SHORT_SKID: 'ARRIVAL_FAIL_SHORT_SKID',         // 目標不成立①（自動補正なし）：助走不足・早すぎ離しによる手前ずっこけ停止
    FAIL_OVERLOAD_PERCH: 'ARRIVAL_FAIL_OVERLOAD_PERCH', // 目標不成立②（自動補正なし）：踏み切り忘れ激突・手つき過保持による馬乗り／転がり停止
    ALL_100_COMPLETE: 'ARRIVAL_ALL_100_COMPLETE'        // 100人全員跳び越し達成状態
  };

  // 4つの段階定義（必須要件：段階を3つ以上）
  var STAGES = [
    {
      id: 1,
      key: 'STAGE_1_CLOSE',
      startIndex: 0,
      endIndex: 29, // 第1段階（1〜30人目）：近い馬
      gapMin: 5.2,
      gapMax: 6.0,
      heightMin: 0.86,
      heightMax: 0.95,
      lateralAmp: 0.0,
      matRadius: 1.55,
      sunElevation: 0.62
    },
    {
      id: 2,
      key: 'STAGE_2_FAR',
      startIndex: 30,
      endIndex: 64, // 第2段階（31〜65人目）：遠い馬
      gapMin: 7.5,
      gapMax: 9.2,
      heightMin: 0.95,
      heightMax: 1.12,
      lateralAmp: 0.24,
      matRadius: 1.50,
      sunElevation: 0.48
    },
    {
      id: 3,
      key: 'STAGE_3_RAPID_FLOW',
      startIndex: 65,
      endIndex: 87, // 第3段階（66〜88人目）：速い流れ（緩急リズム連続）
      gapMin: 4.8,
      gapMax: 8.6,
      heightMin: 0.88,
      heightMax: 1.15,
      lateralAmp: 0.56,
      matRadius: 1.46,
      sunElevation: 0.35
    },
    {
      id: 4,
      key: 'STAGE_4_GRAND_FINALE_STREAM',
      startIndex: 88,
      endIndex: 99, // 第4段階（89〜100人目）：百人花道クライマックス（緩急＋横揺さぶり）
      gapMin: 5.1,
      gapMax: 9.4,
      heightMin: 0.92,
      heightMax: 1.18,
      lateralAmp: 0.76,
      matRadius: 1.45,
      sunElevation: 0.24
    }
  ];

  function getStageForHorse(index) {
    for (var i = 0; i < STAGES.length; i++) {
      if (index >= STAGES[i].startIndex && index <= STAGES[i].endIndex) {
        return STAGES[i];
      }
    }
    return STAGES[STAGES.length - 1];
  }

  function seededNoise(seed) {
    var h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  /**
   * 核の指示文の物量そのまま「100人」の馬と救済マットを生成
   */
  function generateHorses(count) {
    var total = count || TOTAL_HORSES;
    var horses = [];
    var cursorS = 5.5;

    for (var i = 0; i < total; i++) {
      var stg = getStageForHorse(i);
      var r1 = seededNoise(i * 17 + 3);
      var r2 = seededNoise(i * 31 + 11);
      var r3 = seededNoise(i * 47 + 29);

      if (i > 0) {
        var gap;
        if (stg.id === 1) {
          gap = stg.gapMin + (stg.gapMax - stg.gapMin) * r1;
        } else if (stg.id === 2) {
          gap = stg.gapMin + (stg.gapMax - stg.gapMin) * (0.25 + 0.75 * r1);
        } else {
          var pattern = i % 4;
          if (pattern === 0 || pattern === 1) {
            gap = stg.gapMin + 0.85 * r1;
          } else if (pattern === 2) {
            gap = (stg.gapMin + stg.gapMax) * 0.52 + 0.5 * r2;
          } else {
            gap = stg.gapMax - 0.65 * r1;
          }
        }
        cursorS += gap;
      }

      var lateral = 0;
      if (stg.lateralAmp > 0) {
        lateral = Math.sin(i * 1.35 + r3 * 1.2) * stg.lateralAmp;
      }

      var backHeight = stg.heightMin + (stg.heightMax - stg.heightMin) * r2;

      horses.push({
        index: i,
        stageId: stg.id,
        s: cursorS,
        l: lateral,
        baseBackHeight: backHeight,
        effectiveBackHeight: backHeight,
        paletteIndex: i % 8,
        bodyScale: 0.94 + 0.14 * r3,
        // 要素B（馬）の状態変数
        state: 'IDLE_BENT', // IDLE_BENT | BRACED_SPRING | DUCK_EVADE | ASSIST_LEAN | TUMBLE_LAUGH | PARADE_CHEER
        backCompression: 0,
        duckAmount: 0,
        leanOffsetS: 0,
        paradeSlot: -1,
        paradeProgress: 0,
        cheerPhase: r1 * Math.PI * 2,
        // 要素C（体操マット）の状態変数
        mat: {
          offsetS: 0.10,
          radius: stg.matRadius,
          state: 'MAT_IDLE', // MAT_IDLE | MAT_COMPRESSED_REBOUND | MAT_OSCILLATING | MAT_STUFFED
          compression: 0,
          oscillationPhase: 0,
          reboundCount: 0
        }
      });
    }
    return horses;
  }

  function MechanismSimulator(options) {
    this.options = options || {};
    this.reset();
  }

  MechanismSimulator.prototype.reset = function () {
    this.time = 0;
    this.horses = generateHorses(TOTAL_HORSES);
    this.currentHorseIndex = 0;
    this.stageId = 1;

    // 溜まるもの（3種類：必須要件「2種類以上」を満たす）
    // 蓄積①：跳び越えた馬の100人パレード行列（中央広場に実在メッシュとして整列蓄積）
    this.clearedParade = [];
    // 蓄積②：連続跳躍の風リボン＆風車エネルギー連鎖蓄積（次跳躍の初速・滞空ブーストへ直結）
    this.chainCount = 0;
    this.maxChainReached = 0;
    this.windAuraCharge = 0;
    // 蓄積③：トラック上に刻まれる踏み切り足跡＆花びら軌跡の蓄積
    this.footstepMarks = [];

    this.runner = {
      phase: 'READY_IDLE', // READY_IDLE | RUNNING_CHARGE | AIR_APPROACH | HAND_PLANTED | VAULT_FLIGHT | MAT_BOUNCE_FLIGHT | FAIL_SKID_STOP | FAIL_PERCH_STOP | CELEBRATE_100
      vaultStyle: 'NONE',  // NONE | STRADDLE_CLEAN | HIGH_ACRO_SPIN | GRAZE_SCRAMBLE | MAT_BOING | BELLY_SEESAW | SHORT_BELLYFLOP | MAT_HEADSTAND
      s: 0.0,
      y: 0.0,
      l: 0.0,
      vs: 0.0,
      vy: 0.0,
      vl: 0.0,
      pitch: 0.0,
      pitchRate: 0.0,
      roll: 0.0,
      legSpread: 0.0,
      crouchDepth: 0.0,
      lastTakeoffCharge: 0.0,
      armReach: 0.0,
      carryMomentum: 0.0,
      strideCycle: 0.0,
      plantedHorseIndex: -1,
      contactOffsetS: 0.0,
      contactForce: 0.0,
      storedSpringEnergy: 0.0,
      comicalTimer: 0.0
    };

    this.input = {
      footDown: false,
      footDownTime: 0,
      footHoldDuration: 0,
      lastFootHoldDuration: 0,
      lastTakeoffDistance: 0,
      handDown: false,
      handDownTime: 0,
      handHoldDuration: 0,
      lastHandHoldDuration: 0,
      lastHandContactOffsetS: 0,
      steerTargetL: 0,
      pointerNormX: 0.5,
      pointerNormY: 0.5
    };

    this.lastArrivalState = null;
    this.lastTransitionDetail = null;
    this.events = [];
  };

  MechanismSimulator.prototype._emit = function (type, payload) {
    this.events.push({ type: type, time: this.time, data: payload || {} });
  };

  MechanismSimulator.prototype.consumeEvents = function () {
    var out = this.events.slice();
    this.events.length = 0;
    return out;
  };

  MechanismSimulator.prototype.getActiveHorse = function () {
    if (this.currentHorseIndex >= 0 && this.currentHorseIndex < this.horses.length) {
      return this.horses[this.currentHorseIndex];
    }
    return null;
  };

  MechanismSimulator.prototype.getAvailableActions = function () {
    var ph = this.runner.phase;
    if (ph === 'FAIL_SKID_STOP' || ph === 'FAIL_PERCH_STOP') {
      return ['RECOVERY_STANDUP_TAP'];
    }
    if (ph === 'CELEBRATE_100') {
      return ['RESTART_NEW_100_RUN'];
    }
    if (ph === 'READY_IDLE') {
      return ['FOOT_PRESS_START_RUN', 'DRAG_STEER_LANE'];
    }
    if (ph === 'RUNNING_CHARGE') {
      return ['FOOT_HOLD_ACCELERATE', 'FOOT_RELEASE_TAKEOFF', 'DRAG_STEER_LANE'];
    }
    if (ph === 'AIR_APPROACH') {
      return ['HAND_PRESS_PLANT', 'DRAG_AIR_TRIM'];
    }
    if (ph === 'HAND_PLANTED') {
      return ['HAND_HOLD_LOAD_SPRING', 'HAND_RELEASE_VAULT_PUSH'];
    }
    return ['FOOT_PREBUFFER_LANDING', 'HAND_CHAIN_MIDAIR_PLANT', 'DRAG_STEER_LANE'];
  };

  MechanismSimulator.prototype.onFootPress = function (normX, normY) {
    var r = this.runner;
    if (typeof normX === 'number') this.input.pointerNormX = normX;
    if (typeof normY === 'number') this.input.pointerNormY = normY;

    if (r.phase === 'FAIL_SKID_STOP' || r.phase === 'FAIL_PERCH_STOP') {
      this.recoverFromComicalFail();
      return 'RECOVERED';
    }
    if (r.phase === 'CELEBRATE_100') {
      this.reset();
      return 'RESTARTED';
    }

    this.input.footDown = true;
    this.input.footDownTime = this.time;
    this.input.footHoldDuration = 0;

    if (r.phase === 'READY_IDLE') {
      r.phase = 'RUNNING_CHARGE';
      var chainBoost = Math.min(2.2, this.chainCount * 0.16 + this.windAuraCharge * 0.9);
      r.vs = Math.max(r.vs, 2.45 + r.carryMomentum * 0.55 + chainBoost);
      this._emit('RUN_START', { vs: r.vs, chainCount: this.chainCount });
    }
    return 'FOOT_DOWN';
  };

  MechanismSimulator.prototype.onFootRelease = function () {
    if (!this.input.footDown) return 'IGNORED';
    var r = this.runner;
    var hold = Math.max(0.01, this.time - this.input.footDownTime);
    this.input.footDown = false;
    this.input.footHoldDuration = hold;
    this.input.lastFootHoldDuration = hold;

    if (r.phase === 'RUNNING_CHARGE') {
      this._executeTakeoff(hold);
      return 'TAKEOFF';
    }
    return 'RELEASED_AIR';
  };

  MechanismSimulator.prototype.onHandPress = function (normX, normY) {
    var r = this.runner;
    if (typeof normX === 'number') this.input.pointerNormX = normX;
    if (typeof normY === 'number') this.input.pointerNormY = normY;

    if (r.phase === 'FAIL_SKID_STOP' || r.phase === 'FAIL_PERCH_STOP') {
      this.recoverFromComicalFail();
      return 'RECOVERED';
    }
    if (r.phase === 'CELEBRATE_100') {
      this.reset();
      return 'RESTARTED';
    }

    this.input.handDown = true;
    this.input.handDownTime = this.time;
    this.input.handHoldDuration = 0;

    if (r.phase === 'AIR_APPROACH' || r.phase === 'VAULT_FLIGHT' || r.phase === 'MAT_BOUNCE_FLIGHT') {
      return this._evaluateHandPlant();
    }
    return 'HAND_BUFFER';
  };

  MechanismSimulator.prototype.onHandRelease = function () {
    if (!this.input.handDown) return 'IGNORED';
    var r = this.runner;
    var hold = Math.max(0.01, this.time - this.input.handDownTime);
    this.input.handDown = false;
    this.input.handHoldDuration = hold;
    this.input.lastHandHoldDuration = hold;

    if (r.phase === 'HAND_PLANTED') {
      this._executeHandPushoff(hold);
      return 'VAULT_PUSHOFF';
    }
    return 'HAND_UP';
  };

  MechanismSimulator.prototype.onSteerDrag = function (deltaNormX) {
    if (typeof deltaNormX !== 'number' || isNaN(deltaNormX)) return;
    var next = this.input.steerTargetL + deltaNormX * 2.5;
    this.input.steerTargetL = Math.max(-1.45, Math.min(1.45, next));
  };

  MechanismSimulator.prototype.setSteerTarget = function (targetL) {
    if (typeof targetL !== 'number' || isNaN(targetL)) return;
    this.input.steerTargetL = Math.max(-1.45, Math.min(1.45, targetL));
  };

  MechanismSimulator.prototype.recoverFromComicalFail = function () {
    var horse = this.getActiveHorse();
    var r = this.runner;
    var stg = getStageForHorse(this.currentHorseIndex);
    var retryBackoff = stg.id >= 2 ? 6.0 : 4.6;

    if (horse) {
      horse.state = 'IDLE_BENT';
      horse.backCompression = 0;
      horse.duckAmount = 0;
      horse.leanOffsetS = 0;
      horse.effectiveBackHeight = horse.baseBackHeight;
      horse.mat.state = 'MAT_IDLE';
      horse.mat.compression = 0;
      r.s = Math.max(0, horse.s - retryBackoff);
      r.l = horse.l * 0.5;
      this.input.steerTargetL = horse.l;
    }

    r.y = 0;
    r.vs = 0;
    r.vy = 0;
    r.vl = 0;
    r.pitch = 0;
    r.pitchRate = 0;
    r.roll = 0;
    r.legSpread = 0;
    r.crouchDepth = 0;
    r.armReach = 0;
    r.carryMomentum = 0;
    r.plantedHorseIndex = -1;
    r.vaultStyle = 'NONE';
    r.phase = 'READY_IDLE';
    this.input.footDown = false;
    this.input.handDown = false;

    this._emit('RECOVER_READY', { horseIndex: this.currentHorseIndex, s: r.s });
  };

  MechanismSimulator.prototype._executeTakeoff = function (holdDuration) {
    var r = this.runner;
    var horse = this.getActiveHorse();
    var distToHorse = horse ? (horse.s - r.s) : 4.5;
    this.input.lastTakeoffDistance = distToHorse;

    var charge = 1.0 - Math.exp(-holdDuration / 0.32);
    var chainBonus = Math.min(0.24, this.windAuraCharge * 0.24);
    r.lastTakeoffCharge = charge;

    var takeoffVs = Math.max(2.3, r.vs * (0.94 + 0.18 * charge) + chainBonus * 1.8);
    var takeoffVy = 3.55 + 3.55 * charge + Math.min(1.30, r.vs * 0.13) + chainBonus * 0.75;

    // 極短タップ（T_foot < 0.08s かつ連鎖なし）では助走・踏み切り不足の小跳ねになる
    if (holdDuration < 0.08 && this.chainCount === 0) {
      takeoffVs = Math.min(takeoffVs, 2.35);
      takeoffVy = 2.05 + holdDuration * 9.0;
    }

    r.vs = takeoffVs;
    r.vy = takeoffVy;
    r.y = 0.03;
    r.crouchDepth = 0;
    r.armReach = 0.35;
    r.pitch = 0.14;
    r.pitchRate = 0.45;
    r.phase = 'AIR_APPROACH';

    // 蓄積③：踏み切り足跡＆花びらマークをトラックに蓄積
    this.footstepMarks.push({
      s: r.s,
      l: r.l,
      power: charge,
      hueIndex: this.currentHorseIndex % 6,
      chainLevel: this.chainCount,
      time: this.time
    });
    if (this.footstepMarks.length > 240) {
      this.footstepMarks.shift();
    }

    this._emit('TAKEOFF', {
      holdDuration: holdDuration,
      charge: charge,
      vs: takeoffVs,
      vy: takeoffVy,
      takeoffDistance: distToHorse
    });
  };

  MechanismSimulator.prototype._evaluateHandPlant = function () {
    var r = this.runner;
    var horse = this.getActiveHorse();
    if (!horse) return 'NO_HORSE';

    var ds = r.s - horse.s;
    var dl = Math.abs(r.l - horse.l);
    var dy = r.y - horse.effectiveBackHeight;
    this.input.lastHandContactOffsetS = ds;

    // 大きく緩めた手つき判定領域
    var inLongitudinalReach = (ds >= -1.28 && ds <= 0.85);
    var inVerticalReach = (dy >= -0.42 && dy <= 1.40);
    var inLateralReach = (dl <= 1.08);

    if (inLongitudinalReach && inVerticalReach && inLateralReach) {
      // 前の馬を跳び越えた空中から直接次の馬に手をついた場合、前の馬のクリアが未確定なら先に確定
      if (r.plantedHorseIndex >= 0 && r.plantedHorseIndex !== horse.index) {
        r.plantedHorseIndex = -1;
      }

      r.phase = 'HAND_PLANTED';
      r.plantedHorseIndex = horse.index;
      r.contactOffsetS = ds;
      r.armReach = 1.0;

      var impactSpeed = Math.max(0.8, -r.vy * 0.50 + r.vs * 0.36);
      r.contactForce = Math.min(1.0, impactSpeed / 4.8);
      r.storedSpringEnergy = 0.55 + 0.45 * r.contactForce;
      r.vy = 0;

      // 【状態伝播 A→B】：手つき位置ズレを馬が背中を寄せてアシスト／芯ならバネ圧縮
      if (Math.abs(ds) > 0.54 || dy < 0.0) {
        horse.state = 'ASSIST_LEAN';
        horse.leanOffsetS = Math.max(-0.36, Math.min(0.30, ds * 0.45));
        horse.duckAmount = 0.18;
        horse.backCompression = 0.24 + 0.20 * r.contactForce;
      } else {
        horse.state = 'BRACED_SPRING';
        horse.leanOffsetS = 0;
        horse.duckAmount = 0.08;
        horse.backCompression = 0.32 + 0.26 * r.contactForce;
      }
      horse.effectiveBackHeight = horse.baseBackHeight - horse.backCompression * 0.22;

      r.y = Math.max(r.y, horse.effectiveBackHeight + 0.14);
      r.l = r.l * 0.4 + horse.l * 0.6;

      this._emit('HAND_PLANT', {
        horseIndex: horse.index,
        ds: ds,
        dy: dy,
        horseState: horse.state,
        springEnergy: r.storedSpringEnergy
      });
      return 'HAND_PLANTED_OK';
    }

    r.armReach = 0.75;
    this._emit('HAND_WHIFF', { ds: ds, dy: dy, dl: dl });
    return 'HAND_WHIFF';
  };

  MechanismSimulator.prototype._executeHandPushoff = function (holdDuration) {
    var r = this.runner;
    var horse = this.getActiveHorse();
    if (!horse) return;

    if (holdDuration > 0.58) {
      this._triggerFailOverloadPerch('BELLY_SEESAW', horse);
      return;
    }

    // 払い出し後の着地が馬の 1.6m〜2.6m 先に小気味よく収まる弾道設計（次の馬の手前でしっかり着地・助走できる）
    var sweetFactor = 1.0 - Math.min(1.0, Math.abs(holdDuration - 0.16) / 0.32);
    var spring = r.storedSpringEnergy * (0.82 + 0.32 * sweetFactor);

    var pushVs = Math.min(6.4, Math.max(4.0, r.vs * 0.76 + 1.55 * spring));
    var pushVy = 1.95 + 1.55 * spring + (holdDuration > 0.18 ? 0.55 : 0.0);

    r.vs = pushVs;
    r.vy = pushVy;
    r.legSpread = 1.0;
    r.armReach = 0.2;
    r.phase = 'VAULT_FLIGHT';

    if (holdDuration >= 0.18 && r.lastTakeoffCharge >= 0.60) {
      r.vaultStyle = 'HIGH_ACRO_SPIN';
      r.pitchRate = 6.8;
    } else if (Math.abs(r.contactOffsetS) <= 0.54) {
      r.vaultStyle = 'STRADDLE_CLEAN';
      r.pitch = -0.18;
      r.pitchRate = -0.5;
    } else {
      r.vaultStyle = 'GRAZE_SCRAMBLE';
      r.pitch = 0.22;
      r.pitchRate = 0.8;
    }

    horse.backCompression = -0.14;

    this._emit('HAND_PUSHOFF', {
      horseIndex: horse.index,
      holdDuration: holdDuration,
      vaultStyle: r.vaultStyle,
      vs: pushVs,
      vy: pushVy
    });
  };

  MechanismSimulator.prototype._completeHorseClear = function (horse, isRescue, rescueKind) {
    var r = this.runner;
    if (horse.state === 'PARADE_CHEER') return; // 二重計上防止

    horse.state = 'PARADE_CHEER';
    horse.paradeSlot = this.clearedParade.length;
    horse.paradeProgress = 0.0;
    this.clearedParade.push(horse.index);

    if (!isRescue) {
      this.chainCount += 1;
      if (this.chainCount > this.maxChainReached) {
        this.maxChainReached = this.chainCount;
      }
      this.windAuraCharge = Math.min(1.0, this.chainCount / 12.0);
      r.carryMomentum = Math.min(3.4, r.vs * 0.48 + this.chainCount * 0.10);
      this.lastArrivalState = ARRIVAL_STATES.ACRO_CHAIN_CLEAR;
    } else {
      this.chainCount = Math.floor(this.chainCount * 0.5);
      this.windAuraCharge = Math.min(1.0, this.chainCount / 12.0);
      r.carryMomentum = 1.40;
      this.lastArrivalState = ARRIVAL_STATES.RESCUE_BOUNCE_CLEAR;
    }

    this.lastTransitionDetail = {
      arrivalState: this.lastArrivalState,
      horseIndex: horse.index,
      clearedTotal: this.clearedParade.length,
      chainCount: this.chainCount,
      vaultStyle: r.vaultStyle,
      rescueKind: rescueKind || 'NONE'
    };

    this._emit('HORSE_CLEARED', this.lastTransitionDetail);

    this.currentHorseIndex += 1;
    if (this.currentHorseIndex >= TOTAL_HORSES) {
      r.phase = 'CELEBRATE_100';
      r.vs = 0;
      r.vy = 0;
      r.y = 0;
      this.lastArrivalState = ARRIVAL_STATES.ALL_100_COMPLETE;
      this._emit('ALL_100_CLEARED', {
        totalCleared: this.clearedParade.length,
        maxChain: this.maxChainReached
      });
    } else {
      this.stageId = getStageForHorse(this.currentHorseIndex).id;
      // 次の馬へ向けた緩やかなレーン誘導（ドラッグ操作で自由に上書き可能）
      this.input.steerTargetL = this.horses[this.currentHorseIndex].l * 0.65;
    }
  };

  MechanismSimulator.prototype._triggerFailShortSkid = function (horse) {
    var r = this.runner;
    r.phase = 'FAIL_SKID_STOP';
    r.vaultStyle = 'SHORT_BELLYFLOP';
    r.y = 0;
    r.vs = 0;
    r.vy = 0;
    r.pitch = Math.PI * 0.42;
    r.pitchRate = 0;
    r.comicalTimer = 0;

    this.chainCount = 0;
    this.windAuraCharge = 0;
    r.carryMomentum = 0;

    if (horse) {
      horse.state = 'IDLE_BENT';
    }

    this.lastArrivalState = ARRIVAL_STATES.FAIL_SHORT_SKID;
    this.lastTransitionDetail = {
      arrivalState: ARRIVAL_STATES.FAIL_SHORT_SKID,
      horseIndex: this.currentHorseIndex,
      clearedTotal: this.clearedParade.length,
      chainCount: 0,
      reason: 'INSUFFICIENT_RUN_OR_EARLY_RELEASE'
    };
    this._emit('COMICAL_FAIL', this.lastTransitionDetail);
  };

  MechanismSimulator.prototype._triggerFailOverloadPerch = function (failStyle, horse) {
    var r = this.runner;
    r.phase = 'FAIL_PERCH_STOP';
    r.vaultStyle = failStyle || 'BELLY_SEESAW';
    r.vs = 0;
    r.vy = 0;
    r.pitchRate = 0;
    r.comicalTimer = 0;

    if (horse) {
      if (failStyle === 'BELLY_SEESAW') {
        r.s = horse.s;
        r.l = horse.l;
        r.y = horse.baseBackHeight + 0.16;
        horse.state = 'BRACED_SPRING';
        horse.backCompression = 0.38;
      } else {
        r.s = horse.s - 0.22;
        r.y = 0.22;
        horse.state = 'TUMBLE_LAUGH';
        horse.mat.state = 'MAT_STUFFED';
        horse.mat.compression = 0.65;
      }
    }

    this.chainCount = 0;
    this.windAuraCharge = 0;
    r.carryMomentum = 0;

    this.lastArrivalState = ARRIVAL_STATES.FAIL_OVERLOAD_PERCH;
    this.lastTransitionDetail = {
      arrivalState: ARRIVAL_STATES.FAIL_OVERLOAD_PERCH,
      horseIndex: this.currentHorseIndex,
      clearedTotal: this.clearedParade.length,
      chainCount: 0,
      failStyle: r.vaultStyle
    };
    this._emit('COMICAL_FAIL', this.lastTransitionDetail);
  };

  MechanismSimulator.prototype.step = function (dt) {
    var clampedDt = Math.min(0.05, Math.max(0.0005, dt));
    this.time += clampedDt;

    var r = this.runner;
    var horse = this.getActiveHorse();

    for (var i = 0; i < this.horses.length; i++) {
      var h = this.horses[i];
      if (h.state === 'PARADE_CHEER' && h.paradeProgress < 1.0) {
        h.paradeProgress = Math.min(1.0, h.paradeProgress + clampedDt * 1.35);
      }
      if (h.mat.state === 'MAT_OSCILLATING' || h.mat.state === 'MAT_COMPRESSED_REBOUND') {
        h.mat.oscillationPhase += clampedDt * 18.0;
        h.mat.compression *= Math.exp(-clampedDt * 5.2);
        if (Math.abs(h.mat.compression) < 0.02) {
          h.mat.compression = 0;
          h.mat.state = 'MAT_IDLE';
        }
      }
    }

    if (r.phase === 'CELEBRATE_100' || r.phase === 'FAIL_SKID_STOP' || r.phase === 'FAIL_PERCH_STOP') {
      r.comicalTimer += clampedDt;
      return;
    }

    var lateralDiff = this.input.steerTargetL - r.l;
    r.vl = lateralDiff * 6.8;
    r.l += r.vl * clampedDt;

    // 1. 地上助走フェーズ
    if (r.phase === 'RUNNING_CHARGE') {
      if (this.input.footDown) {
        this.input.footHoldDuration = this.time - this.input.footDownTime;
      }
      var hold = this.input.footHoldDuration;
      var maxSpeed = 8.5 + Math.min(1.6, this.windAuraCharge * 1.6);
      var accel = 8.2 * (1.0 - r.vs / maxSpeed) + 1.6;
      r.vs = Math.min(maxSpeed, r.vs + accel * clampedDt);
      r.s += r.vs * clampedDt;
      r.strideCycle += r.vs * clampedDt * 2.9;
      r.crouchDepth = 1.0 - Math.exp(-hold / 0.32);
      r.lastTakeoffCharge = r.crouchDepth;

      // 馬の直前まで近づくと馬が頭を低くして構えてくれるが、一度も足を離さず馬の胴体を突き抜けるまで走った場合は激突転倒
      if (horse && r.s >= horse.s - 0.55) {
        horse.state = 'DUCK_EVADE';
        horse.duckAmount = 0.22;
      }
      if (horse && r.s >= horse.s + 0.24) {
        this._triggerFailOverloadPerch('MAT_HEADSTAND', horse);
        return;
      }
    }

    // 2. 空中アプローチフェーズ（放物線）
    else if (r.phase === 'AIR_APPROACH') {
      r.s += r.vs * clampedDt;
      r.y += r.vy * clampedDt;
      r.vy -= GRAVITY * clampedDt;
      r.pitch = Math.max(-0.45, Math.min(0.65, -r.vy * 0.08));

      if (this.input.handDown && horse) {
        var dsHold = r.s - horse.s;
        if (dsHold >= -0.82 && dsHold <= 0.52 && r.y >= horse.effectiveBackHeight - 0.28) {
          this.input.handDownTime = this.time;
          this._evaluateHandPlant();
          return;
        }
      }

      if (horse) {
        var ds = r.s - horse.s;
        var dl = Math.abs(r.l - horse.l);

        // 【状態伝播 A→B】：手をつかずに近づいた跳び手を察知し、馬が頭と腰をグッと下げてよける！
        if (Math.abs(ds) < 1.12 && dl <= 1.12 && r.y > 0.32) {
          horse.state = 'DUCK_EVADE';
          horse.duckAmount = 0.32;
          horse.effectiveBackHeight = horse.baseBackHeight - 0.28;
        }

        // 手をつかないまま高い放物線で馬の背を越えた場合（馬よけ救済クリア）
        if (ds > 0.78 && r.y > 0.12 && dl <= 1.15) {
          r.vaultStyle = 'GRAZE_SCRAMBLE';
          r.phase = 'MAT_BOUNCE_FLIGHT';
          this._completeHorseClear(horse, true, 'HORSE_DUCK_DODGE');
          return;
        }
      }

      if (r.y <= 0) {
        r.y = 0;
        if (horse) {
          var landDs = r.s - (horse.s + horse.mat.offsetS);
          var landDist2D = Math.sqrt(landDs * landDs + Math.pow(r.l - horse.l, 2));

          // 馬と救済マットの手前に届かず落下 → 手前ずっこけ停止（目標不成立）
          if (r.s < horse.s - horse.mat.radius) {
            this._triggerFailShortSkid(horse);
            return;
          }

          // 【状態伝播 A→B→C】：体操マット範囲内に落下 → マットが受け止めてボヨンと弾み救済クリア！
          if (landDist2D <= horse.mat.radius && r.vs >= 2.65) {
            horse.state = 'DUCK_EVADE';
            horse.duckAmount = 0.34;
            horse.mat.state = 'MAT_COMPRESSED_REBOUND';
            horse.mat.compression = 0.58;
            horse.mat.reboundCount += 1;

            r.y = 0.14;
            r.vy = 3.35;
            r.vs = Math.min(5.4, Math.max(3.8, r.vs * 0.85));
            r.vaultStyle = 'MAT_BOING';
            r.phase = 'MAT_BOUNCE_FLIGHT';
            this._completeHorseClear(horse, true, 'GYM_MAT_REBOUND');
            this._emit('MAT_BOUNCE_RESCUE', { horseIndex: horse.index });
            return;
          }

          this._triggerFailOverloadPerch('MAT_HEADSTAND', horse);
          return;
        }
      }
    }

    // 3. 背中に手をついて支点形成中（HAND_PLANTED）
    else if (r.phase === 'HAND_PLANTED') {
      this.input.handHoldDuration = this.time - this.input.handDownTime;
      var hHold = this.input.handHoldDuration;

      var angularSpeed = 3.2;
      r.s += Math.max(1.5, r.vs * 0.35) * clampedDt;
      r.pitch = Math.min(0.85, 0.15 + hHold * angularSpeed * 0.45);
      r.legSpread = Math.min(1.0, hHold * 5.2);

      if (horse) {
        horse.backCompression = Math.min(0.48, 0.25 + hHold * 0.55);
        r.y = horse.effectiveBackHeight + 0.16 + Math.sin(Math.min(Math.PI, hHold * 4.5)) * 0.16;
      }

      if (hHold > 0.58) {
        this._triggerFailOverloadPerch('BELLY_SEESAW', horse);
        return;
      }
    }

    // 4. 手で払い出した後の跳び越し飛行フェーズ（VAULT_FLIGHT）
    else if (r.phase === 'VAULT_FLIGHT') {
      r.s += r.vs * clampedDt;
      r.y += r.vy * clampedDt;
      r.vy -= GRAVITY * clampedDt;

      if (r.vaultStyle === 'HIGH_ACRO_SPIN') {
        r.pitch += r.pitchRate * clampedDt;
      } else {
        r.pitch *= Math.exp(-clampedDt * 4.2);
      }
      r.legSpread = Math.max(0, r.legSpread - clampedDt * 1.6);

      if (horse && r.plantedHorseIndex === horse.index && r.s > horse.s + 0.48) {
        r.plantedHorseIndex = -1;
        this._completeHorseClear(horse, false, 'NONE');
        if (r.phase === 'CELEBRATE_100') return;
        horse = this.getActiveHorse();
      }

      // もし大跳躍で着地前に次の馬の上空へ届いた場合、馬よけ／手つきが連続成立する安全設計
      if (horse && r.plantedHorseIndex !== horse.index && Math.abs(r.s - horse.s) < 0.75) {
        if (this.input.handDown) {
          this.input.handDownTime = this.time;
          this._evaluateHandPlant();
          return;
        }
        horse.state = 'DUCK_EVADE';
        horse.duckAmount = 0.30;
      }

      if (r.y <= 0) {
        r.y = 0;
        r.vy = 0;
        r.pitch = 0;
        r.pitchRate = 0;
        r.legSpread = 0;
        r.vaultStyle = 'NONE';

        if (r.plantedHorseIndex >= 0 && horse && r.plantedHorseIndex === horse.index) {
          r.plantedHorseIndex = -1;
          this._completeHorseClear(horse, false, 'NONE');
          if (r.phase === 'CELEBRATE_100') return;
        }

        if (this.input.footDown) {
          r.phase = 'RUNNING_CHARGE';
          this.input.footDownTime = this.time;
          r.vs = Math.min(6.4, Math.max(3.0, 2.8 + r.carryMomentum * 0.75));
          this._emit('CHAIN_LAND_DASH', { vs: r.vs, chainCount: this.chainCount });
        } else {
          r.phase = 'READY_IDLE';
          r.vs = r.carryMomentum;
          this._emit('LAND_READY', { carryMomentum: r.carryMomentum });
        }
      }
    }

    // 5. マット反発／馬よけ救済後の飛行フェーズ（MAT_BOUNCE_FLIGHT）
    else if (r.phase === 'MAT_BOUNCE_FLIGHT') {
      r.s += r.vs * clampedDt;
      r.y += r.vy * clampedDt;
      r.vy -= GRAVITY * clampedDt;
      r.roll = Math.sin(this.time * 16.0) * 0.22;

      if (r.y <= 0) {
        r.y = 0;
        r.vy = 0;
        r.pitch = 0;
        r.roll = 0;
        r.legSpread = 0;
        r.vaultStyle = 'NONE';

        if (this.input.footDown) {
          r.phase = 'RUNNING_CHARGE';
          this.input.footDownTime = this.time;
          r.vs = Math.max(2.6, r.vs * 0.72);
        } else {
          r.phase = 'READY_IDLE';
          r.vs = r.carryMomentum;
        }
      }
    }
  };

  MechanismSimulator.trackToWorld = function (s, l, y) {
    var theta = s / TRACK_RADIUS;
    var radius = TRACK_RADIUS + (l || 0);
    return {
      x: Math.cos(theta) * radius,
      y: y || 0,
      z: Math.sin(theta) * radius,
      theta: theta,
      heading: -theta
    };
  };

  MechanismSimulator.getParadeWorldSlot = function (slotIndex) {
    var group = Math.floor(slotIndex / 10);
    var within = slotIndex % 10;
    var row = Math.floor(within / 5);
    var col = within % 5;

    var baseAngle = (group / 10) * Math.PI * 2 + 0.18;
    var angleOffset = (col - 2) * 0.052;
    var r = 27.5 - row * 2.2;

    return {
      x: Math.cos(baseAngle + angleOffset) * r,
      y: 0,
      z: Math.sin(baseAngle + angleOffset) * r,
      facingAngle: -(baseAngle + angleOffset) + Math.PI * 0.5,
      matGroup: group
    };
  };

  function verifyInteractiveBranches() {
    var results = [];

    // ケース1：最小入力（足ボタン極短タップ T_foot = 0.04s で早すぎ離し、手ボタン無操作）
    var sim1 = new MechanismSimulator();
    sim1.onFootPress(0.5, 0.8);
    sim1.step(0.04);
    sim1.onFootRelease();
    for (var i = 0; i < 60 && sim1.lastArrivalState === null; i++) {
      sim1.step(0.02);
    }
    results.push({
      caseId: 'CASE_1_MIN_SHORT_TAP',
      concreteInput: { footHoldDurationSec: 0.04, handPress: false, steerTargetL: 0.0 },
      firingCondition: 'footHoldDuration < 0.08 && landingS < (horse.s - horse.mat.radius)',
      arrivalStateId: sim1.lastArrivalState,
      structuralChanges: {
        runnerPhase: sim1.runner.phase,
        clearedParadeCount: sim1.clearedParade.length,
        chainCount: sim1.chainCount,
        availableActions: sim1.getAvailableActions()
      }
    });

    // ケース2：範囲中央の最適入力（足ボタン T_foot = 0.58s 押下 → 馬背上で手ボタン T_hand = 0.16s 押下・解放）
    var sim2 = new MechanismSimulator();
    sim2.onFootPress(0.5, 0.8);
    for (var j = 0; j < 29; j++) sim2.step(0.02);
    sim2.onFootRelease();
    var planted = false;
    for (var k = 0; k < 80 && sim2.lastArrivalState === null; k++) {
      sim2.step(0.015);
      var h2 = sim2.getActiveHorse();
      if (!planted && h2 && Math.abs(sim2.runner.s - h2.s) <= 0.40 && sim2.runner.y >= h2.effectiveBackHeight - 0.15) {
        sim2.onHandPress(0.8, 0.8);
        planted = true;
        for (var m = 0; m < 10; m++) sim2.step(0.016);
        sim2.onHandRelease();
      }
    }
    results.push({
      caseId: 'CASE_2_MID_OPTIMAL_VAULT',
      concreteInput: { footHoldDurationSec: 0.58, handHoldDurationSec: 0.16, steerTargetL: 0.0 },
      firingCondition: 'abs(runner.s - horse.s) <= 1.28 && handHoldDuration <= 0.58 && runner.s > horse.s + 0.48',
      arrivalStateId: sim2.lastArrivalState,
      structuralChanges: {
        runnerPhase: sim2.runner.phase,
        clearedParadeCount: sim2.clearedParade.length,
        chainCount: sim2.chainCount,
        horse0State: sim2.horses[0].state,
        availableActions: sim2.getAvailableActions()
      }
    });

    // ケース3：最大値／過負荷入力（手ボタンを T_hand = 0.68s 押しっぱなしで過保持）
    var sim3 = new MechanismSimulator();
    sim3.onFootPress(0.5, 0.8);
    for (var n = 0; n < 28; n++) sim3.step(0.02);
    sim3.onFootRelease();
    var planted3 = false;
    for (var p = 0; p < 90 && sim3.lastArrivalState === null; p++) {
      sim3.step(0.016);
      var h3 = sim3.getActiveHorse();
      if (!planted3 && h3 && Math.abs(sim3.runner.s - h3.s) <= 0.45 && sim3.runner.y >= h3.effectiveBackHeight - 0.15) {
        sim3.onHandPress(0.8, 0.8);
        planted3 = true;
      }
    }
    results.push({
      caseId: 'CASE_3_MAX_OVERHOLD_PERCH',
      concreteInput: { footHoldDurationSec: 0.56, handHoldDurationSec: 0.68, steerTargetL: 0.0 },
      firingCondition: 'runner.phase === "HAND_PLANTED" && handHoldDuration > 0.58',
      arrivalStateId: sim3.lastArrivalState,
      structuralChanges: {
        runnerPhase: sim3.runner.phase,
        vaultStyle: sim3.runner.vaultStyle,
        clearedParadeCount: sim3.clearedParade.length,
        chainCount: sim3.chainCount,
        availableActions: sim3.getAvailableActions()
      }
    });

    // ケース4：手つき無操作・浅め助走（T_foot = 0.44s）による馬よけ＋体操マット反発救済
    var sim4 = new MechanismSimulator();
    sim4.onFootPress(0.5, 0.8);
    for (var q = 0; q < 22; q++) sim4.step(0.02);
    sim4.onFootRelease();
    for (var u = 0; u < 80 && sim4.lastArrivalState === null; u++) {
      sim4.step(0.016);
    }
    results.push({
      caseId: 'CASE_4_SLIGHT_OFFSET_MAT_RESCUE',
      concreteInput: { footHoldDurationSec: 0.44, handPress: false, steerTargetL: 0.0 },
      firingCondition: 'landDist2D <= horse.mat.radius && runner.vs >= 2.65 (Runner -> Horse:DUCK_EVADE -> Mat:COMPRESSED_REBOUND)',
      arrivalStateId: sim4.lastArrivalState,
      structuralChanges: {
        runnerPhase: sim4.runner.phase,
        clearedParadeCount: sim4.clearedParade.length,
        chainCount: sim4.chainCount,
        horse0State: sim4.horses[0].state,
        mat0ReboundCount: sim4.horses[0].mat.reboundCount,
        availableActions: sim4.getAvailableActions()
      }
    });

    var distinctStates = {};
    for (var rIdx = 0; rIdx < results.length; rIdx++) {
      if (results[rIdx].arrivalStateId) {
        distinctStates[results[rIdx].arrivalStateId] = true;
      }
    }
    var distinctCount = Object.keys(distinctStates).length;
    var passed = (
      distinctCount >= 3 &&
      results[0].arrivalStateId === ARRIVAL_STATES.FAIL_SHORT_SKID &&
      results[1].arrivalStateId === ARRIVAL_STATES.ACRO_CHAIN_CLEAR &&
      results[2].arrivalStateId === ARRIVAL_STATES.FAIL_OVERLOAD_PERCH &&
      results[3].arrivalStateId === ARRIVAL_STATES.RESCUE_BOUNCE_CLEAR
    );

    return {
      passed: passed,
      distinctArrivalStateCount: distinctCount,
      cases: results
    };
  }

  return {
    TOTAL_HORSES: TOTAL_HORSES,
    TRACK_RADIUS: TRACK_RADIUS,
    GRAVITY: GRAVITY,
    ARRIVAL_STATES: ARRIVAL_STATES,
    STAGES: STAGES,
    getStageForHorse: getStageForHorse,
    generateHorses: generateHorses,
    MechanismSimulator: MechanismSimulator,
    verifyInteractiveBranches: verifyInteractiveBranches
  };
});
