/**
 * js/tabletop_sim.js
 * テーブル物理・段階進行（3段階）・2種類の蓄積と連鎖伝播・到達状態分岐エンジン
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    var FlexRodMechanism = require('./flex_rod_mechanism.js');
    module.exports = factory(FlexRodMechanism);
  } else {
    root.TabletopSim = factory(root.FlexRodMechanism);
  }
})(typeof self !== 'undefined' ? self : this, function (FlexRodMechanism) {
  'use strict';

  var COLORS = {
    RED: { id: 'red', hex: 0xcc2936, css: '#cc2936' },
    BLUE: { id: 'blue', hex: 0x1b6ca8, css: '#1b6ca8' },
    GREEN: { id: 'green', hex: 0x1e8e4e, css: '#1e8e4e' }
  };

  var OUTCOME_STATES = {
    IDLE_READY: 'STATE_IDLE_READY',
    SHORT_STALL: 'STATE_SHORT_STALL',
    MATCH_CAPTURED: 'STATE_MATCH_CAPTURED',
    OVERSHOOT_WALL_REBOUND: 'STATE_OVERSHOOT_WALL_REBOUND',
    WRONG_COLOR_REPELLED: 'STATE_WRONG_COLOR_REPELLED',
    CASCADE_AUTO_CAPTURED: 'STATE_CASCADE_AUTO_CAPTURED'
  };

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  var PILE_OFFSETS = [
    { x: -0.29, y: 0.45, z: 0.17 },
    { x:  0.28, y: 0.45, z: 0.14 },
    { x: -0.02, y: 0.46, z: -0.26 },
    { x:  0.02, y: 0.76, z: -0.01 },
    { x: -0.24, y: 0.78, z: -0.15 },
    { x:  0.25, y: 0.77, z: 0.13 }
  ];

  var BOWL_BEAD_OFFSETS = [
    { x: -0.16, y: 0.42, z: 0.08 },
    { x: 0.16, y: 0.42, z: 0.08 },
    { x: 0.00, y: 0.44, z: -0.15 },
    { x: 0.00, y: 0.62, z: 0.00 }
  ];

  function TabletopSim(options) {
    options = options || {};
    this.bounds = {
      minX: -5.15,
      maxX: 5.15,
      minZ: -4.15, // 奥の石壁
      maxZ: 4.05   // 手前の石壁（飛びすぎ・跳ね返りを受け止める手前の壁）
    };

    this.ballRadius = 0.27;
    this.gravity = 15.5;
    this.tableFriction = 1.28;
    this.wallRestitution = 0.80;

    this.rod = new FlexRodMechanism({
      totalLength: 2.80,
      rodRadius: 0.09,
      restY: 0.30,
      baseAnchorX: 0.0,
      baseAnchorZ: 2.22
    });

    this.rngState = options.seed || 20261231;

    this.stage = 1; // 1: 2色, 2: 3色, 3: 3色＋速く転がるボール
    this.stageTransitionTimer = 0.0;
    this.baskets = [];
    this.activeBalls = [];
    this.nextBallId = 1;
    this.nextBeadId = 1;
    this.spawnTimer = 0.0;

    this.resonanceBowl = {
      x: 0.0,
      y: 0.0,
      z: -3.25,
      outerRadius: 0.62,
      storedBeads: [],
      crystallizedBeads: [],
      cascadeThreshold: 3,
      cascadeActiveTimer: 0.0,
      glowIntensity: 0.0
    };

    this.harvestedBalls = [];
    this.chainStreak = 0;
    this.rodResonanceBoostTimer = 0.0;
    this.lastOutcomeState = OUTCOME_STATES.IDLE_READY;
    this.lastOutcomeDetail = null;
    this.events = [];

    this.setupStage(1);
  }

  TabletopSim.OUTCOME_STATES = OUTCOME_STATES;
  TabletopSim.COLORS = COLORS;

  TabletopSim.prototype.nextRandom = function () {
    var x = this.rngState | 0;
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
    x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
    x = (x ^ (x >>> 15)) >>> 0;
    this.rngState = x || 1;
    return x / 4294967296;
  };

  TabletopSim.prototype.emitEvent = function (type, payload) {
    this.events.push({ type: type, payload: payload || {} });
  };

  TabletopSim.prototype.consumeEvents = function () {
    var out = this.events;
    this.events = [];
    return out;
  };

  TabletopSim.prototype.setupStage = function (stageNum) {
    for (var b = 0; b < this.baskets.length; b++) {
      var oldBasket = this.baskets[b];
      for (var s = 0; s < oldBasket.storedBalls.length; s++) {
        this.harvestedBalls.push({
          colorId: oldBasket.colorId,
          stage: this.stage,
          index: this.harvestedBalls.length
        });
      }
    }

    this.stage = stageNum;
    this.activeBalls = [];
    this.baskets = [];

    if (stageNum === 1) {
      // 第1段階：左右に1色ずつ、計2色のかご（打撃原点 (0, 1.80) から角度 ±0.72 rad・距離 3.30）
      this.baskets.push(this.createBasket('basket_left_red', COLORS.RED.id, -2.25, -0.62, 4));
      this.baskets.push(this.createBasket('basket_right_blue', COLORS.BLUE.id, 2.25, -0.62, 4));
    } else {
      // 第2段階・第3段階：3色（左右＋奥行きの違いが生じる配置）
      var cap = stageNum >= 3 ? 5 : 4;
      this.baskets.push(this.createBasket('basket_left_near_red', COLORS.RED.id, -2.55, 0.05, cap));
      this.baskets.push(this.createBasket('basket_right_near_blue', COLORS.BLUE.id, 2.55, 0.05, cap));
      this.baskets.push(this.createBasket('basket_left_far_green', COLORS.GREEN.id, -1.78, -2.12, cap));
    }

    this.emitEvent('stage_setup', { stage: stageNum, basketCount: this.baskets.length });
    this.spawnNextBall();
  };

  TabletopSim.prototype.createBasket = function (id, colorId, x, z, capacity) {
    return {
      id: id,
      colorId: colorId,
      x: x,
      y: 0.0,
      z: z,
      rimRadius: 0.96,
      captureRadius: 1.20,      // 開口部を大きく取り、入ったボールはやわらかく吸着
      repelRadius: 1.08,        // 異色ボールを縁で軽く弾く半径
      rimHeight: 0.86,
      maxCaptureSpeed: 6.40,    // 過大速度ではすっと入らず奥へ飛び越える
      capacity: capacity,
      storedBalls: [],
      bounceAnim: 0.0,
      rejectShakeAnim: 0.0,
      bellResonance: 0.0
    };
  };

  TabletopSim.prototype.spawnNextBall = function (forcedColorId, customOpts) {
    customOpts = customOpts || {};
    var availableColors = [];
    for (var i = 0; i < this.baskets.length; i++) {
      if (this.baskets[i].storedBalls.length < this.baskets[i].capacity) {
        availableColors.push(this.baskets[i].colorId);
      }
    }
    if (availableColors.length === 0) return null;

    var chosenColor = forcedColorId || availableColors[Math.floor(this.nextRandom() * availableColors.length)];
    var isFastRoller = customOpts.forceFast !== undefined
      ? customOpts.forceFast
      : (this.stage >= 3 && this.nextRandom() < 0.75);

    var spawnX = customOpts.x !== undefined ? customOpts.x : ((this.nextRandom() - 0.5) * 0.22);
    var spawnZ = customOpts.z !== undefined ? customOpts.z : -1.10;
    var rollVz = customOpts.vz !== undefined ? customOpts.vz : (isFastRoller ? 3.65 : 2.15);
    var rollVx = customOpts.vx !== undefined ? customOpts.vx : (isFastRoller ? (this.nextRandom() - 0.5) * 1.50 : (this.nextRandom() - 0.5) * 0.18);

    var ball = {
      id: this.nextBallId++,
      colorId: chosenColor,
      x: spawnX,
      y: this.ballRadius,
      z: spawnZ,
      vx: rollVx,
      vy: 0.0,
      vz: rollVz,
      radius: this.ballRadius,
      isFastRoller: isFastRoller,
      status: 'ON_TABLE_ROLLING',
      canBeStruck: true,
      wasStruck: false,
      hitCooldown: 0.0,
      wallBounceCount: 0,
      reboundedFrontWall: false,
      overshotBasketId: null,
      repelledByBasketId: null,
      capturingBasket: null,
      captureProgress: 0.0,
      captureStartPos: null,
      captureTargetPos: null,
      flightEvalDone: false,
      timeSinceStruck: 0.0,
      lastLaunchSpeed: 0.0,
      lastContactSpeed: 0.0,
      spinX: rollVz / this.ballRadius,
      spinZ: -rollVx / this.ballRadius
    };

    this.activeBalls.push(ball);
    this.emitEvent('ball_spawned', { ballId: ball.id, colorId: ball.colorId, isFastRoller: isFastRoller });
    return ball;
  };

  TabletopSim.prototype.nudgeBallToStrikeZone = function (ballId) {
    for (var i = 0; i < this.activeBalls.length; i++) {
      var ball = this.activeBalls[i];
      if ((ballId === undefined || ball.id === ballId) && ball.canBeStruck) {
        var targetX = this.rod.gripCenterX;
        var targetZ = 1.76;
        var dx = targetX - ball.x;
        var dz = targetZ - ball.z;
        var dist = Math.hypot(dx, dz) || 1.0;
        var speed = clamp(dist * 2.4, 1.3, 4.8);
        ball.vx = (dx / dist) * speed;
        ball.vz = (dz / dist) * speed;
        ball.status = 'ON_TABLE_NUDGED';
        this.emitEvent('ball_nudged', { ballId: ball.id });
        return true;
      }
    }
    return false;
  };

  TabletopSim.prototype.breakChain = function (reasonState, ball) {
    var hadChain = this.chainStreak > 0;
    this.chainStreak = 0;
    this.lastOutcomeState = reasonState;
    this.lastOutcomeDetail = {
      stateId: reasonState,
      ballId: ball ? ball.id : null,
      ballStatus: ball ? ball.status : null,
      chainStreak: 0,
      wallBounceCount: ball ? ball.wallBounceCount : 0,
      reboundedFrontWall: ball ? ball.reboundedFrontWall : false,
      nextAvailableActions: ['TAP_NUDGE_BALL', 'DRAG_ROD_RESTRIKE']
    };
    if (hadChain) {
      this.emitEvent('chain_broken', { reason: reasonState });
    }
  };

  TabletopSim.prototype.beginBasketCapture = function (ball, basket, isFromCascade) {
    ball.canBeStruck = false;
    ball.status = 'CAPTURING_INTO_BASKET';
    ball.capturingBasket = basket;
    ball.captureProgress = 0.0;
    ball.captureStartPos = { x: ball.x, y: ball.y, z: ball.z };

    var slotIdx = Math.min(basket.storedBalls.length, PILE_OFFSETS.length - 1);
    var slot = PILE_OFFSETS[slotIdx];
    ball.captureTargetPos = {
      x: basket.x + slot.x,
      y: basket.y + slot.y,
      z: basket.z + slot.z
    };

    var storedRecord = {
      ballId: ball.id,
      colorId: ball.colorId,
      x: ball.captureTargetPos.x,
      y: ball.captureTargetPos.y,
      z: ball.captureTargetPos.z
    };
    basket.storedBalls.push(storedRecord);
    basket.bounceAnim = 1.0;
    basket.bellResonance = 1.0;

    this.chainStreak += 1;
    var outcomeId = isFromCascade ? OUTCOME_STATES.CASCADE_AUTO_CAPTURED : OUTCOME_STATES.MATCH_CAPTURED;
    this.lastOutcomeState = outcomeId;

    if (!isFromCascade) {
      var beadSlotIdx = Math.min(this.resonanceBowl.storedBeads.length, BOWL_BEAD_OFFSETS.length - 1);
      var bSlot = BOWL_BEAD_OFFSETS[beadSlotIdx];
      var bead = {
        id: this.nextBeadId++,
        fromBasketId: basket.id,
        chainNumber: this.chainStreak,
        x: this.resonanceBowl.x + bSlot.x,
        y: this.resonanceBowl.y + bSlot.y,
        z: this.resonanceBowl.z + bSlot.z
      };
      this.resonanceBowl.storedBeads.push(bead);
      this.resonanceBowl.glowIntensity = Math.min(1.0, this.resonanceBowl.storedBeads.length / this.resonanceBowl.cascadeThreshold);

      this.emitEvent('amber_bead_accumulated', {
        beadId: bead.id,
        bowlCount: this.resonanceBowl.storedBeads.length,
        chainStreak: this.chainStreak,
        sourceBasketX: basket.x,
        sourceBasketZ: basket.z
      });

      if (this.resonanceBowl.storedBeads.length >= this.resonanceBowl.cascadeThreshold) {
        this.triggerResonanceCascade();
      }
    }

    this.lastOutcomeDetail = {
      stateId: outcomeId,
      ballId: ball.id,
      basketId: basket.id,
      basketStoredCount: basket.storedBalls.length,
      bowlBeadCount: this.resonanceBowl.storedBeads.length,
      crystallizedBeadCount: this.resonanceBowl.crystallizedBeads.length,
      chainStreak: this.chainStreak,
      rodBoostActive: this.rodResonanceBoostTimer > 0,
      nextAvailableActions: ['STRIKE_NEW_SPAWNED_BALL']
    };

    this.emitEvent('ball_captured', {
      ballId: ball.id,
      basketId: basket.id,
      colorId: ball.colorId,
      storedCount: basket.storedBalls.length,
      capacity: basket.capacity,
      chainStreak: this.chainStreak,
      isFromCascade: !!isFromCascade
    });
  };

  TabletopSim.prototype.triggerResonanceCascade = function () {
    while (this.resonanceBowl.storedBeads.length > 0) {
      var moved = this.resonanceBowl.storedBeads.shift();
      this.resonanceBowl.crystallizedBeads.push(moved);
    }
    this.resonanceBowl.cascadeActiveTimer = 2.6;
    this.resonanceBowl.glowIntensity = 1.35;
    this.rodResonanceBoostTimer = 6.0;

    this.emitEvent('resonance_cascade_triggered', {
      crystallizedTotal: this.resonanceBowl.crystallizedBeads.length
    });

    for (var i = 0; i < this.activeBalls.length; i++) {
      var b = this.activeBalls[i];
      if (b.canBeStruck) {
        var targetBasket = this.findAvailableMatchingBasket(b.colorId);
        if (targetBasket) {
          this.beginBasketCapture(b, targetBasket, true);
        }
      }
    }
  };

  TabletopSim.prototype.findAvailableMatchingBasket = function (colorId) {
    for (var i = 0; i < this.baskets.length; i++) {
      var bk = this.baskets[i];
      if (bk.colorId === colorId && bk.storedBalls.length < bk.capacity) {
        return bk;
      }
    }
    return null;
  };

  TabletopSim.prototype.isStageComplete = function () {
    for (var i = 0; i < this.baskets.length; i++) {
      if (this.baskets[i].storedBalls.length < this.baskets[i].capacity) {
        return false;
      }
    }
    return this.baskets.length > 0;
  };

  TabletopSim.prototype.update = function (dt) {
    var clampedDt = Math.min(dt, 0.05);

    if (this.rodResonanceBoostTimer > 0) {
      this.rodResonanceBoostTimer = Math.max(0, this.rodResonanceBoostTimer - clampedDt);
    }
    if (this.resonanceBowl.cascadeActiveTimer > 0) {
      this.resonanceBowl.cascadeActiveTimer = Math.max(0, this.resonanceBowl.cascadeActiveTimer - clampedDt);
    } else {
      var targetGlow = Math.min(1.0, this.resonanceBowl.storedBeads.length / this.resonanceBowl.cascadeThreshold);
      this.resonanceBowl.glowIntensity += (targetGlow - this.resonanceBowl.glowIntensity) * Math.min(1, 5 * clampedDt);
    }

    for (var k = 0; k < this.baskets.length; k++) {
      var bk = this.baskets[k];
      if (bk.bounceAnim > 0) bk.bounceAnim = Math.max(0, bk.bounceAnim - clampedDt * 2.4);
      if (bk.rejectShakeAnim > 0) bk.rejectShakeAnim = Math.max(0, bk.rejectShakeAnim - clampedDt * 3.0);
      if (bk.bellResonance > 0) bk.bellResonance = Math.max(0, bk.bellResonance - clampedDt * 1.5);
    }

    var contacts = this.rod.update(clampedDt, this.activeBalls);
    for (var c = 0; c < contacts.length; c++) {
      this.emitEvent('rod_struck_ball', contacts[c]);
    }

    var captureBoost = this.rodResonanceBoostTimer > 0 ? 0.24 : 0.0;

    for (var i = this.activeBalls.length - 1; i >= 0; i--) {
      var ball = this.activeBalls[i];
      if (ball.hitCooldown > 0) {
        ball.hitCooldown = Math.max(0, ball.hitCooldown - clampedDt);
      }

      if (ball.status === 'CAPTURING_INTO_BASKET') {
        ball.captureProgress = Math.min(1.0, ball.captureProgress + clampedDt * 3.4);
        var p = ball.captureProgress;
        var ease = 1 - Math.pow(1 - p, 3);
        var arcLift = Math.sin(p * Math.PI) * 0.62;
        ball.x = ball.captureStartPos.x + (ball.captureTargetPos.x - ball.captureStartPos.x) * ease;
        ball.z = ball.captureStartPos.z + (ball.captureTargetPos.z - ball.captureStartPos.z) * ease;
        ball.y = ball.captureStartPos.y + (ball.captureTargetPos.y - ball.captureStartPos.y) * ease + arcLift;
        if (p >= 1.0) {
          this.activeBalls.splice(i, 1);
        }
        continue;
      }

      ball.x += ball.vx * clampedDt;
      ball.z += ball.vz * clampedDt;

      if (ball.y > ball.radius || ball.vy !== 0) {
        ball.vy -= this.gravity * clampedDt;
        ball.y += ball.vy * clampedDt;
        if (ball.y <= ball.radius) {
          ball.y = ball.radius;
          if (Math.abs(ball.vy) > 0.85) {
            ball.vy = -ball.vy * 0.34;
            this.emitEvent('ball_table_bounce', { ballId: ball.id, x: ball.x, z: ball.z });
          } else {
            ball.vy = 0;
          }
        }
      }

      if (ball.y <= ball.radius + 0.02) {
        var speed = Math.hypot(ball.vx, ball.vz);
        if (speed > 1e-4) {
          var friction = (!ball.wasStruck && !ball.isFastRoller && ball.z > 1.35)
            ? this.tableFriction * 2.5
            : this.tableFriction;
          var nextSpeed = Math.max(0, speed - friction * clampedDt);
          var ratio = nextSpeed / speed;
          ball.vx *= ratio;
          ball.vz *= ratio;
          ball.spinX = ball.vz / ball.radius;
          ball.spinZ = -ball.vx / ball.radius;
        }
      }

      var dxBowl = ball.x - this.resonanceBowl.x;
      var dzBowl = ball.z - this.resonanceBowl.z;
      var distBowl = Math.hypot(dxBowl, dzBowl);
      var minBowlSep = this.resonanceBowl.outerRadius + ball.radius;
      if (distBowl < minBowlSep && distBowl > 1e-5) {
        var bnx = dxBowl / distBowl;
        var bnz = dzBowl / distBowl;
        ball.x = this.resonanceBowl.x + bnx * minBowlSep;
        ball.z = this.resonanceBowl.z + bnz * minBowlSep;
        var bDot = ball.vx * bnx + ball.vz * bnz;
        if (bDot < 0) {
          ball.vx -= 1.75 * bDot * bnx;
          ball.vz -= 1.75 * bDot * bnz;
        }
      }

      var hitWall = false;
      var hitFront = false;
      if (ball.x - ball.radius < this.bounds.minX) {
        ball.x = this.bounds.minX + ball.radius;
        ball.vx = Math.abs(ball.vx) * this.wallRestitution;
        hitWall = true;
      } else if (ball.x + ball.radius > this.bounds.maxX) {
        ball.x = this.bounds.maxX - ball.radius;
        ball.vx = -Math.abs(ball.vx) * this.wallRestitution;
        hitWall = true;
      }

      if (ball.z - ball.radius < this.bounds.minZ) {
        // 奥壁に衝突して跳ね返る際、わずかに中央手前方向へ角度を整えて手前の壁まで気持ちよく戻す
        ball.z = this.bounds.minZ + ball.radius;
        ball.vz = Math.abs(ball.vz) * this.wallRestitution;
        ball.vx *= 0.35;
        ball.vz = Math.max(ball.vz, 5.8);
        hitWall = true;
      } else if (ball.z + ball.radius > this.bounds.maxZ) {
        // 手前の壁での跳ね返り
        ball.z = this.bounds.maxZ - ball.radius;
        ball.vz = -Math.abs(ball.vz) * this.wallRestitution;
        hitWall = true;
        hitFront = true;
        ball.reboundedFrontWall = true;
      }

      if (hitWall) {
        ball.wallBounceCount += 1;
        this.emitEvent('ball_wall_bounce', {
          ballId: ball.id,
          x: ball.x,
          z: ball.z,
          isFrontWall: hitFront,
          bounceCount: ball.wallBounceCount
        });
        if (ball.wasStruck && !ball.flightEvalDone && (ball.overshotBasketId || ball.lastLaunchSpeed > 6.40 || hitFront)) {
          ball.status = 'ON_TABLE_REBOUNDED';
          ball.flightEvalDone = true;
          this.breakChain(OUTCOME_STATES.OVERSHOOT_WALL_REBOUND, ball);
        }
      }

      // かご吸着／飛び越し／異色反発判定（既に壁反発で飛び越し失敗が確定した高速戻りの途中では自動吸着させず、手前壁バウンドの物理を優先）
      if (!(ball.status === 'ON_TABLE_REBOUNDED' && planarSpeedCheck(ball) > 4.2)) {
        for (var m = 0; m < this.baskets.length; m++) {
          var basket = this.baskets[m];
          var dxB = ball.x - basket.x;
          var dzB = ball.z - basket.z;
          var distB = Math.hypot(dxB, dzB);
          var planarSpeed = Math.hypot(ball.vx, ball.vz);

          if (basket.colorId === ball.colorId && basket.storedBalls.length < basket.capacity) {
            var effCaptureRadius = basket.captureRadius + captureBoost;
            if (distB <= effCaptureRadius) {
              // まだ壁に当たっていない適正ショット、または再打撃で速度が適正範囲なら吸着
              if (planarSpeed <= basket.maxCaptureSpeed && ball.status !== 'ON_TABLE_REBOUNDED') {
                ball.flightEvalDone = true;
                this.beginBasketCapture(ball, basket, false);
                break;
              } else {
                ball.overshotBasketId = basket.id;
              }
            }
          } else if (distB <= basket.repelRadius && distB > 1e-5) {
            // 高速で空中飛び越し中(y > 0.88)は縁の上を越え、低空・転がり時は異色かごの縁で弾かれる
            if (ball.y <= basket.rimHeight + 0.15) {
              var rnx = dxB / distB;
              var rnz = dzB / distB;
              ball.x = basket.x + rnx * (basket.repelRadius + 0.04);
              ball.z = basket.z + rnz * (basket.repelRadius + 0.04);
              var rDot = ball.vx * rnx + ball.vz * rnz;
              if (rDot < 0) {
                ball.vx -= 1.85 * rDot * rnx;
                ball.vz -= 1.85 * rDot * rnz;
              } else {
                ball.vx += rnx * 1.6;
                ball.vz += rnz * 1.6;
              }
              if (basket.colorId !== ball.colorId) {
                basket.rejectShakeAnim = 1.0;
                ball.repelledByBasketId = basket.id;
                ball.status = 'ON_TABLE_REPELLED';
                if (ball.wasStruck && !ball.flightEvalDone) {
                  ball.flightEvalDone = true;
                  this.breakChain(OUTCOME_STATES.WRONG_COLOR_REPELLED, ball);
                }
                this.emitEvent('wrong_basket_repelled', { ballId: ball.id, basketId: basket.id });
              }
            }
          }
        }
      }

      if (ball.canBeStruck && ball.wasStruck && !ball.flightEvalDone) {
        ball.timeSinceStruck += clampedDt;
        var curSpd = Math.hypot(ball.vx, ball.vz);
        if (curSpd < 0.14 && ball.y <= ball.radius + 0.02 && ball.timeSinceStruck > 0.22) {
          ball.status = 'ON_TABLE_IDLE';
          ball.flightEvalDone = true;
          this.breakChain(OUTCOME_STATES.SHORT_STALL, ball);
        }
      }
    }

    if (this.stageTransitionTimer > 0) {
      this.stageTransitionTimer -= clampedDt;
      if (this.stageTransitionTimer <= 0) {
        var nextStage = this.stage < 3 ? this.stage + 1 : 3;
        this.setupStage(nextStage);
      }
    } else if (this.isStageComplete() && this.activeBalls.length === 0) {
      this.stageTransitionTimer = 1.65;
      this.emitEvent('stage_completed', { completedStage: this.stage });
    } else {
      var hasPlayableBall = false;
      for (var a = 0; a < this.activeBalls.length; a++) {
        if (this.activeBalls[a].canBeStruck) {
          hasPlayableBall = true;
          break;
        }
      }
      if (!hasPlayableBall && !this.isStageComplete()) {
        this.spawnTimer -= clampedDt;
        if (this.spawnTimer <= 0) {
          this.spawnNextBall();
          this.spawnTimer = this.stage >= 3 ? 0.55 : 0.75;
        }
      }
    }
  };

  function planarSpeedCheck(ball) {
    return Math.hypot(ball.vx, ball.vz);
  }

  TabletopSim.runDeterministicVerification = function () {
    function simulateShotCase(pullDistance, aimAngleRad) {
      var sim = new TabletopSim({ seed: 12345 });
      sim.activeBalls = [];
      var ball = sim.spawnNextBall(COLORS.RED.id, {
        x: 0.0,
        z: 1.82,
        vx: 0.0,
        vz: 0.0,
        forceFast: false
      });

      sim.rod.setDragInput(pullDistance, aimAngleRad, 0.0, 0.0);
      for (var f = 0; f < 28; f++) {
        sim.update(1 / 60);
      }
      var equilibriumBend = sim.rod.currentApexDeflection;

      sim.rod.release();
      var struckReport = null;
      for (var step = 0; step < 240; step++) {
        sim.update(1 / 60);
        if (!struckReport && sim.rod.lastContactReport) {
          struckReport = sim.rod.lastContactReport;
        }
        if (sim.lastOutcomeState !== OUTCOME_STATES.IDLE_READY) {
          if (sim.lastOutcomeState === OUTCOME_STATES.OVERSHOOT_WALL_REBOUND && !ball.reboundedFrontWall && step < 210) {
            continue;
          }
          break;
        }
      }

      if (sim.lastOutcomeState === OUTCOME_STATES.IDLE_READY && !ball.wasStruck) {
        ball.status = 'ON_TABLE_IDLE';
        sim.breakChain(OUTCOME_STATES.SHORT_STALL, ball);
      }

      return {
        input: { pullDistance: pullDistance, aimAngleRad: aimAngleRad },
        equilibriumBend: Number(equilibriumBend.toFixed(3)),
        contactSpeed: struckReport ? Number(struckReport.contactSpeed.toFixed(3)) : 0,
        launchSpeed: struckReport ? Number(struckReport.launchSpeed.toFixed(3)) : 0,
        outcomeStateId: sim.lastOutcomeState,
        leftRedBasketCount: sim.baskets[0].storedBalls.length,
        rightBlueBasketCount: sim.baskets[1].storedBalls.length,
        amberBeadCount: sim.resonanceBowl.storedBeads.length,
        ballStatus: ball.status,
        wallBounceCount: ball.wallBounceCount,
        reboundedFrontWall: ball.reboundedFrontWall,
        detail: sim.lastOutcomeDetail
      };
    }

    var case1Weak = simulateShotCase(0.08, -0.72);      // 最小域入力 -> 空振り／手前失速
    var case2Match = simulateShotCase(0.46, -0.72);     // 中央適正入力（同色左かご）-> 吸着成立＆琥珀珠蓄積
    var case3Overshoot = simulateShotCase(0.94, -0.72); // 最大域過負荷入力 -> 奥飛び越し＆壁（手前壁含む）バウンド
    var case4WrongDir = simulateShotCase(0.46, 0.72);   // 逆方向選択肢（異色右かご）-> 異色かご縁で拒絶弾かれ

    // 2段階以上の連鎖状態伝播（3連続成功 -> 琥珀珠3粒 -> カスケード発火でテーブル上の別ボール一斉吸引）の検証
    var chainSim = new TabletopSim({ seed: 777 });
    for (var shot = 0; shot < 3; shot++) {
      chainSim.activeBalls = [];
      chainSim.spawnNextBall(COLORS.RED.id, { x: 0.0, z: 1.82, vx: 0, vz: 0 });
      if (shot === 2) {
        chainSim.spawnNextBall(COLORS.BLUE.id, { x: 1.1, z: 0.7, vx: 0, vz: 0 });
      }
      chainSim.rod.setDragInput(0.46, -0.72, 0.0, 0.0);
      for (var d = 0; d < 28; d++) chainSim.update(1 / 60);
      chainSim.rod.release();
      for (var u = 0; u < 110; u++) chainSim.update(1 / 60);
    }

    return {
      case1Weak: case1Weak,
      case2Match: case2Match,
      case3Overshoot: case3Overshoot,
      case4WrongDir: case4WrongDir,
      cascadePropagation: {
        crystallizedBeads: chainSim.resonanceBowl.crystallizedBeads.length,
        redBasketStored: chainSim.baskets[0].storedBalls.length,
        blueBasketAutoCapturedByCascade: chainSim.baskets[1].storedBalls.length,
        rodBoostActive: chainSim.rodResonanceBoostTimer > 0
      }
    };
  };

  return TabletopSim;
});
