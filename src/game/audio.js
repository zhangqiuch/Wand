/**
 * All audio is synthesized locally with Web Audio. No external samples, no film music.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.comp = null;
    this.muted = false;
    this.ambience = null;
    this.noiseBuffer = null;
    this.ready = false;
  }

  async init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -18;
    this.comp.knee.value = 24;
    this.comp.ratio.value = 6;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.25;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.comp);
    this.comp.connect(this.ctx.destination);
    this.noiseBuffer = this.makeNoiseBuffer(2);
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    this.ready = true;
    this.startAmbience();
  }

  makeNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.55, t, 0.05);
    }
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  startAmbience() {
    if (!this.ctx || this.ambience) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0.55;
    out.connect(this.master);

    const drone = ctx.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = 55;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.028;
    drone.connect(droneGain).connect(out);
    drone.start();

    const fifth = ctx.createOscillator();
    fifth.type = 'triangle';
    fifth.frequency.value = 82.5;
    const fifthGain = ctx.createGain();
    fifthGain.gain.value = 0.008;
    fifth.connect(fifthGain).connect(out);
    fifth.start();

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;
    filter.Q.value = 0.6;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.014;
    noise.connect(filter).connect(noiseGain).connect(out);
    noise.start();

    this.ambience = { out, drone, fifth, noise };
  }

  playSpell(id) {
    if (!this.ready) return;
    switch (id) {
      case 'lumos': {
        this.tone({ freq: 523, endFreq: 1046, dur: 1.0, type: 'sine', gain: 0.10 });
        this.chime(1568, 0.06, 0.06, 1.4);
        this.chime(2093, 0.18, 0.035, 1.8);
        this.noise({ dur: 0.8, type: 'highpass', freq: 2400, gain: 0.02 });
        break;
      }
      case 'incendio': {
        this.noise({ dur: 1.25, type: 'bandpass', freq: 260, endFreq: 1800, q: 0.8, gain: 0.20 });
        this.tone({ freq: 82, endFreq: 42, dur: 1.4, type: 'sawtooth', gain: 0.05 });
        for (let i = 0; i < 7; i++) this.noise({ dur: 0.055, type: 'highpass', freq: 1200 + Math.random() * 1800, gain: 0.07, delay: 0.12 + Math.random() * 1.0 });
        break;
      }
      case 'wingardium': {
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone({ freq: f, dur: 0.9, type: 'triangle', gain: 0.045, delay: i * 0.11 }));
        this.chime(1568, 0.55, 0.03, 2.0);
        this.noise({ dur: 1.6, type: 'highpass', freq: 3200, gain: 0.018 });
        break;
      }
      case 'aguamenti': {
        this.noise({ dur: 1.35, type: 'bandpass', freq: 700, endFreq: 2200, q: 0.7, gain: 0.17 });
        this.tone({ freq: 330, endFreq: 220, dur: 1.0, type: 'sine', gain: 0.035 });
        for (let i = 0; i < 10; i++) this.chime(900 + Math.random() * 1700, 0.12 + Math.random() * 1.1, 0.018, 0.22);
        break;
      }
      case 'alohomora': {
        this.chime(1318, 0.02, 0.07, 0.7);
        this.chime(1760, 0.08, 0.055, 0.9);
        this.noise({ dur: 0.08, type: 'highpass', freq: 2800, gain: 0.09 });
        this.tone({ freq: 110, endFreq: 70, dur: 0.7, type: 'triangle', gain: 0.05, delay: 0.12 });
        break;
      }
      case 'locomotor': {
        [392, 523, 659, 784, 659, 523].forEach((f, i) => this.pluck(f, i * 0.16, 0.055));
        this.noise({ dur: 0.08, type: 'bandpass', freq: 1600, q: 2, gain: 0.035, delay: 0.02 });
        break;
      }
      case 'meteolojinx': {
        this.noise({ dur: 2.4, type: 'highpass', freq: 900, gain: 0.08 });
        this.noise({ dur: 1.5, type: 'lowpass', freq: 180, gain: 0.16, delay: 0.28 });
        this.tone({ freq: 46, endFreq: 34, dur: 2.4, type: 'sine', gain: 0.08 });
        this.noise({ dur: 0.12, type: 'highpass', freq: 1800, gain: 0.12, delay: 0.55 });
        break;
      }
      case 'arresto': {
        this.tone({ freq: 1400, endFreq: 180, dur: 1.8, type: 'sine', gain: 0.08 });
        this.tone({ freq: 700, endFreq: 90, dur: 1.8, type: 'triangle', gain: 0.04, delay: 0.06 });
        this.chime(2093, 0.2, 0.025, 2.2);
        for (let i = 0; i < 3; i++) this.tick(0.35 + i * 0.55, 0.06);
        break;
      }
      default:
        this.chime(880, 0, 0.04, 0.8);
    }
  }

  playSuccess() {
    if (!this.ready) return;
    this.chime(1046, 0.0, 0.045, 1.2);
    this.chime(1318, 0.08, 0.035, 1.4);
    this.chime(1568, 0.16, 0.022, 1.8);
  }

  /** Rising chime used when the left-hand gate arms the wand. */
  playWandReady() {
    if (!this.ready) return;
    this.tone({ freq: 196, endFreq: 392, dur: 0.55, type: 'sine', gain: 0.03 });
    this.chime(784, 0.0, 0.04, 0.9);
    this.chime(1175, 0.09, 0.032, 1.1);
    this.chime(1568, 0.18, 0.024, 1.5);
    this.noise({ dur: 0.5, type: 'highpass', freq: 3200, gain: 0.014 });
  }

  playFail() {
    if (!this.ready) return;
    this.tone({ freq: 180, endFreq: 92, dur: 0.35, type: 'triangle', gain: 0.045 });
    this.noise({ dur: 0.12, type: 'lowpass', freq: 500, gain: 0.025 });
  }

  playUI() {
    if (!this.ready) return;
    this.chime(1200, 0, 0.018, 0.18);
  }

  tick(when, gain) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2400, t);
    osc.frequency.exponentialRampToValueAtTime(900, t + 0.035);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  pluck(freq, when, gain) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  chime(freq, when, gain, decay = 1.2) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    osc2.type = 'sine';
    osc2.frequency.value = freq * 2.01;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.exponentialRampToValueAtTime(gain * 0.28, t + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.7);
    osc.connect(g).connect(this.master);
    osc2.connect(g2).connect(this.master);
    osc.start(t); osc.stop(t + decay + 0.05);
    osc2.start(t); osc2.stop(t + decay * 0.7 + 0.05);
  }

  tone({ freq, endFreq, dur, type = 'sine', gain = 0.05, delay = 0, attack = 0.01 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  noise({ dur, type = 'bandpass', freq = 1000, endFreq = 0, q = 1, gain = 0.08, delay = 0 }) {
    if (!this.ctx || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (endFreq) filter.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + dur);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.05);
  }

  dispose() {
    if (this.ambience) {
      try { this.ambience.drone.stop(); this.ambience.fifth.stop(); this.ambience.noise.stop(); } catch {}
      this.ambience = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.ready = false;
  }
}