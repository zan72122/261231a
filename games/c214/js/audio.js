/**
 * audio.js
 * Web Audio API によるプロシージャル触覚サウンド合成モジュール（外部音源ファイル不使用）
 * - 布を撫でる摩擦音（滑走速度に応じてピッチ・フィルタ周波数が連続変化）
 * - 熱い格子からの連続湯気音（蒸発フラックスに連動）
 * - タップ時のスチーム噴射音（「ぷしゅっ」）
 * - 張力連鎖波・段階達成時の澄んだ倍音チャイム
 * - 熱過負荷ロック時の真鍮安全弁クリック音／水差しミスト補給時の水滴和音
 */
(function (root, factory) {
  root.IronAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function IronAudio() {
    this.ctx = null;
    this.unlocked = false;
    this.glideGain = null;
    this.glideFilter = null;
    this.steamGain = null;
    this.noiseBuffer = null;
  }

  IronAudio.prototype.unlock = function () {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }

      // 2秒ループの滑らかなノイズバッファを生成
      var len = this.ctx.sampleRate * 2;
      var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      var data = buf.getChannelData(0);
      var last = 0;
      for (var i = 0; i < len; i++) {
        var white = Math.random() * 2 - 1;
        last = (last + 0.06 * white) / 1.06;
        data[i] = last * 2.2 + white * 0.28;
      }
      this.noiseBuffer = buf;

      // 連続布滑走ループノード
      var glideSrc = this.ctx.createBufferSource();
      glideSrc.buffer = buf;
      glideSrc.loop = true;
      this.glideFilter = this.ctx.createBiquadFilter();
      this.glideFilter.type = 'bandpass';
      this.glideFilter.frequency.value = 520;
      this.glideFilter.Q.value = 1.3;
      this.glideGain = this.ctx.createGain();
      this.glideGain.gain.value = 0.0;
      glideSrc.connect(this.glideFilter);
      this.glideFilter.connect(this.glideGain);
      this.glideGain.connect(this.ctx.destination);
      glideSrc.start(0);

      // 連続スチーム放出音ループノード
      var steamSrc = this.ctx.createBufferSource();
      steamSrc.buffer = buf;
      steamSrc.loop = true;
      var steamFilter = this.ctx.createBiquadFilter();
      steamFilter.type = 'highpass';
      steamFilter.frequency.value = 2100;
      this.steamGain = this.ctx.createGain();
      this.steamGain.gain.value = 0.0;
      steamSrc.connect(steamFilter);
      steamFilter.connect(this.steamGain);
      this.steamGain.connect(this.ctx.destination);
      steamSrc.start(0);

      this.unlocked = true;
    } catch (e) {
      this.unlocked = false;
    }
  };

  IronAudio.prototype.updateContinuous = function (isPressing, speed, steamRate) {
    if (!this.unlocked || !this.ctx) return;
    var now = this.ctx.currentTime;
    var gTarget = isPressing ? Math.min(0.14, 0.02 + speed * 0.085) : 0.0;
    var fTarget = 380 + Math.min(1200, speed * 540);
    this.glideGain.gain.setTargetAtTime(gTarget, now, 0.04);
    this.glideFilter.frequency.setTargetAtTime(fTarget, now, 0.05);

    var sTarget = Math.min(0.12, steamRate * 1.8);
    this.steamGain.gain.setTargetAtTime(sTarget, now, 0.06);
  };

  IronAudio.prototype.playSteamBurst = function () {
    if (!this.unlocked || !this.ctx || !this.noiseBuffer) return;
    var now = this.ctx.currentTime;
    var src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    var hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now);
    hp.frequency.exponentialRampToValueAtTime(950, now + 0.34);
    hp.Q.value = 0.8;

    var gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.20, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.38);
  };

  IronAudio.prototype.playCascadeShimmer = function (isStageClear) {
    if (!this.unlocked || !this.ctx) return;
    var now = this.ctx.currentTime;
    var notes = isStageClear ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
    for (var i = 0; i < notes.length; i++) {
      var osc = this.ctx.createOscillator();
      osc.type = 'sine';
      var t0 = now + i * (isStageClear ? 0.09 : 0.05);
      osc.frequency.setValueAtTime(notes[i], t0);
      var g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(isStageClear ? 0.11 : 0.055, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + (isStageClear ? 0.95 : 0.42));
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + (isStageClear ? 1.0 : 0.45));
    }
  };

  IronAudio.prototype.playSafetyTrip = function () {
    if (!this.unlocked || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.14);
    var g = this.ctx.createGain();
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  };

  IronAudio.prototype.playCarafeRefresh = function () {
    if (!this.unlocked || !this.ctx) return;
    var now = this.ctx.currentTime;
    var freqs = [392.0, 587.33, 783.99];
    for (var i = 0; i < freqs.length; i++) {
      var osc = this.ctx.createOscillator();
      osc.type = 'sine';
      var t0 = now + i * 0.07;
      osc.frequency.setValueAtTime(freqs[i], t0);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.12, t0 + 0.25);
      var g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.09, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.38);
    }
  };

  return IronAudio;
});
