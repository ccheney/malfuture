/**
 * Wave 2 Audio Manifests, Faction Vocoder Profiles, Music Tracks & Procedural WebAudio Synth Fallbacks.
 * Standalone module wired into audio.js / music.js by coordinator.
 *
 * Exports:
 * - WAVE2_SFX_MANIFEST
 * - WAVE2_FACTION_AUDIO_PROFILES
 * - WAVE2_MUSIC_TRACKS
 * - playWave2SynthFallback(ctx, dest, cue, gain)
 */

import {
  runSynthFallback,
  synthFm as _fm,
  synthNoise as _noise,
  synthTone as _tone,
  type SynthFallbackOpts,
} from './synthAudio.js';

export type Wave2SynthFallbackOpts = SynthFallbackOpts;

export interface Wave2SfxManifestEntry {
  urls: readonly string[];
  gain: number;
  jitter: number;
  maxConcurrent: number;
}

export interface Wave2VocoderCarrier {
  freq: number;
  type: OscillatorType;
  amp: number;
}

export interface Wave2VocoderProfile {
  level: string;
  playbackRate: number;
  hpFreq: number;
  lpFreq?: number;
  shelfFreq?: number;
  shelfGain?: number;
  carrierFreq?: number;
  carrierType?: OscillatorType;
  carriers: readonly Wave2VocoderCarrier[];
  wet: number;
  combDelaySec: number;
  combFeedback: number;
  shimmerMix?: number;
  shimmerFreq?: number;
  gritAmount?: number;
  subHarmonicFreq?: number;
  subHarmonicGain?: number;
}

export interface Wave2FactionAudioProfile {
  id: string;
  pitchMult: number;
  pitchRange: readonly [number, number];
  eqType: BiquadFilterType;
  eqFreq: number;
  eqGain: number;
  eqQ: number;
  driveDefault: boolean;
  vocoder: Wave2VocoderProfile;
}

export interface Wave2MusicTrack {
  id: string;
  title: string;
  url: string;
  bpm: number;
  mood: 'ambient' | 'battle' | 'cataclysm' | string;
  tag: string;
  available: boolean;
}

export const WAVE2_SFX_MANIFEST: Record<string, Wave2SfxManifestEntry> = {
  sleeper_spring: {
    urls: ['./assets/sfx/sleeper_spring.mp3'],
    gain: 0.74,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  aegis_shield: {
    urls: ['./assets/sfx/aegis_shield.mp3'],
    gain: 0.7,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  geotap_vent: {
    urls: ['./assets/sfx/geotap_vent.mp3'],
    gain: 0.66,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  cryo_hiss: {
    urls: ['./assets/sfx/cryo_hiss.mp3'],
    gain: 0.68,
    jitter: 0.05,
    maxConcurrent: 2,
  },
  market_trade: {
    urls: ['./assets/sfx/market_trade.mp3'],
    gain: 0.6,
    jitter: 0.02,
    maxConcurrent: 2,
  },
  edict_activate: {
    urls: ['./assets/sfx/edict_activate.mp3'],
    gain: 0.72,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  wonder_stage: {
    urls: ['./assets/sfx/wonder_stage.mp3'],
    gain: 0.78,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  tow_hook: {
    urls: ['./assets/sfx/tow_hook.mp3'],
    gain: 0.32,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  siege_anchor: {
    urls: ['./assets/sfx/siege_anchor.mp3'],
    gain: 0.72,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  prism_refract: {
    urls: ['./assets/sfx/prism_refract.mp3'],
    gain: 0.66,
    jitter: 0.04,
    maxConcurrent: 3,
  },
  cocoon_morph: {
    urls: ['./assets/sfx/cocoon_morph.mp3'],
    gain: 0.68,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  aegis_pulse: {
    urls: ['./assets/sfx/aegis_pulse.mp3'],
    gain: 0.66,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  scrap_bolt: {
    urls: ['./assets/sfx/scrap_bolt.mp3'],
    gain: 0.095,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  facility_upgrade_complete: {
    urls: ['./assets/sfx/facility_upgrade_complete.mp3'],
    gain: 0.76,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  factory_bay_rollout: {
    urls: ['./assets/sfx/factory_bay_rollout.mp3'],
    gain: 0.19,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  refinery_cracker_pulse: {
    urls: ['./assets/sfx/refinery_cracker_pulse.mp3'],
    gain: 0.17,
    jitter: 0.05,
    maxConcurrent: 1,
  },
  smelter_arc_pour: {
    urls: ['./assets/sfx/smelter_arc_pour.mp3'],
    gain: 0.145,
    jitter: 0.05,
    maxConcurrent: 1,
  },
  launchpad_payload_lock: {
    urls: ['./assets/sfx/launchpad_payload_lock.mp3'],
    gain: 0.72,
    jitter: 0.02,
    maxConcurrent: 1,
  },
};

export const WAVE2_FACTION_AUDIO_PROFILES: Record<string, Wave2FactionAudioProfile> = {
  aurelia: {
    id: 'aurelia',
    pitchMult: 1.08,
    pitchRange: [1.05, 1.12],
    eqType: 'highshelf',
    eqFreq: 3600,
    eqGain: 4.2,
    eqQ: 0.75,
    driveDefault: false,
    vocoder: {
      level: 'aristocratic-crystalline',
      playbackRate: 1.02,
      hpFreq: 260,
      shelfFreq: 3400,
      shelfGain: 4.5,
      carriers: [
        { freq: 164.81, type: 'sine', amp: 0.58 },
        { freq: 329.63, type: 'triangle', amp: 0.28 },
        { freq: 659.25, type: 'sine', amp: 0.14 },
      ],
      wet: 0.36,
      combDelaySec: 0.0034,
      combFeedback: 0.38,
      shimmerMix: 0.24,
      shimmerFreq: 4200,
    },
  },
  rustborn: {
    id: 'rustborn',
    pitchMult: 0.89,
    pitchRange: [0.85, 0.93],
    eqType: 'peaking',
    eqFreq: 115,
    eqGain: 5.0,
    eqQ: 1.1,
    driveDefault: true,
    vocoder: {
      level: 'gritty-diesel-sub',
      playbackRate: 0.92,
      hpFreq: 180,
      lpFreq: 2750,
      carrierFreq: 48,
      carrierType: 'sawtooth',
      carriers: [
        { freq: 48, type: 'sawtooth', amp: 0.64 },
        { freq: 24, type: 'sine', amp: 0.36 },
      ],
      wet: 0.58,
      combDelaySec: 0.0092,
      combFeedback: 0.46,
      gritAmount: 2.75,
      subHarmonicFreq: 44,
      subHarmonicGain: 0.34,
    },
  },
};

export const WAVE2_MUSIC_TRACKS: Record<string, Wave2MusicTrack> = {
  'aurelia-citadel': {
    id: 'aurelia-citadel',
    title: 'Aurelia Citadel',
    url: './assets/music/aurelia-citadel.mp3',
    bpm: 108,
    mood: 'battle',
    tag: 'Aurelia Directorate',
    available: true,
  },
  'nomad-convoy': {
    id: 'nomad-convoy',
    title: 'Nomad Convoy',
    url: './assets/music/nomad-convoy.mp3',
    bpm: 138,
    mood: 'battle',
    tag: 'Rustborn Nomads',
    available: true,
  },
  'asymmetric-protocol': {
    id: 'asymmetric-protocol',
    title: 'Asymmetric Protocol',
    url: './assets/music/asymmetric-protocol.mp3',
    bpm: 132,
    mood: 'battle',
    tag: 'Five-Faction Clash',
    available: true,
  },
};

/**
 * Rich procedural Web Audio synth fallback for all Wave 2 & building-work SFX cues.
 */
export function playWave2SynthFallback(
  ctx: BaseAudioContext,
  dest: AudioNode,
  cue: string,
  gain = 0.65,
  opts?: Wave2SynthFallbackOpts
): boolean {
  return runSynthFallback(ctx, dest, cue, gain, 0.65, _playWave2Cue, opts);
}

function _playWave2Cue(ctx: BaseAudioContext, dest: AudioNode, key: string, g: number): boolean {
  switch (key) {
    case 'logistics_lock_ironbloom':
    case 'logistics_lock_rustborn': {
      const press = key === 'logistics_lock_ironbloom';
      for (const delay of press ? [0, 0.09, 0.18] : [0, 0.045, 0.085, 0.125]) {
        _tone(ctx, dest, {
          type: 'triangle',
          f0: press ? 430 : 1320,
          f1: press ? 105 : 540,
          dur: press ? 0.085 : 0.04,
          peak: 0.17 * g,
          delay,
          drive: true,
        });
        _noise(ctx, dest, {
          mode: 'brown',
          filterType: 'bandpass',
          f0: press ? 1120 : 2500,
          f1: 550,
          q: 2,
          dur: 0.06,
          peak: 0.12 * g,
          delay,
        });
      }
      return true;
    }
    case 'logistics_lock_glassbone':
    case 'logistics_lock_aurelia': {
      const glass = key === 'logistics_lock_glassbone';
      const frequencies = glass ? [1190, 1785, 2380] : [659, 494, 329];
      frequencies.forEach((hz, i) =>
        _tone(ctx, dest, {
          type: 'sine',
          f0: hz * 1.02,
          f1: hz,
          dur: glass ? 0.22 : 0.48,
          peak: 0.135 * g,
          delay: i * 0.065,
        })
      );
      return true;
    }
    case 'logistics_lock_chitin':
      _fm(ctx, dest, { c0: 190, c1: 420, modFreq: 36, modDepth: 68, dur: 0.27, peak: 0.18 * g });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'bandpass',
        f0: 430,
        f1: 2200,
        q: 4,
        dur: 0.21,
        peak: 0.14 * g,
        delay: 0.055,
      });
      return true;
    case 'logistics_down':
      _tone(ctx, dest, { type: 'triangle', f0: 590, f1: 54, dur: 0.47, peak: 0.1 * g });
      for (const delay of [0.42, 0.53, 0.61]) {
        _noise(ctx, dest, {
          mode: 'brown',
          filterType: 'lowpass',
          f0: 1600,
          f1: 170,
          q: 1,
          dur: 0.18,
          peak: 0.1 * g,
          delay,
        });
      }
      return true;
    case 'sleeper_spring': {
      // Subterranean hatch blow + hydraulic spring uncoil + ambush stinger
      _tone(ctx, dest, { type: 'sine', f0: 145, f1: 38, dur: 0.24, peak: 0.26 * g, drive: true });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'bandpass',
        f0: 620,
        f1: 1650,
        q: 1.3,
        dur: 0.34,
        peak: 0.2 * g,
        drive: true,
      });
      _fm(ctx, dest, {
        c0: 210,
        c1: 790,
        modFreq: 95,
        modDepth: 220,
        dur: 0.28,
        peak: 0.14 * g,
        delay: 0.03,
        filterF0: 2400,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 520,
        f1: 980,
        dur: 0.14,
        peak: 0.11 * g,
        delay: 0.14,
        filterType: 'bandpass',
        filterF0: 1900,
        q: 1.8,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 1046.5,
        f1: 784,
        dur: 0.18,
        peak: 0.1 * g,
        delay: 0.25,
        filterType: 'lowpass',
        filterF0: 2800,
      });
      return true;
    }

    case 'aegis_shield': {
      // Deep electromagnetic anchor + resonant crystalline barrier chord
      _tone(ctx, dest, { type: 'sine', f0: 76, f1: 110, dur: 0.45, peak: 0.22 * g, attack: 0.02, drive: true });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 329.63,
        f1: 440,
        dur: 0.42,
        peak: 0.12 * g,
        attack: 0.03,
        filterType: 'lowpass',
        filterF0: 2600,
      });
      _tone(ctx, dest, { type: 'sine', f0: 659.25, f1: 880, dur: 0.48, peak: 0.1 * g, delay: 0.04, attack: 0.035 });
      _fm(ctx, dest, {
        c0: 880,
        c1: 1320,
        modFreq: 220,
        modDepth: 110,
        dur: 0.52,
        peak: 0.08 * g,
        delay: 0.07,
        filterF0: 3800,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'highpass',
        f0: 2200,
        f1: 3600,
        q: 1.1,
        dur: 0.3,
        peak: 0.06 * g,
        delay: 0.02,
      });
      return true;
    }

    case 'geotap_vent': {
      // High-pressure geothermal steam blast + turbine harmonic spin-up
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 980,
        f1: 240,
        q: 0.9,
        dur: 0.78,
        peak: 0.24 * g,
        attack: 0.03,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'white',
        filterType: 'bandpass',
        f0: 2800,
        f1: 950,
        q: 1.4,
        dur: 0.68,
        peak: 0.16 * g,
        attack: 0.02,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 84,
        f1: 215,
        dur: 0.62,
        peak: 0.11 * g,
        delay: 0.04,
        attack: 0.08,
        filterType: 'lowpass',
        filterF0: 780,
        filterF1: 1450,
      });
      _tone(ctx, dest, { type: 'sine', f0: 168, f1: 430, dur: 0.56, peak: 0.09 * g, delay: 0.08, attack: 0.08 });
      return true;
    }

    case 'cryo_hiss': {
      // Pressurized liquid-nitrogen hiss + brittle crystalline freeze crackles
      _noise(ctx, dest, {
        mode: 'white',
        filterType: 'highpass',
        f0: 3400,
        f1: 1850,
        q: 1.2,
        dur: 0.56,
        peak: 0.2 * g,
        attack: 0.015,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 4200,
        f1: 2200,
        q: 2.1,
        dur: 0.44,
        peak: 0.12 * g,
        delay: 0.04,
      });
      const crackles = [0.06, 0.13, 0.21, 0.3];
      for (let i = 0; i < crackles.length; i++) {
        _fm(ctx, dest, {
          c0: 1900 + i * 320,
          c1: 2800 + i * 240,
          modFreq: 420 + i * 75,
          modDepth: 260,
          dur: 0.075,
          peak: 0.065 * g,
          delay: crackles[i],
          filterF0: 4800,
        });
      }
      _tone(ctx, dest, { type: 'sine', f0: 1760, f1: 2637.02, dur: 0.28, peak: 0.06 * g, delay: 0.12 });
      return true;
    }

    case 'market_trade': {
      // Pneumatic ledger stamp + crisp dual-chime exchange confirmation
      _noise(ctx, dest, { mode: 'warm', filterType: 'bandpass', f0: 1850, f1: 720, q: 1.8, dur: 0.06, peak: 0.1 * g });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 587.33,
        f1: 587.33,
        dur: 0.1,
        peak: 0.14 * g,
        delay: 0.02,
        filterType: 'lowpass',
        filterF0: 2800,
      });
      _tone(ctx, dest, { type: 'sine', f0: 880, f1: 880, dur: 0.13, peak: 0.14 * g, delay: 0.09 });
      _tone(ctx, dest, { type: 'sine', f0: 1174.66, f1: 1174.66, dur: 0.24, peak: 0.13 * g, delay: 0.17 });
      return true;
    }

    case 'edict_activate': {
      // Tactical decree broadcast squelch + authoritative fifth command pulse
      _noise(ctx, dest, { mode: 'warm', filterType: 'bandpass', f0: 1500, f1: 950, q: 2.2, dur: 0.07, peak: 0.09 * g });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 196,
        f1: 196,
        dur: 0.24,
        peak: 0.12 * g,
        delay: 0.02,
        filterType: 'lowpass',
        filterF0: 1350,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 293.66,
        f1: 293.66,
        dur: 0.28,
        peak: 0.13 * g,
        delay: 0.06,
        filterType: 'lowpass',
        filterF0: 2100,
      });
      _tone(ctx, dest, { type: 'sine', f0: 587.33, f1: 783.99, dur: 0.34, peak: 0.12 * g, delay: 0.14 });
      return true;
    }

    case 'wonder_stage': {
      // Monumental structural lock + ascending heroic harmonic triad & shimmer
      _tone(ctx, dest, { type: 'sine', f0: 98, f1: 36, dur: 0.42, peak: 0.26 * g, drive: true });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 760,
        f1: 140,
        q: 0.9,
        dur: 0.38,
        peak: 0.16 * g,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 261.63,
        f1: 261.63,
        dur: 0.45,
        peak: 0.12 * g,
        delay: 0.05,
        filterType: 'lowpass',
        filterF0: 2200,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 392.0,
        f1: 392.0,
        dur: 0.48,
        peak: 0.12 * g,
        delay: 0.13,
        filterType: 'lowpass',
        filterF0: 2600,
      });
      _tone(ctx, dest, { type: 'sine', f0: 523.25, f1: 523.25, dur: 0.56, peak: 0.14 * g, delay: 0.22 });
      _fm(ctx, dest, {
        c0: 783.99,
        c1: 1046.5,
        modFreq: 196,
        modDepth: 85,
        dur: 0.64,
        peak: 0.08 * g,
        delay: 0.28,
        filterF0: 3800,
      });
      return true;
    }

    case 'tow_hook': {
      // Pneumatic magnetic latch launch + metallic grapple clang + cable winch
      _tone(ctx, dest, { type: 'sine', f0: 180, f1: 68, dur: 0.12, peak: 0.18 * g, drive: true });
      _fm(ctx, dest, {
        c0: 680,
        c1: 410,
        modFreq: 215,
        modDepth: 340,
        dur: 0.18,
        peak: 0.15 * g,
        delay: 0.03,
        filterF0: 3100,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 2400,
        f1: 980,
        q: 2.4,
        dur: 0.12,
        peak: 0.11 * g,
        delay: 0.04,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 240,
        f1: 360,
        dur: 0.24,
        peak: 0.09 * g,
        delay: 0.11,
        filterType: 'bandpass',
        filterF0: 1200,
        filterF1: 1850,
        q: 1.6,
      });
      return true;
    }

    case 'siege_anchor': {
      _tone(ctx, dest, { type: 'sine', f0: 115, f1: 42, dur: 0.26, peak: 0.24 * g, drive: true });
      _noise(ctx, dest, { mode: 'brown', filterType: 'bandpass', f0: 950, f1: 380, q: 1.5, dur: 0.28, peak: 0.16 * g });
      return true;
    }

    case 'prism_refract': {
      _tone(ctx, dest, { type: 'triangle', f0: 880, f1: 1760, dur: 0.22, peak: 0.14 * g });
      _fm(ctx, dest, { c0: 1320, c1: 660, modFreq: 330, modDepth: 190, dur: 0.28, peak: 0.12 * g, filterF0: 4200 });
      return true;
    }

    case 'cocoon_morph': {
      _fm(ctx, dest, { c0: 190, c1: 420, modFreq: 48, modDepth: 160, dur: 0.34, peak: 0.16 * g, filterF0: 1800 });
      _noise(ctx, dest, { mode: 'warm', filterType: 'bandpass', f0: 700, f1: 1500, q: 2.0, dur: 0.26, peak: 0.1 * g });
      return true;
    }

    case 'aegis_pulse': {
      _tone(ctx, dest, { type: 'sine', f0: 440, f1: 659.25, dur: 0.32, peak: 0.14 * g, attack: 0.02 });
      _tone(ctx, dest, { type: 'triangle', f0: 880, f1: 1174.66, dur: 0.36, peak: 0.1 * g, delay: 0.04 });
      return true;
    }

    case 'scrap_bolt': {
      _fm(ctx, dest, { c0: 540, c1: 290, modFreq: 180, modDepth: 260, dur: 0.2, peak: 0.16 * g, drive: true });
      _noise(ctx, dest, { mode: 'warm', filterType: 'highpass', f0: 1800, f1: 900, q: 1.2, dur: 0.14, peak: 0.12 * g });
      return true;
    }

    case 'facility_upgrade_complete': {
      // Heavy hydraulic lock-in slam + pneumatic vent + resonant industrial power-up chord
      _tone(ctx, dest, { type: 'sine', f0: 128, f1: 42, dur: 0.3, peak: 0.28 * g, drive: true });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'bandpass',
        f0: 840,
        f1: 310,
        q: 1.2,
        dur: 0.34,
        peak: 0.18 * g,
        drive: true,
      });
      _fm(ctx, dest, {
        c0: 420,
        c1: 240,
        modFreq: 165,
        modDepth: 240,
        dur: 0.16,
        peak: 0.14 * g,
        delay: 0.04,
        filterF0: 2600,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 220,
        f1: 220,
        dur: 0.42,
        peak: 0.11 * g,
        delay: 0.1,
        attack: 0.03,
        filterType: 'lowpass',
        filterF0: 1400,
        filterF1: 2400,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 329.63,
        f1: 329.63,
        dur: 0.46,
        peak: 0.12 * g,
        delay: 0.16,
        attack: 0.03,
        filterType: 'lowpass',
        filterF0: 2600,
      });
      _tone(ctx, dest, {
        type: 'sine',
        f0: 440,
        f1: 440,
        dur: 0.54,
        peak: 0.13 * g,
        delay: 0.23,
        attack: 0.025,
      });
      return true;
    }

    case 'factory_bay_rollout': {
      // Armored blast doors sliding open + hydraulic hiss + mechanical latch clank + rollout thrum
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'bandpass',
        f0: 380,
        f1: 720,
        q: 1.5,
        dur: 0.44,
        peak: 0.2 * g,
        attack: 0.03,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'white',
        filterType: 'highpass',
        f0: 2400,
        f1: 1150,
        q: 1.1,
        dur: 0.32,
        peak: 0.12 * g,
        delay: 0.04,
      });
      _fm(ctx, dest, {
        c0: 560,
        c1: 310,
        modFreq: 195,
        modDepth: 280,
        dur: 0.14,
        peak: 0.16 * g,
        delay: 0.18,
        filterF0: 2900,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 78,
        f1: 112,
        dur: 0.36,
        peak: 0.14 * g,
        delay: 0.22,
        attack: 0.04,
        filterType: 'lowpass',
        filterF0: 520,
      });
      return true;
    }

    case 'refinery_cracker_pulse': {
      // Crystalline thermal cracking hum + vitrix shimmer + pressurized steam vent burst
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 185,
        f1: 246.94,
        dur: 0.52,
        peak: 0.13 * g,
        attack: 0.06,
        filterType: 'lowpass',
        filterF0: 1650,
      });
      _fm(ctx, dest, {
        c0: 740,
        c1: 1108.73,
        modFreq: 277.18,
        modDepth: 140,
        dur: 0.44,
        peak: 0.09 * g,
        delay: 0.06,
        filterF0: 4200,
      });
      _noise(ctx, dest, {
        mode: 'white',
        filterType: 'bandpass',
        f0: 3100,
        f1: 1300,
        q: 1.6,
        dur: 0.42,
        peak: 0.14 * g,
        delay: 0.16,
        attack: 0.02,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'lowpass',
        f0: 920,
        f1: 340,
        q: 1.0,
        dur: 0.38,
        peak: 0.11 * g,
        delay: 0.18,
      });
      return true;
    }

    case 'smelter_arc_pour': {
      // High-voltage electric arc crackle transitioning into sizzling molten alloy pour
      const arcs = [0.0, 0.065, 0.135];
      for (let i = 0; i < arcs.length; i++) {
        _fm(ctx, dest, {
          c0: 1350 + i * 280,
          c1: 680 + i * 190,
          modFreq: 310 + i * 65,
          modDepth: 420,
          dur: 0.075,
          peak: 0.12 * g,
          delay: arcs[i],
          filterF0: 4600,
          drive: true,
        });
      }
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 120,
        f1: 96,
        dur: 0.34,
        peak: 0.11 * g,
        delay: 0.04,
        filterType: 'bandpass',
        filterF0: 620,
        q: 1.8,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 2600,
        f1: 920,
        q: 1.1,
        dur: 0.56,
        peak: 0.17 * g,
        delay: 0.14,
        attack: 0.04,
      });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 760,
        f1: 240,
        q: 0.9,
        dur: 0.52,
        peak: 0.15 * g,
        delay: 0.18,
        drive: true,
      });
      return true;
    }

    case 'launchpad_payload_lock': {
      // Crisp aerospace cleanroom crane servo + metallic magnetic latch lock + confirmation chime
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 460,
        f1: 790,
        dur: 0.24,
        peak: 0.12 * g,
        attack: 0.03,
        filterType: 'bandpass',
        filterF0: 1950,
        q: 2.0,
      });
      _tone(ctx, dest, {
        type: 'sine',
        f0: 790,
        f1: 620,
        dur: 0.14,
        peak: 0.09 * g,
        delay: 0.22,
      });
      _fm(ctx, dest, {
        c0: 920,
        c1: 480,
        modFreq: 260,
        modDepth: 310,
        dur: 0.13,
        peak: 0.16 * g,
        delay: 0.31,
        filterF0: 3800,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'sine',
        f0: 118,
        f1: 58,
        dur: 0.14,
        peak: 0.18 * g,
        delay: 0.31,
        drive: true,
      });
      _tone(ctx, dest, { type: 'sine', f0: 880, f1: 880, dur: 0.18, peak: 0.11 * g, delay: 0.39 });
      _tone(ctx, dest, { type: 'sine', f0: 1318.51, f1: 1318.51, dur: 0.28, peak: 0.12 * g, delay: 0.48 });
      return true;
    }

    default:
      return false;
  }
}
