/**
 * Deterministic contracts for the Day 12 Original Singularity Core (the Bell)
 * five-custody relay system (#349).
 *
 * Pure deterministic data & type layer:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import type { CampaignMovementClass } from '../../map/campaign/types.js';
import type { CampaignEventBus } from '../events.js';
import { BELL_CARRIER_SPEED_MULT } from '../actors/types.js';
import type { CampaignCommandId, CampaignRelayHandoffLeg, SurveyGridCoord } from '../types.js';

export const CORE_RELAY_SCHEMA_VERSION = 1 as const;

/** Singleton identity of the one original Singularity Core (the Bell) across Day 12. */
export const ORIGINAL_CORE_ID = 'vesper-original-bell' as const;
export const ORIGINAL_CORE_DISPLAY_NAME = 'Original Singularity Core (The Bell)' as const;

/** Movement speed multiplier applied while carrying the original Bell (-35% speed). */
export const CORE_RELAY_CARRIER_SPEED_MULT = BELL_CARRIER_SPEED_MULT;

/** Canonical custody order across the five commands plus final joint control. */
export const CORE_RELAY_CUSTODY_ORDER = ['glassbone', 'chitin', 'rustborn', 'aurelia', 'ironbloom', 'joint'] as const;

export type CoreRelayCustodyId = (typeof CORE_RELAY_CUSTODY_ORDER)[number];
export type CoreRelayLegOrder = 1 | 2 | 3 | 4 | 5 | 6;
export type CoreRelayUnitFactionId = CampaignCommandId | 'joint' | 'enemy';

export type CoreRelayCoreState =
  | 'staged'
  | 'carried'
  | 'dropped'
  | 'stolen_by_enemy'
  | 'departed_enemy_exit'
  | 'docked';

export type CoreRelayMissionOutcome = 'in_progress' | 'victory_docked' | 'defeat_enemy_exit';

export type CoreRelayErrorCode =
  | 'DUPLICATE_CORE_FORBIDDEN'
  | 'ALREADY_CARRIED'
  | 'HANDOFF_ALREADY_COMPLETED'
  | 'UNAUTHORIZED_RELAY_ORDER'
  | 'TRANSPORT_BYPASS_FORBIDDEN'
  | 'STEALTH_BLOCKED_BY_BELL'
  | 'EARLY_SOCKET_BONUS_FORBIDDEN'
  | 'OUT_OF_RANGE'
  | 'UNIT_NOT_FOUND_OR_DEAD'
  | 'DOCKING_NOT_READY'
  | 'ALREADY_DOCKED'
  | 'MISSION_ALREADY_ENDED';

export type CoreTransportBypassCategory =
  | 'aircraft'
  | 'dropship'
  | 'transport'
  | 'embarked_in_transport'
  | 'harvester'
  | 'salvager'
  | 'mobile_yard'
  | 'garrisoned';

export interface CoreWorldPoint {
  readonly x: number;
  readonly z: number;
}

export interface CoreTileCoord {
  readonly tx: number;
  readonly tz: number;
}

export interface CoreSafeLocation extends CoreWorldPoint, CoreTileCoord {
  readonly coord?: SurveyGridCoord;
}

export type CoreEnvironmentalHazardKind = 'water' | 'closing_shutter' | 'collapsing_road' | 'unstandable';

export type CoreEnvironmentalRecoveryKind =
  | 'none'
  | 'water_bank_shore'
  | 'closing_shutter_eject'
  | 'collapsing_road_settle'
  | 'nearest_standable_fallback';

export interface CoreTileHazardInfo {
  readonly kind: CoreEnvironmentalHazardKind;
  readonly featureId: string | null;
  readonly featureState: string | null;
  readonly approachTiles: readonly CoreTileCoord[];
  readonly featureTileKeys?: ReadonlySet<number>;
}

/** Pure terrain & dynamic-hazard probe used to safely recover environmental Core drops. */
export interface CoreRelayTerrainProbe {
  readonly tileSize: number;
  readonly mapWidthTiles?: number;
  readonly mapHeightTiles?: number;
  isInsideBounds?(tx: number, tz: number): boolean;
  isGroundStandable(tx: number, tz: number): boolean;
  isWaterTile(tx: number, tz: number): boolean;
  isDynamicFeatureTile?(tx: number, tz: number): boolean;
  getTileHazard(tx: number, tz: number): CoreTileHazardInfo | null;
  worldToTile?(x: number, z: number): CoreTileCoord;
  tileToWorld?(tx: number, tz: number): CoreWorldPoint;
}

export interface CoreEnvironmentalRecoveryResult {
  readonly relocated: boolean;
  readonly hazardKind: CoreEnvironmentalHazardKind | null;
  readonly recoveryKind: CoreEnvironmentalRecoveryKind;
  readonly featureId: string | null;
  readonly fromTile: CoreTileCoord;
  readonly toLocation: CoreSafeLocation;
  readonly reason: string;
}

export interface CoreEnvironmentalRecoveryRecord extends CoreEnvironmentalRecoveryResult {
  readonly simTick: number;
  readonly trigger: 'carrier_drop' | 'hazard_tick';
}

export interface CoreRelayUnitInput {
  readonly id: number;
  readonly callsign: string;
  readonly type: string;
  readonly displayName?: string;
  readonly team: number;
  readonly factionId: CoreRelayUnitFactionId;
  readonly movementClass?: CampaignMovementClass;
  readonly x: number;
  readonly z: number;
  readonly coord?: SurveyGridCoord;
  readonly hp: number;
  readonly maxHp?: number;
  readonly baseSpeed: number;
  readonly flying?: boolean;
  readonly isTransport?: boolean;
  readonly carryingUnitIds?: readonly number[];
  readonly inTransportId?: number | null;
  readonly garrisonedIn?: number | null;
  readonly isHarvester?: boolean;
  readonly isSalvager?: boolean;
  readonly isMcv?: boolean;
  readonly empTimer?: number;
  readonly incapacitated?: boolean;
  readonly stealthed?: boolean;
  readonly cloaked?: boolean;
  readonly concealed?: boolean;
}

export interface CoreRelayUnit {
  readonly id: number;
  readonly callsign: string;
  readonly type: string;
  readonly displayName: string;
  readonly team: number;
  readonly factionId: CoreRelayUnitFactionId;
  readonly movementClass: CampaignMovementClass;
  readonly x: number;
  readonly z: number;
  readonly coord: SurveyGridCoord | null;
  readonly hp: number;
  readonly maxHp: number;
  readonly baseSpeed: number;
  readonly effectiveSpeed: number;
  readonly flying: boolean;
  readonly isTransport: boolean;
  readonly carryingUnitIds: readonly number[];
  readonly inTransportId: number | null;
  readonly garrisonedIn: number | null;
  readonly isHarvester: boolean;
  readonly isSalvager: boolean;
  readonly isMcv: boolean;
  readonly empTimer: number;
  readonly incapacitated: boolean;
  readonly stealthed: boolean;
  readonly cloaked: boolean;
  readonly concealed: boolean;
  readonly stealthBlocked: boolean;
  readonly canBoardTransport: boolean;
  readonly beaconExposed: boolean;
  readonly carryingCoreId: typeof ORIGINAL_CORE_ID | null;
  readonly jointControlActive: boolean;
  readonly lastStandablePos: CoreSafeLocation | null;
  readonly lastPermanentGroundPos: CoreSafeLocation | null;
}

export interface CoreRelayExchangePlateSpec {
  readonly id: string;
  readonly label: string;
  readonly fromOrder: 1 | 2 | 3 | 4 | 5;
  readonly toOrder: 2 | 3 | 4 | 5 | 6;
  readonly fromCommandId: CampaignCommandId;
  readonly toCommandId: CoreRelayCustodyId;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly incomingUnitType: string;
  readonly incomingDisplayName: string;
  readonly isJointControlGate?: boolean;
}

export interface CoreEnemyExitSpec {
  readonly id: string;
  readonly label: string;
  readonly legOrder?: CoreRelayLegOrder;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface CoreDockingLineSpec {
  readonly whiteLineCoord: SurveyGridCoord;
  readonly whiteLineX: number;
  readonly whiteLineZ: number;
  readonly arrivalRadius: number;
  readonly yardCoord: SurveyGridCoord;
  readonly yardX: number;
  readonly yardZ: number;
  readonly explicitOrderRadius: number;
}

export interface CoreRelayConfig {
  readonly scenarioId?: string;
  readonly playerCommandId: CampaignCommandId;
  readonly playerTeam?: number;
  readonly alliedTeams?: readonly number[];
  readonly factionTeams?: Readonly<Partial<Record<CampaignCommandId, number>>>;
  readonly initialLegOrder?: CoreRelayLegOrder;
  readonly initialCoreX?: number;
  readonly initialCoreZ?: number;
  readonly initialCoreCoord?: SurveyGridCoord;
  readonly initialCarrierUnitId?: number | null;
  readonly plates?: readonly CoreRelayExchangePlateSpec[];
  readonly enemyExits?: readonly CoreEnemyExitSpec[];
  readonly dockingLine?: CoreDockingLineSpec;
  readonly units?: readonly CoreRelayUnitInput[];
  readonly terrainProbe?: CoreRelayTerrainProbe | null;
  readonly eventBus?: CampaignEventBus;
}

export interface CoreBeaconVisibility {
  readonly coreId: typeof ORIGINAL_CORE_ID;
  readonly exposed: boolean;
  readonly globalBroadcast: boolean;
  readonly visibleToAllTeams: boolean;
  readonly stealthSuppressed: boolean;
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly coord: SurveyGridCoord;
  readonly carrierUnitId: number | null;
  readonly carrierTeam: number | null;
}

export interface OriginalCoreState {
  readonly coreId: typeof ORIGINAL_CORE_ID;
  readonly displayName: typeof ORIGINAL_CORE_DISPLAY_NAME;
  readonly state: CoreRelayCoreState;
  readonly activeLegOrder: CoreRelayLegOrder;
  readonly custodyCommandId: CoreRelayCustodyId;
  readonly carrierUnitId: number | null;
  readonly carrierTeam: number | null;
  readonly carryingAsSubstitute: boolean;
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly coord: SurveyGridCoord;
  readonly beaconExposed: boolean;
  readonly beaconVisibleToAllTeams: boolean;
  readonly carrierSpeedMult: number;
  readonly dropCount: number;
  readonly recoveryCount: number;
  readonly interceptionCount: number;
  readonly lastDropLocation: CoreSafeLocation | null;
  readonly lastRecoveryReason: string | null;
  readonly activeEnemyExitId: string | null;
}

export interface CoreRelayHandoffRecord {
  readonly seq: number;
  readonly plateId: string;
  readonly fromOrder: 1 | 2 | 3 | 4 | 5;
  readonly toOrder: 2 | 3 | 4 | 5 | 6;
  readonly localTime: string;
  readonly fromCommandId: CampaignCommandId;
  readonly toCommandId: CoreRelayCustodyId;
  readonly outgoingUnitId: number;
  readonly outgoingUnitType: string;
  readonly usedOutgoingSubstitute: boolean;
  readonly receiverUnitId: number;
  readonly receiverUnitType: string;
  readonly receiverDisplayName: string;
  readonly freshReplacementSpawned: boolean;
  readonly completedAtTick: number;
  readonly plateCoord: SurveyGridCoord;
}

export interface CoreJointControlState {
  readonly granted: boolean;
  readonly transferCount: number;
  readonly gateCallPending: boolean;
  readonly strikerUnitId: number | null;
  readonly acceptedByCommandId: CampaignCommandId | null;
  readonly grantedAtTick: number | null;
  readonly selectedUnitIds: readonly number[];
  readonly selectionPreserved: boolean;
}

export interface CoreDockingState {
  readonly atWhiteLine: boolean;
  readonly awaitingExplicitOrder: boolean;
  readonly docked: boolean;
  readonly dockedAtTick: number | null;
  readonly dockingUnitId: number | null;
  readonly irreversible: boolean;
  readonly nonDockingInteractionCount: number;
}

/**
 * Campaign-mode socket status proving modern skirmish Core Vault bonuses and
 * 5-minute Relic Ascendance countdown remain strictly disabled during Day 12.
 */
export interface CampaignSocketBonusesState {
  readonly mode: 'campaign';
  readonly campaignSocketBonusesDisabled: true;
  readonly team: number;
  readonly coreCount: 0;
  readonly tier: 0;
  readonly industrialOverdrive: false;
  readonly apexProtocol: false;
  readonly singularitySupercharge: false;
  readonly ascendanceEnabled: false;
  readonly ascendanceCountdownActive: false;
  readonly ascendanceDurationSec: 0;
  readonly ascendanceTimeLeftSec: null;
  readonly resonatorPortableCoreAllowed: false;
  readonly yieldMult: 1;
  readonly buildSpeedMult: 1;
  readonly armorMult: 1;
  readonly siegeSplashBonus: 0;
  readonly shieldRechargeMult: 1;
  readonly salvageYieldMult: 1;
  readonly bonusScrapCrates: false;
  readonly dropBunkerUnlocked: false;
  readonly dropBunkerReady: false;
  readonly beamChainCount: 0;
  readonly vitrixRegenMult: 1;
  readonly spawnSporelingsOnDeath: false;
  readonly catalystCooldownMult: 1;
  readonly defenseDamageMult: 1;
  readonly defenseFireRateMult: 1;
  readonly activeEffects: readonly [];
}

export interface CoreCarrierEligibilityResult {
  readonly eligible: boolean;
  readonly code: CoreRelayErrorCode | null;
  readonly bypassCategory: CoreTransportBypassCategory | null;
  readonly reason: string | null;
}

export interface CoreRelayActionResult {
  readonly ok: boolean;
  readonly code: CoreRelayErrorCode | null;
  readonly reason: string | null;
  readonly core: OriginalCoreState;
}

export interface CorePickupResult extends CoreRelayActionResult {
  readonly carrier: CoreRelayUnit | null;
  readonly isSubstitute: boolean;
  readonly isEnemySteal: boolean;
  readonly bypassCategory: CoreTransportBypassCategory | null;
}

export interface CoreDropResult extends CoreRelayActionResult {
  readonly formerCarrierId: number | null;
  readonly dropLocation: CoreSafeLocation | null;
  readonly environmentalRecovery: CoreEnvironmentalRecoveryResult | null;
  readonly wasEnemyIntercept: boolean;
}

export interface CoreRelayHandoffRequest {
  readonly plateId: string;
  readonly outgoingCarrierUnitId: number;
  readonly incomingReceiverUnitId?: number;
  readonly spawnDesignatedReplacement?: boolean;
  readonly actingCommandId?: CoreRelayUnitFactionId;
  readonly actingTeam?: number;
  readonly maxRange?: number;
}

export interface CoreRelayHandoffResult extends CoreRelayActionResult {
  readonly alreadyCompleted: boolean;
  readonly handoff: CoreRelayHandoffRecord | null;
  readonly receiverUnit: CoreRelayUnit | null;
  readonly freshReplacementSpawned: boolean;
  readonly coreCount: number;
}

export interface CoreJointControlRequest {
  readonly playerCommandId?: CampaignCommandId;
  readonly currentSelectionIds?: readonly number[];
  readonly carrierUnitId?: number;
  readonly actingTeam?: number;
}

export interface CoreJointControlResult extends CoreRelayActionResult {
  readonly alreadyGranted: boolean;
  readonly strikerUnit: CoreRelayUnit | null;
  readonly freshReplacementSpawned: boolean;
  readonly jointControl: CoreJointControlState;
  readonly docking: CoreDockingState;
  readonly coreCount: number;
}

export interface CoreExplicitDockOrderRequest {
  readonly unitId: number;
  readonly team: number;
  readonly explicitReturnOrder: boolean;
}

export interface CoreExplicitDockOrderResult extends CoreRelayActionResult {
  readonly docked: boolean;
  readonly docking: CoreDockingState;
  readonly missionOutcome: CoreRelayMissionOutcome;
}

export type CoreRelayEventKind =
  | 'core.picked_up'
  | 'core.recovered'
  | 'core.dropped'
  | 'core.environmental_recovery'
  | 'core.handoff_completed'
  | 'core.replacement_spawned'
  | 'core.joint_control_granted'
  | 'core.arrived_white_line'
  | 'core.docked_explicit'
  | 'core.stolen_by_enemy'
  | 'core.enemy_intercepted'
  | 'core.departed_enemy_exit'
  | 'core.order_rejected';

export interface CoreRelayEvent {
  readonly seq: number;
  readonly simTick: number;
  readonly kind: CoreRelayEventKind;
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface CoreRelayInvariantViolation {
  readonly code:
    | 'CORE_SINGLETON_VIOLATED'
    | 'CARRIER_SYNC_MISMATCH'
    | 'CARRIER_BEACON_HIDDEN'
    | 'CARRIER_SPEED_NOT_REDUCED'
    | 'CARRIER_TRANSPORT_BYPASS'
    | 'DUPLICATE_HANDOFF_RECORDED'
    | 'JOINT_CONTROL_MULTIPLE_TRANSFERS'
    | 'EARLY_SOCKET_BONUS_ACTIVE'
    | 'DROPPED_ON_HAZARD_TILE'
    | 'AUTO_DOCKED_WITHOUT_ORDER';
  readonly message: string;
}

export interface CoreRelayInvariantReport {
  readonly ok: boolean;
  readonly coreCount: number;
  readonly violations: readonly CoreRelayInvariantViolation[];
}

export interface CoreRelaySnapshot {
  readonly schemaVersion: typeof CORE_RELAY_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly playerCommandId: CampaignCommandId;
  readonly playerTeam: number;
  readonly alliedTeams: readonly number[];
  readonly simTick: number;
  readonly simMs: number;
  readonly missionOutcome: CoreRelayMissionOutcome;
  readonly defeatReason: string | null;
  readonly departedExitId: string | null;
  readonly core: OriginalCoreState;
  readonly completedLegOrders: readonly CoreRelayLegOrder[];
  readonly completedHandoffPlateIds: readonly string[];
  readonly handoffHistory: readonly CoreRelayHandoffRecord[];
  readonly jointControl: CoreJointControlState;
  readonly docking: CoreDockingState;
  readonly units: readonly CoreRelayUnit[];
  readonly nextSyntheticUnitId: number;
  readonly environmentalRecoveries: readonly CoreEnvironmentalRecoveryRecord[];
  readonly rejectedActionsCount: number;
}

export type CanonicalRelayLegSpec = CampaignRelayHandoffLeg;
