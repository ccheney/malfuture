import { clamp } from '../math.js';
import { EXPANSION_SFX_MANIFEST, EXPANSION_VOICE_CUES, EXPANSION_VOICE_COOLDOWNS } from '../expansionAudio.js';
import { WAVE2_SFX_MANIFEST, WAVE2_FACTION_AUDIO_PROFILES } from '../wave2Audio.js';
import { CJK_LOCALES, DEFAULT_LOCALE, SUPPORTED_LOCALES, type SupportedLocale } from '../../i18n/types.js';
import voiceClipLengths from '../voiceClipLengths.json';
import type { SfxManifestEntry, VoiceCategory, FactionAudioProfile, VocoderProfile } from '../audio.js';
export const SFX_PRIORITY: Record<string, number> = {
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

const variantUrls = (key: string): string[] => [
  `./assets/sfx/${key}.mp3`,
  `./assets/sfx/${key}_v2.mp3`,
  `./assets/sfx/${key}_v3.mp3`,
  `./assets/sfx/${key}_v4.mp3`,
];

// Air combat shares ground combat's sample bank and voice limits.
export const AIR_SHOTS: Record<string, { sample: string; rate: number }> = {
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
export const VOICE_CUES_SET = new Set<string>(VOICE_CUES);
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
export const ROUTINE_WINDOW_SEC = 15;
export const ROUTINE_LIMIT = 2;
export function isRoutineVoice(priority: number, category: VoiceCategory | null): boolean {
  return priority < 4 && category !== 'combat_alert' && category !== 'relic_transit' && category !== 'relic_milestone';
}

export const COMBAT_ALERT_RANK: Record<string, number> = {
  unit_under_attack: 1,
  under_attack: 2,
  harvester_under_attack: 3,
  yard_under_attack: 4,
};

export const FATIGUE_CATEGORIES = new Set<VoiceCategory>(['combat_alert', 'recon', 'relic_transit']);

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

export const NON_CRITICAL_RAPID_CUES = new Set([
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
export const LOCAL_ONLY_EXPANSION_CUES = new Set([
  'maglev_horn',
  'factory_bay_rollout',
  'refinery_cracker_pulse',
  'smelter_arc_pour',
]);

/** Per-cue minimum cooldowns (seconds) for rate-limited active-work & milestone expansion cues. */
export const EXPANSION_CUE_COOLDOWNS: Readonly<Record<string, number>> = {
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
export const LOCAL_WORK_MAX_DIST: Readonly<Record<string, number>> = {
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

export const WORK_CUES = new Set([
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

export const PRESERVED_CRITICAL_CUES = new Set([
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

export function normalizeVoiceLocale(locale: unknown): SupportedLocale {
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

export function normalizeFaction(faction: unknown, fallback = 'ironbloom'): string {
  if (typeof faction === 'string') {
    const k = faction.toLowerCase();
    if (FACTION_AUDIO_PROFILES[k]) return k;
  }
  return FACTION_AUDIO_PROFILES[fallback] ? fallback : 'ironbloom';
}
