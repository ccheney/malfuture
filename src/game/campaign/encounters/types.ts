/**
 * Deterministic patrol, traffic, and reversible surprise encounter contracts (#340).
 *
 * Enforces "Who saw what" Rule 4 and "Numbers, retries and pressure" from
 * `docs/campaign/operations/field-guide.md`:
 *  - Every actor group has an authored origin (map entrance, building shutter, or guard post)
 *    and a local destination/goal — zero thin-air spawns on scouted roads.
 *  - Zero omniscient pursuit: local vision cones/ranges, frozen last-seen positions, and
 *    clean breakoff by maxPursuitDistance or searchTimeoutMs.
 *  - Surprise encounters trigger only from witnessed evidence or authored public events,
 *    emit advance telegraphs (`shutter_latch_moving`, `shop_sign_flip`, etc.) before opening,
 *    and reverse cleanly (`surrender`, `reroute_alternate_road`, `quiet_stretch`) when the
 *    player has already cleared the entrance or secured the street.
 *  - Deterministic `gentle`, `standard`, and `hard` branching from the same seed while
 *    retaining all testimony and both sides of every story choice.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, ui, or i18n imports.
 */

import type { CampaignCommandId, CampaignDifficultyId, CampaignMissionId, SurveyGridCoord } from '../types.js';
import type { CampaignEventBus } from '../events.js';

export const CAMPAIGN_ENCOUNTER_SCHEMA_VERSION = 1 as const;

export type EncounterArchetype =
  | 'stationed_group'
  | 'patrol'
  | 'conditional_reinforcement'
  | 'retreat'
  | 'neutral_traffic'
  | 'bounded_alternate_route';

export const ENCOUNTER_ARCHETYPES = [
  'stationed_group',
  'patrol',
  'conditional_reinforcement',
  'retreat',
  'neutral_traffic',
  'bounded_alternate_route',
] as const satisfies readonly EncounterArchetype[];

export type EncounterAffiliation = 'hostile' | 'neutral';

export type EncounterOriginKind =
  | 'map_entrance'
  | 'building_shutter'
  | 'shopfront'
  | 'yard_gate'
  | 'transit_depot'
  | 'guard_post';

export type EntrancePhysicalState =
  | 'open'
  | 'shutter_closed'
  | 'shutter_latch_moving'
  | 'shop_sign_flipped'
  | 'shutter_open'
  | 'blocked'
  | 'cleared_by_player';

export type StreetOperationalStatus = 'clear' | 'contested' | 'blocked' | 'secured_by_player';

export type EncounterTelegraphKind =
  | 'shutter_latch_moving'
  | 'shop_sign_flip'
  | 'gate_clamp_lifting'
  | 'semaphore_drop'
  | 'whistle_warning';

export type ReversibleOutcomeKind = 'surrender' | 'reroute_alternate_road' | 'quiet_stretch';

export const REVERSIBLE_OUTCOME_KINDS = [
  'surrender',
  'reroute_alternate_road',
  'quiet_stretch',
] as const satisfies readonly ReversibleOutcomeKind[];

export type EncounterLoopMode = 'loop' | 'ping_pong' | 'one_way' | 'scheduled_departures';

export type EncounterGroupStatus =
  | 'dormant'
  | 'holding_at_home'
  | 'telegraphing'
  | 'active'
  | 'surrendered'
  | 'quiet_stretch'
  | 'rallied'
  | 'withdrawn'
  | 'disabled';

export type EncounterActorBehavior =
  | 'idle_hidden'
  | 'holding_at_home'
  | 'telegraphing'
  | 'stationed'
  | 'patrolling'
  | 'dwelling'
  | 'pursuing'
  | 'searching_last_seen'
  | 'returning'
  | 'retreating'
  | 'rallied'
  | 'withdrawn'
  | 'surrendered'
  | 'traffic_moving'
  | 'traffic_dwelling'
  | 'traffic_paused_for_combat'
  | 'traffic_rerouting'
  | 'traffic_completed';

export interface EncounterWorldPoint {
  readonly x: number;
  readonly z: number;
}

export interface EncounterWaypoint extends EncounterWorldPoint {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly label: string;
  /** Dwell duration in ms when pausing at this waypoint. */
  readonly dwellMs?: number;
}

export interface EncounterSightBlocker {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly active?: boolean;
}

export interface EncounterEntranceDef {
  readonly id: string;
  readonly label: string;
  readonly kind: EncounterOriginKind;
  readonly coord: SurveyGridCoord;
  readonly streetId: string;
  readonly x: number;
  readonly z: number;
  /** Friendly observation distance in world units to scout this entrance. */
  readonly witnessRadius: number;
  /** Friendly proximity distance in world units to secure/clear this entrance. */
  readonly clearRadius?: number;
  readonly initialState?: EntrancePhysicalState;
  readonly hasShutterOrSign?: boolean;
  readonly defaultSignText?: string;
}

export interface EncounterStreetDef {
  readonly id: string;
  readonly label: string;
  readonly coords: readonly SurveyGridCoord[];
  readonly waypoints: readonly EncounterWaypoint[];
  /** True for public transit/road lanes used by neutral traffic. */
  readonly isPublicLane?: boolean;
  /** True for secondary routes usable when primary is blocked or on hard after survey chance. */
  readonly isAlternateRoute?: boolean;
  readonly alternateForStreetId?: string;
  /** Optional time window after survey opportunity opens for player to survey this route. */
  readonly surveyChanceMs?: number;
  readonly surveyCoords?: readonly SurveyGridCoord[];
  readonly initialStatus?: StreetOperationalStatus;
}

export type SurpriseTriggerDef =
  | {
      readonly kind: 'witnessed_evidence';
      readonly evidenceId: string;
      readonly coord: SurveyGridCoord;
      readonly x: number;
      readonly z: number;
      readonly witnessRadius: number;
      readonly description: string;
    }
  | {
      readonly kind: 'authored_public_event';
      readonly publicEventId: string;
      readonly headline: string;
      readonly soundDescription: string;
      /** Optional deterministic battle time (ms) when this authored public event triggers automatically. */
      readonly scheduledAtMs?: number;
    };

export interface EncounterTelegraphDef {
  readonly kind: EncounterTelegraphKind;
  readonly entranceId: string;
  /** Positive visible/audible lead time in ms BEFORE shutters/doors open. */
  readonly leadTimeMs: number;
  readonly signTextBefore?: string;
  readonly signTextAfter?: string;
  readonly visualCue: string;
  readonly soundDescription: string;
}

export interface ReversibleOutcomeSpec {
  readonly outcome: ReversibleOutcomeKind;
  readonly summary: string;
  readonly alternateStreetId?: string;
  readonly alternateEntranceId?: string;
  readonly alternateWaypoints?: readonly EncounterWaypoint[];
  readonly testimonyNote?: string;
}

export interface EncounterRetreatPlan {
  /** Retreat when remaining strength ratio (aliveCount / initialCount) <= threshold. */
  readonly strengthRatioThreshold?: number;
  /** Retreat when morale (0..100) <= threshold. */
  readonly moraleThreshold?: number;
  /** Retreat when the group's origin entrance is cleared or cut off by the player. */
  readonly retreatWhenEntranceCutOff?: boolean;
  /** Retreat when a named authored public event fires. */
  readonly retreatOnPublicEventId?: string;
  readonly rallyEntranceId: string;
  readonly rallyCoord: SurveyGridCoord;
  readonly rallyWaypoints: readonly EncounterWaypoint[];
  readonly exitMapOnArrival?: boolean;
  readonly speedMultiplier?: number;
}

export interface EncounterPerceptionSpec {
  /** Finite local vision radius in world units (never infinite/omniscient). */
  readonly visionRange: number;
  /** Half-angle of local sight cone in radians (0 < angle <= Math.PI). */
  readonly visionHalfAngleRad: number;
  /** Maximum distance from anchor/route before pursuit breaks off cleanly. */
  readonly leashRadius: number;
  /** Maximum distance from where pursuit started before breaking off cleanly. */
  readonly maxPursuitDistance: number;
  /** Maximum time in ms to search a frozen last-seen position after losing sight. */
  readonly searchTimeoutMs: number;
  /** Optional close-proximity alert radius for unconcealed moving units (0 = vision only). */
  readonly closeHearingRadius?: number;
}

export interface EncounterGroupDef {
  readonly id: string;
  readonly label: string;
  readonly archetype: EncounterArchetype;
  readonly affiliation: EncounterAffiliation;
  readonly unitTypes: readonly string[];
  /** Authored origin entrance/building/shutter — required for every group. */
  readonly originEntranceId: string;
  /** Authored local goal/destination grid cell. */
  readonly destinationCoord: SurveyGridCoord;
  readonly streetId: string;
  readonly routeWaypoints: readonly EncounterWaypoint[];
  readonly loopMode?: EncounterLoopMode;
  /** Movement speed in world units per second. */
  readonly speedUnitsPerSec: number;
  /** Initial facing angle in radians (0 = +X east, +PI/2 = +Z south). */
  readonly initialHeadingRad?: number;
  /** Optional scheduled departure delay from scenario start in ms. */
  readonly initialDelayMs?: number;
  /** Optional repeating departure interval in ms (for scheduled traffic or patrols). */
  readonly departureIntervalMs?: number;
  /** Max scheduled trips (for scheduled_departures; undefined = unbounded). */
  readonly maxDepartures?: number;
  /** Perception & finite pursuit bounds (required for hostile combat archetypes). */
  readonly perception?: EncounterPerceptionSpec;
  /** Surprise trigger (required for conditional_reinforcement or surprise groups). */
  readonly surpriseTrigger?: SurpriseTriggerDef;
  /** Visible/audible advance telegraph emitted BEFORE doors/shutters open. */
  readonly telegraph?: EncounterTelegraphDef;
  /** Reversible resolution when the player cleared the entrance or secured the street first. */
  readonly clearedEntranceBranch?: ReversibleOutcomeSpec;
  /** Additional entrance IDs (e.g. rear/back entrances) whose clearing also reverses this encounter. */
  readonly clearedByEntranceIds?: readonly string[];
  /** Retreat conditions and named exit/rally destination. */
  readonly retreatPlan?: EncounterRetreatPlan;
  /** Primary street bypassed by a `bounded_alternate_route` group. */
  readonly primaryStreetId?: string;
  /** Secondary alternate street used by a `bounded_alternate_route` group. */
  readonly alternateStreetId?: string;
  /** Activation policy for `bounded_alternate_route`. */
  readonly alternateActivationMode?: 'hard_after_survey' | 'primary_blocked_or_hard';
  /** Whether player must have had a chance to survey the alternate route before use (default true). */
  readonly requiresSurveyChance?: boolean;
  /** Marks the first competing force held at home on `gentle` until `gentleHoldUntilTrialId` completes. */
  readonly isFirstCompetingForce?: boolean;
  readonly gentleHoldUntilTrialId?: string;
  /** Optional difficulties where this group is enabled (defaults to all difficulties). */
  readonly enabledDifficulties?: readonly CampaignDifficultyId[];
  /** Optional difficulties where this group is disabled (e.g. gentle disables third repo engine). */
  readonly disabledOnDifficulties?: readonly CampaignDifficultyId[];
  /** For `neutral_traffic`: optional detour waypoints when fighting blocks the primary public lane. */
  readonly combatDetourWaypoints?: readonly EncounterWaypoint[];
  /** For `neutral_traffic`: distance to combat zone that triggers pause/reroute. */
  readonly combatAvoidanceRadius?: number;
  /** For `neutral_traffic`: radius that physically occludes enemy line of sight (e.g. passing maglev car). */
  readonly occludesSightRadius?: number;
  /** Optional base morale (0..100, default 100). */
  readonly initialMorale?: number;
  /** Optional seeded jitter range in ms for patrol dwell variation (deterministic via SeededRNG). */
  readonly dwellJitterMs?: number;
}

export interface EncounterDifficultyTuning {
  /** Multiplier on patrol dwell durations (>1 widens patrol gaps on gentle, <1 tightens on hard). */
  readonly patrolDwellScale: number;
  /** Multiplier on patrol movement speed. */
  readonly patrolSpeedScale: number;
  /** Multiplier on scheduled patrol/reinforcement departure gaps. */
  readonly departureGapScale: number;
  /** Multiplier on reinforcement trigger/telegraph cadence (never removes telegraph!). */
  readonly reinforcementDelayScale: number;
  /** Multiplier on advance telegraph lead time (always clamped > 0). */
  readonly telegraphLeadScale: number;
  /** Whether the first competing force stays home until the player completes its trial. */
  readonly holdFirstForceUntilTrial: boolean;
  /** Whether opponents may use surveyed bounded alternate routes proactively. */
  readonly allowHardAlternateRoutes: boolean;
  /** Whether neutral traffic dwell stops (e.g. West stop unloading) are lengthened. */
  readonly trafficStopDelayScale: number;
}

export const DEFAULT_ENCOUNTER_DIFFICULTY_TUNING: Readonly<Record<CampaignDifficultyId, EncounterDifficultyTuning>> = {
  gentle: {
    patrolDwellScale: 1.5,
    patrolSpeedScale: 0.85,
    departureGapScale: 1.45,
    reinforcementDelayScale: 1.45,
    telegraphLeadScale: 1.35,
    holdFirstForceUntilTrial: true,
    allowHardAlternateRoutes: false,
    trafficStopDelayScale: 1.4,
  },
  standard: {
    patrolDwellScale: 1.0,
    patrolSpeedScale: 1.0,
    departureGapScale: 1.0,
    reinforcementDelayScale: 1.0,
    telegraphLeadScale: 1.0,
    holdFirstForceUntilTrial: false,
    allowHardAlternateRoutes: false,
    trafficStopDelayScale: 1.0,
  },
  hard: {
    patrolDwellScale: 0.7,
    patrolSpeedScale: 1.15,
    departureGapScale: 0.75,
    reinforcementDelayScale: 0.8,
    telegraphLeadScale: 0.85,
    holdFirstForceUntilTrial: false,
    allowHardAlternateRoutes: true,
    trafficStopDelayScale: 0.9,
  },
};

export interface EncounterStoryChoiceRef {
  readonly id: string;
  readonly label: string;
  readonly options: readonly [string, string];
}

export interface EncounterScenarioDef {
  readonly id: string;
  readonly missionId: CampaignMissionId;
  readonly commandId: CampaignCommandId;
  readonly title: string;
  readonly defaultSeed: number;
  readonly entrances: readonly EncounterEntranceDef[];
  readonly streets: readonly EncounterStreetDef[];
  readonly groups: readonly EncounterGroupDef[];
  readonly staticSightBlockers?: readonly EncounterSightBlocker[];
  /** Trial IDs available for gentle-mode first-force gating. */
  readonly trialIds: readonly string[];
  /** All testimony items preserved identically on gentle, standard, and hard. */
  readonly testimonyIds: readonly string[];
  /** Both sides of every story choice preserved identically on gentle, standard, and hard. */
  readonly storyChoices: readonly EncounterStoryChoiceRef[];
  readonly retainsAllTestimonyAndChoices: true;
  readonly difficultyTuning?: Readonly<Partial<Record<CampaignDifficultyId, Partial<EncounterDifficultyTuning>>>>;
}

export interface EncounterPlayerUnit {
  readonly id: number;
  readonly type: string;
  readonly team: number;
  readonly x: number;
  readonly z: number;
  readonly hp: number;
  readonly sightRange: number;
  /** True when hidden by stealth, foliage, cover park, or smoke/steam. */
  readonly concealed?: boolean;
  /** True when line-of-sight is externally blocked (e.g. terrain/roof/cover). */
  readonly occluded?: boolean;
  readonly moving?: boolean;
}

export interface EncounterCombatZone {
  readonly id: string;
  readonly streetId?: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface EncounterStepInput {
  readonly playerUnits: readonly EncounterPlayerUnit[];
  readonly combatZones?: readonly EncounterCombatZone[];
}

export interface EncounterDirectorOptions {
  readonly seed?: number;
  readonly difficulty?: CampaignDifficultyId;
  readonly bus?: CampaignEventBus;
}

export interface EntranceRuntimeState {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly streetId: string;
  readonly state: EntrancePhysicalState;
  readonly signText: string | null;
  readonly scoutedByPlayer: boolean;
  readonly scoutedAtTick: number | null;
  readonly clearedByPlayer: boolean;
  readonly clearedAtTick: number | null;
  readonly clearedByUnitId: number | null;
}

export interface StreetRuntimeState {
  readonly id: string;
  readonly status: StreetOperationalStatus;
  readonly scoutedByPlayer: boolean;
  readonly currentlyObservedByPlayer: boolean;
  readonly securedByPlayer: boolean;
  readonly playerHadSurveyChance: boolean;
  readonly surveyedAtTick: number | null;
  readonly surveyOpportunityOpenedAtMs: number | null;
  readonly activeCombat: boolean;
}

export interface EncounterGroupRuntimeState {
  readonly id: string;
  readonly archetype: EncounterArchetype;
  readonly affiliation: EncounterAffiliation;
  readonly status: EncounterGroupStatus;
  readonly behavior: EncounterActorBehavior;
  readonly originEntranceId: string;
  readonly activeStreetId: string;
  readonly destinationCoord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly headingRad: number;
  readonly currentCoord: SurveyGridCoord;
  readonly waypointIndex: number;
  readonly waypointDirection: 1 | -1;
  readonly dwellRemainingMs: number;
  readonly telegraphRemainingMs: number;
  readonly telegraphShown: boolean;
  readonly reversedOutcome: ReversibleOutcomeKind | null;
  readonly aliveCount: number;
  readonly initialCount: number;
  readonly morale: number;
  readonly hasDirectSight: boolean;
  readonly spottedUnitId: number | null;
  readonly lastSeenPos: EncounterWorldPoint | null;
  readonly pursuitAnchor: EncounterWorldPoint | null;
  readonly pursuitDistanceTraveled: number;
  readonly searchElapsedMs: number;
  readonly departuresCompleted: number;
  readonly nextDepartureMs: number | null;
  readonly waitingInQueue: boolean;
  readonly usedAlternateRoute: boolean;
  readonly alternateRouteDeferred: boolean;
  readonly heldForTrialId: string | null;
}

export interface EncounterDirectorEventPayloadMap {
  'entrance.scouted': { readonly entranceId: string; readonly coord: SurveyGridCoord; readonly unitId: number };
  'entrance.cleared': { readonly entranceId: string; readonly coord: SurveyGridCoord; readonly unitId: number };
  'street.scouted': { readonly streetId: string; readonly unitId: number };
  'street.secured': { readonly streetId: string; readonly reason: string };
  'street.surveyed': { readonly streetId: string; readonly method: 'sight' | 'opportunity_window' | 'explicit' };
  'evidence.witnessed': {
    readonly evidenceId: string;
    readonly coord: SurveyGridCoord;
    readonly witnessUnitId: number | null;
  };
  'public_event.emitted': {
    readonly publicEventId: string;
    readonly headline: string;
    readonly soundDescription: string;
  };
  'trial.completed': { readonly trialId: string };
  'encounter.held_at_home_gentle': { readonly groupId: string; readonly trialId: string };
  'encounter.released_after_trial': { readonly groupId: string; readonly trialId: string };
  'encounter.telegraph_shown': {
    readonly groupId: string;
    readonly entranceId: string;
    readonly telegraphKind: EncounterTelegraphKind;
    readonly leadTimeMs: number;
    readonly visualCue: string;
    readonly soundDescription: string;
    readonly signTextAfter: string | null;
  };
  'encounter.emerged': {
    readonly groupId: string;
    readonly archetype: EncounterArchetype;
    readonly entranceId: string;
    readonly x: number;
    readonly z: number;
    readonly streetId: string;
  };
  'encounter.reversed': {
    readonly groupId: string;
    readonly entranceId: string;
    readonly streetId: string;
    readonly outcome: ReversibleOutcomeKind;
    readonly reason: string;
    readonly alternateStreetId: string | null;
    readonly summary: string;
  };
  'encounter.alternate_route_deferred_unsurveyed': {
    readonly groupId: string;
    readonly alternateStreetId: string;
  };
  'encounter.alternate_route_activated': {
    readonly groupId: string;
    readonly primaryStreetId: string;
    readonly alternateStreetId: string;
    readonly triggerReason: 'hard_after_survey' | 'primary_blocked';
  };
  'patrol.waypoint_reached': {
    readonly groupId: string;
    readonly waypointId: string;
    readonly coord: SurveyGridCoord;
    readonly dwellMs: number;
  };
  'vision.sight_occluded': {
    readonly groupId: string;
    readonly playerUnitId: number;
    readonly occluderId: string;
  };
  'vision.target_spotted': {
    readonly groupId: string;
    readonly playerUnitId: number;
    readonly x: number;
    readonly z: number;
  };
  'vision.target_lost': {
    readonly groupId: string;
    readonly lastSeenX: number;
    readonly lastSeenZ: number;
  };
  'pursuit.started': {
    readonly groupId: string;
    readonly targetUnitId: number;
    readonly anchorX: number;
    readonly anchorZ: number;
  };
  'pursuit.broken_off': {
    readonly groupId: string;
    readonly reason: 'max_pursuit_distance' | 'leash_radius' | 'search_timeout';
    readonly distanceTraveled: number;
    readonly searchElapsedMs: number;
  };
  'pursuit.returned_to_goal': {
    readonly groupId: string;
    readonly coord: SurveyGridCoord;
  };
  'encounter.retreat_started': {
    readonly groupId: string;
    readonly reason: 'low_strength' | 'low_morale' | 'entrance_cut_off' | 'public_event';
    readonly rallyEntranceId: string;
    readonly rallyCoord: SurveyGridCoord;
  };
  'encounter.rallied': { readonly groupId: string; readonly rallyEntranceId: string; readonly coord: SurveyGridCoord };
  'encounter.withdrawn': {
    readonly groupId: string;
    readonly rallyEntranceId: string;
    readonly coord: SurveyGridCoord;
  };
  'traffic.departed': { readonly groupId: string; readonly departureNumber: number; readonly entranceId: string };
  'traffic.paused_for_combat': { readonly groupId: string; readonly streetId: string };
  'traffic.rerouted': { readonly groupId: string; readonly fromStreetId: string; readonly detourWaypointId: string };
  'traffic.resumed': { readonly groupId: string; readonly streetId: string };
  'traffic.completed_trip': { readonly groupId: string; readonly tripNumber: number; readonly coord: SurveyGridCoord };
}

export type EncounterDirectorEventKind = keyof EncounterDirectorEventPayloadMap;

export interface EncounterDirectorEventEnvelope<K extends EncounterDirectorEventKind = EncounterDirectorEventKind> {
  readonly seq: number;
  readonly simTick: number;
  readonly simMs: number;
  readonly kind: K;
  readonly payload: EncounterDirectorEventPayloadMap[K];
}

export type EncounterDirectorEvent = {
  [K in EncounterDirectorEventKind]: EncounterDirectorEventEnvelope<K>;
}[EncounterDirectorEventKind];

export interface PatrolDirectorSnapshot {
  readonly schemaVersion: typeof CAMPAIGN_ENCOUNTER_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly missionId: CampaignMissionId;
  readonly difficulty: CampaignDifficultyId;
  readonly seed: number;
  readonly rngState: number;
  readonly simTick: number;
  readonly simMs: number;
  readonly entrances: Readonly<Record<string, EntranceRuntimeState>>;
  readonly streets: Readonly<Record<string, StreetRuntimeState>>;
  readonly groups: Readonly<Record<string, EncounterGroupRuntimeState>>;
  readonly completedTrialIds: readonly string[];
  readonly witnessedEvidenceIds: readonly string[];
  readonly emittedPublicEventIds: readonly string[];
  readonly testimonyIds: readonly string[];
  readonly storyChoiceIds: readonly string[];
  readonly eventSeq: number;
}

export type EncounterValidationCode =
  | 'MISSING_ORIGIN_ENTRANCE'
  | 'UNKNOWN_STREET'
  | 'EMPTY_ROUTE'
  | 'MISSING_FINITE_PERCEPTION'
  | 'INVALID_VISION_BOUNDS'
  | 'SURPRISE_MISSING_TRIGGER'
  | 'SURPRISE_MISSING_TELEGRAPH'
  | 'INVALID_TELEGRAPH_LEAD'
  | 'SURPRISE_MISSING_REVERSIBLE_BRANCH'
  | 'INVALID_REROUTE_BRANCH'
  | 'INVALID_ALTERNATE_ROUTE_GROUP'
  | 'INVALID_RETREAT_PLAN'
  | 'MISSING_TESTIMONY_PARITY';

export interface EncounterValidationIssue {
  readonly code: EncounterValidationCode;
  readonly groupId?: string;
  readonly message: string;
}

export interface EncounterValidationResult {
  readonly valid: boolean;
  readonly scenarioId: string;
  readonly issues: readonly EncounterValidationIssue[];
}
