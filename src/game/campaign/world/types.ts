/**
 * Deterministic contracts for campaign changing roads, weather, hazards, and crossings (#339).
 *
 * Pure data & type layer: zero DOM, storage, fs, net, engine/render, UI, or i18n imports.
 */

import type { CampaignMovementClass } from '../../map/campaign/types.js';
import type { TilePoint } from '../../map/constants.js';
import type { CampaignEventBus } from '../events.js';
import type { SurveyGridCoord } from '../types.js';

export const CAMPAIGN_WORLD_DYNAMICS_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_TILE_WORLD_UNITS = 2 as const;

export type DynamicWorldFeatureKind = 'temporary_bridge' | 'flood_level' | 'steam_vent' | 'closing_gallery' | 'shed';

export const DYNAMIC_WORLD_FEATURE_KINDS = [
  'temporary_bridge',
  'flood_level',
  'steam_vent',
  'closing_gallery',
  'shed',
] as const satisfies readonly DynamicWorldFeatureKind[];

export type TemporaryBridgeState = 'open' | 'warning' | 'retracted_or_collapsed' | 'restored';
export type FloodLevelState = 'low' | 'warning_rising' | 'flooded' | 'receding';
export type SteamVentState = 'dormant' | 'warning_hiss' | 'active_hazard' | 'cleared';
export type ClosingGalleryState = 'open' | 'warning_shutter' | 'sealed' | 'reopened';
export type ShedState = 'closed' | 'warning_latch' | 'open_passage' | 'sealed';

export interface DynamicFeatureStateMap {
  readonly temporary_bridge: TemporaryBridgeState;
  readonly flood_level: FloodLevelState;
  readonly steam_vent: SteamVentState;
  readonly closing_gallery: ClosingGalleryState;
  readonly shed: ShedState;
}

export type AnyDynamicFeatureState = DynamicFeatureStateMap[DynamicWorldFeatureKind];

export type DynamicHazardKind = 'none' | 'steam_scald' | 'flood_current' | 'seep_burn' | 'shutter_crush';

export interface MovementClassPassability {
  readonly infantry: boolean;
  readonly wheeled: boolean;
  readonly tracked: boolean;
  readonly hover: boolean;
  readonly amphibious: boolean;
  readonly air: boolean;
}

export interface DynamicCollisionEffectSpec {
  /** Per-movement-class passability when the feature is in its active/closed/hazardous state. */
  readonly activeClassPassability: MovementClassPassability;
  /** Optional explicit per-movement-class passability when open/restored (defaults to baseline tile rules). */
  readonly openClassPassability?: MovementClassPassability;
  /** Applied to map.walkGrid when active/closed (0 = impassable to ground walkGrid, 1 = walkable). */
  readonly activeWalkGridValue: 0 | 1;
  /** Applied to map.buildGrid when active/closed. */
  readonly activeBuildGridValue: 0 | 1;
  /** Optional biome code override when active (e.g. BIOME.WATER, BIOME.SEEP, BIOME.CLIFF, BIOME.FORD). */
  readonly activeBiomeOverride?: number;
  /** Optional biome code override when open/restored (e.g. BIOME.ASPHALT, BIOME.CONCRETE, BIOME.FORD). */
  readonly openBiomeOverride?: number;
  /** Optional infantryOnlyMask override when open (1 = pedestrian-only cut-through, 0 = vehicle-accessible). */
  readonly openInfantryOnlyOverride?: 0 | 1;
  /** Optional infantryOnlyMask override when active/closed. */
  readonly activeInfantryOnlyOverride?: 0 | 1;
  /** Movement speed multiplier while traversing active tiles for still-passable classes (default 1.0). */
  readonly activeSpeedMult?: number;
  /** Movement speed multiplier during advance warning (e.g. shallow rising water slowdown). */
  readonly warningSpeedMult?: number;
  /** Deterministic hazard damage per second while active (0 if non-damaging). */
  readonly hazardDps: number;
  /** Semantic hazard kind recorded in damage logs and telemetry. */
  readonly hazardKind: DynamicHazardKind;
  /** Movement classes affected by active hazard damage (defaults to all non-air classes when hazardDps > 0). */
  readonly hazardAffectedClasses?: readonly CampaignMovementClass[];
  /** Optional stepped waterline/progress count (e.g. Ironbloom 06 three receding waterline steps). */
  readonly waterlineSteps?: number;
}

export type ReachableFallbackKind = 'alternate_crossing' | 'return_route' | 'detour_road' | 'ground_pad_chain';

export interface ReachableFallbackSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: ReachableFallbackKind;
  readonly fromCoord: SurveyGridCoord;
  readonly toCoord: SurveyGridCoord;
  readonly fromTile?: TilePoint;
  readonly toTile?: TilePoint;
  readonly waypoints?: readonly TilePoint[];
  readonly crossingIds?: readonly string[];
  readonly requiredClasses: readonly CampaignMovementClass[];
  /** Optional feature ID (e.g. an opening shed shortcut) that becomes open when this fallback activates. */
  readonly unlockedByFeatureId?: string;
}

export interface CampaignDynamicFeatureSpec<K extends DynamicWorldFeatureKind = DynamicWorldFeatureKind> {
  readonly id: string;
  readonly name: string;
  readonly kind: K;
  readonly coord: SurveyGridCoord;
  readonly initialState: DynamicFeatureStateMap[K];
  /** Playable tiles whose collision/passability/hazard state this feature controls. */
  readonly tiles: readonly TilePoint[];
  /** Optional linked crossing IDs in map.campaign.crossings / map.worldGraph. */
  readonly linkedCrossingIds?: readonly string[];
  /** Safe open approach tiles adjacent to this feature so vehicles halt/retreat on their own side. */
  readonly approachTiles: readonly TilePoint[];
  /** Mandatory advance visible warning lead time in milliseconds (must be > 0). */
  readonly warningLeadMs: number;
  /** Mandatory visible warning cue identifier shown before collision changes. */
  readonly warningVisualCue: string;
  /** Mandatory audio cue identifier sounded before collision changes. */
  readonly warningAudioCueId: string;
  /** Mandatory per-movement-class collision & hazard effect specification. */
  readonly collisionEffect: DynamicCollisionEffectSpec;
  /** Mandatory documented reachable fallback validated reachable when primary crossing closes. */
  readonly reachableFallback: ReachableFallbackSpec;
  /** Optional automatic duration in active state before receding/clearing (ms). */
  readonly activeDurationMs?: number;
  /** Optional duration of receding/transition-out phase (ms). */
  readonly recedeDurationMs?: number;
}

export type AnyCampaignDynamicFeatureSpec = {
  [K in DynamicWorldFeatureKind]: CampaignDynamicFeatureSpec<K>;
}[DynamicWorldFeatureKind];

export type CampaignWeatherPhase = 'clear' | 'warning_squall' | 'grounded' | 'clearing';

export interface CampaignWeatherWindowSpec {
  readonly id: string;
  readonly name: string;
  readonly warningLeadMs: number;
  readonly warningVisualCue: string;
  readonly warningAudioCueId: string;
  readonly groundingDurationMs: number;
  readonly clearingDurationMs?: number;
  readonly windSpeedMult: number;
  readonly visibilityMult: number;
  readonly groundedPadIds?: readonly string[];
  readonly reachableFallback: ReachableFallbackSpec;
}

export interface CampaignLandingPadSpec {
  readonly id: string;
  readonly name: string;
  readonly coord: SurveyGridCoord;
  readonly tile: TilePoint;
  readonly groundFallbackCoord?: SurveyGridCoord;
  readonly groundFallbackTile?: TilePoint;
}

export type CampaignAirliftPhase =
  | 'staging'
  | 'boarding'
  | 'en_route'
  | 'final_approach'
  | 'unloading'
  | 'returning_empty'
  | 'grounded_hold'
  | 'completed';

export interface CampaignAirliftPassengerSpec {
  readonly id: string;
  readonly name: string;
  readonly category: 'droid' | 'vehicle' | 'civilian';
  readonly movementClass: CampaignMovementClass;
  readonly carriesCore?: boolean;
  readonly hasRelicId?: string | null;
  readonly carriesFullRoadParcel?: boolean;
  readonly isDecoy?: boolean;
  readonly isBroodling?: boolean;
  readonly isCriticalPerson?: boolean;
}

export interface CampaignAirliftFlightSpec {
  readonly id: string;
  readonly callsign: string;
  readonly team: number;
  readonly originPadId: string;
  readonly destinationPadId: string;
  readonly x?: number;
  readonly z?: number;
  readonly speedUnitsPerSec: number;
  readonly initialPhase: CampaignAirliftPhase;
  readonly passengers?: readonly CampaignAirliftPassengerSpec[];
  readonly liftCooldownMs?: number;
  /** World-unit distance from destination pad where a loaded flight commits to final approach. */
  readonly finalApproachRadiusUnits?: number;
}

export type DynamicAgentRole = 'hauler' | 'convoy_escort' | 'courier' | 'critical_person' | 'scout';

export type DynamicAgentStatus =
  | 'moving'
  | 'halted_for_warning'
  | 'rerouting_fallback'
  | 'arrived'
  | 'retreated_to_public_line'
  | 'awaiting_recovery'
  | 'disabled';

export interface CampaignDynamicAgentSpec {
  readonly id: string;
  readonly name: string;
  readonly role: DynamicAgentRole;
  readonly movementClass: CampaignMovementClass;
  readonly team: number;
  readonly startTile: TilePoint;
  readonly goalTile: TilePoint;
  readonly speedTilesPerSec: number;
  readonly maxHp: number;
  readonly hp?: number;
  readonly isCriticalPerson?: boolean;
  readonly publicLineFallbackTile?: TilePoint;
  readonly cargoIds?: readonly string[];
  /** If true, halts at safe approach during bridge/shutter warnings instead of rushing onto warning tiles. */
  readonly haltOnWarning?: boolean;
}

export type CampaignCargoKind = 'ordinary_freight' | 'compulsory_cargo' | 'road_parcel' | 'core_relay';

export type CampaignCargoState = 'carried' | 'dropped_on_ground' | 'rerouted_return' | 'recovered' | 'delivered';

export interface CampaignCargoSpec {
  readonly id: string;
  readonly label: string;
  readonly kind: CampaignCargoKind;
  readonly carrierId: string | null;
  readonly startTile: TilePoint;
  readonly targetDropTile: TilePoint;
  readonly documentedReturnTile?: TilePoint;
  readonly documentedReturnRouteId?: string;
  readonly requiresFullRoad?: boolean;
  readonly isCore?: boolean;
}

export type CampaignWorldScriptAction =
  | {
      readonly kind: 'trigger_feature';
      readonly featureId: string;
      readonly targetState: AnyDynamicFeatureState;
    }
  | {
      readonly kind: 'restore_feature_mid_change';
      readonly featureId: string;
      readonly reason: string;
      readonly targetState?: AnyDynamicFeatureState;
    }
  | {
      readonly kind: 'trigger_weather';
      readonly weatherWindowId: string;
    }
  | {
      readonly kind: 'clear_weather';
      readonly reason: string;
    }
  | {
      readonly kind: 'drop_cargo';
      readonly cargoId: string;
      readonly reason: string;
      readonly disableCarrier?: boolean;
    }
  | {
      readonly kind: 'attempt_airlift_board';
      readonly flightId: string;
      readonly passenger: CampaignAirliftPassengerSpec;
    }
  | {
      readonly kind: 'request_airlift_launch';
      readonly flightId: string;
      readonly destinationPadId: string;
    }
  | {
      readonly kind: 'save_checkpoint';
      readonly checkpointId: string;
    }
  | {
      readonly kind: 'restore_checkpoint';
      readonly checkpointId: string;
    };

export interface CampaignWorldScheduledEvent {
  readonly id: string;
  readonly atTick: number;
  readonly action: CampaignWorldScriptAction;
}

export interface CampaignWorldPathfinderHook {
  invalidateReachabilityCache?: () => void;
}

export interface CampaignWorldDynamicsConfig {
  readonly scenarioId: string;
  readonly features: readonly AnyCampaignDynamicFeatureSpec[];
  readonly weatherWindows?: readonly CampaignWeatherWindowSpec[];
  readonly landingPads?: readonly CampaignLandingPadSpec[];
  readonly airliftFlights?: readonly CampaignAirliftFlightSpec[];
  readonly agents?: readonly CampaignDynamicAgentSpec[];
  readonly cargo?: readonly CampaignCargoSpec[];
  readonly schedule?: readonly CampaignWorldScheduledEvent[];
  readonly eventBus?: CampaignEventBus;
  readonly pathfinder?: CampaignWorldPathfinderHook;
  /** When true, throws immediately on invalid feature specs or unreachable fallbacks. */
  readonly strictValidation?: boolean;
}

// ---------------------------------------------------------------------------
// Runtime State Snapshots & Validation / Audit Reports
// ---------------------------------------------------------------------------

export interface DynamicFeatureRuntimeState {
  readonly id: string;
  readonly kind: DynamicWorldFeatureKind;
  readonly coord: SurveyGridCoord;
  readonly state: AnyDynamicFeatureState;
  readonly pendingTargetState: AnyDynamicFeatureState | null;
  readonly warningRemainingMs: number;
  readonly activeRemainingMs: number;
  readonly recedeRemainingMs: number;
  readonly warningCount: number;
  readonly transitionCount: number;
  readonly midChangeRestoreCount: number;
  readonly waterlineStep: number;
}

export interface WeatherRuntimeState {
  readonly phase: CampaignWeatherPhase;
  readonly activeWindowId: string | null;
  readonly warningRemainingMs: number;
  readonly groundingRemainingMs: number;
  readonly clearingRemainingMs: number;
  readonly windSpeedMult: number;
  readonly visibilityMult: number;
}

export interface AirliftBoardingRejection {
  readonly simTick: number;
  readonly flightId: string;
  readonly passengerId: string;
  readonly passengerCategory: CampaignAirliftPassengerSpec['category'];
  readonly reason: string;
}

export interface AirliftFlightRuntimeState {
  readonly id: string;
  readonly callsign: string;
  readonly team: number;
  readonly originPadId: string;
  readonly destinationPadId: string;
  readonly x: number;
  readonly z: number;
  readonly phase: CampaignAirliftPhase;
  readonly passengers: readonly CampaignAirliftPassengerSpec[];
  readonly unloadedPassengerIds: readonly string[];
  readonly liftCooldownMs: number;
  readonly protectedFinalApproach: boolean;
  readonly groundedHoldCount: number;
  readonly groundFallbackPadId: string | null;
  readonly completedLifts: number;
}

export interface DynamicAgentRuntimeState {
  readonly id: string;
  readonly name: string;
  readonly role: DynamicAgentRole;
  readonly movementClass: CampaignMovementClass;
  readonly team: number;
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly goalTile: TilePoint;
  readonly lastSafeTile: TilePoint;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: DynamicAgentStatus;
  readonly pathVersion: number;
  readonly route: readonly TilePoint[];
  readonly routeIndex: number;
  readonly waitingOnFeatureId: string | null;
  readonly activeFallbackId: string | null;
  readonly routeUsed: 'primary' | 'fallback_return_route' | 'restored_primary';
  readonly isCriticalPerson: boolean;
  readonly maxObservedStepDist: number;
  readonly stalePathSteps: number;
  readonly stallCount: number;
  readonly rerouteCount: number;
}

export interface CargoRuntimeState {
  readonly id: string;
  readonly label: string;
  readonly kind: CampaignCargoKind;
  readonly carrierId: string | null;
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly lastValidWalkableTile: TilePoint;
  readonly targetDropTile: TilePoint;
  readonly assignedReturnTile: TilePoint | null;
  readonly returnRouteId: string | null;
  readonly state: CampaignCargoState;
  readonly requiresFullRoad: boolean;
  readonly isCore: boolean;
}

export interface CampaignDamageRecord {
  readonly simTick: number;
  readonly featureId: string;
  readonly agentId: string;
  readonly hazardKind: DynamicHazardKind;
  readonly amount: number;
}

export type WorldDynamicsValidationCode =
  | 'INVALID_WARNING_LEAD'
  | 'MISSING_WARNING_CUE'
  | 'EMPTY_FEATURE_TILES'
  | 'TILE_OUT_OF_PLAY_BOUNDS'
  | 'MISSING_APPROACH_TILES'
  | 'UNREACHABLE_FALLBACK_ROUTE'
  | 'DUPLICATE_FEATURE_ID'
  | 'AIRLIFT_PAD_OUT_OF_BOUNDS';

export interface WorldDynamicsValidationIssue {
  readonly code: WorldDynamicsValidationCode;
  readonly featureId?: string;
  readonly fallbackId?: string;
  readonly movementClass?: CampaignMovementClass;
  readonly message: string;
}

export interface FallbackReachabilityCheck {
  readonly featureId: string;
  readonly fallbackId: string;
  readonly movementClass: CampaignMovementClass;
  readonly reachable: boolean;
}

export interface WorldDynamicsValidationResult {
  readonly valid: boolean;
  readonly issues: readonly WorldDynamicsValidationIssue[];
  readonly fallbackChecks: readonly FallbackReachabilityCheck[];
}

export interface CampaignWorldEventPayloadMap {
  'feature.warning_started': {
    readonly featureId: string;
    readonly kind: DynamicWorldFeatureKind;
    readonly coord: SurveyGridCoord;
    readonly warningState: AnyDynamicFeatureState;
    readonly targetState: AnyDynamicFeatureState;
    readonly warningLeadMs: number;
    readonly warningVisualCue: string;
    readonly warningAudioCueId: string;
    readonly reachableFallbackId: string;
  };
  'feature.state_changed': {
    readonly featureId: string;
    readonly kind: DynamicWorldFeatureKind;
    readonly coord: SurveyGridCoord;
    readonly previousState: AnyDynamicFeatureState;
    readonly nextState: AnyDynamicFeatureState;
    readonly pathVersion: number;
  };
  'feature.restored_mid_change': {
    readonly featureId: string;
    readonly kind: DynamicWorldFeatureKind;
    readonly previousState: AnyDynamicFeatureState;
    readonly restoredState: AnyDynamicFeatureState;
    readonly reason: string;
    readonly pathVersion: number;
    readonly replannedAgentIds: readonly string[];
  };
  'collision.updated': {
    readonly pathVersion: number;
    readonly changedTileCount: number;
    readonly reason: string;
  };
  'agent.halted_for_warning': {
    readonly agentId: string;
    readonly featureId: string;
    readonly tile: TilePoint;
  };
  'agent.rerouted': {
    readonly agentId: string;
    readonly fallbackId: string;
    readonly pathVersion: number;
    readonly fromTile: TilePoint;
    readonly toTile: TilePoint;
  };
  'agent.arrived': {
    readonly agentId: string;
    readonly tile: TilePoint;
    readonly routeUsed: DynamicAgentRuntimeState['routeUsed'];
  };
  'agent.damaged': {
    readonly agentId: string;
    readonly featureId: string;
    readonly hazardKind: DynamicHazardKind;
    readonly amount: number;
    readonly remainingHp: number;
  };
  'cargo.dropped_safely': {
    readonly cargoId: string;
    readonly tile: TilePoint;
    readonly reason: string;
  };
  'cargo.rerouted_return': {
    readonly cargoId: string;
    readonly returnRouteId: string;
    readonly returnTile: TilePoint;
  };
  'cargo.delivered': {
    readonly cargoId: string;
    readonly tile: TilePoint;
  };
  'weather.warning_started': {
    readonly windowId: string;
    readonly warningLeadMs: number;
    readonly warningVisualCue: string;
    readonly warningAudioCueId: string;
  };
  'weather.grounded': {
    readonly windowId: string;
    readonly groundingDurationMs: number;
    readonly protectedFlightIds: readonly string[];
    readonly pausedFlightIds: readonly string[];
  };
  'weather.cleared': {
    readonly windowId: string | null;
    readonly reason: string;
  };
  'airlift.boarding_rejected': AirliftBoardingRejection;
  'airlift.final_approach_protected': {
    readonly flightId: string;
    readonly destinationPadId: string;
    readonly passengerCount: number;
  };
  'airlift.departure_grounded': {
    readonly flightId: string;
    readonly originPadId: string;
    readonly weatherWindowId: string;
  };
  'airlift.ground_fallback_assigned': {
    readonly flightId: string;
    readonly fallbackPadId: string;
    readonly fallbackCoord: SurveyGridCoord;
  };
  'airlift.landed': {
    readonly flightId: string;
    readonly destinationPadId: string;
    readonly unloadedPassengerIds: readonly string[];
    readonly cooldownMs: number;
  };
  'checkpoint.saved': {
    readonly checkpointId: string;
    readonly pathVersion: number;
  };
  'checkpoint.restored': {
    readonly checkpointId: string;
    readonly pathVersion: number;
  };
}

export type CampaignWorldEventKind = keyof CampaignWorldEventPayloadMap;

export interface CampaignWorldEventEnvelope<K extends CampaignWorldEventKind = CampaignWorldEventKind> {
  readonly seq: number;
  readonly simTick: number;
  readonly simSec: number;
  readonly kind: K;
  readonly payload: CampaignWorldEventPayloadMap[K];
}

export type CampaignWorldEvent = {
  [K in CampaignWorldEventKind]: CampaignWorldEventEnvelope<K>;
}[CampaignWorldEventKind];

export interface CampaignWorldDynamicsSnapshot {
  readonly schemaVersion: typeof CAMPAIGN_WORLD_DYNAMICS_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly simTick: number;
  readonly simMs: number;
  readonly pathVersion: number;
  readonly features: Readonly<Record<string, DynamicFeatureRuntimeState>>;
  readonly weather: WeatherRuntimeState;
  readonly airlifts: Readonly<Record<string, AirliftFlightRuntimeState>>;
  readonly agents: Readonly<Record<string, DynamicAgentRuntimeState>>;
  readonly cargo: Readonly<Record<string, CargoRuntimeState>>;
  readonly rejectedBoardings: readonly AirliftBoardingRejection[];
  readonly damageLog: readonly CampaignDamageRecord[];
  readonly executedScheduleIds: readonly string[];
}

export interface CriticalPersonAuditEntry {
  readonly id: string;
  readonly name: string;
  readonly status: DynamicAgentStatus;
  readonly tile: TilePoint;
  readonly routeUsed: DynamicAgentRuntimeState['routeUsed'];
  readonly accounted: boolean;
}

export interface CargoAuditEntry {
  readonly id: string;
  readonly label: string;
  readonly kind: CampaignCargoKind;
  readonly state: CampaignCargoState;
  readonly tile: TilePoint;
  readonly onWalkableTile: boolean;
  readonly accounted: boolean;
}

export interface CampaignCriticalManifestAudit {
  readonly totalCriticalPeople: number;
  readonly accountedCriticalPeople: number;
  readonly missingCriticalPersonIds: readonly string[];
  readonly allCriticalPeopleAccounted: boolean;
  readonly totalCargo: number;
  readonly accountedCargo: number;
  readonly totalCompulsoryCargo: number;
  readonly accountedCompulsoryCargo: number;
  readonly stuckCargoIds: readonly string[];
  readonly allCargoSafe: boolean;
  readonly people: readonly CriticalPersonAuditEntry[];
  readonly cargo: readonly CargoAuditEntry[];
}
