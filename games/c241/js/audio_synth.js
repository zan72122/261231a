/**
 * audio_synth.js
 * Procedural Web Audio API Sound Synthesizer (Zero external sound files)
 */
(function (root) {
  'use strict';

  function HoodieAudioSynth() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.lastSlideTime = 0;
    this.lastSweetHumTime = 0;
    this.lastBrushTime = 0;
  }

  HoodieAudioSynth.prototype.unlock = function () {
    if (this.muted) return;
    if (!this.ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this._buildNoiseBuffer();
      } catch (e) {
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(function () {});
    }
  };

  HoodieAudioSynth.prototype._buildNoiseBuffer = function () {
    if (!this.ctx) return;
    var sr = this.ctx.sampleRate;
    var len = Math.floor(sr * 0.5);
    var buf = this.ctx.createBuffer(1, len, sr);
    var data = buf.getChannelData(0);
    var b0 = 0, b1 = 0, b2 = 0;
    for (var i = 0; i < len; i++) {
      var white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.055;
      b1 = 0.985 * b1 + white * 0.075;
      b2 = 0.950 * b2 + white * 0.120;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 0.65;
    }
    this.noiseBuffer = buf;
  };

  HoodieAudioSynth.prototype.toggleMute = function () {
    this.muted = !this.muted;
    if (!this.muted) {
      this.unlock();
      this.playSoftTap();
    }
    return this.muted;
  };

  HoodieAudioSynth.prototype.playSoftTap = function () {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.05);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  };

  HoodieAudioSynth.prototype.playCordSlide = function (speed, inSweetSpot) {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    var now = this.ctx.currentTime;
    if (now - this.lastSlideTime < 0.055) return;
    if (speed < 0.08) return;
    this.lastSlideTime = now;

    var src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    var filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    var freq = Math.min(2200, 620 + speed * 780);
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(2.4, now);

    var gain = this.ctx.createGain();
    var vol = Math.min(0.11, 0.025 + speed * 0.045);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.25, 0.08);

    if (inSweetSpot && now - this.lastSweetHumTime > 0.18) {
      this.lastSweetHumTime = now;
      var osc = this.ctx.createOscillator();
      var g2 = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(659.25, now); // E5 warm sweet-spot hint
      g2.gain.setValueAtTime(0.045, now);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g2);
      g2.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    }
  };

  HoodieAudioSynth.prototype.playHoodBrush = function (intensity) {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    var now = this.ctx.currentTime;
    if (now - this.lastBrushTime < 0.07) return;
    this.lastBrushTime = now;

    var src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    var filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950 + Math.min(600, intensity * 800), now);

    var gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.10);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.2, 0.11);
  };

  HoodieAudioSynth.prototype.playHelperPinch = function (isOn) {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isOn ? 270 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 405 : 245, now + 0.09);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  };

  HoodieAudioSynth.prototype.playJamBoing = function () {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    var lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(920, now);

    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.24);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(lpf);
    lpf.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.27);
  };

  HoodieAudioSynth.prototype.playJamRescue = function () {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(590, now + 0.08);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  };

  HoodieAudioSynth.prototype.playAlignSuccess = function (completedCount) {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var notes = [523.25, 659.25, 783.99, 1046.50]; // C5 E5 G5 C6
    if (completedCount % 3 === 0) {
      notes.push(1174.66, 1318.51); // Stage clear flourish D6 E6
    }
    for (var i = 0; i < notes.length; i++) {
      var t0 = now + i * 0.075;
      var osc = this.ctx.createOscillator();
      var gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t0);
      gain.gain.setValueAtTime(0.11, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.38);
    }
  };

  root.HoodieAudioSynth = HoodieAudioSynth;
})(typeof window !== 'undefined' ? window : globalThis);
