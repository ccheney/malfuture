/**
 * Deterministic Campaign World Dynamics Engine (#339).
 *
 * Scripts changing roads, weather, hazards, and crossings across 5 dynamic world feature classes
 * (`temporary_bridge`, `flood_level`, `steam_vent`, `closing_gallery`, `shed`) plus atmospheric
 * airlift grounding windows with advance visible/audio warnings, per-movement-class collision
 * updates, validated reachable fallbacks, safe vehicle/cargo rerouting, idempotent hazard ticks,
 * and clean mid-change restore / checkpoint rollback.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, UI, or i18n imports.
 */

import {
  CAMPAIGN_MOVEMENT_CLASSES,
  type CampaignGameMap,
  type CampaignMovementClass,
} from '../../map/campaign/types.js';
import { isTilePassableForClass } from '../../map/campaign/validator.js';
import { BIOME, CARDINAL_DIRS, type TilePoint } from '../../map/constants.js';
import { blockingFootprintTiles, isWalkBlockingProp } from '../../map/propPlacement.js';
import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN, DROPSHIP_RANGE } from '../../sim/airliftRules.js';
import type { CampaignEventBus } from '../events.js';
import { computeCanonicalHash } from '../runtime/scenarioEngine.js';
import { CAMPAIGN_SIM_DT, CAMPAIGN_SIM_STEP_MS } from '../runtime/types.js';
import { CAMPAIGN_WORLD_TILE_SIZE } from '../types.js';
import {
  CAMPAIGN_TILE_WORLD_UNITS,
  CAMPAIGN_WORLD_DYNAMICS_SCHEMA_VERSION,
  type AirliftBoardingRejection,
  type AirliftFlightRuntimeState,
  type AnyCampaignDynamicFeatureSpec,
  type AnyDynamicFeatureState,
  type CampaignAirliftFlightSpec,
  type CampaignAirliftPassengerSpec,
  type CampaignAirliftPhase,
  type CampaignCargoSpec,
  type CampaignCriticalManifestAudit,
  type CampaignDamageRecord,
  type CampaignDynamicAgentSpec,
  type CampaignLandingPadSpec,
  type CampaignWeatherWindowSpec,
  type CampaignWorldDynamicsConfig,
  type CampaignWorldDynamicsSnapshot,
  type CampaignWorldEvent,
  type CampaignWorldEventEnvelope,
  type CampaignWorldEventKind,
  type CampaignWorldEventPayloadMap,
  type CampaignWorldPathfinderHook,
  type CampaignWorldScheduledEvent,
  type CampaignWorldScriptAction,
  type CargoAuditEntry,
  type CargoRuntimeState,
  type CriticalPersonAuditEntry,
  type DynamicAgentRuntimeState,
  type DynamicFeatureRuntimeState,
  type DynamicHazardKind,
  type DynamicWorldFeatureKind,
  type FallbackReachabilityCheck,
  type MovementClassPassability,
  type ReachableFallbackSpec,
  type WeatherRuntimeState,
  type WorldDynamicsValidationIssue,
  type WorldDynamicsValidationResult,
} from './types.js';

const MAP_SIZE = CAMPAIGN_WORLD_TILE_SIZE;
const TILE_SIZE = CAMPAIGN_TILE_WORLD_UNITS;
const GROUND_STEP_MAX = 1.45;
const WHEELED_STEP_MAX = 1.25;
const ARRIVAL_EPSILON = 0.22;
const DEFAULT_FINAL_APPROACH_RADIUS = 12.0;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

interface FeatureLifecycleMeta {
  readonly warningState: AnyDynamicFeatureState;
  readonly activeState: AnyDynamicFeatureState;
  readonly restoredState: AnyDynamicFeatureState;
  readonly activeStates: readonly AnyDynamicFeatureState[];
  readonly openStates: readonly AnyDynamicFeatureState[];
}

const FEATURE_LIFECYCLE: Readonly<Record<DynamicWorldFeatureKind, FeatureLifecycleMeta>> = {
  temporary_bridge: {
    warningState: 'warning',
    activeState: 'retracted_or_collapsed',
    restoredState: 'restored',
    activeStates: ['retracted_or_collapsed'],
    openStates: ['open', 'restored'],
  },
  flood_level: {
    warningState: 'warning_rising',
    activeState: 'flooded',
    restoredState: 'low',
    activeStates: ['flooded'],
    openStates: ['low', 'receding'],
  },
  steam_vent: {
    warningState: 'warning_hiss',
    activeState: 'active_hazard',
    restoredState: 'cleared',
    activeStates: ['active_hazard'],
    openStates: ['dormant', 'cleared'],
  },
  closing_gallery: {
    warningState: 'warning_shutter',
    activeState: 'sealed',
    restoredState: 'reopened',
    activeStates: ['sealed'],
    openStates: ['open', 'reopened'],
  },
  shed: {
    warningState: 'warning_latch',
    activeState: 'sealed',
    restoredState: 'open_passage',
    activeStates: ['closed', 'sealed'],
    openStates: ['open_passage'],
  },
};

interface BaselineTile {
  readonly tx: number;
  readonly tz: number;
  readonly walk: number;
  readonly build: number;
  readonly biome: number;
  readonly height: number;
  readonly infantryOnly: number;
}

interface ActiveTileHazard {
  readonly featureId: string;
  readonly hazardDps: number;
  readonly hazardKind: DynamicHazardKind;
  readonly affectedClasses: readonly CampaignMovementClass[];
}

interface MutableFeatureState {
  readonly spec: AnyCampaignDynamicFeatureSpec;
  readonly tileIndices: readonly number[];
  readonly tileSet: ReadonlySet<number>;
  state: AnyDynamicFeatureState;
  pendingTargetState: AnyDynamicFeatureState | null;
  warningRemainingMs: number;
  activeRemainingMs: number;
  recedeRemainingMs: number;
  warningCount: number;
  transitionCount: number;
  midChangeRestoreCount: number;
  waterlineStep: number;
}

interface MutableWeatherState {
  phase: WeatherRuntimeState['phase'];
  activeWindowId: string | null;
  warningRemainingMs: number;
  groundingRemainingMs: number;
  clearingRemainingMs: number;
  windSpeedMult: number;
  visibilityMult: number;
}

interface MutableAirliftState {
  readonly spec: CampaignAirliftFlightSpec;
  originPadId: string;
  destinationPadId: string;
  x: number;
  z: number;
  phase: CampaignAirliftPhase;
  passengers: CampaignAirliftPassengerSpec[];
  unloadedPassengerIds: string[];
  liftCooldownMs: number;
  protectedFinalApproach: boolean;
  groundedHoldCount: number;
  groundFallbackPadId: string | null;
  completedLifts: number;
  pendingDestinationPadId: string | null;
}

interface MutableAgentState {
  readonly spec: CampaignDynamicAgentSpec;
  x: number;
  z: number;
  tx: number;
  tz: number;
  goalTile: TilePoint;
  lastSafeTile: TilePoint;
  hp: number;
  maxHp: number;
  status: DynamicAgentRuntimeState['status'];
  pathVersion: number;
  route: TilePoint[];
  routeIndex: number;
  waitingOnFeatureId: string | null;
  activeFallbackId: string | null;
  routeUsed: DynamicAgentRuntimeState['routeUsed'];
  maxObservedStepDist: number;
  stalePathSteps: number;
  stallCount: number;
  rerouteCount: number;
}

interface MutableCargoState {
  readonly spec: CampaignCargoSpec;
  carrierId: string | null;
  x: number;
  z: number;
  tx: number;
  tz: number;
  lastValidWalkableTile: TilePoint;
  targetDropTile: TilePoint;
  assignedReturnTile: TilePoint | null;
  returnRouteId: string | null;
  state: CargoRuntimeState['state'];
}

interface StoredWorldCheckpoint {
  readonly snapshot: CampaignWorldDynamicsSnapshot;
  readonly damageLedgerEntries: readonly [string, number][];
}

function tileIdx(tx: number, tz: number): number {
  return tz * MAP_SIZE + tx;
}

function tileCenterWorld(tile: TilePoint): { x: number; z: number } {
  return { x: (tile.tx + 0.5) * TILE_SIZE, z: (tile.tz + 0.5) * TILE_SIZE };
}

function worldToTile(x: number, z: number): TilePoint {
  return {
    tx: clamp(Math.floor(x / TILE_SIZE), 0, MAP_SIZE - 1),
    tz: clamp(Math.floor(z / TILE_SIZE), 0, MAP_SIZE - 1),
  };
}

function computeStepDurationMs(dt: number): number {
  const valid = Number.isFinite(dt) && dt > 0;
  if (!valid || Math.abs(dt - CAMPAIGN_SIM_DT) < 1e-9) return CAMPAIGN_SIM_STEP_MS;
  return Math.max(1, Math.trunc(dt * 1000 + 0.5));
}

function toSeconds(ms: number): number {
  return Math.trunc(ms + 0.5) / 1000;
}

function isInsidePlayBounds(map: CampaignGameMap, tx: number, tz: number): boolean {
  const b = map.campaign.playBounds;
  return tx >= b.minTx && tx <= b.maxTx && tz >= b.minTz && tz <= b.maxTz;
}

function collectBlockingPropMask(map: CampaignGameMap): Uint8Array {
  const blocked = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (const prop of map.props ?? []) {
    if (!prop || !isWalkBlockingProp(prop.type)) continue;
    const baseTx = prop.tx ?? Math.floor(prop.x / TILE_SIZE);
    const baseTz = prop.tz ?? Math.floor(prop.z / TILE_SIZE);
    for (const tileIndex of blockingFootprintTiles(prop.type, baseTx, baseTz, MAP_SIZE)) {
      blocked[tileIndex] = 1;
    }
  }
  return blocked;
}

function isFeatureWarningState(kind: DynamicWorldFeatureKind, state: AnyDynamicFeatureState): boolean {
  return FEATURE_LIFECYCLE[kind].warningState === state;
}

function isFeatureActiveState(kind: DynamicWorldFeatureKind, state: AnyDynamicFeatureState): boolean {
  return FEATURE_LIFECYCLE[kind].activeStates.includes(state);
}

function isFeatureOpenState(kind: DynamicWorldFeatureKind, state: AnyDynamicFeatureState): boolean {
  return FEATURE_LIFECYCLE[kind].openStates.includes(state);
}

function defaultHazardClasses(spec: AnyCampaignDynamicFeatureSpec): readonly CampaignMovementClass[] {
  if (spec.collisionEffect.hazardAffectedClasses && spec.collisionEffect.hazardAffectedClasses.length > 0) {
    return spec.collisionEffect.hazardAffectedClasses;
  }
  return ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious'];
}

function canStepElevation(map: CampaignGameMap, fromIdx: number, toIdx: number, cls: CampaignMovementClass): boolean {
  if (cls === 'air' || cls === 'hover') return true;
  const fromBiome = map.biomes[fromIdx];
  const toBiome = map.biomes[toIdx];
  const rampOrFord =
    fromBiome === BIOME.RAMP ||
    toBiome === BIOME.RAMP ||
    (cls === 'amphibious' && (fromBiome === BIOME.FORD || toBiome === BIOME.FORD));
  if (rampOrFord) return true;
  const delta = Math.abs(map.heights[fromIdx] - map.heights[toIdx]);
  return delta <= (cls === 'wheeled' ? WHEELED_STEP_MAX : GROUND_STEP_MAX);
}

function resolveFallbackEndpoint(
  map: CampaignGameMap,
  explicit: TilePoint | undefined,
  coord: ReachableFallbackSpec['fromCoord']
): TilePoint {
  if (explicit) return { tx: explicit.tx, tz: explicit.tz };
  const cell = map.campaign.cells[coord];
  return cell ? { tx: cell.center.tx, tz: cell.center.tz } : { tx: 0, tz: 0 };
}

function intersectPassability(
  a: MovementClassPassability | undefined,
  b: MovementClassPassability
): MovementClassPassability {
  if (!a) return { ...b };
  return {
    infantry: a.infantry && b.infantry,
    wheeled: a.wheeled && b.wheeled,
    tracked: a.tracked && b.tracked,
    hover: a.hover && b.hover,
    amphibious: a.amphibious && b.amphibious,
    air: a.air && b.air,
  };
}

function forEachPlayableCardinalNeighbor(
  map: CampaignGameMap,
  idx: number,
  visit: (nx: number, nz: number, nIdx: number) => boolean | void
): void {
  const cx = idx % MAP_SIZE;
  const cz = (idx - cx) / MAP_SIZE;
  for (const [dx, dz] of CARDINAL_DIRS) {
    const nx = cx + dx;
    const nz = cz + dz;
    if (!isInsidePlayBounds(map, nx, nz)) continue;
    if (visit(nx, nz, tileIdx(nx, nz)) === true) return;
  }
}

/**
 * Deterministic cardinal BFS over playable tiles returning the first matched tile or null.
 */
function bfsPlayableTiles(
  map: CampaignGameMap,
  origin: TilePoint,
  canTraverse: (fromIdx: number, nx: number, nz: number, nIdx: number) => boolean,
  isGoal: (nx: number, nz: number, nIdx: number) => boolean
): TilePoint | null {
  const seen = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const queue = new Int32Array(MAP_SIZE * MAP_SIZE);
  let head = 0;
  let tail = 0;
  const start = tileIdx(origin.tx, origin.tz);
  seen[start] = 1;
  queue[tail++] = start;
  let matched: TilePoint | null = null;

  while (head < tail && matched === null) {
    const cur = queue[head++];
    forEachPlayableCardinalNeighbor(map, cur, (nx, nz, nIdx) => {
      if (seen[nIdx] || !canTraverse(cur, nx, nz, nIdx)) return;
      if (isGoal(nx, nz, nIdx)) {
        matched = { tx: nx, tz: nz };
        return true;
      }
      seen[nIdx] = 1;
      queue[tail++] = nIdx;
    });
  }
  return matched;
}

/**
 * Deterministic cardinal BFS checking reachability between two tiles under a dynamic passability predicate.
 */
function isReachableWithPredicate(
  map: CampaignGameMap,
  from: TilePoint,
  to: TilePoint,
  movementClass: CampaignMovementClass,
  isPassable: (tx: number, tz: number) => boolean
): boolean {
  if (!isPassable(from.tx, from.tz) || !isPassable(to.tx, to.tz)) return false;
  const start = tileIdx(from.tx, from.tz);
  const goal = tileIdx(to.tx, to.tz);
  if (start === goal) return true;
  return (
    bfsPlayableTiles(
      map,
      from,
      (cur, nx, nz, nIdx) => isPassable(nx, nz) && canStepElevation(map, cur, nIdx, movementClass),
      (_nx, _nz, nIdx) => nIdx === goal
    ) !== null
  );
}

/**
 * Deterministic shortest-path search (cardinal A* with deterministic tile-index tie-break).
 */
function findDeterministicTilePath(
  map: CampaignGameMap,
  from: TilePoint,
  to: TilePoint,
  movementClass: CampaignMovementClass,
  isPassable: (tx: number, tz: number) => boolean,
  avoidTiles?: ReadonlySet<number>
): TilePoint[] {
  const start = tileIdx(from.tx, from.tz);
  const goal = tileIdx(to.tx, to.tz);
  if (!isPassable(to.tx, to.tz)) return [];
  if (start === goal) return [{ tx: from.tx, tz: from.tz }];

  const total = MAP_SIZE * MAP_SIZE;
  const gScore = new Float32Array(total);
  gScore.fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);

  const heapNodes: number[] = [];
  const heapScores: number[] = [];
  const pushHeap = (node: number, score: number): void => {
    let i = heapNodes.length;
    heapNodes.push(node);
    heapScores.push(score);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapScores[p] < score || (heapScores[p] === score && heapNodes[p] <= node)) break;
      heapNodes[i] = heapNodes[p];
      heapScores[i] = heapScores[p];
      i = p;
    }
    heapNodes[i] = node;
    heapScores[i] = score;
  };
  const popHeap = (): number => {
    const top = heapNodes[0];
    const lastNode = heapNodes.pop()!;
    const lastScore = heapScores.pop()!;
    const len = heapNodes.length;
    if (len > 0) {
      let i = 0;
      const half = len >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (
          right < len &&
          (heapScores[right] < heapScores[child] ||
            (heapScores[right] === heapScores[child] && heapNodes[right] < heapNodes[child]))
        ) {
          child = right;
        }
        if (heapScores[child] > lastScore || (heapScores[child] === lastScore && heapNodes[child] >= lastNode)) {
          break;
        }
        heapNodes[i] = heapNodes[child];
        heapScores[i] = heapScores[child];
        i = child;
      }
      heapNodes[i] = lastNode;
      heapScores[i] = lastScore;
    }
    return top;
  };

  gScore[start] = 0;
  pushHeap(start, Math.abs(to.tx - from.tx) + Math.abs(to.tz - from.tz));

  while (heapNodes.length > 0) {
    const cur = popHeap();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) {
      const rev: TilePoint[] = [];
      let trace = cur;
      while (trace !== -1) {
        const tx = trace % MAP_SIZE;
        const tz = (trace - tx) / MAP_SIZE;
        rev.push({ tx, tz });
        trace = cameFrom[trace];
      }
      rev.reverse();
      return rev;
    }

    const baseG = gScore[cur];

    forEachPlayableCardinalNeighbor(map, cur, (nx, nz, nIdx) => {
      if (closed[nIdx]) return;
      if (avoidTiles && avoidTiles.has(nIdx) && nIdx !== start && nIdx !== goal) return;
      if (!isPassable(nx, nz)) return;
      if (!canStepElevation(map, cur, nIdx, movementClass)) return;

      const tentative = baseG + 1;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentative;
        pushHeap(nIdx, tentative + Math.abs(to.tx - nx) + Math.abs(to.tz - nz));
      }
    });
  }
  return [];
}

function buildSimulatedPassabilityOverride(
  features: readonly AnyCampaignDynamicFeatureSpec[],
  closedFeatureId: string | null,
  unlockedFeatureId: string | undefined
): {
  readonly classOverrides: Map<number, MovementClassPassability>;
  readonly hazardBlockedByClass: Map<CampaignMovementClass, Set<number>>;
} {
  const classOverrides = new Map<number, MovementClassPassability>();
  const hazardBlockedByClass = new Map<CampaignMovementClass, Set<number>>();
  for (const cls of CAMPAIGN_MOVEMENT_CLASSES) {
    hazardBlockedByClass.set(cls, new Set());
  }

  for (const spec of features) {
    const forceClosed = spec.id === closedFeatureId;
    const forceOpen = unlockedFeatureId !== undefined && spec.id === unlockedFeatureId;
    const isActive = forceClosed || (!forceOpen && isFeatureActiveState(spec.kind, spec.initialState));
    const isOpen = forceOpen || (!forceClosed && isFeatureOpenState(spec.kind, spec.initialState));

    for (const tile of spec.tiles) {
      const idx = tileIdx(tile.tx, tile.tz);
      if (isActive) {
        const eff = spec.collisionEffect.activeClassPassability;
        classOverrides.set(idx, intersectPassability(classOverrides.get(idx), eff));
        if (spec.collisionEffect.hazardDps > 0) {
          for (const cls of defaultHazardClasses(spec)) {
            hazardBlockedByClass.get(cls)?.add(idx);
          }
        }
      } else if (isOpen && spec.collisionEffect.openClassPassability) {
        classOverrides.set(idx, { ...spec.collisionEffect.openClassPassability });
      }
    }
  }
  return { classOverrides, hazardBlockedByClass };
}

/**
 * Validate every dynamic world feature spec (warning lead, cues, tile bounds, approach tiles,
 * and movement-class reachability of its documented fallback when the feature closes/activates).
 */
export function validateWorldDynamicsConfig(
  map: CampaignGameMap,
  config: Pick<CampaignWorldDynamicsConfig, 'features' | 'weatherWindows' | 'landingPads'>
): WorldDynamicsValidationResult {
  const issues: WorldDynamicsValidationIssue[] = [];
  const fallbackChecks: FallbackReachabilityCheck[] = [];
  const propBlocked = collectBlockingPropMask(map);
  const seenIds = new Set<string>();

  const checkFallback = (ownerId: string, fallback: ReachableFallbackSpec, closedFeatureId: string | null): void => {
    const sim = buildSimulatedPassabilityOverride(config.features, closedFeatureId, fallback.unlockedByFeatureId);
    const from = resolveFallbackEndpoint(map, fallback.fromTile, fallback.fromCoord);
    const to = resolveFallbackEndpoint(map, fallback.toTile, fallback.toCoord);

    for (const movementClass of fallback.requiredClasses) {
      const hazardTiles = sim.hazardBlockedByClass.get(movementClass);
      const reachable = isReachableWithPredicate(map, from, to, movementClass, (tx, tz) => {
        const idx = tileIdx(tx, tz);
        if (hazardTiles?.has(idx)) return false;
        const ov = sim.classOverrides.get(idx);
        if (ov) return ov[movementClass];
        return isTilePassableForClass(map, tx, tz, movementClass, propBlocked);
      });
      fallbackChecks.push({ featureId: ownerId, fallbackId: fallback.id, movementClass, reachable });
      if (!reachable) {
        issues.push({
          code: 'UNREACHABLE_FALLBACK_ROUTE',
          featureId: ownerId,
          fallbackId: fallback.id,
          movementClass,
          message: `Fallback "${fallback.id}" (${fallback.fromCoord}->${fallback.toCoord}) is unreachable for "${movementClass}" when "${ownerId}" closes/activates.`,
        });
      }
    }
  };

  for (const spec of config.features) {
    if (seenIds.has(spec.id)) {
      issues.push({
        code: 'DUPLICATE_FEATURE_ID',
        featureId: spec.id,
        message: `Duplicate dynamic feature id "${spec.id}".`,
      });
    }
    seenIds.add(spec.id);

    if (!Number.isFinite(spec.warningLeadMs) || spec.warningLeadMs <= 0) {
      issues.push({
        code: 'INVALID_WARNING_LEAD',
        featureId: spec.id,
        message: `Feature "${spec.id}" must declare warningLeadMs > 0 (got ${spec.warningLeadMs}).`,
      });
    }
    if (!spec.warningVisualCue.trim() || !spec.warningAudioCueId.trim()) {
      issues.push({
        code: 'MISSING_WARNING_CUE',
        featureId: spec.id,
        message: `Feature "${spec.id}" must declare non-empty warningVisualCue and warningAudioCueId.`,
      });
    }
    if (spec.tiles.length === 0) {
      issues.push({
        code: 'EMPTY_FEATURE_TILES',
        featureId: spec.id,
        message: `Feature "${spec.id}" must control at least one tile.`,
      });
    }
    for (const t of spec.tiles) {
      if (!isInsidePlayBounds(map, t.tx, t.tz)) {
        issues.push({
          code: 'TILE_OUT_OF_PLAY_BOUNDS',
          featureId: spec.id,
          message: `Feature "${spec.id}" tile (${t.tx},${t.tz}) lies outside map playable bounds.`,
        });
        break;
      }
    }
    if (spec.approachTiles.length === 0) {
      issues.push({
        code: 'MISSING_APPROACH_TILES',
        featureId: spec.id,
        message: `Feature "${spec.id}" must declare at least one safe approach tile.`,
      });
    }

    checkFallback(spec.id, spec.reachableFallback, spec.id);
  }

  for (const win of config.weatherWindows ?? []) {
    if (!Number.isFinite(win.warningLeadMs) || win.warningLeadMs <= 0) {
      issues.push({
        code: 'INVALID_WARNING_LEAD',
        featureId: win.id,
        message: `Weather window "${win.id}" must declare warningLeadMs > 0.`,
      });
    }
    if (!win.warningVisualCue.trim() || !win.warningAudioCueId.trim()) {
      issues.push({
        code: 'MISSING_WARNING_CUE',
        featureId: win.id,
        message: `Weather window "${win.id}" must declare warningVisualCue and warningAudioCueId.`,
      });
    }
    checkFallback(win.id, win.reachableFallback, null);
  }

  for (const pad of config.landingPads ?? []) {
    if (!isInsidePlayBounds(map, pad.tile.tx, pad.tile.tz)) {
      issues.push({
        code: 'AIRLIFT_PAD_OUT_OF_BOUNDS',
        featureId: pad.id,
        message: `Landing pad "${pad.id}" tile (${pad.tile.tx},${pad.tile.tz}) lies outside playable bounds.`,
      });
    }
  }

  return { valid: issues.length === 0, issues, fallbackChecks };
}

/**
 * Pure airlift troop-seat eligibility check honoring field-guide.md & airliftRules.ts:
 * max 4 eligible droids; zero vehicles, full-road parcels, decoys, broodlings, or Core bearers.
 */
export function evaluateCampaignAirliftBoarding(
  passenger: CampaignAirliftPassengerSpec,
  flight: Pick<AirliftFlightRuntimeState, 'phase' | 'passengers' | 'liftCooldownMs'>,
  weatherPhase: WeatherRuntimeState['phase']
): { readonly allowed: boolean; readonly reason?: string } {
  if (weatherPhase === 'grounded') {
    return { allowed: false, reason: 'atmospheric_grounding_active' };
  }
  if (flight.phase !== 'staging' && flight.phase !== 'boarding') {
    return { allowed: false, reason: `flight_not_boarding:${flight.phase}` };
  }
  if (flight.liftCooldownMs > 0) {
    return { allowed: false, reason: 'airlift_cooldown_active' };
  }
  if (flight.passengers.length >= DROPSHIP_CAPACITY) {
    return { allowed: false, reason: 'capacity_full' };
  }
  if (passenger.category !== 'droid' || passenger.movementClass !== 'infantry') {
    return { allowed: false, reason: 'vehicle_or_non_droid_ineligible' };
  }
  if (passenger.carriesCore || passenger.hasRelicId != null) {
    return { allowed: false, reason: 'core_bearer_ineligible' };
  }
  if (passenger.carriesFullRoadParcel) {
    return { allowed: false, reason: 'full_road_parcel_ineligible' };
  }
  if (passenger.isDecoy || passenger.isBroodling) {
    return { allowed: false, reason: 'decoy_or_broodling_ineligible' };
  }
  return { allowed: true };
}

export class CampaignWorldDynamicsEngine {
  readonly map: CampaignGameMap;
  readonly scenarioId: string;
  readonly validation: WorldDynamicsValidationResult;

  private readonly _eventBus: CampaignEventBus | undefined;
  private readonly _pathfinder: CampaignWorldPathfinderHook | undefined;
  private readonly _propBlocked: Uint8Array;
  private readonly _baselineTiles: Map<number, BaselineTile>;
  private readonly _crossingToLinkId: Map<string, number>;
  private readonly _initiallySeveredLinkIds: Set<number>;

  private readonly _features: Map<string, MutableFeatureState>;
  private readonly _featureOrder: readonly string[];
  private readonly _weatherWindows: Map<string, CampaignWeatherWindowSpec>;
  private readonly _landingPads: Map<string, CampaignLandingPadSpec>;
  private readonly _airlifts: Map<string, MutableAirliftState>;
  private readonly _agents: Map<string, MutableAgentState>;
  private readonly _cargo: Map<string, MutableCargoState>;
  private readonly _schedule: readonly CampaignWorldScheduledEvent[];
  private readonly _executedScheduleIds: Set<string>;

  private _tilePassabilityOverrides: Map<number, MovementClassPassability>;
  private _tileHazards: Map<number, ActiveTileHazard[]>;
  private _tileSpeedMults: Map<number, number>;
  private _warningTileFeatures: Map<number, string[]>;

  private _weather: MutableWeatherState;
  private _simTick: number;
  private _simMs: number;
  private _pathVersion: number;
  private _eventSeq: number;
  private _events: CampaignWorldEvent[];
  private _rejectedBoardings: AirliftBoardingRejection[];
  private _damageLog: CampaignDamageRecord[];
  private _lastDamageTickByKey: Map<string, number>;
  private _checkpoints: Map<string, StoredWorldCheckpoint>;

  constructor(map: CampaignGameMap, config: CampaignWorldDynamicsConfig) {
    this.map = map;
    this.scenarioId = config.scenarioId;
    this._eventBus = config.eventBus;
    this._pathfinder = config.pathfinder;
    this._propBlocked = collectBlockingPropMask(map);
    this.validation = validateWorldDynamicsConfig(map, config);
    if (config.strictValidation && !this.validation.valid) {
      throw new Error(
        `Invalid world dynamics config for "${config.scenarioId}": ${this.validation.issues.map((i) => i.message).join(' | ')}`
      );
    }

    this._baselineTiles = new Map();
    this._crossingToLinkId = new Map();
    for (const cr of map.campaign.crossings) {
      this._crossingToLinkId.set(cr.id, cr.linkId);
    }
    this._initiallySeveredLinkIds = new Set();
    for (const link of map.worldGraph.links) {
      if (link.state === 'severed') this._initiallySeveredLinkIds.add(link.id);
    }

    this._features = new Map();
    const order: string[] = [];
    for (const spec of config.features) {
      const indices: number[] = [];
      for (const t of spec.tiles) {
        const idx = tileIdx(t.tx, t.tz);
        indices.push(idx);
        if (!this._baselineTiles.has(idx)) {
          this._baselineTiles.set(idx, {
            tx: t.tx,
            tz: t.tz,
            walk: map.walkGrid[idx],
            build: map.buildGrid[idx],
            biome: map.biomes[idx],
            height: map.heights[idx],
            infantryOnly: map.campaign.infantryOnlyMask[idx],
          });
        }
      }
      const steps = spec.collisionEffect.waterlineSteps ?? 3;
      const waterlineStep = spec.kind === 'flood_level' ? (spec.initialState === 'flooded' ? steps : 0) : 0;
      this._features.set(spec.id, {
        spec,
        tileIndices: indices,
        tileSet: new Set(indices),
        state: spec.initialState,
        pendingTargetState: null,
        warningRemainingMs: 0,
        activeRemainingMs: 0,
        recedeRemainingMs: 0,
        warningCount: 0,
        transitionCount: 0,
        midChangeRestoreCount: 0,
        waterlineStep,
      });
      order.push(spec.id);
    }
    this._featureOrder = order;

    this._weatherWindows = new Map((config.weatherWindows ?? []).map((w) => [w.id, w]));
    this._landingPads = new Map((config.landingPads ?? []).map((p) => [p.id, p]));
    this._airlifts = new Map();
    for (const spec of config.airliftFlights ?? []) {
      const origin = this._landingPads.get(spec.originPadId);
      const originWorld = origin ? tileCenterWorld(origin.tile) : { x: 0, z: 0 };
      this._airlifts.set(spec.id, {
        spec,
        originPadId: spec.originPadId,
        destinationPadId: spec.destinationPadId,
        x: spec.x ?? originWorld.x,
        z: spec.z ?? originWorld.z,
        phase: spec.initialPhase,
        passengers: [...(spec.passengers ?? [])],
        unloadedPassengerIds: [],
        liftCooldownMs: Math.max(0, spec.liftCooldownMs ?? 0),
        protectedFinalApproach: false,
        groundedHoldCount: 0,
        groundFallbackPadId: null,
        completedLifts: 0,
        pendingDestinationPadId: null,
      });
    }

    this._agents = new Map();
    for (const spec of config.agents ?? []) {
      const startW = tileCenterWorld(spec.startTile);
      this._agents.set(spec.id, {
        spec,
        x: startW.x,
        z: startW.z,
        tx: spec.startTile.tx,
        tz: spec.startTile.tz,
        goalTile: { tx: spec.goalTile.tx, tz: spec.goalTile.tz },
        lastSafeTile: { tx: spec.startTile.tx, tz: spec.startTile.tz },
        hp: spec.hp ?? spec.maxHp,
        maxHp: spec.maxHp,
        status: 'moving',
        pathVersion: -1,
        route: [],
        routeIndex: 0,
        waitingOnFeatureId: null,
        activeFallbackId: null,
        routeUsed: 'primary',
        maxObservedStepDist: 0,
        stalePathSteps: 0,
        stallCount: 0,
        rerouteCount: 0,
      });
    }

    this._cargo = new Map();
    for (const spec of config.cargo ?? []) {
      const startW = tileCenterWorld(spec.startTile);
      this._cargo.set(spec.id, {
        spec,
        carrierId: spec.carrierId,
        x: startW.x,
        z: startW.z,
        tx: spec.startTile.tx,
        tz: spec.startTile.tz,
        lastValidWalkableTile: { tx: spec.startTile.tx, tz: spec.startTile.tz },
        targetDropTile: { tx: spec.targetDropTile.tx, tz: spec.targetDropTile.tz },
        assignedReturnTile: spec.documentedReturnTile ? { ...spec.documentedReturnTile } : null,
        returnRouteId: spec.documentedReturnRouteId ?? null,
        state: spec.carrierId ? 'carried' : 'dropped_on_ground',
      });
    }

    this._schedule = [...(config.schedule ?? [])].sort((a, b) => a.atTick - b.atTick || (a.id < b.id ? -1 : 1));
    this._executedScheduleIds = new Set();

    this._tilePassabilityOverrides = new Map();
    this._tileHazards = new Map();
    this._tileSpeedMults = new Map();
    this._warningTileFeatures = new Map();

    this._weather = {
      phase: 'clear',
      activeWindowId: null,
      warningRemainingMs: 0,
      groundingRemainingMs: 0,
      clearingRemainingMs: 0,
      windSpeedMult: 1.0,
      visibilityMult: 1.0,
    };

    this._simTick = 0;
    this._simMs = 0;
    this._pathVersion = 1;
    this._eventSeq = 0;
    this._events = [];
    this._rejectedBoardings = [];
    this._damageLog = [];
    this._lastDamageTickByKey = new Map();
    this._checkpoints = new Map();

    this._recomputeDynamicLayers('init', false);
    this._planAllActiveAgents();
  }

  // -------------------------------------------------------------------------
  // Public Read-Only Queries
  // -------------------------------------------------------------------------

  get simTick(): number {
    return this._simTick;
  }

  get simMs(): number {
    return this._simMs;
  }

  get simSec(): number {
    return toSeconds(this._simMs);
  }

  get pathVersion(): number {
    return this._pathVersion;
  }

  getEvents(): readonly CampaignWorldEvent[] {
    return [...this._events];
  }

  getDamageLog(): readonly CampaignDamageRecord[] {
    return [...this._damageLog];
  }

  getRejectedBoardings(): readonly AirliftBoardingRejection[] {
    return [...this._rejectedBoardings];
  }

  getWeatherState(): WeatherRuntimeState {
    return { ...this._weather };
  }

  getFeatureState(featureId: string): DynamicFeatureRuntimeState | undefined {
    const f = this._features.get(featureId);
    if (!f) return undefined;
    return {
      id: f.spec.id,
      kind: f.spec.kind,
      coord: f.spec.coord,
      state: f.state,
      pendingTargetState: f.pendingTargetState,
      warningRemainingMs: f.warningRemainingMs,
      activeRemainingMs: f.activeRemainingMs,
      recedeRemainingMs: f.recedeRemainingMs,
      warningCount: f.warningCount,
      transitionCount: f.transitionCount,
      midChangeRestoreCount: f.midChangeRestoreCount,
      waterlineStep: f.waterlineStep,
    };
  }

  getAgentState(agentId: string): DynamicAgentRuntimeState | undefined {
    const a = this._agents.get(agentId);
    if (!a) return undefined;
    return {
      id: a.spec.id,
      name: a.spec.name,
      role: a.spec.role,
      movementClass: a.spec.movementClass,
      team: a.spec.team,
      x: a.x,
      z: a.z,
      tx: a.tx,
      tz: a.tz,
      goalTile: { ...a.goalTile },
      lastSafeTile: { ...a.lastSafeTile },
      hp: a.hp,
      maxHp: a.maxHp,
      status: a.status,
      pathVersion: a.pathVersion,
      route: a.route.map((t) => ({ ...t })),
      routeIndex: a.routeIndex,
      waitingOnFeatureId: a.waitingOnFeatureId,
      activeFallbackId: a.activeFallbackId,
      routeUsed: a.routeUsed,
      isCriticalPerson: Boolean(a.spec.isCriticalPerson),
      maxObservedStepDist: a.maxObservedStepDist,
      stalePathSteps: a.stalePathSteps,
      stallCount: a.stallCount,
      rerouteCount: a.rerouteCount,
    };
  }

  getCargoState(cargoId: string): CargoRuntimeState | undefined {
    const c = this._cargo.get(cargoId);
    if (!c) return undefined;
    return {
      id: c.spec.id,
      label: c.spec.label,
      kind: c.spec.kind,
      carrierId: c.carrierId,
      x: c.x,
      z: c.z,
      tx: c.tx,
      tz: c.tz,
      lastValidWalkableTile: { ...c.lastValidWalkableTile },
      targetDropTile: { ...c.targetDropTile },
      assignedReturnTile: c.assignedReturnTile ? { ...c.assignedReturnTile } : null,
      returnRouteId: c.returnRouteId,
      state: c.state,
      requiresFullRoad: Boolean(c.spec.requiresFullRoad),
      isCore: Boolean(c.spec.isCore),
    };
  }

  getAirliftState(flightId: string): AirliftFlightRuntimeState | undefined {
    const f = this._airlifts.get(flightId);
    if (!f) return undefined;
    return {
      id: f.spec.id,
      callsign: f.spec.callsign,
      team: f.spec.team,
      originPadId: f.originPadId,
      destinationPadId: f.destinationPadId,
      x: f.x,
      z: f.z,
      phase: f.phase,
      passengers: f.passengers.map((p) => ({ ...p })),
      unloadedPassengerIds: [...f.unloadedPassengerIds],
      liftCooldownMs: f.liftCooldownMs,
      protectedFinalApproach: f.protectedFinalApproach,
      groundedHoldCount: f.groundedHoldCount,
      groundFallbackPadId: f.groundFallbackPadId,
      completedLifts: f.completedLifts,
    };
  }

  isTilePassableForClass(tx: number, tz: number, movementClass: CampaignMovementClass): boolean {
    if (!isInsidePlayBounds(this.map, tx, tz)) return false;
    const idx = tileIdx(tx, tz);
    const override = this._tilePassabilityOverrides.get(idx);
    if (override) return override[movementClass];
    return isTilePassableForClass(this.map, tx, tz, movementClass, this._propBlocked);
  }

  getTileSpeedMult(tx: number, tz: number): number {
    const idx = tileIdx(tx, tz);
    return this._tileSpeedMults.get(idx) ?? 1.0;
  }

  getTileActiveHazards(tx: number, tz: number, movementClass: CampaignMovementClass): readonly ActiveTileHazard[] {
    const list = this._tileHazards.get(tileIdx(tx, tz));
    if (!list) return [];
    return list.filter((h) => h.affectedClasses.includes(movementClass));
  }

  hasDuplicateDamageTicks(): boolean {
    const seen = new Set<string>();
    for (const d of this._damageLog) {
      const key = `${d.simTick}:${d.featureId}:${d.agentId}`;
      if (seen.has(key)) return true;
      seen.add(key);
    }
    return false;
  }

  auditCriticalManifest(): CampaignCriticalManifestAudit {
    const people: CriticalPersonAuditEntry[] = [];
    const missingCriticalPersonIds: string[] = [];

    for (const a of this._agents.values()) {
      if (!a.spec.isCriticalPerson) continue;
      const safeStatus =
        a.hp > 0 &&
        (a.status === 'arrived' ||
          a.status === 'retreated_to_public_line' ||
          a.status === 'awaiting_recovery' ||
          a.status === 'rerouting_fallback' ||
          a.status === 'moving' ||
          a.status === 'halted_for_warning');
      const onPassable = this.isTilePassableForClass(a.tx, a.tz, a.spec.movementClass);
      const accounted = safeStatus && onPassable;
      if (!accounted) missingCriticalPersonIds.push(a.spec.id);
      people.push({
        id: a.spec.id,
        name: a.spec.name,
        status: a.status,
        tile: { tx: a.tx, tz: a.tz },
        routeUsed: a.routeUsed,
        accounted,
      });
    }

    const cargoEntries: CargoAuditEntry[] = [];
    const stuckCargoIds: string[] = [];
    let accountedCargo = 0;
    let totalCompulsoryCargo = 0;
    let accountedCompulsoryCargo = 0;

    for (const c of this._cargo.values()) {
      const onWalkable = this.isTilePassableForClass(c.tx, c.tz, 'infantry');
      const accounted =
        onWalkable &&
        (c.state === 'delivered' ||
          c.state === 'rerouted_return' ||
          c.state === 'dropped_on_ground' ||
          c.state === 'carried' ||
          c.state === 'recovered');
      if (accounted) accountedCargo += 1;
      if (!onWalkable) stuckCargoIds.push(c.spec.id);
      if (c.spec.kind === 'compulsory_cargo') {
        totalCompulsoryCargo += 1;
        if (accounted) accountedCompulsoryCargo += 1;
      }
      cargoEntries.push({
        id: c.spec.id,
        label: c.spec.label,
        kind: c.spec.kind,
        state: c.state,
        tile: { tx: c.tx, tz: c.tz },
        onWalkableTile: onWalkable,
        accounted,
      });
    }

    return {
      totalCriticalPeople: people.length,
      accountedCriticalPeople: people.length - missingCriticalPersonIds.length,
      missingCriticalPersonIds,
      allCriticalPeopleAccounted: missingCriticalPersonIds.length === 0,
      totalCargo: cargoEntries.length,
      accountedCargo,
      totalCompulsoryCargo,
      accountedCompulsoryCargo,
      stuckCargoIds,
      allCargoSafe: stuckCargoIds.length === 0 && accountedCargo === cargoEntries.length,
      people,
      cargo: cargoEntries,
    };
  }

  // -------------------------------------------------------------------------
  // Public Scripted Control Actions
  // -------------------------------------------------------------------------

  /**
   * Trigger a dynamic world feature transition. Disruptive / collision-changing transitions
   * ALWAYS enter their advance warning state for `warningLeadMs` before changing tile collision.
   */
  triggerFeatureTransition(featureId: string, targetState: AnyDynamicFeatureState): boolean {
    const f = this._features.get(featureId);
    if (!f) return false;
    if (f.state === targetState && f.pendingTargetState === null) return false;

    const meta = FEATURE_LIFECYCLE[f.spec.kind];
    const targetIsWarning = targetState === meta.warningState;
    const effectiveTarget: AnyDynamicFeatureState = targetIsWarning
      ? f.spec.kind === 'shed' && f.state === 'closed'
        ? 'open_passage'
        : meta.activeState
      : targetState;

    const requiresWarning =
      targetIsWarning ||
      isFeatureActiveState(f.spec.kind, effectiveTarget) ||
      (f.spec.kind === 'shed' && effectiveTarget === 'open_passage' && f.state !== 'open_passage');

    if (requiresWarning) {
      f.state = meta.warningState;
      f.pendingTargetState = effectiveTarget;
      f.warningRemainingMs = Math.max(CAMPAIGN_SIM_STEP_MS, Math.round(f.spec.warningLeadMs));
      f.warningCount += 1;
      if (f.spec.kind === 'flood_level') {
        f.waterlineStep = 1;
      }
      this._recomputeDynamicLayers(`warning:${featureId}`, false);
      this._emit('feature.warning_started', {
        featureId: f.spec.id,
        kind: f.spec.kind,
        coord: f.spec.coord,
        warningState: meta.warningState,
        targetState: effectiveTarget,
        warningLeadMs: f.spec.warningLeadMs,
        warningVisualCue: f.spec.warningVisualCue,
        warningAudioCueId: f.spec.warningAudioCueId,
        reachableFallbackId: f.spec.reachableFallback.id,
      });
      this._reactAgentsToFeatureWarning(f);
      return true;
    }

    const previousState = f.state;
    f.state = effectiveTarget;
    f.pendingTargetState = null;
    f.warningRemainingMs = 0;
    f.activeRemainingMs = 0;
    f.recedeRemainingMs =
      effectiveTarget === 'receding' ? Math.max(CAMPAIGN_SIM_STEP_MS, f.spec.recedeDurationMs ?? 1000) : 0;
    f.transitionCount += 1;
    if (f.spec.kind === 'flood_level') {
      f.waterlineStep = effectiveTarget === 'low' ? 0 : Math.max(1, (f.spec.collisionEffect.waterlineSteps ?? 3) - 1);
    }
    this._finalizeFeatureTransition(f, previousState, `transition:${featureId}:${effectiveTarget}`, true);
    return true;
  }

  /**
   * Restore or roll back a crossing/feature mid-warning or mid-change cleanly:
   * cancels pending transition, reverts grid collision, increments `pathVersion`,
   * replans affected vehicles from their exact current coordinates (zero teleports),
   * and inflicts zero damage ticks.
   */
  restoreFeatureMidChange(
    featureId: string,
    reason = 'mid_change_restore',
    explicitTargetState?: AnyDynamicFeatureState
  ): boolean {
    const f = this._features.get(featureId);
    if (!f) return false;

    const previousState = f.state;
    const meta = FEATURE_LIFECYCLE[f.spec.kind];
    let restoredState: AnyDynamicFeatureState = explicitTargetState ?? meta.restoredState;
    if (!explicitTargetState && f.spec.kind === 'shed') {
      restoredState = f.pendingTargetState === 'open_passage' ? 'closed' : 'open_passage';
    }

    f.state = restoredState;
    f.pendingTargetState = null;
    f.warningRemainingMs = 0;
    f.activeRemainingMs = 0;
    f.recedeRemainingMs = 0;
    f.midChangeRestoreCount += 1;
    if (f.spec.kind === 'flood_level') {
      f.waterlineStep = 0;
    }

    this._recomputeDynamicLayers(`restore:${featureId}`, true);

    const replannedAgentIds: string[] = [];
    for (const agent of this._agents.values()) {
      if (agent.hp <= 0 || agent.status === 'disabled' || agent.status === 'arrived') continue;
      const wasWaitingHere = agent.waitingOnFeatureId === featureId;
      if (wasWaitingHere || agent.pathVersion !== this._pathVersion) {
        if (wasWaitingHere) {
          agent.waitingOnFeatureId = null;
          agent.status = 'moving';
          agent.routeUsed = 'restored_primary';
        }
        this._replanAgentFromCurrentSpot(agent, undefined);
        replannedAgentIds.push(agent.spec.id);
      }
    }

    this._emit('feature.restored_mid_change', {
      featureId: f.spec.id,
      kind: f.spec.kind,
      previousState,
      restoredState,
      reason,
      pathVersion: this._pathVersion,
      replannedAgentIds,
    });
    this._publishExternalScriptedEvent(f, restoredState);
    return true;
  }

  triggerWeatherWindow(weatherWindowId: string): boolean {
    const win = this._weatherWindows.get(weatherWindowId);
    if (!win) return false;

    this._weather = {
      phase: 'warning_squall',
      activeWindowId: win.id,
      warningRemainingMs: Math.max(CAMPAIGN_SIM_STEP_MS, Math.round(win.warningLeadMs)),
      groundingRemainingMs: Math.max(CAMPAIGN_SIM_STEP_MS, Math.round(win.groundingDurationMs)),
      clearingRemainingMs: Math.max(0, Math.round(win.clearingDurationMs ?? 0)),
      windSpeedMult: Math.min(1.0, (1.0 + win.windSpeedMult) * 0.5),
      visibilityMult: Math.min(1.0, (1.0 + win.visibilityMult) * 0.5),
    };

    this._emit('weather.warning_started', {
      windowId: win.id,
      warningLeadMs: win.warningLeadMs,
      warningVisualCue: win.warningVisualCue,
      warningAudioCueId: win.warningAudioCueId,
    });
    this._protectCommittedFinalApproaches();
    return true;
  }

  clearWeather(reason = 'weather_cleared'): void {
    const prevId = this._weather.activeWindowId;
    this._weather = {
      phase: 'clear',
      activeWindowId: null,
      warningRemainingMs: 0,
      groundingRemainingMs: 0,
      clearingRemainingMs: 0,
      windSpeedMult: 1.0,
      visibilityMult: 1.0,
    };
    this._emit('weather.cleared', { windowId: prevId, reason });

    // Resume any grounded flights waiting for clear skies.
    for (const flight of this._airlifts.values()) {
      if (flight.phase === 'grounded_hold' && flight.pendingDestinationPadId) {
        const destId = flight.pendingDestinationPadId;
        flight.pendingDestinationPadId = null;
        this.requestAirliftLaunch(flight.spec.id, destId);
      }
    }
  }

  attemptAirliftBoard(flightId: string, passenger: CampaignAirliftPassengerSpec): boolean {
    const flight = this._airlifts.get(flightId);
    if (!flight) return false;
    const check = evaluateCampaignAirliftBoarding(passenger, flight, this._weather.phase);
    if (!check.allowed) {
      const rejection: AirliftBoardingRejection = {
        simTick: this._simTick,
        flightId,
        passengerId: passenger.id,
        passengerCategory: passenger.category,
        reason: check.reason ?? 'ineligible',
      };
      this._rejectedBoardings.push(rejection);
      this._emit('airlift.boarding_rejected', rejection);
      return false;
    }
    flight.passengers.push({ ...passenger });
    return true;
  }

  requestAirliftLaunch(flightId: string, destinationPadId: string): boolean {
    const flight = this._airlifts.get(flightId);
    const originPad = flight ? this._landingPads.get(flight.originPadId) : undefined;
    const destPad = this._landingPads.get(destinationPadId);
    if (!flight || !originPad || !destPad) return false;

    const originW = tileCenterWorld(originPad.tile);
    const destW = tileCenterWorld(destPad.tile);
    const dist = Math.hypot(destW.x - originW.x, destW.z - originW.z);

    if (flight.passengers.length > 0 && dist > DROPSHIP_RANGE + 1e-6) {
      const rejection: AirliftBoardingRejection = {
        simTick: this._simTick,
        flightId,
        passengerId: flight.passengers[0].id,
        passengerCategory: flight.passengers[0].category,
        reason: 'exceeds_dropship_range',
      };
      this._rejectedBoardings.push(rejection);
      this._emit('airlift.boarding_rejected', rejection);
      return false;
    }

    if (flight.liftCooldownMs > 0) {
      return false;
    }

    // Pause new departures during atmospheric grounding (or squall warning for loaded departures).
    if (
      this._weather.phase === 'grounded' ||
      (this._weather.phase === 'warning_squall' && flight.passengers.length > 0)
    ) {
      flight.phase = 'grounded_hold';
      flight.groundedHoldCount += 1;
      flight.pendingDestinationPadId = destinationPadId;
      this._emit('airlift.departure_grounded', {
        flightId: flight.spec.id,
        originPadId: flight.originPadId,
        weatherWindowId: this._weather.activeWindowId ?? 'unknown',
      });
      if (originPad.groundFallbackCoord) {
        flight.groundFallbackPadId = originPad.id;
        this._emit('airlift.ground_fallback_assigned', {
          flightId: flight.spec.id,
          fallbackPadId: originPad.id,
          fallbackCoord: originPad.groundFallbackCoord,
        });
      }
      return false;
    }

    flight.destinationPadId = destinationPadId;
    flight.phase = flight.passengers.length > 0 ? 'en_route' : 'returning_empty';
    return true;
  }

  dropCargo(cargoId: string, reason = 'courier_dropped', disableCarrier = false): boolean {
    const cargo = this._cargo.get(cargoId);
    if (!cargo || cargo.state === 'delivered') return false;

    let preferredTile = cargo.lastValidWalkableTile;
    if (cargo.carrierId) {
      const carrier = this._agents.get(cargo.carrierId);
      if (carrier) {
        preferredTile = carrier.lastSafeTile;
        if (disableCarrier) {
          carrier.hp = 0;
          carrier.status = 'disabled';
          carrier.route = [];
        }
      }
    }

    const safeTile = this._findNearestSafeTile(preferredTile, 'infantry', true);
    const w = tileCenterWorld(safeTile);
    cargo.carrierId = null;
    cargo.tx = safeTile.tx;
    cargo.tz = safeTile.tz;
    cargo.x = w.x;
    cargo.z = w.z;
    cargo.lastValidWalkableTile = { ...safeTile };
    cargo.state = 'dropped_on_ground';

    this._emit('cargo.dropped_safely', {
      cargoId: cargo.spec.id,
      tile: { ...safeTile },
      reason,
    });

    this._ensureCompulsoryCargoReturnRoute(cargo);
    return true;
  }

  saveCheckpoint(checkpointId: string): CampaignWorldDynamicsSnapshot {
    const snapshot = this.exportSnapshot();
    this._checkpoints.set(checkpointId, {
      snapshot,
      damageLedgerEntries: [...this._lastDamageTickByKey.entries()],
    });
    this._emit('checkpoint.saved', { checkpointId, pathVersion: this._pathVersion });
    return snapshot;
  }

  restoreCheckpoint(checkpointId: string): boolean {
    const record = this._checkpoints.get(checkpointId);
    if (!record) return false;
    const bumpedVersion = Math.max(this._pathVersion, record.snapshot.pathVersion) + 1;
    this.restoreSnapshot(record.snapshot, bumpedVersion);
    this._lastDamageTickByKey.clear();
    for (const [k, v] of record.damageLedgerEntries) {
      this._lastDamageTickByKey.set(k, v);
    }
    this._emit('checkpoint.restored', { checkpointId, pathVersion: this._pathVersion });
    return true;
  }

  exportSnapshot(): CampaignWorldDynamicsSnapshot {
    const features: Record<string, DynamicFeatureRuntimeState> = {};
    for (const id of this._featureOrder) {
      const s = this.getFeatureState(id);
      if (s) features[id] = s;
    }
    const airlifts: Record<string, AirliftFlightRuntimeState> = {};
    for (const id of this._airlifts.keys()) {
      const s = this.getAirliftState(id);
      if (s) airlifts[id] = s;
    }
    const agents: Record<string, DynamicAgentRuntimeState> = {};
    for (const id of this._agents.keys()) {
      const s = this.getAgentState(id);
      if (s) agents[id] = s;
    }
    const cargo: Record<string, CargoRuntimeState> = {};
    for (const id of this._cargo.keys()) {
      const s = this.getCargoState(id);
      if (s) cargo[id] = s;
    }

    return {
      schemaVersion: CAMPAIGN_WORLD_DYNAMICS_SCHEMA_VERSION,
      scenarioId: this.scenarioId,
      simTick: this._simTick,
      simMs: this._simMs,
      pathVersion: this._pathVersion,
      features,
      weather: { ...this._weather },
      airlifts,
      agents,
      cargo,
      rejectedBoardings: this._rejectedBoardings.map((r) => ({ ...r })),
      damageLog: this._damageLog.map((d) => ({ ...d })),
      executedScheduleIds: [...this._executedScheduleIds].sort(),
    };
  }

  restoreSnapshot(snapshot: CampaignWorldDynamicsSnapshot, overridePathVersion?: number): void {
    this._simTick = snapshot.simTick;
    this._simMs = snapshot.simMs;
    this._pathVersion = overridePathVersion ?? Math.max(this._pathVersion + 1, snapshot.pathVersion);
    this._weather = { ...snapshot.weather };

    for (const [id, f] of this._features.entries()) {
      const saved = snapshot.features[id];
      if (!saved) continue;
      f.state = saved.state;
      f.pendingTargetState = saved.pendingTargetState;
      f.warningRemainingMs = saved.warningRemainingMs;
      f.activeRemainingMs = saved.activeRemainingMs;
      f.recedeRemainingMs = saved.recedeRemainingMs;
      f.warningCount = saved.warningCount;
      f.transitionCount = saved.transitionCount;
      f.midChangeRestoreCount = saved.midChangeRestoreCount;
      f.waterlineStep = saved.waterlineStep;
    }

    for (const [id, air] of this._airlifts.entries()) {
      const saved = snapshot.airlifts[id];
      if (!saved) continue;
      air.originPadId = saved.originPadId;
      air.destinationPadId = saved.destinationPadId;
      air.x = saved.x;
      air.z = saved.z;
      air.phase = saved.phase;
      air.passengers = saved.passengers.map((p) => ({ ...p }));
      air.unloadedPassengerIds = [...saved.unloadedPassengerIds];
      air.liftCooldownMs = saved.liftCooldownMs;
      air.protectedFinalApproach = saved.protectedFinalApproach;
      air.groundedHoldCount = saved.groundedHoldCount;
      air.groundFallbackPadId = saved.groundFallbackPadId;
      air.completedLifts = saved.completedLifts;
    }

    for (const [id, ag] of this._agents.entries()) {
      const saved = snapshot.agents[id];
      if (!saved) continue;
      ag.x = saved.x;
      ag.z = saved.z;
      ag.tx = saved.tx;
      ag.tz = saved.tz;
      ag.goalTile = { ...saved.goalTile };
      ag.lastSafeTile = { ...saved.lastSafeTile };
      ag.hp = saved.hp;
      ag.maxHp = saved.maxHp;
      ag.status = saved.status;
      ag.pathVersion = saved.pathVersion;
      ag.route = saved.route.map((t) => ({ ...t }));
      ag.routeIndex = saved.routeIndex;
      ag.waitingOnFeatureId = saved.waitingOnFeatureId;
      ag.activeFallbackId = saved.activeFallbackId;
      ag.routeUsed = saved.routeUsed;
      ag.maxObservedStepDist = saved.maxObservedStepDist;
      ag.stalePathSteps = saved.stalePathSteps;
      ag.stallCount = saved.stallCount;
      ag.rerouteCount = saved.rerouteCount;
    }

    for (const [id, c] of this._cargo.entries()) {
      const saved = snapshot.cargo[id];
      if (!saved) continue;
      c.carrierId = saved.carrierId;
      c.x = saved.x;
      c.z = saved.z;
      c.tx = saved.tx;
      c.tz = saved.tz;
      c.lastValidWalkableTile = { ...saved.lastValidWalkableTile };
      c.targetDropTile = { ...saved.targetDropTile };
      c.assignedReturnTile = saved.assignedReturnTile ? { ...saved.assignedReturnTile } : null;
      c.returnRouteId = saved.returnRouteId;
      c.state = saved.state;
    }

    this._rejectedBoardings = snapshot.rejectedBoardings.map((r) => ({ ...r }));
    this._damageLog = snapshot.damageLog.map((d) => ({ ...d }));
    this._executedScheduleIds.clear();
    for (const sid of snapshot.executedScheduleIds) {
      this._executedScheduleIds.add(sid);
    }

    this._recomputeDynamicLayers('restore_snapshot', false);
    this._pathfinder?.invalidateReachabilityCache?.();
    for (const agent of this._agents.values()) {
      if (agent.hp > 0 && agent.status !== 'arrived' && agent.status !== 'disabled') {
        this._replanAgentFromCurrentSpot(agent, undefined);
      }
    }
  }

  computeStateHash(): string {
    return computeCanonicalHash(this.exportSnapshot());
  }

  // -------------------------------------------------------------------------
  // Deterministic 20 Hz Simulation Tick
  // -------------------------------------------------------------------------

  step(dt = CAMPAIGN_SIM_DT): void {
    const stepMs = computeStepDurationMs(dt);
    const stepSec = stepMs / 1000;
    this._simTick += 1;
    this._simMs += stepMs;

    this._runScheduledActionsForTick();
    this._advanceFeatureTimers(stepMs);
    this._advanceWeatherTimers(stepMs);
    this._advanceAirlifts(stepMs, stepSec);
    this._advanceAgents(stepSec);
    this._applyActiveTileHazards(stepSec);
    this._enforceCargoSafetyInvariants();
  }

  stepTicks(ticks: number, dt = CAMPAIGN_SIM_DT): void {
    const count = Math.max(0, Math.trunc(ticks));
    for (let i = 0; i < count; i++) {
      this.step(dt);
    }
  }

  // -------------------------------------------------------------------------
  // Internal Subsystems
  // -------------------------------------------------------------------------

  private _emit<K extends CampaignWorldEventKind>(
    kind: K,
    payload: CampaignWorldEventPayloadMap[K]
  ): CampaignWorldEventEnvelope<K> {
    this._eventSeq += 1;
    const env: CampaignWorldEventEnvelope<K> = {
      seq: this._eventSeq,
      simTick: this._simTick,
      simSec: toSeconds(this._simMs),
      kind,
      payload,
    };
    this._events.push(env as CampaignWorldEvent);
    return env;
  }

  private _publishExternalScriptedEvent(f: MutableFeatureState, state: AnyDynamicFeatureState): void {
    if (!this._eventBus) return;
    const timing = { simTick: this._simTick, simSec: toSeconds(this._simMs) };
    if (f.spec.kind === 'steam_vent') {
      this._eventBus.publish(
        'scripted.hazard_triggered',
        {
          hazardId: f.spec.id,
          coord: f.spec.coord,
          active: state === 'active_hazard',
          summary: `${f.spec.name}: ${state}`,
        },
        timing
      );
      return;
    }
    const routeState: 'opened' | 'closed' | 'diverted' | 'collapsed' =
      state === 'retracted_or_collapsed' ? 'collapsed' : isFeatureActiveState(f.spec.kind, state) ? 'closed' : 'opened';
    this._eventBus.publish(
      'scripted.route_changed',
      {
        routeId: f.spec.id,
        coords: [f.spec.coord],
        state: routeState,
        reason: `${f.spec.name}: ${state}`,
      },
      timing
    );
  }

  private _runScheduledActionsForTick(): void {
    for (let i = 0; i < this._schedule.length; i++) {
      const ev = this._schedule[i];
      if (ev.atTick !== this._simTick || this._executedScheduleIds.has(ev.id)) continue;
      this._executedScheduleIds.add(ev.id);
      this._executeAction(ev.action);
    }
  }

  private _executeAction(action: CampaignWorldScriptAction): void {
    switch (action.kind) {
      case 'trigger_feature':
        this.triggerFeatureTransition(action.featureId, action.targetState);
        break;
      case 'restore_feature_mid_change':
        this.restoreFeatureMidChange(action.featureId, action.reason, action.targetState);
        break;
      case 'trigger_weather':
        this.triggerWeatherWindow(action.weatherWindowId);
        break;
      case 'clear_weather':
        this.clearWeather(action.reason);
        break;
      case 'drop_cargo':
        this.dropCargo(action.cargoId, action.reason, action.disableCarrier);
        break;
      case 'attempt_airlift_board':
        this.attemptAirliftBoard(action.flightId, action.passenger);
        break;
      case 'request_airlift_launch':
        this.requestAirliftLaunch(action.flightId, action.destinationPadId);
        break;
      case 'save_checkpoint':
        this.saveCheckpoint(action.checkpointId);
        break;
      case 'restore_checkpoint':
        this.restoreCheckpoint(action.checkpointId);
        break;
    }
  }

  private _finalizeFeatureTransition(
    f: MutableFeatureState,
    previousState: AnyDynamicFeatureState,
    reason: string,
    publishExternal: boolean
  ): void {
    this._recomputeDynamicLayers(reason, true);
    this._emit('feature.state_changed', {
      featureId: f.spec.id,
      kind: f.spec.kind,
      coord: f.spec.coord,
      previousState,
      nextState: f.state,
      pathVersion: this._pathVersion,
    });
    if (publishExternal) {
      this._publishExternalScriptedEvent(f, f.state);
    }
    this._resolveAgentsAfterCollisionChange(f);
  }

  private _advanceFeatureTimers(stepMs: number): void {
    for (const id of this._featureOrder) {
      const f = this._features.get(id)!;

      if (f.warningRemainingMs > 0 && f.pendingTargetState !== null) {
        f.warningRemainingMs = Math.max(0, f.warningRemainingMs - stepMs);
        if (f.warningRemainingMs === 0) {
          const previousState = f.state;
          const nextState = f.pendingTargetState;
          f.state = nextState;
          f.pendingTargetState = null;
          f.transitionCount += 1;
          if (isFeatureActiveState(f.spec.kind, nextState) && (f.spec.activeDurationMs ?? 0) > 0) {
            f.activeRemainingMs = Math.round(f.spec.activeDurationMs!);
          }
          if (f.spec.kind === 'flood_level') {
            f.waterlineStep = nextState === 'flooded' ? (f.spec.collisionEffect.waterlineSteps ?? 3) : 0;
          }
          this._finalizeFeatureTransition(f, previousState, `commit:${f.spec.id}:${nextState}`, true);
        }
        continue;
      }

      if (f.activeRemainingMs > 0 && isFeatureActiveState(f.spec.kind, f.state)) {
        f.activeRemainingMs = Math.max(0, f.activeRemainingMs - stepMs);
        if (f.activeRemainingMs === 0) {
          const previousState = f.state;
          const meta = FEATURE_LIFECYCLE[f.spec.kind];
          if (f.spec.kind === 'flood_level' && (f.spec.recedeDurationMs ?? 0) > 0) {
            f.state = 'receding';
            f.recedeRemainingMs = Math.round(f.spec.recedeDurationMs!);
            f.waterlineStep = Math.max(1, (f.spec.collisionEffect.waterlineSteps ?? 3) - 1);
          } else {
            f.state = meta.restoredState;
            f.waterlineStep = 0;
          }
          f.transitionCount += 1;
          this._finalizeFeatureTransition(f, previousState, `expire:${f.spec.id}:${f.state}`, true);
        }
        continue;
      }

      if (f.recedeRemainingMs > 0 && f.state === 'receding') {
        f.recedeRemainingMs = Math.max(0, f.recedeRemainingMs - stepMs);
        const totalRecede = Math.max(1, f.spec.recedeDurationMs ?? 1000);
        const steps = Math.max(2, f.spec.collisionEffect.waterlineSteps ?? 3);
        const frac = f.recedeRemainingMs / totalRecede;
        f.waterlineStep = f.recedeRemainingMs === 0 ? 0 : Math.max(1, Math.ceil(frac * (steps - 1)));
        if (f.recedeRemainingMs === 0) {
          const previousState = f.state;
          f.state = 'low';
          f.transitionCount += 1;
          this._finalizeFeatureTransition(f, previousState, `receded:${f.spec.id}`, false);
        }
      }
    }
  }

  private _advanceWeatherTimers(stepMs: number): void {
    const win = this._weather.activeWindowId ? this._weatherWindows.get(this._weather.activeWindowId) : undefined;
    if (!win || this._weather.phase === 'clear') return;

    if (this._weather.phase === 'warning_squall') {
      this._weather.warningRemainingMs = Math.max(0, this._weather.warningRemainingMs - stepMs);
      if (this._weather.warningRemainingMs === 0) {
        this._weather.phase = 'grounded';
        this._weather.windSpeedMult = win.windSpeedMult;
        this._weather.visibilityMult = win.visibilityMult;

        const protectedIds = this._protectCommittedFinalApproaches();
        const pausedIds: string[] = [];
        for (const flight of this._airlifts.values()) {
          if (flight.phase === 'staging' || flight.phase === 'boarding') {
            flight.phase = 'grounded_hold';
            flight.groundedHoldCount += 1;
            pausedIds.push(flight.spec.id);
          }
        }
        this._emit('weather.grounded', {
          windowId: win.id,
          groundingDurationMs: win.groundingDurationMs,
          protectedFlightIds: protectedIds,
          pausedFlightIds: pausedIds,
        });
      }
      return;
    }

    if (this._weather.phase === 'grounded') {
      this._weather.groundingRemainingMs = Math.max(0, this._weather.groundingRemainingMs - stepMs);
      if (this._weather.groundingRemainingMs === 0) {
        if (this._weather.clearingRemainingMs > 0) {
          this._weather.phase = 'clearing';
          this._weather.windSpeedMult = Math.min(1.0, (1.0 + win.windSpeedMult) * 0.5);
          this._weather.visibilityMult = Math.min(1.0, (1.0 + win.visibilityMult) * 0.5);
        } else {
          this.clearWeather('grounding_window_ended');
        }
      }
      return;
    }

    if (this._weather.phase === 'clearing') {
      this._weather.clearingRemainingMs = Math.max(0, this._weather.clearingRemainingMs - stepMs);
      if (this._weather.clearingRemainingMs === 0) {
        this.clearWeather('clearing_completed');
      }
    }
  }

  private _protectCommittedFinalApproaches(): string[] {
    const protectedIds: string[] = [];
    for (const flight of this._airlifts.values()) {
      if (flight.passengers.length === 0) continue;
      if (flight.phase === 'final_approach' || flight.phase === 'unloading') {
        if (!flight.protectedFinalApproach) {
          flight.protectedFinalApproach = true;
          this._emit('airlift.final_approach_protected', {
            flightId: flight.spec.id,
            destinationPadId: flight.destinationPadId,
            passengerCount: flight.passengers.length,
          });
        }
        protectedIds.push(flight.spec.id);
      } else if (flight.phase === 'en_route') {
        const destPad = this._landingPads.get(flight.destinationPadId);
        if (!destPad) continue;
        const destW = tileCenterWorld(destPad.tile);
        const radius = flight.spec.finalApproachRadiusUnits ?? DEFAULT_FINAL_APPROACH_RADIUS;
        if (Math.hypot(destW.x - flight.x, destW.z - flight.z) <= radius) {
          flight.phase = 'final_approach';
          flight.protectedFinalApproach = true;
          protectedIds.push(flight.spec.id);
          this._emit('airlift.final_approach_protected', {
            flightId: flight.spec.id,
            destinationPadId: flight.destinationPadId,
            passengerCount: flight.passengers.length,
          });
        }
      }
    }
    return protectedIds;
  }

  private _advanceAirlifts(stepMs: number, stepSec: number): void {
    for (const flight of this._airlifts.values()) {
      if (flight.liftCooldownMs > 0) {
        flight.liftCooldownMs = Math.max(0, flight.liftCooldownMs - stepMs);
      }

      if (flight.phase !== 'en_route' && flight.phase !== 'final_approach' && flight.phase !== 'returning_empty') {
        continue;
      }

      const destPad = this._landingPads.get(flight.destinationPadId);
      if (!destPad) continue;
      const destW = tileCenterWorld(destPad.tile);
      const dx = destW.x - flight.x;
      const dz = destW.z - flight.z;
      const dist = Math.hypot(dx, dz);

      const finalRadius = flight.spec.finalApproachRadiusUnits ?? DEFAULT_FINAL_APPROACH_RADIUS;
      if (flight.phase === 'en_route' && flight.passengers.length > 0 && dist <= finalRadius) {
        flight.phase = 'final_approach';
      }

      // Loaded flights in final_approach keep steady protected approach speed; en_route respects wind.
      const windMult = flight.phase === 'final_approach' ? 1.0 : this._weather.windSpeedMult;
      const maxStep = Math.max(0.1, flight.spec.speedUnitsPerSec * windMult * stepSec);

      if (dist <= maxStep + 1e-6) {
        flight.x = destW.x;
        flight.z = destW.z;
        if (flight.passengers.length > 0) {
          const unloaded = flight.passengers.map((p) => p.id);
          flight.unloadedPassengerIds.push(...unloaded);
          flight.passengers = [];
          flight.originPadId = flight.destinationPadId;
          flight.liftCooldownMs = DROPSHIP_COOLDOWN * 1000;
          flight.completedLifts += 1;
          flight.phase = 'completed';
          this._emit('airlift.landed', {
            flightId: flight.spec.id,
            destinationPadId: flight.destinationPadId,
            unloadedPassengerIds: unloaded,
            cooldownMs: flight.liftCooldownMs,
          });
        } else {
          flight.originPadId = flight.destinationPadId;
          flight.phase = this._weather.phase === 'grounded' ? 'grounded_hold' : 'staging';
        }
      } else {
        flight.x += (dx / dist) * maxStep;
        flight.z += (dz / dist) * maxStep;
      }
    }
  }

  private _recomputeDynamicLayers(reason: string, forceBumpPathVersion: boolean): void {
    const nextOverrides = new Map<number, MovementClassPassability>();
    const nextHazards = new Map<number, ActiveTileHazard[]>();
    const nextSpeedMults = new Map<number, number>();
    const nextWarningFeatures = new Map<number, string[]>();

    // 1. Reset controlled tiles to exact recorded baseline first (guarantees zero rollback drift!).
    const prevWalk = new Map<number, number>();
    const prevBuild = new Map<number, number>();
    const prevInfantry = new Map<number, number>();
    const prevBiome = new Map<number, number>();
    for (const [idx, base] of this._baselineTiles.entries()) {
      prevWalk.set(idx, this.map.walkGrid[idx]);
      prevBuild.set(idx, this.map.buildGrid[idx]);
      prevInfantry.set(idx, this.map.campaign.infantryOnlyMask[idx]);
      prevBiome.set(idx, this.map.biomes[idx]);
      this.map.walkGrid[idx] = base.walk;
      this.map.buildGrid[idx] = base.build;
      this.map.biomes[idx] = base.biome;
      this.map.campaign.infantryOnlyMask[idx] = base.infantryOnly;
    }

    // 2. Overlay all features in deterministic declaration order.
    const severedLinks = new Set<number>(this._initiallySeveredLinkIds);
    const reopenedLinks = new Set<number>();

    for (const id of this._featureOrder) {
      const f = this._features.get(id)!;
      const eff = f.spec.collisionEffect;
      const isWarning = isFeatureWarningState(f.spec.kind, f.state);
      const isActive = isFeatureActiveState(f.spec.kind, f.state);
      const isOpen = isFeatureOpenState(f.spec.kind, f.state);

      if (f.spec.linkedCrossingIds) {
        for (const crId of f.spec.linkedCrossingIds) {
          const linkId = this._crossingToLinkId.get(crId);
          if (linkId === undefined) continue;
          if (isActive) {
            severedLinks.add(linkId);
            reopenedLinks.delete(linkId);
          } else if (isOpen) {
            severedLinks.delete(linkId);
            reopenedLinks.add(linkId);
          }
        }
      }

      for (const idx of f.tileIndices) {
        if (isWarning) {
          let list = nextWarningFeatures.get(idx);
          if (!list) {
            list = [];
            nextWarningFeatures.set(idx, list);
          }
          list.push(f.spec.id);
          if (eff.warningSpeedMult !== undefined) {
            nextSpeedMults.set(idx, Math.min(nextSpeedMults.get(idx) ?? 1.0, eff.warningSpeedMult));
          }
          // Preserve pre-change collision state throughout the advance warning window.
          const preWarningClosed = f.spec.kind === 'shed' && f.pendingTargetState === 'open_passage';
          if (preWarningClosed) {
            this.map.walkGrid[idx] = eff.activeWalkGridValue;
            this.map.buildGrid[idx] = eff.activeBuildGridValue;
            nextOverrides.set(idx, { ...eff.activeClassPassability });
          } else {
            this._applyOpenTileOverlay(idx, f, nextOverrides);
          }
        } else if (isActive) {
          this.map.walkGrid[idx] = eff.activeWalkGridValue;
          this.map.buildGrid[idx] = eff.activeBuildGridValue;
          if (eff.activeBiomeOverride !== undefined) {
            this.map.biomes[idx] = eff.activeBiomeOverride;
          }
          if (eff.activeInfantryOnlyOverride !== undefined) {
            this.map.campaign.infantryOnlyMask[idx] = eff.activeInfantryOnlyOverride;
          }
          nextOverrides.set(idx, intersectPassability(nextOverrides.get(idx), eff.activeClassPassability));
          if (eff.activeSpeedMult !== undefined) {
            nextSpeedMults.set(idx, Math.min(nextSpeedMults.get(idx) ?? 1.0, eff.activeSpeedMult));
          }
          if (eff.hazardDps > 0) {
            let hList = nextHazards.get(idx);
            if (!hList) {
              hList = [];
              nextHazards.set(idx, hList);
            }
            hList.push({
              featureId: f.spec.id,
              hazardDps: eff.hazardDps,
              hazardKind: eff.hazardKind,
              affectedClasses: defaultHazardClasses(f.spec),
            });
          }
        } else if (isOpen) {
          this._applyOpenTileOverlay(idx, f, nextOverrides);
          if (f.state === 'receding' && eff.warningSpeedMult !== undefined) {
            nextSpeedMults.set(idx, Math.min(nextSpeedMults.get(idx) ?? 1.0, eff.warningSpeedMult));
          }
        }
      }
    }

    // Sync worldGraph links cleanly.
    for (const link of this.map.worldGraph.links) {
      if (severedLinks.has(link.id)) link.state = 'severed';
      else if (reopenedLinks.has(link.id)) link.state = 'intact';
    }

    let changedTileCount = 0;
    let terrainChanged = false;
    for (const idx of this._baselineTiles.keys()) {
      const passChanged = !this._passabilityEquals(this._tilePassabilityOverrides.get(idx), nextOverrides.get(idx));
      if (
        prevWalk.get(idx) !== this.map.walkGrid[idx] ||
        prevBuild.get(idx) !== this.map.buildGrid[idx] ||
        prevInfantry.get(idx) !== this.map.campaign.infantryOnlyMask[idx] ||
        passChanged
      ) {
        changedTileCount += 1;
      }
      if (prevBiome.get(idx) !== this.map.biomes[idx]) terrainChanged = true;
    }
    // A shed about to open changes its terrain type before its walk value. Routes read both.
    if (terrainChanged) this._pathfinder?.invalidateReachabilityCache?.();

    this._tilePassabilityOverrides = nextOverrides;
    this._tileHazards = nextHazards;
    this._tileSpeedMults = nextSpeedMults;
    this._warningTileFeatures = nextWarningFeatures;

    if (forceBumpPathVersion || changedTileCount > 0) {
      this._pathVersion += 1;
      this._pathfinder?.invalidateReachabilityCache?.();
      this._emit('collision.updated', {
        pathVersion: this._pathVersion,
        changedTileCount,
        reason,
      });
    }
  }

  private _applyOpenTileOverlay(
    idx: number,
    f: MutableFeatureState,
    nextOverrides: Map<number, MovementClassPassability>
  ): void {
    const eff = f.spec.collisionEffect;
    if (f.spec.kind === 'shed' || f.spec.kind === 'temporary_bridge' || f.spec.kind === 'closing_gallery') {
      this.map.walkGrid[idx] = 1;
      this.map.buildGrid[idx] = 0;
    }
    if (eff.openBiomeOverride !== undefined) {
      this.map.biomes[idx] = eff.openBiomeOverride;
    }
    if (eff.openInfantryOnlyOverride !== undefined) {
      this.map.campaign.infantryOnlyMask[idx] = eff.openInfantryOnlyOverride;
    }
    if (eff.openClassPassability) {
      nextOverrides.set(idx, { ...eff.openClassPassability });
    }
  }

  private _passabilityEquals(
    a: MovementClassPassability | undefined,
    b: MovementClassPassability | undefined
  ): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
      a.infantry === b.infantry &&
      a.wheeled === b.wheeled &&
      a.tracked === b.tracked &&
      a.hover === b.hover &&
      a.amphibious === b.amphibious &&
      a.air === b.air
    );
  }

  private _planAllActiveAgents(): void {
    for (const agent of this._agents.values()) {
      if (agent.hp <= 0 || agent.status === 'disabled') continue;
      this._replanAgentFromCurrentSpot(agent, undefined);
    }
  }

  private _collectActiveHazardTileSet(movementClass: CampaignMovementClass): Set<number> {
    const out = new Set<number>();
    for (const [idx, list] of this._tileHazards.entries()) {
      if (list.some((h) => h.affectedClasses.includes(movementClass))) {
        out.add(idx);
      }
    }
    return out;
  }

  private _replanAgentFromCurrentSpot(agent: MutableAgentState, extraAvoidTiles?: ReadonlySet<number>): boolean {
    const avoid = this._collectActiveHazardTileSet(agent.spec.movementClass);
    if (extraAvoidTiles) {
      for (const idx of extraAvoidTiles) avoid.add(idx);
    }

    const curTile = { tx: agent.tx, tz: agent.tz };
    const path = findDeterministicTilePath(
      this.map,
      curTile,
      agent.goalTile,
      agent.spec.movementClass,
      (tx, tz) => this.isTilePassableForClass(tx, tz, agent.spec.movementClass),
      avoid
    );
    agent.pathVersion = this._pathVersion;
    if (path.length > 0) {
      agent.route = path;
      agent.routeIndex = path.length > 1 ? 1 : 0;
      return true;
    }
    agent.route = [];
    agent.routeIndex = 0;
    return false;
  }

  private _featureWillAffectClass(f: MutableFeatureState, movementClass: CampaignMovementClass): boolean {
    if (f.pendingTargetState === null) return false;
    if (!isFeatureActiveState(f.spec.kind, f.pendingTargetState)) return false;
    const blocksClass = !f.spec.collisionEffect.activeClassPassability[movementClass];
    const damagesClass = f.spec.collisionEffect.hazardDps > 0 && defaultHazardClasses(f.spec).includes(movementClass);
    return blocksClass || damagesClass;
  }

  private _pickNearestApproachTile(
    f: MutableFeatureState,
    refTile: TilePoint,
    movementClass: CampaignMovementClass
  ): TilePoint {
    let best: TilePoint | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const cand of f.spec.approachTiles) {
      if (f.tileSet.has(tileIdx(cand.tx, cand.tz))) continue;
      if (!this.isTilePassableForClass(cand.tx, cand.tz, movementClass)) continue;
      const d = Math.hypot(cand.tx - refTile.tx, cand.tz - refTile.tz);
      if (d < bestDist) {
        bestDist = d;
        best = cand;
      }
    }
    return best ?? refTile;
  }

  private _reactAgentsToFeatureWarning(f: MutableFeatureState): void {
    for (const agent of this._agents.values()) {
      if (agent.hp <= 0 || agent.status === 'disabled' || agent.status === 'arrived') continue;
      if (!this._featureWillAffectClass(f, agent.spec.movementClass)) continue;

      const curIdx = tileIdx(agent.tx, agent.tz);
      if (f.tileSet.has(curIdx)) {
        // Agent is currently on warning tiles: smoothly drive/step off toward nearest same-side safe approach!
        const safeApproach = this._pickNearestApproachTile(f, agent.lastSafeTile, agent.spec.movementClass);
        const retreatPath = findDeterministicTilePath(
          this.map,
          { tx: agent.tx, tz: agent.tz },
          safeApproach,
          agent.spec.movementClass,
          (tx, tz) => this.isTilePassableForClass(tx, tz, agent.spec.movementClass)
        );
        if (retreatPath.length > 0) {
          agent.route = retreatPath;
          agent.routeIndex = retreatPath.length > 1 ? 1 : 0;
          agent.pathVersion = this._pathVersion;
          agent.waitingOnFeatureId = f.spec.id;
        }
        continue;
      }

      const routeCrossesWarning = agent.route
        .slice(agent.routeIndex)
        .some((pt) => f.tileSet.has(tileIdx(pt.tx, pt.tz)));
      if (!routeCrossesWarning) continue;

      if (agent.spec.haltOnWarning || agent.spec.role === 'hauler') {
        // Halt safely off the warning tiles (wait for mid-change restore or full closure -> fallback).
        const nextTile = agent.route[agent.routeIndex];
        if (nextTile && f.tileSet.has(tileIdx(nextTile.tx, nextTile.tz))) {
          this._haltAgentForWarning(agent, f.spec.id);
        } else {
          // Trim route so it stops cleanly at the last safe tile before entering the warning zone.
          const trimmed: TilePoint[] = [];
          for (let i = 0; i < agent.route.length; i++) {
            if (i >= agent.routeIndex && f.tileSet.has(tileIdx(agent.route[i].tx, agent.route[i].tz))) break;
            trimmed.push(agent.route[i]);
          }
          if (trimmed.length <= agent.routeIndex) {
            this._haltAgentForWarning(agent, f.spec.id);
          } else {
            agent.route = trimmed;
            agent.waitingOnFeatureId = f.spec.id;
          }
        }
      } else {
        // Non-halting agent: try detouring around warning tiles immediately.
        const detourOk = this._replanAgentFromCurrentSpot(agent, f.tileSet);
        if (detourOk) {
          agent.status = 'rerouting_fallback';
          agent.activeFallbackId = f.spec.reachableFallback.id;
          agent.routeUsed = 'fallback_return_route';
          agent.rerouteCount += 1;
          this._emit('agent.rerouted', {
            agentId: agent.spec.id,
            fallbackId: f.spec.reachableFallback.id,
            pathVersion: this._pathVersion,
            fromTile: { tx: agent.tx, tz: agent.tz },
            toTile: { ...agent.goalTile },
          });
        } else {
          this._haltAgentForWarning(agent, f.spec.id);
        }
      }
    }
  }

  private _haltAgentForWarning(agent: MutableAgentState, featureId: string): void {
    if (agent.status === 'halted_for_warning' && agent.waitingOnFeatureId === featureId) return;
    agent.status = 'halted_for_warning';
    agent.waitingOnFeatureId = featureId;
    agent.route = [];
    agent.routeIndex = 0;
    agent.stallCount += 1;
    this._emit('agent.halted_for_warning', {
      agentId: agent.spec.id,
      featureId,
      tile: { tx: agent.tx, tz: agent.tz },
    });
  }

  private _resolveAgentsAfterCollisionChange(changedFeature: MutableFeatureState): void {
    const isNowClosed = isFeatureActiveState(changedFeature.spec.kind, changedFeature.state);

    for (const agent of this._agents.values()) {
      if (agent.hp <= 0 || agent.status === 'disabled' || agent.status === 'arrived') continue;

      // 1. If agent somehow remained on a newly impassable tile, settle cleanly onto same-side valid tile.
      if (!this.isTilePassableForClass(agent.tx, agent.tz, agent.spec.movementClass)) {
        const safeTile = this._findNearestSameSideOpenTile(agent, changedFeature);
        const targetW = tileCenterWorld(safeTile);
        const stepDist = Math.hypot(targetW.x - agent.x, targetW.z - agent.z);
        agent.maxObservedStepDist = Math.max(agent.maxObservedStepDist, stepDist);
        agent.x = targetW.x;
        agent.z = targetW.z;
        agent.tx = safeTile.tx;
        agent.tz = safeTile.tz;
        agent.lastSafeTile = { ...safeTile };
      }

      // 2. Clear warning wait if this feature finished transitioning.
      if (agent.waitingOnFeatureId === changedFeature.spec.id) {
        agent.waitingOnFeatureId = null;
        if (agent.status === 'halted_for_warning') {
          agent.status = 'moving';
        }
      }

      // 3. Replan immediately on new pathVersion (zero stale paths!).
      const reachedDirect = this._replanAgentFromCurrentSpot(agent, undefined);
      if (reachedDirect && isNowClosed) {
        const usedDetour = this._pathAvoidsFeature(agent.route, changedFeature);
        if (usedDetour) {
          agent.status = 'rerouting_fallback';
          agent.activeFallbackId = changedFeature.spec.reachableFallback.id;
          agent.routeUsed = 'fallback_return_route';
          agent.rerouteCount += 1;
          this._emit('agent.rerouted', {
            agentId: agent.spec.id,
            fallbackId: changedFeature.spec.reachableFallback.id,
            pathVersion: this._pathVersion,
            fromTile: { tx: agent.tx, tz: agent.tz },
            toTile: { ...agent.goalTile },
          });
          this._notifyCarriedCompulsoryCargoRerouted(agent, changedFeature.spec.reachableFallback.id, agent.goalTile);
        }
      } else if (reachedDirect && !isNowClosed) {
        const blockedByActiveWarning =
          agent.waitingOnFeatureId !== null &&
          isFeatureWarningState(
            this._features.get(agent.waitingOnFeatureId)!.spec.kind,
            this._features.get(agent.waitingOnFeatureId)!.state
          );
        if (
          !blockedByActiveWarning &&
          (agent.status === 'halted_for_warning' || agent.status === 'awaiting_recovery')
        ) {
          agent.waitingOnFeatureId = null;
          agent.status = agent.activeFallbackId ? 'rerouting_fallback' : 'moving';
        }
      } else if (!reachedDirect) {
        this._redirectAgentToFallbackReturn(agent, changedFeature);
      }
    }
  }

  private _pathAvoidsFeature(route: readonly TilePoint[], f: MutableFeatureState): boolean {
    if (route.length === 0) return false;
    return !route.some((pt) => f.tileSet.has(tileIdx(pt.tx, pt.tz)));
  }

  private _findNearestSameSideOpenTile(agent: MutableAgentState, f: MutableFeatureState): TilePoint {
    // Prefer lastSafeTile if passable and adjacent, else nearest valid open tile to lastSafeTile (same bank!).
    const ref = agent.lastSafeTile;
    if (this.isTilePassableForClass(ref.tx, ref.tz, agent.spec.movementClass)) {
      return { ...ref };
    }
    const approach = this._pickNearestApproachTile(f, ref, agent.spec.movementClass);
    if (this.isTilePassableForClass(approach.tx, approach.tz, agent.spec.movementClass)) {
      return approach;
    }
    return this._findNearestSafeTile(ref, agent.spec.movementClass, true);
  }

  private _redirectAgentToFallbackReturn(agent: MutableAgentState, f: MutableFeatureState): void {
    const fb = f.spec.reachableFallback;
    const fbDest = resolveFallbackEndpoint(this.map, fb.toTile, fb.toCoord);

    // Check if any carried compulsory cargo specifies an explicit documented return tile.
    let targetReturnTile = fbDest;
    let returnRouteId = fb.id;
    for (const c of this._cargo.values()) {
      if (c.carrierId === agent.spec.id && c.spec.documentedReturnTile) {
        targetReturnTile = { ...c.spec.documentedReturnTile };
        returnRouteId = c.spec.documentedReturnRouteId ?? fb.id;
        break;
      }
    }

    const prevGoal = agent.goalTile;
    agent.goalTile = { ...targetReturnTile };
    if (this._replanAgentFromCurrentSpot(agent, undefined)) {
      agent.status = 'rerouting_fallback';
      agent.activeFallbackId = returnRouteId;
      agent.routeUsed = 'fallback_return_route';
      agent.rerouteCount += 1;
      this._emit('agent.rerouted', {
        agentId: agent.spec.id,
        fallbackId: returnRouteId,
        pathVersion: this._pathVersion,
        fromTile: { tx: agent.tx, tz: agent.tz },
        toTile: { ...agent.goalTile },
      });
      this._notifyCarriedCompulsoryCargoRerouted(agent, returnRouteId, agent.goalTile);
      return;
    }

    // Critical person fallback: retreat to public line or wait safely for recovery (field-guide.md).
    agent.goalTile = prevGoal;
    if (agent.spec.isCriticalPerson && agent.spec.publicLineFallbackTile) {
      agent.goalTile = { ...agent.spec.publicLineFallbackTile };
      if (this._replanAgentFromCurrentSpot(agent, undefined)) {
        agent.status = 'retreated_to_public_line';
        agent.activeFallbackId = returnRouteId;
        agent.routeUsed = 'fallback_return_route';
        return;
      }
    }
    agent.status = agent.spec.isCriticalPerson ? 'awaiting_recovery' : 'halted_for_warning';
  }

  private _notifyCarriedCompulsoryCargoRerouted(
    agent: MutableAgentState,
    returnRouteId: string,
    returnTile: TilePoint
  ): void {
    for (const c of this._cargo.values()) {
      if (c.carrierId !== agent.spec.id || c.spec.kind !== 'compulsory_cargo') continue;
      if (c.returnRouteId === returnRouteId && c.state === 'rerouted_return') continue;
      c.returnRouteId = returnRouteId;
      c.assignedReturnTile = { ...returnTile };
      c.state = 'rerouted_return';
      this._emit('cargo.rerouted_return', {
        cargoId: c.spec.id,
        returnRouteId,
        returnTile: { ...returnTile },
      });
    }
  }

  private _advanceAgents(stepSec: number): void {
    for (const agent of this._agents.values()) {
      if (agent.hp <= 0 || agent.status === 'disabled' || agent.status === 'arrived') continue;

      // Guard against stale cached paths before taking any step!
      if (agent.pathVersion !== this._pathVersion) {
        if (agent.status !== 'halted_for_warning') {
          this._replanAgentFromCurrentSpot(agent, undefined);
        } else {
          agent.pathVersion = this._pathVersion;
        }
      }
      if (agent.pathVersion !== this._pathVersion) {
        agent.stalePathSteps += 1;
      }

      if (agent.status === 'halted_for_warning' || agent.status === 'awaiting_recovery') {
        this._syncCarriedCargo(agent);
        continue;
      }

      if (agent.route.length === 0 || agent.routeIndex >= agent.route.length) {
        if (agent.tx === agent.goalTile.tx && agent.tz === agent.goalTile.tz) {
          this._completeAgentArrival(agent);
        } else if (agent.waitingOnFeatureId) {
          // Finished stepping cleanly off warning tiles onto approach -> hold until restore/closure!
          this._haltAgentForWarning(agent, agent.waitingOnFeatureId);
        }
        this._syncCarriedCargo(agent);
        continue;
      }

      const nextTile = agent.route[agent.routeIndex];
      const nextIdx = tileIdx(nextTile.tx, nextTile.tz);

      // Check if next tile just entered warning for a feature affecting this agent.
      const warnIds = this._warningTileFeatures.get(nextIdx);
      if (warnIds && !this._warningTileFeatures.has(tileIdx(agent.tx, agent.tz))) {
        const blockingWarn = warnIds.find((wid) => {
          const wf = this._features.get(wid);
          return wf ? this._featureWillAffectClass(wf, agent.spec.movementClass) : false;
        });
        if (blockingWarn && (agent.spec.haltOnWarning || agent.spec.role === 'hauler')) {
          this._haltAgentForWarning(agent, blockingWarn);
          this._syncCarriedCargo(agent);
          continue;
        }
      }

      // Check live passability of next tile before stepping into it.
      if (!this.isTilePassableForClass(nextTile.tx, nextTile.tz, agent.spec.movementClass)) {
        this._replanAgentFromCurrentSpot(agent, undefined);
        this._syncCarriedCargo(agent);
        continue;
      }

      const targetW = tileCenterWorld(nextTile);
      const dx = targetW.x - agent.x;
      const dz = targetW.z - agent.z;
      const dist = Math.hypot(dx, dz);
      const speedMult = this.getTileSpeedMult(agent.tx, agent.tz);
      const maxMove = Math.max(0.05, agent.spec.speedTilesPerSec * TILE_SIZE * speedMult * stepSec);

      const prevX = agent.x;
      const prevZ = agent.z;
      if (dist <= maxMove + ARRIVAL_EPSILON * 0.25) {
        agent.x = targetW.x;
        agent.z = targetW.z;
        agent.tx = nextTile.tx;
        agent.tz = nextTile.tz;
        agent.routeIndex += 1;
      } else {
        agent.x += (dx / dist) * maxMove;
        agent.z += (dz / dist) * maxMove;
        const curTile = worldToTile(agent.x, agent.z);
        agent.tx = curTile.tx;
        agent.tz = curTile.tz;
      }

      const moved = Math.hypot(agent.x - prevX, agent.z - prevZ);
      agent.maxObservedStepDist = Math.max(agent.maxObservedStepDist, moved);

      // Update lastSafeTile whenever standing on a passable, non-warning, non-hazardous tile.
      const curIdx = tileIdx(agent.tx, agent.tz);
      if (
        this.isTilePassableForClass(agent.tx, agent.tz, agent.spec.movementClass) &&
        !this._warningTileFeatures.has(curIdx) &&
        !this._tileHazards.has(curIdx)
      ) {
        agent.lastSafeTile = { tx: agent.tx, tz: agent.tz };
      }

      // If agent finished clearing warning tiles onto its approach, hold cleanly.
      if (agent.waitingOnFeatureId && agent.routeIndex >= agent.route.length) {
        const wf = this._features.get(agent.waitingOnFeatureId);
        if (wf && isFeatureWarningState(wf.spec.kind, wf.state) && !wf.tileSet.has(curIdx)) {
          this._haltAgentForWarning(agent, wf.spec.id);
        }
      } else if (
        agent.routeIndex >= agent.route.length &&
        agent.tx === agent.goalTile.tx &&
        agent.tz === agent.goalTile.tz
      ) {
        this._completeAgentArrival(agent);
      }

      this._syncCarriedCargo(agent);
    }
  }

  private _completeAgentArrival(agent: MutableAgentState): void {
    agent.status = 'arrived';
    agent.route = [];
    agent.routeIndex = 0;
    this._emit('agent.arrived', {
      agentId: agent.spec.id,
      tile: { tx: agent.tx, tz: agent.tz },
      routeUsed: agent.routeUsed,
    });
    for (const c of this._cargo.values()) {
      if (c.carrierId === agent.spec.id && c.state !== 'delivered') {
        c.state = 'delivered';
        c.tx = agent.tx;
        c.tz = agent.tz;
        c.x = agent.x;
        c.z = agent.z;
        this._emit('cargo.delivered', {
          cargoId: c.spec.id,
          tile: { tx: c.tx, tz: c.tz },
        });
      }
    }
  }

  private _syncCarriedCargo(agent: MutableAgentState): void {
    const curIdx = tileIdx(agent.tx, agent.tz);
    const tileSafeForCargo =
      this.isTilePassableForClass(agent.tx, agent.tz, 'infantry') &&
      !this._warningTileFeatures.has(curIdx) &&
      !this._tileHazards.has(curIdx);

    for (const c of this._cargo.values()) {
      if (c.carrierId !== agent.spec.id || c.state === 'delivered') continue;
      c.x = agent.x;
      c.z = agent.z;
      c.tx = agent.tx;
      c.tz = agent.tz;
      if (tileSafeForCargo) {
        c.lastValidWalkableTile = { tx: agent.tx, tz: agent.tz };
      }
    }
  }

  private _applyActiveTileHazards(stepSec: number): void {
    if (this._tileHazards.size === 0) return;

    for (const agent of this._agents.values()) {
      if (agent.hp <= 0 || agent.status === 'disabled') continue;
      const hazards = this._tileHazards.get(tileIdx(agent.tx, agent.tz));
      if (!hazards || hazards.length === 0) continue;

      for (const h of hazards) {
        if (!h.affectedClasses.includes(agent.spec.movementClass)) continue;
        this._applyHazardDamageOnce(h.featureId, agent, h.hazardDps * stepSec, h.hazardKind);
      }
    }
  }

  /**
   * Idempotent per-tick damage ledger: strictly prevents double damage for the same
   * (simTick, featureId, agentId) even across mid-change transitions or restores.
   */
  private _applyHazardDamageOnce(
    featureId: string,
    agent: MutableAgentState,
    rawAmount: number,
    hazardKind: DynamicHazardKind
  ): boolean {
    if (rawAmount <= 0 || agent.hp <= 0) return false;
    const key = `${featureId}:${agent.spec.id}`;
    if (this._lastDamageTickByKey.get(key) === this._simTick) {
      return false;
    }
    this._lastDamageTickByKey.set(key, this._simTick);

    const amount = Math.round(rawAmount * 1000) / 1000;
    agent.hp = Math.max(0, Math.round((agent.hp - amount) * 1000) / 1000);
    this._damageLog.push({
      simTick: this._simTick,
      featureId,
      agentId: agent.spec.id,
      hazardKind,
      amount,
    });
    this._emit('agent.damaged', {
      agentId: agent.spec.id,
      featureId,
      hazardKind,
      amount,
      remainingHp: agent.hp,
    });

    if (agent.hp <= 0) {
      agent.status = 'disabled';
      agent.route = [];
      for (const c of this._cargo.values()) {
        if (c.carrierId === agent.spec.id && c.state !== 'delivered') {
          this.dropCargo(c.spec.id, `carrier_disabled_by_${hazardKind}`, false);
        }
      }
    }
    return true;
  }

  private _enforceCargoSafetyInvariants(): void {
    for (const cargo of this._cargo.values()) {
      if (cargo.state === 'delivered' || cargo.carrierId !== null) continue;
      const curIdx = tileIdx(cargo.tx, cargo.tz);
      const blockedNow = !this.isTilePassableForClass(cargo.tx, cargo.tz, 'infantry') || this._tileHazards.has(curIdx);
      if (blockedNow) {
        const safeTile = this._findNearestSafeTile(cargo.lastValidWalkableTile, 'infantry', true);
        const w = tileCenterWorld(safeTile);
        cargo.tx = safeTile.tx;
        cargo.tz = safeTile.tz;
        cargo.x = w.x;
        cargo.z = w.z;
        cargo.lastValidWalkableTile = { ...safeTile };
        this._emit('cargo.dropped_safely', {
          cargoId: cargo.spec.id,
          tile: { ...safeTile },
          reason: 'tile_became_impassable',
        });
      }
      this._ensureCompulsoryCargoReturnRoute(cargo);
    }
  }

  private _ensureCompulsoryCargoReturnRoute(cargo: MutableCargoState): void {
    if (cargo.spec.kind !== 'compulsory_cargo' || cargo.state === 'delivered' || cargo.state === 'rerouted_return') {
      return;
    }
    const dropBlocked = !this.isTilePassableForClass(cargo.targetDropTile.tx, cargo.targetDropTile.tz, 'infantry');
    const pathToDrop = dropBlocked
      ? []
      : findDeterministicTilePath(
          this.map,
          { tx: cargo.tx, tz: cargo.tz },
          cargo.targetDropTile,
          'infantry',
          (tx, tz) => this.isTilePassableForClass(tx, tz, 'infantry'),
          this._collectActiveHazardTileSet('infantry')
        );
    if (dropBlocked || pathToDrop.length === 0) {
      const returnTile = cargo.spec.documentedReturnTile ?? cargo.lastValidWalkableTile;
      const returnRouteId = cargo.spec.documentedReturnRouteId ?? 'documented_return_route';
      cargo.assignedReturnTile = { ...returnTile };
      cargo.returnRouteId = returnRouteId;
      cargo.state = 'rerouted_return';
      this._emit('cargo.rerouted_return', {
        cargoId: cargo.spec.id,
        returnRouteId,
        returnTile: { ...returnTile },
      });
    }
  }

  private _findNearestSafeTile(
    origin: TilePoint,
    movementClass: CampaignMovementClass,
    avoidHazards: boolean
  ): TilePoint {
    const isGood = (tx: number, tz: number): boolean => {
      if (!this.isTilePassableForClass(tx, tz, movementClass)) return false;
      return !avoidHazards || !this._tileHazards.has(tileIdx(tx, tz));
    };
    if (isGood(origin.tx, origin.tz)) return { tx: origin.tx, tz: origin.tz };
    return (
      bfsPlayableTiles(
        this.map,
        origin,
        () => true,
        (nx, nz) => isGood(nx, nz)
      ) ?? { tx: origin.tx, tz: origin.tz }
    );
  }
}
