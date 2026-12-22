/**
 * Deterministic Day 12 Original Singularity Core (the Bell) Five-Custody Relay System (#349).
 *
 * Models the single physical original Singularity Core (`vesper-original-bell`, count === 1)
 * across all five faction custodies and six relay legs (04:10 .. 05:02), temporary exchange
 * plates with fresh designated replacements, strict transport-bypass bans, globally exposed
 * carrier beacon, -35% carrier speed penalty, environmental drop recovery over water / closing
 * shutters / collapsing roads (#339), intercepted enemy exits, one-time joint control transfer
 * of the final K-9 Striker (preserving selection in Ironbloom), explicit docking order (never
 * auto-docking at the white line), deterministic save/reload + hash parity, and strict
 * suppression of modern skirmish socket bonuses / Relic Ascendance during campaign play.
 *
 * Pure deterministic module:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import type { CampaignMovementClass } from '../../map/campaign/types.js';
import { BIOME, CARDINAL_DIRS } from '../../map/constants.js';
import { BELL_DISALLOWED_UNIT_TYPES } from '../actors/types.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import type { CampaignEventBus } from '../events.js';
import { computeCanonicalHash } from '../runtime/scenarioEngine.js';
import { CAMPAIGN_SIM_DT, CAMPAIGN_SIM_STEP_MS } from '../runtime/types.js';
import {
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_WORLD_TILE_SIZE,
  type CampaignCommandId,
  type SurveyGridCoord,
} from '../types.js';
import type { CampaignWorldDynamicsEngine } from '../world/dynamics.js';
import { CAMPAIGN_TILE_WORLD_UNITS, type AnyCampaignDynamicFeatureSpec } from '../world/types.js';
import {
  CORE_RELAY_CARRIER_SPEED_MULT,
  CORE_RELAY_SCHEMA_VERSION,
  ORIGINAL_CORE_DISPLAY_NAME,
  ORIGINAL_CORE_ID,
  type CampaignSocketBonusesState,
  type CanonicalRelayLegSpec,
  type CoreBeaconVisibility,
  type CoreCarrierEligibilityResult,
  type CoreDockingLineSpec,
  type CoreDockingState,
  type CoreDropResult,
  type CoreEnemyExitSpec,
  type CoreEnvironmentalHazardKind,
  type CoreEnvironmentalRecoveryRecord,
  type CoreEnvironmentalRecoveryResult,
  type CoreExplicitDockOrderRequest,
  type CoreExplicitDockOrderResult,
  type CoreJointControlRequest,
  type CoreJointControlResult,
  type CoreJointControlState,
  type CorePickupResult,
  type CoreRelayActionResult,
  type CoreRelayConfig,
  type CoreRelayCustodyId,
  type CoreRelayErrorCode,
  type CoreRelayEvent,
  type CoreRelayEventKind,
  type CoreRelayExchangePlateSpec,
  type CoreRelayHandoffRecord,
  type CoreRelayHandoffRequest,
  type CoreRelayHandoffResult,
  type CoreRelayInvariantReport,
  type CoreRelayInvariantViolation,
  type CoreRelayLegOrder,
  type CoreRelayMissionOutcome,
  type CoreRelaySnapshot,
  type CoreRelayTerrainProbe,
  type CoreRelayUnit,
  type CoreRelayUnitFactionId,
  type CoreRelayUnitInput,
  type CoreSafeLocation,
  type CoreTileCoord,
  type CoreTileHazardInfo,
  type CoreTransportBypassCategory,
  type CoreWorldPoint,
  type OriginalCoreState,
} from './types.js';

const DEFAULT_TILE_SIZE = CAMPAIGN_TILE_WORLD_UNITS;
const DEFAULT_PICKUP_RANGE = 6;
const DEFAULT_HANDOFF_RANGE = 6;
const DEFAULT_EMP_INCAPACITATE_SEC = 1.5;
const MAX_SAME_BANK_BFS_NODES = 4096;
const MAX_RECOVERY_SEARCH_RADIUS_TILES = 28;
const TILE_KEY_STRIDE = 1024;

interface MutableRelayUnit {
  id: number;
  callsign: string;
  type: string;
  displayName: string;
  team: number;
  factionId: CoreRelayUnitFactionId;
  movementClass: CampaignMovementClass;
  x: number;
  z: number;
  coord: SurveyGridCoord | null;
  hp: number;
  maxHp: number;
  baseSpeed: number;
  effectiveSpeed: number;
  flying: boolean;
  isTransport: boolean;
  carryingUnitIds: number[];
  inTransportId: number | null;
  garrisonedIn: number | null;
  isHarvester: boolean;
  isSalvager: boolean;
  isMcv: boolean;
  empTimer: number;
  incapacitated: boolean;
  stealthed: boolean;
  cloaked: boolean;
  concealed: boolean;
  stealthBlocked: boolean;
  canBoardTransport: boolean;
  beaconExposed: boolean;
  carryingCoreId: typeof ORIGINAL_CORE_ID | null;
  jointControlActive: boolean;
  lastStandablePos: CoreSafeLocation | null;
  lastPermanentGroundPos: CoreSafeLocation | null;
}

interface MutableCoreState {
  state: OriginalCoreState['state'];
  activeLegOrder: CoreRelayLegOrder;
  custodyCommandId: CoreRelayCustodyId;
  carrierUnitId: number | null;
  carrierTeam: number | null;
  carryingAsSubstitute: boolean;
  x: number;
  z: number;
  tx: number;
  tz: number;
  coord: SurveyGridCoord;
  beaconExposed: boolean;
  beaconVisibleToAllTeams: boolean;
  dropCount: number;
  recoveryCount: number;
  interceptionCount: number;
  lastDropLocation: CoreSafeLocation | null;
  lastRecoveryReason: string | null;
  activeEnemyExitId: string | null;
}

interface MutableJointControl {
  granted: boolean;
  transferCount: number;
  gateCallPending: boolean;
  strikerUnitId: number | null;
  acceptedByCommandId: CampaignCommandId | null;
  grantedAtTick: number | null;
  selectedUnitIds: number[];
  selectionPreserved: boolean;
}

interface MutableDockingState {
  atWhiteLine: boolean;
  awaitingExplicitOrder: boolean;
  docked: boolean;
  dockedAtTick: number | null;
  dockingUnitId: number | null;
  irreversible: boolean;
  nonDockingInteractionCount: number;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function packTileKey(tx: number, tz: number): number {
  return (tz + 512) * TILE_KEY_STRIDE + (tx + 512);
}

function distSq(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function resolveTileSize(probe: CoreRelayTerrainProbe | null | undefined): number {
  const ts = probe?.tileSize;
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : DEFAULT_TILE_SIZE;
}

function worldToTile(x: number, z: number, probe: CoreRelayTerrainProbe | null | undefined): CoreTileCoord {
  if (probe?.worldToTile) {
    const t = probe.worldToTile(x, z);
    return { tx: Math.floor(t.tx), tz: Math.floor(t.tz) };
  }
  const ts = resolveTileSize(probe);
  return { tx: Math.floor(x / ts), tz: Math.floor(z / ts) };
}

function tileToWorld(tx: number, tz: number, probe: CoreRelayTerrainProbe | null | undefined): CoreWorldPoint {
  if (probe?.tileToWorld) return probe.tileToWorld(tx, tz);
  const ts = resolveTileSize(probe);
  return { x: (tx + 0.5) * ts, z: (tz + 0.5) * ts };
}

function isTileInProbeBounds(tx: number, tz: number, probe: CoreRelayTerrainProbe): boolean {
  if (probe.isInsideBounds) return probe.isInsideBounds(tx, tz);
  const maxW = probe.mapWidthTiles ?? CAMPAIGN_WORLD_TILE_SIZE;
  const maxH = probe.mapHeightTiles ?? CAMPAIGN_WORLD_TILE_SIZE;
  return tx >= 0 && tz >= 0 && tx < maxW && tz < maxH;
}

function inferMovementClass(
  unit: Pick<CoreRelayUnitInput, 'type' | 'flying' | 'movementClass'>
): CampaignMovementClass {
  if (unit.movementClass) return unit.movementClass;
  if (unit.flying || unit.type === 'gunship' || unit.type === 'interceptor' || unit.type === 'dropship') return 'air';
  if (unit.type === 'skimmer') return 'hover';
  if (unit.type === 'scout' || unit.type === 'harvester' || unit.type === 'salvager' || unit.type === 'towrig') {
    return 'wheeled';
  }
  if (unit.type === 'tank' || unit.type === 'siege' || unit.type === 'railgun' || unit.type === 'mcv') {
    return 'tracked';
  }
  return 'infantry';
}

function inferDefaultDisplayName(unitType: string, callsign: string): string {
  const match = CAMPAIGN_ENDING.relayLegs.find((leg) => leg.carrierUnitType === unitType);
  return match ? match.carrierDisplayName : callsign;
}

/** Returns the canonical 6-leg Day 12 relay schedule (`04:10` .. `05:02`) from `CAMPAIGN_ENDING`. */
export function getCanonicalRelaySchedule(): readonly CanonicalRelayLegSpec[] {
  return CAMPAIGN_ENDING.relayLegs;
}

/** Looks up a single canonical Day 12 relay leg (`1..6`). */
export function getRelayLegSpec(order: CoreRelayLegOrder): CanonicalRelayLegSpec {
  const leg = CAMPAIGN_ENDING.relayLegs.find((entry) => entry.order === order);
  if (!leg) {
    throw new Error(`Missing canonical relay leg for order ${order}.`);
  }
  return leg;
}

/** Builds the five canonical Day 12 exchange plates / white-line gate handoffs. */
export function createDefaultRelayPlates(): readonly CoreRelayExchangePlateSpec[] {
  const legs = getCanonicalRelaySchedule();
  const configs: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly fromOrder: 1 | 2 | 3 | 4 | 5;
    readonly coord: SurveyGridCoord;
    readonly x: number;
    readonly z: number;
    readonly isJointControlGate?: boolean;
  }> = [
    {
      id: 'plate-glassbone-to-chitin',
      label: 'Filter plate (Glassbone -> Chitin)',
      fromOrder: 1,
      coord: 'E4',
      x: 40,
      z: 20,
    },
    {
      id: 'plate-chitin-to-rustborn',
      label: 'Upper plate (Chitin -> Rustborn)',
      fromOrder: 2,
      coord: 'E3',
      x: 80,
      z: 20,
    },
    {
      id: 'plate-rustborn-to-aurelia',
      label: 'Tide plate (Rustborn -> Aurelia)',
      fromOrder: 3,
      coord: 'A1',
      x: 120,
      z: 20,
    },
    {
      id: 'plate-aurelia-to-ironbloom',
      label: 'Striker plate (Aurelia -> Ironbloom)',
      fromOrder: 4,
      coord: 'A3',
      x: 160,
      z: 20,
    },
    {
      id: 'plate-ironbloom-to-joint',
      label: 'West gate white line (Ironbloom -> Joint command)',
      fromOrder: 5,
      coord: 'C3',
      x: 200,
      z: 20,
      isJointControlGate: true,
    },
  ];
  return configs.map((cfg) => {
    const fromLeg = legs.find((l) => l.order === cfg.fromOrder)!;
    const toOrder = (cfg.fromOrder + 1) as 2 | 3 | 4 | 5 | 6;
    const toLeg = legs.find((l) => l.order === toOrder)!;
    return {
      id: cfg.id,
      label: cfg.label,
      fromOrder: cfg.fromOrder,
      toOrder,
      fromCommandId: fromLeg.commandId as CampaignCommandId,
      toCommandId: toLeg.commandId,
      coord: cfg.coord,
      x: cfg.x,
      z: cfg.z,
      radius: DEFAULT_HANDOFF_RANGE,
      incomingUnitType: toLeg.carrierUnitType,
      incomingDisplayName: toLeg.carrierDisplayName,
      ...(cfg.isJointControlGate ? { isJointControlGate: true } : {}),
    };
  });
}

/** Builds the five marked enemy departure exits from the Day 12 mission sheets. */
export function createDefaultEnemyExits(): readonly CoreEnemyExitSpec[] {
  return [
    { id: 'exit-glassbone-red-shed', label: 'Red freight shed', legOrder: 1, coord: 'D1', x: 40, z: 60, radius: 5 },
    { id: 'exit-chitin-coal-lift', label: 'Coal lift', legOrder: 2, coord: 'C5', x: 80, z: 60, radius: 5 },
    {
      id: 'exit-rustborn-collector-camp',
      label: 'Collector camp gate',
      legOrder: 3,
      coord: 'E2',
      x: 120,
      z: 60,
      radius: 5,
    },
    { id: 'exit-aurelia-fleet-berth', label: 'Fleet berth', legOrder: 4, coord: 'E1', x: 160, z: 60, radius: 5 },
    { id: 'exit-ironbloom-credit-arch', label: 'Credit arch', legOrder: 5, coord: 'A4', x: 200, z: 60, radius: 5 },
  ];
}

/** Builds the default white line & Joint Yard socket geometry for Leg 6 (`05:02`). */
export function createDefaultDockingLine(): CoreDockingLineSpec {
  return {
    whiteLineCoord: 'C3',
    whiteLineX: 200,
    whiteLineZ: 20,
    arrivalRadius: 6,
    yardCoord: 'C2',
    yardX: 208,
    yardZ: 20,
    explicitOrderRadius: 12,
  };
}

/**
 * Campaign-only socket bonus report: proves Industrial Overdrive (1 Core), Apex Protocol (2 Cores),
 * Singularity Supercharge (3 Cores), and the 5-minute Relic Ascendance countdown remain strictly
 * disabled during campaign play (they belong strictly to epilogue / skirmish `relicSystem.ts`).
 */
export function getDisabledCampaignSocketBonuses(team: number): CampaignSocketBonusesState {
  return Object.freeze({
    mode: 'campaign',
    campaignSocketBonusesDisabled: true,
    team,
    coreCount: 0,
    tier: 0,
    industrialOverdrive: false,
    apexProtocol: false,
    singularitySupercharge: false,
    ascendanceEnabled: false,
    ascendanceCountdownActive: false,
    ascendanceDurationSec: 0,
    ascendanceTimeLeftSec: null,
    resonatorPortableCoreAllowed: false,
    yieldMult: 1,
    buildSpeedMult: 1,
    armorMult: 1,
    siegeSplashBonus: 0,
    shieldRechargeMult: 1,
    salvageYieldMult: 1,
    bonusScrapCrates: false,
    dropBunkerUnlocked: false,
    dropBunkerReady: false,
    beamChainCount: 0,
    vitrixRegenMult: 1,
    spawnSporelingsOnDeath: false,
    catalystCooldownMult: 1,
    defenseDamageMult: 1,
    defenseFireRateMult: 1,
    activeEffects: Object.freeze([] as const),
  });
}

function rejectEligibility(
  code: CoreRelayErrorCode,
  bypassCategory: CoreTransportBypassCategory | null,
  reason: string
): CoreCarrierEligibilityResult {
  return { eligible: false, code, bypassCategory, reason };
}

/**
 * Evaluates strict Day 12 carrier eligibility and transport-bypass prohibitions:
 * rejects aircraft, dropships, troop transports carrying units, embarked passengers,
 * garrisoned units, harvesters, salvage crawlers, and mobile Yards (`mcv`).
 */
export function evaluateCoreCarrierEligibility(
  unit:
    | Pick<
        CoreRelayUnit,
        | 'hp'
        | 'incapacitated'
        | 'empTimer'
        | 'type'
        | 'flying'
        | 'isTransport'
        | 'carryingUnitIds'
        | 'inTransportId'
        | 'garrisonedIn'
        | 'isHarvester'
        | 'isSalvager'
        | 'isMcv'
      >
    | null
    | undefined
): CoreCarrierEligibilityResult {
  if (!unit || unit.hp <= 0 || unit.incapacitated || unit.empTimer > DEFAULT_EMP_INCAPACITATE_SEC) {
    return rejectEligibility('UNIT_NOT_FOUND_OR_DEAD', null, 'Carrier unit must be alive and active.');
  }
  if (unit.type === 'dropship') {
    return rejectEligibility('TRANSPORT_BYPASS_FORBIDDEN', 'dropship', 'Dropships cannot carry or airlift the Bell.');
  }
  if (unit.flying || unit.type === 'gunship' || unit.type === 'interceptor') {
    return rejectEligibility('TRANSPORT_BYPASS_FORBIDDEN', 'aircraft', 'Aircraft cannot carry the Bell.');
  }
  if (unit.inTransportId != null) {
    return rejectEligibility(
      'TRANSPORT_BYPASS_FORBIDDEN',
      'embarked_in_transport',
      'Units embarked inside a transport cannot hold the Bell.'
    );
  }
  if (unit.isTransport || unit.carryingUnitIds.length > 0) {
    return rejectEligibility(
      'TRANSPORT_BYPASS_FORBIDDEN',
      'transport',
      'Troop transports cannot carry the Bell or transport its bearer.'
    );
  }
  if (unit.garrisonedIn != null) {
    return rejectEligibility('TRANSPORT_BYPASS_FORBIDDEN', 'garrisoned', 'Garrisoned units cannot carry the Bell.');
  }
  if (unit.isHarvester || unit.type === 'harvester') {
    return rejectEligibility('TRANSPORT_BYPASS_FORBIDDEN', 'harvester', 'Harvesters cannot carry the Bell.');
  }
  if (unit.isSalvager || unit.type === 'salvager') {
    return rejectEligibility('TRANSPORT_BYPASS_FORBIDDEN', 'salvager', 'Salvage crawlers cannot carry the Bell.');
  }
  if (unit.isMcv || unit.type === 'mcv' || (BELL_DISALLOWED_UNIT_TYPES as readonly string[]).includes(unit.type)) {
    return rejectEligibility('TRANSPORT_BYPASS_FORBIDDEN', 'mobile_yard', 'Mobile Yards cannot carry the Bell.');
  }
  return { eligible: true, code: null, bypassCategory: null, reason: null };
}

/**
 * Bridges a live `#339` `CampaignWorldDynamicsEngine` and its feature specs into a pure
 * `CoreRelayTerrainProbe` so drops over water, closing shutters/galleries, and collapsing
 * roads/bridges recover safely without trapping the Bell.
 */
export function createWorldDynamicsTerrainProbe(
  engine: CampaignWorldDynamicsEngine,
  features: readonly AnyCampaignDynamicFeatureSpec[]
): CoreRelayTerrainProbe {
  const tileToFeatures = new Map<number, AnyCampaignDynamicFeatureSpec[]>();
  const featureTileKeySets = new Map<string, ReadonlySet<number>>();
  const allDynamicTileKeys = new Set<number>();

  for (const spec of features) {
    const keySet = new Set<number>();
    for (const t of spec.tiles) {
      const key = packTileKey(t.tx, t.tz);
      keySet.add(key);
      allDynamicTileKeys.add(key);
      const list = tileToFeatures.get(key);
      if (list) list.push(spec);
      else tileToFeatures.set(key, [spec]);
    }
    featureTileKeySets.set(spec.id, keySet);
  }

  const playBounds = engine.map.campaign.playBounds;
  const isInsideBounds = (tx: number, tz: number): boolean =>
    tx >= playBounds.minTx && tx <= playBounds.maxTx && tz >= playBounds.minTz && tz <= playBounds.maxTz;

  const findFeatureHazard = (tx: number, tz: number): CoreTileHazardInfo | null => {
    const specs = tileToFeatures.get(packTileKey(tx, tz));
    if (!specs) return null;
    for (const spec of specs) {
      const liveState = engine.getFeatureState(spec.id)?.state ?? spec.initialState;
      const tileKeys = featureTileKeySets.get(spec.id);
      if (
        (spec.kind === 'closing_gallery' && (liveState === 'warning_shutter' || liveState === 'sealed')) ||
        (spec.kind === 'shed' && (liveState === 'warning_latch' || liveState === 'closed' || liveState === 'sealed'))
      ) {
        return {
          kind: 'closing_shutter',
          featureId: spec.id,
          featureState: liveState,
          approachTiles: spec.approachTiles,
          featureTileKeys: tileKeys,
        };
      }
      if (spec.kind === 'temporary_bridge' && (liveState === 'warning' || liveState === 'retracted_or_collapsed')) {
        return {
          kind: 'collapsing_road',
          featureId: spec.id,
          featureState: liveState,
          approachTiles: spec.approachTiles,
          featureTileKeys: tileKeys,
        };
      }
      if (spec.kind === 'flood_level' && (liveState === 'warning_rising' || liveState === 'flooded')) {
        return {
          kind: 'water',
          featureId: spec.id,
          featureState: liveState,
          approachTiles: spec.approachTiles,
          featureTileKeys: tileKeys,
        };
      }
    }
    return null;
  };

  const isWaterTile = (tx: number, tz: number): boolean => {
    if (!isInsideBounds(tx, tz)) return false;
    const idx = tz * CAMPAIGN_WORLD_TILE_SIZE + tx;
    if (engine.map.biomes[idx] === BIOME.WATER) return true;
    return findFeatureHazard(tx, tz)?.kind === 'water';
  };

  const isGroundStandable = (tx: number, tz: number): boolean => {
    if (!isInsideBounds(tx, tz)) return false;
    const idx = tz * CAMPAIGN_WORLD_TILE_SIZE + tx;
    if (engine.map.biomes[idx] === BIOME.WATER) return false;
    if (!engine.isTilePassableForClass(tx, tz, 'infantry')) return false;
    if (engine.getTileActiveHazards(tx, tz, 'infantry').length > 0) return false;
    return findFeatureHazard(tx, tz) === null;
  };

  const getTileHazard = (tx: number, tz: number): CoreTileHazardInfo | null => {
    if (!isInsideBounds(tx, tz)) {
      return { kind: 'unstandable', featureId: null, featureState: 'out_of_bounds', approachTiles: [] };
    }
    const featHazard = findFeatureHazard(tx, tz);
    if (featHazard) return featHazard;
    const idx = tz * CAMPAIGN_WORLD_TILE_SIZE + tx;
    if (engine.map.biomes[idx] === BIOME.WATER) {
      return { kind: 'water', featureId: null, featureState: 'water', approachTiles: [] };
    }
    if (!isGroundStandable(tx, tz)) {
      return { kind: 'unstandable', featureId: null, featureState: 'blocked', approachTiles: [] };
    }
    return null;
  };

  return {
    tileSize: CAMPAIGN_TILE_WORLD_UNITS,
    mapWidthTiles: CAMPAIGN_WORLD_TILE_SIZE,
    mapHeightTiles: CAMPAIGN_WORLD_TILE_SIZE,
    isInsideBounds,
    isGroundStandable,
    isWaterTile,
    isDynamicFeatureTile: (tx, tz) => allDynamicTileKeys.has(packTileKey(tx, tz)),
    getTileHazard,
  };
}

function isTileSafeDropTarget(
  tx: number,
  tz: number,
  probe: CoreRelayTerrainProbe,
  excludedTileKeys?: ReadonlySet<number>
): boolean {
  if (!isTileInProbeBounds(tx, tz, probe)) return false;
  if (excludedTileKeys?.has(packTileKey(tx, tz))) return false;
  if (!probe.isGroundStandable(tx, tz)) return false;
  if (probe.isWaterTile(tx, tz)) return false;
  return probe.getTileHazard(tx, tz) === null;
}

function collectSameBankTiles(
  anchor: CoreTileCoord | null,
  probe: CoreRelayTerrainProbe,
  excludedTileKeys?: ReadonlySet<number>
): Set<number> {
  const reachable = new Set<number>();
  if (!anchor || !isTileSafeDropTarget(anchor.tx, anchor.tz, probe, excludedTileKeys)) {
    return reachable;
  }
  const queue: CoreTileCoord[] = [{ tx: anchor.tx, tz: anchor.tz }];
  reachable.add(packTileKey(anchor.tx, anchor.tz));
  let head = 0;
  while (head < queue.length && reachable.size < MAX_SAME_BANK_BFS_NODES) {
    const cur = queue[head++];
    for (const [dx, dz] of CARDINAL_DIRS) {
      const nx = cur.tx + dx;
      const nz = cur.tz + dz;
      const key = packTileKey(nx, nz);
      if (reachable.has(key)) continue;
      if (!isTileSafeDropTarget(nx, nz, probe, excludedTileKeys)) continue;
      reachable.add(key);
      queue.push({ tx: nx, tz: nz });
    }
  }
  return reachable;
}

function pickBestCandidateTile(
  candidates: readonly CoreTileCoord[],
  dropTile: CoreTileCoord,
  anchorTile: CoreTileCoord | null
): CoreTileCoord | null {
  let best: CoreTileCoord | null = null;
  let bestDropDist = Number.POSITIVE_INFINITY;
  let bestAnchorDist = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    const dDrop = distSq(cand.tx, cand.tz, dropTile.tx, dropTile.tz);
    const dAnchor = anchorTile ? distSq(cand.tx, cand.tz, anchorTile.tx, anchorTile.tz) : 0;
    const better =
      dDrop < bestDropDist ||
      (dDrop === bestDropDist &&
        (dAnchor < bestAnchorDist ||
          (dAnchor === bestAnchorDist &&
            best !== null &&
            (cand.tz < best.tz || (cand.tz === best.tz && cand.tx < best.tx)))));
    if (best === null || better) {
      best = cand;
      bestDropDist = dDrop;
      bestAnchorDist = dAnchor;
    }
  }
  return best;
}

function collectNearbySafeTiles(
  origin: CoreTileCoord,
  probe: CoreRelayTerrainProbe,
  excludedTileKeys?: ReadonlySet<number>,
  maxRadius = MAX_RECOVERY_SEARCH_RADIUS_TILES
): { readonly shoreTiles: CoreTileCoord[]; readonly allSafe: CoreTileCoord[] } {
  const shoreTiles: CoreTileCoord[] = [];
  const allSafe: CoreTileCoord[] = [];
  const visited = new Set<number>([packTileKey(origin.tx, origin.tz)]);
  const queue: CoreTileCoord[] = [{ tx: origin.tx, tz: origin.tz }];
  let cursor = 0;

  while (cursor < queue.length) {
    const cur = queue[cursor++];
    const chebyshev = Math.max(Math.abs(cur.tx - origin.tx), Math.abs(cur.tz - origin.tz));
    if (chebyshev >= maxRadius) continue;

    for (const [dx, dz] of CARDINAL_DIRS) {
      const tx = cur.tx + dx;
      const tz = cur.tz + dz;
      const key = packTileKey(tx, tz);
      if (visited.has(key) || !isTileInProbeBounds(tx, tz, probe)) continue;
      visited.add(key);
      const next: CoreTileCoord = { tx, tz };
      queue.push(next);

      if (!isTileSafeDropTarget(tx, tz, probe, excludedTileKeys)) continue;
      allSafe.push(next);
      if (CARDINAL_DIRS.some(([ox, oz]) => probe.isWaterTile(tx + ox, tz + oz))) {
        shoreTiles.push(next);
      }
    }
    if (shoreTiles.length >= 16 && chebyshev >= 8) break;
  }
  return { shoreTiles, allSafe };
}

function makeSafeLocation(
  tile: CoreTileCoord,
  probe: CoreRelayTerrainProbe | null | undefined,
  coord?: SurveyGridCoord
): CoreSafeLocation {
  const pt = tileToWorld(tile.tx, tile.tz, probe);
  return { x: pt.x, z: pt.z, tx: tile.tx, tz: tile.tz, ...(coord ? { coord } : {}) };
}

/**
 * Resolves safe environmental drop recovery for the original Singularity Core:
 * - Over water -> nearest standable shore/quay tile on the carrier's own bank.
 * - Inside a closing shutter/gallery -> nearest open approach tile before/upon seal.
 * - On a collapsing road/bridge -> last stable standable tile on the approachable side.
 */
export function resolveEnvironmentalDropRecovery(
  dropPos: CoreWorldPoint,
  lastStandable: CoreSafeLocation | null,
  lastPermanentGround: CoreSafeLocation | null,
  probe: CoreRelayTerrainProbe | null | undefined,
  coord?: SurveyGridCoord
): CoreEnvironmentalRecoveryResult {
  const dropTile = worldToTile(dropPos.x, dropPos.z, probe);
  const hazard = probe ? probe.getTileHazard(dropTile.tx, dropTile.tz) : null;
  if (!probe || (hazard === null && isTileSafeDropTarget(dropTile.tx, dropTile.tz, probe))) {
    return {
      relocated: false,
      hazardKind: null,
      recoveryKind: 'none',
      featureId: null,
      fromTile: dropTile,
      toLocation: { x: dropPos.x, z: dropPos.z, tx: dropTile.tx, tz: dropTile.tz, ...(coord ? { coord } : {}) },
      reason: probe ? 'Drop tile is already safe standable ground.' : 'Ground tile is standable without terrain probe.',
    };
  }

  const effectiveHazard: CoreEnvironmentalHazardKind = hazard?.kind ?? 'unstandable';
  const excluded = hazard?.featureTileKeys;
  const bankAnchor =
    lastPermanentGround && isTileSafeDropTarget(lastPermanentGround.tx, lastPermanentGround.tz, probe, excluded)
      ? lastPermanentGround
      : lastStandable && isTileSafeDropTarget(lastStandable.tx, lastStandable.tz, probe, excluded)
        ? lastStandable
        : null;
  const sameBank = collectSameBankTiles(bankAnchor, probe, excluded);
  const safeApproaches = (hazard?.approachTiles ?? []).filter((t) => isTileSafeDropTarget(t.tx, t.tz, probe, excluded));
  const sameBankApproaches =
    sameBank.size > 0 ? safeApproaches.filter((t) => sameBank.has(packTileKey(t.tx, t.tz))) : [];

  if (effectiveHazard === 'collapsing_road') {
    if (bankAnchor) {
      return {
        relocated: true,
        hazardKind: 'collapsing_road',
        recoveryKind: 'collapsing_road_settle',
        featureId: hazard?.featureId ?? null,
        fromTile: dropTile,
        toLocation: makeSafeLocation(bankAnchor, probe, bankAnchor.coord ?? coord),
        reason: 'Settled Bell onto last stable standable tile on approachable side of collapsing road/bridge.',
      };
    }
    const chosenApproach =
      pickBestCandidateTile(
        sameBankApproaches.length > 0 ? sameBankApproaches : safeApproaches,
        dropTile,
        bankAnchor
      ) ?? pickBestCandidateTile(collectNearbySafeTiles(dropTile, probe, excluded).allSafe, dropTile, bankAnchor);
    const finalTile = chosenApproach ?? dropTile;
    return {
      relocated: true,
      hazardKind: 'collapsing_road',
      recoveryKind: 'collapsing_road_settle',
      featureId: hazard?.featureId ?? null,
      fromTile: dropTile,
      toLocation: makeSafeLocation(finalTile, probe, coord),
      reason: 'Settled Bell onto nearest stable approach tile beside collapsing road/bridge.',
    };
  }

  if (effectiveHazard === 'closing_shutter') {
    const approachPool = sameBankApproaches.length > 0 ? sameBankApproaches : safeApproaches;
    let target = pickBestCandidateTile(approachPool, dropTile, bankAnchor);
    if (!target) {
      const nearby = collectNearbySafeTiles(dropTile, probe, excluded).allSafe;
      const sameBankNearby = sameBank.size > 0 ? nearby.filter((t) => sameBank.has(packTileKey(t.tx, t.tz))) : [];
      target =
        pickBestCandidateTile(sameBankNearby.length > 0 ? sameBankNearby : nearby, dropTile, bankAnchor) ?? bankAnchor;
    }
    const finalTile = target ?? dropTile;
    return {
      relocated: true,
      hazardKind: 'closing_shutter',
      recoveryKind: 'closing_shutter_eject',
      featureId: hazard?.featureId ?? null,
      fromTile: dropTile,
      toLocation: makeSafeLocation(finalTile, probe, coord),
      reason: 'Ejected Bell cleanly to nearest open approach tile ahead of closing shutter/gallery seal.',
    };
  }

  if (effectiveHazard === 'water') {
    const { shoreTiles, allSafe } = collectNearbySafeTiles(dropTile, probe, excluded);
    const dedup = new Map<number, CoreTileCoord>();
    for (const pt of [...safeApproaches, ...shoreTiles]) {
      dedup.set(packTileKey(pt.tx, pt.tz), pt);
    }
    const shorePool = [...dedup.values()];
    const sameBankShore = sameBank.size > 0 ? shorePool.filter((t) => sameBank.has(packTileKey(t.tx, t.tz))) : [];
    const sameBankAll = sameBank.size > 0 ? allSafe.filter((t) => sameBank.has(packTileKey(t.tx, t.tz))) : [];
    const chosen =
      pickBestCandidateTile(sameBankShore, dropTile, bankAnchor) ??
      pickBestCandidateTile(sameBankAll, dropTile, bankAnchor) ??
      (bankAnchor ? { tx: bankAnchor.tx, tz: bankAnchor.tz } : null) ??
      pickBestCandidateTile(shorePool, dropTile, bankAnchor) ??
      pickBestCandidateTile(allSafe, dropTile, bankAnchor) ??
      dropTile;
    return {
      relocated: true,
      hazardKind: 'water',
      recoveryKind: 'water_bank_shore',
      featureId: hazard?.featureId ?? null,
      fromTile: dropTile,
      toLocation: makeSafeLocation(chosen, probe, bankAnchor?.coord ?? coord),
      reason: 'Recovered Bell from water onto nearest standable shore/quay tile on carrier bank.',
    };
  }

  const nearby = collectNearbySafeTiles(dropTile, probe, excluded).allSafe;
  const target =
    (bankAnchor ? { tx: bankAnchor.tx, tz: bankAnchor.tz } : null) ??
    pickBestCandidateTile(nearby, dropTile, bankAnchor) ??
    dropTile;
  return {
    relocated: true,
    hazardKind: 'unstandable',
    recoveryKind: 'nearest_standable_fallback',
    featureId: hazard?.featureId ?? null,
    fromTile: dropTile,
    toLocation: makeSafeLocation(target, probe, coord),
    reason: 'Relocated dropped Bell onto nearest standable ground tile.',
  };
}

function cloneUnit(u: MutableRelayUnit): CoreRelayUnit {
  return {
    id: u.id,
    callsign: u.callsign,
    type: u.type,
    displayName: u.displayName,
    team: u.team,
    factionId: u.factionId,
    movementClass: u.movementClass,
    x: u.x,
    z: u.z,
    coord: u.coord,
    hp: u.hp,
    maxHp: u.maxHp,
    baseSpeed: u.baseSpeed,
    effectiveSpeed: u.effectiveSpeed,
    flying: u.flying,
    isTransport: u.isTransport,
    carryingUnitIds: [...u.carryingUnitIds],
    inTransportId: u.inTransportId,
    garrisonedIn: u.garrisonedIn,
    isHarvester: u.isHarvester,
    isSalvager: u.isSalvager,
    isMcv: u.isMcv,
    empTimer: u.empTimer,
    incapacitated: u.incapacitated,
    stealthed: u.stealthed,
    cloaked: u.cloaked,
    concealed: u.concealed,
    stealthBlocked: u.stealthBlocked,
    canBoardTransport: u.canBoardTransport,
    beaconExposed: u.beaconExposed,
    carryingCoreId: u.carryingCoreId,
    jointControlActive: u.jointControlActive,
    lastStandablePos: u.lastStandablePos ? { ...u.lastStandablePos } : null,
    lastPermanentGroundPos: u.lastPermanentGroundPos ? { ...u.lastPermanentGroundPos } : null,
  };
}

export class CoreRelaySystem {
  readonly scenarioId: string;
  readonly playerCommandId: CampaignCommandId;
  readonly playerTeam: number;

  private readonly _alliedTeams: Set<number>;
  private readonly _factionTeams: Map<CampaignCommandId, number>;
  private readonly _plates: Map<string, CoreRelayExchangePlateSpec>;
  private readonly _plateOrder: readonly string[];
  private readonly _enemyExits: readonly CoreEnemyExitSpec[];
  private readonly _dockingLine: CoreDockingLineSpec;
  private readonly _eventBus: CampaignEventBus | undefined;

  private _terrainProbe: CoreRelayTerrainProbe | null;
  private _simTick: number;
  private _simMs: number;
  private _eventSeq: number;
  private _nextSyntheticUnitId: number;
  private _missionOutcome: CoreRelayMissionOutcome;
  private _defeatReason: string | null;
  private _departedExitId: string | null;
  private _rejectedActionsCount: number;

  private _units: Map<number, MutableRelayUnit>;
  private _core: MutableCoreState;
  private _completedLegOrders: Set<CoreRelayLegOrder>;
  private _completedHandoffPlateIds: Set<string>;
  private _handoffHistory: CoreRelayHandoffRecord[];
  private _jointControl: MutableJointControl;
  private _docking: MutableDockingState;
  private _environmentalRecoveries: CoreEnvironmentalRecoveryRecord[];
  private _events: CoreRelayEvent[];

  constructor(config: CoreRelayConfig) {
    this.scenarioId = config.scenarioId ?? 'day-12-core-relay';
    this.playerCommandId = config.playerCommandId;
    this.playerTeam = config.playerTeam ?? 0;

    this._alliedTeams = new Set([this.playerTeam, ...(config.alliedTeams ?? [])]);
    this._factionTeams = new Map<CampaignCommandId, number>([
      ['glassbone', config.factionTeams?.glassbone ?? this.playerTeam],
      ['chitin', config.factionTeams?.chitin ?? this.playerTeam],
      ['rustborn', config.factionTeams?.rustborn ?? this.playerTeam],
      ['aurelia', config.factionTeams?.aurelia ?? this.playerTeam],
      ['ironbloom', config.factionTeams?.ironbloom ?? this.playerTeam],
    ]);
    for (const t of this._factionTeams.values()) this._alliedTeams.add(t);

    const plates = config.plates ?? createDefaultRelayPlates();
    this._plates = new Map(plates.map((p) => [p.id, { ...p }]));
    this._plateOrder = plates.map((p) => p.id);
    this._enemyExits = (config.enemyExits ?? createDefaultEnemyExits()).map((e) => ({ ...e }));
    this._dockingLine = { ...(config.dockingLine ?? createDefaultDockingLine()) };
    this._eventBus = config.eventBus;
    this._terrainProbe = config.terrainProbe ?? null;

    this._simTick = 0;
    this._simMs = 0;
    this._eventSeq = 0;
    this._nextSyntheticUnitId = 9500;
    this._missionOutcome = 'in_progress';
    this._defeatReason = null;
    this._departedExitId = null;
    this._rejectedActionsCount = 0;

    const initialLegOrder: CoreRelayLegOrder = config.initialLegOrder ?? 1;
    const initialLeg = getRelayLegSpec(initialLegOrder);
    const startX = config.initialCoreX ?? 20;
    const startZ = config.initialCoreZ ?? 20;
    const startTile = worldToTile(startX, startZ, this._terrainProbe);

    this._units = new Map();
    this._completedLegOrders = new Set();
    for (let o = 1; o < initialLegOrder; o++) {
      this._completedLegOrders.add(o as CoreRelayLegOrder);
    }
    this._completedHandoffPlateIds = new Set();
    for (const plate of plates) {
      if (plate.toOrder <= initialLegOrder) {
        this._completedHandoffPlateIds.add(plate.id);
      }
    }
    this._handoffHistory = [];
    this._jointControl = {
      granted: initialLegOrder === 6,
      transferCount: initialLegOrder === 6 ? 1 : 0,
      gateCallPending: false,
      strikerUnitId: null,
      acceptedByCommandId: initialLegOrder === 6 ? this.playerCommandId : null,
      grantedAtTick: initialLegOrder === 6 ? 0 : null,
      selectedUnitIds: [],
      selectionPreserved: false,
    };
    this._docking = {
      atWhiteLine: false,
      awaitingExplicitOrder: false,
      docked: false,
      dockedAtTick: null,
      dockingUnitId: null,
      irreversible: false,
      nonDockingInteractionCount: 0,
    };
    this._environmentalRecoveries = [];
    this._events = [];

    this._core = {
      state: 'staged',
      activeLegOrder: initialLegOrder,
      custodyCommandId: initialLeg.commandId,
      carrierUnitId: null,
      carrierTeam: null,
      carryingAsSubstitute: false,
      x: startX,
      z: startZ,
      tx: startTile.tx,
      tz: startTile.tz,
      coord: config.initialCoreCoord ?? 'A4',
      beaconExposed: false,
      beaconVisibleToAllTeams: false,
      dropCount: 0,
      recoveryCount: 0,
      interceptionCount: 0,
      lastDropLocation: null,
      lastRecoveryReason: null,
      activeEnemyExitId: null,
    };

    for (const u of config.units ?? []) {
      this.registerUnit(u);
    }

    if (config.initialCarrierUnitId != null) {
      const pickup = this.pickUpCore(config.initialCarrierUnitId, { maxRange: Number.POSITIVE_INFINITY });
      if (!pickup.ok) {
        throw new Error(`${pickup.code}: ${pickup.reason}`);
      }
      if (initialLegOrder === 6) {
        this._jointControl.strikerUnitId = config.initialCarrierUnitId;
        const striker = this._units.get(config.initialCarrierUnitId);
        if (striker) striker.jointControlActive = true;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Read-Only Queries
  // ---------------------------------------------------------------------------

  get simTick(): number {
    return this._simTick;
  }

  get simMs(): number {
    return this._simMs;
  }

  get missionOutcome(): CoreRelayMissionOutcome {
    return this._missionOutcome;
  }

  get defeatReason(): string | null {
    return this._defeatReason;
  }

  get departedExitId(): string | null {
    return this._departedExitId;
  }

  /** Singleton invariant: strictly ONE original Singularity Core exists in the campaign. */
  getCoreCount(): 1 {
    return 1;
  }

  getCoreState(): OriginalCoreState {
    return {
      coreId: ORIGINAL_CORE_ID,
      displayName: ORIGINAL_CORE_DISPLAY_NAME,
      state: this._core.state,
      activeLegOrder: this._core.activeLegOrder,
      custodyCommandId: this._core.custodyCommandId,
      carrierUnitId: this._core.carrierUnitId,
      carrierTeam: this._core.carrierTeam,
      carryingAsSubstitute: this._core.carryingAsSubstitute,
      x: this._core.x,
      z: this._core.z,
      tx: this._core.tx,
      tz: this._core.tz,
      coord: this._core.coord,
      beaconExposed: this._core.beaconExposed,
      beaconVisibleToAllTeams: this._core.beaconVisibleToAllTeams,
      carrierSpeedMult: CORE_RELAY_CARRIER_SPEED_MULT,
      dropCount: this._core.dropCount,
      recoveryCount: this._core.recoveryCount,
      interceptionCount: this._core.interceptionCount,
      lastDropLocation: this._core.lastDropLocation ? { ...this._core.lastDropLocation } : null,
      lastRecoveryReason: this._core.lastRecoveryReason,
      activeEnemyExitId: this._core.activeEnemyExitId,
    };
  }

  getActiveLeg(): CanonicalRelayLegSpec {
    return getRelayLegSpec(this._core.activeLegOrder);
  }

  getPlates(): readonly CoreRelayExchangePlateSpec[] {
    return this._plateOrder.map((id) => ({ ...this._plates.get(id)! }));
  }

  getEnemyExits(): readonly CoreEnemyExitSpec[] {
    return this._enemyExits.map((e) => ({ ...e }));
  }

  getDockingLine(): CoreDockingLineSpec {
    return { ...this._dockingLine };
  }

  getBeaconVisibility(): CoreBeaconVisibility {
    return {
      coreId: ORIGINAL_CORE_ID,
      exposed: this._core.beaconExposed,
      globalBroadcast: this._core.beaconExposed,
      visibleToAllTeams: this._core.beaconVisibleToAllTeams,
      stealthSuppressed: this._core.carrierUnitId !== null,
      x: this._core.x,
      z: this._core.z,
      tx: this._core.tx,
      tz: this._core.tz,
      coord: this._core.coord,
      carrierUnitId: this._core.carrierUnitId,
      carrierTeam: this._core.carrierTeam,
    };
  }

  getJointControlState(): CoreJointControlState {
    return {
      ...this._jointControl,
      selectedUnitIds: [...this._jointControl.selectedUnitIds],
    };
  }

  getDockingState(): CoreDockingState {
    return { ...this._docking };
  }

  getHandoffHistory(): readonly CoreRelayHandoffRecord[] {
    return this._handoffHistory.map((h) => ({ ...h }));
  }

  getEnvironmentalRecoveries(): readonly CoreEnvironmentalRecoveryRecord[] {
    return this._environmentalRecoveries.map((r) => ({
      ...r,
      fromTile: { ...r.fromTile },
      toLocation: { ...r.toLocation },
    }));
  }

  getEvents(): readonly CoreRelayEvent[] {
    return [...this._events];
  }

  getUnit(unitId: number): CoreRelayUnit | null {
    const u = this._units.get(unitId);
    return u ? cloneUnit(u) : null;
  }

  getUnits(): readonly CoreRelayUnit[] {
    return [...this._units.values()].sort((a, b) => a.id - b.id).map(cloneUnit);
  }

  setTerrainProbe(probe: CoreRelayTerrainProbe | null): void {
    this._terrainProbe = probe;
  }

  /** Always returns zeroed/disabled modern skirmish socket bonuses during campaign play. */
  getCampaignSocketBonuses(team: number): CampaignSocketBonusesState {
    return getDisabledCampaignSocketBonuses(team);
  }

  // ---------------------------------------------------------------------------
  // Strict Anti-Duplicate & Campaign-Rule Guards
  // ---------------------------------------------------------------------------

  attemptCreateDuplicateCore(requestedCoreId = 'duplicate-core'): CoreRelayActionResult {
    return this._rejectAction(
      'DUPLICATE_CORE_FORBIDDEN',
      `Only the single original Singularity Core (${ORIGINAL_CORE_ID}) exists; cannot create "${requestedCoreId}".`,
      { requestedCoreId }
    );
  }

  attemptConvertResonatorToCore(resonatorId: string): CoreRelayActionResult {
    return this._rejectAction(
      'DUPLICATE_CORE_FORBIDDEN',
      `Sacred Resonator "${resonatorId}" is a station bell and can never become a portable Singularity Core.`,
      { resonatorId }
    );
  }

  attemptVaultSocket(unitId: number, buildingId: number): CoreRelayActionResult {
    return this._rejectAction(
      'EARLY_SOCKET_BONUS_FORBIDDEN',
      `Modern Core Vault socketing (Industrial Overdrive / Apex Protocol / Singularity Supercharge / Relic Ascendance) is strictly disabled during campaign play (unit ${unitId}, building ${buildingId}).`,
      { unitId, buildingId }
    );
  }

  attemptBoardTransport(transportUnitId: number, passengerUnitId: number): CoreRelayActionResult {
    const transport = this._units.get(transportUnitId);
    const passenger = this._units.get(passengerUnitId);
    if (!transport || transport.hp <= 0 || !passenger || passenger.hp <= 0) {
      return this._rejectAction('UNIT_NOT_FOUND_OR_DEAD', 'Transport or passenger unit is missing or destroyed.', {
        transportUnitId,
        passengerUnitId,
      });
    }
    if (passenger.carryingCoreId === ORIGINAL_CORE_ID || this._core.carrierUnitId === passengerUnitId) {
      return this._rejectAction(
        'TRANSPORT_BYPASS_FORBIDDEN',
        `No transport or aircraft (${transport.callsign}) may load a unit carrying ${ORIGINAL_CORE_ID}.`,
        { transportUnitId, passengerUnitId, transportType: transport.type }
      );
    }
    return { ok: true, code: null, reason: null, core: this.getCoreState() };
  }

  attemptAirliftBearer(flightId: string, unitId: number): CoreRelayActionResult {
    const unit = this._units.get(unitId);
    if (!unit || unit.hp <= 0) {
      return this._rejectAction('UNIT_NOT_FOUND_OR_DEAD', 'Unit not found or destroyed.', { flightId, unitId });
    }
    if (unit.carryingCoreId === ORIGINAL_CORE_ID || this._core.carrierUnitId === unitId) {
      return this._rejectAction(
        'TRANSPORT_BYPASS_FORBIDDEN',
        `Airlift flight "${flightId}" cannot board Core bearer "${unit.callsign}".`,
        { flightId, unitId }
      );
    }
    return { ok: true, code: null, reason: null, core: this.getCoreState() };
  }

  tryEnableStealth(unitId: number): CoreRelayActionResult {
    const unit = this._units.get(unitId);
    if (!unit || unit.hp <= 0) {
      return this._rejectAction('UNIT_NOT_FOUND_OR_DEAD', 'Unit not found or destroyed.', { unitId });
    }
    if (unit.carryingCoreId === ORIGINAL_CORE_ID || unit.stealthBlocked) {
      unit.stealthed = false;
      unit.cloaked = false;
      unit.concealed = false;
      unit.beaconExposed = true;
      return this._rejectAction(
        'STEALTH_BLOCKED_BY_BELL',
        `Carrier "${unit.callsign}" cannot stealth-hide while carrying the exposed Singularity Core beacon.`,
        { unitId }
      );
    }
    unit.stealthed = true;
    return { ok: true, code: null, reason: null, core: this.getCoreState() };
  }

  // ---------------------------------------------------------------------------
  // Unit Registration, Movement, Destruction & Incapacitation
  // ---------------------------------------------------------------------------

  registerUnit(input: CoreRelayUnitInput): CoreRelayUnit {
    const tile = worldToTile(input.x, input.z, this._terrainProbe);
    const standable = this._isGroundPointStandable(input.x, input.z);
    const permanentGround = standable && !this._terrainProbe?.isDynamicFeatureTile?.(tile.tx, tile.tz);
    const safeLoc: CoreSafeLocation | null = standable
      ? { x: input.x, z: input.z, tx: tile.tx, tz: tile.tz, ...(input.coord ? { coord: input.coord } : {}) }
      : null;

    const stored: MutableRelayUnit = {
      id: input.id,
      callsign: input.callsign,
      type: input.type,
      displayName: input.displayName ?? inferDefaultDisplayName(input.type, input.callsign),
      team: input.team,
      factionId: input.factionId,
      movementClass: inferMovementClass(input),
      x: input.x,
      z: input.z,
      coord: input.coord ?? null,
      hp: input.hp,
      maxHp: input.maxHp ?? Math.max(1, input.hp),
      baseSpeed: input.baseSpeed,
      effectiveSpeed: input.baseSpeed,
      flying: Boolean(input.flying),
      isTransport: Boolean(input.isTransport),
      carryingUnitIds: [...(input.carryingUnitIds ?? [])],
      inTransportId: input.inTransportId ?? null,
      garrisonedIn: input.garrisonedIn ?? null,
      isHarvester: Boolean(input.isHarvester || input.type === 'harvester'),
      isSalvager: Boolean(input.isSalvager || input.type === 'salvager'),
      isMcv: Boolean(input.isMcv || input.type === 'mcv'),
      empTimer: input.empTimer ?? 0,
      incapacitated: Boolean(input.incapacitated),
      stealthed: Boolean(input.stealthed),
      cloaked: Boolean(input.cloaked),
      concealed: Boolean(input.concealed),
      stealthBlocked: false,
      canBoardTransport: true,
      beaconExposed: false,
      carryingCoreId: null,
      jointControlActive: false,
      lastStandablePos: safeLoc,
      lastPermanentGroundPos: permanentGround && safeLoc ? { ...safeLoc } : null,
    };
    this._units.set(stored.id, stored);
    if (stored.id >= this._nextSyntheticUnitId) {
      this._nextSyntheticUnitId = stored.id + 1;
    }
    return cloneUnit(stored);
  }

  moveUnit(unitId: number, x: number, z: number, coord?: SurveyGridCoord): CoreRelayUnit | null {
    const unit = this._units.get(unitId);
    if (!unit || unit.hp <= 0) return null;

    unit.x = x;
    unit.z = z;
    if (coord) unit.coord = coord;
    const tile = worldToTile(x, z, this._terrainProbe);
    if (this._isGroundPointStandable(x, z)) {
      const safe: CoreSafeLocation = { x, z, tx: tile.tx, tz: tile.tz, ...(coord ? { coord } : {}) };
      unit.lastStandablePos = safe;
      if (!this._terrainProbe?.isDynamicFeatureTile?.(tile.tx, tile.tz)) {
        unit.lastPermanentGroundPos = { ...safe };
      }
    }

    if (
      this._core.carrierUnitId === unitId &&
      (this._core.state === 'carried' || this._core.state === 'stolen_by_enemy')
    ) {
      this._core.x = x;
      this._core.z = z;
      this._core.tx = tile.tx;
      this._core.tz = tile.tz;
      if (coord) this._core.coord = coord;
      if (this._core.state === 'stolen_by_enemy') {
        this._checkEnemyExitDeparture();
      } else {
        this._refreshGateAndWhiteLineState();
      }
    }
    return cloneUnit(unit);
  }

  destroyUnit(unitId: number, reason = 'carrier_destroyed'): CoreDropResult {
    const unit = this._units.get(unitId);
    if (!unit) {
      return this._noDropResult(false, 'UNIT_NOT_FOUND_OR_DEAD', `Unit ${unitId} not found.`);
    }
    unit.hp = 0;
    return this._dropIfCarrier(unit, reason);
  }

  incapacitateUnit(unitId: number, reason = 'carrier_incapacitated', empSeconds = 3.0): CoreDropResult {
    const unit = this._units.get(unitId);
    if (!unit || unit.hp <= 0) {
      return this._noDropResult(false, 'UNIT_NOT_FOUND_OR_DEAD', `Unit ${unitId} is missing or already destroyed.`);
    }
    unit.incapacitated = true;
    unit.empTimer = Math.max(unit.empTimer, empSeconds);
    return this._dropIfCarrier(unit, reason);
  }

  // ---------------------------------------------------------------------------
  // Pickup & Forced / Voluntary Drop
  // ---------------------------------------------------------------------------

  pickUpCore(unitId: number, options?: { readonly maxRange?: number }): CorePickupResult {
    if (this._missionOutcome !== 'in_progress') {
      return this._rejectPickup('MISSION_ALREADY_ENDED', null, 'Mission has already ended.');
    }
    if (this._core.state === 'carried' || this._core.state === 'stolen_by_enemy') {
      return this._rejectPickup(
        'ALREADY_CARRIED',
        null,
        `Original Core ${ORIGINAL_CORE_ID} is already carried by unit ${this._core.carrierUnitId}.`
      );
    }
    if (this._core.state === 'docked') {
      return this._rejectPickup('ALREADY_DOCKED', null, 'Original Core is already docked in the Joint Yard.');
    }

    const unit = this._units.get(unitId);
    const elig = evaluateCoreCarrierEligibility(unit ? cloneUnit(unit) : null);
    if (!elig.eligible || !unit) {
      return this._rejectPickup(
        elig.code ?? 'UNIT_NOT_FOUND_OR_DEAD',
        elig.bypassCategory,
        elig.reason ?? 'Carrier ineligible.'
      );
    }

    const maxRange = options?.maxRange ?? DEFAULT_PICKUP_RANGE;
    if (dist2D(unit.x, unit.z, this._core.x, this._core.z) > maxRange) {
      return this._rejectPickup('OUT_OF_RANGE', null, `Unit "${unit.callsign}" is outside Core pickup range.`);
    }

    const isEnemy = this._isEnemyUnit(unit);
    if (isEnemy && this._core.state !== 'dropped') {
      return this._rejectPickup(
        'UNAUTHORIZED_RELAY_ORDER',
        null,
        'Enemy raiders may only seize the Bell after it has been dropped in the field.'
      );
    }
    if (!isEnemy && !this._isUnitAuthorizedForActiveLeg(unit)) {
      return this._rejectPickup(
        'UNAUTHORIZED_RELAY_ORDER',
        null,
        `Unit "${unit.callsign}" (${unit.factionId}) is not authorized to take custody during Leg ${this._core.activeLegOrder} (${this._core.custodyCommandId}).`
      );
    }

    const wasDropped = this._core.state === 'dropped';
    const activeLeg = this.getActiveLeg();
    const isSubstitute = !isEnemy && unit.type !== activeLeg.carrierUnitType;

    this._bindCarrier(unit, isEnemy, isSubstitute);
    if (wasDropped && !isEnemy) {
      this._core.recoveryCount += 1;
    }
    if (isEnemy) {
      const exit = this._findNearestEnemyExit(unit.x, unit.z);
      this._core.activeEnemyExitId = exit?.id ?? null;
      this._emit('core.stolen_by_enemy', `Enemy "${unit.callsign}" seized ${ORIGINAL_CORE_ID}.`, {
        unitId: unit.id,
        team: unit.team,
        targetExitId: this._core.activeEnemyExitId,
      });
      this._checkEnemyExitDeparture();
    } else {
      this._core.activeEnemyExitId = null;
      this._emit(
        wasDropped ? 'core.recovered' : 'core.picked_up',
        `${unit.callsign} took custody of ${ORIGINAL_CORE_ID}.`,
        {
          unitId: unit.id,
          factionId: unit.factionId,
          legOrder: this._core.activeLegOrder,
          isSubstitute,
          effectiveSpeed: unit.effectiveSpeed,
        }
      );
      this._refreshGateAndWhiteLineState();
    }

    return {
      ok: true,
      code: null,
      reason: null,
      core: this.getCoreState(),
      carrier: cloneUnit(unit),
      isSubstitute,
      isEnemySteal: isEnemy,
      bypassCategory: null,
    };
  }

  dropCore(reason = 'voluntary_drop'): CoreDropResult {
    if (this._missionOutcome !== 'in_progress') {
      return this._noDropResult(false, 'MISSION_ALREADY_ENDED', 'Mission has already ended.');
    }
    if (
      (this._core.state !== 'carried' && this._core.state !== 'stolen_by_enemy') ||
      this._core.carrierUnitId === null
    ) {
      return this._noDropResult(false, 'UNAUTHORIZED_RELAY_ORDER', 'Original Core is not currently carried.');
    }
    const carrier = this._units.get(this._core.carrierUnitId) ?? null;
    return this._executeDropInternal(carrier, reason);
  }

  // ---------------------------------------------------------------------------
  // Temporary Exchange Plates & Five Custody Changes (Legs 1..5 -> 6)
  // ---------------------------------------------------------------------------

  /**
   * When a player brings a substitute ground unit to an active temporary exchange plate,
   * steps a fresh designated unit of that leg's named type onto the plate to hold the
   * one original Bell (count === 1 invariant preserved; never creates a second Core).
   */
  requestPlateSubstituteReplacement(
    plateId: string,
    carrierUnitId: number
  ): {
    readonly ok: boolean;
    readonly code: CoreRelayErrorCode | null;
    readonly reason: string | null;
    readonly replacementUnit: CoreRelayUnit | null;
    readonly coreCount: number;
    readonly core: OriginalCoreState;
  } {
    if (this._missionOutcome !== 'in_progress') {
      this._recordRejection('MISSION_ALREADY_ENDED', 'Mission has already ended.');
      return {
        ok: false,
        code: 'MISSION_ALREADY_ENDED',
        reason: 'Mission has already ended.',
        replacementUnit: null,
        coreCount: 1,
        core: this.getCoreState(),
      };
    }
    const plate = this._plates.get(plateId);
    if (!plate) {
      this._recordRejection('UNAUTHORIZED_RELAY_ORDER', `Unknown exchange plate "${plateId}".`);
      return {
        ok: false,
        code: 'UNAUTHORIZED_RELAY_ORDER',
        reason: `Unknown exchange plate "${plateId}".`,
        replacementUnit: null,
        coreCount: 1,
        core: this.getCoreState(),
      };
    }
    if (this._completedHandoffPlateIds.has(plate.id)) {
      this._recordRejection('HANDOFF_ALREADY_COMPLETED', `Exchange plate "${plate.id}" already executed.`);
      return {
        ok: false,
        code: 'HANDOFF_ALREADY_COMPLETED',
        reason: `Exchange plate "${plate.id}" already executed.`,
        replacementUnit: null,
        coreCount: 1,
        core: this.getCoreState(),
      };
    }
    const carrier = this._units.get(carrierUnitId);
    if (
      !carrier ||
      carrier.hp <= 0 ||
      this._core.state !== 'carried' ||
      this._core.carrierUnitId !== carrierUnitId ||
      plate.fromOrder !== this._core.activeLegOrder ||
      carrier.factionId !== plate.fromCommandId
    ) {
      this._recordRejection(
        'UNAUTHORIZED_RELAY_ORDER',
        'Substitute replacement requires active leg carrier on its plate.'
      );
      return {
        ok: false,
        code: 'UNAUTHORIZED_RELAY_ORDER',
        reason: 'Substitute replacement requires the active leg carrier carrying the Bell.',
        replacementUnit: null,
        coreCount: 1,
        core: this.getCoreState(),
      };
    }
    if (dist2D(carrier.x, carrier.z, plate.x, plate.z) > plate.radius) {
      this._recordRejection('OUT_OF_RANGE', 'Substitute carrier must step onto the exchange plate.');
      return {
        ok: false,
        code: 'OUT_OF_RANGE',
        reason: 'Substitute carrier must step onto the exchange plate.',
        replacementUnit: null,
        coreCount: 1,
        core: this.getCoreState(),
      };
    }

    const activeLeg = this.getActiveLeg();
    const fresh = this._spawnDesignatedUnitAt(
      activeLeg.commandId as CampaignCommandId,
      activeLeg.carrierUnitType,
      activeLeg.carrierDisplayName,
      plate.x,
      plate.z,
      plate.coord
    );
    this._clearCarrierModifiers(carrier);
    this._bindCarrier(fresh, false, false);
    this._emit('core.replacement_spawned', `Fresh ${fresh.displayName} stepped onto ${plate.label}.`, {
      plateId: plate.id,
      formerCarrierId: carrier.id,
      replacementUnitId: fresh.id,
      coreCount: 1,
    });
    return {
      ok: true,
      code: null,
      reason: null,
      replacementUnit: cloneUnit(fresh),
      coreCount: 1,
      core: this.getCoreState(),
    };
  }

  /**
   * Executes one of the exchange-plate custody handoffs (Legs 1->2, 2->3, 3->4, 4->5).
   * Each plate runs strictly ONCE, rejects unauthorized / out-of-order requests, and
   * steps a fresh designated incoming unit onto the plate if a substitute arrives or no
   * designated receiver is already staged. Leg 5->6 requires `acceptGateCallForJointControl`.
   */
  executeRelayHandoff(request: CoreRelayHandoffRequest): CoreRelayHandoffResult {
    if (this._missionOutcome !== 'in_progress') {
      return this._rejectHandoff('MISSION_ALREADY_ENDED', false, 'Mission has already ended.');
    }
    const plate = this._plates.get(request.plateId);
    if (!plate) {
      return this._rejectHandoff('UNAUTHORIZED_RELAY_ORDER', false, `Unknown exchange plate "${request.plateId}".`);
    }
    if (this._completedHandoffPlateIds.has(plate.id)) {
      return this._rejectHandoff(
        'HANDOFF_ALREADY_COMPLETED',
        true,
        `Exchange plate "${plate.id}" already executed its one-time handoff.`
      );
    }
    if (plate.isJointControlGate || plate.toOrder === 6) {
      return this._rejectHandoff(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        'Final custody change (04:55 -> 05:02) requires accepting the gate call into joint control.'
      );
    }
    if (this._core.activeLegOrder !== plate.fromOrder) {
      return this._rejectHandoff(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        `Cannot execute "${plate.id}" (leg ${plate.fromOrder}->${plate.toOrder}) while active leg is ${this._core.activeLegOrder}.`
      );
    }
    if (request.actingCommandId && request.actingCommandId !== plate.fromCommandId) {
      return this._rejectHandoff(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        `Command "${request.actingCommandId}" is not authorized to hand off on "${plate.id}".`
      );
    }
    if (request.actingTeam !== undefined && !this._alliedTeams.has(request.actingTeam)) {
      return this._rejectHandoff(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        `Team ${request.actingTeam} is not authorized to execute relay handoff "${plate.id}".`
      );
    }

    const outgoing = this._units.get(request.outgoingCarrierUnitId);
    if (
      !outgoing ||
      outgoing.hp <= 0 ||
      this._core.state !== 'carried' ||
      this._core.carrierUnitId !== outgoing.id ||
      outgoing.factionId !== plate.fromCommandId
    ) {
      return this._rejectHandoff(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        `Unit ${request.outgoingCarrierUnitId} is not the authorized active carrier for "${plate.id}".`
      );
    }

    const maxRange = request.maxRange ?? plate.radius;
    if (dist2D(outgoing.x, outgoing.z, plate.x, plate.z) > maxRange) {
      return this._rejectHandoff(
        'OUT_OF_RANGE',
        false,
        `Carrier "${outgoing.callsign}" has not reached "${plate.label}".`
      );
    }

    const fromLeg = getRelayLegSpec(plate.fromOrder);
    const toLeg = getRelayLegSpec(plate.toOrder);
    const usedOutgoingSubstitute = outgoing.type !== fromLeg.carrierUnitType;

    let receiver: MutableRelayUnit | null = null;
    let freshReplacementSpawned = false;

    if (request.incomingReceiverUnitId !== undefined && !request.spawnDesignatedReplacement) {
      const candidate = this._units.get(request.incomingReceiverUnitId);
      if (!candidate) {
        return this._rejectHandoff(
          'UNIT_NOT_FOUND_OR_DEAD',
          false,
          `Receiver unit ${request.incomingReceiverUnitId} not found.`
        );
      }
      const elig = evaluateCoreCarrierEligibility(cloneUnit(candidate));
      if (!elig.eligible) {
        return this._rejectHandoff(
          elig.code ?? 'TRANSPORT_BYPASS_FORBIDDEN',
          false,
          elig.reason ?? 'Receiver ineligible.'
        );
      }
      if (candidate.factionId !== plate.toCommandId) {
        return this._rejectHandoff(
          'UNAUTHORIZED_RELAY_ORDER',
          false,
          `Receiver "${candidate.callsign}" (${candidate.factionId}) does not belong to incoming command "${plate.toCommandId}".`
        );
      }
      if (dist2D(candidate.x, candidate.z, plate.x, plate.z) > maxRange) {
        return this._rejectHandoff(
          'OUT_OF_RANGE',
          false,
          `Receiver "${candidate.callsign}" is outside exchange plate "${plate.label}".`
        );
      }
      if (candidate.type !== plate.incomingUnitType) {
        // Bringing a substitute onto the plate steps a fresh designated unit onto the plate for the handover.
        receiver = this._spawnDesignatedUnitAt(
          plate.toCommandId as CampaignCommandId,
          plate.incomingUnitType,
          plate.incomingDisplayName,
          plate.x,
          plate.z,
          plate.coord
        );
        freshReplacementSpawned = true;
      } else {
        receiver = candidate;
      }
    } else {
      receiver = this._spawnDesignatedUnitAt(
        plate.toCommandId as CampaignCommandId,
        plate.incomingUnitType,
        plate.incomingDisplayName,
        plate.x,
        plate.z,
        plate.coord
      );
      freshReplacementSpawned = true;
    }

    const record = this._commitCustodyTransfer(
      plate,
      toLeg,
      outgoing,
      receiver,
      usedOutgoingSubstitute,
      freshReplacementSpawned
    );
    return {
      ok: true,
      code: null,
      reason: null,
      alreadyCompleted: false,
      handoff: record,
      receiverUnit: cloneUnit(receiver),
      freshReplacementSpawned,
      coreCount: 1,
      core: this.getCoreState(),
    };
  }

  /**
   * Final custody change (`04:55` -> `05:02`): accepts the gate call and transfers the
   * final Ironbloom K-9 Striker into joint control strictly ONCE.
   * - In Ironbloom, preserves the player's existing selection (`selectionPreserved: true`).
   * - In all other commands, selects the joint K-9 Striker (`selectedUnitIds: [striker.id]`).
   * - NEVER automatically docks the Bell; waits for `issueExplicitDockOrder`.
   */
  acceptGateCallForJointControl(request: CoreJointControlRequest = {}): CoreJointControlResult {
    if (this._missionOutcome !== 'in_progress') {
      return this._rejectJointControl('MISSION_ALREADY_ENDED', false, 'Mission has already ended.');
    }
    if (this._jointControl.granted) {
      return this._rejectJointControl(
        'HANDOFF_ALREADY_COMPLETED',
        true,
        'Final K-9 Striker has already been transferred into joint control once.'
      );
    }
    if (request.actingTeam !== undefined && !this._alliedTeams.has(request.actingTeam)) {
      return this._rejectJointControl(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        `Team ${request.actingTeam} is not authorized to accept the joint gate call.`
      );
    }
    const gatePlate = this._findJointGatePlate();
    if (!gatePlate) {
      return this._rejectJointControl('UNAUTHORIZED_RELAY_ORDER', false, 'No joint control gate plate configured.');
    }
    if (this._core.activeLegOrder !== 5 || this._core.state !== 'carried' || this._core.carrierUnitId === null) {
      return this._rejectJointControl(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        `Joint control gate call requires Leg 5 (Ironbloom) carrying ${ORIGINAL_CORE_ID}.`
      );
    }
    const carrierId = request.carrierUnitId ?? this._core.carrierUnitId;
    if (carrierId !== this._core.carrierUnitId) {
      return this._rejectJointControl(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        `Unit ${carrierId} is not the active Ironbloom Bell carrier.`
      );
    }
    const carrier = this._units.get(carrierId);
    if (!carrier || carrier.hp <= 0 || carrier.factionId !== 'ironbloom') {
      return this._rejectJointControl(
        'UNAUTHORIZED_RELAY_ORDER',
        false,
        'Only a living Ironbloom carrier can hand the Bell over at the west gate.'
      );
    }
    if (
      dist2D(carrier.x, carrier.z, gatePlate.x, gatePlate.z) >
      Math.max(gatePlate.radius, this._dockingLine.arrivalRadius)
    ) {
      return this._rejectJointControl(
        'OUT_OF_RANGE',
        false,
        `Carrier "${carrier.callsign}" has not reached the west gate white line.`
      );
    }

    const fromLeg = getRelayLegSpec(5);
    const toLeg = getRelayLegSpec(6);
    const usedOutgoingSubstitute = carrier.type !== fromLeg.carrierUnitType;
    let striker: MutableRelayUnit = carrier;
    let freshReplacementSpawned = false;

    if (usedOutgoingSubstitute) {
      striker = this._spawnDesignatedUnitAt(
        'ironbloom',
        toLeg.carrierUnitType,
        toLeg.carrierDisplayName,
        this._dockingLine.whiteLineX,
        this._dockingLine.whiteLineZ,
        this._dockingLine.whiteLineCoord
      );
      freshReplacementSpawned = true;
    }

    striker.team = this.playerTeam;
    striker.jointControlActive = true;

    this._commitCustodyTransfer(gatePlate, toLeg, carrier, striker, usedOutgoingSubstitute, freshReplacementSpawned);

    const effectiveCommand = request.playerCommandId ?? this.playerCommandId;
    const existingSelection = [...(request.currentSelectionIds ?? [])];
    const keepSelection = effectiveCommand === 'ironbloom';
    const nextSelection = keepSelection ? existingSelection : [striker.id];

    this._jointControl.granted = true;
    this._jointControl.transferCount += 1;
    this._jointControl.gateCallPending = false;
    this._jointControl.strikerUnitId = striker.id;
    this._jointControl.acceptedByCommandId = effectiveCommand;
    this._jointControl.grantedAtTick = this._simTick;
    this._jointControl.selectedUnitIds = nextSelection;
    this._jointControl.selectionPreserved = keepSelection;

    this._refreshGateAndWhiteLineState();

    this._emit('core.joint_control_granted', `Final ${striker.displayName} entered joint control once.`, {
      strikerUnitId: striker.id,
      acceptedByCommandId: effectiveCommand,
      selectionPreserved: keepSelection,
      selectedUnitIds: [...nextSelection],
      freshReplacementSpawned,
    });

    return {
      ok: true,
      code: null,
      reason: null,
      alreadyGranted: false,
      strikerUnit: cloneUnit(striker),
      freshReplacementSpawned,
      jointControl: this.getJointControlState(),
      docking: this.getDockingState(),
      coreCount: 1,
      core: this.getCoreState(),
    };
  }

  /**
   * Records non-docking actions at the white line (inspecting a passenger, panning to the gate,
   * or selecting the clerk) — strictly keeps the Striker on the near side without docking.
   */
  recordNonDockingInteraction(kind: 'inspect_passenger' | 'pan_gate' | 'select_clerk'): CoreDockingState {
    this._docking.nonDockingInteractionCount += 1;
    void kind;
    return this.getDockingState();
  }

  /**
   * Commits the irreversible final docking of the Bell into the Joint Yard socket ONLY upon an
   * explicit player docking/return order. Never triggered automatically by arrival or ticks.
   */
  issueExplicitDockOrder(request: CoreExplicitDockOrderRequest): CoreExplicitDockOrderResult {
    if (this._docking.docked || this._core.state === 'docked') {
      return this._rejectDock('ALREADY_DOCKED', 'Original Core is already docked in the Joint Yard.');
    }
    if (this._missionOutcome !== 'in_progress') {
      return this._rejectDock('MISSION_ALREADY_ENDED', 'Mission has already ended.');
    }
    if (!request.explicitReturnOrder) {
      return this._rejectDock(
        'UNAUTHORIZED_RELAY_ORDER',
        'Docking at the white line requires an explicit player return/docking order.'
      );
    }
    if (!this._jointControl.granted || this._core.activeLegOrder !== 6) {
      return this._rejectDock(
        'UNAUTHORIZED_RELAY_ORDER',
        'Explicit docking is only available after the final K-9 Striker enters joint control.'
      );
    }
    if (request.team !== this.playerTeam) {
      return this._rejectDock(
        'UNAUTHORIZED_RELAY_ORDER',
        `Team ${request.team} is not authorized to issue the final docking order.`
      );
    }
    if (
      request.unitId !== this._jointControl.strikerUnitId ||
      this._core.carrierUnitId !== request.unitId ||
      this._core.state !== 'carried'
    ) {
      return this._rejectDock(
        'UNAUTHORIZED_RELAY_ORDER',
        `Unit ${request.unitId} is not the joint-control K-9 Striker carrying ${ORIGINAL_CORE_ID}.`
      );
    }

    const striker = this._units.get(request.unitId);
    if (!striker || striker.hp <= 0) {
      return this._rejectDock('UNIT_NOT_FOUND_OR_DEAD', 'Joint-control K-9 Striker is unavailable.');
    }

    const distToLine = dist2D(striker.x, striker.z, this._dockingLine.whiteLineX, this._dockingLine.whiteLineZ);
    const distToYard = dist2D(striker.x, striker.z, this._dockingLine.yardX, this._dockingLine.yardZ);
    if (Math.min(distToLine, distToYard) > this._dockingLine.explicitOrderRadius) {
      return this._rejectDock(
        'DOCKING_NOT_READY',
        'Joint-control K-9 Striker must reach the white line before docking.'
      );
    }

    striker.x = this._dockingLine.yardX;
    striker.z = this._dockingLine.yardZ;
    striker.coord = this._dockingLine.yardCoord;
    this._clearCarrierModifiers(striker);

    const yardTile = worldToTile(this._dockingLine.yardX, this._dockingLine.yardZ, this._terrainProbe);
    this._core.state = 'docked';
    this._core.carrierUnitId = null;
    this._core.carrierTeam = null;
    this._core.x = this._dockingLine.yardX;
    this._core.z = this._dockingLine.yardZ;
    this._core.tx = yardTile.tx;
    this._core.tz = yardTile.tz;
    this._core.coord = this._dockingLine.yardCoord;

    this._docking.atWhiteLine = true;
    this._docking.awaitingExplicitOrder = false;
    this._docking.docked = true;
    this._docking.dockedAtTick = this._simTick;
    this._docking.dockingUnitId = striker.id;
    this._docking.irreversible = true;
    this._completedLegOrders.add(6);
    this._missionOutcome = 'victory_docked';

    this._emit('core.docked_explicit', `Explicit docking order committed for ${ORIGINAL_CORE_ID}.`, {
      unitId: striker.id,
      yardCoord: this._dockingLine.yardCoord,
      dockedAtTick: this._simTick,
    });
    this._eventBus?.publish(
      'order.docking_committed',
      {
        endingId: CAMPAIGN_ENDING_ID,
        carrierUnitId: striker.id,
        coreId: ORIGINAL_CORE_ID,
      },
      { simTick: this._simTick, simSec: this._simMs / 1000 }
    );

    return {
      ok: true,
      code: null,
      reason: null,
      docked: true,
      docking: this.getDockingState(),
      missionOutcome: this._missionOutcome,
      core: this.getCoreState(),
    };
  }

  // ---------------------------------------------------------------------------
  // Deterministic Simulation Step & Environmental Sync
  // ---------------------------------------------------------------------------

  /**
   * Advances simulation tick, validates live carrier condition (forcing drop on death/incapacitation),
   * checks environmental drop hazards against `#339` dynamic terrain, tracks enemy exit departures,
   * and updates white-line arrival status (NEVER auto-docking!).
   */
  step(dt = CAMPAIGN_SIM_DT): void {
    const stepMs =
      !Number.isFinite(dt) || dt <= 0 || Math.abs(dt - CAMPAIGN_SIM_DT) < 1e-9
        ? CAMPAIGN_SIM_STEP_MS
        : Math.max(1, Math.round(dt * 1000));
    this._simTick += 1;
    this._simMs += stepMs;

    if (this._missionOutcome !== 'in_progress') return;

    if (
      (this._core.state === 'carried' || this._core.state === 'stolen_by_enemy') &&
      this._core.carrierUnitId !== null
    ) {
      const carrier = this._units.get(this._core.carrierUnitId);
      const elig = evaluateCoreCarrierEligibility(carrier ? cloneUnit(carrier) : null);
      if (!elig.eligible) {
        this._executeDropInternal(carrier ?? null, elig.reason ?? 'carrier_invalidated');
      } else if (this._core.state === 'stolen_by_enemy') {
        this._checkEnemyExitDeparture();
      } else {
        this._refreshGateAndWhiteLineState();
      }
    }

    if (this._core.state === 'dropped') {
      this.syncEnvironmentalHazards();
    }
  }

  /**
   * Re-checks a dropped Bell against live `#339` terrain hazards (e.g. a shutter beginning to
   * close, flood rising, or bridge collapsing after an earlier drop) and relocates it safely.
   */
  syncEnvironmentalHazards(): CoreEnvironmentalRecoveryResult | null {
    if (this._core.state !== 'dropped' || !this._terrainProbe) return null;
    const recovery = resolveEnvironmentalDropRecovery(
      { x: this._core.x, z: this._core.z },
      this._core.lastDropLocation,
      this._core.lastDropLocation,
      this._terrainProbe,
      this._core.coord
    );
    if (!recovery.relocated) return null;

    this._applyDropLocation(recovery.toLocation, recovery.reason);
    this._recordEnvironmentalRecovery(recovery, 'hazard_tick');
    return recovery;
  }

  // ---------------------------------------------------------------------------
  // Deterministic Save / Reload & Canonical State Hashing
  // ---------------------------------------------------------------------------

  serializeState(): CoreRelaySnapshot {
    return {
      schemaVersion: CORE_RELAY_SCHEMA_VERSION,
      scenarioId: this.scenarioId,
      playerCommandId: this.playerCommandId,
      playerTeam: this.playerTeam,
      alliedTeams: [...this._alliedTeams].sort((a, b) => a - b),
      simTick: this._simTick,
      simMs: this._simMs,
      missionOutcome: this._missionOutcome,
      defeatReason: this._defeatReason,
      departedExitId: this._departedExitId,
      core: this.getCoreState(),
      completedLegOrders: [...this._completedLegOrders].sort((a, b) => a - b),
      completedHandoffPlateIds: [...this._completedHandoffPlateIds].sort(),
      handoffHistory: this.getHandoffHistory(),
      jointControl: this.getJointControlState(),
      docking: this.getDockingState(),
      units: this.getUnits(),
      nextSyntheticUnitId: this._nextSyntheticUnitId,
      environmentalRecoveries: this.getEnvironmentalRecoveries(),
      rejectedActionsCount: this._rejectedActionsCount,
    };
  }

  restoreState(snapshot: CoreRelaySnapshot): boolean {
    if (!snapshot || snapshot.schemaVersion !== CORE_RELAY_SCHEMA_VERSION) return false;
    if (snapshot.core.coreId !== ORIGINAL_CORE_ID) return false;

    this._alliedTeams.clear();
    for (const t of snapshot.alliedTeams) this._alliedTeams.add(t);

    this._simTick = snapshot.simTick;
    this._simMs = snapshot.simMs;
    this._missionOutcome = snapshot.missionOutcome;
    this._defeatReason = snapshot.defeatReason;
    this._departedExitId = snapshot.departedExitId;
    this._nextSyntheticUnitId = snapshot.nextSyntheticUnitId;
    this._rejectedActionsCount = snapshot.rejectedActionsCount;

    this._core = {
      state: snapshot.core.state,
      activeLegOrder: snapshot.core.activeLegOrder,
      custodyCommandId: snapshot.core.custodyCommandId,
      carrierUnitId: snapshot.core.carrierUnitId,
      carrierTeam: snapshot.core.carrierTeam,
      carryingAsSubstitute: snapshot.core.carryingAsSubstitute,
      x: snapshot.core.x,
      z: snapshot.core.z,
      tx: snapshot.core.tx,
      tz: snapshot.core.tz,
      coord: snapshot.core.coord,
      beaconExposed: snapshot.core.beaconExposed,
      beaconVisibleToAllTeams: snapshot.core.beaconVisibleToAllTeams,
      dropCount: snapshot.core.dropCount,
      recoveryCount: snapshot.core.recoveryCount,
      interceptionCount: snapshot.core.interceptionCount,
      lastDropLocation: snapshot.core.lastDropLocation ? { ...snapshot.core.lastDropLocation } : null,
      lastRecoveryReason: snapshot.core.lastRecoveryReason,
      activeEnemyExitId: snapshot.core.activeEnemyExitId,
    };

    this._completedLegOrders = new Set(snapshot.completedLegOrders);
    this._completedHandoffPlateIds = new Set(snapshot.completedHandoffPlateIds);
    this._handoffHistory = snapshot.handoffHistory.map((h) => ({ ...h }));
    this._jointControl = {
      ...snapshot.jointControl,
      selectedUnitIds: [...snapshot.jointControl.selectedUnitIds],
    };
    this._docking = { ...snapshot.docking };
    this._environmentalRecoveries = snapshot.environmentalRecoveries.map((r) => ({
      ...r,
      fromTile: { ...r.fromTile },
      toLocation: { ...r.toLocation },
    }));

    this._units.clear();
    for (const u of snapshot.units) {
      this._units.set(u.id, {
        ...u,
        carryingUnitIds: [...u.carryingUnitIds],
        lastStandablePos: u.lastStandablePos ? { ...u.lastStandablePos } : null,
        lastPermanentGroundPos: u.lastPermanentGroundPos ? { ...u.lastPermanentGroundPos } : null,
      });
    }

    return true;
  }

  computeStateHash(): string {
    return computeCanonicalHash(this.serializeState());
  }

  // ---------------------------------------------------------------------------
  // Runtime Invariant Auditor
  // ---------------------------------------------------------------------------

  auditInvariants(): CoreRelayInvariantReport {
    const violations: CoreRelayInvariantViolation[] = [];
    const carriers = [...this._units.values()].filter((u) => u.carryingCoreId !== null);

    if (carriers.length > 1) {
      violations.push({
        code: 'CORE_SINGLETON_VIOLATED',
        message: `Expected at most 1 Bell carrier, found ${carriers.length}.`,
      });
    }

    const activeCarried = this._core.state === 'carried' || this._core.state === 'stolen_by_enemy';
    if (activeCarried) {
      const carrier = this._core.carrierUnitId !== null ? this._units.get(this._core.carrierUnitId) : null;
      if (!carrier || carrier.carryingCoreId !== ORIGINAL_CORE_ID) {
        violations.push({
          code: 'CARRIER_SYNC_MISMATCH',
          message: `Core carrierUnitId=${this._core.carrierUnitId} is not synchronized with unit carryingCoreId.`,
        });
      } else {
        if (
          !carrier.beaconExposed ||
          !this._core.beaconExposed ||
          carrier.stealthed ||
          carrier.cloaked ||
          carrier.concealed
        ) {
          violations.push({
            code: 'CARRIER_BEACON_HIDDEN',
            message: `Carrier "${carrier.callsign}" has hidden beacon or active stealth.`,
          });
        }
        const expectedSpeed = round3(carrier.baseSpeed * CORE_RELAY_CARRIER_SPEED_MULT);
        if (Math.abs(carrier.effectiveSpeed - expectedSpeed) > 1e-3) {
          violations.push({
            code: 'CARRIER_SPEED_NOT_REDUCED',
            message: `Carrier "${carrier.callsign}" speed=${carrier.effectiveSpeed} != expected ${expectedSpeed}.`,
          });
        }
        if (!evaluateCoreCarrierEligibility(cloneUnit(carrier)).eligible) {
          violations.push({
            code: 'CARRIER_TRANSPORT_BYPASS',
            message: `Carrier "${carrier.callsign}" violates Bell transport/eligibility bans.`,
          });
        }
      }
    } else if (carriers.length !== 0) {
      violations.push({
        code: 'CARRIER_SYNC_MISMATCH',
        message: `Core state "${this._core.state}" has unexpected carrier flag on unit ${carriers[0].id}.`,
      });
    }

    const seenPlates = new Set<string>();
    for (const h of this._handoffHistory) {
      if (seenPlates.has(h.plateId)) {
        violations.push({
          code: 'DUPLICATE_HANDOFF_RECORDED',
          message: `Duplicate handoff recorded for plate "${h.plateId}".`,
        });
      }
      seenPlates.add(h.plateId);
    }

    if (this._jointControl.transferCount > 1) {
      violations.push({
        code: 'JOINT_CONTROL_MULTIPLE_TRANSFERS',
        message: `Joint control transferred ${this._jointControl.transferCount} times (must be <= 1).`,
      });
    }

    const bonuses = this.getCampaignSocketBonuses(this.playerTeam);
    if (
      bonuses.industrialOverdrive ||
      bonuses.apexProtocol ||
      bonuses.singularitySupercharge ||
      bonuses.ascendanceCountdownActive
    ) {
      violations.push({
        code: 'EARLY_SOCKET_BONUS_ACTIVE',
        message: 'Modern skirmish Core socket bonuses must remain disabled during campaign play.',
      });
    }

    if (this._core.state === 'dropped' && this._terrainProbe) {
      const tile = worldToTile(this._core.x, this._core.z, this._terrainProbe);
      if (!isTileSafeDropTarget(tile.tx, tile.tz, this._terrainProbe)) {
        violations.push({
          code: 'DROPPED_ON_HAZARD_TILE',
          message: `Dropped Bell sits on unsafe/hazard tile (${tile.tx},${tile.tz}).`,
        });
      }
    }

    if (this._docking.docked && (!this._jointControl.granted || this._docking.dockedAtTick === null)) {
      violations.push({
        code: 'AUTO_DOCKED_WITHOUT_ORDER',
        message: 'Core docked without joint control and explicit docking order.',
      });
    }

    return { ok: violations.length === 0, coreCount: 1, violations };
  }

  // ---------------------------------------------------------------------------
  // Internal Helpers
  // ---------------------------------------------------------------------------

  private _isGroundPointStandable(x: number, z: number): boolean {
    if (!this._terrainProbe) return true;
    const t = worldToTile(x, z, this._terrainProbe);
    return isTileSafeDropTarget(t.tx, t.tz, this._terrainProbe);
  }

  private _isEnemyUnit(unit: MutableRelayUnit): boolean {
    return unit.factionId === 'enemy' || !this._alliedTeams.has(unit.team);
  }

  private _isUnitAuthorizedForActiveLeg(unit: MutableRelayUnit): boolean {
    if (this._core.custodyCommandId === 'joint') {
      return unit.factionId === 'joint' || unit.factionId === 'ironbloom' || unit.team === this.playerTeam;
    }
    return unit.factionId === this._core.custodyCommandId;
  }

  private _bindCarrier(unit: MutableRelayUnit, isEnemy: boolean, isSubstitute: boolean): void {
    unit.carryingCoreId = ORIGINAL_CORE_ID;
    unit.effectiveSpeed = round3(unit.baseSpeed * CORE_RELAY_CARRIER_SPEED_MULT);
    unit.stealthed = false;
    unit.cloaked = false;
    unit.concealed = false;
    unit.stealthBlocked = true;
    unit.canBoardTransport = false;
    unit.beaconExposed = true;

    const tile = worldToTile(unit.x, unit.z, this._terrainProbe);
    this._core.state = isEnemy ? 'stolen_by_enemy' : 'carried';
    this._core.carrierUnitId = unit.id;
    this._core.carrierTeam = unit.team;
    this._core.carryingAsSubstitute = isSubstitute;
    this._core.x = unit.x;
    this._core.z = unit.z;
    this._core.tx = tile.tx;
    this._core.tz = tile.tz;
    if (unit.coord) this._core.coord = unit.coord;
    this._core.beaconExposed = true;
    this._core.beaconVisibleToAllTeams = true;
  }

  private _clearCarrierModifiers(unit: MutableRelayUnit): void {
    unit.carryingCoreId = null;
    unit.effectiveSpeed = unit.baseSpeed;
    unit.stealthBlocked = false;
    unit.canBoardTransport = true;
    unit.beaconExposed = false;
  }

  private _executeDropInternal(carrier: MutableRelayUnit | null, reason: string): CoreDropResult {
    const wasEnemySteal = this._core.state === 'stolen_by_enemy';
    const formerCarrierId = carrier?.id ?? this._core.carrierUnitId;
    const rawPos: CoreWorldPoint = { x: carrier?.x ?? this._core.x, z: carrier?.z ?? this._core.z };
    const recovery = resolveEnvironmentalDropRecovery(
      rawPos,
      carrier?.lastStandablePos ?? this._core.lastDropLocation,
      carrier?.lastPermanentGroundPos ?? carrier?.lastStandablePos ?? this._core.lastDropLocation,
      this._terrainProbe,
      carrier?.coord ?? this._core.coord
    );

    if (carrier) {
      this._clearCarrierModifiers(carrier);
    }

    this._core.state = 'dropped';
    this._core.carrierUnitId = null;
    this._core.carrierTeam = null;
    this._core.carryingAsSubstitute = false;
    this._core.activeEnemyExitId = null;
    this._core.beaconExposed = true;
    this._core.beaconVisibleToAllTeams = true;
    this._core.dropCount += 1;
    this._applyDropLocation(recovery.toLocation, recovery.relocated ? recovery.reason : reason);

    if (wasEnemySteal) {
      this._core.interceptionCount += 1;
      this._emit(
        'core.enemy_intercepted',
        `Intercepted enemy carrier before exit; ${ORIGINAL_CORE_ID} dropped safely.`,
        {
          formerCarrierId,
          dropLocation: { ...recovery.toLocation },
          reason,
        }
      );
    } else {
      this._emit(
        'core.dropped',
        `${ORIGINAL_CORE_ID} dropped (${reason}) at (${recovery.toLocation.tx},${recovery.toLocation.tz}).`,
        {
          formerCarrierId,
          dropLocation: { ...recovery.toLocation },
          reason,
        }
      );
    }

    if (recovery.relocated) {
      this._recordEnvironmentalRecovery(recovery, 'carrier_drop');
    }

    return {
      ok: true,
      code: null,
      reason: null,
      core: this.getCoreState(),
      formerCarrierId,
      dropLocation: { ...recovery.toLocation },
      environmentalRecovery: recovery,
      wasEnemyIntercept: wasEnemySteal,
    };
  }

  private _applyDropLocation(loc: CoreSafeLocation, reason: string): void {
    this._core.x = loc.x;
    this._core.z = loc.z;
    this._core.tx = loc.tx;
    this._core.tz = loc.tz;
    if (loc.coord) this._core.coord = loc.coord;
    this._core.lastDropLocation = { ...loc };
    this._core.lastRecoveryReason = reason;
  }

  private _recordEnvironmentalRecovery(
    recovery: CoreEnvironmentalRecoveryResult,
    trigger: 'carrier_drop' | 'hazard_tick'
  ): void {
    const record: CoreEnvironmentalRecoveryRecord = {
      ...recovery,
      fromTile: { ...recovery.fromTile },
      toLocation: { ...recovery.toLocation },
      simTick: this._simTick,
      trigger,
    };
    this._environmentalRecoveries.push(record);
    this._emit('core.environmental_recovery', recovery.reason, {
      hazardKind: recovery.hazardKind,
      recoveryKind: recovery.recoveryKind,
      featureId: recovery.featureId,
      fromTile: record.fromTile,
      toLocation: record.toLocation,
      trigger,
    });
  }

  private _spawnDesignatedUnitAt(
    factionId: CampaignCommandId,
    unitType: string,
    displayName: string,
    x: number,
    z: number,
    coord: SurveyGridCoord
  ): MutableRelayUnit {
    const id = this._nextSyntheticUnitId++;
    const team = this._factionTeams.get(factionId) ?? this.playerTeam;
    this.registerUnit({
      id,
      callsign: `${displayName} (Relief #${id})`,
      type: unitType,
      displayName,
      team,
      factionId,
      x,
      z,
      coord,
      hp: 180,
      maxHp: 180,
      baseSpeed: 6.0,
    });
    return this._units.get(id)!;
  }

  private _commitCustodyTransfer(
    plate: CoreRelayExchangePlateSpec,
    toLeg: CanonicalRelayLegSpec,
    outgoing: MutableRelayUnit,
    receiver: MutableRelayUnit,
    usedOutgoingSubstitute: boolean,
    freshReplacementSpawned: boolean
  ): CoreRelayHandoffRecord {
    if (outgoing.id !== receiver.id) {
      this._clearCarrierModifiers(outgoing);
    }
    this._bindCarrier(receiver, false, false);

    this._completedLegOrders.add(plate.fromOrder);
    this._completedHandoffPlateIds.add(plate.id);
    this._core.activeLegOrder = plate.toOrder;
    this._core.custodyCommandId = plate.toCommandId;

    const record: CoreRelayHandoffRecord = {
      seq: this._handoffHistory.length + 1,
      plateId: plate.id,
      fromOrder: plate.fromOrder,
      toOrder: plate.toOrder,
      localTime: toLeg.localTime,
      fromCommandId: plate.fromCommandId,
      toCommandId: plate.toCommandId,
      outgoingUnitId: outgoing.id,
      outgoingUnitType: outgoing.type,
      usedOutgoingSubstitute,
      receiverUnitId: receiver.id,
      receiverUnitType: receiver.type,
      receiverDisplayName: receiver.displayName,
      freshReplacementSpawned,
      completedAtTick: this._simTick,
      plateCoord: plate.coord,
    };
    this._handoffHistory.push(record);

    this._emit('core.handoff_completed', `Custody passed on ${plate.label} at ${toLeg.localTime}.`, {
      plateId: plate.id,
      fromCommandId: plate.fromCommandId,
      toCommandId: plate.toCommandId,
      outgoingUnitId: outgoing.id,
      receiverUnitId: receiver.id,
      usedOutgoingSubstitute,
      freshReplacementSpawned,
      coreCount: 1,
    });
    this._eventBus?.publish(
      'scripted.relay_handoff',
      {
        handoffOrder: plate.toOrder,
        fromCommandId: plate.fromCommandId,
        toCommandId: plate.toCommandId,
        carrierUnitType: receiver.type,
        plateCoord: plate.coord,
        coreRecovered: this._core.recoveryCount > 0,
      },
      { simTick: this._simTick, simSec: this._simMs / 1000 }
    );
    return record;
  }

  private _findJointGatePlate(): CoreRelayExchangePlateSpec | undefined {
    for (const id of this._plateOrder) {
      const p = this._plates.get(id)!;
      if (p.isJointControlGate || p.toOrder === 6) return p;
    }
    return undefined;
  }

  private _refreshGateAndWhiteLineState(): void {
    if (this._core.state !== 'carried' || this._core.carrierUnitId === null) return;
    const carrier = this._units.get(this._core.carrierUnitId);
    if (!carrier) return;

    const gatePlate = this._findJointGatePlate();
    if (this._core.activeLegOrder === 5 && !this._jointControl.granted && gatePlate) {
      const dGate = dist2D(carrier.x, carrier.z, gatePlate.x, gatePlate.z);
      this._jointControl.gateCallPending = dGate <= Math.max(gatePlate.radius, this._dockingLine.arrivalRadius);
    }

    if (this._core.activeLegOrder === 6 && this._jointControl.granted && !this._docking.docked) {
      const dLine = dist2D(carrier.x, carrier.z, this._dockingLine.whiteLineX, this._dockingLine.whiteLineZ);
      const dYard = dist2D(carrier.x, carrier.z, this._dockingLine.yardX, this._dockingLine.yardZ);
      const arrived = Math.min(dLine, dYard) <= this._dockingLine.arrivalRadius;
      if (arrived && !this._docking.atWhiteLine) {
        this._docking.atWhiteLine = true;
        this._docking.awaitingExplicitOrder = true;
        this._emit(
          'core.arrived_white_line',
          `Joint K-9 Striker halted at the white line (${this._dockingLine.whiteLineCoord}) awaiting explicit docking order.`,
          { unitId: carrier.id, coord: this._dockingLine.whiteLineCoord }
        );
      } else if (arrived) {
        this._docking.awaitingExplicitOrder = true;
      }
    }
  }

  private _findNearestEnemyExit(x: number, z: number): CoreEnemyExitSpec | null {
    let best: CoreEnemyExitSpec | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const exit of this._enemyExits) {
      if (exit.legOrder !== undefined && exit.legOrder !== this._core.activeLegOrder) continue;
      const d = dist2D(x, z, exit.x, exit.z);
      if (d < bestDist) {
        bestDist = d;
        best = exit;
      }
    }
    if (best) return best;
    for (const exit of this._enemyExits) {
      const d = dist2D(x, z, exit.x, exit.z);
      if (d < bestDist) {
        bestDist = d;
        best = exit;
      }
    }
    return best;
  }

  private _checkEnemyExitDeparture(): boolean {
    if (this._core.state !== 'stolen_by_enemy') return false;
    for (const exit of this._enemyExits) {
      if (dist2D(this._core.x, this._core.z, exit.x, exit.z) <= exit.radius) {
        this._core.state = 'departed_enemy_exit';
        this._core.activeEnemyExitId = exit.id;
        this._missionOutcome = 'defeat_enemy_exit';
        this._defeatReason = `enemy_departed_marked_exit:${exit.id}`;
        this._departedExitId = exit.id;
        this._emit(
          'core.departed_enemy_exit',
          `Enemy escaped with ${ORIGINAL_CORE_ID} via ${exit.label} (${exit.coord}).`,
          {
            exitId: exit.id,
            exitCoord: exit.coord,
            carrierUnitId: this._core.carrierUnitId,
          }
        );
        this._eventBus?.publish(
          'completion.mission_finished',
          {
            missionId: this.scenarioId,
            outcome: 'defeat',
            difficulty: 'standard',
            reason: this._defeatReason,
          },
          { simTick: this._simTick, simSec: this._simMs / 1000 }
        );
        return true;
      }
    }
    return false;
  }

  private _noDropResult(ok: boolean, code: CoreRelayErrorCode | null, reason: string | null): CoreDropResult {
    return {
      ok,
      code,
      reason,
      core: this.getCoreState(),
      formerCarrierId: null,
      dropLocation: null,
      environmentalRecovery: null,
      wasEnemyIntercept: false,
    };
  }

  private _dropIfCarrier(unit: MutableRelayUnit, reason: string): CoreDropResult {
    const carrying =
      this._core.carrierUnitId === unit.id &&
      (this._core.state === 'carried' || this._core.state === 'stolen_by_enemy');
    return carrying ? this._executeDropInternal(unit, reason) : this._noDropResult(true, null, null);
  }

  private _emit(kind: CoreRelayEventKind, summary: string, details: Readonly<Record<string, unknown>>): void {
    const nextSeq = this._eventSeq + 1;
    this._eventSeq = nextSeq;
    this._events.push({ seq: nextSeq, simTick: this._simTick, kind, summary, details });
  }

  private _recordRejection(
    code: CoreRelayErrorCode,
    reason: string,
    details: Readonly<Record<string, unknown>> = {}
  ): void {
    this._rejectedActionsCount += 1;
    this._emit('core.order_rejected', reason, { code, ...details });
  }

  private _rejectAction(
    code: CoreRelayErrorCode,
    reason: string,
    details: Readonly<Record<string, unknown>> = {}
  ): CoreRelayActionResult {
    this._recordRejection(code, reason, details);
    return { ok: false, code, reason, core: this.getCoreState() };
  }

  private _rejectPickup(
    code: CoreRelayErrorCode,
    bypassCategory: CoreTransportBypassCategory | null,
    reason: string
  ): CorePickupResult {
    this._recordRejection(code, reason, bypassCategory ? { bypassCategory } : {});
    return {
      ok: false,
      code,
      reason,
      core: this.getCoreState(),
      carrier: null,
      isSubstitute: false,
      isEnemySteal: false,
      bypassCategory,
    };
  }

  private _rejectHandoff(code: CoreRelayErrorCode, alreadyCompleted: boolean, reason: string): CoreRelayHandoffResult {
    this._recordRejection(code, reason, { alreadyCompleted });
    return {
      ok: false,
      code,
      reason,
      alreadyCompleted,
      handoff: null,
      receiverUnit: null,
      freshReplacementSpawned: false,
      coreCount: 1,
      core: this.getCoreState(),
    };
  }

  private _rejectJointControl(
    code: CoreRelayErrorCode,
    alreadyGranted: boolean,
    reason: string
  ): CoreJointControlResult {
    this._recordRejection(code, reason, { alreadyGranted });
    return {
      ok: false,
      code,
      reason,
      alreadyGranted,
      strikerUnit: null,
      freshReplacementSpawned: false,
      jointControl: this.getJointControlState(),
      docking: this.getDockingState(),
      coreCount: 1,
      core: this.getCoreState(),
    };
  }

  private _rejectDock(code: CoreRelayErrorCode, reason: string): CoreExplicitDockOrderResult {
    this._recordRejection(code, reason);
    return {
      ok: false,
      code,
      reason,
      docked: this._docking.docked,
      docking: this.getDockingState(),
      missionOutcome: this._missionOutcome,
      core: this.getCoreState(),
    };
  }
}
