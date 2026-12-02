/**
 * Layered Procedural Web Audio Synthesizer for POSTFLESH.
 * Zero external SFX files. Features a WaveShaper analog drive bus, procedural stereo
 * canyon ConvolverNode reverb, dual white/warm noise buffers, compressor limiter,
 * and independent Master + SFX volume control.
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.compressor = null;
    this.driveNode = null;
    this.reverbNode = null;
    this.reverbSend = null;
    this.noiseBuffer = null;
    this.warmNoiseBuffer = null;

    this.muted = false;
    this.volume = 0.72; // SFX bus volume (0..1)
    this.masterVolume = 0.85; // Global master volume (0..1)
    this._lastPlayed = new Map();
  }

  unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6.5;
      this.compressor.attack.value = 0.0025;
      this.compressor.release.value = 0.16;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : this.volume;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterVolume;

      // Soft-clipping analog drive bus
      this.driveNode = this.ctx.createWaveShaper();
      this.driveNode.curve = this._createDriveCurve(2.2);
      this.driveNode.oversample = '2x';

      // Procedural stereo canyon reverb bus
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._createReverbImpulse(0.48, 2.9);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.22;

      this.driveNode.connect(this.sfxGain);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.sfxGain);

      this.sfxGain.connect(this.compressor);
      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(1.6, false);
      this.warmNoiseBuffer = this._createNoiseBuffer(1.6, true);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _createDriveCurve(amount = 2.0) {
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }
    return curve;
  }

  _createReverbImpulse(seconds = 0.45, decay = 2.6) {
    const rate = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const white = Math.random() * 2 - 1;
        prev = prev * 0.45 + white * 0.55;
        data[i] = prev * env * 0.55;
      }
    }
    return buf;
  }

  _createNoiseBuffer(seconds, warm = false) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const w = Math.random() * 2 - 1;
      if (!warm) {
        data[i] = w;
      } else {
        b0 = 0.997 * b0 + w * 0.099;
        b1 = 0.985 * b1 + w * 0.145;
        b2 = 0.945 * b2 + w * 0.195;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.18) * 0.52));
      }
    }
    return buffer;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._syncGains();
  }

  isMuted() {
    return this.muted;
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._syncGains();
  }

  getVolume() {
    return this.volume;
  }

  setMasterVolume(vol) {
    this.masterVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._syncGains();
  }

  getMasterVolume() {
    return this.masterVolume;
  }

  _syncGains() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.sfxGain) {
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.02);
    }
    if (this.master) {
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.02);
    }
  }

  _ready(tag, minIntervalSec = 0.028) {
    if (this.muted || this.volume <= 0.005 || this.masterVolume <= 0.005) return false;
    if (!this.ctx || this.ctx.state !== 'running') {
      if (!this.ctx) return false;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.ctx.state !== 'running') return false;
    }
    const now = this.ctx.currentTime;
    const prev = this._lastPlayed.get(tag) ?? -10;
    if (now - prev < minIntervalSec) return false;
    this._lastPlayed.set(tag, now);
    return true;
  }

  _routeGain(gainNode, { drive = false, reverb = 0 } = {}) {
    if (drive && this.driveNode) {
      gainNode.connect(this.driveNode);
    } else {
      gainNode.connect(this.sfxGain);
    }
    if (reverb > 0 && this.reverbSend) {
      const send = this.ctx.createGain();
      send.gain.value = reverb;
      gainNode.connect(send);
      send.connect(this.reverbSend);
    }
  }

  _playTone(type, freqStart, freqEnd, duration, gainPeak, delay = 0, opts = {}) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    if (opts.detune) osc.detune.setValueAtTime(opts.detune, t0);

    const f0 = Math.max(20, freqStart);
    const f1 = Math.max(20, freqEnd);
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + duration);
    }

    const attack = opts.attack ?? Math.min(0.008, duration * 0.2);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, gainPeak), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    if (opts.filterFreq) {
      const filt = ctx.createBiquadFilter();
      filt.type = opts.filterType || 'lowpass';
      filt.frequency.setValueAtTime(Math.max(60, opts.filterFreq), t0);
      if (opts.filterEnd) {
        filt.frequency.exponentialRampToValueAtTime(Math.max(60, opts.filterEnd), t0 + duration);
      }
      filt.Q.value = opts.q || 1.2;
      osc.connect(filt);
      filt.connect(gain);
    } else {
      osc.connect(gain);
    }

    this._routeGain(gain, opts);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _playFilteredNoise(filterType, freqStart, freqEnd, q, duration, gainPeak, delay = 0, opts = {}) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = opts.warm && this.warmNoiseBuffer ? this.warmNoiseBuffer : this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
    }

    const gain = ctx.createGain();
    const attack = opts.attack ?? Math.min(0.01, duration * 0.2);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, gainPeak), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    this._routeGain(gain, opts);
    src.start(t0, Math.random() * 0.6, duration + 0.02);
  }

  playClick() {
    if (!this._ready('click', 0.025)) return;
    this._playTone('triangle', 1420, 620, 0.032, 0.14, 0);
    this._playFilteredNoise('highpass', 3200, 2600, 1.4, 0.018, 0.07, 0);
  }

  playSelect() {
    if (!this._ready('select', 0.045)) return;
    this._playTone('triangle', 540, 820, 0.048, 0.11, 0);
    this._playTone('sine', 1080, 1240, 0.04, 0.06, 0.015);
  }

  playOrder(kind = 'move') {
    if (!this._ready('order', 0.06)) return;
    if (kind === 'attack') {
      this._playTone('sawtooth', 520, 680, 0.045, 0.08, 0, { filterFreq: 1900 });
      this._playTone('sawtooth', 780, 940, 0.055, 0.09, 0.045, { filterFreq: 2400 });
    } else {
      this._playTone('triangle', 460, 610, 0.055, 0.10, 0);
      this._playFilteredNoise('bandpass', 1800, 1400, 2.2, 0.03, 0.05, 0.01);
    }
  }

  playTestPing() {
    this.unlock();
    if (!this._ready('testPing', 0.05)) return;
    this._playTone('sine', 440, 880, 0.16, 0.18, 0, { reverb: 0.35 });
    this._playTone('triangle', 660, 1320, 0.18, 0.11, 0.06, { reverb: 0.45 });
  }

  playBuildStart() {
    if (!this._ready('buildStart', 0.06)) return;
    // Hydraulic relay lock + rising servo whine
    this._playTone('sine', 140, 75, 0.09, 0.22, 0, { drive: true });
    this._playTone('sawtooth', 240, 420, 0.11, 0.10, 0.015, { filterFreq: 1600 });
    this._playTone('triangle', 560, 760, 0.09, 0.11, 0.055, { reverb: 0.25 });
    this._playFilteredNoise('bandpass', 1200, 2100, 2.5, 0.06, 0.08, 0.02);
  }

  playBuildComplete() {
    if (!this._ready('buildComplete', 0.12)) return;
    // Deep industrial thud + warm cyberpunk brass triad
    this._playTone('sine', 110, 48, 0.18, 0.24, 0, { drive: true });
    this._playFilteredNoise('lowpass', 720, 220, 1.2, 0.14, 0.12, 0, { warm: true });
    this._playTone('sawtooth', 261.63, 261.63, 0.22, 0.09, 0.03, { filterFreq: 1100, reverb: 0.4 });
    this._playTone('triangle', 329.63, 329.63, 0.24, 0.12, 0.09, { reverb: 0.45 });
    this._playTone('triangle', 523.25, 523.25, 0.34, 0.13, 0.15, { reverb: 0.55 });
  }

  playHarvestCrunch() {
    if (!this._ready('harvestCrunch', 0.12)) return;
    const jit = 0.88 + Math.random() * 0.28;
    this._playTone('sawtooth', 125 * jit, 82 * jit, 0.12, 0.10, 0, { filterFreq: 680, drive: true });
    this._playFilteredNoise('bandpass', 1600 * jit, 720, 3.0, 0.12, 0.14, 0, { warm: true });
    this._playTone('sine', 2250 * jit, 1480 * jit, 0.06, 0.07, 0.01, { reverb: 0.2 });
    this._playTone('triangle', 3100 * jit, 1950 * jit, 0.05, 0.05, 0.03);
  }

  playUnload() {
    if (!this._ready('unload', 0.22)) return;
    this._playFilteredNoise('bandpass', 780, 240, 1.4, 0.30, 0.14, 0, { warm: true });
    this._playTone('sine', 523.25, 523.25, 0.10, 0.11, 0.04, { reverb: 0.25 });
    this._playTone('sine', 659.25, 659.25, 0.10, 0.11, 0.10, { reverb: 0.3 });
    this._playTone('sine', 783.99, 783.99, 0.18, 0.13, 0.16, { reverb: 0.35 });
  }

  playShot(kind = 'tracer') {
    if (!this._ready(`shot_${kind}`, kind === 'tracer' ? 0.038 : 0.05)) return;
    const jit = 0.91 + Math.random() * 0.18;

    if (kind === 'prism') {
      // High-energy Vitrix thermal prism discharge
      this._playTone('sawtooth', 380, 2400, 0.08, 0.13, 0, { filterFreq: 3800, drive: true });
      this._playTone('sawtooth', 2100 * jit, 240, 0.26, 0.16, 0.03, { detune: 8, filterFreq: 3200, reverb: 0.45 });
      this._playTone('sine', 130, 42, 0.18, 0.24, 0.02, { drive: true });
      this._playFilteredNoise('bandpass', 3000, 820, 2.2, 0.22, 0.14, 0.03, { reverb: 0.4 });
    } else if (kind === 'rail') {
      // Maglev Railgun: electromagnetic capacitor whine + hypersonic sonic crack + heavy thunder
      this._playTone('sine', 900, 3200, 0.05, 0.14, 0);
      this._playTone('sawtooth', 320 * jit, 48, 0.28, 0.26, 0.03, { filterFreq: 2600, drive: true, reverb: 0.5 });
      this._playTone('sine', 110, 28, 0.26, 0.30, 0.03, { drive: true });
      this._playFilteredNoise('highpass', 2200, 600, 1.1, 0.18, 0.24, 0.03, { drive: true, reverb: 0.45 });
    } else if (kind === 'emp' || kind === 'emp_pulse') {
      this.playEmpShockwave(kind === 'emp_pulse');
    } else if (kind === 'swarm') {
      // Micro-drone swarm staggered VLS tube launch whooshes
      this._playFilteredNoise('bandpass', 1400 * jit, 2800 * jit, 1.8, 0.18, 0.14, 0);
      this._playTone('triangle', 680 * jit, 1380 * jit, 0.12, 0.10, 0);
      this._playFilteredNoise('bandpass', 1700 * jit, 3200 * jit, 1.8, 0.16, 0.12, 0.05);
      this._playTone('triangle', 760 * jit, 1520 * jit, 0.10, 0.09, 0.06);
    } else if (kind === 'missile') {
      // Solid-fuel rocket igniter pop + sweeping thrust roar
      this._playTone('triangle', 260 * jit, 90, 0.07, 0.16, 0, { drive: true });
      this._playFilteredNoise('bandpass', 950 * jit, 2400 * jit, 1.5, 0.24, 0.18, 0.01, { warm: true, reverb: 0.25 });
    } else if (kind === 'flame') {
      // Pressurized thermite igniter roar
      this._playFilteredNoise('bandpass', 520 * jit, 1280 * jit, 1.1, 0.22, 0.18, 0, { warm: true });
      this._playTone('sawtooth', 140 * jit, 85 * jit, 0.16, 0.09, 0, { filterFreq: 480 });
    } else if (kind === 'mortar') {
      // Deep pneumatic breech thoomp + canyon echo
      this._playTone('sine', 135 * jit, 32, 0.30, 0.30, 0, { drive: true, reverb: 0.35 });
      this._playFilteredNoise('lowpass', 820, 160, 1.0, 0.28, 0.24, 0, { warm: true, drive: true, reverb: 0.4 });
    } else if (kind === 'shell') {
      // Tank cannon bark + mechanical breech ring
      this._playTone('sine', 175 * jit, 40, 0.20, 0.28, 0, { drive: true });
      this._playTone('triangle', 420 * jit, 140, 0.08, 0.12, 0, { drive: true });
      this._playFilteredNoise('bandpass', 1200 * jit, 280, 1.3, 0.18, 0.22, 0, { warm: true, reverb: 0.3 });
    } else if (kind === 'chem') {
      this._playFilteredNoise('bandpass', 1800 * jit, 620, 3.0, 0.15, 0.15, 0);
      this._playTone('sawtooth', 320 * jit, 160, 0.10, 0.07, 0, { filterFreq: 950 });
    } else {
      // Crisp mechanical pulse carbine / autocannon snap
      this._playTone('triangle', 560 * jit, 130, 0.055, 0.12, 0, { drive: true });
      this._playFilteredNoise('bandpass', 2200 * jit, 920, 1.4, 0.048, 0.12, 0);
    }
  }

  playEmpShockwave(big = false) {
    if (!this._ready(big ? 'empBig' : 'empSmall', 0.07)) return;
    // Leonidas microwave shockwave: sub bass thump + resonant down-sweep + electric plasma buzz
    this._playTone('sine', big ? 160 : 210, 28, big ? 0.45 : 0.30, big ? 0.34 : 0.24, 0, { drive: true, reverb: 0.45 });
    this._playTone('sawtooth', big ? 1400 : 1100, 110, big ? 0.38 : 0.24, 0.15, 0, {
      filterType: 'bandpass',
      filterFreq: 2400,
      filterEnd: 320,
      q: 3.2,
      reverb: 0.5,
    });
    this._playFilteredNoise('highpass', 2800, 750, 2.2, big ? 0.32 : 0.20, 0.14, 0.02, { reverb: 0.45 });
  }

  playExplosion(big = false) {
    if (!this._ready(big ? 'explosionBig' : 'explosionSmall', 0.055)) return;
    const jit = 0.9 + Math.random() * 0.2;
    const dur = big ? 0.72 : 0.38;
    const gain = big ? 0.36 : 0.25;

    // 1. Sub seismic punch
    this._playTone('sine', (big ? 92 : 115) * jit, 21, dur * 0.85, gain, 0, { drive: true });
    // 2. Saturated fireball core
    this._playFilteredNoise('lowpass', (big ? 980 : 1240) * jit, 130, 0.85, dur, gain * 0.92, 0, {
      warm: true,
      drive: true,
      reverb: big ? 0.55 : 0.35,
    });
    // 3. Crunchy metallic shrapnel crack
    this._playFilteredNoise('bandpass', 2400 * jit, 420, 1.6, dur * 0.45, gain * 0.48, 0.015, { reverb: 0.4 });
  }

  playCrystalDetonate() {
    if (!this._ready('crystalDetonate', 0.08)) return;
    this._playTone('sine', 120, 24, 0.58, 0.34, 0, { drive: true });
    this._playFilteredNoise('lowpass', 1650, 210, 1.1, 0.52, 0.26, 0, { warm: true, drive: true, reverb: 0.5 });
    // Glassy crystalline & electric arc harmonics
    this._playTone('sine', 2450, 920, 0.24, 0.13, 0.01, { reverb: 0.55 });
    this._playTone('triangle', 3420, 1320, 0.22, 0.10, 0.03, { reverb: 0.55 });
    this._playTone('sawtooth', 1740, 480, 0.26, 0.09, 0.02, { filterFreq: 2600 });
  }

  playAlert() {
    if (!this._ready('alert', 1.2)) return;
    this._playTone('sawtooth', 780, 740, 0.09, 0.09, 0, { filterFreq: 1800, reverb: 0.3 });
    this._playTone('sawtooth', 590, 560, 0.13, 0.09, 0.11, { filterFreq: 1500, reverb: 0.35 });
  }
}
