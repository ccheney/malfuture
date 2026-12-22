/**
 * Deterministic contracts for campaign convoys, rail services, loading queues,
 * articulated tractor pulls, turning aprons, and passenger groups in shared space (#341).
 *
 * Pure data & type layer: zero DOM, storage, fs, net, engine/render, UI, or i18n imports.
 */

import type { CampaignGameMap, CampaignMovementClass, CampaignTileRect } from '../../map/campaign/types.js';
import type { TilePoint } from '../../map/constants.js';
import type { CampaignEventBus } from '../events.js';
import type { CampaignDifficultyId, SurveyGridCoord } from '../types.js';
import type { CampaignWorldDynamicsEngine } from '../world/dynamics.js';

export const CAMPAIGN_CONVOYS_SCHEMA_VERSION = 1 as const;
export const CONVOY_TILE_WORLD_UNITS = 2 as const;
export const MIN_PUBLIC_WALKWAY_WIDTH_TILES = 2 as const;
export const DEFAULT_CONVOY_APRON_TILES = 4 as const;
export const DEFAULT_REAR_CAR_MARGIN_SEC = 45 as const;
export const GENTLE_REAR_CAR_MARGIN_BONUS_SEC = 30 as const;
export const DEFAULT_RELIEF_LOOP_BONUS_SEC = 50 as const;

// ---------------------------------------------------------------------------
// Shared Space Geometry, Areas, Routes, Turn Constraints, Walkways & Closures
// ---------------------------------------------------------------------------

export interface WorldPoint2D {
  readonly x: number;
  readonly z: number;
}

export interface AreaRectZone {
  readonly coord: SurveyGridCoord;
  readonly name: string;
  readonly rect: CampaignTileRect;
}

export interface RouteWaypointSpec {
  readonly x: number;
  readonly z: number;
  readonly coord?: SurveyGridCoord;
  readonly minTurnRadiusWorld?: number;
  readonly maxVehicleWidthTiles?: number;
  readonly apronSizeTiles?: number;
  readonly isPullout?: boolean;
  readonly isRoundabout?: boolean;
  readonly label?: string;
}

export type SharedRouteKind = 'rail_approach' | 'rail_berth_spur' | 'rail_relief_loop' | 'convoy_road' | 'walkway';

export interface SharedRouteSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: SharedRouteKind;
  readonly waypoints: readonly RouteWaypointSpec[];
  readonly widthTiles: number;
  readonly minTurnRadiusWorld?: number;
  readonly maxVehicleWidthTiles?: number;
  readonly entryApronSizeTiles?: number;
  readonly exitApronSizeTiles?: number;
  /** Arc distance along this route where rail switch points commit the train to a berth/loop. */
  readonly switchCommitArcDist?: number;
  /** Optional linked berth ID at the end of a spur or loading lane. */
  readonly targetBerthId?: string;
  /** Optional safe exit / alternate route ID when this route becomes obstructed or closed. */
  readonly safeExitRouteId?: string;
  /** Arc distance where a convoy can peel off onto `safeExitRouteId` or halt on a turnout. */
  readonly safeExitArcDist?: number;
  /** Shared level crossing IDs traversed by this route. */
  readonly crossingIds?: readonly string[];
}

export interface SharedCrossingZoneSpec {
  readonly id: string;
  readonly name: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly radiusWorld: number;
  readonly walkwayIds: readonly string[];
}

export interface WalkwayLaneSpec {
  readonly id: string;
  readonly name: string;
  readonly fromCoord: SurveyGridCoord;
  readonly toCoord: SurveyGridCoord;
  readonly widthTiles: number;
  readonly waypoints: readonly WorldPoint2D[];
  readonly tiles?: readonly TilePoint[];
  readonly fallbackWalkwayId?: string;
  readonly sharedCrossingIds?: readonly string[];
}

export type TemporaryClosureStatus = 'open' | 'warning' | 'closed' | 'restored';

export interface TemporaryClosureSpec {
  readonly id: string;
  readonly name: string;
  readonly coord: SurveyGridCoord;
  readonly initialStatus: TemporaryClosureStatus;
  readonly tiles: readonly TilePoint[];
  readonly affectedRouteIds: readonly string[];
  readonly affectedWalkwayIds?: readonly string[];
  /** Optional world-dynamics feature ID (`#339`) mirrored automatically on each tick. */
  readonly linkedWorldFeatureId?: string;
  readonly safeHoldCoord: SurveyGridCoord;
  readonly fallbackRouteId?: string;
  readonly fallbackWalkwayId?: string;
  readonly warningLeadMs?: number;
}

export interface TemporaryClosureState {
  readonly id: string;
  readonly name: string;
  readonly coord: SurveyGridCoord;
  readonly status: TemporaryClosureStatus;
  readonly tiles: readonly TilePoint[];
  readonly affectedRouteIds: readonly string[];
  readonly affectedWalkwayIds: readonly string[];
  readonly linkedWorldFeatureId: string | null;
  readonly safeHoldCoord: SurveyGridCoord;
  readonly fallbackRouteId: string | null;
  readonly fallbackWalkwayId: string | null;
  readonly warningRemainingMs: number;
  readonly transitionCount: number;
}

export interface LaneObstructionState {
  readonly routeId: string;
  readonly arcDist: number;
  readonly x: number;
  readonly z: number;
  readonly coord: SurveyGridCoord;
  readonly label: string;
  readonly active: boolean;
}

// ---------------------------------------------------------------------------
// Berths & Loading Queues
// ---------------------------------------------------------------------------

export type BerthStatus = 'open' | 'occupied' | 'wedged' | 'closed';

export interface LoadingBerthSpec {
  readonly id: string;
  readonly name: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly acceptsKinds: readonly ('rail' | 'convoy' | 'barge' | 'passenger_group')[];
  readonly acceptsUnlisted?: boolean;
  readonly initialWedged?: boolean;
  readonly initialHot?: boolean;
  readonly initialAuditorPresent?: boolean;
  readonly approachRouteId?: string;
  readonly queueStagingPoints?: readonly WorldPoint2D[];
  /** Public walkway IDs adjacent to this berth that queued loaders must never obstruct. */
  readonly protectedWalkwayIds?: readonly string[];
}

export interface LoadingBerthState {
  readonly id: string;
  readonly name: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly status: BerthStatus;
  readonly occupantId: string | null;
  readonly queueIds: readonly string[];
  readonly remainingPassengers: number;
  readonly remainingLuggage: number;
  readonly hot: boolean;
  readonly wedged: boolean;
  readonly convertedForUnlisted: boolean;
  readonly auditorPresent: boolean;
  readonly lockVersion: number;
  readonly servicedCount: number;
  readonly totalPassengersServed: number;
}

// ---------------------------------------------------------------------------
// Rail Services (Multi-Arrival Timetables, Diversions & Occupied Berths)
// ---------------------------------------------------------------------------

export type RailServiceStatus =
  | 'scheduled'
  | 'approaching'
  | 'diverted_relief_loop'
  | 'waiting_apron'
  | 'docked_unloading'
  | 'cleared'
  | 'lost_missed_cutoff'
  | 'lost_no_berth';

export type RailArrivalClassification =
  | 'pending'
  | 'on_time'
  | 'late_within_margin'
  | 'last_possible_arrival'
  | 'missed_cutoff';

export interface RailServiceSpec {
  readonly id: string;
  readonly name: string;
  readonly scheduledArrivalSec: number;
  /** Optional upstream delay in seconds (> 0 produces a late arrival). */
  readonly initialDelaySec?: number;
  /** Optional explicit last possible arrival cutoff; defaults to scheduled + rearCarMargin + (diversion if used). */
  readonly lastPossibleArrivalSec?: number;
  /** Base rear-car survival margin before encroaching hazard reaches the rear car (default 45s; +30s on gentle). */
  readonly rearCarMarginSec?: number;
  /** Extra seconds gained from the single allowed relief-loop diversion (default 50s). */
  readonly reliefLoopBonusSec?: number;
  readonly approachRouteId: string;
  readonly reliefLoopRouteId?: string;
  readonly preferredBerthId?: string;
  readonly speedUnitsPerSec: number;
  readonly carCount: number;
  readonly carSpacingWorld: number;
  readonly carLengthWorld?: number;
  readonly passengerCount: number;
  readonly luggageCount: number;
  readonly unloadDurationSec: number;
  /** Optional faster unload duration when an Auditor signs at the berth (e.g. High-floor patients 70s -> 40s). */
  readonly auditorUnloadDurationSec?: number;
  readonly isUnlisted?: boolean;
  /** Whether an unlisted train or family boards/unloads as a single wave. */
  readonly requiresConvertedBerth?: boolean;
  readonly passengerGroupId?: string;
}

export interface StraddlingUnitPose {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly arcDist: number;
  readonly tx: number;
  readonly tz: number;
  readonly areaCoord: SurveyGridCoord;
  readonly frontX: number;
  readonly frontZ: number;
  readonly frontAreaCoord: SurveyGridCoord;
  readonly rearX: number;
  readonly rearZ: number;
  readonly rearAreaCoord: SurveyGridCoord;
  readonly straddlingAreas: boolean;
}

export interface RailCarState extends StraddlingUnitPose {
  readonly index: number;
  readonly passengerCount: number;
}

export interface RailServiceState {
  readonly id: string;
  readonly name: string;
  readonly status: RailServiceStatus;
  readonly arrivalClassification: RailArrivalClassification;
  readonly scheduledArrivalMs: number;
  readonly actualDispatchMs: number;
  readonly dockedAtMs: number | null;
  readonly lastPossibleArrivalMs: number;
  readonly rearCarWaitRemainingMs: number;
  readonly activeRouteId: string;
  readonly assignedBerthId: string | null;
  readonly committedToPoints: boolean;
  readonly diversionUsed: boolean;
  readonly diversionRejectCount: number;
  readonly reliefLoopRemainingMs: number;
  readonly arcDist: number;
  readonly speed: number;
  readonly unloadTotalMs: number;
  readonly unloadRemainingMs: number;
  readonly initialPassengers: number;
  readonly remainingPassengers: number;
  readonly unloadedPassengers: number;
  readonly remainingLuggage: number;
  readonly isUnlisted: boolean;
  readonly requiresConvertedBerth: boolean;
  readonly cars: readonly RailCarState[];
  readonly occupiedAreas: readonly SurveyGridCoord[];
  readonly isStraddlingAreas: boolean;
  readonly maxObservedStepDist: number;
}

// ---------------------------------------------------------------------------
// Articulated Convoys, Tractor Sockets, Turn Radii & Safe Exits
// ---------------------------------------------------------------------------

export type ConvoyStatus =
  | 'queued_for_loading'
  | 'loading_at_berth'
  | 'moving'
  | 'stalled'
  | 'diverting_safe_exit'
  | 'arrived'
  | 'failed_no_tractors';

export type ConvoyStallReason =
  | 'obstruction_on_lane'
  | 'temporary_closure_ahead'
  | 'berth_occupied'
  | 'tractor_damage_pullout'
  | 'all_tractors_disabled'
  | 'emergency_brake'
  | 'turn_radius_exceeded'
  | 'crossing_yield';

export interface TractorSocketSpec {
  readonly id: string;
  readonly axleIndex: number;
  readonly pupilName?: string;
  readonly maxHp: number;
  readonly hp?: number;
  readonly initialStatus?: 'working' | 'damaged' | 'disabled';
}

export interface TractorSocketState {
  readonly id: string;
  readonly axleIndex: number;
  readonly pupilName: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: 'working' | 'damaged' | 'disabled';
  readonly repairedByMechanicId: string | null;
}

export interface ConvoySegmentSpec {
  readonly id: string;
  readonly role: 'lead_tractor' | 'carriage' | 'school_hall' | 'trailer' | 'escort_vehicle';
  readonly lengthWorld: number;
  readonly widthTiles: number;
  readonly passengerCount?: number;
  readonly cargoIds?: readonly string[];
  readonly carriesBell?: boolean;
  readonly requiresFullRoad?: boolean;
  readonly maxHp?: number;
}

export interface ConvoySegmentState extends StraddlingUnitPose {
  readonly id: string;
  readonly index: number;
  readonly role: ConvoySegmentSpec['role'];
  readonly lengthWorld: number;
  readonly widthTiles: number;
  readonly passengerCount: number;
  readonly cargoIds: readonly string[];
  readonly carriesBell: boolean;
  readonly requiresFullRoad: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly detachedOnApronCoord: SurveyGridCoord | null;
}

export interface ArticulatedConvoySpec {
  readonly id: string;
  readonly name: string;
  readonly routeId: string;
  readonly initialArcDist?: number;
  readonly baseSpeedUnitsPerSec: number;
  readonly minLastTractorSpeedFraction?: number;
  readonly couplingSpacingWorld: number;
  readonly minTurnRadiusWorld: number;
  readonly widthTiles: number;
  readonly requiredApronTiles?: number;
  readonly movementClass?: CampaignMovementClass;
  readonly segments: readonly ConvoySegmentSpec[];
  readonly tractors?: readonly TractorSocketSpec[];
  /** Number of mechanics available to mend dead axles (0 = losing all tractors ends run). */
  readonly availableMechanics?: number;
  /** Optional berth ID to queue for loading before departing or upon arriving. */
  readonly targetBerthId?: string;
  readonly berthRole?: 'origin_loader' | 'destination_dock';
  readonly loadingDurationSec?: number;
  readonly passengerGroupId?: string;
}

export interface ArticulatedConvoyState {
  readonly id: string;
  readonly name: string;
  readonly status: ConvoyStatus;
  readonly stallReason: ConvoyStallReason | null;
  readonly stallRemainingMs: number;
  readonly stallCount: number;
  readonly safeExitCount: number;
  readonly activeRouteId: string;
  readonly arcDist: number;
  readonly baseSpeedUnitsPerSec: number;
  readonly effectiveSpeedUnitsPerSec: number;
  readonly couplingSpacingWorld: number;
  readonly minTurnRadiusWorld: number;
  readonly widthTiles: number;
  readonly requiredApronTiles: number;
  readonly movementClass: CampaignMovementClass;
  readonly targetBerthId: string | null;
  readonly loadingRemainingMs: number;
  readonly tractors: readonly TractorSocketState[];
  readonly totalTractorCount: number;
  readonly workingTractorCount: number;
  readonly availableMechanics: number;
  readonly crossingWindowSec: number;
  readonly bellCount: number;
  readonly segments: readonly ConvoySegmentState[];
  readonly occupiedAreas: readonly SurveyGridCoord[];
  readonly isStraddlingAreas: boolean;
  readonly parkedWideEscorts: Readonly<Record<string, SurveyGridCoord>>;
  readonly maxObservedStepDist: number;
  readonly maxObservedCouplingDrift: number;
}

// ---------------------------------------------------------------------------
// Pedestrian & Passenger Groups in Shared Space
// ---------------------------------------------------------------------------

export type PassengerGroupKind = 'rail_passengers' | 'nursery_cluster' | 'miners' | 'commuters' | 'evacuees';

export type PassengerGroupStatus =
  | 'waiting_to_board'
  | 'boarding'
  | 'on_service'
  | 'disembarking'
  | 'walking'
  | 'standing_clear_hot_platform'
  | 'resting_need_escort'
  | 'waiting_for_crossing'
  | 'rerouting_fallback'
  | 'safe_arrived'
  | 'stranded';

export interface PassengerGroupSpec {
  readonly id: string;
  readonly label: string;
  readonly kind: PassengerGroupKind;
  readonly count: number;
  readonly initialStatus: PassengerGroupStatus;
  readonly walkwayId?: string;
  readonly assignedServiceId?: string;
  readonly assignedBerthId?: string;
  readonly startPos?: WorldPoint2D;
  readonly speedUnitsPerSec?: number;
  readonly needsEscort?: boolean;
  readonly escortInitiallyPresent?: boolean;
  readonly hasMilkToothPaint?: boolean;
}

export interface PassengerGroupState {
  readonly id: string;
  readonly label: string;
  readonly kind: PassengerGroupKind;
  readonly initialCount: number;
  readonly count: number;
  readonly boardedCount: number;
  readonly arrivedCount: number;
  readonly lostCount: number;
  readonly status: PassengerGroupStatus;
  readonly activeWalkwayId: string | null;
  readonly assignedServiceId: string | null;
  readonly assignedBerthId: string | null;
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly areaCoord: SurveyGridCoord;
  readonly arcDist: number;
  readonly escortPresent: boolean;
  readonly needsEscort: boolean;
  readonly hotHoldCount: number;
  readonly crossingYieldCount: number;
  readonly rerouteCount: number;
  readonly maxObservedStepDist: number;
}

// ---------------------------------------------------------------------------
// Strict Airlift Ban (Zero Vehicles, Carriages, Full-Road Cargo, or Bell)
// ---------------------------------------------------------------------------

export type ConvoyAirliftSubjectKind =
  | 'eligible_droid_squad'
  | 'vehicle'
  | 'articulated_carriage'
  | 'rail_car'
  | 'tractor'
  | 'full_road_parcel'
  | 'singularity_core_bell';

export type ConvoyAirliftRejectionCode =
  | 'VEHICLE_AIRLIFT_FORBIDDEN'
  | 'ARTICULATED_CARRIAGE_AIRLIFT_FORBIDDEN'
  | 'FULL_ROAD_PARCEL_AIRLIFT_FORBIDDEN'
  | 'BELL_CORE_AIRLIFT_FORBIDDEN'
  | 'CAPACITY_EXCEEDED'
  | 'RANGE_EXCEEDED'
  | 'AIRLIFT_COOLDOWN_ACTIVE'
  | 'WEATHER_GROUNDED';

export interface ConvoyAirliftRequest {
  readonly requestId: string;
  readonly subjectId: string;
  readonly subjectLabel: string;
  readonly subjectKind: ConvoyAirliftSubjectKind;
  readonly droidCount?: number;
  readonly carriesBell?: boolean;
  readonly hasRelicId?: string | null;
  readonly carriesFullRoadParcel?: boolean;
  readonly from: WorldPoint2D;
  readonly to: WorldPoint2D;
}

export interface ConvoyAirliftDecision {
  readonly simTick: number;
  readonly requestId: string;
  readonly subjectId: string;
  readonly subjectKind: ConvoyAirliftSubjectKind;
  readonly allowed: boolean;
  readonly code: ConvoyAirliftRejectionCode | null;
  readonly reason: string | null;
  readonly distanceWorld: number;
}

// ---------------------------------------------------------------------------
// Scheduled Actions, Validation, Events, Snapshot & Audit
// ---------------------------------------------------------------------------

export type ConvoyDirectorAction =
  | { readonly kind: 'set_rail_switch'; readonly targetId: string }
  | { readonly kind: 'divert_rail_service'; readonly serviceId: string }
  | { readonly kind: 'convert_berth_unlisted'; readonly berthId: string }
  | { readonly kind: 'clear_berth_wedge'; readonly berthId: string }
  | { readonly kind: 'set_berth_hot'; readonly berthId: string; readonly hot: boolean }
  | { readonly kind: 'set_berth_auditor'; readonly berthId: string; readonly present: boolean }
  | {
      readonly kind: 'place_lane_obstruction';
      readonly routeId: string;
      readonly arcDist: number;
      readonly label: string;
    }
  | { readonly kind: 'clear_lane_obstruction'; readonly routeId: string }
  | { readonly kind: 'damage_tractor'; readonly convoyId: string; readonly tractorId: string; readonly damage: number }
  | {
      readonly kind: 'repair_tractor';
      readonly convoyId: string;
      readonly tractorId: string;
      readonly mechanicId?: string;
    }
  | { readonly kind: 'trigger_emergency_brake'; readonly convoyId: string; readonly durationSec: number }
  | { readonly kind: 'divert_convoy'; readonly convoyId: string; readonly routeId: string }
  | { readonly kind: 'set_closure_status'; readonly closureId: string; readonly status: TemporaryClosureStatus }
  | { readonly kind: 'set_passenger_escort'; readonly groupId: string; readonly present: boolean }
  | { readonly kind: 'request_airlift'; readonly request: ConvoyAirliftRequest }
  | { readonly kind: 'save_checkpoint'; readonly checkpointId: string }
  | { readonly kind: 'restore_checkpoint'; readonly checkpointId: string };

export interface ConvoyScheduledAction {
  readonly id: string;
  readonly atTick: number;
  readonly action: ConvoyDirectorAction;
}

export type SharedSpaceValidationCode =
  | 'NARROW_PUBLIC_WALKWAY'
  | 'INSUFFICIENT_TURNING_APRON'
  | 'CONVOY_TURN_RADIUS_VIOLATION'
  | 'UNKNOWN_ROUTE_REFERENCE'
  | 'UNKNOWN_BERTH_REFERENCE'
  | 'EMPTY_ROUTE_GEOMETRY'
  | 'INVALID_TRACTOR_COUNT';

export interface SharedSpaceValidationIssue {
  readonly code: SharedSpaceValidationCode;
  readonly entityId: string;
  readonly message: string;
}

export interface SharedSpaceValidationResult {
  readonly valid: boolean;
  readonly issues: readonly SharedSpaceValidationIssue[];
  readonly checkedWalkways: number;
  readonly checkedRoutes: number;
  readonly checkedConvoys: number;
}

export type ConvoyEventKind =
  | 'rail.switch_changed'
  | 'rail.dispatched'
  | 'rail.diverted_relief_loop'
  | 'rail.diversion_rejected'
  | 'rail.docked'
  | 'rail.cleared'
  | 'rail.lost'
  | 'berth.queue_enqueued'
  | 'berth.queue_advanced'
  | 'berth.converted_unlisted'
  | 'berth.wedge_cleared'
  | 'berth.hot_changed'
  | 'convoy.stalled'
  | 'convoy.resumed'
  | 'convoy.safe_exit'
  | 'convoy.escort_parked_apron'
  | 'convoy.tractor_damaged'
  | 'convoy.tractor_disabled'
  | 'convoy.tractor_repaired'
  | 'convoy.arrived'
  | 'convoy.failed_no_tractors'
  | 'passenger.standing_clear'
  | 'passenger.crossing_yield'
  | 'passenger.rerouted'
  | 'passenger.arrived'
  | 'closure.changed'
  | 'airlift.approved'
  | 'airlift.rejected'
  | 'checkpoint.saved'
  | 'checkpoint.restored';

export interface ConvoyDirectorEvent {
  readonly seq: number;
  readonly simTick: number;
  readonly simSec: number;
  readonly kind: ConvoyEventKind;
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface CampaignConvoyDirectorConfig {
  readonly scenarioId: string;
  readonly difficulty?: CampaignDifficultyId;
  readonly map?: CampaignGameMap;
  readonly worldDynamics?: CampaignWorldDynamicsEngine;
  readonly eventBus?: CampaignEventBus;
  readonly areas?: readonly AreaRectZone[];
  readonly routes: readonly SharedRouteSpec[];
  readonly walkways?: readonly WalkwayLaneSpec[];
  readonly crossings?: readonly SharedCrossingZoneSpec[];
  readonly closures?: readonly TemporaryClosureSpec[];
  readonly berths?: readonly LoadingBerthSpec[];
  readonly initialSwitchTargetId?: string | null;
  readonly railServices?: readonly RailServiceSpec[];
  readonly convoys?: readonly ArticulatedConvoySpec[];
  readonly passengerGroups?: readonly PassengerGroupSpec[];
  readonly schedule?: readonly ConvoyScheduledAction[];
  readonly strictValidation?: boolean;
}

export interface CampaignConvoyDirectorSnapshot {
  readonly schemaVersion: typeof CAMPAIGN_CONVOYS_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly difficulty: CampaignDifficultyId;
  readonly simTick: number;
  readonly simMs: number;
  readonly activeSwitchTargetId: string | null;
  readonly airliftCooldownRemainingMs: number;
  readonly berths: Readonly<Record<string, LoadingBerthState>>;
  readonly railServices: Readonly<Record<string, RailServiceState>>;
  readonly convoys: Readonly<Record<string, ArticulatedConvoyState>>;
  readonly passengerGroups: Readonly<Record<string, PassengerGroupState>>;
  readonly closures: Readonly<Record<string, TemporaryClosureState>>;
  readonly obstructions: Readonly<Record<string, LaneObstructionState>>;
  readonly airliftDecisions: readonly ConvoyAirliftDecision[];
  readonly executedScheduleIds: readonly string[];
}

export interface PassengerAndSafetyAudit {
  readonly totalInitialPassengers: number;
  readonly accountedPassengers: number;
  readonly onRailPassengers: number;
  readonly onConvoyPassengers: number;
  readonly inBerthPassengers: number;
  readonly walkingOrWaitingPassengers: number;
  readonly arrivedPassengers: number;
  readonly lostPassengers: number;
  readonly passengersConserved: boolean;
  readonly vehiclesAirlifted: number;
  readonly carriagesAirlifted: number;
  readonly fullRoadParcelsAirlifted: number;
  readonly bellsAirlifted: number;
  readonly airliftBanIntact: boolean;
  readonly allWalkwaysMinTwoAbreast: boolean;
  readonly anyWalkwayBlockedByQueue: boolean;
  readonly maxObservedCouplingDrift: number;
  readonly anyConvoySegmentSplit: boolean;
}
