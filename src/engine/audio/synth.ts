import { groupGain, groupWidth } from '../acoustics/clusters.js';
import {
  AIR_SHOTS,
  SFX_MANIFEST,
  NON_CRITICAL_RAPID_CUES,
  LOCAL_ONLY_EXPANSION_CUES,
  EXPANSION_CUE_COOLDOWNS,
  LOCAL_WORK_MAX_DIST,
  WORK_CUES,
  PRESERVED_CRITICAL_CUES,
  normalizeFaction,
} from './manifest.js';

import type { WorldMixer, WorldSound, Connection } from '../acoustics/mixer.js';
import type {
  RouteGainOpts,
  PlaySampleOpts,
  ActiveSfxVoice,
  SpatialParams,
  SpatialArgsOpts,
  ExpansionSfxOptions,
} from '../audio.js';
import { playExpansionSynthFallback } from '../expansionAudio.js';
import { playWave2SynthFallback } from '../wave2Audio.js';

import { clamp } from '../math.js';

/** Procedural cues and sample fallbacks share admission, routing and voice accounting with the mixer. */
export abstract class ProceduralSynth {
  abstract ctx: AudioContext | null;
  abstract localFaction: string;
  abstract noiseBuffer: AudioBuffer | null;
  abstract warmNoiseBuffer: AudioBuffer | null;
  abstract brownNoiseBuffer: AudioBuffer | null;
  abstract sfxGain: GainNode | null;
  abstract masterVolume: number;
  abstract volume: number;
  abstract muted: boolean;
  abstract unlock(): boolean;
  protected abstract _currentSynthStopFns: Array<() => void> | null;
  protected abstract _world?: WorldMixer;
  protected abstract _shedLevel: number;
  protected abstract _admitVoice(
    key: string,
    ignoreGlobalCap: boolean,
    effectiveGain: number
  ): { victim: ActiveSfxVoice | null } | null;
  protected abstract _commitAdmission(admission: { victim: ActiveSfxVoice | null }): void;
  protected abstract _effectiveGain(key: string, callGain?: number): number;
  protected abstract _factionPitch(faction: string | null | undefined): number;
  protected abstract _getSfxPriority(key: string, ignoreGlobalCap?: boolean): number;
  protected abstract _noteCoreExchange(now: number, cue?: string): void;
  protected abstract _playSample(key: string, options?: PlaySampleOpts): 'played' | 'missing' | 'blocked';
  protected abstract _ready(tag: string, minIntervalSec?: number): boolean;
  protected abstract _reserveSynthVoice(
    key: string,
    durationSec: number,
    ignoreGlobalCap?: boolean,
    callGain?: number,
    world?: WorldSound
  ): boolean;
  protected abstract _routeGain(gainNode: GainNode, options?: RouteGainOpts, cleanupNodes?: Connection[]): void;
  protected abstract _spatialParams(
    x: number | null | undefined,
    z: number | null | undefined,
    opts?: SpatialArgsOpts
  ): SpatialParams;
  protected abstract _trackSynthVoice(
    key: string,
    durationSec: number,
    meta?: Partial<Pick<ActiveSfxVoice, 'priority' | 'effectiveGain' | 'stopFn' | 'world'>>
  ): object;
  protected abstract _voiceNowSec(): number;
  protected abstract _worldParams(
    x: number | null | undefined,
    z: number | null | undefined,
    opts: SpatialArgsOpts & { heavy?: boolean; work?: boolean; width?: number; elevation?: number }
  ): SpatialParams;
  private _applySynthEnvelope(gain: GainNode, t0: number, duration: number, gainPeak: number, attack: number): void {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, gainPeak), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  }

  private _connectOptionalSynthFilter(
    ctx: AudioContext,
    source: AudioNode,
    gain: GainNode,
    t0: number,
    duration: number,
    opts: RouteGainOpts,
    defaultQ: number,
    cleanup: Connection[]
  ): void {
    if (opts.filterFreq) {
      const filt = ctx.createBiquadFilter();
      filt.type = opts.filterType || 'lowpass';
      filt.frequency.setValueAtTime(Math.max(60, opts.filterFreq), t0);
      if (opts.filterEnd) {
        filt.frequency.exponentialRampToValueAtTime(Math.max(60, opts.filterEnd), t0 + duration);
      }
      filt.Q.value = opts.q || defaultQ;
      source.connect(filt);
      filt.connect(gain);
      cleanup.push(filt);
    } else {
      source.connect(gain);
    }
  }

  private _finalizeSynthVoice(
    gain: GainNode,
    gainPeak: number,
    opts: RouteGainOpts,
    primary: AudioScheduledSourceNode,
    stopTargets: ReadonlyArray<AudioScheduledSourceNode>,
    cleanup: Connection[]
  ): void {
    this._routeGain(gain, opts, cleanup);
    if ('onended' in primary) {
      primary.onended = () => {
        for (let i = 0; i < cleanup.length; i++) {
          try {
            cleanup[i].disconnect();
          } catch {}
        }
      };
    }
    if (this._currentSynthStopFns) {
      this._currentSynthStopFns.push(() => {
        const tNow = this.ctx?.currentTime ?? 0;
        const fadeSec = 0.015;
        try {
          gain.gain.cancelScheduledValues?.(tNow);
          gain.gain.setValueAtTime?.(Math.max(0.0001, gain.gain.value ?? gainPeak), tNow);
          gain.gain.linearRampToValueAtTime?.(0.0001, tNow + fadeSec);
        } catch {}
        try {
          for (let i = 0; i < stopTargets.length; i++) {
            stopTargets[i].stop?.(tNow + fadeSec + 0.005);
          }
        } catch {
          for (let i = 0; i < stopTargets.length; i++) {
            try {
              stopTargets[i].stop?.();
            } catch {}
          }
        }
      });
    }
  }

  private _synthStart(offset: number, opts: RouteGainOpts): number {
    return this.ctx!.currentTime + offset + (opts.world?.initial.delay ?? 0);
  }

  private _playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    delay = 0,
    opts: RouteGainOpts = {}
  ): void {
    const ctx = this.ctx!;
    const t0 = this._synthStart(delay, opts);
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
    this._applySynthEnvelope(gain, t0, duration, gainPeak, attack);

    const cleanup: Connection[] = [osc];
    this._connectOptionalSynthFilter(ctx, osc, gain, t0, duration, opts, 1.0, cleanup);
    this._finalizeSynthVoice(gain, gainPeak, opts, osc, [osc], cleanup);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private _playFM(
    carrierFreq: number,
    carrierEnd: number,
    modFreq: number,
    modDepth: number,
    duration: number,
    gainPeak: number,
    delay = 0,
    opts: RouteGainOpts = {}
  ): void {
    const ctx = this.ctx!;
    const t0 = this._synthStart(delay, opts);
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
    this._applySynthEnvelope(gain, t0, duration, gainPeak, attack);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const cleanup: Connection[] = [carrier, mod, modGain];
    this._connectOptionalSynthFilter(ctx, carrier, gain, t0, duration, opts, 0.9, cleanup);
    this._finalizeSynthVoice(gain, gainPeak, opts, carrier, [mod, carrier], cleanup);
    mod.start(t0);
    carrier.start(t0);
    mod.stop(t0 + duration + 0.02);
    carrier.stop(t0 + duration + 0.02);
  }

  private _playFilteredNoise(
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    duration: number,
    gainPeak: number,
    delay = 0,
    opts: RouteGainOpts = {}
  ): void {
    const ctx = this.ctx!;
    const t0 = this._synthStart(delay, opts);
    const src = ctx.createBufferSource();
    src.buffer =
      opts.brown && this.brownNoiseBuffer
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
    this._applySynthEnvelope(gain, t0, duration, gainPeak, attack);

    const cleanup: Connection[] = [src, filter];
    src.connect(filter);
    filter.connect(gain);
    this._finalizeSynthVoice(gain, gainPeak, opts, src, [src], cleanup);
    src.start(t0, Math.random() * 0.7, duration + 0.03);
  }

  /* ==========================================================================
   * Subtle Per-Faction Procedural Accent Layers
   * ========================================================================*/

  private _playFactionAccent(
    category: 'ui' | 'select' | 'weapon' | 'explosion' | 'build',
    faction: string,
    sp: Pick<SpatialParams, 'gain' | 'pan' | 'airFreq' | 'world'> = { gain: 1, pan: 0, airFreq: 14500 }
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (category === 'weapon' || category === 'explosion') {
      // Under sustained fire the faction EQ stays, but masked secondary accents cost no voices.
      if (this._shedLevel >= 2 || (sp.world?.initial.dist ?? 0) > 48) return;
      if ((this._world?.pressure ?? 0) > 0.65 && (category === 'weapon' || !sp.world?.source.heavy)) return;
    }
    const fac = normalizeFaction(faction, this.localFaction);
    const g = sp.gain ?? 1;
    const pan = sp.pan ?? 0;
    const airFreq = sp.airFreq ?? 14500;
    const baseOpts = { pan, airFreq, world: sp.world };

    if (fac === 'ironbloom') {
      // Heavy industrial punch, metallic clank, hydraulic hiss
      if (category === 'ui' || category === 'select') {
        this._playTone('sine', 135, 78, 0.036, 0.05 * g, 0, { ...baseOpts, drive: true });
        this._playFilteredNoise('bandpass', 1100, 620, 2.2, 0.022, 0.026 * g, 0.004, { ...baseOpts, warm: true });
      } else if (category === 'weapon') {
        this._playTone('sine', 128, 48, 0.055, 0.065 * g, 0, { ...baseOpts, drive: true });
      } else if (category === 'explosion') {
        this._playTone('sine', 78, 22, 0.28, 0.14 * g, 0, { ...baseOpts, drive: true });
        this._playFilteredNoise('bandpass', 920, 280, 1.6, 0.14, 0.06 * g, 0.02, { ...baseOpts, brown: true });
      } else if (category === 'build') {
        this._playFilteredNoise('bandpass', 1850, 720, 1.8, 0.09, 0.045 * g, 0.01, { ...baseOpts, warm: true });
        this._playTone('triangle', 148, 72, 0.08, 0.07 * g, 0, { ...baseOpts, drive: true });
      }
    } else if (fac === 'glassbone') {
      // Crisp electromagnetic rail-crack & crystalline high chime
      if (category === 'ui' || category === 'select') {
        this._playTone('sine', 1180, 1560, 0.038, 0.032 * g, 0, { ...baseOpts, reverb: 0.18 });
      } else if (category === 'weapon') {
        this._playTone('triangle', 1650, 680, 0.035, 0.042 * g, 0, { ...baseOpts, filterFreq: 3800 });
        this._playFilteredNoise('highpass', 3200, 1800, 1.2, 0.018, 0.032 * g, 0, baseOpts);
      } else if (category === 'explosion') {
        this._playFM(980, 340, 260, 140, 0.16, 0.07 * g, 0.01, { ...baseOpts, filterFreq: 3800, reverb: 0.28 });
      } else if (category === 'build') {
        this._playTone('sine', 880, 1320, 0.11, 0.045 * g, 0.01, { ...baseOpts, reverb: 0.28 });
        this._playTone('sine', 1760, 1760, 0.12, 0.026 * g, 0.045, { ...baseOpts, reverb: 0.32 });
      }
    } else if (fac === 'chitin') {
      // Chitinous clicks, acidic bio-sizzle & sub-harmonic hive thrum
      if (category === 'ui' || category === 'select') {
        this._playFM(520, 290, 96, 130, 0.032, 0.045 * g, 0, { ...baseOpts, filterFreq: 1850 });
        this._playFM(780, 440, 140, 110, 0.024, 0.032 * g, 0.022, { ...baseOpts, filterFreq: 2100 });
      } else if (category === 'weapon') {
        this._playFM(480, 180, 88, 160, 0.055, 0.05 * g, 0, { ...baseOpts, filterFreq: 1700 });
        this._playFilteredNoise('bandpass', 2400, 1100, 2.4, 0.045, 0.032 * g, 0.008, { ...baseOpts, warm: true });
      } else if (category === 'explosion') {
        this._playTone('sawtooth', 68, 28, 0.24, 0.075 * g, 0, { ...baseOpts, filterFreq: 320, filterEnd: 90 });
        this._playFilteredNoise('bandpass', 1800, 620, 2.2, 0.22, 0.065 * g, 0.015, { ...baseOpts, warm: true });
      } else if (category === 'build') {
        this._playTone('sawtooth', 82, 54, 0.16, 0.06 * g, 0, { ...baseOpts, filterFreq: 480 });
        this._playFM(640, 320, 110, 140, 0.08, 0.04 * g, 0.03, { ...baseOpts, filterFreq: 1650 });
      }
    } else if (fac === 'aurelia') {
      // Aristocratic orbital crystalline fifths & clean harmonic sheen
      if (category === 'ui' || category === 'select') {
        this._playTone('sine', 1318.5, 1975.5, 0.042, 0.03 * g, 0, { ...baseOpts, reverb: 0.22 });
      } else if (category === 'weapon') {
        this._playTone('sine', 1480, 740, 0.038, 0.038 * g, 0, { ...baseOpts, filterFreq: 4200, reverb: 0.18 });
        this._playTone('triangle', 740, 520, 0.028, 0.025 * g, 0.005, baseOpts);
      } else if (category === 'explosion') {
        this._playFM(880, 220, 220, 110, 0.18, 0.065 * g, 0.008, { ...baseOpts, filterFreq: 4200, reverb: 0.32 });
      } else if (category === 'build') {
        this._playTone('sine', 659.25, 987.77, 0.11, 0.042 * g, 0.008, { ...baseOpts, reverb: 0.28 });
        this._playTone('sine', 1318.5, 1975.5, 0.13, 0.026 * g, 0.04, { ...baseOpts, reverb: 0.32 });
      }
    } else if (fac === 'rustborn') {
      // Gritty diesel torque, scrap-iron clang & sub-harmonic thump
      if (category === 'ui' || category === 'select') {
        this._playTone('triangle', 112, 64, 0.04, 0.052 * g, 0, { ...baseOpts, drive: true });
        this._playFilteredNoise('bandpass', 940, 480, 2.0, 0.026, 0.028 * g, 0.004, { ...baseOpts, warm: true });
      } else if (category === 'weapon') {
        this._playTone('sawtooth', 108, 42, 0.06, 0.062 * g, 0, { ...baseOpts, filterFreq: 680, drive: true });
      } else if (category === 'explosion') {
        this._playTone('sine', 66, 20, 0.3, 0.145 * g, 0, { ...baseOpts, drive: true });
        this._playFilteredNoise('bandpass', 780, 220, 1.5, 0.16, 0.065 * g, 0.018, { ...baseOpts, brown: true });
      } else if (category === 'build') {
        this._playFilteredNoise('bandpass', 1550, 560, 1.8, 0.1, 0.048 * g, 0.01, { ...baseOpts, warm: true });
        this._playTone('sawtooth', 124, 58, 0.09, 0.068 * g, 0, { ...baseOpts, filterFreq: 620, drive: true });
      }
    }
  }

  /* ==========================================================================
   * Tactile UI & Tactical Command Feedback (Faction-Specific)
   * ========================================================================*/

  playClick(faction = this.localFaction): void {
    if (!this._ready('click', 0.03)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const res = this._playSample('click', { airFreq: 14500, faction: fac, ignoreGlobalCap: true });
    if (res !== 'missing') return;
    if (!this._reserveSynthVoice('click', 0.03, true)) return;
    const pm = this._factionPitch(fac);
    this._playFilteredNoise('bandpass', 1650 * pm, 1250 * pm, 1.1, 0.012, 0.06, 0, { warm: true, faction: fac });
    this._playTone('sine', 280 * pm, 125 * pm, 0.018, 0.09, 0, { faction: fac });
  }

  playSelect(faction = this.localFaction): void {
    if (!this._ready('select', 0.05)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const res = this._playSample('select', { airFreq: 14500, faction: fac, ignoreGlobalCap: true });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice('select', 0.06, true)) return;
    this._playFactionAccent('select', fac);
    if (res !== 'missing') return;
    const pm = this._factionPitch(fac);
    this._playFilteredNoise('bandpass', 1450 * pm, 1050 * pm, 1.0, 0.009, 0.035, 0, { warm: true, faction: fac });
    this._playTone('sine', 310 * pm, 310 * pm, 0.046, 0.075, 0, { filterFreq: 1400, faction: fac });
    this._playTone('sine', 465 * pm, 465 * pm, 0.046, 0.045, 0.01, { filterFreq: 1400, faction: fac });
  }

  playOrder(kind = 'move', faction = this.localFaction): void {
    if (!this._ready('order', 0.06)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const key = kind === 'attack' ? 'order_attack' : 'order_move';
    const res = this._playSample(key, { airFreq: 14500, faction: fac, ignoreGlobalCap: true });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice(key, 0.1, true)) return;
    this._playFactionAccent('ui', fac);
    if (res !== 'missing') return;
    const pm = this._factionPitch(fac);
    if (kind === 'attack') {
      this._playTone('sine', 95 * pm, 58 * pm, 0.045, 0.11, 0, { drive: true, faction: fac });
      this._playTone('triangle', 195 * pm, 260 * pm, 0.055, 0.09, 0.008, { filterFreq: 950, faction: fac });
      this._playTone('sine', 390 * pm, 390 * pm, 0.05, 0.055, 0.042, { filterFreq: 1200, faction: fac });
    } else {
      this._playTone('sine', 360 * pm, 360 * pm, 0.038, 0.068, 0, { attack: 0.004, faction: fac });
      this._playTone('sine', 480 * pm, 480 * pm, 0.045, 0.062, 0.028, { attack: 0.004, faction: fac });
    }
  }

  playTestPing(faction = this.localFaction): void {
    this.unlock();
    if (!this._ready('testPing', 0.05)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    if (
      this._playSample('select', { gain: 0.85, airFreq: 14500, reverb: 0.25, faction: fac, ignoreGlobalCap: true }) !==
      'missing'
    )
      return;
    if (!this._reserveSynthVoice('select', 0.28, true)) return;
    const pm = this._factionPitch(fac);
    this._playTone('sine', 110 * pm, 52 * pm, 0.14, 0.16, 0, { drive: true, faction: fac });
    this._playTone('triangle', 330 * pm, 330 * pm, 0.18, 0.09, 0.01, { filterFreq: 1400, reverb: 0.35, faction: fac });
    this._playTone('sine', 495 * pm, 495 * pm, 0.22, 0.08, 0.06, { reverb: 0.45, faction: fac });
  }

  /* ==========================================================================
   * Economy, Construction, Units & Commander Progression Audio
   * ========================================================================*/

  private _parseFactionSpatialArgs(
    a?: number | string,
    b?: number,
    c?: string | number
  ): { x: number | undefined; z: number | undefined; faction: string } {
    if (typeof a === 'number') {
      return { x: a, z: b, faction: normalizeFaction(c, this.localFaction) };
    }
    return { faction: normalizeFaction(a, this.localFaction), x: b, z: typeof c === 'number' ? c : undefined };
  }

  private _prepareBuildCue(
    cueKey: string,
    durationSec: number,
    faction: string,
    sp: SpatialParams,
    res: 'played' | 'blocked' | 'missing'
  ): boolean {
    if (res === 'blocked') return false;
    if (res === 'missing' && !this._reserveSynthVoice(cueKey, durationSec, true, sp.gain)) return false;
    this._playFactionAccent('build', faction, sp);
    return res === 'missing';
  }

  playBuildStart(a?: number | string, b?: number, c?: string | number): void {
    const { faction, x, z } = this._parseFactionSpatialArgs(a, b, c);
    const sp = this._spatialParams(x, z, { maxDist: 92, minGain: 0.45, panScale: 0.55 });
    if (!this._ready('buildStart', 0.06)) return;
    const res = this._playSample('build_start', {
      gain: sp.gain,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
      ignoreGlobalCap: true,
    });
    if (!this._prepareBuildCue('build_start', 0.12, faction, sp, res)) return;
    const pm = this._factionPitch(faction);
    const g = sp.gain;
    this._playTone('sine', 115 * pm, 46 * pm, 0.09, 0.18 * g, 0, {
      drive: true,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
    this._playFilteredNoise('bandpass', 780 * pm, 340 * pm, 1.0, 0.075, 0.085 * g, 0.01, {
      warm: true,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
    this._playTone('triangle', 165 * pm, 245 * pm, 0.095, 0.085 * g, 0.025, {
      filterFreq: 750,
      reverb: 0.2,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
  }

  playBuildComplete(a?: number | string, b?: number, c?: string | number): void {
    const { faction, x, z } = this._parseFactionSpatialArgs(a, b, c);
    const sp = this._spatialParams(x, z, { maxDist: 105, minGain: 0.55, panScale: 0.5 });
    if (!this._ready('buildComplete', 0.12)) return;
    const res = this._playSample('build_complete', {
      gain: sp.gain,
      pan: sp.pan,
      airFreq: sp.airFreq,
      reverb: 0.18,
      faction,
      ignoreGlobalCap: true,
    });
    if (!this._prepareBuildCue('build_complete', 0.48, faction, sp, res)) return;
    const pm = this._factionPitch(faction);
    const g = sp.gain;
    this._playTone('sine', 96 * pm, 36 * pm, 0.18, 0.22 * g, 0, {
      drive: true,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
    this._playFilteredNoise('lowpass', 620, 160, 1.0, 0.15, 0.1 * g, 0, {
      brown: true,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
    this._playTone('triangle', 220 * pm, 220 * pm, 0.26, 0.1 * g, 0.025, {
      filterFreq: 1250,
      filterEnd: 520,
      reverb: 0.4,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
    this._playTone('triangle', 330 * pm, 330 * pm, 0.28, 0.095 * g, 0.075, {
      detune: 5,
      filterFreq: 1250,
      filterEnd: 520,
      reverb: 0.45,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
    this._playTone('sine', 440 * pm, 440 * pm, 0.34, 0.1 * g, 0.13, {
      reverb: 0.5,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
  }

  playUnitReady(a?: number | string, b?: number, c?: string | number): void {
    const { faction, x, z } = this._parseFactionSpatialArgs(a, b, c);
    const sp = this._spatialParams(x, z, { maxDist: 96, minGain: 0.55, panScale: 0.5 });
    if (!this._ready('unitReady', 0.15)) return;
    const res = this._playSample('promote', {
      gain: 0.72 * sp.gain,
      pan: sp.pan,
      airFreq: sp.airFreq,
      reverb: 0.16,
      faction,
      ignoreGlobalCap: true,
    });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice('promote', 0.25, true, 0.72 * sp.gain)) return;
    this._playFactionAccent('build', faction, sp);
    if (res !== 'missing') return;
    const pm = this._factionPitch(faction);
    const g = sp.gain;
    this._playTone('triangle', 260 * pm, 390 * pm, 0.12, 0.09 * g, 0, {
      filterFreq: 1400,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
    this._playTone('sine', 520 * pm, 520 * pm, 0.18, 0.08 * g, 0.06, {
      reverb: 0.3,
      pan: sp.pan,
      airFreq: sp.airFreq,
      faction,
    });
  }

  playResearchComplete(faction = this.localFaction): void {
    if (!this._ready('researchComplete', 0.15)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const res = this._playSample('research_complete', {
      airFreq: 14500,
      reverb: 0.2,
      faction: fac,
      ignoreGlobalCap: true,
    });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice('research_complete', 0.45, true)) return;
    this._playFactionAccent('build', fac);
    if (res !== 'missing') return;
    const pm = this._factionPitch(fac);
    this._playTone('sine', 293.66 * pm, 293.66 * pm, 0.2, 0.095, 0, { filterFreq: 1900, reverb: 0.35, faction: fac });
    this._playTone('sine', 440 * pm, 440 * pm, 0.22, 0.095, 0.07, { filterFreq: 1900, reverb: 0.4, faction: fac });
    this._playFM(587.33 * pm, 587.33 * pm, 293.66 * pm, 90, 0.3, 0.09, 0.14, {
      filterFreq: 1900,
      reverb: 0.5,
      faction: fac,
    });
  }

  playPromote(faction = this.localFaction): void {
    if (!this._ready('promote', 0.18)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    if (this._playSample('promote', { airFreq: 14500, reverb: 0.2, faction: fac, ignoreGlobalCap: true }) !== 'missing')
      return;
    if (!this._reserveSynthVoice('promote', 0.38, true)) return;
    const pm = this._factionPitch(fac);
    this._playTone('sine', 98 * pm, 49 * pm, 0.14, 0.16, 0, { drive: true, faction: fac });
    this._playTone('triangle', 261.63 * pm, 261.63 * pm, 0.18, 0.1, 0.02, {
      filterFreq: 1100,
      reverb: 0.35,
      faction: fac,
    });
    this._playTone('triangle', 392.0 * pm, 392.0 * pm, 0.28, 0.11, 0.1, {
      detune: 6,
      filterFreq: 1350,
      reverb: 0.45,
      faction: fac,
    });
  }

  playReconSweep(faction = this.localFaction): void {
    if (!this._ready('reconSweep', 0.25)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    if (
      this._playSample('recon_sweep', { airFreq: 14500, reverb: 0.22, faction: fac, ignoreGlobalCap: true }) !==
      'missing'
    )
      return;
    if (!this._reserveSynthVoice('recon_sweep', 0.4, true)) return;
    const pm = this._factionPitch(fac);
    this._playTone('sine', 520 * pm, 515 * pm, 0.38, 0.1, 0.02, { attack: 0.015, reverb: 0.5, faction: fac });
    this._playFilteredNoise('bandpass', 900 * pm, 1600 * pm, 1.4, 0.28, 0.055, 0, {
      warm: true,
      reverb: 0.35,
      faction: fac,
    });
  }

  playPower(kind = 'recon', x?: number | string, z?: number, faction = this.localFaction): void {
    let wx: number | undefined = typeof x === 'number' ? x : undefined;
    const wz = z;
    let fac = faction;
    if (typeof x === 'string') {
      fac = x;
      wx = undefined;
    }
    fac = normalizeFaction(fac, this.localFaction);
    const k = String(kind || 'recon').toLowerCase();

    if (k === 'recon' || k === 'recon_sweep') {
      this.playReconSweep(fac);
      return;
    }
    if (k === 'emp' || k === 'emp_pulse') {
      this.playEmpShockwave(true, wx, wz, fac);
      return;
    }
    if (!this._ready(`power_${k}`, 0.25)) return;

    const sp = this._worldParams(wx, wz, { maxDist: 210, minGain: 0.78, heavy: true });
    const pm = this._factionPitch(fac);
    const g = sp.gain;

    // Catalyst Strike / Orbital / Superweapon discharge
    const res = this._playSample('crystal_detonate', {
      ...sp,
      gain: 0.9 * g,
      rate: k.includes('catalyst') ? 0.88 : 1.0,
      reverb: 0.35,
      faction: fac,
      ignoreGlobalCap: true,
    });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice('crystal_detonate', 0.65, true, 0.9 * g, sp.world)) return;
    this._playTone('sine', 160 * pm, 24, 0.65, 0.26 * g, 0, {
      drive: true,
      reverb: 0.45,
      ...sp,
      faction: fac,
    });
    this._playFM(680 * pm, 140 * pm, 120 * pm, 260, 0.48, 0.14 * g, 0.02, {
      filterFreq: 2400,
      reverb: 0.5,
      ...sp,
      faction: fac,
    });
    this._playFactionAccent('explosion', fac, sp);
  }

  playHarvestCrunch(x?: number, z?: number, faction: string | null = null): void {
    const sp = this._worldParams(x, z, { maxDist: 24, nonCritical: true, work: true });
    if (!sp.audible) return;
    if (!this._ready('harvestCrunch', 4.5)) return;

    const res = this._playSample('harvest', { ...sp, faction });
    if (res !== 'missing') return;
    if (!this._reserveSynthVoice('harvest', 0.14, false, sp.gain, sp.world)) return;

    const jit = 0.88 + Math.random() * 0.24;
    const g = 0.32 * sp.gain;
    const optsBrown: RouteGainOpts = { brown: true, ...sp, faction };
    const optsWarm: RouteGainOpts = { warm: true, ...sp, faction };

    this._playTone('sine', 78 * jit, 46 * jit, 0.09, 0.065 * g, 0, { ...sp, faction });
    this._playFilteredNoise('bandpass', 320 * jit, 240, 0.85, 0.044, 0.07 * g, 0.0, optsBrown);
    this._playFilteredNoise('bandpass', 560 * jit, 380, 0.85, 0.036, 0.06 * g, 0.045, optsWarm);
    this._playFilteredNoise('bandpass', 820 * jit, 520, 0.85, 0.03, 0.048 * g, 0.095, optsWarm);
    this._playTone('triangle', 165 * jit, 95, 0.048, 0.03 * g, 0.075, {
      filterFreq: 420,
      ...sp,
      faction,
    });
  }

  playUnload(x?: number, z?: number, faction: string | null = null): void {
    const sp = this._worldParams(x, z, { maxDist: 28, work: true, nonCritical: true });
    if (!sp.audible) return;
    if (!this._ready('unload', 3.25)) return;

    const res = this._playSample('unload', { ...sp, faction });
    if (res !== 'missing') return;
    if (!this._reserveSynthVoice('unload', 0.36, false, sp.gain, sp.world)) return;

    const g = 0.32 * sp.gain;
    this._playFilteredNoise('lowpass', 520, 150, 0.9, 0.36, 0.11 * g, 0, {
      brown: true,
      ...sp,
      faction,
    });
    this._playTone('sine', 110, 48, 0.12, 0.09 * g, 0.01, { drive: true, ...sp, faction });
    this._playTone('sine', 293.66, 293.66, 0.14, 0.055 * g, 0.08, {
      filterFreq: 1200,
      reverb: 0.25,
      ...sp,
      faction,
    });
    this._playTone('triangle', 440, 440, 0.18, 0.05 * g, 0.16, {
      filterFreq: 1200,
      reverb: 0.3,
      ...sp,
      faction,
    });
  }

  /* ==========================================================================
   * Spatialized Combat Weapons, Drone Swarms, EMP, Collapses & Craters
   * ========================================================================*/

  playWeapon(kind = 'tracer', x?: number, z?: number, faction: string | null = this.localFaction, count = 1): void {
    this.playShot(kind, x, z, faction, count);
  }

  playShot(kind = 'tracer', x?: number, z?: number, faction: string | null = null, count = 1): void {
    if (kind === 'artillery') kind = 'mortar';
    if (kind === 'emp' || kind === 'emp_pulse') {
      this.playEmpShockwave(kind === 'emp_pulse', x, z, faction);
      return;
    }

    const fac = faction ? normalizeFaction(faction, this.localFaction) : null;
    const isHeavy = kind === 'rail' || kind === 'prism' || kind === 'mortar' || kind === 'shell';
    const launch = kind === 'sam' || kind === 'interceptor';
    const airburst = kind === 'airburst';
    const maxDist = isHeavy ? 150 : 70;
    const sp = this._worldParams(x, z, {
      maxDist,
      heavy: isHeavy,
      width: groupWidth(count),
      elevation: airburst || kind === 'gunship' ? 7 : 0,
      nonCritical: true,
    });
    if (!sp.audible) return;
    const side = sp.pan < -0.18 ? -1 : sp.pan > 0.18 ? 1 : 0;
    if (!this._ready(`shot_${side}_${kind}_${fac || 'n'}`, kind === 'tracer' ? 0.045 : 0.06)) return;

    const air = Object.hasOwn(AIR_SHOTS, kind) ? AIR_SHOTS[kind] : undefined;
    const bio = kind === 'chem' || kind === 'acid' || kind === 'bio';
    const sampleKey =
      air?.sample ?? (bio ? 'shot_flame' : SFX_MANIFEST[`shot_${kind}`] ? `shot_${kind}` : 'shot_tracer');
    const rate = air?.rate ?? (bio ? 1.25 : 1);
    const g = sp.gain * (airburst ? 0.77 : 1) * groupGain(count);
    const res = this._playSample(sampleKey, {
      ...sp,
      gain: g,
      rate,
      reverb: launch ? 0.24 : isHeavy || airburst ? 0.16 : 0.05,
      faction: fac,
    });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice(sampleKey, isHeavy || launch ? 0.3 : 0.18, false, g, sp.world))
      return;
    if (fac) {
      this._playFactionAccent('weapon', fac, { ...sp, gain: g * 0.75 });
    }
    if (res !== 'missing') return;

    const pm = fac ? this._factionPitch(fac) : 1.0;
    const jit = (0.92 + Math.random() * 0.16) * pm;

    if (kind === 'prism' || kind === 'city_beam') {
      this._playTone('triangle', 160 * pm, 480 * pm, 0.075, 0.09 * g, 0, {
        filterFreq: 1400,
        ...sp,
        faction: fac,
      });
      this._playTone('sine', 130 * pm, 32, 0.2, 0.22 * g, 0.02, { drive: true, ...sp, faction: fac });
      this._playFM(640 * jit, 190 * pm, 180 * pm, 160, 0.24, 0.12 * g, 0.025, {
        filterFreq: 2200,
        reverb: 0.42,
        ...sp,
        faction: fac,
      });
      this._playFilteredNoise('bandpass', 1800 * pm, 520, 1.3, 0.16, 0.09 * g, 0.025, {
        warm: true,
        reverb: 0.35,
        ...sp,
        faction: fac,
      });
    } else if (kind === 'rail') {
      this._playFilteredNoise('highpass', 2400 * pm, 750, 0.9, 0.014, 0.18 * g, 0, { ...sp, faction: fac });
      this._playTone('sine', 120 * pm, 22, 0.28, 0.28 * g, 0.01, { drive: true, ...sp, faction: fac });
      this._playFM(240 * jit, 58, 95, 220, 0.24, 0.18 * g, 0.015, {
        filterFreq: 1900,
        drive: true,
        reverb: 0.45,
        ...sp,
        faction: fac,
      });
      this._playFilteredNoise('lowpass', 1350, 160, 1.0, 0.26, 0.2 * g, 0.02, {
        warm: true,
        drive: true,
        reverb: 0.48,
        ...sp,
        faction: fac,
      });
    } else if (kind === 'swarm') {
      for (let i = 0; i < 4; i++) {
        const d = i * 0.044;
        this._playTone('sine', 165 * jit, 74, 0.032, 0.065 * g, d, { ...sp, faction: fac });
      }
      this._playFilteredNoise('bandpass', 360 * jit, 680 * jit, 0.9, 0.22, 0.1 * g, 0.01, {
        warm: true,
        reverb: 0.25,
        ...sp,
        faction: fac,
      });
    } else if (kind === 'missile' || launch) {
      const pitch = jit * rate;
      this._playTone('sine', 150 * pitch, 62, 0.06, 0.12 * g, 0, { drive: true, ...sp, faction: fac });
      this._playFilteredNoise('bandpass', 420 * pitch, 1280 * pitch, 0.85, 0.22 / rate, 0.13 * g, 0.01, {
        warm: true,
        reverb: 0.25,
        ...sp,
        faction: fac,
      });
    } else if (airburst) {
      const opts = { ...sp, faction: fac, reverb: 0.19 };
      this._playFilteredNoise('highpass', 2650 * jit, 780, 1.1, 0.094, 0.14 * g, 0, opts);
      this._playTone('triangle', 420 * jit, 70, 0.12, 0.12 * g, 0.016, opts);
    } else if (kind === 'flame') {
      this._playTone('sine', 76 * jit, 48, 0.18, 0.08 * g, 0, { drive: true, ...sp, faction: fac });
      this._playFilteredNoise('lowpass', 660 * jit, 240, 0.9, 0.22, 0.15 * g, 0, {
        brown: true,
        reverb: 0.2,
        ...sp,
        faction: fac,
      });
    } else if (kind === 'mortar') {
      this._playTone('sine', 98 * jit, 24, 0.3, 0.26 * g, 0, { drive: true, reverb: 0.35, ...sp, faction: fac });
      this._playTone('triangle', 210 * jit, 120, 0.12, 0.11 * g, 0.01, { filterFreq: 680, ...sp, faction: fac });
      this._playFilteredNoise('lowpass', 680, 140, 0.95, 0.26, 0.2 * g, 0, {
        brown: true,
        drive: true,
        reverb: 0.4,
        ...sp,
        faction: fac,
      });
    } else if (kind === 'shell') {
      this._playTone('sine', 140 * jit, 30, 0.2, 0.24 * g, 0, { drive: true, ...sp, faction: fac });
      this._playFM(240 * jit, 95, 140, 110, 0.08, 0.1 * g, 0, { filterFreq: 900, ...sp, faction: fac });
      this._playFilteredNoise('lowpass', 880 * jit, 115, 1.0, 0.24, 0.19 * g, 0, {
        warm: true,
        drive: true,
        reverb: 0.32,
        ...sp,
        faction: fac,
      });
    } else if (kind === 'chem' || kind === 'acid' || kind === 'bio') {
      this._playFilteredNoise('bandpass', 980 * jit, 420, 1.0, 0.15, 0.1 * g, 0, {
        warm: true,
        ...sp,
        faction: fac,
      });
    } else {
      this._playTone('sine', 185 * jit * rate, 52, 0.042, 0.1 * g, 0, { drive: true, ...sp, faction: fac });
      this._playFilteredNoise('bandpass', 1450 * jit, 420, 0.85, 0.024, 0.095 * g, 0, {
        warm: true,
        ...sp,
        faction: fac,
      });
    }
  }

  playEmpShockwave(big = false, x?: number, z?: number, faction: string | null = null): void {
    const fac = faction ? normalizeFaction(faction, this.localFaction) : null;
    const sp = this._worldParams(x, z, { maxDist: big ? 164 : 84, heavy: big });
    if (!sp.audible) return;
    if (!this._ready(big ? 'empBig' : 'empSmall', 0.08)) return;

    const res = this._playSample('emp_shockwave', {
      ...sp,
      rate: big ? 0.92 : 1.08,
      reverb: big ? 0.28 : 0.15,
      faction: fac,
    });
    if (res !== 'missing') return;
    if (!this._reserveSynthVoice('emp_shockwave', big ? 0.45 : 0.28, false, sp.gain, sp.world)) return;

    const pm = fac ? this._factionPitch(fac) : 1.0;
    const g = sp.gain;
    this._playTone('sine', (big ? 130 : 155) * pm, 22, big ? 0.44 : 0.28, (big ? 0.3 : 0.22) * g, 0, {
      drive: true,
      reverb: 0.4,
      ...sp,
      faction: fac,
    });
    this._playTone('triangle', (big ? 820 : 680) * pm, 85, big ? 0.36 : 0.24, 0.11 * g, 0.01, {
      filterType: 'lowpass',
      filterFreq: 1450,
      filterEnd: 240,
      reverb: 0.45,
      ...sp,
      faction: fac,
    });
    this._playFilteredNoise('bandpass', 1800, 700, 1.2, big ? 0.24 : 0.15, 0.09 * g, 0.015, {
      warm: true,
      reverb: 0.35,
      ...sp,
      faction: fac,
    });
  }

  playExplosion(
    bigOrKind: boolean | number | string = false,
    x?: number,
    z?: number,
    faction: string | null = null,
    count = 1
  ): void {
    let big = false;
    let blastKind = 'default';
    if (typeof bigOrKind === 'boolean') {
      big = bigOrKind;
    } else if (typeof bigOrKind === 'number') {
      big = bigOrKind >= 1.4;
    } else if (typeof bigOrKind === 'string') {
      blastKind = bigOrKind.toLowerCase();
      if (blastKind === 'crystal_vitrix' || blastKind === 'crystal') {
        this.playCrystalDetonate(x, z, faction);
        return;
      }
      if (blastKind === 'emp_plasma' || blastKind === 'emp') {
        this.playEmpShockwave(true, x, z, faction);
        return;
      }
      if (blastKind === 'building_collapse') {
        this.playBuildingCollapse(x, z, faction);
        return;
      }
      big =
        blastKind === 'big' ||
        blastKind === 'massive' ||
        blastKind === 'heavy_armor' ||
        blastKind === 'fuel_thermobaric' ||
        blastKind === 'air_impact' ||
        blastKind === 'large';
    }

    const fac = faction ? normalizeFaction(faction, this.localFaction) : null;
    const sp = this._worldParams(x, z, {
      maxDist: big ? 196 : 88,
      heavy: big,
      width: groupWidth(count),
      elevation: blastKind === 'air_crash' ? 8 : 0,
    });
    if (!sp.audible) return;
    const hit = blastKind === 'armor_hit';
    const expKey = hit ? 'impact_armor' : big ? 'explosion_big' : 'explosion_small';
    if (!this._ready(expKey + (sp.pan < 0 ? 'L' : 'R'), hit ? 0.082 : 0.055)) return;
    sp.gain *= groupGain(count);

    const res = this._playSample(expKey, {
      ...sp,
      reverb: big ? 0.25 : 0.14,
      faction: fac,
    });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice(expKey, big ? 0.72 : 0.38, false, sp.gain, sp.world)) return;
    // Wind the turbine down between the initial rupture and the separate
    // ground impact. Share the explosion's spatialization and voice budget.
    if (blastKind === 'air_crash' && this._shedLevel < 2) {
      const options = { ...sp, faction: fac, reverb: 0.24 };
      this._playTone('triangle', 1130, 89, 1.06, 0.066 * sp.gain, 0.035, {
        ...options,
        filterFreq: 3300,
        filterEnd: 450,
      });
      this._playFilteredNoise('bandpass', 2700, 310, 2.4, 1.08, 0.095 * sp.gain, 0.04, options);
    }
    if (fac && !hit) {
      this._playFactionAccent('explosion', fac, { ...sp, gain: sp.gain * (big ? 0.85 : 0.55) });
    }
    if (res !== 'missing') return;

    const pm = fac ? this._factionPitch(fac) : 1.0;
    const jit = (0.9 + Math.random() * 0.2) * pm;
    const dur = hit ? 0.25 : big ? 0.72 : 0.38;
    const g = (hit ? 0.14 : big ? 0.34 : 0.24) * sp.gain;

    this._playTone('sine', (big ? 92 : 110) * jit, 18, dur * 0.85, g, 0, { drive: true, ...sp, faction: fac });
    this._playFilteredNoise('lowpass', (big ? 740 : 940) * jit, 85, 0.85, dur, g * 0.92, 0, {
      brown: true,
      drive: true,
      reverb: big ? 0.5 : 0.32,
      ...sp,
      faction: fac,
    });
    this._playFilteredNoise('bandpass', 1450 * jit, 320, 1.1, dur * 0.48, g * 0.42, 0.045, {
      warm: true,
      reverb: 0.35,
      ...sp,
      faction: fac,
    });
  }

  playCrystalDetonate(x?: number, z?: number, faction: string | null = null): void {
    const fac = faction ? normalizeFaction(faction, this.localFaction) : null;
    const sp = this._worldParams(x, z, { maxDist: 190, heavy: true });
    if (!sp.audible) return;
    if (!this._ready('crystalDetonate', 0.09)) return;

    const res = this._playSample('crystal_detonate', {
      ...sp,
      reverb: 0.28,
      faction: fac,
    });
    if (res !== 'missing') return;
    if (!this._reserveSynthVoice('crystal_detonate', 0.56, false, sp.gain, sp.world)) return;

    const g = sp.gain;
    this._playTone('sine', 105, 20, 0.56, 0.3 * g, 0, { drive: true, ...sp, faction: fac });
    this._playFilteredNoise('lowpass', 1100, 140, 0.95, 0.5, 0.24 * g, 0, {
      brown: true,
      drive: true,
      reverb: 0.48,
      ...sp,
      faction: fac,
    });
    this._playTone('sine', 740, 520, 0.24, 0.075 * g, 0.01, { reverb: 0.45, ...sp, faction: fac });
    this._playTone('sine', 1110, 780, 0.22, 0.055 * g, 0.03, { reverb: 0.5, ...sp, faction: fac });
    this._playTone('sine', 1480, 960, 0.2, 0.04 * g, 0.05, { reverb: 0.5, ...sp, faction: fac });
  }

  playDroneLaunch(a?: number | string, b?: number, c?: string | number): void {
    const { faction, x, z } = this._parseFactionSpatialArgs(a, b, c);
    const sp = this._worldParams(x, z, { maxDist: 72, elevation: 3, nonCritical: true });
    if (!sp.audible) return;
    if (!this._ready(`droneLaunch_${faction}`, 0.14)) return;
    if (!this._reserveSynthVoice('drone_launch', 0.22, false, sp.gain, sp.world)) return;

    const g = sp.gain;
    const opts: RouteGainOpts = { ...sp, faction };
    if (faction === 'ironbloom') {
      // Heavy pneumatic launch bay + turbine spool
      this._playFilteredNoise('bandpass', 1100, 420, 1.5, 0.12, 0.08 * g, 0, { ...opts, warm: true });
      this._playTone('sawtooth', 140, 340, 0.18, 0.07 * g, 0.015, { ...opts, filterFreq: 860, drive: true });
      this._playTone('sine', 92, 48, 0.09, 0.1 * g, 0, { ...opts, drive: true });
    } else if (faction === 'glassbone') {
      // Sleek electromagnetic rail-catapult zip + crystalline shimmer
      this._playFM(520, 1480, 260, 180, 0.16, 0.075 * g, 0, { ...opts, filterFreq: 3400, reverb: 0.22 });
      this._playTone('sine', 1240, 1860, 0.12, 0.045 * g, 0.02, { ...opts, reverb: 0.25 });
    } else if (faction === 'aurelia') {
      // Aristocratic orbital grav-catapult ascent + crisp harmonic chime
      this._playFM(660, 1760, 330, 140, 0.17, 0.068 * g, 0, { ...opts, filterFreq: 4000, reverb: 0.26 });
      this._playTone('sine', 1318.5, 1975.5, 0.13, 0.04 * g, 0.02, { ...opts, reverb: 0.28 });
    } else if (faction === 'rustborn') {
      // Diesel pneumatic kick + gritty scrap-rotor spool-up
      this._playFilteredNoise('bandpass', 920, 360, 1.6, 0.14, 0.08 * g, 0, { ...opts, warm: true });
      this._playTone('sawtooth', 110, 265, 0.19, 0.075 * g, 0.01, { ...opts, filterFreq: 720, drive: true });
      this._playTone('sine', 76, 38, 0.1, 0.105 * g, 0, { ...opts, drive: true });
    } else {
      // Chitin organic swarm burst: chittering wings + resonant bio-buzz
      this._playFM(280, 620, 74, 210, 0.19, 0.08 * g, 0, { ...opts, filterFreq: 1650 });
      this._playFilteredNoise('bandpass', 2200, 1300, 2.4, 0.14, 0.055 * g, 0.01, { ...opts, warm: true });
      this._playTone('triangle', 460, 310, 0.06, 0.05 * g, 0.04, opts);
    }
  }

  playDroneReturn(a?: number | string, b?: number, c?: string | number): void {
    const { faction, x, z } = this._parseFactionSpatialArgs(a, b, c);
    const sp = this._worldParams(x, z, { maxDist: 64, minGain: 0.0, nonCritical: true });
    if (!sp.audible) return;
    if (!this._ready(`droneReturn_${faction}`, 0.16)) return;
    if (!this._reserveSynthVoice('drone_return', 0.16, false, sp.gain, sp.world)) return;

    const g = sp.gain;
    const opts: RouteGainOpts = { ...sp, faction };
    if (faction === 'ironbloom') {
      // Metallic bay clamp + hydraulic hiss down
      this._playTone('triangle', 320, 110, 0.11, 0.065 * g, 0, { ...opts, filterFreq: 900, drive: true });
      this._playFilteredNoise('bandpass', 950, 320, 1.8, 0.07, 0.048 * g, 0.03, { ...opts, warm: true });
    } else if (faction === 'glassbone') {
      // Precision mag-dock descent chime
      this._playTone('sine', 1320, 780, 0.11, 0.045 * g, 0, { ...opts, reverb: 0.2 });
      this._playTone('sine', 880, 660, 0.08, 0.038 * g, 0.045, { ...opts, reverb: 0.2 });
    } else if (faction === 'aurelia') {
      // Crisp orbital mag-clamp harmonic descent
      this._playTone('sine', 1568, 987.77, 0.11, 0.042 * g, 0, { ...opts, reverb: 0.24 });
      this._playTone('sine', 987.77, 659.25, 0.08, 0.035 * g, 0.045, { ...opts, reverb: 0.24 });
    } else if (faction === 'rustborn') {
      // Heavy mechanical latch clunk + diesel vent down
      this._playTone('sawtooth', 240, 82, 0.12, 0.068 * g, 0, { ...opts, filterFreq: 760, drive: true });
      this._playFilteredNoise('bandpass', 820, 260, 1.7, 0.08, 0.05 * g, 0.025, { ...opts, warm: true });
    } else {
      // Chitin hive re-docking slurp & click
      this._playFM(520, 210, 62, 140, 0.12, 0.06 * g, 0, { ...opts, filterFreq: 1350 });
      this._playTone('sine', 180, 95, 0.08, 0.055 * g, 0.04, opts);
    }
  }

  playBuildingCollapse(x?: number, z?: number, faction: string | null = null): void {
    const sp = this._worldParams(x, z, { maxDist: 190, heavy: true });
    if (!sp.audible) return;
    if (!this._ready('buildingCollapse', 0.18)) return;

    const g = sp.gain;
    const opts: RouteGainOpts = { ...sp, faction };
    // Deep structural steel groan + cascading rubble crash
    const res = this._playSample('explosion_big', {
      ...sp,
      gain: 0.65 * g,
      rate: 0.74,
      reverb: 0.34,
      faction,
    });
    if (res === 'blocked') return;
    if (res === 'missing' && !this._reserveSynthVoice('explosion_big', 0.82, false, 0.65 * g, sp.world)) return;
    this._playTone('sine', 74, 19, 0.78, 0.26 * g, 0, { ...opts, drive: true, reverb: 0.35 });
    this._playFilteredNoise('lowpass', 580, 95, 0.85, 0.82, 0.24 * g, 0.02, {
      ...opts,
      brown: true,
      drive: true,
      reverb: 0.45,
    });
    this._playFilteredNoise('bandpass', 1320, 290, 1.2, 0.46, 0.11 * g, 0.12, { ...opts, warm: true, reverb: 0.35 });
    this._playFM(165, 62, 48, 95, 0.36, 0.08 * g, 0.04, { ...opts, filterFreq: 640 });
  }

  playCraterImpact(x?: number, z?: number, size = 1.0, faction: string | null = null): void {
    const scale = clamp(Number(size) || 1.0, 0.6, 2.5);
    const sp = this._worldParams(x, z, { maxDist: 110, heavy: true, nonCritical: true });
    if (!sp.audible) return;
    if (!this._ready('craterImpact', 0.1)) return;
    if (!this._reserveSynthVoice('crater_impact', 0.42, false, sp.gain, sp.world)) return;

    const g = sp.gain * clamp(0.75 + scale * 0.22, 0.75, 1.25);
    const opts: RouteGainOpts = { ...sp, faction };
    // Earth-shaking seismic thud + shattered concrete/asphalt scatter
    this._playTone('sine', 86 / Math.sqrt(scale), 18, 0.42 * Math.sqrt(scale), 0.28 * g, 0, {
      ...opts,
      drive: true,
      reverb: 0.32,
    });
    this._playFilteredNoise('lowpass', 660, 110, 0.9, 0.36, 0.18 * g, 0.01, {
      ...opts,
      brown: true,
      drive: true,
      reverb: 0.35,
    });
    this._playFilteredNoise('bandpass', 1650, 480, 1.3, 0.2, 0.075 * g, 0.05, { ...opts, warm: true });
  }

  playRadarPing(kind = 'enemy', faction = this.localFaction): void {
    const k = String(kind || 'enemy').toLowerCase();
    const fac = normalizeFaction(faction, this.localFaction);
    const minInt = k === 'jump' || k === 'lock' ? 0.12 : 0.65;
    if (!this._ready(`radarPing_${k}`, minInt)) return;
    const criticalPing = k === 'jump' || k === 'lock' || k === 'superweapon';
    if (!this._reserveSynthVoice(`radar_ping_${k}`, 0.25, criticalPing)) return;

    const pm = this._factionPitch(fac);
    const opts: RouteGainOpts = { reverb: 0.26, faction: fac };

    if (k === 'jump' || k === 'lock') {
      // Crisp radar-lock confirmation when pressing Space to jump to alert
      this._playTone('sine', 880 * pm, 1320 * pm, 0.055, 0.075, 0, opts);
      this._playTone('sine', 1320 * pm, 1320 * pm, 0.075, 0.055, 0.045, opts);
      return;
    }

    if (k === 'attack') {
      // Urgent double-klaxon radar ping (base under attack)
      this._playTone('triangle', 680 * pm, 640 * pm, 0.095, 0.11, 0, { ...opts, filterFreq: 1900 });
      this._playTone('triangle', 510 * pm, 480 * pm, 0.13, 0.11, 0.11, { ...opts, filterFreq: 1900 });
      return;
    }

    if (k === 'unit_attack') {
      // Amber tactical distress pip
      this._playTone('triangle', 580 * pm, 460 * pm, 0.09, 0.09, 0, { ...opts, filterFreq: 1700 });
      this._playTone('sine', 460 * pm, 460 * pm, 0.1, 0.07, 0.1, opts);
      return;
    }

    if (k === 'superweapon') {
      // Resonant strategic alert chime
      this._playTone('sine', 440 * pm, 660 * pm, 0.14, 0.1, 0, opts);
      this._playTone('sine', 880 * pm, 1320 * pm, 0.22, 0.09, 0.08, { ...opts, reverb: 0.42 });
      return;
    }

    // Default 'enemy' radar sonar contact ping
    this._playTone('sine', 1046 * pm, 1020 * pm, 0.16, 0.09, 0, { ...opts, reverb: 0.38 });
    this._playTone('sine', 1568 * pm, 1520 * pm, 0.12, 0.045, 0.03, { ...opts, reverb: 0.4 });
  }

  private _skyParams(
    x: number | null | undefined,
    z: number | null | undefined,
    maxDist: number,
    gain: number,
    airFreq: number
  ): SpatialParams {
    return x != null && z != null
      ? this._worldParams(x, z, { maxDist, minGain: 0.75, heavy: true, elevation: 8 })
      : { gain, pan: 0, airFreq, dist: 0, audible: true };
  }

  playRocketLaunch(wx?: number | null, wz?: number | null, faction = this.localFaction): void {
    if (!this._ready('rocketLaunch', 0.8)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const sp = this._skyParams(wx, wz, 140, 0.9, 18000);
    const g = sp.gain;
    if (!this._reserveSynthVoice('rocket_launch', 1.58, false, g, sp.world)) return;
    const pm = this._factionPitch(fac);
    const opts: RouteGainOpts = { ...sp, faction: fac, reverb: 0.35 };
    // Ignition thump + main engine roar + ascending orbital telemetry sweep
    this._playTone('sine', 78, 28, 0.65, 0.28 * g, 0, { ...opts, drive: true });
    this._playFilteredNoise('lowpass', 240, 1450, 0.95, 1.55, 0.24 * g, 0.02, {
      ...opts,
      brown: true,
      drive: true,
    });
    this._playFilteredNoise('bandpass', 620, 2200, 1.2, 1.35, 0.14 * g, 0.08, opts);
    this._playTone('sine', 520 * pm, 1040 * pm, 0.22, 0.07 * g, 0.04, opts);
    this._playTone('triangle', 780 * pm, 1560 * pm, 0.28, 0.05 * g, 0.22, opts);
  }

  playStageSep(wx?: number | null, wz?: number | null, faction = this.localFaction): void {
    if (!this._ready('stageSep', 0.4)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const sp = this._skyParams(wx, wz, 145, 0.82, 17000);
    const g = sp.gain;
    if (!this._reserveSynthVoice('stage_sep', 0.98, false, g, sp.world)) return;
    const pm = this._factionPitch(fac);
    const opts: RouteGainOpts = { ...sp, faction: fac, reverb: 0.32 };
    // Pneumatic hot-staging decouple thud + Vacuum Raptor ignition whoosh
    this._playTone('triangle', 140 * pm, 48 * pm, 0.28, 0.2 * g, 0, { ...opts, drive: true });
    this._playFilteredNoise('bandpass', 480, 1950, 1.4, 0.95, 0.16 * g, 0.03, opts);
    this._playTone('sine', 660 * pm, 1320 * pm, 0.18, 0.055 * g, 0.04, opts);
  }

  playSonicBoom(wx?: number | null, wz?: number | null, faction = this.localFaction): void {
    if (!this._ready('sonicBoom', 0.4)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const sp = this._skyParams(wx, wz, 155, 0.85, 17000);
    const g = sp.gain;
    if (!this._reserveSynthVoice('sonic_boom', 0.89, false, g, sp.world)) return;
    const opts: RouteGainOpts = { ...sp, faction: fac, reverb: 0.44 };
    // Double sonic crack + Raptor relight retro-burn rumble
    this._playTone('sine', 96, 26, 0.48, 0.26 * g, 0, { ...opts, drive: true });
    this._playTone('sine', 112, 30, 0.36, 0.2 * g, 0.08, { ...opts, drive: true });
    this._playFilteredNoise('lowpass', 320, 1180, 1.1, 0.85, 0.18 * g, 0.04, { ...opts, brown: true, drive: true });
  }

  playSatDeploy(wx?: number | null, wz?: number | null, faction = this.localFaction): void {
    if (!this._ready('satDeploy', 0.5)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const sp = this._skyParams(wx, wz, 170, 0.8, 18000);
    const g = sp.gain;
    if (!this._reserveSynthVoice('sat_deploy', 0.55, false, g, sp.world)) return;
    const pm = this._factionPitch(fac);
    const opts: RouteGainOpts = { ...sp, faction: fac, reverb: 0.45 };
    // 5-note ascending orbital Starshield deployment telemetry chime
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    for (let i = 0; i < notes.length; i++) {
      const f = notes[i] * pm;
      this._playTone('sine', f, f * 1.02, 0.22, 0.068 * g, i * 0.075, opts);
    }
  }

  playMechazillaCatch(wx?: number | null, wz?: number | null, faction = this.localFaction): void {
    if (!this._ready('mechazillaCatch', 0.4)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const sp = this._skyParams(wx, wz, 145, 0.84, 17500);
    const g = sp.gain;
    if (!this._reserveSynthVoice('mechazilla_catch', 0.41, false, g, sp.world)) return;
    const pm = this._factionPitch(fac);
    const opts: RouteGainOpts = { ...sp, faction: fac, reverb: 0.36 };
    // Heavy hydraulic chopstick clamp + metallic lock chime
    this._playTone('triangle', 165 * pm, 55 * pm, 0.26, 0.22 * g, 0, { ...opts, drive: true });
    this._playFilteredNoise('bandpass', 950, 2600, 2.2, 0.32, 0.14 * g, 0.02, opts);
    this._playTone('sine', 880 * pm, 880 * pm, 0.18, 0.075 * g, 0.09, opts);
    this._playTone('sine', 1318.5 * pm, 1318.5 * pm, 0.24, 0.065 * g, 0.17, opts);
  }

  playSatBurnup(wx?: number | null, wz?: number | null, faction = this.localFaction): void {
    if (!this._ready('satBurnup', 0.9)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    const sp = this._skyParams(wx, wz, 160, 0.78, 16000);
    const g = sp.gain;
    if (!this._reserveSynthVoice('sat_burnup', 1.35, false, g, sp.world)) return;
    const pm = this._factionPitch(fac);
    const opts: RouteGainOpts = { ...sp, faction: fac, reverb: 0.42 };
    // High-altitude atmospheric re-entry plasma whoosh + crackling embers + telemetry fade
    this._playFilteredNoise('bandpass', 2600, 420, 1.35, 1.3, 0.17 * g, 0, opts);
    this._playFilteredNoise('highpass', 1800, 750, 0.85, 0.95, 0.09 * g, 0.12, { ...opts, drive: true });
    this._playTone('sine', 960 * pm, 320 * pm, 0.42, 0.065 * g, 0.02, opts);
    this._playTone('triangle', 640 * pm, 190 * pm, 0.48, 0.045 * g, 0.18, opts);
  }

  playExpansionSfx(
    cue: string,
    { wx = null, wz = null, faction = this.localFaction, gain = 1.0 }: ExpansionSfxOptions = {}
  ): boolean {
    if (!cue || typeof cue !== 'string') return false;
    // Each exchange emits a sound event even when its map ping or speech was
    // suppressed. Count it before the 3–6 second effect's own playback gate.
    const exchange = cue === 'relic_pickup' || cue === 'relic_dropped';
    if (exchange) this._noteCoreExchange(this._voiceNowSec());
    if (this.muted || this.volume <= 0.005 || this.masterVolume <= 0.005) return false;
    const isNonCritical = NON_CRITICAL_RAPID_CUES.has(cue);
    const isCataclysmCue = cue === 'orbital_reentry' || cue === 'orbital_impact' || cue === 'orbital_aftershock';
    const isCritical = isCataclysmCue || PRESERVED_CRITICAL_CUES.has(cue);
    const physical = isCataclysmCue || cue === 'ion_thunder' || cue === 'bridge_collapse';
    const local = isNonCritical || LOCAL_ONLY_EXPANSION_CUES.has(cue);
    const sp =
      physical || local
        ? this._worldParams(wx, wz, {
            maxDist: physical ? 260 : (LOCAL_WORK_MAX_DIST[cue] ?? 100),
            minGain: isCataclysmCue ? 1 : 0,
            nonCritical: isNonCritical,
            heavy: physical,
            work: WORK_CUES.has(cue),
            elevation: cue === 'air_move' || cue === 'orbital_reentry' ? 7 : 0,
          })
        : this._spatialParams(wx, wz, { maxDist: 120, minGain: 0.12, panScale: 0.72 });
    if (!sp.audible) return false;
    const finalGain = gain * sp.gain;
    const minCooldown = exchange ? 5 : (EXPANSION_CUE_COOLDOWNS[cue] ?? 0.12);
    if (!this._ready(exchange ? 'exp_relic_transit' : `exp_${cue}`, minCooldown)) return false;
    const sampleCue = cue === 'orbital_aftershock' ? 'orbital_impact' : cue;
    const res = this._playSample(sampleCue, {
      ...sp,
      gain: finalGain,
      faction,
      ignoreGlobalCap: isCritical,
    });
    if (res === 'played') {
      if (isCataclysmCue && this.ctx && this.sfxGain) {
        const layerBus = this.ctx.createGain();
        layerBus.gain.value = 1;
        const layerCleanup: Connection[] = [];
        this._routeGain(layerBus, { ...sp, faction }, layerCleanup);
        const layerOk = playExpansionSynthFallback(this.ctx, layerBus, cue, Math.min(1.0, finalGain * 0.85), {
          delay: sp.world?.initial.delay,
          onComplete: () => {
            for (let i = 0; i < layerCleanup.length; i++) {
              try {
                layerCleanup[i].disconnect();
              } catch {}
            }
          },
        });
        if (!layerOk) {
          for (let i = 0; i < layerCleanup.length; i++) {
            try {
              layerCleanup[i].disconnect();
            } catch {}
          }
        }
      }
      return true;
    }
    if (res === 'blocked') return false;
    if (!this.ctx || !this.sfxGain) return false;
    const effectiveGain = this._effectiveGain(cue, finalGain);
    const admission = this._admitVoice(cue, isCritical, effectiveGain);
    if (!admission) return false;
    const synthBus = this.ctx.createGain();
    // Keep synthesized work in the same quiet tier while its recording is loading.
    synthBus.gain.value = WORK_CUES.has(cue) || cue === 'air_move' ? 0.3 : 1;
    const busCleanup: Connection[] = [];
    this._routeGain(synthBus, { ...sp, faction }, busCleanup);
    const disconnectBus = (): void => {
      for (let i = 0; i < busCleanup.length; i++) {
        try {
          busCleanup[i].disconnect();
        } catch {}
      }
    };
    const synthMeta = { durationSec: 0.35, stopFn: () => {} };
    const played = Boolean(
      playExpansionSynthFallback(this.ctx, synthBus, cue, finalGain, {
        delay: sp.world?.initial.delay,
        onComplete: disconnectBus,
        outMeta: synthMeta,
      }) ||
      playWave2SynthFallback(
        this.ctx,
        synthBus,
        cue === 'logistics_lock' ? cue + '_' + normalizeFaction(faction, this.localFaction) : cue,
        finalGain,
        {
          delay: sp.world?.initial.delay,
          onComplete: disconnectBus,
          outMeta: synthMeta,
        }
      )
    );
    if (!played) {
      disconnectBus();
      return false;
    }
    this._commitAdmission(admission);
    const stopFn = (): void => {
      const tNow = this.ctx?.currentTime ?? 0;
      try {
        synthBus.gain.cancelScheduledValues?.(tNow);
        synthBus.gain.setValueAtTime?.(Math.max(0.0001, synthBus.gain.value ?? 1), tNow);
        synthBus.gain.linearRampToValueAtTime?.(0.0001, tNow + 0.015);
      } catch {}
      try {
        synthMeta.stopFn();
      } catch {}
    };
    this._trackSynthVoice(cue, synthMeta.durationSec, {
      world: sp.world,
      priority: this._getSfxPriority(cue, isCritical),
      effectiveGain,
      stopFn,
    });
    return true;
  }

  playWave2Sfx(cue: string, opts: ExpansionSfxOptions = {}): boolean {
    return this.playExpansionSfx(cue, opts);
  }

  playAlert(faction = this.localFaction): void {
    if (!this._ready('alert', 1.2)) return;
    const fac = normalizeFaction(faction, this.localFaction);
    if (this._playSample('alert', { airFreq: 14500, reverb: 0.15, faction: fac, ignoreGlobalCap: true }) !== 'missing')
      return;
    if (!this._reserveSynthVoice('alert', 0.25, true)) return;
    const pm = this._factionPitch(fac);
    this._playTone('sine', 587.33 * pm, 587.33 * pm, 0.09, 0.085, 0, { filterFreq: 1350, reverb: 0.3, faction: fac });
    this._playTone('sine', 440.0 * pm, 440.0 * pm, 0.14, 0.085, 0.11, { filterFreq: 1350, reverb: 0.35, faction: fac });
  }
}
