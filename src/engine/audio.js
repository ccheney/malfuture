/**
 * Procedural Web Audio Synthesizer for POSTFLESH.
 * Zero external audio assets. Uses Web Audio API with DynamicsCompressor limiter
 * and voice-throttling cooldowns for intense RTS combat.
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.volume = 0.45;
    this._lastPlayed = new Map();
  }

  /**
   * Unlock / lazily initialize AudioContext on first user gesture.
   */
  unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.18;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;

      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer(1.5);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.02);
    }
  }

  isMuted() {
    return this.muted;
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.master && this.ctx && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  _ready(tag, minIntervalSec = 0.03) {
    if (this.muted) return false;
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

  _createNoiseBuffer(seconds) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _playTone(type, freqStart, freqEnd, duration, gainPeak, delay = 0) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.008, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(t0);
    osc.stop(t0 + duration + 0.01);
  }

  _playFilteredNoise(filterType, freqStart, freqEnd, q, duration, gainPeak, delay = 0) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.01, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(t0, Math.random() * 0.5, duration + 0.02);
  }

  playClick() {
    if (!this._ready('click', 0.03)) return;
    this._playTone('triangle', 1650, 680, 0.045, 0.16);
    this._playFilteredNoise('highpass', 2400, 2400, 1.0, 0.025, 0.08);
  }

  playBuildStart() {
    if (!this._ready('buildStart', 0.06)) return;
    this._playTone('sawtooth', 180, 290, 0.09, 0.14, 0);
    this._playTone('triangle', 440, 660, 0.11, 0.12, 0.05);
    this._playFilteredNoise('bandpass', 900, 1400, 2.5, 0.07, 0.08, 0.02);
  }

  playBuildComplete() {
    if (!this._ready('buildComplete', 0.12)) return;
    this._playTone('triangle', 220, 220, 0.18, 0.16, 0);
    this._playTone('triangle', 330, 330, 0.22, 0.16, 0.07);
    this._playTone('sine', 440, 440, 0.30, 0.18, 0.14);
    this._playTone('sine', 110, 55, 0.16, 0.20, 0);
  }

  playHarvestCrunch() {
    if (!this._ready('harvestCrunch', 0.12)) return;
    const pitchJit = 0.9 + Math.random() * 0.25;
    this._playFilteredNoise('bandpass', 1500 * pitchJit, 700, 3.2, 0.11, 0.16);
    this._playTone('sine', 2100 * pitchJit, 1350 * pitchJit, 0.07, 0.08, 0);
    this._playTone('triangle', 2900 * pitchJit, 1800 * pitchJit, 0.06, 0.06, 0.02);
  }

  playUnload() {
    if (!this._ready('unload', 0.2)) return;
    this._playFilteredNoise('bandpass', 650, 280, 1.4, 0.28, 0.14, 0);
    this._playTone('sine', 523.25, 523.25, 0.10, 0.12, 0.04);
    this._playTone('sine', 659.25, 659.25, 0.10, 0.12, 0.11);
    this._playTone('sine', 783.99, 783.99, 0.16, 0.14, 0.18);
  }

  playShot(kind = 'tracer') {
    if (!this._ready(`shot_${kind}`, 0.045)) return;

    if (kind === 'prism') {
      this._playTone('sawtooth', 420, 2400, 0.09, 0.14, 0);
      this._playTone('square', 2200, 280, 0.22, 0.16, 0.04);
      this._playFilteredNoise('bandpass', 3200, 900, 2.0, 0.18, 0.14, 0.04);
    } else if (kind === 'mortar') {
      this._playTone('sine', 135, 34, 0.28, 0.28, 0);
      this._playFilteredNoise('lowpass', 780, 180, 1.2, 0.26, 0.22, 0);
    } else if (kind === 'shell') {
      this._playTone('triangle', 180, 46, 0.18, 0.24, 0);
      this._playFilteredNoise('bandpass', 1100, 320, 1.5, 0.16, 0.20, 0);
    } else if (kind === 'chem') {
      this._playFilteredNoise('bandpass', 1800, 620, 3.0, 0.14, 0.14, 0);
      this._playTone('sawtooth', 320, 160, 0.10, 0.07, 0);
    } else {
      // 'tracer' pulse rifle / autocannon
      const jit = 0.92 + Math.random() * 0.16;
      this._playTone('triangle', 520 * jit, 140, 0.065, 0.12, 0);
      this._playFilteredNoise('highpass', 1600 * jit, 900, 1.2, 0.055, 0.11, 0);
    }
  }

  playExplosion(big = false) {
    if (!this._ready(big ? 'explosionBig' : 'explosionSmall', 0.06)) return;
    const dur = big ? 0.65 : 0.34;
    const gain = big ? 0.36 : 0.24;
    this._playTone('sine', big ? 95 : 115, 22, dur * 0.85, gain, 0);
    this._playFilteredNoise('lowpass', big ? 950 : 1200, 140, 0.9, dur, gain * 0.9, 0);
    if (big) {
      this._playFilteredNoise('bandpass', 1800, 420, 1.8, 0.28, 0.16, 0.04);
    }
  }

  playCrystalDetonate() {
    if (!this._ready('crystalDetonate', 0.08)) return;
    this._playTone('sine', 125, 26, 0.55, 0.34, 0);
    this._playFilteredNoise('lowpass', 1600, 220, 1.1, 0.48, 0.26, 0);
    // Glassy crystalline shatter harmonics
    this._playTone('sine', 2400, 920, 0.24, 0.14, 0.01);
    this._playTone('triangle', 3350, 1280, 0.20, 0.11, 0.03);
    this._playTone('sawtooth', 1680, 460, 0.26, 0.10, 0.02);
  }

  playAlert() {
    if (!this._ready('alert', 1.2)) return;
    this._playTone('square', 880, 880, 0.09, 0.09, 0);
    this._playTone('square', 660, 660, 0.12, 0.09, 0.11);
  }
}
