/**
 * audio_synth.js
 * Web Audio API による非言語プロシージャル効果音シンセサイザー（外部音声ファイル不使用）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AudioSynthModule = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function TrainAudioSynth() {
    this.ctx = null;
    this.muted = false;
    this.clatterAcc = 0;
    this.clatterStep = 0;
  }

  TrainAudioSynth.prototype.unlock = function () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
      return;
    }
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
    } catch (e) {
      this.ctx = null;
    }
  };

  TrainAudioSynth.prototype.toggleMute = function () {
    this.muted = !this.muted;
    return this.muted;
  };

  // ガタン・ゴトンという穏やかな走行リズム音
  TrainAudioSynth.prototype.updateTrainClatter = function (dt, speedFactor) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    if (speedFactor < 0.15) return;
    this.clatterAcc += dt * (0.85 + 0.4 * speedFactor);
    var intervals = [0.22, 0.18, 0.22, 0.95];
    var target = intervals[this.clatterStep % 4];
    if (this.clatterAcc >= target) {
      this.clatterAcc -= target;
      this.clatterStep++;
      this._playClickThump(this.clatterStep % 2 === 0 ? 92 : 76, 0.032);
    }
  };

  TrainAudioSynth.prototype._playClickThump = function (freq, gainPeak) {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.07);
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.075);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  };

  // つり革をグッと握って引き始める音
  TrainAudioSynth.prototype.playGripStrain = function (liftNorm) {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sine';
    var f0 = 150 + 110 * (liftNorm || 0);
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.28, now + 0.11);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  };

  // 懸垂1回達成＆腕パンプアップの気持ちいい和音
  TrainAudioSynth.prototype.playRepPump = function (streak) {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var semitone = Math.min(streak || 0, 8);
    var base = 330 * Math.pow(2, semitone / 12);
    var freqs = [base, base * 1.25, base * 1.5];
    for (var i = 0; i < freqs.length; i++) {
      var osc = this.ctx.createOscillator();
      var gain = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      var t0 = now + i * 0.035;
      osc.frequency.setValueAtTime(freqs[i], t0);
      gain.gain.setValueAtTime(0.06, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    }
  };

  // 浅引き空振り音
  TrainAudioSynth.prototype.playWhiff = function () {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.14);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  };

  // 乗客に見つかってつり革が「ビヨン！」と跳ねるコミカルなバネ音
  TrainAudioSynth.prototype.playBiyonSpring = function () {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var lfo = this.ctx.createOscillator();
    var lfoGain = this.ctx.createGain();
    var gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.68);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(22, now);
    lfoGain.gain.setValueAtTime(75, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    // ローパスで丸みのあるコミカルなビヨン音にする
    var filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1350, now);

    gain.gain.setValueAtTime(0.10, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.74);
    lfo.stop(now + 0.74);
  };

  // 横引きしすぎの尻もち落下「ドスン！」音
  TrainAudioSynth.prototype.playButtDrop = function () {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.25);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  };

  // 駅到着＆新しい旗が掲揚される明るいベル音
  TrainAudioSynth.prototype.playStationFlagChime = function () {
    if (!this.ctx || this.muted) return;
    var now = this.ctx.currentTime;
    var notes = [523.25, 659.25, 783.99, 1046.5];
    for (var i = 0; i < notes.length; i++) {
      var osc = this.ctx.createOscillator();
      var gain = this.ctx.createGain();
      osc.type = 'sine';
      var t0 = now + i * 0.085;
      osc.frequency.setValueAtTime(notes[i], t0);
      gain.gain.setValueAtTime(0.07, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    }
  };

  return {
    TrainAudioSynth: TrainAudioSynth
  };
});
