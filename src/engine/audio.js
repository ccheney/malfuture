/**
 * Layered Procedural Web Audio Synthesizer for POSTFLESH.
 * Zero external SFX files. Features a warm mastering EQ bus (low-shelf warmth,
 * de-harsh presence dip, high-frequency air rolloff, soft tape drive, dark canyon
 * ConvolverNode reverb, dynamics compressor limiter), white/pink/brown noise
 * generators, FM synthesis helper, and camera-relative spatial panning & culling.
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.warmShelf = null;
    this.presenceDip = null;
    this.airLowpass = null;
    this.compressor = null;
    this.driveNode = null;
    this.reverbNode = null;
    this.reverbLowpass = null;
    this.reverbSend = null;
    this.noiseBuffer = null;
    this.warmNoiseBuffer = null;
    this.brownNoiseBuffer = null;

    this.muted = false;
    this.volume = 0.72; // SFX bus volume (0..1)
    this.masterVolume = 0.85; // Global master volume (0..1)
    this.listener = { x: 144, z: 144, height: 42, yaw: 0 };
    this._lastPlayed = new Map();
  }

  unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();

      // Mastering bus: sfxGain -> warmShelf -> presenceDip -> airLowpass -> compressor -> master -> out
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : this.volume;

      this.warmShelf = this.ctx.createBiquadFilter();
      this.warmShelf.type = 'lowshelf';
      this.warmShelf.frequency.value = 95;
      this.warmShelf.gain.value = 2.5;

      this.presenceDip = this.ctx.createBiquadFilter();
      this.presenceDip.type = 'peaking';
      this.presenceDip.frequency.value = 2700;
      this.presenceDip.Q.value = 1.1;
      this.presenceDip.gain.value = -4.0;

      this.airLowpass = this.ctx.createBiquadFilter();
      this.airLowpass.type = 'lowpass';
      this.airLowpass.frequency.value = 6200;
      this.airLowpass.Q.value = 0.7;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 5.5;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterVolume;

      // Gentle soft-clipping tape drive bus
      this.driveNode = this.ctx.createWaveShaper();
      this.driveNode.curve = this._createDriveCurve(1.45);
      this.driveNode.oversample = '2x';

      // Dark stereo canyon reverb bus (filtered < 2.2 kHz so tails never hiss)
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._createReverbImpulse(0.55, 2.8);
      this.reverbLowpass = this.ctx.createBiquadFilter();
      this.reverbLowpass.type = 'lowpass';
      this.reverbLowpass.frequency.value = 2200;
      this.reverbLowpass.Q.value = 0.7;
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.24;

      this.driveNode.connect(this.sfxGain);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.reverbLowpass);
      this.reverbLowpass.connect(this.sfxGain);

      this.sfxGain.connect(this.warmShelf);
      this.warmShelf.connect(this.presenceDip);
      this.presenceDip.connect(this.airLowpass);
      this.airLowpass.connect(this.compressor);
      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(1.8, 'white');
      this.warmNoiseBuffer = this._createNoiseBuffer(1.8, 'pink');
      this.brownNoiseBuffer = this._createNoiseBuffer(1.8, 'brown');
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _createDriveCurve(amount = 1.45) {
    const n = 256;
    const curve = new Float32Array(n);
    const norm = Math.tanh(amount);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * amount) / norm;
    }
    return curve;
  }

  _createReverbImpulse(seconds = 0.55, decay = 2.8) {
    const rate = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp0 = 0;
      let lp1 = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const w = Math.random() * 2 - 1;
        lp0 = lp0 * 0.58 + w * 0.42;
        lp1 = lp1 * 0.48 + lp0 * 0.52;
        data[i] = lp1 * env * 0.5;
      }
    }
    return buf;
  }

  _createNoiseBuffer(seconds, mode = 'white') {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * seconds));
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let brown = 0;
    for (let i = 0; i < length; i++) {
      const w = Math.random() * 2 - 1;
      if (mode === 'white') {
        data[i] = w;
      } else if (mode === 'pink') {
        b0 = 0.997 * b0 + w * 0.099;
        b1 = 0.985 * b1 + w * 0.145;
        b2 = 0.945 * b2 + w * 0.195;
        data[i] = clamp((b0 + b1 + b2 + w * 0.16) * 0.5, -1, 1);
      } else {
        // Deep Brownian rumble & earthy mineral gravel texture
        brown = clamp(brown * 0.965 + w * 0.085, -1, 1);
        data[i] = clamp(brown * 2.2 + w * 0.05, -1, 1);
      }
    }
    return buffer;
  }

  setListener(x, z, height = 42, yaw = 0) {
    if (Number.isFinite(x)) this.listener.x = x;
    if (Number.isFinite(z)) this.listener.z = z;
    if (Number.isFinite(height)) this.listener.height = height;
    if (Number.isFinite(yaw)) this.listener.yaw = yaw;
  }

  _spatialParams(wx, wz, { maxDist = 78, minGain = 0.0, panScale = 0.65 } = {}) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) {
      return { gain: 1, pan: 0, audible: true };
    }
    const dx = wx - this.listener.x;
    const dz = wz - this.listener.z;
    const heightScale = clamp((this.listener.height - 26) * 0.25, 0, 14);
    const effMax = maxDist + heightScale;
    const dist = Math.hypot(dx, dz);

    if (dist > effMax && minGain <= 0) {
      return { gain: 0, pan: 0, audible: false };
    }
    const att = clamp(1 - dist / effMax, 0, 1);
    const gain = minGain + (1 - minGain) * att * att;

    // Project onto camera right vector for subtle left/right positional stereo placement
    const yaw = this.listener.yaw || 0;
    const rightX = Math.cos(yaw);
    const rightZ = Math.sin(yaw);
    const rightDot = dx * rightX + dz * rightZ;
    const pan = clamp(rightDot / 32, -panScale, panScale);
    return { gain, pan, audible: gain > 0.015 };
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._syncGains();
  }

  isMuted() {
    return this.muted;
  }

  setVolume(vol) {
    this.volume = clamp(Number(vol) || 0, 0, 1);
    this._syncGains();
  }

  getVolume() {
    return this.volume;
  }

  setMasterVolume(vol) {
    this.masterVolume = clamp(Number(vol) || 0, 0, 1);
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

  _routeGain(gainNode, { drive = false, reverb = 0, pan = 0 } = {}) {
    let tail = gainNode;
    if (Math.abs(pan) > 0.02 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.9, 0.9);
      gainNode.connect(panner);
      tail = panner;
    }

    if (drive && this.driveNode) {
      tail.connect(this.driveNode);
    } else {
      tail.connect(this.sfxGain);
    }
    if (reverb > 0 && this.reverbSend) {
      const send = this.ctx.createGain();
      send.gain.value = reverb;
      tail.connect(send);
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

    const attack = opts.attack ?? Math.min(0.008, duration * 0.25);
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
      filt.Q.value = opts.q || 1.0;
      osc.connect(filt);
      filt.connect(gain);
    } else {
      osc.connect(gain);
    }

    this._routeGain(gain, opts);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _playFM(carrierFreq, carrierEnd, modFreq, modDepth, duration, gainPeak, delay = 0, opts = {}) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const gain = ctx.createGain();

    carrier.type = opts.carrierType || 'sine';
    mod.type = opts.modType || 'sine';

    const c0 = Math.max(20, carrierFreq);
    const c1 = Math.max(20, carrierEnd);
    carrier.frequency.setValueAtTime(c0, t0);
    if (c1 !== c0) carrier.frequency.exponentialRampToValueAtTime(c1, t0 + duration);

    mod.frequency.setValueAtTime(Math.max(20, modFreq), t0);
    modGain.gain.setValueAtTime(Math.max(1, modDepth), t0);
    modGain.gain.exponentialRampToValueAtTime(0.5, t0 + duration * 0.85);

    const attack = opts.attack ?? Math.min(0.006, duration * 0.2);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, gainPeak), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    if (opts.filterFreq) {
      const filt = ctx.createBiquadFilter();
      filt.type = opts.filterType || 'lowpass';
      filt.frequency.setValueAtTime(Math.max(60, opts.filterFreq), t0);
      if (opts.filterEnd) {
        filt.frequency.exponentialRampToValueAtTime(Math.max(60, opts.filterEnd), t0 + duration);
      }
      filt.Q.value = opts.q || 0.9;
      carrier.connect(filt);
      filt.connect(gain);
    } else {
      carrier.connect(gain);
    }

    this._routeGain(gain, opts);
    mod.start(t0);
    carrier.start(t0);
    mod.stop(t0 + duration + 0.02);
    carrier.stop(t0 + duration + 0.02);
  }

  _playFilteredNoise(filterType, freqStart, freqEnd, q, duration, gainPeak, delay = 0, opts = {}) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = opts.brown && this.brownNoiseBuffer
      ? this.brownNoiseBuffer
      : opts.warm && this.warmNoiseBuffer
        ? this.warmNoiseBuffer
        : this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
    }

    const gain = ctx.createGain();
    const attack = opts.attack ?? Math.min(0.009, duration * 0.25);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, gainPeak), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    this._routeGain(gain, opts);
    src.start(t0, Math.random() * 0.7, duration + 0.03);
  }

  /* ==========================================================================
   * Tactile UI & Tactical Command Feedback
   * ========================================================================*/

  playClick() {
    if (!this._ready('click', 0.025)) return;
    // Crisp hardware micro-switch: soft damped tick + woody low-mid body thock
    this._playFilteredNoise('bandpass', 1650, 1250, 1.1, 0.012, 0.06, 0, { warm: true });
    this._playTone('sine', 280, 125, 0.018, 0.09, 0);
  }

  playSelect() {
    if (!this._ready('select', 0.045)) return;
    // Restrained HUD lock-on harmonic pulse
    this._playFilteredNoise('bandpass', 1450, 1050, 1.0, 0.009, 0.035, 0, { warm: true });
    this._playTone('sine', 310, 310, 0.046, 0.075, 0, { filterFreq: 1400 });
    this._playTone('sine', 465, 465, 0.046, 0.045, 0.01, { filterFreq: 1400 });
  }

  playOrder(kind = 'move') {
    if (!this._ready('order', 0.06)) return;
    if (kind === 'attack') {
      this._playTone('sine', 95, 58, 0.045, 0.11, 0, { drive: true });
      this._playTone('triangle', 195, 260, 0.055, 0.09, 0.008, { filterFreq: 950 });
      this._playTone('sine', 390, 390, 0.05, 0.055, 0.042, { filterFreq: 1200 });
    } else {
      this._playTone('sine', 360, 360, 0.038, 0.068, 0, { attack: 0.004 });
      this._playTone('sine', 480, 480, 0.045, 0.062, 0.028, { attack: 0.004 });
    }
  }

  playTestPing() {
    this.unlock();
    if (!this._ready('testPing', 0.05)) return;
    this._playTone('sine', 110, 52, 0.14, 0.16, 0, { drive: true });
    this._playTone('triangle', 330, 330, 0.18, 0.09, 0.01, { filterFreq: 1400, reverb: 0.35 });
    this._playTone('sine', 495, 495, 0.22, 0.08, 0.06, { reverb: 0.45 });
  }

  /* ==========================================================================
   * Economy, Construction & Commander Progression Audio
   * ========================================================================*/

  playBuildStart() {
    if (!this._ready('buildStart', 0.06)) return;
    // Heavy industrial relay thump + short pneumatic air vent + servo spin
    this._playTone('sine', 115, 46, 0.09, 0.18, 0, { drive: true });
    this._playFilteredNoise('bandpass', 780, 340, 1.0, 0.075, 0.085, 0.01, { warm: true });
    this._playTone('triangle', 165, 245, 0.095, 0.085, 0.025, { filterFreq: 750, reverb: 0.2 });
  }

  playBuildComplete() {
    if (!this._ready('buildComplete', 0.12)) return;
    // Anchored sub-bass hydraulic lock + lush detuned lowpassed synth triad
    this._playTone('sine', 96, 36, 0.18, 0.22, 0, { drive: true });
    this._playFilteredNoise('lowpass', 620, 160, 1.0, 0.15, 0.10, 0, { brown: true });
    this._playTone('triangle', 220, 220, 0.26, 0.10, 0.025, { filterFreq: 1250, filterEnd: 520, reverb: 0.4 });
    this._playTone('triangle', 330, 330, 0.28, 0.095, 0.075, { detune: 5, filterFreq: 1250, filterEnd: 520, reverb: 0.45 });
    this._playTone('sine', 440, 440, 0.34, 0.10, 0.13, { reverb: 0.5 });
  }

  playResearchComplete() {
    if (!this._ready('researchComplete', 0.15)) return;
    // Warm rising fifth + lowpassed FM data-matrix chime
    this._playTone('sine', 293.66, 293.66, 0.20, 0.095, 0, { filterFreq: 1900, reverb: 0.35 });
    this._playTone('sine', 440, 440, 0.22, 0.095, 0.07, { filterFreq: 1900, reverb: 0.4 });
    this._playFM(587.33, 587.33, 293.66, 90, 0.30, 0.09, 0.14, { filterFreq: 1900, reverb: 0.5 });
  }

  playPromote() {
    if (!this._ready('promote', 0.18)) return;
    // Authoritative low brass-synth two-step honor chord
    this._playTone('sine', 98, 49, 0.14, 0.16, 0, { drive: true });
    this._playTone('triangle', 261.63, 261.63, 0.18, 0.10, 0.02, { filterFreq: 1100, reverb: 0.35 });
    this._playTone('triangle', 392.0, 392.0, 0.28, 0.11, 0.10, { detune: 6, filterFreq: 1350, reverb: 0.45 });
  }

  playReconSweep() {
    if (!this._ready('reconSweep', 0.25)) return;
    // Clean orbital SAR sonar ping + subtle air wash
    this._playTone('sine', 520, 515, 0.38, 0.10, 0.02, { attack: 0.015, reverb: 0.5 });
    this._playFilteredNoise('bandpass', 900, 1600, 1.4, 0.28, 0.055, 0, { warm: true, reverb: 0.35 });
  }

  playHarvestCrunch(x, z) {
    // Grounded mineral scoop & earthy gravel tumble:
    // strictly spatial-culled beyond 38 world units and throttled to ~1.6/sec
    const sp = this._spatialParams(x, z, { maxDist: 38, minGain: 0, panScale: 0.55 });
    if (!sp.audible) return;
    if (!this._ready('harvestCrunch', 0.62)) return;

    const jit = 0.88 + Math.random() * 0.24;
    const g = sp.gain;
    const optsBrown = { brown: true, pan: sp.pan };
    const optsWarm = { warm: true, pan: sp.pan };

    // 1. Soft damped hydraulic arm scoop thump
    this._playTone('sine', 78 * jit, 46 * jit, 0.09, 0.065 * g, 0, { pan: sp.pan });
    // 2. Three organic staggered rock/gravel crumble grains (zero resonant whistle)
    this._playFilteredNoise('bandpass', 320 * jit, 240, 0.85, 0.044, 0.070 * g, 0.0, optsBrown);
    this._playFilteredNoise('bandpass', 560 * jit, 380, 0.85, 0.036, 0.060 * g, 0.045, optsWarm);
    this._playFilteredNoise('bandpass', 820 * jit, 520, 0.85, 0.030, 0.048 * g, 0.095, optsWarm);
    // 3. Soft muffled ore settle in hopper
    this._playTone('triangle', 165 * jit, 95, 0.048, 0.030 * g, 0.075, { filterFreq: 420, pan: sp.pan });
  }

  playUnload(x, z) {
    const sp = this._spatialParams(x, z, { maxDist: 56, minGain: 0.18, panScale: 0.55 });
    if (!sp.audible) return;
    if (!this._ready('unload', 0.32)) return;

    const g = sp.gain;
    // Heavy mineral chute rumble + hydraulic hatch latch + soft fifth confirm
    this._playFilteredNoise('lowpass', 520, 150, 0.9, 0.36, 0.11 * g, 0, { brown: true, pan: sp.pan });
    this._playTone('sine', 110, 48, 0.12, 0.09 * g, 0.01, { drive: true, pan: sp.pan });
    this._playTone('sine', 293.66, 293.66, 0.14, 0.055 * g, 0.08, { filterFreq: 1200, reverb: 0.25, pan: sp.pan });
    this._playTone('triangle', 440, 440, 0.18, 0.05 * g, 0.16, { filterFreq: 1200, reverb: 0.3, pan: sp.pan });
  }

  /* ==========================================================================
   * Spatialized Combat Weapons, Swarms, EMP & Explosions
   * ========================================================================*/

  playShot(kind = 'tracer', x, z) {
    const isHeavy = kind === 'rail' || kind === 'prism' || kind === 'mortar' || kind === 'shell';
    const maxDist = isHeavy ? 88 : 64;
    const sp = this._spatialParams(x, z, { maxDist, minGain: isHeavy ? 0.12 : 0.0, panScale: 0.65 });
    if (!sp.audible) return;
    if (!this._ready(`shot_${kind}`, kind === 'tracer' ? 0.045 : 0.06)) return;

    const jit = 0.92 + Math.random() * 0.16;
    const g = sp.gain;
    const pan = sp.pan;

    if (kind === 'prism') {
      this._playTone('triangle', 160, 480, 0.075, 0.09 * g, 0, { filterFreq: 1400, pan });
      this._playTone('sine', 130, 32, 0.20, 0.22 * g, 0.02, { drive: true, pan });
      this._playFM(640 * jit, 190, 180, 160, 0.24, 0.12 * g, 0.025, { filterFreq: 2200, reverb: 0.42, pan });
      this._playFilteredNoise('bandpass', 1800, 520, 1.3, 0.16, 0.09 * g, 0.025, { warm: true, reverb: 0.35, pan });
    } else if (kind === 'rail') {
      // Crisp crack + seismic shockwave + deep air-displacement thunderclap
      this._playFilteredNoise('highpass', 2400, 750, 0.9, 0.014, 0.18 * g, 0, { pan });
      this._playTone('sine', 120, 22, 0.28, 0.28 * g, 0.01, { drive: true, pan });
      this._playFM(240 * jit, 58, 95, 220, 0.24, 0.18 * g, 0.015, { filterFreq: 1900, drive: true, reverb: 0.45, pan });
      this._playFilteredNoise('lowpass', 1350, 160, 1.0, 0.26, 0.20 * g, 0.02, { warm: true, drive: true, reverb: 0.48, pan });
    } else if (kind === 'emp' || kind === 'emp_pulse') {
      this.playEmpShockwave(kind === 'emp_pulse', x, z);
    } else if (kind === 'swarm') {
      // Staggered micro-pod VLS pneumatic launches + fluttering rotor air wash
      for (let i = 0; i < 4; i++) {
        const d = i * 0.044;
        this._playTone('sine', 165 * jit, 74, 0.032, 0.065 * g, d, { pan });
      }
      this._playFilteredNoise('bandpass', 360 * jit, 680 * jit, 0.9, 0.22, 0.10 * g, 0.01, { warm: true, reverb: 0.25, pan });
    } else if (kind === 'missile') {
      this._playTone('sine', 150 * jit, 62, 0.06, 0.12 * g, 0, { drive: true, pan });
      this._playFilteredNoise('bandpass', 420 * jit, 1280 * jit, 0.85, 0.22, 0.13 * g, 0.01, { warm: true, reverb: 0.25, pan });
    } else if (kind === 'flame') {
      this._playTone('sine', 76 * jit, 48, 0.18, 0.08 * g, 0, { drive: true, pan });
      this._playFilteredNoise('lowpass', 660 * jit, 240, 0.9, 0.22, 0.15 * g, 0, { brown: true, reverb: 0.2, pan });
    } else if (kind === 'mortar') {
      this._playTone('sine', 98 * jit, 24, 0.30, 0.26 * g, 0, { drive: true, reverb: 0.35, pan });
      this._playTone('triangle', 210 * jit, 120, 0.12, 0.11 * g, 0.01, { filterFreq: 680, pan });
      this._playFilteredNoise('lowpass', 680, 140, 0.95, 0.26, 0.20 * g, 0, { brown: true, drive: true, reverb: 0.4, pan });
    } else if (kind === 'shell') {
      this._playTone('sine', 140 * jit, 30, 0.20, 0.24 * g, 0, { drive: true, pan });
      this._playFM(240 * jit, 95, 140, 110, 0.08, 0.10 * g, 0, { filterFreq: 900, pan });
      this._playFilteredNoise('lowpass', 880 * jit, 115, 1.0, 0.24, 0.19 * g, 0, { warm: true, drive: true, reverb: 0.32, pan });
    } else if (kind === 'chem') {
      this._playFilteredNoise('bandpass', 980 * jit, 420, 1.0, 0.15, 0.10 * g, 0, { warm: true, pan });
    } else {
      // Crisp tight ballistic snap
      this._playTone('sine', 185 * jit, 52, 0.042, 0.10 * g, 0, { drive: true, pan });
      this._playFilteredNoise('bandpass', 1450 * jit, 420, 0.85, 0.024, 0.095 * g, 0, { warm: true, pan });
    }
  }

  playEmpShockwave(big = false, x, z) {
    const sp = this._spatialParams(x, z, { maxDist: big ? 110 : 78, minGain: big ? 0.35 : 0.0, panScale: 0.6 });
    if (!sp.audible) return;
    if (!this._ready(big ? 'empBig' : 'empSmall', 0.08)) return;

    const g = sp.gain;
    const pan = sp.pan;
    // Deep magnetic bass-drop power-down + smooth damped static discharge
    this._playTone('sine', big ? 130 : 155, 22, big ? 0.44 : 0.28, (big ? 0.30 : 0.22) * g, 0, { drive: true, reverb: 0.4, pan });
    this._playTone('triangle', big ? 820 : 680, 85, big ? 0.36 : 0.24, 0.11 * g, 0.01, {
      filterType: 'lowpass',
      filterFreq: 1450,
      filterEnd: 240,
      reverb: 0.45,
      pan,
    });
    this._playFilteredNoise('bandpass', 1800, 700, 1.2, big ? 0.24 : 0.15, 0.09 * g, 0.015, { warm: true, reverb: 0.35, pan });
  }

  playExplosion(big = false, x, z) {
    const sp = this._spatialParams(x, z, { maxDist: big ? 105 : 78, minGain: big ? 0.18 : 0.0, panScale: 0.65 });
    if (!sp.audible) return;
    if (!this._ready(big ? 'explosionBig' : 'explosionSmall', 0.055)) return;

    const jit = 0.9 + Math.random() * 0.2;
    const dur = big ? 0.72 : 0.38;
    const g = (big ? 0.34 : 0.24) * sp.gain;
    const pan = sp.pan;

    // 1. Seismic sub impact
    this._playTone('sine', (big ? 92 : 110) * jit, 18, dur * 0.85, g, 0, { drive: true, pan });
    // 2. Warm rolling fireball body
    this._playFilteredNoise('lowpass', (big ? 740 : 940) * jit, 85, 0.85, dur, g * 0.92, 0, {
      brown: true,
      drive: true,
      reverb: big ? 0.5 : 0.32,
      pan,
    });
    // 3. Staggered debris rumble crack
    this._playFilteredNoise('bandpass', 1450 * jit, 320, 1.1, dur * 0.48, g * 0.42, 0.045, { warm: true, reverb: 0.35, pan });
  }

  playCrystalDetonate(x, z) {
    const sp = this._spatialParams(x, z, { maxDist: 96, minGain: 0.22, panScale: 0.65 });
    if (!sp.audible) return;
    if (!this._ready('crystalDetonate', 0.09)) return;

    const g = sp.gain;
    const pan = sp.pan;
    this._playTone('sine', 105, 20, 0.56, 0.30 * g, 0, { drive: true, pan });
    this._playFilteredNoise('lowpass', 1100, 140, 0.95, 0.50, 0.24 * g, 0, { brown: true, drive: true, reverb: 0.48, pan });
    // Refined, damped mineral quartz harmonics (no shrill 3.4k shriek)
    this._playTone('sine', 740, 520, 0.24, 0.075 * g, 0.01, { reverb: 0.45, pan });
    this._playTone('sine', 1110, 780, 0.22, 0.055 * g, 0.03, { reverb: 0.5, pan });
    this._playTone('sine', 1480, 960, 0.20, 0.04 * g, 0.05, { reverb: 0.5, pan });
  }

  playAlert() {
    if (!this._ready('alert', 1.2)) return;
    // Clean, restrained HUD radar ping
    this._playTone('sine', 587.33, 587.33, 0.09, 0.085, 0, { filterFreq: 1350, reverb: 0.3 });
    this._playTone('sine', 440.0, 440.0, 0.14, 0.085, 0.11, { filterFreq: 1350, reverb: 0.35 });
  }
}
