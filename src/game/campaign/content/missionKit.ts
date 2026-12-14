/**
 * Shared deterministic authoring and rehearsal kit for playable campaign missions (#356–#400).
 *
 * Composes #325 catalog specs, #329 scenario runtime, #330 25-cell authored maps,
 * #332 knowledge/FoW isolation, #333 chapter rosters, and #335 isolated rehearsal runner
 * so all five faction books stay separately reviewable with zero engine boilerplate duplication.
 */

import { getCampaignMission } from '../catalog.js';
import {
  buildChapterRosterHudView,
  resolveCampaignChapterRoster,
  type CampaignChapterRosterPolicy,
} from '../chapterRoster.js';
import {
  SURVEY_GRID_COORDS,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignMissionDef,
  type CampaignMissionId,
  type SurveyGridCoord,
} from '../types.js';
import type {
  CampaignDiscoveryDef,
  CampaignMissionRuntimeExtensions,
  CampaignRewardDef,
  CampaignRuntimeObjectiveDef,
} from '../runtime/types.js';
import { runCampaignRehearsal } from '../rehearsal/runner.js';
import type {
  CampaignRehearsalDetachmentUnit,
  CampaignRehearsalForceConfig,
  CampaignRehearsalPriorOutcomes,
  CampaignRehearsalReport,
  CampaignRehearsalStep,
} from '../rehearsal/types.js';
import { loadCampaignMap } from '../../map/campaign/loader.js';
import { validateCampaignMapLayout } from '../../map/campaign/validator.js';
import type {
  CampaignAccessTargetSpec,
  CampaignCellSpec,
  CampaignCellSurface,
  CampaignCrossingSpec,
  CampaignFactionSpawnSpec,
  CampaignGameMap,
  CampaignMapSpec,
  CampaignMapValidationResult,
  CampaignMovementClass,
  CampaignOuterEdgeStyle,
  CampaignOuterWorldSpec,
  CampaignRoadSpec,
  CampaignStarterDepositSpec,
} from '../../map/campaign/types.js';

export type AuthoredMissionRouteKind =
  | 'standard'
  | 'no_errand'
  | 'branch'
  | 'loss_and_retry'
  | 'gentle'
  | 'hard'
  | 'silent';

export interface AuthoredMissionDiscovery {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly label: string;
  readonly witnessRequired: boolean;
  readonly summary: string;
  readonly visualCue: string;
  readonly captionFallback: string;
}

export interface AuthoredMissionEncounter {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly originCoord: SurveyGridCoord;
  readonly triggerKind: 'witnessed_evidence' | 'authored_public_event' | 'patrol_schedule';
  readonly clearedOutcome: 'surrender' | 'reroute_alternate_road' | 'quiet_stretch';
  readonly telegraphVisual: string;
  readonly captionFallback: string;
}

export interface AuthoredMissionSilentCue {
  readonly id: string;
  readonly audioCueId: string;
  readonly visualEquivalent: string;
  readonly captionText: string;
  readonly critical: boolean;
}

export interface AuthoredMissionBranchSpec {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly orderIds?: readonly string[];
  readonly emittedCarryoverFlags: Readonly<Record<string, boolean | string | number>>;
  readonly optionalSideJobCompleted?: boolean;
  readonly forcePreset?: 'standard' | 'minimum_surviving' | 'custom';
  readonly customUnits?: readonly CampaignRehearsalDetachmentUnit[];
  readonly customSteps?: readonly CampaignRehearsalStep[];
}

export interface AuthoredMissionLocalProduction {
  readonly propsAndArt: readonly string[];
  readonly audioCueIds: readonly string[];
  readonly commandHeightNotes: string;
  readonly sharedBattleKey?: string;
}

export interface AuthoredMissionCarryoverContract {
  readonly acceptedHistoryFlags: readonly string[];
  readonly emittedFlags: Readonly<Record<string, boolean | string | number>>;
  readonly sharedBattleLink?: string;
}

export interface AuthoredMissionMapOverrides {
  readonly theme: string;
  readonly outerWorld?: Partial<CampaignOuterWorldSpec>;
  readonly spawnCoord: SurveyGridCoord;
  readonly rivalSpawnCoords?: readonly SurveyGridCoord[];
  readonly cellSurfaces?: Readonly<Partial<Record<SurveyGridCoord, CampaignCellSurface>>>;
  readonly cellElevations?: Readonly<Partial<Record<SurveyGridCoord, number>>>;
  readonly roads?: readonly CampaignRoadSpec[];
  readonly crossings?: readonly CampaignCrossingSpec[];
  readonly starterVitrixCoord?: SurveyGridCoord;
  readonly starterScrapCoord?: SurveyGridCoord;
  readonly forceNight?: boolean;
  readonly neonRain?: boolean;
  readonly sightLimitRadiusTiles?: number;
}

export interface AuthoredCampaignMission {
  readonly missionId: CampaignMissionId;
  readonly issueNumber: number;
  readonly sourceSheet: string;
  readonly seed: number;
  readonly mapOverrides: AuthoredMissionMapOverrides;
  readonly startingDetachment: readonly CampaignRehearsalDetachmentUnit[];
  readonly discoveries: readonly AuthoredMissionDiscovery[];
  readonly encounters: readonly AuthoredMissionEncounter[];
  readonly branches: readonly AuthoredMissionBranchSpec[];
  readonly lossConditionLabel: string;
  readonly checkpointLabel: string;
  readonly silentCues: readonly AuthoredMissionSilentCue[];
  readonly carryover: AuthoredMissionCarryoverContract;
  readonly localProduction: AuthoredMissionLocalProduction;
  readonly customStandardSteps?: readonly CampaignRehearsalStep[];
  readonly customNoErrandSteps?: readonly CampaignRehearsalStep[];
}

export interface AuthoredMissionMapBundle {
  readonly mission: CampaignMissionDef;
  readonly mapSpec: CampaignMapSpec;
  readonly map: CampaignGameMap;
  readonly validation: CampaignMapValidationResult;
}

export interface AuthoredMissionRunResult {
  readonly missionId: CampaignMissionId;
  readonly routeId: string;
  readonly routeKind: AuthoredMissionRouteKind;
  readonly difficulty: CampaignDifficultyId;
  readonly report: CampaignRehearsalReport;
  readonly roster: CampaignChapterRosterPolicy;
  readonly hiddenFuturePlansLeaked: readonly string[];
  readonly silentCuesAudited: number;
  readonly silentGaps: readonly string[];
  readonly carryoverFlags: Readonly<Record<string, boolean | string | number>>;
  readonly mapValidation: CampaignMapValidationResult;
}

export interface AuthoredMissionMatrixSummary {
  readonly missionId: CampaignMissionId;
  readonly issueNumber: number;
  readonly mapValid: boolean;
  readonly footprintMatchesSheet: boolean;
  readonly all25CellsMapped: boolean;
  readonly standardWin: AuthoredMissionRunResult;
  readonly noErrandRun: AuthoredMissionRunResult;
  readonly branchRuns: readonly AuthoredMissionRunResult[];
  readonly lossAndRetryRun: AuthoredMissionRunResult;
  readonly gentleRun: AuthoredMissionRunResult;
  readonly hardRun: AuthoredMissionRunResult;
  readonly silentRun: AuthoredMissionRunResult;
  readonly deterministicHashMatch: boolean;
  readonly errors: readonly string[];
}

const DEFAULT_BASE_STRUCTURES: Readonly<Record<string, readonly string[]>> = {
  yard: ['yard'],
  working_yard: ['yard', 'power', 'refinery'],
  works: ['yard', 'power', 'refinery', 'droidbay', 'extractor', 'factory'],
  district: ['yard', 'power', 'refinery', 'droidbay', 'extractor', 'factory', 'radar'],
  citadel: ['yard', 'power', 'refinery', 'droidbay', 'extractor', 'factory', 'radar', 'tech', 'repairbay'],
  citadel_t4: ['yard', 'power', 'refinery', 'droidbay', 'extractor', 'factory', 'radar', 'tech', 'repairbay'],
};

const ALL_GROUND_AIR_CLASSES: readonly CampaignMovementClass[] = [
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
];

function getRequiredMission(missionId: CampaignMissionId): CampaignMissionDef {
  const mission = getCampaignMission(missionId);
  if (!mission) {
    throw new Error(`Unknown campaign mission "${missionId}".`);
  }
  return mission;
}

function resolveOuterWorld(overrides?: Partial<CampaignOuterWorldSpec>): CampaignOuterWorldSpec {
  const defaultStyle: CampaignOuterEdgeStyle = overrides?.defaultStyle ?? 'receding_city';
  return {
    defaultStyle,
    north: overrides?.north ?? defaultStyle,
    south: overrides?.south ?? defaultStyle,
    east: overrides?.east ?? defaultStyle,
    west: overrides?.west ?? defaultStyle,
    waterElevation: overrides?.waterElevation ?? -0.18,
    slopeElevation: overrides?.slopeElevation ?? 0.55,
    cityElevation: overrides?.cityElevation ?? 0.24,
    offstageDestinations: overrides?.offstageDestinations ?? [],
  };
}

export function buildAuthoredMissionMap(authored: AuthoredCampaignMission): AuthoredMissionMapBundle {
  const mission = getRequiredMission(authored.missionId);
  const { mapOverrides } = authored;
  const hasBase = mission.economy.basePreset !== 'none';
  const cells = {} as Record<SurveyGridCoord, CampaignCellSpec>;

  for (const coord of SURVEY_GRID_COORDS) {
    const surface = mapOverrides.cellSurfaces?.[coord] ?? 'courtyard';
    const elevation = mapOverrides.cellElevations?.[coord] ?? (surface === 'shallow_water' ? 0.04 : 0.24);
    const waterOrCliff = surface === 'deep_water' || surface === 'cliff' || surface === 'seep';
    cells[coord] = {
      coord,
      name: mission.map.grid[coord],
      surface,
      elevation,
      buildable: hasBase && !waterOrCliff,
      ...(coord === mapOverrides.spawnCoord ? { landmarkKind: 'base' as const, tags: ['spawn'] } : {}),
    };
  }

  const starterIncome: CampaignStarterDepositSpec[] = [];
  if (hasBase) {
    starterIncome.push({
      id: `${mission.id}:starter-vitrix`,
      kind: 'vitrix',
      coord: mapOverrides.starterVitrixCoord ?? 'A5',
      offset: { du: -0.2, dv: 0.15 },
      amount: 2600,
      targetTiles: 8,
      isStarter: true,
    });
    if (mission.index >= 3) {
      starterIncome.push({
        id: `${mission.id}:starter-scrap`,
        kind: 'scrap',
        coord: mapOverrides.starterScrapCoord ?? 'E4',
        offset: { du: 0.15, dv: -0.15 },
        amount: 2000,
        targetTiles: 6,
        isStarter: true,
      });
    }
  }

  const factionSpawns: CampaignFactionSpawnSpec[] = [
    {
      id: `${mission.id}:player-spawn`,
      team: 0,
      faction: mission.commandId,
      role: 'player',
      coord: mapOverrides.spawnCoord,
      movementClasses: ALL_GROUND_AIR_CLASSES,
    },
  ];
  const rivalFactions: readonly CampaignCommandId[] = (
    ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'] as const
  ).filter((f) => f !== mission.commandId);
  (mapOverrides.rivalSpawnCoords ?? []).forEach((coord, idx) => {
    factionSpawns.push({
      id: `${mission.id}:rival-${idx + 1}`,
      team: idx + 1,
      faction: rivalFactions[idx % rivalFactions.length],
      role: 'rival',
      coord,
      movementClasses: ['infantry', 'wheeled', 'tracked'],
    });
  });

  const accessTargets: CampaignAccessTargetSpec[] = [];
  const seen = new Set<string>();
  for (const obj of mission.objectives) {
    for (const coord of obj.targetCoords ?? []) {
      const key = `${obj.id}:${coord}`;
      if (seen.has(key)) continue;
      seen.add(key);
      accessTargets.push({
        id: key,
        name: obj.title,
        kind: obj.kind === 'deliver' || obj.kind === 'escort' || obj.kind === 'relay_handoff' ? 'exit' : 'objective',
        coord,
        mandatory: obj.priority === 'primary',
        requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'air'],
        fromSpawnId: `${mission.id}:player-spawn`,
      });
    }
  }

  const mapSpec: CampaignMapSpec = {
    id: `campaign_${mission.id.replace('-', '_')}`,
    missionId: mission.id,
    title: mission.title,
    districtTitle: mission.map.districtTitle,
    location: mission.map.location,
    seed: authored.seed,
    theme: mapOverrides.theme,
    footprint: mission.map.footprint,
    outerWorld: resolveOuterWorld(mapOverrides.outerWorld),
    cells,
    closedBoundaries: [],
    crossings: mapOverrides.crossings ?? [],
    roads: mapOverrides.roads ?? [
      {
        id: `${mission.id}:main-lane`,
        name: `${mission.map.districtTitle} primary lane`,
        cls: 'arterial',
        cells: [mapOverrides.spawnCoord, 'C3', 'C1'],
        widthTiles: 3,
        vehicleLane: true,
        convoyApronCells: [mapOverrides.spawnCoord],
        minConvoyApronTiles: 4,
      },
    ],
    starterIncome,
    factionSpawns,
    accessTargets,
    ...(hasBase
      ? {
          starterBase: {
            spawnId: `${mission.id}:player-spawn`,
            anchorCoord: mapOverrides.spawnCoord,
            basePreset: mission.economy.basePreset as Exclude<typeof mission.economy.basePreset, 'none'>,
            promisedStructures: DEFAULT_BASE_STRUCTURES[mission.economy.basePreset] ?? ['yard', 'power'],
            requireSecondPower: mission.economy.basePreset !== 'yard',
            requireReachableDeposit: true,
            harvesterMovementClass: 'wheeled',
            buildRadiusTiles: 18,
          },
        }
      : {}),
    minWalkwayWidthTiles: 2,
    forceNight: mapOverrides.forceNight,
    neonRain: mapOverrides.neonRain,
  };

  const map = loadCampaignMap(mapSpec, { seed: authored.seed, strict: false });
  const validation = validateCampaignMapLayout(map);
  return { mission, mapSpec, map, validation };
}

function objectiveDoneFlag(objectiveId: string): string {
  return `obj:${objectiveId}:done`;
}

function buildMissionRuntimeExtensions(
  authored: AuthoredCampaignMission,
  mission: CampaignMissionDef
): CampaignMissionRuntimeExtensions {
  const objectiveOverrides: Record<string, Partial<CampaignRuntimeObjectiveDef>> = {};
  for (const obj of mission.objectives) {
    if (obj.priority !== 'primary') continue;
    objectiveOverrides[obj.id] = {
      completeWhen: { kind: 'flag_equals', flag: objectiveDoneFlag(obj.id), value: true },
    };
  }

  const discoveries: CampaignDiscoveryDef[] = authored.discoveries.map((d) => ({
    id: d.id,
    coord: d.coord,
    title: d.label,
    summary: d.summary,
  }));

  const rewards: CampaignRewardDef[] = mission.sideJob
    ? [
        {
          id: mission.sideJob.rewardId,
          summary: mission.sideJob.rewardSummary,
          sideJobId: mission.sideJob.id,
        },
      ]
    : [];

  return {
    objectiveOverrides,
    discoveries,
    rewards,
    defeatRules: [
      {
        id: `${mission.id}:authored-loss`,
        reason: authored.lossConditionLabel,
        when: { kind: 'flag_equals', flag: 'authored_loss_triggered', value: true },
      },
    ],
  };
}

function buildDefaultVictorySteps(
  authored: AuthoredCampaignMission,
  mission: CampaignMissionDef,
  opts: { includeSideJob: boolean; discoveryOrder?: readonly string[]; lossAndRetry?: boolean }
): CampaignRehearsalStep[] {
  const steps: CampaignRehearsalStep[] = [];
  const leadUnitId = authored.startingDetachment[0]?.id ?? 1;
  let simTick = 10;

  steps.push({ simTick, kind: 'briefing.pause', payload: { paused: true, reason: 'mission_briefing' } });
  simTick += 10;
  steps.push({ simTick, kind: 'briefing.pause', payload: { paused: false, reason: 'mission_briefing' } });
  simTick += 10;

  const discById = new Map(authored.discoveries.map((d) => [d.id, d]));
  const orderedIds = opts.discoveryOrder ?? authored.discoveries.map((d) => d.id);
  for (const dId of orderedIds) {
    const disc = discById.get(dId);
    if (!disc) continue;
    steps.push({
      simTick,
      kind: 'unit.move',
      payload: { unitId: leadUnitId, coord: disc.coord, witnessDiscoveryId: disc.id },
    });
    simTick += 15;
  }

  if (opts.includeSideJob && mission.sideJob) {
    steps.push({
      simTick,
      kind: 'unit.move',
      payload: { unitId: leadUnitId, coord: mission.sideJob.acceptCoord },
    });
    simTick += 10;
    steps.push({
      simTick,
      kind: 'side_job.accept',
      payload: { sideJobId: mission.sideJob.id, unitId: leadUnitId },
    });
    simTick += 10;
    steps.push({
      simTick,
      kind: 'side_job.progress',
      payload: { sideJobId: mission.sideJob.id, stepId: 'complete', summary: mission.sideJob.title, delta: 1 },
    });
    simTick += 5;
    steps.push({
      simTick,
      kind: 'reward.grant',
      payload: { rewardId: mission.sideJob.rewardId },
    });
    simTick += 10;
  }

  const checkpointId = mission.retry.checkpoints[0]?.id ?? `${mission.id}-checkpoint`;
  steps.push({ simTick, kind: 'checkpoint.request', payload: { checkpointId } });
  simTick += 15;

  if (opts.lossAndRetry) {
    steps.push({
      simTick,
      kind: 'state.flag',
      payload: { flag: 'authored_loss_triggered', value: true },
    });
    simTick += 10;
    steps.push({
      simTick,
      kind: 'retry.checkpoint',
      payload: { checkpointId },
    });
    simTick += 15;
    if (opts.includeSideJob && mission.sideJob) {
      // Verify one-time side-job reward never double-pays after checkpoint retry.
      steps.push({
        simTick,
        kind: 'reward.grant',
        payload: { rewardId: mission.sideJob.rewardId },
      });
      simTick += 10;
    }
  }

  for (const obj of mission.objectives) {
    if (obj.priority !== 'primary') continue;
    const coord = obj.targetCoords?.[0];
    if (coord) {
      steps.push({ simTick, kind: 'unit.move', payload: { unitId: leadUnitId, coord } });
      simTick += 10;
    }
    steps.push({
      simTick,
      kind: 'state.flag',
      payload: { flag: objectiveDoneFlag(obj.id), value: true },
    });
    simTick += 10;
  }

  return steps;
}

function checkFuturePlanLeaks(roster: CampaignChapterRosterPolicy): string[] {
  const hud = buildChapterRosterHudView(roster);
  const leaked: string[] = [];
  for (const tab of hud.visibleTabs) {
    for (const itemId of hud.itemsByTab[tab]) {
      const allowed =
        tab === 'droids' || tab === 'vehicles'
          ? roster.allowedUnits.has(itemId)
          : tab === 'research'
            ? roster.allowedResearch.has(itemId)
            : roster.allowedBuildings.has(itemId);
      if (!allowed) leaked.push(`${tab}:${itemId}`);
    }
  }
  if (roster.missionIndex === 1 && hud.visibleTabs.length > 0) {
    leaked.push(`chapter1_tabs:${hud.visibleTabs.join(',')}`);
  }
  return leaked;
}

export function rehearseAuthoredMission(
  authored: AuthoredCampaignMission,
  options: {
    readonly routeId: string;
    readonly routeKind: AuthoredMissionRouteKind;
    readonly difficulty?: CampaignDifficultyId;
    readonly seed?: number;
    readonly includeSideJob?: boolean;
    readonly discoveryOrder?: readonly string[];
    readonly lossAndRetry?: boolean;
    readonly force?: CampaignRehearsalForceConfig;
    readonly historyFlags?: Readonly<Record<string, boolean | string | number>>;
    readonly priorOutcomes?: CampaignRehearsalPriorOutcomes;
    readonly customSteps?: readonly CampaignRehearsalStep[];
    readonly emittedCarryoverFlags?: Readonly<Record<string, boolean | string | number>>;
  }
): AuthoredMissionRunResult {
  const { mission, mapSpec, validation } = buildAuthoredMissionMap(authored);
  const difficulty = options.difficulty ?? 'standard';
  const includeSideJob = options.includeSideJob ?? options.routeKind !== 'no_errand';
  const steps =
    options.customSteps ??
    (options.routeKind === 'no_errand' && authored.customNoErrandSteps
      ? authored.customNoErrandSteps
      : options.routeKind === 'standard' && authored.customStandardSteps
        ? authored.customStandardSteps
        : buildDefaultVictorySteps(authored, mission, {
            includeSideJob,
            discoveryOrder: options.discoveryOrder,
            lossAndRetry: options.lossAndRetry ?? options.routeKind === 'loss_and_retry',
          }));

  const totalTicks = steps.reduce((acc, s) => Math.max(acc, s.simTick), 40) + 25;
  const forcePreset: CampaignRehearsalForceConfig = options.force ?? {
    preset: 'custom',
    label: `${mission.id} opening detachment`,
    units: authored.startingDetachment,
    credits: mission.economy.credits,
    alloy: mission.economy.alloy,
  };

  const report = runCampaignRehearsal({
    commandId: mission.commandId,
    missionId: mission.id,
    seed: options.seed ?? authored.seed,
    difficulty,
    mapSpec,
    forcePreset,
    runtimeExtensions: buildMissionRuntimeExtensions(authored, mission),
    briefingSurveyedCoords: [authored.mapOverrides.spawnCoord],
    historyFlags: options.historyFlags,
    priorOutcomes: options.priorOutcomes,
    steps,
    totalTicks,
  });

  const roster = resolveCampaignChapterRoster(mission.commandId, mission.index);
  const hiddenFuturePlansLeaked = checkFuturePlanLeaks(roster);
  const silentGaps: string[] = [];
  for (const cue of authored.silentCues) {
    if (!cue.visualEquivalent.trim() || !cue.captionText.trim()) {
      silentGaps.push(cue.id);
    }
  }

  return {
    missionId: mission.id,
    routeId: options.routeId,
    routeKind: options.routeKind,
    difficulty,
    report,
    roster,
    hiddenFuturePlansLeaked,
    silentCuesAudited: authored.silentCues.length,
    silentGaps,
    carryoverFlags: {
      ...authored.carryover.emittedFlags,
      ...(options.emittedCarryoverFlags ?? {}),
    },
    mapValidation: validation,
  };
}

export function verifyAuthoredMissionMatrix(authored: AuthoredCampaignMission): AuthoredMissionMatrixSummary {
  const { mission, mapSpec, validation } = buildAuthoredMissionMap(authored);
  const errors: string[] = [];

  const footprintMatchesSheet =
    mapSpec.footprint.widthTiles === mission.map.footprint.widthTiles &&
    mapSpec.footprint.heightTiles === mission.map.footprint.heightTiles;
  const all25CellsMapped = SURVEY_GRID_COORDS.every((c) => mapSpec.cells[c]?.name === mission.map.grid[c]);

  if (!validation.valid) {
    errors.push(...validation.issues.map((i) => `${mission.id}:map:${i.code}:${i.message}`));
  }
  if (!footprintMatchesSheet) errors.push(`${mission.id}:footprint mismatch`);
  if (!all25CellsMapped) errors.push(`${mission.id}:missing 25-cell grid label match`);

  const standardWin = rehearseAuthoredMission(authored, { routeId: 'standard', routeKind: 'standard' });
  const standardRepeat = rehearseAuthoredMission(authored, { routeId: 'standard-repeat', routeKind: 'standard' });
  const deterministicHashMatch = standardWin.report.stateHash === standardRepeat.report.stateHash;
  if (!deterministicHashMatch) errors.push(`${mission.id}:non-deterministic state hash`);

  const noErrandRun = rehearseAuthoredMission(authored, {
    routeId: 'no-errand',
    routeKind: 'no_errand',
    includeSideJob: false,
  });

  const branchRuns = authored.branches.map((branch) =>
    rehearseAuthoredMission(authored, {
      routeId: branch.id,
      routeKind: 'branch',
      includeSideJob: branch.optionalSideJobCompleted ?? true,
      discoveryOrder: branch.orderIds,
      force: branch.customUnits
        ? { preset: branch.forcePreset ?? 'custom', label: branch.title, units: branch.customUnits }
        : branch.forcePreset === 'minimum_surviving'
          ? { preset: 'minimum_surviving', label: branch.title }
          : undefined,
      customSteps: branch.customSteps,
      emittedCarryoverFlags: branch.emittedCarryoverFlags,
    })
  );

  const lossAndRetryRun = rehearseAuthoredMission(authored, {
    routeId: 'loss-and-retry',
    routeKind: 'loss_and_retry',
    lossAndRetry: true,
  });

  const gentleRun = rehearseAuthoredMission(authored, {
    routeId: 'gentle',
    routeKind: 'gentle',
    difficulty: 'gentle',
  });

  const hardRun = rehearseAuthoredMission(authored, {
    routeId: 'hard',
    routeKind: 'hard',
    difficulty: 'hard',
  });

  const silentRun = rehearseAuthoredMission(authored, {
    routeId: 'silent',
    routeKind: 'silent',
  });

  const allRuns = [standardWin, noErrandRun, ...branchRuns, lossAndRetryRun, gentleRun, hardRun, silentRun];
  for (const run of allRuns) {
    if (run.report.outcome !== 'victory') {
      errors.push(`${mission.id}:${run.routeId}:expected victory, got ${run.report.outcome}`);
    }
    if (run.hiddenFuturePlansLeaked.length > 0) {
      errors.push(`${mission.id}:${run.routeId}:future plan leaks ${run.hiddenFuturePlansLeaked.join(',')}`);
    }
    if (run.report.profileIsolation.persistentWrites !== 0) {
      errors.push(`${mission.id}:${run.routeId}:wrote to persistent profile`);
    }
  }
  if (silentRun.silentCuesAudited === 0 || silentRun.silentGaps.length > 0) {
    errors.push(`${mission.id}:silent cues incomplete (${silentRun.silentGaps.join(',')})`);
  }

  return {
    missionId: mission.id,
    issueNumber: authored.issueNumber,
    mapValid: validation.valid,
    footprintMatchesSheet,
    all25CellsMapped,
    standardWin,
    noErrandRun,
    branchRuns,
    lossAndRetryRun,
    gentleRun,
    hardRun,
    silentRun,
    deterministicHashMatch,
    errors,
  };
}
