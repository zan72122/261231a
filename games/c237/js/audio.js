/**
 * audio.js
 * Web Audio API によるプロシージャル効果音シンセサイザ（外部音声ファイル不使用）
 * バネの張力きしみ音・打ち出し反発音・真鍮ピン共鳴音・木枠衝突音・ガラス玉接触音・
 * 風車ローター回転音・入賞和音・段階解放ラッチ音をリアルタイム合成する。
 */
(function (root) {
  'use strict';

  function createSoundEngine() {
    var ctx = null;
    var muted = false;
    var lastSpringTickRatio = 0;

    // 五音音階ペンタトニック（連鎖数に応じて自然に上昇する心地よい真鍮チャイム周波数）
    var CHAIN_FREQS = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50, 1174.66, 1318.51];

    function ensureContext() {
      if (muted) return null;
      if (!ctx) {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        try {
          ctx = new AudioCtx();
        } catch (e) {
          return null;
        }
      }
      if (ctx && ctx.state === 'suspended') {
        try {
          ctx.resume();
        } catch (e2) {}
      }
      return ctx;
    }

    function playTone(freq, type, duration, gainPeak, detuneHz) {
      var ac = ensureContext();
      if (!ac) return;
      var now = ac.currentTime;
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(Math.max(40, freq), now);
      if (detuneHz) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + detuneHz), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    function onSpringPull(pullRatio) {
      if (Math.abs(pullRatio - lastSpringTickRatio) < 0.075) return;
      lastSpringTickRatio = pullRatio;
      var pitch = 190 + pullRatio * 340;
      var toneType = pullRatio > 0.88 ? 'sawtooth' : 'triangle';
      playTone(pitch, toneType, 0.045, 0.035 + pullRatio * 0.03, 25);
    }

    function playPlungerRelease(pullRatio) {
      lastSpringTickRatio = 0;
      playTone(115 + pullRatio * 95, 'triangle', 0.12, 0.12, -45);
      playTone(320 + pullRatio * 240, 'sine', 0.08, 0.06, 90);
    }

    function playChainHit(gimmickType, chainCount, impulse) {
      var vol = Math.min(0.14, 0.035 + impulse * 0.006);
      var idx = Math.min(CHAIN_FREQS.length - 1, Math.max(0, (chainCount || 1) - 1));
      var baseFreq = CHAIN_FREQS[idx];
      if (gimmickType === 'pin') {
        playTone(baseFreq * 1.5, 'sine', 0.20, vol, 0);
        playTone(baseFreq * 3.02, 'sine', 0.09, vol * 0.35, 0);
      } else if (gimmickType === 'flipper') {
        playTone(220 + idx * 35, 'triangle', 0.11, vol * 1.1, 60);
        playTone(baseFreq, 'sine', 0.16, vol * 0.7, 0);
      } else if (gimmickType === 'rotor') {
        playTone(baseFreq * 1.25, 'triangle', 0.14, vol, 45);
        playTone(baseFreq * 2.5, 'sine', 0.12, vol * 0.4, 0);
      }
    }

    function playWallKnock(speed) {
      var vol = Math.min(0.08, 0.015 + speed * 0.003);
      playTone(135, 'triangle', 0.055, vol, -35);
    }

    function playMarbleClack(impulse) {
      var vol = Math.min(0.12, 0.03 + impulse * 0.008);
      playTone(1480, 'sine', 0.045, vol, -180);
      playTone(2240, 'sine', 0.03, vol * 0.5, 0);
    }

    function playWingGateOpen() {
      playTone(523.25, 'triangle', 0.22, 0.09, 0);
      setTimeout(function () { playTone(659.25, 'sine', 0.24, 0.10, 0); }, 55);
      setTimeout(function () { playTone(783.99, 'sine', 0.30, 0.11, 0); }, 110);
    }

    function playPocketCapture() {
      playTone(587.33, 'sine', 0.26, 0.11, 0);
      setTimeout(function () { playTone(880.00, 'sine', 0.32, 0.12, 0); }, 65);
      setTimeout(function () { playTone(1174.66, 'sine', 0.40, 0.10, 0); }, 130);
    }

    function playStageUnlocked() {
      var notes = [523.25, 659.25, 783.99, 1046.50];
      notes.forEach(function (n, i) {
        setTimeout(function () {
          playTone(n, 'sine', 0.36, 0.11, 0);
          playTone(n * 0.5, 'triangle', 0.28, 0.06, 0);
        }, i * 85);
      });
    }

    function playShortRollback() {
      playTone(210, 'sine', 0.14, 0.06, -65);
    }

    function playOverloadLock() {
      playTone(155, 'sawtooth', 0.22, 0.11, -35);
      playTone(233, 'triangle', 0.24, 0.09, -40);
    }

    function playLatchClick() {
      playTone(460, 'triangle', 0.07, 0.08, 110);
    }

    function toggleMute() {
      muted = !muted;
      if (!muted) {
        ensureContext();
        playTone(784, 'sine', 0.16, 0.09, 0);
      }
      return muted;
    }

    return {
      unlock: ensureContext,
      onSpringPull: onSpringPull,
      playPlungerRelease: playPlungerRelease,
      playChainHit: playChainHit,
      playWallKnock: playWallKnock,
      playMarbleClack: playMarbleClack,
      playWingGateOpen: playWingGateOpen,
      playPocketCapture: playPocketCapture,
      playStageUnlocked: playStageUnlocked,
      playShortRollback: playShortRollback,
      playOverloadLock: playOverloadLock,
      playLatchClick: playLatchClick,
      toggleMute: toggleMute,
      isMuted: function () { return muted; }
    };
  }

  var exportsObj = {
    createSoundEngine: createSoundEngine
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  root.HanesumaAudio = exportsObj;
})(typeof window !== 'undefined' ? window : globalThis);
