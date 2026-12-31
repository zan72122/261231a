/**
 * js/audio.js
 * Web Audio API プロシージャル効果音モジュール（外部音声ファイル不使用・初回タップで自動起動）
 * 木の車輪の転がりときしみ音、土を踏む足音、みかんが弾む音、かご・木枠に収まる木琴和音を生成する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MikanAudio = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createSoundEngine() {
    var ctx = null;
    var masterGain = null;
    var rumbleFilter = null;
    var rumbleGain = null;
    var unlocked = false;
    var lastCreakAngle = 0;
    var lastFootPhase = 0;
    var lastBounceTime = 0;

    function unlock() {
      if (unlocked && ctx) {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(function () {});
        }
        return;
      }
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.value = 0.34;
        masterGain.connect(ctx.destination);

        // 車輪の連続ゴロゴロノイズ源
        var bufSize = ctx.sampleRate * 2;
        var noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        var data = noiseBuf.getChannelData(0);
        var lastOut = 0.0;
        for (var i = 0; i < bufSize; i++) {
          var white = Math.random() * 2 - 1;
          data[i] = (lastOut + (0.04 * white)) / 1.04;
          lastOut = data[i];
          data[i] *= 3.2;
        }
        var noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = noiseBuf;
        noiseSrc.loop = true;

        rumbleFilter = ctx.createBiquadFilter();
        rumbleFilter.type = 'bandpass';
        rumbleFilter.frequency.value = 110;
        rumbleFilter.Q.value = 1.8;

        rumbleGain = ctx.createGain();
        rumbleGain.gain.value = 0.0;

        noiseSrc.connect(rumbleFilter);
        rumbleFilter.connect(rumbleGain);
        rumbleGain.connect(masterGain);
        noiseSrc.start(0);

        unlocked = true;
      } catch (e) {
        ctx = null;
      }
    }

    function playTone(freq, endFreq, dur, type, vol) {
      if (!ctx || !masterGain) return;
      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + dur);
      }
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.015);
    }

    function updateContinuous(simState) {
      if (!ctx || !rumbleGain || !rumbleFilter) return;
      var now = ctx.currentTime;
      var spd = simState.cart.speed;
      var targetVol = Math.min(0.42, (spd / 8.0) * 0.36);
      rumbleGain.gain.setTargetAtTime(targetVol, now, 0.06);
      rumbleFilter.frequency.setTargetAtTime(85 + spd * 24 + simState.cargo.verticalJoltG * 65, now, 0.06);

      // 車輪が半回転するごとに木のきしみ音（危険速度ではピッチと頻度が上がる）
      if (simState.cart.wheelAngle - lastCreakAngle > 2.2) {
        lastCreakAngle = simState.cart.wheelAngle;
        var dangerBoost = simState.cart.speedRegime === 'SAFE' ? 0 : 85;
        playTone(175 + dangerBoost, 135 + dangerBoost * 0.6, 0.065, 'triangle', Math.min(0.14, 0.04 + spd * 0.012));
      }

      // 押し手の土踏み足音
      if (spd > 0.25 && simState.cart.pusherStridePhase - lastFootPhase > Math.PI) {
        lastFootPhase = simState.cart.pusherStridePhase;
        playTone(95, 52, 0.055, 'sine', 0.08);
      }
    }

    function processEvents(events) {
      if (!events || events.length === 0) return;
      if (!ctx) {
        events.length = 0;
        return;
      }
      var pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      while (events.length > 0) {
        var ev = events.shift();
        if (ev.type === 'MIKAN_SPILLED') {
          playTone(320, 155, 0.11, 'triangle', 0.18);
        } else if (ev.type === 'MIKAN_BOUNCE') {
          if (ctx.currentTime - lastBounceTime > 0.035) {
            lastBounceTime = ctx.currentTime;
            playTone(235, 128, 0.07, 'sine', 0.10);
          }
        } else if (ev.type === 'MIKAN_PICKED_UP' || ev.type === 'FOLLOWER_SCOOPED_MIKAN') {
          var idxP = (ev.basketCount || ev.manualRecoveredThisRun || 1) % pentatonic.length;
          playTone(pentatonic[idxP] * 0.75, pentatonic[idxP], 0.13, 'sine', 0.16);
        } else if (ev.type === 'MIKAN_DELIVERED_TO_CRATE') {
          var idxD = (ev.totalDelivered || 0) % pentatonic.length;
          playTone(pentatonic[idxD], pentatonic[idxD] * 1.01, 0.16, 'triangle', 0.19);
        } else if (ev.type === 'ARRIVED_DEPOT') {
          if (ev.outcomeState === 'STATE_FULL_HARVEST_DELIVERY') {
            playTone(523.25, 523.25, 0.28, 'triangle', 0.18);
            setTimeout(function () { playTone(659.25, 659.25, 0.30, 'triangle', 0.18); }, 110);
            setTimeout(function () { playTone(783.99, 783.99, 0.42, 'triangle', 0.22); }, 220);
          } else if (ev.outcomeState === 'STATE_EMPTY_CART_OVERLOAD_BREAKDOWN') {
            playTone(220.0, 146.8, 0.32, 'triangle', 0.18);
          }
        } else if (ev.type === 'RECOVERY_GATE_UNLOCKED') {
          playTone(587.33, 880.0, 0.25, 'sine', 0.20);
        }
      }
    }

    return {
      unlock: unlock,
      updateContinuous: updateContinuous,
      processEvents: processEvents
    };
  }

  return {
    createSoundEngine: createSoundEngine
  };
});
