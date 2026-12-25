/**
 * Spatial Looping Ambience & Environmental One-Shot Engine (#90).
 *
 * - Maintains 4..6 hard-capped looping Web Audio bed slots, strictly separate from
 *   AudioEngine's 12-voice one-shot SFX cap.
 * - Reads map emitters, scene sites, urban districts, map theme, weather, and
 *   camera pan/zoom/frustum strictly read-only — never mutates simulation state.
 * - Uses the shared `computeSpatialParams` math from `./audio.js` for zoom,
 *   distance attenuation, air absorption, and stereo pan parity.
 * - Crossfades and sweeps gains/pan/filters smoothly with `setTargetAtTime` /
 *   `linearRampToValueAtTime` to prevent clicks during camera pans and zooms.
 * - Fires deterministic, map-seed-driven environmental one-shots on per-emitter
 *   timers outside the simulation, with graceful fallback when MP3s are absent.
 */

import { resolveAssetUrl } from './assetUrl.js';
import { AUDIBLE_LEVEL, AudioConnectionError, fetchAudioFile } from './audioLoading.js';
import { WORLD_SIZE, clamp } from './math.js';
import { computeSpatialParams, type SpatialListener, type SpatialParams } from './audio.js';
import { getWindowAudioContextCtor } from './synthAudio.js';

export const MIN_AMBIENCE_SLOTS = 4;
export const MAX_AMBIENCE_SLOTS = 6;
export const DEFAULT_AMBIENCE_SLOTS = 5;
export const MAX_CONCURRENT_AMBIENCE_ONESHOTS = 2;
/** Seconds between re-rankings of emitters and sites. */
export const AMBIENCE_SELECT_INTERVAL_SEC = 0.1;
/** A camera move larger than this (world units, or height units) re-ranks at once. */
const AMBIENCE_RESELECT_JUMP = 12;

export const AMBIENCE_BED_IDS = [
  'wind',
  'highway',
  'flare',
  'harbor',
  'rain_metal',
  'geothermal',
  'solarpunk_breeze',
  'solarpunk_canal',
  'solarpunk_commons',
  'solarpunk_turbine',
] as const;

export type AmbienceBedId = (typeof AMBIENCE_BED_IDS)[number];

export const SOUND_BED_URLS: Readonly<Record<AmbienceBedId, string>> = {
  wind: './assets/sfx/amb_wind.mp3',
  highway: './assets/sfx/amb_highway.mp3',
  flare: './assets/sfx/amb_flare.mp3',
  harbor: './assets/sfx/amb_harbor.mp3',
  rain_metal: './assets/sfx/amb_rain_metal.mp3',
  geothermal: './assets/sfx/amb_geothermal.mp3',
  solarpunk_breeze: './assets/sfx/amb_solarpunk_breeze.mp3',
  solarpunk_canal: './assets/sfx/amb_solarpunk_canal.mp3',
  solarpunk_commons: './assets/sfx/amb_solarpunk_commons.mp3',
  solarpunk_turbine: './assets/sfx/amb_solarpunk_turbine.mp3',
};

/**
 * The siren sweep (`far_siren`) and the creak (`gantry_creak`) are gone: both wobbled, and each nearby source
 * replayed one every 9 to 23 s. Beds that used them play no one-shot.
 */
export const AMBIENCE_ONESHOT_IDS = ['chime', 'ship_horn', 'arc_pop', 'sp_chime', 'sp_bird'] as const;

export type AmbienceOneShotId = (typeof AMBIENCE_ONESHOT_IDS)[number];

export const AMBIENCE_ONESHOT_URLS: Readonly<Record<AmbienceOneShotId, string>> = {
  chime: './assets/sfx/amb_oneshot_chime.mp3',
  ship_horn: './assets/sfx/amb_oneshot_ship_horn.mp3',
  arc_pop: './assets/sfx/amb_oneshot_arc_pop.mp3',
  sp_chime: './assets/sfx/amb_oneshot_sp_chime.mp3',
  sp_bird: './assets/sfx/amb_oneshot_sp_bird.mp3',
};

/** Level trim per ambience one-shot. The ship horn is loud and carries, so it plays well under the rest. */
export const AMBIENCE_ONESHOT_GAIN_TRIM: Readonly<Record<AmbienceOneShotId, number>> = {
  chime: 1,
  ship_horn: 0.4,
  arc_pop: 1,
  sp_chime: 1,
  sp_bird: 0.65,
};

const KIT_SOUND_TO_BED: Readonly<Record<string, AmbienceBedId>> = {
  // Canonical bed IDs
  wind: 'wind',
  highway: 'highway',
  flare: 'flare',
  harbor: 'harbor',
  rain_metal: 'rain_metal',
  geothermal: 'geothermal',
  solarpunk_breeze: 'solarpunk_breeze',
  solarpunk_canal: 'solarpunk_canal',
  solarpunk_commons: 'solarpunk_commons',
  solarpunk_turbine: 'solarpunk_turbine',
  // Solarpunk (Helios Commons) kit sound strings
  amb_sp_conservatory: 'solarpunk_commons',
  amb_sp_waterwheel: 'solarpunk_canal',
  amb_sp_market: 'solarpunk_commons',
  amb_sp_turbine: 'solarpunk_turbine',
  amb_sp_garden: 'solarpunk_breeze',
  amb_sp_transit: 'solarpunk_commons',
  // SceneKit `sound` strings from tier1/tier2/tier3/rule kits
  amb_refinery_flare: 'flare',
  amb_flare_roar: 'flare',
  amb_wreckage_smolder: 'flare',
  amb_container_yard: 'highway',
  amb_scrapyard_crane: 'highway',
  amb_depot_idle: 'highway',
  amb_highway_checkpoint: 'highway',
  amb_toll_gate: 'highway',
  amb_highway_wind: 'wind',
  amb_wind_turbine: 'wind',
  amb_ruin_creak: 'wind',
  amb_sign_creak: 'wind',
  amb_conservatory_hum: 'harbor',
  amb_harbor_wash: 'harbor',
  amb_geo_flare: 'geothermal',
  amb_tunnel_vent: 'geothermal',
};

/**
 * Sources that play no bed. They go quiet rather than borrow another bed.
 * - The pipeline loop, a constant broadband hiss, is removed along with its file: steam and mist vents,
 *   pumps, tank farms, sluices, the quarry crusher and greenhouse misters.
 * - The transformer loop, a high-pitched electrical whine, is removed along with its file: substations,
 *   solar fields, radar, beacons, precincts, the monorail, portals, refuel pads, gantry welders and relic sites.
 * - The neon crowd loop, which carried a constant ~1.37 kHz high-pitched neon buzz, is removed along with
 *   its file: hologram emitters, neon signs, shanty markets, transit chimes, and urban/commercial/civic districts.
 */
export const SILENT_AMBIENCE_SOUNDS: ReadonlySet<string> = new Set([
  'pipeline',
  'transformer',
  'amb_transformer',
  'amb_substation_hum',
  'amb_solar_hum',
  'amb_radar_sweep',
  'amb_depot_beacon',
  'amb_helipad_beacon',
  'amb_precinct_hum',
  'amb_monorail_hum',
  'amb_portal_hum',
  'amb_refuel_hum',
  'amb_gantry_weld',
  'amb_relic_hum',
  'neon_crowd',
  'amb_neon_crowd',
  'amb_shanty_market',
  'amb_neon_buzz',
  'amb_transit_chime',
  'hologram',
  'steam',
  'mist',
  'amb_tank_farm',
  'amb_pump_station',
  'amb_pump_wash',
  'amb_sluice_drain',
  'amb_cryo_pump',
  'amb_quarry_crusher',
  'amb_greenhouse_mist',
  'amb_conservatory_mist',
]);

const EMITTER_KIND_TO_BED: Readonly<Record<string, AmbienceBedId>> = {
  flare: 'flare',
  vent: 'geothermal',
};

const THEME_AMBIENCE_TO_BED: Readonly<Record<string, AmbienceBedId>> = {
  wind_dust: 'wind',
  frontier_wind: 'wind',
  high_wind: 'wind',
  canyon_gust: 'wind',
  dune_wind: 'wind',
  // The urban themes played the whining neon crowd bed; they now play the open-land wind bed.
  urban_hum: 'wind',
  metro_ring: 'wind',
  marsh_mire: 'harbor',
  canal_flow: 'harbor',
  harbor_surf: 'harbor',
  acid_tide: 'harbor',
  harbor_fog: 'harbor',
  // The power-grid themes played the transformer whine; they now play the open-land wind bed.
  voltaic_arc: 'wind',
  grid_hum: 'wind',
  trench_static: 'wind',
  // The foundry theme played the pipeline hiss; it now plays the open-land wind bed.
  foundry_press: 'wind',
  crystal_chime: 'wind',
  spire_resonance: 'wind',
  maglev_rail: 'highway',
  neon_downpour: 'rain_metal',
  undercity_rain: 'rain_metal',
  solarpunk_garden: 'solarpunk_breeze',
};

/** One-shot per bed; null for a bed that plays none. */
const BED_TO_ONESHOT: Readonly<Record<AmbienceBedId, AmbienceOneShotId | null>> = {
  wind: null,
  highway: null,
  flare: null,
  harbor: 'ship_horn',
  rain_metal: null,
  geothermal: 'arc_pop',
  solarpunk_breeze: 'sp_bird',
  solarpunk_commons: 'sp_chime',
  solarpunk_canal: null,
  solarpunk_turbine: null,
};

const RAW_SOUND_TO_ONESHOT: Readonly<Record<string, AmbienceOneShotId>> = {
  amb_transit_chime: 'chime',
  amb_harbor_wash: 'ship_horn',
  amb_sp_conservatory: 'sp_chime',
  amb_sp_market: 'sp_chime',
  amb_sp_transit: 'sp_chime',
  amb_sp_garden: 'sp_bird',
};

const BED_BASE_GAIN: Readonly<Record<AmbienceBedId, number>> = {
  wind: 0.42,
  highway: 0.56,
  flare: 0.6,
  harbor: 0.54,
  // Rain is a whole-screen bed for as long as it rains, so it sits well under the other beds.
  rain_metal: 0.3,
  geothermal: 0.58,
  solarpunk_breeze: 0.44,
  solarpunk_canal: 0.5,
  solarpunk_commons: 0.48,
  solarpunk_turbine: 0.44,
};

/** Low-pass corner of the weather rain bed: rolls off the hiss so the rain stays in the background. */
export const WEATHER_RAIN_AIR_FREQ = 8000;

/** RMS level every decoded bed is trimmed to before BED_BASE_GAIN applies the mix. */
export const AMBIENCE_BED_TARGET_RMS_DBFS = -22;

/**
 * Measured RMS of each shipped bed file (ffmpeg volumedetect, mean_volume, 22 s stereo). The decode
 * path scales a bed by (target - measured) dB so the files sit at one level and the mix lives in
 * BED_BASE_GAIN alone. Peaks stay below 0 dBFS after the trim (highway -7.6).
 */
export const AMBIENCE_BED_MEASURED_RMS_DBFS: Readonly<Record<AmbienceBedId, number>> = {
  wind: -23.5,
  highway: -35.8,
  flare: -9.9,
  harbor: -24.4,
  rain_metal: -18.8,
  geothermal: -21.4,
  solarpunk_breeze: -48.5,
  solarpunk_canal: -23.8,
  solarpunk_commons: -20.4,
  solarpunk_turbine: -38.2,
};

/** Linear gain that brings a decoded bed file to AMBIENCE_BED_TARGET_RMS_DBFS. */
export function bedLevelTrim(bed: AmbienceBedId): number {
  const measured = AMBIENCE_BED_MEASURED_RMS_DBFS[bed];
  return Math.pow(10, (AMBIENCE_BED_TARGET_RMS_DBFS - measured) / 20);
}

/**
 * Length of the equal-power crossfade folded into the end of a decoded bed. Measured on the ten bed
 * files: at 1.0 s the level step across the loop point (50 ms windows) is below the 95th percentile of
 * each file's own window-to-window changes; at 0.25 s three beds (harbor, and the since-removed transformer
 * and pipeline beds) were above it.
 */
export const AMBIENCE_LOOP_CROSSFADE_SEC = 1.0;

/**
 * Prepare decoded bed channels for seamless looping, in place: scale by `trim`, then fold the
 * first `fade` samples into the last `fade` samples with an equal-power crossfade. The loop then
 * runs from sample `fade` to the end; the last sample flows into sample `fade` as the file itself
 * would have. Returns the loop start in samples (0 when the buffer is too short to crossfade).
 */
export function prepareLoopedBedChannels(
  channels: readonly Float32Array[],
  sampleRate: number,
  trim = 1,
  fadeSec = AMBIENCE_LOOP_CROSSFADE_SEC
): number {
  if (channels.length === 0) return 0;
  const len = channels[0].length;
  const fade = Math.min(Math.floor(Math.max(0, sampleRate) * fadeSec), Math.floor(len / 4));
  for (let c = 0; c < channels.length; c++) {
    const data = channels[c];
    if (trim !== 1) {
      for (let i = 0; i < data.length; i++) data[i] *= trim;
    }
    if (fade < 2) continue;
    const tail = len - fade;
    for (let i = 0; i < fade; i++) {
      const k = ((i + 0.5) / fade) * (Math.PI / 2);
      data[tail + i] = data[tail + i] * Math.cos(k) + data[i] * Math.sin(k);
    }
  }
  return fade < 2 ? 0 : fade;
}

/** Beds a map can play: its theme bed, plus every bed named by an emitter, site or district. */
export function collectMapAmbienceBeds(map: AmbienceMapLike | null | undefined): AmbienceBedId[] {
  const beds = new Set<AmbienceBedId>();
  const themeBed = resolveThemeAmbienceBed(map?.mapTheme?.ambience);
  const isSolarpunkTheme = themeBed === 'solarpunk_breeze';
  beds.add(themeBed);
  const add = (bed: AmbienceBedId | null): void => {
    if (bed) beds.add(bed);
  };
  for (const em of map?.ambientEmitters ?? []) {
    if (!em) continue;
    add(
      resolveSoundBedKind(
        typeof em.sound === 'string' && em.sound ? em.sound : em.kind,
        isSolarpunkTheme ? 'solarpunk_breeze' : 'flare'
      )
    );
  }
  for (const site of map?.sceneSites ?? []) {
    if (site && typeof site.sound === 'string' && site.sound) {
      add(resolveSoundBedKind(site.sound, isSolarpunkTheme ? 'solarpunk_breeze' : 'wind'));
    }
  }
  for (const d of map?.urbanDistricts ?? []) {
    if (d) {
      const resolved = isSolarpunkTheme
        ? resolveSoundBedKind(d.kind || 'solarpunk_commons', 'solarpunk_commons')
        : d.kind
          ? resolveSoundBedKind(d.kind, 'wind')
          : null;
      add(isSolarpunkTheme && resolved && !resolved.startsWith('solarpunk_') ? 'solarpunk_commons' : resolved);
    }
  }
  return [...beds];
}

export interface AmbienceEmitterLike {
  readonly x: number;
  readonly z: number;
  readonly kind?: string;
  readonly intensity?: number;
  readonly sound?: string;
}

export interface AmbienceSceneSiteLike {
  readonly id?: string;
  readonly kitId?: string;
  readonly state?: string;
  readonly x: number;
  readonly z: number;
  readonly sound?: string;
}

export interface AmbienceDistrictLike {
  readonly id?: string;
  readonly kind?: string;
  readonly cx: number;
  readonly cz: number;
  readonly radius?: number;
}

export interface AmbienceMapLike {
  /** Generated maps store districts in tiles. Standalone ambience scenes use world coordinates. */
  readonly tileSize?: number;
  readonly seed?: number | string;
  readonly ambientEmitters?: readonly AmbienceEmitterLike[];
  readonly sceneSites?: readonly AmbienceSceneSiteLike[];
  readonly urbanDistricts?: readonly AmbienceDistrictLike[];
  readonly mapTheme?: { readonly ambience?: string | null } | null;
}

export interface AmbienceWeatherLike {
  readonly enabled?: boolean;
  readonly type?: string | null;
  readonly targetType?: string | null;
  readonly neonRain?: boolean;
  readonly precipIntensity?: number;
  readonly windSpeed?: number;
}

export interface AmbienceSimLike {
  readonly weather?: AmbienceWeatherLike | null;
  readonly map?: AmbienceMapLike | null;
}

export interface AmbienceCameraLike {
  readonly targetX: number;
  readonly targetZ: number;
  readonly height?: number;
  readonly yaw?: number;
  readonly getFrustumGroundQuad?: () => ReadonlyArray<readonly [number, number]>;
}

export interface AmbienceUpdateInput {
  readonly sim?: AmbienceSimLike | null;
  readonly map?: AmbienceMapLike | null;
  readonly camera?: AmbienceCameraLike | null;
  /**
   * Local fog: true once the world point is explored. Emitter and scene-site beds play only once
   * explored, the rule scene lights follow. Unexplored districts share a diffuse bed. Theme and weather are global.
   * Leave it out (or null) when fog is off.
   */
  readonly isExplored?: ((wx: number, wz: number) => boolean) | null;
}

export interface AmbienceCandidate {
  key: string;
  sourceType: 'emitter' | 'site' | 'district' | 'weather' | 'fallback';
  bedKind: AmbienceBedId;
  oneShotKind: AmbienceOneShotId | null;
  x: number | null;
  z: number | null;
  intensity: number;
  onScreen: boolean;
  spatial: SpatialParams;
  targetGain: number;
  priority: number;
}

export interface AmbienceSlotSnapshot {
  index: number;
  bedKind: AmbienceBedId | null;
  candidateKey: string | null;
  targetGain: number;
  currentGain: number;
  targetPan: number;
  airFreq: number;
  fadingOut: boolean;
  active: boolean;
}

export interface AmbienceOneShotEvent {
  elapsedSec: number;
  kind: AmbienceOneShotId;
  x: number | null;
  z: number | null;
  emitterKey: string;
  gain: number;
  pan: number;
}

/** Where the ambience bus goes and how it loads files, when it shares the main audio engine. */
export interface AmbienceOutputOptions {
  /**
   * Mastering input of the main engine (its compressor). The bus then goes through the shared
   * compressor, limiter and master gain, so master volume is not applied here a second time.
   */
  destination?: AudioNode | null;
  /** The main engine's load queue (priority: lower runs first). */
  enqueueLoad?: ((priority: number, task: () => Promise<void>) => void) | null;
}

export interface AmbienceEngineOptions {
  maxSlots?: number;
  volume?: number;
  masterVolume?: number;
  onOneShot?: ((ev: AmbienceOneShotEvent) => void) | null;
}

interface EmitterTimerState {
  nextFireAt: number;
  rngState: number;
  oneShotKind: AmbienceOneShotId;
}

interface AmbienceSlotState {
  index: number;
  gainNode: GainNode;
  airFilter: BiquadFilterNode | null;
  panner: StereoPannerNode | null;
  source: AudioBufferSourceNode | null;
  bedKind: AmbienceBedId | null;
  candidateKey: string | null;
  worldX: number | null;
  worldZ: number | null;
  targetGain: number;
  currentGain: number;
  targetPan: number;
  currentPan: number;
  targetAirFreq: number;
  fadingOut: boolean;
  fogFading: boolean;
  bufferRevision: number;
}

/**
 * Deterministic 32-bit FNV-1a hash helper (strictly outside simulation RNG).
 */
export function hashAmbienceSeed(seed: number | string | undefined, x: number, z: number, tag: string): number {
  let h = 2166136261 >>> 0;
  const str = `${seed ?? 0}|${Math.round(x * 10)}|${Math.round(z * 10)}|${tag}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/**
 * Stateless Mulberry32 step returning [nextState, unitFloat].
 */
export function nextAmbienceRand(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return [t >>> 0, ((r ^ (r >>> 14)) >>> 0) / 4294967296];
}

/**
 * Resolve any SceneKit `sound`, emitter `kind`, or district `kind` to one of the looping ambience
 * beds, or to null for a source that plays none (`SILENT_AMBIENCE_SOUNDS`; pipe, pump, steam,
 * industrial or foundry labels; and transformer, substation, solar, power, grid, radar or arc labels).
 */
export function resolveSoundBedKind(
  soundOrKind?: string | null,
  fallbackBed: AmbienceBedId = 'wind'
): AmbienceBedId | null {
  if (!soundOrKind || typeof soundOrKind !== 'string') return fallbackBed;
  const raw = soundOrKind.trim().toLowerCase();
  if (!raw) return fallbackBed;
  if (SILENT_AMBIENCE_SOUNDS.has(raw)) return null;

  if (KIT_SOUND_TO_BED[raw]) return KIT_SOUND_TO_BED[raw];
  if (raw.startsWith('amb_')) {
    const stripped = raw.slice(4);
    if (KIT_SOUND_TO_BED[stripped]) return KIT_SOUND_TO_BED[stripped];
  }
  if (EMITTER_KIND_TO_BED[raw]) return EMITTER_KIND_TO_BED[raw];
  if (THEME_AMBIENCE_TO_BED[raw]) return THEME_AMBIENCE_TO_BED[raw];

  // Keyword heuristics for Solarpunk sound labels (checked before cyberpunk fallbacks)
  if (raw.includes('solarpunk') || raw.startsWith('amb_sp_') || raw.startsWith('sp_')) {
    if (raw.includes('canal') || raw.includes('water') || raw.includes('weir') || raw.includes('aqueduct')) {
      return 'solarpunk_canal';
    }
    if (raw.includes('turbine') || raw.includes('wind') || raw.includes('solar')) {
      return 'solarpunk_turbine';
    }
    if (
      raw.includes('commons') ||
      raw.includes('market') ||
      raw.includes('conservatory') ||
      raw.includes('transit') ||
      raw.includes('plaza')
    ) {
      return 'solarpunk_commons';
    }
    return 'solarpunk_breeze';
  }

  // Keyword heuristics for districts or custom kit sound labels
  if (raw.includes('rain') || raw.includes('downpour') || raw.includes('storm')) return 'rain_metal';
  if (raw.includes('geo') || raw.includes('vent') || raw.includes('tunnel') || raw.includes('volcan')) {
    return 'geothermal';
  }
  if (
    raw.includes('harbor') ||
    raw.includes('port') ||
    raw.includes('dock') ||
    raw.includes('water') ||
    raw.includes('marsh')
  ) {
    return 'harbor';
  }
  if (
    raw.includes('pipe') ||
    raw.includes('pump') ||
    raw.includes('steam') ||
    raw.includes('industrial') ||
    raw.includes('foundry')
  ) {
    return null;
  }
  if (raw.includes('flare') || raw.includes('smolder') || raw.includes('fire') || raw.includes('burn')) return 'flare';
  if (
    raw.includes('neon') ||
    raw.includes('market') ||
    raw.includes('crowd') ||
    raw.includes('urban') ||
    raw.includes('commercial') ||
    raw.includes('civic')
  ) {
    return null;
  }
  if (
    raw.includes('highway') ||
    raw.includes('road') ||
    raw.includes('traffic') ||
    raw.includes('maglev') ||
    raw.includes('freight') ||
    raw.includes('crane')
  ) {
    return 'highway';
  }
  if (
    raw.includes('xformer') ||
    raw.includes('transform') ||
    raw.includes('substation') ||
    raw.includes('solar') ||
    raw.includes('power') ||
    raw.includes('grid') ||
    raw.includes('radar') ||
    raw.includes('arc')
  ) {
    return null;
  }
  if (raw.includes('wind') || raw.includes('gust') || raw.includes('dune') || raw.includes('canyon')) return 'wind';

  return fallbackBed;
}

export function resolveThemeAmbienceBed(themeAmbience?: string | null): AmbienceBedId {
  if (!themeAmbience || typeof themeAmbience !== 'string') return 'wind';
  const key = themeAmbience.trim().toLowerCase();
  return THEME_AMBIENCE_TO_BED[key] || resolveSoundBedKind(key, 'wind') || 'wind';
}

/** The one-shot a source plays now and then, or null when it plays none. */
export function resolveOneShotForBed(bed: AmbienceBedId, rawSound?: string | null): AmbienceOneShotId | null {
  if (rawSound) {
    const key = rawSound.trim().toLowerCase();
    if (RAW_SOUND_TO_ONESHOT[key]) return RAW_SOUND_TO_ONESHOT[key];
  }
  return BED_TO_ONESHOT[bed] ?? null;
}

/**
 * Determine whether world `(wx, wz)` falls inside the camera ground frustum (plus margin).
 */
export function isPointInCameraFrustum(
  wx: number,
  wz: number,
  camera: AmbienceCameraLike | null | undefined,
  margin = 8
): boolean {
  if (!camera) return false;
  if (typeof camera.getFrustumGroundQuad === 'function') {
    const quad = camera.getFrustumGroundQuad();
    if (Array.isArray(quad) && quad.length === 4) {
      let valid = true;
      for (let i = 0; i < 4; i++) {
        const pt = quad[i];
        if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          valid = false;
          break;
        }
      }
      if (valid) {
        // Check point-in-convex-quad with signed distance tolerance `margin` per edge.
        let posCross = 0;
        let negCross = 0;
        for (let i = 0; i < 4; i++) {
          const ax = quad[i][0];
          const az = quad[i][1];
          const bx = quad[(i + 1) % 4][0];
          const bz = quad[(i + 1) % 4][1];
          const ex = bx - ax;
          const ez = bz - az;
          const len = Math.hypot(ex, ez);
          if (len < 1e-4) continue;
          const cross = ex * (wz - az) - ez * (wx - ax);
          const signedDist = cross / len;
          if (signedDist >= -margin) posCross++;
          if (signedDist <= margin) negCross++;
        }
        return posCross === 4 || negCross === 4;
      }
    }
  }

  const h = Number.isFinite(camera.height) ? Number(camera.height) : 48;
  const cx = Number.isFinite(camera.targetX) ? camera.targetX : WORLD_SIZE * 0.5;
  const cz = Number.isFinite(camera.targetZ) ? camera.targetZ : WORLD_SIZE * 0.5;
  const radius = Math.max(22, h * 0.85) + margin;
  return Math.hypot(wx - cx, wz - cz) <= radius;
}

export function extractCameraListener(camera: AmbienceCameraLike | null | undefined): SpatialListener {
  return {
    x: Number.isFinite(camera?.targetX) ? Number(camera!.targetX) : WORLD_SIZE * 0.5,
    z: Number.isFinite(camera?.targetZ) ? Number(camera!.targetZ) : WORLD_SIZE * 0.5,
    height: Number.isFinite(camera?.height) ? Number(camera!.height) : 48,
    yaw: Number.isFinite(camera?.yaw) ? Number(camera!.yaw) : 0,
  };
}

/**
 * Soft fog-edge exposure for positional ambience sources: unexplored centers stay silent,
 * while newly-explored boundary points ease in with attenuated gain and muffled low-pass
 * until their immediate neighborhood is also explored.
 */
function computeFogEdgeExposure(
  isExplored: ((wx: number, wz: number) => boolean) | null,
  wx: number,
  wz: number
): { visible: boolean; gainScale: number; maxAirFreq: number } {
  if (!isExplored) {
    return { visible: true, gainScale: 1, maxAirFreq: 14500 };
  }
  if (!isExplored(wx, wz)) {
    return { visible: false, gainScale: 0, maxAirFreq: 900 };
  }
  const probeDist = 4.0;
  let neighbors = 0;
  if (isExplored(wx + probeDist, wz)) neighbors++;
  if (isExplored(wx - probeDist, wz)) neighbors++;
  if (isExplored(wx, wz + probeDist)) neighbors++;
  if (isExplored(wx, wz - probeDist)) neighbors++;
  if (neighbors >= 4) {
    return { visible: true, gainScale: 1, maxAirFreq: 14500 };
  }
  const edgeT = neighbors / 4;
  return {
    visible: true,
    gainScale: 0.55 + 0.45 * edgeT,
    maxAirFreq: Math.round(2800 + (14500 - 2800) * edgeT),
  };
}

/**
 * Pure read-only candidate collector & slot priority ranker.
 * Guarantees at most `maxSlots` (clamped 4..6) entries, prioritizing nearest
 * on-screen emitters and zones, plus weather and open-land fallback beds.
 */
export function selectAmbienceSlotAssignments(
  input: AmbienceUpdateInput,
  maxSlots: number = DEFAULT_AMBIENCE_SLOTS
): AmbienceCandidate[] {
  const cap = clamp(Math.round(maxSlots), MIN_AMBIENCE_SLOTS, MAX_AMBIENCE_SLOTS);
  const map = input.map ?? input.sim?.map ?? null;
  const sim = input.sim ?? null;
  const camera = input.camera ?? null;
  if (!map && !sim) return [];

  const listener = extractCameraListener(camera);
  const isExplored = input.isExplored ?? null;
  const positional: AmbienceCandidate[] = [];
  const nearDuplicate = (x: number, z: number, bedKind: AmbienceBedId, minRadius: number): boolean => {
    for (let i = 0; i < positional.length; i++) {
      const p = positional[i];
      if (p.bedKind === bedKind && p.x !== null && p.z !== null) {
        if (Math.hypot(p.x - x, p.z - z) <= minRadius) return true;
      }
    }
    return false;
  };

  // 1. Read map.ambientEmitters (read-only)
  const emitters = Array.isArray(map?.ambientEmitters) ? map!.ambientEmitters : [];
  const computeFoggedSpatial = (x: number, z: number, maxDist: number, maxAirFreq: number): SpatialParams | null => {
    const rawSpatial = computeSpatialParams(listener, x, z, {
      maxDist,
      minGain: 0,
      panScale: 0.76,
      heightInfluence: 1.0,
    });
    if (!rawSpatial.audible) return null;
    return {
      ...rawSpatial,
      airFreq: Math.min(rawSpatial.airFreq, maxAirFreq),
    };
  };

  for (let i = 0; i < emitters.length; i++) {
    const em = emitters[i];
    if (!em || !Number.isFinite(em.x) || !Number.isFinite(em.z)) continue;
    if (Math.abs(em.x - listener.x) > 78 || Math.abs(em.z - listener.z) > 78) continue;
    const fog = computeFogEdgeExposure(isExplored, em.x, em.z);
    if (!fog.visible) continue;
    const rawSound = typeof em.sound === 'string' && em.sound ? em.sound : em.kind;
    const bedKind = resolveSoundBedKind(rawSound, 'flare');
    if (!bedKind) continue;
    if (nearDuplicate(em.x, em.z, bedKind, 6)) continue;

    const spatial = computeFoggedSpatial(em.x, em.z, 78, fog.maxAirFreq);
    if (!spatial) continue;

    const intensity = clamp(Number.isFinite(em.intensity) ? Number(em.intensity) : 0.85, 0.15, 1.5);
    const onScreen = isPointInCameraFrustum(em.x, em.z, camera, 8);
    const targetGain = clamp(spatial.gain * intensity * BED_BASE_GAIN[bedKind] * fog.gainScale, 0, 1.0);
    if (targetGain <= 0.015) continue;

    positional.push({
      key: `emitter:${bedKind}:${Math.round(em.x * 10)}:${Math.round(em.z * 10)}`,
      sourceType: 'emitter',
      bedKind,
      oneShotKind: resolveOneShotForBed(bedKind, em.sound),
      x: em.x,
      z: em.z,
      intensity,
      onScreen,
      spatial,
      targetGain,
      priority: (onScreen ? 0 : 100000) + spatial.dist - intensity * 1.5,
    });
  }

  // 2. Read map.sceneSites (adds scene audio for sites without duplicate nearby emitters)
  const sites = Array.isArray(map?.sceneSites) ? map!.sceneSites : [];
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    if (!site || !Number.isFinite(site.x) || !Number.isFinite(site.z)) continue;
    if (site.state === 'abandoned') continue;
    const rawSound = typeof site.sound === 'string' && site.sound ? site.sound : null;
    if (!rawSound) continue;

    if (Math.abs(site.x - listener.x) > 82 || Math.abs(site.z - listener.z) > 82) continue;
    const fog = computeFogEdgeExposure(isExplored, site.x, site.z);
    if (!fog.visible) continue;
    const bedKind = resolveSoundBedKind(rawSound, 'wind');
    if (!bedKind) continue;
    if (nearDuplicate(site.x, site.z, bedKind, 9)) continue;

    const spatial = computeFoggedSpatial(site.x, site.z, 82, fog.maxAirFreq);
    if (!spatial) continue;

    const onScreen = isPointInCameraFrustum(site.x, site.z, camera, 10);
    const targetGain = clamp(spatial.gain * 0.9 * BED_BASE_GAIN[bedKind] * fog.gainScale, 0, 1.0);
    if (targetGain <= 0.015) continue;

    positional.push({
      key: `site:${site.id || i}:${bedKind}`,
      sourceType: 'site',
      bedKind,
      oneShotKind: resolveOneShotForBed(bedKind, rawSound),
      x: site.x,
      z: site.z,
      intensity: 0.9,
      onScreen,
      spatial,
      targetGain,
      priority: (onScreen ? 0 : 100000) + spatial.dist,
    });
  }

  // 3. Read map.urbanDistricts (broad zone beds)
  const themeFallbackBed = resolveThemeAmbienceBed(map?.mapTheme?.ambience);
  const isSolarpunkTheme = themeFallbackBed === 'solarpunk_breeze';
  const districts = Array.isArray(map?.urbanDistricts) ? map!.urbanDistricts : [];
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    if (!d || !Number.isFinite(d.cx) || !Number.isFinite(d.cz)) continue;
    const rawDistrictBed = isSolarpunkTheme
      ? resolveSoundBedKind(d.kind || 'solarpunk_commons', 'solarpunk_commons')
      : d.kind
        ? resolveSoundBedKind(d.kind, 'wind')
        : null;
    const bedKind =
      isSolarpunkTheme && rawDistrictBed && !rawDistrictBed.startsWith('solarpunk_')
        ? 'solarpunk_commons'
        : rawDistrictBed;
    if (!bedKind) continue;
    const scale = map?.tileSize ?? 1;
    const center = map?.tileSize ? scale * 0.5 : 0;
    const cx = d.cx * scale + center;
    const cz = d.cz * scale + center;
    const fog = computeFogEdgeExposure(isExplored, cx, cz);
    if (!fog.visible) {
      // Preserve the public district atmosphere without encoding location, count or activity under fog.
      const key = `district:diffuse:${bedKind}`;
      if (!positional.some((p) => p.key === key))
        positional.push({
          key,
          sourceType: 'district',
          bedKind,
          oneShotKind: null,
          x: null,
          z: null,
          intensity: 0.15,
          onScreen: false,
          spatial: { gain: 0.15, pan: 0, airFreq: 1400, dist: 0, audible: true },
          targetGain: 0.075 * BED_BASE_GAIN[bedKind],
          priority: 200000,
        });
      continue;
    }
    const radius = Math.max(0, Number.isFinite(d.radius) ? Number(d.radius) : 18) * scale;
    const dx = cx - listener.x,
      dz = cz - listener.z;
    const outside = Math.min(1, radius / Math.max(0.001, Math.hypot(dx, dz)));
    // The closest point is under the listener inside a district. Its stereo bed then fills both ears.
    const x = cx - outside * dx,
      z = cz - outside * dz;
    const maxDist = Math.max(82, radius + 42);
    const spatial = computeSpatialParams(listener, x, z, {
      maxDist,
      minGain: 0.04,
      panScale: 0.55,
      heightInfluence: 0.75,
    });
    if (!spatial.audible || spatial.dist > maxDist) continue;

    const onScreen = isPointInCameraFrustum(cx, cz, camera, radius);
    spatial.airFreq = Math.min(fog.maxAirFreq, spatial.airFreq);
    const targetGain = clamp(spatial.gain * fog.gainScale * 0.52 * BED_BASE_GAIN[bedKind], 0, 0.75);
    if (targetGain <= 0.015) continue;

    positional.push({
      key: `district:${d.id || i}:${bedKind}`,
      sourceType: 'district',
      bedKind,
      oneShotKind: resolveOneShotForBed(bedKind, d.kind),
      x: cx,
      z: cz,
      intensity: 0.65,
      onScreen,
      spatial,
      targetGain,
      priority: (onScreen ? 0 : 100000) + spatial.dist + 12,
    });
  }

  positional.sort((a, b) => a.priority - b.priority);

  // 4. Weather bed (rain / downpour / neonRain)
  const globals: AmbienceCandidate[] = [];
  const w = sim?.weather;
  const wType = String(w?.targetType || w?.type || '').toLowerCase();
  const isRaining =
    Boolean(w && w.enabled !== false) &&
    (wType === 'rain' || wType === 'downpour' || Boolean(w?.neonRain) || Number(w?.precipIntensity || 0) > 0.15);
  if (isRaining) {
    const precip = clamp(
      Number.isFinite(w?.precipIntensity) ? Number(w!.precipIntensity) : wType === 'downpour' ? 1.0 : 0.65,
      0.25,
      1.0
    );
    globals.push({
      key: 'weather:rain_metal',
      sourceType: 'weather',
      bedKind: 'rain_metal',
      oneShotKind: null,
      x: null,
      z: null,
      intensity: precip,
      onScreen: true,
      spatial: { gain: 1, pan: 0, airFreq: WEATHER_RAIN_AIR_FREQ, audible: true, dist: 0 },
      targetGain: clamp(precip * 0.55 * BED_BASE_GAIN.rain_metal, 0.04, 0.3),
      priority: 900000,
    });
  }

  // 5. Default open-land fallback bed (`wind` or `mapTheme.ambience`)
  const fallbackBed = resolveThemeAmbienceBed(map?.mapTheme?.ambience);
  const windBoost =
    w && w.enabled !== false && (wType === 'windstorm' || wType === 'blizzard' || Number(w.windSpeed || 0) >= 6.5)
      ? 1.4
      : 1.0;

  // A rain theme already plays the rain bed as its open-land bed. When it rains there, the weather
  // bed takes the louder of the two levels and the fallback is dropped, so rain never plays twice.
  const sameBedWeather = globals.find((g) => g.bedKind === fallbackBed) ?? null;

  // Reserve 1 slot for the open-land fallback bed appended below, plus any active weather bed.
  const positionalBudget = Math.max(0, cap - (sameBedWeather ? 0 : 1) - globals.length);
  const pickedPositional = positional.slice(0, positionalBudget);
  const positionalLoad = pickedPositional.reduce((acc, c) => acc + c.targetGain, 0);
  const fallbackDuck = clamp(1.0 - positionalLoad * 0.3, 0.45, 1.0);
  const fallbackGain = clamp(0.36 * windBoost * fallbackDuck * (BED_BASE_GAIN[fallbackBed] / 0.42), 0.14, 0.65);

  if (sameBedWeather) {
    sameBedWeather.targetGain = Math.max(sameBedWeather.targetGain, fallbackGain);
  } else {
    globals.push({
      key: `fallback:${fallbackBed}`,
      sourceType: 'fallback',
      bedKind: fallbackBed,
      oneShotKind: resolveOneShotForBed(fallbackBed),
      x: null,
      z: null,
      intensity: 0.5,
      onScreen: true,
      spatial: {
        gain: 1,
        pan: 0,
        airFreq: fallbackBed === 'rain_metal' ? WEATHER_RAIN_AIR_FREQ : 14500,
        audible: true,
        dist: 0,
      },
      targetGain: fallbackGain,
      priority: 1000000,
    });
  }

  return [...pickedPositional, ...globals].slice(0, cap);
}

function setParamSmooth(param: AudioParam | undefined, target: number, now: number, tau: number): void {
  if (!param) return;
  param.cancelScheduledValues?.(now);
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(target, now, tau);
  } else if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(target, now + Math.max(0.02, tau * 2));
  } else {
    param.value = target;
  }
}

export class AmbienceAudioEngine {
  readonly maxSlots: number;
  ctx: AudioContext | null;
  masterGain: GainNode | null;
  ambienceGain: GainNode | null;
  muted: boolean;
  pauseMuted: boolean;
  volume: number;
  masterVolume: number;

  private _ownsContext: boolean;
  private _slots: AmbienceSlotState[];
  private _bedBuffers: Map<AmbienceBedId, AudioBuffer>;
  private _bedBufferRevisions: Map<AmbienceBedId, number>;
  private _oneShotBuffers: Map<AmbienceOneShotId, AudioBuffer>;
  private _loadedSampleBeds: Set<AmbienceBedId>;
  private _loadedSampleOneShots: Set<AmbienceOneShotId>;
  private _loadingUrls: Set<string>;
  private _failedUrls: Set<string>;
  private _emitterTimers: Map<string, EmitterTimerState>;
  private _elapsedSec: number;
  private _lastOneShotAtSec: number;
  private _activeOneShots: number;
  private _oneShotExpiries: Array<{ token: object; expiresAt: number }>;
  private _oneShotHistory: AmbienceOneShotEvent[];
  private _onOneShot: ((ev: AmbienceOneShotEvent) => void) | null;
  private _bedLoopStartSec: Map<AmbienceBedId, number>;
  private _sharedMaster: boolean;
  private _enqueueLoad: ((priority: number, task: () => Promise<void>) => void) | null;
  private _preparedMap: AmbienceMapLike | null;
  /** Compressed, by URL: a bed that was let go comes back without asking the server again. */
  private readonly _files = new Map<string, ArrayBuffer>();
  private _selectAccumSec: number;
  private _lastTargets: AmbienceCandidate[];
  private _lastSceneKey: unknown;
  private _lastSelectX: number;
  private _lastSelectZ: number;
  private _lastSelectH: number;
  private _revealedFogKeys: Set<string>;

  constructor(options: AmbienceEngineOptions = {}) {
    this.maxSlots = clamp(
      Math.round(options.maxSlots ?? DEFAULT_AMBIENCE_SLOTS),
      MIN_AMBIENCE_SLOTS,
      MAX_AMBIENCE_SLOTS
    );
    this.ctx = null;
    this.masterGain = null;
    this.ambienceGain = null;
    this.muted = false;
    this.pauseMuted = false;
    this.volume = clamp(Number(options.volume ?? 0.72), 0, 1);
    this.masterVolume = clamp(Number(options.masterVolume ?? 0.85), 0, 1);

    this._ownsContext = false;
    this._slots = [];
    this._bedBuffers = new Map();
    this._bedBufferRevisions = new Map();
    this._oneShotBuffers = new Map();
    this._loadedSampleBeds = new Set();
    this._loadedSampleOneShots = new Set();
    this._loadingUrls = new Set();
    this._failedUrls = new Set();
    this._emitterTimers = new Map();
    this._elapsedSec = 0;
    this._lastOneShotAtSec = -10;
    this._activeOneShots = 0;
    this._oneShotExpiries = [];
    this._oneShotHistory = [];
    this._onOneShot = typeof options.onOneShot === 'function' ? options.onOneShot : null;
    this._bedLoopStartSec = new Map();
    this._sharedMaster = false;
    this._enqueueLoad = null;
    this._preparedMap = null;
    this._selectAccumSec = 0;
    this._lastTargets = [];
    this._lastSceneKey = null;
    this._lastSelectX = Number.NaN;
    this._lastSelectZ = Number.NaN;
    this._lastSelectH = Number.NaN;
    this._revealedFogKeys = new Set();
  }

  unlock(externalCtx: AudioContext | null = null, output: AmbienceOutputOptions = {}): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
        this.ctx.resume?.().catch(() => {});
      }
      return true;
    }

    let ctx = externalCtx;
    if (!ctx) {
      const AudioCtx = getWindowAudioContextCtor();
      if (!AudioCtx) return false;
      try {
        ctx = new AudioCtx({ latencyHint: 'interactive' });
        this._ownsContext = true;
      } catch {
        return false;
      }
    }

    this.ctx = ctx;
    const destination = externalCtx && output.destination ? output.destination : null;
    this._sharedMaster = destination !== null;
    this._enqueueLoad = typeof output.enqueueLoad === 'function' ? output.enqueueLoad : null;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this._computeMasterGain();

    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = this._computeBusGain();

    this.ambienceGain.connect(this.masterGain);
    this.masterGain.connect(destination ?? ctx.destination);

    // Files load per map, on first use (see update), not all at once here.
    this._initSlots();

    if (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted') {
      ctx.resume?.().catch(() => {});
    }
    return true;
  }

  /** Master volume, unless the shared engine's master gain already applies it downstream. */
  private _computeMasterGain(): number {
    if (this.muted) return 0;
    return this._sharedMaster ? 1 : this.masterVolume;
  }

  private _computeBusGain(): number {
    if (this.muted) return 0;
    const pauseFactor = this.pauseMuted ? 0.18 : 1.0;
    return clamp(this.volume * pauseFactor, 0, 1);
  }

  private _initSlots(): void {
    if (!this.ctx || !this.ambienceGain) return;
    this._slots = [];
    for (let i = 0; i < this.maxSlots; i++) {
      const gainNode = this.ctx.createGain();
      gainNode.gain.value = 0;

      const airFilter = typeof this.ctx.createBiquadFilter === 'function' ? this.ctx.createBiquadFilter() : null;
      if (airFilter) {
        airFilter.type = 'lowpass';
        airFilter.frequency.value = 14500;
        airFilter.Q.value = 0.65;
      }

      const panner = typeof this.ctx.createStereoPanner === 'function' ? this.ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = 0;
      }

      let tail: AudioNode = gainNode;
      if (airFilter) {
        tail.connect(airFilter);
        tail = airFilter;
      }
      if (panner) {
        tail.connect(panner);
        tail = panner;
      }
      tail.connect(this.ambienceGain);

      this._slots.push({
        index: i,
        gainNode,
        airFilter,
        panner,
        source: null,
        bedKind: null,
        candidateKey: null,
        worldX: null,
        worldZ: null,
        targetGain: 0,
        currentGain: 0,
        targetPan: 0,
        currentPan: 0,
        targetAirFreq: 14500,
        fadingOut: false,
        fogFading: false,
        bufferRevision: 0,
      });
    }
  }

  private _isAudible(): boolean {
    return !this.muted && this.volume > AUDIBLE_LEVEL && this.masterVolume > AUDIBLE_LEVEL;
  }

  /**
   * Fetch and decode one file, through the shared load queue when there is one. The queue tries again
   * after a lost connection; without it, or when the file is missing or broken, the synth bed stays.
   */
  private _loadSample(url: string, priority: number, onDecoded: (decoded: AudioBuffer) => void): void {
    if (!url || !this.ctx || !this._isAudible() || this._loadingUrls.has(url) || this._failedUrls.has(url)) return;
    if (typeof fetch !== 'function' || typeof this.ctx.decodeAudioData !== 'function') return;
    this._loadingUrls.add(url);
    const task = async (): Promise<void> => {
      try {
        const file = this._files.get(url) ?? (await fetchAudioFile(resolveAssetUrl(url)));
        if (file) this._files.set(url, file);
        // Decoding takes the bytes away from their owner, so it gets a copy.
        const buf = file?.slice(0);
        const decoded = buf && this.ctx ? await this.ctx.decodeAudioData(buf) : null;
        if (decoded) onDecoded(decoded);
        else this._failedUrls.add(url);
      } catch (err) {
        if (this._enqueueLoad && err instanceof AudioConnectionError) throw err;
        this._failedUrls.add(url);
      }
      this._loadingUrls.delete(url);
    };
    if (this._enqueueLoad) this._enqueueLoad(priority, task);
    else void task();
  }

  private _loadBedSample(bed: AmbienceBedId): void {
    if (this._loadedSampleBeds.has(bed)) return;
    this._loadSample(SOUND_BED_URLS[bed], 3, (decoded) => {
      const channels: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c));
      const loopStart = prepareLoopedBedChannels(channels, decoded.sampleRate, bedLevelTrim(bed));
      this._bedLoopStartSec.set(bed, loopStart / Math.max(1, decoded.sampleRate));
      this._bedBuffers.set(bed, decoded);
      this._bedBufferRevisions.set(bed, (this._bedBufferRevisions.get(bed) ?? 0) + 1);
      this._loadedSampleBeds.add(bed);
    });
  }

  private _loadOneShotSample(kind: AmbienceOneShotId): void {
    if (this._loadedSampleOneShots.has(kind)) return;
    this._loadSample(AMBIENCE_ONESHOT_URLS[kind], 4, (decoded) => {
      this._oneShotBuffers.set(kind, decoded);
      this._loadedSampleOneShots.add(kind);
    });
  }

  /** Queue the beds this map can play, once per map, and let go of the ones it cannot (8 MB each). */
  private _prepareMap(map: AmbienceMapLike | null): void {
    if (!map || map === this._preparedMap || !this._isAudible()) return;
    this._preparedMap = map;
    const beds = new Set(collectMapAmbienceBeds(map));
    for (const bed of this._loadedSampleBeds) {
      if (beds.has(bed)) continue;
      this._loadedSampleBeds.delete(bed);
      this._bedBuffers.delete(bed);
    }
    for (const bed of beds) this._loadBedSample(bed);
  }

  private _getOrCreateBedBuffer(bed: AmbienceBedId): AudioBuffer | null {
    const cached = this._bedBuffers.get(bed);
    if (cached) return cached;
    if (!this.ctx || typeof this.ctx.createBuffer !== 'function') return null;

    const rate = Math.max(8000, this.ctx.sampleRate || 48000);
    const seconds = 2.4;
    const len = Math.max(256, Math.floor(rate * seconds));
    const buf = this.ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);

    let rng = hashAmbienceSeed(1337, AMBIENCE_BED_IDS.indexOf(bed), 0, bed);
    let lp = 0;
    let brown = 0;
    const twoPi = Math.PI * 2;
    for (let i = 0; i < len; i++) {
      let rand: number;
      [rng, rand] = nextAmbienceRand(rng);
      const white = rand * 2 - 1;
      const t = i / rate;
      const phase = (i / len) * twoPi;
      let sample = 0;

      switch (bed) {
        case 'wind': {
          lp = lp * 0.94 + white * 0.06;
          sample = lp * (0.65 + 0.35 * Math.sin(phase));
          break;
        }
        case 'highway': {
          brown = clamp(brown * 0.95 + white * 0.05, -1, 1);
          sample = brown * 0.8 + Math.sin(twoPi * 68 * t) * 0.08;
          break;
        }
        case 'flare': {
          brown = clamp(brown * 0.92 + white * 0.08, -1, 1);
          const crackle = rand > 0.992 ? white * 0.35 : 0;
          sample = brown * 0.85 + crackle;
          break;
        }
        case 'harbor': {
          lp = lp * 0.9 + white * 0.1;
          sample = lp * (0.55 + 0.45 * Math.sin(phase * 2)) + Math.sin(twoPi * 52 * t) * 0.06;
          break;
        }
        case 'rain_metal': {
          lp = lp * 0.55 + white * 0.45;
          sample = lp * 0.38;
          break;
        }
        case 'geothermal': {
          brown = clamp(brown * 0.97 + white * 0.045, -1, 1);
          lp = lp * 0.8 + white * 0.2;
          sample = brown * 0.95 + lp * 0.22;
          break;
        }
        case 'solarpunk_breeze': {
          lp = lp * 0.95 + white * 0.05;
          sample = lp * (0.55 + 0.35 * Math.sin(phase));
          break;
        }
        case 'solarpunk_canal': {
          lp = lp * 0.86 + white * 0.14;
          sample = lp * (0.5 + 0.3 * Math.sin(phase * 3));
          break;
        }
        case 'solarpunk_commons': {
          lp = lp * 0.9 + white * 0.1;
          sample = lp * 0.4 + Math.sin(twoPi * 293.66 * t) * 0.03;
          break;
        }
        case 'solarpunk_turbine': {
          brown = clamp(brown * 0.94 + white * 0.06, -1, 1);
          sample = brown * (0.45 + 0.35 * Math.sin(phase * 2)) + Math.sin(twoPi * 146.83 * t) * 0.05;
          break;
        }
      }
      data[i] = clamp(sample * 0.5, -0.95, 0.95);
    }

    // Smooth loop seam over first/last 24ms
    const fadeSamples = Math.min(Math.floor(rate * 0.024), Math.floor(len * 0.1));
    for (let i = 0; i < fadeSamples; i++) {
      const k = i / fadeSamples;
      const tailIdx = len - fadeSamples + i;
      const blended = data[i] * k + data[tailIdx] * (1 - k);
      data[i] = blended;
      data[tailIdx] = blended;
    }

    this._bedBuffers.set(bed, buf);
    this._bedBufferRevisions.set(bed, 1);
    return buf;
  }

  private _getOrCreateOneShotBuffer(kind: AmbienceOneShotId): AudioBuffer | null {
    const cached = this._oneShotBuffers.get(kind);
    if (cached) return cached;
    if (!this.ctx || typeof this.ctx.createBuffer !== 'function') return null;

    const rate = Math.max(8000, this.ctx.sampleRate || 48000);
    const dur = kind === 'ship_horn' ? 0.9 : 0.45;
    const len = Math.max(128, Math.floor(rate * dur));
    const buf = this.ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);

    let rng = hashAmbienceSeed(4242, AMBIENCE_ONESHOT_IDS.indexOf(kind), 1, kind);
    for (let i = 0; i < len; i++) {
      let rand: number;
      [rng, rand] = nextAmbienceRand(rng);
      const t = i / rate;
      const norm = i / len;
      const env = Math.sin(Math.PI * Math.min(1, norm * 6)) * Math.pow(1 - norm, 1.4);
      let s = 0;
      if (kind === 'chime') {
        s = Math.sin(Math.PI * 2 * 660 * t) * 0.35 + Math.sin(Math.PI * 2 * 990 * t) * 0.2;
      } else if (kind === 'sp_chime') {
        s = Math.sin(Math.PI * 2 * 587.33 * t) * 0.32 + Math.sin(Math.PI * 2 * 880 * t) * 0.22;
      } else if (kind === 'sp_bird') {
        const chirpFreq = 2100 + Math.sin(Math.PI * 2 * 6 * t) * 350;
        s = Math.sin(Math.PI * 2 * chirpFreq * t) * 0.28;
      } else if (kind === 'ship_horn') {
        s = Math.sin(Math.PI * 2 * 110 * t) * 0.35 + Math.sin(Math.PI * 2 * 165 * t) * 0.2;
      } else {
        s = (rand * 2 - 1) * Math.exp(-t * 28) * 0.65;
      }
      data[i] = clamp(s * env, -0.95, 0.95);
    }

    this._oneShotBuffers.set(kind, buf);
    return buf;
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    this._syncMasterGains();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setPauseMuted(paused: boolean): void {
    this.pauseMuted = Boolean(paused);
    this._syncMasterGains();
  }

  isPauseMuted(): boolean {
    return this.pauseMuted;
  }

  setVolume(vol: number): void {
    this.volume = clamp(Number(vol) || 0, 0, 1);
    this._syncMasterGains();
  }

  getVolume(): number {
    return this.volume;
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = clamp(Number(vol) || 0, 0, 1);
    this._syncMasterGains();
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  private _syncMasterGains(): void {
    if (!this.ctx) return;
    const now = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
    if (this.masterGain) {
      setParamSmooth(this.masterGain.gain, this._computeMasterGain(), now, 0.04);
    }
    if (this.ambienceGain) {
      setParamSmooth(this.ambienceGain.gain, this._computeBusGain(), now, 0.06);
    }
  }

  private _stopSlotSource(slot: AmbienceSlotState): void {
    if (slot.source) {
      try {
        slot.source.stop();
      } catch {}
      try {
        slot.source.disconnect();
      } catch {}
      slot.source = null;
    }
    slot.bedKind = null;
    slot.candidateKey = null;
    slot.worldX = null;
    slot.worldZ = null;
    slot.fadingOut = false;
    slot.fogFading = false;
    slot.bufferRevision = 0;
  }

  private _startSlotSource(slot: AmbienceSlotState, bed: AmbienceBedId, candidateKey: string, now: number): void {
    this._stopSlotSource(slot);
    if (!this.ctx || typeof this.ctx.createBufferSource !== 'function') {
      slot.bedKind = bed;
      slot.candidateKey = candidateKey;
      return;
    }
    const buffer = this._getOrCreateBedBuffer(bed);
    if (!buffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const loopStart = this._loadedSampleBeds.has(bed) ? (this._bedLoopStartSec.get(bed) ?? 0) : 0;
    if (loopStart > 0) {
      // The decoded file's end carries a crossfade into this point (prepareLoopedBedChannels).
      src.loopStart = loopStart;
      src.loopEnd = buffer.duration;
    }
    src.connect(slot.gainNode);

    // Ensure gain starts from 0 (or current residual low level) before ramping up
    slot.gainNode.gain.cancelScheduledValues?.(now);
    slot.gainNode.gain.setValueAtTime?.(slot.currentGain, now);
    src.start(now);

    slot.source = src;
    slot.bedKind = bed;
    slot.candidateKey = candidateKey;
    slot.fadingOut = false;
    slot.bufferRevision = this._bedBufferRevisions.get(bed) ?? 1;
  }

  update(dt: number, input: AmbienceUpdateInput = {}): void {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.25);
    this._elapsedSec += safeDt;

    if (!this.ctx) return;
    const now = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
    this._syncMasterGains();

    const hasActiveScene = Boolean(input.map || input.sim);
    const sceneMap = input.map ?? input.sim?.map ?? null;
    this._prepareMap(sceneMap);
    // Re-rank emitters about ten times a second, or at once after a camera jump; gains, pans and
    // filters still glide every frame.
    const sceneKey = hasActiveScene ? (sceneMap ?? input.sim) : null;
    const cam = input.camera;
    const camX = cam?.targetX ?? 0;
    const camZ = cam?.targetZ ?? 0;
    const camH = cam?.height ?? 0;
    const cameraJumped =
      !(Math.abs(camX - this._lastSelectX) <= AMBIENCE_RESELECT_JUMP) ||
      !(Math.abs(camZ - this._lastSelectZ) <= AMBIENCE_RESELECT_JUMP) ||
      !(Math.abs(camH - this._lastSelectH) <= AMBIENCE_RESELECT_JUMP);
    if (sceneKey !== this._lastSceneKey) {
      this._revealedFogKeys.clear();
    }
    this._selectAccumSec += safeDt;
    if (sceneKey !== this._lastSceneKey || cameraJumped || this._selectAccumSec >= AMBIENCE_SELECT_INTERVAL_SEC) {
      // Keep the remainder so the cadence holds at 10 Hz whatever the frame rate.
      this._selectAccumSec =
        this._selectAccumSec >= AMBIENCE_SELECT_INTERVAL_SEC && this._selectAccumSec < 2 * AMBIENCE_SELECT_INTERVAL_SEC
          ? this._selectAccumSec - AMBIENCE_SELECT_INTERVAL_SEC
          : 0;
      this._lastSceneKey = sceneKey;
      this._lastSelectX = camX;
      this._lastSelectZ = camZ;
      this._lastSelectH = camH;
      this._lastTargets = hasActiveScene ? selectAmbienceSlotAssignments(input, this.maxSlots) : [];
      for (let i = 0; i < this._lastTargets.length; i++) this._loadBedSample(this._lastTargets[i].bedKind);
    }
    const targets = this._lastTargets;

    // 1. Match active candidates to existing slots by candidateKey first, then same bedKind
    // Both lists are capped at MAX_AMBIENCE_SLOTS (six).
    let matchedSlots = 0;
    let unmatchedCandidates = 0;

    for (let ci = 0; ci < targets.length; ci++) {
      const cand = targets[ci];
      let slot: AmbienceSlotState | undefined;
      for (const s of this._slots) {
        if (matchedSlots & (1 << s.index)) continue;
        if (s.candidateKey === cand.key) {
          slot = s;
          break;
        }
        if (!slot && !s.fadingOut && s.bedKind === cand.bedKind) slot = s;
      }
      if (slot) {
        const latestRev = this._bedBufferRevisions.get(cand.bedKind) ?? 1;
        if (slot.source !== null && slot.bufferRevision > 0 && slot.bufferRevision < latestRev) {
          // Newly decoded MP3 sample arrived: fade out procedural fallback cleanly to swap next frame
          slot.fadingOut = true;
          slot.targetGain = 0;
        } else {
          matchedSlots |= 1 << slot.index;
          slot.candidateKey = cand.key;
          slot.worldX = cand.x;
          slot.worldZ = cand.z;
          slot.targetGain = cand.targetGain;
          slot.targetPan = cand.spatial.pan;
          slot.targetAirFreq = cand.spatial.airFreq;
          slot.fadingOut = false;
          slot.fogFading = false;
        }
      } else {
        unmatchedCandidates |= 1 << ci;
      }
    }

    // 2. Any slot not matched this frame ramps down smoothly (with low-pass rolloff when re-shrouded by fog)
    const isExplored = input.isExplored ?? null;
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      if (!(matchedSlots & (1 << slot.index))) {
        slot.targetGain = 0;
        if (slot.bedKind !== null) {
          slot.fadingOut = true;
          if (isExplored && slot.worldX !== null && slot.worldZ !== null && !isExplored(slot.worldX, slot.worldZ)) {
            slot.fogFading = true;
            slot.targetAirFreq = 900;
            if (slot.candidateKey) this._revealedFogKeys.delete(slot.candidateKey);
          }
        }
      }
    }

    // 3. Reclaim completely faded-out slots cleanly before assigning unmatched candidates
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      if (slot.fadingOut && slot.currentGain <= 0.015) {
        this._stopSlotSource(slot);
        slot.currentGain = 0;
        slot.gainNode.gain.setValueAtTime?.(0, now);
      }
    }

    // 4. Assign unmatched candidates to truly idle slots (gain ~ 0)
    for (let ci = 0; ci < targets.length; ci++) {
      if (!(unmatchedCandidates & (1 << ci))) continue;
      const cand = targets[ci];
      const freeSlot = this._slots.find((s) => !(matchedSlots & (1 << s.index)) && s.bedKind === null);
      if (!freeSlot) break;
      matchedSlots |= 1 << freeSlot.index;
      this._startSlotSource(freeSlot, cand.bedKind, cand.key, now);
      freeSlot.worldX = cand.x;
      freeSlot.worldZ = cand.z;
      freeSlot.targetGain = cand.targetGain;
      freeSlot.targetPan = cand.spatial.pan;
      freeSlot.targetAirFreq = cand.spatial.airFreq;
      freeSlot.fogFading = false;
      if (
        isExplored &&
        (cand.sourceType === 'emitter' || cand.sourceType === 'site') &&
        !this._revealedFogKeys.has(cand.key)
      ) {
        this._revealedFogKeys.add(cand.key);
        if (freeSlot.airFilter) {
          freeSlot.airFilter.frequency.cancelScheduledValues?.(now);
          freeSlot.airFilter.frequency.setValueAtTime?.(Math.min(cand.spatial.airFreq, 1600), now);
        }
      }
    }

    // 5. Apply smooth exponential ramping to all slots
    const fadeInTau = 0.22;
    const fadeOutTau = 0.16;
    const fogFadeOutTau = 0.32;
    const panTau = 0.12;
    const fogAirTau = 0.35;
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      const tau = slot.targetGain >= slot.currentGain ? fadeInTau : slot.fogFading ? fogFadeOutTau : fadeOutTau;

      if (slot.bedKind !== null || slot.currentGain > 0.0001) {
        setParamSmooth(slot.gainNode.gain, slot.targetGain, now, tau);
        if (slot.airFilter) {
          setParamSmooth(slot.airFilter.frequency, slot.targetAirFreq, now, slot.fogFading ? fogAirTau : panTau);
        }
        if (slot.panner) {
          setParamSmooth(slot.panner.pan, slot.targetPan, now, panTau);
        }
      }

      if (safeDt > 0) {
        const kGain = 1 - Math.exp(-safeDt / tau);
        slot.currentGain = clamp(slot.currentGain + (slot.targetGain - slot.currentGain) * kGain, 0, 1.25);
        const kPan = 1 - Math.exp(-safeDt / panTau);
        slot.currentPan = clamp(slot.currentPan + (slot.targetPan - slot.currentPan) * kPan, -1, 1);
      }
    }

    // 6. Step seeded per-emitter environmental one-shots (strictly outside simulation)
    if (hasActiveScene) {
      const mapSeed = (input.map ?? input.sim?.map)?.seed;
      this._stepOneShotTimers(targets, mapSeed);
    }
  }

  private _pruneExpiredOneShots(): void {
    if (this._oneShotExpiries.length === 0) return;
    for (let i = this._oneShotExpiries.length - 1; i >= 0; i--) {
      if (this._elapsedSec >= this._oneShotExpiries[i].expiresAt) {
        this._oneShotExpiries.splice(i, 1);
        this._activeOneShots = Math.max(0, this._activeOneShots - 1);
      }
    }
  }

  private _stepOneShotTimers(candidates: readonly AmbienceCandidate[], mapSeed: number | string | undefined): void {
    this._pruneExpiredOneShots();
    if (!this.ctx || !this._isAudible()) return;

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      if (cand.sourceType !== 'emitter' && cand.sourceType !== 'site') continue;
      if (cand.x === null || cand.z === null || !cand.spatial.audible || !cand.oneShotKind) continue;

      let timer = this._emitterTimers.get(cand.key);
      if (!timer) {
        let rngState = hashAmbienceSeed(mapSeed, cand.x, cand.z, cand.bedKind);
        let u: number;
        [rngState, u] = nextAmbienceRand(rngState);
        timer = {
          nextFireAt: this._elapsedSec + 4.0 + u * 12.0,
          rngState,
          oneShotKind: cand.oneShotKind,
        };
        this._emitterTimers.set(cand.key, timer);
        this._loadOneShotSample(cand.oneShotKind);
      }

      if (this._elapsedSec >= timer.nextFireAt) {
        let u: number;
        [timer.rngState, u] = nextAmbienceRand(timer.rngState);
        timer.nextFireAt = this._elapsedSec + 9.0 + u * 14.0;

        if (
          this._elapsedSec - this._lastOneShotAtSec >= 2.5 &&
          this._activeOneShots < MAX_CONCURRENT_AMBIENCE_ONESHOTS
        ) {
          this._playOneShot(timer.oneShotKind, cand);
        }
      }
    }
  }

  private _playOneShot(kind: AmbienceOneShotId, cand: AmbienceCandidate): void {
    if (!this.ctx || !this.ambienceGain || this.ctx.state !== 'running') return;
    if (typeof this.ctx.createBufferSource !== 'function') return;

    const buf = this._getOrCreateOneShotBuffer(kind);
    if (!buf) return;

    const now = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
    const gainVal = clamp(cand.spatial.gain * 0.42, 0.02, 0.65) * AMBIENCE_ONESHOT_GAIN_TRIM[kind];

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const gNode = this.ctx.createGain();
    gNode.gain.setValueAtTime?.(gainVal, now);

    const cleanup: AudioNode[] = [src, gNode];
    let tail: AudioNode = gNode;
    src.connect(gNode);

    if (typeof this.ctx.createBiquadFilter === 'function') {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = clamp(cand.spatial.airFreq, 1200, 14500);
      lp.Q.value = 0.65;
      tail.connect(lp);
      tail = lp;
      cleanup.push(lp);
    }
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clamp(cand.spatial.pan, -0.9, 0.9);
      tail.connect(panner);
      tail = panner;
      cleanup.push(panner);
    }
    tail.connect(this.ambienceGain);

    this._activeOneShots += 1;
    this._lastOneShotAtSec = this._elapsedSec;
    const token = {};
    const durSec = Math.max(0.25, buf.length / Math.max(8000, buf.sampleRate || 48000));
    this._oneShotExpiries.push({ token, expiresAt: this._elapsedSec + durSec });

    src.onended = () => {
      const idx = this._oneShotExpiries.findIndex((e) => e.token === token);
      if (idx !== -1) {
        this._oneShotExpiries.splice(idx, 1);
        this._activeOneShots = Math.max(0, this._activeOneShots - 1);
      }
      for (let i = 0; i < cleanup.length; i++) {
        try {
          cleanup[i].disconnect();
        } catch {}
      }
    };
    src.start(now);

    const ev: AmbienceOneShotEvent = {
      elapsedSec: Number(this._elapsedSec.toFixed(4)),
      kind,
      x: cand.x,
      z: cand.z,
      emitterKey: cand.key,
      gain: gainVal,
      pan: cand.spatial.pan,
    };
    this._oneShotHistory.push(ev);
    if (this._oneShotHistory.length > 64) {
      this._oneShotHistory.shift();
    }
    this._onOneShot?.(ev);
  }

  /**
   * Clean up match-scoped emitter timers and stop active looping sources
   * (e.g. when starting a new match, loading a save, or returning to lobby).
   */
  reset(): void {
    this._emitterTimers.clear();
    this._revealedFogKeys.clear();
    this._lastTargets = [];
    this._lastSceneKey = null;
    this._selectAccumSec = 0;
    this._lastSelectX = Number.NaN;
    this._oneShotExpiries = [];
    this._oneShotHistory = [];
    this._elapsedSec = 0;
    this._lastOneShotAtSec = -10;
    this._activeOneShots = 0;

    const now = this.ctx && Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      this._stopSlotSource(slot);
      slot.targetGain = 0;
      slot.currentGain = 0;
      slot.targetPan = 0;
      slot.currentPan = 0;
      slot.targetAirFreq = 14500;
      slot.fadingOut = false;
      slot.fogFading = false;
      if (this.ctx) {
        slot.gainNode.gain.cancelScheduledValues?.(now);
        slot.gainNode.gain.setValueAtTime?.(0, now);
      }
    }
  }

  destroy(): void {
    this.reset();
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      try {
        slot.gainNode.disconnect();
        slot.airFilter?.disconnect();
        slot.panner?.disconnect();
      } catch {}
    }
    this._slots = [];
    try {
      this.ambienceGain?.disconnect();
      this.masterGain?.disconnect();
    } catch {}
    if (this._ownsContext && this.ctx && typeof this.ctx.close === 'function') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.ambienceGain = null;
  }

  getSlotStates(): AmbienceSlotSnapshot[] {
    return this._slots.map((s) => ({
      index: s.index,
      bedKind: s.bedKind,
      candidateKey: s.candidateKey,
      targetGain: s.targetGain,
      currentGain: s.currentGain,
      targetPan: s.targetPan,
      airFreq: s.targetAirFreq,
      fadingOut: s.fadingOut,
      active: s.bedKind !== null && s.source !== null,
    }));
  }

  getActiveLoopCount(): number {
    let count = 0;
    for (let i = 0; i < this._slots.length; i++) {
      if (this._slots[i].source !== null && this._slots[i].bedKind !== null) {
        count++;
      }
    }
    return count;
  }

  getOneShotHistory(): readonly AmbienceOneShotEvent[] {
    return this._oneShotHistory;
  }
}
