/**
 * attention_system.js
 * 独立モジュール：乗客および巡回車掌の「視線方向」「注意範囲」「懸垂の動きの大きさによる注意収集」「近隣乗客への注意伝播」を計算するシステム
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AttentionSystemModule = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function normalize3(v) {
    var len = Math.hypot(v.x, v.y, v.z);
    if (len < 1e-6) return { x: 0, y: 0, z: 1 };
    return { x: v.x / len, y: v.y / len, z: v.z / len };
  }

  function lerpDir3(a, b, t) {
    var u = clamp(t, 0, 1);
    return normalize3({
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      z: a.z + (b.z - a.z) * u
    });
  }

  /**
   * 懸垂動作の物理状態から「注意を集める動きの大きさ（motionMagnitude）」を算出する
   * @param {Object} actorState
   *   - bodyLift: [0..1.2] 体の持ち上がり量
   *   - verticalSpeed: 単位時間あたりの上下速度
   *   - lateralOffset: [-1..1] 横方向の揺れ・無理な引き量
   *   - repPulse: [0..1] 顎が輪に達した瞬間のピーク運動パルス
   *   - shockImpulse: [0..2] 落下・尻もち等の突発衝撃音パルス
   */
  function computeMotionMagnitude(actorState) {
    var lift = Math.max(0, actorState.bodyLift || 0);
    var vSpeed = Math.abs(actorState.verticalSpeed || 0);
    var lateral = Math.abs(actorState.lateralOffset || 0);
    var repPulse = Math.max(0, actorState.repPulse || 0);
    var shock = Math.max(0, actorState.shockImpulse || 0);

    // 普通に立ってつり革に掴まっているだけ（lift < 0.10 かつ衝撃なし）なら不審な動きはゼロ
    if (lift < 0.10 && shock < 0.05 && lateral < 0.18) {
      return 0;
    }

    var baseElevation = lift >= 0.10 ? (0.34 + 0.56 * lift) : 0;
    var kinetic = 0.72 * clamp(vSpeed, 0, 2.2) + 0.85 * lateral + 0.48 * repPulse + shock;
    return clamp(baseElevation + kinetic, 0, 2.6);
  }

  /**
   * AttentionSystem クラス
   * 各乗客・車掌のエージェントを管理し、視線コーン判定・注意蓄積・近隣への注意伝播を更新する
   */
  function AttentionSystem(options) {
    var opts = options || {};
    this.propagationRadius = opts.propagationRadius || 2.65;
    this.propagationGain = opts.propagationGain || 1.38;
    this.directGain = opts.directGain || 1.42;
    this.decayRate = opts.decayRate || 0.72;
    this.observers = [];
    this.propagationLinks = []; // 直近フレームで発生した伝播ペア [{fromId, toId, strength, fromPos, toPos}]
    this.safeOpportunityLevel = 1.0;
    this.preTurnWarningLevel = 0.0;
    this.maxNoticeLevel = 0.0;
  }

  /**
   * 乗客または車掌を登録する
   */
  AttentionSystem.prototype.addObserver = function (config) {
    var distractedDir = normalize3(config.distractedDir || { x: 0, y: -0.4, z: 1 });
    var watchDir = normalize3(config.watchDir || { x: 0, y: 0, z: 1 });
    var obs = {
      id: config.id,
      role: config.role || 'passenger', // 'passenger' | 'conductor'
      active: config.active !== undefined ? !!config.active : true,
      position: {
        x: config.position.x,
        y: config.position.y,
        z: config.position.z
      },
      distractedDir: distractedDir,
      watchDir: watchDir,
      gazeDir: { x: distractedDir.x, y: distractedDir.y, z: distractedDir.z },
      fovHalfAngle: config.fovHalfAngle || (Math.PI * 0.25),        // 中心視野角（約45度）
      peripheralHalfAngle: config.peripheralHalfAngle || (Math.PI * 0.46), // 周辺注意範囲（約83度）
      attentionRadius: config.attentionRadius || 3.9,
      cyclePeriod: config.cyclePeriod || 7.2,
      cycleOffset: config.cycleOffset || 0.0,
      watchDuty: config.watchDuty || 0.24, // 1周期のうち周囲へ視線を向ける比率
      preTwitchRatio: config.preTwitchRatio || 0.11, // 振り向く直前の予備動作区間
      sensitivity: config.sensitivity || 1.0,
      noticeLevel: 0.0,
      status: 'UNAWARE', // 'UNAWARE' | 'PRE_TURN' | 'CURIOUS' | 'SUSPICIOUS' | 'SPOTTED'
      shockTimer: 0.0,
      preTurnAmount: 0.0,
      scheduledGlanceWeight: 0.0,
      lastDirectStimulus: 0.0,
      lastPropagatedStimulus: 0.0,
      // 車掌巡回パラメータ
      patrolZMin: config.patrolZMin !== undefined ? config.patrolZMin : -4.6,
      patrolZMax: config.patrolZMax !== undefined ? config.patrolZMax : 2.7,
      patrolSpeed: config.patrolSpeed || 0.92,
      patrolDir: config.patrolDir || 1,
      patrolPauseTimer: 0.0,
      forcedLookAtTarget: config.forcedLookAtTarget || false
    };
    this.observers.push(obs);
    return obs;
  };

  AttentionSystem.prototype.clearObservers = function () {
    this.observers.length = 0;
    this.propagationLinks.length = 0;
  };

  AttentionSystem.prototype.setStageActivation = function (stageIndex) {
    for (var i = 0; i < this.observers.length; i++) {
      var obs = this.observers[i];
      var minStage = obs.minStage || 1;
      obs.active = stageIndex >= minStage;
      if (!obs.active) {
        obs.noticeLevel = 0;
        obs.status = 'UNAWARE';
        obs.shockTimer = 0;
      }
    }
  };

  /**
   * 1ステップ更新：視線方向の決定 → 直接視線と注意範囲による検知 → 近隣乗客への注意伝播 → 安全光レベルの計算
   * @param {number} dt 経過秒数
   * @param {number} elapsed 累計秒数
   * @param {Object} targetPos 主人公（懸垂位置）の3D座標 {x, y, z}
   * @param {Object} actorState 主人公の運動状態
   */
  AttentionSystem.prototype.step = function (dt, elapsed, targetPos, actorState) {
    var safeDt = clamp(dt, 0.001, 0.1);
    var motionMag = computeMotionMagnitude(actorState);
    this.propagationLinks.length = 0;

    var maxGazeExposure = 0.0;
    var maxPreTurn = 0.0;
    var maxNotice = 0.0;
    var newlySpottedIds = [];

    // 1. 各エージェントの巡回移動・周期的な視線スケジュール・直接注意収集
    for (var i = 0; i < this.observers.length; i++) {
      var obs = this.observers[i];
      if (!obs.active) continue;

      // 車掌の巡回移動と左右見渡し
      if (obs.role === 'conductor') {
        if (obs.shockTimer > 0) {
          obs.shockTimer = Math.max(0, obs.shockTimer - safeDt);
        } else if (obs.patrolPauseTimer > 0) {
          obs.patrolPauseTimer -= safeDt;
          var scanYaw = Math.sin(elapsed * 2.6) * 0.72;
          obs.distractedDir = normalize3({
            x: Math.sin(scanYaw),
            y: -0.04,
            z: obs.patrolDir * Math.cos(scanYaw)
          });
        } else {
          obs.position.z += obs.patrolDir * obs.patrolSpeed * safeDt;
          if (obs.position.z >= obs.patrolZMax) {
            obs.position.z = obs.patrolZMax;
            obs.patrolDir = -1;
            obs.patrolPauseTimer = 1.35;
          } else if (obs.position.z <= obs.patrolZMin) {
            obs.position.z = obs.patrolZMin;
            obs.patrolDir = 1;
            obs.patrolPauseTimer = 1.35;
          }
          var swayScan = Math.sin(elapsed * 1.45 + 0.7) * 0.36;
          obs.distractedDir = normalize3({
            x: swayScan,
            y: -0.03,
            z: obs.patrolDir
          });
        }
      } else if (obs.shockTimer > 0) {
        obs.shockTimer = Math.max(0, obs.shockTimer - safeDt);
      }

      // 主人公への方向ベクトルと距離
      var toTargetVec = {
        x: targetPos.x - obs.position.x,
        y: (targetPos.y || 1.45) - obs.position.y,
        z: targetPos.z - obs.position.z
      };
      var dist = Math.hypot(toTargetVec.x, toTargetVec.y, toTargetVec.z);
      var dirToTarget = normalize3(toTargetVec);

      // 周期スケジュールによるよそ見 ↔ ちら見（予備動作つき）
      var phase = ((elapsed + obs.cycleOffset) % obs.cyclePeriod) / obs.cyclePeriod;
      if (phase < 0) phase += 1;

      var watchStart = 1.0 - obs.watchDuty;
      var preStart = Math.max(0, watchStart - obs.preTwitchRatio);
      var glanceWeight = 0.0;
      var preTurn = 0.0;

      if (obs.forcedLookAtTarget) {
        glanceWeight = 1.0;
      } else if (phase >= watchStart) {
        // こちら側（または通路側）を見ている区間：前後端を滑らかに補間
        var localP = (phase - watchStart) / Math.max(0.01, obs.watchDuty);
        glanceWeight = Math.sin(clamp(localP, 0, 1) * Math.PI);
        glanceWeight = clamp(glanceWeight * 1.35, 0, 1);
      } else if (phase >= preStart) {
        // 振り向く直前の予備動作区間
        preTurn = (phase - preStart) / Math.max(0.01, watchStart - preStart);
        glanceWeight = 0.14 * preTurn;
      }

      obs.preTurnAmount = preTurn;
      obs.scheduledGlanceWeight = glanceWeight;

      // すでに注意が溜まっている（CURIOUS / SUSPICIOUS / SPOTTED）場合は主人公の方へ視線が引き寄せられる
      var suspicionPull = clamp((obs.noticeLevel - 0.25) / 0.55, 0, 1);
      if (obs.shockTimer > 0) suspicionPull = 1.0;

      var desiredWatchDir = lerpDir3(obs.watchDir, dirToTarget, 0.72);
      var scheduledDir = lerpDir3(obs.distractedDir, desiredWatchDir, glanceWeight);
      var finalDesiredDir = lerpDir3(scheduledDir, dirToTarget, suspicionPull);

      // 視線ベクトルを滑らかに追従させる
      var turnRate = obs.shockTimer > 0 ? 14.0 : (4.8 + 6.5 * suspicionPull);
      obs.gazeDir = lerpDir3(obs.gazeDir, finalDesiredDir, clamp(turnRate * safeDt, 0, 1));

      // 視線コーンと注意範囲による角度・距離重みの計算
      var cosAngle = obs.gazeDir.x * dirToTarget.x + obs.gazeDir.y * dirToTarget.y + obs.gazeDir.z * dirToTarget.z;
      var cosFov = Math.cos(obs.fovHalfAngle);
      var cosPeriph = Math.cos(obs.peripheralHalfAngle);

      var distFactor = dist < obs.attentionRadius
        ? Math.pow(Math.max(0, 1.0 - dist / obs.attentionRadius), 1.25)
        : 0.0;

      var angularFactor = 0.0;
      if (cosAngle >= cosFov) {
        // 中心視線コーン内
        var tCenter = (cosAngle - cosFov) / Math.max(1e-4, 1.0 - cosFov);
        angularFactor = 0.62 + 0.38 * clamp(tCenter, 0, 1);
      } else if (cosAngle >= cosPeriph) {
        // 周辺の注意広がり範囲内
        var tPeriph = (cosAngle - cosPeriph) / Math.max(1e-4, cosFov - cosPeriph);
        angularFactor = 0.34 * clamp(tPeriph, 0, 1);
      } else if ((actorState.shockImpulse || 0) >= 0.85 && dist < obs.attentionRadius * 0.9) {
        // 激しい尻もち落下の衝撃音は背後でもわずかに注意を引く
        angularFactor = 0.28;
      }

      var gazeCoverage = distFactor * angularFactor;
      if (gazeCoverage > maxGazeExposure) maxGazeExposure = gazeCoverage;
      if (preTurn * distFactor > maxPreTurn) maxPreTurn = preTurn * distFactor;

      // 懸垂の動きの大きさ × 視線注意重みで直接の気づきを蓄積
      var directDelta = 0.0;
      if (motionMag > 0 && gazeCoverage > 0) {
        directDelta = this.directGain * obs.sensitivity * motionMag * gazeCoverage * safeDt;
      }
      obs.lastDirectStimulus = directDelta;
      obs.lastPropagatedStimulus = 0.0;
    }

    // 2. 近隣乗客への注意伝播ルール（誰かが怪しみ始めると近くの乗客の注意を引き寄せる）
    var propDeltas = new Array(this.observers.length).fill(0.0);
    for (var srcIdx = 0; srcIdx < this.observers.length; srcIdx++) {
      var src = this.observers[srcIdx];
      if (!src.active) continue;
      // 注意度が0.36を超えた乗客、または驚いている乗客が周囲へ「視線のざわつき」を伝播する
      var sourceActivation = Math.max(src.noticeLevel - 0.36, src.shockTimer > 0 ? 0.65 : 0.0);
      if (sourceActivation <= 0.001) continue;

      for (var dstIdx = 0; dstIdx < this.observers.length; dstIdx++) {
        if (srcIdx === dstIdx) continue;
        var dst = this.observers[dstIdx];
        if (!dst.active) continue;

        var dx = dst.position.x - src.position.x;
        var dy = dst.position.y - src.position.y;
        var dz = dst.position.z - src.position.z;
        var pairDist = Math.hypot(dx, dy, dz);

        if (pairDist < this.propagationRadius) {
          var proximity = 1.0 - pairDist / this.propagationRadius;
          var motionBoost = 0.45 + 0.85 * clamp(motionMag, 0, 1.8);
          var transfer = this.propagationGain * proximity * sourceActivation * motionBoost * safeDt;
          propDeltas[dstIdx] += transfer;

          if (transfer > 0.004) {
            this.propagationLinks.push({
              fromId: src.id,
              toId: dst.id,
              strength: clamp(sourceActivation * proximity * 1.6, 0, 1),
              fromPos: { x: src.position.x, y: src.position.y, z: src.position.z },
              toPos: { x: dst.position.x, y: dst.position.y, z: dst.position.z }
            });
          }
        }
      }
    }

    // 3. 注意度の統合・減衰・状態ラベルの遷移判定
    for (var k = 0; k < this.observers.length; k++) {
      var o = this.observers[k];
      if (!o.active) continue;

      o.lastPropagatedStimulus = propDeltas[k];
      var totalGain = o.lastDirectStimulus + propDeltas[k];

      if (totalGain > 0.0005) {
        o.noticeLevel = clamp(o.noticeLevel + totalGain, 0, 1);
      } else if (o.shockTimer <= 0) {
        // 主人公が何食わぬ顔で降りている間は注意が自然に薄れる
        var coolMult = motionMag === 0 ? 1.35 : 0.45;
        o.noticeLevel = clamp(o.noticeLevel - this.decayRate * coolMult * safeDt, 0, 1);
      }

      if (o.noticeLevel >= 1.0) {
        if (o.status !== 'SPOTTED' && o.shockTimer <= 0) {
          newlySpottedIds.push(o.id);
        }
        o.status = 'SPOTTED';
        if (motionMag > 0.05) {
          o.shockTimer = Math.max(o.shockTimer, 1.65);
        }
      } else if (o.shockTimer > 0) {
        o.status = 'SPOTTED';
      } else if (o.noticeLevel >= 0.55) {
        o.status = 'SUSPICIOUS';
      } else if (o.noticeLevel >= 0.25) {
        o.status = 'CURIOUS';
      } else if (o.preTurnAmount > 0.15) {
        o.status = 'PRE_TURN';
      } else {
        o.status = 'UNAWARE';
      }

      if (o.noticeLevel > maxNotice) {
        maxNotice = o.noticeLevel;
      }
    }

    // 4. 「こちらを見ていない間は大きく光って知らせる」ための安全チャンス指標
    var combinedRisk = Math.max(maxGazeExposure * 1.15, maxNotice * 0.95, maxPreTurn * 0.75);
    var targetSafe = clamp(1.0 - combinedRisk, 0, 1);
    this.safeOpportunityLevel += (targetSafe - this.safeOpportunityLevel) * clamp(9.0 * safeDt, 0, 1);
    this.preTurnWarningLevel = clamp(Math.max(maxPreTurn, maxNotice), 0, 1);
    this.maxNoticeLevel = maxNotice;

    return {
      motionMagnitude: motionMag,
      safeOpportunityLevel: this.safeOpportunityLevel,
      preTurnWarningLevel: this.preTurnWarningLevel,
      maxNoticeLevel: this.maxNoticeLevel,
      maxGazeExposure: maxGazeExposure,
      newlySpottedIds: newlySpottedIds,
      propagationCount: this.propagationLinks.length
    };
  };

  /**
   * 目撃イベント発生時、驚いた乗客から周囲の乗客へ即座に驚きの連鎖を波及させる
   */
  AttentionSystem.prototype.triggerSpottedCascade = function (primaryId) {
    var primary = null;
    for (var i = 0; i < this.observers.length; i++) {
      if (this.observers[i].id === primaryId) {
        primary = this.observers[i];
        break;
      }
    }
    if (!primary && this.observers.length > 0) {
      for (var j = 0; j < this.observers.length; j++) {
        if (this.observers[j].active && this.observers[j].noticeLevel >= 0.85) {
          primary = this.observers[j];
          break;
        }
      }
    }
    if (!primary) return [];

    primary.noticeLevel = 1.0;
    primary.status = 'SPOTTED';
    primary.shockTimer = 1.85;

    var cascadedIds = [primary.id];
    for (var k = 0; k < this.observers.length; k++) {
      var other = this.observers[k];
      if (!other.active || other.id === primary.id) continue;
      var d = Math.hypot(
        other.position.x - primary.position.x,
        other.position.y - primary.position.y,
        other.position.z - primary.position.z
      );
      if (d <= this.propagationRadius * 1.15) {
        var boost = 0.65 * (1.0 - d / (this.propagationRadius * 1.15));
        other.noticeLevel = clamp(other.noticeLevel + boost + 0.38, 0, 1);
        if (other.noticeLevel >= 0.78) {
          other.noticeLevel = 1.0;
          other.status = 'SPOTTED';
          other.shockTimer = 1.55;
          cascadedIds.push(other.id);
        } else {
          other.status = 'SUSPICIOUS';
        }
      }
    }
    return cascadedIds;
  };

  return {
    AttentionSystem: AttentionSystem,
    computeMotionMagnitude: computeMotionMagnitude,
    normalize3: normalize3
  };
});
