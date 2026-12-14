/**
 * Isolated, deterministic campaign rehearsal runner (#335).
 *
 * Lets mission owners launch any surveyed chapter (45 missions, 15 home visits, or the shared
 * Last Lift ending) with a named fixture, custom or minimum surviving force, and optional
 * prior history — without finishing earlier story content and without ever writing into
 * player profiles or persistent storage.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, ui, or i18n imports.
 */

import { CAMPAIGN_CATALOG, getCampaignHomeVisit, getCampaignMission } from '../catalog.js';
import { isValidCampaignEventEnvelope, type CampaignEvent } from '../events.js';
import { resolveHomeVisitHistoricalChapterIndex, type CampaignProfileStore } from '../profiles.js';
import {
  CAMPAIGN_SIM_DT,
  CampaignScenarioEngine,
  computeCanonicalHash,
  createRuntimeScenarioFromMission,
  type AnyCampaignCommandDraft,
  type CampaignCommand,
  type CampaignScenarioRuntimeDef,
  type CampaignSimAdapter,
} from '../runtime/index.js';
import {
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_FACTION_RESTRICTIONS,
  CAMPAIGN_WORLD_TILE_SIZE,
  SURVEY_GRID_COORDS,
  buildChapterPlansForMission,
  createSurveyGrid,
  type CampaignBasePreset,
  type CampaignCatalog,
  type CampaignChapterPlans,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignHomeVisitDef,
  type CampaignMissionDef,
  type CampaignMissionIndex,
  type CampaignObjectiveSpec,
  type SurveyGrid,
  type SurveyGridCoord,
} from '../types.js';
import { detectDependencyCycles } from '../validate.js';
import {
  CAMPAIGN_MOVEMENT_CLASSES,
  computeMovementClassReachability,
  getCampaignMapSpec,
  isTilePassableForClass,
  loadCampaignMap,
  validateCampaignMapLayout,
  type CampaignAccessTargetSpec,
  type CampaignCellSpec,
  type CampaignGameMap,
  type CampaignMapSpec,
  type CampaignMovementClass,
  type CampaignStarterDepositSpec,
} from '../../map/campaign/index.js';
import { blockingFootprintTiles, isWalkBlockingProp } from '../../map/propPlacement.js';
import {
  CAMPAIGN_REHEARSAL_SCHEMA_VERSION,
  type AnyCampaignRehearsalActionDraft,
  type CampaignRehearsalActionDraft,
  type CampaignRehearsalChapterRosterReport,
  type CampaignRehearsalDetachmentUnit,
  type CampaignRehearsalDiagnostic,
  type CampaignRehearsalDiagnosticCategory,
  type CampaignRehearsalDiagnosticCode,
  type CampaignRehearsalForcePresetId,
  type CampaignRehearsalLandmarkVisibility,
  type CampaignRehearsalObjectiveReachability,
  type CampaignRehearsalParcelReport,
  type CampaignRehearsalParcelSpec,
  type CampaignRehearsalProductionAudit,
  type CampaignRehearsalProductionCategory,
  type CampaignRehearsalProductionDecisionReason,
  type CampaignRehearsalReport,
  type CampaignRehearsalRequest,
  type CampaignRehearsalRewardRecord,
  type CampaignRehearsalSampleFixture,
  type CampaignRehearsalSampleVerification,
  type CampaignRehearsalStep,
  type CampaignRehearsalStructureSeed,
  type CampaignRehearsalTargetKind,
  type CampaignRehearsalWitnessRecord,
} from './types.js';

const REHEARSAL_ACTION_KINDS = new Set<string>([
  'unit.move',
  'unit.destroy',
  'parcel.spawn',
  'parcel.pickup',
  'parcel.drop',
  'parcel.deliver',
  'parcel.destroy',
  'route.seal',
  'route.open',
  'production.request',
  'visibility.scan',
]);

const DEFAULT_UNIT_VISION_TILES = 8;
const DEFAULT_BUILDING_VISION_TILES = 9;
const DEFAULT_RECOVERY_CLASSES: readonly CampaignMovementClass[] = ['infantry', 'wheeled', 'tracked', 'hover'];
const MAP_SIZE = CAMPAIGN_WORLD_TILE_SIZE;
const TILE_SIZE = 2;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

interface ResolvedRehearsalTarget {
  readonly targetKind: CampaignRehearsalTargetKind;
  readonly scenarioId: string;
  readonly label: string;
  readonly commandId: CampaignCommandId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly basePreset: CampaignBasePreset;
  readonly startingCredits: number;
  readonly startingAlloy: number;
  readonly mission?: CampaignMissionDef;
  readonly homeVisit?: CampaignHomeVisitDef;
  readonly definition: CampaignScenarioRuntimeDef;
  readonly fallbackGrid: SurveyGrid;
  readonly fallbackFootprint: { readonly widthTiles: number; readonly heightTiles: number };
  readonly fallbackLocation: string;
  readonly fallbackDistrictTitle: string;
}

interface MutableRehearsalUnit {
  readonly id: number;
  readonly type: string;
  readonly label: string;
  readonly movementClass: CampaignMovementClass;
  readonly borrowed: boolean;
  readonly startCoord: SurveyGridCoord;
  coord: SurveyGridCoord;
  tx: number;
  tz: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  visionRadiusTiles: number;
  carryingParcelId: string | null;
}

interface MutableRehearsalParcel {
  readonly id: string;
  readonly name: string;
  readonly mandatory: boolean;
  readonly requiresRoad: boolean;
  readonly isCore: boolean;
  readonly recoveryClasses: readonly CampaignMovementClass[];
  status: CampaignRehearsalParcelReport['status'];
  coord: SurveyGridCoord;
  tx: number;
  tz: number;
  carrierUnitId: number | null;
}

interface SealedRouteEntry {
  readonly routeId: string;
  readonly crossingIds: readonly string[];
  readonly coords: readonly SurveyGridCoord[];
}

interface HarnessCheckpointSnapshot {
  readonly units: readonly MutableRehearsalUnit[];
  readonly parcels: readonly MutableRehearsalParcel[];
  readonly sealedRoutes: readonly SealedRouteEntry[];
  readonly exploredMask: Uint8Array;
}

interface IndexedStep {
  readonly seq: number;
  readonly simTick: number;
  readonly priority: number;
  readonly step: CampaignRehearsalStep;
}

interface WitnessCheckMeta {
  cellVisibleAtDiscovery: boolean;
  witnessVerified: boolean;
}

export interface RunCampaignRehearsalOptions {
  readonly catalog?: CampaignCatalog;
  /** Optional read-only profile store reference (verified never mutated). */
  readonly readOnlyProfileStore?: Readonly<CampaignProfileStore>;
}

function isRehearsalAction(step: CampaignRehearsalStep): step is AnyCampaignRehearsalActionDraft {
  return REHEARSAL_ACTION_KINDS.has(step.kind);
}

function normalizeRehearsalSeed(seed: number | undefined): number {
  const n = typeof seed === 'number' && Number.isFinite(seed) ? Math.trunc(seed) : 1337;
  return n >>> 0 || 1;
}

function roundMsToSec(ms: number): number {
  return Math.round(ms) / 1000;
}

function dedupe<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function buildHomeVisitSurveyGrid(visit: CampaignHomeVisitDef, catalog: CampaignCatalog): SurveyGrid {
  const home = catalog.commands[visit.commandId].home;
  const lm = home.fixedLandmarks;
  const rows = [
    ['North approach', 'Service wall', 'Upper terrace', 'Gate lintel', 'East steps'],
    ['West lane', 'Court corner', 'Roster yard', 'East bench', 'Loading rim'],
    [
      lm[0] ?? 'West landmark',
      lm[1] ?? 'Inner rack',
      lm[2] ?? 'Central court',
      lm[3] ?? 'East window',
      lm[4] ?? 'Outer tree',
    ],
    ['South lane', 'Spare bay', 'Departure pad', 'Side shed', 'Fence line'],
    ['West gate', 'Curb stop', 'Public line', 'Tool rack', 'South corner'],
  ] as const;
  return createSurveyGrid(rows);
}

function resolveRehearsalTarget(request: CampaignRehearsalRequest, catalog: CampaignCatalog): ResolvedRehearsalTarget {
  const commandId = request.commandId;
  const command = catalog.commands[commandId];
  if (!command) {
    throw new Error(`Unknown campaign command "${String(commandId)}".`);
  }

  if (request.missionId) {
    const mission = getCampaignMission(request.missionId, catalog);
    if (!mission) {
      throw new Error(`Unknown campaign mission "${String(request.missionId)}".`);
    }
    if (mission.commandId !== commandId) {
      throw new Error(`Mission "${mission.id}" belongs to "${mission.commandId}", not "${commandId}".`);
    }
    const definition = request.scenario ?? createRuntimeScenarioFromMission(mission, request.runtimeExtensions);
    return {
      targetKind: 'mission',
      scenarioId: definition.id,
      label: request.label ?? `${mission.id} · ${mission.title}`,
      commandId,
      chapterIndex: mission.index,
      basePreset: mission.economy.basePreset,
      startingCredits: mission.economy.credits,
      startingAlloy: mission.economy.alloy,
      mission,
      definition,
      fallbackGrid: mission.map.grid,
      fallbackFootprint: mission.map.footprint,
      fallbackLocation: mission.map.location,
      fallbackDistrictTitle: mission.map.districtTitle,
    };
  }

  if (request.homeVisitId) {
    const visit = getCampaignHomeVisit(request.homeVisitId, catalog);
    if (!visit) {
      throw new Error(`Unknown campaign home visit "${String(request.homeVisitId)}".`);
    }
    if (visit.commandId !== commandId) {
      throw new Error(`Home visit "${visit.id}" belongs to "${visit.commandId}", not "${commandId}".`);
    }
    const { chapterIndex } = resolveHomeVisitHistoricalChapterIndex(visit.id, catalog);
    const home = command.home;
    const baseDef: CampaignScenarioRuntimeDef = request.scenario ?? {
      id: visit.id,
      title: visit.title,
      commandId,
      objectives: [
        {
          id: `${visit.id}:complete-visit`,
          title: `Complete home outing: ${visit.title}`,
          priority: 'primary',
          kind: 'reach',
          targetCoords: ['C3'],
        },
      ],
      checkpoints: [
        {
          id: `${visit.id}:cp:entry`,
          label: 'Home court arrival',
          beforeIrreversibleEventId: `${visit.id}:evt:resolve`,
          preservedFields: [
            'road_state',
            'civilians',
            'attached_parcels',
            'public_knowledge',
            'remaining_windows',
            'line_versions',
            'paid_favors',
          ],
          preventDuplicateFavorPayout: true,
        },
      ],
      ...request.runtimeExtensions,
    };
    return {
      targetKind: 'home_visit',
      scenarioId: baseDef.id,
      label: request.label ?? `${visit.id} · ${visit.title}`,
      commandId,
      chapterIndex,
      basePreset: 'none',
      startingCredits: 0,
      startingAlloy: 0,
      homeVisit: visit,
      definition: baseDef,
      fallbackGrid: buildHomeVisitSurveyGrid(visit, catalog),
      fallbackFootprint: home.footprint,
      fallbackLocation: home.title,
      fallbackDistrictTitle: visit.title,
    };
  }

  if (request.endingId || (!request.scenario && !request.missionId && !request.homeVisitId)) {
    const ending = catalog.ending;
    const roadChoice = ending.roadChoices[commandId];
    const baseDef: CampaignScenarioRuntimeDef = request.scenario ?? {
      id: `${ending.id}:${commandId}`,
      title: `${ending.title} (${command.name})`,
      commandId,
      objectives: [
        {
          id: `${ending.id}:dock-core`,
          title: 'Walk the Core carrier across the white line into the Joint Yard',
          priority: 'primary',
          kind: 'deliver',
          targetCoords: ['C2', 'C3'],
          irreversible: true,
        },
        {
          id: `${ending.id}:choose-lift`,
          title: `Select passengers on ${roadChoice.roadName}`,
          priority: 'primary',
          kind: 'choice',
          targetCoords: [roadChoice.gridCoord],
          prerequisites: [`${ending.id}:dock-core`],
        },
      ],
      checkpoints: [
        {
          id: `${ending.id}:cp:white-line`,
          label: 'Carrier halted on white line before docking commit',
          beforeIrreversibleEventId: `${ending.id}:evt:dock-commit`,
          preservedFields: [
            'road_state',
            'civilians',
            'attached_parcels',
            'public_knowledge',
            'remaining_windows',
            'line_versions',
            'paid_favors',
          ],
          preventDuplicateFavorPayout: true,
        },
      ],
      ...request.runtimeExtensions,
    };
    return {
      targetKind: 'ending',
      scenarioId: baseDef.id,
      label: request.label ?? `${CAMPAIGN_ENDING_ID} · ${command.name}`,
      commandId,
      chapterIndex: 9,
      basePreset: 'none',
      startingCredits: 0,
      startingAlloy: 0,
      definition: baseDef,
      fallbackGrid: ending.map.grid,
      fallbackFootprint: ending.map.footprint,
      fallbackLocation: ending.map.location,
      fallbackDistrictTitle: ending.map.districtTitle,
    };
  }

  const customDef = request.scenario!;
  const inferredMission = getCampaignMission(customDef.id, catalog);
  const firstMission = command.missions[0];
  return {
    targetKind: 'custom',
    scenarioId: customDef.id,
    label: request.label ?? customDef.title,
    commandId,
    chapterIndex: inferredMission?.index ?? 1,
    basePreset: inferredMission?.economy.basePreset ?? 'none',
    startingCredits: inferredMission?.economy.credits ?? 0,
    startingAlloy: inferredMission?.economy.alloy ?? 0,
    mission: inferredMission,
    definition: customDef,
    fallbackGrid: inferredMission?.map.grid ?? firstMission.map.grid,
    fallbackFootprint: inferredMission?.map.footprint ?? firstMission.map.footprint,
    fallbackLocation: inferredMission?.map.location ?? firstMission.map.location,
    fallbackDistrictTitle: inferredMission?.map.districtTitle ?? customDef.title,
  };
}

function promisedStructuresForBasePreset(preset: CampaignBasePreset): readonly string[] {
  switch (preset) {
    case 'none':
      return [];
    case 'yard':
      return ['yard', 'power'];
    case 'working_yard':
      return ['yard', 'power', 'refinery'];
    case 'works':
      return ['yard', 'power', 'refinery', 'droidbay', 'factory'];
    case 'district':
    case 'citadel':
    case 'citadel_t4':
      return ['yard', 'power', 'refinery', 'droidbay', 'radar'];
  }
}

function objectiveKindToTargetKind(kind: CampaignObjectiveSpec['kind']): CampaignAccessTargetSpec['kind'] {
  if (kind === 'deliver' || kind === 'escort' || kind === 'relay_handoff') return 'exit';
  return 'objective';
}

export function synthesizeSurveyMapSpec(target: ResolvedRehearsalTarget, seed: number): CampaignMapSpec {
  const hasBase = target.basePreset !== 'none';
  const cells: Record<string, CampaignCellSpec> = {};
  for (const coord of SURVEY_GRID_COORDS) {
    cells[coord] = {
      coord,
      name: target.fallbackGrid[coord] || coord,
      surface: 'courtyard',
      elevation: 0.24,
      buildable: hasBase,
      ...(coord === 'C5' ? { landmarkKind: 'base' as const, tags: ['spawn'] } : {}),
    };
  }

  const accessTargets: CampaignAccessTargetSpec[] = [];
  const seenTargetKeys = new Set<string>();
  for (const obj of target.definition.objectives) {
    const coords = obj.targetCoords ?? [];
    for (let i = 0; i < coords.length; i++) {
      const coord = coords[i];
      const key = `${obj.id}:${coord}`;
      if (seenTargetKeys.has(key)) continue;
      seenTargetKeys.add(key);
      accessTargets.push({
        id: coords.length === 1 ? obj.id : `${obj.id}@${coord}`,
        name: obj.title,
        kind: objectiveKindToTargetKind(obj.kind),
        coord,
        mandatory: obj.priority === 'primary',
        requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
      });
    }
  }
  for (const sj of target.definition.sideJobs ?? []) {
    accessTargets.push({
      id: sj.spec.id,
      name: sj.spec.title,
      kind: 'side_job',
      coord: sj.spec.acceptCoord,
      mandatory: false,
      requiredMovementClasses: ['infantry', 'wheeled', 'hover', 'air'],
    });
  }

  const starterIncome: CampaignStarterDepositSpec[] = hasBase
    ? [
        {
          id: `${target.scenarioId}:starter-vitrix`,
          kind: 'vitrix',
          coord: 'A5',
          offset: { du: -0.25, dv: 0.2 },
          amount: 2400,
          targetTiles: 8,
          isStarter: true,
        },
        {
          id: `${target.scenarioId}:starter-scrap`,
          kind: 'scrap',
          coord: 'E5',
          offset: { du: 0.25, dv: 0.2 },
          amount: 1400,
          isStarter: true,
        },
      ]
    : [];

  return {
    id: `rehearsal_survey_${target.scenarioId}`,
    ...(target.mission ? { missionId: target.mission.id } : {}),
    title: target.definition.title,
    districtTitle: target.fallbackDistrictTitle,
    location: target.fallbackLocation,
    seed,
    theme: 'megacity',
    footprint: target.fallbackFootprint,
    outerWorld: {
      defaultStyle: 'receding_city',
      cityElevation: 0.24,
    },
    cells: cells as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>,
    closedBoundaries: [],
    roads: [],
    crossings: [],
    starterIncome,
    factionSpawns: [
      {
        id: `${target.commandId}-spawn`,
        team: 0,
        faction: target.commandId,
        role: 'player',
        coord: 'C5',
        facingYaw: Math.PI,
        movementClasses: [...CAMPAIGN_MOVEMENT_CLASSES],
      },
    ],
    accessTargets,
    ...(hasBase
      ? {
          starterBase: {
            spawnId: `${target.commandId}-spawn`,
            anchorCoord: 'C5',
            basePreset: target.basePreset as Exclude<CampaignBasePreset, 'none'>,
            promisedStructures: promisedStructuresForBasePreset(target.basePreset),
            requireSecondPower: true,
            requireReachableDeposit: true,
            harvesterMovementClass: 'wheeled',
            buildRadiusTiles: 24,
          },
        }
      : {}),
    minWalkwayWidthTiles: 2,
  };
}

function resolveRehearsalMapSpec(
  request: CampaignRehearsalRequest,
  target: ResolvedRehearsalTarget,
  seed: number
): { readonly spec: CampaignMapSpec; readonly source: 'explicit' | 'registry' | 'synthesized' } {
  if (request.mapSpec) {
    return { spec: request.mapSpec, source: 'explicit' };
  }
  if (request.mapId) {
    const byId = getCampaignMapSpec(request.mapId);
    if (!byId) {
      throw new Error(`Unknown campaign mapId "${request.mapId}" in campaign map registry.`);
    }
    return { spec: byId, source: 'registry' };
  }
  if (target.mission) {
    const byMission = getCampaignMapSpec(target.mission.id);
    if (byMission) {
      return { spec: byMission, source: 'registry' };
    }
  }
  return { spec: synthesizeSurveyMapSpec(target, seed), source: 'synthesized' };
}

function buildDefaultDetachmentUnits(
  commandId: CampaignCommandId,
  chapterIndex: CampaignMissionIndex,
  spawnCoord: SurveyGridCoord,
  preset: 'standard' | 'minimum_surviving',
  allowedPlans: CampaignChapterPlans
): CampaignRehearsalDetachmentUnit[] {
  const mk = (
    id: number,
    type: string,
    label: string,
    movementClass: CampaignMovementClass,
    hp: number,
    maxHp = hp
  ): CampaignRehearsalDetachmentUnit => ({
    id,
    type,
    label,
    movementClass,
    coord: spawnCoord,
    hp,
    maxHp,
    visionRadiusTiles: DEFAULT_UNIT_VISION_TILES,
    borrowed: !allowedPlans.units.includes(type),
  });

  if (preset === 'minimum_surviving') {
    switch (commandId) {
      case 'ironbloom':
        return [mk(101, 'droid', 'Last K-9 Striker', 'infantry', 60, 120)];
      case 'glassbone':
        return [mk(101, 'scout', 'Lone Refractor Delta-Bike', 'wheeled', 55, 110)];
      case 'chitin':
        return [mk(101, 'droid', 'Sole Mantis Stalker', 'infantry', 55, 110)];
      case 'aurelia':
        return [mk(101, 'skimmer', 'Single Valkyrie Skimmer', 'hover', 65, 130)];
      case 'rustborn':
        return [mk(101, 'scout', 'Single Mine-Road Tractor', 'wheeled', 60, 120)];
    }
  }

  if (chapterIndex === 1) {
    switch (commandId) {
      case 'ironbloom':
        return [
          mk(101, 'droid', 'K-9 Striker #1', 'infantry', 120),
          mk(102, 'droid', 'K-9 Striker #2', 'infantry', 120),
          mk(103, 'droid', 'K-9 Striker #3', 'infantry', 120),
          mk(104, 'scout', 'Cybertruck Search Rig', 'wheeled', 180),
        ];
      case 'glassbone':
        return [
          mk(101, 'scout', 'Yellow Delta-Bike', 'wheeled', 110),
          mk(102, 'scout', 'Blue Spare Delta-Bike', 'wheeled', 110),
        ];
      case 'chitin':
        return [
          mk(101, 'droid', 'Mantis Stalker #1', 'infantry', 110),
          mk(102, 'droid', 'Mantis Stalker #2', 'infantry', 110),
          mk(103, 'scout', 'Brood Runner', 'wheeled', 140),
        ];
      case 'aurelia':
        return [
          mk(101, 'skimmer', 'Valkyrie Skimmer #1', 'hover', 130),
          mk(102, 'skimmer', 'Valkyrie Skimmer #2', 'hover', 130),
          mk(103, 'droid', 'Shore Survey Escort', 'infantry', 100),
        ];
      case 'rustborn':
        return [
          mk(101, 'scout', 'Dune-Ripper Technical #1', 'wheeled', 130),
          mk(102, 'scout', 'Dune-Ripper Technical #2', 'wheeled', 130),
          mk(103, 'towrig', 'Salvage Tow Rig', 'tracked', 220),
        ];
    }
  }

  const baseUnits: CampaignRehearsalDetachmentUnit[] = [
    mk(101, 'droid', 'Squad Lead', 'infantry', 120),
    mk(102, 'droid', 'Flank Escort', 'infantry', 120),
  ];
  if (allowedPlans.units.includes('scout')) {
    baseUnits.push(mk(103, 'scout', 'Recon Vehicle', 'wheeled', 140));
  }
  if (allowedPlans.units.includes('tank')) {
    baseUnits.push(mk(104, 'tank', 'Armor Column', 'tracked', 260));
  }
  if (allowedPlans.units.includes('skimmer')) {
    baseUnits.push(mk(105, 'skimmer', 'Hover Recon', 'hover', 140));
  }
  return baseUnits;
}

function resolveForceConfig(
  request: CampaignRehearsalRequest,
  target: ResolvedRehearsalTarget,
  spawnCoord: SurveyGridCoord,
  allowedPlans: CampaignChapterPlans
): {
  readonly preset: CampaignRehearsalForcePresetId;
  readonly label: string;
  readonly units: readonly CampaignRehearsalDetachmentUnit[];
  readonly buildings: readonly CampaignRehearsalStructureSeed[];
  readonly credits: number;
  readonly alloy: number;
  readonly counters: Readonly<Record<string, number>>;
} {
  const raw = request.forcePreset ?? 'standard';
  if (typeof raw === 'string') {
    const preset: 'standard' | 'minimum_surviving' = raw === 'minimum_surviving' ? 'minimum_surviving' : 'standard';
    const units = buildDefaultDetachmentUnits(target.commandId, target.chapterIndex, spawnCoord, preset, allowedPlans);
    const scale = preset === 'minimum_surviving' ? 0.25 : 1;
    const buildings: CampaignRehearsalStructureSeed[] =
      target.basePreset !== 'none'
        ? [{ id: 1, type: 'yard', coord: spawnCoord, complete: true, visionRadiusTiles: DEFAULT_BUILDING_VISION_TILES }]
        : [];
    return {
      preset,
      label: preset === 'minimum_surviving' ? 'Minimum surviving force' : 'Standard chapter detachment',
      units,
      buildings,
      credits: Math.floor(target.startingCredits * scale),
      alloy: Math.floor(target.startingAlloy * scale),
      counters: {},
    };
  }

  const fallbackPreset: 'standard' | 'minimum_surviving' =
    raw.preset === 'minimum_surviving' ? 'minimum_surviving' : 'standard';
  const units =
    raw.units ??
    buildDefaultDetachmentUnits(target.commandId, target.chapterIndex, spawnCoord, fallbackPreset, allowedPlans);
  const buildings =
    raw.buildings ??
    (target.basePreset !== 'none'
      ? [{ id: 1, type: 'yard', coord: spawnCoord, complete: true, visionRadiusTiles: DEFAULT_BUILDING_VISION_TILES }]
      : []);
  return {
    preset: raw.preset,
    label: raw.label ?? (raw.preset === 'minimum_surviving' ? 'Minimum surviving force' : 'Custom detachment'),
    units,
    buildings,
    credits: raw.credits ?? target.startingCredits,
    alloy: raw.alloy ?? target.startingAlloy,
    counters: raw.counters ?? {},
  };
}

function buildStaticPropBlockMask(map: CampaignGameMap): Uint8Array {
  const blocked = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (const prop of map.props ?? []) {
    if (!prop || !isWalkBlockingProp(prop.type)) continue;
    const tileX = prop.tx ?? Math.floor(prop.x / TILE_SIZE);
    const tileZ = prop.tz ?? Math.floor(prop.z / TILE_SIZE);
    for (const tileIdx of blockingFootprintTiles(prop.type, tileX, tileZ, MAP_SIZE)) {
      blocked[tileIdx] = 1;
    }
  }
  return blocked;
}

function buildCombinedBlockedMask(
  map: CampaignGameMap,
  staticProps: Uint8Array,
  sealedRoutes: readonly SealedRouteEntry[]
): Uint8Array {
  const combined = new Uint8Array(staticProps);
  const { minTx, maxTx, minTz, maxTz } = map.campaign.playBounds;

  for (const route of sealedRoutes) {
    for (const crId of route.crossingIds) {
      const cr = map.campaign.crossings.find((c) => c.id === crId);
      if (!cr) continue;
      const rad = Math.max(1, Math.ceil(cr.widthTiles / 2) + 1);
      for (const pt of cr.tiles) {
        for (let dz = -rad; dz <= rad; dz++) {
          const tz = clamp(pt.tz + dz, minTz, maxTz);
          const row = tz * MAP_SIZE;
          for (let dx = -rad; dx <= rad; dx++) {
            const tx = clamp(pt.tx + dx, minTx, maxTx);
            combined[row + tx] = 1;
          }
        }
      }
    }
    for (const coord of route.coords) {
      const cell = map.campaign.cells[coord];
      if (!cell) continue;
      for (let tz = cell.rect.minTz; tz <= cell.rect.maxTz; tz++) {
        const row = tz * MAP_SIZE;
        for (let tx = cell.rect.minTx; tx <= cell.rect.maxTx; tx++) {
          combined[row + tx] = 1;
        }
      }
    }
  }
  return combined;
}

function resolveCoordTile(
  map: CampaignGameMap,
  coord: SurveyGridCoord,
  offset?: { readonly du?: number; readonly dv?: number }
): { readonly tx: number; readonly tz: number } {
  const cell = map.campaign.cells[coord];
  if (!cell) {
    return { tx: map.campaign.playBounds.minTx, tz: map.campaign.playBounds.minTz };
  }
  if (!offset) return cell.center;
  const w = cell.rect.maxTx - cell.rect.minTx;
  const h = cell.rect.maxTz - cell.rect.minTz;
  const u = clamp(0.5 + (offset.du ?? 0), 0.05, 0.95);
  const v = clamp(0.5 + (offset.dv ?? 0), 0.05, 0.95);
  return {
    tx: clamp(Math.round(cell.rect.minTx + u * w), cell.rect.minTx, cell.rect.maxTx),
    tz: clamp(Math.round(cell.rect.minTz + v * h), cell.rect.minTz, cell.rect.maxTz),
  };
}

function findCoordForTile(map: CampaignGameMap, tx: number, tz: number, fallback: SurveyGridCoord): SurveyGridCoord {
  for (const coord of SURVEY_GRID_COORDS) {
    const r = map.campaign.cells[coord].rect;
    if (tx >= r.minTx && tx <= r.maxTx && tz >= r.minTz && tz <= r.maxTz) {
      return coord;
    }
  }
  return fallback;
}

function stampVisionCircle(
  map: CampaignGameMap,
  cx: number,
  cz: number,
  radiusTiles: number,
  visibleMask: Uint8Array,
  exploredMask: Uint8Array
): void {
  const { minTx, maxTx, minTz, maxTz } = map.campaign.playBounds;
  const r = Math.max(1, Math.round(radiusTiles));
  const r2 = r * r;
  const x0 = Math.max(minTx, cx - r);
  const x1 = Math.min(maxTx, cx + r);
  const z0 = Math.max(minTz, cz - r);
  const z1 = Math.min(maxTz, cz + r);
  for (let tz = z0; tz <= z1; tz++) {
    const dz = tz - cz;
    const row = tz * MAP_SIZE;
    for (let tx = x0; tx <= x1; tx++) {
      const dx = tx - cx;
      if (dx * dx + dz * dz <= r2) {
        const idx = row + tx;
        visibleMask[idx] = 1;
        exploredMask[idx] = 1;
      }
    }
  }
}

function auditProposedChapterPlans(
  commandId: CampaignCommandId,
  allowedPlans: CampaignChapterPlans,
  borrowedUnitTypes: readonly string[],
  proposed: Partial<CampaignChapterPlans> | undefined,
  pushDiag: (d: CampaignRehearsalDiagnostic) => void
): { readonly unearnedPlansLeaked: readonly string[]; readonly factionRestrictionsRespected: boolean } {
  const leaked: string[] = [];
  let factionRestrictionsRespected = true;
  const borrowedSet = new Set(borrowedUnitTypes);

  const checkCategory = (items: readonly string[] | undefined, allowed: readonly string[], label: string): void => {
    if (!items) return;
    const allowedSet = new Set(allowed);
    for (const itemId of items) {
      const restrictedTo = CAMPAIGN_FACTION_RESTRICTIONS[itemId];
      if (restrictedTo && !restrictedTo.includes(commandId)) {
        factionRestrictionsRespected = false;
        leaked.push(`${label}:${itemId}`);
        pushDiag({
          code: 'FACTION_RESTRICTION_VIOLATION',
          severity: 'error',
          category: 'roster_integrity',
          targetId: itemId,
          message: `Proposed ${label} plan "${itemId}" is restricted to [${restrictedTo.join(', ')}] and disallowed for "${commandId}".`,
        });
        continue;
      }
      if (!allowedSet.has(itemId)) {
        leaked.push(`${label}:${itemId}`);
        if (label === 'unit' && borrowedSet.has(itemId)) {
          pushDiag({
            code: 'BORROWED_UNIT_UNLOCK_LEAK',
            severity: 'error',
            category: 'roster_integrity',
            targetId: itemId,
            message: `Borrowed field unit "${itemId}" leaked into producible chapter plans; borrowed units must never grant production.`,
          });
        } else {
          pushDiag({
            code: 'UNEARNED_PLAN_LEAKED',
            severity: 'error',
            category: 'roster_integrity',
            targetId: itemId,
            message: `Unearned ${label} plan "${itemId}" leaked into chapter roster for "${commandId}".`,
          });
        }
      }
    }
  };

  if (proposed) {
    if (proposed.maxYardTier !== undefined && proposed.maxYardTier > allowedPlans.maxYardTier) {
      leaked.push(`maxYardTier:${proposed.maxYardTier}`);
      pushDiag({
        code: 'UNEARNED_PLAN_LEAKED',
        severity: 'error',
        category: 'roster_integrity',
        targetId: 'maxYardTier',
        message: `Proposed maxYardTier ${proposed.maxYardTier} exceeds chapter cap ${allowedPlans.maxYardTier}.`,
      });
    }
    checkCategory(proposed.buildings, allowedPlans.buildings, 'building');
    checkCategory(proposed.units, allowedPlans.units, 'unit');
    checkCategory(proposed.research, allowedPlans.research, 'research');
    checkCategory(proposed.doctrines, allowedPlans.doctrines, 'doctrine');
    checkCategory(proposed.directives, allowedPlans.directives, 'directive');
    checkCategory(proposed.powers, allowedPlans.powers, 'power');
  }

  return { unearnedPlansLeaked: dedupe(leaked), factionRestrictionsRespected };
}

function evaluateProductionRequest(params: {
  readonly simTick: number;
  readonly category: CampaignRehearsalProductionCategory;
  readonly itemId: string;
  readonly commandId: CampaignCommandId;
  readonly allowedPlans: CampaignChapterPlans;
  readonly borrowedUnitTypes: readonly string[];
  readonly hasProductionBase: boolean;
}): CampaignRehearsalProductionAudit {
  const { simTick, category, itemId, commandId, allowedPlans, borrowedUnitTypes, hasProductionBase } = params;
  const restrictedTo = CAMPAIGN_FACTION_RESTRICTIONS[itemId];
  if (restrictedTo && !restrictedTo.includes(commandId)) {
    return { simTick, category, itemId, allowed: false, reason: 'denied_faction_restriction' };
  }

  const allowedList: readonly string[] =
    category === 'building'
      ? allowedPlans.buildings
      : category === 'unit'
        ? allowedPlans.units
        : category === 'research'
          ? allowedPlans.research
          : category === 'doctrine'
            ? allowedPlans.doctrines
            : category === 'directive'
              ? allowedPlans.directives
              : allowedPlans.powers;

  if (!allowedList.includes(itemId)) {
    const reason: CampaignRehearsalProductionDecisionReason =
      category === 'unit' && borrowedUnitTypes.includes(itemId)
        ? 'denied_borrowed_field_unit_only'
        : 'denied_future_chapter_plan';
    return { simTick, category, itemId, allowed: false, reason };
  }

  if (!hasProductionBase && (category === 'building' || category === 'unit' || category === 'research')) {
    return { simTick, category, itemId, allowed: false, reason: 'denied_no_production_base' };
  }

  return { simTick, category, itemId, allowed: true, reason: 'allowed_in_chapter_plans' };
}

function isWalkableDropTile(
  map: CampaignGameMap,
  tx: number,
  tz: number,
  recoveryClasses: readonly CampaignMovementClass[],
  blockedMask: Uint8Array
): boolean {
  if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) return false;
  const idx = tz * MAP_SIZE + tx;
  if (map.campaign.playableMask[idx] !== 1 || blockedMask[idx] !== 0) return false;
  const groundClasses = recoveryClasses.filter((cls) => cls === 'infantry' || cls === 'wheeled' || cls === 'tracked');
  if (groundClasses.length > 0) {
    return groundClasses.some((cls) => isTilePassableForClass(map, tx, tz, cls, blockedMask));
  }
  const nonAirClasses = recoveryClasses.filter((cls) => cls !== 'air');
  return nonAirClasses.some((cls) => isTilePassableForClass(map, tx, tz, cls, blockedMask));
}

function checkCarrierEligibility(
  parcel: MutableRehearsalParcel,
  unit: MutableRehearsalUnit,
  disallowedCoreCarriers: readonly string[]
): string | null {
  if (parcel.isCore) {
    if (unit.movementClass === 'air') {
      return `Core parcel "${parcel.id}" cannot be carried in an air troop seat ("${unit.type}").`;
    }
    if (disallowedCoreCarriers.includes(unit.type)) {
      return `Unit type "${unit.type}" is disallowed from carrying Singularity Core "${parcel.id}".`;
    }
  }
  if (parcel.requiresRoad && unit.movementClass === 'air') {
    return `Road-bound parcel "${parcel.id}" cannot cross gaps in an air troop seat ("${unit.type}").`;
  }
  return null;
}

/**
 * Runs a completely isolated, deterministic campaign rehearsal for any surveyed chapter.
 * Never reads or writes persistent player profiles, localStorage, or disk storage.
 */
export function runCampaignRehearsal(
  request: CampaignRehearsalRequest,
  options: RunCampaignRehearsalOptions = {}
): CampaignRehearsalReport {
  const catalog = options.catalog ?? CAMPAIGN_CATALOG;
  const seed = normalizeRehearsalSeed(request.seed);
  const difficulty: CampaignDifficultyId = request.difficulty ?? 'standard';
  const target = resolveRehearsalTarget(request, catalog);

  // Merge optional prior history into ephemeral initial state (never mutating player profiles)
  const prior = request.priorOutcomes;
  const injectedFlags: Record<string, boolean | string | number> = {
    ...(target.definition.initialState?.flags ?? {}),
    ...(request.historyFlags ?? {}),
  };
  if (prior?.homeVisitChoices) {
    for (const [visitId, choiceId] of Object.entries(prior.homeVisitChoices)) {
      injectedFlags[`home_visit:${visitId}`] = choiceId;
    }
  }
  const injectedPublicKnowledge = dedupe([
    ...(target.definition.initialState?.publicKnowledgeIds ?? []),
    ...(prior?.publicKnowledgeIds ?? []),
    ...(prior?.witnessedDiscoveryIds ?? []).map((id) => `discovery:${id}`),
    ...(prior?.archiveItemIds ?? []).map((id) => `archive:${id}`),
  ]);
  const initialPaidRewardIds = dedupe([...(prior?.paidRewardIds ?? [])]).sort();

  const resolvedMap = resolveRehearsalMapSpec(request, target, seed);
  const map = loadCampaignMap(resolvedMap.spec, { seed, strict: false });
  const mapValidation = validateCampaignMapLayout(map);
  const staticPropBlocked = buildStaticPropBlockMask(map);

  const primaryPlayerSpawn =
    map.campaign.factionSpawns.find((s) => s.role === 'player') ?? map.campaign.factionSpawns[0];
  const spawnCoord: SurveyGridCoord = primaryPlayerSpawn?.coord ?? 'C5';

  const allowedPlans = buildChapterPlansForMission(target.commandId, target.chapterIndex);
  const forceConfig = resolveForceConfig(request, target, spawnCoord, allowedPlans);
  const hasProductionBase = target.basePreset !== 'none' || forceConfig.buildings.length > 0;

  const mergedCounters: Record<string, number> = {
    ...(target.definition.initialState?.counters ?? {}),
    ...(prior?.counters ?? {}),
    ...forceConfig.counters,
  };

  const mergedDefinition: CampaignScenarioRuntimeDef = {
    ...target.definition,
    difficulty,
    initialState: {
      ...target.definition.initialState,
      roadState: {
        ...(target.definition.initialState?.roadState ?? {}),
        ...(prior?.roadState ?? {}),
      },
      civilianStates: {
        ...(target.definition.initialState?.civilianStates ?? {}),
        ...(prior?.civilianStates ?? {}),
      },
      attachedParcels: {
        ...(target.definition.initialState?.attachedParcels ?? {}),
        ...(prior?.attachedParcels ?? {}),
      },
      publicKnowledgeIds: injectedPublicKnowledge,
      dialogueLineVersions: {
        ...(target.definition.initialState?.dialogueLineVersions ?? {}),
        ...(prior?.dialogueLineVersions ?? {}),
      },
      flags: injectedFlags,
      counters: mergedCounters,
    },
  };

  const diagnostics: CampaignRehearsalDiagnostic[] = [];
  const seenDiagnosticKeys = new Set<string>();
  const pushDiag = (diag: CampaignRehearsalDiagnostic): void => {
    const key = `${diag.code}|${diag.targetId ?? ''}|${diag.coord ?? ''}|${diag.movementClass ?? ''}|${diag.simTick ?? ''}|${diag.message}`;
    if (seenDiagnosticKeys.has(key)) return;
    seenDiagnosticKeys.add(key);
    diagnostics.push(diag);
  };

  // 1. Pre-flight objective prerequisite & cycle checks
  const objectiveIds = new Set(mergedDefinition.objectives.map((o) => o.id));
  const objAdjacency = new Map<string, readonly string[]>();
  for (const obj of mergedDefinition.objectives) {
    objAdjacency.set(obj.id, obj.prerequisites ?? []);
    for (const prereq of obj.prerequisites ?? []) {
      if (!objectiveIds.has(prereq)) {
        pushDiag({
          code: 'BROKEN_OBJECTIVE_PREREQUISITE',
          severity: 'error',
          category: 'dead_end',
          targetId: obj.id,
          message: `Objective "${obj.id}" depends on missing prerequisite "${prereq}".`,
        });
      }
    }
  }
  for (const cycle of detectDependencyCycles(objAdjacency)) {
    pushDiag({
      code: 'PREREQUISITE_CYCLE',
      severity: 'error',
      category: 'dead_end',
      targetId: cycle[0],
      message: `Objective prerequisite cycle creates an uncompletable dead end: ${cycle.join(' -> ')}.`,
    });
  }

  // 2. Surface map validation issues directly into rehearsal diagnostics
  for (const issue of mapValidation.issues) {
    const mapped: { code: CampaignRehearsalDiagnosticCode; category: CampaignRehearsalDiagnosticCategory } =
      issue.code === 'INACCESSIBLE_MANDATORY_PICKUP'
        ? { code: 'DROP_UNREACHABLE', category: 'missing_drop' }
        : issue.code === 'UNREACHABLE_MANDATORY_TARGET'
          ? { code: 'UNREACHABLE_MANDATORY_OBJECTIVE', category: 'dead_end' }
          : { code: 'MAP_VALIDATION_FAILED', category: 'map_validation' };
    pushDiag({
      code: mapped.code,
      severity: 'error',
      category: mapped.category,
      ...(issue.targetId ? { targetId: issue.targetId } : {}),
      ...(issue.coord ? { coord: issue.coord } : {}),
      ...(issue.movementClass ? { movementClass: issue.movementClass } : {}),
      message: issue.message,
    });
  }

  // 3. Initialize ephemeral detachment units, parcels, visibility masks, and sealed routes
  const units: MutableRehearsalUnit[] = forceConfig.units.map((u) => {
    const pt = resolveCoordTile(map, u.coord, u.offset);
    const maxHp = Math.max(1, u.maxHp ?? u.hp ?? 100);
    const hp = clamp(u.hp ?? maxHp, 0, maxHp);
    const borrowed = Boolean(u.borrowed || !allowedPlans.units.includes(u.type));
    return {
      id: u.id,
      type: u.type,
      label: u.label ?? `${u.type}#${u.id}`,
      movementClass: u.movementClass,
      borrowed,
      startCoord: u.coord,
      coord: u.coord,
      tx: pt.tx,
      tz: pt.tz,
      hp,
      maxHp,
      alive: hp > 0,
      visionRadiusTiles: u.visionRadiusTiles ?? DEFAULT_UNIT_VISION_TILES,
      carryingParcelId: u.carryingParcelId ?? null,
    };
  });
  const unitById = new Map<number, MutableRehearsalUnit>(units.map((u) => [u.id, u]));

  const borrowedUnitTypes = dedupe(units.filter((u) => u.borrowed).map((u) => u.type)).sort();
  const rosterAudit = auditProposedChapterPlans(
    target.commandId,
    allowedPlans,
    borrowedUnitTypes,
    request.proposedChapterPlans,
    pushDiag
  );

  const disallowedCoreCarriers = catalog.ending.rules.disallowedCarrierTypes;
  const parcels = new Map<string, MutableRehearsalParcel>();
  const registerParcel = (spec: CampaignRehearsalParcelSpec, simTick: number): void => {
    const pt = resolveCoordTile(map, spec.coord, spec.offset);
    const recoveryClasses = spec.recoveryClasses ?? DEFAULT_RECOVERY_CLASSES;
    let status: CampaignRehearsalParcelReport['status'] = spec.absent ? 'missing' : 'on_map';
    let carrierUnitId: number | null = spec.carrierUnitId ?? null;

    if (spec.absent) {
      if (spec.mandatory) {
        pushDiag({
          code: 'MISSING_MANDATORY_DROP',
          severity: 'error',
          category: 'missing_drop',
          targetId: spec.id,
          coord: spec.coord,
          simTick,
          message: `Mandatory pickup "${spec.id}" (${spec.name}) is missing from cell ${spec.coord}.`,
        });
      }
    } else if (carrierUnitId !== null) {
      const carrier = unitById.get(carrierUnitId);
      const parcelRecord: MutableRehearsalParcel = {
        id: spec.id,
        name: spec.name,
        mandatory: spec.mandatory,
        requiresRoad: Boolean(spec.requiresRoad),
        isCore: Boolean(spec.isCore),
        recoveryClasses,
        status: 'carried',
        coord: carrier ? carrier.coord : spec.coord,
        tx: carrier ? carrier.tx : pt.tx,
        tz: carrier ? carrier.tz : pt.tz,
        carrierUnitId,
      };
      if (carrier) {
        const err = checkCarrierEligibility(parcelRecord, carrier, disallowedCoreCarriers);
        if (err) {
          pushDiag({
            code: 'DROP_CARRIER_INELIGIBLE',
            severity: 'error',
            category: 'missing_drop',
            targetId: spec.id,
            coord: carrier.coord,
            movementClass: carrier.movementClass,
            simTick,
            message: err,
          });
        }
        carrier.carryingParcelId = spec.id;
      }
      parcels.set(spec.id, parcelRecord);
      return;
    } else {
      const anyPassable = isWalkableDropTile(map, pt.tx, pt.tz, recoveryClasses, staticPropBlocked);
      if (!anyPassable) {
        status = 'stranded_unwalkable';
        if (spec.mandatory) {
          pushDiag({
            code: 'DROP_ON_UNWALKABLE_TILE',
            severity: 'error',
            category: 'missing_drop',
            targetId: spec.id,
            coord: spec.coord,
            simTick,
            message: `Mandatory drop "${spec.id}" (${spec.name}) sits on an unwalkable tile at ${spec.coord} (${pt.tx},${pt.tz}).`,
          });
        }
      }
    }

    parcels.set(spec.id, {
      id: spec.id,
      name: spec.name,
      mandatory: spec.mandatory,
      requiresRoad: Boolean(spec.requiresRoad),
      isCore: Boolean(spec.isCore),
      recoveryClasses,
      status,
      coord: spec.coord,
      tx: pt.tx,
      tz: pt.tz,
      carrierUnitId: null,
    });
  };

  for (const pSpec of request.parcels ?? []) {
    registerParcel(pSpec, 0);
  }
  for (const t of map.campaign.accessTargets) {
    if (t.kind === 'pickup' && t.mandatory && !parcels.has(t.id)) {
      registerParcel(
        {
          id: t.id,
          name: t.name,
          coord: t.coord,
          mandatory: true,
          recoveryClasses: t.requiredMovementClasses,
        },
        0
      );
    }
  }

  // 4. Check minimum / custom surviving force viability against mandatory targets & holds
  const startingClasses = new Set<CampaignMovementClass>(units.filter((u) => u.alive).map((u) => u.movementClass));
  const checkForceViability = (): void => {
    const aliveUnits = units.filter((u) => u.alive);
    if (aliveUnits.length === 0 && !hasProductionBase) {
      pushDiag({
        code: 'UNWINNABLE_MINIMUM_FORCE',
        severity: 'error',
        category: 'dead_end',
        simTick: 0,
        message: 'Detachment starts with zero live units and no production base.',
      });
      return;
    }
    if (!hasProductionBase) {
      for (const hold of mergedDefinition.holds ?? []) {
        const minReq = Math.max(1, hold.minFriendlyUnits ?? 1);
        if (minReq > aliveUnits.length) {
          pushDiag({
            code: 'UNWINNABLE_MINIMUM_FORCE',
            severity: 'error',
            category: 'dead_end',
            targetId: hold.id,
            coord: hold.coord,
            simTick: 0,
            message: `Hold "${hold.id}" at ${hold.coord} requires ${minReq} friendly units, but the force only has ${aliveUnits.length} with no production base.`,
          });
        }
      }
      for (const targetSpec of map.campaign.accessTargets) {
        if (!targetSpec.mandatory) continue;
        const idx = targetSpec.tz * MAP_SIZE + targetSpec.tx;
        const canAnyUnitReach = aliveUnits.some((u) => {
          const grid = computeMovementClassReachability(map, u.tx, u.tz, u.movementClass, staticPropBlocked);
          return grid[idx] === 1;
        });
        const mapHasAnyReachableClass = targetSpec.requiredMovementClasses.some((cls) => {
          if (!primaryPlayerSpawn) return false;
          const grid = computeMovementClassReachability(
            map,
            primaryPlayerSpawn.tx,
            primaryPlayerSpawn.tz,
            cls,
            staticPropBlocked
          );
          return grid[idx] === 1;
        });
        if (!canAnyUnitReach && mapHasAnyReachableClass) {
          pushDiag({
            code: 'UNWINNABLE_MINIMUM_FORCE',
            severity: 'error',
            category: 'dead_end',
            targetId: targetSpec.id,
            coord: targetSpec.coord,
            simTick: 0,
            message: `Mandatory ${targetSpec.kind} "${targetSpec.id}" at ${targetSpec.coord} cannot be reached by any surviving unit class [${[...startingClasses].join(', ')}] and no production base is available.`,
          });
        }
      }
    }
  };
  checkForceViability();

  // 5. Ephemeral visibility grid & simulation adapter
  const N = MAP_SIZE * MAP_SIZE;
  const visibleMask = new Uint8Array(N);
  const exploredMask = new Uint8Array(N);
  const briefingSurveyedCoords = dedupe(request.briefingSurveyedCoords ?? []);
  const briefingSurveyedSet = new Set<SurveyGridCoord>(briefingSurveyedCoords);

  const seedBriefingExplored = (): void => {
    for (const coord of briefingSurveyedCoords) {
      const cell = map.campaign.cells[coord];
      if (!cell) continue;
      exploredMask[cell.center.tz * MAP_SIZE + cell.center.tx] = 1;
    }
  };
  seedBriefingExplored();

  const recomputeVisibility = (): void => {
    visibleMask.fill(0);
    for (const u of units) {
      if (!u.alive) continue;
      stampVisionCircle(map, u.tx, u.tz, u.visionRadiusTiles, visibleMask, exploredMask);
    }
    for (const b of forceConfig.buildings) {
      const pt = resolveCoordTile(map, b.coord);
      stampVisionCircle(
        map,
        pt.tx,
        pt.tz,
        b.visionRadiusTiles ?? DEFAULT_BUILDING_VISION_TILES,
        visibleMask,
        exploredMask
      );
    }
  };
  recomputeVisibility();

  const isCellVisible = (coord: SurveyGridCoord): boolean => {
    const cell = map.campaign.cells[coord];
    if (!cell) return false;
    if (visibleMask[cell.center.tz * MAP_SIZE + cell.center.tx] === 1) return true;
    return units.some((u) => u.alive && u.coord === coord);
  };

  const isCellExplored = (coord: SurveyGridCoord): boolean => {
    const cell = map.campaign.cells[coord];
    if (!cell) return false;
    if (exploredMask[cell.center.tz * MAP_SIZE + cell.center.tx] === 1) return true;
    if (briefingSurveyedSet.has(coord)) return true;
    return units.some((u) => u.alive && u.coord === coord);
  };

  const simAdapter: CampaignSimAdapter = {
    tick: 0,
    time: 0,
    localTeam: 0,
    playerTeam: 0,
    gameOver: false,
    winner: null,
    winningTeam: null,
    winningAlliance: null,
    victoryReason: null,
    mutators: {},
    teams: [
      {
        id: 0,
        allianceTeam: 1,
        credits: forceConfig.credits,
        alloy: forceConfig.alloy,
        storageCap: Math.max(5000, forceConfig.credits + 2500),
        alloyStorageCap: Math.max(2500, forceConfig.alloy + 1500),
      },
    ],
    units: [],
    buildings: forceConfig.buildings.map((b) => {
      const pt = resolveCoordTile(map, b.coord);
      return {
        id: b.id,
        type: b.type,
        team: 0,
        hp: 500,
        x: (pt.tx + 0.5) * TILE_SIZE,
        z: (pt.tz + 0.5) * TILE_SIZE,
        buildProgress: b.complete === false ? 0.5 : 1,
      };
    }),
    fog: {
      isWorldVisible: (wx: number, wz: number) => {
        const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
        return visibleMask[tz * MAP_SIZE + tx] === 1;
      },
    },
  };

  const syncSimUnits = (): void => {
    simAdapter.units = units.map((u) => ({
      id: u.id,
      type: u.type,
      team: 0,
      hp: u.alive ? u.hp : 0,
      x: (u.tx + 0.5) * TILE_SIZE,
      z: (u.tz + 0.5) * TILE_SIZE,
    }));
  };
  syncSimUnits();

  // 6. Create isolated CampaignScenarioEngine
  const engine = new CampaignScenarioEngine(mergedDefinition, {
    seed,
    difficulty,
    initialPaidRewardIds,
    playerTeam: 0,
  });
  engine.enforceSuppressionOnSim(simAdapter);

  const sealedRoutes: SealedRouteEntry[] = [];
  let currentBlockedMask = staticPropBlocked;
  const rebuildBlockedMask = (): void => {
    currentBlockedMask = buildCombinedBlockedMask(map, staticPropBlocked, sealedRoutes);
  };

  const productionAudits: CampaignRehearsalProductionAudit[] = [];
  const witnessMeta = new Map<string, WitnessCheckMeta>();
  const blockedStealthAttempts: { discoveryId: string; coord: SurveyGridCoord; simTick: number }[] = [];
  let scansPerformed = 0;
  let retryCount = 0;
  let cleanRestartCount = 0;

  const cloneUnits = (): MutableRehearsalUnit[] => units.map((u) => ({ ...u }));
  const cloneParcels = (): MutableRehearsalParcel[] =>
    [...parcels.values()].map((p) => ({ ...p, recoveryClasses: [...p.recoveryClasses] }));
  const cloneSealedRoutes = (): SealedRouteEntry[] =>
    sealedRoutes.map((r) => ({ routeId: r.routeId, crossingIds: [...r.crossingIds], coords: [...r.coords] }));

  const initialHarnessSnapshot: HarnessCheckpointSnapshot = {
    units: cloneUnits(),
    parcels: cloneParcels(),
    sealedRoutes: cloneSealedRoutes(),
    exploredMask: new Uint8Array(exploredMask),
  };
  const checkpointHarnessMap = new Map<string, HarnessCheckpointSnapshot>();

  const snapshotHarness = (): HarnessCheckpointSnapshot => ({
    units: cloneUnits(),
    parcels: cloneParcels(),
    sealedRoutes: cloneSealedRoutes(),
    exploredMask: new Uint8Array(exploredMask),
  });

  const restoreHarnessSnapshot = (snap: HarnessCheckpointSnapshot): void => {
    units.length = 0;
    unitById.clear();
    for (const u of snap.units) {
      const copy: MutableRehearsalUnit = { ...u };
      units.push(copy);
      unitById.set(copy.id, copy);
    }
    parcels.clear();
    for (const p of snap.parcels) {
      parcels.set(p.id, { ...p, recoveryClasses: [...p.recoveryClasses] });
    }
    sealedRoutes.length = 0;
    for (const r of snap.sealedRoutes) {
      sealedRoutes.push({ routeId: r.routeId, crossingIds: [...r.crossingIds], coords: [...r.coords] });
    }
    exploredMask.set(snap.exploredMask);
    rebuildBlockedMask();
    recomputeVisibility();
    syncSimUnits();
  };

  engine.bus.subscribeKind('checkpoint.saved', (ev) => {
    checkpointHarnessMap.set(ev.payload.checkpointId, snapshotHarness());
  });
  engine.bus.subscribeKind('retry.restored_checkpoint', (ev) => {
    retryCount += 1;
    const harnessSnap = checkpointHarnessMap.get(ev.payload.checkpointId);
    if (harnessSnap) restoreHarnessSnapshot(harnessSnap);
  });
  engine.bus.subscribeKind('retry.clean_restart', () => {
    cleanRestartCount += 1;
    checkpointHarnessMap.clear();
    restoreHarnessSnapshot(initialHarnessSnapshot);
  });
  engine.bus.subscribeKind('discovery.witnessed', (ev) => {
    const cellVisible = isCellVisible(ev.payload.coord);
    const liveWitness =
      ev.payload.witnessUnitId !== undefined
        ? Boolean(unitById.get(ev.payload.witnessUnitId)?.alive)
        : units.some((u) => u.alive && (u.coord === ev.payload.coord || cellVisible));
    witnessMeta.set(ev.payload.discoveryId, {
      cellVisibleAtDiscovery: cellVisible,
      witnessVerified: liveWitness || cellVisible,
    });
  });

  const placeDroppedParcel = (parcel: MutableRehearsalParcel, tx: number, tz: number, simTick: number): void => {
    const clampedTx = clamp(Math.round(tx), 0, MAP_SIZE - 1);
    const clampedTz = clamp(Math.round(tz), 0, MAP_SIZE - 1);
    const coord = findCoordForTile(map, clampedTx, clampedTz, parcel.coord);
    parcel.carrierUnitId = null;
    parcel.tx = clampedTx;
    parcel.tz = clampedTz;
    parcel.coord = coord;

    const anyPassable = isWalkableDropTile(map, clampedTx, clampedTz, parcel.recoveryClasses, currentBlockedMask);
    if (!anyPassable) {
      parcel.status = 'stranded_unwalkable';
      if (parcel.mandatory) {
        pushDiag({
          code: 'DROP_ON_UNWALKABLE_TILE',
          severity: 'error',
          category: 'missing_drop',
          targetId: parcel.id,
          coord,
          simTick,
          message: `Mandatory parcel "${parcel.id}" (${parcel.name}) dropped on unwalkable tile at ${coord} (${clampedTx},${clampedTz}).`,
        });
      }
      return;
    }

    const dropIdx = clampedTz * MAP_SIZE + clampedTx;
    const aliveUnits = units.filter((u) => u.alive);
    const recoverableByLiveUnit = aliveUnits.some(
      (u) =>
        parcel.recoveryClasses.includes(u.movementClass) &&
        computeMovementClassReachability(map, u.tx, u.tz, u.movementClass, currentBlockedMask)[dropIdx] === 1
    );
    const recoverableFromBase =
      hasProductionBase &&
      primaryPlayerSpawn &&
      parcel.recoveryClasses.some(
        (cls) =>
          computeMovementClassReachability(map, primaryPlayerSpawn.tx, primaryPlayerSpawn.tz, cls, currentBlockedMask)[
            dropIdx
          ] === 1
      );

    if (!recoverableByLiveUnit && !recoverableFromBase) {
      parcel.status = 'unreachable';
      if (parcel.mandatory) {
        pushDiag({
          code: 'DROP_UNREACHABLE',
          severity: 'error',
          category: 'missing_drop',
          targetId: parcel.id,
          coord,
          simTick,
          message: `Dropped mandatory parcel "${parcel.id}" (${parcel.name}) at ${coord} is unreachable by any surviving recovery unit.`,
        });
      }
      return;
    }
    parcel.status = 'dropped';
  };

  const verifyRouteSealImpact = (routeId: string, simTick: number): void => {
    const aliveUnits = units.filter((u) => u.alive);
    const state = engine.serializeState();
    const reachByUnit = new Map<number, Uint8Array>();
    for (const u of aliveUnits) {
      reachByUnit.set(u.id, computeMovementClassReachability(map, u.tx, u.tz, u.movementClass, currentBlockedMask));
    }

    // Check incomplete primary objectives and mandatory targets
    for (const targetSpec of map.campaign.accessTargets) {
      if (!targetSpec.mandatory) continue;
      const linkedObj = state.objectives[targetSpec.id];
      if (linkedObj && linkedObj.status === 'completed') continue;
      if (targetSpec.kind === 'pickup') {
        const p = parcels.get(targetSpec.id);
        if (p && (p.status === 'carried' || p.status === 'delivered')) continue;
      }
      const targetIdx = targetSpec.tz * MAP_SIZE + targetSpec.tx;
      const wasReachableBeforeSeal = aliveUnits.some(
        (u) => computeMovementClassReachability(map, u.tx, u.tz, u.movementClass, staticPropBlocked)[targetIdx] === 1
      );
      if (!wasReachableBeforeSeal) continue;
      const reachableByAnyAlive = aliveUnits.some((u) => reachByUnit.get(u.id)?.[targetIdx] === 1);
      if (!reachableByAnyAlive && aliveUnits.length > 0) {
        pushDiag({
          code: 'SEALED_MANDATORY_ROUTE',
          severity: 'error',
          category: 'dead_end',
          targetId: targetSpec.id,
          coord: targetSpec.coord,
          simTick,
          message: `Route seal "${routeId}" disconnected mandatory ${targetSpec.kind} "${targetSpec.id}" at ${targetSpec.coord} from all surviving friendly units.`,
        });
      }
    }
  };

  const discoveryDefById = new Map((mergedDefinition.discoveries ?? []).map((d) => [d.id, d]));

  const detachParcelFromCarrier = (parcel: MutableRehearsalParcel): void => {
    if (parcel.carrierUnitId === null) return;
    const prevHolder = unitById.get(parcel.carrierUnitId);
    if (prevHolder && prevHolder.carryingParcelId === parcel.id) {
      prevHolder.carryingParcelId = null;
    }
    engine.setAttachedParcel(`unit_${parcel.carrierUnitId}`, null);
    parcel.carrierUnitId = null;
  };

  const applyRehearsalAction = (
    action: CampaignRehearsalActionDraft,
    simTick: number,
    outEngineCommands: CampaignCommand[],
    nextSynthSeq: () => number
  ): void => {
    const eventTick = simTick === 0 ? 0 : engine.simTick + 1;
    const timingForTick = { simTick: eventTick, simSec: roundMsToSec(eventTick * 50) };
    switch (action.kind) {
      case 'unit.move': {
        const payload = action.payload as CampaignRehearsalActionDraft<'unit.move'>['payload'];
        const unit = unitById.get(payload.unitId);
        if (!unit || !unit.alive) break;
        const targetPt =
          payload.tx !== undefined && payload.tz !== undefined
            ? { tx: clamp(Math.round(payload.tx), 0, MAP_SIZE - 1), tz: clamp(Math.round(payload.tz), 0, MAP_SIZE - 1) }
            : resolveCoordTile(map, payload.coord, payload.offset);
        const reachable = computeMovementClassReachability(
          map,
          unit.tx,
          unit.tz,
          unit.movementClass,
          currentBlockedMask
        );
        if (reachable[targetPt.tz * MAP_SIZE + targetPt.tx] !== 1) {
          break;
        }
        unit.tx = targetPt.tx;
        unit.tz = targetPt.tz;
        unit.coord = findCoordForTile(map, targetPt.tx, targetPt.tz, payload.coord);
        if (unit.carryingParcelId) {
          const carried = parcels.get(unit.carryingParcelId);
          if (carried) {
            carried.tx = unit.tx;
            carried.tz = unit.tz;
            carried.coord = unit.coord;
          }
        }
        recomputeVisibility();
        syncSimUnits();
        if (payload.witnessDiscoveryId) {
          const discDef = discoveryDefById.get(payload.witnessDiscoveryId);
          if (discDef?.stealthTarget && !payload.stealthRevealed) {
            blockedStealthAttempts.push({ discoveryId: payload.witnessDiscoveryId, coord: discDef.coord, simTick });
          }
          outEngineCommands.push({
            seq: nextSynthSeq(),
            simTick,
            kind: 'discovery.witness',
            payload: {
              discoveryId: payload.witnessDiscoveryId,
              witnessUnitId: unit.id,
              witnessLabel: unit.label,
              ...(payload.stealthRevealed !== undefined ? { stealthRevealed: payload.stealthRevealed } : {}),
            },
          });
        }
        break;
      }
      case 'unit.destroy': {
        const payload = action.payload as CampaignRehearsalActionDraft<'unit.destroy'>['payload'];
        const unit = unitById.get(payload.unitId);
        if (!unit || !unit.alive) break;
        unit.alive = false;
        unit.hp = 0;
        const parcelId = unit.carryingParcelId;
        unit.carryingParcelId = null;
        recomputeVisibility();
        syncSimUnits();
        if (parcelId) {
          const parcel = parcels.get(parcelId);
          engine.setAttachedParcel(`unit_${unit.id}`, null);
          if (parcel) {
            const dropPt =
              payload.dropTx !== undefined && payload.dropTz !== undefined
                ? { tx: payload.dropTx, tz: payload.dropTz }
                : payload.dropCoord
                  ? resolveCoordTile(map, payload.dropCoord)
                  : { tx: unit.tx, tz: unit.tz };
            placeDroppedParcel(parcel, dropPt.tx, dropPt.tz, simTick);
          }
        }
        break;
      }
      case 'parcel.spawn': {
        const payload = action.payload as CampaignRehearsalActionDraft<'parcel.spawn'>['payload'];
        registerParcel(payload.parcel, simTick);
        break;
      }
      case 'parcel.pickup': {
        const payload = action.payload as CampaignRehearsalActionDraft<'parcel.pickup'>['payload'];
        const parcel = parcels.get(payload.parcelId);
        const unit = unitById.get(payload.unitId);
        if (!parcel || !unit || !unit.alive) break;
        if (parcel.status === 'missing' || parcel.status === 'delivered') break;
        const err = checkCarrierEligibility(parcel, unit, disallowedCoreCarriers);
        if (err) {
          pushDiag({
            code: 'DROP_CARRIER_INELIGIBLE',
            severity: 'error',
            category: 'missing_drop',
            targetId: parcel.id,
            coord: unit.coord,
            movementClass: unit.movementClass,
            simTick,
            message: err,
          });
          break;
        }
        const reach = computeMovementClassReachability(map, unit.tx, unit.tz, unit.movementClass, currentBlockedMask);
        if (reach[parcel.tz * MAP_SIZE + parcel.tx] !== 1) {
          if (parcel.mandatory) {
            pushDiag({
              code: 'DROP_UNREACHABLE',
              severity: 'error',
              category: 'missing_drop',
              targetId: parcel.id,
              coord: parcel.coord,
              movementClass: unit.movementClass,
              simTick,
              message: `Unit "${unit.label}" (${unit.movementClass}) cannot reach mandatory pickup "${parcel.id}" at ${parcel.coord}.`,
            });
          }
          break;
        }
        parcel.status = 'carried';
        parcel.carrierUnitId = unit.id;
        parcel.tx = unit.tx;
        parcel.tz = unit.tz;
        parcel.coord = unit.coord;
        unit.carryingParcelId = parcel.id;
        engine.setAttachedParcel(`unit_${unit.id}`, parcel.id);
        break;
      }
      case 'parcel.drop': {
        const payload = action.payload as CampaignRehearsalActionDraft<'parcel.drop'>['payload'];
        const parcel = parcels.get(payload.parcelId);
        if (!parcel) break;
        detachParcelFromCarrier(parcel);
        const dropPt =
          payload.tx !== undefined && payload.tz !== undefined
            ? { tx: payload.tx, tz: payload.tz }
            : payload.coord
              ? resolveCoordTile(map, payload.coord)
              : { tx: parcel.tx, tz: parcel.tz };
        placeDroppedParcel(parcel, dropPt.tx, dropPt.tz, simTick);
        break;
      }
      case 'parcel.deliver': {
        const payload = action.payload as CampaignRehearsalActionDraft<'parcel.deliver'>['payload'];
        const parcel = parcels.get(payload.parcelId);
        if (!parcel || parcel.status === 'missing') break;
        detachParcelFromCarrier(parcel);
        const pt = resolveCoordTile(map, payload.coord);
        parcel.status = 'delivered';
        parcel.coord = payload.coord;
        parcel.tx = pt.tx;
        parcel.tz = pt.tz;
        break;
      }
      case 'parcel.destroy': {
        const payload = action.payload as CampaignRehearsalActionDraft<'parcel.destroy'>['payload'];
        const parcel = parcels.get(payload.parcelId);
        if (!parcel || parcel.status === 'delivered') break;
        detachParcelFromCarrier(parcel);
        parcel.status = 'missing';
        if (parcel.mandatory) {
          pushDiag({
            code: 'MISSING_MANDATORY_DROP',
            severity: 'error',
            category: 'missing_drop',
            targetId: parcel.id,
            coord: parcel.coord,
            simTick,
            message: `Mandatory pickup "${parcel.id}" (${parcel.name}) was destroyed or vanished (${payload.reason ?? 'missing_drop'}) without a recovery drop.`,
          });
        }
        break;
      }
      case 'route.seal': {
        const payload = action.payload as CampaignRehearsalActionDraft<'route.seal'>['payload'];
        sealedRoutes.push({
          routeId: payload.routeId,
          crossingIds: [...(payload.crossingIds ?? [])],
          coords: [...(payload.coords ?? [])],
        });
        rebuildBlockedMask();
        engine.setRoadState(payload.routeId, 'closed');
        engine.bus.publish(
          'scripted.route_changed',
          {
            routeId: payload.routeId,
            coords:
              payload.coords && payload.coords.length > 0
                ? payload.coords
                : dedupe(
                    (payload.crossingIds ?? []).flatMap((id) => {
                      const cr = map.campaign.crossings.find((c) => c.id === id);
                      return cr ? [cr.from, cr.to] : [];
                    })
                  ),
            state: 'collapsed',
            reason: payload.reason,
          },
          timingForTick
        );
        verifyRouteSealImpact(payload.routeId, simTick);
        break;
      }
      case 'route.open': {
        const payload = action.payload as CampaignRehearsalActionDraft<'route.open'>['payload'];
        for (let i = sealedRoutes.length - 1; i >= 0; i--) {
          if (sealedRoutes[i].routeId === payload.routeId) sealedRoutes.splice(i, 1);
        }
        rebuildBlockedMask();
        engine.setRoadState(payload.routeId, 'opened');
        engine.bus.publish(
          'scripted.route_changed',
          {
            routeId: payload.routeId,
            coords: payload.coords ?? [],
            state: 'opened',
            reason: payload.reason,
          },
          timingForTick
        );
        break;
      }
      case 'production.request': {
        const payload = action.payload as CampaignRehearsalActionDraft<'production.request'>['payload'];
        productionAudits.push(
          evaluateProductionRequest({
            simTick,
            category: payload.category,
            itemId: payload.itemId,
            commandId: target.commandId,
            allowedPlans,
            borrowedUnitTypes,
            hasProductionBase,
          })
        );
        break;
      }
      case 'visibility.scan': {
        const payload = action.payload as CampaignRehearsalActionDraft<'visibility.scan'>['payload'];
        const pt = resolveCoordTile(map, payload.coord);
        const radius = payload.radiusTiles ?? 6;
        // A scan reveals silhouettes into explored memory without substituting for a friendly unit witness.
        const tempVis = new Uint8Array(N);
        stampVisionCircle(map, pt.tx, pt.tz, radius, tempVis, exploredMask);
        scansPerformed += 1;
        break;
      }
    }
  };

  // 7. Sort and index all rehearsal steps deterministically
  const indexedSteps: IndexedStep[] = (request.steps ?? []).map((step, idx) => ({
    seq: idx + 1,
    simTick: Math.max(0, Math.floor(step.simTick)),
    priority: step.priority ?? 0,
    step,
  }));
  indexedSteps.sort((a, b) => {
    if (a.simTick !== b.simTick) return a.simTick - b.simTick;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.seq - b.seq;
  });

  const stepsByTick = new Map<number, IndexedStep[]>();
  let maxStepTick = 0;
  for (const entry of indexedSteps) {
    if (entry.simTick > maxStepTick) maxStepTick = entry.simTick;
    let bucket = stepsByTick.get(entry.simTick);
    if (!bucket) {
      bucket = [];
      stepsByTick.set(entry.simTick, bucket);
    }
    bucket.push(entry);
  }

  let synthSeqCounter = indexedSteps.length + 1000;
  const nextSynthSeq = (): number => {
    synthSeqCounter += 1;
    return synthSeqCounter;
  };

  const totalTicks = Math.max(0, Math.floor(request.totalTicks ?? Math.max(20, maxStepTick + 20)));

  const executeTickSteps = (tick: number): CampaignCommand[] => {
    const bucket = stepsByTick.get(tick);
    if (!bucket || bucket.length === 0) return [];
    const hasRetryOnTick = bucket.some(
      (e) => e.step.kind === 'retry.checkpoint' || e.step.kind === 'retry.clean_restart'
    );
    const engineCommands: CampaignCommand[] = [];
    for (const entry of bucket) {
      const step = entry.step;
      if (isRehearsalAction(step)) {
        if (engine.outcome !== 'running' && !hasRetryOnTick) continue;
        applyRehearsalAction(step, tick, engineCommands, nextSynthSeq);
        continue;
      }
      const cmd = step as AnyCampaignCommandDraft;
      if (cmd.kind === 'discovery.witness') {
        const discDef = discoveryDefById.get(cmd.payload.discoveryId);
        if (discDef?.stealthTarget && !cmd.payload.stealthRevealed) {
          blockedStealthAttempts.push({ discoveryId: cmd.payload.discoveryId, coord: discDef.coord, simTick: tick });
        }
      }
      engineCommands.push({
        seq: entry.seq,
        simTick: entry.simTick,
        ...(entry.priority !== 0 ? { priority: entry.priority } : {}),
        kind: cmd.kind,
        payload: cmd.payload,
      } as CampaignCommand);
    }
    return engineCommands;
  };

  // Tick 0 evaluation
  const tickZeroEngineCmds = executeTickSteps(0);
  if (tickZeroEngineCmds.length > 0) {
    engine.evaluateTickZero(tickZeroEngineCmds);
  }

  // Execute deterministic 20 Hz ticks
  for (let tick = 1; tick <= totalTicks; tick++) {
    simAdapter.tick = tick;
    simAdapter.time = tick * CAMPAIGN_SIM_DT;
    const dueEngineCmds = executeTickSteps(tick);
    engine.step(CAMPAIGN_SIM_DT, dueEngineCmds.length > 0 ? dueEngineCmds : undefined);
  }

  // 8. Collect final state, event logs, and post-run diagnostics
  const finalState = engine.serializeState();
  const eventLog = engine.bus.exportLog();
  const orderedEventLog: readonly CampaignEvent[] = eventLog.events;
  const runtimeEvents = engine.getRuntimeEvents();

  // Verify every event envelope is valid and strictly ordered
  for (let i = 0; i < orderedEventLog.length; i++) {
    const ev = orderedEventLog[i];
    if (!isValidCampaignEventEnvelope(ev as unknown)) {
      pushDiag({
        code: 'INVALID_REHEARSAL_TARGET',
        severity: 'error',
        category: 'scenario_contract',
        targetId: ev.id,
        simTick: ev.simTick,
        message: `Invalid campaign event envelope at index ${i} (${ev.id}).`,
      });
    }
  }

  // Post-run dead-end checks
  for (const objDef of mergedDefinition.objectives) {
    const objState = finalState.objectives[objDef.id];
    if (!objState) continue;
    if (objDef.priority === 'primary' && objState.status === 'pending') {
      const failedPrereq = (objDef.prerequisites ?? []).find((pid) => finalState.objectives[pid]?.status === 'failed');
      if (failedPrereq) {
        pushDiag({
          code: 'BROKEN_OBJECTIVE_PREREQUISITE',
          severity: 'error',
          category: 'dead_end',
          targetId: objDef.id,
          message: `Primary objective "${objDef.id}" is permanently blocked because prerequisite "${failedPrereq}" failed.`,
        });
      }
    }
  }

  const aliveUnitsFinal = units.filter((u) => u.alive);
  if (finalState.outcome === 'running') {
    const incompletePrimaries = mergedDefinition.objectives.filter(
      (o) => o.priority === 'primary' && finalState.objectives[o.id]?.status !== 'completed'
    );
    if (incompletePrimaries.length > 0) {
      if (aliveUnitsFinal.length === 0 && !hasProductionBase) {
        pushDiag({
          code: 'UNRECOVERABLE_OBJECTIVE',
          severity: 'error',
          category: 'dead_end',
          targetId: incompletePrimaries[0].id,
          message: `Primary objective "${incompletePrimaries[0].id}" is unrecoverable: zero surviving units and no production base.`,
        });
      } else {
        pushDiag({
          code: 'STALLED_WITHOUT_OUTCOME',
          severity: 'warning',
          category: 'dead_end',
          targetId: incompletePrimaries[0].id,
          message: `Rehearsal ended at tick ${finalState.simTick} while still running with ${incompletePrimaries.length} incomplete primary objective(s).`,
        });
      }
    }
  }

  // 9. Build reachableObjectives report (map targets + scenario objectives)
  const reachCache = new Map<string, Uint8Array>();
  const getReach = (tx: number, tz: number, cls: CampaignMovementClass): Uint8Array => {
    const key = `${tx},${tz}:${cls}`;
    let grid = reachCache.get(key);
    if (!grid) {
      grid = computeMovementClassReachability(map, tx, tz, cls, currentBlockedMask);
      reachCache.set(key, grid);
    }
    return grid;
  };

  const originTx = primaryPlayerSpawn?.tx ?? resolveCoordTile(map, spawnCoord).tx;
  const originTz = primaryPlayerSpawn?.tz ?? resolveCoordTile(map, spawnCoord).tz;
  const activeForceClasses = dedupe(units.map((u) => u.movementClass));

  const reachableObjectives: CampaignRehearsalObjectiveReachability[] = [];
  const coveredIds = new Set<string>();

  for (const targetSpec of map.campaign.accessTargets) {
    coveredIds.add(targetSpec.id);
    const targetIdx = targetSpec.tz * MAP_SIZE + targetSpec.tx;
    const reachableByClass: Record<string, boolean> = {};
    for (const cls of targetSpec.requiredMovementClasses) {
      reachableByClass[cls] = getReach(originTx, originTz, cls)[targetIdx] === 1;
    }
    const reachable = targetSpec.requiredMovementClasses.every((cls) => reachableByClass[cls]);
    const reachableByForce = activeForceClasses.some((cls) => getReach(originTx, originTz, cls)[targetIdx] === 1);
    const linkedObj = finalState.objectives[targetSpec.id];
    reachableObjectives.push({
      id: targetSpec.id,
      title: targetSpec.name,
      kind: targetSpec.kind,
      priority: targetSpec.mandatory ? 'primary' : 'optional',
      mandatory: targetSpec.mandatory,
      coords: [targetSpec.coord],
      requiredMovementClasses: targetSpec.requiredMovementClasses,
      reachableByClass,
      reachableByForce,
      reachable,
      blockedCoords: reachable ? [] : [targetSpec.coord],
      finalStatus: linkedObj ? linkedObj.status : 'n/a',
    });
  }

  for (const objDef of mergedDefinition.objectives) {
    if (coveredIds.has(objDef.id)) continue;
    const coords = objDef.targetCoords ?? [];
    const reqClasses: readonly CampaignMovementClass[] =
      activeForceClasses.length > 0 ? activeForceClasses : ['infantry'];
    const reachableByClass: Record<string, boolean> = {};
    const blockedCoords: SurveyGridCoord[] = [];
    for (const cls of reqClasses) {
      let ok = true;
      for (const coord of coords) {
        const pt = resolveCoordTile(map, coord);
        if (getReach(originTx, originTz, cls)[pt.tz * MAP_SIZE + pt.tx] !== 1) {
          ok = false;
          if (!blockedCoords.includes(coord)) blockedCoords.push(coord);
        }
      }
      reachableByClass[cls] = ok;
    }
    const reachable = coords.length === 0 || reqClasses.some((cls) => reachableByClass[cls]);
    reachableObjectives.push({
      id: objDef.id,
      title: objDef.title,
      kind: objectiveKindToTargetKind(objDef.kind),
      priority: objDef.priority,
      mandatory: objDef.priority === 'primary',
      coords,
      requiredMovementClasses: reqClasses,
      reachableByClass,
      reachableByForce: reachable,
      reachable,
      blockedCoords,
      finalStatus: finalState.objectives[objDef.id]?.status ?? 'n/a',
    });
  }

  // 10. Build visibility summary
  const { minTx, maxTx, minTz, maxTz } = map.campaign.playBounds;
  let totalPlayableTiles = 0;
  let exploredTiles = 0;
  let currentlyVisibleTiles = 0;
  for (let tz = minTz; tz <= maxTz; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = minTx; tx <= maxTx; tx++) {
      const idx = row + tx;
      if (map.campaign.playableMask[idx] !== 1) continue;
      totalPlayableTiles += 1;
      if (exploredMask[idx] === 1) exploredTiles += 1;
      if (visibleMask[idx] === 1) currentlyVisibleTiles += 1;
    }
  }

  const exploredCells: SurveyGridCoord[] = [];
  const currentlyVisibleCells: SurveyGridCoord[] = [];
  const rememberedOnlyCells: SurveyGridCoord[] = [];
  const unexploredCells: SurveyGridCoord[] = [];
  const landmarks: CampaignRehearsalLandmarkVisibility[] = [];

  for (const coord of SURVEY_GRID_COORDS) {
    const cell = map.campaign.cells[coord];
    const vis = isCellVisible(coord);
    const exp = isCellExplored(coord);
    const rem = exp && !vis;
    if (exp) exploredCells.push(coord);
    else unexploredCells.push(coord);
    if (vis) currentlyVisibleCells.push(coord);
    if (rem) rememberedOnlyCells.push(coord);
    landmarks.push({
      coord,
      name: cell.name,
      explored: exp,
      currentlyVisible: vis,
      rememberedOnly: rem,
      surveyedInBriefing: briefingSurveyedSet.has(coord),
    });
  }

  const witnessGatedDiscoveries: CampaignRehearsalWitnessRecord[] = (mergedDefinition.discoveries ?? []).map((def) => {
    const st = finalState.discoveries[def.id];
    const meta = witnessMeta.get(def.id);
    return {
      discoveryId: def.id,
      coord: def.coord,
      title: def.title,
      discovered: Boolean(st?.discovered),
      orderIndex: st?.orderIndex ?? null,
      witnessUnitId: st?.witnessUnitId ?? null,
      witnessLabel: st?.witnessLabel ?? null,
      stealthTarget: Boolean(def.stealthTarget),
      requiresFriendlyWitness: def.requiresFriendlyWitness !== false,
      witnessVerified: Boolean(st?.discovered && (meta?.witnessVerified ?? st?.witnessUnitId !== null)),
      cellVisibleAtDiscovery: Boolean(meta?.cellVisibleAtDiscovery),
    };
  });

  // 11. Build rewards report & verify zero duplicate payouts
  const grantedRewards: CampaignRehearsalRewardRecord[] = [];
  const rewardPayCounts = new Map<string, number>();
  for (const ev of orderedEventLog) {
    if (ev.kind === 'reward.side_job_paid') {
      const id = ev.payload.rewardId;
      rewardPayCounts.set(id, (rewardPayCounts.get(id) ?? 0) + 1);
      grantedRewards.push({
        rewardId: id,
        summary: ev.payload.rewardSummary,
        source: 'side_job',
        simTick: ev.simTick,
        credits: 0,
        alloy: 0,
        heldAtDepotOverflow: false,
        sideJobId: ev.payload.sideJobId,
      });
    } else if (ev.kind === 'reward.field_grant_delivered') {
      const id = ev.payload.grantId;
      const existing = grantedRewards.find((r) => r.rewardId === id && r.simTick === ev.simTick);
      if (existing) {
        grantedRewards[grantedRewards.indexOf(existing)] = {
          ...existing,
          credits: ev.payload.credits,
          alloy: ev.payload.alloy,
          heldAtDepotOverflow: ev.payload.heldAtDepotOverflow,
          ...(ev.payload.prepaidStructure ? { prepaidStructure: ev.payload.prepaidStructure } : {}),
        };
      } else {
        rewardPayCounts.set(id, (rewardPayCounts.get(id) ?? 0) + 1);
        grantedRewards.push({
          rewardId: id,
          summary: id,
          source: 'field_grant',
          simTick: ev.simTick,
          credits: ev.payload.credits,
          alloy: ev.payload.alloy,
          heldAtDepotOverflow: ev.payload.heldAtDepotOverflow,
          ...(ev.payload.prepaidStructure ? { prepaidStructure: ev.payload.prepaidStructure } : {}),
        });
      }
    }
  }

  let doublePayoutViolations = 0;
  for (const [rewardId, count] of rewardPayCounts.entries()) {
    if (count > 1) {
      doublePayoutViolations += 1;
      pushDiag({
        code: 'DUPLICATE_REWARD_PAYOUT',
        severity: 'error',
        category: 'reward_integrity',
        targetId: rewardId,
        message: `One-time reward "${rewardId}" was paid ${count} times during rehearsal.`,
      });
    }
  }

  const blockedDuplicates = runtimeEvents
    .filter((ev) => ev.kind === 'reward.blocked_duplicate')
    .map((ev) => ({
      rewardId: ev.payload.rewardId,
      source: ev.payload.source,
      simTick: ev.simTick,
    }));

  // 12. Build chapter roster integrity report
  const borrowedUnitsGrantNoProduction = borrowedUnitTypes.every(
    (unitType) =>
      !allowedPlans.units.includes(unitType) &&
      !productionAudits.some((a) => a.category === 'unit' && a.itemId === unitType && a.allowed)
  );
  const chapterRoster: CampaignRehearsalChapterRosterReport = {
    commandId: target.commandId,
    chapterIndex: target.chapterIndex,
    maxYardTier: allowedPlans.maxYardTier,
    hasProductionBase,
    allowedPlans,
    borrowedUnitTypes,
    borrowedUnitsGrantNoProduction,
    factionRestrictionsRespected: rosterAudit.factionRestrictionsRespected,
    unearnedPlansLeaked: rosterAudit.unearnedPlansLeaked,
    productionRequests: productionAudits,
    intact:
      borrowedUnitsGrantNoProduction &&
      rosterAudit.factionRestrictionsRespected &&
      rosterAudit.unearnedPlansLeaked.length === 0,
  };

  // 13. Diagnostics summary
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const missingDropCount = diagnostics.filter((d) => d.category === 'missing_drop').length;
  const deadEndCount = diagnostics.filter((d) => d.category === 'dead_end' && d.severity === 'error').length;
  const mapIssueCount = mapValidation.issues.length;
  const rosterViolationCount = diagnostics.filter((d) => d.category === 'roster_integrity').length;

  const team0 = simAdapter.teams[0];
  const parcelReports: CampaignRehearsalParcelReport[] = [...parcels.values()].map((p) => ({
    id: p.id,
    name: p.name,
    mandatory: p.mandatory,
    status: p.status,
    coord: p.coord,
    tx: p.tx,
    tz: p.tz,
    carrierUnitId: p.carrierUnitId,
  }));

  const reportWithoutHash: Omit<CampaignRehearsalReport, 'reportHash'> = {
    schemaVersion: CAMPAIGN_REHEARSAL_SCHEMA_VERSION,
    rehearsalId: request.id ?? `rehearsal:${target.scenarioId}:s${seed}:${difficulty}`,
    label: target.label,
    targetKind: target.targetKind,
    scenarioId: target.scenarioId,
    commandId: target.commandId,
    chapterIndex: target.chapterIndex,
    mapId: map.id,
    mapSource: resolvedMap.source,
    seed,
    difficulty,
    outcome: finalState.outcome,
    outcomeReason: finalState.outcomeReason,
    finalTick: finalState.simTick,
    elapsedBattleTimeMs: finalState.sceneMs,
    elapsedBattleTimeSec: roundMsToSec(finalState.sceneMs),
    pausedBriefingMs: finalState.briefingPausedMs,
    pausedBriefingSec: roundMsToSec(finalState.briefingPausedMs),
    totalSimTimeMs: finalState.simMs,
    briefingPauseCount: finalState.briefingPauseCount,
    orderedEventLog,
    eventLog,
    runtimeEvents,
    reachableObjectives,
    visibilitySummary: {
      totalPlayableTiles,
      exploredTiles,
      currentlyVisibleTiles,
      exploredCoverageRatio:
        totalPlayableTiles > 0 ? Math.round((exploredTiles / totalPlayableTiles) * 10000) / 10000 : 0,
      visibleCoverageRatio:
        totalPlayableTiles > 0 ? Math.round((currentlyVisibleTiles / totalPlayableTiles) * 10000) / 10000 : 0,
      exploredCells,
      currentlyVisibleCells,
      rememberedOnlyCells,
      unexploredCells,
      briefingSurveyedCoords,
      landmarks,
      witnessGatedDiscoveries,
      blockedStealthAttempts,
      scansPerformed,
    },
    rewards: {
      initialPaidRewardIds,
      granted: grantedRewards,
      blockedDuplicates,
      finalPaidRewardIds: finalState.paidRewardIds,
      pendingDepotDeliveries: finalState.pendingDepotDeliveries,
      doublePayoutViolations,
    },
    chapterRoster,
    forceSummary: {
      preset: forceConfig.preset,
      label: forceConfig.label,
      startingUnitCount: units.length,
      survivingUnitCount: aliveUnitsFinal.length,
      borrowedUnitCount: units.filter((u) => u.borrowed).length,
      movementClasses: activeForceClasses,
      startingCredits: forceConfig.credits,
      startingAlloy: forceConfig.alloy,
      endingCredits: team0?.credits ?? forceConfig.credits,
      endingAlloy: team0?.alloy ?? forceConfig.alloy,
      units: units.map((u) => ({
        id: u.id,
        type: u.type,
        label: u.label,
        movementClass: u.movementClass,
        borrowed: u.borrowed,
        alive: u.alive,
        startCoord: u.startCoord,
        finalCoord: u.coord,
        carryingParcelId: u.carryingParcelId,
      })),
    },
    parcels: parcelReports,
    checkpoints: {
      savedCount: finalState.checkpoints.length,
      retryCount,
      cleanRestartCount,
      finalAttemptNumber: finalState.attemptNumber,
      checkpointIds: finalState.checkpoints.map((cp) => cp.checkpointId),
      snapshots: finalState.checkpoints,
    },
    mapValidation,
    diagnostics: {
      hasErrors: errorCount > 0,
      errorCount,
      warningCount,
      missingDropCount,
      deadEndCount,
      mapIssueCount,
      rosterViolationCount,
      items: diagnostics,
    },
    profileIsolation: {
      isolated: true,
      persistentWrites: 0,
      storageTouched: false,
      historyInjected:
        Object.keys(request.historyFlags ?? {}).length > 0 || Boolean(prior && Object.keys(prior).length > 0),
      injectedHistoryFlags: { ...(request.historyFlags ?? {}) },
      injectedPriorMissions: [...(prior?.completedMissionIds ?? [])],
    },
    state: finalState,
    stateHash: engine.computeStateHash(),
  };

  return {
    ...reportWithoutHash,
    reportHash: computeCanonicalHash(reportWithoutHash),
  };
}

export function verifyRehearsalSampleExpectations(
  sample: CampaignRehearsalSampleFixture,
  report: CampaignRehearsalReport
): CampaignRehearsalSampleVerification {
  const failures: string[] = [];
  const exp = sample.expectations;

  if (report.outcome !== exp.expectedOutcome) {
    failures.push(
      `Expected outcome "${exp.expectedOutcome}", got "${report.outcome}" (${report.outcomeReason ?? 'none'}).`
    );
  }
  if (report.diagnostics.hasErrors !== exp.expectErrors) {
    failures.push(
      `Expected diagnostics.hasErrors=${String(exp.expectErrors)}, got ${String(report.diagnostics.hasErrors)} (${report.diagnostics.items.map((d) => d.code).join(', ') || 'none'}).`
    );
  }
  const presentCodes = new Set(report.diagnostics.items.map((d) => d.code));
  for (const code of exp.requiredDiagnosticCodes ?? []) {
    if (!presentCodes.has(code)) {
      failures.push(`Missing required diagnostic code "${code}".`);
    }
  }
  for (const code of exp.forbiddenDiagnosticCodes ?? []) {
    if (presentCodes.has(code)) {
      failures.push(`Encountered forbidden diagnostic code "${code}".`);
    }
  }
  if (exp.requireChapterRosterIntact && !report.chapterRoster.intact) {
    failures.push('Expected chapter production unlock rules to remain intact.');
  }
  if (exp.minRetryCount !== undefined && report.checkpoints.retryCount < exp.minRetryCount) {
    failures.push(`Expected at least ${exp.minRetryCount} checkpoint retry(s), got ${report.checkpoints.retryCount}.`);
  }
  if (
    exp.minBlockedDuplicateRewards !== undefined &&
    report.rewards.blockedDuplicates.length < exp.minBlockedDuplicateRewards
  ) {
    failures.push(
      `Expected at least ${exp.minBlockedDuplicateRewards} blocked duplicate reward(s), got ${report.rewards.blockedDuplicates.length}.`
    );
  }
  if (exp.minPausedBriefingMs !== undefined && report.pausedBriefingMs < exp.minPausedBriefingMs) {
    failures.push(`Expected pausedBriefingMs >= ${exp.minPausedBriefingMs}, got ${report.pausedBriefingMs}.`);
  }

  return {
    sampleId: sample.id,
    passed: failures.length === 0,
    failures,
    report,
  };
}

/**
 * Formats a concise, mission-owner-friendly plain-text rehearsal report summary.
 */
export function formatRehearsalReportText(report: CampaignRehearsalReport): string {
  const lines: string[] = [
    `=== Campaign Rehearsal: ${report.label} (${report.rehearsalId}) ===`,
    `Command: ${report.commandId} · Chapter ${report.chapterIndex} (${report.targetKind}) · Map: ${report.mapId} [${report.mapSource}]`,
    `Seed: ${report.seed} · Difficulty: ${report.difficulty} · Force: ${report.forceSummary.preset} (${report.forceSummary.survivingUnitCount}/${report.forceSummary.startingUnitCount} alive, ${report.forceSummary.borrowedUnitCount} borrowed)`,
    `Outcome: ${report.outcome.toUpperCase()}${report.outcomeReason ? ` (${report.outcomeReason})` : ''} · Ticks: ${report.finalTick}`,
    `Clock: battle=${report.elapsedBattleTimeSec}s (${report.elapsedBattleTimeMs}ms) | briefing_paused=${report.pausedBriefingSec}s (${report.pausedBriefingMs}ms, ${report.briefingPauseCount} pauses)`,
    `Events: ${report.orderedEventLog.length} campaign events, ${report.runtimeEvents.length} runtime events · Checkpoints: ${report.checkpoints.savedCount} saved, ${report.checkpoints.retryCount} retries`,
    `Visibility: ${report.visibilitySummary.exploredCells.length}/25 explored, ${report.visibilitySummary.currentlyVisibleCells.length}/25 visible, ${report.visibilitySummary.rememberedOnlyCells.length}/25 remembered, ${report.visibilitySummary.witnessGatedDiscoveries.filter((w) => w.discovered).length}/${report.visibilitySummary.witnessGatedDiscoveries.length} discoveries witnessed`,
    `Rewards: ${report.rewards.granted.length} granted, ${report.rewards.blockedDuplicates.length} duplicate payouts blocked, ${report.rewards.doublePayoutViolations} violations`,
    `Chapter Roster: ${report.chapterRoster.intact ? 'INTACT' : 'VIOLATION'} (maxYardTier=${report.chapterRoster.maxYardTier}, borrowed=[${report.chapterRoster.borrowedUnitTypes.join(', ')}], productionChecks=${report.chapterRoster.productionRequests.length})`,
    `Profile Isolation: isolated=${String(report.profileIsolation.isolated)}, persistentWrites=${report.profileIsolation.persistentWrites}, storageTouched=${String(report.profileIsolation.storageTouched)}`,
  ];

  const reachableCount = report.reachableObjectives.filter((r) => r.reachable).length;
  lines.push(`Reachable Objectives/Targets: ${reachableCount}/${report.reachableObjectives.length}`);
  for (const obj of report.reachableObjectives) {
    lines.push(
      `  - [${obj.reachable ? 'OK' : 'BLOCKED'}] ${obj.id} (${obj.kind}, ${obj.mandatory ? 'mandatory' : 'optional'}) @ ${obj.coords.join(',') || '-'} status=${obj.finalStatus}`
    );
  }

  lines.push(
    `Diagnostics: errors=${report.diagnostics.errorCount} (missingDrops=${report.diagnostics.missingDropCount}, deadEnds=${report.diagnostics.deadEndCount}, mapIssues=${report.diagnostics.mapIssueCount}), warnings=${report.diagnostics.warningCount}`
  );
  for (const diag of report.diagnostics.items) {
    lines.push(
      `  - [${diag.severity.toUpperCase()}][${diag.category}] ${diag.code}${diag.coord ? ` @ ${diag.coord}` : ''}: ${diag.message}`
    );
  }

  lines.push(`Hashes: state=${report.stateHash} report=${report.reportHash}`);
  return lines.join('\n');
}

export function buildCompactRehearsalJsonSummary(report: CampaignRehearsalReport): Record<string, unknown> {
  return {
    rehearsalId: report.rehearsalId,
    scenarioId: report.scenarioId,
    commandId: report.commandId,
    chapterIndex: report.chapterIndex,
    mapId: report.mapId,
    seed: report.seed,
    difficulty: report.difficulty,
    forcePreset: report.forceSummary.preset,
    outcome: report.outcome,
    outcomeReason: report.outcomeReason,
    elapsedBattleTimeMs: report.elapsedBattleTimeMs,
    pausedBriefingMs: report.pausedBriefingMs,
    orderedEventCount: report.orderedEventLog.length,
    reachableObjectives: report.reachableObjectives.map((r) => ({
      id: r.id,
      kind: r.kind,
      mandatory: r.mandatory,
      reachable: r.reachable,
      finalStatus: r.finalStatus,
    })),
    visibility: {
      exploredCells: report.visibilitySummary.exploredCells.length,
      currentlyVisibleCells: report.visibilitySummary.currentlyVisibleCells.length,
      rememberedOnlyCells: report.visibilitySummary.rememberedOnlyCells.length,
      witnessedDiscoveries: report.visibilitySummary.witnessGatedDiscoveries.filter((w) => w.discovered).length,
    },
    rewards: {
      granted: report.rewards.granted.map((r) => r.rewardId),
      blockedDuplicates: report.rewards.blockedDuplicates.map((b) => b.rewardId),
      doublePayoutViolations: report.rewards.doublePayoutViolations,
    },
    chapterRosterIntact: report.chapterRoster.intact,
    profilePersistentWrites: report.profileIsolation.persistentWrites,
    diagnostics: report.diagnostics.items.map((d) => ({
      code: d.code,
      severity: d.severity,
      category: d.category,
      coord: d.coord,
      targetId: d.targetId,
    })),
    stateHash: report.stateHash,
    reportHash: report.reportHash,
  };
}
