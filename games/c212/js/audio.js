/**
 * js/audio.js
 * Web Audio API プロシージャル鍛冶・旋削音響シンセサイザー（外部音声ファイル不使用）
 * 切断摩擦音・炉の熾火送風音・温度と強さで倍音が変わる金床打撃音・旋盤切削音・破断音・棚収納音を合成する。
 */

export class WorkshopAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.forgeGain = null;
    this.muted = false;
    this.lastSawTime = 0;
    this.lastThreadTime = 0;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0.0 : 0.24;
      this.masterGain.connect(this.ctx.destination);

      // 共通ホワイトノイズバッファ（1.5秒）
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // 鍛冶炉の持続低音アンビエンス
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 185;

      this.forgeGain = this.ctx.createGain();
      this.forgeGain.gain.value = 0.03;

      src.connect(lp);
      lp.connect(this.forgeGain);
      this.forgeGain.connect(this.masterGain);
      src.start();
    } catch (_e) {
      this.ctx = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0.0 : 0.24, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  setForgeIntensity(level) {
    if (!this.ctx || !this.forgeGain) return;
    const g = 0.025 + Math.max(0, Math.min(1, level)) * 0.14;
    this.forgeGain.gain.setTargetAtTime(g, this.ctx.currentTime, 0.08);
  }

  playSawStroke(cutProgress, pressure = 0.7) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSawTime < 0.055) return;
    this.lastSawTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900 + cutProgress * 1100, now);
    bp.Q.value = 3.6;

    const g = this.ctx.createGain();
    const peak = Math.min(0.28, 0.09 + pressure * 0.12);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.10);
  }

  playAnvilStrike(force = 0.6, heat = 0.7) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const fClamped = Math.max(0.15, Math.min(1.3, force));
    const isSoftHot = heat >= 0.45 && heat <= 1.10;

    // 1. 重い鍛造インパクト低音
    const lowOsc = this.ctx.createOscillator();
    lowOsc.type = 'triangle';
    lowOsc.frequency.setValueAtTime(isSoftHot ? 145 : 220, now);
    lowOsc.frequency.exponentialRampToValueAtTime(48, now + 0.14);

    const lowG = this.ctx.createGain();
    lowG.gain.setValueAtTime(0.35 * fClamped, now);
    lowG.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    lowOsc.connect(lowG);
    lowG.connect(this.masterGain);
    lowOsc.start(now);
    lowOsc.stop(now + 0.17);

    // 2. 金床の金属共鳴倍音（赤熱時は柔らかく重厚、冷間時は甲高く硬い音）
    const partials = isSoftHot ? [690, 1480, 2410] : [980, 2120, 3480];
    partials.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * (0.98 + fClamped * 0.03), now);

      const g = this.ctx.createGain();
      const amp = (0.16 / (idx + 1)) * fClamped;
      const decay = isSoftHot ? 0.34 / (idx + 1) : 0.18 / (idx + 1);
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + decay);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    });
  }

  playThreadCarve(biteDepth = 0.4, feedVelocity = 0.35) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastThreadTime < 0.05) return;
    this.lastThreadTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600 + biteDepth * 1400 + feedVelocity * 500, now);
    bp.Q.value = 5.5;

    const g = this.ctx.createGain();
    const amp = Math.min(0.22, 0.05 + biteDepth * 0.14);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.085);
  }

  playBoltRacked(isMirrorHeavy = false) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    // 木棚に重い鋼ボルトが収まるコトン音
    const woodOsc = this.ctx.createOscillator();
    woodOsc.type = 'sine';
    woodOsc.frequency.setValueAtTime(210, now);
    woodOsc.frequency.exponentialRampToValueAtTime(92, now + 0.11);

    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.28, now);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    woodOsc.connect(wg);
    wg.connect(this.masterGain);
    woodOsc.start(now);
    woodOsc.stop(now + 0.14);

    // 完成の澄んだ金属余韻（鏡面重厚ボルトは倍音が豊かに響く）
    const notes = isMirrorHeavy ? [587.33, 880.0, 1318.5] : [523.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const t0 = now + 0.03 + i * 0.045;
      osc.frequency.setValueAtTime(freq, t0);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(isMirrorHeavy ? 0.13 : 0.09, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + (isMirrorHeavy ? 0.55 : 0.32));

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.6);
    });
  }

  playFractureSnap() {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.24);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.28);

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.22);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.18, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }
}
