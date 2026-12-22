/**
 * Deterministic Campaign Patrol & Reversible Surprise Encounter Director (#340).
 *
 * Implements local-goal scheduling for stationed groups, patrols, conditional reinforcements,
 * retreats, neutral traffic, and bounded alternate routes using authored map entrances and
 * shutters:
 *  - Zero thin-air spawns on scouted roads (every group originates from an authored entrance).
 *  - Zero omniscient pursuit (local finite vision cone/range, sightline occluders, frozen
 *    last-seen coordinates, and strict breakoff via maxPursuitDistance / leashRadius / searchTimeoutMs).
 *  - Witnessed-evidence & authored-public-event surprise triggers with mandatory advance
 *    telegraphs (`shutter_latch_moving`, `shop_sign_flip`, etc.) and deterministic reversible
 *    cleared-entrance outcomes (`surrender`, `reroute_alternate_road`, `quiet_stretch`).
 *  - Deterministic `gentle`, `standard`, and `hard` difficulty branching from the same seed
 *    while preserving 100% of testimony and both sides of every story choice.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, ui, or i18n imports.
 */

import { SeededRNG, angleDiff } from '../../../engine/math.js';
import type { CampaignEventBus } from '../events.js';
import { computeCanonicalHash } from '../runtime/scenarioEngine.js';
import { CAMPAIGN_SIM_DT, CAMPAIGN_SIM_STEP_MS } from '../runtime/types.js';
import type { CampaignDifficultyId, SurveyGridCoord } from '../types.js';
import {
  CAMPAIGN_ENCOUNTER_SCHEMA_VERSION,
  DEFAULT_ENCOUNTER_DIFFICULTY_TUNING,
  REVERSIBLE_OUTCOME_KINDS,
  type EncounterActorBehavior,
  type EncounterCombatZone,
  type EncounterDifficultyTuning,
  type EncounterDirectorEvent,
  type EncounterDirectorEventEnvelope,
  type EncounterDirectorEventKind,
  type EncounterDirectorEventPayloadMap,
  type EncounterDirectorOptions,
  type EncounterEntranceDef,
  type EncounterGroupDef,
  type EncounterGroupRuntimeState,
  type EncounterGroupStatus,
  type EncounterPlayerUnit,
  type EncounterScenarioDef,
  type EncounterSightBlocker,
  type EncounterStepInput,
  type EncounterStoryChoiceRef,
  type EncounterStreetDef,
  type EncounterValidationIssue,
  type EncounterValidationResult,
  type EncounterWaypoint,
  type EncounterWorldPoint,
  type EntrancePhysicalState,
  type EntranceRuntimeState,
  type PatrolDirectorSnapshot,
  type ReversibleOutcomeKind,
  type StreetOperationalStatus,
  type StreetRuntimeState,
} from './types.js';

const ARRIVAL_EPSILON = 0.35;
const DEFAULT_COMBAT_AVOIDANCE_RADIUS = 12;

interface MutableEntranceState {
  id: string;
  coord: SurveyGridCoord;
  streetId: string;
  state: EntrancePhysicalState;
  signText: string | null;
  scoutedByPlayer: boolean;
  scoutedAtTick: number | null;
  clearedByPlayer: boolean;
  clearedAtTick: number | null;
  clearedByUnitId: number | null;
}

interface MutableStreetState {
  id: string;
  status: StreetOperationalStatus;
  scoutedByPlayer: boolean;
  currentlyObservedByPlayer: boolean;
  securedByPlayer: boolean;
  playerHadSurveyChance: boolean;
  surveyedAtTick: number | null;
  surveyOpportunityOpenedAtMs: number | null;
  activeCombat: boolean;
}

interface MutableGroupState {
  id: string;
  archetype: EncounterGroupDef['archetype'];
  affiliation: EncounterGroupDef['affiliation'];
  status: EncounterGroupStatus;
  behavior: EncounterActorBehavior;
  originEntranceId: string;
  activeStreetId: string;
  destinationCoord: SurveyGridCoord;
  activeRoute: readonly EncounterWaypoint[];
  x: number;
  z: number;
  headingRad: number;
  currentCoord: SurveyGridCoord;
  waypointIndex: number;
  waypointDirection: 1 | -1;
  dwellRemainingMs: number;
  telegraphRemainingMs: number;
  telegraphShown: boolean;
  reversedOutcome: ReversibleOutcomeKind | null;
  aliveCount: number;
  initialCount: number;
  morale: number;
  hasDirectSight: boolean;
  spottedUnitId: number | null;
  lastSeenPos: EncounterWorldPoint | null;
  pursuitAnchor: EncounterWorldPoint | null;
  pursuitDistanceTraveled: number;
  searchElapsedMs: number;
  departuresCompleted: number;
  nextDepartureMs: number | null;
  waitingInQueue: boolean;
  usedAlternateRoute: boolean;
  heldForTrialId: string | null;
  deferredUnsurveyedLogged: boolean;
  lastOcclusionKey: string | null;
}

function roundCoord(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function normalizeSeed(seed: number | undefined): number {
  const n = typeof seed === 'number' && Number.isFinite(seed) ? Math.trunc(seed) : 1337;
  return n >>> 0 || 1;
}

function dtToStepMs(dtSec: number): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return CAMPAIGN_SIM_STEP_MS;
  if (Math.abs(dtSec - CAMPAIGN_SIM_DT) < 1e-9) return CAMPAIGN_SIM_STEP_MS;
  return Math.max(1, Math.round(dtSec * 1000));
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

/** True when a circle (cx, cz, radius) intersects the open segment from A to B. */
function segmentIntersectsCircle(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  radius: number
): boolean {
  if (radius <= 0) return false;
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return false;
  const t = ((cx - ax) * vx + (cz - az) * vz) / lenSq;
  if (t <= 0.02 || t >= 0.98) return false;
  const px = ax + vx * t;
  const pz = az + vz * t;
  return dist2D(px, pz, cx, cz) <= radius;
}

function distToRoute(px: number, pz: number, waypoints: readonly EncounterWaypoint[]): number {
  if (waypoints.length === 0) return 0;
  if (waypoints.length === 1) return dist2D(px, pz, waypoints[0].x, waypoints[0].z);
  let best = Infinity;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lenSq = vx * vx + vz * vz;
    const t = lenSq <= 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * vx + (pz - a.z) * vz) / lenSq));
    const d = dist2D(px, pz, a.x + vx * t, a.z + vz * t);
    if (d < best) best = d;
  }
  return best;
}

function resolveTuning(
  difficulty: CampaignDifficultyId,
  overrides?: EncounterScenarioDef['difficultyTuning']
): EncounterDifficultyTuning {
  const base = DEFAULT_ENCOUNTER_DIFFICULTY_TUNING[difficulty];
  const ov = overrides?.[difficulty];
  return {
    patrolDwellScale: ov?.patrolDwellScale ?? base.patrolDwellScale,
    patrolSpeedScale: ov?.patrolSpeedScale ?? base.patrolSpeedScale,
    departureGapScale: ov?.departureGapScale ?? base.departureGapScale,
    reinforcementDelayScale: ov?.reinforcementDelayScale ?? base.reinforcementDelayScale,
    telegraphLeadScale: Math.max(0.25, ov?.telegraphLeadScale ?? base.telegraphLeadScale),
    holdFirstForceUntilTrial: ov?.holdFirstForceUntilTrial ?? base.holdFirstForceUntilTrial,
    allowHardAlternateRoutes: ov?.allowHardAlternateRoutes ?? base.allowHardAlternateRoutes,
    trafficStopDelayScale: ov?.trafficStopDelayScale ?? base.trafficStopDelayScale,
  };
}

function isGroupEnabledForDifficulty(def: EncounterGroupDef, difficulty: CampaignDifficultyId): boolean {
  if (def.disabledOnDifficulties?.includes(difficulty)) return false;
  if (def.enabledDifficulties && def.enabledDifficulties.length > 0) {
    return def.enabledDifficulties.includes(difficulty);
  }
  return true;
}

function validateHostilePerception(def: EncounterGroupDef, issues: EncounterValidationIssue[]): void {
  if (def.affiliation !== 'hostile') return;
  const p = def.perception;
  if (!p) {
    issues.push({
      code: 'MISSING_FINITE_PERCEPTION',
      groupId: def.id,
      message: `Hostile group "${def.id}" must declare finite perception and pursuit bounds.`,
    });
    return;
  }
  const finitePositive = (n: number) => Number.isFinite(n) && n > 0;
  if (
    !finitePositive(p.visionRange) ||
    !finitePositive(p.visionHalfAngleRad) ||
    p.visionHalfAngleRad > Math.PI + 1e-6 ||
    !finitePositive(p.leashRadius) ||
    !finitePositive(p.maxPursuitDistance) ||
    !finitePositive(p.searchTimeoutMs)
  ) {
    issues.push({
      code: 'INVALID_VISION_BOUNDS',
      groupId: def.id,
      message: `Hostile group "${def.id}" has invalid non-finite or unbounded vision/pursuit parameters.`,
    });
  }
}

function validateSurpriseContract(
  def: EncounterGroupDef,
  entranceIds: ReadonlySet<string>,
  streetMap: ReadonlyMap<string, EncounterStreetDef>,
  issues: EncounterValidationIssue[]
): void {
  const isSurprise = def.archetype === 'conditional_reinforcement' || def.surpriseTrigger !== undefined;
  if (!isSurprise) return;
  if (!def.surpriseTrigger) {
    issues.push({
      code: 'SURPRISE_MISSING_TRIGGER',
      groupId: def.id,
      message: `Surprise group "${def.id}" must specify witnessed_evidence or authored_public_event trigger.`,
    });
  }
  if (!def.telegraph || !entranceIds.has(def.telegraph.entranceId)) {
    issues.push({
      code: 'SURPRISE_MISSING_TELEGRAPH',
      groupId: def.id,
      message: `Surprise group "${def.id}" must declare a telegraph on an authored entrance.`,
    });
  } else if (!Number.isFinite(def.telegraph.leadTimeMs) || def.telegraph.leadTimeMs <= 0) {
    issues.push({
      code: 'INVALID_TELEGRAPH_LEAD',
      groupId: def.id,
      message: `Surprise group "${def.id}" telegraph leadTimeMs must be positive.`,
    });
  }
  const branch = def.clearedEntranceBranch;
  if (!branch || !REVERSIBLE_OUTCOME_KINDS.includes(branch.outcome)) {
    issues.push({
      code: 'SURPRISE_MISSING_REVERSIBLE_BRANCH',
      groupId: def.id,
      message: `Surprise group "${def.id}" must define a cleared-entrance reversible outcome.`,
    });
  } else if (branch.outcome === 'reroute_alternate_road') {
    if (!branch.alternateStreetId || !streetMap.has(branch.alternateStreetId)) {
      issues.push({
        code: 'INVALID_REROUTE_BRANCH',
        groupId: def.id,
        message: `Surprise group "${def.id}" reroute_alternate_road branch must reference a valid alternateStreetId.`,
      });
    }
  }
}

/** Validates an encounter scenario against Rule 4, finite pursuit, and testimony parity contracts. */
export function validateEncounterScenario(def: EncounterScenarioDef): EncounterValidationResult {
  const issues: EncounterValidationIssue[] = [];
  const entranceIds = new Set(def.entrances.map((e) => e.id));
  const streetMap = new Map(def.streets.map((s) => [s.id, s]));

  if (!def.retainsAllTestimonyAndChoices) {
    issues.push({
      code: 'MISSING_TESTIMONY_PARITY',
      message: `Scenario "${def.id}" must retain all testimony and both sides of every story choice.`,
    });
  }
  for (const choice of def.storyChoices) {
    if (!choice.options[0] || !choice.options[1]) {
      issues.push({
        code: 'MISSING_TESTIMONY_PARITY',
        message: `Story choice "${choice.id}" must preserve both sides.`,
      });
    }
  }

  for (const group of def.groups) {
    if (!entranceIds.has(group.originEntranceId)) {
      issues.push({
        code: 'MISSING_ORIGIN_ENTRANCE',
        groupId: group.id,
        message: `Group "${group.id}" references unknown originEntranceId "${group.originEntranceId}".`,
      });
    }
    if (group.clearedByEntranceIds) {
      for (const linkedId of group.clearedByEntranceIds) {
        if (!entranceIds.has(linkedId)) {
          issues.push({
            code: 'MISSING_ORIGIN_ENTRANCE',
            groupId: group.id,
            message: `Group "${group.id}" clearedByEntranceIds references unknown entrance "${linkedId}".`,
          });
        }
      }
    }
    if (!streetMap.has(group.streetId)) {
      issues.push({
        code: 'UNKNOWN_STREET',
        groupId: group.id,
        message: `Group "${group.id}" references unknown streetId "${group.streetId}".`,
      });
    }
    if (group.routeWaypoints.length === 0) {
      issues.push({
        code: 'EMPTY_ROUTE',
        groupId: group.id,
        message: `Group "${group.id}" must define at least one route waypoint.`,
      });
    }
    validateHostilePerception(group, issues);
    validateSurpriseContract(group, entranceIds, streetMap, issues);

    if (group.archetype === 'bounded_alternate_route') {
      const primary = group.primaryStreetId ? streetMap.get(group.primaryStreetId) : undefined;
      const alt = group.alternateStreetId ? streetMap.get(group.alternateStreetId) : undefined;
      if (!primary || !alt || !alt.isAlternateRoute) {
        issues.push({
          code: 'INVALID_ALTERNATE_ROUTE_GROUP',
          groupId: group.id,
          message: `Alternate route group "${group.id}" must reference valid primary and alternate streets.`,
        });
      }
    }

    if (group.archetype === 'retreat' || group.retreatPlan) {
      const rp = group.retreatPlan;
      if (!rp || !entranceIds.has(rp.rallyEntranceId) || rp.rallyWaypoints.length === 0) {
        issues.push({
          code: 'INVALID_RETREAT_PLAN',
          groupId: group.id,
          message: `Group "${group.id}" must declare a valid retreatPlan with rallyEntranceId and rallyWaypoints.`,
        });
      }
    }
  }

  return { valid: issues.length === 0, scenarioId: def.id, issues };
}

export class CampaignPatrolDirector {
  readonly scenario: EncounterScenarioDef;
  readonly difficulty: CampaignDifficultyId;
  readonly tuning: EncounterDifficultyTuning;

  private _seed: number;
  private readonly _bus: CampaignEventBus | null;
  private readonly _rng: SeededRNG;
  private readonly _entranceDefs: Map<string, EncounterEntranceDef>;
  private readonly _streetDefs: Map<string, EncounterStreetDef>;
  private readonly _groupDefs: Map<string, EncounterGroupDef>;

  private _simTick = 0;
  private _simMs = 0;
  private _eventSeq = 0;
  private _events: EncounterDirectorEvent[] = [];
  private _entrances = new Map<string, MutableEntranceState>();
  private _streets = new Map<string, MutableStreetState>();
  private _groups = new Map<string, MutableGroupState>();
  private _completedTrials = new Set<string>();
  private _witnessedEvidence = new Set<string>();
  private _emittedPublicEvents = new Set<string>();

  constructor(scenario: EncounterScenarioDef, options: EncounterDirectorOptions = {}) {
    const validation = validateEncounterScenario(scenario);
    if (!validation.valid) {
      const summary = validation.issues.map((i) => `${i.code}: ${i.message}`).join('; ');
      throw new Error(`Invalid encounter scenario "${scenario.id}": ${summary}`);
    }

    this.scenario = scenario;
    this.difficulty = options.difficulty ?? 'standard';
    this.tuning = resolveTuning(this.difficulty, scenario.difficultyTuning);
    this._seed = normalizeSeed(options.seed ?? scenario.defaultSeed);
    this._bus = options.bus ?? null;
    this._rng = new SeededRNG(this._seed);

    this._entranceDefs = new Map(scenario.entrances.map((e) => [e.id, e]));
    this._streetDefs = new Map(scenario.streets.map((s) => [s.id, s]));
    this._groupDefs = new Map(scenario.groups.map((g) => [g.id, g]));

    this._initializeState();
  }

  get seed(): number {
    return this._seed;
  }

  get simTick(): number {
    return this._simTick;
  }

  get simMs(): number {
    return this._simMs;
  }

  getEvents(): readonly EncounterDirectorEvent[] {
    return [...this._events];
  }

  getEntranceState(entranceId: string): EntranceRuntimeState | undefined {
    const st = this._entrances.get(entranceId);
    return st ? { ...st } : undefined;
  }

  getStreetState(streetId: string): StreetRuntimeState | undefined {
    const st = this._streets.get(streetId);
    return st ? { ...st } : undefined;
  }

  getGroupState(groupId: string): EncounterGroupRuntimeState | undefined {
    const g = this._groups.get(groupId);
    return g ? this._toReadonlyGroupState(g) : undefined;
  }

  getAccessibleTestimonyAndChoices(): {
    readonly testimonyIds: readonly string[];
    readonly storyChoices: readonly EncounterStoryChoiceRef[];
  } {
    return {
      testimonyIds: [...this.scenario.testimonyIds],
      storyChoices: this.scenario.storyChoices.map((c) => ({
        id: c.id,
        label: c.label,
        options: [c.options[0], c.options[1]] as const,
      })),
    };
  }

  private _initializeState(): void {
    this._entrances.clear();
    for (const def of this.scenario.entrances) {
      this._entrances.set(def.id, {
        id: def.id,
        coord: def.coord,
        streetId: def.streetId,
        state: def.initialState ?? (def.hasShutterOrSign ? 'shutter_closed' : 'open'),
        signText: def.defaultSignText ?? null,
        scoutedByPlayer: false,
        scoutedAtTick: null,
        clearedByPlayer: false,
        clearedAtTick: null,
        clearedByUnitId: null,
      });
    }

    this._streets.clear();
    for (const def of this.scenario.streets) {
      this._streets.set(def.id, {
        id: def.id,
        status: def.initialStatus ?? 'clear',
        scoutedByPlayer: false,
        currentlyObservedByPlayer: false,
        securedByPlayer: def.initialStatus === 'secured_by_player',
        playerHadSurveyChance: false,
        surveyedAtTick: null,
        surveyOpportunityOpenedAtMs: null,
        activeCombat: false,
      });
    }

    this._groups.clear();
    for (const def of this.scenario.groups) {
      const origin = this._entranceDefs.get(def.originEntranceId)!;
      const enabled = isGroupEnabledForDifficulty(def, this.difficulty);
      const startWp = def.routeWaypoints[0];
      const nextWp = def.routeWaypoints[1] ?? startWp;
      const defaultHeading =
        def.initialHeadingRad ?? (nextWp !== startWp ? Math.atan2(nextWp.z - startWp.z, nextWp.x - startWp.x) : 0);

      let status: EncounterGroupStatus = 'dormant';
      let behavior: EncounterActorBehavior = 'idle_hidden';
      let x = origin.x;
      let z = origin.z;
      let currentCoord = origin.coord;
      let nextDepartureMs: number | null = null;
      let heldForTrialId: string | null = null;

      if (!enabled) {
        status = 'disabled';
        behavior = 'idle_hidden';
      } else if (def.isFirstCompetingForce && this.tuning.holdFirstForceUntilTrial && def.gentleHoldUntilTrialId) {
        status = 'holding_at_home';
        behavior = 'holding_at_home';
        heldForTrialId = def.gentleHoldUntilTrialId;
      } else if (def.archetype === 'conditional_reinforcement' || def.surpriseTrigger) {
        status = 'dormant';
        behavior = 'idle_hidden';
      } else if (def.archetype === 'bounded_alternate_route') {
        status = 'dormant';
        behavior = 'idle_hidden';
      } else if (def.archetype === 'stationed_group' || def.archetype === 'retreat') {
        status = 'active';
        behavior = 'stationed';
        x = startWp.x;
        z = startWp.z;
        currentCoord = startWp.coord;
      } else if (def.archetype === 'patrol') {
        const delayMs = Math.round((def.initialDelayMs ?? 0) * this.tuning.departureGapScale);
        if (delayMs > 0) {
          status = 'dormant';
          behavior = 'idle_hidden';
          nextDepartureMs = delayMs;
        } else {
          status = 'active';
          behavior = 'patrolling';
          x = startWp.x;
          z = startWp.z;
          currentCoord = startWp.coord;
        }
      } else if (def.archetype === 'neutral_traffic') {
        const delayMs = Math.round(def.initialDelayMs ?? 0);
        if (delayMs > 0) {
          status = 'dormant';
          behavior = 'idle_hidden';
          nextDepartureMs = delayMs;
        } else {
          status = 'active';
          behavior = 'traffic_moving';
          x = startWp.x;
          z = startWp.z;
          currentCoord = startWp.coord;
        }
      }

      const initialCount = Math.max(1, def.unitTypes.length);
      this._groups.set(def.id, {
        id: def.id,
        archetype: def.archetype,
        affiliation: def.affiliation,
        status,
        behavior,
        originEntranceId: def.originEntranceId,
        activeStreetId: def.streetId,
        destinationCoord: def.destinationCoord,
        activeRoute: def.routeWaypoints,
        x: roundCoord(x),
        z: roundCoord(z),
        headingRad: roundCoord(defaultHeading),
        currentCoord,
        waypointIndex: status === 'active' && def.routeWaypoints.length > 1 ? 1 : 0,
        waypointDirection: 1,
        dwellRemainingMs: 0,
        telegraphRemainingMs: 0,
        telegraphShown: false,
        reversedOutcome: null,
        aliveCount: initialCount,
        initialCount,
        morale: def.initialMorale ?? 100,
        hasDirectSight: false,
        spottedUnitId: null,
        lastSeenPos: null,
        pursuitAnchor: null,
        pursuitDistanceTraveled: 0,
        searchElapsedMs: 0,
        departuresCompleted: 0,
        nextDepartureMs,
        waitingInQueue: false,
        usedAlternateRoute: false,
        heldForTrialId,
        deferredUnsurveyedLogged: false,
        lastOcclusionKey: null,
      });

      if (heldForTrialId) {
        this._emit('encounter.held_at_home_gentle', { groupId: def.id, trialId: heldForTrialId });
      } else if (def.archetype === 'neutral_traffic' && status === 'active') {
        this._emit('traffic.departed', { groupId: def.id, departureNumber: 1, entranceId: def.originEntranceId });
      }
    }
  }

  private _emit<K extends EncounterDirectorEventKind>(
    kind: K,
    payload: EncounterDirectorEventPayloadMap[K]
  ): EncounterDirectorEventEnvelope<K> {
    this._eventSeq += 1;
    const envelope: EncounterDirectorEventEnvelope<K> = {
      seq: this._eventSeq,
      simTick: this._simTick,
      simMs: this._simMs,
      kind,
      payload,
    };
    this._events.push(envelope as EncounterDirectorEvent);
    return envelope;
  }

  private _toReadonlyGroupState(g: MutableGroupState): EncounterGroupRuntimeState {
    return {
      id: g.id,
      archetype: g.archetype,
      affiliation: g.affiliation,
      status: g.status,
      behavior: g.behavior,
      originEntranceId: g.originEntranceId,
      activeStreetId: g.activeStreetId,
      destinationCoord: g.destinationCoord,
      x: roundCoord(g.x),
      z: roundCoord(g.z),
      headingRad: roundCoord(g.headingRad),
      currentCoord: g.currentCoord,
      waypointIndex: g.waypointIndex,
      waypointDirection: g.waypointDirection,
      dwellRemainingMs: g.dwellRemainingMs,
      telegraphRemainingMs: g.telegraphRemainingMs,
      telegraphShown: g.telegraphShown,
      reversedOutcome: g.reversedOutcome,
      aliveCount: g.aliveCount,
      initialCount: g.initialCount,
      morale: g.morale,
      hasDirectSight: g.hasDirectSight,
      spottedUnitId: g.spottedUnitId,
      lastSeenPos: g.lastSeenPos ? { x: roundCoord(g.lastSeenPos.x), z: roundCoord(g.lastSeenPos.z) } : null,
      pursuitAnchor: g.pursuitAnchor ? { x: roundCoord(g.pursuitAnchor.x), z: roundCoord(g.pursuitAnchor.z) } : null,
      pursuitDistanceTraveled: roundCoord(g.pursuitDistanceTraveled),
      searchElapsedMs: g.searchElapsedMs,
      departuresCompleted: g.departuresCompleted,
      nextDepartureMs: g.nextDepartureMs,
      waitingInQueue: g.waitingInQueue,
      usedAlternateRoute: g.usedAlternateRoute,
      alternateRouteDeferred: g.deferredUnsurveyedLogged,
      heldForTrialId: g.heldForTrialId,
    };
  }

  // ---------------------------------------------------------------------------
  // External deterministic signals & player actions
  // ---------------------------------------------------------------------------

  completeTrial(trialId: string): boolean {
    if (this._completedTrials.has(trialId)) return false;
    this._completedTrials.add(trialId);
    this._emit('trial.completed', { trialId });
    return true;
  }

  recordWitnessedEvidence(evidenceId: string, coord: SurveyGridCoord, witnessUnitId: number | null = null): boolean {
    if (this._witnessedEvidence.has(evidenceId)) return false;
    this._witnessedEvidence.add(evidenceId);
    this._emit('evidence.witnessed', { evidenceId, coord, witnessUnitId });
    if (this._bus) {
      this._bus.publish(
        'discovery.witnessed',
        {
          discoveryId: evidenceId,
          coord,
          ...(witnessUnitId !== null ? { witnessUnitId } : {}),
          witnessLabel: witnessUnitId !== null ? `unit:${witnessUnitId}` : 'friendly_witness',
          summary: `Witnessed encounter evidence: ${evidenceId}`,
        },
        { simTick: this._simTick, simSec: this._simMs / 1000 }
      );
    }
    return true;
  }

  emitPublicEvent(publicEventId: string, headline = publicEventId, soundDescription = 'Public signal'): boolean {
    if (this._emittedPublicEvents.has(publicEventId)) return false;
    this._emittedPublicEvents.add(publicEventId);
    this._emit('public_event.emitted', { publicEventId, headline, soundDescription });
    return true;
  }

  clearEntrance(entranceId: string, unitId: number | null = null): boolean {
    const ent = this._entrances.get(entranceId);
    if (!ent || ent.clearedByPlayer) return false;
    ent.scoutedByPlayer = true;
    if (ent.scoutedAtTick === null) ent.scoutedAtTick = this._simTick;
    ent.clearedByPlayer = true;
    ent.clearedAtTick = this._simTick;
    ent.clearedByUnitId = unitId;
    ent.state = 'cleared_by_player';
    this._emit('entrance.cleared', { entranceId, coord: ent.coord, unitId: unitId ?? -1 });
    return true;
  }

  setEntranceState(entranceId: string, state: EntrancePhysicalState): boolean {
    const ent = this._entrances.get(entranceId);
    if (!ent || ent.state === state) return false;
    ent.state = state;
    if (state === 'cleared_by_player') {
      ent.clearedByPlayer = true;
      ent.clearedAtTick = this._simTick;
    }
    return true;
  }

  secureStreet(streetId: string, reason = 'secured_by_player'): boolean {
    const st = this._streets.get(streetId);
    if (!st || st.securedByPlayer) return false;
    st.scoutedByPlayer = true;
    st.securedByPlayer = true;
    st.status = 'secured_by_player';
    this._emit('street.secured', { streetId, reason });
    return true;
  }

  setStreetStatus(streetId: string, status: StreetOperationalStatus): boolean {
    const st = this._streets.get(streetId);
    const def = this._streetDefs.get(streetId);
    if (!st || !def || st.status === status) return false;
    st.status = status;
    if (status === 'secured_by_player') st.securedByPlayer = true;
    if (this._bus && (status === 'blocked' || status === 'clear')) {
      this._bus.publish(
        'scripted.route_changed',
        {
          routeId: streetId,
          coords: def.coords,
          state: status === 'blocked' ? 'closed' : 'opened',
          reason: `street_${status}`,
        },
        { simTick: this._simTick, simSec: this._simMs / 1000 }
      );
    }
    return true;
  }

  markStreetSurveyed(streetId: string): boolean {
    const st = this._streets.get(streetId);
    if (!st || st.playerHadSurveyChance) return false;
    st.scoutedByPlayer = true;
    st.playerHadSurveyChance = true;
    st.surveyedAtTick = this._simTick;
    this._emit('street.surveyed', { streetId, method: 'explicit' });
    return true;
  }

  openSurveyOpportunity(streetId: string): boolean {
    const st = this._streets.get(streetId);
    if (!st || st.surveyOpportunityOpenedAtMs !== null) return false;
    st.surveyOpportunityOpenedAtMs = this._simMs;
    return true;
  }

  applyGroupDamage(groupId: string, casualties: number, moraleDelta = 0): boolean {
    const g = this._groups.get(groupId);
    if (!g || g.status !== 'active') return false;
    const loss = Math.max(0, Math.trunc(casualties));
    g.aliveCount = Math.max(0, g.aliveCount - loss);
    g.morale = Math.max(0, Math.min(100, g.morale + moraleDelta));
    if (g.aliveCount === 0) {
      g.status = 'withdrawn';
      g.behavior = 'withdrawn';
      g.hasDirectSight = false;
      g.spottedUnitId = null;
      g.lastSeenPos = null;
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Pure read-only local perception query (zero omniscience)
  // ---------------------------------------------------------------------------

  canGroupSeePoint(
    groupId: string,
    target: EncounterWorldPoint,
    extraOccluders: readonly EncounterSightBlocker[] = []
  ): boolean {
    const g = this._groups.get(groupId);
    const def = this._groupDefs.get(groupId);
    if (!g || !def || g.status !== 'active' || !def.perception) return false;
    const occluders = [...this._collectActiveOccluders(), ...extraOccluders];
    return this._isPointInLocalCone(g, def.perception, target.x, target.z, occluders).visible;
  }

  private _collectActiveOccluders(): EncounterSightBlocker[] {
    const out: EncounterSightBlocker[] = [];
    for (const blocker of this.scenario.staticSightBlockers ?? []) {
      if (blocker.active !== false) out.push(blocker);
    }
    for (const def of this.scenario.groups) {
      if (def.archetype !== 'neutral_traffic' || !def.occludesSightRadius || def.occludesSightRadius <= 0) continue;
      const g = this._groups.get(def.id);
      if (!g || g.status !== 'active') continue;
      out.push({ id: `traffic:${g.id}`, x: g.x, z: g.z, radius: def.occludesSightRadius, active: true });
    }
    return out;
  }

  private _isPointInLocalCone(
    g: MutableGroupState,
    perception: NonNullable<EncounterGroupDef['perception']>,
    tx: number,
    tz: number,
    occluders: readonly EncounterSightBlocker[]
  ): { visible: boolean; occludedBy: string | null } {
    const dx = tx - g.x;
    const dz = tz - g.z;
    const d = Math.hypot(dx, dz);
    if (d > perception.visionRange) return { visible: false, occludedBy: null };
    if (d > 1e-4) {
      const targetAngle = Math.atan2(dz, dx);
      if (Math.abs(angleDiff(g.headingRad, targetAngle)) > perception.visionHalfAngleRad) {
        return { visible: false, occludedBy: null };
      }
    }
    for (const occ of occluders) {
      if (occ.active === false) continue;
      if (segmentIntersectsCircle(g.x, g.z, tx, tz, occ.x, occ.z, occ.radius)) {
        return { visible: false, occludedBy: occ.id };
      }
    }
    return { visible: true, occludedBy: null };
  }

  // ---------------------------------------------------------------------------
  // Fixed-step 20 Hz simulation
  // ---------------------------------------------------------------------------

  stepTicks(ticks: number, input: EncounterStepInput, dtSec = CAMPAIGN_SIM_DT): void {
    const count = Math.max(0, Math.trunc(ticks));
    for (let i = 0; i < count; i++) {
      this.step(dtSec, input);
    }
  }

  step(dtSec: number, input: EncounterStepInput): void {
    const stepMs = dtToStepMs(dtSec);
    this._simTick += 1;
    this._simMs += stepMs;

    const alivePlayers = input.playerUnits.filter((u) => u.hp > 0);
    const combatZones = input.combatZones ?? [];

    // Phase 1: Update scouting, entrance clearing, street combat, evidence witnessing, scheduled public events
    this._updateWorldObservations(alivePlayers, combatZones);

    // Phase 2: Release gentle-held forces, trigger/telegraph/reverse surprises, gate alternate routes
    this._updateSchedulingAndTriggers(stepMs);

    // Phase 3: Advance active traffic, retreats, local perception, bounded pursuit, and patrols
    const occluders = this._collectActiveOccluders();
    this._stepActiveGroups(stepMs, alivePlayers, combatZones, occluders);
  }

  private _updateWorldObservations(
    alivePlayers: readonly EncounterPlayerUnit[],
    combatZones: readonly EncounterCombatZone[]
  ): void {
    // 1. Entrance scouting & player clearing (when no active hostile contests threshold)
    for (const def of this.scenario.entrances) {
      const ent = this._entrances.get(def.id)!;
      const clearRadius = def.clearRadius ?? Math.min(5, def.witnessRadius * 0.5);
      for (const pu of alivePlayers) {
        const d = dist2D(pu.x, pu.z, def.x, def.z);
        if (!ent.scoutedByPlayer && d <= Math.max(pu.sightRange, def.witnessRadius)) {
          ent.scoutedByPlayer = true;
          ent.scoutedAtTick = this._simTick;
          this._emit('entrance.scouted', { entranceId: def.id, coord: def.coord, unitId: pu.id });
        }
        if (!ent.clearedByPlayer && d <= clearRadius && !this._hasActiveHostileNear(def.x, def.z, clearRadius + 2)) {
          this.clearEntrance(def.id, pu.id);
        }
      }
    }

    // 2. Street scouting, live observation, survey chance, and active combat flags
    for (const def of this.scenario.streets) {
      const st = this._streets.get(def.id)!;
      let observedNow = false;
      let observerId = -1;
      for (const pu of alivePlayers) {
        for (const wp of def.waypoints) {
          if (dist2D(pu.x, pu.z, wp.x, wp.z) <= pu.sightRange) {
            observedNow = true;
            observerId = pu.id;
            break;
          }
        }
        if (observedNow) break;
      }
      st.currentlyObservedByPlayer = observedNow;
      if (observedNow && !st.scoutedByPlayer) {
        st.scoutedByPlayer = true;
        this._emit('street.scouted', { streetId: def.id, unitId: observerId });
      }
      if (def.isAlternateRoute && !st.playerHadSurveyChance) {
        if (observedNow) {
          st.playerHadSurveyChance = true;
          st.surveyedAtTick = this._simTick;
          this._emit('street.surveyed', { streetId: def.id, method: 'sight' });
        } else if (
          st.surveyOpportunityOpenedAtMs !== null &&
          def.surveyChanceMs !== undefined &&
          this._simMs - st.surveyOpportunityOpenedAtMs >= def.surveyChanceMs
        ) {
          st.playerHadSurveyChance = true;
          st.surveyedAtTick = this._simTick;
          this._emit('street.surveyed', { streetId: def.id, method: 'opportunity_window' });
        }
      }

      st.activeCombat = combatZones.some(
        (cz) => cz.streetId === def.id || def.waypoints.some((wp) => dist2D(wp.x, wp.z, cz.x, cz.z) <= cz.radius)
      );
    }

    // 3. Witnessed-evidence triggers & scheduled authored public events
    for (const def of this.scenario.groups) {
      const trig = def.surpriseTrigger;
      if (!trig) continue;
      if (trig.kind === 'witnessed_evidence' && !this._witnessedEvidence.has(trig.evidenceId)) {
        for (const pu of alivePlayers) {
          const d = dist2D(pu.x, pu.z, trig.x, trig.z);
          if (d <= trig.witnessRadius && d <= Math.max(pu.sightRange, trig.witnessRadius)) {
            this.recordWitnessedEvidence(trig.evidenceId, trig.coord, pu.id);
            break;
          }
        }
      } else if (
        trig.kind === 'authored_public_event' &&
        trig.scheduledAtMs !== undefined &&
        !this._emittedPublicEvents.has(trig.publicEventId)
      ) {
        const scheduledMs = Math.round(trig.scheduledAtMs * this.tuning.reinforcementDelayScale);
        if (this._simMs >= scheduledMs) {
          this.emitPublicEvent(trig.publicEventId, trig.headline, trig.soundDescription);
        }
      }
    }
  }

  private _hasActiveHostileNear(x: number, z: number, radius: number): boolean {
    for (const g of this._groups.values()) {
      if (g.affiliation !== 'hostile' || g.status !== 'active' || g.aliveCount <= 0) continue;
      if (dist2D(g.x, g.z, x, z) <= radius) return true;
    }
    return false;
  }

  private _updateSchedulingAndTriggers(stepMs: number): void {
    for (const def of this.scenario.groups) {
      const g = this._groups.get(def.id)!;
      if (
        g.status === 'disabled' ||
        g.status === 'surrendered' ||
        g.status === 'quiet_stretch' ||
        g.status === 'withdrawn'
      ) {
        continue;
      }

      // Gentle mode: release first competing force once trial completes
      if (g.status === 'holding_at_home') {
        if (g.heldForTrialId && this._completedTrials.has(g.heldForTrialId)) {
          const trialId = g.heldForTrialId;
          g.heldForTrialId = null;
          this._emit('encounter.released_after_trial', { groupId: def.id, trialId });
          if (def.surpriseTrigger) {
            g.status = 'dormant';
            g.behavior = 'idle_hidden';
          } else {
            this._activateGroupAtOrigin(g, def, false);
          }
        }
        continue;
      }

      // Scheduled departure for non-surprise patrols & neutral traffic
      if (
        g.status === 'dormant' &&
        !def.surpriseTrigger &&
        def.archetype !== 'bounded_alternate_route' &&
        g.nextDepartureMs !== null &&
        this._simMs >= g.nextDepartureMs
      ) {
        g.nextDepartureMs = null;
        this._activateGroupAtOrigin(g, def, false);
        continue;
      }

      // Surprise trigger evaluation
      if (g.status === 'dormant' && def.surpriseTrigger) {
        const fired =
          def.surpriseTrigger.kind === 'witnessed_evidence'
            ? this._witnessedEvidence.has(def.surpriseTrigger.evidenceId)
            : this._emittedPublicEvents.has(def.surpriseTrigger.publicEventId);
        if (fired) {
          this._handleSurpriseTriggered(g, def);
        }
        continue;
      }

      // Advance telegraph countdown before doors open
      if (g.status === 'telegraphing') {
        const reversalReason = this._checkReversalReason(g, def);
        if (reversalReason !== null) {
          this._applyReversibleOutcome(g, def, reversalReason);
          continue;
        }
        g.telegraphRemainingMs = Math.max(0, g.telegraphRemainingMs - stepMs);
        if (g.telegraphRemainingMs <= 0) {
          const ent = this._entrances.get(g.originEntranceId);
          if (ent && ent.state !== 'cleared_by_player' && ent.state !== 'blocked') {
            ent.state = 'shutter_open';
          }
          this._activateGroupAtOrigin(g, def, true);
        }
        continue;
      }

      // Bounded alternate route evaluation
      if (g.status === 'dormant' && def.archetype === 'bounded_alternate_route') {
        this._evaluateBoundedAlternateRoute(g, def);
      }
    }
  }

  private _checkReversalReason(g: MutableGroupState, def: EncounterGroupDef): string | null {
    const ent = this._entrances.get(g.originEntranceId);
    const entDef = this._entranceDefs.get(g.originEntranceId);
    const street = this._streets.get(g.activeStreetId);

    if (ent?.clearedByPlayer) return `entrance_cleared:${ent.id}`;
    if (def.clearedByEntranceIds) {
      for (const linkedId of def.clearedByEntranceIds) {
        if (this._entrances.get(linkedId)?.clearedByPlayer) {
          return `linked_entrance_cleared:${linkedId}`;
        }
      }
    }
    if (ent?.state === 'blocked') return `entrance_blocked:${ent.id}`;
    if (street?.securedByPlayer || street?.status === 'secured_by_player') {
      return `street_secured:${street.id}`;
    }
    // Rule 4: an unshuttered non-entrance surprise cannot materialize on a currently scouted road
    if (entDef && !entDef.hasShutterOrSign && entDef.kind !== 'map_entrance' && street?.currentlyObservedByPlayer) {
      return `scouted_open_road:${street.id}`;
    }
    return null;
  }

  private _handleSurpriseTriggered(g: MutableGroupState, def: EncounterGroupDef): void {
    const reversalReason = this._checkReversalReason(g, def);
    if (reversalReason !== null) {
      this._applyReversibleOutcome(g, def, reversalReason);
      return;
    }

    const telegraph = def.telegraph;
    if (!telegraph) {
      this._activateGroupAtOrigin(g, def, true);
      return;
    }

    const ent = this._entrances.get(telegraph.entranceId);
    if (ent) {
      if (telegraph.kind === 'shop_sign_flip') {
        ent.state = 'shop_sign_flipped';
        if (telegraph.signTextAfter) ent.signText = telegraph.signTextAfter;
      } else {
        ent.state = 'shutter_latch_moving';
      }
    }

    const leadTimeMs = Math.max(
      CAMPAIGN_SIM_STEP_MS,
      Math.round(telegraph.leadTimeMs * this.tuning.telegraphLeadScale)
    );
    g.status = 'telegraphing';
    g.behavior = 'telegraphing';
    g.telegraphShown = true;
    g.telegraphRemainingMs = leadTimeMs;

    this._emit('encounter.telegraph_shown', {
      groupId: def.id,
      entranceId: telegraph.entranceId,
      telegraphKind: telegraph.kind,
      leadTimeMs,
      visualCue: telegraph.visualCue,
      soundDescription: telegraph.soundDescription,
      signTextAfter: telegraph.signTextAfter ?? null,
    });
  }

  private _applyReversibleOutcome(g: MutableGroupState, def: EncounterGroupDef, reason: string): void {
    const branch = def.clearedEntranceBranch;
    const outcome: ReversibleOutcomeKind = branch?.outcome ?? 'quiet_stretch';
    const summary = branch?.summary ?? 'Prepared encounter stands down on a cleared road.';

    if (outcome === 'reroute_alternate_road' && branch?.alternateStreetId) {
      const altStreet = this._streets.get(branch.alternateStreetId);
      const altStreetDef = this._streetDefs.get(branch.alternateStreetId);
      const altEntId = branch.alternateEntranceId ?? g.originEntranceId;
      const altEnt = this._entrances.get(altEntId);
      const altUsable =
        altStreet &&
        altStreetDef &&
        !altStreet.securedByPlayer &&
        altStreet.status !== 'blocked' &&
        altEnt &&
        !altEnt.clearedByPlayer &&
        altEnt.state !== 'blocked';

      if (altUsable) {
        g.reversedOutcome = 'reroute_alternate_road';
        g.usedAlternateRoute = true;
        g.originEntranceId = altEntId;
        g.activeStreetId = branch.alternateStreetId;
        g.activeRoute =
          branch.alternateWaypoints && branch.alternateWaypoints.length > 0
            ? branch.alternateWaypoints
            : altStreetDef.waypoints;
        g.destinationCoord = g.activeRoute[g.activeRoute.length - 1].coord;
        this._emit('encounter.reversed', {
          groupId: def.id,
          entranceId: def.originEntranceId,
          streetId: def.streetId,
          outcome: 'reroute_alternate_road',
          reason,
          alternateStreetId: branch.alternateStreetId,
          summary,
        });
        this._activateGroupAtOrigin(g, def, true);
        return;
      }

      // Alternate route is also cleared or blocked -> clean downgrade to quiet stretch
      g.reversedOutcome = 'quiet_stretch';
      g.status = 'quiet_stretch';
      g.behavior = 'idle_hidden';
      g.telegraphRemainingMs = 0;
      this._emit('encounter.reversed', {
        groupId: def.id,
        entranceId: def.originEntranceId,
        streetId: def.streetId,
        outcome: 'quiet_stretch',
        reason: `${reason};alternate_unavailable`,
        alternateStreetId: null,
        summary: 'Primary and alternate approaches both secured; street remains quiet.',
      });
      return;
    }

    g.reversedOutcome = outcome;
    g.telegraphRemainingMs = 0;
    if (outcome === 'surrender') {
      g.status = 'surrendered';
      g.behavior = 'surrendered';
      g.hasDirectSight = false;
      g.spottedUnitId = null;
      g.lastSeenPos = null;
    } else {
      g.status = 'quiet_stretch';
      g.behavior = 'idle_hidden';
    }

    this._emit('encounter.reversed', {
      groupId: def.id,
      entranceId: def.originEntranceId,
      streetId: def.streetId,
      outcome,
      reason,
      alternateStreetId: null,
      summary,
    });
  }

  private _evaluateBoundedAlternateRoute(g: MutableGroupState, def: EncounterGroupDef): void {
    const primaryStreet = def.primaryStreetId ? this._streets.get(def.primaryStreetId) : undefined;
    const altStreet = def.alternateStreetId ? this._streets.get(def.alternateStreetId) : undefined;
    if (!primaryStreet || !altStreet || !def.primaryStreetId || !def.alternateStreetId) return;

    const primaryBlocked = primaryStreet.status === 'blocked' || primaryStreet.securedByPlayer;
    const mode = def.alternateActivationMode ?? 'hard_after_survey';
    const eligible =
      mode === 'hard_after_survey'
        ? this.tuning.allowHardAlternateRoutes
        : primaryBlocked || this.tuning.allowHardAlternateRoutes;
    if (!eligible) return;

    if (def.requiresSurveyChance !== false && !altStreet.playerHadSurveyChance) {
      if (!g.deferredUnsurveyedLogged) {
        g.deferredUnsurveyedLogged = true;
        this._emit('encounter.alternate_route_deferred_unsurveyed', {
          groupId: def.id,
          alternateStreetId: def.alternateStreetId,
        });
      }
      return;
    }

    const reversalReason = this._checkReversalReason(g, def);
    if (reversalReason !== null) {
      this._applyReversibleOutcome(g, def, reversalReason);
      return;
    }

    g.usedAlternateRoute = true;
    g.activeStreetId = def.alternateStreetId;
    this._emit('encounter.alternate_route_activated', {
      groupId: def.id,
      primaryStreetId: def.primaryStreetId,
      alternateStreetId: def.alternateStreetId,
      triggerReason: primaryBlocked ? 'primary_blocked' : 'hard_after_survey',
    });
    if (def.telegraph) {
      this._handleSurpriseTriggered(g, def);
    } else {
      this._activateGroupAtOrigin(g, def, true);
    }
  }

  private _activateGroupAtOrigin(g: MutableGroupState, def: EncounterGroupDef, emitEmerged: boolean): void {
    const origin = this._entranceDefs.get(g.originEntranceId)!;
    const firstWp = g.activeRoute[0];
    const nextWp = g.activeRoute[1] ?? firstWp;
    g.status = 'active';
    g.x = roundCoord(origin.x);
    g.z = roundCoord(origin.z);
    g.currentCoord = origin.coord;
    g.waypointIndex = g.activeRoute.length > 1 && dist2D(g.x, g.z, firstWp.x, firstWp.z) <= ARRIVAL_EPSILON ? 1 : 0;
    g.waypointDirection = 1;
    const aimTarget = g.activeRoute[g.waypointIndex] ?? nextWp;
    if (dist2D(g.x, g.z, aimTarget.x, aimTarget.z) > 1e-4) {
      g.headingRad = roundCoord(Math.atan2(aimTarget.z - g.z, aimTarget.x - g.x));
    }
    if (def.archetype === 'neutral_traffic') {
      g.behavior = 'traffic_moving';
      this._emit('traffic.departed', {
        groupId: def.id,
        departureNumber: g.departuresCompleted + 1,
        entranceId: g.originEntranceId,
      });
    } else {
      g.behavior = g.activeRoute.length > 1 ? 'patrolling' : 'stationed';
      if (emitEmerged) {
        this._emit('encounter.emerged', {
          groupId: def.id,
          archetype: def.archetype,
          entranceId: g.originEntranceId,
          x: g.x,
          z: g.z,
          streetId: g.activeStreetId,
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Active group stepping
  // ---------------------------------------------------------------------------

  private _stepActiveGroups(
    stepMs: number,
    alivePlayers: readonly EncounterPlayerUnit[],
    combatZones: readonly EncounterCombatZone[],
    occluders: readonly EncounterSightBlocker[]
  ): void {
    for (const def of this.scenario.groups) {
      const g = this._groups.get(def.id)!;
      if (g.status !== 'active') continue;
      if (def.affiliation === 'neutral') {
        this._stepNeutralTraffic(g, def, stepMs, combatZones);
      } else {
        this._stepHostileGroup(g, def, stepMs, alivePlayers, occluders);
      }
    }
  }

  private _stepNeutralTraffic(
    g: MutableGroupState,
    def: EncounterGroupDef,
    stepMs: number,
    combatZones: readonly EncounterCombatZone[]
  ): void {
    const avoidRadius = def.combatAvoidanceRadius ?? DEFAULT_COMBAT_AVOIDANCE_RADIUS;
    const street = this._streets.get(g.activeStreetId);
    const targetWp = g.activeRoute[g.waypointIndex];
    const combatAhead =
      Boolean(street?.activeCombat) ||
      combatZones.some(
        (cz) =>
          dist2D(g.x, g.z, cz.x, cz.z) <= cz.radius + avoidRadius ||
          (targetWp !== undefined && dist2D(targetWp.x, targetWp.z, cz.x, cz.z) <= cz.radius + avoidRadius * 0.5)
      );

    if (combatAhead) {
      // Try detour route if provided and clear of active combat
      const detour = def.combatDetourWaypoints;
      const detourClear =
        detour &&
        detour.length > 0 &&
        g.behavior !== 'traffic_rerouting' &&
        !detour.some((wp) => combatZones.some((cz) => dist2D(wp.x, wp.z, cz.x, cz.z) <= cz.radius));

      if (detourClear) {
        g.activeRoute = detour;
        g.waypointIndex = 0;
        g.behavior = 'traffic_rerouting';
        g.waitingInQueue = false;
        this._emit('traffic.rerouted', {
          groupId: def.id,
          fromStreetId: g.activeStreetId,
          detourWaypointId: detour[0].id,
        });
      } else if (g.behavior !== 'traffic_rerouting') {
        if (g.behavior !== 'traffic_paused_for_combat') {
          g.behavior = 'traffic_paused_for_combat';
          g.waitingInQueue = true;
          this._emit('traffic.paused_for_combat', { groupId: def.id, streetId: g.activeStreetId });
        }
        return;
      }
    } else if (g.behavior === 'traffic_paused_for_combat') {
      g.behavior = 'traffic_moving';
      g.waitingInQueue = false;
      this._emit('traffic.resumed', { groupId: def.id, streetId: g.activeStreetId });
    }

    if (g.behavior === 'traffic_dwelling') {
      g.dwellRemainingMs = Math.max(0, g.dwellRemainingMs - stepMs);
      if (g.dwellRemainingMs <= 0) {
        g.behavior = 'traffic_moving';
        this._advanceWaypoint(g, def, true);
      }
      return;
    }

    const wp = g.activeRoute[g.waypointIndex];
    if (!wp) return;
    const arrived = this._moveTowards(g, wp.x, wp.z, def.speedUnitsPerSec, stepMs);
    if (arrived) {
      g.currentCoord = wp.coord;
      const dwellMs = Math.round((wp.dwellMs ?? 0) * this.tuning.trafficStopDelayScale);
      if (dwellMs > 0) {
        g.behavior = 'traffic_dwelling';
        g.dwellRemainingMs = dwellMs;
      } else {
        this._advanceWaypoint(g, def, true);
      }
    }
  }

  private _stepHostileGroup(
    g: MutableGroupState,
    def: EncounterGroupDef,
    stepMs: number,
    alivePlayers: readonly EncounterPlayerUnit[],
    occluders: readonly EncounterSightBlocker[]
  ): void {
    // 1. Check bounded retreat triggers
    if (g.behavior !== 'retreating' && g.behavior !== 'rallied' && def.retreatPlan) {
      const retreatReason = this._checkRetreatReason(g, def);
      if (retreatReason !== null) {
        g.behavior = 'retreating';
        g.hasDirectSight = false;
        g.spottedUnitId = null;
        g.lastSeenPos = null;
        g.pursuitAnchor = null;
        g.activeRoute = def.retreatPlan.rallyWaypoints;
        g.waypointIndex = 0;
        this._emit('encounter.retreat_started', {
          groupId: def.id,
          reason: retreatReason,
          rallyEntranceId: def.retreatPlan.rallyEntranceId,
          rallyCoord: def.retreatPlan.rallyCoord,
        });
      }
    }

    if (g.behavior === 'retreating' && def.retreatPlan) {
      this._stepRetreatingGroup(g, def, stepMs);
      return;
    }
    if (g.behavior === 'rallied') return;

    const perception = def.perception;
    if (!perception) return;

    // 2. Local vision perception (zero omniscience — skips returning groups to prevent leash oscillation)
    if (g.behavior !== 'returning') {
      this._updateHostileVision(g, def, perception, alivePlayers, occluders);
    }

    // 3. Behavior execution
    if (g.behavior === 'pursuing' || g.behavior === 'searching_last_seen') {
      this._stepBoundedPursuit(g, def, perception, stepMs);
      return;
    }

    if (g.behavior === 'returning') {
      const returnWp = g.activeRoute[g.waypointIndex] ?? g.activeRoute[0];
      const arrived = this._moveTowards(
        g,
        returnWp.x,
        returnWp.z,
        def.speedUnitsPerSec * this.tuning.patrolSpeedScale,
        stepMs
      );
      if (arrived) {
        g.currentCoord = returnWp.coord;
        g.pursuitAnchor = null;
        g.pursuitDistanceTraveled = 0;
        g.searchElapsedMs = 0;
        g.behavior = g.activeRoute.length > 1 ? 'patrolling' : 'stationed';
        if (g.behavior === 'stationed' && def.initialHeadingRad !== undefined) {
          g.headingRad = roundCoord(def.initialHeadingRad);
        }
        this._emit('pursuit.returned_to_goal', { groupId: def.id, coord: g.currentCoord });
      }
      return;
    }

    if (g.behavior === 'dwelling') {
      g.dwellRemainingMs = Math.max(0, g.dwellRemainingMs - stepMs);
      if (g.dwellRemainingMs <= 0) {
        g.behavior = 'patrolling';
        this._advanceWaypoint(g, def, false);
      }
      return;
    }

    if (g.behavior === 'patrolling') {
      const wp = g.activeRoute[g.waypointIndex];
      if (!wp) return;
      const speed = def.speedUnitsPerSec * this.tuning.patrolSpeedScale;
      const arrived = this._moveTowards(g, wp.x, wp.z, speed, stepMs);
      if (arrived) {
        g.currentCoord = wp.coord;
        const baseDwell = Math.round((wp.dwellMs ?? 0) * this.tuning.patrolDwellScale);
        const jitter =
          baseDwell > 0 && def.dwellJitterMs && def.dwellJitterMs > 0
            ? Math.round((this._rng.next() * 2 - 1) * def.dwellJitterMs)
            : 0;
        const dwellMs = Math.max(0, baseDwell + jitter);
        this._emit('patrol.waypoint_reached', {
          groupId: def.id,
          waypointId: wp.id,
          coord: wp.coord,
          dwellMs,
        });
        if (dwellMs > 0) {
          g.behavior = 'dwelling';
          g.dwellRemainingMs = dwellMs;
        } else {
          this._advanceWaypoint(g, def, false);
        }
      }
    }
  }

  private _checkRetreatReason(
    g: MutableGroupState,
    def: EncounterGroupDef
  ): 'low_strength' | 'low_morale' | 'entrance_cut_off' | 'public_event' | null {
    const rp = def.retreatPlan;
    if (!rp) return null;
    if (rp.strengthRatioThreshold !== undefined && g.aliveCount / g.initialCount <= rp.strengthRatioThreshold) {
      return 'low_strength';
    }
    if (rp.moraleThreshold !== undefined && g.morale <= rp.moraleThreshold) {
      return 'low_morale';
    }
    if (rp.retreatWhenEntranceCutOff && this._entrances.get(g.originEntranceId)?.clearedByPlayer) {
      return 'entrance_cut_off';
    }
    if (rp.retreatOnPublicEventId && this._emittedPublicEvents.has(rp.retreatOnPublicEventId)) {
      return 'public_event';
    }
    return null;
  }

  private _stepRetreatingGroup(g: MutableGroupState, def: EncounterGroupDef, stepMs: number): void {
    const rp = def.retreatPlan!;
    const wp = g.activeRoute[g.waypointIndex];
    if (!wp) return;
    const speed = def.speedUnitsPerSec * (rp.speedMultiplier ?? 1.15);
    const arrived = this._moveTowards(g, wp.x, wp.z, speed, stepMs);
    if (!arrived) return;
    g.currentCoord = wp.coord;
    if (g.waypointIndex + 1 < g.activeRoute.length) {
      g.waypointIndex += 1;
      return;
    }
    if (rp.exitMapOnArrival) {
      g.status = 'withdrawn';
      g.behavior = 'withdrawn';
      this._emit('encounter.withdrawn', {
        groupId: def.id,
        rallyEntranceId: rp.rallyEntranceId,
        coord: rp.rallyCoord,
      });
    } else {
      g.status = 'rallied';
      g.behavior = 'rallied';
      this._emit('encounter.rallied', {
        groupId: def.id,
        rallyEntranceId: rp.rallyEntranceId,
        coord: rp.rallyCoord,
      });
    }
  }

  private _updateHostileVision(
    g: MutableGroupState,
    def: EncounterGroupDef,
    perception: NonNullable<EncounterGroupDef['perception']>,
    alivePlayers: readonly EncounterPlayerUnit[],
    occluders: readonly EncounterSightBlocker[]
  ): void {
    let bestTarget: EncounterPlayerUnit | null = null;
    let bestDist = Infinity;

    for (const pu of alivePlayers) {
      if (pu.concealed || pu.occluded) continue;
      const d = dist2D(g.x, g.z, pu.x, pu.z);
      const coneCheck = this._isPointInLocalCone(g, perception, pu.x, pu.z, occluders);
      if (coneCheck.occludedBy) {
        const occKey = `${pu.id}:${coneCheck.occludedBy}`;
        if (g.lastOcclusionKey !== occKey) {
          g.lastOcclusionKey = occKey;
          this._emit('vision.sight_occluded', {
            groupId: def.id,
            playerUnitId: pu.id,
            occluderId: coneCheck.occludedBy,
          });
        }
        continue;
      }
      const closeHeard =
        (perception.closeHearingRadius ?? 0) > 0 && Boolean(pu.moving) && d <= (perception.closeHearingRadius ?? 0);
      if (!coneCheck.visible && !closeHeard) continue;
      if (d < bestDist || (d === bestDist && bestTarget !== null && pu.id < bestTarget.id)) {
        bestDist = d;
        bestTarget = pu;
      }
    }

    if (bestTarget) {
      g.lastOcclusionKey = null;
      if (!g.hasDirectSight) {
        this._emit('vision.target_spotted', {
          groupId: def.id,
          playerUnitId: bestTarget.id,
          x: roundCoord(bestTarget.x),
          z: roundCoord(bestTarget.z),
        });
      }
      g.hasDirectSight = true;
      g.spottedUnitId = bestTarget.id;
      g.lastSeenPos = { x: roundCoord(bestTarget.x), z: roundCoord(bestTarget.z) };
      g.searchElapsedMs = 0;

      if (g.behavior !== 'pursuing' && g.behavior !== 'searching_last_seen') {
        g.pursuitAnchor = { x: g.x, z: g.z };
        g.pursuitDistanceTraveled = 0;
        g.behavior = 'pursuing';
        this._emit('pursuit.started', {
          groupId: def.id,
          targetUnitId: bestTarget.id,
          anchorX: g.x,
          anchorZ: g.z,
        });
      } else {
        g.behavior = 'pursuing';
      }
      return;
    }

    if (g.hasDirectSight) {
      g.hasDirectSight = false;
      const last = g.lastSeenPos ?? { x: g.x, z: g.z };
      this._emit('vision.target_lost', { groupId: def.id, lastSeenX: last.x, lastSeenZ: last.z });
      if (g.behavior === 'pursuing') {
        g.behavior = 'searching_last_seen';
      }
    }
  }

  private _stepBoundedPursuit(
    g: MutableGroupState,
    def: EncounterGroupDef,
    perception: NonNullable<EncounterGroupDef['perception']>,
    stepMs: number
  ): void {
    if (!g.hasDirectSight) {
      g.searchElapsedMs += stepMs;
      if (g.searchElapsedMs >= perception.searchTimeoutMs) {
        this._breakOffPursuit(g, def, 'search_timeout');
        return;
      }
    }

    if (g.pursuitDistanceTraveled >= perception.maxPursuitDistance) {
      this._breakOffPursuit(g, def, 'max_pursuit_distance');
      return;
    }

    if (distToRoute(g.x, g.z, g.activeRoute) > perception.leashRadius) {
      this._breakOffPursuit(g, def, 'leash_radius');
      return;
    }

    if (!g.lastSeenPos) {
      this._breakOffPursuit(g, def, 'search_timeout');
      return;
    }

    const prevX = g.x;
    const prevZ = g.z;
    const speed = def.speedUnitsPerSec * this.tuning.patrolSpeedScale;
    this._moveTowards(g, g.lastSeenPos.x, g.lastSeenPos.z, speed, stepMs);
    g.pursuitDistanceTraveled = roundCoord(g.pursuitDistanceTraveled + dist2D(prevX, prevZ, g.x, g.z));

    if (g.pursuitDistanceTraveled >= perception.maxPursuitDistance) {
      this._breakOffPursuit(g, def, 'max_pursuit_distance');
    } else if (distToRoute(g.x, g.z, g.activeRoute) > perception.leashRadius) {
      this._breakOffPursuit(g, def, 'leash_radius');
    }
  }

  private _breakOffPursuit(
    g: MutableGroupState,
    def: EncounterGroupDef,
    reason: 'max_pursuit_distance' | 'leash_radius' | 'search_timeout'
  ): void {
    this._emit('pursuit.broken_off', {
      groupId: def.id,
      reason,
      distanceTraveled: roundCoord(g.pursuitDistanceTraveled),
      searchElapsedMs: g.searchElapsedMs,
    });
    g.hasDirectSight = false;
    g.spottedUnitId = null;
    g.lastSeenPos = null;
    g.behavior = 'returning';
  }

  private _moveTowards(
    g: MutableGroupState,
    tx: number,
    tz: number,
    speedUnitsPerSec: number,
    stepMs: number
  ): boolean {
    const dx = tx - g.x;
    const dz = tz - g.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= ARRIVAL_EPSILON) {
      g.x = roundCoord(tx);
      g.z = roundCoord(tz);
      return true;
    }
    const maxStep = (speedUnitsPerSec * stepMs) / 1000;
    g.headingRad = roundCoord(Math.atan2(dz, dx));
    if (maxStep >= dist) {
      g.x = roundCoord(tx);
      g.z = roundCoord(tz);
      return true;
    }
    const ratio = maxStep / dist;
    g.x = roundCoord(g.x + dx * ratio);
    g.z = roundCoord(g.z + dz * ratio);
    return false;
  }

  private _advanceWaypoint(g: MutableGroupState, def: EncounterGroupDef, isTraffic: boolean): void {
    const len = g.activeRoute.length;
    if (len <= 1) return;
    const loopMode = def.loopMode ?? (isTraffic ? 'one_way' : 'ping_pong');

    if (loopMode === 'loop') {
      g.waypointIndex = (g.waypointIndex + 1) % len;
      if (isTraffic && g.waypointIndex === 0) {
        g.departuresCompleted += 1;
        this._emit('traffic.completed_trip', {
          groupId: def.id,
          tripNumber: g.departuresCompleted,
          coord: g.currentCoord,
        });
        if (g.behavior === 'traffic_rerouting') {
          g.activeRoute = def.routeWaypoints;
          g.behavior = 'traffic_moving';
        }
      }
      return;
    }

    if (loopMode === 'ping_pong') {
      const next = g.waypointIndex + g.waypointDirection;
      if (next >= len) {
        g.waypointDirection = -1;
        g.waypointIndex = Math.max(0, len - 2);
      } else if (next < 0) {
        g.waypointDirection = 1;
        g.waypointIndex = Math.min(len - 1, 1);
      } else {
        g.waypointIndex = next;
      }
      return;
    }

    // one_way or scheduled_departures
    if (g.waypointIndex + 1 < len) {
      g.waypointIndex += 1;
      return;
    }

    if (isTraffic) {
      g.departuresCompleted += 1;
      this._emit('traffic.completed_trip', {
        groupId: def.id,
        tripNumber: g.departuresCompleted,
        coord: g.currentCoord,
      });
      if (
        loopMode === 'scheduled_departures' &&
        (def.maxDepartures === undefined || g.departuresCompleted < def.maxDepartures)
      ) {
        const intervalMs = Math.round((def.departureIntervalMs ?? 30000) * this.tuning.trafficStopDelayScale);
        g.status = 'dormant';
        g.behavior = 'idle_hidden';
        g.activeRoute = def.routeWaypoints;
        g.waypointIndex = 0;
        g.nextDepartureMs = this._simMs + intervalMs;
      } else {
        g.status = 'withdrawn';
        g.behavior = 'traffic_completed';
      }
    } else {
      g.behavior = 'stationed';
    }
  }

  // ---------------------------------------------------------------------------
  // Deterministic snapshotting, restoration, and canonical hashing
  // ---------------------------------------------------------------------------

  getStateSnapshot(): PatrolDirectorSnapshot {
    const entrances: Record<string, EntranceRuntimeState> = {};
    for (const [id, st] of this._entrances.entries()) entrances[id] = { ...st };
    const streets: Record<string, StreetRuntimeState> = {};
    for (const [id, st] of this._streets.entries()) streets[id] = { ...st };
    const groups: Record<string, EncounterGroupRuntimeState> = {};
    for (const [id, g] of this._groups.entries()) groups[id] = this._toReadonlyGroupState(g);

    return {
      schemaVersion: CAMPAIGN_ENCOUNTER_SCHEMA_VERSION,
      scenarioId: this.scenario.id,
      missionId: this.scenario.missionId,
      difficulty: this.difficulty,
      seed: this.seed,
      rngState: this._rng.state >>> 0,
      simTick: this._simTick,
      simMs: this._simMs,
      entrances,
      streets,
      groups,
      completedTrialIds: [...this._completedTrials].sort(),
      witnessedEvidenceIds: [...this._witnessedEvidence].sort(),
      emittedPublicEventIds: [...this._emittedPublicEvents].sort(),
      testimonyIds: [...this.scenario.testimonyIds],
      storyChoiceIds: this.scenario.storyChoices.map((c) => c.id),
      eventSeq: this._eventSeq,
    };
  }

  restoreStateSnapshot(snapshot: PatrolDirectorSnapshot): void {
    if (snapshot.scenarioId !== this.scenario.id) {
      throw new Error(`Snapshot scenarioId "${snapshot.scenarioId}" does not match "${this.scenario.id}".`);
    }
    this._seed = snapshot.seed;
    this._rng.state = snapshot.rngState >>> 0;
    this._simTick = snapshot.simTick;
    this._simMs = snapshot.simMs;
    this._eventSeq = snapshot.eventSeq;

    for (const [id, st] of Object.entries(snapshot.entrances)) {
      if (this._entrances.has(id)) this._entrances.set(id, { ...st });
    }
    for (const [id, st] of Object.entries(snapshot.streets)) {
      if (this._streets.has(id)) this._streets.set(id, { ...st });
    }
    for (const [id, gs] of Object.entries(snapshot.groups)) {
      const def = this._groupDefs.get(id);
      if (!def) continue;
      const altStreet = this._streetDefs.get(gs.activeStreetId);
      const route =
        gs.behavior === 'retreating' && def.retreatPlan
          ? def.retreatPlan.rallyWaypoints
          : gs.behavior === 'traffic_rerouting' && def.combatDetourWaypoints
            ? def.combatDetourWaypoints
            : gs.usedAlternateRoute && def.clearedEntranceBranch?.alternateWaypoints
              ? def.clearedEntranceBranch.alternateWaypoints
              : gs.activeStreetId !== def.streetId && altStreet
                ? altStreet.waypoints
                : def.routeWaypoints;
      this._groups.set(id, {
        ...gs,
        activeRoute: route,
        lastSeenPos: gs.lastSeenPos ? { ...gs.lastSeenPos } : null,
        pursuitAnchor: gs.pursuitAnchor ? { ...gs.pursuitAnchor } : null,
        deferredUnsurveyedLogged: gs.alternateRouteDeferred,
        lastOcclusionKey: null,
      });
    }

    this._completedTrials = new Set(snapshot.completedTrialIds);
    this._witnessedEvidence = new Set(snapshot.witnessedEvidenceIds);
    this._emittedPublicEvents = new Set(snapshot.emittedPublicEventIds);
  }

  computeStateHash(): string {
    return computeCanonicalHash(this.getStateSnapshot());
  }

  computeTraceDigest(): string {
    return computeCanonicalHash({
      state: this.getStateSnapshot(),
      events: this._events,
    });
  }
}
