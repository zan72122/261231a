/**
 * js/audio.js
 * Web Audio API による非文字・プロシージャル音響モジュール
 * 外部音声ファイルを使わず、初回ユーザー操作時に AudioContext を安全に起動する。
 */
(function (global) {
  'use strict';

  function createAlchemyAudio() {
    var ctx = null;

    function ensureContext() {
      if (!ctx) {
        var AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        try {
          ctx = new AudioCtx();
        } catch (e) {
          return null;
        }
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(function () {});
      }
      return ctx;
    }

    function playTone(freq, duration, type, gainPeak, delaySec, detuneCents) {
      var ac = ensureContext();
      if (!ac) return;
      var t0 = ac.currentTime + (delaySec || 0);
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(Math.max(40, freq), t0);
      if (detuneCents) osc.detune.setValueAtTime(detuneCents, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak || 0.08), t0 + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.05, duration));

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + Math.max(0.06, duration + 0.02));
    }

    return {
      unlock: ensureContext,

      playOrbPick: function () {
        playTone(587.33, 0.11, 'sine', 0.06, 0);
        playTone(880.0, 0.09, 'triangle', 0.03, 0.02);
      },

      playOrbPlace: function (panMass) {
        var base = 360 - Math.min(panMass || 1, 7) * 18;
        playTone(base, 0.14, 'triangle', 0.07, 0);
        playTone(base * 1.5, 0.10, 'sine', 0.04, 0.015);
      },

      playMatchSnap: function () {
        var notes = [523.25, 659.25, 783.99, 1046.5];
        for (var i = 0; i < notes.length; i++) {
          playTone(notes[i], 0.28, 'sine', 0.075, i * 0.045);
          playTone(notes[i] * 2, 0.22, 'triangle', 0.025, i * 0.045 + 0.01);
        }
      },

      playTierUp: function (tier) {
        var base = tier === 3 ? 659.25 : (tier === 2 ? 523.25 : 440.0);
        playTone(base, 0.32, 'sine', 0.07, 0);
        playTone(base * 1.25, 0.34, 'triangle', 0.05, 0.06);
        if (tier >= 3) {
          playTone(base * 1.5, 0.45, 'sine', 0.065, 0.12);
        }
      },

      playRipenPulse: function (normTilt) {
        var f = 310 + (normTilt || 0.3) * 260;
        playTone(f, 0.18, 'sine', 0.055, 0);
        playTone(f * 1.498, 0.22, 'triangle', 0.035, 0.03);
      },

      playHarvestLevel: function (tier) {
        var chord = tier === 3
          ? [523.25, 659.25, 783.99, 987.77, 1318.5]
          : (tier === 2 ? [440.0, 554.37, 659.25, 880.0] : [392.0, 493.88, 587.33]);
        for (var i = 0; i < chord.length; i++) {
          playTone(chord[i], 0.55 + tier * 0.12, 'sine', 0.08, i * 0.055);
          playTone(chord[i] * 2, 0.38, 'triangle', 0.025, i * 0.055 + 0.015);
        }
      },

      playSpillShatter: function () {
        var drops = [340, 275, 215, 165, 130];
        for (var i = 0; i < drops.length; i++) {
          playTone(drops[i], 0.22, 'sawtooth', 0.045, i * 0.05, -18 * i);
          playTone(drops[i] * 2.7, 0.12, 'triangle', 0.03, i * 0.045);
        }
      },

      playEggResonance: function (isCrownMorph, stoneCount) {
        var root = isCrownMorph ? 493.88 : 440.0;
        var steps = isCrownMorph ? [1, 1.25, 1.5, 1.875, 2.0] : [1, 1.125, 1.25, 1.5];
        var dur = 0.45 + Math.min(stoneCount || 0, 18) * 0.02;
        for (var i = 0; i < steps.length; i++) {
          playTone(root * steps[i], dur, 'sine', 0.065, i * 0.06);
        }
      },

      playStageUpgrade: function () {
        var fanfare = [392.0, 493.88, 587.33, 783.99, 987.77];
        for (var i = 0; i < fanfare.length; i++) {
          playTone(fanfare[i], 0.65, 'sine', 0.08, i * 0.08);
          playTone(fanfare[i] * 0.5, 0.55, 'triangle', 0.04, i * 0.08);
        }
      }
    };
  }

  global.KenjaAudio = {
    createAlchemyAudio: createAlchemyAudio
  };
})(typeof window !== 'undefined' ? window : globalThis);
