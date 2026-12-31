/**
 * sound.js
 * Web Audio API によるプロシージャル効果音（外部音声ファイル不使用・操作開始時に自動アンロック）
 */
(function (root) {
  'use strict';

  var ctx = null;

  function ensureContext() {
    if (!ctx) {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (AC) {
        try {
          ctx = new AC();
        } catch (e) {
          ctx = null;
        }
      }
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function playTone(freqStart, freqEnd, duration, type, gainPeak, delaySec) {
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime + (delaySec || 0);
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak || 0.08, now + Math.min(0.02, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  root.PlazaSound = {
    unlock: ensureContext,
    step: function () {
      playTone(150, 95, 0.055, 'triangle', 0.035, 0);
    },
    crouchHide: function () {
      playTone(310, 190, 0.09, 'sine', 0.05, 0);
    },
    noticePing: function () {
      playTone(520, 660, 0.11, 'triangle', 0.055, 0);
    },
    snagBread: function () {
      playTone(440, 587, 0.11, 'triangle', 0.08, 0);
      playTone(587, 880, 0.16, 'triangle', 0.085, 0.09);
    },
    swapUmbrella: function () {
      playTone(370, 554, 0.1, 'sine', 0.08, 0);
      playTone(554, 740, 0.15, 'triangle', 0.085, 0.08);
    },
    buttonTap: function (progress) {
      var base = 360 + Math.round((progress || 0) * 320);
      playTone(base, base * 1.15, 0.065, 'square', 0.04, 0);
    },
    caughtComical: function () {
      playTone(320, 180, 0.16, 'sawtooth', 0.07, 0);
      playTone(230, 115, 0.26, 'sawtooth', 0.075, 0.14);
    },
    sharedFail: function () {
      playTone(340, 250, 0.16, 'triangle', 0.065, 0);
      playTone(250, 196, 0.2, 'triangle', 0.065, 0.15);
    },
    terraceTriumph: function () {
      var notes = [523.25, 659.25, 783.99, 1046.5];
      for (var i = 0; i < notes.length; i++) {
        playTone(notes[i], notes[i] * 1.02, 0.16, 'triangle', 0.08, i * 0.095);
      }
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
