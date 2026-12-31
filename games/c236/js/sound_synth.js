/**
 * js/sound_synth.js
 * 外部音声ファイル不使用・Web Audio API 手続き型物理効果音シンセサイザー
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SoundSynth = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function SoundSynth() {
    this.ctx = null;
    this.muted = false;
    this.masterGain = null;
  }

  SoundSynth.prototype.unlock = function () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0.0 : 0.42;
      this.masterGain.connect(this.ctx.destination);
    } catch (e) {
      this.ctx = null;
    }
  };

  SoundSynth.prototype.toggleMute = function () {
    this.unlock();
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0.0 : 0.42, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  };

  // 棒の解放スナップ音（しなり量に応じてピッチと倍音が変化する竹・ゴム弦の弾성音）
  SoundSynth.prototype.playRodSnap = function (bendEnergy) {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'triangle';
    var f0 = 135 + bendEnergy * 155;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.48, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.24);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 + bendEnergy * 0.25, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  };

  // 棒と漆塗り木球の打撃音
  SoundSynth.prototype.playBallStrike = function (launchSpeed) {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var norm = Math.min(1.0, launchSpeed / 8.5);
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420 + norm * 320, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.075);

    gain.gain.setValueAtTime(0.18 + norm * 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  };

  // 石壁バウンド音
  SoundSynth.prototype.playWallBounce = function (isFrontWall) {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sine';
    var base = isFrontWall ? 310 : 255;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.07);

    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  };

  // 同色かご吸着成功＆連鎖ペンタトニック木琴・真鍮ベル音
  SoundSynth.prototype.playBasketCapture = function (chainStreak) {
    if (!this.ctx || this.muted) return;
    var scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    var idx = Math.min(scale.length - 1, Math.max(0, (chainStreak || 1) - 1));
    var freq = scale[idx];
    var now = this.ctx.currentTime;

    [1.0, 2.0].forEach(function (mult, i) {
      var osc = this.ctx.createOscillator();
      var gain = this.ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq * mult, now + i * 0.045);
      gain.gain.setValueAtTime(0.001, now + i * 0.045);
      gain.gain.linearRampToValueAtTime(i === 0 ? 0.30 : 0.16, now + i * 0.045 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.36);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.38);
    }, this);
  };

  // 琥珀共鳴珠が真鍮ボウルへ落ちる澄んだ金属鈴音
  SoundSynth.prototype.playAmberBeadClink = function (bowlCount) {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime + 0.10;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180 + bowlCount * 160, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.44);
  };

  // 琥珀珠3粒到達時の共鳴カスケード和音
  SoundSynth.prototype.playResonanceCascade = function () {
    if (!this.ctx || this.muted) return;
    var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    var now = this.ctx.currentTime;
    notes.forEach(function (freq, i) {
      var osc = this.ctx.createOscillator();
      var gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      gain.gain.setValueAtTime(0.001, now + i * 0.06);
      gain.gain.linearRampToValueAtTime(0.20, now + i * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.58);
    }, this);
  };

  // 異色かご拒絶時の乾いた木枠バウンド音
  SoundSynth.prototype.playWrongBasketRepel = function () {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.linearRampToValueAtTime(132, now + 0.12);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  };

  // 段階クリア祝祭チャイム
  SoundSynth.prototype.playStageClear = function () {
    if (!this.ctx || this.muted) return;
    var chord = [392.0, 493.88, 587.33, 783.99];
    var now = this.ctx.currentTime;
    chord.forEach(function (f, idx) {
      var osc = this.ctx.createOscillator();
      var gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.08);
      gain.gain.setValueAtTime(0.001, now + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.22, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.65);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.68);
    }, this);
  };

  return SoundSynth;
});
