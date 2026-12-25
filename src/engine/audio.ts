/**
 * Hybrid Studio Sample + Procedural Web Audio Synthesizer & 3-Level Robotic
 * Vocoder Announcer for MALFUTURE.
 * - Preloads the studio effects and environmental textures (assets/sfx/*.mp3) with
 *   automatic procedural synthesis fallback and 3D camera-relative spatialization.
 * - Preloads/lazy-loads ElevenLabs faction voice lines
 *   (assets/sfx/voices/<locale>/<faction>/<cue>.mp3) routed through 3 distinct Web Audio
 *   robotic vocoder chains (Ironbloom heavy industrial ring-mod + metallic comb,
 *   Glassbone crisp dual-carrier harmonic AI vocoder, Chitin deep biomechanical
 *   dual-carrier formant + stereo chorus vocoder) with strict single-voice queue
 *   and anti-spam cooldowns.
 * - Shapes all weapons, explosions, UI, construction, tech, drone swarms,
 *   collapses, craters, and radar pings through per-faction acoustic profiles.
 */
import { resolveAssetUrl } from './assetUrl.js';
import { getContentLocale } from '../i18n/format.js';
import { CJK_LOCALES, DEFAULT_LOCALE, SUPPORTED_LOCALES, type SupportedLocale } from '../i18n/types.js';
import type { Motor } from './movementAudio.js';
import type { BattleActivity } from './acoustics/battle.js';
import { BattleBeds } from './acoustics/battleBeds.js';
import type { Flyby } from './acoustics/flyby.js';
import { doppler } from './acoustics/propagation.js';
import { groupGain, groupWidth } from './acoustics/clusters.js';
import { measureTake, type Take } from './acoustics/transients.js';
import { WorldMixer, type Connection, type WorldSound } from './acoustics/mixer.js';
import type { AcousticView } from './acoustics/field.js';
import { WORLD_SIZE } from './math.js';
import {
  EXPANSION_SFX_MANIFEST,
  EXPANSION_VOICE_CUES,
  EXPANSION_VOICE_COOLDOWNS,
  playExpansionSynthFallback,
} from './expansionAudio.js';
import { WAVE2_SFX_MANIFEST, WAVE2_FACTION_AUDIO_PROFILES, playWave2SynthFallback } from './wave2Audio.js';
import { createProceduralNoiseBuffer, getWindowAudioContextCtor } from './synthAudio.js';
import { AUDIBLE_LEVEL, AudioConnectionError, AudioLoadQueue, fetchAudioFile } from './audioLoading.js';
import { decodedTake, headOf, PackedClip, PackedClips, staysDecoded, type Clip } from './packedClips.js';
import voiceClipLengths from './voiceClipLengths.json';

export interface SfxManifestEntry {
  urls: readonly string[];
  gain: number;
  jitter: number;
  maxConcurrent: number;
  postEndGapSec?: number;
}

export interface VocoderCarrier {
  freq: number;
  type: OscillatorType;
  amp: number;
}

export interface VocoderFormant {
  freq: number;
  gain: number;
  q: number;
}

export interface VocoderProfile {
  level: string;
  playbackRate: number;
  hpFreq?: number;
  lpFreq?: number;
  shelfFreq?: number;
  shelfGain?: number;
  carrierFreq?: number;
  carrierType?: OscillatorType;
  carriers?: readonly VocoderCarrier[];
  wet: number;
  combDelaySec?: number;
  combFeedback?: number;
  gritAmount?: number;
  formants?: readonly VocoderFormant[];
  chorusDelaysSec?: readonly number[];
  chorusFeedback?: number;
  shimmerMix?: number;
  shimmerFreq?: number;
  subHarmonicFreq?: number;
  subHarmonicGain?: number;
}

export interface FactionAudioProfile {
  id: string;
  pitchMult: number;
  pitchRange: readonly [number, number];
  eqType?: BiquadFilterType;
  eqFreq?: number;
  eqGain?: number;
  eqQ?: number;
  formants?: readonly VocoderFormant[];
  driveDefault: boolean;
  vocoder: VocoderProfile;
}

export interface AudioStatsSnapshot {
  underrunCount: number;
  fallbackDurationSec: number;
  lastEvents: number;
  lastDurationSec: number;
  averageLatencyMs: number | null;
  minimumLatencyMs: number | null;
  maximumLatencyMs: number | null;
  renderCapacity: number | null;
}

export interface AudioTelemetry {
  spatial?: WorldMixer['stats'];
  supported: boolean;
  state: AudioContextState | 'uninitialized';
  sampleRate: number;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  renderSizeHintActive: boolean;
  renderSizeHint: 'hardware' | 'default';
  renderQuantumSize: number | null;
  playbackStatsSupported: boolean;
  underrunCount: number;
  fallbackDurationMs: number;
  averageLatencyMs: number | null;
  minimumLatencyMs: number | null;
  maximumLatencyMs: number | null;
  renderCapacity: number | null;
  shedLevel: number;
  activeVoices: number;
  maxGlobalVoices: number;
  voiceDucking: boolean;
  inputDucking: boolean;
  voiceLevel: number;
}

export interface AnnouncementEvent {
  cue: string;
  faction: string;
  priority: number;
  durationSec: number;
  /** The player's captions setting when the line started: false means show the card, not the text. */
  captions: boolean;
  /** True when the voice (or its fallback ping) is heard; false for a caption-only line. */
  audible: boolean;
}

/** How long a queued line waits for a suspended AudioContext to resume before it becomes a caption. */
export const VOICE_RESUME_WAIT_SEC = 1.2;
/** Caption-only hold when the line's clip length is not known. */
export const CAPTION_ONLY_HOLD_SEC = 2.0;
/** Music bus level during the defeat mix, on top of the 0.16 voice duck (about -22 dB in all). */
export const DEFEAT_MUSIC_BUS_GAIN = 0.5;
/** Fallback manifest gain for a key with no SFX_MANIFEST entry (sample and synth paths alike). */
const DEFAULT_SFX_GAIN = 0.6;

export interface MusicEngineDuckTarget {
  setVoiceDucking?: (
    active: boolean,
    opts?: { factor?: number; attackSec?: number; releaseSec?: number; holdMs?: number; immediate?: boolean }
  ) => void;
  setInputDucking?: (
    active: boolean,
    opts?: { factor?: number; attackSec?: number; releaseSec?: number; holdMs?: number; immediate?: boolean }
  ) => void;
  attachWebAudio?: (
    ctx: AudioContext | null,
    destination: AudioNode | null,
    lowpass?: BiquadFilterNode | null
  ) => boolean;
  setDefeatMixActive?: (active: boolean) => void;
}

export interface AudioEngineOptions {
  music?: MusicEngineDuckTarget | null;
}

export interface AudioVoiceDuckOptions {
  sfxFactor?: number;
  musicFactor?: number;
  attackSec?: number;
  releaseSec?: number;
}

export interface ExpansionSfxOptions {
  wx?: number | null;
  wz?: number | null;
  faction?: string | null;
  gain?: number;
}

export interface ClearAnnouncementsOptions {
  stopActive?: boolean;
  fadeOutSec?: number;
  resetCooldowns?: boolean;
}

export type VoiceCategory =
  | 'combat_alert'
  | 'recon'
  | 'relic_transit'
  | 'relic_milestone'
  | 'resources'
  | 'command'
  | 'strategic'
  | 'wave'
  | 'macro';

interface QueuedAnnouncement {
  cue: string;
  faction: string;
  priority: number;
  category: VoiceCategory | null;
  catCooldown: number;
  enqueuedAt: number;
  expiresAt: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export interface SpatialListener {
  x: number;
  z: number;
  height: number;
  yaw: number;
}

export interface SpatialParams {
  world?: WorldSound;
  gain: number;
  pan: number;
  airFreq: number;
  audible: boolean;
  dist: number;
}

export interface SpatialArgsOpts {
  maxDist?: number;
  minGain?: number;
  panScale?: number;
  heightInfluence?: number;
  nonCritical?: boolean;
}

export function computeSpatialParams(
  listener: SpatialListener,
  wx: number | null | undefined,
  wz: number | null | undefined,
  {
    maxDist = 78,
    minGain = 0.0,
    panScale = 0.76,
    heightInfluence = 1.0,
    nonCritical = false,
    shedLevel = 0,
  }: SpatialArgsOpts & { shedLevel?: number } = {}
): SpatialParams {
  if (typeof wx !== 'number' || typeof wz !== 'number' || !Number.isFinite(wx) || !Number.isFinite(wz)) {
    return { gain: 1, pan: 0, airFreq: 14500, audible: true, dist: 0 };
  }
  const dx = wx - listener.x;
  const dz = wz - listener.z;
  const horizDist = Math.hypot(dx, dz);

  const effectiveMaxDist =
    nonCritical && shedLevel >= 2 ? maxDist * 0.62 : nonCritical && shedLevel === 1 ? maxDist * 0.8 : maxDist;

  if (horizDist > effectiveMaxDist && (minGain <= 0 || (nonCritical && shedLevel >= 1))) {
    return { gain: 0, pan: 0, airFreq: 1600, audible: false, dist: horizDist };
  }

  const zoomNorm = clamp((listener.height - 22) / 50, 0, 1);
  const zoomGain = 1.18 - 0.65 * zoomNorm * heightInfluence;
  const altOffset = Math.max(0, listener.height - 22) * 0.45;
  const dist3D = Math.hypot(horizDist, altOffset);

  const horizNorm = clamp(horizDist / Math.max(1, effectiveMaxDist), 0, 1);
  const att = Math.pow(1 - horizNorm, 1.85);
  const gain = clamp((minGain + (1 - minGain) * att) * zoomGain, 0, 1.25);

  const normDist3D = clamp(dist3D / (effectiveMaxDist + 14), 0, 1);
  const airFreq = clamp(Math.round(14500 - 12900 * Math.pow(normDist3D, 0.85)), 1600, 14500);

  // Project onto camera right vector scaled to visible screen width at current height
  const yaw = listener.yaw || 0;
  const rightDot = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  const panWidth = Math.max(18, listener.height * 0.62);
  const pan = clamp(rightDot / panWidth, -panScale, panScale);

  return { gain, pan, airFreq, audible: gain > 0.02, dist: horizDist };
}

interface PlaySampleOpts {
  flyby?: Flyby;
  world?: WorldSound;
  gain?: number;
  pan?: number;
  airFreq?: number;
  rate?: number;
  rateJitter?: number | null;
  reverb?: number;
  drive?: boolean;
  faction?: string | null;
  ignoreGlobalCap?: boolean;
}

interface RouteGainOpts {
  world?: WorldSound;
  drive?: boolean;
  reverb?: number;
  pan?: number;
  airFreq?: number;
  faction?: string | null;
  detune?: number;
  attack?: number;
  filterType?: BiquadFilterType;
  filterFreq?: number;
  filterEnd?: number;
  q?: number;
  carrierType?: OscillatorType;
  modType?: OscillatorType;
  warm?: boolean;
  brown?: boolean;
}

interface ExtendedAudioContext extends AudioContext {
  renderCapacity?: number;
  renderSizeHint?: string;
}

interface SynthVoiceExpiry {
  key: string;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

interface ActiveSfxVoice {
  world?: WorldSound;
  key: string;
  token: object;
  priority: number;
  effectiveGain: number;
  startTime: number;
  stopFn: (() => void) | null;
}

interface DistanceFilterBin {
  maxAirFreq: number;
  lpFreq: number;
  hpFreq: number;
}

const DISTANCE_FILTER_BINS: readonly DistanceFilterBin[] = [
  { maxAirFreq: 12000, lpFreq: 10500, hpFreq: 45 },
  { maxAirFreq: 9500, lpFreq: 8200, hpFreq: 80 },
  { maxAirFreq: 7500, lpFreq: 6200, hpFreq: 115 },
  { maxAirFreq: 5500, lpFreq: 4500, hpFreq: 155 },
  { maxAirFreq: 3800, lpFreq: 3000, hpFreq: 195 },
  { maxAirFreq: 2400, lpFreq: 1800, hpFreq: 235 },
];

const SFX_PRIORITY: Record<string, number> = {
  // Tier 5: Critical UI, strategic commands, cataclysms & signature orbital events
  click: 5,
  select: 5,
  order_move: 5,
  order_attack: 5,
  alert: 5,
  build_start: 5,
  build_complete: 5,
  research_complete: 5,
  promote: 5,
  recon_sweep: 5,
  crystal_detonate: 5,
  orbital_reentry: 5,
  orbital_impact: 5,
  orbital_aftershock: 5,
  rocket_launch: 5,
  sat_deploy: 5,
  mechazilla_catch: 5,
  radar_ping_jump: 5,
  radar_ping_lock: 5,
  radar_ping_superweapon: 5,
  // Tier 4: Major tactical impacts, collapses & expansion alerts
  emp_shockwave: 4,
  explosion_big: 4,
  bridge_collapse: 4,
  shield_break: 4,
  relic_dropped: 4,
  relic_stolen: 4,
  relic_pickup: 4,
  relic_alert: 4,
  relay_capture: 4,
  edict_activate: 4,
  wonder_stage: 4,
  facility_upgrade_complete: 4,
  launchpad_payload_lock: 4,
  crate_alarm: 4,
  cache_pickup: 4,
  ion_thunder: 4,
  stage_sep: 4,
  sonic_boom: 4,
  sleeper_spring: 4,
  aegis_shield: 4,
  radar_ping_attack: 4,
  radar_ping_unit_attack: 4,
  radar_ping_enemy: 4,
  // Tier 3: Medium weapons & impacts
  shot_rail: 3,
  shot_prism: 3,
  shot_city_beam: 3,
  airlift: 3,
  pounce: 2,
  impact_metal: 2,
  impact_armor: 3,
  acid_surge: 4,
  shot_mortar: 3,
  shot_shell: 3,
  shot_missile: 3,
  shot_swarm: 3,
  explosion_small: 3,
  crater_impact: 3,
  sat_burnup: 3,
  wall_upgrade: 3,
  geotap_vent: 3,
  cryo_hiss: 3,
  market_trade: 3,
  maglev_horn: 3,
  sacred_pulse: 3,
  factory_bay_rollout: 2,
  // Tier 2: Light rapid weapons, drones & maintenance
  shot_tracer: 2,
  shot_flame: 2,
  drone_launch: 2,
  drone_return: 2,
  // Tier 1: Automatic work and movement yield to all foreground effects.
  unload: 1,
  repair_weld: 1,
  scrap_sift: 1,
  scrap_bolt: 1,
  refinery_cracker_pulse: 1,
  smelter_arc_pour: 1,
  air_move: 1,
  air_rush: 2,
  vehicle_move: 1,
  convoy: 1,
  turbine: 1,
  harvest: 1,
  wreckage_fire: 1,
};

interface ExtendedPlaybackStats {
  fallbackFramesEvents?: number;
  underrunCount?: number;
  fallbackFramesDuration?: number;
  averageLatency?: number;
  latency?: number;
  minimumLatency?: number;
  maximumLatency?: number;
  renderCapacity?: number;
}

const variantUrls = (key: string): string[] => [
  `./assets/sfx/${key}.mp3`,
  `./assets/sfx/${key}_v2.mp3`,
  `./assets/sfx/${key}_v3.mp3`,
  `./assets/sfx/${key}_v4.mp3`,
];

// Air combat shares ground combat's sample bank and voice limits.
const AIR_SHOTS: Record<string, { sample: string; rate: number }> = {
  sam: { sample: 'shot_missile', rate: 0.79 },
  interceptor: { sample: 'shot_missile', rate: 1.24 },
  gunship: { sample: 'shot_tracer', rate: 0.85 },
  airburst: { sample: 'explosion_small', rate: 1.43 },
};

export const SFX_MANIFEST: Record<string, SfxManifestEntry> = {
  battle_reports: { urls: ['./assets/sfx/battle_reports.mp3'], gain: 1, jitter: 0, maxConcurrent: 1 },
  battle_rumble: { urls: ['./assets/sfx/battle_rumble.mp3'], gain: 1, jitter: 0, maxConcurrent: 1 },
  canyon: { urls: ['./assets/sfx/canyon.mp3'], gain: 0.32, jitter: 0.14, maxConcurrent: 1 },
  horizon: { urls: ['./assets/sfx/horizon.mp3'], gain: 0.68, jitter: 0.1, maxConcurrent: 2 },
  convoy: { urls: ['./assets/sfx/convoy.mp3'], gain: 0.115, jitter: 0.04, maxConcurrent: 2 },
  turbine: { urls: ['./assets/sfx/turbine.mp3'], gain: 0.13, jitter: 0.04, maxConcurrent: 2 },
  click: { urls: variantUrls('click'), gain: 0.48, jitter: 0.04, maxConcurrent: 1 },
  select: { urls: variantUrls('select'), gain: 0.45, jitter: 0.03, maxConcurrent: 1 },
  order_move: { urls: variantUrls('order_move'), gain: 0.5, jitter: 0.03, maxConcurrent: 1 },
  order_attack: { urls: variantUrls('order_attack'), gain: 0.56, jitter: 0.03, maxConcurrent: 1 },
  build_start: { urls: ['./assets/sfx/build_start.mp3'], gain: 0.62, jitter: 0.03, maxConcurrent: 1 },
  build_complete: {
    urls: [
      './assets/sfx/build_complete.mp3',
      './assets/sfx/build_complete_v2.mp3',
      './assets/sfx/build_complete_v3.mp3',
    ],
    gain: 0.68,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  research_complete: {
    urls: [
      './assets/sfx/research_complete.mp3',
      './assets/sfx/research_complete_v2.mp3',
      './assets/sfx/research_complete_v3.mp3',
    ],
    gain: 0.68,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  promote: {
    urls: ['./assets/sfx/promote.mp3', './assets/sfx/promote_v2.mp3', './assets/sfx/promote_v3.mp3'],
    gain: 0.66,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  recon_sweep: { urls: ['./assets/sfx/recon_sweep.mp3'], gain: 0.62, jitter: 0.03, maxConcurrent: 1 },
  harvest: { urls: variantUrls('harvest'), gain: 0.25, jitter: 0.05, maxConcurrent: 1, postEndGapSec: 0.35 },
  unload: { urls: variantUrls('unload'), gain: 0.18, jitter: 0.05, maxConcurrent: 1 },
  shot_tracer: { urls: variantUrls('shot_tracer'), gain: 0.46, jitter: 0.08, maxConcurrent: 2 },
  shot_shell: { urls: variantUrls('shot_shell'), gain: 0.68, jitter: 0.06, maxConcurrent: 2 },
  shot_mortar: { urls: variantUrls('shot_mortar'), gain: 0.72, jitter: 0.06, maxConcurrent: 2 },
  shot_missile: { urls: variantUrls('shot_missile'), gain: 0.62, jitter: 0.06, maxConcurrent: 2 },
  shot_swarm: { urls: variantUrls('shot_swarm'), gain: 0.64, jitter: 0.06, maxConcurrent: 2 },
  shot_flame: { urls: variantUrls('shot_flame'), gain: 0.58, jitter: 0.07, maxConcurrent: 2 },
  vehicle_move: {
    urls: ['./assets/sfx/vehicle_move.mp3', './assets/sfx/vehicle_move_v2.mp3'],
    gain: 0.18,
    jitter: 0.045,
    maxConcurrent: 1,
  },
  scrap_sift: {
    urls: ['./assets/sfx/scrap_sift.mp3', './assets/sfx/scrap_sift_v2.mp3'],
    gain: 0.14,
    jitter: 0.07,
    maxConcurrent: 1,
  },
  air_rush: { urls: ['./assets/sfx/air_rush.mp3'], gain: 0.24, jitter: 0.1, maxConcurrent: 1 },
  air_move: { urls: ['./assets/sfx/air_move.mp3'], gain: 0.125, jitter: 0.08, maxConcurrent: 1 },
  airlift: { urls: ['./assets/sfx/airlift.mp3'], gain: 0.52, jitter: 0.04, maxConcurrent: 1 },
  pounce: { urls: ['./assets/sfx/pounce.mp3'], gain: 0.58, jitter: 0.07, maxConcurrent: 2 },
  impact_armor: {
    urls: ['./assets/sfx/impact_armor.mp3', './assets/sfx/impact_armor_v2.mp3', './assets/sfx/impact_armor_v3.mp3'],
    gain: 0.61,
    jitter: 0.075,
    maxConcurrent: 3,
  },
  impact_metal: { urls: ['./assets/sfx/impact_metal.mp3'], gain: 0.38, jitter: 0.1, maxConcurrent: 2 },
  acid_surge: { urls: ['./assets/sfx/acid_surge.mp3'], gain: 0.72, jitter: 0.05, maxConcurrent: 2 },
  shot_city_beam: { urls: ['./assets/sfx/shot_city_beam.mp3'], gain: 0.76, jitter: 0.055, maxConcurrent: 3 },
  shot_prism: { urls: variantUrls('shot_prism'), gain: 0.68, jitter: 0.05, maxConcurrent: 2 },
  shot_rail: { urls: variantUrls('shot_rail'), gain: 0.78, jitter: 0.04, maxConcurrent: 2 },
  emp_shockwave: {
    urls: ['./assets/sfx/emp_shockwave.mp3', './assets/sfx/emp_shockwave_v2.mp3', './assets/sfx/emp_shockwave_v3.mp3'],
    gain: 0.75,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  explosion_small: { urls: variantUrls('explosion_small'), gain: 0.66, jitter: 0.07, maxConcurrent: 2 },
  explosion_big: { urls: variantUrls('explosion_big'), gain: 0.8, jitter: 0.05, maxConcurrent: 2 },
  crystal_detonate: {
    urls: [
      './assets/sfx/crystal_detonate.mp3',
      './assets/sfx/crystal_detonate_v2.mp3',
      './assets/sfx/crystal_detonate_v3.mp3',
    ],
    gain: 0.78,
    jitter: 0.05,
    maxConcurrent: 2,
  },
  wall_upgrade: {
    urls: ['./assets/sfx/wall_upgrade.mp3', './assets/sfx/wall_upgrade_v2.mp3'],
    gain: 0.68,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  relic_dropped: {
    urls: ['./assets/sfx/relic_dropped.mp3', './assets/sfx/relic_dropped_v2.mp3'],
    gain: 0.72,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  relic_stolen: {
    urls: ['./assets/sfx/relic_stolen.mp3', './assets/sfx/relic_stolen_v2.mp3'],
    gain: 0.78,
    jitter: 0.03,
    maxConcurrent: 1,
  },
  sacred_pulse: {
    urls: ['./assets/sfx/sacred_pulse.mp3', './assets/sfx/sacred_pulse_v2.mp3'],
    gain: 0.62,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  repair_weld: {
    urls: ['./assets/sfx/repair_weld.mp3', './assets/sfx/repair_weld_v2.mp3'],
    gain: 0.115,
    jitter: 0.04,
    maxConcurrent: 1,
    postEndGapSec: 3.5,
  },
  shield_break: {
    urls: ['./assets/sfx/shield_break.mp3', './assets/sfx/shield_break_v2.mp3'],
    gain: 0.74,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  relay_capture: {
    urls: ['./assets/sfx/relay_capture.mp3', './assets/sfx/relay_capture_v2.mp3'],
    gain: 0.72,
    jitter: 0.03,
    maxConcurrent: 1,
  },
  alert: { urls: ['./assets/sfx/alert.mp3'], gain: 0.52, jitter: 0.02, maxConcurrent: 1 },
  ...EXPANSION_SFX_MANIFEST,
  ...WAVE2_SFX_MANIFEST,
};

export const VOICE_MULTI_VARIANT_CUES = new Set([
  'under_attack',
  'unit_under_attack',
  'construction_complete',
  'unit_ready',
  'enemy_detected',
  'enemy_relic',
]);

export const VOICE_CUES: readonly string[] = [
  'low_power',
  'silos_full',
  'under_attack',
  'unit_under_attack',
  'enemy_detected',
  'construction_complete',
  'unit_ready',
  'research_complete',
  'superweapon_ready',
  'insufficient_funds',
  ...EXPANSION_VOICE_CUES,
  'relic_picked_up',
  'relic_dropped',
  'enemy_relic_socketed',
  'relic_stolen',
  'relay_captured',
  'harvester_under_attack',
  'voice_online',
  'voice_cmd_ack',
  'voice_cmd_denied',
  'yard_under_attack',
  'yard_critical',
  'yard_lost',
  'victory_signoff',
  'defeat_signoff',
  'doomsday_built',
  'doomsday_ready',
  'doomsday_launch',
  'wonder_stage',
  'wave_telegraph',
  'wave_start',
  'wave_boss',
  'wave_event',
  'wave_cleared',
];
const VOICE_CUES_SET = new Set<string>(VOICE_CUES);
export const CORE_PRELOAD_KEYS = new Set<string>([
  'select',
  'order_move',
  'order_attack',
  'click',
  'shot_prism',
  'shot_city_beam',
  'shot_shell',
  'shot_missile',
  'shot_tracer',
  'alert',
  'explosion_small',
  'impact_armor',
  'explosion_big',
  'build_start',
  'build_complete',
]);

export const VOICE_COOLDOWNS: Record<string, number> = {
  under_attack: 12,
  unit_under_attack: 14,
  harvester_under_attack: 10,
  enemy_detected: 28,
  low_power: 45,
  silos_full: 45,
  insufficient_funds: 15,
  construction_complete: 2.5,
  unit_ready: 2.5,
  research_complete: 12,
  superweapon_ready: 15,
  relic_picked_up: 8,
  relic_dropped: 6,
  enemy_relic_socketed: 8,
  relic_stolen: 6,
  relay_captured: 6,
  voice_online: 4,
  voice_cmd_ack: 0.6,
  voice_cmd_denied: 1.5,
  yard_under_attack: 24,
  yard_critical: 22,
  yard_lost: 15,
  victory_signoff: 15,
  defeat_signoff: 15,
  doomsday_built: 8,
  doomsday_ready: 6,
  doomsday_launch: 8,
  wonder_stage: 6,
  wave_telegraph: 8,
  wave_start: 6,
  wave_boss: 8,
  wave_event: 8,
  wave_cleared: 6,
  ...EXPANSION_VOICE_COOLDOWNS,
};

export const VOICE_PRIORITY: Record<string, number> = {
  // Tier 5 — Match / Fatal (preempts active + flushes queue)
  yard_lost: 5,
  victory_signoff: 5,
  defeat_signoff: 5,
  // Tier 4 — Strategic Critical (preempts Tier <= 2; front of queue; bypasses pacing gap; 6.0s TTL)
  yard_critical: 4,
  orbital_warning: 4,
  superweapon_ready: 4,
  doomsday_ready: 4,
  doomsday_launch: 4,
  wonder_stage: 4,
  wave_boss: 4,
  relic_stolen: 4,
  enemy_relic_socketed: 4,
  // Tier 3 — Tactical Alert (queued max 2 pending; 3.5s TTL)
  yard_under_attack: 3,
  under_attack: 3,
  harvester_under_attack: 3,
  ion_storm: 3,
  doomsday_built: 3,
  wave_telegraph: 3,
  wave_start: 3,
  wave_event: 3,
  relic_secured: 3,
  enemy_relic: 3,
  relic_picked_up: 3,
  voice_cmd_denied: 3,
  // Tier 2 — Recon / Secondary (queued only if queue empty; 2.0s TTL)
  unit_under_attack: 2,
  enemy_detected: 2,
  relic_dropped: 2,
  relic_detected: 2,
  bridge_destroyed: 2,
  relay_captured: 2,
  wave_cleared: 2,
  low_power: 2,
  silos_full: 2,
  research_complete: 2,
  voice_online: 2,
  voice_cmd_ack: 2,
  // Tier 1 — Macro / Routine (immediate-or-drop; 0.0s TTL)
  unit_ready: 1,
  construction_complete: 1,
  cache_recovered: 1,
  tech_captured: 1,
  insufficient_funds: 1,
};

export const VOICE_TTL: Record<number, number> = {
  5: Number.POSITIVE_INFINITY,
  4: 6.0,
  3: 3.5,
  2: 2.0,
  1: 0.0,
};

export const VOICE_CATEGORY: Record<string, VoiceCategory> = {
  under_attack: 'combat_alert',
  unit_under_attack: 'combat_alert',
  harvester_under_attack: 'combat_alert',
  yard_under_attack: 'combat_alert',
  enemy_detected: 'recon',
  relic_picked_up: 'relic_transit',
  relic_dropped: 'relic_transit',
  enemy_relic: 'relic_transit',
  relic_detected: 'relic_transit',
  relic_stolen: 'relic_milestone',
  relic_secured: 'relic_milestone',
  enemy_relic_socketed: 'relic_milestone',
  low_power: 'resources',
  silos_full: 'resources',
  insufficient_funds: 'resources',
  voice_cmd_ack: 'command',
  voice_cmd_denied: 'command',
  doomsday_built: 'strategic',
  doomsday_ready: 'strategic',
  doomsday_launch: 'strategic',
  wonder_stage: 'strategic',
  wave_telegraph: 'wave',
  wave_start: 'wave',
  wave_boss: 'wave',
  wave_event: 'wave',
  wave_cleared: 'wave',
  unit_ready: 'macro',
  construction_complete: 'macro',
  cache_recovered: 'macro',
  tech_captured: 'macro',
  relay_captured: 'macro',
};

export const VOICE_CATEGORY_COOLDOWNS: Record<VoiceCategory, number> = {
  combat_alert: 14,
  recon: 28,
  relic_transit: 20,
  relic_milestone: 8,
  resources: 12,
  command: 6,
  strategic: 4,
  wave: 4,
  macro: 16,
};

// Different routine cues used to fill every gap left by one another. Keep two starts
// per 15 s, leaving core, combat and critical warnings on their own escalation rules.
const ROUTINE_WINDOW_SEC = 15;
const ROUTINE_LIMIT = 2;
function isRoutineVoice(priority: number, category: VoiceCategory | null): boolean {
  return priority < 4 && category !== 'combat_alert' && category !== 'relic_transit' && category !== 'relic_milestone';
}

const COMBAT_ALERT_RANK: Record<string, number> = {
  unit_under_attack: 1,
  under_attack: 2,
  harvester_under_attack: 3,
  yard_under_attack: 4,
};

const FATIGUE_CATEGORIES = new Set<VoiceCategory>(['combat_alert', 'recon', 'relic_transit']);

/** Localized Tier 2 cues whose spoken line is skipped while the spot is already on screen. */
export const VIEWPORT_SUPPRESSIBLE_CUES: ReadonlySet<string> = new Set([
  'enemy_detected',
  'unit_under_attack',
  'relic_dropped',
]);

export interface AnnounceVoiceEvent {
  cue?: string | null;
  voiced?: boolean;
  voiceForTeam?: number;
  wx?: number;
  wz?: number;
}

export interface AnnounceVoiceContext {
  gameOver: boolean;
  /** True when the team is the viewer's own team or an ally. */
  isOwnOrAlly: (team: number) => boolean;
  /** True when the world position sits inside the inner part of the viewport. */
  inViewport: (wx: number, wz: number) => boolean;
}

/**
 * Decide, on the viewer's side, whether a sim `announce` event is spoken. The event itself
 * (ping, toast, music, banter) is handled regardless; this only gates playAnnouncement().
 */
export function shouldVoiceAnnounceEvent(ev: AnnounceVoiceEvent, ctx: AnnounceVoiceContext): boolean {
  const cue = ev.cue;
  if (!cue || cue === 'path_blocked') return false;
  if (ctx.gameOver) return false;
  if (ev.voiced === false) {
    const team = ev.voiceForTeam;
    if (typeof team !== 'number' || !ctx.isOwnOrAlly(team)) return false;
  }
  if (
    VIEWPORT_SUPPRESSIBLE_CUES.has(cue) &&
    typeof ev.wx === 'number' &&
    typeof ev.wz === 'number' &&
    Number.isFinite(ev.wx) &&
    Number.isFinite(ev.wz) &&
    ctx.inViewport(ev.wx, ev.wz)
  ) {
    return false;
  }
  return true;
}

const NON_CRITICAL_RAPID_CUES = new Set([
  'shot_tracer',
  'shot_shell',
  'shot_mortar',
  'shot_missile',
  'shot_swarm',
  'shot_flame',
  'shot_prism',
  'shot_city_beam',
  'shot_rail',
  'harvest',
  'unload',
  'repair_weld',
  'logistics_lock',
  'logistics_down',
  'scrap_sift',
  'scrap_bolt',
  'vehicle_move',
  'air_move',
  'airlift',
  'pounce',
  'impact_metal',
  'impact_armor',
  'aegis_pulse',
  'prism_refract',
  'explosion_small',
  'wreckage_fire',
  'sacred_pulse',
  'refinery_cracker_pulse',
  'smelter_arc_pour',
]);

/** Expansion cues heard only near their source: past their range they are silent, not a quiet far-off call. */
const LOCAL_ONLY_EXPANSION_CUES = new Set([
  'maglev_horn',
  'factory_bay_rollout',
  'refinery_cracker_pulse',
  'smelter_arc_pour',
]);

/** Per-cue minimum cooldowns (seconds) for rate-limited active-work & milestone expansion cues. */
const EXPANSION_CUE_COOLDOWNS: Readonly<Record<string, number>> = {
  logistics_lock: 0.55,
  logistics_down: 0.25,
  vehicle_move: 6.5,
  air_move: 7.0,
  scrap_sift: 6.0,
  scrap_bolt: 5.5,
  airlift: 0.55,
  aegis_pulse: 0.23,
  impact_metal: 0.11,
  refinery_cracker_pulse: 3.5,
  smelter_arc_pour: 3.5,
  factory_bay_rollout: 1.8,
  facility_upgrade_complete: 0.25,
  launchpad_payload_lock: 0.35,
};

/** Tighter spatial falloff radius for local industrial/production work cues so they stay grounded near camera. */
const LOCAL_WORK_MAX_DIST: Readonly<Record<string, number>> = {
  logistics_lock: 36,
  logistics_down: 46,
  repair_weld: 28,
  scrap_sift: 24,
  scrap_bolt: 28,
  vehicle_move: 36,
  air_move: 44,
  impact_metal: 52,
  pounce: 60,
  refinery_cracker_pulse: 36,
  smelter_arc_pour: 36,
  factory_bay_rollout: 44,
};

const WORK_CUES = new Set([
  'logistics_lock',
  'harvest',
  'unload',
  'repair_weld',
  'scrap_sift',
  'scrap_bolt',
  'refinery_cracker_pulse',
  'smelter_arc_pour',
  'factory_bay_rollout',
]);

const PRESERVED_CRITICAL_CUES = new Set([
  'click',
  'select',
  'order_move',
  'order_attack',
  'alert',
  'build_start',
  'build_complete',
  'research_complete',
  'promote',
  'recon_sweep',
  'emp_shockwave',
  'crystal_detonate',
  'relic_dropped',
  'relic_stolen',
  'relic_pickup',
  'relic_alert',
  'relay_capture',
  'edict_activate',
  'wonder_stage',
  'facility_upgrade_complete',
  'launchpad_payload_lock',
  'orbital_reentry',
  'orbital_impact',
  'orbital_aftershock',
]);

export const FACTION_AUDIO_PROFILES: Record<string, FactionAudioProfile> = {
  ironbloom: {
    id: 'ironbloom',
    pitchMult: 0.93,
    pitchRange: [0.9, 0.96],
    eqType: 'peaking',
    eqFreq: 140,
    eqGain: 4.0,
    eqQ: 1.0,
    driveDefault: true,
    vocoder: {
      level: 'heavy-industrial',
      playbackRate: 0.96,
      hpFreq: 360,
      lpFreq: 3100,
      carrierFreq: 62,
      carrierType: 'sawtooth',
      wet: 0.55,
      combDelaySec: 0.0075,
      combFeedback: 0.44,
      gritAmount: 2.35,
    },
  },
  glassbone: {
    id: 'glassbone',
    pitchMult: 1.12,
    pitchRange: [1.08, 1.16],
    eqType: 'highshelf',
    eqFreq: 3200,
    eqGain: 3.5,
    eqQ: 0.7,
    driveDefault: false,
    vocoder: {
      level: 'crisp-synthetic',
      playbackRate: 1.03,
      hpFreq: 240,
      shelfFreq: 3000,
      shelfGain: 4.0,
      carriers: [
        { freq: 130, type: 'sine', amp: 0.65 },
        { freq: 260, type: 'sine', amp: 0.35 },
      ],
      wet: 0.4,
      combDelaySec: 0.0041,
      combFeedback: 0.36,
    },
  },
  chitin: {
    id: 'chitin',
    pitchMult: 0.9,
    pitchRange: [0.86, 0.94],
    formants: [
      { freq: 520, gain: 5.0, q: 2.4 },
      { freq: 1600, gain: 4.5, q: 2.6 },
    ],
    driveDefault: false,
    vocoder: {
      level: 'heavy-alien-chorus',
      playbackRate: 0.84,
      carriers: [
        { freq: 38, type: 'sawtooth', amp: 0.58 },
        { freq: 94, type: 'triangle', amp: 0.42 },
      ],
      wet: 0.68,
      formants: [
        { freq: 460, gain: 6.5, q: 3.2 },
        { freq: 1450, gain: 5.8, q: 3.6 },
      ],
      chorusDelaysSec: [0.016, 0.024],
      chorusFeedback: 0.28,
    },
  },
  ...WAVE2_FACTION_AUDIO_PROFILES,
};

const SUPPORTED_VOICE_LOCALES = new Set<string>(SUPPORTED_LOCALES);

function normalizeVoiceLocale(locale: unknown): SupportedLocale {
  if (typeof locale === 'string' && SUPPORTED_VOICE_LOCALES.has(locale)) {
    return locale as SupportedLocale;
  }
  return DEFAULT_LOCALE;
}

/**
 * Trim robotic vocoder modulation for CJK / tonal languages (`zh-CN`, `ko`, `ja`) so
 * Mandarin lexical tones, Korean consonants, and Japanese crispness remain intelligible.
 * Non-CJK locales (`en`, `ru`, `de`, `es`) pass through unchanged.
 */
export function tuneVocoderForLocale(vocoder: VocoderProfile, locale: SupportedLocale): VocoderProfile {
  if (!CJK_LOCALES.has(locale)) return vocoder;
  return {
    ...vocoder,
    wet: vocoder.wet * 0.65,
    playbackRate: clamp(vocoder.playbackRate, 0.92, 1.04),
    lpFreq: vocoder.lpFreq !== undefined ? Math.max(vocoder.lpFreq, 3800) : 3800,
  };
}

/**
 * Build the ordered candidate URL chain for a localized faction voice clip:
 * 1. `./assets/sfx/voices/${locale}/${fac}/${clip}.mp3`
 * 2. `./assets/sfx/voices/${locale}/${fallbackFac}/${clip}.mp3` (if `fac` has a fallback faction)
 * 3. `./assets/sfx/voices/en/${fac}/${clip}.mp3` (when `locale !== 'en'`)
 * 4. `./assets/sfx/voices/en/${fallbackFac}/${clip}.mp3` (when `locale !== 'en'` and `fallbackFac` exists)
 */
export function getVoiceFallbackUrls(locale: SupportedLocale, faction: string, clip: string): string[] {
  const loc = normalizeVoiceLocale(locale);
  const fac = normalizeFaction(faction);
  const fallbackFac = fac === 'aurelia' ? 'glassbone' : fac === 'rustborn' ? 'ironbloom' : null;
  const urls: string[] = [`./assets/sfx/voices/${loc}/${fac}/${clip}.mp3`];
  if (fallbackFac) {
    urls.push(`./assets/sfx/voices/${loc}/${fallbackFac}/${clip}.mp3`);
  }
  if (loc !== DEFAULT_LOCALE) {
    urls.push(`./assets/sfx/voices/${DEFAULT_LOCALE}/${fac}/${clip}.mp3`);
    if (fallbackFac) {
      urls.push(`./assets/sfx/voices/${DEFAULT_LOCALE}/${fallbackFac}/${clip}.mp3`);
    }
  }
  return urls;
}

const VOICE_CLIP_INDEX = new Map(voiceClipLengths.cues.split(' ').map((cue, i) => [cue, i]));

/** Length of an announcer clip without loading it; NaN when it was not measured (tools/measure-voice-clips.mjs). */
export function voiceClipSeconds(locale: SupportedLocale, faction: string, cue: string): number {
  const row = (voiceClipLengths.hundredths as Record<string, string>)[`${locale}/${faction}`];
  const i = VOICE_CLIP_INDEX.get(cue);
  return row && i !== undefined ? Number(row.split(' ')[i]) / 100 : NaN;
}

function normalizeFaction(faction: unknown, fallback = 'ironbloom'): string {
  if (typeof faction === 'string') {
    const k = faction.toLowerCase();
    if (FACTION_AUDIO_PROFILES[k]) return k;
  }
  return FACTION_AUDIO_PROFILES[fallback] ? fallback : 'ironbloom';
}

export class AudioEngine {
  get legendVoiceEnabled() {
    return !this._voicesDisabled && this._effectsAudible();
  }
  get announcing() {
    return this._voicePlaying || this._voiceQueue.length > 0;
  }
  private _world?: WorldMixer;
  private readonly _takes = new WeakMap<Clip, Take>();
  private readonly _packed = new PackedClips();
  private _battle?: BattleBeds;
  private _ambienceInput?: BiquadFilterNode;
  private _musicPresence?: BiquadFilterNode;
  private readonly _motors = new Map<number, { token: object; steer: (m: Motor) => void }>();
  private _motorsUpdatedAt = -Infinity;
  ctx: ExtendedAudioContext | null;
  master: GainNode | null;
  sfxGain: GainNode | null;
  voiceGain: GainNode | null;
  musicGain: GainNode | null;
  musicLowpass: BiquadFilterNode | null;
  voiceAnalyser: AnalyserNode | null;
  private _voiceFreqData: Uint8Array<ArrayBuffer> | null;
  warmShelf: BiquadFilterNode | null;
  presenceDip: BiquadFilterNode | null;
  airLowpass: BiquadFilterNode | null;
  compressor: DynamicsCompressorNode | null;
  outputLimiter: WaveShaperNode | null;
  driveNode: WaveShaperNode | null;
  vocoderGritCurve: Float32Array<ArrayBuffer> | null;
  reverbNode: ConvolverNode | null;
  reverbLowpass: BiquadFilterNode | null;
  reverbSend: GainNode | null;
  noiseBuffer: AudioBuffer | null;
  warmNoiseBuffer: AudioBuffer | null;
  brownNoiseBuffer: AudioBuffer | null;
  localFaction: string;
  private voiceLocale: SupportedLocale;
  private _musicEngine: MusicEngineDuckTarget | null;
  samples: Map<string, Clip[]>;
  private _samplesStarted: boolean;
  private _lastVariantIdx: Map<string, number>;
  private _activeVoices: Map<string, Set<object>>;
  private _activeVoiceMeta: Map<object, ActiveSfxVoice>;
  private _synthExpiries: Map<object, SynthVoiceExpiry>;
  private _currentSynthStopFns: Array<() => void> | null;
  private _resumeWaitSince: number | null;
  private _stateChangeCtx: AudioContext | null;
  private _blockedUntil: Map<string, number>;
  private _totalActiveVoices: number;
  maxGlobalVoices: number;
  private _renderSizeHintActive: boolean;
  private _shedLevel: number;
  private _lastStatsPollSec: number;
  private _lastUnderrunAtSec: number;
  private _audioStats: AudioStatsSnapshot;
  private _voiceDuckActive: boolean;
  private _voiceDuckSfxFactor: number;
  private _voiceDuckMusicFactor: number;
  private _inputDuckActive: boolean;
  private _inputDuckSfxFactor: number;
  private _inputDuckMusicFactor: number;
  private _sfxDuckFactor: number;
  private _defeatMixActive: boolean;
  private _announcementListeners: Set<(payload: AnnouncementEvent) => void>;
  private _voiceBuffers: Map<string, Clip>;
  private _voiceVariants: Map<string, Clip[]>;
  private _voiceLoading: Map<string, Promise<Clip | null>>;
  private _voicesDisabled = false;
  private _voiceQueue: QueuedAnnouncement[];
  private _voicePlaying: boolean;
  private _activeAnnouncement: QueuedAnnouncement | null;
  private _activeVoiceSource: AudioBufferSourceNode | null;
  private _activeVoiceEnvelope: GainNode | null;
  private _activeVoiceCleanup: (() => void) | null;
  private _voiceDrainTimer: ReturnType<typeof setTimeout> | null;
  private _voiceSafetyTimer: ReturnType<typeof setTimeout> | null;
  private _voiceGeneration: number;
  private readonly _routineStarts: number[] = [];
  private _lastCueReadyAt: Map<string, number>;
  private _lastCategoryReadyAt: Map<VoiceCategory, number>;
  private _categoryHistory: Map<VoiceCategory, number[]>;
  private _lastCombatAlertAt: number;
  private _lastCombatAlertRank: number;
  private _lastTier3CombatAt: number;
  private _lastVoiceEndedAt: number;
  private _factionDryBus: Map<string, AudioNode>;
  private _factionDriveBus: Map<string, AudioNode>;
  private _distanceBusCache: WeakMap<AudioNode, AudioNode[]>;
  private _driveCurveCache: Map<number, Float32Array<ArrayBuffer>>;
  /** Every effect, voice and ambience file loads through here, and only while effects are audible. */
  private readonly _loads = new AudioLoadQueue(() => Boolean(this.ctx) && this._effectsAudible());
  private _asleep = false;
  private _voicePreloadedFactions: Set<string>;
  muted: boolean;
  captionsEnabled: boolean;
  volume: number;
  masterVolume: number;
  listener: { x: number; z: number; height: number; yaw: number };
  private _lastPlayed: Map<string, number>;

  constructor({ music = null }: AudioEngineOptions = {}) {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.voiceGain = null;
    this.musicGain = null;
    this.musicLowpass = null;
    this.voiceAnalyser = null;
    this._voiceFreqData = null;
    this.warmShelf = null;
    this.presenceDip = null;
    this.airLowpass = null;
    this.compressor = null;
    this.outputLimiter = null;
    this.driveNode = null;
    this.vocoderGritCurve = null;
    this.reverbNode = null;
    this.reverbLowpass = null;
    this.reverbSend = null;
    this.noiseBuffer = null;
    this.warmNoiseBuffer = null;
    this.brownNoiseBuffer = null;

    this.localFaction = 'ironbloom';
    this.voiceLocale = normalizeVoiceLocale(getContentLocale());
    this._musicEngine = music || null;

    this.samples = new Map();
    this._samplesStarted = false;
    this._lastVariantIdx = new Map();
    this._activeVoices = new Map();
    this._activeVoiceMeta = new Map();
    this._synthExpiries = new Map();
    this._currentSynthStopFns = null;
    this._resumeWaitSince = null;
    this._stateChangeCtx = null;
    this._blockedUntil = new Map();
    this._totalActiveVoices = 0;
    this.maxGlobalVoices = 12;

    // Hardware render quantum & playbackStats glitch telemetry
    this._renderSizeHintActive = false;
    this._shedLevel = 0;
    this._lastStatsPollSec = -999;
    this._lastUnderrunAtSec = -999;
    this._audioStats = {
      underrunCount: 0,
      fallbackDurationSec: 0,
      lastEvents: 0,
      lastDurationSec: 0,
      averageLatencyMs: null,
      minimumLatencyMs: null,
      maximumLatencyMs: null,
      renderCapacity: null,
    };

    // Automatic voice & PTT input ducking state
    this._voiceDuckActive = false;
    this._voiceDuckSfxFactor = 1.0;
    this._voiceDuckMusicFactor = 0.56;
    this._inputDuckActive = false;
    this._inputDuckSfxFactor = 1.0;
    this._inputDuckMusicFactor = 0.28;
    this._sfxDuckFactor = 1.0;
    this._defeatMixActive = false;
    this._announcementListeners = new Set();

    // Robotic vocoder announcer state
    this._voiceBuffers = new Map();
    this._voiceVariants = new Map();
    this._voiceLoading = new Map();
    this._voiceQueue = [];
    this._voicePlaying = false;
    this._activeAnnouncement = null;
    this._activeVoiceSource = null;
    this._activeVoiceEnvelope = null;
    this._activeVoiceCleanup = null;
    this._voiceDrainTimer = null;
    this._voiceSafetyTimer = null;
    this._voiceGeneration = 0;
    this._lastCueReadyAt = new Map();
    this._lastCategoryReadyAt = new Map();
    this._categoryHistory = new Map();
    this._lastCombatAlertAt = -999;
    this._lastCombatAlertRank = 0;
    this._lastTier3CombatAt = -999;
    this._lastVoiceEndedAt = -999;
    this._factionDryBus = new Map();
    this._factionDriveBus = new Map();
    this._distanceBusCache = new WeakMap();
    this._driveCurveCache = new Map();
    this._voicePreloadedFactions = new Set();

    this.muted = false;
    this.captionsEnabled = true;
    this.volume = 0.72; // SFX & voice bus volume (0..1)
    this.masterVolume = 0.85; // Global master volume (0..1)
    this.listener = { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5, height: 42, yaw: 0 };
    this._lastPlayed = new Map();
  }

  attachMusicEngine(musicEngine: MusicEngineDuckTarget | null): void {
    this._musicEngine = musicEngine || null;
    if (this._musicEngine && this.ctx && this.musicGain) {
      this._musicEngine.attachWebAudio?.(this.ctx, this.musicGain, this.musicLowpass);
    }
  }

  /**
   * Ask a suspended or interrupted context to run again. Music shares this context, so this runs
   * whatever the SFX mute says. Called from user gestures, page visibility and state changes.
   */
  resumeContext(): void {
    const ctx = this.ctx;
    if (!ctx || this._asleep) return;
    const state = String(ctx.state);
    if (state === 'running' || state === 'closed') return;
    let pending: Promise<void> | undefined;
    try {
      pending = ctx.resume();
    } catch {
      return;
    }
    Promise.resolve(pending)
      .then(() => this._onContextRunning())
      .catch(() => {});
  }

  /** The browser says the connection is back: ask again now for whatever failed. */
  retryLoads(): void {
    this._loads.retryNow();
  }

  /** Stop the shared context while nobody can hear it (see syncAudioSleep in main.ts), and start it again. */
  setAsleep(asleep: boolean): void {
    if (this._asleep === asleep) return;
    this._asleep = asleep;
    const ctx = this.ctx;
    if (!ctx || String(ctx.state) === 'closed') return;
    // Woken before it has finished suspending, the context still reports 'running', so always ask.
    const settled = asleep ? ctx.suspend() : ctx.resume().then(() => this._onContextRunning());
    settled.catch(() => {});
  }

  private _onContextRunning(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._resumeWaitSince = null;
    this._drainVoiceQueue();
  }

  private _watchContextState(ctx: AudioContext): void {
    if (this._stateChangeCtx === ctx || typeof ctx.addEventListener !== 'function') return;
    this._stateChangeCtx = ctx;
    ctx.addEventListener('statechange', () => {
      if (this.ctx !== ctx) return;
      const state = String(ctx.state);
      if (state === 'running') {
        this._onContextRunning();
        return;
      }
      if (state === 'closed') return;
      // Suspended or interrupted by the system: try again while the page is on screen. Browsers
      // that need a gesture refuse here; the next gesture resumes it.
      const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
      if (visible) this.resumeContext();
    });
  }

  onAnnouncement(cb: (payload: AnnouncementEvent) => void): () => void {
    if (typeof cb !== 'function') return () => {};
    this._announcementListeners.add(cb);
    return () => {
      this._announcementListeners.delete(cb);
    };
  }

  private _emitAnnouncement(payload: AnnouncementEvent): void {
    for (const cb of this._announcementListeners) {
      try {
        cb(payload);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  setLocalFaction(faction: string): string {
    const next = normalizeFaction(faction, this.localFaction);
    this.localFaction = next;
    if (this.ctx) {
      this.preloadVoices(next);
    }
    return this.localFaction;
  }

  getLocalFaction(): string {
    return this.localFaction;
  }

  setLocale(locale: SupportedLocale): SupportedLocale {
    const next = normalizeVoiceLocale(locale);
    if (next === this.voiceLocale) return this.voiceLocale;
    this.voiceLocale = next;
    if (this.ctx) {
      this.preloadVoices(this.localFaction, next);
    }
    return this.voiceLocale;
  }

  getLocale(): SupportedLocale {
    return this.voiceLocale;
  }

  private _createAudioContext(AudioCtx: typeof AudioContext): ExtendedAudioContext {
    try {
      const ctx = new AudioCtx({ latencyHint: 'interactive', renderSizeHint: 'hardware' });
      this._renderSizeHintActive = true;
      return ctx;
    } catch {
      this._renderSizeHintActive = false;
      try {
        return new AudioCtx({ latencyHint: 'interactive' });
      } catch {
        return new AudioCtx();
      }
    }
  }

  unlock(): boolean {
    const AudioCtx = getWindowAudioContextCtor();
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = this._createAudioContext(AudioCtx);

      // Mastering bus: sfxGain -> warmShelf -> presenceDip -> airLowpass -> compressor -> outputLimiter -> master -> out
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : this.volume * this._sfxDuckFactor;

      // Dedicated announcer bus routed directly to mastering compressor + voiceAnalyser tap
      this.voiceGain = this.ctx.createGain();
      this.voiceGain.gain.value = this.muted || this._voicesDisabled ? 0 : clamp(this.volume * 1.18, 0, 1.25);

      if (typeof this.ctx.createAnalyser === 'function') {
        try {
          this.voiceAnalyser = this.ctx.createAnalyser();
          this.voiceAnalyser.fftSize = 256;
          this.voiceAnalyser.smoothingTimeConstant = 0.72;
          this._voiceFreqData = new Uint8Array(this.voiceAnalyser.frequencyBinCount || 128);
          this.voiceGain.connect(this.voiceAnalyser);
        } catch {
          this.voiceAnalyser = null;
          this._voiceFreqData = null;
        }
      }

      this.warmShelf = this.ctx.createBiquadFilter();
      this.warmShelf.type = 'lowshelf';
      this.warmShelf.frequency.value = 95;
      this.warmShelf.gain.value = 1.8;

      this.presenceDip = this.ctx.createBiquadFilter();
      this.presenceDip.type = 'peaking';
      this.presenceDip.frequency.value = 2700;
      this.presenceDip.Q.value = 1.0;
      this.presenceDip.gain.value = -1.5;

      this.airLowpass = this.ctx.createBiquadFilter();
      this.airLowpass.type = 'lowpass';
      this.airLowpass.frequency.value = 14500;
      this.airLowpass.Q.value = 0.7;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -11;
      this.compressor.knee.value = 15;
      this.compressor.ratio.value = 5.5;
      this.compressor.attack.value = 0.0025;
      this.compressor.release.value = 0.13;

      if (typeof this.ctx.createWaveShaper === 'function') {
        this.outputLimiter = this.ctx.createWaveShaper();
        this.outputLimiter.curve = this._createDriveCurve(1.08);
        this.outputLimiter.oversample = 'none';
      }

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterVolume;

      // Dedicated music Web Audio bus (independent of SFX mute on `this.master`, low-passed on pause/defeat)
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 1.0;
      if (typeof this.ctx.createBiquadFilter === 'function') {
        this.musicLowpass = this.ctx.createBiquadFilter();
        this.musicLowpass.type = 'lowpass';
        this.musicLowpass.frequency.value = 20000;
        this.musicLowpass.Q.value = 0.7;
        this.musicGain.connect(this.musicLowpass);
        this._musicPresence = this.ctx.createBiquadFilter();
        this._musicPresence.type = 'peaking';
        this._musicPresence.frequency.value = 2350;
        this._musicPresence.Q.value = 0.88;
        this._musicPresence.gain.value = 0;
        this.musicLowpass.connect(this._musicPresence);
        this._musicPresence.connect(this.ctx.destination);
      } else {
        this.musicLowpass = null;
        this.musicGain.connect(this.ctx.destination);
      }

      // Gentle soft-clipping tape drive bus
      this.driveNode = this.ctx.createWaveShaper();
      this.driveNode.curve = this._createDriveCurve(1.45);
      this.driveNode.oversample = '2x';
      this.vocoderGritCurve = this._createDriveCurve(FACTION_AUDIO_PROFILES.ironbloom.vocoder.gritAmount ?? 2.35);

      // Dark stereo canyon reverb bus (filtered < 2.2 kHz so tails never hiss)
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._createReverbImpulse(0.55, 2.8);
      this.reverbLowpass = this.ctx.createBiquadFilter();
      this.reverbLowpass.type = 'lowpass';
      this.reverbLowpass.frequency.value = 2200;
      this.reverbLowpass.Q.value = 0.7;
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.24;

      this._world = new WorldMixer(this.ctx, this.sfxGain);
      this.driveNode.connect(this.sfxGain);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.reverbLowpass);
      this.reverbLowpass.connect(this.sfxGain);

      // Keep subsonic wind and stacked impacts out of the compressor's detector.
      this._ambienceInput = this.ctx.createBiquadFilter();
      this._ambienceInput.type = 'highpass';
      this._ambienceInput.frequency.value = 38;
      this._ambienceInput.Q.value = -3;
      this._ambienceInput.connect(this.compressor);
      const subsonic = this.ctx.createBiquadFilter();
      subsonic.type = 'highpass';
      subsonic.frequency.value = 29;
      subsonic.Q.value = -3;
      this.sfxGain.connect(subsonic);
      subsonic.connect(this.warmShelf);
      this.warmShelf.connect(this.presenceDip);
      this.presenceDip.connect(this.airLowpass);
      this.airLowpass.connect(this.compressor);
      this.voiceGain.connect(this.compressor);
      if (this.outputLimiter) {
        this.compressor.connect(this.outputLimiter);
        this.outputLimiter.connect(this.master);
      } else {
        this.compressor.connect(this.master);
      }
      this.master.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(1.8, 'white');
      this.warmNoiseBuffer = this._createNoiseBuffer(1.8, 'pink');
      this.brownNoiseBuffer = this._createNoiseBuffer(1.8, 'brown');
      this._battle = new BattleBeds(this.ctx, this.sfxGain, this.samples, this.brownNoiseBuffer);

      (this.ctx as ExtendedAudioContext & { __mfSharedAudioRes?: unknown }).__mfSharedAudioRes = {
        whiteNoise: this.noiseBuffer,
        warmNoise: this.warmNoiseBuffer,
        brownNoise: this.brownNoiseBuffer,
        driveCurve: this._createDriveCurve(1.85),
        driveByDest: new WeakMap(),
      };

      // Pre-build 5 static per-faction EQ sub-buses (dry & driven) to avoid per-sound BiquadFilter allocations
      this._factionDryBus.clear();
      this._factionDriveBus.clear();
      if (typeof this.ctx.createBiquadFilter === 'function') {
        for (const facKey of Object.keys(FACTION_AUDIO_PROFILES)) {
          const prof = FACTION_AUDIO_PROFILES[facKey];
          const buildChain = (dest: AudioNode): AudioNode => {
            if (prof?.formants && prof.formants.length > 0) {
              let head: AudioNode | null = null;
              let prev: AudioNode | null = null;
              for (const f of prof.formants) {
                const eq = this.ctx!.createBiquadFilter();
                eq.type = 'peaking';
                eq.frequency.value = f.freq;
                eq.Q.value = f.q;
                eq.gain.value = f.gain;
                if (!head) head = eq;
                if (prev) prev.connect(eq);
                prev = eq;
              }
              if (prev) prev.connect(dest);
              return head || dest;
            }
            if (prof?.eqType) {
              const eq = this.ctx!.createBiquadFilter();
              eq.type = prof.eqType;
              eq.frequency.value = prof.eqFreq ?? 1000;
              eq.Q.value = prof.eqQ ?? 1.0;
              eq.gain.value = prof.eqGain ?? 0;
              eq.connect(dest);
              return eq;
            }
            return dest;
          };
          if (this.sfxGain) this._factionDryBus.set(facKey, buildChain(this.sfxGain));
          if (this.driveNode) this._factionDriveBus.set(facKey, buildChain(this.driveNode));
        }
      }
    }

    this._watchContextState(this.ctx);
    this.resumeContext();

    if (!this._samplesStarted) {
      this._preloadSamples();
    }
    this.preloadVoices(this.localFaction);
    if (this._musicEngine && this.ctx && this.musicGain) {
      this._musicEngine.attachWebAudio?.(this.ctx, this.musicGain, this.musicLowpass);
    }
    return true;
  }

  private _preloadSamples(): void {
    if (!this.ctx || typeof fetch !== 'function' || this._samplesStarted) return;
    this._samplesStarted = true;
    for (const [key, entry] of Object.entries(SFX_MANIFEST)) {
      const list: Clip[] = [];
      this.samples.set(key, list);
      const priority = CORE_PRELOAD_KEYS.has(key) ? 0 : 1;
      for (const [take, url] of entry.urls.entries()) {
        // Procedural synthesis stands in for a sample that is missing or not here yet.
        this._loads.add(
          // One take of every sound first, then the variations.
          priority + (take ? 0.5 : 0),
          async () => {
            const arr = await fetchAudioFile(resolveAssetUrl(url));
            if (!arr || !this.ctx) return;
            const file = arr.slice(0);
            const buf = await this.ctx.decodeAudioData(arr);
            if (!buf) return;
            const measured = measureTake(key, buf);
            const clip = staysDecoded(key, buf)
              ? buf
              : new PackedClip(file, buf.duration, headOf(this.ctx, buf, measured));
            if (measured) this._takes.set(clip, measured);
            list.push(clip);
          },
          key
        );
      }
    }
  }

  preloadVoices(faction = this.localFaction, locale: SupportedLocale = this.voiceLocale): void {
    if (this._voicesDisabled || !this.ctx || !this._effectsAudible() || typeof fetch !== 'function') return;
    const fac = normalizeFaction(faction, this.localFaction);
    const loc = normalizeVoiceLocale(locale);
    const preloadKey = `${loc}/${fac}`;
    if (this._voicePreloadedFactions.has(preloadKey)) return;
    this._voicePreloadedFactions.add(preloadKey);
    for (const cue of VOICE_CUES) {
      const cacheKey = `${loc}/${fac}/${cue}`;
      if (this._voiceBuffers.has(cacheKey) || this._voiceLoading.has(cacheKey)) continue;
      this._loads.add(2, () => this._requestVoiceBuffer(fac, cue, loc).then(() => {}));
    }
  }

  private async _fetchDecodeVoice(
    fac: string,
    fileCue: string,
    locale: SupportedLocale = this.voiceLocale
  ): Promise<Clip | null> {
    const candidates = getVoiceFallbackUrls(locale, fac, fileCue);
    for (const relUrl of candidates) {
      if (this._voicesDisabled) return null;
      try {
        const arr = await fetchAudioFile(resolveAssetUrl(relUrl));
        if (!arr) continue;
        if (!this.ctx) return null;
        const file = arr.slice(0);
        const buf = await this.ctx.decodeAudioData(arr);
        return buf && new PackedClip(file, buf.duration, headOf(this.ctx, buf));
      } catch (err) {
        if (err instanceof AudioConnectionError) throw err;
        // Continue to next locale/faction fallback candidate
      }
    }
    return null;
  }

  /** The clip for a line about to play, or null: a line never waits for the connection to come back. */
  private _loadVoiceBuffer(
    faction: string,
    cue: string,
    locale: SupportedLocale = this.voiceLocale
  ): Promise<Clip | null> {
    return this._requestVoiceBuffer(faction, cue, locale).catch(() => null);
  }

  private _requestVoiceBuffer(faction: string, cue: string, locale: SupportedLocale): Promise<Clip | null> {
    const fac = normalizeFaction(faction, this.localFaction);
    const loc = normalizeVoiceLocale(locale);
    const cacheKey = `${loc}/${fac}/${cue}`;
    const cached = this._voiceBuffers.get(cacheKey);
    if (cached) {
      return Promise.resolve(cached);
    }
    const existingPromise = this._voiceLoading.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }
    if (!this.ctx || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }
    const p = this._fetchDecodeVoice(fac, cue, loc)
      .then((buf) => {
        if (buf) {
          this._voiceBuffers.set(cacheKey, buf);
          const list = this._voiceVariants.get(cacheKey) || [];
          if (!list.includes(buf)) list.unshift(buf);
          this._voiceVariants.set(cacheKey, list);
          if (VOICE_MULTI_VARIANT_CUES.has(cue) && list.length < 2) {
            const loadSecondTake = async (): Promise<void> => {
              const v2 = await this._fetchDecodeVoice(fac, `${cue}_v2`, loc);
              if (v2 && !list.includes(v2)) list.push(v2);
            };
            void loadSecondTake().catch(() => this._loads.add(2, loadSecondTake));
          }
        }
        return buf || null;
      })
      .finally(() => this._voiceLoading.delete(cacheKey));
    this._voiceLoading.set(cacheKey, p);
    return p;
  }

  private _decoded(key: string): AudioBuffer | undefined {
    return decodedTake(this.samples.get(key));
  }

  getLoadedSampleCount(): number {
    let total = 0;
    for (const list of this.samples.values()) {
      total += list.length;
    }
    return total;
  }

  getLoadedKeyCount(): number {
    let keys = 0;
    for (const list of this.samples.values()) {
      if (list.length > 0) keys += 1;
    }
    return keys;
  }

  getLoadedVoiceCount(): number {
    return this._voiceBuffers.size;
  }

  private _pickVariant<T>(key: string, list: readonly T[] | null | undefined): number {
    if (!list || list.length <= 1) return 0;
    const prev = this._lastVariantIdx.get(key);
    // Random starting take, then exhaust all variants before repeating.
    const idx = prev == null ? Math.floor(Math.random() * list.length) : (prev + 1) % list.length;
    this._lastVariantIdx.set(key, idx);
    return idx;
  }

  getEffectiveMaxGlobalVoices(): number {
    if (this._shedLevel >= 2) return Math.min(this.maxGlobalVoices, 6);
    if (this._shedLevel === 1) return Math.min(this.maxGlobalVoices, 8);
    return this.maxGlobalVoices;
  }

  pollPlaybackStats(force = false): AudioStatsSnapshot | null {
    if (!this.ctx) return null;
    const nowSec = this._nowSec();
    if (!force && nowSec - this._lastStatsPollSec < 2.0) {
      return this._audioStats;
    }
    this._lastStatsPollSec = nowSec;

    let stats: ExtendedPlaybackStats | null = null;
    try {
      if ('playbackStats' in this.ctx && this.ctx.playbackStats) {
        stats = this.ctx.playbackStats as ExtendedPlaybackStats;
      }
    } catch {
      stats = null;
    }
    if (!stats) return this._audioStats;

    const eventsRaw =
      typeof stats.fallbackFramesEvents === 'number' && Number.isFinite(stats.fallbackFramesEvents)
        ? stats.fallbackFramesEvents
        : typeof stats.underrunCount === 'number' && Number.isFinite(stats.underrunCount)
          ? stats.underrunCount
          : 0;
    const durRaw =
      typeof stats.fallbackFramesDuration === 'number' && Number.isFinite(stats.fallbackFramesDuration)
        ? stats.fallbackFramesDuration
        : 0;
    const avgLat =
      typeof stats.averageLatency === 'number' && Number.isFinite(stats.averageLatency)
        ? stats.averageLatency
        : typeof stats.latency === 'number' && Number.isFinite(stats.latency)
          ? stats.latency
          : null;
    const minLat =
      typeof stats.minimumLatency === 'number' && Number.isFinite(stats.minimumLatency) ? stats.minimumLatency : null;
    const maxLat =
      typeof stats.maximumLatency === 'number' && Number.isFinite(stats.maximumLatency) ? stats.maximumLatency : null;
    const renderCap =
      typeof stats.renderCapacity === 'number' && Number.isFinite(stats.renderCapacity)
        ? stats.renderCapacity
        : typeof this.ctx.renderCapacity === 'number' && Number.isFinite(this.ctx.renderCapacity)
          ? this.ctx.renderCapacity
          : null;

    const deltaEvents = Math.max(0, eventsRaw - this._audioStats.lastEvents);
    const deltaDur = Math.max(0, durRaw - this._audioStats.lastDurationSec);

    this._audioStats.underrunCount = eventsRaw;
    this._audioStats.fallbackDurationSec = durRaw;
    this._audioStats.lastEvents = eventsRaw;
    this._audioStats.lastDurationSec = durRaw;
    this._audioStats.averageLatencyMs = avgLat !== null ? Number((avgLat * 1000).toFixed(2)) : null;
    this._audioStats.minimumLatencyMs = minLat !== null ? Number((minLat * 1000).toFixed(2)) : null;
    this._audioStats.maximumLatencyMs = maxLat !== null ? Number((maxLat * 1000).toFixed(2)) : null;
    this._audioStats.renderCapacity = renderCap !== null ? Number(renderCap.toFixed(3)) : null;

    if (deltaEvents > 0 || deltaDur > 0.002) {
      this._lastUnderrunAtSec = nowSec;
      if (deltaEvents >= 3 || deltaDur >= 0.02) {
        this._shedLevel = 2;
      } else {
        this._shedLevel = Math.min(2, this._shedLevel + 1);
      }
      this._syncReverbMix();
    } else if (this._shedLevel > 0 && nowSec - this._lastUnderrunAtSec >= 10.0) {
      this._shedLevel = Math.max(0, this._shedLevel - 1);
      this._lastUnderrunAtSec = nowSec;
      this._syncReverbMix();
    }

    return this._audioStats;
  }

  observeBattle(activity: BattleActivity): void {
    if (
      !this._battle ||
      !this._world ||
      !this._effectsAudible() ||
      this._defeatMixActive ||
      this.ctx?.state !== 'running'
    )
      return;
    this._battle.add(activity, this.listener);
    this._world.pressure = this._battle.pressure;
  }

  update(_dt = 0, view: AcousticView | null = null, fullVision = false, paused = false): void {
    this.pollPlaybackStats(false);
    const changed = this._world?.update(view, fullVision, this.listener, this._shedLevel);
    if (changed) {
      // A pending event from another POV must neither play nor occupy a voice in this one.
      for (const voice of this._activeVoiceMeta.values()) if (voice.world) this._evictVoice(voice);
    }
    const quiet = paused || !view || !this._effectsAudible() || this._defeatMixActive || this.ctx?.state !== 'running';
    if (changed || quiet) this._battle?.reset();
    if (!quiet) this._battle?.update(this.listener, this._shedLevel);
    if (this._world) this._world.pressure = this._battle?.pressure ?? 0;
    if (this._motors.size && (changed || quiet || !this.ctx || this.ctx.currentTime - this._motorsUpdatedAt > 0.55))
      this.setMotors([]);
  }

  playFlyby(pass: Flyby): void {
    if (
      this._shedLevel ||
      !this._world ||
      this._totalActiveVoices >= this.getEffectiveMaxGlobalVoices() - 1 ||
      !this._ready('airRush', 2.7)
    )
      return;
    const world = this._world.locate(this.listener, { x: pass.x, z: pass.z, elevation: pass.elevation, range: 23 });
    if (!world.initial.audible) return;
    this._playSample('air_rush', { world, gain: pass.level * world.initial.gain, flyby: pass });
  }

  /** Loops share the same cap and eviction path as transients. Restore their phase when promoted again. */
  setMotors(targets: readonly Motor[]): void {
    const ctx = this.ctx;
    if (!ctx || !this._world || !this.sfxGain) return;
    const now = ctx.currentTime;
    this._motorsUpdatedAt = now;
    const limit =
      this.muted || !this.volume || !this.masterVolume || this._shedLevel >= 2 || ctx.state !== 'running'
        ? 0
        : this._shedLevel
          ? 1
          : 3;
    const audible = targets.slice(0, limit);
    for (const [id, loop] of this._motors) {
      if (audible.some((m) => m.id === id)) continue;
      const voice = this._activeVoiceMeta.get(loop.token);
      if (voice) this._evictVoice(voice);
    }
    for (const motor of audible) {
      const existing = this._motors.get(motor.id);
      if (existing) {
        existing.steer(motor);
        continue;
      }
      const { key, id, x, z, elevation } = motor;
      const buffer = this._decoded(key);
      if (!buffer) this._loads.hurry(key);
      if (!buffer || this._totalActiveVoices >= this.getEffectiveMaxGlobalVoices() - 2) continue;
      const world = this._world.locate(this.listener, {
        x,
        z,
        range: motor.worker ? 28 : 55,
        elevation,
        work: motor.worker,
      });
      if (!world.initial.audible) continue;
      const cfg = SFX_MANIFEST[key];
      const level = cfg.gain * world.initial.gain;
      const admission = this._admitVoice(key, false, level * motor.level);
      if (!admission) continue;
      this._commitAdmission(admission);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const env = ctx.createGain();
      env.gain.value = 0;
      src.connect(env);
      const route = this._world.connect(world, env, this.sfxGain);
      const pitch = 1 + cfg.jitter * Math.sin(id * 31);
      src.playbackRate.value = pitch * motor.rate;
      const steer = (m: Motor) => {
        this._world?.move(world, m.x, m.z, 0.09);
        world.source.elevation = m.elevation;
        src.playbackRate.setTargetAtTime(pitch * m.rate, ctx.currentTime, 0.06);
        // If animation frames stop (background tab, suspended renderer), a stale engine must fade on its own.
        const t = ctx.currentTime;
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(level * m.level, t, m.worker ? 0.22 : 0.095);
        env.gain.setTargetAtTime(0, t + 0.55, 0.08);
        src.stop(t + 1.25);
      };
      const stopFn = () => {
        this._motors.delete(id);
        env.gain.cancelScheduledValues(ctx.currentTime);
        env.gain.setTargetAtTime(0, ctx.currentTime, 0.022);
        src.stop(ctx.currentTime + 0.12);
      };
      const token = this._trackSynthVoice(key, Infinity, { world, effectiveGain: level * motor.level, stopFn });
      this._motors.set(id, { token, steer });
      src.onended = () => {
        if (this._motors.get(id)?.token === token) this._motors.delete(id);
        this._releaseSynthVoice(token);
        src.disconnect();
        env.disconnect();
        route.disconnect();
      };
      src.start(now, (now + Math.abs(id) * 0.317) % buffer.duration);
      steer(motor);
    }
  }

  getVoiceAnalyser(): AnalyserNode | null {
    return this.voiceAnalyser || null;
  }

  getVoiceLevel(): number {
    if (!this.voiceAnalyser || !this._voiceFreqData || !this.ctx || this.ctx.state !== 'running') {
      return 0;
    }
    try {
      this.voiceAnalyser.getByteFrequencyData(this._voiceFreqData);
      let sumSq = 0;
      const len = this._voiceFreqData.length;
      if (len === 0) return 0;
      // Weight speech band bins cleanly (first 60% of spectrum)
      const speechBins = Math.max(1, Math.floor(len * 0.6));
      for (let i = 0; i < speechBins; i++) {
        const norm = this._voiceFreqData[i] / 255;
        sumSq += norm * norm;
      }
      return clamp(Math.sqrt(sumSq / speechBins) * 1.45, 0, 1);
    } catch {
      return 0;
    }
  }

  getAudioTelemetry(): AudioTelemetry {
    this._pruneExpiredSynthVoices();
    this.pollPlaybackStats(false);
    let playbackStatsSupported = false;
    try {
      playbackStatsSupported = Boolean(this.ctx && 'playbackStats' in this.ctx && this.ctx.playbackStats);
    } catch {
      playbackStatsSupported = false;
    }
    const renderQuantumSize =
      typeof this.ctx?.renderQuantumSize === 'number' &&
      Number.isFinite(this.ctx.renderQuantumSize) &&
      this.ctx.renderQuantumSize > 0
        ? this.ctx.renderQuantumSize
        : null;
    const renderSizeHintActive = Boolean(
      this._renderSizeHintActive &&
      renderQuantumSize !== null &&
      (renderQuantumSize !== 128 || this.ctx?.renderSizeHint === 'hardware')
    );
    return {
      supported: Boolean(this.ctx),
      state: this.ctx?.state || 'uninitialized',
      sampleRate: Number(this.ctx?.sampleRate) || 0,
      baseLatencyMs:
        typeof this.ctx?.baseLatency === 'number' && Number.isFinite(this.ctx.baseLatency)
          ? Number((this.ctx.baseLatency * 1000).toFixed(2))
          : null,
      outputLatencyMs:
        typeof this.ctx?.outputLatency === 'number' && Number.isFinite(this.ctx.outputLatency)
          ? Number((this.ctx.outputLatency * 1000).toFixed(2))
          : null,
      renderSizeHintActive,
      renderSizeHint: renderSizeHintActive ? 'hardware' : 'default',
      renderQuantumSize,
      playbackStatsSupported,
      underrunCount: this._audioStats.underrunCount,
      fallbackDurationMs: Number((this._audioStats.fallbackDurationSec * 1000).toFixed(2)),
      averageLatencyMs: this._audioStats.averageLatencyMs,
      minimumLatencyMs: this._audioStats.minimumLatencyMs,
      maximumLatencyMs: this._audioStats.maximumLatencyMs,
      renderCapacity: this._audioStats.renderCapacity,
      shedLevel: this._shedLevel,
      spatial: this._world?.stats,
      activeVoices: this._totalActiveVoices,
      maxGlobalVoices: this.getEffectiveMaxGlobalVoices(),
      voiceDucking: this._voiceDuckActive,
      inputDucking: this._inputDuckActive,
      voiceLevel: this.getVoiceLevel(),
    };
  }

  private _syncReverbMix(): void {
    if (!this.ctx || !this.reverbSend) return;
    const target = this._shedLevel >= 2 ? 0 : this._shedLevel === 1 ? 0.1 : 0.24;
    const now = this.ctx.currentTime || 0;
    this.reverbSend.gain.cancelScheduledValues?.(now);
    if (typeof this.reverbSend.gain.setTargetAtTime === 'function') {
      this.reverbSend.gain.setTargetAtTime(target, now, 0.04);
    } else {
      this.reverbSend.gain.value = target;
    }
  }

  private _applySfxDuckGain(tauSec: number): void {
    this._sfxDuckFactor = Math.min(
      this._voiceDuckActive ? this._voiceDuckSfxFactor : 1.0,
      this._inputDuckActive ? this._inputDuckSfxFactor : 1.0
    );
    if (this.ctx && this.sfxGain && !this._defeatMixActive) {
      const now = this.ctx.currentTime || 0;
      const target = this.muted ? 0 : this.volume * this._sfxDuckFactor;
      const tau = Math.max(0.01, tauSec);
      // Clear the consonant band under dialogue without losing the weight of low impacts.
      this._musicPresence?.gain.setTargetAtTime(this._voiceDuckActive ? -3 : 0, now, tau);
      this.presenceDip?.gain.setTargetAtTime(this._voiceDuckActive ? -5.5 : -1.5, now, tau);
      this.sfxGain.gain.cancelScheduledValues?.(now);
      if (typeof this.sfxGain.gain.setTargetAtTime === 'function') {
        this.sfxGain.gain.setTargetAtTime(target, now, tau);
      } else {
        this.sfxGain.gain.value = target;
      }
    }
  }

  setVoiceDucking(
    active: boolean,
    { sfxFactor = 0.708, musicFactor = 0.56, attackSec = 0.04, releaseSec = 0.25 }: AudioVoiceDuckOptions = {}
  ): void {
    const isActive = Boolean(active);
    if (!isActive && this._defeatMixActive) return;

    this._voiceDuckActive = isActive;
    this._voiceDuckSfxFactor = isActive ? clamp(sfxFactor, 0.2, 1.0) : 1.0;
    this._voiceDuckMusicFactor = isActive ? clamp(musicFactor, 0.1, 1.0) : 1.0;
    const tau = Math.max(0.01, isActive ? attackSec : releaseSec);
    this._applySfxDuckGain(tau);

    if (this._musicEngine?.setInputDucking || !this._inputDuckActive) {
      this._musicEngine?.setVoiceDucking?.(isActive, {
        factor: musicFactor,
        attackSec,
        releaseSec,
      });
    } else {
      const combinedFactor = Math.min(this._voiceDuckMusicFactor, this._inputDuckMusicFactor);
      this._musicEngine?.setVoiceDucking?.(true, {
        factor: combinedFactor,
        attackSec,
        releaseSec,
      });
    }
  }

  /**
   * Smoothly duck music and SFX while the player holds the push-to-talk mic.
   */
  setInputDucking(
    active: boolean,
    { sfxFactor = 0.35, musicFactor = 0.28, attackSec = 0.04, releaseSec = 0.2 }: AudioVoiceDuckOptions = {}
  ): void {
    const isActive = Boolean(active);
    this._inputDuckActive = isActive;
    this._inputDuckSfxFactor = isActive ? clamp(sfxFactor, 0.1, 1.0) : 1.0;
    this._inputDuckMusicFactor = isActive ? clamp(musicFactor, 0.05, 1.0) : 1.0;

    if (!isActive && this._defeatMixActive) return;

    const tau = Math.max(0.01, isActive ? attackSec : releaseSec);
    this._applySfxDuckGain(tau);

    if (this._musicEngine?.setInputDucking) {
      this._musicEngine.setInputDucking(isActive, {
        factor: musicFactor,
        attackSec,
        releaseSec,
      });
    } else {
      const anyDuck = this._voiceDuckActive || this._inputDuckActive;
      const combinedFactor = Math.min(
        this._voiceDuckActive ? this._voiceDuckMusicFactor : 1.0,
        this._inputDuckActive ? this._inputDuckMusicFactor : 1.0
      );
      this._musicEngine?.setVoiceDucking?.(anyDuck, {
        factor: combinedFactor,
        attackSec,
        releaseSec,
      });
    }
  }

  playStaticBurst(durationSec = 0.65, gain = 0.42): boolean {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return false;
    // Signal loss is an effect even when the announcer is switched off.
    const out = this._voicesDisabled ? this.sfxGain : this.voiceGain || this.sfxGain;
    if (!out) return false;
    const t0 = this.ctx.currentTime || 0;
    const dur = clamp(durationSec, 0.1, 2.5);
    const g = clamp(gain, 0.05, 1.0);

    if (this.noiseBuffer && typeof this.ctx.createBufferSource === 'function') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(2400, t0);
      bp.frequency.exponentialRampToValueAtTime(340, t0 + dur);
      const gn = this.ctx.createGain();
      gn.gain.setValueAtTime(0.0001, t0);
      gn.gain.linearRampToValueAtTime(0.24 * g, t0 + 0.02);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const noiseCleanup: AudioNode[] = [src, bp, gn];
      src.onended = () => {
        for (let i = 0; i < noiseCleanup.length; i++) {
          try {
            noiseCleanup[i].disconnect();
          } catch {}
        }
      };
      src.connect(bp);
      bp.connect(gn);
      gn.connect(out);
      src.start(t0, Math.random() * 0.4, dur + 0.05);
    }

    if (typeof this.ctx.createOscillator === 'function') {
      const osc = this.ctx.createOscillator();
      const gn = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, t0);
      osc.frequency.exponentialRampToValueAtTime(38, t0 + Math.min(dur, 0.45));
      gn.gain.setValueAtTime(0.0001, t0);
      gn.gain.linearRampToValueAtTime(0.14 * g, t0 + 0.015);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(dur, 0.48));
      const oscCleanup: AudioNode[] = [osc, gn];
      osc.onended = () => {
        for (let i = 0; i < oscCleanup.length; i++) {
          try {
            oscCleanup[i].disconnect();
          } catch {}
        }
      };
      osc.connect(gn);
      gn.connect(out);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    }
    return true;
  }

  fadeOutForDefeat(durationSec = 1.8): void {
    this._defeatMixActive = true;
    const dur = clamp(durationSec, 0.2, 4.0);
    if (this.ctx) {
      const now = this.ctx.currentTime || 0;
      const tau = Math.max(0.08, dur * 0.35);
      if (this.airLowpass?.frequency) {
        this.airLowpass.frequency.cancelScheduledValues?.(now);
        this.airLowpass.frequency.setTargetAtTime?.(420, now, tau);
      }
      if (this.sfxGain?.gain) {
        this.sfxGain.gain.cancelScheduledValues?.(now);
        this.sfxGain.gain.setTargetAtTime?.(0.04, now, tau);
      }
      if (this.musicLowpass?.frequency) {
        this.musicLowpass.frequency.cancelScheduledValues?.(now);
        this.musicLowpass.frequency.setTargetAtTime?.(420, now, tau);
      }
      // The music bus only eases down: the 420 Hz low-pass is the defeat sound, and the voice duck
      // below already lowers the decks. 0.08 on top of that duck left the filter inaudible.
      if (this.musicGain?.gain) {
        this.musicGain.gain.cancelScheduledValues?.(now);
        this.musicGain.gain.setTargetAtTime?.(DEFEAT_MUSIC_BUS_GAIN, now, tau);
      }
    }
    this._musicEngine?.setDefeatMixActive?.(true);
    this._musicEngine?.setVoiceDucking?.(true, { factor: 0.16, attackSec: 0.35 });
  }

  resetMixAfterDefeat(): void {
    this._defeatMixActive = false;
    this.clearAnnouncements({ stopActive: true, fadeOutSec: 0.04, resetCooldowns: true });
    if (this.ctx) {
      const now = this.ctx.currentTime || 0;
      if (this.airLowpass?.frequency) {
        this.airLowpass.frequency.cancelScheduledValues?.(now);
        this.airLowpass.frequency.setTargetAtTime?.(14500, now, 0.08);
      }
      if (this.musicLowpass?.frequency) {
        this.musicLowpass.frequency.cancelScheduledValues?.(now);
        this.musicLowpass.frequency.setTargetAtTime?.(20000, now, 0.12);
      }
      if (this.musicGain?.gain) {
        this.musicGain.gain.cancelScheduledValues?.(now);
        this.musicGain.gain.setTargetAtTime?.(1.0, now, 0.12);
      }
    }
    this._musicEngine?.setDefeatMixActive?.(false);
    this.setVoiceDucking(false);
    this._syncGains();
  }

  private _getSfxPriority(key: string, ignoreGlobalCap = false): number {
    const base = SFX_PRIORITY[key] ?? (PRESERVED_CRITICAL_CUES.has(key) ? 4 : 3);
    return ignoreGlobalCap ? Math.max(base, 4) : base;
  }

  private _pruneExpiredSynthVoices(): void {
    if (this._synthExpiries.size === 0) return;
    const now = this._nowSec();
    for (const [token, info] of this._synthExpiries) {
      if (now >= info.expiresAt) {
        this._releaseSynthVoice(token);
      }
    }
  }

  private _releaseSynthVoice(token: object): void {
    const info = this._synthExpiries.get(token);
    if (!info) return;
    this._synthExpiries.delete(token);
    this._activeVoiceMeta.delete(token);
    if (info.timer !== null) {
      clearTimeout(info.timer);
    }
    const set = this._activeVoices.get(info.key);
    if (set && set.delete(token)) {
      this._totalActiveVoices = Math.max(0, this._totalActiveVoices - 1);
    }
    const postEndGapSec = SFX_MANIFEST[info.key]?.postEndGapSec;
    if (postEndGapSec && postEndGapSec > 0 && this.ctx) {
      this._blockedUntil.set(
        info.key,
        Math.max(this._blockedUntil.get(info.key) ?? 0, this.ctx.currentTime + postEndGapSec)
      );
    }
  }

  private _evictVoice(victim: ActiveSfxVoice): void {
    if (victim.world) this._world?.retire(victim.world);
    this._activeVoiceMeta.delete(victim.token);
    const expiry = this._synthExpiries.get(victim.token);
    if (expiry) {
      this._synthExpiries.delete(victim.token);
      if (expiry.timer !== null) {
        clearTimeout(expiry.timer);
      }
    }
    const set = this._activeVoices.get(victim.key);
    if (set && set.delete(victim.token)) {
      this._totalActiveVoices = Math.max(0, this._totalActiveVoices - 1);
    }
    if (victim.stopFn) {
      try {
        victim.stopFn();
      } catch {}
    }
  }

  private _audibility(voice: ActiveSfxVoice): number {
    return voice.effectiveGain * (voice.world?.relativeGain ?? 1);
  }

  private _findStealableVoice(incomingPriority: number, incomingGain: number): ActiveSfxVoice | null {
    let best: ActiveSfxVoice | null = null;
    for (const v of this._activeVoiceMeta.values()) {
      const canSteal =
        v.priority < incomingPriority || (v.priority === incomingPriority && incomingGain > this._audibility(v) + 0.05);
      if (!canSteal) continue;
      if (!best) {
        best = v;
        continue;
      }
      if (v.priority !== best.priority) {
        if (v.priority < best.priority) best = v;
      } else if (Math.abs(this._audibility(v) - this._audibility(best)) > 0.001) {
        if (this._audibility(v) < this._audibility(best)) best = v;
      } else if (v.startTime < best.startTime) {
        best = v;
      }
    }
    return best;
  }

  private _trackSynthVoice(
    key: string,
    durationSec: number,
    meta: Partial<Pick<ActiveSfxVoice, 'priority' | 'effectiveGain' | 'stopFn' | 'world'>> = {}
  ): object {
    const dur = Math.max(0.03, durationSec);
    const token = {};
    let activeSet = this._activeVoices.get(key);
    if (!activeSet) {
      activeSet = new Set();
      this._activeVoices.set(key, activeSet);
    }
    activeSet.add(token);
    this._totalActiveVoices += 1;
    const now = this._nowSec();
    const expiresAt = now + dur;
    this._synthExpiries.set(token, { key, expiresAt, timer: null });
    this._activeVoiceMeta.set(token, {
      key,
      token,
      world: meta.world,
      priority: meta.priority ?? this._getSfxPriority(key, false),
      effectiveGain: meta.effectiveGain ?? this._effectiveGain(key),
      startTime: now,
      stopFn: meta.stopFn ?? null,
    });
    return token;
  }

  /**
   * One loudness measure for every path (sample, synth, orbital, expansion): the key's manifest
   * gain times the caller's gain (distance, variation). The equal-tier steal rule compares these.
   */
  private _effectiveGain(key: string, callGain = 1): number {
    const g = Number.isFinite(callGain) ? callGain : 1;
    return Math.max(0.001, (SFX_MANIFEST[key]?.gain ?? DEFAULT_SFX_GAIN) * g);
  }

  /**
   * Reserve a voice slot for a synth sound the caller builds next, in the same call. `callGain`
   * is the caller's gain (as passed to _playSample), not a pre-multiplied level.
   */
  private _reserveSynthVoice(
    key: string,
    durationSec: number,
    ignoreGlobalCap = false,
    callGain = 1,
    world?: WorldSound
  ): boolean {
    this._currentSynthStopFns = null;
    const effectiveGain = this._effectiveGain(key, callGain);
    const admission = this._admitVoice(key, ignoreGlobalCap, effectiveGain);
    if (!admission) return false;
    // Synth nodes are built right after this returns and cannot fail to start, so evict now.
    this._commitAdmission(admission);
    const stopFns: Array<() => void> = [];
    this._currentSynthStopFns = stopFns;
    // The caller builds its nodes synchronously; release the list afterwards so no later tone
    // is filed under this voice's stop function.
    const release = (): void => {
      if (this._currentSynthStopFns === stopFns) this._currentSynthStopFns = null;
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(release);
    else void Promise.resolve().then(release);
    const stopFn = (): void => {
      for (let i = 0; i < stopFns.length; i++) {
        try {
          stopFns[i]();
        } catch {}
      }
    };
    this._trackSynthVoice(key, durationSec + (world?.initial.delay ?? 0), {
      priority: this._getSfxPriority(key, ignoreGlobalCap),
      world,
      effectiveGain,
      stopFn,
    });
    return true;
  }

  /**
   * Decide whether a sound may take a voice slot, without changing anything. Returns null when
   * refused, else the voice to evict (or none). The caller evicts with _commitAdmission() only
   * once its own sound is certain to play.
   */
  private _admitVoice(
    key: string,
    ignoreGlobalCap: boolean,
    effectiveGain: number
  ): { victim: ActiveSfxVoice | null } | null {
    if (!this.ctx) return null;
    this._pruneExpiredSynthVoices();
    const isCritical = ignoreGlobalCap || PRESERVED_CRITICAL_CUES.has(key);
    const effectiveCap = this.getEffectiveMaxGlobalVoices();
    const now = this.ctx.currentTime;
    if (now < (this._blockedUntil.get(key) ?? 0)) return null;

    const isRapidNonCritical = !isCritical && NON_CRITICAL_RAPID_CUES.has(key);
    if (this._shedLevel >= 2 && isRapidNonCritical && this._totalActiveVoices >= Math.max(3, effectiveCap - 2)) {
      if (key === 'shot_tracer' || key === 'harvest' || key === 'wreckage_fire') {
        return null;
      }
    }

    const active = this._activeVoices.get(key)?.size ?? 0;
    const baseMaxConc = SFX_MANIFEST[key]?.maxConcurrent ?? 2;
    const maxConc = this._shedLevel >= 1 && isRapidNonCritical ? 1 : baseMaxConc;
    if (active >= maxConc) {
      // A pair of distant tails mustn't block the next close transient of that same family.
      if (active > maxConc || (!key.startsWith('shot_') && !key.startsWith('explosion_'))) return null;
      let victim: ActiveSfxVoice | null = null;
      for (const token of this._activeVoices.get(key) ?? []) {
        const v = this._activeVoiceMeta.get(token);
        if (
          v &&
          effectiveGain > this._audibility(v) * 1.55 + 0.04 &&
          (!victim || this._audibility(v) < this._audibility(victim))
        )
          victim = v;
      }
      return victim ? { victim } : null;
    }

    if (this._totalActiveVoices >= effectiveCap) {
      // UI and command feedback (clicks, selects, orders) goes over the cap and steals nothing:
      // a click must never cut an alert ping or an explosion.
      if (ignoreGlobalCap) return { victim: null };
      const victim = this._findStealableVoice(this._getSfxPriority(key, false), effectiveGain);
      if (victim) return { victim };
      if (!isCritical) return null;
    }
    return { victim: null };
  }

  private _commitAdmission(admission: { victim: ActiveSfxVoice | null }): void {
    if (admission.victim) this._evictVoice(admission.victim);
  }

  private _factionPitch(faction: string | null | undefined): number {
    if (!faction) return 1.0;
    const prof = FACTION_AUDIO_PROFILES[normalizeFaction(faction, this.localFaction)];
    return prof ? prof.pitchMult : 1.0;
  }

  private _playSample(
    key: string,
    {
      gain = 1.0,
      flyby,
      world,
      pan = 0,
      airFreq = 14500,
      rate = 1.0,
      rateJitter = null,
      reverb = 0,
      drive = false,
      faction = null,
      ignoreGlobalCap = false,
    }: PlaySampleOpts = {}
  ): 'played' | 'missing' | 'blocked' {
    this._currentSynthStopFns = null;
    const list = this.samples.get(key);
    if (list?.length === 0) this._loads.hurry(key);
    if (!list || list.length === 0 || !this.ctx || this.ctx.state !== 'running') {
      return 'missing';
    }
    const cfg = SFX_MANIFEST[key];
    const peak = this._effectiveGain(key, gain);
    const admission = this._admitVoice(key, ignoreGlobalCap, peak);
    if (!admission) {
      return 'blocked';
    }

    const clip = list[this._pickVariant(key, list)];
    if (!clip) return 'missing';
    this._commitAdmission(admission);
    const { buffer, rest } = this._packed.begin(clip);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const facPitch = faction ? this._factionPitch(faction) : 1.0;
    const jitSpan = rateJitter !== null ? rateJitter : (cfg?.jitter ?? 0.04);
    const detuneFactor = 1 + (Math.random() * 2 - 1) * jitSpan;
    src.playbackRate.value = clamp(rate * facPitch * detuneFactor, 0.55, 1.85);

    const gNode = this.ctx.createGain();
    const startTime = this.ctx.currentTime + (world?.initial.delay ?? 0);
    if (flyby && world) {
      const { x, z, vx, vz } = flyby;
      const speed = Math.hypot(vx, vz);
      world.motion = { x, z, vx, vz, start: startTime, duration: 0.42 };
      src.playbackRate.setValueAtTime(detuneFactor * doppler(-speed * 0.8), startTime);
      src.playbackRate.linearRampToValueAtTime(detuneFactor * doppler(speed), startTime + 0.27);
    }
    const take = this._takes.get(clip);
    const level = peak * (take?.gain ?? 1);
    gNode.gain.setValueAtTime(take?.offset ? 0 : level, startTime);
    if (take) {
      if (take.offset) gNode.gain.linearRampToValueAtTime(level, startTime + 0.0015);
      const finish = startTime + take.duration / src.playbackRate.value;
      gNode.gain.setValueAtTime(level, finish - 0.028);
      gNode.gain.linearRampToValueAtTime(0, finish);
    }

    let activeSet = this._activeVoices.get(key);
    if (!activeSet) {
      activeSet = new Set();
      this._activeVoices.set(key, activeSet);
    }
    activeSet.add(src);
    this._totalActiveVoices += 1;

    let stopped = false;
    const stopFn = (): void => {
      if (stopped) return;
      stopped = true;
      const tNow = this.ctx?.currentTime ?? 0;
      const fadeSec = 0.015;
      try {
        gNode.gain.cancelScheduledValues?.(tNow);
        gNode.gain.setValueAtTime?.(Math.max(0.0001, gNode.gain.value ?? peak), tNow);
        gNode.gain.linearRampToValueAtTime?.(0.0001, tNow + fadeSec);
      } catch {}
      try {
        src.stop?.(tNow + fadeSec + 0.005);
      } catch {
        try {
          src.stop?.();
        } catch {}
      }
    };

    this._activeVoiceMeta.set(src, {
      key,
      token: src,
      world,
      priority: this._getSfxPriority(key, ignoreGlobalCap),
      effectiveGain: peak,
      startTime,
      stopFn,
    });

    const cleanup: Connection[] = [src];
    src.onended = () => {
      this._activeVoiceMeta.delete(src);
      if (activeSet.delete(src)) {
        this._totalActiveVoices = Math.max(0, this._totalActiveVoices - 1);
      }
      for (let i = 0; i < cleanup.length; i++) {
        try {
          cleanup[i].disconnect();
        } catch {}
      }
      if (cfg?.postEndGapSec && cfg.postEndGapSec > 0 && this.ctx) {
        this._blockedUntil.set(key, this.ctx.currentTime + cfg.postEndGapSec);
      }
    };

    const facProf = faction ? FACTION_AUDIO_PROFILES[normalizeFaction(faction, this.localFaction)] : null;
    src.connect(gNode);
    this._routeGain(
      gNode,
      {
        pan,
        reverb,
        world,
        drive: drive || Boolean(facProf?.driveDefault),
        airFreq,
        faction,
      },
      cleanup
    );
    if (take) src.start(startTime, take.offset, take.duration);
    else src.start(startTime);
    if (rest) this._packed.join(this.ctx, rest, src, gNode, startTime, take);
    if (
      world &&
      (key === 'explosion_big' || key === 'crystal_detonate' || key === 'orbital_impact' || key === 'bridge_collapse')
    ) {
      this._world?.addPerspective('horizon', world, this._decoded('horizon'), startTime, SFX_MANIFEST.horizon);
    }
    if (world && (key === 'shot_shell' || key === 'shot_mortar' || key === 'explosion_big')) {
      this._world?.addPerspective('canyon', world, this._decoded('canyon'), startTime, SFX_MANIFEST.canyon);
    }
    return 'played';
  }

  private _createDriveCurve(amount = 1.45): Float32Array<ArrayBuffer> {
    const cached = this._driveCurveCache.get(amount);
    if (cached) return cached;
    const n = 257;
    const curve = new Float32Array(n);
    const norm = Math.tanh(amount);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(x * amount) / norm;
    }
    this._driveCurveCache.set(amount, curve);
    return curve;
  }

  private _createReverbImpulse(seconds = 0.55, decay = 2.8): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(rate * seconds));
    const buf = ctx.createBuffer(2, len, rate);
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

  private _createNoiseBuffer(seconds: number, mode: 'white' | 'pink' | 'brown' = 'white'): AudioBuffer {
    return createProceduralNoiseBuffer(this.ctx!, seconds, mode);
  }

  setListener(x: number, z: number, height = 42, yaw = 0): void {
    if (Number.isFinite(x)) this.listener.x = x;
    if (Number.isFinite(z)) this.listener.z = z;
    if (Number.isFinite(height)) this.listener.height = height;
    if (Number.isFinite(yaw)) this.listener.yaw = yaw;
  }

  private _worldParams(
    x: number | null | undefined,
    z: number | null | undefined,
    {
      maxDist = 78,
      minGain = 0,
      nonCritical = false,
      heavy = false,
      work = false,
      width = 0,
      elevation = 0,
    }: SpatialArgsOpts & { heavy?: boolean; work?: boolean; width?: number; elevation?: number }
  ): SpatialParams {
    const range = maxDist * (nonCritical ? [1, 0.8, 0.62][this._shedLevel] : 1);
    if (
      !this._world ||
      x == null ||
      z == null ||
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      (!minGain && Math.hypot(x - this.listener.x, z - this.listener.z) >= range)
    ) {
      return this._spatialParams(x, z, { maxDist, minGain, nonCritical });
    }
    const world = this._world.locate(this.listener, { x, z, range, floor: minGain, elevation, heavy, work, width });
    const { gain, pan, airFreq, dist, audible } = world.initial;
    return { gain, pan, airFreq, dist, audible, world };
  }

  private _spatialParams(
    wx: number | null | undefined,
    wz: number | null | undefined,
    opts: SpatialArgsOpts = {}
  ): SpatialParams {
    return computeSpatialParams(this.listener, wx, wz, {
      ...opts,
      shedLevel: this._shedLevel,
    });
  }

  /**
   * Output options for the looping ambience bus: it joins the mastering chain at the compressor
   * (so it shares the compressor, limiter and master volume) and loads through this engine's queue.
   */
  getAmbienceOutput(): {
    destination: AudioNode | null;
    enqueueLoad: (priority: number, task: () => Promise<void>) => void;
  } {
    return {
      destination: this._ambienceInput ?? this.compressor ?? this.master ?? null,
      enqueueLoad: (priority, task) => this._loads.add(priority, task),
    };
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);

    this._syncGains();
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Off by the player's settings, so nothing here could be heard. */
  isSilent(): boolean {
    return !this._effectsAudible();
  }

  /** Disable the announcer only. The HUD handles notifications without waiting for a voice slot. */
  setVoicesDisabled(disabled: boolean): void {
    if (this._voicesDisabled === disabled) return;
    this._voicesDisabled = disabled;
    if (disabled) {
      this.clearAnnouncements({ stopActive: true, resetCooldowns: true });
      this._resumeWaitSince = null;
      this._voicePreloadedFactions.clear();
    } else {
      this.preloadVoices();
    }
    this._syncGains();
  }

  setCaptionsEnabled(enabled: boolean): void {
    this.captionsEnabled = Boolean(enabled);
  }

  isCaptionsEnabled(): boolean {
    return this.captionsEnabled;
  }

  setVolume(vol: number): void {
    this.volume = clamp(Number(vol) || 0, 0, 1);
    this._syncGains();
  }

  getVolume(): number {
    return this.volume;
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = clamp(Number(vol) || 0, 0, 1);
    this._syncGains();
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  private _syncGains(): void {
    if (!this.ctx) return;
    if (!this._effectsAudible()) {
      this.setMotors([]);
      this._battle?.reset();
    }
    const now = this.ctx.currentTime;
    if (this.sfxGain) {
      this.sfxGain.gain.cancelScheduledValues?.(now);
      const sfxTarget = this.muted ? 0 : this.volume * (this._defeatMixActive ? 0.06 : this._sfxDuckFactor);
      if (typeof this.sfxGain.gain.setTargetAtTime === 'function') {
        this.sfxGain.gain.setTargetAtTime(sfxTarget, now, 0.02);
      } else {
        this.sfxGain.gain.value = sfxTarget;
      }
    }
    if (this.voiceGain) {
      this.voiceGain.gain.cancelScheduledValues?.(now);
      const voiceTarget = this.muted || this._voicesDisabled ? 0 : clamp(this.volume * 1.18, 0, 1.25);
      if (typeof this.voiceGain.gain.setTargetAtTime === 'function') {
        this.voiceGain.gain.setTargetAtTime(voiceTarget, now, 0.02);
      } else {
        this.voiceGain.gain.value = voiceTarget;
      }
    }
    if (this.master) {
      this.master.gain.cancelScheduledValues?.(now);
      const masterTarget = this.muted ? 0 : this.masterVolume;
      if (typeof this.master.gain.setTargetAtTime === 'function') {
        this.master.gain.setTargetAtTime(masterTarget, now, 0.02);
      } else {
        this.master.gain.value = masterTarget;
      }
    }
    // A channel that has just become audible loads what it went without.
    this.preloadVoices();
    this._loads.drain();
  }

  private _nowSec(): number {
    if (this.ctx && Number.isFinite(this.ctx.currentTime)) return this.ctx.currentTime;
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now() * 0.001;
    }
    return Date.now() * 0.001;
  }

  /**
   * The voice queue's clock: wall time in seconds, never the AudioContext clock. A suspended
   * context's clock stands still and a new one starts near zero, so queue gaps, TTLs and
   * cooldowns stamped on it stall or jump. Nodes are still scheduled on ctx.currentTime.
   */
  private _voiceNowSec(): number {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now() * 0.001;
    }
    return Date.now() * 0.001;
  }

  private _effectsAudible(): boolean {
    return !this.muted && this.volume > AUDIBLE_LEVEL && this.masterVolume > AUDIBLE_LEVEL;
  }

  /** How long a caption-only line holds: the length of its clip, which a muted player never loads. */
  private _captionHoldSec(faction: string, cue: string): number {
    const fac = normalizeFaction(faction, this.localFaction);
    const loc = this.voiceLocale;
    const buf = this._voiceBuffers.get(`${loc}/${fac}/${cue}`);
    const dur = buf ? Number(buf.duration) : voiceClipSeconds(loc, fac, cue);
    if (Number.isFinite(dur) && dur > 0) {
      const baseVocoder = FACTION_AUDIO_PROFILES[fac]?.vocoder;
      const rate = baseVocoder ? tuneVocoderForLocale(baseVocoder, loc).playbackRate : 1.0;
      return dur / Math.max(0.5, rate);
    }
    return CAPTION_ONLY_HOLD_SEC;
  }

  private _ready(tag: string, minIntervalSec = 0.028): boolean {
    this._currentSynthStopFns = null;
    if (this.muted || this.volume <= 0.005 || this.masterVolume <= 0.005) return false;
    if (!this.ctx || this.ctx.state !== 'running') {
      if (!this.ctx) return false;
      this.resumeContext();
      if (this.ctx.state !== 'running') return false;
    }
    this.pollPlaybackStats(false);
    const now = this.ctx.currentTime;
    const prev = this._lastPlayed.get(tag) ?? -10;
    if (now - prev < minIntervalSec) return false;
    this._lastPlayed.set(tag, now);
    return true;
  }

  private _getDistanceFilterBus(dest: AudioNode, airFreq: number): AudioNode {
    if (!this.ctx || airFreq >= 12000 || typeof this.ctx.createBiquadFilter !== 'function') {
      return dest;
    }
    let binIdx = 0;
    for (let i = 1; i < DISTANCE_FILTER_BINS.length; i++) {
      if (airFreq < DISTANCE_FILTER_BINS[i].maxAirFreq) {
        binIdx = i;
      }
    }
    let bins = this._distanceBusCache.get(dest);
    if (!bins) {
      bins = new Array<AudioNode>(DISTANCE_FILTER_BINS.length);
      this._distanceBusCache.set(dest, bins);
    }
    const existing = bins[binIdx];
    if (existing) return existing;

    const spec = DISTANCE_FILTER_BINS[binIdx];
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = spec.hpFreq;
    hp.Q.value = 0.7;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = clamp(spec.lpFreq, 1200, 14500);
    lp.Q.value = 0.65;

    hp.connect(lp);
    lp.connect(dest);
    bins[binIdx] = hp;
    return hp;
  }

  private _routeGain(
    gainNode: GainNode,
    { world, drive = false, reverb = 0, pan = 0, airFreq = 14500, faction = null }: RouteGainOpts = {},
    cleanupNodes?: Connection[]
  ): void {
    const ctx = this.ctx!;
    let tail: AudioNode = gainNode;
    if (cleanupNodes) cleanupNodes.push(gainNode);
    const fac = faction ? normalizeFaction(faction, this.localFaction) : null;
    const destination =
      drive && this.driveNode
        ? (fac && this._factionDriveBus.get(fac)) || this.driveNode
        : (fac && this._factionDryBus.get(fac)) || this.sfxGain;
    if (world && this._world && destination && cleanupNodes) {
      cleanupNodes.push(this._world.connect(world, gainNode, destination));
      return;
    }

    if (Math.abs(pan) > 0.02 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.9, 0.9);
      tail.connect(panner);
      tail = panner;
      if (cleanupNodes) cleanupNodes.push(panner);
    }

    if (destination) tail.connect(this._getDistanceFilterBus(destination, airFreq));
    if (reverb > 0 && this.reverbSend && this._shedLevel < 2) {
      const send = ctx.createGain();
      send.gain.value = reverb;
      tail.connect(send);
      send.connect(this._getDistanceFilterBus(this.reverbSend, airFreq));
      if (cleanupNodes) cleanupNodes.push(send);
    }
  }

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
   * 3-Level Robotic Vocoder Announcer Engine
   * ========================================================================*/

  private _playVoiceChirp(faction: string): number {
    if (!this.ctx || this.ctx.state !== 'running') return 0;
    const ctx = this.ctx;
    const fac = normalizeFaction(faction, this.localFaction);
    const out = this.voiceGain || this.sfxGain;
    if (!out) return 0;
    const t0 = ctx.currentTime;

    const emitChirpTone = (
      type: OscillatorType,
      f0: number,
      f1: number,
      dur: number,
      peak: number,
      delay = 0
    ): void => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t0 + delay);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t0 + delay + dur);
      g.gain.setValueAtTime(0.0001, t0 + delay);
      g.gain.linearRampToValueAtTime(peak, t0 + delay + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + dur);
      osc.onended = () => {
        try {
          osc.disconnect();
        } catch {}
        try {
          g.disconnect();
        } catch {}
      };
      osc.connect(g);
      g.connect(out);
      osc.start(t0 + delay);
      osc.stop(t0 + delay + dur + 0.015);
    };

    if (fac === 'ironbloom' || fac === 'rustborn') {
      // Heavy industrial comms squelch + double tactical pip
      emitChirpTone('square', fac === 'rustborn' ? 390 : 460, fac === 'rustborn' ? 350 : 440, 0.032, 0.048, 0);
      emitChirpTone('triangle', fac === 'rustborn' ? 260 : 310, fac === 'rustborn' ? 225 : 290, 0.042, 0.062, 0.038);
      if (this.warmNoiseBuffer) {
        const n = ctx.createBufferSource();
        n.buffer = this.warmNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1450;
        bp.Q.value = 2.0;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t0);
        ng.gain.linearRampToValueAtTime(0.035, t0 + 0.006);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);
        n.onended = () => {
          try {
            n.disconnect();
          } catch {}
          try {
            bp.disconnect();
          } catch {}
          try {
            ng.disconnect();
          } catch {}
        };
        n.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        n.start(t0, Math.random() * 0.5, 0.065);
      }
      return 0.075;
    }

    if (fac === 'glassbone' || fac === 'aurelia') {
      // Sleek crystalline AI ascending tri-pip
      const base = fac === 'aurelia' ? 1040 : 960;
      emitChirpTone('sine', base, base, 0.028, 0.042, 0);
      emitChirpTone('sine', base * 1.5, base * 1.5, 0.03, 0.045, 0.028);
      emitChirpTone('sine', base * 2.0, base * 2.0, 0.04, 0.036, 0.056);
      return 0.085;
    }

    // Chitin: alien biomechanical double-chitter + sub-pulse
    emitChirpTone('sawtooth', 240, 510, 0.035, 0.042, 0);
    emitChirpTone('triangle', 560, 195, 0.048, 0.048, 0.036);
    emitChirpTone('sine', 86, 52, 0.085, 0.068, 0);
    return 0.085;
  }

  private _buildRoboticVocoderChain(
    src: AudioBufferSourceNode,
    faction: string,
    stopAt: number,
    targetOut?: AudioNode | null,
    locale: SupportedLocale = this.voiceLocale,
    speech: AudioNode = src
  ): () => void {
    const ctx = this.ctx!;
    const fac = normalizeFaction(faction, this.localFaction);
    const cfg = tuneVocoderForLocale(FACTION_AUDIO_PROFILES[fac].vocoder, locale);
    const out = targetOut ?? this.voiceGain ?? this.sfxGain;
    const t0 = ctx.currentTime;
    const cleanupNodes: AudioNode[] = [];
    const oscs: OscillatorNode[] = [];

    src.playbackRate.value = cfg.playbackRate;

    if (fac === 'ironbloom' || fac === 'rustborn') {
      // LEVEL 1: Heavy Industrial / Diesel Tactical Vocoder (Ironbloom & Rustborn)
      // Bandpass comms (180/360 Hz - 2.75/3.1 kHz) + sawtooth ring-mod
      // + metallic comb delay + warm industrial grit waveshaper
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = cfg.hpFreq ?? 240;
      hp.Q.value = 0.9;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cfg.lpFreq ?? 3000;
      lp.Q.value = 1.1;

      speech.connect(hp);
      hp.connect(lp);

      // Ring modulator (62 Hz / 48 Hz sawtooth carrier)
      const dryGain = ctx.createGain();
      dryGain.gain.value = 1 - cfg.wet;

      const ringMod = ctx.createGain();
      ringMod.gain.value = 0;
      const carrier = ctx.createOscillator();
      carrier.type = cfg.carrierType || 'sawtooth';
      carrier.frequency.setValueAtTime(cfg.carrierFreq || 62, t0);
      carrier.connect(ringMod.gain);
      oscs.push(carrier);

      const wetGain = ctx.createGain();
      wetGain.gain.value = cfg.wet * 1.35;

      const modSum = ctx.createGain();
      lp.connect(dryGain);
      lp.connect(ringMod);
      ringMod.connect(wetGain);
      dryGain.connect(modSum);
      wetGain.connect(modSum);

      // Metallic comb resonator delay
      const combDelay = ctx.createDelay(0.05);
      combDelay.delayTime.value = cfg.combDelaySec ?? 0.0075;
      const combFb = ctx.createGain();
      combFb.gain.value = cfg.combFeedback ?? 0.44;
      const combWet = ctx.createGain();
      combWet.gain.value = 0.52;

      modSum.connect(combDelay);
      combDelay.connect(combFb);
      combFb.connect(combDelay);
      combDelay.connect(combWet);

      // Warm industrial grit waveshaper
      const shaper = ctx.createWaveShaper();
      shaper.curve =
        fac === 'ironbloom' && this.vocoderGritCurve
          ? this.vocoderGritCurve
          : this._createDriveCurve(cfg.gritAmount ?? 2.35);
      shaper.oversample = '2x';

      const postLp = ctx.createBiquadFilter();
      postLp.type = 'lowpass';
      postLp.frequency.value = Math.max(3500, cfg.lpFreq ?? 3500);
      postLp.Q.value = 0.75;

      const outGain = ctx.createGain();
      outGain.gain.value = 0.88;

      modSum.connect(shaper);
      combWet.connect(shaper);
      shaper.connect(postLp);
      postLp.connect(outGain);
      if (fac === 'rustborn' && cfg.subHarmonicFreq && cfg.subHarmonicGain) {
        const subLp = ctx.createBiquadFilter();
        subLp.type = 'lowpass';
        subLp.frequency.value = Math.max(80, cfg.subHarmonicFreq * 4);
        const subGain = ctx.createGain();
        subGain.gain.value = cfg.subHarmonicGain;
        speech.connect(subLp);
        subLp.connect(subGain);
        subGain.connect(outGain);
        cleanupNodes.push(subLp, subGain);
      }
      if (out) outGain.connect(out);

      cleanupNodes.push(hp, lp, dryGain, ringMod, wetGain, modSum, combDelay, combFb, combWet, shaper, postLp, outGain);
    } else if (fac === 'glassbone' || fac === 'aurelia') {
      // LEVEL 2: Sleek Precision AI Vocoder (Crisp Synthetic)
      // Dual-carrier harmonic vocoder (130 Hz + 260 Hz sine, ~40% wet)
      // + crystalline high shelf (+4 dB @ 3.0 kHz) + glassy comb delay (4.1 ms, fb 0.36)
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = cfg.hpFreq ?? 240;
      hp.Q.value = 0.8;

      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = cfg.shelfFreq ?? 3000;
      shelf.gain.value = cfg.shelfGain ?? 4.0;

      speech.connect(hp);
      hp.connect(shelf);

      // Dual-carrier harmonic ring-mod (130 Hz + 260 Hz sine)
      const modSum = this._buildMultiCarrierRingMod(ctx, shelf, cfg, t0, oscs, cleanupNodes);

      // Glassy metallic short-delay comb (4.1 ms, feedback 0.36)
      const combDelay = ctx.createDelay(0.05);
      combDelay.delayTime.value = cfg.combDelaySec ?? 0.0041;
      const combFb = ctx.createGain();
      combFb.gain.value = cfg.combFeedback ?? 0.36;
      const combWet = ctx.createGain();
      combWet.gain.value = 0.46;

      modSum.connect(combDelay);
      combDelay.connect(combFb);
      combFb.connect(combDelay);
      combDelay.connect(combWet);

      const outGain = ctx.createGain();
      outGain.gain.value = 0.9;

      modSum.connect(outGain);
      combWet.connect(outGain);
      if (fac === 'aurelia' && cfg.shimmerMix && cfg.shimmerFreq) {
        const shimFilter = ctx.createBiquadFilter();
        shimFilter.type = 'highpass';
        shimFilter.frequency.value = cfg.shimmerFreq;
        const shimGain = ctx.createGain();
        shimGain.gain.value = cfg.shimmerMix;
        shelf.connect(shimFilter);
        shimFilter.connect(shimGain);
        shimGain.connect(outGain);
        cleanupNodes.push(shimFilter, shimGain);
      }
      if (out) outGain.connect(out);

      cleanupNodes.push(hp, shelf, combDelay, combFb, combWet, outGain);
    } else {
      // LEVEL 3: Chitin Deep Biomechanical Hive Vocoder (Heavy Alien Chorus)
      // Pitch 0.84x + heavy dual-carrier ring-mod (38 Hz + 94 Hz, ~68% wet)
      // + dual resonant bio-formants (460 Hz & 1.45 kHz) + stereo detuned chorus echoes (16 ms & 24 ms)
      const modSum = this._buildMultiCarrierRingMod(ctx, speech, cfg, t0, oscs, cleanupNodes);

      // Dual resonant bio-formants (460 Hz & 1.45 kHz)
      const formants = cfg.formants ?? [];
      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = formants[0]?.freq ?? 460;
      f1.Q.value = formants[0]?.q ?? 3.2;
      f1.gain.value = formants[0]?.gain ?? 6.5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'peaking';
      f2.frequency.value = formants[1]?.freq ?? 1450;
      f2.Q.value = formants[1]?.q ?? 3.6;
      f2.gain.value = formants[1]?.gain ?? 5.8;

      modSum.connect(f1);
      f1.connect(f2);

      const outGain = ctx.createGain();
      outGain.gain.value = 0.86;
      f2.connect(outGain);

      // Stereo detuned chorus echoes (16 ms left & 24 ms right)
      const chorusPans = [-0.65, 0.65];
      const lfoRates = [1.8, 1.3];
      const chorusDelays = cfg.chorusDelaysSec ?? [];
      for (let i = 0; i < chorusDelays.length; i++) {
        const dNode = ctx.createDelay(0.1);
        dNode.delayTime.value = chorusDelays[i];

        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(lfoRates[i], t0);
        lfoDepth.gain.value = 0.0014;
        lfo.connect(lfoDepth);
        lfoDepth.connect(dNode.delayTime);
        oscs.push(lfo);

        const fb = ctx.createGain();
        fb.gain.value = cfg.chorusFeedback ?? 0.28;
        const tapGain = ctx.createGain();
        tapGain.gain.value = 0.44;

        f2.connect(dNode);
        dNode.connect(fb);
        fb.connect(dNode);
        dNode.connect(tapGain);

        if (typeof ctx.createStereoPanner === 'function') {
          const panner = ctx.createStereoPanner();
          panner.pan.value = chorusPans[i];
          tapGain.connect(panner);
          panner.connect(outGain);
          cleanupNodes.push(panner);
        } else {
          tapGain.connect(outGain);
        }
        cleanupNodes.push(dNode, lfoDepth, fb, tapGain);
      }

      if (out) outGain.connect(out);
      cleanupNodes.push(f1, f2, outGain);
    }

    for (const osc of oscs) {
      osc.start(t0);
      osc.stop(stopAt + 0.08);
    }

    return () => {
      for (const osc of oscs) {
        try {
          osc.stop();
        } catch {}
        try {
          osc.disconnect();
        } catch {}
      }
      for (const node of cleanupNodes) {
        try {
          node.disconnect();
        } catch {}
      }
    };
  }

  private _pruneExpiredAnnouncements(now: number): void {
    for (let i = this._voiceQueue.length - 1; i >= 0; i--) {
      if (now > this._voiceQueue[i].expiresAt) {
        this._voiceQueue.splice(i, 1);
      }
    }
  }

  private _stopActiveVoice(fadeOutSec = 0.06): void {
    if (this._voiceSafetyTimer !== null) {
      clearTimeout(this._voiceSafetyTimer);
      this._voiceSafetyTimer = null;
    }
    const env = this._activeVoiceEnvelope;
    const src = this._activeVoiceSource;
    const cleanup = this._activeVoiceCleanup;
    this._activeVoiceEnvelope = null;
    this._activeVoiceSource = null;
    this._activeVoiceCleanup = null;
    this._activeAnnouncement = null;
    this._voicePlaying = false;

    const fade = Math.max(0, fadeOutSec);
    if (env && this.ctx) {
      const nowT = this.ctx.currentTime || 0;
      try {
        env.gain.cancelScheduledValues?.(nowT);
        env.gain.setValueAtTime?.(env.gain.value ?? 1, nowT);
        env.gain.linearRampToValueAtTime?.(0, nowT + Math.max(0.01, fade));
      } catch {}
    }

    // The vocoder chain and the envelope stay connected until the fade has run, so the
    // ramp above reaches zero before anything is cut. Teardown runs once, from the
    // source's onended or from a local fallback timer, and touches only these nodes.
    let tornDown = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const teardown = (): void => {
      if (tornDown) return;
      tornDown = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (src) {
        try {
          src.onended = null;
        } catch {}
      }
      if (cleanup) {
        try {
          cleanup();
        } catch {}
      }
      if (env) {
        try {
          env.disconnect();
        } catch {}
      }
    };

    const deferred = Boolean(src && this.ctx && fade > 0.01);
    if (src) {
      try {
        src.onended = deferred ? teardown : null;
      } catch {}
      try {
        if (deferred) {
          src.stop((this.ctx!.currentTime || 0) + fade);
        } else {
          src.stop();
        }
      } catch {
        try {
          src.stop();
        } catch {}
      }
    }
    if (deferred) {
      fallbackTimer = setTimeout(teardown, Math.ceil((fade + 0.05) * 1000));
    } else {
      teardown();
    }
  }

  clearAnnouncements({
    stopActive = true,
    fadeOutSec = 0.06,
    resetCooldowns = false,
  }: ClearAnnouncementsOptions = {}): void {
    if (this._voiceDrainTimer !== null) {
      clearTimeout(this._voiceDrainTimer);
      this._voiceDrainTimer = null;
    }
    this._voiceQueue.length = 0;

    if (stopActive) {
      // Only a stopped voice invalidates its completion. A voice left running must
      // still reach finish() so _voicePlaying clears and the queue can drain again.
      this._voiceGeneration++;
      this._stopActiveVoice(fadeOutSec);
      if (!this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
    }

    if (resetCooldowns) {
      this._routineStarts.length = 0;
      this._lastCueReadyAt.clear();
      this._lastCategoryReadyAt.clear();
      this._categoryHistory.clear();
      this._lastCombatAlertAt = -999;
      this._lastCombatAlertRank = 0;
      this._lastTier3CombatAt = -999;
      this._lastVoiceEndedAt = -999;
    }
  }

  /**
   * Record one raw trigger for a fatigue bucket and return the multiplier it earns.
   * Every request counts, refused ones included, so a bucket under steady pressure
   * reaches 2.0x even when its own cooldown keeps most lines from playing. The history
   * clears after 30 s without any trigger, and only the last 60 s are counted.
   * 1 trigger -> 1.0x, 2 -> 1.5x, 3 or more -> 2.0x.
   */
  private _recordCategoryTrigger(cat: VoiceCategory, now: number): number {
    if (!FATIGUE_CATEGORIES.has(cat)) return 1.0;
    let hist = this._categoryHistory.get(cat);
    if (!hist) {
      hist = [];
      this._categoryHistory.set(cat, hist);
    }
    if (hist.length > 0 && now - hist[hist.length - 1] >= 30.0) {
      hist.length = 0;
    }
    while (hist.length > 0 && now - hist[0] > 60.0) {
      hist.shift();
    }
    hist.push(now);
    if (hist.length >= 3) return 2.0;
    if (hist.length === 2) return 1.5;
    return 1.0;
  }

  private _isTier3Combat(item: QueuedAnnouncement): boolean {
    return (
      item.priority >= 3 &&
      (item.category === 'combat_alert' || item.cue === 'yard_critical' || item.cue === 'orbital_warning')
    );
  }

  // A new pickup or drop invalidates an older report still waiting to be read.
  // If the first report has already played, wait for a quiet period after the
  // latest exchange. Settling a core at a base has its own announcement.
  private _noteCoreExchange(now: number, cue?: string): void {
    const stale = this._voiceQueue.findIndex((item) => item.category === 'relic_transit' && item.cue !== cue);
    if (stale >= 0) this._voiceQueue.splice(stale, 1);
    // A cold download can still be pending after the carrier is gone. Let a
    // line already on the air finish, but never start one with stale news.
    const active = this._activeAnnouncement;
    if (
      active?.category === 'relic_transit' &&
      active.cue !== cue &&
      !this._activeVoiceSource &&
      this._voiceSafetyTimer === null
    ) {
      this._voiceGeneration++;
      this._stopActiveVoice(0);
      this._scheduleDrain(0);
    }
    const ready = this._lastCategoryReadyAt.get('relic_transit');
    if (ready !== undefined && now < ready) {
      this._lastCategoryReadyAt.set('relic_transit', Math.max(ready, now + VOICE_CATEGORY_COOLDOWNS.relic_transit));
    }
  }

  /**
   * Write the cooldown and suppression stamps for a line that is starting to play.
   * Nothing is stamped at enqueue time, so a cue that expires or is evicted while
   * queued leaves no cooldown behind. Queued items still hold their bucket through
   * the admission checks in playAnnouncement().
   */
  private _commitAnnouncementStamps(item: QueuedAnnouncement, now: number): void {
    const cooldown = VOICE_COOLDOWNS[item.cue] ?? 3.0;
    if (isRoutineVoice(item.priority, item.category)) this._routineStarts.push(now);
    this._lastCueReadyAt.set(item.cue, Math.max(this._lastCueReadyAt.get(item.cue) ?? -999, now + cooldown));
    if (item.category) {
      this._lastCategoryReadyAt.set(
        item.category,
        Math.max(this._lastCategoryReadyAt.get(item.category) ?? -999, now + item.catCooldown)
      );
      if (item.category === 'combat_alert') {
        this._lastCombatAlertAt = now;
        this._lastCombatAlertRank = COMBAT_ALERT_RANK[item.cue] ?? 1;
      }
    }
    if (this._isTier3Combat(item)) {
      this._lastTier3CombatAt = now;
    }
  }

  playAnnouncement(cue: string, faction = this.localFaction): boolean {
    if (this._voicesDisabled || !cue || typeof cue !== 'string') return false;
    const normalizedCue = cue.toLowerCase();
    if (!VOICE_CUES_SET.has(normalizedCue)) return false;
    const audioAudible = this._effectsAudible();
    // Nothing to hear and nothing to read: refuse. An audible line always gets its card.
    if ((!audioAudible || !this.ctx) && !this.captionsEnabled) return false;

    const fac = normalizeFaction(faction, this.localFaction);
    const now = this._voiceNowSec();
    this._pruneExpiredAnnouncements(now);

    const priority = VOICE_PRIORITY[normalizedCue] ?? 1;
    const cat = VOICE_CATEGORY[normalizedCue] ?? null;
    if (cat === 'relic_transit' || cat === 'relic_milestone') this._noteCoreExchange(now, normalizedCue);

    // Fatigue counts raw triggers, before any refusal below
    const fatigueMult = cat ? this._recordCategoryTrigger(cat, now) : 1.0;
    if (isRoutineVoice(priority, cat)) {
      while (this._routineStarts.length && now - this._routineStarts[0] >= ROUTINE_WINDOW_SEC)
        this._routineStarts.shift();
      // Pending lines reserve a slot, but a line that expires returns it.
      const pending = this._voiceQueue.filter((item) => isRoutineVoice(item.priority, item.category)).length;
      if (this._routineStarts.length + pending >= ROUTINE_LIMIT) return false;
    }

    // Avoid duplicate queued or active identical cue (except Tier 5 signoffs which preempt)
    if (priority < 5) {
      if (this._activeAnnouncement?.cue === normalizedCue) return false;
      if (this._voiceQueue.some((item) => item.cue === normalizedCue)) return false;
    }

    // Per-cue cooldown check (stamped when a line starts playing)
    const cueReadyAt = this._lastCueReadyAt.get(normalizedCue) ?? -999;
    if (now < cueReadyAt) return false;

    // Semantic category bucket + escalation + cross-category suppression.
    // A queued item holds its bucket exactly as a played one does.
    let supersede: QueuedAnnouncement[] = [];
    if (cat) {
      const catReadyAt = this._lastCategoryReadyAt.get(cat) ?? -999;
      const queuedSameCat = this._voiceQueue.filter((q) => q.category === cat);

      if (cat === 'combat_alert') {
        const rank = COMBAT_ALERT_RANK[normalizedCue] ?? 1;
        if (now < catReadyAt && rank <= this._lastCombatAlertRank) return false;
        if (queuedSameCat.some((q) => (COMBAT_ALERT_RANK[q.cue] ?? 1) >= rank)) return false;
        // An escalation replaces the lower-rank alert still waiting in the queue
        supersede = queuedSameCat;
      } else if (now < catReadyAt || queuedSameCat.length > 0) {
        return false;
      }

      if (
        cat === 'recon' &&
        (now - this._lastCombatAlertAt < 20.0 || this._voiceQueue.some((q) => q.category === 'combat_alert'))
      ) {
        return false;
      }
      if (
        cat === 'macro' &&
        (now - this._lastTier3CombatAt < 10.0 || this._voiceQueue.some((q) => this._isTier3Combat(q)))
      ) {
        return false;
      }
    }

    // Queue discipline
    const queueLenAfterSupersede = this._voiceQueue.length - supersede.length;
    if (priority <= 1) {
      // Tier 1: immediate-or-drop (never queues behind active voice or breathing gap)
      if (this._voicePlaying || queueLenAfterSupersede > 0 || now - this._lastVoiceEndedAt < 1.2) {
        return false;
      }
    } else if (priority === 2) {
      // Tier 2: queued only if queue is currently empty
      if (queueLenAfterSupersede > 0) return false;
    } else if (priority >= 5) {
      // Tier 5: preempts active voice and flushes queue
      this.clearAnnouncements({ stopActive: true, fadeOutSec: 0.05 });
      supersede = [];
    } else if (priority === 4) {
      // Tier 4: preempts active voice if active is Tier <= 2; cancels pending drain gap
      if (this._voicePlaying && this._activeAnnouncement && this._activeAnnouncement.priority <= 2) {
        this._voiceGeneration++;
        this._stopActiveVoice(0.05);
      }
      if (this._voiceDrainTimer !== null) {
        clearTimeout(this._voiceDrainTimer);
        this._voiceDrainTimer = null;
      }
    }

    if (supersede.length > 0) {
      this._voiceQueue = this._voiceQueue.filter((q) => !supersede.includes(q));
    }

    const ttl = VOICE_TTL[priority] ?? 2.0;
    const item: QueuedAnnouncement = {
      cue: normalizedCue,
      faction: fac,
      priority,
      category: cat,
      catCooldown: cat ? VOICE_CATEGORY_COOLDOWNS[cat] * fatigueMult : 0,
      enqueuedAt: now,
      expiresAt: now + ttl,
    };

    // Priority-insert into bounded queue (max 2 pending items)
    if (this._voiceQueue.length >= 2) {
      let lowestIdx = this._voiceQueue.length - 1;
      for (let i = 0; i < this._voiceQueue.length; i++) {
        if (this._voiceQueue[i].priority < this._voiceQueue[lowestIdx].priority) {
          lowestIdx = i;
        }
      }
      if (item.priority > this._voiceQueue[lowestIdx].priority) {
        this._voiceQueue.splice(lowestIdx, 1);
      } else {
        return false;
      }
    }

    const insertAt = this._voiceQueue.findIndex((q) => item.priority > q.priority);
    if (insertAt >= 0) {
      this._voiceQueue.splice(insertAt, 0, item);
    } else {
      this._voiceQueue.push(item);
    }

    // Start lazy-loading immediately even while queued
    if (this.ctx && audioAudible) {
      void this._loadVoiceBuffer(fac, normalizedCue, this.voiceLocale);
    }
    this._drainVoiceQueue(now);
    return true;
  }

  private _scheduleDrain(delayMs: number): void {
    if (this._voiceDrainTimer !== null) {
      clearTimeout(this._voiceDrainTimer);
      this._voiceDrainTimer = null;
    }
    this._voiceDrainTimer = setTimeout(
      () => {
        this._voiceDrainTimer = null;
        this._drainVoiceQueue();
      },
      Math.max(0, Math.round(delayMs))
    );
  }

  /** `at` lets playAnnouncement drain on the instant it enqueued, so a Tier 1 line (TTL 0) survives. */
  private _drainVoiceQueue(at?: number): void {
    const now = at ?? this._voiceNowSec();
    this._pruneExpiredAnnouncements(now);
    if (this._voicePlaying) return;
    if (this._voiceQueue.length === 0) {
      // The next report can expire or become obsolete during the breathing gap.
      if (this._voiceDuckActive && !this._defeatMixActive) this.setVoiceDucking(false);
      return;
    }

    // Enforce global breathing gap since last finished voice line (1.2s Tier 1-3, 0s Tier 4-5)
    const peek = this._voiceQueue[0];
    if (peek && peek.priority <= 3) {
      const elapsedSinceEnd = now - this._lastVoiceEndedAt;
      if (elapsedSinceEnd < 1.2) {
        this._scheduleDrain((1.2 - elapsedSinceEnd) * 1000);
        return;
      }
    }

    const audioAudible = this._effectsAudible();
    const ctxRunning = Boolean(this.ctx && this.ctx.state === 'running');
    if (ctxRunning) this._resumeWaitSince = null;

    // Audible, but the context is suspended or interrupted (autoplay policy, an iOS call): hold
    // the line for resume instead of spending it as a caption, up to VOICE_RESUME_WAIT_SEC. Tier 1
    // is immediate-or-drop, so it never waits. Nothing is stamped while the line waits.
    if (audioAudible && this.ctx && !ctxRunning && peek.priority > 1) {
      if (this._resumeWaitSince === null) {
        this._resumeWaitSince = now;
        this.resumeContext();
      }
      const waited = now - this._resumeWaitSince;
      if (waited < VOICE_RESUME_WAIT_SEC) {
        this._scheduleDrain((VOICE_RESUME_WAIT_SEC - waited) * 1000 + 5);
        return;
      }
    }

    const canPlayAudio = audioAudible && ctxRunning;

    if (!canPlayAudio && !this.captionsEnabled) {
      // Audible but the context would not resume, with captions off: the line keeps its place
      // until its TTL; a later resume drains it.
      if (this._voiceDuckActive && !this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
      return;
    }

    const next = this._voiceQueue.shift();
    if (!next) return;
    if (this._voiceDrainTimer !== null) {
      clearTimeout(this._voiceDrainTimer);
      this._voiceDrainTimer = null;
    }

    const gen = ++this._voiceGeneration;
    this._voicePlaying = true;
    this._activeAnnouncement = next;
    this._commitAnnouncementStamps(next, now);

    const finish = (): void => {
      if (this._voiceSafetyTimer !== null) {
        clearTimeout(this._voiceSafetyTimer);
        this._voiceSafetyTimer = null;
      }
      if (this._activeAnnouncement !== next || this._voiceGeneration !== gen) return;
      this._activeVoiceSource = null;
      this._activeVoiceEnvelope = null;
      this._activeVoiceCleanup = null;
      this._activeAnnouncement = null;
      this._voicePlaying = false;
      const doneAt = this._voiceNowSec();
      this._lastVoiceEndedAt = doneAt;
      this._pruneExpiredAnnouncements(doneAt);

      const canContinueAudio = this._effectsAudible();
      if (this._voiceQueue.length > 0 && (canContinueAudio || this.captionsEnabled)) {
        if (
          (!this.ctx || this.ctx.state !== 'running' || !canContinueAudio) &&
          this._voiceDuckActive &&
          !this._defeatMixActive
        ) {
          this.setVoiceDucking(false);
        }
        const upcoming = this._voiceQueue[0];
        const gapMs = upcoming.priority >= 5 ? 0 : upcoming.priority === 4 ? 250 : 1200;
        this._scheduleDrain(gapMs);
      } else if (!this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
    };

    // Caption only: muted, volume at zero, no context yet, or resume did not come in time. The
    // caption holds for the clip's own length so lines do not replace each other in a blink.
    const captionOnly = (): void => {
      if (!this.captionsEnabled) {
        finish();
        return;
      }
      const holdSec = this._captionHoldSec(next.faction, next.cue);
      this._emitAnnouncement({
        cue: next.cue,
        faction: next.faction,
        priority: next.priority,
        durationSec: holdSec,
        captions: true,
        audible: false,
      });
      this._voiceSafetyTimer = setTimeout(finish, Math.round(holdSec * 1000));
    };

    if (!canPlayAudio) {
      if (this._voiceDuckActive && !this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
      captionOnly();
      return;
    }

    const activeLocale = this.voiceLocale;
    this._loadVoiceBuffer(next.faction, next.cue, activeLocale)
      .then((buf) => {
        if (this._voiceGeneration !== gen || this._activeAnnouncement !== next) return;
        const stillPlayable = Boolean(this.ctx && this.ctx.state === 'running') && this._effectsAudible();
        if (!stillPlayable) {
          captionOnly();
          return;
        }

        const playStartNow = this._voiceNowSec();
        const cueCooldown = VOICE_COOLDOWNS[next.cue] ?? 3.0;
        this.setVoiceDucking(true);
        const chirpDelay = this._playVoiceChirp(next.faction);

        if (!buf) {
          // Fallback: tactical chirp + synthetic alert tone if voice MP3 unavailable
          this._lastCueReadyAt.set(
            next.cue,
            Math.max(this._lastCueReadyAt.get(next.cue) ?? -999, playStartNow + 0.42 + cueCooldown)
          );
          if (next.category) {
            this._lastCategoryReadyAt.set(
              next.category,
              Math.max(this._lastCategoryReadyAt.get(next.category) ?? -999, playStartNow + 0.42 + next.catCooldown)
            );
          }
          this.playRadarPing(
            next.cue === 'under_attack' || next.cue === 'yard_under_attack' || next.cue === 'yard_critical'
              ? 'attack'
              : 'enemy',
            next.faction
          );
          this._emitAnnouncement({
            cue: next.cue,
            faction: next.faction,
            priority: next.priority,
            durationSec: 1.4,
            captions: this.captionsEnabled,
            audible: true,
          });
          this._voiceSafetyTimer = setTimeout(finish, 420);
          return;
        }

        const cacheKey = `${activeLocale}/${next.faction}/${next.cue}`;
        const variants = this._voiceVariants.get(cacheKey);
        const chosenBuf =
          variants && variants.length > 1 ? variants[this._pickVariant(`voice_${cacheKey}`, variants)] || buf : buf;

        const src = this.ctx!.createBufferSource();
        const { buffer, rest } = this._packed.begin(chosenBuf);
        src.buffer = buffer;
        const speech = this.ctx!.createGain();
        src.connect(speech);
        const baseVocoder = FACTION_AUDIO_PROFILES[next.faction]?.vocoder;
        const rate = baseVocoder ? tuneVocoderForLocale(baseVocoder, activeLocale).playbackRate : 1.0;
        const playDur = chosenBuf.duration / Math.max(0.5, rate);
        const totalDur = chirpDelay + playDur;
        const startAt = this.ctx!.currentTime + chirpDelay;
        const stopAt = startAt + playDur;

        // Extend cue & category cooldown windows to cover actual clip playback duration
        this._lastCueReadyAt.set(
          next.cue,
          Math.max(this._lastCueReadyAt.get(next.cue) ?? -999, playStartNow + totalDur + cueCooldown)
        );
        if (next.category) {
          this._lastCategoryReadyAt.set(
            next.category,
            Math.max(this._lastCategoryReadyAt.get(next.category) ?? -999, playStartNow + totalDur + next.catCooldown)
          );
        }

        const env = this.ctx!.createGain();
        env.gain.value = 1.0;
        const masterVoiceOut = this.voiceGain || this.sfxGain;
        if (masterVoiceOut) env.connect(masterVoiceOut);

        const cleanup = this._buildRoboticVocoderChain(src, next.faction, stopAt, env, activeLocale, speech);
        this._activeVoiceSource = src;
        this._activeVoiceEnvelope = env;
        this._activeVoiceCleanup = cleanup;

        // Always emitted: the card, portrait and glitch follow an audible line even with captions
        // off; the flag tells the card to leave the caption text and log out.
        this._emitAnnouncement({
          cue: next.cue,
          faction: next.faction,
          priority: next.priority,
          durationSec: totalDur,
          captions: this.captionsEnabled,
          audible: true,
        });

        let settled = false;
        const onDone = (): void => {
          if (settled) return;
          settled = true;
          try {
            cleanup();
          } catch {}
          try {
            env.disconnect();
          } catch {}
          finish();
        };

        src.onended = onDone;
        src.start(startAt);
        if (rest) this._packed.join(this.ctx!, rest, src, speech, startAt);

        // Safety fallback in case browser skips onended
        this._voiceSafetyTimer = setTimeout(onDone, Math.ceil((totalDur + 0.35) * 1000));
      })
      .catch(() => {
        if (this._voiceGeneration === gen) finish();
      });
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

  private _buildMultiCarrierRingMod(
    ctx: AudioContext,
    input: AudioNode,
    cfg: VocoderProfile,
    t0: number,
    oscs: OscillatorNode[],
    cleanupNodes: AudioNode[]
  ): GainNode {
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1 - cfg.wet;

    const ringMod = ctx.createGain();
    ringMod.gain.value = 0;

    for (const c of cfg.carriers ?? []) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = c.type;
      osc.frequency.setValueAtTime(c.freq, t0);
      amp.gain.value = c.amp;
      osc.connect(amp);
      amp.connect(ringMod.gain);
      oscs.push(osc);
      cleanupNodes.push(amp);
    }

    const wetGain = ctx.createGain();
    wetGain.gain.value = cfg.wet * 1.45;

    const modSum = ctx.createGain();
    input.connect(dryGain);
    input.connect(ringMod);
    ringMod.connect(wetGain);
    dryGain.connect(modSum);
    wetGain.connect(modSum);
    cleanupNodes.push(dryGain, ringMod, wetGain, modSum);
    return modSum;
  }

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
