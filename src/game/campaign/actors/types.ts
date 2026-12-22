/**
 * Deterministic contracts for campaign witnesses, couriers, carried objects, escorts,
 * protected civilians, emergency shift spares, reversible errands, separated parties,
 * and non-blocking conversations (#338).
 *
 * Pure deterministic data & type layer:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import type { CampaignCommandId, SurveyGridCoord } from '../types.js';
import type { CampaignKnowledgeSimLike, CampaignKnowledgeViewer, CampaignKnowledgeWorld } from '../knowledgeGate.js';
import type { CampaignChapterRosterPolicy } from '../chapterRoster.js';

export const CAMPAIGN_ACTORS_SCHEMA_VERSION = 1 as const;

/** Carrier movement speed multiplier while carrying the original Singularity Core (the Bell). */
export const BELL_CARRIER_SPEED_MULT = 0.65 as const;

/** Default standable ground drop search radius (in tiles) if last standable tile needs re-validation. */
export const DEFAULT_SAFE_DROP_SEARCH_RADIUS_TILES = 6 as const;

/** Disallowed unit types for carrying the original Singularity Core (matches CAMPAIGN_ENDING.rules). */
export const BELL_DISALLOWED_UNIT_TYPES = Object.freeze([
  'gunship',
  'interceptor',
  'dropship',
  'harvester',
  'salvager',
  'mcv',
] as const);

/** Strict two-class distinction between ordinary freight/parcels and the one original Singularity Core. */
export type CarriedObjectClass = 'ordinary_cargo' | 'singularity_core';

export type CarriedObjectState =
  | 'staged'
  | 'carried'
  | 'dropped'
  | 'delivered'
  | 'returned_to_bay'
  | 'stolen_by_enemy'
  | 'departed_enemy_exit';

export type OrdinaryCargoKind =
  | 'parcel'
  | 'medicine'
  | 'spring_clip'
  | 'manifest'
  | 'weigh_slip'
  | 'dinner_tin'
  | 'wax_record'
  | 'spare_wheel'
  | 'equipment';

export interface WorldPoint {
  readonly x: number;
  readonly z: number;
}

export interface TileCoord {
  readonly tx: number;
  readonly tz: number;
}

export interface StandableLocation extends WorldPoint {
  readonly tx: number;
  readonly tz: number;
  readonly coord?: SurveyGridCoord;
}

/** Pure walkability/standability probe for dropping cargo safely on ground where a new unit can stand. */
export interface StandabilityGridAdapter {
  readonly tileSize?: number;
  readonly isTileStandable?: (tx: number, tz: number) => boolean;
  readonly isWorldStandable?: (x: number, z: number) => boolean;
  readonly worldToTile?: (x: number, z: number) => TileCoord;
  readonly tileToWorld?: (tx: number, tz: number) => WorldPoint;
}

/** Minimal deterministic actor/unit state needed for courier, witness, escort, and party mechanics. */
export interface CampaignActorUnit {
  readonly id: number;
  readonly callsign: string;
  readonly type: string;
  readonly team: number;
  readonly x: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly speed: number;
  readonly sightTiles?: number;
  readonly partyGroupId?: string | null;
  readonly flying?: boolean;
  readonly isTransport?: boolean;
  readonly carryingUnitIds?: readonly number[];
  readonly garrisonedIn?: number | null;
  readonly inTransportId?: number | null;
  readonly isHarvester?: boolean;
  readonly isSalvager?: boolean;
  readonly isMcv?: boolean;
  readonly vehicleHeightClass?: 'low' | 'standard' | 'tall';
  readonly empTimer?: number;
  readonly stealthed?: boolean;
  readonly cloaked?: boolean;
  readonly concealed?: boolean;
  readonly behindClosedShutter?: boolean;
  readonly lastStandablePos?: StandableLocation;
  readonly activeOrder?: CampaignUnitOrder | null;
}

export interface CampaignUnitOrder {
  readonly orderId: string;
  readonly kind: 'move' | 'attack' | 'interact' | 'escort' | 'return_bay' | 'stop';
  readonly issuedAtTick: number;
  readonly targetX: number;
  readonly targetZ: number;
  readonly targetCoord?: SurveyGridCoord;
  readonly targetEntityId?: number | string;
  readonly urgent: boolean;
  readonly interruptedConversationId?: string | null;
}

export interface DocumentedReturnRoute {
  readonly routeId: string;
  readonly label: string;
  readonly returnCoord: SurveyGridCoord;
  readonly returnX: number;
  readonly returnZ: number;
  readonly waypoints: readonly SurveyGridCoord[];
  readonly blockedReason?: string;
}

export interface CarriedObjectDef {
  readonly id: string;
  readonly label: string;
  readonly objectClass: CarriedObjectClass;
  readonly cargoKind?: OrdinaryCargoKind;
  readonly initialCoord: SurveyGridCoord;
  readonly initialX: number;
  readonly initialZ: number;
  readonly initialCarrierUnitId?: number | null;
  readonly compulsoryDropCoord?: SurveyGridCoord;
  readonly compulsoryDropX?: number;
  readonly compulsoryDropZ?: number;
  readonly returnRoute?: DocumentedReturnRoute;
  readonly departureBayCoord?: SurveyGridCoord;
  readonly departureBayX?: number;
  readonly departureBayZ?: number;
  readonly deliveryRewardId?: string;
  readonly requiresFullRoad?: boolean;
  readonly allowedCarrierTypes?: readonly string[];
  readonly maxCarrierHeightClass?: 'low' | 'standard' | 'tall';
  readonly physicalRuleNote?: string;
  /** Singularity Core enemy-steal marked exit. */
  readonly enemyExitCoord?: SurveyGridCoord;
  readonly enemyExitX?: number;
  readonly enemyExitZ?: number;
  readonly enemyExitRadius?: number;
  /** Optional relay handoff plate for the original Bell (runs once, never clones Core). */
  readonly relayHandoffPlate?: {
    readonly coord: SurveyGridCoord;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
    readonly expectedSubstituteUnitType?: string;
  };
}

export interface CarriedObjectRecord {
  readonly id: string;
  readonly label: string;
  readonly objectClass: CarriedObjectClass;
  readonly cargoKind: OrdinaryCargoKind | null;
  readonly state: CarriedObjectState;
  readonly carrierUnitId: number | null;
  readonly carrierTeam: number | null;
  readonly x: number;
  readonly z: number;
  readonly coord: SurveyGridCoord;
  readonly lastSafeDrop: StandableLocation | null;
  readonly dropCount: number;
  readonly recoveryCount: number;
  readonly carrierSpeedMult: number;
  readonly compulsoryDropBlocked: boolean;
  readonly returnRouteActive: boolean;
  readonly activeDestinationCoord: SurveyGridCoord | null;
  readonly activeDestinationX: number | null;
  readonly activeDestinationZ: number | null;
  readonly returnRoute: DocumentedReturnRoute | null;
  readonly deliveryRewardId: string | null;
  readonly deliveryRewardPaid: boolean;
  readonly requiresFullRoad: boolean;
  readonly condition: 'intact' | 'warped' | 'damp';
  readonly handoffCompleted: boolean;
  readonly handoffSubstituteUnitId: number | null;
  readonly enemyExitCoord: SurveyGridCoord | null;
  readonly enemyExitX: number | null;
  readonly enemyExitZ: number | null;
  readonly enemyExitRadius: number;
  readonly lastUpdatedTick: number;
}

export type CarrierRejectionCode =
  | 'OBJECT_NOT_FOUND'
  | 'UNIT_DEAD_OR_MISSING'
  | 'OBJECT_ALREADY_DELIVERED'
  | 'OBJECT_ALREADY_CARRIED'
  | 'BELL_AIRCRAFT_FORBIDDEN'
  | 'BELL_TRANSPORT_FORBIDDEN'
  | 'BELL_HARVESTER_FORBIDDEN'
  | 'BELL_SALVAGER_FORBIDDEN'
  | 'BELL_MOBILE_YARD_FORBIDDEN'
  | 'BELL_UNIT_GARRISONED'
  | 'BELL_UNIT_EMP_DISABLED'
  | 'CARGO_FULL_ROAD_AIRLIFT_FORBIDDEN'
  | 'CARGO_UNIT_TYPE_INELIGIBLE'
  | 'CARGO_VEHICLE_TOO_TALL'
  | 'UNIT_ALREADY_CARRYING_BELL'
  | 'OUT_OF_RANGE'
  | 'SINGULARITY_CORE_DUPLICATE_FORBIDDEN';

export interface CarrierEligibilityResult {
  readonly eligible: boolean;
  readonly code: CarrierRejectionCode | null;
  readonly reason: string | null;
}

export type HandoverKind = 'cargo_handover' | 'read_slip' | 'identify_driver' | 'relay_handoff';

export interface HandoverWitnessRequest {
  readonly id: string;
  readonly kind: HandoverKind;
  readonly subjectId: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly maxWitnessDistance?: number;
  readonly requiredUnitTypes?: readonly string[];
  readonly requiredUnitIds?: readonly number[];
  readonly targetContactId?: string;
  readonly targetStealthed?: boolean;
  readonly behindClosedShutter?: boolean;
  readonly rewardId?: string;
  readonly discoveryText?: string;
}

export type HandoverWitnessRejectionCode =
  | 'NO_CURRENT_SIGHT'
  | 'SCAN_ONLY_NOT_WITNESS'
  | 'TARGET_CONCEALED'
  | 'NO_FRIENDLY_WITNESS_IN_RANGE'
  | 'WITNESS_TYPE_MISMATCH'
  | 'CIVILIAN_CANNOT_BE_SHIELD';

export interface HandoverWitnessResult {
  readonly verified: boolean;
  readonly code: HandoverWitnessRejectionCode | null;
  readonly witnessUnitId: number | null;
  readonly witnessCallsign: string | null;
  readonly discoveryMode: 'hidden' | 'shape_contact' | 'witnessed_discovery';
  readonly revealedText: string | null;
  readonly rewardGranted: boolean;
  readonly rewardAlreadyPaid: boolean;
}

export type CivilianProtectionPolicy = 'story_protected' | 'vulnerable_declared';

export type ProtectedCivilianState =
  | 'active'
  | 'stalled'
  | 'retreating'
  | 'at_public_line'
  | 'waiting_for_recovery'
  | 'escorted'
  | 'en_route'
  | 'extracted'
  | 'lost';

export interface ProtectedCivilianDef {
  readonly id: string;
  readonly name: string;
  readonly role: 'bus' | 'driver' | 'resident' | 'passenger_group' | 'clerk' | 'mechanic';
  readonly team: number;
  readonly protectionPolicy: CivilianProtectionPolicy;
  /** Hard invariant: civilians and irreplaceable contacts may NEVER act as combat shields. */
  readonly cannotActAsShield: true;
  /** Required to be true with briefingMortalityWarning whenever protectionPolicy === 'vulnerable_declared'. */
  readonly briefingDeclaredMortality: boolean;
  readonly briefingMortalityWarning?: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly initialState: ProtectedCivilianState;
  readonly publicLineCoord?: SurveyGridCoord;
  readonly publicLineX?: number;
  readonly publicLineZ?: number;
  readonly extractionCoord?: SurveyGridCoord;
  readonly extractionX?: number;
  readonly extractionZ?: number;
  readonly extractionRadius?: number;
  readonly requiresWitnessToUnstall?: boolean;
  readonly escortProximityRadius?: number;
  readonly repairHoldSec?: number;
  readonly linkedContactId?: string;
  readonly startsHidden?: boolean;
  readonly unstallRewardId?: string;
  readonly extractionRewardId?: string;
}

export interface ProtectedCivilianRecord {
  readonly id: string;
  readonly name: string;
  readonly role: ProtectedCivilianDef['role'];
  readonly team: number;
  readonly protectionPolicy: CivilianProtectionPolicy;
  readonly cannotActAsShield: true;
  readonly briefingDeclaredMortality: boolean;
  readonly briefingMortalityWarning: string | null;
  readonly state: ProtectedCivilianState;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly witnessedByUnitId: number | null;
  readonly witnessedAtTick: number | null;
  readonly escortUnitId: number | null;
  readonly repairProgressMs: number;
  readonly repairTargetMs: number;
  readonly publicLineCoord: SurveyGridCoord | null;
  readonly extractionCoord: SurveyGridCoord | null;
  readonly extractionX: number | null;
  readonly extractionZ: number | null;
  readonly extractionRadius: number;
  readonly shieldedBlockCount: number;
  readonly linkedContactId: string | null;
  readonly startsHidden: boolean;
  readonly unstallRewardId: string | null;
  readonly extractionRewardId: string | null;
}

export type CivilianGuardFailureCode =
  | 'CIVILIAN_SHIELD_FORBIDDEN'
  | 'UNDECLARED_CIVILIAN_MORTALITY'
  | 'ACTOR_NOT_FOUND';

export interface CivilianShieldCheckResult {
  readonly allowed: boolean;
  readonly code: CivilianGuardFailureCode | null;
  readonly reason: string | null;
}

export type ShiftSpareStatus = 'standby' | 'queued_waiting_clear_road' | 'dispatched' | 'exhausted';

export interface ShiftSpareDef {
  readonly id: string;
  readonly team: number;
  readonly workerUnitType: 'harvester' | 'salvager';
  readonly entryCoord: SurveyGridCoord;
  readonly entryX: number;
  readonly entryZ: number;
  readonly roadCheckPoints: readonly WorldPoint[];
  readonly roadClearRadius: number;
  readonly maxDispatches?: number;
  /** Strictly false: emergency shift spares NEVER grant unearned production plans. */
  readonly grantsProductionPlan: false;
}

export interface ShiftSpareRecord {
  readonly id: string;
  readonly team: number;
  readonly workerUnitType: 'harvester' | 'salvager';
  readonly status: ShiftSpareStatus;
  readonly entryCoord: SurveyGridCoord;
  readonly entryX: number;
  readonly entryZ: number;
  readonly roadClear: boolean;
  readonly roadBlockedByUnitIds: readonly number[];
  readonly dispatchCount: number;
  readonly maxDispatches: number;
  readonly lastDispatchedUnitId: number | null;
  readonly lastDispatchedAtTick: number | null;
  readonly grantsProductionPlan: false;
  readonly grantedPlanIds: readonly string[];
}

export type ReversibleErrandStatus = 'available' | 'active' | 'returned_to_bay' | 'abandoned' | 'completed';

export type ErrandAbandonReason = 'move_order' | 'returned_to_bay' | 'urgent_redirect' | 'unit_lost';

export interface ReversibleErrandDef {
  readonly id: string;
  readonly title: string;
  readonly callerName: string;
  readonly acceptCoord: SurveyGridCoord;
  readonly acceptX: number;
  readonly acceptZ: number;
  readonly departureBayCoord: SurveyGridCoord;
  readonly departureBayX: number;
  readonly departureBayZ: number;
  readonly deliveryCoord: SurveyGridCoord;
  readonly deliveryX: number;
  readonly deliveryZ: number;
  readonly parcelId?: string;
  readonly rewardId: string;
  readonly rewardSummary: string;
  readonly waitsForDeliberateAction: true;
  readonly durationSec?: number;
  readonly physicalRule: string;
}

export interface ReversibleErrandRecord {
  readonly id: string;
  readonly title: string;
  readonly callerName: string;
  readonly status: ReversibleErrandStatus;
  readonly assignedUnitId: number | null;
  readonly parcelId: string | null;
  readonly acceptCount: number;
  readonly abandonCount: number;
  readonly returnToBayCount: number;
  readonly completionCount: number;
  readonly lastAbandonReason: ErrandAbandonReason | null;
  readonly clockStarted: boolean;
  readonly clockElapsedMs: number;
  readonly clockDurationMs: number | null;
  readonly rewardId: string;
  readonly rewardPaid: boolean;
  readonly physicalRule: string;
}

export interface PartySubGroupDef {
  readonly id: string;
  readonly label: string;
  readonly sectorCoord: SurveyGridCoord;
  readonly unitIds: readonly number[];
  readonly objectiveTag: string;
}

export interface PartySubGroupRecord {
  readonly id: string;
  readonly label: string;
  readonly sectorCoord: SurveyGridCoord;
  readonly unitIds: readonly number[];
  readonly livingUnitIds: readonly number[];
  readonly objectiveTag: string;
  readonly separated: boolean;
}

export interface ConversationLineDef {
  readonly id: string;
  readonly speaker: string;
  readonly verbatimText: string;
  readonly soundDescription: string;
  readonly durationMs: number;
}

export interface OptionalConversationDef {
  readonly id: string;
  readonly title: string;
  readonly optional: boolean;
  readonly coord?: SurveyGridCoord;
  readonly x?: number;
  readonly z?: number;
  readonly linkedErrandId?: string;
  readonly lines: readonly ConversationLineDef[];
}

export type ConversationStatus = 'idle' | 'playing' | 'completed' | 'dropped_by_urgent_order';

export interface StoredConversationEntry {
  readonly conversationId: string;
  readonly lineId: string;
  readonly speaker: string;
  readonly verbatimText: string;
  readonly soundDescription: string;
  readonly deliveryStatus: 'spoken' | 'stored_unread';
  readonly recordedAtTick: number;
}

export interface ConversationRecord {
  readonly id: string;
  readonly title: string;
  readonly optional: boolean;
  readonly status: ConversationStatus;
  readonly currentLineIndex: number;
  readonly lineElapsedMs: number;
  readonly linkedErrandId: string | null;
  readonly droppedAtTick: number | null;
  readonly droppedByOrderId: string | null;
  readonly spokenLineIds: readonly string[];
  readonly unreadLineIds: readonly string[];
}

export type CampaignActorEventKind =
  | 'cargo.picked_up'
  | 'cargo.dropped'
  | 'cargo.recovered'
  | 'cargo.relayed'
  | 'cargo.return_route_activated'
  | 'cargo.delivered'
  | 'cargo.returned_to_bay'
  | 'bell.picked_up'
  | 'bell.dropped'
  | 'bell.recovered'
  | 'bell.stolen_by_enemy'
  | 'bell.departed_enemy_exit'
  | 'bell.relay_handoff_completed'
  | 'witness.handover_verified'
  | 'witness.handover_rejected'
  | 'civilian.state_changed'
  | 'civilian.shield_blocked'
  | 'civilian.extracted'
  | 'shift_spare.queued'
  | 'shift_spare.dispatched'
  | 'errand.accepted'
  | 'errand.abandoned'
  | 'errand.returned_to_bay'
  | 'errand.completed'
  | 'conversation.started'
  | 'conversation.dropped_for_urgent_order'
  | 'conversation.completed'
  | 'order.honored'
  | 'reward.paid'
  | 'reward.duplicate_blocked';

export interface CampaignActorEvent {
  readonly seq: number;
  readonly simTick: number;
  readonly kind: CampaignActorEventKind;
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface CampaignActorsScenarioConfig {
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly playerTeam?: number;
  readonly tileSize?: number;
  readonly initialPaidRewardIds?: readonly string[];
  readonly units?: readonly CampaignActorUnit[];
  readonly objects?: readonly CarriedObjectDef[];
  readonly civilians?: readonly ProtectedCivilianDef[];
  readonly shiftSpares?: readonly ShiftSpareDef[];
  readonly errands?: readonly ReversibleErrandDef[];
  readonly partyGroups?: readonly PartySubGroupDef[];
}

export interface ProjectedVisibleActorSnapshot {
  readonly scenarioId: string;
  readonly viewerTeam: number;
  readonly tick: number;
  readonly visibleUnits: readonly CampaignActorUnit[];
  readonly visibleObjects: readonly CarriedObjectRecord[];
  readonly visibleCivilians: readonly ProtectedCivilianRecord[];
  readonly concealedContactIds: readonly string[];
  readonly conversationLog: readonly StoredConversationEntry[];
}

export interface CampaignActorInvariantViolation {
  readonly code:
    | 'DUPLICATE_SINGULARITY_CORE'
    | 'DUPLICATE_REWARD_PAYOUT'
    | 'CIVILIAN_SHIELD_VIOLATION'
    | 'UNDECLARED_CIVILIAN_MORTALITY'
    | 'HIDDEN_CONTACT_LEAKED'
    | 'UNEARNED_PLAN_GRANTED_BY_SHIFT_SPARE'
    | 'CARGO_DROPPED_ON_UNSTANDABLE_TILE';
  readonly subjectId: string;
  readonly message: string;
}

export interface CampaignActorInvariantReport {
  readonly ok: boolean;
  readonly violations: readonly CampaignActorInvariantViolation[];
}

export interface CampaignActorsSnapshot {
  readonly schemaVersion: typeof CAMPAIGN_ACTORS_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly playerTeam: number;
  readonly simTick: number;
  readonly paidRewardIds: readonly string[];
  readonly rewardPayoutCounts: Readonly<Record<string, number>>;
  readonly units: readonly CampaignActorUnit[];
  readonly objects: readonly CarriedObjectRecord[];
  readonly civilians: readonly ProtectedCivilianRecord[];
  readonly shiftSpares: readonly ShiftSpareRecord[];
  readonly errands: readonly ReversibleErrandRecord[];
  readonly partyGroups: readonly PartySubGroupRecord[];
  readonly conversations: readonly ConversationRecord[];
  readonly conversationLog: readonly StoredConversationEntry[];
  readonly honoredOrderIds: readonly string[];
  readonly nextSyntheticUnitId: number;
}

export interface KnowledgeGateContext {
  readonly sim: CampaignKnowledgeSimLike | null | undefined;
  readonly world: CampaignKnowledgeWorld;
  readonly viewer: CampaignKnowledgeViewer;
}

export interface ShiftSpareDispatchOptions {
  readonly rosterPolicy?: CampaignChapterRosterPolicy | null;
  readonly forceRoadCheck?: boolean;
}
