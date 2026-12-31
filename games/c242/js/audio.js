/**
 * audio.js
 * Web Audio API によるプロシージャル文房具摩擦音・効果音シンセサイザ（外部音声ファイル不使用）
 * 鉛筆の黒鉛こすり音、黒塗りゴシゴシ音、消しゴム摩擦キュッ音、木製筆置き接地・持ち替え音、紙めくり音、破綻音を生成
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EnpitsuAudio = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createAudioEngine() {
    var ctx = null;
    var noiseBuffer = null;
    var lastScratchAt = 0;

    function ensureContext() {
      if (!ctx) {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
        var len = ctx.sampleRate * 1.5;
        noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
        var data = noiseBuffer.getChannelData(0);
        var seed = 0x12345678;
        for (var i = 0; i < len; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
          data[i] = ((seed >>> 8) / 8388608.0) - 1.0;
        }
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(function () {});
      }
      return ctx;
    }

    function playNoiseBurst(centerFreq, qVal, gainPeak, durationSec, pitchSlide) {
      var c = ensureContext();
      if (!c || !noiseBuffer) return;
      var now = c.currentTime;
      var src = c.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      var offset = (Math.random() * 1.1);

      var filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(centerFreq, now);
      if (pitchSlide) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(80, centerFreq * pitchSlide), now + durationSec);
      }
      filter.Q.setValueAtTime(qVal, now);

      var gain = c.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.015, durationSec * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(c.destination);
      src.start(now, offset, durationSec + 0.02);
      src.stop(now + durationSec + 0.025);
    }

    function playTone(freqStart, freqEnd, durationSec, type, gainPeak) {
      var c = ensureContext();
      if (!c) return;
      var now = c.currentTime;
      var osc = c.createOscillator();
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);

      var gain = c.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    }

    return {
      unlock: function () {
        ensureContext();
      },
      playPencilScratch: function (speedNorm, isBlackout) {
        var c = ensureContext();
        if (!c) return;
        if (c.currentTime - lastScratchAt < 0.045) return;
        lastScratchAt = c.currentTime;
        var spd = Math.max(0.2, Math.min(1.6, speedNorm || 0.7));
        if (isBlackout) {
          playNoiseBurst(1350 * spd, 2.2, 0.09, 0.075, 0.82);
        } else {
          playNoiseBurst(2300 * spd, 3.6, 0.065, 0.06, 1.12);
        }
      },
      playEraserRub: function (speedNorm) {
        var c = ensureContext();
        if (!c) return;
        if (c.currentTime - lastScratchAt < 0.055) return;
        lastScratchAt = c.currentTime;
        var spd = Math.max(0.3, Math.min(1.5, speedNorm || 0.8));
        playNoiseBurst(620 * spd, 1.8, 0.085, 0.085, 1.25);
      },
      playToolSwitch: function (toolId) {
        if (toolId === 'pencil') {
          playNoiseBurst(1450, 3.2, 0.04, 0.035, 0.85);
          playTone(480, 720, 0.085, 'triangle', 0.065);
          setTimeout(function () {
            playTone(310, 220, 0.045, 'sine', 0.035);
          }, 150);
        } else {
          playNoiseBurst(920, 2.4, 0.045, 0.04, 0.78);
          playTone(360, 265, 0.09, 'sine', 0.075);
          setTimeout(function () {
            playTone(420, 310, 0.04, 'triangle', 0.032);
          }, 155);
        }
      },
      playMarkLock: function (isPlayer) {
        if (isPlayer) {
          playTone(587.3, 880.0, 0.14, 'triangle', 0.09);
        } else {
          playTone(330.0, 246.9, 0.13, 'sawtooth', 0.045);
        }
      },
      playSlipMiss: function () {
        playNoiseBurst(3100, 5.5, 0.08, 0.09, 0.45);
        playTone(420, 190, 0.11, 'sine', 0.06);
      },
      playStageTripleWin: function () {
        playNoiseBurst(1900, 2.5, 0.09, 0.18, 1.3);
        playTone(523.25, 659.25, 0.16, 'triangle', 0.09);
        setTimeout(function () { playTone(659.25, 783.99, 0.18, 'triangle', 0.09); }, 110);
        setTimeout(function () { playTone(783.99, 1046.5, 0.28, 'triangle', 0.10); }, 220);
      },
      playSheetFailure: function (isTear) {
        if (isTear) {
          playNoiseBurst(950, 1.1, 0.14, 0.26, 0.35);
        }
        playTone(260, 138, 0.28, 'sawtooth', 0.07);
      },
      playPageFlip: function () {
        playNoiseBurst(1600, 1.4, 0.10, 0.22, 0.65);
      }
    };
  }

  return { createAudioEngine: createAudioEngine };
});
