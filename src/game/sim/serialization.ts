/**
 * Full simulation save-state serialization and restoration.
 */

import { restorePathRequests, savePathRequests } from './pathRequests.js';
import { copyObject } from './copyObject.js';
import { movementHeight } from './movementHeight.js';
import { copySupportState, applySupportState, copyDrone, type SupportState } from './supportState.js';
import { exportFogMemory, importFogMemory, type FogMemorySnapshot } from '../fogMemory.js';
import { restoreCommanders, saveCommanders, type SavedCommander } from '../ai/commanderState.js';
import { TILE_SIZE, MAP_SIZE, clamp } from '../../engine/math.js';
import {
  BASE_STORAGE,
  BASE_ALLOY_STORAGE,
  BUILDINGS,
  resolveBuildingDef,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSuperweaponRaceConfig,
  normalizeGauntletConfig,
  normalizeGameModeId,
  normalizeSiegeConfig,
} from '../config.js';
import type { CraterMineEntry, PhotonicLinkEntry, ScrapCrateEntry, SlagPoolEntry } from './factionMechanics.js';
import { FogOfWar } from '../fogOfWar.js';
import {
  MAPGEN_VERSION,
  type GuardPost,
  type MatchModeAndSystemFields,
  type SiegeRole,
  type SimVisionReveal,
  type TeamState,
  type UnitState,
} from '../types.js';
import { MonolithSiegeSystem } from '../monolithSiegeSystem.js';
import { NomadicSystem } from '../nomadicSystem.js';
import { SuperweaponModeSystem } from '../superweaponMode.js';
import { TacticalGauntletSystem } from '../tacticalGauntletSystem.js';
import { versionMismatchError } from '../versionRefusal.js';
import { CRYSTAL_VIRIDIAN, getCrystalMaxAmount, type PublishedCrystalTiles } from '../crystalSim.js';
import { MUTATOR_DEFAULTS } from '../expansionConfig.js';
import { WaveSurvivalSystem } from '../waveSurvivalSystem.js';
import { decodeBase64, encodeBase64 } from '../storageManager.js';
import {
  captureUnitGrid,
  createAiControllersForSim,
  insertPropIntoHash,
  packModeConfigFields,
  restoreUnitGrid,
} from './simHelpers.js';
import type {
  SimActiveSwarm,
  SimBuildingState,
  SimOrbitalSat,
  SimProjectile,
  SimQueueItem,
  SimRepairDrone,
  SimRubblePile,
  SimScrapField,
  SimStats,
  SimUnitRepairDrone,
  SimWaveSurvivalSystem,
  SimWreckage,
  Simulation,
} from '../simulation.js';
import { createTeamState, restoreTeamUpkeep } from './economy.js';
import { publishInfluenceField } from './textureChanges.js';
import { HARV_STATE, SALVAGER_STATE } from './harvesters.js';
import { VALID_STANCES, restoreWaypoints, serializeWaypoints } from './commands.js';
import { restoreLaunchingRocket } from './buildingsAndPowers.js';
import { packAirlift, restoreAirlift, type AirliftState } from './airlift.js';
import {
  applySimCampaignState,
  captureSimCampaignState,
  type CampaignCheckpointSimLike,
  type SerializedCampaignSimState,
} from '../campaign/checkpoints.js';

type SavedTeamProcessingFields = Partial<
  Pick<
    TeamState,
    | 'rawVtx'
    | 'rawVtxCap'
    | 'vtxProcessCap'
    | 'vtxProcessRate'
    | 'vtxPurityMult'
    | 'rawScrap'
    | 'rawScrapCap'
    | 'scrapProcessCap'
    | 'scrapProcessRate'
    | 'scrapPurityMult'
  >
>;

interface SavedTeamState extends SavedTeamProcessingFields {
  id?: number;
  name?: string;
  faction?: string;
  colorIndex?: number;
  allianceTeam?: number;
  isHuman?: boolean;
  isAI?: boolean;
  isWaveDirector?: boolean;
  siegeRole?: SiegeRole;
  difficulty?: string;
  aiDifficulty?: string;
  credits?: number;
  alloy?: number;
  upkeepPerMinute?: number;
  upkeepShortfallSec?: number;
  baseStorage?: number;
  baseAlloyStorage?: number;
  defeated?: boolean;
  surrendered?: boolean;
  research?: string[];
  readyBuilding?: string | null;
  readyBuildingFree?: boolean;
  trainerRoundRobin?: Record<string, number>;
  readyFromAI?: boolean;
  readyPaidCredits?: number;
  readyPaidAlloy?: number;
  alloyIncome?: number;
  alloyDrain?: number;
  activeBuild?: SimQueueItem | null;
  queues?: {
    building?: SimQueueItem[];
    droid?: SimQueueItem[];
    vehicle?: SimQueueItem[];
    research?: SimQueueItem[];
  };
  powerCooldowns?: {
    recon_sweep?: number;
    emp_shockwave?: number;
    catalyst_strike?: number;
  };
  stats?: Partial<SimStats>;
}

interface SavedBuildingState {
  temporal?: Partial<
    Pick<Simulation['buildings'][number], '_prevHp' | '_cultivateAccum' | 'processingActive' | 'shieldRegenDelay'>
  >;
  id: number;
  type: string;
  team: number;
  tx: number;
  tz: number;
  hp: number;
  maxHp?: number;
  constructing?: boolean;
  buildDuration?: number;
  buildProgress?: number;
  paidCredits?: number | null;
  paidAlloy?: number | null;
  droneMax?: number;
  droneReserve?: number;
  droneDeployed?: number;
  poweredOff?: boolean;
  repairing?: boolean;
  selfRepairCooldown?: number;
  selfRepairActive?: boolean;
  selfRepairDrones?: number;
  selfRepairDronesMax?: number;
  dispatchCooldown?: number;
  rallyPoint?: { x: number; z: number } | null;
  turretYaw?: number;
  cooldown?: number;
  charge?: number;
  kills?: number;
  wallTier?: number;
  wallMask?: number;
  gateOpen?: number;
  yardTier?: number;
  upgradingTier?: number;
  upgradeProgress?: number;
  rocketStage?: string;
  rocketProgress?: number;
  rocketTimer?: number;
  rocketDuration?: number;
  flightCount?: number;
  catchCarriageY?: number;
  catchArmClose?: number;
  missionPhase?: string;
  upgradePaidCredits?: number;
  upgradePaidAlloy?: number;
  baseMaxHp?: number | null;
  packing?: boolean;
  packProgress?: number;
  packDuration?: number;
  deployHpRatio?: number | null;
  rallyCustomized?: boolean;
  shieldHp?: number;
  maxShieldHp?: number;
  empTimer?: number;
  sleeperState?: string;
  stealthed?: boolean;
  ambushShotsRemaining?: number;
  furnaceStacks?: number;
  harmonicTier?: number;
  siphonPower?: number;
  freezeTimer?: number;
  armorFractureTimer?: number;
}

type SavedFactionUnitFields = Partial<
  Pick<
    UnitState,
    | 'shieldHp'
    | 'maxShieldHp'
    | 'shieldRegenDelay'
    | 'takingRad'
    | 'scrapTier'
    | 'corrosionStacks'
    | 'corrosionTimer'
    | 'anchored'
    | 'anchorProgress'
    | 'cloaked'
    | 'stealthed'
    | 'cloakTimer'
    | 'leapCooldown'
    | 'harpoonCooldown'
    | 'harpoonedTimer'
    | 'harpoonedById'
    | 'bountyTimer'
    | 'thermalMarkTimer'
    | 'preyMarkTimer'
    | 'burnTimer'
    | 'burnDps'
    | 'morphTargetType'
    | 'morphProgress'
    | 'packedBuildingType'
    | 'mirageDecoyCooldown'
    | 'isDecoy'
    | 'decoyTimer'
    | 'decoyOwnerId'
    | 'isBroodling'
    | 'broodlingTimer'
    | 'canCrossWater'
  >
> & { anchorTarget?: boolean };

interface SavedUnitState extends SavedFactionUnitFields {
  support?: SupportState;
  temporal?: Partial<
    Pick<
      Simulation['units'][number],
      | '_prevHp'
      | '_pendingGarrisonId'
      | '_bioHealTimer'
      | '_lastArrivedTick'
      | '_blockedSec'
      | '_blockedRepathAt'
      | '_lastHitTick'
      | '_lastHitType'
      | '_lastHitDirX'
      | '_lastHitDirZ'
      | 'sparkTimer'
      | 'pounceCooldown'
      | 'shieldRegenDelay'
    >
  >;
  airlift?: AirliftState;
  popCost?: number;
  id: number;
  type: string;
  team: number;
  x: number;
  y?: number;
  z: number;
  yaw?: number;
  turretYaw?: number;
  hp: number;
  maxHp?: number;
  droneMax?: number;
  droneReserve?: number;
  droneDeployed?: number;
  selfRepairCooldown?: number;
  selfRepairActive?: boolean;
  selfRepairDrones?: number;
  selfRepairDronesMax?: number;
  cargo?: number;
  cargoValue?: number;
  cargoViridian?: number;
  cargoVoltaic?: number;
  cargoVariant?: number;
  kills?: number;
  veterancy?: number;
  vetXp?: number;
  stance?: string;
  state?: string;
  targetScrapId?: number | null;
  targetSmelterId?: number | null;
  targetCrystal?: { tx: number; tz: number } | null;
  harvestAnchor?: { tx: number; tz: number } | null;
  targetRefineryId?: number | null;
  attackTargetId?: number | string | null;
  engineerTargetId?: number | null;
  attackMove?: boolean;
  yardTier?: number;
  moveTarget?: { x: number; z: number } | null;
  waypoints?: Array<Record<string, unknown>>;
  path?: Array<{ x: number; z: number }>;
  harvestAccum?: number;
  unloadTimer?: number;
  vx?: number;
  vz?: number;
  stuckTimer?: number;
  blockedGridCurrent?: boolean;
  pathBlocked?: boolean;
  pathBlockedReason?: string;
  lastDistToWaypoint?: number;
  cooldown?: number;
  patrolPoints?: Array<{ x: number; z: number }>;
  patrolIndex?: number;
  overshield?: number;
  overshieldTimer?: number;
  towingTargetId?: number | null;
  towingTargetKind?: string | null;
  cargoStarfire?: number;
  empTimer?: number;
  guardAnchor?: GuardPost | null;
  engagedTargetId?: number | null;
  attackPropId?: number | null;
  xp?: number;
  firingRevealTimer?: number;
  cryoChillTimer?: number;
  exposedTimer?: number;
}

interface SavedSalvageNode {
  id: number;
  owner?: number;
  captureTeam?: number;
  captureProgress?: number;
}

interface SavedCrater {
  wx?: number;
  wz?: number;
  time?: number;
  x?: number;
  z?: number;
  radius?: number;
  depth?: number;
}

export const SAVE_VERSION = 1;

/**
 * Pure check of a saved simulation snapshot (`serializeState()` output). Throws a plain,
 * player-facing error if it cannot be restored on this build. Call it before replacing a running
 * simulation; `restoreState` runs it again as a backstop.
 */
export function validateSavedSnapshot(rawSnap: unknown, expectedMapgen: number = MAPGEN_VERSION): void {
  if (!rawSnap || typeof rawSnap !== 'object') {
    throw new Error('This save file is damaged and cannot be loaded.');
  }
  const snap = rawSnap as { v?: unknown; mapgenVersion?: unknown };
  if (snap.v !== SAVE_VERSION) {
    throw versionMismatchError('save', snap.v, SAVE_VERSION, 'save format version');
  }
  if (snap.mapgenVersion !== expectedMapgen) {
    throw versionMismatchError('save', snap.mapgenVersion, expectedMapgen);
  }
}

/**
 * Pure check of a full saved-match payload (`{ v, mapgenVersion, sim, matchConfig }` as written by
 * the game's save slots and autosave). Validates the outer stamp, the inner snapshot, and that the
 * two agree, so a bad save is refused before anything in the running match is replaced.
 */
export function validateSavedMatchPayload(rawSaved: unknown, expectedMapgen: number = MAPGEN_VERSION): void {
  const saved = rawSaved as { v?: unknown; mapgenVersion?: unknown; sim?: unknown; matchConfig?: unknown } | null;
  if (!saved || typeof saved !== 'object' || saved.v !== 1 || !saved.sim || !saved.matchConfig) {
    throw new Error('This save file is damaged and cannot be loaded.');
  }
  const innerMapgen = (saved.sim as { mapgenVersion?: unknown }).mapgenVersion;
  const outerMapgen = saved.mapgenVersion ?? innerMapgen;
  if (outerMapgen !== expectedMapgen) {
    throw versionMismatchError('save', outerMapgen, expectedMapgen);
  }
  if (innerMapgen !== outerMapgen) {
    throw versionMismatchError('save', innerMapgen, expectedMapgen);
  }
  validateSavedSnapshot(saved.sim, expectedMapgen);
}

interface SavedSnapshot extends MatchModeAndSystemFields {
  v?: number;
  mapgenVersion?: number;
  rngState?: number;
  ambientRngState?: number;
  time?: number;
  tick?: number;
  nextEntityId?: number;
  winner?: number | null;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  gameOver?: boolean;
  teams?: SavedTeamState[];
  buildings?: SavedBuildingState[];
  units?: SavedUnitState[];
  commanders?: SavedCommander[];
  pathRequests?: ReturnType<typeof savePathRequests>;
  recentLosses?: Simulation['_recentLosses'];
  projectiles?: SimProjectile[];
  activeSwarms?: SimActiveSwarm[];
  repairDrones?: SimRepairDrone[];
  unitRepairDrones?: SimUnitRepairDrone[];
  salvageNodes?: SavedSalvageNode[];
  scrapFields?: SimScrapField[];
  nextScrapFieldId?: number;
  seepReserves?: number[];
  seepMaxReserves?: number[];
  destroyedPropIds?: number[];
  structuralBreakups?: Simulation['structuralBreakups'];
  rubblePiles?: SimRubblePile[];
  wreckage?: SimWreckage[];
  craters?: SavedCrater[];
  crystals?: number[];
  crystalState?: Record<string, unknown> | null;
  orbitalSats?: Array<Partial<SimOrbitalSat>>;
  dayNight?: Record<string, unknown> | null;
  weather?: Record<string, unknown> | null;
  explored?: string;
  teamFogsExplored?: string[];
  visionReveals?: SimVisionReveal[];
  reconZones?: Array<{
    team: number;
    x: number;
    z: number;
    tx: number;
    tz: number;
    radiusTiles: number;
    life: number;
    maxLife: number;
  }>;
  mutators?: Record<string, unknown> | null;
  /** Per-team last-seen state of rule objects under fog (#61); absent in older saves. */
  fogMemory?: FogMemorySnapshot;
  slagPools?: SlagPoolEntry[];
  photonicLinks?: PhotonicLinkEntry[];
  scrapCrates?: ScrapCrateEntry[];
  craterMines?: CraterMineEntry[];
  nextFactionMechId?: number;
  campaign?: SerializedCampaignSimState | null;
}

interface FactionMechCollectionsHost {
  slagPools?: SlagPoolEntry[];
  photonicLinks?: PhotonicLinkEntry[];
  scrapCrates?: ScrapCrateEntry[];
  craterMines?: CraterMineEntry[];
  _nextFactionMechId?: number;
}

/**
 * In-memory playback keyframe: a structural copy of the simulation object graph, including AI
 * controller state and every team's fog, which `serializeState` does not carry. Keyframes are
 * never saved or sent; they exist so a replay seek restores exactly the state continuous play
 * reached at that tick.
 *
 * - The map is restored in place: `sim.map`, `pathfinder.map`, the crystal sim and the renderer
 *   all hold the one live map, and its height queries close over its own arrays.
 * - Array buffers and objects that did not change since the previous keyframe of the same
 *   simulation are shared between keyframes (most of the map, props and road tiles never change
 *   after generation). Shared parts are only ever read: restore copies out of them.
 * - Render data rebuilt from other state (crystal instances and textures, fog textures, crystal
 *   world-position caches) is not captured; restore keeps the live arrays and rebuilds them. A
 *   rebuild must leave what the simulation reads as it was: see `crystalTiles` and `unitGrid`.
 */
export interface SimKeyframe {
  readonly kind: 'sim-keyframe';
  readonly tick: number;
  readonly graph: Record<string, unknown>;
  readonly fogMemory: FogMemorySnapshot;
  readonly crystalTiles: PublishedCrystalTiles | null;
  readonly unitGrid: Int32Array;
  /** Path of each value left out -> the marker that stands for it in `graph`. */
  readonly transients: Readonly<Record<string, object>>;
  readonly campaign?: SerializedCampaignSimState | null;
}

export interface CloneSimGraphOptions {
  /** Values to leave out, each mapped to the marker object that stands in for it. */
  skip?: ReadonlyMap<unknown, object>;
  /** Copies an array buffer; defaults to `buffer.slice(0)`. May return a shared, read-only copy. */
  copyBuffer?: (buffer: ArrayBuffer) => ArrayBuffer;
  /**
   * Source object -> its copy in an earlier clone. A new copy whose fields are all identical to
   * that earlier copy's is dropped and the earlier copy is shared instead; the map is updated.
   */
  reuse?: WeakMap<object, object>;
}

function sameShallow(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b)) return false;
    return a.buffer === b.buffer && a.byteOffset === b.byteOffset && a.byteLength === b.byteLength;
  }
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    if (a.length !== bb.length) return false;
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], bb[i])) return false;
    return true;
  }
  if (a instanceof Map) {
    const bm = b as Map<unknown, unknown>;
    if (a.size !== bm.size) return false;
    const ib = bm.entries();
    for (const [k, v] of a) {
      const n = ib.next().value as [unknown, unknown];
      if (!Object.is(k, n[0]) || !Object.is(v, n[1])) return false;
    }
    return true;
  }
  if (a instanceof Set) {
    const bs = b as Set<unknown>;
    if (a.size !== bs.size) return false;
    const ib = bs.values();
    for (const v of a) if (!Object.is(v, ib.next().value)) return false;
    return true;
  }
  if (a instanceof Date) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i] || !Object.is(ra[ka[i]], rb[kb[i]])) return false;
  }
  return true;
}

type ViewCtor = new (buffer: ArrayBuffer, byteOffset: number, length: number) => ArrayBufferView;

/**
 * Deep-copies an object graph, keeping prototypes, shared references and cycles. Typed arrays
 * that view the same buffer still view one (copied) buffer. Functions are kept by reference.
 * `memo` may pre-map source objects to existing targets (restore uses it to point back-references
 * at the live simulation and map).
 */
export function cloneSimGraph<T>(
  value: T,
  memo: Map<unknown, unknown> = new Map(),
  opts: CloneSimGraphOptions = {}
): T {
  const copyBuffer = opts.copyBuffer || ((b: ArrayBuffer) => b.slice(0));
  const reuse = opts.reuse;
  // `walk` and `copy` recurse into each other; the holder lets each name the other.
  const fns: { walk: (v: unknown) => unknown; copy: (v: object) => unknown } = {
    walk: (v) => v,
    copy: (v) => v,
  };
  fns.walk = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') return v;
    const hit = memo.get(v);
    if (hit !== undefined) return hit;
    const marker = opts.skip?.get(v);
    if (marker) return marker;
    const c = fns.copy(v);
    if (reuse && !(v instanceof ArrayBuffer)) {
      // A copy identical field by field to the earlier one is shared. Members of a cycle never
      // match (they hold the new, in-progress copy), so only finished subtrees are shared.
      const prev = reuse.get(v);
      if (prev && prev !== c && sameShallow(c, prev)) {
        memo.set(v, prev);
        return prev;
      }
      reuse.set(v, c as object);
    }
    return c;
  };
  const walk = (v: unknown): unknown => fns.walk(v);
  fns.copy = (v: object): unknown => {
    if (v instanceof ArrayBuffer) {
      const c = copyBuffer(v);
      memo.set(v, c);
      return c;
    }
    if (ArrayBuffer.isView(v)) {
      const buf = walk(v.buffer) as ArrayBuffer;
      const c =
        v instanceof DataView
          ? new DataView(buf, v.byteOffset, v.byteLength)
          : new (v.constructor as ViewCtor)(buf, v.byteOffset, (v as unknown as { length: number }).length);
      memo.set(v, c);
      return c;
    }
    if (Array.isArray(v)) {
      const c: unknown[] = new Array(v.length);
      memo.set(v, c);
      for (let i = 0; i < v.length; i++) c[i] = walk(v[i]);
      return c;
    }
    if (v instanceof Map) {
      const c = new Map();
      memo.set(v, c);
      for (const [k, x] of v) c.set(walk(k), walk(x));
      return c;
    }
    if (v instanceof Set) {
      const c = new Set();
      memo.set(v, c);
      for (const x of v) c.add(walk(x));
      return c;
    }
    if (v instanceof Date) {
      const c = new Date(v.getTime());
      memo.set(v, c);
      return c;
    }
    const c = copyObject(v as Record<string, unknown>);
    memo.set(v, c);
    for (const k of Object.keys(c)) {
      const x = c[k];
      if (x !== null && typeof x === 'object') c[k] = walk(x);
    }
    return c;
  };
  return walk(value) as T;
}

function buffersEqual(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const n4 = a.byteLength >> 2;
  const a32 = new Int32Array(a, 0, n4);
  const b32 = new Int32Array(b, 0, n4);
  for (let i = 0; i < n4; i++) if (a32[i] !== b32[i]) return false;
  const a8 = new Uint8Array(a);
  const b8 = new Uint8Array(b);
  for (let i = n4 << 2; i < a.byteLength; i++) if (a8[i] !== b8[i]) return false;
  return true;
}

/** Per simulation: source buffer -> the copy the last keyframe took of it. */
const keyframeBufferCopies = new WeakMap<object, WeakMap<ArrayBuffer, ArrayBuffer>>();
/** Per simulation: source object -> the copy the last keyframe took of it (see `reuse`). */
const keyframeObjectCopies = new WeakMap<object, WeakMap<object, object>>();

/** `[path, owner, key]` for every derived render field a keyframe leaves out. */
function keyframeTransientFields(sim: Simulation): Array<[string, Record<string, unknown>, string]> {
  const out: Array<[string, Record<string, unknown>, string]> = [];
  const s = sim as unknown as Record<string, unknown>;
  for (const k of [
    '_unitGridCells',
    '_unitGridGroundCells',
    '_unitGridAirCells',
    '_unitGridDirtyCells',
    '_bldGridCells',
    '_bldGridDirtyCells',
    '_propHash',
    '_infSourcesCache',
    '_exitApronGrid',
    '_strTargetCache',
    '_repairDroneTargetCounts',
    '_onlineTrainersBuf',
    '_aoeUnitsPool',
    '_aoeBuildingsPool',
    '_yardCounts',
  ]) {
    if (s[k] && typeof s[k] === 'object') out.push([`sim.${k}`, s, k]);
  }
  const cs = s.crystalSim as Record<string, unknown> | null | undefined;
  if (cs && typeof cs === 'object') {
    for (const k of [
      '_instanceBuffer',
      'instanceData',
      'rootTexData',
      'activeCrystalTiles',
      '_rowActiveCounts',
      '_crystalWorldX',
      '_crystalWorldY',
      '_crystalWorldZ',
    ]) {
      if (cs[k] && typeof cs[k] === 'object') out.push([`crystalSim.${k}`, cs, k]);
    }
  }
  const fogs: Array<[string, unknown]> = [['fog', s.fog]];
  const teamFogs = (s.teamFogs as unknown[] | undefined) || [];
  teamFogs.forEach((f, i) => fogs.push([`teamFogs.${i}`, f]));
  for (const [path, f] of fogs) {
    if (!f || typeof f !== 'object') continue;
    const fog = f as Record<string, unknown>;
    for (const k of ['texData', 'texData32']) {
      if (fog[k] && typeof fog[k] === 'object') out.push([`${path}.${k}`, fog, k]);
    }
  }
  return out;
}

type PlainRecord = Record<string, unknown>;

/** Plain arrays and plain or class objects; typed arrays, buffers, maps, sets and dates are values. */
function isRestorableContainer(v: unknown): v is PlainRecord | unknown[] {
  if (v === null || typeof v !== 'object') return false;
  if (Array.isArray(v)) return true;
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return false;
  if (v instanceof Map || v instanceof Set || v instanceof Date || v instanceof RegExp) return false;
  return true;
}

function sameIdentityKey(kv: unknown, lv: unknown): boolean {
  if (!isRestorableContainer(kv) || !isRestorableContainer(lv) || Array.isArray(kv) || Array.isArray(lv)) return true;
  for (const key of ['id', 'propId']) {
    const a = (kv as PlainRecord)[key];
    const b = (lv as PlainRecord)[key];
    if ((a !== undefined || b !== undefined) && a !== b) return false;
  }
  return true;
}

/**
 * Pair every keyframe container with the live one at the same place (arrays of equal length,
 * elements with the same id, objects of the same prototype), so the restore keeps the live
 * objects. Render holders captured at map load (prop batches, signage, lights) keep following.
 */
function pairInPlace(kv: unknown, lv: unknown, memo: Map<unknown, unknown>): void {
  if (!isRestorableContainer(kv) || !isRestorableContainer(lv) || memo.has(kv)) return;
  if (Array.isArray(kv) !== Array.isArray(lv)) return;
  if (Array.isArray(kv)) {
    const la = lv as unknown[];
    if (kv.length !== la.length) return;
    memo.set(kv, lv);
    for (let i = 0; i < kv.length; i++) {
      if (sameIdentityKey(kv[i], la[i])) pairInPlace(kv[i], la[i], memo);
    }
    return;
  }
  if (Object.getPrototypeOf(kv) !== Object.getPrototypeOf(lv)) return;
  memo.set(kv, lv);
  const ko = kv as PlainRecord;
  const lo = lv as PlainRecord;
  for (const key of Object.keys(ko)) {
    if (typeof ko[key] !== 'function') pairInPlace(ko[key], lo[key], memo);
  }
}

/**
 * Restore `kf` into the live object `live` in place: typed arrays are written into the live
 * arrays (closures over them keep working), functions stay, containers paired by `pairInPlace`
 * are restored field by field, and every other field gets a fresh copy.
 */
function restoreObjectInPlace(live: PlainRecord, kf: PlainRecord, memo: Map<unknown, unknown>): void {
  // The caller may already map kf to live; pair from the root down either way.
  if (memo.get(kf) === live) memo.delete(kf);
  pairInPlace(kf, live, memo);
  const done = new Set<unknown>();
  const restore = (lo: PlainRecord | unknown[], ko: PlainRecord | unknown[]): void => {
    if (done.has(lo)) return;
    done.add(lo);
    const l = lo as PlainRecord;
    const k = ko as PlainRecord;
    for (const key of Object.keys(k)) {
      const kv = k[key];
      const lv = l[key];
      if (typeof kv === 'function') continue;
      if (
        ArrayBuffer.isView(kv) &&
        !(kv instanceof DataView) &&
        ArrayBuffer.isView(lv) &&
        lv.constructor === kv.constructor &&
        (lv as unknown as { length: number }).length === (kv as unknown as { length: number }).length
      ) {
        (lv as unknown as { set: (src: ArrayBufferView) => void }).set(kv);
        memo.set(kv, lv);
        const whole = (x: ArrayBufferView) => x.byteOffset === 0 && x.byteLength === x.buffer.byteLength;
        if (whole(kv) && whole(lv) && !memo.has(kv.buffer)) memo.set(kv.buffer, lv.buffer);
        continue;
      }
      const paired = isRestorableContainer(kv) ? memo.get(kv) : undefined;
      if (paired !== undefined && paired === lv && isRestorableContainer(lv)) {
        restore(lv, kv as PlainRecord | unknown[]);
        continue;
      }
      l[key] = cloneSimGraph(kv, memo);
    }
    if (!Array.isArray(lo)) {
      for (const key of Object.keys(l)) {
        if (!(key in k) && typeof l[key] !== 'function') delete l[key];
      }
    }
  };
  restore(live, kf);
}

/** Fields whose name ends in "version" on these objects are render cache keys; restore bumps them. */
function collectVersionHolders(sim: Simulation): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [sim as unknown as Record<string, unknown>];
  const s = sim as unknown as Record<string, unknown>;
  for (const key of ['fog', 'crystalSim']) {
    const o = s[key];
    if (o && typeof o === 'object') out.push(o as Record<string, unknown>);
  }
  const fogs = (s.teamFogs as unknown[] | undefined) || [];
  for (const f of fogs) if (f && typeof f === 'object') out.push(f as Record<string, unknown>);
  return out;
}

function readVersionMax(holders: Array<Record<string, unknown>>): number {
  let max = 0;
  for (const h of holders) {
    for (const k of Object.keys(h)) {
      if (/version$/i.test(k) && typeof h[k] === 'number' && Number.isFinite(h[k] as number)) {
        max = Math.max(max, h[k] as number);
      }
    }
  }
  return max;
}

/**
 * The simulation also keeps results that stay valid until `_influenceVersion` or `terrainVersion`
 * changes, and some of them (furnace stacks, a depot's supply area) are older than the state they
 * were read from. Continuous play goes on using them after this tick, so they must stay valid when
 * a restore moves the counters on from `influence` and `terrain`.
 */
function keepSimCachesValid(sim: Simulation, influence: number, terrain: number): void {
  const move = (owner: object | null | undefined, key: string, from: number, to: number) => {
    const o = owner as Record<string, unknown> | null | undefined;
    if (o && o[key] === from) o[key] = to;
  };
  move(sim.strategy, '_adjCacheInfVer', influence, sim._influenceVersion);
  move(sim.strategy, '_furnaceSyncInfVer', influence, sim._influenceVersion);
  move(sim.hazards, '_geoTapCacheInfVer', influence, sim._influenceVersion);
  for (const b of sim.buildings) move(b, '_infVer', influence, sim._influenceVersion);
  for (const c of sim.groundTraffic) move(c, '_hVer', terrain, sim.terrainVersion);
  for (const c of sim.civilians) move(c, '_hVer', terrain, sim.terrainVersion);
}

export const serializationMethods = {
  /** Capture an in-memory playback keyframe (see `SimKeyframe`). */
  captureKeyframe(this: Simulation): SimKeyframe {
    const steps = this.captureKeyframeSteps();
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
    }
  },

  /**
   * The same capture in pieces, so playback can spread it over frames. The simulation must not
   * step between the first piece and the last.
   */
  *captureKeyframeSteps(this: Simulation): Generator<void, SimKeyframe> {
    this.pathfinder.clearOldSearches();
    let copies = keyframeBufferCopies.get(this);
    if (!copies) {
      copies = new WeakMap();
      keyframeBufferCopies.set(this, copies);
    }
    const shared = copies;
    const copyBuffer = (src: ArrayBuffer): ArrayBuffer => {
      const prev = shared.get(src);
      if (prev && buffersEqual(prev, src)) return prev;
      const c = src.slice(0);
      shared.set(src, c);
      return c;
    };
    const skip = new Map<unknown, object>();
    const transients: Record<string, object> = {};
    for (const [path, owner, key] of keyframeTransientFields(this)) {
      const marker = skip.get(owner[key]) || Object.freeze({ keyframeTransient: path });
      skip.set(owner[key], marker);
      transients[path] = marker;
    }
    let reuse = keyframeObjectCopies.get(this);
    if (!reuse) {
      reuse = new WeakMap();
      keyframeObjectCopies.set(this, reuse);
    }
    const graph: Record<string, unknown> = {};
    const memo = new Map<unknown, unknown>([[this, graph]]);
    const self = this as unknown as Record<string, unknown>;
    const opts = { skip, copyBuffer, reuse };
    for (const k of Object.keys(self)) {
      // The AI teams and the map hold most of the state: copy their parts one at a time first.
      if (k === 'aiControllers' || k === 'map') {
        for (const part of Object.values((self[k] as object | null) || {})) {
          cloneSimGraph(part, memo, opts);
          yield;
        }
      }
      graph[k] = cloneSimGraph(self[k], memo, opts);
      yield;
    }
    const campaign = captureSimCampaignState(this as unknown as CampaignCheckpointSimLike);
    return {
      kind: 'sim-keyframe',
      tick: this.tick,
      graph,
      fogMemory: cloneSimGraph(exportFogMemory(this)),
      crystalTiles: this.crystalSim?.capturePublishedTiles() ?? null,
      unitGrid: captureUnitGrid(this),
      transients,
      ...(campaign ? { campaign } : {}),
    };
  },

  /**
   * Restore a keyframe in place: the simulation and its map keep their identity (the renderer,
   * HUD, input, pathfinder and crystal sim hold them), every other field is replaced by a fresh
   * copy of the keyframe's, derived render data is rebuilt, and render caches are told
   * everything changed.
   */
  restoreKeyframe(this: Simulation, kf: SimKeyframe): boolean {
    if (!kf || kf.kind !== 'sim-keyframe' || !kf.graph) return false;
    const self = this as unknown as Record<string, unknown>;
    const prevVersion = readVersionMax(collectVersionHolders(this));
    const liveTransients = new Map<string, unknown>(
      keyframeTransientFields(this).map(([path, owner, key]) => [path, owner[key]])
    );
    const memo = new Map<unknown, unknown>([[kf.graph, this]]);
    // Values left out of the keyframe resolve to the live ones, wherever they are referenced.
    for (const [path, marker] of Object.entries(kf.transients || {})) {
      if (liveTransients.has(path)) memo.set(marker, liveTransients.get(path));
    }

    // The map first, in place, so every other holder resolves to the live map and its arrays.
    const liveMap = self.map as Record<string, unknown> | null | undefined;
    const kfMap = kf.graph.map as Record<string, unknown> | null | undefined;
    if (liveMap && kfMap && typeof liveMap === 'object' && typeof kfMap === 'object') {
      memo.set(kfMap, liveMap);
      restoreObjectInPlace(liveMap, kfMap, memo);
    }

    const next: Record<string, unknown> = {};
    for (const k of Object.keys(kf.graph)) next[k] = cloneSimGraph(kf.graph[k], memo);
    for (const k of Object.keys(self)) {
      if (!(k in next)) delete self[k];
    }
    Object.assign(self, next);
    // The map changed under the pathfinder. Its grid version belongs to the match, so keep that.
    this.pathfinder.forgetSearches?.();
    importFogMemory(this, cloneSimGraph(kf.fogMemory));
    if (kf.campaign) {
      applySimCampaignState(this as unknown as CampaignCheckpointSimLike, kf.campaign);
    }

    // The crystal world-position caches hold heights; recompute them against the restored map.
    const cs = this.crystalSim as unknown as Record<string, unknown> | null;
    if (cs) {
      for (const k of ['_crystalWorldX', '_crystalWorldY', '_crystalWorldZ']) {
        const arr = cs[k];
        if (arr instanceof Float32Array) arr.fill(NaN);
      }
    }
    // The ambient-city unit mask is cleared through a module-level dirty list that belongs to the
    // timeline that ran last; make the next update clear the whole mask instead.
    delete self._ambientMaskSimRef;

    // Reset and rebuild transient spatial hashes and caches skipped by captureKeyframe.
    restoreUnitGrid(this, kf.unitGrid);

    if (Array.isArray(this._bldGridCells)) {
      for (let i = 0; i < this._bldGridCells.length; i++) {
        this._bldGridCells[i].length = 0;
      }
      this._bldGridDirtyCells.length = 0;
    }
    this._bldSpatialBuiltVer = -1;
    this._bldSpatialBuiltLen = -1;
    this._ensureBuildingSpatialGrid();

    if (this._propHash instanceof Map) {
      this._propHash.clear();
      for (let i = 0; i < this.destructibleProps.length; i++) {
        const p = this.destructibleProps[i];
        if (p) insertPropIntoHash(this._propHash, p);
      }
    }

    if (Array.isArray(this._infSourcesCache)) {
      this._infSourcesCache.fill(undefined);
    }
    this._exitApronBuiltVer = -1;
    this._exitApronBuiltLen = -1;
    this._strTargetCache?.clear();
    this._repairDroneTargetCounts?.clear();
    this._aoeUnitsPoolDepth = 0;
    this._aoeBuildingsPoolDepth = 0;
    for (let i = 0; i < (this._aoeUnitsPool?.length || 0); i++) this._aoeUnitsPool[i].length = 0;
    for (let i = 0; i < (this._aoeBuildingsPool?.length || 0); i++) this._aoeBuildingsPool[i].length = 0;
    this._ensureCrystalObstructGrid();
    for (const sys of [
      this.relics,
      this.caches,
      this.worldMechanics,
      this.disasters,
      this.sleepers,
      this.hazards,
      this.strategy,
      this.monolithSiege,
      this.waveSurvival,
      this.nomadic,
      this.doomsday,
      this.tacticalGauntlet,
    ]) {
      (sys as { markNetDirty?: () => void } | null | undefined)?.markNetDirty?.();
    }

    // Render caches compare these counters by value; move every one past both timelines.
    const bump = Math.max(prevVersion, readVersionMax(collectVersionHolders(this))) + 1;
    const { _influenceVersion: influence, terrainVersion: terrain } = this;
    for (const h of collectVersionHolders(this)) {
      for (const k of Object.keys(h)) {
        if (/version$/i.test(k) && typeof h[k] === 'number') h[k] = bump;
      }
    }
    this.fog?.syncTexData?.();
    for (const f of (this.teamFogs || []) as Array<{ syncTexData?: () => void } | null>) f?.syncTexData?.();
    if (kf.crystalTiles) this.crystalSim?.rebuildRestoredRenderData(kf.crystalTiles);
    publishInfluenceField(this);
    self.propsDirty = true;
    self._minimapDirty = true;
    this.terrainFullDirty = true;
    this._mergeTerrainDirtyBounds(0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
    keepSimCachesValid(this, influence, terrain);
    return true;
  },

  serializeState(this: Simulation): Record<string, unknown> {
    const teams = this.teams.map((t, idx) => ({
      id: t.id,
      name: t.name,
      faction: t.faction,
      colorIndex: t.colorIndex,
      allianceTeam: t.allianceTeam,
      isHuman: Boolean(t.isHuman),
      isAI: !t.isHuman && !t.isWaveDirector,
      ...(t.isWaveDirector ? { isWaveDirector: true } : {}),
      ...(t.siegeRole ? { siegeRole: t.siegeRole } : {}),
      difficulty: t.difficulty,
      aiDifficulty: t.difficulty,
      credits: t.credits,
      alloy: t.alloy,
      upkeepPerMinute: t.upkeepPerMinute,
      upkeepShortfallSec: t.upkeepShortfallSec,
      rawVtx: t.rawVtx ?? 0,
      rawVtxCap: t.rawVtxCap ?? 0,
      vtxProcessCap: t.vtxProcessCap ?? 0,
      vtxProcessRate: t.vtxProcessRate ?? 0,
      vtxPurityMult: t.vtxPurityMult ?? 1.0,
      rawScrap: t.rawScrap ?? 0,
      rawScrapCap: t.rawScrapCap ?? 0,
      scrapProcessCap: t.scrapProcessCap ?? 0,
      scrapProcessRate: t.scrapProcessRate ?? 0,
      scrapPurityMult: t.scrapPurityMult ?? 1.0,
      baseStorage: t.baseStorage || BASE_STORAGE,
      baseAlloyStorage: t.baseAlloyStorage || BASE_ALLOY_STORAGE,
      defeated: Boolean(t.defeated),
      surrendered: Boolean(t.surrendered),
      research: Array.from(t.research || []),
      readyBuilding: t.readyBuilding || null,
      readyBuildingFree: Boolean(t.readyBuildingFree),
      trainerRoundRobin: { ...t._trainerRoundRobin },
      readyFromAI: t._readyFromAI,
      readyPaidCredits: t._readyPaidCredits,
      readyPaidAlloy: t._readyPaidAlloy,
      alloyIncome: t.alloyIncome,
      alloyDrain: t.alloyDrain,
      activeBuild: t.queues?.building?.[0] ? { ...t.queues.building[0] } : null,
      queues: {
        building: (t.queues?.building || []).map((q) => ({ ...q })),
        droid: (t.queues?.droid || []).map((q) => ({ ...q })),
        vehicle: (t.queues?.vehicle || []).map((q) => ({ ...q })),
        research: (t.queues?.research || []).map((q) => ({ ...q })),
      },
      powerCooldowns: { ...(t.powerCooldowns || {}) },
      stats: { ...(this.stats[idx] || {}) },
    }));

    const buildings: Array<Record<string, unknown>> = [];
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0) continue;
      buildings.push({
        id: b.id,
        type: b.type,
        team: b.team,
        tx: b.tx,
        temporal: {
          _prevHp: b._prevHp,
          _cultivateAccum: b._cultivateAccum,
          processingActive: b.processingActive,
          shieldRegenDelay: b.shieldRegenDelay,
        },
        tz: b.tz,
        hp: b.hp,
        maxHp: b.maxHp,
        constructing: Boolean(b.constructing),
        buildDuration: b.buildDuration || 6,
        buildProgress: b.buildProgress ?? b.buildAnim ?? 1.0,
        paidCredits: b._paidCredits ?? null,
        paidAlloy: b._paidAlloy ?? null,
        droneMax: b.droneMax || 0,
        droneReserve: b.droneReserve || 0,
        droneDeployed: b.droneDeployed || 0,
        poweredOff: Boolean(b.poweredOff),
        repairing: Boolean(b.repairing),
        selfRepairCooldown: b.selfRepairCooldown || 0,
        selfRepairActive: Boolean(b.selfRepairActive),
        dispatchCooldown: b.dispatchCooldown || 0,
        rallyPoint: b.rallyPoint ? { x: b.rallyPoint.x, z: b.rallyPoint.z } : null,
        queue: null,
        trainingProgress: 0,
        turretYaw: b.turretYaw ?? 0,
        cooldown: b.cooldown || 0,
        charge: b.charge || 0,
        kills: b.kills || 0,
        wallTier: b.wallTier || 1,
        wallMask: b.wallMask || 0,
        gateOpen: b.gateOpen || 0,
        yardTier: b.yardTier || 1,
        upgradingTier: b.upgradingTier || 0,
        upgradeProgress: b.upgradeProgress || 0,
        rocketStage: b.rocketStage || (b.type === 'launchpad' ? 'empty' : undefined),
        rocketProgress: b.rocketProgress || 0,
        rocketTimer: b.rocketTimer || 0,
        rocketDuration: b.rocketDuration || 0,
        flightCount: b.type === 'launchpad' ? b.flightCount || 0 : undefined,
        catchCarriageY: b.type === 'launchpad' ? (b.catchCarriageY ?? 2.2) : undefined,
        catchArmClose: b.type === 'launchpad' ? (b.catchArmClose ?? 0.25) : undefined,
        missionPhase: b.type === 'launchpad' ? b.missionPhase || '' : undefined,
        upgradePaidCredits: b._upgradePaidCredits || 0,
        upgradePaidAlloy: b._upgradePaidAlloy || 0,
        baseMaxHp: b._baseMaxHp || null,
        packing: Boolean(b.packing),
        packProgress: b.packProgress || 0,
        packDuration: b.packDuration || 3.0,
        deployHpRatio: b._deployHpRatio ?? null,
        rallyCustomized: Boolean(b.rallyCustomized),
        shieldHp: b.shieldHp !== undefined ? b.shieldHp : undefined,
        maxShieldHp: b.maxShieldHp !== undefined ? b.maxShieldHp : b.shieldMaxHp,
        empTimer: b.empTimer || 0,
        sleeperState: b.sleeperState,
        stealthed: b.stealthed,
        ambushShotsRemaining: b.ambushShotsRemaining,
        ...(b.furnaceStacks !== undefined ? { furnaceStacks: b.furnaceStacks } : {}),
        ...(b.harmonicTier !== undefined ? { harmonicTier: b.harmonicTier } : {}),
        ...(b.siphonPower !== undefined ? { siphonPower: b.siphonPower } : {}),
        ...(b.freezeTimer !== undefined ? { freezeTimer: b.freezeTimer } : {}),
        ...(b.armorFractureTimer !== undefined ? { armorFractureTimer: b.armorFractureTimer } : {}),
      });
    }

    const units: Array<Record<string, unknown>> = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;
      const airlift = packAirlift(u);
      units.push({
        ...(airlift ? { airlift } : {}),
        support: copySupportState(u),
        temporal: {
          _prevHp: u._prevHp,
          _pendingGarrisonId: u._pendingGarrisonId,
          _bioHealTimer: u._bioHealTimer,
          _lastArrivedTick: u._lastArrivedTick,
          _blockedSec: u._blockedSec,
          _blockedRepathAt: u._blockedRepathAt,
          _lastHitTick: u._lastHitTick,
          _lastHitType: u._lastHitType,
          _lastHitDirX: u._lastHitDirX,
          _lastHitDirZ: u._lastHitDirZ,
          sparkTimer: u.sparkTimer,
          pounceCooldown: u.pounceCooldown,
          shieldRegenDelay: u.shieldRegenDelay,
        },
        popCost: u.popCost,
        id: u.id,
        type: u.type,
        team: u.team,
        x: u.x,
        y: u.y,
        z: u.z,
        yaw: u.yaw,
        turretYaw: u.turretYaw ?? u.yaw,
        hp: u.hp,
        maxHp: u.maxHp,
        droneMax: u.droneMax || 0,
        droneReserve: u.droneReserve || 0,
        droneDeployed: u.droneDeployed || 0,
        selfRepairCooldown: u.selfRepairCooldown || 0,
        selfRepairActive: Boolean(u.selfRepairActive),
        selfRepairDrones: u.selfRepairDrones ?? 0,
        selfRepairDronesMax: u.selfRepairDronesMax ?? 0,
        cargo: u.cargo || 0,
        cargoValue: u.cargoValue || 0,
        cargoViridian: u.cargoViridian || 0,
        cargoVoltaic: u.cargoVoltaic || 0,
        cargoVariant: u.cargoVariant || 0,
        kills: u.kills || 0,
        veterancy: u.vetRank || 0,
        vetXp: u.vetXp || 0,
        stance: u.stance || 'aggressive',
        state: u.state,
        targetScrapId: u.targetScrapId ?? null,
        targetSmelterId: u.targetSmelterId ?? null,
        targetCrystal: u.targetCrystal ? { tx: u.targetCrystal.tx, tz: u.targetCrystal.tz } : null,
        harvestAnchor: u.harvestAnchor ? { tx: u.harvestAnchor.tx, tz: u.harvestAnchor.tz } : null,
        targetRefineryId: u.targetRefineryId ?? null,
        attackTargetId: u.attackTargetId ?? null,
        engineerTargetId: u.engineerTargetId ?? null,
        attackMove: Boolean(u.attackMove),
        yardTier: u.yardTier || 1,
        moveTarget: u.moveGoal ? { x: u.moveGoal.x, z: u.moveGoal.z } : null,
        waypoints: serializeWaypoints(u.waypoints),
        path: Array.isArray(u.path) ? u.path.map((pt) => ({ x: pt.x, z: pt.z })) : undefined,
        harvestAccum: u.harvestAccum || 0,
        unloadTimer: u.unloadTimer || 0,
        vx: u.vx || 0,
        vz: u.vz || 0,
        stuckTimer: u.stuckTimer || 0,
        blockedGridCurrent: u._blockedGridVer === this.pathfinder._gridVersion,
        ...(u.pathBlocked ? { pathBlocked: true } : {}),
        ...(u.pathBlockedReason ? { pathBlockedReason: u.pathBlockedReason } : {}),
        lastDistToWaypoint: Number.isFinite(u.lastDistToWaypoint) ? u.lastDistToWaypoint : undefined,
        cooldown: u.cooldown || 0,
        patrolPoints:
          Array.isArray(u.patrolPoints) && u.patrolPoints.length > 0
            ? u.patrolPoints.map((p) => ({ x: p.x, z: p.z }))
            : undefined,
        patrolIndex: u.patrolIndex || 0,
        overshield: (u.overshield as number) || 0,
        overshieldTimer: (u.overshieldTimer as number) || 0,
        towingTargetId: (u.towingTargetId as number | null | undefined) ?? null,
        towingTargetKind: (u.towingTargetKind as string | null | undefined) ?? null,
        cargoStarfire: u.cargoStarfire || 0,
        empTimer: u.empTimer || 0,
        guardAnchor: u.guardAnchor ? { ...u.guardAnchor } : null,
        engagedTargetId: typeof u._engagedTargetId === 'number' ? u._engagedTargetId : null,
        attackPropId: u.attackPropId ?? null,
        xp: (u.xp as number) || 0,
        firingRevealTimer: u.firingRevealTimer || 0,
        cryoChillTimer: (u.cryoChillTimer as number) || 0,
        exposedTimer: (u.exposedTimer as number) || 0,
        ...(u.shieldHp !== undefined ? { shieldHp: u.shieldHp } : {}),
        ...(u.maxShieldHp !== undefined ? { maxShieldHp: u.maxShieldHp } : {}),
        ...(u.shieldRegenDelay !== undefined ? { shieldRegenDelay: u.shieldRegenDelay } : {}),
        ...(u.takingRad ? { takingRad: true } : {}),
        ...(u.scrapTier !== undefined ? { scrapTier: u.scrapTier } : {}),
        ...(u.corrosionStacks !== undefined ? { corrosionStacks: u.corrosionStacks } : {}),
        ...(u.corrosionTimer !== undefined ? { corrosionTimer: u.corrosionTimer } : {}),
        ...(u.anchored !== undefined ? { anchored: Boolean(u.anchored) } : {}),
        ...((u as { anchorTarget?: boolean }).anchorTarget !== undefined
          ? { anchorTarget: Boolean((u as { anchorTarget?: boolean }).anchorTarget) }
          : {}),
        ...(u.anchorProgress !== undefined ? { anchorProgress: u.anchorProgress } : {}),
        ...(u.cloaked !== undefined ? { cloaked: Boolean(u.cloaked) } : {}),
        ...(u.stealthed !== undefined ? { stealthed: Boolean(u.stealthed) } : {}),
        ...(u.cloakTimer !== undefined ? { cloakTimer: u.cloakTimer } : {}),
        ...(u.leapCooldown !== undefined ? { leapCooldown: u.leapCooldown } : {}),
        ...(u.harpoonCooldown !== undefined ? { harpoonCooldown: u.harpoonCooldown } : {}),
        ...(u.harpoonedTimer !== undefined ? { harpoonedTimer: u.harpoonedTimer } : {}),
        ...(u.harpoonedById !== undefined ? { harpoonedById: u.harpoonedById } : {}),
        ...(u.bountyTimer !== undefined ? { bountyTimer: u.bountyTimer } : {}),
        ...(u.thermalMarkTimer !== undefined ? { thermalMarkTimer: u.thermalMarkTimer } : {}),
        ...(u.preyMarkTimer !== undefined ? { preyMarkTimer: u.preyMarkTimer } : {}),
        ...(u.burnTimer !== undefined ? { burnTimer: u.burnTimer } : {}),
        ...(u.burnDps !== undefined ? { burnDps: u.burnDps } : {}),
        ...(u.morphTargetType !== undefined ? { morphTargetType: u.morphTargetType } : {}),
        ...(u.morphProgress !== undefined ? { morphProgress: u.morphProgress } : {}),
        ...(u.packedBuildingType !== undefined ? { packedBuildingType: u.packedBuildingType } : {}),
        ...(u.mirageDecoyCooldown !== undefined ? { mirageDecoyCooldown: u.mirageDecoyCooldown } : {}),
        ...(u.isDecoy !== undefined ? { isDecoy: Boolean(u.isDecoy) } : {}),
        ...(u.decoyTimer !== undefined ? { decoyTimer: u.decoyTimer } : {}),
        ...(u.decoyOwnerId !== undefined ? { decoyOwnerId: u.decoyOwnerId } : {}),
        ...(u.isBroodling !== undefined ? { isBroodling: Boolean(u.isBroodling) } : {}),
        ...(u.broodlingTimer !== undefined ? { broodlingTimer: u.broodlingTimer } : {}),
        ...(u.canCrossWater !== undefined ? { canCrossWater: Boolean(u.canCrossWater) } : {}),
      });
    }

    const salvageNodes = this.salvageNodes.map((n) => ({
      id: n.id,
      owner: n.owner,
      captureTeam: n.captureTeam,
      captureProgress: n.captureProgress,
    }));

    const destroyedPropIds: number[] = [];
    for (let i = 0; i < this.destructibleProps.length; i++) {
      const p = this.destructibleProps[i];
      if (p && p.state !== 'intact') {
        destroyedPropIds.push(p.propId);
      }
    }

    const crystals: number[] = [];
    const amtArr = this.crystalSim.amount;
    const varArr = this.crystalSim.variant;
    for (let idx = 0; idx < amtArr.length; idx++) {
      if (amtArr[idx] > 0) {
        crystals.push(idx, amtArr[idx], varArr[idx] || CRYSTAL_VIRIDIAN);
      }
    }

    // Retain both live and explored values. A fresh reveal changes the
    // commander's observations between scheduled perception passes.
    const encodeFogGrid = encodeBase64;
    const explored = encodeFogGrid(this.fog.grid);
    const teamFogsExplored = (this.teamFogs || []).map((tf) =>
      tf?.grid === this.fog.grid ? explored : tf?.grid ? encodeFogGrid(tf.grid) : ''
    );

    return {
      v: SAVE_VERSION,
      mapgenVersion: this.map?.mapgenVersion ?? MAPGEN_VERSION,
      rngState: this.rng?.state,
      ambientRngState: this._ambientRng?.state,
      time: this.time,
      tick: this.tick,
      nextEntityId: this.nextEntityId,
      winner: this.winner,
      winningTeam: this.winningTeam ?? null,
      winningAlliance: this.winningAlliance ?? null,
      gameOver: this.gameOver,
      teams,
      buildings,
      units,
      commanders: saveCommanders(this),
      pathRequests: savePathRequests(this),
      recentLosses: this._recentLosses.map((loss) => ({ ...loss })),
      ...(this.projectiles.length > 0 ? { projectiles: this.projectiles.map((p) => ({ ...p })) } : {}),
      activeSwarms: this.activeSwarms.map((s) => ({ ...s })),
      repairDrones: this.repairDrones.map(copyDrone),
      unitRepairDrones: this.unitRepairDrones.map(copyDrone),
      salvageNodes,
      scrapFields: (this.scrapFields || []).map((sf) => ({ ...sf })),
      nextScrapFieldId: this._nextScrapFieldId || 1,
      seepReserves: (this.map?.seepNodes || []).map((n) => n.reserve ?? 0),
      seepMaxReserves: (this.map?.seepNodes || []).map((n) => n.maxReserve ?? n.reserve ?? 0),
      destroyedPropIds,
      structuralBreakups: this.structuralBreakups.map((b) => ({ ...b })),
      rubblePiles: this.rubblePiles.map((r) => ({ ...r })),
      wreckage: this.wreckage.map((w) => ({ ...w })),
      craters: (this._craterHistory || []).map((c) => ({ ...c })),
      crystals,
      crystalState: this.crystalSim?.serialize?.() || null,
      orbitalSats: (this.orbitalSats || []).map(({ lanes: _lanes, launchingRockets, burnupSats, ...rest }) => ({
        ...rest,
        launchingRockets: (launchingRockets || []).map((r) => ({
          ...r,
          booster: r.booster ? { ...r.booster } : r.booster,
          ship: r.ship ? { ...r.ship } : r.ship,
        })),
        burnupSats: (burnupSats || []).map((bs) => ({ ...bs })),
      })),
      dayNight: this.dayNight ? { ...this.dayNight } : null,
      weather: this.weather ? { ...this.weather } : null,
      explored,
      teamFogsExplored,
      reconZones: this.reconZones.map((rz) => ({ ...rz })),
      visionReveals: (this.visionReveals || []).map((vr) => ({ ...vr })),
      ...packModeConfigFields(this),
      monolithSiege: this.monolithSiege?.serialize?.() || null,
      nomadic: this.nomadic?.serialize?.() || null,
      doomsday: this.doomsday?.serialize?.() || null,
      tacticalGauntlet: this.tacticalGauntlet?.serialize?.() || null,
      legends: this.legends.serialize(),
      relics: this.relics?.serialize?.() || null,
      caches: this.caches?.serialize?.() || null,
      worldMechanics: this.worldMechanics?.serialize?.() || null,
      fogMemory: exportFogMemory(this),
      disasters: this.disasters?.serialize?.() || null,
      sleepers: this.sleepers?.serialize?.() || null,
      hazards: this.hazards?.serialize?.() || null,
      strategy: this.strategy?.serialize?.() || null,
      waveSurvival: this.waveSurvival?.serialize?.() || null,
      ...(() => {
        const fSim = this as unknown as FactionMechCollectionsHost;
        return {
          slagPools: Array.isArray(fSim.slagPools) ? fSim.slagPools.map((p) => ({ ...p })) : [],
          photonicLinks: Array.isArray(fSim.photonicLinks) ? fSim.photonicLinks.map((l) => ({ ...l })) : [],
          scrapCrates: Array.isArray(fSim.scrapCrates) ? fSim.scrapCrates.map((c) => ({ ...c })) : [],
          craterMines: Array.isArray(fSim.craterMines) ? fSim.craterMines.map((m) => ({ ...m })) : [],
          ...(typeof fSim._nextFactionMechId === 'number' && Number.isFinite(fSim._nextFactionMechId)
            ? { nextFactionMechId: fSim._nextFactionMechId }
            : {}),
        };
      })(),
      ...(() => {
        const campaign = captureSimCampaignState(this as unknown as CampaignCheckpointSimLike);
        return campaign ? { campaign } : {};
      })(),
    };
  },

  restoreState(this: Simulation, rawSnap: Record<string, unknown>): boolean {
    // Backstop: callers validate with validateSavedSnapshot before replacing a running match.
    validateSavedSnapshot(rawSnap, this.map?.mapgenVersion ?? MAPGEN_VERSION);
    const snap = rawSnap as SavedSnapshot;

    const decodeBytes = (b64: unknown): Uint8Array | null =>
      typeof b64 === 'string' && b64.length > 0 ? decodeBase64(b64) : null;

    const applySavedRngStates = (): void => {
      if (typeof snap.rngState === 'number' && Number.isFinite(snap.rngState) && this.rng) {
        this.rng.state = snap.rngState;
      }
      if (typeof snap.ambientRngState === 'number' && Number.isFinite(snap.ambientRngState) && this._ambientRng) {
        this._ambientRng.state = snap.ambientRngState;
      }
    };
    applySavedRngStates();
    this.time = snap.time !== undefined && Number.isFinite(snap.time) ? snap.time : 0;
    this.tick = snap.tick !== undefined && Number.isFinite(snap.tick) ? snap.tick : 0;
    this.winner = snap.winner ?? null;
    this.winningTeam = snap.winningTeam ?? null;
    this.winningAlliance = snap.winningAlliance ?? null;
    this.gameOver = Boolean(snap.gameOver);

    this.gameMode = normalizeGameModeId(snap.gameMode);
    this.siegeConfig = this.gameMode === 'siege_protocol' ? normalizeSiegeConfig(snap.siegeConfig) : null;
    this.monolithSiegeConfig =
      this.gameMode === 'monolith_siege' ? normalizeMonolithSiegeConfig(snap.monolithSiegeConfig) : null;
    this.nomadicConfig = this.gameMode === 'nomadic_mcv' ? normalizeNomadicConfig(snap.nomadicConfig) : null;
    this.superweaponConfig =
      this.gameMode === 'superweapon_race' ? normalizeSuperweaponRaceConfig(snap.superweaponConfig) : null;
    this.gauntletConfig = this.gameMode === 'tactical_gauntlet' ? normalizeGauntletConfig(snap.gauntletConfig) : null;

    // 1. Restore teams & stats
    if (Array.isArray(snap.teams) && snap.teams.length > 0) {
      this.teams = snap.teams.map((st, idx) => {
        const isDirector = Boolean(st.isWaveDirector);
        const siegeRole: SiegeRole | undefined =
          st.siegeRole === 'defender' || st.siegeRole === 'attacker' ? st.siegeRole : undefined;
        const ts = createTeamState(st.id ?? idx, st.faction || 'ironbloom', {
          campaignScenarioId: snap.campaign?.runtime?.scenarioId ?? this.campaignRuntime?.scenarioId,
          name: st.name,
          allianceTeam: st.allianceTeam,
          colorIndex: st.colorIndex,
          difficulty: st.aiDifficulty || st.difficulty || 'normal',
          isHuman: isDirector ? false : st.isHuman !== undefined ? Boolean(st.isHuman) : !st.isAI,
          isWaveDirector: isDirector,
          siegeRole,
          startingCredits: st.credits,
          baseStorage: st.baseStorage || BASE_STORAGE,
        });
        ts.isAI = !ts.isHuman && !ts.isWaveDirector;
        ts.credits = st.credits !== undefined && Number.isFinite(st.credits) ? st.credits : ts.credits;
        ts.alloy = st.alloy !== undefined && Number.isFinite(st.alloy) ? st.alloy : ts.alloy;
        restoreTeamUpkeep(ts, st);
        if (st.rawVtx !== undefined && Number.isFinite(st.rawVtx)) ts.rawVtx = Math.max(0, st.rawVtx);
        if (st.rawVtxCap !== undefined && Number.isFinite(st.rawVtxCap)) ts.rawVtxCap = Math.max(0, st.rawVtxCap);
        if (st.vtxProcessCap !== undefined && Number.isFinite(st.vtxProcessCap)) {
          ts.vtxProcessCap = Math.max(0, st.vtxProcessCap);
        }
        if (st.vtxProcessRate !== undefined && Number.isFinite(st.vtxProcessRate)) {
          ts.vtxProcessRate = Math.max(0, st.vtxProcessRate);
        }
        if (st.vtxPurityMult !== undefined && Number.isFinite(st.vtxPurityMult)) {
          ts.vtxPurityMult = Math.max(0.01, st.vtxPurityMult);
        }
        if (st.rawScrap !== undefined && Number.isFinite(st.rawScrap)) ts.rawScrap = Math.max(0, st.rawScrap);
        if (st.rawScrapCap !== undefined && Number.isFinite(st.rawScrapCap)) {
          ts.rawScrapCap = Math.max(0, st.rawScrapCap);
        }
        if (st.scrapProcessCap !== undefined && Number.isFinite(st.scrapProcessCap)) {
          ts.scrapProcessCap = Math.max(0, st.scrapProcessCap);
        }
        if (st.scrapProcessRate !== undefined && Number.isFinite(st.scrapProcessRate)) {
          ts.scrapProcessRate = Math.max(0, st.scrapProcessRate);
        }
        if (st.scrapPurityMult !== undefined && Number.isFinite(st.scrapPurityMult)) {
          ts.scrapPurityMult = Math.max(0.01, st.scrapPurityMult);
        }
        ts.baseAlloyStorage =
          st.baseAlloyStorage !== undefined && Number.isFinite(st.baseAlloyStorage)
            ? st.baseAlloyStorage
            : BASE_ALLOY_STORAGE;
        ts.defeated = Boolean(st.defeated);
        ts.surrendered = Boolean(st.surrendered);
        ts.research = new Set(Array.isArray(st.research) ? st.research : []);
        ts.readyBuilding = st.readyBuilding || null;
        ts.readyBuildingFree = Boolean(st.readyBuildingFree);
        ts._trainerRoundRobin = { ...st.trainerRoundRobin };
        ts._readyFromAI = st.readyFromAI;
        ts._readyPaidCredits = st.readyPaidCredits;
        ts._readyPaidAlloy = st.readyPaidAlloy;
        if (st.queues) {
          ts.queues = {
            building: (st.queues.building || []).map((q) => ({ ...q })),
            droid: (st.queues.droid || []).map((q) => ({ ...q })),
            vehicle: (st.queues.vehicle || []).map((q) => ({ ...q })),
            research: (st.queues.research || []).map((q) => ({ ...q })),
          };
        } else if (st.activeBuild) {
          ts.queues.building = [{ ...st.activeBuild }];
        }
        if (st.powerCooldowns) {
          ts.powerCooldowns = {
            recon_sweep: st.powerCooldowns.recon_sweep || 0,
            emp_shockwave: st.powerCooldowns.emp_shockwave || 0,
            catalyst_strike: st.powerCooldowns.catalyst_strike || 0,
          };
        }
        return ts;
      });
      this.stats = snap.teams.map((st) => ({
        harvested: st.stats?.harvested || 0,
        earned: st.stats?.earned || 0,
        alloyEarned: st.stats?.alloyEarned || 0,
        unitsBuilt: st.stats?.unitsBuilt || 0,
        unitsLost: st.stats?.unitsLost || 0,
        buildingsBuilt: st.stats?.buildingsBuilt || 0,
        buildingsLost: st.stats?.buildingsLost || 0,
        kills: st.stats?.kills || 0,
      }));
    }

    // 2. Clear live entities & transient queues
    this.buildings.length = 0;
    this.units.length = 0;
    this.unitById.clear();
    this.buildingById.clear();
    this.repairDroneById.clear();
    this.unitRepairDroneById.clear();
    this.scrapFieldById.clear();
    this.projectiles.length = 0;
    this.activeSwarms.length = 0;
    this.repairDrones.length = 0;
    this.unitRepairDrones.length = 0;
    this.beams.length = 0;
    this.effects.length = 0;
    this.popups.length = 0;
    this.alerts.length = 0;
    this.alertPings.length = 0;
    this._alertPingRecords.length = 0;
    this._lastAlertPing = null;
    this._audioEvents.length = 0;
    this.lights.length = 0;
    this.reconZones.length = 0;
    this.visionReveals.length = 0;
    this._collapsingProps.length = 0;
    this.pathfinder.buildingGrid.fill(0);

    // 3. Restore destroyed city props
    const destroyedSet = new Set(Array.isArray(snap.destroyedPropIds) ? snap.destroyedPropIds : []);
    for (let i = 0; i < this.destructibleProps.length; i++) {
      const p = this.destructibleProps[i];
      if (!p) continue;
      if (destroyedSet.has(p.propId)) {
        p.state = 'destroyed';
        p.collapsed = true;
        p.collapseT = 1.0;
        p.collapseProgress = 1.0;
        p.hp = 0;
        p.scale = 0.0;
        p.blocksPath = false;
        this._unlockDemolishedTiles(p.blockedTiles);
      } else {
        p.state = 'intact';
        p.collapsed = false;
        p.collapseT = 0;
        p.collapseProgress = 0;
        p.hp = p.maxHp;
        p.scale = p.baseScale;
        p.y = p.baseY;
        p.yaw = p.baseYaw ?? p.yaw;
        p.blocksPath = !p.passable;
      }
    }
    this.pathfinder.updatePropObstacles(this.destructibleProps);
    this._rebuildCrystalObstructGrid();
    this._scrubObstructedCrystals();
    this.propsVersion++;
    this.propsDirty = true;

    // 4. Reset terrain to baseCornerHeights (if available) and re-apply crater history
    if (this.map.baseCornerHeights && this.map.cornerHeights) {
      this.map.cornerHeights.set(this.map.baseCornerHeights);
    }
    if (this.map.craterDepth) {
      this.map.craterDepth.fill(0);
    }
    this.craters.length = 0;
    this._craterHistory = [];
    if (Array.isArray(snap.craters)) {
      for (let i = 0; i < snap.craters.length; i++) {
        const c = snap.craters[i];
        if (!c) continue;
        this.createCrater((c.wx ?? c.x) as number, (c.wz ?? c.z) as number, c.radius, c.depth, c.time ?? 0);
      }
    }

    // 5. Restore Salvage Relays, Scrap Fields & Seep Reserves
    if (Array.isArray(snap.salvageNodes)) {
      for (let i = 0; i < snap.salvageNodes.length; i++) {
        const sn = snap.salvageNodes[i];
        const target = this.salvageNodes.find((n) => n.id === sn.id) || this.salvageNodes[i];
        if (target) {
          target.owner = sn.owner ?? -1;
          target.captureTeam = sn.captureTeam ?? -1;
          target.captureProgress = sn.captureProgress ?? 0;
        }
      }
    }
    if (Array.isArray(snap.scrapFields)) {
      this.scrapFields = snap.scrapFields.map((sf) => ({ ...sf }));
      this._nextScrapFieldId = Math.max(
        snap.nextScrapFieldId || 1,
        this.scrapFields.reduce((m, sf) => Math.max(m, sf.id || 0), 0) + 1
      );
    }
    if (Array.isArray(snap.seepReserves) && Array.isArray(this.map?.seepNodes)) {
      for (let i = 0; i < this.map.seepNodes.length && i < snap.seepReserves.length; i++) {
        const rVal = snap.seepReserves[i];
        if (Number.isFinite(rVal)) {
          this.map.seepNodes[i].reserve = rVal;
          if (this.crystalSim?.seepReserves) this.crystalSim.seepReserves[i] = rVal;
        }
        const mVal = snap.seepMaxReserves?.[i];
        if (typeof mVal === 'number' && Number.isFinite(mVal)) {
          this.map.seepNodes[i].maxReserve = mVal;
        }
      }
    }

    // 6. Recreate exact buildings & flatten their foundations
    let maxId = snap.nextEntityId !== undefined && Number.isFinite(snap.nextEntityId) ? snap.nextEntityId : 1;
    if (Array.isArray(snap.buildings)) {
      for (let i = 0; i < snap.buildings.length; i++) {
        const sb = snap.buildings[i];
        const ts = this.teams[sb.team];
        const def = resolveBuildingDef(sb.type, ts?.faction) ?? BUILDINGS[sb.type];
        if (!def) continue;
        if (typeof this.map.flattenCraterArea === 'function') {
          this.map.flattenCraterArea(sb.tx, sb.tz, def.w, def.h);
        }
        const wx = (sb.tx + def.w * 0.5) * TILE_SIZE;
        const wz = (sb.tz + def.h * 0.5) * TILE_SIZE;
        const wy = this.map.getHeightAtWorld(wx, wz);
        const bFaction = this.getFaction(sb.team);
        const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
        const prog = sb.buildProgress !== undefined && Number.isFinite(sb.buildProgress) ? sb.buildProgress : 1.0;
        const hasDrones = sb.type === 'hive' || (def.droneMax ?? 0) > 0;
        const droneMax = sb.droneMax || (hasDrones ? (def.droneMax ?? 80) : 0);
        const building: SimBuildingState = {
          id: sb.id,
          kind: 'building',
          type: sb.type,
          team: sb.team,
          tx: sb.tx,
          tz: sb.tz,
          w: def.w,
          h: def.h,
          x: wx,
          y: wy,
          z: wz,
          hp: sb.hp,
          maxHp: sb.maxHp || def.hp,
          sight: def.sight + sightBonus,
          weapon: def.weapon ? { ...def.weapon } : null,
          requiresPower: !!def.requiresPower,
          poweredOff: Boolean(sb.poweredOff),
          turretYaw: sb.turretYaw !== undefined && Number.isFinite(sb.turretYaw) ? sb.turretYaw : 0,
          cooldown: typeof sb.cooldown === 'number' && Number.isFinite(sb.cooldown) ? sb.cooldown : 0,
          recoil: 0,
          charge: typeof sb.charge === 'number' && Number.isFinite(sb.charge) ? sb.charge : 0,
          hitFlash: 0,
          empTimer: typeof sb.empTimer === 'number' && Number.isFinite(sb.empTimer) ? sb.empTimer : 0,
          kills: sb.kills || 0,
          constructing: sb.constructing !== undefined ? Boolean(sb.constructing) : prog < 1.0,
          buildDuration: sb.buildDuration || Math.max(1.5, def.buildTime || 6),
          buildAnim: sb.packing ? clamp(1.0 - (sb.packProgress || 0) * 0.72, 0.28, 1.0) : prog,
          buildProgress: prog,
          wallTier: sb.wallTier || (def.isWall ? this.getWallTier(sb.team) : 1),
          wallMask: sb.wallMask || 0,
          gateOpen: sb.gateOpen || 0,
          yardTier: sb.yardTier || 1,
          upgradingTier: sb.upgradingTier || 0,
          upgradeProgress: sb.upgradeProgress || 0,
          rocketStage: sb.rocketStage || (sb.type === 'launchpad' ? 'empty' : undefined),
          rocketProgress: sb.rocketProgress || 0,
          rocketTimer: sb.rocketTimer || 0,
          rocketDuration: sb.rocketDuration || 0,
          flightCount: sb.type === 'launchpad' ? sb.flightCount || 0 : undefined,
          catchCarriageY: sb.type === 'launchpad' ? (sb.catchCarriageY ?? 2.2) : undefined,
          catchArmClose: sb.type === 'launchpad' ? (sb.catchArmClose ?? 0.25) : undefined,
          missionPhase:
            sb.type === 'launchpad'
              ? ((sb.missionPhase || '') as typeof sb.missionPhase & import('../types.js').StarshipMissionPhase)
              : undefined,
          _upgradePaidCredits: sb.upgradePaidCredits || 0,
          _upgradePaidAlloy: sb.upgradePaidAlloy || 0,
          _baseMaxHp:
            sb.baseMaxHp ||
            (sb.type === 'yard'
              ? Math.round((def.hp || 1800) * (bFaction?.buildingHpMult ?? bFaction?.hpMult ?? 1.0))
              : undefined),
          allianceTeam: this._getAlliance(sb.team),
          _paidCredits: sb.paidCredits ?? null,
          _paidAlloy: sb.paidAlloy ?? null,
          droneMax,
          droneReserve: sb.droneReserve !== undefined ? sb.droneReserve : droneMax,
          droneDeployed: sb.droneDeployed || 0,
          droneRegenRate: hasDrones ? (def.droneRegenRate ?? 3.5) : 0,
          droneSortieSize: hasDrones ? (def.droneSortieSize ?? (sb.type === 'repairbay' ? 1 : 18)) : 0,
          droneLossMin: hasDrones ? (def.droneLossMin ?? 0.22) : 0,
          droneLossMax: hasDrones ? (def.droneLossMax ?? 0.35) : 0,
          repairing: Boolean(sb.repairing),
          selfRepairCooldown: sb.selfRepairCooldown || 0,
          selfRepairActive: Boolean(sb.selfRepairActive),
          _prevHp: sb.temporal?._prevHp ?? sb.hp,
          _cultivateAccum: sb.temporal?._cultivateAccum,
          processingActive: sb.temporal?.processingActive,
          shieldRegenDelay: sb.temporal?.shieldRegenDelay,
          dispatchCooldown: sb.dispatchCooldown || 0,
          unloading: false,
          sparkTimer: 0,
          animPhase: (sb.id * 0.73) % (Math.PI * 2),
          rallyPoint: sb.rallyPoint ? { x: sb.rallyPoint.x, z: sb.rallyPoint.z } : null,
          rallyCustomized: Boolean(sb.rallyCustomized),
          packing: Boolean(sb.packing),
          packProgress: sb.packProgress || 0,
          packDuration: sb.packDuration || 3.0,
          ...(typeof sb.deployHpRatio === 'number' && Number.isFinite(sb.deployHpRatio)
            ? { _deployHpRatio: sb.deployHpRatio }
            : {}),
          shieldHp: sb.shieldHp,
          maxShieldHp: sb.maxShieldHp,
          shieldMaxHp: sb.maxShieldHp,
          sleeperState: sb.sleeperState,
          stealthed: sb.stealthed,
          ambushShotsRemaining: sb.ambushShotsRemaining,
          ...(typeof sb.furnaceStacks === 'number' && Number.isFinite(sb.furnaceStacks)
            ? { furnaceStacks: sb.furnaceStacks }
            : {}),
          ...(typeof sb.harmonicTier === 'number' && Number.isFinite(sb.harmonicTier)
            ? { harmonicTier: sb.harmonicTier }
            : {}),
          ...(typeof sb.siphonPower === 'number' && Number.isFinite(sb.siphonPower)
            ? { siphonPower: sb.siphonPower }
            : {}),
          ...(typeof sb.freezeTimer === 'number' && Number.isFinite(sb.freezeTimer)
            ? { freezeTimer: sb.freezeTimer }
            : {}),
          ...(typeof sb.armorFractureTimer === 'number' && Number.isFinite(sb.armorFractureTimer)
            ? { armorFractureTimer: sb.armorFractureTimer }
            : {}),
        };
        this.buildings.push(building);
        if (sb.id >= maxId) maxId = sb.id + 1;
      }
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
    }

    // 7. Recreate exact units
    if (Array.isArray(snap.units)) {
      for (let i = 0; i < snap.units.length; i++) {
        const su = snap.units[i];
        const u = this.spawnUnit(su.team, su.type, su.x, su.z, su.yaw || 0);
        if (!u) continue;
        // Compensate spawnUnit's stats increment since we restored stats directly
        if (this.stats[su.team]) this.stats[su.team].unitsBuilt = Math.max(0, this.stats[su.team].unitsBuilt - 1);
        u.id = su.id;
        u.x = su.x;
        u.z = su.z;
        u.y = su.y ?? movementHeight(this, u, u.x, u.z);
        u.prevX = u.x;
        u.prevZ = u.z;
        u.yaw = su.yaw || 0;
        u.prevYaw = u.yaw;
        u.turretYaw = su.turretYaw ?? u.yaw;
        u.kills = su.kills || 0;
        u.vetRank = su.veterancy || 0;
        u.vetXp = typeof su.vetXp === 'number' && Number.isFinite(su.vetXp) ? Math.max(0, su.vetXp) : 0;
        this._recalcUnitStats(u);
        u.maxHp = su.maxHp || u.maxHp;
        u.hp = clamp(su.hp, 1, u.maxHp);
        if ((su.droneMax ?? 0) > 0) u.droneMax = su.droneMax!;
        if (su.droneReserve !== undefined) u.droneReserve = su.droneReserve;
        if (su.droneDeployed !== undefined) u.droneDeployed = su.droneDeployed;
        u.selfRepairCooldown = su.selfRepairCooldown || 0;
        u.selfRepairActive = Boolean(su.selfRepairActive);
        if (su.selfRepairDronesMax !== undefined) u.selfRepairDronesMax = su.selfRepairDronesMax;
        if (su.selfRepairDrones !== undefined) u.selfRepairDrones = su.selfRepairDrones;
        applySupportState(u, su.support);
        u._prevHp = su.temporal?._prevHp ?? u.hp;
        u._pendingGarrisonId = su.temporal?._pendingGarrisonId;
        u._bioHealTimer = su.temporal?._bioHealTimer;
        u._lastArrivedTick = su.temporal?._lastArrivedTick;
        u._blockedSec = su.temporal?._blockedSec;
        u._blockedRepathAt = su.temporal?._blockedRepathAt;
        u._lastHitTick = su.temporal?._lastHitTick;
        u._lastHitType = su.temporal?._lastHitType;
        u._lastHitDirX = su.temporal?._lastHitDirX;
        u._lastHitDirZ = su.temporal?._lastHitDirZ;
        u.sparkTimer = su.temporal?.sparkTimer ?? 0;
        u.pounceCooldown = su.temporal?.pounceCooldown;
        u.shieldRegenDelay = su.temporal?.shieldRegenDelay;
        u.cargo = su.cargo || 0;
        u.cargoValue = su.cargoValue || 0;
        u.cargoViridian = su.cargoViridian || 0;
        u.cargoVoltaic = su.cargoVoltaic || 0;
        u.cargoVariant = su.cargoVariant || 0;
        u.stance = su.stance && VALID_STANCES.has(su.stance) ? su.stance : 'aggressive';
        u.state =
          su.state ||
          (u.type === 'harvester'
            ? HARV_STATE.SEEK_CRYSTAL
            : u.type === 'salvager' || u.isSalvager
              ? SALVAGER_STATE.SEEK_SCRAP
              : 'IDLE');
        if (su.targetScrapId !== undefined) u.targetScrapId = su.targetScrapId;
        if (su.targetSmelterId !== undefined) u.targetSmelterId = su.targetSmelterId;
        if (su.targetCrystal && Number.isFinite(su.targetCrystal.tx) && Number.isFinite(su.targetCrystal.tz)) {
          u.targetCrystal = { tx: su.targetCrystal.tx, tz: su.targetCrystal.tz };
        }
        if (su.harvestAnchor && Number.isFinite(su.harvestAnchor.tx) && Number.isFinite(su.harvestAnchor.tz)) {
          u.harvestAnchor = { tx: su.harvestAnchor.tx, tz: su.harvestAnchor.tz };
        } else {
          u.harvestAnchor = null;
        }
        if (su.targetRefineryId !== undefined) u.targetRefineryId = su.targetRefineryId;
        if (su.attackTargetId !== undefined) u.attackTargetId = su.attackTargetId;
        if (su.engineerTargetId !== undefined) u.engineerTargetId = su.engineerTargetId;
        u.attackMove = Boolean(su.attackMove || u.state === 'ATTACK_MOVE');
        if (su.yardTier !== undefined) u.yardTier = su.yardTier;
        if (su.moveTarget && Number.isFinite(su.moveTarget.x) && Number.isFinite(su.moveTarget.z)) {
          u.moveGoal = { x: su.moveTarget.x, z: su.moveTarget.z };
          u.path = Array.isArray(su.path)
            ? su.path
                .filter((pt) => pt && Number.isFinite(pt.x) && Number.isFinite(pt.z))
                .map((pt) => ({ x: pt.x, z: pt.z }))
            : this._computePathForUnit(u, u.moveGoal.x, u.moveGoal.z);
        } else if (Array.isArray(su.path)) {
          u.path = su.path
            .filter((pt) => pt && Number.isFinite(pt.x) && Number.isFinite(pt.z))
            .map((pt) => ({ x: pt.x, z: pt.z }));
        }
        if (typeof su.harvestAccum === 'number' && Number.isFinite(su.harvestAccum)) u.harvestAccum = su.harvestAccum;
        if (typeof su.unloadTimer === 'number' && Number.isFinite(su.unloadTimer)) u.unloadTimer = su.unloadTimer;
        if (typeof su.vx === 'number' && Number.isFinite(su.vx)) u.vx = su.vx;
        if (typeof su.vz === 'number' && Number.isFinite(su.vz)) u.vz = su.vz;
        if (typeof su.stuckTimer === 'number' && Number.isFinite(su.stuckTimer)) u.stuckTimer = su.stuckTimer;
        if (su.pathBlocked) u.pathBlocked = true;
        if (typeof su.pathBlockedReason === 'string' && su.pathBlockedReason) {
          u.pathBlockedReason = su.pathBlockedReason;
        }
        if (typeof su.lastDistToWaypoint === 'number' && Number.isFinite(su.lastDistToWaypoint)) {
          u.lastDistToWaypoint = su.lastDistToWaypoint;
        }
        if (typeof su.cooldown === 'number' && Number.isFinite(su.cooldown)) u.cooldown = su.cooldown;
        u.waypoints = restoreWaypoints(su.waypoints);
        if (Array.isArray(su.patrolPoints)) {
          u.patrolPoints = su.patrolPoints
            .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z))
            .map((p) => ({ x: p.x, z: p.z }));
        }
        if (typeof su.overshield === 'number' && Number.isFinite(su.overshield)) u.overshield = su.overshield;
        if (typeof su.overshieldTimer === 'number' && Number.isFinite(su.overshieldTimer)) {
          u.overshieldTimer = su.overshieldTimer;
        }
        if (su.towingTargetId !== undefined) u.towingTargetId = su.towingTargetId;
        if (su.towingTargetKind !== undefined) u.towingTargetKind = su.towingTargetKind;
        u.cargoStarfire =
          typeof su.cargoStarfire === 'number' && Number.isFinite(su.cargoStarfire) ? su.cargoStarfire : 0;
        u.empTimer = typeof su.empTimer === 'number' && Number.isFinite(su.empTimer) ? su.empTimer : 0;
        u.guardAnchor =
          su.guardAnchor && Number.isFinite(su.guardAnchor.x) && Number.isFinite(su.guardAnchor.z)
            ? { ...su.guardAnchor }
            : null;
        u._engagedTargetId = typeof su.engagedTargetId === 'number' ? su.engagedTargetId : null;
        u.attackPropId = su.attackPropId ?? null;
        if (typeof su.xp === 'number' && Number.isFinite(su.xp)) u.xp = su.xp;
        if (typeof su.firingRevealTimer === 'number' && Number.isFinite(su.firingRevealTimer)) {
          u.firingRevealTimer = su.firingRevealTimer;
        }
        if (typeof su.cryoChillTimer === 'number' && Number.isFinite(su.cryoChillTimer)) {
          u.cryoChillTimer = su.cryoChillTimer;
        }
        if (typeof su.exposedTimer === 'number' && Number.isFinite(su.exposedTimer)) {
          u.exposedTimer = su.exposedTimer;
        }
        if (typeof su.patrolIndex === 'number' && Number.isFinite(su.patrolIndex)) {
          u.patrolIndex = su.patrolIndex;
        }
        if (typeof su.shieldHp === 'number' && Number.isFinite(su.shieldHp)) u.shieldHp = su.shieldHp;
        if (typeof su.maxShieldHp === 'number' && Number.isFinite(su.maxShieldHp)) u.maxShieldHp = su.maxShieldHp;
        if (typeof su.shieldRegenDelay === 'number' && Number.isFinite(su.shieldRegenDelay)) {
          u.shieldRegenDelay = su.shieldRegenDelay;
        }
        u.takingRad = Boolean(su.takingRad);
        if (typeof su.scrapTier === 'number' && Number.isFinite(su.scrapTier)) u.scrapTier = su.scrapTier;
        if (typeof su.corrosionStacks === 'number' && Number.isFinite(su.corrosionStacks)) {
          u.corrosionStacks = su.corrosionStacks;
        }
        if (typeof su.corrosionTimer === 'number' && Number.isFinite(su.corrosionTimer)) {
          u.corrosionTimer = su.corrosionTimer;
        }
        if (su.anchored !== undefined) u.anchored = Boolean(su.anchored);
        if (su.anchorTarget !== undefined) {
          (u as { anchorTarget?: boolean }).anchorTarget = Boolean(su.anchorTarget);
        } else if (su.anchored) {
          (u as { anchorTarget?: boolean }).anchorTarget = true;
        }
        if (typeof su.anchorProgress === 'number' && Number.isFinite(su.anchorProgress)) {
          u.anchorProgress = su.anchorProgress;
        }
        if (su.cloaked !== undefined) u.cloaked = Boolean(su.cloaked);
        if (su.stealthed !== undefined) u.stealthed = Boolean(su.stealthed);
        if (typeof su.cloakTimer === 'number' && Number.isFinite(su.cloakTimer)) u.cloakTimer = su.cloakTimer;
        if (typeof su.leapCooldown === 'number' && Number.isFinite(su.leapCooldown)) u.leapCooldown = su.leapCooldown;
        if (typeof su.harpoonCooldown === 'number' && Number.isFinite(su.harpoonCooldown)) {
          u.harpoonCooldown = su.harpoonCooldown;
        }
        if (typeof su.harpoonedTimer === 'number' && Number.isFinite(su.harpoonedTimer)) {
          u.harpoonedTimer = su.harpoonedTimer;
        }
        if (su.harpoonedById !== undefined) {
          u.harpoonedById =
            typeof su.harpoonedById === 'number' && Number.isFinite(su.harpoonedById) ? su.harpoonedById : null;
        }
        if (typeof su.bountyTimer === 'number' && Number.isFinite(su.bountyTimer)) u.bountyTimer = su.bountyTimer;
        if (typeof su.thermalMarkTimer === 'number' && Number.isFinite(su.thermalMarkTimer)) {
          u.thermalMarkTimer = su.thermalMarkTimer;
        }
        if (typeof su.preyMarkTimer === 'number' && Number.isFinite(su.preyMarkTimer)) {
          u.preyMarkTimer = su.preyMarkTimer;
        }
        if (typeof su.burnTimer === 'number' && Number.isFinite(su.burnTimer)) u.burnTimer = su.burnTimer;
        if (typeof su.burnDps === 'number' && Number.isFinite(su.burnDps)) u.burnDps = su.burnDps;
        if (su.morphTargetType !== undefined) {
          u.morphTargetType = typeof su.morphTargetType === 'string' ? su.morphTargetType : null;
          (u as { morphTarget?: string | null }).morphTarget = u.morphTargetType;
        }
        if (typeof su.morphProgress === 'number' && Number.isFinite(su.morphProgress)) {
          u.morphProgress = su.morphProgress;
          if (su.morphProgress > 0 && u.morphTargetType) {
            (u as { morphing?: boolean }).morphing = true;
          }
        }
        if (su.packedBuildingType !== undefined) {
          u.packedBuildingType =
            su.packedBuildingType === 'factory' || su.packedBuildingType === 'droidbay' ? su.packedBuildingType : null;
        }
        if (typeof su.mirageDecoyCooldown === 'number' && Number.isFinite(su.mirageDecoyCooldown)) {
          u.mirageDecoyCooldown = su.mirageDecoyCooldown;
        }
        if (su.isDecoy !== undefined) u.isDecoy = Boolean(su.isDecoy);
        if (typeof su.decoyTimer === 'number' && Number.isFinite(su.decoyTimer)) u.decoyTimer = su.decoyTimer;
        if (su.decoyOwnerId !== undefined) {
          u.decoyOwnerId =
            typeof su.decoyOwnerId === 'number' && Number.isFinite(su.decoyOwnerId) ? su.decoyOwnerId : null;
        }
        if (su.isBroodling !== undefined) u.isBroodling = Boolean(su.isBroodling);
        if (typeof su.broodlingTimer === 'number' && Number.isFinite(su.broodlingTimer)) {
          u.broodlingTimer = su.broodlingTimer;
        }
        if (su.canCrossWater !== undefined) u.canCrossWater = Boolean(su.canCrossWater);
        if (typeof su.popCost === 'number' && Number.isFinite(su.popCost)) u.popCost = su.popCost;
        if (su.airlift) {
          restoreAirlift(u, su.airlift);
          for (const passenger of u.passengers ?? []) maxId = Math.max(maxId, passenger.id + 1);
        }
        if (su.id >= maxId) maxId = su.id + 1;
      }
    }
    this.nextEntityId = maxId;

    // 7b. Restore live projectiles, active returning drone swarms & repair drones
    if (Array.isArray(snap.projectiles)) {
      for (let i = 0; i < snap.projectiles.length; i++) {
        const pr = snap.projectiles[i];
        if (pr) this.projectiles.push({ ...pr });
      }
    }
    if (Array.isArray(snap.activeSwarms)) {
      let maxSwarmId = this._nextSwarmId || 1;
      for (let i = 0; i < snap.activeSwarms.length; i++) {
        const ss = snap.activeSwarms[i];
        if (!ss) continue;
        this.activeSwarms.push({ ...ss });
        if ((ss.id || 0) >= maxSwarmId) maxSwarmId = ss.id + 1;
      }
      this._nextSwarmId = maxSwarmId;
    }
    if (Array.isArray(snap.repairDrones)) {
      for (let i = 0; i < snap.repairDrones.length; i++) {
        const rd = snap.repairDrones[i];
        if (!rd) continue;
        this.repairDrones.push(copyDrone(rd));
        if ((rd.id || 0) >= this.nextEntityId) this.nextEntityId = rd.id + 1;
      }
    }
    if (Array.isArray(snap.unitRepairDrones)) {
      for (let i = 0; i < snap.unitRepairDrones.length; i++) {
        const rd = snap.unitRepairDrones[i];
        if (!rd) continue;
        this.unitRepairDrones.push(copyDrone(rd));
        if ((rd.id || 0) >= this.nextEntityId) this.nextEntityId = rd.id + 1;
      }
    }
    this._influenceVersion = (this._influenceVersion || 0) + 1;

    // 8. Restore persistent rubble, wreckage & faction mechanic collections
    this.structuralBreakups = (snap.structuralBreakups ?? []).map((b) => ({ ...b }));
    this.rubblePiles = Array.isArray(snap.rubblePiles) ? snap.rubblePiles.map((r) => ({ ...r })) : [];
    this.wreckage = Array.isArray(snap.wreckage) ? snap.wreckage.map((w) => ({ ...w })) : [];
    this.rubbleVersion++;
    this.wreckageVersion++;
    {
      const fSim = this as unknown as FactionMechCollectionsHost;
      fSim.slagPools = Array.isArray(snap.slagPools) ? snap.slagPools.filter(Boolean).map((p) => ({ ...p })) : [];
      fSim.photonicLinks = Array.isArray(snap.photonicLinks)
        ? snap.photonicLinks.filter(Boolean).map((l) => ({ ...l }))
        : [];
      fSim.scrapCrates = Array.isArray(snap.scrapCrates) ? snap.scrapCrates.filter(Boolean).map((c) => ({ ...c })) : [];
      fSim.craterMines = Array.isArray(snap.craterMines) ? snap.craterMines.filter(Boolean).map((m) => ({ ...m })) : [];
      let maxMechId =
        typeof snap.nextFactionMechId === 'number' && Number.isFinite(snap.nextFactionMechId)
          ? snap.nextFactionMechId
          : (fSim._nextFactionMechId ?? 0);
      for (const p of fSim.slagPools) if (typeof p.id === 'number' && p.id > maxMechId) maxMechId = p.id;
      for (const c of fSim.scrapCrates) if (typeof c.id === 'number' && c.id > maxMechId) maxMechId = c.id;
      for (const m of fSim.craterMines) if (typeof m.id === 'number' && m.id > maxMechId) maxMechId = m.id;
      fSim._nextFactionMechId = maxMechId;
    }

    // 9. Restore crystals
    if (snap.crystalState && this.crystalSim?.restore) {
      this.crystalSim.restore(snap.crystalState);
    } else if (Array.isArray(snap.crystals)) {
      this.crystalSim.amount.fill(0);
      this.crystalSim.variant.fill(0);
      this.crystalSim.growthScale.fill(0);
      this.crystalSim.amountFrac.fill(0);
      this.crystalSim.roots.fill(0);
      this.crystalSim.rootVariant.fill(0);
      const step = snap.crystals.length % 3 === 0 ? 3 : 2;
      for (let i = 0; i + step - 1 < snap.crystals.length; i += step) {
        const idx = snap.crystals[i];
        const amt = snap.crystals[i + 1];
        const variant = step === 3 ? snap.crystals[i + 2] || CRYSTAL_VIRIDIAN : CRYSTAL_VIRIDIAN;
        if (idx >= 0 && idx < this.crystalSim.amount.length && amt > 0) {
          this.crystalSim.amount[idx] = clamp(Math.round(amt), 1, getCrystalMaxAmount(variant));
          this.crystalSim.variant[idx] = variant;
          this.crystalSim.rootVariant[idx] = variant;
          this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.85);
          this.crystalSim.growthScale[idx] = 1.0;
        }
      }
      this.crystalSim.rebuildRenderData();
    }

    // 10. Restore per-team orbital radar satellites, explored Fog of War & refresh live vision
    if (Array.isArray(snap.orbitalSats) && snap.orbitalSats.length > 0) {
      this.orbitalSats = this.teams.map((_, ti) => {
        const base = this._createTeamOrbitalSat(ti);
        const saved = snap.orbitalSats![ti];
        if (!saved) return base;
        return {
          ...base,
          ...saved,
          team: ti,
          lanes: base.lanes,
          // Rebuild each mission from its pad: saves from before the two-stage rework lack the pad
          // frame, both stage poses and the full mission duration.
          launchingRockets: Array.isArray(saved.launchingRockets)
            ? saved.launchingRockets.map((r) =>
                restoreLaunchingRocket(
                  r as unknown as Record<string, unknown>,
                  this.buildings.find((b) => b && b.id === r.buildingId && b.type === 'launchpad')
                )
              )
            : [],
          burnupSats: Array.isArray(saved.burnupSats) ? saved.burnupSats.map((bs) => ({ ...bs })) : [],
        };
      });
    } else {
      this.orbitalSats = this.teams.map((_, ti) => this._createTeamOrbitalSat(ti));
    }
    this.orbitalSat = this.orbitalSats[this.localTeam ?? 0] || this.orbitalSats[0] || null;

    this.fog.reset();
    const expBytes = decodeBytes(snap.explored);
    if (expBytes && expBytes.length === this.fog.grid.length) {
      this.fog.grid.set(expBytes);
      this.fog.syncTexData();
    }

    if (Array.isArray(snap.reconZones)) {
      this.reconZones = snap.reconZones.map((rz) => ({ ...rz }));
    }
    if (Array.isArray(snap.visionReveals)) {
      this.visionReveals = snap.visionReveals
        .filter(
          (vr) =>
            vr &&
            typeof vr.team === 'number' &&
            Number.isFinite(vr.x) &&
            Number.isFinite(vr.z) &&
            Number.isFinite(vr.radiusTiles) &&
            vr.radiusTiles > 0 &&
            Number.isFinite(vr.timer) &&
            vr.timer > 0
        )
        .map((vr) => ({
          team: vr.team,
          x: vr.x,
          z: vr.z,
          radiusTiles: vr.radiusTiles,
          timer: vr.timer,
          ...(vr.kind === 'fire' || vr.kind === 'death' ? { kind: vr.kind } : {}),
        }));
    }

    // Ensure teamFogs matches teams.length and restore each AI/team's explored Fog of War
    const lt = this.localTeam ?? 0;
    if (!Array.isArray(this.teamFogs) || this.teamFogs.length !== this.teams.length) {
      this.teamFogs = this.teams.map(
        (_, ti) => this.teamFogs?.[ti] ?? new FogOfWar(MAP_SIZE, { trackTexture: ti === lt })
      );
    }
    const teamFogsExplored = Array.isArray(snap.teamFogsExplored) ? snap.teamFogsExplored : null;
    for (let ti = 0; ti < this.teamFogs.length; ti++) {
      const tf = this.teamFogs[ti];
      if (!tf) continue;
      tf.reset();
      const b64 = teamFogsExplored?.[ti];
      const bytes = b64 ? decodeBytes(b64) : null;
      if (bytes && bytes.length === tf.grid.length) {
        tf.grid.set(bytes);
        tf.syncTexData();
      }
    }

    // 11. Rebuild AI controllers if active, economy, influence, spatial hash & terrain dirty flags
    if (snap.campaign?.runtime) {
      // A checkpoint can restore the campaign runtime onto a fresh simulation.
      this.aiControllers = [];
      this.ai = null;
    } else if (this.aiControllers && this.aiControllers.length > 0) {
      this.aiControllers = createAiControllersForSim(
        this,
        (i) => this.gameMode === 'tactical_gauntlet' && !this.teams[i].isHuman
      );
      this.ai = this.aiControllers[0] || null;
    }

    if (snap.dayNight && this.dayNight) {
      Object.assign(this.dayNight, snap.dayNight);
    }
    if (snap.weather && this.weather) {
      Object.assign(this.weather, snap.weather);
    }

    if (snap.mutators) {
      this.mutators = { ...MUTATOR_DEFAULTS, ...snap.mutators };
    }
    this.victoryReason = snap.victoryReason || null;
    this._rebuildEntityIndexMaps();
    this.legends.restore(snap.legends);
    if (snap.relics) this.relics?.restore?.(snap.relics);
    if (snap.caches) this.caches?.restore?.(snap.caches);
    if (snap.worldMechanics) this.worldMechanics?.restore?.(snap.worldMechanics);
    // After worldMechanics.restore, which clears the memory: what each team last saw under fog (#61).
    importFogMemory(this, snap.fogMemory);
    if (snap.disasters) this.disasters?.restore?.(snap.disasters);
    if (snap.sleepers) this.sleepers?.restore?.(snap.sleepers);
    if (snap.hazards) this.hazards?.restore?.(snap.hazards);
    if (snap.strategy) this.strategy?.restore?.(snap.strategy);
    if (this.gameMode === 'monolith_siege') {
      if (!this.monolithSiege) {
        this.monolithSiege = new MonolithSiegeSystem(this, { skipBootstrap: true });
      }
      if (snap.monolithSiege) {
        this.monolithSiege.restore(snap.monolithSiege);
      }
    } else {
      this.monolithSiege = null;
    }
    if (this.gameMode === 'siege_protocol') {
      // Reconstruct against restored teams & map so Breach Portals match the loaded state.
      this.waveSurvival = new WaveSurvivalSystem(
        this as unknown as ConstructorParameters<typeof WaveSurvivalSystem>[0]
      ) as unknown as SimWaveSurvivalSystem;
      if (snap.waveSurvival) {
        this.waveSurvival.restore?.(snap.waveSurvival);
      }
      this.waveSurvival.markNetDirty?.();
    } else {
      this.waveSurvival = null;
    }
    if (this.gameMode === 'nomadic_mcv') {
      if (!this.nomadic) {
        this.nomadic = new NomadicSystem(this, { skipInit: true });
      }
      if (snap.nomadic) {
        this.nomadic.restore(snap.nomadic);
      }
    } else {
      this.nomadic = null;
    }
    if (this.gameMode === 'superweapon_race') {
      if (!this.doomsday) {
        this.doomsday = new SuperweaponModeSystem(this, { skipInit: true });
      }
      if (snap.doomsday) {
        this.doomsday.restore(snap.doomsday);
      } else {
        this.doomsday.syncNow();
      }
      this.doomsday.markNetDirty();
    } else {
      this.doomsday = null;
    }
    if (this.gameMode === 'tactical_gauntlet') {
      if (!this.tacticalGauntlet) {
        this.tacticalGauntlet = new TacticalGauntletSystem(this, { skipInit: true });
      }
      if (snap.tacticalGauntlet) {
        this.tacticalGauntlet.restore(snap.tacticalGauntlet);
      }
      if (this.aiControllers.length > 0) {
        this.aiControllers = this.aiControllers.filter((c) => !this.tacticalGauntlet?.isHostileTeam(c.team));
        this.ai = this.aiControllers[0] || null;
      }
      this.tacticalGauntlet.markNetDirty();
    } else {
      this.tacticalGauntlet = null;
    }
    if (snap.campaign) {
      applySimCampaignState(this as unknown as CampaignCheckpointSimLike, snap.campaign);
    }
    this.pathfinder?.invalidateReachabilityCache?.();
    for (const saved of snap.units ?? []) {
      if (!saved.blockedGridCurrent) continue;
      const u = this.unitById.get(saved.id);
      if (u) u._blockedGridVer = this.pathfinder._gridVersion;
    }
    if (!expBytes) this._updateFog();
    for (let ti = 0; ti < this.teamFogs.length; ti++) {
      if (ti !== lt && !teamFogsExplored?.[ti]) this.updateTeamFog(ti);
    }

    this.terrainFullDirty = true;
    this._mergeTerrainDirtyBounds(0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
    this._updateWallConnections();
    this.recalculateEconomy();
    // These are measured rates from the previous tick, read by production AI.
    snap.teams?.forEach((record, i) => {
      const team = this.teams[i];
      if (!team) return;
      if (record.alloyIncome !== undefined) team.alloyIncome = record.alloyIncome;
      if (record.alloyDrain !== undefined) team.alloyDrain = record.alloyDrain;
    });
    this._rebuildInfluenceField();
    this._rebuildEntityIndexMaps();
    this._recentLosses = (snap.recentLosses ?? []).map((loss) => ({ ...loss }));
    restoreCommanders(this, snap.commanders);
    restorePathRequests(this, snap.pathRequests);
    this._rebuildDiplomacyMatrices();
    this._rebuildUnitSpatialGrid();
    this._checkVictory();
    // Re-apply saved RNG states after entity/prop/system restoration so spawnUnit() calls
    // during reconstruction do not shift deterministic simulation RNG streams.
    applySavedRngStates();
    return true;
  },
};
