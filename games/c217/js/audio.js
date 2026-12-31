/**
 * UmatobiAudio - Web Audio API プロシージャル効果音シンセサイザ
 * 外部音声ファイルを一切読み込まず、ユーザーの最初のタップで起動して身体運動と連鎖に同期した音を鳴らす。
 */
(function (root, factory) {
  root.UmatobiAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PENTATONIC = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.25, 783.99, 880.00, 1046.50];

  function SoundEngine() {
    this.ctx = null;
    this.muted = false;
    this.lastStepSoundTime = 0;
  }

  SoundEngine.prototype.unlock = function () {
    if (!this.ctx) {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  };

  SoundEngine.prototype.toggleMute = function () {
    this.unlock();
    this.muted = !this.muted;
    return this.muted;
  };

  SoundEngine.prototype._tone = function (freqStart, freqEnd, duration, type, gainPeak, delay) {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime + (delay || 0);
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(Math.max(24, freqStart), now);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak || 0.14, now + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  };

  SoundEngine.prototype.playFootstep = function (speed) {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var interval = Math.max(0.095, 0.26 - speed * 0.018);
    if (now - this.lastStepSoundTime < interval) return;
    this.lastStepSoundTime = now;
    var pitch = 115 + Math.min(75, speed * 8);
    this._tone(pitch, pitch * 0.58, 0.065, 'triangle', 0.11, 0);
  };

  SoundEngine.prototype.playTakeoff = function (charge) {
    var top = 290 + charge * 210;
    this._tone(135, top, 0.16, 'sine', 0.18, 0);
    this._tone(190, top * 1.25, 0.12, 'triangle', 0.08, 0.02);
  };

  SoundEngine.prototype.playHandPlant = function () {
    this._tone(210, 145, 0.075, 'triangle', 0.16, 0);
    this._tone(420, 310, 0.045, 'sine', 0.09, 0);
  };

  SoundEngine.prototype.playPushoff = function (acro) {
    if (acro) {
      this._tone(310, 740, 0.22, 'sine', 0.17, 0);
      this._tone(465, 980, 0.19, 'triangle', 0.09, 0.03);
    } else {
      this._tone(270, 560, 0.16, 'sine', 0.15, 0);
    }
  };

  SoundEngine.prototype.playHorseClear = function (chainCount, isRescue) {
    if (isRescue) {
      // マットや馬よけ救済のコミカルなボヨン音
      this._tone(165, 340, 0.14, 'sine', 0.16, 0);
      this._tone(340, 240, 0.12, 'triangle', 0.11, 0.09);
      return;
    }
    var idx = Math.min(PENTATONIC.length - 1, Math.max(0, chainCount - 1));
    var f = PENTATONIC[idx];
    this._tone(f, f * 1.01, 0.22, 'sine', 0.15, 0);
    this._tone(f * 1.5, f * 1.5, 0.24, 'triangle', 0.08, 0.045);
  };

  SoundEngine.prototype.playMatBounce = function () {
    this._tone(110, 320, 0.20, 'sine', 0.20, 0);
    this._tone(260, 175, 0.16, 'triangle', 0.12, 0.10);
  };

  SoundEngine.prototype.playComicalFail = function () {
    // 明るくユーモラスなズッコケ下降スライド＋ポヨン音
    this._tone(420, 135, 0.28, 'triangle', 0.16, 0);
    this._tone(150, 245, 0.16, 'sine', 0.14, 0.22);
    this._tone(245, 165, 0.18, 'sine', 0.12, 0.34);
  };

  SoundEngine.prototype.playRecoverPop = function () {
    this._tone(240, 480, 0.11, 'sine', 0.13, 0);
  };

  SoundEngine.prototype.playGrand100Fanfare = function () {
    var notes = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99, 1046.50];
    for (var i = 0; i < notes.length; i++) {
      this._tone(notes[i], notes[i] * 1.005, 0.45, 'triangle', 0.14, i * 0.09);
      this._tone(notes[i] * 0.5, notes[i] * 0.5, 0.45, 'sine', 0.09, i * 0.09);
    }
  };

  return {
    SoundEngine: SoundEngine
  };
});
