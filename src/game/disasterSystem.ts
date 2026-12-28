/**
 * Cataclysmic Disasters System (Pillar C):
 * - Configurable cadence via sim.mutators?.disasters ('off' | 'rare' | 'standard' | 'chaos')
 * - Dreadnought Fall -> 8s warning, reentry, impact and reactor breach,
 *               18-radius crater, 3-piece crashed hulk, Starfire ring, Alloy Caches, Singularity Core
 * - Vitrix Ion Storm (45s) -> forked lightning, -45% gunship speed + hover jitter,
 *               -35% hive/swarmer sortie range, minimap static, 2x Voltaic spread
 * - Acid Seep Surge (60s) -> +1.0 acidLevelOffset, flood damage on low seep/ford tiles,
 *               hyper-blooms adjacent Vitrix crystal fields
 * - Meteor shower and gravity vortex cross a visible corridor while commands stay available.
 */

import { seedHullSalvage } from './sim/hulkSalvage.js';
import type { SimScrapField } from './simulation.js';
import { advanceHole, scoreHoleSite } from './sim/blackHole.js';
import { advanceMeteors, fieldProgress, VORTEX_RADIUS } from './sim/fieldDisasters.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, SeededRNG } from '../engine/math.js';
import { BIOME, getSpawnZoneBounds } from './mapGen.js';
import { CRYSTAL_NONE, CRYSTAL_VIRIDIAN, detonateCrystalsInRadius } from './crystalSim.js';
import type { CrystalSim, CrystalSimLike } from './crystalSim.js';
import { CHITIN_ACID_SURGE_HP_MULT, CRYSTAL_CONFIG } from './config.js';
import { formatSimTextFallback, simText, type SimTextDescriptor } from './simTextKeys.js';
import type { BuildingState, SimulationLike, UnitState } from './types.js';
import { applyRadialBlastDamage, pickScoredTileCandidate, type WorldAudioAlertHooks } from './worldSystemHelpers.js';

export const DISASTER_TYPES = Object.freeze({
  ORBITAL_CRASH: 'orbital_crash',
  ION_STORM: 'ion_storm',
  ACID_SURGE: 'acid_surge',
  METEOR_SHOWER: 'meteor_shower',
  GRAVITY_VORTEX: 'gravity_vortex',
} as const);

export type DisasterType = (typeof DISASTER_TYPES)[keyof typeof DISASTER_TYPES];
export type DisasterMode = 'off' | 'rare' | 'standard' | 'chaos';

/** Canonical descriptor keys for a disaster type so viewers localize labels/subtitles by type. */
export function getDisasterTextKeys(type: string): { labelKey: string; subtitleKey: string } {
  const normalized = normalizeDisasterType(type) ?? DISASTER_TYPES.ORBITAL_CRASH;
  return {
    labelKey: `disaster.${normalized}.label`,
    subtitleKey: `disaster.${normalized}.subtitle`,
  };
}

/** Canonical English fallback label for a disaster type (locale-free). */
export function getDisasterDefaultLabel(type: string): string {
  return formatSimTextFallback(simText(getDisasterTextKeys(type).labelKey));
}

/** Canonical English fallback cinematic subtitle for a disaster type (locale-free). */
export function getDisasterDefaultSubtitle(type: string): string {
  return formatSimTextFallback(simText(getDisasterTextKeys(type).subtitleKey));
}

export const DISASTER_CADENCE = Object.freeze({
  off: Object.freeze({
    enabled: false,
    firstMin: Infinity,
    firstMax: Infinity,
    repeatMin: Infinity,
    repeatMax: Infinity,
  }),
  rare: Object.freeze({ enabled: true, firstMin: 2400, firstMax: 3000, repeatMin: 2400, repeatMax: 3000 }),
  standard: Object.freeze({ enabled: true, firstMin: 850, firstMax: 1050, repeatMin: 750, repeatMax: 1050 }),
  chaos: Object.freeze({ enabled: true, firstMin: 340, firstMax: 460, repeatMin: 300, repeatMax: 440 }),
});

/** Creeping Cataclysm cadence in Nomadic Protocol: nudges stagnant camps toward newly blasted Starfire craters. */
export const NOMADIC_DISASTER_CADENCE = Object.freeze({
  off: DISASTER_CADENCE.off,
  rare: Object.freeze({ enabled: true, firstMin: 380, firstMax: 480, repeatMin: 320, repeatMax: 420 }),
  standard: Object.freeze({ enabled: true, firstMin: 210, firstMax: 270, repeatMin: 165, repeatMax: 225 }),
  chaos: Object.freeze({ enabled: true, firstMin: 125, firstMax: 165, repeatMin: 95, repeatMax: 135 }),
});

const ORBITAL_WARNING_DURATION = 8.0;
const ORBITAL_IMPACT_DURATION = 7.2;
const ORBITAL_TOUCHDOWN_TIME = 3.6;
const ORBITAL_AFTERSHOCK_TIME = 4.9;
const ORBITAL_RETICLE_RADIUS = 16;
const ORBITAL_CRATER_RADIUS = 18.0;
const ORBITAL_CRATER_DEPTH = 3.8;
const ORBITAL_BLAST_RADIUS = 22.0;
const ORBITAL_YARD_SAFE_TILES = 4;

const ION_STORM_DURATION = 45.0;
const ION_CINEMATIC_DURATION = 4.2;
const ACID_SURGE_DURATION = 60.0;
const ACID_CINEMATIC_DURATION = 4.2;

const TALL_TARGET_TYPES = new Set([
  'superweapon',
  'obelisk',
  'emptower',
  'artillery',
  'sam',
  'tech',
  'radar',
  'power',
  'hive',
  'overwatch_spire',
]);

export interface DisasterTriggerOptions {
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  warningDuration?: number;
  skipWarning?: boolean;
  skipCinematic?: boolean;
  impactDuration?: number;
  entryAngle?: number;
  duration?: number;
  minYardTiles?: number;
  ring?: 'mid' | 'outer' | 'mid_outer';
}

export interface FreighterPos {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll?: number;
  scale?: number;
  progress: number;
  dirX?: number;
  dirY?: number;
  dirZ?: number;
}

export interface DisasterCinematicState {
  active: boolean;
  disasterId: number;
  type: DisasterType | string;
  label: string;
  labelKey?: string;
  subtitle: string;
  subtitleKey?: string;
  phase: string;
  focusX: number;
  focusZ: number;
  targetHeight: number;
  elapsed: number;
  duration: number;
  timeLeft: number;
  revealRadius: number;
}

export interface ActiveDisasterState {
  id: number;
  type: DisasterType | string;
  label: string;
  textKey?: string;
  phase: string;
  duration: number;
  timeLeft: number;
  elapsed: number;
  tx: number;
  tz: number;
  wx: number;
  wz: number;
  radius: number;
  warningDuration?: number;
  impactDuration?: number;
  groundY?: number;
  entryAngle?: number;
  corridorStart?: { x: number; y: number; z: number };
  corridorEnd?: { x: number; y: number; z: number };
  freighterPos?: FreighterPos | null;
  reentryCueSent?: boolean;
  impactTriggered?: boolean;
  aftershockSent?: boolean;
  skipCinematic?: boolean;
}

export interface CrashedHulkPiece {
  towId?: number;
  part: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
}

export interface CrashedHulk {
  id: number;
  tx: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  wx: number;
  wz: number;
  wy: number;
  hp: number;
  maxHp: number;
  scrapped: boolean;
  salvaged: boolean;
  yaw: number;
  createdAt?: number;
  pieces: CrashedHulkPiece[];
  bridgePos: { x: number; y: number; z: number };
}

function normalizeCrashedHulk(h: Partial<CrashedHulk> & { id: number }): CrashedHulk {
  const x = h.x ?? h.wx ?? 0;
  const z = h.z ?? h.wz ?? 0;
  const y = h.y ?? h.wy ?? 0;
  const wx = h.wx ?? x;
  const wz = h.wz ?? z;
  const wy = h.wy ?? y;
  const scrapped = Boolean(h.scrapped);
  const salvaged = Boolean(h.salvaged || scrapped);
  const maxHp = typeof h.maxHp === 'number' && Number.isFinite(h.maxHp) ? h.maxHp : 1200;
  const hp = scrapped || salvaged ? 0 : typeof h.hp === 'number' && Number.isFinite(h.hp) ? h.hp : maxHp;
  return {
    id: h.id,
    tx: h.tx ?? 0,
    tz: h.tz ?? 0,
    x,
    y,
    z,
    wx,
    wz,
    wy,
    hp,
    maxHp,
    scrapped,
    salvaged,
    yaw: h.yaw ?? 0,
    createdAt: h.createdAt,
    pieces: Array.isArray(h.pieces) ? h.pieces.map((p) => ({ ...p })) : [],
    bridgePos: h.bridgePos ? { ...h.bridgePos } : { x: wx, y: wy, z: wz },
  };
}

export interface LightningBolt {
  id: number;
  x: number;
  y: number;
  z: number;
  startX: number;
  startY: number;
  startZ: number;
  trunk: number[][];
  branches: number[][][];
  radius?: number;
  life: number;
  maxLife: number;
}

export interface ShockwaveEntry {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  colorCore?: string;
  colorRim?: string;
}

export interface DisasterHistoryEntry {
  id: number;
  type: string;
  endedAt: number;
  tx: number;
  tz: number;
}

export interface DisasterSimLike extends Omit<SimulationLike, 'map' | 'caches' | 'relics'>, WorldAudioAlertHooks {
  _nextScrapFieldId?: number;
  scrapFieldById?: Map<number, SimScrapField>;
  seed?: number;
  cameraShake?: number;
  ionStormActive?: boolean;
  acidSurgeActive?: boolean;
  acidLevelOffset?: number;
  isNetClient?: boolean;
  mutators?: { disasters?: DisasterMode | boolean; [key: string]: unknown };
  map?: NonNullable<SimulationLike['map']> & {
    id?: string;
    ionStormBias?: string | number | boolean | null;
    terrainFeatures?: Record<string, unknown>;
    seepBaseHeight?: number;
    biomes?: Uint8Array;
    heights?: Float32Array;
    walkGrid?: Uint8Array;
    moisture?: Float32Array;
    spawns?: Array<{ tx: number; tz: number }>;
    seepNodes?: Array<{ tx: number; tz: number; variant?: number }>;
    inBounds?: (tx: number, tz: number) => boolean;
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
  };
  crystals?: CrystalSim | null;
  crystalSim?: CrystalSim | null;
  crystalObstructGrid?: Uint8Array | null;
  pathfinder?: {
    isTileWalkable?: (x: number, z: number) => boolean;
    buildingGrid?: Uint8Array | null;
    propGrid?: Uint8Array | null;
    clearPropTiles?: (tiles: unknown) => void;
  } | null;
  destructibleProps?: Array<{
    state?: string;
    x: number;
    z: number;
    radius?: number;
    hp?: number;
    blocksPath?: boolean;
    blockedTiles?: unknown;
  }>;
  world?: { techLandmarks?: Array<{ x: number; z: number }> } | null;
  weather?: { lightningFlash?: number; [key: string]: unknown } | null;
  caches?: { spawnAlloyCache?: (x: number, z: number, optsOrAmount: unknown) => unknown } | null;
  relics?: { spawnRelicAt?: (x: number, z: number, opts?: Record<string, unknown>) => unknown } | null;
  popups?: Array<Record<string, unknown>>;
  lights?: Array<Record<string, unknown>>;
  _getTeamFactionId?: (team: number) => string;
  _recalcUnitStats?: (unit: UnitState) => void;
  destroyPropsInRadius?: (wx: number, wz: number, radius: number) => number;
  damageProp?: (prop: unknown, dmg: number, source: unknown) => void;
  _damageNearbyProps?: (wx: number, wz: number, radius: number, dmg: number, source: unknown) => void;
  createCrater?: (wx: number, wz: number, radius: number, depth: number) => void;
  damageUnit?: (unit: UnitState, dmg: number, source: unknown, opts?: Record<string, unknown>) => void;
  damageBuilding?: (building: BuildingState, dmg: number, source: unknown, opts?: Record<string, unknown>) => void;
  _damageGroundTrafficInRadius?: (wx: number, wz: number, radius: number, dmg: number) => void;
}

function normalizeDisasterType(raw: unknown): DisasterType | null {
  if (!raw) return null;
  const k = String(raw).trim().toLowerCase();
  if (
    k === 'orbital_crash' ||
    k === 'orbital' ||
    k === 'dreadnought_fall' ||
    k === 'dreadnought' ||
    k === 'crash' ||
    k === 'meteor'
  ) {
    return DISASTER_TYPES.ORBITAL_CRASH;
  }
  if (k === DISASTER_TYPES.METEOR_SHOWER || k === 'meteors') return DISASTER_TYPES.METEOR_SHOWER;
  if (k === DISASTER_TYPES.GRAVITY_VORTEX || k === 'vortex') return DISASTER_TYPES.GRAVITY_VORTEX;
  if (k === 'ion_storm' || k === 'ion' || k === 'storm' || k === 'vitrix_ion_storm') {
    return DISASTER_TYPES.ION_STORM;
  }
  if (k === 'acid_surge' || k === 'acid' || k === 'seep_surge' || k === 'acid_seep_surge' || k === 'surge') {
    return DISASTER_TYPES.ACID_SURGE;
  }
  return null;
}

function hydrateActiveDisaster(
  raw: ActiveDisasterState | null | undefined,
  deepCopy: boolean
): ActiveDisasterState | null {
  if (!raw) return null;
  const copy = deepCopy ? (JSON.parse(JSON.stringify(raw)) as ActiveDisasterState) : { ...raw };
  const keys = getDisasterTextKeys(copy.type);
  copy.label = copy.label || getDisasterDefaultLabel(copy.type);
  copy.textKey = copy.textKey || keys.labelKey;
  return copy;
}

function hydrateDisasterCinematic(raw: DisasterCinematicState | null | undefined): DisasterCinematicState | null {
  if (!raw) return null;
  const keys = getDisasterTextKeys(raw.type);
  return {
    ...raw,
    label: raw.label || getDisasterDefaultLabel(raw.type),
    labelKey: raw.labelKey || keys.labelKey,
    subtitle: raw.subtitle || getDisasterDefaultSubtitle(raw.type),
    subtitleKey: raw.subtitleKey || keys.subtitleKey,
  };
}

export class DisasterSystem {
  sim: DisasterSimLike;
  rng: SeededRNG;
  mode: DisasterMode;
  ionStormBias: string | number | boolean | null;
  nextDisasterTimer: number;
  activeDisaster: ActiveDisasterState | null;
  skyTint: string;
  skyTintIntensity: number;
  ionStormActive: boolean;
  acidSurgeActive: boolean;
  acidLevelOffset: number;
  minimapStatic: boolean;
  cameraShakeImpulse: number;
  cinematic: DisasterCinematicState | null;
  crashedHulks: CrashedHulk[];
  lightningBolts: LightningBolt[];
  shockwaves: ShockwaveEntry[];
  history: DisasterHistoryEntry[];
  _nextDisasterId: number;
  _nextHulkId: number;
  _nextBoltId: number;
  _nextShockwaveId: number;
  _lastAutoType: DisasterType | null;
  _stormStrikeTimer: number;
  _surgePulseTimer: number;
  _acidPopupCooldown: number;
  _wreckSmokeTimer: number;
  _seepBaseHeight: number;
  _netVer: number;

  constructor(sim: DisasterSimLike) {
    this.sim = sim;
    this.rng = new SeededRNG(((sim?.seed ?? 1337) ^ 0x517cc1b7) >>> 0);
    this._netVer = 1;

    this.mode = this._resolveMode();
    this.ionStormBias = this._resolveIonStormBias();
    this.nextDisasterTimer = this._rollNextDelay(true);
    this.activeDisaster = null;

    this.skyTint = 'none'; // 'none' | 'reentry' | 'ion' | 'acid'
    this.skyTintIntensity = 0;

    this.ionStormActive = false;
    this.acidSurgeActive = false;
    this.acidLevelOffset = 0;
    this.minimapStatic = false;
    this.cameraShakeImpulse = 0;
    this.cinematic = null;

    this.crashedHulks = [];
    this.lightningBolts = [];
    this.shockwaves = [];
    this.history = [];

    this._nextDisasterId = 1;
    this._nextHulkId = 1;
    this._nextBoltId = 1;
    this._nextShockwaveId = 1;
    this._lastAutoType = null;
    this._stormStrikeTimer = 0;
    this._surgePulseTimer = 0;
    this._acidPopupCooldown = 0;
    this._wreckSmokeTimer = 0;
    this._seepBaseHeight = this._computeSeepBaseHeight();
  }

  _rand(): number {
    if (!this.rng || typeof this.rng.next !== 'function') {
      this.rng = new SeededRNG(((this.sim?.seed ?? 1337) ^ 0x517cc1b7) >>> 0);
    }
    return this.rng.next();
  }

  _randRange(min: number, max: number): number {
    return min + (max - min) * this._rand();
  }

  _randInt(min: number, maxInclusive: number): number {
    return Math.floor(this._randRange(min, maxInclusive + 1));
  }

  _getCrystalSim(): CrystalSim | null {
    return this.sim?.crystals || this.sim?.crystalSim || null;
  }

  _resolveMode(): DisasterMode {
    const raw = this.sim?.mutators?.disasters;
    if (raw === false || raw === 'off') return 'off';
    if (raw === 'rare' || raw === 'standard' || raw === 'chaos') return raw;
    if ((this.sim?.map as { isCampaignMap?: boolean } | undefined)?.isCampaignMap) return 'off';
    return 'standard';
  }

  _resolveIonStormBias(): string | number | boolean | null {
    const raw =
      this.sim?.map?.ionStormBias ??
      (this.sim?.map?.terrainFeatures as Record<string, unknown> | undefined)?.ionStormBias;
    if (raw === 'frequent' || raw === true) return 'frequent';
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
    if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim();
    return null;
  }

  _rollNextDelay(isFirst = false): number {
    if (this.sim?.gameMode === 'siege_protocol') return Infinity;
    const isNomadic = this.sim?.gameMode === 'nomadic_mcv';
    if (isNomadic && this.sim?.nomadic?.isCreepingCataclysmEnabled?.() === false) {
      return Infinity;
    }
    const table = isNomadic ? NOMADIC_DISASTER_CADENCE : DISASTER_CADENCE;
    const cfg = table[this.mode] || table.standard;
    if (!cfg.enabled) return Infinity;
    const min = isFirst ? cfg.firstMin : cfg.repeatMin;
    const max = isFirst ? cfg.firstMax : cfg.repeatMax;
    let delay = this._randRange(min, max);
    if (!isNomadic) {
      if (this.ionStormBias === 'frequent' || this.ionStormBias === true) {
        delay *= 0.8;
      } else if (typeof this.ionStormBias === 'number' && this.ionStormBias > 0) {
        delay /= this.ionStormBias;
      }
    }
    return delay;
  }

  _computeSeepBaseHeight(): number {
    const map = this.sim?.map;
    if (!map) return -0.75;
    if (typeof map.seepBaseHeight === 'number' && Number.isFinite(map.seepBaseHeight)) return map.seepBaseHeight;
    if (!map.biomes || !map.heights) return -0.75;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < map.biomes.length; i++) {
      if (map.biomes[i] === BIOME.SEEP) {
        sum += map.heights[i] || 0;
        count++;
      }
    }
    if (count > 0) return clamp(sum / count, -1.1, -0.35);
    return -0.75;
  }

  _emitAudio(type: string, data: Record<string, unknown> = {}): void {
    const sim = this.sim;
    if (!sim) return;
    if (typeof sim.pushAudioEvent === 'function') {
      sim.pushAudioEvent(type, data);
    }
    if (typeof sim._emitAudioEvent === 'function') {
      const wx = typeof data.wx === 'number' ? data.wx : typeof data.x === 'number' ? data.x : undefined;
      const wz = typeof data.wz === 'number' ? data.wz : typeof data.z === 'number' ? data.z : undefined;
      sim._emitAudioEvent({
        kind: type,
        ...data,
        ...(wx !== undefined ? { wx } : {}),
        ...(wz !== undefined ? { wz } : {}),
      });
    }
  }

  _emitAlert(
    message: string,
    wx = WORLD_SIZE * 0.5,
    wz = WORLD_SIZE * 0.5,
    pingKind = 'disaster',
    cue: string | null = null,
    duration = 6.0,
    desc?: SimTextDescriptor
  ): void {
    const sim = this.sim;
    if (!sim) return;
    const lt = sim.localTeam ?? 0;
    if (typeof sim.pushAlert === 'function') {
      sim.pushAlert('disaster', message, wx, wz, lt, desc);
    }
    if (typeof sim.pushAlertPing === 'function') {
      sim.pushAlertPing(
        pingKind,
        wx,
        wz,
        message,
        cue,
        duration,
        desc
          ? {
              textKey: desc.key,
              ...(desc.params ? { textParams: { ...desc.params } } : {}),
            }
          : undefined
      );
    }
  }

  _pushPopup(
    text: string,
    wx: number,
    wy: number,
    wz: number,
    color = '#ff9b3d',
    life = 2.0,
    desc?: SimTextDescriptor
  ): void {
    const sim = this.sim;
    if (!sim || !Array.isArray(sim.popups)) return;
    sim.popups.push({
      text,
      ...(desc ? { textKey: desc.key } : {}),
      ...(desc?.params ? { textParams: { ...desc.params } } : {}),
      x: wx,
      y: wy,
      z: wz,
      team: sim.localTeam ?? 0,
      color,
      life,
      maxLife: life,
    });
  }

  _addCameraShake(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.cameraShakeImpulse = Math.max(this.cameraShakeImpulse, amount);
    if (this.sim) {
      this.sim.cameraShake = Math.max(this.sim.cameraShake || 0, amount);
    }
  }

  /**
   * Yard-safe targeting for Orbital Derelict Crash:
   * picks mid-map / contested walkable tiles clear of all Construction Yards
   * (and Mid-Ring / Outer Rim coordinates in Siege Protocol).
   */
  pickImpactSpot(opts: DisasterTriggerOptions = {}): { tx: number; tz: number; wx: number; wz: number } {
    const sim = this.sim;
    const map = sim?.map;
    const isSiege = sim?.gameMode === 'siege_protocol';
    const isNomadic = sim?.gameMode === 'nomadic_mcv';
    const minYardSafe =
      typeof opts.minYardTiles === 'number' && Number.isFinite(opts.minYardTiles)
        ? Math.max(ORBITAL_YARD_SAFE_TILES, opts.minYardTiles)
        : isSiege
          ? 22
          : isNomadic
            ? 14
            : ORBITAL_YARD_SAFE_TILES;
    const stagnantCamp = isNomadic ? (sim?.nomadic?.getStagnantCampSpot?.() ?? null) : null;

    if (
      typeof opts.wx === 'number' &&
      Number.isFinite(opts.wx) &&
      typeof opts.wz === 'number' &&
      Number.isFinite(opts.wz)
    ) {
      const wx = clamp(opts.wx, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
      const wz = clamp(opts.wz, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
      const tile = map?.worldToTile
        ? map.worldToTile(wx, wz)
        : {
            tx: clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1),
            tz: clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1),
          };
      return { tx: tile.tx, tz: tile.tz, wx, wz };
    }
    if (
      typeof opts.tx === 'number' &&
      Number.isFinite(opts.tx) &&
      typeof opts.tz === 'number' &&
      Number.isFinite(opts.tz)
    ) {
      const tx = clamp(Math.round(opts.tx), 2, MAP_SIZE - 3);
      const tz = clamp(Math.round(opts.tz), 2, MAP_SIZE - 3);
      const w = map?.tileToWorld ? map.tileToWorld(tx, tz) : { x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE };
      return { tx, tz, wx: w.x, wz: w.z };
    }

    const yards = (sim?.buildings || []).filter((b) => b && b.hp > 0 && b.type === 'yard');
    const yardTiles = yards.map((y) => ({
      tx: Number.isFinite(y.tx) ? y.tx + (y.w || 3) * 0.5 : Math.floor(y.x / TILE_SIZE),
      tz: Number.isFinite(y.tz) ? y.tz + (y.h || 3) * 0.5 : Math.floor(y.z / TILE_SIZE),
    }));
    const defenderBuildings = isSiege
      ? (sim?.buildings || [])
          .filter((b) => b && b.hp > 0 && !sim?.teams?.[b.team]?.isWaveDirector)
          .map((b) => ({
            tx: Number.isFinite(b.tx) ? b.tx + (b.w || 2) * 0.5 : Math.floor(b.x / TILE_SIZE),
            tz: Number.isFinite(b.tz) ? b.tz + (b.h || 2) * 0.5 : Math.floor(b.z / TILE_SIZE),
          }))
      : [];
    const spawns = map?.spawns || [];
    const spawnBounds = spawns.map((s) => getSpawnZoneBounds(s));

    const isSafeFromYards = (tx: number, tz: number, minYardTiles: number): boolean => {
      for (let i = 0; i < yardTiles.length; i++) {
        const yt = yardTiles[i];
        if (Math.hypot(tx - yt.tx, tz - yt.tz) < minYardTiles) return false;
      }
      if (isSiege) {
        const minDefBldTiles = Math.min(14, minYardTiles);
        for (let i = 0; i < defenderBuildings.length; i++) {
          const db = defenderBuildings[i];
          if (Math.hypot(tx - db.tx, tz - db.tz) < minDefBldTiles) return false;
        }
      }
      for (let i = 0; i < spawnBounds.length; i++) {
        const b = spawnBounds[i];
        // Keep well clear of spawn pads as well
        if (tx >= b.minX - 6 && tx <= b.maxX + 6 && tz >= b.minZ - 6 && tz <= b.maxZ + 6) {
          if (yardTiles.length === 0 || isSiege) return false;
        }
      }
      return true;
    };

    const half = MAP_SIZE * 0.5;
    const ring = opts.ring || (isSiege ? 'mid_outer' : undefined);
    interface SpotCandidate {
      tx: number;
      tz: number;
      score: number;
      minYardDist: number;
    }
    const candidates: SpotCandidate[] = [];
    const fallbackCandidates: SpotCandidate[] = [];

    for (let tz = 10; tz <= MAP_SIZE - 11; tz += 2) {
      for (let tx = 10; tx <= MAP_SIZE - 11; tx += 2) {
        const idx = tz * MAP_SIZE + tx;
        const biome = map?.biomes ? map.biomes[idx] : BIOME.DIRT;
        const walk = map?.walkGrid ? map.walkGrid[idx] : 1;
        if (walk !== 1 && biome === BIOME.CLIFF) continue;

        let minYardDist = Infinity;
        for (let i = 0; i < yardTiles.length; i++) {
          const d = Math.hypot(tx - yardTiles[i].tx, tz - yardTiles[i].tz);
          if (d < minYardDist) minYardDist = d;
        }
        if (yardTiles.length === 0) {
          for (let i = 0; i < spawns.length; i++) {
            const d = Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz);
            if (d < minYardDist) minYardDist = d;
          }
        }

        let minHulkDist = Infinity;
        for (let i = 0; i < this.crashedHulks.length; i++) {
          const h = this.crashedHulks[i];
          const d = Math.hypot(tx - h.tx, tz - h.tz);
          if (d < minHulkDist) minHulkDist = d;
        }

        const centerDist = Math.hypot(tx - half, tz - half);
        let score = ring
          ? ring === 'outer'
            ? centerDist * 0.45
            : ring === 'mid'
              ? 36 - Math.abs(centerDist - 30) * 0.7
              : 32 - Math.abs(centerDist - 34) * 0.45
          : 40 - centerDist * 0.55;
        if (biome === BIOME.SEEP) score -= 18;
        else if (biome === BIOME.MARSH) score -= 4;
        if (walk === 1) score += 8;
        if (minHulkDist < 16) score -= 24;
        if (minYardDist >= minYardSafe && minYardDist <= 48) score += 8;
        if (stagnantCamp) {
          const campDist = Math.hypot(tx - stagnantCamp.tx, tz - stagnantCamp.tz);
          if (campDist >= minYardSafe && campDist <= 30) {
            score += 68 - Math.abs(campDist - 19) * 1.1;
          }
        }
        score += this._randRange(-4, 4);

        const entry: SpotCandidate = { tx, tz, score, minYardDist };
        if (isSafeFromYards(tx, tz, minYardSafe)) {
          candidates.push(entry);
        } else {
          fallbackCandidates.push(entry);
        }
      }
    }

    const picked = pickScoredTileCandidate(
      candidates,
      fallbackCandidates,
      12,
      (min, max) => this._randInt(min, max),
      half
    );

    const w = map?.tileToWorld
      ? map.tileToWorld(picked.tx, picked.tz)
      : { x: (picked.tx + 0.5) * TILE_SIZE, z: (picked.tz + 0.5) * TILE_SIZE };
    return { tx: picked.tx, tz: picked.tz, wx: w.x, wz: w.z };
  }

  /**
   * Shatters all destructible props inside world radius (delegates to sim helpers if present).
   */
  destroyPropsInRadius(wx: number, wz: number, radius = ORBITAL_CRATER_RADIUS): number {
    const sim = this.sim;
    if (!sim || !Number.isFinite(wx) || !Number.isFinite(wz) || radius <= 0) return 0;

    if (typeof sim.destroyPropsInRadius === 'function') {
      return sim.destroyPropsInRadius(wx, wz, radius);
    }

    const props = sim.destructibleProps;
    let count = 0;
    if (Array.isArray(props)) {
      for (let i = 0; i < props.length; i++) {
        const p = props[i];
        if (!p || p.state !== 'intact') continue;
        const dist = Math.hypot(p.x - wx, p.z - wz);
        if (dist <= radius + (p.radius || 1.2)) {
          count++;
          if (typeof sim.damageProp === 'function') {
            sim.damageProp(p, (p.hp || 100) + 99999, null);
          } else {
            p.hp = 0;
            p.state = 'destroyed';
            p.blocksPath = false;
            sim.pathfinder?.clearPropTiles?.(p.blockedTiles);
          }
        }
      }
      return count;
    }

    if (typeof sim._damageNearbyProps === 'function') {
      sim._damageNearbyProps(wx, wz, radius, 99999, null);
    }
    return count;
  }

  /**
   * Explicitly triggers a cataclysmic disaster.
   * Works even when sim.mutators?.disasters === 'off' for testing/scenarios.
   */
  triggerDisaster(type: string, opts: DisasterTriggerOptions = {}) {
    let resolved = normalizeDisasterType(type);
    if (!resolved || String(type).toLowerCase() === 'random') {
      resolved = this._pickAutoDisasterType();
    }

    if (this.activeDisaster) {
      this._endActiveDisaster();
    }

    if (resolved === DISASTER_TYPES.ORBITAL_CRASH) {
      this._netVer++;
      return this._startOrbitalCrash(opts);
    }
    if (resolved === DISASTER_TYPES.ION_STORM) {
      this._netVer++;
      return this._startIonStorm(opts);
    }
    if (resolved === DISASTER_TYPES.ACID_SURGE) {
      this._netVer++;
      return this._startAcidSurge(opts);
    }
    this._netVer++;
    const rain = resolved === DISASTER_TYPES.METEOR_SHOWER;
    const d = this._createGlobalDisaster(resolved, getDisasterDefaultLabel(resolved), opts, rain ? 18 : 21, () => {
      let p = this.pickImpactSpot({ minYardTiles: 23 });
      if (!rain) {
        // It may cross the whole map for nothing. Prefer a path through the city.
        let best = scoreHoleSite(this.sim, this._nextDisasterId, p.wx, p.wz);
        for (let i = 0; i < 7; i++) {
          const other = this.pickImpactSpot({ minYardTiles: 23 });
          const score = scoreHoleSite(this.sim, this._nextDisasterId, other.wx, other.wz);
          if (score > best) {
            best = score;
            p = other;
          }
        }
      }
      return { x: p.wx, z: p.wz };
    });
    // Use the same precision as the existing snapshot anchor.
    d.wx = Math.round(d.wx * 10) / 10;
    d.wz = Math.round(d.wz * 10) / 10;
    d.radius = rain ? 35 : VORTEX_RADIUS;
    this.skyTint = rain ? 'embers' : 'gravity';
    this.skyTintIntensity = 1;
    const alert = simText('disaster.' + resolved + '.alert');
    this._emitAlert(formatSimTextFallback(alert), d.wx, d.wz, 'disaster', null, 7, alert);
    this._emitAudio(rain ? 'sonic_boom' : 'ion_thunder', { x: d.wx, z: d.wz });
    return this.getHudState();
  }

  _pickAutoDisasterType(): DisasterType {
    if (this.sim?.gameMode === 'nomadic_mcv') {
      let nomadicPool: DisasterType[] = [
        DISASTER_TYPES.ORBITAL_CRASH,
        DISASTER_TYPES.ORBITAL_CRASH,
        DISASTER_TYPES.ACID_SURGE,
      ];
      if (this._lastAutoType === DISASTER_TYPES.ACID_SURGE) {
        nomadicPool = [DISASTER_TYPES.ORBITAL_CRASH];
      }
      const chosen = nomadicPool[this._randInt(0, nomadicPool.length - 1)];
      this._lastAutoType = chosen;
      return chosen;
    }
    let pool: DisasterType[] = Object.values(DISASTER_TYPES);
    if (this.ionStormBias === 'frequent' || this.ionStormBias === true) {
      pool.push(DISASTER_TYPES.ION_STORM, DISASTER_TYPES.ION_STORM);
    } else if (typeof this.ionStormBias === 'number' && this.ionStormBias > 1) {
      const extra = Math.min(6, Math.round(this.ionStormBias));
      for (let i = 0; i < extra; i++) pool.push(DISASTER_TYPES.ION_STORM);
    }
    if (this._lastAutoType && pool.length > 1) {
      const filtered = pool.filter((t) => t !== this._lastAutoType);
      if (filtered.length > 0) pool = filtered;
    }
    const chosen = pool[this._randInt(0, pool.length - 1)];
    this._lastAutoType = chosen;
    return chosen;
  }

  isCinematicLocked(): boolean {
    return Boolean(this.cinematic && this.cinematic.active && this.cinematic.timeLeft > 0);
  }

  _pickIonFocalSpot(): { x: number; z: number } {
    const sim = this.sim;
    const tallBuildings = (sim?.buildings || []).filter((b) => b && b.hp > 0 && TALL_TARGET_TYPES.has(b.type));
    if (tallBuildings.length > 0) {
      const b = tallBuildings[this._randInt(0, tallBuildings.length - 1)];
      return { x: b.x, z: b.z };
    }
    const rawLandmarks = sim?.worldMechanics?.techLandmarks || sim?.world?.techLandmarks || [];
    const landmarks = rawLandmarks.filter((l) => l && Number.isFinite(l.x));
    if (landmarks.length > 0) {
      const lm = landmarks[this._randInt(0, landmarks.length - 1)];
      return { x: lm.x, z: lm.z };
    }
    return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
  }

  _pickAcidFocalSpot(): { x: number; z: number } {
    const map = this.sim?.map;
    const stagnantCamp =
      this.sim?.gameMode === 'nomadic_mcv' ? (this.sim?.nomadic?.getStagnantCampSpot?.() ?? null) : null;
    if (Array.isArray(map?.seepNodes) && map.seepNodes.length > 0) {
      let node = map.seepNodes[this._randInt(0, map.seepNodes.length - 1)];
      if (stagnantCamp) {
        let bestDist = Infinity;
        for (let i = 0; i < map.seepNodes.length; i++) {
          const cand = map.seepNodes[i];
          const d = Math.hypot(cand.tx - stagnantCamp.tx, cand.tz - stagnantCamp.tz);
          if (d < bestDist) {
            bestDist = d;
            node = cand;
          }
        }
      }
      const w = map.tileToWorld
        ? map.tileToWorld(node.tx, node.tz)
        : { x: (node.tx + 0.5) * TILE_SIZE, z: (node.tz + 0.5) * TILE_SIZE };
      return { x: w.x, z: w.z };
    }
    if (map?.biomes && map.biomes.length >= MAP_SIZE * MAP_SIZE) {
      let sumX = 0;
      let sumZ = 0;
      let count = 0;
      for (let tz = 8; tz < MAP_SIZE - 8; tz += 2) {
        for (let tx = 8; tx < MAP_SIZE - 8; tx += 2) {
          if (map.biomes[tz * MAP_SIZE + tx] === BIOME.SEEP) {
            sumX += (tx + 0.5) * TILE_SIZE;
            sumZ += (tz + 0.5) * TILE_SIZE;
            count++;
          }
        }
      }
      if (count > 0) return { x: sumX / count, z: sumZ / count };
    }
    return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
  }

  _startCinematic(
    disaster: ActiveDisasterState,
    opts: {
      subtitle: string;
      focusX: number;
      focusZ: number;
      targetHeight: number;
      duration: number;
      revealRadius: number;
    }
  ): void {
    const dur = Math.max(0.5, opts.duration);
    const keys = getDisasterTextKeys(disaster.type);
    this.cinematic = {
      active: true,
      disasterId: disaster.id,
      type: disaster.type,
      label: disaster.label,
      labelKey: disaster.textKey || keys.labelKey,
      subtitle: opts.subtitle,
      subtitleKey: keys.subtitleKey,
      phase: disaster.phase,
      focusX: clamp(opts.focusX, 12, WORLD_SIZE - 12),
      focusZ: clamp(opts.focusZ, 12, WORLD_SIZE - 12),
      targetHeight: clamp(opts.targetHeight, 34, 82),
      elapsed: 0,
      duration: dur,
      timeLeft: dur,
      revealRadius: opts.revealRadius,
    };
  }

  _startOrbitalCrash(opts: DisasterTriggerOptions = {}) {
    const spot = this.pickImpactSpot(opts);
    const groundY = this.sim?.map?.getHeightAtWorld ? this.sim.map.getHeightAtWorld(spot.wx, spot.wz) : 0;
    const warningDuration =
      typeof opts.warningDuration === 'number' && Number.isFinite(opts.warningDuration)
        ? Math.max(0, opts.warningDuration)
        : opts.skipWarning
          ? 0
          : ORBITAL_WARNING_DURATION;
    const impactDuration =
      typeof opts.impactDuration === 'number' && Number.isFinite(opts.impactDuration)
        ? Math.max(1.2, opts.impactDuration)
        : ORBITAL_IMPACT_DURATION;

    const entryAngle =
      typeof opts.entryAngle === 'number' && Number.isFinite(opts.entryAngle)
        ? opts.entryAngle
        : this._randRange(-Math.PI * 0.85, -Math.PI * 0.15);
    const approachDist = 135;
    const startX = clamp(spot.wx - Math.cos(entryAngle) * approachDist, 4, WORLD_SIZE - 4);
    const startZ = clamp(spot.wz - Math.sin(entryAngle) * approachDist, 4, WORLD_SIZE - 4);
    const startY = groundY + 128;
    const dx = spot.wx - startX;
    const dz = spot.wz - startZ;
    const dy = groundY - startY;
    const shipYaw = Math.atan2(dx, dz);
    const shipPitch = Math.atan2(-dy, Math.max(1, Math.hypot(dx, dz)));

    const startInImpact = warningDuration <= 0;
    const orbitalKeys = getDisasterTextKeys(DISASTER_TYPES.ORBITAL_CRASH);
    const disaster: ActiveDisasterState = {
      id: this._nextDisasterId++,
      type: DISASTER_TYPES.ORBITAL_CRASH,
      label: getDisasterDefaultLabel(DISASTER_TYPES.ORBITAL_CRASH),
      textKey: orbitalKeys.labelKey,
      phase: startInImpact ? 'impact' : 'warning',
      duration: startInImpact ? impactDuration : warningDuration,
      timeLeft: startInImpact ? impactDuration : warningDuration,
      warningDuration,
      impactDuration,
      elapsed: 0,
      tx: spot.tx,
      tz: spot.tz,
      wx: spot.wx,
      wz: spot.wz,
      groundY,
      radius: ORBITAL_RETICLE_RADIUS,
      entryAngle: shipYaw,
      corridorStart: { x: startX, y: startY, z: startZ },
      corridorEnd: { x: spot.wx, y: groundY, z: spot.wz },
      freighterPos: startInImpact
        ? {
            x: startX,
            y: startY,
            z: startZ,
            yaw: shipYaw,
            pitch: shipPitch,
            roll: 0.14,
            scale: 5.5,
            progress: 0,
          }
        : null,
      reentryCueSent: false,
      impactTriggered: false,
      aftershockSent: false,
      skipCinematic: Boolean(opts.skipCinematic),
    };

    this.activeDisaster = disaster;
    this.skyTint = 'reentry';
    this.skyTintIntensity = startInImpact ? 1.0 : 0.35;

    if (!startInImpact) {
      this._emitAudio('orbital_warning', { x: spot.wx, z: spot.wz, radius: ORBITAL_RETICLE_RADIUS });
      const warnDesc = simText('disaster.orbital_crash.warning');
      this._emitAlert(
        formatSimTextFallback(warnDesc),
        spot.wx,
        spot.wz,
        'orbital_warning',
        'orbital_warning',
        Math.max(6.0, warningDuration),
        warnDesc
      );
    } else {
      this._enterOrbitalImpactPhase(disaster);
    }

    return this.getHudState();
  }

  _enterOrbitalImpactPhase(disaster: ActiveDisasterState): void {
    disaster.phase = 'impact';
    disaster.duration = disaster.impactDuration ?? ORBITAL_IMPACT_DURATION;
    disaster.timeLeft = disaster.duration;
    disaster.elapsed = 0;
    this.skyTint = 'reentry';
    this.skyTintIntensity = 1.0;

    if (!disaster.reentryCueSent) {
      disaster.reentryCueSent = true;
      this._emitAudio('orbital_reentry', { x: disaster.wx, z: disaster.wz, radius: disaster.radius });
    }

    // Stage 1 camera shake: supersonic atmospheric shockwave + forced watch cinematic
    this._addCameraShake(0.75);
    const sx = disaster.corridorStart?.x ?? disaster.wx;
    const sz = disaster.corridorStart?.z ?? disaster.wz;
    const dx = disaster.wx - sx;
    const dz = disaster.wz - sz;
    const dy = (disaster.groundY ?? 0) - (disaster.corridorStart?.y ?? 86);
    const shipYaw = Math.atan2(dx, dz);
    const shipPitch = Math.atan2(-dy, Math.max(1, Math.hypot(dx, dz)));
    disaster.entryAngle = shipYaw;
    if (disaster.corridorStart) {
      disaster.freighterPos = {
        x: sx,
        y: disaster.corridorStart.y,
        z: sz,
        yaw: shipYaw,
        pitch: shipPitch,
        roll: 0.14,
        scale: 5.5,
        progress: 0,
      };
    }

    if (!disaster.skipCinematic) {
      this._startCinematic(disaster, {
        subtitle: 'ORBITAL DREADNOUGHT ENTERING ATMOSPHERE — ALL COMMANDS LOCKED',
        focusX: lerp(sx, disaster.wx, 0.45),
        focusZ: lerp(sz, disaster.wz, 0.45),
        targetHeight: 74,
        duration: disaster.duration,
        revealRadius: 28,
      });
    }
  }

  _executeOrbitalImpact(disaster: ActiveDisasterState): void {
    if (disaster.impactTriggered) return;
    disaster.impactTriggered = true;
    disaster.freighterPos = null;

    const sim = this.sim;
    const { wx, wz, tx, tz } = disaster;
    const groundY = sim?.map?.getHeightAtWorld ? sim.map.getHeightAtWorld(wx, wz) : disaster.groundY || 0;
    disaster.groundY = groundY;

    // Stage 2 camera shake: main seismic impact
    this._addCameraShake(2.2);
    this._emitAudio('orbital_impact', { x: wx, z: wz, radius: ORBITAL_CRATER_RADIUS, big: true });

    // Staggered dual seismic shockwave domes + perimeter fireballs + blinding flash light
    this.shockwaves.push({
      id: this._nextShockwaveId++,
      x: wx,
      y: groundY + 0.4,
      z: wz,
      radius: 3.5,
      maxRadius: 44.0,
      life: 2.8,
      maxLife: 2.8,
      colorCore: '#fff6dc',
      colorRim: '#ff6a1a',
    });
    this.shockwaves.push({
      id: this._nextShockwaveId++,
      x: wx,
      y: groundY + 0.6,
      z: wz,
      radius: 5.0,
      maxRadius: 56.0,
      life: 2.2,
      maxLife: 2.2,
      colorCore: '#ffd994',
      colorRim: '#ff3b1a',
    });
    if (typeof sim?.pushEffect === 'function') {
      sim.pushEffect({
        type: 'orbital_shockwave',
        blastProfile: 'orbital_impact',
        x: wx,
        y: groundY + 1.0,
        z: wz,
        radius: ORBITAL_CRATER_RADIUS,
        big: true,
        shake: 2.2,
        life: 2.6,
        maxLife: 2.6,
      });
      for (let bIdx = 0; bIdx < 8; bIdx++) {
        const ang = (bIdx / 8) * Math.PI * 2 + 0.25;
        const dist = bIdx % 2 === 0 ? 9.5 : 14.5;
        const bx = clamp(wx + Math.cos(ang) * dist, 4, WORLD_SIZE - 4);
        const bz = clamp(wz + Math.sin(ang) * dist, 4, WORLD_SIZE - 4);
        sim.pushEffect({
          type: 'explosion',
          blastProfile: 'fuel_thermobaric',
          x: bx,
          y: groundY + 1.4,
          z: bz,
          radius: 7.5,
          big: true,
          life: 1.35,
          maxLife: 1.35,
        });
      }
    }
    if (Array.isArray(sim?.lights)) {
      sim.lights.push({
        x: wx,
        y: groundY + 10.5,
        z: wz,
        r: 1.0,
        g: 0.64,
        b: 0.28,
        intensity: 12.0,
        radius: 68.0,
        life: 1.5,
        maxLife: 1.5,
      });
    }

    // Chain-detonate Voltaic crystal veins and blast any Vitrix crystals across the crash zone
    detonateCrystalsInRadius(wx, wz, ORBITAL_BLAST_RADIUS, sim as unknown as CrystalSimLike);

    // Shatter props & deal heavy AoE splash to units/buildings (including bases) inside blast radius
    this.destroyPropsInRadius(wx, wz, ORBITAL_CRATER_RADIUS);
    this._applyOrbitalBlastDamage(wx, wz, ORBITAL_BLAST_RADIUS);

    // Sculpt colossal 18.0-radius crater
    sim?.createCrater?.(wx, wz, ORBITAL_CRATER_RADIUS, ORBITAL_CRATER_DEPTH);

    const postCraterY = sim?.map?.getHeightAtWorld ? sim.map.getHeightAtWorld(wx, wz) : groundY - 1.5;

    // Spawn permanent massive 3-piece crashedHulk landmark aligned along +Z = (sin(yaw), cos(yaw))
    const yaw = disaster.entryAngle ?? 0;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const hulk: CrashedHulk = {
      id: this._nextHulkId++,
      tx,
      tz,
      x: wx,
      y: postCraterY,
      z: wz,
      wx,
      wz,
      wy: postCraterY,
      hp: 1200,
      maxHp: 1200,
      scrapped: false,
      salvaged: false,
      yaw,
      createdAt: sim?.time || 0,
      pieces: [
        {
          part: 'crashed_hulk_bow',
          x: clamp(wx + fwdX * 12.5, 4, WORLD_SIZE - 4),
          y: postCraterY - 0.6,
          z: clamp(wz + fwdZ * 12.5, 4, WORLD_SIZE - 4),
          yaw: yaw + 0.08,
          pitch: -0.22,
          roll: 0.14,
          scale: 2.6,
        },
        {
          part: 'crashed_hulk_mid',
          x: wx,
          y: postCraterY - 0.3,
          z: wz,
          yaw,
          pitch: -0.08,
          roll: -0.1,
          scale: 2.6,
        },
        {
          part: 'crashed_hulk_stern',
          x: clamp(wx - fwdX * 13.0, 4, WORLD_SIZE - 4),
          y: postCraterY + 0.4,
          z: clamp(wz - fwdZ * 13.0, 4, WORLD_SIZE - 4),
          yaw: yaw - 0.1,
          pitch: 0.18,
          roll: 0.08,
          scale: 2.6,
        },
      ],
      bridgePos: {
        x: clamp(wx + fwdX * 9.5, 4, WORLD_SIZE - 4),
        y: postCraterY + 0.6,
        z: clamp(wz + fwdZ * 9.5, 4, WORLD_SIZE - 4),
      },
    };
    this.crashedHulks.push(hulk);

    // Seed dense Starfire Vitrix crystal ring around the outer crater rim
    const cs = this._getCrystalSim();
    cs?.seedStarfireRing?.(tx, tz, 9, sim as unknown as Parameters<CrystalSim['seedStarfireRing']>[3]);
    if (sim?.gameMode === 'nomadic_mcv') {
      sim.nomadic?.recordCataclysm?.(DISASTER_TYPES.ORBITAL_CRASH, tx, tz, wx, wz);
    }

    seedHullSalvage(sim, hulk, () => this._nextHulkId++);

    // Spawn 4-6 high-yield Alloy Caches around the crash perimeter
    const cacheCount = this._randInt(4, 6);
    if (sim?.mutators?.caches !== 'off' && typeof sim?.caches?.spawnAlloyCache === 'function') {
      for (let i = 0; i < cacheCount; i++) {
        const ang = yaw + (i / cacheCount) * Math.PI * 2 + this._randRange(-0.22, 0.22);
        const dist = this._randRange(7.5, 12.8);
        const cx = clamp(wx + Math.cos(ang) * dist, 4, WORLD_SIZE - 4);
        const cz = clamp(wz + Math.sin(ang) * dist, 4, WORLD_SIZE - 4);
        const amount = this._randInt(200, 280);
        sim.caches.spawnAlloyCache(cx, cz, {
          amount,
          highYield: true,
          source: 'orbital_crash',
        });
      }
    }

    // Spawn Singularity Core inside the cracked dreadnought bridge
    if (typeof sim?.relics?.spawnRelicAt === 'function') {
      const spawnedRelic = sim.relics.spawnRelicAt(hulk.bridgePos.x, hulk.bridgePos.z, {
        expose: true,
        source: 'orbital_crash',
      });
      if (spawnedRelic) {
        this._emitAudio('relic_alert', { x: hulk.bridgePos.x, z: hulk.bridgePos.z });
        const relicDesc = simText('disaster.orbital_crash.relicAlert');
        this._emitAlert(
          formatSimTextFallback(relicDesc),
          hulk.bridgePos.x,
          hulk.bridgePos.z,
          'relic',
          'relic_detected',
          8.0,
          relicDesc
        );
      }
    }

    const impactPopupDesc = simText('disaster.orbital_crash.impactPopup');
    this._pushPopup(formatSimTextFallback(impactPopupDesc), wx, groundY + 5.0, wz, '#ff9238', 2.8, impactPopupDesc);
  }

  _applyOrbitalBlastDamage(wx: number, wz: number, radius: number): void {
    const sim = this.sim;
    if (!sim) return;
    const baseDmg = 2400;

    applyRadialBlastDamage(sim, wx, wz, radius, baseDmg, {
      unitFalloffSlope: 0.6,
      useEffRadiusForUnitFalloff: true,
      buildingRadiusPad: (b) => Math.max(b.w || 2, b.h || 2) * 0.85,
      buildingFalloffSlope: 0.55,
      buildingDamageMult: 0.92,
      unitMeta: { isDisaster: true },
      buildingMeta: { isDisaster: true },
    });

    if (typeof sim._damageGroundTrafficInRadius === 'function') {
      sim._damageGroundTrafficInRadius(wx, wz, radius + 1.5, baseDmg);
    }
  }

  private _createGlobalDisaster(
    type: DisasterType,
    label: string,
    opts: DisasterTriggerOptions,
    defaultDuration: number,
    pickFocal: () => { x: number; z: number }
  ): ActiveDisasterState {
    const duration =
      typeof opts.duration === 'number' && Number.isFinite(opts.duration)
        ? Math.max(1, opts.duration)
        : defaultDuration;
    const focal =
      typeof opts.wx === 'number' && Number.isFinite(opts.wx) && typeof opts.wz === 'number' && Number.isFinite(opts.wz)
        ? { x: clamp(opts.wx, 12, WORLD_SIZE - 12), z: clamp(opts.wz, 12, WORLD_SIZE - 12) }
        : pickFocal();
    const disaster: ActiveDisasterState = {
      id: this._nextDisasterId++,
      type,
      label,
      textKey: getDisasterTextKeys(type).labelKey,
      phase: 'active',
      duration,
      timeLeft: duration,
      elapsed: 0,
      tx: clamp(Math.floor(focal.x / TILE_SIZE), 0, MAP_SIZE - 1),
      tz: clamp(Math.floor(focal.z / TILE_SIZE), 0, MAP_SIZE - 1),
      wx: focal.x,
      wz: focal.z,
      radius: WORLD_SIZE * 0.5,
      skipCinematic: Boolean(opts.skipCinematic),
    };
    this.activeDisaster = disaster;
    return disaster;
  }

  _startIonStorm(opts: DisasterTriggerOptions = {}) {
    const disaster = this._createGlobalDisaster(
      DISASTER_TYPES.ION_STORM,
      'VITRIX ION STORM',
      opts,
      ION_STORM_DURATION,
      () => this._pickIonFocalSpot()
    );
    const duration = disaster.duration;
    const focal = { x: disaster.wx, z: disaster.wz };
    this.ionStormActive = true;
    this.minimapStatic = true;
    this.skyTint = 'ion';
    this.skyTintIntensity = 1.0;
    this._stormStrikeTimer = 0.55;

    if (this.sim) {
      this.sim.ionStormActive = true;
    }
    const cs = this._getCrystalSim();
    if (cs) {
      cs.voltaicSpreadMult = 2.0;
    }

    this._applyIonStormEntityModifiers();
    this._spawnIonLightning(focal.x, focal.z);
    if (!opts.skipCinematic) {
      this._startCinematic(disaster, {
        subtitle: 'ELECTROMAGNETIC ION STORM ERUPTING — ALL COMMANDS LOCKED',
        focusX: focal.x,
        focusZ: focal.z,
        targetHeight: 52,
        duration: Math.min(duration, ION_CINEMATIC_DURATION),
        revealRadius: 18,
      });
    }
    this._emitAudio('ion_storm', { x: focal.x, z: focal.z });
    const ionDesc = simText('disaster.ion_storm.alert');
    this._emitAlert(formatSimTextFallback(ionDesc), focal.x, focal.z, 'ion_storm', 'ion_storm', 8.0, ionDesc);

    return this.getHudState();
  }

  _applyIonStormEntityModifiers(): void {
    const sim = this.sim;
    if (!sim) return;

    if (Array.isArray(sim.units)) {
      for (let i = 0; i < sim.units.length; i++) {
        const u = sim.units[i];
        if (!u || u.hp <= 0) continue;

        if (u.flying || u.type === 'gunship') {
          if (!u._ionSpeedApplied) {
            u._preStormSpeed = u.speed;
            u._preStormHoverHeight = u.hoverHeight ?? 3.8;
            u.speed = u.speed * 0.55; // -45% speed
            u._ionSpeedApplied = true;
            u.ionGrounded = true;
          }
          const preHover = typeof u._preStormHoverHeight === 'number' ? u._preStormHoverHeight : 3.8;
          const baseHover = Math.max(0.9, preHover * 0.48);
          const jitter = Math.sin((sim.time || 0) * 18.0 + (u.id || i) * 2.1) * 0.24;
          u.hoverHeight = baseHover + jitter;
          u.hoverJitter = jitter;
          u.windRoll = clamp(Math.cos((sim.time || 0) * 13.0 + (u.id || i)) * 0.22, -0.28, 0.28);
          if (sim.map?.getHeightAtWorld) {
            u.y = sim.map.getHeightAtWorld(u.x, u.z) + u.hoverHeight;
          }
        }

        if (u.type === 'swarmer' && u.weapon && !u._ionRangeApplied) {
          u._preStormRange = u.weapon.range;
          u.weapon = { ...u.weapon, range: u.weapon.range * 0.65 }; // -35% sortie range
          u._ionRangeApplied = true;
        }
      }
    }

    if (Array.isArray(sim.buildings)) {
      for (let i = 0; i < sim.buildings.length; i++) {
        const b = sim.buildings[i];
        if (!b || b.hp <= 0) continue;
        if (b.type === 'hive' && b.weapon && !b._ionRangeApplied) {
          b._preStormRange = b.weapon.range;
          b.weapon = { ...b.weapon, range: b.weapon.range * 0.65 }; // -35% sortie range
          b._ionRangeApplied = true;
        }
      }
    }
  }

  _clearIonStormModifiers(): void {
    const sim = this.sim;
    this.ionStormActive = false;
    this.minimapStatic = false;
    if (sim) {
      sim.ionStormActive = false;
      if (Array.isArray(sim.units)) {
        for (let i = 0; i < sim.units.length; i++) {
          const u = sim.units[i];
          if (!u) continue;
          if (u._ionSpeedApplied) {
            if (typeof u._preStormSpeed === 'number' && Number.isFinite(u._preStormSpeed)) u.speed = u._preStormSpeed;
            if (typeof u._preStormHoverHeight === 'number' && Number.isFinite(u._preStormHoverHeight)) {
              u.hoverHeight = u._preStormHoverHeight;
            }
            u._preStormSpeed = undefined;
            u._preStormHoverHeight = undefined;
            u._ionSpeedApplied = undefined;
            u.ionGrounded = false;
            u.hoverJitter = 0;
          }
          if (u._ionRangeApplied && u.weapon) {
            if (typeof u._preStormRange === 'number' && Number.isFinite(u._preStormRange))
              u.weapon = { ...u.weapon, range: u._preStormRange };
            u._preStormRange = undefined;
            u._ionRangeApplied = undefined;
          }
        }
      }
      if (Array.isArray(sim.buildings)) {
        for (let i = 0; i < sim.buildings.length; i++) {
          const b = sim.buildings[i];
          if (!b) continue;
          if (b._ionRangeApplied && b.weapon) {
            if (typeof b._preStormRange === 'number' && Number.isFinite(b._preStormRange))
              b.weapon = { ...b.weapon, range: b._preStormRange };
            b._preStormRange = undefined;
            b._ionRangeApplied = undefined;
          }
        }
      }
    }
    const cs = this._getCrystalSim();
    if (cs) {
      cs.voltaicSpreadMult = 1.0;
    }
  }

  _spawnIonLightning(biasX?: number, biasZ?: number): void {
    const sim = this.sim;
    if (!sim) return;

    let targetX =
      typeof biasX === 'number'
        ? clamp(biasX + this._randRange(-14, 14), 12, WORLD_SIZE - 12)
        : this._randRange(24, WORLD_SIZE - 24);
    let targetZ =
      typeof biasZ === 'number'
        ? clamp(biasZ + this._randRange(-14, 14), 12, WORLD_SIZE - 12)
        : this._randRange(24, WORLD_SIZE - 24);
    let targetBuilding: BuildingState | null = null;
    let targetUnit: UnitState | null = null;

    if (typeof biasX !== 'number') {
      // Prefer tall spires, power plants, radar, or world landmarks
      const tallBuildings = (sim.buildings || []).filter((b) => b && b.hp > 0 && TALL_TARGET_TYPES.has(b.type));
      const rawLandmarks = sim.worldMechanics?.techLandmarks || sim.world?.techLandmarks || [];
      const landmarks = rawLandmarks.filter((l) => l && Number.isFinite(l.x));

      if (tallBuildings.length > 0 && this._rand() < 0.72) {
        targetBuilding = tallBuildings[this._randInt(0, tallBuildings.length - 1)];
        targetX = targetBuilding.x;
        targetZ = targetBuilding.z;
      } else if (landmarks.length > 0 && this._rand() < 0.5) {
        const lm = landmarks[this._randInt(0, landmarks.length - 1)];
        targetX = lm.x;
        targetZ = lm.z;
      } else if (Array.isArray(sim.units) && sim.units.length > 0 && this._rand() < 0.45) {
        targetUnit = sim.units[this._randInt(0, sim.units.length - 1)];
        if (targetUnit && targetUnit.hp > 0) {
          targetX = targetUnit.x;
          targetZ = targetUnit.z;
        } else {
          targetUnit = null;
        }
      }
    }

    const groundY = sim.map?.getHeightAtWorld ? sim.map.getHeightAtWorld(targetX, targetZ) : 0;
    const strikeY = targetBuilding ? groundY + 3.2 : groundY + 0.4;
    const skyY = strikeY + 42.0;
    const skyX = clamp(targetX + this._randRange(-8, 8), 2, WORLD_SIZE - 2);
    const skyZ = clamp(targetZ + this._randRange(-8, 8), 2, WORLD_SIZE - 2);

    // Build jagged main trunk + 2 forked branches
    const trunk: number[][] = [];
    const segs = 7;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const jitter = s === 0 || s === segs ? 0 : (1 - Math.abs(t - 0.5)) * 2.8;
      trunk.push([
        lerp(skyX, targetX, t) + (jitter > 0 ? this._randRange(-jitter, jitter) : 0),
        lerp(skyY, strikeY, t),
        lerp(skyZ, targetZ, t) + (jitter > 0 ? this._randRange(-jitter, jitter) : 0),
      ]);
    }
    const branches: number[][][] = [];
    for (let b = 0; b < 2; b++) {
      const forkIdx = this._randInt(2, 4);
      const startPt = trunk[forkIdx];
      const bx = startPt[0] + this._randRange(-7, 7);
      const by = startPt[1] - this._randRange(8, 14);
      const bz = startPt[2] + this._randRange(-7, 7);
      branches.push([
        startPt,
        [
          lerp(startPt[0], bx, 0.5) + this._randRange(-1.4, 1.4),
          lerp(startPt[1], by, 0.5),
          lerp(startPt[2], bz, 0.5) + this._randRange(-1.4, 1.4),
        ],
        [bx, by, bz],
      ]);
    }

    this.lightningBolts.push({
      id: this._nextBoltId++,
      x: targetX,
      y: strikeY,
      z: targetZ,
      startX: skyX,
      startY: skyY,
      startZ: skyZ,
      trunk,
      branches,
      radius: 3.5,
      life: 0.48,
      maxLife: 0.48,
    });

    // Flash sky & lights
    if (sim.weather) {
      sim.weather.lightningFlash = 1.0;
    }
    if (Array.isArray(sim.lights)) {
      sim.lights.push({
        x: targetX,
        y: strikeY + 4.0,
        z: targetZ,
        r: 0.55,
        g: 0.85,
        b: 1.0,
        intensity: 5.0,
        radius: 18.0,
        life: 0.24,
        maxLife: 0.24,
      });
    }
    if (typeof sim.pushEffect === 'function') {
      sim.pushEffect({
        type: 'emp_zap',
        blastProfile: 'emp_plasma',
        x: targetX,
        y: strikeY + 0.5,
        z: targetZ,
        radius: 3.2,
        shake: 0.28,
        life: 0.5,
        maxLife: 0.5,
      });
    }
    this._emitAudio('ion_thunder', { x: targetX, z: targetZ });

    // Apply arc damage & EMP stun around strike point
    if (targetBuilding && targetBuilding.hp > 0) {
      targetBuilding.empTimer = Math.max(targetBuilding.empTimer || 0, 1.6);
      if (typeof sim.damageBuilding === 'function') {
        sim.damageBuilding(targetBuilding, 32, null, { isDisaster: true });
      } else {
        targetBuilding.hp = Math.max(1, targetBuilding.hp - 32);
      }
    }

    if (Array.isArray(sim.units)) {
      for (let i = sim.units.length - 1; i >= 0; i--) {
        const u = sim.units[i];
        if (!u || u.hp <= 0) continue;
        const d = Math.hypot(u.x - targetX, u.z - targetZ);
        if (d <= 4.0) {
          u.empTimer = Math.max(u.empTimer || 0, 1.5);
          if (typeof sim.damageUnit === 'function') {
            sim.damageUnit(u, 28 * (1 - 0.4 * (d / 4.0)), null, { isDisaster: true });
          } else {
            u.hp = Math.max(0, u.hp - 28 * (1 - 0.4 * (d / 4.0)));
          }
        }
      }
    }
  }

  _startAcidSurge(opts: DisasterTriggerOptions = {}) {
    const disaster = this._createGlobalDisaster(
      DISASTER_TYPES.ACID_SURGE,
      'ACID SEEP SURGE',
      opts,
      ACID_SURGE_DURATION,
      () => this._pickAcidFocalSpot()
    );
    const duration = disaster.duration;
    const focal = { x: disaster.wx, z: disaster.wz };
    this.acidSurgeActive = true;
    this.acidLevelOffset = 0.2;
    this.skyTint = 'acid';
    this.skyTintIntensity = 0.85;
    this._surgePulseTimer = 0.35;

    if (this.sim) {
      this.sim.acidSurgeActive = true;
      this.sim.acidLevelOffset = 0.2;
    }
    this._recalcChitinAcidSurgeUnits();
    const cs = this._getCrystalSim();
    if (cs) {
      cs.hyperBloomMult = 2.4;
    }

    if (!opts.skipCinematic) {
      this._startCinematic(disaster, {
        subtitle: 'ACID SEEP SURGE RISING — ALL COMMANDS LOCKED',
        focusX: focal.x,
        focusZ: focal.z,
        targetHeight: 52,
        duration: Math.min(duration, ACID_CINEMATIC_DURATION),
        revealRadius: 18,
      });
    }
    this._emitAudio('acid_surge', { x: focal.x, z: focal.z });
    const acidDesc = simText('disaster.acid_surge.alert');
    this._emitAlert(formatSimTextFallback(acidDesc), focal.x, focal.z, 'acid_surge', null, 8.0, acidDesc);
    if (this.sim?.gameMode === 'nomadic_mcv') {
      this.sim.nomadic?.recordCataclysm?.(
        DISASTER_TYPES.ACID_SURGE,
        disaster.tx,
        disaster.tz,
        disaster.wx,
        disaster.wz
      );
    }

    return this.getHudState();
  }

  _isTileFloodedByAcidSurge(tx: number, tz: number): boolean {
    const map = this.sim?.map;
    if (!map || !map.inBounds?.(tx, tz)) return false;
    const idx = tz * MAP_SIZE + tx;
    const biome = map.biomes ? map.biomes[idx] : BIOME.DIRT;
    if (biome === BIOME.SEEP) return true;
    if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return false;
    if (biome === BIOME.MARSH) return true;
    const elevation = map.heights ? map.heights[idx] : 0;
    return elevation < this._seepBaseHeight + 0.9;
  }

  _applyAcidSurgeHazards(dt: number): void {
    const sim = this.sim;
    if (!sim || !Array.isArray(sim.units)) return;

    this._acidPopupCooldown = Math.max(0, this._acidPopupCooldown - dt);

    for (let i = sim.units.length - 1; i >= 0; i--) {
      const u = sim.units[i];
      if (!u || u.hp <= 0) continue;
      if (this._isChitinUnit(u)) {
        u.takingAcidSurge = false;
        continue;
      }
      if (u.flying || u.maglev || u.movementClass === 'hover' || u.garrisonedIn) continue;

      const tile = sim.map?.worldToTile
        ? sim.map.worldToTile(u.x, u.z)
        : {
            tx: clamp(Math.floor(u.x / TILE_SIZE), 0, MAP_SIZE - 1),
            tz: clamp(Math.floor(u.z / TILE_SIZE), 0, MAP_SIZE - 1),
          };
      const idx = tile.tz * MAP_SIZE + tile.tx;
      const biome = sim.map?.biomes ? sim.map.biomes[idx] : BIOME.DIRT;
      const elevation = sim.map?.getHeightAtWorld
        ? sim.map.getHeightAtWorld(u.x, u.z)
        : sim.map?.heights
          ? sim.map.heights[idx]
          : 0;

      const inFloodTile =
        biome === BIOME.SEEP ||
        (biome !== BIOME.CONCRETE &&
          biome !== BIOME.ASPHALT &&
          (biome === BIOME.MARSH || elevation < this._seepBaseHeight + 0.9));

      if (!inFloodTile) {
        u.takingAcidSurge = false;
        continue;
      }

      u.takingAcidSurge = true;
      u.takingRad = true;
      const dps = 14.0;
      if (typeof sim.damageUnit === 'function') {
        sim.damageUnit(u, dps * dt, null, { isRadiation: true, isAcidSurge: true });
      } else {
        u.hp = Math.max(0, u.hp - dps * dt);
      }

      if (u.team === (sim.localTeam ?? 0) && this._acidPopupCooldown <= 0) {
        this._acidPopupCooldown = 3.5;
        const floodDesc = simText('disaster.acid_surge.floodPopup');
        this._pushPopup(
          formatSimTextFallback(floodDesc),
          u.x,
          (u.y ?? elevation) + 2.2,
          u.z,
          '#9eff38',
          1.4,
          floodDesc
        );
      }
    }
  }

  _hyperBloomCrystalFields(): number {
    const sim = this.sim;
    const cs = this._getCrystalSim();
    const map = sim?.map;
    if (!cs || !map) return 0;

    const buildingGrid = sim.pathfinder ? sim.pathfinder.buildingGrid || null : null;
    const obstructGrid = sim.crystalObstructGrid || (sim.pathfinder ? sim.pathfinder.propGrid || null : null);
    const moisture = map.moisture;
    const biomes = map.biomes;
    let bloomed = 0;

    // 1. Swell existing crystals near seep/marsh/high-moisture tiles and sprout adjacent roots
    const maxAmt = CRYSTAL_CONFIG?.maxAmount ?? 100;
    for (let tz = 1; tz < MAP_SIZE - 1; tz++) {
      const row = tz * MAP_SIZE;
      for (let tx = 1; tx < MAP_SIZE - 1; tx++) {
        const idx = row + tx;
        const amt = cs.amount[idx];
        const moist = moisture ? moisture[idx] : 0;
        const nearSeep =
          moist >= 0.42 ||
          (biomes &&
            (biomes[idx] === BIOME.MARSH ||
              biomes[idx - 1] === BIOME.SEEP ||
              biomes[idx + 1] === BIOME.SEEP ||
              biomes[idx - MAP_SIZE] === BIOME.SEEP ||
              biomes[idx + MAP_SIZE] === BIOME.SEEP));

        if (!nearSeep) continue;

        if (amt > 0 && cs.variant[idx] !== CRYSTAL_NONE) {
          if (cs.variant[idx] === CRYSTAL_VIRIDIAN) continue;
          const nextAmt = Math.min(maxAmt, amt + 8);
          if (nextAmt !== amt) {
            cs.amount[idx] = nextAmt;
            bloomed++;
          }
          cs.roots[idx] = Math.min(1.0, cs.roots[idx] + 0.25);

          // Try sprouting 1 adjacent tile
          if (this._rand() < 0.35) {
            const dirs = [
              [-1, 0],
              [1, 0],
              [0, -1],
              [0, 1],
            ];
            const [dx, dz] = dirs[this._randInt(0, 3)];
            const nx = tx + dx;
            const nz = tz + dz;
            if (cs.canTileGrowCrystal(nx, nz, buildingGrid, obstructGrid, true)) {
              const nIdx = nz * MAP_SIZE + nx;
              if (cs.amount[nIdx] === 0) {
                const v = cs.variant[idx];
                cs.roots[nIdx] = Math.max(cs.roots[nIdx], 0.72);
                cs.rootVariant[nIdx] = v;
                cs.variant[nIdx] = v;
                cs.amount[nIdx] = 18;
                cs.growthScale[nIdx] = 0.38;
                bloomed++;
              }
            }
          }
        } else if (cs.roots[idx] > 0.2 && cs.canTileGrowCrystal(tx, tz, buildingGrid, obstructGrid, true)) {
          const v = cs.rootVariant[idx];
          if (v && v !== CRYSTAL_VIRIDIAN && this._rand() < 0.15) {
            cs.amount[idx] = 16;
            cs.variant[idx] = v;
            cs.rootVariant[idx] = v;
            cs.growthScale[idx] = 0.38;
            bloomed++;
          }
        }
      }
    }

    // 2. Also pulse seepNodes for immediate visible spore blooms
    if (Array.isArray(map.seepNodes)) {
      for (let i = 0; i < map.seepNodes.length; i++) {
        const node = map.seepNodes[i];
        if (typeof sim.pushEffect === 'function') {
          const w = map.tileToWorld
            ? map.tileToWorld(node.tx, node.tz)
            : { x: (node.tx + 0.5) * TILE_SIZE, z: (node.tz + 0.5) * TILE_SIZE };
          sim.pushEffect({
            type: 'spore_pulse',
            x: w.x,
            y: (map.getHeightAtWorld ? map.getHeightAtWorld(w.x, w.z) : 0) + 0.4,
            z: w.z,
            variant: node.variant || CRYSTAL_VIRIDIAN,
            radius: 7.5,
            life: 1.2,
            maxLife: 1.2,
          });
        }
      }
    }

    if (bloomed > 0) {
      cs.rebuildRenderData();
    }
    return bloomed;
  }

  private _isChitinUnit(u: UnitState | null | undefined): boolean {
    if (!u || !this.sim) return false;
    const team = u.team;
    const ts = Array.isArray(this.sim.teams) ? this.sim.teams[team] : undefined;
    if (ts && typeof ts.faction === 'string') return ts.faction === 'chitin';
    if (typeof this.sim._getTeamFactionId === 'function') {
      return this.sim._getTeamFactionId(team) === 'chitin';
    }
    return false;
  }

  private _recalcChitinAcidSurgeUnits(): void {
    const sim = this.sim;
    if (!sim || !Array.isArray(sim.units) || sim.isNetClient) return;
    const hasRecalc = typeof sim._recalcUnitStats === 'function';
    for (let i = 0; i < sim.units.length; i++) {
      const u = sim.units[i];
      if (!u || u.hp <= 0 || !this._isChitinUnit(u)) continue;
      if (hasRecalc) {
        sim._recalcUnitStats!(u);
      } else {
        const uExt = u as UnitState & { _acidSurgePreMaxHp?: number };
        if (this.acidSurgeActive) {
          if (uExt._acidSurgePreMaxHp === undefined) {
            const oldMax = u.maxHp || u.hp || 100;
            uExt._acidSurgePreMaxHp = oldMax;
            const newMax = Math.round(oldMax * CHITIN_ACID_SURGE_HP_MULT);
            u.maxHp = newMax;
            if (newMax > oldMax) {
              u.hp = Math.min(newMax, u.hp + (newMax - oldMax));
            }
          }
        } else if (uExt._acidSurgePreMaxHp !== undefined) {
          const restoredMax = uExt._acidSurgePreMaxHp;
          uExt._acidSurgePreMaxHp = undefined;
          u.maxHp = restoredMax;
          if (u.hp > restoredMax) u.hp = restoredMax;
        }
      }
    }
  }

  _clearAcidSurgeModifiers(opts: { skipUnitRecalc?: boolean } = {}): void {
    const wasActive = this.acidSurgeActive || Boolean(this.sim?.acidSurgeActive);
    this.acidSurgeActive = false;
    this.acidLevelOffset = 0;
    if (this.sim) {
      this.sim.acidSurgeActive = false;
      this.sim.acidLevelOffset = 0;
      if (Array.isArray(this.sim.units)) {
        for (let i = 0; i < this.sim.units.length; i++) {
          if (this.sim.units[i]) this.sim.units[i].takingAcidSurge = false;
        }
      }
    }
    const cs = this._getCrystalSim();
    if (cs) {
      cs.hyperBloomMult = 1.0;
    }
    if (wasActive && !opts.skipUnitRecalc) {
      this._recalcChitinAcidSurgeUnits();
    }
  }

  _endActiveDisaster(): void {
    const d = this.activeDisaster;
    if (!d) return;

    if (d.type === DISASTER_TYPES.ION_STORM) {
      this._clearIonStormModifiers();
    } else if (d.type === DISASTER_TYPES.ACID_SURGE) {
      this._clearAcidSurgeModifiers();
    }

    this.history.push({
      id: d.id,
      type: d.type,
      endedAt: this.sim?.time || 0,
      tx: d.tx,
      tz: d.tz,
    });
    if (this.history.length > 24) this.history.shift();

    if (this.cinematic && this.cinematic.disasterId === d.id) {
      this.cinematic = null;
    }
    this.activeDisaster = null;
    this.skyTint = 'none';
    this.skyTintIntensity = 0;
    this._netVer++;
  }

  /**
   * Advances active disaster timelines, FX, environmental modifiers, and auto-cadence.
   */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    // Decay transient camera shake impulse
    this.cameraShakeImpulse = Math.max(0, this.cameraShakeImpulse - dt * 2.5);

    if (this.cinematic && this.cinematic.active) {
      this.cinematic.elapsed += dt;
      this.cinematic.timeLeft = Math.max(0, this.cinematic.timeLeft - dt);
      if (this.cinematic.timeLeft <= 0) {
        this.cinematic.active = false;
        this.cinematic = null;
      }
      this._netVer++;
    }

    // Sync mutator mode if lobby/settings changed
    const currentMode = this._resolveMode();
    if (currentMode !== this.mode) {
      this.mode = currentMode;
      this.nextDisasterTimer = this._rollNextDelay(true);
      this._netVer++;
    }

    // Update transient lightning bolts & shockwave domes
    if (this.lightningBolts.length > 0 || this.shockwaves.length > 0) {
      this._netVer++;
    }
    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      const bolt = this.lightningBolts[i];
      bolt.life -= dt;
      if (bolt.life <= 0) this.lightningBolts.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const frac = clamp(1.0 - sw.life / Math.max(0.01, sw.maxLife), 0, 1);
      sw.radius = lerp(2.0, sw.maxRadius, 1 - Math.pow(1 - frac, 2.2));
      if (sw.life <= 0) this.shockwaves.splice(i, 1);
    }

    // Ambient smoke/fire tick on permanent crashed hulks
    const activeHulks = this.crashedHulks.filter((h) => h && !h.scrapped && !h.salvaged);
    if (activeHulks.length > 0 && typeof this.sim?.pushEffect === 'function') {
      this._wreckSmokeTimer -= dt;
      if (this._wreckSmokeTimer <= 0) {
        this._wreckSmokeTimer = 1.6;
        const h = activeHulks[this._randInt(0, activeHulks.length - 1)];
        const fx = (h.wx ?? h.x) + this._randRange(-3.2, 3.2);
        const fz = (h.wz ?? h.z) + this._randRange(-3.2, 3.2);
        this.sim.pushEffect({
          type: 'explosion',
          blastProfile: 'fuel_thermobaric',
          x: fx,
          y: (h.wy ?? h.y ?? 0) + 0.9,
          z: fz,
          radius: 1.8,
          big: false,
          shake: 0,
          life: 0.9,
          maxLife: 0.9,
        });
        this._emitAudio('wreckage_fire', { x: fx, z: fz });
      }
    }

    // Advance active disaster
    const d = this.activeDisaster;
    if (d) {
      this._netVer++;
      const previous = fieldProgress(d);
      d.elapsed += dt;
      d.timeLeft = Math.max(0, d.timeLeft - dt);

      if (d.type === DISASTER_TYPES.METEOR_SHOWER || d.type === DISASTER_TYPES.GRAVITY_VORTEX) {
        this.skyTintIntensity = Math.min(1, d.timeLeft / 1.6);
        const advance = d.type === DISASTER_TYPES.METEOR_SHOWER ? advanceMeteors : advanceHole;
        advance(this.sim, d, previous, (kind, x, z) => this._emitAudio(kind, { x, z, big: true }));
        if (d.timeLeft <= 0) this._endActiveDisaster();
      } else if (d.type === DISASTER_TYPES.ORBITAL_CRASH) {
        if (d.phase === 'warning') {
          const warnFrac = 1.0 - d.timeLeft / Math.max(0.01, d.warningDuration || ORBITAL_WARNING_DURATION);
          this.skyTint = 'reentry';
          this.skyTintIntensity = clamp(0.35 + warnFrac * 0.65, 0, 1);

          if (!d.reentryCueSent && d.timeLeft <= 4.0) {
            d.reentryCueSent = true;
            this._emitAudio('orbital_reentry', { x: d.wx, z: d.wz, radius: d.radius });
          }

          if (d.timeLeft <= 0) {
            this._enterOrbitalImpactPhase(d);
          }
        } else if (d.phase === 'impact') {
          const impactDur = d.impactDuration ?? ORBITAL_IMPACT_DURATION;
          this.skyTint = 'reentry';
          this.skyTintIntensity = clamp(d.timeLeft / Math.max(0.01, impactDur), 0.15, 1.0);

          if (!d.impactTriggered && d.elapsed < ORBITAL_TOUCHDOWN_TIME) {
            const rawProg = clamp(d.elapsed / ORBITAL_TOUCHDOWN_TIME, 0, 1);
            const fallProgress = Math.pow(rawProg, 1.35);
            if (d.corridorStart && d.corridorEnd) {
              const dx = d.corridorEnd.x - d.corridorStart.x;
              const dz = d.corridorEnd.z - d.corridorStart.z;
              const dy = d.corridorEnd.y - d.corridorStart.y;
              const shipYaw = Math.atan2(dx, dz);
              const shipPitch = Math.atan2(-dy, Math.max(1, Math.hypot(dx, dz)));
              const fx = lerp(d.corridorStart.x, d.corridorEnd.x, fallProgress);
              const fy = lerp(d.corridorStart.y, d.corridorEnd.y + 1.2, fallProgress);
              const fz = lerp(d.corridorStart.z, d.corridorEnd.z, fallProgress);
              d.freighterPos = {
                x: fx,
                y: fy,
                z: fz,
                yaw: shipYaw,
                pitch: shipPitch,
                roll: 0.14 + Math.sin(d.elapsed * 4.2) * 0.08,
                scale: 5.5,
                progress: rawProg,
                dirX: dx,
                dirY: dy,
                dirZ: dz,
              };
              if (this.cinematic && this.cinematic.active && this.cinematic.disasterId === d.id) {
                const trackFrac = clamp(0.45 + 0.55 * fallProgress, 0, 1);
                this.cinematic.focusX = lerp(d.corridorStart.x, d.corridorEnd.x, trackFrac);
                this.cinematic.focusZ = lerp(d.corridorStart.z, d.corridorEnd.z, trackFrac);
              }
              if (
                Array.isArray(this.sim?.lights) &&
                Math.floor((d.elapsed - dt) / 0.3) !== Math.floor(d.elapsed / 0.3)
              ) {
                this.sim.lights.push({
                  x: fx,
                  y: fy,
                  z: fz,
                  r: 1.0,
                  g: 0.55,
                  b: 0.16,
                  intensity: 7.5,
                  radius: 42.0,
                  life: 0.35,
                  maxLife: 0.35,
                });
              }
              if (
                typeof this.sim?.pushEffect === 'function' &&
                Math.floor((d.elapsed - dt) / 0.45) !== Math.floor(d.elapsed / 0.45)
              ) {
                this.sim.pushEffect({
                  type: 'explosion',
                  blastProfile: 'fuel_thermobaric',
                  x: fx + (this._rand() - 0.5) * 8.0,
                  y: fy + (this._rand() - 0.5) * 4.0,
                  z: fz + (this._rand() - 0.5) * 8.0,
                  radius: 4.5,
                  big: false,
                  life: 0.85,
                  maxLife: 0.85,
                });
              }
            }
          }

          if (!d.impactTriggered && d.elapsed >= ORBITAL_TOUCHDOWN_TIME) {
            if (this.cinematic && this.cinematic.active && this.cinematic.disasterId === d.id) {
              this.cinematic.focusX = d.wx;
              this.cinematic.focusZ = d.wz;
            }
            this._executeOrbitalImpact(d);
          }
          if (!d.aftershockSent && d.elapsed >= ORBITAL_AFTERSHOCK_TIME) {
            d.aftershockSent = true;
            // Stage 3 camera shake: secondary reactor breach aftershock + shockwave
            this._addCameraShake(1.25);
            this._emitAudio('orbital_aftershock', { x: d.wx, z: d.wz, radius: 14, big: true });
            this.shockwaves.push({
              id: this._nextShockwaveId++,
              x: d.wx,
              y: (d.groundY ?? 0) + 0.5,
              z: d.wz,
              radius: 2.0,
              maxRadius: 28.0,
              life: 1.8,
              maxLife: 1.8,
              colorCore: '#fff0cc',
              colorRim: '#ff4e22',
            });
            if (typeof this.sim?.pushEffect === 'function') {
              this.sim.pushEffect({
                type: 'explosion',
                blastProfile: 'orbital_impact',
                x: d.wx,
                y: (d.groundY ?? 0) + 2.2,
                z: d.wz,
                radius: 11.0,
                big: true,
                shake: 1.1,
                life: 1.4,
                maxLife: 1.4,
              });
            }
            if (Array.isArray(this.sim?.lights)) {
              this.sim.lights.push({
                x: d.wx,
                y: (d.groundY ?? 0) + 8.0,
                z: d.wz,
                r: 1.0,
                g: 0.52,
                b: 0.22,
                intensity: 9.0,
                radius: 48.0,
                life: 1.1,
                maxLife: 1.1,
              });
            }
          }

          if (d.timeLeft <= 0) {
            if (!d.impactTriggered) this._executeOrbitalImpact(d);
            this._endActiveDisaster();
          }
        }
      } else if (d.type === DISASTER_TYPES.ION_STORM) {
        this.skyTint = 'ion';
        this.skyTintIntensity = clamp(Math.min(1.0, d.timeLeft / 4.0), 0.25, 1.0);
        this._applyIonStormEntityModifiers();

        this._stormStrikeTimer -= dt;
        if (this._stormStrikeTimer <= 0) {
          const inIntro = Boolean(this.cinematic && this.cinematic.active && this.cinematic.disasterId === d.id);
          this._stormStrikeTimer = inIntro ? 0.95 : this._randRange(2.2, 3.8);
          this._spawnIonLightning(inIntro ? d.wx : undefined, inIntro ? d.wz : undefined);
        }

        if (d.timeLeft <= 0) {
          this._endActiveDisaster();
        }
      } else if (d.type === DISASTER_TYPES.ACID_SURGE) {
        this.skyTint = 'acid';
        this.skyTintIntensity = clamp(Math.min(1.0, d.timeLeft / 5.0), 0.25, 1.0);
        const surgeRamp = clamp(0.2 + (d.elapsed / 2.4) * 0.8, 0.2, 1.0);
        this.acidLevelOffset = surgeRamp;
        if (this.sim) this.sim.acidLevelOffset = surgeRamp;

        this._applyAcidSurgeHazards(dt);

        this._surgePulseTimer -= dt;
        if (this._surgePulseTimer <= 0) {
          this._surgePulseTimer = 1.5;
          this._hyperBloomCrystalFields();
        }

        if (d.timeLeft <= 0) {
          this._endActiveDisaster();
        }
      }
      return;
    }

    // Auto-disaster cadence countdown when idle and enabled (suppressed in Siege Protocol where WaveSurvivalSystem schedules beats)
    const nomadicCataclysmBlocked =
      this.sim?.gameMode === 'nomadic_mcv' && this.sim?.nomadic?.isCreepingCataclysmEnabled?.() === false;
    if (
      this.sim?.gameMode !== 'siege_protocol' &&
      !nomadicCataclysmBlocked &&
      this.mode !== 'off' &&
      Number.isFinite(this.nextDisasterTimer)
    ) {
      this.nextDisasterTimer -= dt;
      if (this.nextDisasterTimer <= 0) {
        const nextType = this._pickAutoDisasterType();
        this.triggerDisaster(nextType);
        this.nextDisasterTimer = this._rollNextDelay(false);
      }
    }
  }

  getUnitSpeedMult(unit: UnitState | null | undefined): number {
    if (this.ionStormActive && unit && (unit.flying || unit.type === 'gunship') && !unit._ionSpeedApplied) {
      return 0.55;
    }
    return 1.0;
  }

  getSortieRangeMult(entity: UnitState | BuildingState | null | undefined): number {
    if (this.ionStormActive && (entity?.type === 'hive' || entity?.type === 'swarmer') && !entity._ionRangeApplied) {
      return 0.65;
    }
    return 1.0;
  }

  getHudState() {
    const d = this.activeDisaster;
    return {
      mode: this.mode,
      nextDisasterIn: Number.isFinite(this.nextDisasterTimer) ? Math.max(0, this.nextDisasterTimer) : null,
      active: d
        ? {
            id: d.id,
            type: d.type,
            label: d.label || getDisasterDefaultLabel(d.type),
            textKey: d.textKey || getDisasterTextKeys(d.type).labelKey,
            phase: d.phase,
            timeLeft: d.timeLeft,
            duration: d.duration,
            progress: clamp(1.0 - d.timeLeft / Math.max(0.01, d.duration), 0, 1),
            tx: d.tx,
            tz: d.tz,
            wx: d.wx,
            wz: d.wz,
            radius: d.radius,
          }
        : null,
      ionStormActive: this.ionStormActive,
      acidSurgeActive: this.acidSurgeActive,
      acidLevelOffset: this.acidLevelOffset,
      skyTint: this.skyTint,
      minimapStatic: this.minimapStatic,
      cinematic: this.cinematic ? { ...this.cinematic } : null,
      crashedHulkCount: this.crashedHulks.length,
    };
  }

  getVisualState() {
    const d = this.activeDisaster;
    const isOrbitalWarning = d && d.type === DISASTER_TYPES.ORBITAL_CRASH && d.phase === 'warning';
    const isOrbitalImpact = d && d.type === DISASTER_TYPES.ORBITAL_CRASH && d.phase === 'impact';

    return {
      skyTint: this.skyTint,
      skyTintIntensity: this.skyTintIntensity,
      reentryActive: this.skyTint === 'reentry',
      ionStormActive: this.ionStormActive,
      acidSurgeActive: this.acidSurgeActive,
      acidLevelOffset: this.acidLevelOffset,
      minimapStatic: this.minimapStatic,
      cameraShakeImpulse: this.cameraShakeImpulse,
      cinematic: this.cinematic ? { ...this.cinematic } : null,
      activeDisaster: d
        ? {
            id: d.id,
            type: d.type,
            phase: d.phase,
            timeLeft: d.timeLeft,
            duration: d.duration,
            tx: d.tx,
            tz: d.tz,
            wx: d.wx,
            wz: d.wz,
            radius: d.radius,
          }
        : null,
      warningReticle: isOrbitalWarning
        ? {
            tx: d.tx,
            tz: d.tz,
            wx: d.wx,
            wz: d.wz,
            radius: d.radius,
            timeLeft: d.timeLeft,
            duration: d.warningDuration ?? ORBITAL_WARNING_DURATION,
            corridorStart: d.corridorStart ? { ...d.corridorStart } : null,
            corridorEnd: d.corridorEnd ? { ...d.corridorEnd } : null,
          }
        : null,
      freighterPos: isOrbitalImpact && d.freighterPos ? { ...d.freighterPos } : null,
      shockwaves: this.shockwaves.map((sw) => ({ ...sw })),
      crashedHulks: this.crashedHulks.map((h) => normalizeCrashedHulk(h)),
      lightningBolts: this.lightningBolts.map((b) => ({
        ...b,
        trunk: b.trunk.map((pt) => [...pt]),
        branches: b.branches.map((br) => br.map((pt) => [...pt])),
      })),
    };
  }

  serialize() {
    return {
      mode: this.mode,
      ionStormBias: this.ionStormBias,
      rngState: this.rng?.state ?? 1337,
      nextDisasterTimer: Number.isFinite(this.nextDisasterTimer) ? this.nextDisasterTimer : null,
      activeDisaster: this.activeDisaster
        ? (JSON.parse(JSON.stringify(this.activeDisaster)) as ActiveDisasterState)
        : null,
      skyTint: this.skyTint,
      skyTintIntensity: this.skyTintIntensity,
      ionStormActive: this.ionStormActive,
      acidSurgeActive: this.acidSurgeActive,
      acidLevelOffset: this.acidLevelOffset,
      minimapStatic: this.minimapStatic,
      crashedHulks: this.crashedHulks.map((h) => normalizeCrashedHulk(h)),
      history: this.history.map((h) => ({ ...h })),
      nextDisasterId: this._nextDisasterId,
      nextHulkId: this._nextHulkId,
      lastAutoType: this._lastAutoType,
      stormStrikeTimer: this._stormStrikeTimer,
      surgePulseTimer: this._surgePulseTimer,
      cinematic: this.cinematic ? { ...this.cinematic } : null,
    };
  }

  restore(
    data:
      | {
          mode?: DisasterMode;
          ionStormBias?: string | number | boolean | null;
          rngState?: number;
          nextDisasterTimer?: number | null;
          activeDisaster?: ActiveDisasterState | null;
          skyTint?: string;
          skyTintIntensity?: number;
          ionStormActive?: boolean;
          acidSurgeActive?: boolean;
          acidLevelOffset?: number;
          minimapStatic?: boolean;
          crashedHulks?: CrashedHulk[];
          history?: DisasterHistoryEntry[];
          nextDisasterId?: number;
          nextHulkId?: number;
          lastAutoType?: DisasterType | null;
          stormStrikeTimer?: number;
          surgePulseTimer?: number;
          cinematic?: DisasterCinematicState | null;
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;

    this._clearIonStormModifiers();
    this._clearAcidSurgeModifiers({ skipUnitRecalc: true });

    this.mode = data.mode || this._resolveMode();
    this.ionStormBias = data.ionStormBias !== undefined ? data.ionStormBias : this._resolveIonStormBias();
    if (typeof data.rngState === 'number' && Number.isFinite(data.rngState) && this.rng) {
      this.rng.state = data.rngState >>> 0;
    }
    this.nextDisasterTimer =
      typeof data.nextDisasterTimer === 'number' && Number.isFinite(data.nextDisasterTimer)
        ? data.nextDisasterTimer
        : data.nextDisasterTimer === null || this.mode === 'off'
          ? Infinity
          : this._rollNextDelay(true);
    this.activeDisaster = hydrateActiveDisaster(data.activeDisaster, true);
    this._applyEnvironmentFields(data);
    this.crashedHulks = Array.isArray(data.crashedHulks) ? data.crashedHulks.map((h) => normalizeCrashedHulk(h)) : [];
    this.history = Array.isArray(data.history) ? data.history.map((h) => ({ ...h })) : [];
    this._nextDisasterId = data.nextDisasterId || (this.activeDisaster?.id ? this.activeDisaster.id + 1 : 1);
    this._nextHulkId = data.nextHulkId || this.crashedHulks.length + 1;
    for (const h of this.crashedHulks) seedHullSalvage(this.sim, h, () => this._nextHulkId++);
    this._lastAutoType = data.lastAutoType || null;
    this._stormStrikeTimer =
      typeof data.stormStrikeTimer === 'number' && Number.isFinite(data.stormStrikeTimer) ? data.stormStrikeTimer : 1.0;
    this._surgePulseTimer =
      typeof data.surgePulseTimer === 'number' && Number.isFinite(data.surgePulseTimer) ? data.surgePulseTimer : 1.0;
    this.cinematic = hydrateDisasterCinematic(data.cinematic);
    this.lightningBolts = [];
    this.shockwaves = [];

    this._syncExternalDisasterState();
    if (this.ionStormActive) {
      this._applyIonStormEntityModifiers();
    }
    this._netVer++;
    return true;
  }

  private _applyEnvironmentFields(data: {
    skyTint?: string;
    skyTintIntensity?: number;
    ionStormActive?: boolean;
    acidSurgeActive?: boolean;
    acidLevelOffset?: number;
    minimapStatic?: boolean;
  }): void {
    this.skyTint = data.skyTint || 'none';
    this.skyTintIntensity =
      typeof data.skyTintIntensity === 'number' && Number.isFinite(data.skyTintIntensity) ? data.skyTintIntensity : 0;
    this.ionStormActive = Boolean(data.ionStormActive);
    this.acidSurgeActive = Boolean(data.acidSurgeActive);
    this.acidLevelOffset =
      typeof data.acidLevelOffset === 'number' && Number.isFinite(data.acidLevelOffset) ? data.acidLevelOffset : 0;
    this.minimapStatic = Boolean(data.minimapStatic);
  }

  private _syncExternalDisasterState(): void {
    if (this.sim) {
      this.sim.ionStormActive = this.ionStormActive;
      this.sim.acidSurgeActive = this.acidSurgeActive;
      this.sim.acidLevelOffset = this.acidLevelOffset;
    }
    const cs = this._getCrystalSim();
    if (cs) {
      cs.voltaicSpreadMult = this.ionStormActive ? 2.0 : 1.0;
      cs.hyperBloomMult = this.acidSurgeActive ? 2.4 : 1.0;
    }
  }

  markNetDirty(): void {
    this._netVer++;
  }

  packNet() {
    const d = this.activeDisaster;
    return {
      mode: this.mode,
      ionStormBias: this.ionStormBias,
      skyTint: this.skyTint,
      skyTintIntensity: Math.round(this.skyTintIntensity * 100) / 100,
      ionStormActive: this.ionStormActive,
      acidSurgeActive: this.acidSurgeActive,
      acidLevelOffset: this.acidLevelOffset,
      minimapStatic: this.minimapStatic,
      activeDisaster: d
        ? {
            id: d.id,
            type: d.type,
            textKey: d.textKey || getDisasterTextKeys(d.type).labelKey,
            phase: d.phase,
            timeLeft: Math.round(d.timeLeft * 100) / 100,
            duration: d.duration,
            tx: d.tx,
            tz: d.tz,
            wx: Math.round(d.wx * 10) / 10,
            wz: Math.round(d.wz * 10) / 10,
            radius: d.radius,
            corridorStart: d.corridorStart,
            corridorEnd: d.corridorEnd,
            freighterPos: d.freighterPos,
          }
        : null,
      crashedHulks: this.crashedHulks.map((h) => normalizeCrashedHulk(h)),
      lightningBolts: this.lightningBolts.map((b) => ({
        id: b.id,
        x: b.x,
        y: b.y,
        z: b.z,
        startX: b.startX,
        startY: b.startY,
        startZ: b.startZ,
        trunk: b.trunk,
        branches: b.branches,
        life: b.life,
        maxLife: b.maxLife,
      })),
      shockwaves: this.shockwaves.map((s) => ({
        id: s.id,
        x: s.x,
        y: s.y,
        z: s.z,
        radius: s.radius,
        maxRadius: s.maxRadius,
        life: s.life,
        maxLife: s.maxLife,
      })),
      cinematic: this.cinematic
        ? {
            active: this.cinematic.active,
            disasterId: this.cinematic.disasterId,
            type: this.cinematic.type,
            labelKey: this.cinematic.labelKey || getDisasterTextKeys(this.cinematic.type).labelKey,
            subtitleKey: this.cinematic.subtitleKey || getDisasterTextKeys(this.cinematic.type).subtitleKey,
            phase: this.cinematic.phase,
            focusX: this.cinematic.focusX,
            focusZ: this.cinematic.focusZ,
            targetHeight: this.cinematic.targetHeight,
            elapsed: this.cinematic.elapsed,
            duration: this.cinematic.duration,
            timeLeft: this.cinematic.timeLeft,
            revealRadius: this.cinematic.revealRadius,
          }
        : null,
    };
  }

  applyNet(
    data:
      | {
          mode?: DisasterMode;
          ionStormBias?: string | number | boolean | null;
          skyTint?: string;
          skyTintIntensity?: number;
          ionStormActive?: boolean;
          acidSurgeActive?: boolean;
          acidLevelOffset?: number;
          minimapStatic?: boolean;
          activeDisaster?: ActiveDisasterState | null;
          crashedHulks?: CrashedHulk[];
          lightningBolts?: LightningBolt[];
          shockwaves?: ShockwaveEntry[];
          cinematic?: DisasterCinematicState | null;
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    this.mode = data.mode || this.mode;
    if (data.ionStormBias !== undefined) {
      this.ionStormBias = data.ionStormBias;
    }
    this._applyEnvironmentFields(data);
    this.activeDisaster = hydrateActiveDisaster(data.activeDisaster, false);
    this.cinematic = hydrateDisasterCinematic(data.cinematic);

    if (Array.isArray(data.crashedHulks)) {
      this.crashedHulks = data.crashedHulks.map((h) => normalizeCrashedHulk(h));
    }
    if (Array.isArray(data.lightningBolts)) {
      this.lightningBolts = data.lightningBolts.map((b) => ({ ...b }));
    }
    if (Array.isArray(data.shockwaves)) {
      this.shockwaves = data.shockwaves.map((s) => ({ ...s }));
    }

    this._syncExternalDisasterState();
    this._netVer++;
    return true;
  }
}
