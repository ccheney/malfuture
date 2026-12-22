/**
 * Deterministic Campaign Witnesses, Couriers, Carried Objects, Escorts,
 * Protected Civilians, Emergency Shift Spares, Reversible Errands,
 * Separated Parties, and Non-Blocking Conversations (#338).
 *
 * Pure deterministic module:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import type { CampaignCommandId, SurveyGridCoord } from '../types.js';
import type { CampaignChapterRosterPolicy } from '../chapterRoster.js';
import {
  isCampaignPointInCurrentSight,
  resolveCampaignClueObservation,
  resolveCampaignContactObservation,
  type CampaignClueTruth,
  type CampaignContactTruth,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
} from '../knowledgeGate.js';
import {
  BELL_CARRIER_SPEED_MULT,
  BELL_DISALLOWED_UNIT_TYPES,
  CAMPAIGN_ACTORS_SCHEMA_VERSION,
  DEFAULT_SAFE_DROP_SEARCH_RADIUS_TILES,
  type CampaignActorEvent,
  type CampaignActorEventKind,
  type CampaignActorInvariantReport,
  type CampaignActorInvariantViolation,
  type CampaignActorUnit,
  type CampaignActorsScenarioConfig,
  type CampaignActorsSnapshot,
  type CampaignUnitOrder,
  type CarriedObjectDef,
  type CarriedObjectRecord,
  type CarriedObjectState,
  type CarrierEligibilityResult,
  type CarrierRejectionCode,
  type CivilianShieldCheckResult,
  type ConversationRecord,
  type DocumentedReturnRoute,
  type ErrandAbandonReason,
  type HandoverWitnessRequest,
  type HandoverWitnessResult,
  type KnowledgeGateContext,
  type OptionalConversationDef,
  type PartySubGroupDef,
  type PartySubGroupRecord,
  type ProjectedVisibleActorSnapshot,
  type ProtectedCivilianDef,
  type ProtectedCivilianRecord,
  type ProtectedCivilianState,
  type ReversibleErrandDef,
  type ReversibleErrandRecord,
  type ShiftSpareDef,
  type ShiftSpareDispatchOptions,
  type ShiftSpareRecord,
  type StandabilityGridAdapter,
  type StandableLocation,
  type StoredConversationEntry,
  type WorldPoint,
} from './types.js';

const DEFAULT_TILE_SIZE = 2;
const DEFAULT_INTERACT_RANGE = 6;
const DEFAULT_WITNESS_RANGE = 14;
const DEFAULT_EXTRACTION_RADIUS = 4;
const DEFAULT_ENEMY_EXIT_RADIUS = 4;
const DEFAULT_STEP_MS = 50;

const HEIGHT_RANK: Readonly<Record<'low' | 'standard' | 'tall', number>> = Object.freeze({
  low: 0,
  standard: 1,
  tall: 2,
});

const SHIELD_FORBIDDEN_ROLES = new Set([
  'shield',
  'meat_shield',
  'screen',
  'intercept',
  'absorb',
  'decoy',
  'damage_soak',
  'body_block',
]);

export interface CampaignRewardHost {
  grantOneTimeReward(
    rewardId: string,
    source?: string
  ): { readonly granted: boolean; readonly alreadyPaid: boolean; readonly rewardId: string };
}

interface MutableActorUnit {
  id: number;
  callsign: string;
  type: string;
  team: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  speed: number;
  sightTiles: number;
  partyGroupId: string | null;
  flying: boolean;
  isTransport: boolean;
  carryingUnitIds: number[];
  garrisonedIn: number | null;
  inTransportId: number | null;
  isHarvester: boolean;
  isSalvager: boolean;
  isMcv: boolean;
  vehicleHeightClass: 'low' | 'standard' | 'tall';
  empTimer: number;
  stealthed: boolean;
  cloaked: boolean;
  concealed: boolean;
  behindClosedShutter: boolean;
  lastStandablePos: StandableLocation | undefined;
  activeOrder: CampaignUnitOrder | null;
}

interface MutableCarriedObject {
  id: string;
  label: string;
  objectClass: CarriedObjectDef['objectClass'];
  cargoKind: CarriedObjectRecord['cargoKind'];
  state: CarriedObjectState;
  carrierUnitId: number | null;
  carrierTeam: number | null;
  x: number;
  z: number;
  coord: SurveyGridCoord;
  lastSafeDrop: StandableLocation | null;
  dropCount: number;
  recoveryCount: number;
  carrierSpeedMult: number;
  compulsoryDropBlocked: boolean;
  returnRouteActive: boolean;
  activeDestinationCoord: SurveyGridCoord | null;
  activeDestinationX: number | null;
  activeDestinationZ: number | null;
  returnRoute: DocumentedReturnRoute | null;
  deliveryRewardId: string | null;
  deliveryRewardPaid: boolean;
  requiresFullRoad: boolean;
  condition: 'intact' | 'warped' | 'damp';
  handoffCompleted: boolean;
  handoffSubstituteUnitId: number | null;
  enemyExitCoord: SurveyGridCoord | null;
  enemyExitX: number | null;
  enemyExitZ: number | null;
  enemyExitRadius: number;
  lastUpdatedTick: number;
}

interface MutableCivilian {
  id: string;
  name: string;
  role: ProtectedCivilianDef['role'];
  team: number;
  protectionPolicy: ProtectedCivilianDef['protectionPolicy'];
  cannotActAsShield: true;
  briefingDeclaredMortality: boolean;
  briefingMortalityWarning: string | null;
  state: ProtectedCivilianState;
  coord: SurveyGridCoord;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  witnessedByUnitId: number | null;
  witnessedAtTick: number | null;
  escortUnitId: number | null;
  repairProgressMs: number;
  repairTargetMs: number;
  publicLineCoord: SurveyGridCoord | null;
  extractionCoord: SurveyGridCoord | null;
  extractionX: number | null;
  extractionZ: number | null;
  extractionRadius: number;
  shieldedBlockCount: number;
  linkedContactId: string | null;
  startsHidden: boolean;
  unstallRewardId: string | null;
  extractionRewardId: string | null;
}

interface MutableShiftSpare {
  id: string;
  team: number;
  workerUnitType: 'harvester' | 'salvager';
  status: ShiftSpareRecord['status'];
  entryCoord: SurveyGridCoord;
  entryX: number;
  entryZ: number;
  roadClear: boolean;
  roadBlockedByUnitIds: number[];
  dispatchCount: number;
  maxDispatches: number;
  lastDispatchedUnitId: number | null;
  lastDispatchedAtTick: number | null;
  grantsProductionPlan: false;
  grantedPlanIds: string[];
}

interface MutableErrand {
  id: string;
  title: string;
  callerName: string;
  status: ReversibleErrandRecord['status'];
  assignedUnitId: number | null;
  parcelId: string | null;
  acceptCount: number;
  abandonCount: number;
  returnToBayCount: number;
  completionCount: number;
  lastAbandonReason: ErrandAbandonReason | null;
  clockStarted: boolean;
  clockElapsedMs: number;
  clockDurationMs: number | null;
  rewardId: string;
  rewardPaid: boolean;
  physicalRule: string;
}

interface MutablePartyGroup {
  id: string;
  label: string;
  sectorCoord: SurveyGridCoord;
  unitIds: number[];
  objectiveTag: string;
}

interface MutableConversation {
  id: string;
  title: string;
  optional: boolean;
  status: ConversationRecord['status'];
  currentLineIndex: number;
  lineElapsedMs: number;
  linkedErrandId: string | null;
  droppedAtTick: number | null;
  droppedByOrderId: string | null;
  spokenLineIds: string[];
  unreadLineIds: string[];
}

function rejectEligibility(code: CarrierRejectionCode, reason: string): CarrierEligibilityResult {
  return { eligible: false, code, reason };
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function resolveTileSize(grid: StandabilityGridAdapter | null | undefined, fallback: number): number {
  const ts = grid?.tileSize;
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : fallback;
}

function toTileCoord(
  x: number,
  z: number,
  grid: StandabilityGridAdapter | null | undefined,
  tileSize: number
): { tx: number; tz: number } {
  if (grid?.worldToTile) {
    const t = grid.worldToTile(x, z);
    return { tx: Math.floor(t.tx), tz: Math.floor(t.tz) };
  }
  return { tx: Math.floor(x / tileSize), tz: Math.floor(z / tileSize) };
}

function toWorldPoint(
  tx: number,
  tz: number,
  grid: StandabilityGridAdapter | null | undefined,
  tileSize: number
): WorldPoint {
  if (grid?.tileToWorld) return grid.tileToWorld(tx, tz);
  return { x: (tx + 0.5) * tileSize, z: (tz + 0.5) * tileSize };
}

/** Pure check whether a world point is standable ground where a newly deployed unit can stand. */
export function isWorldPointStandable(
  x: number,
  z: number,
  grid: StandabilityGridAdapter | null | undefined,
  tileSize = DEFAULT_TILE_SIZE
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (!grid) return true;
  if (grid.isWorldStandable) return Boolean(grid.isWorldStandable(x, z));
  if (grid.isTileStandable) {
    const { tx, tz } = toTileCoord(x, z, grid, resolveTileSize(grid, tileSize));
    return Boolean(grid.isTileStandable(tx, tz));
  }
  return true;
}

/**
 * Resolves a safe standable drop coordinate.
 * - For `ordinary_cargo`: prefers the courier's `lastStandablePos` if the death point is unstandable
 *   (e.g. water, cliff, hot seep, impassable edge), guaranteeing dropped freight is ALWAYS on a tile
 *   where a new unit can stand.
 * - For `singularity_core`: drops where the carrier fell, snapping only if the point is unstandable.
 */
export function resolveSafeDropLocation(
  pos: WorldPoint,
  lastStandable: StandableLocation | null | undefined,
  grid: StandabilityGridAdapter | null | undefined,
  coord?: SurveyGridCoord,
  tileSize = DEFAULT_TILE_SIZE,
  preferLastStandableOnUnstandable = true
): StandableLocation {
  const ts = resolveTileSize(grid, tileSize);
  if (isWorldPointStandable(pos.x, pos.z, grid, ts)) {
    const t = toTileCoord(pos.x, pos.z, grid, ts);
    return { x: pos.x, z: pos.z, tx: t.tx, tz: t.tz, ...(coord ? { coord } : {}) };
  }
  if (
    preferLastStandableOnUnstandable &&
    lastStandable &&
    isWorldPointStandable(lastStandable.x, lastStandable.z, grid, ts)
  ) {
    return { ...lastStandable };
  }
  const origin = toTileCoord(pos.x, pos.z, grid, ts);
  for (let r = 1; r <= DEFAULT_SAFE_DROP_SEARCH_RADIUS_TILES; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = origin.tx + dx;
        const tz = origin.tz + dz;
        const pt = toWorldPoint(tx, tz, grid, ts);
        if (isWorldPointStandable(pt.x, pt.z, grid, ts)) {
          return { x: pt.x, z: pt.z, tx, tz, ...(coord ? { coord } : {}) };
        }
      }
    }
  }
  if (lastStandable) return { ...lastStandable };
  return { x: pos.x, z: pos.z, tx: origin.tx, tz: origin.tz, ...(coord ? { coord } : {}) };
}

/**
 * Strict eligibility rules for carrying the one original Singularity Core (the Bell):
 * - No aircraft (`flying`, `gunship`, `interceptor`, `dropship`)
 * - No transports carrying a bearer, no garrisoned/transported units
 * - No harvesters, no salvage crawlers, no mobile Yards (`mcv`)
 * - Must be alive, not EMP-disabled, and not already carrying a Bell
 */
export function isEligibleBellCarrier(
  unit: CampaignActorUnit | null | undefined,
  objects: readonly CarriedObjectRecord[] = []
): CarrierEligibilityResult {
  if (!unit || unit.hp <= 0) {
    return rejectEligibility('UNIT_DEAD_OR_MISSING', 'Unit must be alive to carry the Singularity Core.');
  }
  if (unit.flying || unit.type === 'gunship' || unit.type === 'interceptor' || unit.type === 'dropship') {
    return rejectEligibility('BELL_AIRCRAFT_FORBIDDEN', 'Aircraft cannot carry the Singularity Core.');
  }
  if (unit.isTransport || (unit.carryingUnitIds && unit.carryingUnitIds.length > 0) || unit.inTransportId != null) {
    return rejectEligibility(
      'BELL_TRANSPORT_FORBIDDEN',
      'Transports cannot carry the Singularity Core or lift its bearer.'
    );
  }
  if (unit.garrisonedIn != null) {
    return rejectEligibility('BELL_UNIT_GARRISONED', 'Garrisoned units cannot carry the Singularity Core.');
  }
  if (unit.type === 'harvester' || unit.isHarvester) {
    return rejectEligibility('BELL_HARVESTER_FORBIDDEN', 'Harvesters cannot carry the Singularity Core.');
  }
  if (unit.type === 'salvager' || unit.isSalvager) {
    return rejectEligibility('BELL_SALVAGER_FORBIDDEN', 'Salvage crawlers cannot carry the Singularity Core.');
  }
  if (unit.type === 'mcv' || unit.isMcv || (BELL_DISALLOWED_UNIT_TYPES as readonly string[]).includes(unit.type)) {
    return rejectEligibility('BELL_MOBILE_YARD_FORBIDDEN', 'Mobile Yards cannot carry the Singularity Core.');
  }
  if ((unit.empTimer ?? 0) > 1.5) {
    return rejectEligibility('BELL_UNIT_EMP_DISABLED', 'EMP-disabled units cannot pick up the Singularity Core.');
  }
  const alreadyHasBell = objects.some(
    (o) => o.objectClass === 'singularity_core' && o.carrierUnitId === unit.id && o.state === 'carried'
  );
  if (alreadyHasBell) {
    return rejectEligibility('UNIT_ALREADY_CARRYING_BELL', 'Unit is already carrying the Singularity Core.');
  }
  return { eligible: true, code: null, reason: null };
}

/**
 * Guards transport boarding / airlift loading against shortcuts prohibited by campaign rules:
 * - No transport/dropship may board a unit carrying the Singularity Core (the Bell).
 * - No aircraft/airlift may carry a unit hauling ordinary cargo marked `requiresFullRoad`.
 */
export function canTransportLoadUnit(
  transportUnit: CampaignActorUnit | null | undefined,
  passengerUnit: CampaignActorUnit | null | undefined,
  objects: readonly CarriedObjectRecord[]
): CarrierEligibilityResult {
  if (!transportUnit || transportUnit.hp <= 0 || !passengerUnit || passengerUnit.hp <= 0) {
    return rejectEligibility('UNIT_DEAD_OR_MISSING', 'Both transport and passenger must be alive.');
  }
  const heldByPassenger = objects.filter(
    (o) => o.carrierUnitId === passengerUnit.id && (o.state === 'carried' || o.state === 'stolen_by_enemy')
  );
  for (const obj of heldByPassenger) {
    if (obj.objectClass === 'singularity_core') {
      return rejectEligibility(
        'BELL_TRANSPORT_FORBIDDEN',
        'No transport or aircraft may load a unit carrying the Singularity Core.'
      );
    }
    if (obj.requiresFullRoad && (transportUnit.flying || transportUnit.type === 'dropship')) {
      return rejectEligibility(
        'CARGO_FULL_ROAD_AIRLIFT_FORBIDDEN',
        `Cargo "${obj.label}" requires a full road and cannot cross gaps in a troop seat.`
      );
    }
  }
  return { eligible: true, code: null, reason: null };
}

/** Evaluates whether a unit can pick up either `ordinary_cargo` or `singularity_core`. */
export function evaluateCarrierEligibility(
  unit: CampaignActorUnit | null | undefined,
  object: CarriedObjectRecord,
  def: CarriedObjectDef | undefined,
  allObjects: readonly CarriedObjectRecord[]
): CarrierEligibilityResult {
  if (!unit || unit.hp <= 0) {
    return rejectEligibility('UNIT_DEAD_OR_MISSING', 'Carrier unit must be alive.');
  }
  if (object.state === 'delivered' || object.state === 'departed_enemy_exit') {
    return rejectEligibility('OBJECT_ALREADY_DELIVERED', 'Object is no longer available for pickup.');
  }
  if (object.objectClass === 'singularity_core') {
    return isEligibleBellCarrier(unit, allObjects);
  }
  if (object.requiresFullRoad && (unit.flying || unit.type === 'dropship')) {
    return rejectEligibility(
      'CARGO_FULL_ROAD_AIRLIFT_FORBIDDEN',
      `Ordinary cargo "${object.label}" requires a full road and cannot be airlifted.`
    );
  }
  if (def?.allowedCarrierTypes && def.allowedCarrierTypes.length > 0 && !def.allowedCarrierTypes.includes(unit.type)) {
    return rejectEligibility('CARGO_UNIT_TYPE_INELIGIBLE', `Unit type "${unit.type}" cannot carry "${object.label}".`);
  }
  if (def?.maxCarrierHeightClass) {
    const unitRank = HEIGHT_RANK[unit.vehicleHeightClass ?? 'standard'];
    const maxRank = HEIGHT_RANK[def.maxCarrierHeightClass];
    if (unitRank > maxRank) {
      return rejectEligibility(
        'CARGO_VEHICLE_TOO_TALL',
        `Unit "${unit.callsign}" is too tall for "${object.label}" (e.g., low awning restriction).`
      );
    }
  }
  return { eligible: true, code: null, reason: null };
}

/** Hard invariant check forbidding civilians and irreplaceable contacts from being used as combat shields. */
export function evaluateCivilianShieldAssignment(
  civilian: ProtectedCivilianRecord | null | undefined,
  role: string
): CivilianShieldCheckResult {
  if (!civilian) {
    return { allowed: false, code: 'ACTOR_NOT_FOUND', reason: 'Civilian actor not found.' };
  }
  const normalized = role.trim().toLowerCase();
  if (civilian.cannotActAsShield && (SHIELD_FORBIDDEN_ROLES.has(normalized) || normalized.includes('shield'))) {
    return {
      allowed: false,
      code: 'CIVILIAN_SHIELD_FORBIDDEN',
      reason: `Civilian "${civilian.name}" cannot be positioned, targeted, or spent as a combat shield.`,
    };
  }
  return { allowed: true, code: null, reason: null };
}

function isTeamAlly(
  sim: CampaignKnowledgeSimLike | null | undefined,
  viewer: CampaignKnowledgeViewer,
  team: number
): boolean {
  if (viewer.viewerTeam < 0) return true;
  if (team === viewer.viewerTeam) return true;
  if (viewer.isAllyTeam) return Boolean(viewer.isAllyTeam(viewer.viewerTeam, team));
  if (sim?.isAllyTeam) return Boolean(sim.isAllyTeam(viewer.viewerTeam, team));
  return false;
}

export interface CarrierTransferResult {
  readonly ok: boolean;
  readonly code: CarrierRejectionCode | null;
  readonly object: CarriedObjectRecord | null;
}

function rejectTransfer(code: CarrierRejectionCode, obj: MutableCarriedObject | null): CarrierTransferResult {
  return { ok: false, code, object: obj ? cloneObject(obj) : null };
}

function hasAlliedRadarScanAt(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  coord: SurveyGridCoord,
  x: number,
  z: number,
  viewer: CampaignKnowledgeViewer,
  concealed: boolean
): boolean {
  const probe: CampaignClueTruth = {
    id: '__actor_handover_scan_probe__',
    kind: 'contact',
    coord,
    x,
    z,
    shapeLabel: 'Contact shape',
    scanCanRevealShape: true,
    witnessedTitle: '',
    witnessedSummary: '',
    witnessRequirement: { requiresCurrentSight: true },
    ...(concealed ? { concealed: true } : {}),
  };
  const resolved = resolveCampaignClueObservation(sim, world, probe, viewer);
  return resolved?.discoveryMode === 'shape_contact';
}

function cloneUnit(u: MutableActorUnit): CampaignActorUnit {
  return {
    id: u.id,
    callsign: u.callsign,
    type: u.type,
    team: u.team,
    x: u.x,
    z: u.z,
    hp: u.hp,
    maxHp: u.maxHp,
    speed: u.speed,
    sightTiles: u.sightTiles,
    partyGroupId: u.partyGroupId,
    flying: u.flying,
    isTransport: u.isTransport,
    carryingUnitIds: [...u.carryingUnitIds],
    garrisonedIn: u.garrisonedIn,
    inTransportId: u.inTransportId,
    isHarvester: u.isHarvester,
    isSalvager: u.isSalvager,
    isMcv: u.isMcv,
    vehicleHeightClass: u.vehicleHeightClass,
    empTimer: u.empTimer,
    stealthed: u.stealthed,
    cloaked: u.cloaked,
    concealed: u.concealed,
    behindClosedShutter: u.behindClosedShutter,
    ...(u.lastStandablePos ? { lastStandablePos: { ...u.lastStandablePos } } : {}),
    activeOrder: u.activeOrder ? { ...u.activeOrder } : null,
  };
}

function cloneObject(o: MutableCarriedObject): CarriedObjectRecord {
  return {
    ...o,
    lastSafeDrop: o.lastSafeDrop ? { ...o.lastSafeDrop } : null,
    returnRoute: o.returnRoute ? { ...o.returnRoute, waypoints: [...o.returnRoute.waypoints] } : null,
  };
}

function cloneCivilian(c: MutableCivilian): ProtectedCivilianRecord {
  return { ...c };
}

function cloneShiftSpare(s: MutableShiftSpare): ShiftSpareRecord {
  return {
    ...s,
    roadBlockedByUnitIds: [...s.roadBlockedByUnitIds],
    grantedPlanIds: [...s.grantedPlanIds],
  };
}

function cloneErrand(e: MutableErrand): ReversibleErrandRecord {
  return { ...e };
}

function cloneConversation(c: MutableConversation): ConversationRecord {
  return {
    ...c,
    spokenLineIds: [...c.spokenLineIds],
    unreadLineIds: [...c.unreadLineIds],
  };
}

export class CampaignActorsController {
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly playerTeam: number;

  private readonly _tileSize: number;
  private _standabilityGrid: StandabilityGridAdapter | null;
  private _rewardHost: CampaignRewardHost | null;
  private _simTick: number;
  private _eventSeq: number;
  private _nextSyntheticUnitId: number;

  private _units: Map<number, MutableActorUnit>;
  private _objectDefs: Map<string, CarriedObjectDef>;
  private _objects: Map<string, MutableCarriedObject>;
  private _civilianDefs: Map<string, ProtectedCivilianDef>;
  private _civilians: Map<string, MutableCivilian>;
  private _shiftSpareDefs: Map<string, ShiftSpareDef>;
  private _shiftSpares: Map<string, MutableShiftSpare>;
  private _errandDefs: Map<string, ReversibleErrandDef>;
  private _errands: Map<string, MutableErrand>;
  private _partyGroups: Map<string, MutablePartyGroup>;
  private _conversationDefs: Map<string, OptionalConversationDef>;
  private _conversations: Map<string, MutableConversation>;
  private _conversationLog: StoredConversationEntry[];
  private _paidRewardIds: Set<string>;
  private _rewardPayoutCounts: Map<string, number>;
  private _honoredOrderIds: Set<string>;
  private _events: CampaignActorEvent[];
  private _checkpoints: Map<string, CampaignActorsSnapshot>;

  constructor(
    config: CampaignActorsScenarioConfig,
    options?: {
      readonly standabilityGrid?: StandabilityGridAdapter | null;
      readonly rewardHost?: CampaignRewardHost | null;
    }
  ) {
    this.scenarioId = config.scenarioId;
    this.commandId = config.commandId;
    this.playerTeam = config.playerTeam ?? 0;
    this._tileSize = config.tileSize ?? DEFAULT_TILE_SIZE;
    this._standabilityGrid = options?.standabilityGrid ?? null;
    this._rewardHost = options?.rewardHost ?? null;
    this._simTick = 0;
    this._eventSeq = 0;
    this._nextSyntheticUnitId = 9000;

    this._units = new Map();
    this._objectDefs = new Map();
    this._objects = new Map();
    this._civilianDefs = new Map();
    this._civilians = new Map();
    this._shiftSpareDefs = new Map();
    this._shiftSpares = new Map();
    this._errandDefs = new Map();
    this._errands = new Map();
    this._partyGroups = new Map();
    this._conversationDefs = new Map();
    this._conversations = new Map();
    this._conversationLog = [];
    this._paidRewardIds = new Set(config.initialPaidRewardIds ?? []);
    this._rewardPayoutCounts = new Map();
    for (const id of this._paidRewardIds) this._rewardPayoutCounts.set(id, 1);
    this._honoredOrderIds = new Set();
    this._events = [];
    this._checkpoints = new Map();

    for (const unit of config.units ?? []) this.registerUnit(unit);
    for (const obj of config.objects ?? []) this.registerCarriedObject(obj);
    for (const civ of config.civilians ?? []) this.registerCivilian(civ);
    for (const spare of config.shiftSpares ?? []) this.registerShiftSpare(spare);
    for (const errand of config.errands ?? []) this.registerErrand(errand);
    for (const group of config.partyGroups ?? []) this.registerPartyGroup(group);
  }

  get simTick(): number {
    return this._simTick;
  }

  setStandabilityGrid(grid: StandabilityGridAdapter | null): void {
    this._standabilityGrid = grid;
  }

  attachRewardHost(host: CampaignRewardHost | null): void {
    this._rewardHost = host;
  }

  getEvents(): readonly CampaignActorEvent[] {
    return [...this._events];
  }

  private _emit(kind: CampaignActorEventKind, summary: string, details: Readonly<Record<string, unknown>>): void {
    this._eventSeq += 1;
    this._events.push({
      seq: this._eventSeq,
      simTick: this._simTick,
      kind,
      summary,
      details,
    });
  }

  // ---------------------------------------------------------------------------
  // One-time Reward Guard (zero duplicate payouts across recovery/retries)
  // ---------------------------------------------------------------------------

  grantOneTimeReward(
    rewardId: string,
    source = 'actor_system'
  ): { readonly granted: boolean; readonly alreadyPaid: boolean; readonly rewardId: string } {
    if (this._paidRewardIds.has(rewardId)) {
      this._emit('reward.duplicate_blocked', `Blocked duplicate reward "${rewardId}".`, { rewardId, source });
      return { granted: false, alreadyPaid: true, rewardId };
    }
    if (this._rewardHost) {
      const hostRes = this._rewardHost.grantOneTimeReward(rewardId, source);
      if (!hostRes.granted && hostRes.alreadyPaid) {
        this._paidRewardIds.add(rewardId);
        if (!this._rewardPayoutCounts.has(rewardId)) this._rewardPayoutCounts.set(rewardId, 1);
        this._emit('reward.duplicate_blocked', `Blocked duplicate reward "${rewardId}" via host.`, {
          rewardId,
          source,
        });
        return { granted: false, alreadyPaid: true, rewardId };
      }
    }
    this._paidRewardIds.add(rewardId);
    this._rewardPayoutCounts.set(rewardId, (this._rewardPayoutCounts.get(rewardId) ?? 0) + 1);
    for (const obj of this._objects.values()) {
      if (obj.deliveryRewardId === rewardId) obj.deliveryRewardPaid = true;
    }
    for (const errand of this._errands.values()) {
      if (errand.rewardId === rewardId) errand.rewardPaid = true;
    }
    this._emit('reward.paid', `Paid one-time reward "${rewardId}".`, { rewardId, source });
    return { granted: true, alreadyPaid: false, rewardId };
  }

  getPaidRewardIds(): readonly string[] {
    return [...this._paidRewardIds].sort();
  }

  getRewardPayoutCount(rewardId: string): number {
    return this._rewardPayoutCounts.get(rewardId) ?? 0;
  }

  // ---------------------------------------------------------------------------
  // Units & Separated Parties
  // ---------------------------------------------------------------------------

  registerUnit(unit: CampaignActorUnit): CampaignActorUnit {
    const standable = isWorldPointStandable(unit.x, unit.z, this._standabilityGrid, this._tileSize);
    const tile = toTileCoord(unit.x, unit.z, this._standabilityGrid, this._tileSize);
    const initialStandable =
      unit.lastStandablePos ?? (standable ? { x: unit.x, z: unit.z, tx: tile.tx, tz: tile.tz } : undefined);
    const stored: MutableActorUnit = {
      id: unit.id,
      callsign: unit.callsign,
      type: unit.type,
      team: unit.team,
      x: unit.x,
      z: unit.z,
      hp: unit.hp,
      maxHp: unit.maxHp,
      speed: unit.speed,
      sightTiles: unit.sightTiles ?? 8,
      partyGroupId: unit.partyGroupId ?? null,
      flying: Boolean(unit.flying),
      isTransport: Boolean(unit.isTransport),
      carryingUnitIds: [...(unit.carryingUnitIds ?? [])],
      garrisonedIn: unit.garrisonedIn ?? null,
      inTransportId: unit.inTransportId ?? null,
      isHarvester: Boolean(unit.isHarvester || unit.type === 'harvester'),
      isSalvager: Boolean(unit.isSalvager || unit.type === 'salvager'),
      isMcv: Boolean(unit.isMcv || unit.type === 'mcv'),
      vehicleHeightClass: unit.vehicleHeightClass ?? 'standard',
      empTimer: unit.empTimer ?? 0,
      stealthed: Boolean(unit.stealthed),
      cloaked: Boolean(unit.cloaked),
      concealed: Boolean(unit.concealed),
      behindClosedShutter: Boolean(unit.behindClosedShutter),
      lastStandablePos: initialStandable ? { ...initialStandable } : undefined,
      activeOrder: unit.activeOrder ? { ...unit.activeOrder } : null,
    };
    this._units.set(stored.id, stored);
    if (stored.id >= this._nextSyntheticUnitId) {
      this._nextSyntheticUnitId = stored.id + 1;
    }
    return cloneUnit(stored);
  }

  getUnit(unitId: number): CampaignActorUnit | null {
    const u = this._units.get(unitId);
    return u ? cloneUnit(u) : null;
  }

  getUnits(): readonly CampaignActorUnit[] {
    return [...this._units.values()].sort((a, b) => a.id - b.id).map(cloneUnit);
  }

  getUnitEffectiveSpeed(unitId: number): number {
    const u = this._units.get(unitId);
    if (!u || u.hp <= 0) return 0;
    for (const obj of this._objects.values()) {
      if (obj.carrierUnitId === unitId && (obj.state === 'carried' || obj.state === 'stolen_by_enemy')) {
        return u.speed * obj.carrierSpeedMult;
      }
    }
    return u.speed;
  }

  moveUnit(unitId: number, x: number, z: number, coord?: SurveyGridCoord): CampaignActorUnit | null {
    const u = this._units.get(unitId);
    if (!u || u.hp <= 0) return null;
    u.x = x;
    u.z = z;
    if (isWorldPointStandable(x, z, this._standabilityGrid, this._tileSize)) {
      const t = toTileCoord(x, z, this._standabilityGrid, this._tileSize);
      u.lastStandablePos = { x, z, tx: t.tx, tz: t.tz, ...(coord ? { coord } : {}) };
    }
    if (coord && u.partyGroupId) {
      const grp = this._partyGroups.get(u.partyGroupId);
      if (grp) grp.sectorCoord = coord;
    }
    for (const obj of this._objects.values()) {
      if (obj.carrierUnitId === unitId && (obj.state === 'carried' || obj.state === 'stolen_by_enemy')) {
        obj.x = x;
        obj.z = z;
        if (coord) obj.coord = coord;
        obj.lastUpdatedTick = this._simTick;
        if (obj.objectClass === 'singularity_core' && obj.state === 'stolen_by_enemy') {
          this._checkEnemyBellExitInternal(obj);
        }
      }
    }
    return cloneUnit(u);
  }

  private _dropObjectInternal(
    obj: MutableCarriedObject,
    carrier: MutableActorUnit | null,
    reason: string,
    summaryVerb: string
  ): StandableLocation {
    const isOrdinary = obj.objectClass === 'ordinary_cargo';
    const formerCarrierUnitId = obj.carrierUnitId;
    const deathPos = { x: carrier?.x ?? obj.x, z: carrier?.z ?? obj.z };
    const safeLoc = resolveSafeDropLocation(
      deathPos,
      carrier?.lastStandablePos,
      this._standabilityGrid,
      obj.coord,
      this._tileSize,
      isOrdinary
    );
    obj.state = 'dropped';
    obj.carrierUnitId = null;
    obj.carrierTeam = null;
    obj.x = safeLoc.x;
    obj.z = safeLoc.z;
    if (safeLoc.coord) obj.coord = safeLoc.coord;
    obj.lastSafeDrop = safeLoc;
    obj.dropCount += 1;
    obj.lastUpdatedTick = this._simTick;
    this._emit(
      isOrdinary ? 'cargo.dropped' : 'bell.dropped',
      `${obj.label} ${summaryVerb} at (${safeLoc.tx},${safeLoc.tz}).`,
      {
        objectId: obj.id,
        objectClass: obj.objectClass,
        formerCarrierUnitId,
        deathPos,
        dropPos: safeLoc,
        reason,
      }
    );
    return safeLoc;
  }

  destroyUnit(
    unitId: number,
    reason = 'destroyed'
  ): {
    readonly droppedObjectIds: readonly string[];
    readonly queuedShiftSpareIds: readonly string[];
  } {
    const u = this._units.get(unitId);
    if (!u || u.hp <= 0) return { droppedObjectIds: [], queuedShiftSpareIds: [] };
    u.hp = 0;
    u.activeOrder = null;

    const droppedObjectIds: string[] = [];
    for (const obj of this._objects.values()) {
      if (obj.carrierUnitId !== unitId || (obj.state !== 'carried' && obj.state !== 'stolen_by_enemy')) continue;
      this._dropObjectInternal(obj, u, reason, `dropped by fallen unit ${u.callsign}`);
      droppedObjectIds.push(obj.id);
    }

    // Cleanly release any active errand held by the fallen unit so surviving crew can recover or re-accept.
    for (const errand of this._errands.values()) {
      if (errand.status === 'active' && errand.assignedUnitId === unitId) {
        errand.assignedUnitId = null;
        errand.status = 'available';
        errand.abandonCount += 1;
        errand.lastAbandonReason = 'unit_lost';
        this._emit('errand.abandoned', `Errand "${errand.title}" released after courier loss.`, {
          errandId: errand.id,
          unitId,
          reason: 'unit_lost',
        });
      }
    }

    // Queue emergency shift spare if this was the sole free harvester/salvager on its team.
    const queuedShiftSpareIds: string[] = [];
    if (u.isHarvester || u.isSalvager) {
      const workerType: 'harvester' | 'salvager' = u.isHarvester ? 'harvester' : 'salvager';
      const remainingSameType = [...this._units.values()].some(
        (other) =>
          other.id !== u.id &&
          other.hp > 0 &&
          other.team === u.team &&
          (workerType === 'harvester' ? other.isHarvester : other.isSalvager)
      );
      if (!remainingSameType) {
        for (const spare of this._shiftSpares.values()) {
          if (
            spare.team === u.team &&
            spare.workerUnitType === workerType &&
            spare.status === 'standby' &&
            spare.dispatchCount < spare.maxDispatches
          ) {
            spare.status = 'queued_waiting_clear_road';
            this._refreshShiftSpareRoad(spare);
            queuedShiftSpareIds.push(spare.id);
            this._emit('shift_spare.queued', `Shift spare "${spare.id}" queued off-map awaiting clear road.`, {
              spareId: spare.id,
              team: spare.team,
              workerUnitType: spare.workerUnitType,
              roadClear: spare.roadClear,
              roadBlockedByUnitIds: [...spare.roadBlockedByUnitIds],
            });
          }
        }
      }
    }

    return { droppedObjectIds, queuedShiftSpareIds };
  }

  registerPartyGroup(def: PartySubGroupDef): PartySubGroupRecord {
    const group: MutablePartyGroup = {
      id: def.id,
      label: def.label,
      sectorCoord: def.sectorCoord,
      unitIds: [...def.unitIds],
      objectiveTag: def.objectiveTag,
    };
    this._partyGroups.set(group.id, group);
    for (const uid of group.unitIds) {
      const u = this._units.get(uid);
      if (u) u.partyGroupId = group.id;
    }
    return this._toPartyGroupRecord(group);
  }

  assignUnitToPartyGroup(unitId: number, groupId: string): boolean {
    const unit = this._units.get(unitId);
    const target = this._partyGroups.get(groupId);
    if (!unit || !target) return false;
    for (const grp of this._partyGroups.values()) {
      grp.unitIds = grp.unitIds.filter((id) => id !== unitId);
    }
    target.unitIds.push(unitId);
    unit.partyGroupId = groupId;
    return true;
  }

  getPartyGroups(): readonly PartySubGroupRecord[] {
    return [...this._partyGroups.values()].map((g) => this._toPartyGroupRecord(g));
  }

  isPartySeparated(): boolean {
    const activeSectors = new Set<SurveyGridCoord>();
    let activeGroups = 0;
    for (const g of this._partyGroups.values()) {
      const living = g.unitIds.filter((id) => (this._units.get(id)?.hp ?? 0) > 0);
      if (living.length > 0) {
        activeGroups += 1;
        activeSectors.add(g.sectorCoord);
      }
    }
    return activeGroups >= 2 && activeSectors.size >= 2;
  }

  private _toPartyGroupRecord(group: MutablePartyGroup): PartySubGroupRecord {
    const livingUnitIds = group.unitIds.filter((id) => (this._units.get(id)?.hp ?? 0) > 0);
    return {
      id: group.id,
      label: group.label,
      sectorCoord: group.sectorCoord,
      unitIds: [...group.unitIds],
      livingUnitIds,
      objectiveTag: group.objectiveTag,
      separated: this.isPartySeparated(),
    };
  }

  // ---------------------------------------------------------------------------
  // Carried Objects: Ordinary Cargo vs. Original Singularity Core (the Bell)
  // ---------------------------------------------------------------------------

  registerCarriedObject(def: CarriedObjectDef): CarriedObjectRecord {
    if (def.objectClass === 'singularity_core') {
      for (const existing of this._objects.values()) {
        if (existing.objectClass === 'singularity_core' && existing.id !== def.id) {
          throw new Error(
            `SINGULARITY_CORE_DUPLICATE_FORBIDDEN: Only one original Singularity Core may exist ("${existing.id}" already registered).`
          );
        }
      }
    }
    const carrier = def.initialCarrierUnitId != null ? (this._units.get(def.initialCarrierUnitId) ?? null) : null;
    if (carrier && def.objectClass === 'singularity_core') {
      const check = isEligibleBellCarrier(cloneUnit(carrier), this.getCarriedObjects());
      if (!check.eligible) {
        throw new Error(`${check.code}: ${check.reason}`);
      }
    }
    const speedMult = def.objectClass === 'singularity_core' ? BELL_CARRIER_SPEED_MULT : 1.0;
    const obj: MutableCarriedObject = {
      id: def.id,
      label: def.label,
      objectClass: def.objectClass,
      cargoKind: def.objectClass === 'ordinary_cargo' ? (def.cargoKind ?? 'parcel') : null,
      state: carrier ? 'carried' : 'staged',
      carrierUnitId: carrier ? carrier.id : null,
      carrierTeam: carrier ? carrier.team : null,
      x: carrier ? carrier.x : def.initialX,
      z: carrier ? carrier.z : def.initialZ,
      coord: def.initialCoord,
      lastSafeDrop: null,
      dropCount: 0,
      recoveryCount: 0,
      carrierSpeedMult: speedMult,
      compulsoryDropBlocked: false,
      returnRouteActive: false,
      activeDestinationCoord: def.compulsoryDropCoord ?? null,
      activeDestinationX: def.compulsoryDropX ?? null,
      activeDestinationZ: def.compulsoryDropZ ?? null,
      returnRoute: def.returnRoute ? { ...def.returnRoute, waypoints: [...def.returnRoute.waypoints] } : null,
      deliveryRewardId: def.deliveryRewardId ?? null,
      deliveryRewardPaid: def.deliveryRewardId ? this._paidRewardIds.has(def.deliveryRewardId) : false,
      requiresFullRoad: Boolean(def.requiresFullRoad),
      condition: 'intact',
      handoffCompleted: false,
      handoffSubstituteUnitId: null,
      enemyExitCoord: def.enemyExitCoord ?? null,
      enemyExitX: def.enemyExitX ?? null,
      enemyExitZ: def.enemyExitZ ?? null,
      enemyExitRadius: def.enemyExitRadius ?? DEFAULT_ENEMY_EXIT_RADIUS,
      lastUpdatedTick: this._simTick,
    };
    this._objectDefs.set(def.id, def);
    this._objects.set(def.id, obj);
    return cloneObject(obj);
  }

  getCarriedObject(objectId: string): CarriedObjectRecord | null {
    const o = this._objects.get(objectId);
    return o ? cloneObject(o) : null;
  }

  getCarriedObjects(): readonly CarriedObjectRecord[] {
    return [...this._objects.values()].map(cloneObject);
  }

  pickUpObject(objectId: string, unitId: number, maxRange = DEFAULT_INTERACT_RANGE): CarrierTransferResult {
    const obj = this._objects.get(objectId);
    if (!obj) return rejectTransfer('OBJECT_NOT_FOUND', null);
    const unit = this._units.get(unitId);
    if (!unit || unit.hp <= 0) return rejectTransfer('UNIT_DEAD_OR_MISSING', obj);
    if (obj.state === 'carried' || obj.state === 'stolen_by_enemy') {
      return rejectTransfer('OBJECT_ALREADY_CARRIED', obj);
    }
    const def = this._objectDefs.get(objectId);
    const eligibility = evaluateCarrierEligibility(cloneUnit(unit), cloneObject(obj), def, this.getCarriedObjects());
    if (!eligibility.eligible && eligibility.code) {
      return rejectTransfer(eligibility.code, obj);
    }
    if (dist2D(unit.x, unit.z, obj.x, obj.z) > maxRange) {
      return rejectTransfer('OUT_OF_RANGE', obj);
    }

    const wasDropped = obj.state === 'dropped';
    const isEnemySteal = obj.objectClass === 'singularity_core' && unit.team !== this.playerTeam;
    obj.state = isEnemySteal ? 'stolen_by_enemy' : 'carried';
    obj.carrierUnitId = unit.id;
    obj.carrierTeam = unit.team;
    obj.x = unit.x;
    obj.z = unit.z;
    if (wasDropped && !isEnemySteal) obj.recoveryCount += 1;
    obj.lastUpdatedTick = this._simTick;

    if (obj.objectClass === 'singularity_core') {
      const eventKind: CampaignActorEventKind = isEnemySteal
        ? 'bell.stolen_by_enemy'
        : wasDropped
          ? 'bell.recovered'
          : 'bell.picked_up';
      this._emit(eventKind, `${unit.callsign} took custody of the Singularity Core.`, {
        objectId: obj.id,
        unitId: unit.id,
        team: unit.team,
        wasDropped,
        isEnemySteal,
      });
      if (isEnemySteal) this._checkEnemyBellExitInternal(obj);
    } else {
      const eventKind: CampaignActorEventKind = wasDropped ? 'cargo.recovered' : 'cargo.picked_up';
      this._emit(eventKind, `${unit.callsign} ${wasDropped ? 'recovered' : 'loaded'} ${obj.label}.`, {
        objectId: obj.id,
        unitId: unit.id,
        team: unit.team,
        wasDropped,
      });
    }
    return { ok: true, code: null, object: cloneObject(obj) };
  }

  dropObject(
    objectId: string,
    reason = 'voluntary_drop'
  ): {
    readonly dropped: boolean;
    readonly dropPos: StandableLocation | null;
    readonly object: CarriedObjectRecord | null;
  } {
    const obj = this._objects.get(objectId);
    if (!obj || (obj.state !== 'carried' && obj.state !== 'stolen_by_enemy') || obj.carrierUnitId == null) {
      return { dropped: false, dropPos: null, object: obj ? cloneObject(obj) : null };
    }
    const carrier = this._units.get(obj.carrierUnitId) ?? null;
    const safeLoc = this._dropObjectInternal(obj, carrier, reason, 'dropped safely');
    return { dropped: true, dropPos: safeLoc, object: cloneObject(obj) };
  }

  relayObjectBetweenUnits(
    objectId: string,
    fromUnitId: number,
    toUnitId: number,
    maxRange = DEFAULT_INTERACT_RANGE
  ): CarrierTransferResult {
    const obj = this._objects.get(objectId);
    if (!obj) return rejectTransfer('OBJECT_NOT_FOUND', null);
    const fromUnit = this._units.get(fromUnitId);
    const toUnit = this._units.get(toUnitId);
    if (!fromUnit || fromUnit.hp <= 0 || !toUnit || toUnit.hp <= 0) {
      return rejectTransfer('UNIT_DEAD_OR_MISSING', obj);
    }
    if (obj.carrierUnitId !== fromUnitId) {
      return rejectTransfer('OBJECT_ALREADY_CARRIED', obj);
    }
    if (dist2D(fromUnit.x, fromUnit.z, toUnit.x, toUnit.z) > maxRange) {
      return rejectTransfer('OUT_OF_RANGE', obj);
    }
    const def = this._objectDefs.get(objectId);
    const elig = evaluateCarrierEligibility(cloneUnit(toUnit), cloneObject(obj), def, this.getCarriedObjects());
    if (!elig.eligible && elig.code) return rejectTransfer(elig.code, obj);

    obj.carrierUnitId = toUnit.id;
    obj.carrierTeam = toUnit.team;
    obj.x = toUnit.x;
    obj.z = toUnit.z;
    obj.lastUpdatedTick = this._simTick;
    this._emit('cargo.relayed', `${obj.label} relayed from ${fromUnit.callsign} to ${toUnit.callsign}.`, {
      objectId: obj.id,
      fromUnitId,
      toUnitId,
    });
    return { ok: true, code: null, object: cloneObject(obj) };
  }

  /**
   * Executes the single joined-relay plate handoff for the original Bell.
   * Runs at most ONCE and NEVER clones or manufactures a second Core.
   * If a substitute carrier arrives on the plate, steps a fresh unit of the named type onto the plate
   * to receive the existing physical Core cleanly.
   */
  completeBellRelayHandoff(
    objectId: string,
    incomingUnitId: number,
    substituteSpec?: { readonly callsign: string; readonly type: string; readonly speed?: number }
  ): {
    readonly ok: boolean;
    readonly alreadyCompleted: boolean;
    readonly code: CarrierRejectionCode | null;
    readonly receiverUnit: CampaignActorUnit | null;
    readonly object: CarriedObjectRecord | null;
  } {
    const obj = this._objects.get(objectId);
    const def = this._objectDefs.get(objectId);
    if (!obj || obj.objectClass !== 'singularity_core') {
      return { ok: false, alreadyCompleted: false, code: 'OBJECT_NOT_FOUND', receiverUnit: null, object: null };
    }
    if (obj.handoffCompleted) {
      const existingSub = obj.handoffSubstituteUnitId != null ? this.getUnit(obj.handoffSubstituteUnitId) : null;
      return {
        ok: false,
        alreadyCompleted: true,
        code: null,
        receiverUnit: existingSub,
        object: cloneObject(obj),
      };
    }
    const incoming = this._units.get(incomingUnitId);
    if (!incoming || incoming.hp <= 0 || obj.carrierUnitId !== incomingUnitId) {
      return {
        ok: false,
        alreadyCompleted: false,
        code: 'UNIT_DEAD_OR_MISSING',
        receiverUnit: null,
        object: cloneObject(obj),
      };
    }
    const plate = def?.relayHandoffPlate;
    if (plate && dist2D(incoming.x, incoming.z, plate.x, plate.z) > plate.radius) {
      return { ok: false, alreadyCompleted: false, code: 'OUT_OF_RANGE', receiverUnit: null, object: cloneObject(obj) };
    }

    let receiver: CampaignActorUnit = cloneUnit(incoming);
    if (substituteSpec) {
      const subId = this._nextSyntheticUnitId++;
      const subX = plate?.x ?? incoming.x;
      const subZ = plate?.z ?? incoming.z;
      const candidate: CampaignActorUnit = {
        id: subId,
        callsign: substituteSpec.callsign,
        type: substituteSpec.type,
        team: incoming.team,
        x: subX,
        z: subZ,
        hp: 160,
        maxHp: 160,
        speed: substituteSpec.speed ?? 4.8,
      };
      const subElig = isEligibleBellCarrier(candidate, this.getCarriedObjects());
      if (!subElig.eligible) {
        return {
          ok: false,
          alreadyCompleted: false,
          code: subElig.code,
          receiverUnit: null,
          object: cloneObject(obj),
        };
      }
      receiver = this.registerUnit(candidate);
      obj.carrierUnitId = receiver.id;
      obj.carrierTeam = receiver.team;
      obj.x = receiver.x;
      obj.z = receiver.z;
      obj.handoffSubstituteUnitId = receiver.id;
    }

    obj.handoffCompleted = true;
    obj.lastUpdatedTick = this._simTick;
    this._emit('bell.relay_handoff_completed', `Singularity Core relay handoff completed once on plate.`, {
      objectId: obj.id,
      incomingUnitId,
      receiverUnitId: receiver.id,
      substituteUsed: Boolean(substituteSpec),
    });
    return { ok: true, alreadyCompleted: false, code: null, receiverUnit: receiver, object: cloneObject(obj) };
  }

  markCompulsoryDropBlocked(objectId: string, blockedReason: string): CarriedObjectRecord | null {
    const obj = this._objects.get(objectId);
    if (!obj) return null;
    obj.compulsoryDropBlocked = true;
    if (obj.returnRoute) {
      obj.returnRoute = { ...obj.returnRoute, blockedReason };
      obj.returnRouteActive = true;
      obj.activeDestinationCoord = obj.returnRoute.returnCoord;
      obj.activeDestinationX = obj.returnRoute.returnX;
      obj.activeDestinationZ = obj.returnRoute.returnZ;
      obj.lastUpdatedTick = this._simTick;
      this._emit(
        'cargo.return_route_activated',
        `Compulsory drop blocked (${blockedReason}); activated documented return route "${obj.returnRoute.label}".`,
        {
          objectId: obj.id,
          blockedReason,
          routeId: obj.returnRoute.routeId,
          returnCoord: obj.returnRoute.returnCoord,
          waypoints: [...obj.returnRoute.waypoints],
        }
      );
    }
    return cloneObject(obj);
  }

  deliverObject(
    objectId: string,
    unitId: number,
    options?: {
      readonly maxRange?: number;
      readonly knowledgeCtx?: KnowledgeGateContext;
      readonly handoverRequest?: Omit<HandoverWitnessRequest, 'subjectId' | 'x' | 'z' | 'coord'>;
    }
  ): {
    readonly delivered: boolean;
    readonly viaReturnRoute: boolean;
    readonly rewardGranted: boolean;
    readonly rewardAlreadyPaid: boolean;
    readonly witnessResult: HandoverWitnessResult | null;
    readonly object: CarriedObjectRecord | null;
  } {
    const obj = this._objects.get(objectId);
    const unit = this._units.get(unitId);
    if (!obj || !unit || unit.hp <= 0 || obj.carrierUnitId !== unitId || obj.state !== 'carried') {
      return {
        delivered: false,
        viaReturnRoute: false,
        rewardGranted: false,
        rewardAlreadyPaid: false,
        witnessResult: null,
        object: obj ? cloneObject(obj) : null,
      };
    }

    if (obj.compulsoryDropBlocked && !obj.returnRouteActive) {
      return {
        delivered: false,
        viaReturnRoute: false,
        rewardGranted: false,
        rewardAlreadyPaid: false,
        witnessResult: null,
        object: cloneObject(obj),
      };
    }

    const destX = obj.activeDestinationX;
    const destZ = obj.activeDestinationZ;
    const destCoord = obj.activeDestinationCoord ?? obj.coord;
    const range = options?.maxRange ?? DEFAULT_INTERACT_RANGE;
    if (destX != null && destZ != null && dist2D(unit.x, unit.z, destX, destZ) > range) {
      return {
        delivered: false,
        viaReturnRoute: obj.returnRouteActive,
        rewardGranted: false,
        rewardAlreadyPaid: false,
        witnessResult: null,
        object: cloneObject(obj),
      };
    }

    let witnessResult: HandoverWitnessResult | null = null;
    if (options?.knowledgeCtx) {
      witnessResult = this.verifyHandoverWitness(
        {
          id: options.handoverRequest?.id ?? `deliver:${obj.id}`,
          kind: options.handoverRequest?.kind ?? 'cargo_handover',
          subjectId: obj.id,
          coord: destCoord,
          x: destX ?? unit.x,
          z: destZ ?? unit.z,
          maxWitnessDistance: options.handoverRequest?.maxWitnessDistance ?? DEFAULT_WITNESS_RANGE,
          requiredUnitTypes: options.handoverRequest?.requiredUnitTypes,
          requiredUnitIds: options.handoverRequest?.requiredUnitIds,
          discoveryText: options.handoverRequest?.discoveryText ?? `Delivered ${obj.label} at ${destCoord}.`,
        },
        options.knowledgeCtx
      );
      if (!witnessResult.verified) {
        return {
          delivered: false,
          viaReturnRoute: obj.returnRouteActive,
          rewardGranted: false,
          rewardAlreadyPaid: false,
          witnessResult,
          object: cloneObject(obj),
        };
      }
    }

    obj.state = 'delivered';
    obj.carrierUnitId = null;
    obj.carrierTeam = null;
    if (destX != null && destZ != null) {
      obj.x = destX;
      obj.z = destZ;
    }
    obj.coord = destCoord;
    obj.lastUpdatedTick = this._simTick;

    let rewardGranted = false;
    let rewardAlreadyPaid = false;
    if (obj.deliveryRewardId) {
      const payout = this.grantOneTimeReward(obj.deliveryRewardId, `deliver:${obj.id}`);
      rewardGranted = payout.granted;
      rewardAlreadyPaid = payout.alreadyPaid;
      obj.deliveryRewardPaid = true;
    }

    this._emit('cargo.delivered', `${unit.callsign} delivered ${obj.label} at ${destCoord}.`, {
      objectId: obj.id,
      unitId,
      coord: destCoord,
      viaReturnRoute: obj.returnRouteActive,
      rewardGranted,
      rewardAlreadyPaid,
    });
    return {
      delivered: true,
      viaReturnRoute: obj.returnRouteActive,
      rewardGranted,
      rewardAlreadyPaid,
      witnessResult,
      object: cloneObject(obj),
    };
  }

  private _checkEnemyBellExitInternal(obj: MutableCarriedObject): boolean {
    if (obj.objectClass !== 'singularity_core' || obj.state !== 'stolen_by_enemy') return false;
    if (obj.enemyExitX == null || obj.enemyExitZ == null) return false;
    if (dist2D(obj.x, obj.z, obj.enemyExitX, obj.enemyExitZ) <= obj.enemyExitRadius) {
      obj.state = 'departed_enemy_exit';
      obj.lastUpdatedTick = this._simTick;
      this._emit('bell.departed_enemy_exit', `Enemy escaped with the Singularity Core via ${obj.enemyExitCoord}.`, {
        objectId: obj.id,
        carrierUnitId: obj.carrierUnitId,
        enemyExitCoord: obj.enemyExitCoord,
      });
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Handover Witnesses (strict knowledgeGate current-sight & stealth parity)
  // ---------------------------------------------------------------------------

  verifyHandoverWitness(request: HandoverWitnessRequest, ctx: KnowledgeGateContext): HandoverWitnessResult {
    const { sim, world, viewer } = ctx;
    const contact: CampaignContactTruth | null = request.targetContactId
      ? (world.contacts.find((c) => c.id === request.targetContactId) ?? null)
      : null;

    const concealed =
      !viewer.ignoreFog &&
      Boolean(
        request.targetStealthed ||
        request.behindClosedShutter ||
        contact?.stealthed ||
        contact?.cloaked ||
        contact?.concealed ||
        contact?.behindClosedShutter
      );

    if (concealed) {
      this._emit('witness.handover_rejected', `Handover "${request.id}" rejected: target concealed.`, {
        requestId: request.id,
        code: 'TARGET_CONCEALED',
      });
      return {
        verified: false,
        code: 'TARGET_CONCEALED',
        witnessUnitId: null,
        witnessCallsign: null,
        discoveryMode: 'hidden',
        revealedText: null,
        rewardGranted: false,
        rewardAlreadyPaid: false,
      };
    }

    const inCurrentSight = isCampaignPointInCurrentSight(sim, request.x, request.z, viewer);
    if (!inCurrentSight) {
      const scanHit = hasAlliedRadarScanAt(sim, world, request.coord, request.x, request.z, viewer, concealed);
      const code = scanHit ? 'SCAN_ONLY_NOT_WITNESS' : 'NO_CURRENT_SIGHT';
      this._emit('witness.handover_rejected', `Handover "${request.id}" rejected: ${code}.`, {
        requestId: request.id,
        code,
        scanHit,
      });
      return {
        verified: false,
        code,
        witnessUnitId: null,
        witnessCallsign: null,
        discoveryMode: scanHit ? 'shape_contact' : 'hidden',
        revealedText: null,
        rewardGranted: false,
        rewardAlreadyPaid: false,
      };
    }

    const maxDist = request.maxWitnessDistance ?? DEFAULT_WITNESS_RANGE;
    const candidates = [...this._units.values()]
      .filter((u) => u.hp > 0 && isTeamAlly(sim, viewer, u.team))
      .sort((a, b) => a.id - b.id);

    let inRangeAny = false;
    let chosen: MutableActorUnit | null = null;
    for (const u of candidates) {
      if (dist2D(u.x, u.z, request.x, request.z) > maxDist) continue;
      inRangeAny = true;
      if (request.requiredUnitIds && request.requiredUnitIds.length > 0 && !request.requiredUnitIds.includes(u.id)) {
        continue;
      }
      if (
        request.requiredUnitTypes &&
        request.requiredUnitTypes.length > 0 &&
        !request.requiredUnitTypes.includes(u.type)
      ) {
        continue;
      }
      chosen = u;
      break;
    }

    if (!chosen) {
      const code = inRangeAny ? 'WITNESS_TYPE_MISMATCH' : 'NO_FRIENDLY_WITNESS_IN_RANGE';
      this._emit('witness.handover_rejected', `Handover "${request.id}" rejected: ${code}.`, {
        requestId: request.id,
        code,
      });
      return {
        verified: false,
        code,
        witnessUnitId: null,
        witnessCallsign: null,
        discoveryMode: 'shape_contact',
        revealedText: null,
        rewardGranted: false,
        rewardAlreadyPaid: false,
      };
    }

    let rewardGranted = false;
    let rewardAlreadyPaid = false;
    if (request.rewardId) {
      const payout = this.grantOneTimeReward(request.rewardId, `witness:${request.id}`);
      rewardGranted = payout.granted;
      rewardAlreadyPaid = payout.alreadyPaid;
    }

    const revealedText = request.discoveryText ?? contact?.passengerIdentity ?? contact?.noteText ?? request.subjectId;
    this._emit('witness.handover_verified', `${chosen.callsign} verified ${request.kind} at ${request.coord}.`, {
      requestId: request.id,
      kind: request.kind,
      subjectId: request.subjectId,
      witnessUnitId: chosen.id,
      witnessCallsign: chosen.callsign,
      coord: request.coord,
    });
    return {
      verified: true,
      code: null,
      witnessUnitId: chosen.id,
      witnessCallsign: chosen.callsign,
      discoveryMode: 'witnessed_discovery',
      revealedText,
      rewardGranted,
      rewardAlreadyPaid,
    };
  }

  // ---------------------------------------------------------------------------
  // Protected Civilians & Escorts (anti-shield & briefing mortality invariants)
  // ---------------------------------------------------------------------------

  registerCivilian(def: ProtectedCivilianDef): ProtectedCivilianRecord {
    if (def.cannotActAsShield !== true) {
      throw new Error(`CIVILIAN_SHIELD_FORBIDDEN: Civilian "${def.id}" must declare cannotActAsShield: true.`);
    }
    if (
      def.protectionPolicy === 'vulnerable_declared' &&
      (!def.briefingDeclaredMortality || !def.briefingMortalityWarning?.trim())
    ) {
      throw new Error(
        `UNDECLARED_CIVILIAN_MORTALITY: Vulnerable civilian "${def.id}" must declare briefingDeclaredMortality and briefingMortalityWarning upfront.`
      );
    }
    const civ: MutableCivilian = {
      id: def.id,
      name: def.name,
      role: def.role,
      team: def.team,
      protectionPolicy: def.protectionPolicy,
      cannotActAsShield: true,
      briefingDeclaredMortality: def.briefingDeclaredMortality,
      briefingMortalityWarning: def.briefingMortalityWarning ?? null,
      state: def.initialState,
      coord: def.coord,
      x: def.x,
      z: def.z,
      hp: def.hp,
      maxHp: def.maxHp,
      witnessedByUnitId: null,
      witnessedAtTick: null,
      escortUnitId: null,
      repairProgressMs: 0,
      repairTargetMs: Math.max(0, Math.round((def.repairHoldSec ?? 0) * 1000)),
      publicLineCoord: def.publicLineCoord ?? null,
      extractionCoord: def.extractionCoord ?? null,
      extractionX: def.extractionX ?? null,
      extractionZ: def.extractionZ ?? null,
      extractionRadius: def.extractionRadius ?? DEFAULT_EXTRACTION_RADIUS,
      shieldedBlockCount: 0,
      linkedContactId: def.linkedContactId ?? null,
      startsHidden: Boolean(def.startsHidden),
      unstallRewardId: def.unstallRewardId ?? null,
      extractionRewardId: def.extractionRewardId ?? null,
    };
    this._civilianDefs.set(def.id, def);
    this._civilians.set(def.id, civ);
    return cloneCivilian(civ);
  }

  getCivilian(civilianId: string): ProtectedCivilianRecord | null {
    const c = this._civilians.get(civilianId);
    return c ? cloneCivilian(c) : null;
  }

  getCivilians(): readonly ProtectedCivilianRecord[] {
    return [...this._civilians.values()].map(cloneCivilian);
  }

  assignCivilianRole(civilianId: string, role: string): CivilianShieldCheckResult {
    const civ = this._civilians.get(civilianId);
    const check = evaluateCivilianShieldAssignment(civ ? cloneCivilian(civ) : null, role);
    if (!check.allowed && civ && check.code === 'CIVILIAN_SHIELD_FORBIDDEN') {
      civ.shieldedBlockCount += 1;
      this._emit('civilian.shield_blocked', `Blocked shield role "${role}" on civilian "${civ.name}".`, {
        civilianId,
        role,
        code: check.code,
      });
    }
    return check;
  }

  /**
   * Resolves incoming combat damage against a civilian actor.
   * - If damage was redirected/intercepted to soak fire meant for combat escorts (`meantForEscortUnitId != null`),
   *   it is strictly rejected with `CIVILIAN_SHIELD_FORBIDDEN` and deals 0 damage to the civilian.
   * - For `story_protected` civilians under ambient pressure, transitions safely to `retreating` / `at_public_line`
   *   / `waiting_for_recovery` without dying.
   */
  resolveIncomingDamageForCivilian(
    civilianId: string,
    damage: number,
    options?: {
      readonly meantForEscortUnitId?: number | null;
      readonly fallbackState?: 'stalled' | 'retreating' | 'at_public_line' | 'waiting_for_recovery';
    }
  ): {
    readonly appliedDamage: number;
    readonly rejectedAsShield: boolean;
    readonly code: 'CIVILIAN_SHIELD_FORBIDDEN' | null;
    readonly civilian: ProtectedCivilianRecord | null;
  } {
    const civ = this._civilians.get(civilianId);
    if (!civ) return { appliedDamage: 0, rejectedAsShield: false, code: null, civilian: null };
    if (options?.meantForEscortUnitId != null) {
      civ.shieldedBlockCount += 1;
      this._emit(
        'civilian.shield_blocked',
        `Rejected combat damage soak on civilian "${civ.name}" meant for escort #${options.meantForEscortUnitId}.`,
        { civilianId, meantForEscortUnitId: options.meantForEscortUnitId, blockedDamage: damage }
      );
      return {
        appliedDamage: 0,
        rejectedAsShield: true,
        code: 'CIVILIAN_SHIELD_FORBIDDEN',
        civilian: cloneCivilian(civ),
      };
    }

    const dmg = Math.max(0, damage);
    if (civ.protectionPolicy === 'story_protected') {
      const nextHp = Math.max(1, civ.hp - Math.min(dmg, Math.max(0, civ.hp - 1)));
      const appliedDamage = civ.hp - nextHp;
      civ.hp = nextHp;
      const nextState = options?.fallbackState ?? (civ.publicLineCoord ? 'at_public_line' : 'waiting_for_recovery');
      if (civ.state !== nextState) {
        const prev = civ.state;
        civ.state = nextState;
        const def = this._civilianDefs.get(civilianId);
        if (nextState === 'at_public_line' && def?.publicLineX != null && def?.publicLineZ != null) {
          civ.x = def.publicLineX;
          civ.z = def.publicLineZ;
          if (def.publicLineCoord) civ.coord = def.publicLineCoord;
        }
        this._emit('civilian.state_changed', `Protected civilian "${civ.name}" transitioned ${prev} -> ${nextState}.`, {
          civilianId,
          previousState: prev,
          nextState,
        });
      }
      return { appliedDamage, rejectedAsShield: false, code: null, civilian: cloneCivilian(civ) };
    }

    const prevHp = civ.hp;
    civ.hp = Math.max(0, civ.hp - dmg);
    const appliedDamage = prevHp - civ.hp;
    if (civ.hp <= 0 && civ.state !== 'lost') {
      const prev = civ.state;
      civ.state = 'lost';
      this._emit('civilian.state_changed', `Declared vulnerable civilian "${civ.name}" lost.`, {
        civilianId,
        previousState: prev,
        nextState: 'lost',
        briefingDeclaredMortality: civ.briefingDeclaredMortality,
      });
    }
    return { appliedDamage, rejectedAsShield: false, code: null, civilian: cloneCivilian(civ) };
  }

  witnessCivilian(
    civilianId: string,
    knowledgeCtx: KnowledgeGateContext,
    requiredUnitTypes?: readonly string[]
  ): HandoverWitnessResult {
    const civ = this._civilians.get(civilianId);
    if (!civ) {
      return {
        verified: false,
        code: 'NO_CURRENT_SIGHT',
        witnessUnitId: null,
        witnessCallsign: null,
        discoveryMode: 'hidden',
        revealedText: null,
        rewardGranted: false,
        rewardAlreadyPaid: false,
      };
    }
    const def = this._civilianDefs.get(civilianId);
    const res = this.verifyHandoverWitness(
      {
        id: `witness-civilian:${civ.id}`,
        kind: 'identify_driver',
        subjectId: civ.id,
        coord: civ.coord,
        x: civ.x,
        z: civ.z,
        maxWitnessDistance: def?.escortProximityRadius ?? DEFAULT_WITNESS_RANGE,
        requiredUnitTypes,
        targetContactId: civ.linkedContactId ?? undefined,
        discoveryText: `${civ.name} sighted at ${civ.coord}.`,
      },
      knowledgeCtx
    );
    if (res.verified && res.witnessUnitId != null) {
      civ.witnessedByUnitId = res.witnessUnitId;
      civ.witnessedAtTick = this._simTick;
      civ.escortUnitId = res.witnessUnitId;
    }
    return res;
  }

  advanceCivilianRepairHold(civilianId: string, dtMs: number): ProtectedCivilianRecord | null {
    const civ = this._civilians.get(civilianId);
    const def = this._civilianDefs.get(civilianId);
    if (!civ || civ.state === 'extracted' || civ.state === 'lost') return civ ? cloneCivilian(civ) : null;
    const radius = def?.escortProximityRadius ?? DEFAULT_INTERACT_RANGE;
    const escortNearby = [...this._units.values()].some(
      (u) => u.hp > 0 && u.team === this.playerTeam && dist2D(u.x, u.z, civ.x, civ.z) <= radius
    );
    if (escortNearby && civ.repairProgressMs < civ.repairTargetMs) {
      civ.repairProgressMs = Math.min(civ.repairTargetMs, civ.repairProgressMs + Math.max(0, Math.round(dtMs)));
    }
    return cloneCivilian(civ);
  }

  unstallCivilian(
    civilianId: string,
    knowledgeCtx: KnowledgeGateContext
  ): {
    readonly unstalled: boolean;
    readonly reason: string | null;
    readonly civilian: ProtectedCivilianRecord | null;
  } {
    const civ = this._civilians.get(civilianId);
    const def = this._civilianDefs.get(civilianId);
    if (!civ) return { unstalled: false, reason: 'ACTOR_NOT_FOUND', civilian: null };
    if (def?.requiresWitnessToUnstall !== false && civ.witnessedByUnitId == null) {
      const witnessCheck = this.witnessCivilian(civilianId, knowledgeCtx);
      if (!witnessCheck.verified) {
        return { unstalled: false, reason: witnessCheck.code ?? 'NO_CURRENT_SIGHT', civilian: cloneCivilian(civ) };
      }
    }
    const radius = def?.escortProximityRadius ?? DEFAULT_INTERACT_RANGE;
    const escort = [...this._units.values()]
      .filter((u) => u.hp > 0 && u.team === this.playerTeam && dist2D(u.x, u.z, civ.x, civ.z) <= radius)
      .sort((a, b) => a.id - b.id)[0];
    if (!escort) {
      return { unstalled: false, reason: 'NO_ESCORT_IN_PROXIMITY', civilian: cloneCivilian(civ) };
    }
    if (civ.repairTargetMs > 0 && civ.repairProgressMs < civ.repairTargetMs) {
      return { unstalled: false, reason: 'REPAIR_HOLD_INCOMPLETE', civilian: cloneCivilian(civ) };
    }
    const prev = civ.state;
    civ.state = 'escorted';
    civ.escortUnitId = escort.id;
    if (civ.unstallRewardId) {
      this.grantOneTimeReward(civ.unstallRewardId, `unstall:${civ.id}`);
    }
    this._emit('civilian.state_changed', `${civ.name} unstalled under escort ${escort.callsign}.`, {
      civilianId: civ.id,
      previousState: prev,
      nextState: 'escorted',
      escortUnitId: escort.id,
    });
    return { unstalled: true, reason: null, civilian: cloneCivilian(civ) };
  }

  moveCivilian(
    civilianId: string,
    x: number,
    z: number,
    coord: SurveyGridCoord,
    escortUnitId?: number
  ): { readonly moved: boolean; readonly extracted: boolean; readonly civilian: ProtectedCivilianRecord | null } {
    const civ = this._civilians.get(civilianId);
    if (!civ || (civ.state !== 'escorted' && civ.state !== 'en_route' && civ.state !== 'active')) {
      return { moved: false, extracted: false, civilian: civ ? cloneCivilian(civ) : null };
    }
    civ.x = x;
    civ.z = z;
    civ.coord = coord;
    civ.state = 'en_route';
    if (escortUnitId != null) civ.escortUnitId = escortUnitId;

    let extracted = false;
    if (
      civ.extractionX != null &&
      civ.extractionZ != null &&
      dist2D(civ.x, civ.z, civ.extractionX, civ.extractionZ) <= civ.extractionRadius
    ) {
      civ.state = 'extracted';
      extracted = true;
      if (civ.extractionRewardId) {
        this.grantOneTimeReward(civ.extractionRewardId, `extract:${civ.id}`);
      }
      this._emit('civilian.extracted', `${civ.name} reached extraction at ${civ.extractionCoord ?? coord}.`, {
        civilianId: civ.id,
        coord: civ.extractionCoord ?? coord,
        escortUnitId: civ.escortUnitId,
      });
    }
    return { moved: true, extracted, civilian: cloneCivilian(civ) };
  }

  // ---------------------------------------------------------------------------
  // Emergency Replacements (Shift Spare — never grants unearned plans)
  // ---------------------------------------------------------------------------

  registerShiftSpare(def: ShiftSpareDef): ShiftSpareRecord {
    if (def.grantsProductionPlan !== false) {
      throw new Error(`Shift spare "${def.id}" must never grant production plans.`);
    }
    const spare: MutableShiftSpare = {
      id: def.id,
      team: def.team,
      workerUnitType: def.workerUnitType,
      status: 'standby',
      entryCoord: def.entryCoord,
      entryX: def.entryX,
      entryZ: def.entryZ,
      roadClear: true,
      roadBlockedByUnitIds: [],
      dispatchCount: 0,
      maxDispatches: Math.max(1, def.maxDispatches ?? 1),
      lastDispatchedUnitId: null,
      lastDispatchedAtTick: null,
      grantsProductionPlan: false,
      grantedPlanIds: [],
    };
    this._shiftSpareDefs.set(def.id, def);
    this._shiftSpares.set(def.id, spare);
    this._refreshShiftSpareRoad(spare);
    return cloneShiftSpare(spare);
  }

  getShiftSpare(spareId: string): ShiftSpareRecord | null {
    const s = this._shiftSpares.get(spareId);
    return s ? cloneShiftSpare(s) : null;
  }

  private _refreshShiftSpareRoad(spare: MutableShiftSpare): boolean {
    const def = this._shiftSpareDefs.get(spare.id);
    if (!def) return true;
    const blockers: number[] = [];
    for (const u of this._units.values()) {
      if (u.hp <= 0 || u.team === spare.team) continue;
      const onRoad = def.roadCheckPoints.some((pt) => dist2D(u.x, u.z, pt.x, pt.z) <= def.roadClearRadius);
      if (onRoad) blockers.push(u.id);
    }
    blockers.sort((a, b) => a - b);
    spare.roadBlockedByUnitIds = blockers;
    spare.roadClear = blockers.length === 0;
    return spare.roadClear;
  }

  dispatchShiftSpare(
    spareId: string,
    options?: ShiftSpareDispatchOptions
  ): {
    readonly dispatched: boolean;
    readonly reason: string | null;
    readonly spawnedUnit: CampaignActorUnit | null;
    readonly spare: ShiftSpareRecord | null;
    readonly grantedPlanIds: readonly string[];
  } {
    const spare = this._shiftSpares.get(spareId);
    if (!spare) {
      return { dispatched: false, reason: 'SPARE_NOT_FOUND', spawnedUnit: null, spare: null, grantedPlanIds: [] };
    }
    if (spare.dispatchCount >= spare.maxDispatches || spare.status === 'exhausted') {
      return {
        dispatched: false,
        reason: 'SPARE_EXHAUSTED',
        spawnedUnit: null,
        spare: cloneShiftSpare(spare),
        grantedPlanIds: [],
      };
    }
    if (spare.status !== 'queued_waiting_clear_road') {
      return {
        dispatched: false,
        reason: 'SPARE_NOT_QUEUED',
        spawnedUnit: null,
        spare: cloneShiftSpare(spare),
        grantedPlanIds: [],
      };
    }

    const roadClear = this._refreshShiftSpareRoad(spare);
    if (!roadClear) {
      return {
        dispatched: false,
        reason: 'ROAD_NOT_CLEAR',
        spawnedUnit: null,
        spare: cloneShiftSpare(spare),
        grantedPlanIds: [],
      };
    }

    // Strict guarantee: emergency shift spare arrives off-map without unlocking ANY production plan.
    const unitId = this._nextSyntheticUnitId++;
    const spawned = this.registerUnit({
      id: unitId,
      callsign: `Shift Spare ${spare.workerUnitType === 'harvester' ? 'Harvester' : 'Salvager'} #${spare.dispatchCount + 1}`,
      type: spare.workerUnitType,
      team: spare.team,
      x: spare.entryX,
      z: spare.entryZ,
      hp: 260,
      maxHp: 260,
      speed: 3.4,
      isHarvester: spare.workerUnitType === 'harvester',
      isSalvager: spare.workerUnitType === 'salvager',
    });

    spare.dispatchCount += 1;
    spare.lastDispatchedUnitId = spawned.id;
    spare.lastDispatchedAtTick = this._simTick;
    spare.status = spare.dispatchCount >= spare.maxDispatches ? 'exhausted' : 'dispatched';
    spare.grantedPlanIds = [];

    this._emit('shift_spare.dispatched', `Dispatched off-map shift spare ${spawned.callsign} at ${spare.entryCoord}.`, {
      spareId: spare.id,
      spawnedUnitId: spawned.id,
      workerUnitType: spare.workerUnitType,
      grantsProductionPlan: false,
      rosterPolicyHasPlan: options?.rosterPolicy
        ? options.rosterPolicy.allowedTrainableUnits.has(spare.workerUnitType)
        : null,
    });
    return {
      dispatched: true,
      reason: null,
      spawnedUnit: spawned,
      spare: cloneShiftSpare(spare),
      grantedPlanIds: [],
    };
  }

  // ---------------------------------------------------------------------------
  // Reversible Errands (Side Streets)
  // ---------------------------------------------------------------------------

  registerErrand(def: ReversibleErrandDef): ReversibleErrandRecord {
    const errand: MutableErrand = {
      id: def.id,
      title: def.title,
      callerName: def.callerName,
      status: 'available',
      assignedUnitId: null,
      parcelId: def.parcelId ?? null,
      acceptCount: 0,
      abandonCount: 0,
      returnToBayCount: 0,
      completionCount: 0,
      lastAbandonReason: null,
      clockStarted: false,
      clockElapsedMs: 0,
      clockDurationMs: def.durationSec != null ? Math.round(def.durationSec * 1000) : null,
      rewardId: def.rewardId,
      rewardPaid: this._paidRewardIds.has(def.rewardId),
      physicalRule: def.physicalRule,
    };
    this._errandDefs.set(def.id, def);
    this._errands.set(def.id, errand);
    return cloneErrand(errand);
  }

  getErrand(errandId: string): ReversibleErrandRecord | null {
    const e = this._errands.get(errandId);
    return e ? cloneErrand(e) : null;
  }

  acceptErrand(
    errandId: string,
    unitId: number
  ): { readonly accepted: boolean; readonly errand: ReversibleErrandRecord | null } {
    const errand = this._errands.get(errandId);
    const unit = this._units.get(unitId);
    if (!errand || !unit || unit.hp <= 0) {
      return { accepted: false, errand: errand ? cloneErrand(errand) : null };
    }
    if (errand.status !== 'available' && errand.status !== 'returned_to_bay' && errand.status !== 'abandoned') {
      return { accepted: false, errand: cloneErrand(errand) };
    }
    errand.status = 'active';
    errand.assignedUnitId = unit.id;
    errand.acceptCount += 1;
    errand.clockStarted = true;
    if (errand.parcelId) {
      const obj = this._objects.get(errand.parcelId);
      if (obj && (obj.state === 'staged' || obj.state === 'returned_to_bay' || obj.state === 'dropped')) {
        obj.state = 'carried';
        obj.carrierUnitId = unit.id;
        obj.carrierTeam = unit.team;
        obj.x = unit.x;
        obj.z = unit.z;
        obj.lastUpdatedTick = this._simTick;
      }
    }
    this._emit('errand.accepted', `${unit.callsign} accepted errand "${errand.title}".`, {
      errandId: errand.id,
      unitId: unit.id,
      parcelId: errand.parcelId,
    });
    return { accepted: true, errand: cloneErrand(errand) };
  }

  abandonErrand(errandId: string, reason: ErrandAbandonReason): ReversibleErrandRecord | null {
    const errand = this._errands.get(errandId);
    const def = this._errandDefs.get(errandId);
    if (!errand || errand.status !== 'active') return errand ? cloneErrand(errand) : null;
    const prevUnitId = errand.assignedUnitId;
    errand.assignedUnitId = null;
    errand.abandonCount += 1;
    errand.lastAbandonReason = reason;
    errand.status = reason === 'returned_to_bay' ? 'returned_to_bay' : 'abandoned';
    if (reason === 'returned_to_bay') errand.returnToBayCount += 1;

    if (errand.parcelId && def) {
      const obj = this._objects.get(errand.parcelId);
      if (obj && obj.carrierUnitId === prevUnitId) {
        obj.carrierUnitId = null;
        obj.carrierTeam = null;
        obj.state = 'returned_to_bay';
        obj.x = def.departureBayX;
        obj.z = def.departureBayZ;
        obj.coord = def.departureBayCoord;
        obj.lastUpdatedTick = this._simTick;
        this._emit('cargo.returned_to_bay', `${obj.label} returned to departure bay at ${def.departureBayCoord}.`, {
          objectId: obj.id,
          errandId: errand.id,
          departureBayCoord: def.departureBayCoord,
        });
      }
    }
    this._emit(
      reason === 'returned_to_bay' ? 'errand.returned_to_bay' : 'errand.abandoned',
      `Errand "${errand.title}" cleanly ${reason === 'returned_to_bay' ? 'returned to departure bay' : 'abandoned'}.`,
      { errandId: errand.id, previousUnitId: prevUnitId, reason }
    );
    return cloneErrand(errand);
  }

  returnErrandToDepartureBay(
    errandId: string,
    unitId: number,
    maxRange = DEFAULT_INTERACT_RANGE
  ): { readonly returned: boolean; readonly reason: string | null; readonly errand: ReversibleErrandRecord | null } {
    const errand = this._errands.get(errandId);
    const def = this._errandDefs.get(errandId);
    const unit = this._units.get(unitId);
    if (!errand || !def || !unit || unit.hp <= 0 || errand.status !== 'active' || errand.assignedUnitId !== unitId) {
      return { returned: false, reason: 'ERRAND_NOT_ACTIVE_FOR_UNIT', errand: errand ? cloneErrand(errand) : null };
    }
    if (dist2D(unit.x, unit.z, def.departureBayX, def.departureBayZ) > maxRange) {
      return { returned: false, reason: 'OUT_OF_DEPARTURE_BAY_RANGE', errand: cloneErrand(errand) };
    }
    const updated = this.abandonErrand(errandId, 'returned_to_bay');
    return { returned: true, reason: null, errand: updated };
  }

  completeErrand(
    errandId: string,
    unitId: number
  ): {
    readonly completed: boolean;
    readonly rewardGranted: boolean;
    readonly rewardAlreadyPaid: boolean;
    readonly errand: ReversibleErrandRecord | null;
  } {
    const errand = this._errands.get(errandId);
    const unit = this._units.get(unitId);
    if (!errand || !unit || unit.hp <= 0 || errand.status !== 'active' || errand.assignedUnitId !== unitId) {
      return {
        completed: false,
        rewardGranted: false,
        rewardAlreadyPaid: false,
        errand: errand ? cloneErrand(errand) : null,
      };
    }
    errand.status = 'completed';
    errand.assignedUnitId = null;
    errand.completionCount += 1;
    if (errand.parcelId) {
      const obj = this._objects.get(errand.parcelId);
      const def = this._errandDefs.get(errandId);
      if (obj && def) {
        obj.state = 'delivered';
        obj.carrierUnitId = null;
        obj.carrierTeam = null;
        obj.x = def.deliveryX;
        obj.z = def.deliveryZ;
        obj.coord = def.deliveryCoord;
        obj.lastUpdatedTick = this._simTick;
      }
    }
    const payout = this.grantOneTimeReward(errand.rewardId, `errand:${errand.id}`);
    errand.rewardPaid = true;
    this._emit('errand.completed', `${unit.callsign} completed errand "${errand.title}".`, {
      errandId: errand.id,
      unitId,
      rewardId: errand.rewardId,
      rewardGranted: payout.granted,
      rewardAlreadyPaid: payout.alreadyPaid,
    });
    return {
      completed: true,
      rewardGranted: payout.granted,
      rewardAlreadyPaid: payout.alreadyPaid,
      errand: cloneErrand(errand),
    };
  }

  // ---------------------------------------------------------------------------
  // Non-blocking Conversations & Immediate Urgent Orders (Field Guide Rule 5)
  // ---------------------------------------------------------------------------

  startConversation(def: OptionalConversationDef): ConversationRecord {
    this._conversationDefs.set(def.id, def);
    const first = def.lines[0];
    const conv: MutableConversation = {
      id: def.id,
      title: def.title,
      optional: def.optional,
      status: first ? 'playing' : 'completed',
      currentLineIndex: 0,
      lineElapsedMs: 0,
      linkedErrandId: def.linkedErrandId ?? null,
      droppedAtTick: null,
      droppedByOrderId: null,
      spokenLineIds: first ? [first.id] : [],
      unreadLineIds: def.lines.slice(1).map((l) => l.id),
    };
    this._conversations.set(def.id, conv);
    if (first) {
      this._conversationLog.push({
        conversationId: def.id,
        lineId: first.id,
        speaker: first.speaker,
        verbatimText: first.verbatimText,
        soundDescription: first.soundDescription,
        deliveryStatus: 'spoken',
        recordedAtTick: this._simTick,
      });
    }
    this._emit('conversation.started', `Conversation "${def.title}" started.`, {
      conversationId: def.id,
      optional: def.optional,
      lineCount: def.lines.length,
    });
    return cloneConversation(conv);
  }

  getConversation(conversationId: string): ConversationRecord | null {
    const c = this._conversations.get(conversationId);
    return c ? cloneConversation(c) : null;
  }

  getConversationLog(): readonly StoredConversationEntry[] {
    return this._conversationLog.map((e) => ({ ...e }));
  }

  /**
   * Issues an ordinary or urgent player order (move, redirect, attack, escort, return_bay).
   * - Immediately honors the order on the current tick (never blocked by speech/dialogue).
   * - Deduplicates by `orderId` (never double-dispatches).
   * - Cleanly drops any playing optional voice conversation, archiving all unread lines verbatim
   *   with plain-text sound descriptions in the conversation log.
   * - Preserves active errand state cleanly (or cleanly abandons / returns to bay when requested).
   */
  issueUnitOrder(
    unitId: number,
    order: {
      readonly orderId: string;
      readonly kind: CampaignUnitOrder['kind'];
      readonly targetX: number;
      readonly targetZ: number;
      readonly targetCoord?: SurveyGridCoord;
      readonly targetEntityId?: number | string;
      readonly urgent?: boolean;
      readonly abandonActiveErrand?: boolean;
    }
  ): {
    readonly honored: boolean;
    readonly duplicateBlocked: boolean;
    readonly droppedConversationIds: readonly string[];
    readonly storedUnreadLineCount: number;
    readonly affectedErrandId: string | null;
    readonly order: CampaignUnitOrder | null;
  } {
    const unit = this._units.get(unitId);
    if (!unit || unit.hp <= 0) {
      return {
        honored: false,
        duplicateBlocked: false,
        droppedConversationIds: [],
        storedUnreadLineCount: 0,
        affectedErrandId: null,
        order: null,
      };
    }
    if (this._honoredOrderIds.has(order.orderId)) {
      return {
        honored: false,
        duplicateBlocked: true,
        droppedConversationIds: [],
        storedUnreadLineCount: 0,
        affectedErrandId: null,
        order: unit.activeOrder ? { ...unit.activeOrder } : null,
      };
    }

    const urgent = order.urgent !== false;
    const droppedConversationIds: string[] = [];
    let storedUnreadLineCount = 0;

    if (urgent) {
      for (const conv of this._conversations.values()) {
        if (conv.status !== 'playing' || !conv.optional) continue;
        const def = this._conversationDefs.get(conv.id);
        conv.status = 'dropped_by_urgent_order';
        conv.droppedAtTick = this._simTick;
        conv.droppedByOrderId = order.orderId;
        droppedConversationIds.push(conv.id);
        if (def) {
          for (let i = conv.currentLineIndex + 1; i < def.lines.length; i++) {
            const line = def.lines[i];
            if (!this._conversationLog.some((e) => e.conversationId === conv.id && e.lineId === line.id)) {
              this._conversationLog.push({
                conversationId: conv.id,
                lineId: line.id,
                speaker: line.speaker,
                verbatimText: line.verbatimText,
                soundDescription: line.soundDescription,
                deliveryStatus: 'stored_unread',
                recordedAtTick: this._simTick,
              });
              storedUnreadLineCount += 1;
            }
          }
        }
        this._emit(
          'conversation.dropped_for_urgent_order',
          `Dropped optional speech "${conv.title}" for urgent order ${order.orderId}; stored unread lines.`,
          {
            conversationId: conv.id,
            orderId: order.orderId,
            unreadLineIds: [...conv.unreadLineIds],
          }
        );
      }
    }

    const acceptedOrder: CampaignUnitOrder = {
      orderId: order.orderId,
      kind: order.kind,
      issuedAtTick: this._simTick,
      targetX: order.targetX,
      targetZ: order.targetZ,
      ...(order.targetCoord ? { targetCoord: order.targetCoord } : {}),
      ...(order.targetEntityId !== undefined ? { targetEntityId: order.targetEntityId } : {}),
      urgent,
      interruptedConversationId: droppedConversationIds[0] ?? null,
    };
    this._honoredOrderIds.add(order.orderId);
    unit.activeOrder = acceptedOrder;

    let affectedErrandId: string | null = null;
    for (const errand of this._errands.values()) {
      if (errand.status !== 'active' || errand.assignedUnitId !== unitId) continue;
      affectedErrandId = errand.id;
      if (order.kind === 'return_bay') {
        this.abandonErrand(errand.id, 'returned_to_bay');
      } else if (order.abandonActiveErrand) {
        this.abandonErrand(errand.id, urgent ? 'urgent_redirect' : 'move_order');
      }
    }

    this._emit('order.honored', `Honored ${order.kind} order "${order.orderId}" for ${unit.callsign}.`, {
      orderId: order.orderId,
      unitId,
      kind: order.kind,
      droppedConversationIds,
      storedUnreadLineCount,
      affectedErrandId,
    });
    return {
      honored: true,
      duplicateBlocked: false,
      droppedConversationIds,
      storedUnreadLineCount,
      affectedErrandId,
      order: { ...acceptedOrder },
    };
  }

  // ---------------------------------------------------------------------------
  // Deterministic Simulation Step (20 Hz default = 50ms)
  // ---------------------------------------------------------------------------

  step(dtMs = DEFAULT_STEP_MS): void {
    const delta = Math.max(1, Math.round(dtMs));
    this._simTick += 1;

    for (const conv of this._conversations.values()) {
      if (conv.status !== 'playing') continue;
      const def = this._conversationDefs.get(conv.id);
      if (!def) continue;
      conv.lineElapsedMs += delta;
      const curLine = def.lines[conv.currentLineIndex];
      if (!curLine) {
        conv.status = 'completed';
        continue;
      }
      if (conv.lineElapsedMs >= curLine.durationMs) {
        conv.lineElapsedMs = 0;
        conv.currentLineIndex += 1;
        const nextLine = def.lines[conv.currentLineIndex];
        if (nextLine) {
          conv.spokenLineIds.push(nextLine.id);
          conv.unreadLineIds = conv.unreadLineIds.filter((id) => id !== nextLine.id);
          this._conversationLog.push({
            conversationId: conv.id,
            lineId: nextLine.id,
            speaker: nextLine.speaker,
            verbatimText: nextLine.verbatimText,
            soundDescription: nextLine.soundDescription,
            deliveryStatus: 'spoken',
            recordedAtTick: this._simTick,
          });
        } else {
          conv.status = 'completed';
          this._emit('conversation.completed', `Conversation "${conv.title}" completed.`, {
            conversationId: conv.id,
          });
        }
      }
    }

    for (const errand of this._errands.values()) {
      if (errand.status === 'active' && errand.clockStarted) {
        errand.clockElapsedMs += delta;
      }
    }

    for (const civ of this._civilians.values()) {
      if (civ.repairTargetMs > 0 && civ.repairProgressMs < civ.repairTargetMs) {
        this.advanceCivilianRepairHold(civ.id, delta);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Pure Read-Only Knowledge-Gated Projections & Invariant Verification
  // ---------------------------------------------------------------------------

  /**
   * Pure, zero-mutation viewer projection adhering strictly to `knowledgeGate.ts` FoW & stealth rules.
   * Hidden/unseen/stealthed enemy units, hidden civilians, and unseen un-witnessed contacts NEVER leak!
   */
  projectForViewer(ctx: KnowledgeGateContext): ProjectedVisibleActorSnapshot {
    const { sim, world, viewer } = ctx;
    const concealedContactIds: string[] = [];

    const visibleUnits: CampaignActorUnit[] = [];
    for (const u of [...this._units.values()].sort((a, b) => a.id - b.id)) {
      if (u.hp <= 0) continue;
      const allied = isTeamAlly(sim, viewer, u.team);
      if (viewer.ignoreFog || allied) {
        visibleUnits.push(cloneUnit(u));
        continue;
      }
      const hidden = u.stealthed || u.cloaked || u.concealed || u.behindClosedShutter;
      const inSight = isCampaignPointInCurrentSight(sim, u.x, u.z, viewer);
      if (!hidden && inSight) {
        visibleUnits.push(cloneUnit(u));
      } else {
        concealedContactIds.push(`unit:${u.id}`);
      }
    }

    const visibleObjects: CarriedObjectRecord[] = [];
    for (const obj of this._objects.values()) {
      const carriedByAlly = obj.carrierTeam != null && isTeamAlly(sim, viewer, obj.carrierTeam);
      const inSight = viewer.ignoreFog || carriedByAlly || isCampaignPointInCurrentSight(sim, obj.x, obj.z, viewer);
      if (inSight) {
        visibleObjects.push(cloneObject(obj));
      }
    }

    const visibleCivilians: ProtectedCivilianRecord[] = [];
    for (const civ of this._civilians.values()) {
      if (viewer.ignoreFog) {
        visibleCivilians.push(cloneCivilian(civ));
        continue;
      }
      const linkedContact = civ.linkedContactId
        ? (world.contacts.find((c) => c.id === civ.linkedContactId) ?? null)
        : null;
      if (linkedContact) {
        const contactProj = resolveCampaignContactObservation(sim, world, linkedContact, viewer);
        if (!contactProj || contactProj.discoveryMode !== 'witnessed_discovery') {
          concealedContactIds.push(linkedContact.id);
          continue;
        }
        visibleCivilians.push(cloneCivilian(civ));
        continue;
      }
      const inSight = isCampaignPointInCurrentSight(sim, civ.x, civ.z, viewer);
      const alreadyWitnessed = civ.witnessedByUnitId != null;
      if (inSight || (alreadyWitnessed && !civ.startsHidden)) {
        visibleCivilians.push(cloneCivilian(civ));
      } else {
        concealedContactIds.push(civ.id);
      }
    }

    return {
      scenarioId: this.scenarioId,
      viewerTeam: viewer.viewerTeam,
      tick: this._simTick,
      visibleUnits,
      visibleObjects,
      visibleCivilians,
      concealedContactIds: concealedContactIds.sort(),
      conversationLog: this.getConversationLog(),
    };
  }

  /** Audits all core #338 invariants deterministically across objects, rewards, civilians, spares, and FoW. */
  auditInvariants(
    knowledgeCtx?: KnowledgeGateContext,
    rosterPolicy?: CampaignChapterRosterPolicy | null
  ): CampaignActorInvariantReport {
    const violations: CampaignActorInvariantViolation[] = [];

    const cores = [...this._objects.values()].filter((o) => o.objectClass === 'singularity_core');
    if (cores.length > 1) {
      violations.push({
        code: 'DUPLICATE_SINGULARITY_CORE',
        subjectId: cores.map((c) => c.id).join(','),
        message: `Found ${cores.length} Singularity Cores; only 1 original Bell is allowed.`,
      });
    }

    for (const obj of this._objects.values()) {
      if (obj.state === 'dropped' && !isWorldPointStandable(obj.x, obj.z, this._standabilityGrid, this._tileSize)) {
        violations.push({
          code: 'CARGO_DROPPED_ON_UNSTANDABLE_TILE',
          subjectId: obj.id,
          message: `Dropped object "${obj.id}" rests on an unstandable tile at (${obj.x}, ${obj.z}).`,
        });
      }
    }

    for (const [rewardId, count] of this._rewardPayoutCounts.entries()) {
      if (count > 1) {
        violations.push({
          code: 'DUPLICATE_REWARD_PAYOUT',
          subjectId: rewardId,
          message: `Reward "${rewardId}" was paid ${count} times.`,
        });
      }
    }

    for (const civ of this._civilians.values()) {
      if (civ.cannotActAsShield !== true) {
        violations.push({
          code: 'CIVILIAN_SHIELD_VIOLATION',
          subjectId: civ.id,
          message: `Civilian "${civ.id}" missing cannotActAsShield invariant.`,
        });
      }
      if (
        civ.protectionPolicy === 'vulnerable_declared' &&
        (!civ.briefingDeclaredMortality || !civ.briefingMortalityWarning)
      ) {
        violations.push({
          code: 'UNDECLARED_CIVILIAN_MORTALITY',
          subjectId: civ.id,
          message: `Vulnerable civilian "${civ.id}" lacks upfront briefing mortality declaration.`,
        });
      }
    }

    for (const spare of this._shiftSpares.values()) {
      if (spare.grantsProductionPlan !== false || spare.grantedPlanIds.length > 0) {
        violations.push({
          code: 'UNEARNED_PLAN_GRANTED_BY_SHIFT_SPARE',
          subjectId: spare.id,
          message: `Shift spare "${spare.id}" illegally granted production plans.`,
        });
      }
      if (rosterPolicy && spare.dispatchCount > 0 && rosterPolicy.missionIndex === 1 && rosterPolicy.hasAnyProduction) {
        violations.push({
          code: 'UNEARNED_PLAN_GRANTED_BY_SHIFT_SPARE',
          subjectId: spare.id,
          message: `Shift spare "${spare.id}" must not unlock production on a detachment mission.`,
        });
      }
    }

    if (knowledgeCtx && !knowledgeCtx.viewer.ignoreFog) {
      const projection = this.projectForViewer(knowledgeCtx);
      for (const u of projection.visibleUnits) {
        const enemy = !isTeamAlly(knowledgeCtx.sim, knowledgeCtx.viewer, u.team);
        if (enemy && (u.stealthed || u.cloaked || u.concealed || u.behindClosedShutter)) {
          violations.push({
            code: 'HIDDEN_CONTACT_LEAKED',
            subjectId: `unit:${u.id}`,
            message: `Concealed hostile unit #${u.id} leaked into viewer projection.`,
          });
        }
      }
    }

    return { ok: violations.length === 0, violations };
  }

  // ---------------------------------------------------------------------------
  // Deterministic Serialization & Checkpoint Retry (Preserves paidRewardIds!)
  // ---------------------------------------------------------------------------

  serializeState(): CampaignActorsSnapshot {
    const rewardPayoutCounts: Record<string, number> = {};
    for (const [k, v] of [...this._rewardPayoutCounts.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      rewardPayoutCounts[k] = v;
    }
    return {
      schemaVersion: CAMPAIGN_ACTORS_SCHEMA_VERSION,
      scenarioId: this.scenarioId,
      commandId: this.commandId,
      playerTeam: this.playerTeam,
      simTick: this._simTick,
      paidRewardIds: [...this._paidRewardIds].sort(),
      rewardPayoutCounts,
      units: this.getUnits(),
      objects: this.getCarriedObjects(),
      civilians: this.getCivilians(),
      shiftSpares: [...this._shiftSpares.values()].map(cloneShiftSpare),
      errands: [...this._errands.values()].map(cloneErrand),
      partyGroups: this.getPartyGroups(),
      conversations: [...this._conversations.values()].map(cloneConversation),
      conversationLog: this.getConversationLog(),
      honoredOrderIds: [...this._honoredOrderIds].sort(),
      nextSyntheticUnitId: this._nextSyntheticUnitId,
    };
  }

  restoreState(snapshot: CampaignActorsSnapshot, preserveCurrentPaidRewards = false): void {
    const mergedPaid = new Set<string>(snapshot.paidRewardIds);
    const mergedCounts = new Map<string, number>(Object.entries(snapshot.rewardPayoutCounts));
    if (preserveCurrentPaidRewards) {
      for (const id of this._paidRewardIds) {
        mergedPaid.add(id);
        mergedCounts.set(id, Math.max(1, mergedCounts.get(id) ?? 0, this._rewardPayoutCounts.get(id) ?? 1));
      }
    }

    this._simTick = snapshot.simTick;
    this._nextSyntheticUnitId = snapshot.nextSyntheticUnitId;
    this._paidRewardIds = mergedPaid;
    this._rewardPayoutCounts = mergedCounts;
    this._honoredOrderIds = new Set(snapshot.honoredOrderIds);

    this._units.clear();
    for (const u of snapshot.units) this.registerUnit(u);

    this._objects.clear();
    for (const o of snapshot.objects) {
      this._objects.set(o.id, {
        ...o,
        deliveryRewardPaid: o.deliveryRewardId ? this._paidRewardIds.has(o.deliveryRewardId) : o.deliveryRewardPaid,
        lastSafeDrop: o.lastSafeDrop ? { ...o.lastSafeDrop } : null,
        returnRoute: o.returnRoute ? { ...o.returnRoute, waypoints: [...o.returnRoute.waypoints] } : null,
      });
    }

    this._civilians.clear();
    for (const c of snapshot.civilians) this._civilians.set(c.id, { ...c });

    this._shiftSpares.clear();
    for (const s of snapshot.shiftSpares) {
      this._shiftSpares.set(s.id, {
        ...s,
        roadBlockedByUnitIds: [...s.roadBlockedByUnitIds],
        grantedPlanIds: [...s.grantedPlanIds],
      });
    }

    this._errands.clear();
    for (const e of snapshot.errands) {
      this._errands.set(e.id, {
        ...e,
        rewardPaid: this._paidRewardIds.has(e.rewardId),
      });
    }

    this._partyGroups.clear();
    for (const g of snapshot.partyGroups) {
      this._partyGroups.set(g.id, {
        id: g.id,
        label: g.label,
        sectorCoord: g.sectorCoord,
        unitIds: [...g.unitIds],
        objectiveTag: g.objectiveTag,
      });
    }

    this._conversations.clear();
    for (const conv of snapshot.conversations) {
      this._conversations.set(conv.id, {
        ...conv,
        spokenLineIds: [...conv.spokenLineIds],
        unreadLineIds: [...conv.unreadLineIds],
      });
    }

    this._conversationLog = snapshot.conversationLog.map((entry) => ({ ...entry }));
  }

  saveCheckpoint(checkpointId: string): CampaignActorsSnapshot {
    const snap = this.serializeState();
    this._checkpoints.set(checkpointId, snap);
    return snap;
  }

  restoreCheckpoint(checkpointId: string): boolean {
    const snap = this._checkpoints.get(checkpointId);
    if (!snap) return false;
    this.restoreState(snap, true);
    return true;
  }
}
