/**
 * Deterministic Campaign Convoy, Rail Service & Shared-Space Passenger Director (#341).
 *
 * Coordinates:
 *  - Multi-arrival timed rail services, occupied berths, reversible switch points,
 *    one-shot relief-loop diversions, late arrivals, and last-possible-arrival cutoffs.
 *  - Articulated road convoys with coupled carriages, turning-radius & apron constraints,
 *    wide-escort apron parking, lane obstruction stalls, safe exits off blocked paths,
 *    and dynamic 1..9 tractor losses (using #327 TRACTOR_COUNT_RULES) down to the last working tractor.
 *  - Shared-space FIFO loading queues, 2-droid public walkway preservation, hot-platform
 *    stand-clear, crossing yields, and #339 world-dynamics temporary closure integration.
 *  - Strict airlift prohibition for vehicles, articulated carriages, full-road cargo, and the Bell.
 *  - Bit-exact checkpoint serialization/restoration even while a carriage straddles two areas.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, UI, or i18n imports.
 */

import type { CampaignGameMap, CampaignMovementClass } from '../../map/campaign/types.js';
import type { TilePoint } from '../../map/constants.js';
import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN, DROPSHIP_RANGE } from '../../sim/airliftRules.js';
import type { CampaignEventBus } from '../events.js';
import { TRACTOR_COUNT_RULES } from '../narrative/continuity.js';
import { computeCanonicalHash } from '../runtime/scenarioEngine.js';
import { CAMPAIGN_SIM_DT, CAMPAIGN_SIM_STEP_MS } from '../runtime/types.js';
import {
  CAMPAIGN_WORLD_TILE_SIZE,
  SURVEY_GRID_COLS,
  SURVEY_GRID_ROWS,
  type CampaignDifficultyId,
  type SurveyGridCoord,
} from '../types.js';
import type { CampaignWorldDynamicsEngine } from '../world/dynamics.js';
import type { AnyDynamicFeatureState } from '../world/types.js';
import {
  CAMPAIGN_CONVOYS_SCHEMA_VERSION,
  CONVOY_TILE_WORLD_UNITS,
  DEFAULT_CONVOY_APRON_TILES,
  DEFAULT_REAR_CAR_MARGIN_SEC,
  DEFAULT_RELIEF_LOOP_BONUS_SEC,
  GENTLE_REAR_CAR_MARGIN_BONUS_SEC,
  MIN_PUBLIC_WALKWAY_WIDTH_TILES,
  type AreaRectZone,
  type ArticulatedConvoySpec,
  type ArticulatedConvoyState,
  type BerthStatus,
  type CampaignConvoyDirectorConfig,
  type CampaignConvoyDirectorSnapshot,
  type ConvoyAirliftDecision,
  type ConvoyAirliftRejectionCode,
  type ConvoyAirliftRequest,
  type ConvoyDirectorAction,
  type ConvoyDirectorEvent,
  type ConvoyEventKind,
  type ConvoyScheduledAction,
  type ConvoySegmentSpec,
  type ConvoySegmentState,
  type ConvoyStallReason,
  type ConvoyStatus,
  type LaneObstructionState,
  type LoadingBerthSpec,
  type LoadingBerthState,
  type PassengerAndSafetyAudit,
  type PassengerGroupSpec,
  type PassengerGroupState,
  type PassengerGroupStatus,
  type RailArrivalClassification,
  type RailCarState,
  type RailServiceSpec,
  type RailServiceState,
  type RailServiceStatus,
  type SharedCrossingZoneSpec,
  type SharedRouteSpec,
  type SharedSpaceValidationIssue,
  type SharedSpaceValidationResult,
  type StraddlingUnitPose,
  type TemporaryClosureSpec,
  type TemporaryClosureState,
  type TemporaryClosureStatus,
  type TractorSocketState,
  type WalkwayLaneSpec,
  type WorldPoint2D,
} from './types.js';

const TILE_UNITS = CONVOY_TILE_WORLD_UNITS;
const MAX_TILE_COORD = CAMPAIGN_WORLD_TILE_SIZE - 1;
const STOP_BUFFER_WORLD = 3.5;
const LAST_POSSIBLE_WINDOW_MS = 2000;
const COUPLING_DRIFT_TOLERANCE = 0.08;
const DEFAULT_LAST_TRACTOR_SPEED_FRACTION = 0.45;

const WARNING_FEATURE_STATES = new Set<AnyDynamicFeatureState>([
  'warning',
  'warning_rising',
  'warning_hiss',
  'warning_shutter',
  'warning_latch',
]);

const CLOSED_FEATURE_STATES = new Set<AnyDynamicFeatureState>([
  'retracted_or_collapsed',
  'flooded',
  'sealed',
  'closed',
]);

// ---------------------------------------------------------------------------
// Deterministic Polyline Kinematics & Geometry Helpers
// ---------------------------------------------------------------------------

export interface PolylineSample {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly arcDist: number;
}

interface CompiledPolylinePoint {
  readonly x: number;
  readonly z: number;
  readonly cumDist: number;
  readonly yaw: number;
  readonly dx: number;
  readonly dz: number;
}

interface CompiledPolyline {
  readonly points: readonly CompiledPolylinePoint[];
  readonly totalLen: number;
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function msFromSec(sec: number): number {
  return Math.max(0, Math.round(sec * 1000));
}

function stepMsFromDt(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0 || Math.abs(dt - CAMPAIGN_SIM_DT) < 1e-9) {
    return CAMPAIGN_SIM_STEP_MS;
  }
  return Math.max(1, Math.round(dt * 1000));
}

function compilePolyline(raw: readonly WorldPoint2D[]): CompiledPolyline {
  if (raw.length === 0) {
    return { points: [], totalLen: 0 };
  }
  if (raw.length === 1) {
    return {
      points: [{ x: raw[0].x, z: raw[0].z, cumDist: 0, yaw: 0, dx: 0, dz: 1 }],
      totalLen: 0,
    };
  }

  const pts: CompiledPolylinePoint[] = [];
  let cum = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    const b = i < raw.length - 1 ? raw[i + 1] : raw[i];
    const prev = i > 0 ? raw[i - 1] : raw[0];
    const segLen = i < raw.length - 1 ? Math.hypot(b.x - a.x, b.z - a.z) : 0;
    let dx = 0;
    let dz = 1;
    if (segLen > 1e-6) {
      dx = (b.x - a.x) / segLen;
      dz = (b.z - a.z) / segLen;
    } else if (i > 0) {
      const pLen = Math.hypot(a.x - prev.x, a.z - prev.z);
      if (pLen > 1e-6) {
        dx = (a.x - prev.x) / pLen;
        dz = (a.z - prev.z) / pLen;
      }
    }
    const yaw = Math.atan2(dx, dz);
    pts.push({ x: a.x, z: a.z, cumDist: cum, yaw, dx, dz });
    cum += segLen;
  }
  return { points: pts, totalLen: cum };
}

function extrapolateAlongPoint(p: CompiledPolylinePoint, delta: number, arcDist: number): PolylineSample {
  return { x: p.x + p.dx * delta, z: p.z + p.dz * delta, yaw: p.yaw, arcDist };
}

/**
 * Samples an open polyline at `arcDist`.
 * Negative distances extrapolate smoothly behind the entry tangent so coupled carriages
 * maintain exact hitch spacing while entering a corridor (zero bunching or split).
 */
export function sampleOpenPolyline(poly: CompiledPolyline, arcDist: number): PolylineSample {
  const pts = poly.points;
  if (pts.length === 0) return { x: 0, z: 0, yaw: 0, arcDist };
  if (pts.length === 1 || poly.totalLen <= 1e-6 || arcDist <= 0) {
    return extrapolateAlongPoint(pts[0], arcDist, arcDist);
  }
  if (arcDist >= poly.totalLen) {
    return extrapolateAlongPoint(pts[pts.length - 1], arcDist - poly.totalLen, arcDist);
  }

  let lo = 0;
  let hi = pts.length - 2;
  let idx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].cumDist <= arcDist) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const a = pts[idx];
  const b = pts[idx + 1];
  const span = Math.max(1e-6, b.cumDist - a.cumDist);
  const t = clampNum((arcDist - a.cumDist) / span, 0, 1);
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: a.yaw,
    arcDist,
  };
}

function projectOntoPolyline(poly: CompiledPolyline, x: number, z: number): { arcDist: number; distWorld: number } {
  const pts = poly.points;
  if (pts.length <= 1) {
    const p0 = pts[0] ?? { x: 0, z: 0 };
    return { arcDist: 0, distWorld: Math.hypot(x - p0.x, z - p0.z) };
  }
  let bestD2 = Number.POSITIVE_INFINITY;
  let bestArc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const len2 = vx * vx + vz * vz;
    if (len2 <= 1e-9) continue;
    const t = clampNum(((x - a.x) * vx + (z - a.z) * vz) / len2, 0, 1);
    const px = a.x + vx * t;
    const pz = a.z + vz * t;
    const d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestArc = a.cumDist + Math.sqrt(len2) * t;
    }
  }
  return { arcDist: bestArc, distWorld: Math.sqrt(bestD2) };
}

function worldToTileCoords(x: number, z: number): TilePoint {
  return {
    tx: clampNum(Math.floor(x / TILE_UNITS), 0, MAX_TILE_COORD),
    tz: clampNum(Math.floor(z / TILE_UNITS), 0, MAX_TILE_COORD),
  };
}

export function createUniformSurveyAreas(
  cellWidthTiles: number,
  cellHeightTiles: number,
  names?: readonly string[]
): AreaRectZone[] {
  const zones: AreaRectZone[] = [];
  let idx = 0;
  for (let r = 0; r < SURVEY_GRID_ROWS.length; r++) {
    for (let c = 0; c < SURVEY_GRID_COLS.length; c++) {
      const coord = `${SURVEY_GRID_COLS[c]}${SURVEY_GRID_ROWS[r]}` as SurveyGridCoord;
      zones.push({
        coord,
        name: names?.[idx] ?? `Sector ${coord}`,
        rect: {
          minTx: c * cellWidthTiles,
          maxTx: (c + 1) * cellWidthTiles - 1,
          minTz: r * cellHeightTiles,
          maxTz: (r + 1) * cellHeightTiles - 1,
        },
      });
      idx += 1;
    }
  }
  return zones;
}

function buildAreaZones(
  map: CampaignGameMap | undefined,
  explicitAreas: readonly AreaRectZone[] | undefined
): readonly AreaRectZone[] {
  if (explicitAreas && explicitAreas.length > 0) {
    return explicitAreas;
  }
  if (map) {
    return map.campaign.namedLocations.map((cell) => ({
      coord: cell.coord,
      name: cell.name,
      rect: cell.rect,
    }));
  }
  return createUniformSurveyAreas(30, 30);
}

function resolveCoordForTile(areas: readonly AreaRectZone[], tx: number, tz: number): SurveyGridCoord {
  for (let i = 0; i < areas.length; i++) {
    const r = areas[i].rect;
    if (tx >= r.minTx && tx <= r.maxTx && tz >= r.minTz && tz <= r.maxTz) {
      return areas[i].coord;
    }
  }
  let bestCoord: SurveyGridCoord = areas[0]?.coord ?? 'A1';
  let bestD2 = Number.POSITIVE_INFINITY;
  for (let i = 0; i < areas.length; i++) {
    const r = areas[i].rect;
    const cx = (r.minTx + r.maxTx) * 0.5;
    const cz = (r.minTz + r.maxTz) * 0.5;
    const d2 = (tx - cx) ** 2 + (tz - cz) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestCoord = areas[i].coord;
    }
  }
  return bestCoord;
}

function collectUniqueAreas(coords: readonly SurveyGridCoord[]): SurveyGridCoord[] {
  const seen = new Set<SurveyGridCoord>();
  const out: SurveyGridCoord[] = [];
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    if (!seen.has(c)) {
      seen.add(c);
      out.push(c);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pure Tractor Window / Bell / Pull Math (#327 TRACTOR_COUNT_RULES)
// ---------------------------------------------------------------------------

export interface TractorPullProfile {
  readonly workingTractors: number;
  readonly totalTractors: number;
  readonly canPull: boolean;
  readonly effectiveSpeedUnitsPerSec: number;
  readonly crossingWindowSec: number;
  readonly bellCount: number;
}

export function computeTractorPullProfile(
  workingTractors: number,
  totalTractors: number,
  baseSpeedUnitsPerSec: number,
  minLastTractorSpeedFraction = DEFAULT_LAST_TRACTOR_SPEED_FRACTION
): TractorPullProfile {
  const safeTotal = Math.max(TRACTOR_COUNT_RULES.min, Math.min(TRACTOR_COUNT_RULES.max, Math.floor(totalTractors)));
  const safeWorking = Math.max(0, Math.min(safeTotal, Math.floor(workingTractors)));
  if (safeWorking <= 0) {
    return {
      workingTractors: 0,
      totalTractors: safeTotal,
      canPull: false,
      effectiveSpeedUnitsPerSec: 0,
      crossingWindowSec: 0,
      bellCount: 0,
    };
  }
  const minFrac = clampNum(minLastTractorSpeedFraction, 0.15, 1.0);
  const ratio = safeTotal <= 1 ? 1 : (safeWorking - 1) / (safeTotal - 1);
  return {
    workingTractors: safeWorking,
    totalTractors: safeTotal,
    canPull: true,
    effectiveSpeedUnitsPerSec: round3(baseSpeedUnitsPerSec * (minFrac + (1 - minFrac) * ratio)),
    crossingWindowSec: TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(safeWorking),
    bellCount: TRACTOR_COUNT_RULES.computeBellCount(safeWorking),
  };
}

// ---------------------------------------------------------------------------
// Strict Airlift Prohibition Guard (field-guide.md + airliftRules.ts)
// ---------------------------------------------------------------------------

export function evaluateConvoyAirliftRequest(
  request: ConvoyAirliftRequest,
  context: {
    readonly simTick?: number;
    readonly cooldownRemainingMs?: number;
    readonly weatherGrounded?: boolean;
  } = {}
): ConvoyAirliftDecision {
  const simTick = context.simTick ?? 0;
  const distanceWorld = round3(Math.hypot(request.to.x - request.from.x, request.to.z - request.from.z));
  const deny = (code: ConvoyAirliftRejectionCode, reason: string): ConvoyAirliftDecision => ({
    simTick,
    requestId: request.requestId,
    subjectId: request.subjectId,
    subjectKind: request.subjectKind,
    allowed: false,
    code,
    reason,
    distanceWorld,
  });

  if (request.subjectKind === 'singularity_core_bell' || request.carriesBell || request.hasRelicId != null) {
    return deny(
      'BELL_CORE_AIRLIFT_FORBIDDEN',
      `Airlift forbidden for "${request.subjectLabel}": the Singularity Core (Bell) never crosses a gap in a troop seat.`
    );
  }
  if (request.subjectKind === 'articulated_carriage' || request.subjectKind === 'rail_car') {
    return deny(
      'ARTICULATED_CARRIAGE_AIRLIFT_FORBIDDEN',
      `Airlift forbidden for "${request.subjectLabel}": articulated carriages and rail cars cannot be airlifted.`
    );
  }
  if (request.subjectKind === 'vehicle' || request.subjectKind === 'tractor') {
    return deny(
      'VEHICLE_AIRLIFT_FORBIDDEN',
      `Airlift forbidden for "${request.subjectLabel}": vehicles and tractors never board an airlift.`
    );
  }
  if (request.subjectKind === 'full_road_parcel' || request.carriesFullRoadParcel) {
    return deny(
      'FULL_ROAD_PARCEL_AIRLIFT_FORBIDDEN',
      `Airlift forbidden for "${request.subjectLabel}": cargo requiring a full road cannot be airlifted.`
    );
  }
  if (context.weatherGrounded) {
    return deny('WEATHER_GROUNDED', 'Atmospheric grounding is active; airlift departures are halted.');
  }
  if ((context.cooldownRemainingMs ?? 0) > 0) {
    return deny(
      'AIRLIFT_COOLDOWN_ACTIVE',
      `Airlift cooldown active (${Math.ceil((context.cooldownRemainingMs ?? 0) / 1000)}s remaining).`
    );
  }
  const droidCount = request.droidCount ?? 1;
  if (!Number.isInteger(droidCount) || droidCount < 1 || droidCount > DROPSHIP_CAPACITY) {
    return deny(
      'CAPACITY_EXCEEDED',
      `Airlift carries 1..${DROPSHIP_CAPACITY} eligible droids per flight (requested ${droidCount}).`
    );
  }
  if (distanceWorld > DROPSHIP_RANGE + 1e-6) {
    return deny(
      'RANGE_EXCEEDED',
      `Airlift distance ${distanceWorld} exceeds maximum ${DROPSHIP_RANGE} world units (24 tiles).`
    );
  }
  return {
    simTick,
    requestId: request.requestId,
    subjectId: request.subjectId,
    subjectKind: request.subjectKind,
    allowed: true,
    code: null,
    reason: null,
    distanceWorld,
  };
}

// ---------------------------------------------------------------------------
// Shared-Space Geometry Validator (2-Droid Walkways & Convoy Turning Aprons)
// ---------------------------------------------------------------------------

export function validateSharedSpaceConfig(
  config: Pick<CampaignConvoyDirectorConfig, 'routes' | 'walkways' | 'berths' | 'railServices' | 'convoys' | 'closures'>
): SharedSpaceValidationResult {
  const issues: SharedSpaceValidationIssue[] = [];
  const routeMap = new Map<string, SharedRouteSpec>();
  const berthMap = new Map<string, LoadingBerthSpec>();

  for (const berth of config.berths ?? []) {
    berthMap.set(berth.id, berth);
  }
  for (const route of config.routes) {
    routeMap.set(route.id, route);
    if (route.waypoints.length < 2) {
      issues.push({
        code: 'EMPTY_ROUTE_GEOMETRY',
        entityId: route.id,
        message: `Route "${route.id}" must declare at least 2 waypoints.`,
      });
    }
    if (route.targetBerthId && !berthMap.has(route.targetBerthId)) {
      issues.push({
        code: 'UNKNOWN_BERTH_REFERENCE',
        entityId: route.id,
        message: `Route "${route.id}" references unknown berth "${route.targetBerthId}".`,
      });
    }
  }
  for (const route of config.routes) {
    if (route.safeExitRouteId && !routeMap.has(route.safeExitRouteId)) {
      issues.push({
        code: 'UNKNOWN_ROUTE_REFERENCE',
        entityId: route.id,
        message: `Route "${route.id}" references unknown safeExitRouteId "${route.safeExitRouteId}".`,
      });
    }
  }

  for (const walkway of config.walkways ?? []) {
    if (walkway.widthTiles < MIN_PUBLIC_WALKWAY_WIDTH_TILES) {
      issues.push({
        code: 'NARROW_PUBLIC_WALKWAY',
        entityId: walkway.id,
        message: `Public walkway "${walkway.id}" width ${walkway.widthTiles} is below 2-droid minimum (${MIN_PUBLIC_WALKWAY_WIDTH_TILES}).`,
      });
    }
    if (walkway.waypoints.length < 2) {
      issues.push({
        code: 'EMPTY_ROUTE_GEOMETRY',
        entityId: walkway.id,
        message: `Walkway "${walkway.id}" must declare at least 2 waypoints.`,
      });
    }
  }

  for (const svc of config.railServices ?? []) {
    if (!routeMap.has(svc.approachRouteId)) {
      issues.push({
        code: 'UNKNOWN_ROUTE_REFERENCE',
        entityId: svc.id,
        message: `Rail service "${svc.id}" references unknown approach route "${svc.approachRouteId}".`,
      });
    }
    if (svc.reliefLoopRouteId && !routeMap.has(svc.reliefLoopRouteId)) {
      issues.push({
        code: 'UNKNOWN_ROUTE_REFERENCE',
        entityId: svc.id,
        message: `Rail service "${svc.id}" references unknown relief loop route "${svc.reliefLoopRouteId}".`,
      });
    }
    if (svc.preferredBerthId && !berthMap.has(svc.preferredBerthId)) {
      issues.push({
        code: 'UNKNOWN_BERTH_REFERENCE',
        entityId: svc.id,
        message: `Rail service "${svc.id}" references unknown berth "${svc.preferredBerthId}".`,
      });
    }
  }

  for (const convoy of config.convoys ?? []) {
    const route = routeMap.get(convoy.routeId);
    if (!route) {
      issues.push({
        code: 'UNKNOWN_ROUTE_REFERENCE',
        entityId: convoy.id,
        message: `Convoy "${convoy.id}" references unknown route "${convoy.routeId}".`,
      });
      continue;
    }
    const reqApron = convoy.requiredApronTiles ?? DEFAULT_CONVOY_APRON_TILES;
    if (route.entryApronSizeTiles !== undefined && route.entryApronSizeTiles < reqApron) {
      issues.push({
        code: 'INSUFFICIENT_TURNING_APRON',
        entityId: convoy.id,
        message: `Route "${route.id}" entry apron (${route.entryApronSizeTiles}) is smaller than convoy "${convoy.id}" required apron (${reqApron}).`,
      });
    }
    if (route.exitApronSizeTiles !== undefined && route.exitApronSizeTiles < reqApron) {
      issues.push({
        code: 'INSUFFICIENT_TURNING_APRON',
        entityId: convoy.id,
        message: `Route "${route.id}" exit apron (${route.exitApronSizeTiles}) is smaller than convoy "${convoy.id}" required apron (${reqApron}).`,
      });
    }
    if (
      route.minTurnRadiusWorld !== undefined &&
      convoy.minTurnRadiusWorld > route.minTurnRadiusWorld &&
      !route.safeExitRouteId
    ) {
      issues.push({
        code: 'CONVOY_TURN_RADIUS_VIOLATION',
        entityId: convoy.id,
        message: `Convoy "${convoy.id}" turn radius (${convoy.minTurnRadiusWorld}) exceeds route "${route.id}" turn radius (${route.minTurnRadiusWorld}) with no safe diversion.`,
      });
    }
    if (
      convoy.tractors &&
      (convoy.tractors.length < TRACTOR_COUNT_RULES.min || convoy.tractors.length > TRACTOR_COUNT_RULES.max)
    ) {
      issues.push({
        code: 'INVALID_TRACTOR_COUNT',
        entityId: convoy.id,
        message: `Convoy "${convoy.id}" tractor count ${convoy.tractors.length} must be within ${TRACTOR_COUNT_RULES.min}..${TRACTOR_COUNT_RULES.max}.`,
      });
    }
    if (convoy.targetBerthId && !berthMap.has(convoy.targetBerthId)) {
      issues.push({
        code: 'UNKNOWN_BERTH_REFERENCE',
        entityId: convoy.id,
        message: `Convoy "${convoy.id}" references unknown target berth "${convoy.targetBerthId}".`,
      });
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    checkedWalkways: config.walkways?.length ?? 0,
    checkedRoutes: config.routes.length,
    checkedConvoys: config.convoys?.length ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Internal Mutable Runtime Records
// ---------------------------------------------------------------------------

interface MutableBerth {
  readonly spec: LoadingBerthSpec;
  status: BerthStatus;
  occupantId: string | null;
  queueIds: string[];
  remainingPassengers: number;
  remainingLuggage: number;
  hot: boolean;
  wedged: boolean;
  convertedForUnlisted: boolean;
  auditorPresent: boolean;
  lockVersion: number;
  servicedCount: number;
  totalPassengersServed: number;
}

interface MutableRailService {
  readonly spec: RailServiceSpec;
  status: RailServiceStatus;
  arrivalClassification: RailArrivalClassification;
  readonly scheduledArrivalMs: number;
  readonly actualDispatchMs: number;
  readonly expectedSwitchArrivalMs: number;
  dockedAtMs: number | null;
  lastPossibleArrivalMs: number;
  rearCarWaitRemainingMs: number;
  activeRouteId: string;
  assignedBerthId: string | null;
  committedToPoints: boolean;
  diversionUsed: boolean;
  diversionRejectCount: number;
  reliefLoopRemainingMs: number;
  arcDist: number;
  speed: number;
  unloadTotalMs: number;
  unloadRemainingMs: number;
  readonly initialPassengers: number;
  remainingPassengers: number;
  unloadedPassengers: number;
  remainingLuggage: number;
  cars: RailCarState[];
  occupiedAreas: SurveyGridCoord[];
  isStraddlingAreas: boolean;
  maxObservedStepDist: number;
}

interface MutableTractor {
  id: string;
  axleIndex: number;
  pupilName: string;
  hp: number;
  maxHp: number;
  status: 'working' | 'damaged' | 'disabled';
  repairedByMechanicId: string | null;
}

interface MutableConvoy {
  readonly spec: ArticulatedConvoySpec;
  status: ConvoyStatus;
  stallReason: ConvoyStallReason | null;
  stallRemainingMs: number;
  stallCount: number;
  safeExitCount: number;
  activeRouteId: string;
  arcDist: number;
  effectiveSpeedUnitsPerSec: number;
  loadingRemainingMs: number;
  tractors: MutableTractor[];
  availableMechanics: number;
  crossingWindowSec: number;
  bellCount: number;
  segments: ConvoySegmentState[];
  occupiedAreas: SurveyGridCoord[];
  isStraddlingAreas: boolean;
  parkedWideEscorts: Record<string, SurveyGridCoord>;
  maxObservedStepDist: number;
  maxObservedCouplingDrift: number;
}

interface MutablePassengerGroup {
  readonly spec: PassengerGroupSpec;
  readonly initialCount: number;
  count: number;
  boardedCount: number;
  arrivedCount: number;
  lostCount: number;
  status: PassengerGroupStatus;
  activeWalkwayId: string | null;
  assignedServiceId: string | null;
  assignedBerthId: string | null;
  x: number;
  z: number;
  tx: number;
  tz: number;
  areaCoord: SurveyGridCoord;
  arcDist: number;
  escortPresent: boolean;
  needsEscort: boolean;
  hotHoldCount: number;
  crossingYieldCount: number;
  rerouteCount: number;
  maxObservedStepDist: number;
}

interface MutableClosure {
  readonly spec: TemporaryClosureSpec;
  status: TemporaryClosureStatus;
  warningRemainingMs: number;
  transitionCount: number;
}

// ---------------------------------------------------------------------------
// CampaignConvoyDirector Implementation
// ---------------------------------------------------------------------------

export class CampaignConvoyDirector {
  readonly scenarioId: string;
  readonly difficulty: CampaignDifficultyId;
  readonly validation: SharedSpaceValidationResult;

  private readonly _map: CampaignGameMap | undefined;
  private readonly _worldDynamics: CampaignWorldDynamicsEngine | undefined;
  private readonly _eventBus: CampaignEventBus | undefined;
  private readonly _areas: readonly AreaRectZone[];

  private readonly _routeSpecs: Map<string, SharedRouteSpec>;
  private readonly _routePolylines: Map<string, CompiledPolyline>;
  private readonly _walkwaySpecs: Map<string, WalkwayLaneSpec>;
  private readonly _walkwayPolylines: Map<string, CompiledPolyline>;
  private readonly _crossings: readonly SharedCrossingZoneSpec[];
  private readonly _berths: Map<string, MutableBerth>;
  private readonly _railServices: Map<string, MutableRailService>;
  private readonly _convoys: Map<string, MutableConvoy>;
  private readonly _passengerGroups: Map<string, MutablePassengerGroup>;
  private readonly _closures: Map<string, MutableClosure>;
  private readonly _obstructions: Map<string, LaneObstructionState>;
  private readonly _schedule: readonly ConvoyScheduledAction[];
  private readonly _executedScheduleIds: Set<string>;
  private readonly _checkpoints: Map<string, CampaignConvoyDirectorSnapshot>;

  private _simTick: number;
  private _simMs: number;
  private _eventSeq: number;
  private _activeSwitchTargetId: string | null;
  private _airliftCooldownRemainingMs: number;
  private _airliftDecisions: ConvoyAirliftDecision[];
  private _events: ConvoyDirectorEvent[];

  constructor(config: CampaignConvoyDirectorConfig) {
    this.scenarioId = config.scenarioId;
    this.difficulty = config.difficulty ?? 'standard';
    this._map = config.map;
    this._worldDynamics = config.worldDynamics;
    this._eventBus = config.eventBus;
    this._areas = buildAreaZones(config.map, config.areas);

    this.validation = validateSharedSpaceConfig(config);
    if (config.strictValidation && !this.validation.valid) {
      throw new Error(
        `Invalid shared-space convoy config for "${config.scenarioId}": ${this.validation.issues.map((i) => i.message).join(' | ')}`
      );
    }

    this._routeSpecs = new Map();
    this._routePolylines = new Map();
    for (const r of config.routes) {
      this._routeSpecs.set(r.id, r);
      this._routePolylines.set(r.id, compilePolyline(r.waypoints));
    }

    this._walkwaySpecs = new Map();
    this._walkwayPolylines = new Map();
    for (const w of config.walkways ?? []) {
      this._walkwaySpecs.set(w.id, w);
      this._walkwayPolylines.set(w.id, compilePolyline(w.waypoints));
    }

    this._crossings = config.crossings ?? [];
    this._berths = new Map();
    for (const b of config.berths ?? []) {
      this._berths.set(b.id, {
        spec: b,
        status: b.initialWedged ? 'wedged' : 'open',
        occupantId: null,
        queueIds: [],
        remainingPassengers: 0,
        remainingLuggage: 0,
        hot: Boolean(b.initialHot),
        wedged: Boolean(b.initialWedged),
        convertedForUnlisted: Boolean(b.acceptsUnlisted),
        auditorPresent: Boolean(b.initialAuditorPresent),
        lockVersion: 0,
        servicedCount: 0,
        totalPassengersServed: 0,
      });
    }

    this._closures = new Map();
    for (const c of config.closures ?? []) {
      this._closures.set(c.id, {
        spec: c,
        status: c.initialStatus,
        warningRemainingMs: 0,
        transitionCount: 0,
      });
    }

    this._obstructions = new Map();
    this._schedule = config.schedule ?? [];
    this._executedScheduleIds = new Set();
    this._checkpoints = new Map();
    this._simTick = 0;
    this._simMs = 0;
    this._eventSeq = 0;
    this._activeSwitchTargetId =
      config.initialSwitchTargetId !== undefined ? config.initialSwitchTargetId : (config.berths?.[0]?.id ?? null);
    this._airliftCooldownRemainingMs = 0;
    this._airliftDecisions = [];
    this._events = [];

    this._railServices = new Map();
    for (const svc of config.railServices ?? []) {
      this._initRailService(svc);
    }

    this._convoys = new Map();
    for (const convoy of config.convoys ?? []) {
      this._initConvoy(convoy);
    }

    this._passengerGroups = new Map();
    for (const grp of config.passengerGroups ?? []) {
      this._initPassengerGroup(grp);
    }
  }

  get simTick(): number {
    return this._simTick;
  }

  get simMs(): number {
    return this._simMs;
  }

  get activeSwitchTargetId(): string | null {
    return this._activeSwitchTargetId;
  }

  // -------------------------------------------------------------------------
  // Initialization Helpers
  // -------------------------------------------------------------------------

  private _initRailService(spec: RailServiceSpec): void {
    const route = this._routeSpecs.get(spec.approachRouteId);
    const poly = this._routePolylines.get(spec.approachRouteId) ?? { points: [], totalLen: 0 };
    const switchArc = route?.switchCommitArcDist ?? poly.totalLen;
    const approachTravelMs = spec.speedUnitsPerSec > 0 ? Math.round((switchArc / spec.speedUnitsPerSec) * 1000) : 0;

    const scheduledArrivalMs = msFromSec(spec.scheduledArrivalSec);
    const delayMs = msFromSec(spec.initialDelaySec ?? 0);
    const nominalDispatchMs = Math.max(0, scheduledArrivalMs - approachTravelMs);
    const actualDispatchMs = nominalDispatchMs + delayMs;
    const expectedSwitchArrivalMs = nominalDispatchMs + approachTravelMs;

    const gentleBonusMs = this.difficulty === 'gentle' ? GENTLE_REAR_CAR_MARGIN_BONUS_SEC * 1000 : 0;
    const baseRearMarginMs = msFromSec(spec.rearCarMarginSec ?? DEFAULT_REAR_CAR_MARGIN_SEC) + gentleBonusMs;
    const lastPossibleArrivalMs =
      spec.lastPossibleArrivalSec !== undefined
        ? msFromSec(spec.lastPossibleArrivalSec) + gentleBonusMs
        : expectedSwitchArrivalMs + baseRearMarginMs;

    const svc: MutableRailService = {
      spec,
      status: 'scheduled',
      arrivalClassification: 'pending',
      scheduledArrivalMs,
      actualDispatchMs,
      expectedSwitchArrivalMs,
      dockedAtMs: null,
      lastPossibleArrivalMs,
      rearCarWaitRemainingMs: baseRearMarginMs,
      activeRouteId: spec.approachRouteId,
      assignedBerthId: spec.preferredBerthId ?? null,
      committedToPoints: false,
      diversionUsed: false,
      diversionRejectCount: 0,
      reliefLoopRemainingMs: 0,
      arcDist: 0,
      speed: 0,
      unloadTotalMs: msFromSec(spec.unloadDurationSec),
      unloadRemainingMs: msFromSec(spec.unloadDurationSec),
      initialPassengers: spec.passengerCount,
      remainingPassengers: spec.passengerCount,
      unloadedPassengers: 0,
      remainingLuggage: spec.luggageCount,
      cars: [],
      occupiedAreas: [],
      isStraddlingAreas: false,
      maxObservedStepDist: 0,
    };
    this._recomputeRailCars(svc);
    this._railServices.set(spec.id, svc);
  }

  private _initConvoy(spec: ArticulatedConvoySpec): void {
    const tractors: MutableTractor[] = (spec.tractors ?? []).map((t) => {
      const hp = t.hp ?? t.maxHp;
      const status = t.initialStatus ?? (hp <= 0 ? 'disabled' : hp <= t.maxHp * 0.4 ? 'damaged' : 'working');
      return {
        id: t.id,
        axleIndex: t.axleIndex,
        pupilName: t.pupilName ?? `Axle ${t.axleIndex}`,
        hp,
        maxHp: t.maxHp,
        status,
        repairedByMechanicId: null,
      };
    });

    const workingCount = tractors.length > 0 ? tractors.filter((t) => t.status !== 'disabled').length : 0;
    const pull =
      tractors.length > 0
        ? computeTractorPullProfile(
            workingCount,
            tractors.length,
            spec.baseSpeedUnitsPerSec,
            spec.minLastTractorSpeedFraction
          )
        : null;

    const initialStatus: ConvoyStatus =
      spec.targetBerthId && spec.berthRole === 'origin_loader' ? 'queued_for_loading' : 'moving';

    const convoy: MutableConvoy = {
      spec,
      status: initialStatus,
      stallReason: null,
      stallRemainingMs: 0,
      stallCount: 0,
      safeExitCount: 0,
      activeRouteId: spec.routeId,
      arcDist: spec.initialArcDist ?? 0,
      effectiveSpeedUnitsPerSec: pull ? pull.effectiveSpeedUnitsPerSec : spec.baseSpeedUnitsPerSec,
      loadingRemainingMs: msFromSec(spec.loadingDurationSec ?? 0),
      tractors,
      availableMechanics: spec.availableMechanics ?? 0,
      crossingWindowSec: pull ? pull.crossingWindowSec : 0,
      bellCount: pull ? pull.bellCount : 0,
      segments: [],
      occupiedAreas: [],
      isStraddlingAreas: false,
      parkedWideEscorts: {},
      maxObservedStepDist: 0,
      maxObservedCouplingDrift: 0,
    };

    this._recomputeConvoySegments(convoy, true);
    this._convoys.set(spec.id, convoy);

    if (initialStatus === 'queued_for_loading' && spec.targetBerthId) {
      this._enqueueBerth(spec.targetBerthId, spec.id);
    }
  }

  private _initPassengerGroup(spec: PassengerGroupSpec): void {
    let x = spec.startPos?.x ?? 0;
    let z = spec.startPos?.z ?? 0;
    if (!spec.startPos && spec.walkwayId) {
      const wPoly = this._walkwayPolylines.get(spec.walkwayId);
      if (wPoly && wPoly.points.length > 0) {
        x = wPoly.points[0].x;
        z = wPoly.points[0].z;
      }
    } else if (!spec.startPos && spec.assignedBerthId) {
      const berth = this._berths.get(spec.assignedBerthId);
      if (berth) {
        x = berth.spec.x;
        z = berth.spec.z;
      }
    }
    const tile = worldToTileCoords(x, z);
    const areaCoord = resolveCoordForTile(this._areas, tile.tx, tile.tz);
    const needsEscort = Boolean(spec.needsEscort) && !spec.hasMilkToothPaint;
    const escortPresent = spec.escortInitiallyPresent ?? !needsEscort;
    const initialStatus: PassengerGroupStatus =
      spec.initialStatus === 'walking' && needsEscort && !escortPresent ? 'resting_need_escort' : spec.initialStatus;

    this._passengerGroups.set(spec.id, {
      spec,
      initialCount: spec.count,
      count: spec.count,
      boardedCount: initialStatus === 'on_service' ? spec.count : 0,
      arrivedCount: initialStatus === 'safe_arrived' ? spec.count : 0,
      lostCount: 0,
      status: initialStatus,
      activeWalkwayId: spec.walkwayId ?? null,
      assignedServiceId: spec.assignedServiceId ?? null,
      assignedBerthId: spec.assignedBerthId ?? null,
      x: round3(x),
      z: round3(z),
      tx: tile.tx,
      tz: tile.tz,
      areaCoord,
      arcDist: 0,
      escortPresent,
      needsEscort,
      hotHoldCount: 0,
      crossingYieldCount: 0,
      rerouteCount: 0,
      maxObservedStepDist: 0,
    });
  }

  // -------------------------------------------------------------------------
  // Event Publishing Helpers
  // -------------------------------------------------------------------------

  private _emit(kind: ConvoyEventKind, summary: string, details: Readonly<Record<string, unknown>> = {}): void {
    this._eventSeq += 1;
    this._events.push({
      seq: this._eventSeq,
      simTick: this._simTick,
      simSec: round3(this._simMs / 1000),
      kind,
      summary,
      details,
    });
  }

  private _publishRouteBus(
    routeId: string,
    coords: readonly SurveyGridCoord[],
    state: 'opened' | 'closed' | 'diverted' | 'collapsed',
    reason: string
  ): void {
    if (!this._eventBus) return;
    this._eventBus.publish(
      'scripted.route_changed',
      { routeId, coords, state, reason },
      { simTick: this._simTick, simSec: round3(this._simMs / 1000) }
    );
  }

  // -------------------------------------------------------------------------
  // Public Control API
  // -------------------------------------------------------------------------

  setRailSwitchTarget(targetId: string): boolean {
    if (targetId !== 'relief_loop' && !this._berths.has(targetId)) {
      return false;
    }
    this._activeSwitchTargetId = targetId;
    this._emit('rail.switch_changed', `Rail switch set to "${targetId}".`, { targetId });
    return true;
  }

  divertRailServiceToReliefLoop(serviceId: string): boolean {
    const svc = this._railServices.get(serviceId);
    if (!svc) return false;
    if (svc.committedToPoints) {
      svc.diversionRejectCount += 1;
      this._emit('rail.diversion_rejected', `Rail service "${svc.spec.name}" already crossed switch points.`, {
        serviceId,
        reason: 'committed_to_points',
      });
      return false;
    }
    if (svc.diversionUsed) {
      svc.diversionRejectCount += 1;
      this._emit('rail.diversion_rejected', `Rail service "${svc.spec.name}" already used its one-shot relief loop.`, {
        serviceId,
        reason: 'diversion_already_used',
      });
      return false;
    }
    if (!svc.spec.reliefLoopRouteId || !this._routePolylines.has(svc.spec.reliefLoopRouteId)) {
      svc.diversionRejectCount += 1;
      this._emit('rail.diversion_rejected', `Rail service "${svc.spec.name}" has no relief loop configured.`, {
        serviceId,
        reason: 'no_relief_loop',
      });
      return false;
    }
    if (svc.status !== 'approaching' && svc.status !== 'waiting_apron') {
      return false;
    }

    const bonusMs = msFromSec(svc.spec.reliefLoopBonusSec ?? DEFAULT_RELIEF_LOOP_BONUS_SEC);
    svc.diversionUsed = true;
    svc.status = 'diverted_relief_loop';
    svc.activeRouteId = svc.spec.reliefLoopRouteId;
    svc.arcDist = 0;
    svc.reliefLoopRemainingMs = bonusMs;
    svc.lastPossibleArrivalMs += bonusMs;
    this._recomputeRailCars(svc);
    this._emit('rail.diverted_relief_loop', `Diverted "${svc.spec.name}" onto relief loop (+${bonusMs / 1000}s).`, {
      serviceId,
      routeId: svc.activeRouteId,
      bonusMs,
      lastPossibleArrivalMs: svc.lastPossibleArrivalMs,
    });
    this._publishRouteBus(svc.activeRouteId, svc.occupiedAreas, 'diverted', `Diverted ${svc.spec.name}`);
    return true;
  }

  convertBerthForUnlisted(berthId: string): boolean {
    const berth = this._berths.get(berthId);
    if (!berth) return false;
    berth.convertedForUnlisted = true;
    berth.lockVersion += 1;
    this._emit(
      'berth.converted_unlisted',
      `Converted luggage lift at berth "${berth.spec.name}" for unlisted service.`,
      {
        berthId,
      }
    );
    return true;
  }

  clearBerthWedge(berthId: string): boolean {
    const berth = this._berths.get(berthId);
    if (!berth) return false;
    berth.wedged = false;
    if (berth.status === 'wedged') {
      berth.status = berth.occupantId ? 'occupied' : 'open';
    }
    berth.lockVersion += 1;
    this._emit('berth.wedge_cleared', `Cleared door wedge at berth "${berth.spec.name}".`, { berthId });
    return true;
  }

  setBerthHot(berthId: string, hot: boolean): boolean {
    const berth = this._berths.get(berthId);
    if (!berth) return false;
    berth.hot = hot;
    berth.lockVersion += 1;
    this._emit('berth.hot_changed', `Berth "${berth.spec.name}" under-fire state: ${hot ? 'hot' : 'clear'}.`, {
      berthId,
      hot,
    });
    return true;
  }

  assignAuditorToBerth(berthId: string, present: boolean): boolean {
    const berth = this._berths.get(berthId);
    if (!berth) return false;
    berth.auditorPresent = present;
    berth.lockVersion += 1;
    return true;
  }

  placeLaneObstruction(routeId: string, arcDist: number, label: string): boolean {
    const poly = this._routePolylines.get(routeId);
    if (!poly) return false;
    const clampedArc = clampNum(arcDist, 0, poly.totalLen);
    const sample = sampleOpenPolyline(poly, clampedArc);
    const tile = worldToTileCoords(sample.x, sample.z);
    const coord = resolveCoordForTile(this._areas, tile.tx, tile.tz);
    this._obstructions.set(routeId, {
      routeId,
      arcDist: round3(clampedArc),
      x: round3(sample.x),
      z: round3(sample.z),
      coord,
      label,
      active: true,
    });
    return true;
  }

  clearLaneObstruction(routeId: string): boolean {
    const existing = this._obstructions.get(routeId);
    if (!existing) return false;
    this._obstructions.set(routeId, { ...existing, active: false });
    return true;
  }

  damageConvoyTractor(convoyId: string, tractorId: string, damage: number): boolean {
    const convoy = this._convoys.get(convoyId);
    if (!convoy || !Number.isFinite(damage) || damage <= 0) return false;
    const tractor = convoy.tractors.find((t) => t.id === tractorId);
    if (!tractor || tractor.status === 'disabled') return false;

    tractor.hp = Math.max(0, round3(tractor.hp - damage));
    const becameDisabled = tractor.hp <= 0;
    tractor.status = becameDisabled ? 'disabled' : tractor.hp <= tractor.maxHp * 0.4 ? 'damaged' : 'working';

    this._refreshConvoyTractorMetrics(convoy);
    this._emit(
      becameDisabled ? 'convoy.tractor_disabled' : 'convoy.tractor_damaged',
      `Tractor "${tractor.id}" (${tractor.pupilName}) on "${convoy.spec.name}" ${becameDisabled ? 'disabled' : 'damaged'}.`,
      {
        convoyId,
        tractorId,
        hp: tractor.hp,
        workingTractors: this._countWorkingTractors(convoy),
        crossingWindowSec: convoy.crossingWindowSec,
        bellCount: convoy.bellCount,
      }
    );
    return true;
  }

  repairConvoyTractor(convoyId: string, tractorId: string, mechanicId?: string): boolean {
    const convoy = this._convoys.get(convoyId);
    if (!convoy) return false;
    const tractor = convoy.tractors.find((t) => t.id === tractorId);
    if (!tractor) return false;

    if (tractor.status === 'disabled') {
      // Dead axle requires an available mechanic (Rustborn 08).
      if (!mechanicId && convoy.availableMechanics <= 0) {
        return false;
      }
      if (convoy.availableMechanics > 0) {
        convoy.availableMechanics -= 1;
      }
      tractor.repairedByMechanicId = mechanicId ?? 'field-mechanic';
    }

    tractor.hp = tractor.maxHp;
    tractor.status = 'working';
    this._refreshConvoyTractorMetrics(convoy);

    if (
      convoy.status === 'stalled' &&
      (convoy.stallReason === 'all_tractors_disabled' || convoy.stallReason === 'tractor_damage_pullout')
    ) {
      convoy.status = 'moving';
      convoy.stallReason = null;
      this._emit('convoy.resumed', `Convoy "${convoy.spec.name}" restarted after axle repair.`, {
        convoyId,
        tractorId,
      });
    }
    this._emit('convoy.tractor_repaired', `Repaired tractor "${tractor.id}" on "${convoy.spec.name}".`, {
      convoyId,
      tractorId,
      mechanicId: tractor.repairedByMechanicId,
      workingTractors: this._countWorkingTractors(convoy),
      crossingWindowSec: convoy.crossingWindowSec,
      bellCount: convoy.bellCount,
    });
    return true;
  }

  triggerEmergencyBrake(convoyId: string, durationSec: number): boolean {
    const convoy = this._convoys.get(convoyId);
    if (!convoy || convoy.status === 'arrived' || convoy.status === 'failed_no_tractors') return false;
    convoy.status = 'stalled';
    convoy.stallReason = 'emergency_brake';
    convoy.stallRemainingMs = msFromSec(durationSec);
    convoy.stallCount += 1;
    this._emit('convoy.stalled', `Emergency brake engaged on "${convoy.spec.name}" for ${durationSec}s.`, {
      convoyId,
      reason: 'emergency_brake',
      durationSec,
    });
    return true;
  }

  divertConvoyToRoute(convoyId: string, routeId: string): boolean {
    const convoy = this._convoys.get(convoyId);
    const targetPoly = this._routePolylines.get(routeId);
    if (!convoy || !targetPoly || convoy.status === 'arrived' || convoy.status === 'failed_no_tractors') {
      return false;
    }
    const lead = convoy.segments[0];
    const projected = lead ? projectOntoPolyline(targetPoly, lead.x, lead.z) : { arcDist: 0, distWorld: 0 };
    const previousRouteId = convoy.activeRouteId;
    convoy.activeRouteId = routeId;
    convoy.arcDist = projected.arcDist;
    convoy.status = 'diverting_safe_exit';
    convoy.stallReason = null;
    convoy.safeExitCount += 1;
    this._recomputeConvoySegments(convoy, true);
    this._emit('convoy.safe_exit', `Diverted convoy "${convoy.spec.name}" from "${previousRouteId}" to "${routeId}".`, {
      convoyId,
      previousRouteId,
      routeId,
      arcDist: round3(convoy.arcDist),
    });
    this._publishRouteBus(routeId, convoy.occupiedAreas, 'diverted', `Safe exit for ${convoy.spec.name}`);
    return true;
  }

  setTemporaryClosureStatus(closureId: string, status: TemporaryClosureStatus): boolean {
    const closure = this._closures.get(closureId);
    if (!closure) return false;
    if (closure.status === status) return true;
    closure.status = status;
    closure.warningRemainingMs = status === 'warning' ? (closure.spec.warningLeadMs ?? 1000) : 0;
    closure.transitionCount += 1;
    this._emit('closure.changed', `Temporary closure "${closure.spec.name}" -> ${status}.`, {
      closureId,
      coord: closure.spec.coord,
      status,
    });
    return true;
  }

  setPassengerEscortPresent(groupId: string, present: boolean): boolean {
    const grp = this._passengerGroups.get(groupId);
    if (!grp) return false;
    grp.escortPresent = present;
    if (present && grp.status === 'resting_need_escort') {
      grp.status = 'walking';
    } else if (!present && grp.needsEscort && grp.status === 'walking') {
      grp.status = 'resting_need_escort';
    }
    return true;
  }

  requestAirlift(request: ConvoyAirliftRequest): ConvoyAirliftDecision {
    const weatherGrounded = this._worldDynamics?.getWeatherState().phase === 'grounded';
    const decision = evaluateConvoyAirliftRequest(request, {
      simTick: this._simTick,
      cooldownRemainingMs: this._airliftCooldownRemainingMs,
      weatherGrounded,
    });
    this._airliftDecisions.push(decision);
    if (decision.allowed) {
      this._airliftCooldownRemainingMs = DROPSHIP_COOLDOWN * 1000;
      this._emit('airlift.approved', `Approved eligible droid airlift "${request.subjectLabel}".`, {
        requestId: request.requestId,
        subjectId: request.subjectId,
        distanceWorld: decision.distanceWorld,
      });
    } else {
      this._emit('airlift.rejected', decision.reason ?? `Rejected airlift for "${request.subjectLabel}".`, {
        requestId: request.requestId,
        subjectId: request.subjectId,
        subjectKind: request.subjectKind,
        code: decision.code,
      });
    }
    return decision;
  }

  // -------------------------------------------------------------------------
  // Deterministic Simulation Step (20 Hz default)
  // -------------------------------------------------------------------------

  step(dt = CAMPAIGN_SIM_DT): void {
    const stepMs = stepMsFromDt(dt);
    const stepSec = stepMs / 1000;
    this._simTick += 1;
    this._simMs += stepMs;

    if (this._airliftCooldownRemainingMs > 0) {
      this._airliftCooldownRemainingMs = Math.max(0, this._airliftCooldownRemainingMs - stepMs);
    }

    this._syncLinkedWorldDynamicsClosures();
    this._runScheduledActionsForTick();
    this._advanceClosures(stepMs);
    this._advanceRailServices(stepMs, stepSec);
    this._advanceConvoys(stepMs, stepSec);
    this._advancePassengerGroups(stepSec);
  }

  stepTicks(ticks: number, dt = CAMPAIGN_SIM_DT): void {
    let remaining = Math.max(0, Math.trunc(ticks));
    while (remaining-- > 0) this.step(dt);
  }

  // -------------------------------------------------------------------------
  // Checkpoint Serialization, Restoration & Hashing
  // -------------------------------------------------------------------------

  saveCheckpoint(checkpointId: string): CampaignConvoyDirectorSnapshot {
    const snap = this.serializeState();
    this._checkpoints.set(checkpointId, snap);
    this._emit('checkpoint.saved', `Saved checkpoint "${checkpointId}" at tick ${this._simTick}.`, {
      checkpointId,
      simTick: this._simTick,
    });
    return snap;
  }

  restoreCheckpoint(checkpointId: string): boolean {
    const snap = this._checkpoints.get(checkpointId);
    if (!snap) return false;
    this.restoreState(snap);
    this._emit('checkpoint.restored', `Restored checkpoint "${checkpointId}" (tick ${snap.simTick}).`, {
      checkpointId,
      simTick: snap.simTick,
    });
    return true;
  }

  serializeState(): CampaignConvoyDirectorSnapshot {
    const berths: Record<string, LoadingBerthState> = {};
    for (const [id, b] of this._berths.entries()) {
      berths[id] = this._cloneBerthState(b);
    }
    const railServices: Record<string, RailServiceState> = {};
    for (const [id, r] of this._railServices.entries()) {
      railServices[id] = this._cloneRailState(r);
    }
    const convoys: Record<string, ArticulatedConvoyState> = {};
    for (const [id, c] of this._convoys.entries()) {
      convoys[id] = this._cloneConvoyState(c);
    }
    const passengerGroups: Record<string, PassengerGroupState> = {};
    for (const [id, p] of this._passengerGroups.entries()) {
      passengerGroups[id] = this._clonePassengerState(p);
    }
    const closures: Record<string, TemporaryClosureState> = {};
    for (const [id, cl] of this._closures.entries()) {
      closures[id] = this._cloneClosureState(cl);
    }
    const obstructions: Record<string, LaneObstructionState> = {};
    for (const [id, ob] of this._obstructions.entries()) {
      obstructions[id] = { ...ob };
    }
    return {
      schemaVersion: CAMPAIGN_CONVOYS_SCHEMA_VERSION,
      scenarioId: this.scenarioId,
      difficulty: this.difficulty,
      simTick: this._simTick,
      simMs: this._simMs,
      activeSwitchTargetId: this._activeSwitchTargetId,
      airliftCooldownRemainingMs: this._airliftCooldownRemainingMs,
      berths,
      railServices,
      convoys,
      passengerGroups,
      closures,
      obstructions,
      airliftDecisions: this._airliftDecisions.map((d) => ({ ...d })),
      executedScheduleIds: [...this._executedScheduleIds].sort(),
    };
  }

  restoreState(snapshot: CampaignConvoyDirectorSnapshot): void {
    if (snapshot.schemaVersion !== CAMPAIGN_CONVOYS_SCHEMA_VERSION) {
      throw new Error(`Unsupported convoy snapshot schemaVersion: ${String(snapshot.schemaVersion)}`);
    }
    this._simTick = snapshot.simTick;
    this._simMs = snapshot.simMs;
    this._activeSwitchTargetId = snapshot.activeSwitchTargetId;
    this._airliftCooldownRemainingMs = snapshot.airliftCooldownRemainingMs;

    for (const [id, b] of this._berths.entries()) {
      const saved = snapshot.berths[id];
      if (!saved) continue;
      b.status = saved.status;
      b.occupantId = saved.occupantId;
      b.queueIds = [...saved.queueIds];
      b.remainingPassengers = saved.remainingPassengers;
      b.remainingLuggage = saved.remainingLuggage;
      b.hot = saved.hot;
      b.wedged = saved.wedged;
      b.convertedForUnlisted = saved.convertedForUnlisted;
      b.auditorPresent = saved.auditorPresent;
      b.lockVersion = saved.lockVersion;
      b.servicedCount = saved.servicedCount;
      b.totalPassengersServed = saved.totalPassengersServed;
    }

    for (const [id, r] of this._railServices.entries()) {
      const saved = snapshot.railServices[id];
      if (!saved) continue;
      r.status = saved.status;
      r.arrivalClassification = saved.arrivalClassification;
      r.dockedAtMs = saved.dockedAtMs;
      r.lastPossibleArrivalMs = saved.lastPossibleArrivalMs;
      r.rearCarWaitRemainingMs = saved.rearCarWaitRemainingMs;
      r.activeRouteId = saved.activeRouteId;
      r.assignedBerthId = saved.assignedBerthId;
      r.committedToPoints = saved.committedToPoints;
      r.diversionUsed = saved.diversionUsed;
      r.diversionRejectCount = saved.diversionRejectCount;
      r.reliefLoopRemainingMs = saved.reliefLoopRemainingMs;
      r.arcDist = saved.arcDist;
      r.speed = saved.speed;
      r.unloadTotalMs = saved.unloadTotalMs;
      r.unloadRemainingMs = saved.unloadRemainingMs;
      r.remainingPassengers = saved.remainingPassengers;
      r.unloadedPassengers = saved.unloadedPassengers;
      r.remainingLuggage = saved.remainingLuggage;
      r.cars = saved.cars.map((car) => ({ ...car }));
      r.occupiedAreas = [...saved.occupiedAreas];
      r.isStraddlingAreas = saved.isStraddlingAreas;
      r.maxObservedStepDist = saved.maxObservedStepDist;
    }

    for (const [id, c] of this._convoys.entries()) {
      const saved = snapshot.convoys[id];
      if (!saved) continue;
      c.status = saved.status;
      c.stallReason = saved.stallReason;
      c.stallRemainingMs = saved.stallRemainingMs;
      c.stallCount = saved.stallCount;
      c.safeExitCount = saved.safeExitCount;
      c.activeRouteId = saved.activeRouteId;
      c.arcDist = saved.arcDist;
      c.effectiveSpeedUnitsPerSec = saved.effectiveSpeedUnitsPerSec;
      c.loadingRemainingMs = saved.loadingRemainingMs;
      c.tractors = saved.tractors.map((t) => ({ ...t }));
      c.availableMechanics = saved.availableMechanics;
      c.crossingWindowSec = saved.crossingWindowSec;
      c.bellCount = saved.bellCount;
      c.segments = saved.segments.map((s) => ({ ...s, cargoIds: [...s.cargoIds] }));
      c.occupiedAreas = [...saved.occupiedAreas];
      c.isStraddlingAreas = saved.isStraddlingAreas;
      c.parkedWideEscorts = { ...saved.parkedWideEscorts };
      c.maxObservedStepDist = saved.maxObservedStepDist;
      c.maxObservedCouplingDrift = saved.maxObservedCouplingDrift;
    }

    for (const [id, p] of this._passengerGroups.entries()) {
      const saved = snapshot.passengerGroups[id];
      if (!saved) continue;
      p.count = saved.count;
      p.boardedCount = saved.boardedCount;
      p.arrivedCount = saved.arrivedCount;
      p.lostCount = saved.lostCount;
      p.status = saved.status;
      p.activeWalkwayId = saved.activeWalkwayId;
      p.assignedServiceId = saved.assignedServiceId;
      p.assignedBerthId = saved.assignedBerthId;
      p.x = saved.x;
      p.z = saved.z;
      p.tx = saved.tx;
      p.tz = saved.tz;
      p.areaCoord = saved.areaCoord;
      p.arcDist = saved.arcDist;
      p.escortPresent = saved.escortPresent;
      p.needsEscort = saved.needsEscort;
      p.hotHoldCount = saved.hotHoldCount;
      p.crossingYieldCount = saved.crossingYieldCount;
      p.rerouteCount = saved.rerouteCount;
      p.maxObservedStepDist = saved.maxObservedStepDist;
    }

    for (const [id, cl] of this._closures.entries()) {
      const saved = snapshot.closures[id];
      if (!saved) continue;
      cl.status = saved.status;
      cl.warningRemainingMs = saved.warningRemainingMs;
      cl.transitionCount = saved.transitionCount;
    }

    this._obstructions.clear();
    for (const [id, ob] of Object.entries(snapshot.obstructions)) {
      this._obstructions.set(id, { ...ob });
    }

    this._airliftDecisions = snapshot.airliftDecisions.map((d) => ({ ...d }));
    this._executedScheduleIds.clear();
    for (const sid of snapshot.executedScheduleIds) {
      this._executedScheduleIds.add(sid);
    }
  }

  computeStateHash(): string {
    return computeCanonicalHash(this.serializeState());
  }

  // -------------------------------------------------------------------------
  // Public Read-Only Queries & Safety Audit
  // -------------------------------------------------------------------------

  getBerthState(berthId: string): LoadingBerthState | null {
    const b = this._berths.get(berthId);
    return b ? this._cloneBerthState(b) : null;
  }

  getRailServiceState(serviceId: string): RailServiceState | null {
    const r = this._railServices.get(serviceId);
    return r ? this._cloneRailState(r) : null;
  }

  getConvoyState(convoyId: string): ArticulatedConvoyState | null {
    const c = this._convoys.get(convoyId);
    return c ? this._cloneConvoyState(c) : null;
  }

  getPassengerGroupState(groupId: string): PassengerGroupState | null {
    const p = this._passengerGroups.get(groupId);
    return p ? this._clonePassengerState(p) : null;
  }

  getClosureState(closureId: string): TemporaryClosureState | null {
    const cl = this._closures.get(closureId);
    return cl ? this._cloneClosureState(cl) : null;
  }

  getAirliftDecisions(): readonly ConvoyAirliftDecision[] {
    return this._airliftDecisions.map((d) => ({ ...d }));
  }

  getEvents(): readonly ConvoyDirectorEvent[] {
    return [...this._events];
  }

  auditPassengersAndSafety(): PassengerAndSafetyAudit {
    let totalInitialPassengers = 0;
    let onRailPassengers = 0;
    let onConvoyPassengers = 0;
    let inBerthPassengers = 0;
    let walkingOrWaitingPassengers = 0;
    let arrivedPassengers = 0;
    let lostPassengers = 0;

    // Track which passenger groups are backed by a rail service or convoy to prevent double-counting.
    const linkedGroupIds = new Set<string>();
    for (const r of this._railServices.values()) {
      if (r.spec.passengerGroupId) linkedGroupIds.add(r.spec.passengerGroupId);
      totalInitialPassengers += r.initialPassengers;
      if (r.status === 'lost_missed_cutoff' || r.status === 'lost_no_berth') {
        lostPassengers += r.remainingPassengers;
        arrivedPassengers += r.unloadedPassengers;
      } else if (r.status === 'cleared') {
        arrivedPassengers += r.unloadedPassengers;
      } else if (r.status === 'docked_unloading') {
        inBerthPassengers += r.remainingPassengers;
        arrivedPassengers += r.unloadedPassengers;
      } else {
        onRailPassengers += r.remainingPassengers;
      }
    }

    for (const c of this._convoys.values()) {
      if (c.spec.passengerGroupId) linkedGroupIds.add(c.spec.passengerGroupId);
      const segTotal = c.segments.reduce((acc, s) => acc + s.passengerCount, 0);
      totalInitialPassengers += segTotal;
      if (c.status === 'arrived') {
        arrivedPassengers += segTotal;
      } else if (c.status === 'failed_no_tractors') {
        lostPassengers += segTotal;
      } else {
        onConvoyPassengers += segTotal;
      }
    }

    for (const p of this._passengerGroups.values()) {
      if (linkedGroupIds.has(p.spec.id)) continue;
      totalInitialPassengers += p.initialCount;
      arrivedPassengers += p.arrivedCount;
      lostPassengers += p.lostCount;
      const activeCount = Math.max(0, p.initialCount - p.arrivedCount - p.lostCount);
      walkingOrWaitingPassengers += activeCount;
    }

    const accountedPassengers =
      onRailPassengers +
      onConvoyPassengers +
      inBerthPassengers +
      walkingOrWaitingPassengers +
      arrivedPassengers +
      lostPassengers;

    let vehiclesAirlifted = 0;
    let carriagesAirlifted = 0;
    let fullRoadParcelsAirlifted = 0;
    let bellsAirlifted = 0;
    for (const d of this._airliftDecisions) {
      if (!d.allowed) continue;
      if (d.subjectKind === 'vehicle' || d.subjectKind === 'tractor') vehiclesAirlifted += 1;
      if (d.subjectKind === 'articulated_carriage' || d.subjectKind === 'rail_car') carriagesAirlifted += 1;
      if (d.subjectKind === 'full_road_parcel') fullRoadParcelsAirlifted += 1;
      if (d.subjectKind === 'singularity_core_bell') bellsAirlifted += 1;
    }

    const allWalkwaysMinTwoAbreast = [...this._walkwaySpecs.values()].every(
      (w) => w.widthTiles >= MIN_PUBLIC_WALKWAY_WIDTH_TILES
    );

    let anyWalkwayBlockedByQueue = false;
    for (const berth of this._berths.values()) {
      if (berth.queueIds.length === 0 || !berth.spec.protectedWalkwayIds?.length) continue;
      const staging = berth.spec.queueStagingPoints ?? [];
      for (let qi = 0; qi < berth.queueIds.length; qi++) {
        const pt = staging[qi];
        if (!pt) continue;
        for (const wid of berth.spec.protectedWalkwayIds) {
          const wPoly = this._walkwayPolylines.get(wid);
          if (!wPoly) continue;
          const proj = projectOntoPolyline(wPoly, pt.x, pt.z);
          if (proj.distWorld < 1.0) {
            anyWalkwayBlockedByQueue = true;
          }
        }
      }
    }

    let maxObservedCouplingDrift = 0;
    for (const c of this._convoys.values()) {
      if (c.maxObservedCouplingDrift > maxObservedCouplingDrift) {
        maxObservedCouplingDrift = c.maxObservedCouplingDrift;
      }
    }

    return {
      totalInitialPassengers,
      accountedPassengers,
      onRailPassengers,
      onConvoyPassengers,
      inBerthPassengers,
      walkingOrWaitingPassengers,
      arrivedPassengers,
      lostPassengers,
      passengersConserved: accountedPassengers === totalInitialPassengers,
      vehiclesAirlifted,
      carriagesAirlifted,
      fullRoadParcelsAirlifted,
      bellsAirlifted,
      airliftBanIntact:
        vehiclesAirlifted === 0 && carriagesAirlifted === 0 && fullRoadParcelsAirlifted === 0 && bellsAirlifted === 0,
      allWalkwaysMinTwoAbreast,
      anyWalkwayBlockedByQueue,
      maxObservedCouplingDrift: round3(maxObservedCouplingDrift),
      anyConvoySegmentSplit: maxObservedCouplingDrift > COUPLING_DRIFT_TOLERANCE,
    };
  }

  // -------------------------------------------------------------------------
  // Internal Subsystems: World Sync, Schedule, Rail, Convoys, Passengers
  // -------------------------------------------------------------------------

  private _syncLinkedWorldDynamicsClosures(): void {
    if (!this._worldDynamics) return;
    for (const closure of this._closures.values()) {
      const fid = closure.spec.linkedWorldFeatureId;
      if (!fid) continue;
      const feat = this._worldDynamics.getFeatureState(fid);
      if (!feat) continue;
      let nextStatus: TemporaryClosureStatus;
      if (WARNING_FEATURE_STATES.has(feat.state)) {
        nextStatus = 'warning';
      } else if (CLOSED_FEATURE_STATES.has(feat.state)) {
        nextStatus = 'closed';
      } else {
        nextStatus = closure.transitionCount > 0 ? 'restored' : 'open';
      }
      if (nextStatus !== closure.status) {
        this.setTemporaryClosureStatus(closure.spec.id, nextStatus);
      }
    }
  }

  private _runScheduledActionsForTick(): void {
    for (const scheduled of this._schedule) {
      if (scheduled.atTick === this._simTick && !this._executedScheduleIds.has(scheduled.id)) {
        this._executedScheduleIds.add(scheduled.id);
        this._executeAction(scheduled.action);
      }
    }
  }

  private _executeAction(action: ConvoyDirectorAction): void {
    switch (action.kind) {
      case 'set_rail_switch':
        this.setRailSwitchTarget(action.targetId);
        break;
      case 'divert_rail_service':
        this.divertRailServiceToReliefLoop(action.serviceId);
        break;
      case 'convert_berth_unlisted':
        this.convertBerthForUnlisted(action.berthId);
        break;
      case 'clear_berth_wedge':
        this.clearBerthWedge(action.berthId);
        break;
      case 'set_berth_hot':
        this.setBerthHot(action.berthId, action.hot);
        break;
      case 'set_berth_auditor':
        this.assignAuditorToBerth(action.berthId, action.present);
        break;
      case 'place_lane_obstruction':
        this.placeLaneObstruction(action.routeId, action.arcDist, action.label);
        break;
      case 'clear_lane_obstruction':
        this.clearLaneObstruction(action.routeId);
        break;
      case 'damage_tractor':
        this.damageConvoyTractor(action.convoyId, action.tractorId, action.damage);
        break;
      case 'repair_tractor':
        this.repairConvoyTractor(action.convoyId, action.tractorId, action.mechanicId);
        break;
      case 'trigger_emergency_brake':
        this.triggerEmergencyBrake(action.convoyId, action.durationSec);
        break;
      case 'divert_convoy':
        this.divertConvoyToRoute(action.convoyId, action.routeId);
        break;
      case 'set_closure_status':
        this.setTemporaryClosureStatus(action.closureId, action.status);
        break;
      case 'set_passenger_escort':
        this.setPassengerEscortPresent(action.groupId, action.present);
        break;
      case 'request_airlift':
        this.requestAirlift(action.request);
        break;
      case 'save_checkpoint':
        this.saveCheckpoint(action.checkpointId);
        break;
      case 'restore_checkpoint':
        this.restoreCheckpoint(action.checkpointId);
        break;
    }
  }

  private _advanceClosures(stepMs: number): void {
    for (const closure of this._closures.values()) {
      if (closure.spec.linkedWorldFeatureId) continue;
      if (closure.status === 'warning' && closure.warningRemainingMs > 0) {
        closure.warningRemainingMs = Math.max(0, closure.warningRemainingMs - stepMs);
        if (closure.warningRemainingMs === 0) {
          this.setTemporaryClosureStatus(closure.spec.id, 'closed');
        }
      }
    }
  }

  private _enqueueBerth(berthId: string, actorId: string): void {
    const berth = this._berths.get(berthId);
    if (!berth) return;
    if (berth.occupantId === actorId || berth.queueIds.includes(actorId)) return;
    berth.queueIds.push(actorId);
    berth.lockVersion += 1;
    this._emit(
      'berth.queue_enqueued',
      `Queued "${actorId}" at berth "${berth.spec.name}" (pos ${berth.queueIds.length}).`,
      {
        berthId,
        actorId,
        queueLength: berth.queueIds.length,
      }
    );
  }

  private _unlockBerth(berthId: string, actorId: string, passengersServed: number): void {
    const berth = this._berths.get(berthId);
    if (!berth || berth.occupantId !== actorId) return;
    berth.occupantId = null;
    berth.remainingPassengers = 0;
    berth.remainingLuggage = 0;
    berth.status = berth.wedged ? 'wedged' : 'open';
    berth.servicedCount += 1;
    berth.totalPassengersServed += passengersServed;
    berth.lockVersion += 1;
    if (berth.queueIds.length > 0 && berth.status === 'open') {
      const nextId = berth.queueIds[0];
      this._emit('berth.queue_advanced', `Berth "${berth.spec.name}" opened for queued "${nextId}".`, {
        berthId,
        nextActorId: nextId,
      });
    }
  }

  private _canBerthAcceptRailService(berth: MutableBerth, svc: MutableRailService): boolean {
    if (!berth.spec.acceptsKinds.includes('rail')) return false;
    if (berth.status !== 'open' || berth.occupantId !== null || berth.wedged) return false;
    if ((svc.spec.requiresConvertedBerth || svc.spec.isUnlisted) && !berth.convertedForUnlisted) {
      return false;
    }
    return true;
  }

  private _selectBerthForRailService(svc: MutableRailService): MutableBerth | null {
    // Reversible switch target takes priority before crossing points.
    if (this._activeSwitchTargetId && this._activeSwitchTargetId !== 'relief_loop') {
      const target = this._berths.get(this._activeSwitchTargetId);
      if (target && this._canBerthAcceptRailService(target, svc)) {
        return target;
      }
      // If player explicitly pointed switch to a busy/wedged/unconverted berth, do NOT silently teleport to another
      // unless preferred berth is unassigned and switch matches nothing; wait on apron so player can divert or flip switch.
      if (target) return null;
    }
    if (svc.spec.preferredBerthId) {
      const pref = this._berths.get(svc.spec.preferredBerthId);
      if (pref && this._canBerthAcceptRailService(pref, svc)) return pref;
    }
    for (const berth of this._berths.values()) {
      if (this._canBerthAcceptRailService(berth, svc)) return berth;
    }
    return null;
  }

  private _commitRailServiceToBerth(svc: MutableRailService, berth: MutableBerth): void {
    svc.committedToPoints = true;
    svc.assignedBerthId = berth.spec.id;
    svc.dockedAtMs = this._simMs;

    const effectiveUnloadSec =
      berth.auditorPresent && svc.spec.auditorUnloadDurationSec !== undefined
        ? svc.spec.auditorUnloadDurationSec
        : svc.spec.unloadDurationSec;
    svc.unloadTotalMs = msFromSec(effectiveUnloadSec);
    svc.unloadRemainingMs = svc.unloadTotalMs;

    if (this._simMs > svc.lastPossibleArrivalMs) {
      svc.arrivalClassification = 'missed_cutoff';
    } else if (this._simMs <= svc.expectedSwitchArrivalMs) {
      svc.arrivalClassification = 'on_time';
    } else if (svc.lastPossibleArrivalMs - this._simMs <= LAST_POSSIBLE_WINDOW_MS) {
      svc.arrivalClassification = 'last_possible_arrival';
    } else {
      svc.arrivalClassification = 'late_within_margin';
    }

    berth.status = 'occupied';
    berth.occupantId = svc.spec.id;
    berth.remainingPassengers = svc.remainingPassengers;
    berth.remainingLuggage = svc.remainingLuggage;
    berth.lockVersion += 1;

    if (berth.spec.approachRouteId && this._routePolylines.has(berth.spec.approachRouteId)) {
      svc.activeRouteId = berth.spec.approachRouteId;
      svc.arcDist = 0;
      svc.status = 'approaching';
      svc.speed = svc.spec.speedUnitsPerSec;
      this._recomputeRailCars(svc);
      return;
    }

    this._beginRailUnloading(svc, berth);
  }

  private _beginRailUnloading(svc: MutableRailService, berth: MutableBerth): void {
    svc.status = 'docked_unloading';
    svc.speed = 0;
    if (svc.spec.passengerGroupId) {
      const grp = this._passengerGroups.get(svc.spec.passengerGroupId);
      if (grp) {
        grp.assignedBerthId = berth.spec.id;
        grp.status = berth.hot ? 'standing_clear_hot_platform' : 'disembarking';
        if (berth.hot) grp.hotHoldCount += 1;
      }
    }

    this._emit(
      'rail.docked',
      `Rail service "${svc.spec.name}" docked at "${berth.spec.name}" (${svc.arrivalClassification}).`,
      {
        serviceId: svc.spec.id,
        berthId: berth.spec.id,
        arrivalClassification: svc.arrivalClassification,
        dockedAtMs: svc.dockedAtMs ?? this._simMs,
        lastPossibleArrivalMs: svc.lastPossibleArrivalMs,
        marginRemainingMs: svc.lastPossibleArrivalMs - (svc.dockedAtMs ?? this._simMs),
      }
    );
  }

  private _markRailServiceLost(svc: MutableRailService, summary: string): void {
    svc.status = 'lost_missed_cutoff';
    svc.arrivalClassification = 'missed_cutoff';
    svc.speed = 0;
    this._emit('rail.lost', summary, {
      serviceId: svc.spec.id,
      simMs: this._simMs,
      lastPossibleArrivalMs: svc.lastPossibleArrivalMs,
    });
  }

  private _sampleStraddlingPose(
    poly: CompiledPolyline,
    centerArc: number,
    lengthWorld: number
  ): {
    readonly pose: StraddlingUnitPose;
    readonly areaSpan: readonly [SurveyGridCoord, SurveyGridCoord, SurveyGridCoord];
  } {
    const halfLen = lengthWorld * 0.5;
    const center = sampleOpenPolyline(poly, centerArc);
    const front = sampleOpenPolyline(poly, centerArc + halfLen);
    const rear = sampleOpenPolyline(poly, centerArc - halfLen);

    const cTile = worldToTileCoords(center.x, center.z);
    const fTile = worldToTileCoords(front.x, front.z);
    const rTile = worldToTileCoords(rear.x, rear.z);
    const areaCoord = resolveCoordForTile(this._areas, cTile.tx, cTile.tz);
    const frontAreaCoord = resolveCoordForTile(this._areas, fTile.tx, fTile.tz);
    const rearAreaCoord = resolveCoordForTile(this._areas, rTile.tx, rTile.tz);

    return {
      pose: {
        x: round3(center.x),
        z: round3(center.z),
        yaw: round3(center.yaw),
        arcDist: round3(centerArc),
        tx: cTile.tx,
        tz: cTile.tz,
        areaCoord,
        frontX: round3(front.x),
        frontZ: round3(front.z),
        frontAreaCoord,
        rearX: round3(rear.x),
        rearZ: round3(rear.z),
        rearAreaCoord,
        straddlingAreas: frontAreaCoord !== rearAreaCoord,
      },
      areaSpan: [frontAreaCoord, areaCoord, rearAreaCoord],
    };
  }

  private _stallConvoy(
    convoy: MutableConvoy,
    reason: ConvoyStallReason,
    summary: string,
    details: Readonly<Record<string, unknown>>
  ): void {
    convoy.status = 'stalled';
    convoy.stallReason = reason;
    convoy.stallCount += 1;
    this._emit('convoy.stalled', summary, { convoyId: convoy.spec.id, reason, ...details });
  }

  private _resolveSwitchDecision(svc: MutableRailService, cutoffSummary: string): 'handled' | 'hold' {
    if (this._simMs > svc.lastPossibleArrivalMs) {
      this._markRailServiceLost(svc, cutoffSummary);
      return 'handled';
    }
    if (this._activeSwitchTargetId === 'relief_loop' && !svc.diversionUsed && svc.spec.reliefLoopRouteId) {
      this.divertRailServiceToReliefLoop(svc.spec.id);
      return 'handled';
    }
    const berth = this._selectBerthForRailService(svc);
    if (berth) {
      this._commitRailServiceToBerth(svc, berth);
      return 'handled';
    }
    return 'hold';
  }

  private _advanceRailServices(stepMs: number, stepSec: number): void {
    for (const svc of this._railServices.values()) {
      if (svc.status === 'cleared' || svc.status === 'lost_missed_cutoff' || svc.status === 'lost_no_berth') {
        continue;
      }

      if (svc.status === 'scheduled') {
        if (this._simMs >= svc.actualDispatchMs) {
          svc.status = 'approaching';
          svc.speed = svc.spec.speedUnitsPerSec;
          this._recomputeRailCars(svc);
          this._emit('rail.dispatched', `Rail service "${svc.spec.name}" entered approach.`, {
            serviceId: svc.spec.id,
            simMs: this._simMs,
            scheduledArrivalMs: svc.scheduledArrivalMs,
          });
        }
        continue;
      }

      if (svc.status === 'diverted_relief_loop') {
        const loopPoly = this._routePolylines.get(svc.activeRouteId);
        const loopLen = loopPoly?.totalLen ?? 0;
        const loopSpeed =
          svc.reliefLoopRemainingMs > 0
            ? Math.max(
                svc.spec.speedUnitsPerSec,
                loopLen / Math.max(1, svc.spec.reliefLoopBonusSec ?? DEFAULT_RELIEF_LOOP_BONUS_SEC)
              )
            : svc.spec.speedUnitsPerSec;
        svc.speed = loopSpeed;
        svc.arcDist = Math.min(loopLen, svc.arcDist + loopSpeed * stepSec);
        svc.reliefLoopRemainingMs = Math.max(0, svc.reliefLoopRemainingMs - stepMs);
        this._recomputeRailCars(svc);

        if (svc.reliefLoopRemainingMs === 0) {
          // Return from relief loop to switch point on main approach.
          const approachRoute = this._routeSpecs.get(svc.spec.approachRouteId);
          const approachPoly = this._routePolylines.get(svc.spec.approachRouteId);
          svc.activeRouteId = svc.spec.approachRouteId;
          svc.arcDist = approachRoute?.switchCommitArcDist ?? approachPoly?.totalLen ?? 0;
          svc.status = 'waiting_apron';
          svc.speed = 0;
          this._recomputeRailCars(svc);
        }
        continue;
      }

      if (svc.status === 'approaching') {
        const route = this._routeSpecs.get(svc.activeRouteId);
        const poly = this._routePolylines.get(svc.activeRouteId);
        const targetArc = svc.committedToPoints
          ? (poly?.totalLen ?? 0)
          : (route?.switchCommitArcDist ?? poly?.totalLen ?? 0);
        const prevX = svc.cars[0]?.x ?? 0;
        const prevZ = svc.cars[0]?.z ?? 0;

        svc.speed = svc.spec.speedUnitsPerSec;
        svc.arcDist = Math.min(targetArc, svc.arcDist + svc.speed * stepSec);
        this._recomputeRailCars(svc);

        const nextX = svc.cars[0]?.x ?? prevX;
        const nextZ = svc.cars[0]?.z ?? prevZ;
        const disp = Math.hypot(nextX - prevX, nextZ - prevZ);
        if (disp > svc.maxObservedStepDist) svc.maxObservedStepDist = round3(disp);

        if (svc.arcDist >= targetArc - 1e-6) {
          if (svc.committedToPoints && svc.assignedBerthId) {
            const berth = this._berths.get(svc.assignedBerthId);
            if (berth) this._beginRailUnloading(svc, berth);
            continue;
          }
          const decision = this._resolveSwitchDecision(
            svc,
            `Rail service "${svc.spec.name}" missed last possible arrival cutoff.`
          );
          if (decision === 'hold') {
            svc.status = 'waiting_apron';
            svc.speed = 0;
          }
        }
        continue;
      }

      if (svc.status === 'waiting_apron') {
        const decision = this._resolveSwitchDecision(
          svc,
          `Rail service "${svc.spec.name}" lost on waiting apron after cutoff expired.`
        );
        if (decision === 'handled') continue;
        svc.rearCarWaitRemainingMs = Math.max(0, svc.rearCarWaitRemainingMs - stepMs);
        if (svc.rearCarWaitRemainingMs <= 0) {
          this._markRailServiceLost(
            svc,
            `Rail service "${svc.spec.name}" lost on waiting apron after rear-car margin expired.`
          );
        }
        continue;
      }

      if (svc.status === 'docked_unloading') {
        const berth = svc.assignedBerthId ? this._berths.get(svc.assignedBerthId) : null;
        const grp = svc.spec.passengerGroupId ? this._passengerGroups.get(svc.spec.passengerGroupId) : null;
        if (berth?.hot) {
          // A platform under fire stays a platform, while passengers stand clear until guards contest/clear it.
          if (grp && grp.status !== 'standing_clear_hot_platform') {
            grp.status = 'standing_clear_hot_platform';
            grp.hotHoldCount += 1;
            this._emit('passenger.standing_clear', `Passengers at "${berth.spec.name}" stand clear of fire.`, {
              groupId: grp.spec.id,
              berthId: berth.spec.id,
            });
          }
          continue;
        }
        if (grp && grp.status === 'standing_clear_hot_platform') {
          grp.status = 'disembarking';
        }

        svc.unloadRemainingMs = Math.max(0, svc.unloadRemainingMs - stepMs);
        const progress = svc.unloadTotalMs > 0 ? 1 - svc.unloadRemainingMs / svc.unloadTotalMs : 1;
        const targetUnloaded = Math.min(svc.initialPassengers, Math.floor(svc.initialPassengers * progress));
        svc.unloadedPassengers = targetUnloaded;
        svc.remainingPassengers = svc.initialPassengers - targetUnloaded;
        // Luggage trolleys clear at the very end so the berth stays occupied until the last trolley goes up!
        const targetLuggage =
          svc.unloadRemainingMs === 0
            ? 0
            : Math.max(1, Math.ceil(svc.spec.luggageCount * (svc.unloadRemainingMs / Math.max(1, svc.unloadTotalMs))));
        svc.remainingLuggage = svc.spec.luggageCount > 0 ? targetLuggage : 0;

        if (berth) {
          berth.remainingPassengers = svc.remainingPassengers;
          berth.remainingLuggage = svc.remainingLuggage;
        }
        this._recomputeRailCars(svc);

        if (svc.unloadRemainingMs === 0 && svc.remainingPassengers === 0 && svc.remainingLuggage === 0) {
          svc.status = 'cleared';
          if (grp) {
            grp.arrivedCount = grp.initialCount;
            grp.boardedCount = 0;
            grp.status = 'safe_arrived';
          }
          if (berth) {
            this._unlockBerth(berth.spec.id, svc.spec.id, svc.initialPassengers);
          }
          this._emit(
            'rail.cleared',
            `Rail service "${svc.spec.name}" unloaded all ${svc.initialPassengers} passengers and cleared berth.`,
            {
              serviceId: svc.spec.id,
              berthId: svc.assignedBerthId,
              unloadedPassengers: svc.unloadedPassengers,
            }
          );
        }
      }
    }
  }

  private _recomputeRailCars(svc: MutableRailService): void {
    const poly = this._routePolylines.get(svc.activeRouteId) ?? { points: [], totalLen: 0 };
    const carLen = svc.spec.carLengthWorld ?? Math.max(2.0, svc.spec.carSpacingWorld * 0.8);
    const carCount = Math.max(1, svc.spec.carCount);
    const basePerCar = Math.floor(svc.remainingPassengers / carCount);
    const extra = svc.remainingPassengers % carCount;

    const cars: RailCarState[] = [];
    const areaList: SurveyGridCoord[] = [];
    for (let i = 0; i < carCount; i++) {
      const carArc = svc.arcDist - i * svc.spec.carSpacingWorld;
      const { pose, areaSpan } = this._sampleStraddlingPose(poly, carArc, carLen);
      areaList.push(...areaSpan);
      cars.push({
        ...pose,
        index: i,
        passengerCount: basePerCar + (i < extra ? 1 : 0),
      });
    }

    svc.cars = cars;
    svc.occupiedAreas = collectUniqueAreas(areaList);
    svc.isStraddlingAreas = svc.occupiedAreas.length >= 2;
  }

  // -------------------------------------------------------------------------
  // Articulated Convoys, Tractor Pulls, Turn Constraints & Loading Queues
  // -------------------------------------------------------------------------

  private _countWorkingTractors(convoy: MutableConvoy): number {
    return convoy.tractors.filter((t) => t.status !== 'disabled').length;
  }

  private _refreshConvoyTractorMetrics(convoy: MutableConvoy): void {
    if (convoy.tractors.length === 0) return;
    const working = this._countWorkingTractors(convoy);
    const pull = computeTractorPullProfile(
      working,
      convoy.tractors.length,
      convoy.spec.baseSpeedUnitsPerSec,
      convoy.spec.minLastTractorSpeedFraction
    );
    convoy.effectiveSpeedUnitsPerSec = pull.effectiveSpeedUnitsPerSec;
    convoy.crossingWindowSec = pull.crossingWindowSec;
    convoy.bellCount = pull.bellCount;

    if (working === 0 && convoy.status !== 'arrived') {
      if (convoy.availableMechanics > 0) {
        if (convoy.status !== 'stalled' || convoy.stallReason !== 'all_tractors_disabled') {
          convoy.status = 'stalled';
          convoy.stallReason = 'all_tractors_disabled';
          convoy.stallCount += 1;
          this._emit('convoy.stalled', `All tractors disabled on "${convoy.spec.name}"; awaiting mechanic.`, {
            convoyId: convoy.spec.id,
            reason: 'all_tractors_disabled',
          });
        }
      } else {
        convoy.status = 'failed_no_tractors';
        convoy.stallReason = 'all_tractors_disabled';
        this._emit(
          'convoy.failed_no_tractors',
          `All tractors lost on "${convoy.spec.name}" with no mechanic available.`,
          {
            convoyId: convoy.spec.id,
          }
        );
      }
    }
  }

  private _findBlockingClosureForRoute(routeId: string): MutableClosure | null {
    for (const closure of this._closures.values()) {
      if (closure.status !== 'warning' && closure.status !== 'closed') continue;
      if (closure.spec.affectedRouteIds.includes(routeId)) {
        return closure;
      }
    }
    return null;
  }

  private _isTileBlockedByWorldDynamics(tx: number, tz: number, movementClass: CampaignMovementClass): boolean {
    if (!this._worldDynamics) return false;
    return !this._worldDynamics.isTilePassableForClass(tx, tz, movementClass);
  }

  private _advanceConvoys(stepMs: number, stepSec: number): void {
    for (const convoy of this._convoys.values()) {
      if (convoy.status === 'arrived' || convoy.status === 'failed_no_tractors') continue;

      if (convoy.status === 'queued_for_loading') {
        const berthId = convoy.spec.targetBerthId;
        const berth = berthId ? this._berths.get(berthId) : null;
        if (!berth) {
          convoy.status = 'moving';
          continue;
        }
        if (berth.status === 'open' && berth.occupantId === null && berth.queueIds[0] === convoy.spec.id) {
          berth.queueIds.shift();
          berth.status = 'occupied';
          berth.occupantId = convoy.spec.id;
          berth.lockVersion += 1;
          convoy.status = 'loading_at_berth';
          convoy.loadingRemainingMs = msFromSec(convoy.spec.loadingDurationSec ?? 2);
        }
        continue;
      }

      if (convoy.status === 'loading_at_berth') {
        const berthId = convoy.spec.targetBerthId;
        const berth = berthId ? this._berths.get(berthId) : null;
        if (berth?.hot) continue;
        convoy.loadingRemainingMs = Math.max(0, convoy.loadingRemainingMs - stepMs);
        if (convoy.loadingRemainingMs === 0) {
          const pax = convoy.segments.reduce((acc, s) => acc + s.passengerCount, 0);
          if (berth) this._unlockBerth(berth.spec.id, convoy.spec.id, pax);
          if (convoy.spec.berthRole === 'destination_dock') {
            convoy.status = 'arrived';
            this._emit(
              'convoy.arrived',
              `Convoy "${convoy.spec.name}" completed docking at "${berth?.spec.name ?? 'destination'}".`,
              {
                convoyId: convoy.spec.id,
                workingTractors: this._countWorkingTractors(convoy),
                bellCount: convoy.bellCount,
                crossingWindowSec: convoy.crossingWindowSec,
              }
            );
          } else {
            convoy.status = 'moving';
            this._emit('convoy.resumed', `Convoy "${convoy.spec.name}" departed loading berth.`, {
              convoyId: convoy.spec.id,
              berthId,
            });
          }
        }
        continue;
      }

      if (convoy.status === 'stalled') {
        if (convoy.stallReason === 'emergency_brake') {
          convoy.stallRemainingMs = Math.max(0, convoy.stallRemainingMs - stepMs);
          if (convoy.stallRemainingMs === 0) {
            convoy.status = 'moving';
            convoy.stallReason = null;
            this._emit('convoy.resumed', `Emergency brake released on "${convoy.spec.name}".`, {
              convoyId: convoy.spec.id,
            });
          }
          continue;
        }
        if (convoy.stallReason === 'obstruction_on_lane') {
          const obs = this._obstructions.get(convoy.activeRouteId);
          if (!obs || !obs.active || obs.arcDist < convoy.arcDist) {
            convoy.status = 'moving';
            convoy.stallReason = null;
            this._emit('convoy.resumed', `Lane cleared; convoy "${convoy.spec.name}" resumed.`, {
              convoyId: convoy.spec.id,
            });
          }
          continue;
        }
        if (convoy.stallReason === 'temporary_closure_ahead') {
          const blocking = this._findBlockingClosureForRoute(convoy.activeRouteId);
          if (!blocking) {
            convoy.status = 'moving';
            convoy.stallReason = null;
            this._emit('convoy.resumed', `Closure reopened; convoy "${convoy.spec.name}" resumed.`, {
              convoyId: convoy.spec.id,
            });
          } else if (blocking.spec.fallbackRouteId && this._routePolylines.has(blocking.spec.fallbackRouteId)) {
            this.divertConvoyToRoute(convoy.spec.id, blocking.spec.fallbackRouteId);
          }
          continue;
        }
        continue;
      }

      // Moving or diverting_safe_exit
      if (convoy.tractors.length > 0 && this._countWorkingTractors(convoy) <= 0) {
        this._refreshConvoyTractorMetrics(convoy);
        continue;
      }

      const route = this._routeSpecs.get(convoy.activeRouteId);
      const poly = this._routePolylines.get(convoy.activeRouteId);
      if (!route || !poly) continue;

      // 1. Check temporary closure on active route -> divert seamlessly at turnout or halt safely off closed tiles.
      const blockingClosure = this._findBlockingClosureForRoute(convoy.activeRouteId);
      if (blockingClosure) {
        const fallbackRouteId = blockingClosure.spec.fallbackRouteId ?? route.safeExitRouteId;
        const fallbackPoly = fallbackRouteId ? this._routePolylines.get(fallbackRouteId) : undefined;
        const lead = convoy.segments[0];
        let canContinueToTurnout = false;
        if (fallbackRouteId && fallbackPoly && fallbackRouteId !== convoy.activeRouteId && lead) {
          const proj = projectOntoPolyline(fallbackPoly, lead.x, lead.z);
          const junctionTolerance = Math.max(1.0, convoy.effectiveSpeedUnitsPerSec * stepSec + 0.4);
          if (proj.distWorld <= junctionTolerance) {
            this.divertConvoyToRoute(convoy.spec.id, fallbackRouteId);
            continue;
          }
          const closedTileKeys = new Set(blockingClosure.spec.tiles.map((t) => `${t.tx},${t.tz}`));
          const probeArc = Math.min(poly.totalLen, convoy.arcDist + convoy.effectiveSpeedUnitsPerSec * stepSec);
          const probePos = sampleOpenPolyline(poly, probeArc);
          const probeTile = worldToTileCoords(probePos.x, probePos.z);
          const safeExitArc = route.safeExitArcDist ?? poly.totalLen;
          canContinueToTurnout = convoy.arcDist < safeExitArc && !closedTileKeys.has(`${probeTile.tx},${probeTile.tz}`);
        }
        if (!canContinueToTurnout) {
          this._stallConvoy(
            convoy,
            'temporary_closure_ahead',
            `Convoy "${convoy.spec.name}" held safely off closing "${blockingClosure.spec.name}".`,
            { closureId: blockingClosure.spec.id }
          );
          continue;
        }
      }

      // 2. Check lane obstruction ahead.
      const obs = this._obstructions.get(convoy.activeRouteId);
      if (obs && obs.active && obs.arcDist >= convoy.arcDist && obs.arcDist - convoy.arcDist <= STOP_BUFFER_WORLD) {
        this._stallConvoy(
          convoy,
          'obstruction_on_lane',
          `Convoy "${convoy.spec.name}" stalled ahead of "${obs.label}".`,
          { routeId: convoy.activeRouteId, obstruction: obs.label }
        );
        continue;
      }

      // 3. Check upcoming waypoint width / turn-radius constraint (e.g. War-Rig parking on toll apron!).
      this._enforceUpcomingTurnConstraints(convoy, route, poly);

      // 4. Check next world tile against live worldDynamics passability (never step onto closed dynamic tiles!).
      const nextArc = Math.min(poly.totalLen, convoy.arcDist + convoy.effectiveSpeedUnitsPerSec * stepSec);
      const lookaheadSample = sampleOpenPolyline(poly, nextArc);
      const lookTile = worldToTileCoords(lookaheadSample.x, lookaheadSample.z);
      const mClass: CampaignMovementClass = convoy.spec.movementClass ?? 'wheeled';
      if (this._isTileBlockedByWorldDynamics(lookTile.tx, lookTile.tz, mClass)) {
        if (route.safeExitRouteId && this._routePolylines.has(route.safeExitRouteId)) {
          this.divertConvoyToRoute(convoy.spec.id, route.safeExitRouteId);
          continue;
        }
        this._stallConvoy(
          convoy,
          'temporary_closure_ahead',
          `Convoy "${convoy.spec.name}" halted safely off dynamic closed tile.`,
          { tx: lookTile.tx, tz: lookTile.tz }
        );
        continue;
      }

      const prevLeadX = convoy.segments[0]?.x ?? lookaheadSample.x;
      const prevLeadZ = convoy.segments[0]?.z ?? lookaheadSample.z;
      convoy.arcDist = nextArc;
      this._recomputeConvoySegments(convoy, false);

      const curLead = convoy.segments[0];
      if (curLead) {
        const disp = Math.hypot(curLead.x - prevLeadX, curLead.z - prevLeadZ);
        if (disp > convoy.maxObservedStepDist) convoy.maxObservedStepDist = round3(disp);
      }

      if (convoy.arcDist >= poly.totalLen - 1e-6) {
        if (convoy.spec.targetBerthId && convoy.spec.berthRole === 'destination_dock') {
          convoy.status = 'queued_for_loading';
          this._enqueueBerth(convoy.spec.targetBerthId, convoy.spec.id);
        } else {
          convoy.status = 'arrived';
          this._emit('convoy.arrived', `Convoy "${convoy.spec.name}" reached destination.`, {
            convoyId: convoy.spec.id,
            workingTractors: this._countWorkingTractors(convoy),
            bellCount: convoy.bellCount,
            crossingWindowSec: convoy.crossingWindowSec,
          });
        }
      }
    }
  }

  private _enforceUpcomingTurnConstraints(convoy: MutableConvoy, route: SharedRouteSpec, poly: CompiledPolyline): void {
    for (let wi = 0; wi < route.waypoints.length; wi++) {
      const wp = route.waypoints[wi];
      const wpArc = poly.points[wi]?.cumDist ?? 0;
      if (wpArc < convoy.arcDist || wpArc - convoy.arcDist > STOP_BUFFER_WORLD) continue;

      if (wp.maxVehicleWidthTiles !== undefined) {
        for (const seg of convoy.segments) {
          if (seg.role !== 'escort_vehicle' || seg.detachedOnApronCoord !== null) continue;
          if (seg.widthTiles > wp.maxVehicleWidthTiles) {
            const apronCoord = wp.coord ?? route.waypoints[Math.max(0, wi - 1)]?.coord ?? seg.areaCoord;
            convoy.parkedWideEscorts[seg.id] = apronCoord;
            this._emit(
              'convoy.escort_parked_apron',
              `Wide escort "${seg.id}" parked on apron ${apronCoord} before narrow turn (max width ${wp.maxVehicleWidthTiles}).`,
              {
                convoyId: convoy.spec.id,
                escortId: seg.id,
                apronCoord,
                escortWidthTiles: seg.widthTiles,
                maxWidthTiles: wp.maxVehicleWidthTiles,
              }
            );
          }
        }
      }
    }
  }

  private _recomputeConvoySegments(convoy: MutableConvoy, initial: boolean): void {
    const poly = this._routePolylines.get(convoy.activeRouteId) ?? { points: [], totalLen: 0 };
    const existingById = new Map<string, ConvoySegmentState>();
    for (const seg of convoy.segments) existingById.set(seg.id, seg);

    const nextSegments: ConvoySegmentState[] = [];
    const occupiedList: SurveyGridCoord[] = [];
    let attachedOrderIndex = 0;

    for (let i = 0; i < convoy.spec.segments.length; i++) {
      const spec: ConvoySegmentSpec = convoy.spec.segments[i];
      const prev = existingById.get(spec.id);
      const parkedCoord = convoy.parkedWideEscorts[spec.id] ?? null;

      if (parkedCoord !== null && prev) {
        nextSegments.push({ ...prev, detachedOnApronCoord: parkedCoord });
        continue;
      }

      const segArc = convoy.arcDist - attachedOrderIndex * convoy.spec.couplingSpacingWorld;
      attachedOrderIndex += 1;

      const { pose, areaSpan } = this._sampleStraddlingPose(poly, segArc, spec.lengthWorld);
      occupiedList.push(...areaSpan);

      const segState: ConvoySegmentState = {
        ...pose,
        id: spec.id,
        index: i,
        role: spec.role,
        lengthWorld: spec.lengthWorld,
        widthTiles: spec.widthTiles,
        passengerCount: prev ? prev.passengerCount : (spec.passengerCount ?? 0),
        cargoIds: [...(spec.cargoIds ?? [])],
        carriesBell: Boolean(spec.carriesBell),
        requiresFullRoad: Boolean(spec.requiresFullRoad),
        hp: prev ? prev.hp : (spec.maxHp ?? 300),
        maxHp: spec.maxHp ?? 300,
        detachedOnApronCoord: parkedCoord,
      };
      nextSegments.push(segState);
    }

    // Track arc-distance coupling consistency between consecutive attached segments.
    if (!initial) {
      const attached = nextSegments.filter((s) => s.detachedOnApronCoord === null);
      for (let i = 1; i < attached.length; i++) {
        const expectedGap = convoy.spec.couplingSpacingWorld;
        const actualArcGap = Math.abs(attached[i - 1].arcDist - attached[i].arcDist);
        const drift = Math.abs(actualArcGap - expectedGap);
        if (drift > convoy.maxObservedCouplingDrift) {
          convoy.maxObservedCouplingDrift = round3(drift);
        }
      }
    }

    convoy.segments = nextSegments;
    convoy.occupiedAreas = collectUniqueAreas(occupiedList);
    convoy.isStraddlingAreas = convoy.occupiedAreas.length >= 2;
  }

  // -------------------------------------------------------------------------
  // Pedestrian & Passenger Groups in Shared Crossing Space
  // -------------------------------------------------------------------------

  private _isWalkwayClosed(walkwayId: string): TemporaryClosureState | null {
    for (const closure of this._closures.values()) {
      if (closure.status !== 'warning' && closure.status !== 'closed') continue;
      if (closure.spec.affectedWalkwayIds?.includes(walkwayId)) {
        return this._cloneClosureState(closure);
      }
    }
    return null;
  }

  private _isCrossingBusyByTraffic(crossing: SharedCrossingZoneSpec): boolean {
    const r = crossing.radiusWorld;
    for (const svc of this._railServices.values()) {
      if (svc.status !== 'approaching' && svc.status !== 'diverted_relief_loop') continue;
      for (const car of svc.cars) {
        if (Math.hypot(car.x - crossing.x, car.z - crossing.z) <= r) return true;
      }
    }
    for (const convoy of this._convoys.values()) {
      if (convoy.status !== 'moving' && convoy.status !== 'diverting_safe_exit') continue;
      for (const seg of convoy.segments) {
        if (seg.detachedOnApronCoord !== null) continue;
        if (Math.hypot(seg.x - crossing.x, seg.z - crossing.z) <= r) return true;
      }
    }
    return false;
  }

  private _advancePassengerGroups(stepSec: number): void {
    for (const grp of this._passengerGroups.values()) {
      if (
        grp.status === 'safe_arrived' ||
        grp.status === 'stranded' ||
        grp.status === 'on_service' ||
        grp.status === 'waiting_to_board' ||
        grp.status === 'boarding' ||
        grp.status === 'disembarking'
      ) {
        continue;
      }

      if (grp.assignedBerthId) {
        const berth = this._berths.get(grp.assignedBerthId);
        if (berth?.hot) {
          if (grp.status !== 'standing_clear_hot_platform') {
            grp.status = 'standing_clear_hot_platform';
            grp.hotHoldCount += 1;
          }
          continue;
        }
        if (grp.status === 'standing_clear_hot_platform') {
          grp.status = 'walking';
        }
      }

      if (grp.needsEscort && !grp.escortPresent) {
        grp.status = 'resting_need_escort';
        continue;
      }

      if (!grp.activeWalkwayId) continue;
      const walkway = this._walkwaySpecs.get(grp.activeWalkwayId);
      const poly = this._walkwayPolylines.get(grp.activeWalkwayId);
      if (!walkway || !poly) continue;

      // Check temporary closure on walkway -> reroute via fallback 2-droid walkway!
      const closure = this._isWalkwayClosed(grp.activeWalkwayId);
      const fallbackId = closure?.fallbackWalkwayId ?? walkway.fallbackWalkwayId;
      if (closure && fallbackId && fallbackId !== grp.activeWalkwayId && this._walkwayPolylines.has(fallbackId)) {
        const fbPoly = this._walkwayPolylines.get(fallbackId)!;
        const proj = projectOntoPolyline(fbPoly, grp.x, grp.z);
        grp.activeWalkwayId = fallbackId;
        grp.arcDist = proj.arcDist;
        grp.status = 'rerouting_fallback';
        grp.rerouteCount += 1;
        this._emit('passenger.rerouted', `Passenger group "${grp.spec.label}" rerouted onto walkway "${fallbackId}".`, {
          groupId: grp.spec.id,
          closureId: closure.id,
          fallbackWalkwayId: fallbackId,
        });
        continue;
      }

      const speed = grp.spec.speedUnitsPerSec ?? 3.5;
      const nextArc = Math.min(poly.totalLen, grp.arcDist + speed * stepSec);
      const nextPos = sampleOpenPolyline(poly, nextArc);

      // Check shared crossings: stand clear if a train or articulated convoy is crossing!
      let crossingBlocked = false;
      for (const crossing of this._crossings) {
        if (!crossing.walkwayIds.includes(grp.activeWalkwayId)) continue;
        const dNext = Math.hypot(nextPos.x - crossing.x, nextPos.z - crossing.z);
        if (dNext <= crossing.radiusWorld && this._isCrossingBusyByTraffic(crossing)) {
          crossingBlocked = true;
          break;
        }
      }
      if (crossingBlocked) {
        if (grp.status !== 'waiting_for_crossing') {
          grp.status = 'waiting_for_crossing';
          grp.crossingYieldCount += 1;
          this._emit('passenger.crossing_yield', `Passenger group "${grp.spec.label}" yielded at active crossing.`, {
            groupId: grp.spec.id,
          });
        }
        continue;
      }

      // Check live worldDynamics infantry passability if attached.
      const nextTile = worldToTileCoords(nextPos.x, nextPos.z);
      if (this._isTileBlockedByWorldDynamics(nextTile.tx, nextTile.tz, 'infantry')) {
        if (walkway.fallbackWalkwayId && this._walkwayPolylines.has(walkway.fallbackWalkwayId)) {
          const fbPoly = this._walkwayPolylines.get(walkway.fallbackWalkwayId)!;
          const proj = projectOntoPolyline(fbPoly, grp.x, grp.z);
          grp.activeWalkwayId = walkway.fallbackWalkwayId;
          grp.arcDist = proj.arcDist;
          grp.status = 'rerouting_fallback';
          grp.rerouteCount += 1;
          this._emit(
            'passenger.rerouted',
            `Passenger group "${grp.spec.label}" avoided closed dynamic tile via "${walkway.fallbackWalkwayId}".`,
            {
              groupId: grp.spec.id,
              fallbackWalkwayId: walkway.fallbackWalkwayId,
            }
          );
        }
        continue;
      }

      if (grp.status === 'waiting_for_crossing') {
        grp.status = 'walking';
      }

      const disp = Math.hypot(nextPos.x - grp.x, nextPos.z - grp.z);
      if (disp > grp.maxObservedStepDist) grp.maxObservedStepDist = round3(disp);

      grp.arcDist = round3(nextArc);
      grp.x = round3(nextPos.x);
      grp.z = round3(nextPos.z);
      grp.tx = nextTile.tx;
      grp.tz = nextTile.tz;
      grp.areaCoord = resolveCoordForTile(this._areas, nextTile.tx, nextTile.tz);

      if (grp.arcDist >= poly.totalLen - 1e-6) {
        grp.status = 'safe_arrived';
        grp.arrivedCount = grp.initialCount;
        this._emit(
          'passenger.arrived',
          `Passenger group "${grp.spec.label}" (${grp.initialCount}) reached safe ground.`,
          {
            groupId: grp.spec.id,
            areaCoord: grp.areaCoord,
            count: grp.initialCount,
          }
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // Immutable State Clones
  // -------------------------------------------------------------------------

  private _cloneBerthState(b: MutableBerth): LoadingBerthState {
    return {
      id: b.spec.id,
      name: b.spec.name,
      coord: b.spec.coord,
      x: b.spec.x,
      z: b.spec.z,
      status: b.status,
      occupantId: b.occupantId,
      queueIds: [...b.queueIds],
      remainingPassengers: b.remainingPassengers,
      remainingLuggage: b.remainingLuggage,
      hot: b.hot,
      wedged: b.wedged,
      convertedForUnlisted: b.convertedForUnlisted,
      auditorPresent: b.auditorPresent,
      lockVersion: b.lockVersion,
      servicedCount: b.servicedCount,
      totalPassengersServed: b.totalPassengersServed,
    };
  }

  private _cloneRailState(r: MutableRailService): RailServiceState {
    return {
      id: r.spec.id,
      name: r.spec.name,
      status: r.status,
      arrivalClassification: r.arrivalClassification,
      scheduledArrivalMs: r.scheduledArrivalMs,
      actualDispatchMs: r.actualDispatchMs,
      dockedAtMs: r.dockedAtMs,
      lastPossibleArrivalMs: r.lastPossibleArrivalMs,
      rearCarWaitRemainingMs: r.rearCarWaitRemainingMs,
      activeRouteId: r.activeRouteId,
      assignedBerthId: r.assignedBerthId,
      committedToPoints: r.committedToPoints,
      diversionUsed: r.diversionUsed,
      diversionRejectCount: r.diversionRejectCount,
      reliefLoopRemainingMs: r.reliefLoopRemainingMs,
      arcDist: round3(r.arcDist),
      speed: round3(r.speed),
      unloadTotalMs: r.unloadTotalMs,
      unloadRemainingMs: r.unloadRemainingMs,
      initialPassengers: r.initialPassengers,
      remainingPassengers: r.remainingPassengers,
      unloadedPassengers: r.unloadedPassengers,
      remainingLuggage: r.remainingLuggage,
      isUnlisted: Boolean(r.spec.isUnlisted),
      requiresConvertedBerth: Boolean(r.spec.requiresConvertedBerth),
      cars: r.cars.map((car) => ({ ...car })),
      occupiedAreas: [...r.occupiedAreas],
      isStraddlingAreas: r.isStraddlingAreas,
      maxObservedStepDist: r.maxObservedStepDist,
    };
  }

  private _cloneConvoyState(c: MutableConvoy): ArticulatedConvoyState {
    return {
      id: c.spec.id,
      name: c.spec.name,
      status: c.status,
      stallReason: c.stallReason,
      stallRemainingMs: c.stallRemainingMs,
      stallCount: c.stallCount,
      safeExitCount: c.safeExitCount,
      activeRouteId: c.activeRouteId,
      arcDist: round3(c.arcDist),
      baseSpeedUnitsPerSec: c.spec.baseSpeedUnitsPerSec,
      effectiveSpeedUnitsPerSec: c.effectiveSpeedUnitsPerSec,
      couplingSpacingWorld: c.spec.couplingSpacingWorld,
      minTurnRadiusWorld: c.spec.minTurnRadiusWorld,
      widthTiles: c.spec.widthTiles,
      requiredApronTiles: c.spec.requiredApronTiles ?? DEFAULT_CONVOY_APRON_TILES,
      movementClass: c.spec.movementClass ?? 'wheeled',
      targetBerthId: c.spec.targetBerthId ?? null,
      loadingRemainingMs: c.loadingRemainingMs,
      tractors: c.tractors.map((t): TractorSocketState => ({ ...t })),
      totalTractorCount: c.tractors.length,
      workingTractorCount: this._countWorkingTractors(c),
      availableMechanics: c.availableMechanics,
      crossingWindowSec: c.crossingWindowSec,
      bellCount: c.bellCount,
      segments: c.segments.map((s) => ({ ...s, cargoIds: [...s.cargoIds] })),
      occupiedAreas: [...c.occupiedAreas],
      isStraddlingAreas: c.isStraddlingAreas,
      parkedWideEscorts: { ...c.parkedWideEscorts },
      maxObservedStepDist: c.maxObservedStepDist,
      maxObservedCouplingDrift: c.maxObservedCouplingDrift,
    };
  }

  private _clonePassengerState(p: MutablePassengerGroup): PassengerGroupState {
    return {
      id: p.spec.id,
      label: p.spec.label,
      kind: p.spec.kind,
      initialCount: p.initialCount,
      count: p.count,
      boardedCount: p.boardedCount,
      arrivedCount: p.arrivedCount,
      lostCount: p.lostCount,
      status: p.status,
      activeWalkwayId: p.activeWalkwayId,
      assignedServiceId: p.assignedServiceId,
      assignedBerthId: p.assignedBerthId,
      x: p.x,
      z: p.z,
      tx: p.tx,
      tz: p.tz,
      areaCoord: p.areaCoord,
      arcDist: p.arcDist,
      escortPresent: p.escortPresent,
      needsEscort: p.needsEscort,
      hotHoldCount: p.hotHoldCount,
      crossingYieldCount: p.crossingYieldCount,
      rerouteCount: p.rerouteCount,
      maxObservedStepDist: p.maxObservedStepDist,
    };
  }

  private _cloneClosureState(cl: MutableClosure): TemporaryClosureState {
    return {
      id: cl.spec.id,
      name: cl.spec.name,
      coord: cl.spec.coord,
      status: cl.status,
      tiles: cl.spec.tiles.map((t) => ({ ...t })),
      affectedRouteIds: [...cl.spec.affectedRouteIds],
      affectedWalkwayIds: [...(cl.spec.affectedWalkwayIds ?? [])],
      linkedWorldFeatureId: cl.spec.linkedWorldFeatureId ?? null,
      safeHoldCoord: cl.spec.safeHoldCoord,
      fallbackRouteId: cl.spec.fallbackRouteId ?? null,
      fallbackWalkwayId: cl.spec.fallbackWalkwayId ?? null,
      warningRemainingMs: cl.warningRemainingMs,
      transitionCount: cl.transitionCount,
    };
  }
}
