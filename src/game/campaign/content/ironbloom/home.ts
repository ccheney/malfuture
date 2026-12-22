/**
 * Ironbloom Home — "The time office" (Issue #351).
 * Source sheet: docs/campaign/operations/ironbloom/home.md
 *
 * Composes `#342` walkable home sessions (`openHomeSessionFromStore`, `readCommandHomeFavorLedger`,
 * `prepareNextMissionLaunch`) and `#330` authored 5x5 campaign maps (`CampaignMapSpec`) with:
 *  - Exact 48x44 walkable Time Office layout + unchanging fixed landmarks
 *  - All 4 environmental phases (after M1, after M4, after M7, and post-Fracture / Apricot Street)
 *  - All 3 playable assignments with full physical beats, alternate outcomes, and missed/declined paths
 *  - Persisted carryover readers for M2 flywheel hat, M5 proxy clue, and M8 factory-door percussion
 *  - Post-ending revisit & declined-job archive replay with zero campaign-record mutation
 *  - Local art hooks, commissions, packaged audio cue IDs, and silent-playthrough caption equivalents
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { CAMPAIGN_CATALOG } from '../../catalog.js';
import {
  attachCampaignChapterRoster,
  buildChapterRosterHudView,
  resolveCampaignChapterRoster,
  type CampaignChapterRosterPolicy,
  type CampaignHudRosterView,
  type CampaignRosterSimLike,
} from '../../chapterRoster.js';
import {
  openHomeSessionFromStore,
  readCommandHomeFavorLedger,
  type CampaignHomeCommitResult,
  type CampaignHomeDepartResult,
  type CampaignHomeFavorLedger,
  type CampaignHomeSession,
  type CampaignNextMissionLaunchPlan,
} from '../../homes/index.js';
import { createCampaignKnowledgeViewer, type CampaignKnowledgeWorld } from '../../knowledgeGate.js';
import type { CampaignActorsController } from '../../actors/couriersAndRescues.js';
import type { KnowledgeGateContext } from '../../actors/types.js';
import type { CampaignPatrolDirector } from '../../encounters/patrolDirector.js';
import type { EncounterWaypoint } from '../../encounters/types.js';
import type { CampaignCommandProfileRecord, CampaignProfileStore } from '../../profiles.js';
import type { CampaignScenarioEngine } from '../../runtime/scenarioEngine.js';
import { CAMPAIGN_SIM_DT, type CampaignCommand } from '../../runtime/types.js';
import {
  SURVEY_GRID_COORDS,
  type CampaignHomeVisitId,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from '../../types.js';
import {
  loadCampaignMap,
  validateCampaignMapLayout,
  type CampaignCellSpec,
  type CampaignCellSurface,
  type CampaignGameMap,
  type CampaignMapSpec,
  type CampaignMapValidationResult,
  type CampaignMovementClass,
} from '../../../map/campaign/index.js';

// ============================================================================
// Shared Compact Pure Helpers (reused across Ironbloom home, M01, M02 -> 0 clones)
// ============================================================================

export const IRONBLOOM_GROUND_CLASSES: readonly CampaignMovementClass[] = Object.freeze([
  'infantry',
  'wheeled',
  'tracked',
  'hover',
  'amphibious',
  'air',
]);

export const IRONBLOOM_FOOT_CLASSES: readonly CampaignMovementClass[] = Object.freeze(['infantry', 'hover', 'air']);

export type IronbloomCellPatch = Omit<Partial<CampaignCellSpec>, 'coord' | 'name'>;

export function buildIronbloomCells(
  names: Readonly<Record<SurveyGridCoord, string>>,
  defaults: { readonly surface: CampaignCellSurface; readonly elevation: number; readonly buildable: boolean },
  patches: Readonly<Partial<Record<SurveyGridCoord, IronbloomCellPatch>>> = {}
): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const out: Record<string, CampaignCellSpec> = {};
  for (const coord of SURVEY_GRID_COORDS) {
    const p = patches[coord];
    out[coord] = {
      coord,
      name: names[coord],
      surface: p?.surface ?? defaults.surface,
      elevation: p?.elevation ?? defaults.elevation,
      buildable: p?.buildable ?? defaults.buildable,
      ...(p?.noBuildReason !== undefined ? { noBuildReason: p.noBuildReason } : {}),
      ...(p?.infantryOnly ? { infantryOnly: true } : {}),
      ...(p?.landmarkKind ? { landmarkKind: p.landmarkKind } : {}),
      ...(p?.tags ? { tags: p.tags } : {}),
      ...(p?.blockers ? { blockers: p.blockers } : {}),
      ...(p?.props ? { props: p.props } : {}),
    };
  }
  return out as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

export function makeIronbloomWaypoint(
  id: string,
  coord: SurveyGridCoord,
  label: string,
  dwellMs?: number
): EncounterWaypoint {
  const col = 'ABCDE'.indexOf(coord[0]);
  const row = '12345'.indexOf(coord[1]);
  return {
    id,
    coord,
    label,
    x: 152 + col * 18,
    z: 156 + row * 16,
    ...(dwellMs !== undefined ? { dwellMs } : {}),
  };
}

export interface IronbloomSightCircle {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface IronbloomSightContextHandle {
  readonly addSight: (x: number, z: number, r: number) => void;
  readonly ctx: KnowledgeGateContext;
}

export function createIronbloomSightContext(
  scenarioId: string,
  initialCircles: readonly IronbloomSightCircle[]
): IronbloomSightContextHandle {
  const activeCircles: IronbloomSightCircle[] = [...initialCircles];
  const world: CampaignKnowledgeWorld = {
    scenarioId,
    clues: [],
    contacts: [],
    structures: [],
    bridges: [],
    publicDispatches: [],
    sensoryCues: [],
    activeScans: [],
    teamLedgers: {},
  };
  const teamFog = {
    isWorldVisible: (wx: number, wz: number) =>
      activeCircles.some((circle) => (wx - circle.x) ** 2 + (wz - circle.z) ** 2 <= circle.r ** 2),
  };
  return {
    addSight: (x, z, r) => activeCircles.push({ x, z, r }),
    ctx: {
      world,
      viewer: createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' }),
      sim: { tick: 1, time: 0.05, tileSize: 2, localTeam: 0, playerTeam: 0, fog: teamFog, units: [] },
    },
  };
}

export interface IronbloomMissionBootstrap {
  readonly map: CampaignGameMap;
  readonly mapValidation: CampaignMapValidationResult;
  readonly cellPt: (coord: SurveyGridCoord) => { readonly x: number; readonly z: number };
  readonly rosterPolicy: CampaignChapterRosterPolicy;
  readonly hudView: CampaignHudRosterView;
  readonly rosterSim: CampaignRosterSimLike;
}

export function bootstrapIronbloomMission(
  mapSpec: CampaignMapSpec,
  seed: number,
  chapterNumber: CampaignMissionIndex,
  detachmentOnly: boolean,
  initialBuildings: CampaignRosterSimLike['buildings'] = []
): IronbloomMissionBootstrap {
  const map = loadCampaignMap(mapSpec, { seed, strict: true });
  const mapValidation = validateCampaignMapLayout(map);
  const rosterPolicy = resolveCampaignChapterRoster('ironbloom', chapterNumber, { team: 0, detachmentOnly });
  const hudView = buildChapterRosterHudView(rosterPolicy, { factionId: 'ironbloom' });
  const rosterSim: CampaignRosterSimLike = {
    localTeam: 0,
    playerTeam: 0,
    teams: [{ faction: 'ironbloom', isHuman: true, research: new Set<string>() }],
    buildings: initialBuildings,
    units: [],
  };
  attachCampaignChapterRoster(rosterSim, rosterPolicy);
  return {
    map,
    mapValidation,
    cellPt: (coord) => map.campaign.cells[coord].worldCenter,
    rosterPolicy,
    hudView,
    rosterSim,
  };
}

export type IronbloomCommandDraft = Omit<CampaignCommand, 'seq' | 'simTick'>;

export function createIronbloomRuntimeStepper(
  engine: CampaignScenarioEngine,
  actors: CampaignActorsController,
  director: CampaignPatrolDirector
): (cmds: readonly IronbloomCommandDraft[], ticks?: number) => void {
  let seq = 1;
  let tick = 0;
  return (cmds, ticks = 1) => {
    for (let stepIdx = 0; stepIdx < ticks; stepIdx++) {
      tick++;
      const batch: CampaignCommand[] =
        stepIdx === 0 ? cmds.map((draft) => ({ ...draft, seq: seq++, simTick: tick }) as CampaignCommand) : [];
      actors.step(50);
      director.step(CAMPAIGN_SIM_DT, {
        playerUnits: actors
          .getUnits()
          .filter((unit) => unit.team === 0 && unit.hp > 0)
          .map((unit) => ({
            id: unit.id,
            type: unit.type,
            team: 0,
            x: unit.x,
            z: unit.z,
            hp: unit.hp,
            sightRange: 18,
          })),
      });
      engine.step(CAMPAIGN_SIM_DT, batch);
    }
  };
}

// ============================================================================
// #351 — Ironbloom Time Office Walkable Home Map (48 x 44, 25 A1..E5 cells)
// ============================================================================

export type IronbloomHomePhaseId = 'after_m1' | 'after_m4' | 'after_m7' | 'post_fracture';
export type IronbloomFlywheelHatId = 'folded_newspaper' | 'duty_felt_hat' | 'canteen_ribbon_hat' | 'none';
export type IronbloomTractorApproach = 'leave_lane_open' | 'block_lane_follow_moths';
export type IronbloomBandStationId = 'kiln_shutter' | 'clock_punch' | 'tack_kettle' | 'venn_throat_clear';

export interface IronbloomFixedLandmarkAnchor {
  readonly id: string;
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly interactionRule: string;
  readonly silentCaption: string;
}

export const IRONBLOOM_HOME_FIXED_LANDMARKS: readonly IronbloomFixedLandmarkAnchor[] = Object.freeze([
  {
    id: 'high-hopper-stool',
    label: 'High hopper stool',
    coord: 'C3',
    interactionRule:
      'Walk underneath the inverted hopper chair to ring the elevated floor slats; push low bar in Visit 2.',
    silentCaption: '[Iron ring beneath slats] A deep metallic bell note vibrates visibly down the four hut legs.',
  },
  {
    id: 'blue-time-rack',
    label: 'Blue time rack',
    coord: 'B2',
    interactionRule: 'Touch the blue time rack to inspect the latest shift roll and standing plans.',
    silentCaption: '[Card rack clack] Shift cards flip cleanly in sequence across the painted steel rack.',
  },
  {
    id: 'freight-lift',
    label: 'Freight lift',
    coord: 'C1',
    interactionRule: 'Step onto the freight lift anytime to depart straight for the next operation.',
    silentCaption: '[Lift gate chime] Amber boarding bar illuminates beside the open freight cage.',
  },
  {
    id: 'enamel-kiln-window',
    label: 'Enamel kiln window',
    coord: 'C2',
    interactionRule: 'Narrow northern slot cutting sky light into moving rectangles overlooking tomorrow’s works.',
    silentCaption: '[Kiln shutter glow] Moving sky bars sweep smoothly across the foundry floor.',
  },
  {
    id: 'espalier-fruit-tree',
    label: 'Espalier fruit tree',
    coord: 'C5',
    interactionRule:
      'Trained flat against the south wall around an empty metal rectangle (Apricot Street plate post-epilogue).',
    silentCaption: '[Espalier wall frame] Pale blossoms frame the bolted brass rectangle beside the entrance lane.',
  },
]);

const TIME_OFFICE_CELL_NAMES: Readonly<Record<SurveyGridCoord, string>> = Object.freeze({
  A1: 'North window lane',
  B1: 'Bus dispatch booth',
  C1: 'Freight lift',
  D1: 'Enamel kiln press',
  E1: 'Kiln service ramp',
  A2: 'Canteen awning',
  B2: 'Blue time rack',
  C2: 'Enamel kiln window',
  D2: 'Request plate & shutter',
  E2: 'Upper tram steps',
  A3: 'Canteen & kettle bar',
  B3: 'Ticket office glass',
  C3: 'High hopper stool',
  D3: 'Open gate chevrons',
  E3: 'Alley laundry court',
  A4: 'Cold baths',
  B4: 'West junction alley',
  C4: 'Entrance lane & plates',
  D4: 'East junction alley',
  E4: 'Alley incinerator bay',
  A5: 'Bath handwheel court',
  B5: 'South canteen steps',
  C5: 'Espalier fruit tree',
  D5: 'Boot fence line',
  E5: 'South lodging steps',
});

export const IRONBLOOM_HOME_MAP_SPEC: CampaignMapSpec = {
  id: 'campaign_ironbloom_home_time_office',
  title: 'The time office',
  districtTitle: 'A hut on four tall legs above the entrance lane',
  location: 'Triad Foundry · Gate Approach',
  seed: 35101,
  theme: 'triad_foundry',
  footprint: { widthTiles: 48, heightTiles: 44 },
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'receding_city',
    south: 'offstage_road',
    east: 'receding_city',
    west: 'receding_city',
    cityElevation: 0.24,
    offstageDestinations: [
      { id: 'time_office_south_lane', name: 'Entrance Lane South', edge: 'south', anchorCoord: 'C5', widthTiles: 3 },
      {
        id: 'time_office_north_unlit',
        name: 'North Kiln Window Road',
        edge: 'north',
        anchorCoord: 'A1',
        widthTiles: 3,
      },
    ],
  },
  cells: buildIronbloomCells(
    TIME_OFFICE_CELL_NAMES,
    { surface: 'courtyard', elevation: 0.24, buildable: false },
    {
      A1: { surface: 'street', tags: ['unlit_car_route'] },
      B1: { surface: 'courtyard', tags: ['bus_booth'], props: [{ type: 'streetLamp', u: 0.14, v: 0.14, yaw: 0 }] },
      C1: { surface: 'courtyard', landmarkKind: 'base', tags: ['fixed_landmark', 'departure_bay', 'apron'] },
      D1: { surface: 'courtyard', tags: ['kiln_press'] },
      E1: { surface: 'street', tags: ['service_ramp'] },
      A2: { surface: 'courtyard', tags: ['canteen_singer'] },
      B2: { surface: 'courtyard', tags: ['fixed_landmark', 'roster_board'] },
      C2: { surface: 'street', tags: ['fixed_landmark', 'tomorrows_work'] },
      D2: { surface: 'street', tags: ['request_plate', 'kiln_shutter'] },
      E2: { surface: 'courtyard', infantryOnly: true, tags: ['tram_steps', 'walkway'] },
      A3: {
        surface: 'courtyard',
        tags: ['canteen', 'kettle'],
        props: [{ type: 'marketStall', u: 0.14, v: 0.16, yaw: 0 }],
      },
      B3: { surface: 'courtyard', tags: ['ticket_window', 'clock_punch'] },
      C3: { surface: 'street', landmarkKind: 'scene', tags: ['fixed_landmark', 'hopper_stool', 'floor_slats'] },
      D3: { surface: 'street', tags: ['job_accept_spot', 'open_gate_chevrons'] },
      E3: { surface: 'courtyard', infantryOnly: true, tags: ['public_line', 'alley_laundry', 'walkway'] },
      A4: { surface: 'courtyard', tags: ['cold_baths'] },
      B4: { surface: 'street', tags: ['junction_west'] },
      C4: { surface: 'street', tags: ['entrance_lane', 'counterweight_grate', 'ore_cart_plates'] },
      D4: { surface: 'street', tags: ['junction_east', 'folding_chairs'] },
      E4: { surface: 'courtyard', infantryOnly: true, tags: ['incinerator', 'walkway'] },
      A5: { surface: 'courtyard', tags: ['handwheel'] },
      B5: {
        surface: 'courtyard',
        tags: ['canteen_steps'],
        props: [{ type: 'cyberCrateCluster', u: 0.14, v: 0.84, yaw: 0 }],
      },
      C5: { surface: 'street', tags: ['fixed_landmark', 'fruit_tree', 'apron'] },
      D5: { surface: 'street', tags: ['boot_fence'] },
      E5: { surface: 'courtyard', tags: ['lodging_steps'] },
    }
  ),
  closedBoundaries: [
    { from: 'D1', to: 'E1', kind: 'fence', thicknessTiles: 1 },
    { from: 'D5', to: 'E5', kind: 'fence', thicknessTiles: 1 },
  ],
  roads: [
    {
      id: 'time-office-entrance-lane',
      name: 'Entrance Lane under the Time Office',
      cls: 'arterial',
      cells: ['C1', 'C2', 'C3', 'C4', 'C5'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['C1', 'C5'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'kiln-service-loop',
      name: 'Kiln Service Ramp Loop',
      cls: 'track',
      cells: ['C5', 'D5', 'D4', 'D3', 'D2', 'C2'],
      widthTiles: 3,
      vehicleLane: false,
    },
    {
      id: 'canteen-and-booth-lane',
      name: 'Canteen & Ticket Booth Walk',
      cls: 'track',
      cells: ['B1', 'B2', 'B3', 'B4', 'C4'],
      widthTiles: 3,
      vehicleLane: false,
    },
  ],
  crossings: [
    {
      id: 'tram-steps-upper',
      name: 'Tram steps to alley laundry',
      kind: 'alley',
      from: 'E2',
      to: 'E3',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'tram-steps-lower',
      name: 'Alley laundry to incinerator bay',
      kind: 'alley',
      from: 'E3',
      to: 'E4',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'service-ramp-gate',
      name: 'Kiln service ramp crossing',
      kind: 'ramp',
      from: 'D2',
      to: 'E1',
      widthTiles: 3,
    },
    {
      id: 'cold-bath-passage',
      name: 'Cold baths handwheel court',
      kind: 'path',
      from: 'A4',
      to: 'A5',
      widthTiles: 3,
    },
  ],
  starterIncome: [],
  factionSpawns: [
    {
      id: 'time-office-spawn',
      team: 0,
      faction: 'ironbloom',
      role: 'player',
      coord: 'C3',
      facingYaw: 0,
      movementClasses: IRONBLOOM_GROUND_CLASSES,
    },
  ],
  accessTargets: [
    {
      id: 'home:freight-lift',
      name: 'Freight lift departure',
      kind: 'exit',
      coord: 'C1',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'home:job-gate',
      name: 'Open gate chevrons',
      kind: 'objective',
      coord: 'D3',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'home:service-ramp',
      name: 'Kiln service ramp request plate',
      kind: 'side_job',
      coord: 'E1',
      mandatory: false,
      requiredMovementClasses: ['infantry', 'wheeled', 'hover', 'air'],
    },
    {
      id: 'home:alley-laundry',
      name: 'Tram steps & alley laundry',
      kind: 'side_job',
      coord: 'E3',
      mandatory: false,
      requiredMovementClasses: IRONBLOOM_FOOT_CLASSES,
    },
  ],
  minWalkwayWidthTiles: 2,
};

// ============================================================================
// Changing Environmental States, Local Art Hooks & Silent Captions
// ============================================================================

export interface IronbloomHomeEnvironmentState {
  readonly phaseId: IronbloomHomePhaseId;
  readonly unlockedAfterMissionId: CampaignMissionId | 'the-fracture-last-lift';
  readonly visitId: CampaignHomeVisitId | null;
  readonly hutLegsStanding: 4 | 2;
  readonly viewScratchVisible: boolean;
  readonly fruitTreePlateText: string | null;
  readonly neighborhoodActivity: string;
  readonly ambientScoreTrackId: string;
  readonly ambientSfxCueIds: readonly string[];
  readonly ambientSilentCaptions: readonly string[];
  readonly activeLandmarkCoords: Readonly<Record<string, SurveyGridCoord>>;
}

export const IRONBLOOM_HOME_ENVIRONMENTAL_STATES: Readonly<
  Record<IronbloomHomePhaseId, IronbloomHomeEnvironmentState>
> = Object.freeze({
  after_m1: {
    phaseId: 'after_m1',
    unlockedAfterMissionId: 'ironbloom-01',
    visitId: 'ironbloom-visit-1',
    hutLegsStanding: 4,
    viewScratchVisible: false,
    fruitTreePlateText: null,
    neighborhoodActivity:
      'Morning shift turnover: baggage tractor loops south through the legs past the espalier fruit tree toward the kiln service ramp; copper thieves work behind the boot fence.',
    ambientScoreTrackId: 'overpass-lullaby',
    ambientSfxCueIds: ['comm:amb:vesper-busy-street-bed', 'comm:sfx:ironbloom-home-kettle-cards'],
    ambientSilentCaptions: [
      '[Traffic under slats] Cars and a slow baggage tractor pass underneath the wooden floor slats.',
      '[Ash moths] A brief horn blast lifts gray ash moths off the felt hat whenever a droid blocks the lane.',
      '[Request plate] A small white indicator lamp lights beside the service ramp stop.',
    ],
    activeLandmarkCoords: Object.freeze({
      highHopperStool: 'C3',
      blueTimeRack: 'B2',
      freightLift: 'C1',
      enamelKilnWindow: 'C2',
      espalierFruitTree: 'C5',
    }),
  },
  after_m4: {
    phaseId: 'after_m4',
    unlockedAfterMissionId: 'ironbloom-04',
    visitId: 'ironbloom-visit-2',
    hutLegsStanding: 4,
    viewScratchVisible: false,
    fruitTreePlateText: null,
    neighborhoodActivity:
      'Board seal bolted over the ticket office; shift punch drops one card per minute inside six inches of glass while two broom guards patrol the alley junction.',
    ambientScoreTrackId: 'overpass-lullaby',
    ambientSfxCueIds: ['comm:sfx:ironbloom-home-kettle-cards', 'camp:sfx:shutter-latch-phone'],
    ambientSilentCaptions: [
      '[Ticket punch ticking] Stiff punched shift cards pile steadily against six inches of sealed booth glass.',
      '[Paper eruption] White card strips billow into the lane in three escalating surges as the handwheel turns.',
      '[Alley brooms] Two sweeping guards advance down both junction arms toward the alley incinerator.',
    ],
    activeLandmarkCoords: Object.freeze({
      highHopperStool: 'C3',
      blueTimeRack: 'B2',
      freightLift: 'C1',
      enamelKilnWindow: 'C2',
      espalierFruitTree: 'C5',
    }),
  },
  after_m7: {
    phaseId: 'after_m7',
    unlockedAfterMissionId: 'ironbloom-07',
    visitId: 'ironbloom-visit-3',
    hutLegsStanding: 4,
    viewScratchVisible: false,
    fruitTreePlateText: null,
    neighborhoodActivity:
      'Yard packed with union hands; empty ore cart rolls across four lifting street plates while Tack waits beside the sputtering kettle.',
    ambientScoreTrackId: 'ironbloom-band-loop',
    ambientSfxCueIds: ['comm:sfx:ironbloom-home-kettle-cards'],
    ambientSilentCaptions: [
      '[Four street plates] Four steel track plates lift and dip in leisurely order as the empty ore cart circles.',
      '[Shapes in steam] Kiln shutter, clock punch, and sputtering kettle each throw a distinct steam shape on beat.',
      '[Folded chairs] Venn’s throat-clear mimic folds half the alley benches down, uncovering hidden work boots.',
    ],
    activeLandmarkCoords: Object.freeze({
      highHopperStool: 'C3',
      blueTimeRack: 'B2',
      freightLift: 'C1',
      enamelKilnWindow: 'C2',
      espalierFruitTree: 'C5',
    }),
  },
  post_fracture: {
    phaseId: 'post_fracture',
    unlockedAfterMissionId: 'the-fracture-last-lift',
    visitId: null,
    hutLegsStanding: 2,
    viewScratchVisible: true,
    fruitTreePlateText: 'Apricot Street',
    neighborhoodActivity:
      'When the room is empty: a scratch crosses the view, the time office balances on two remaining legs, and another district operates the clock punch over radio.',
    ambientScoreTrackId: 'overpass-lullaby',
    ambientSfxCueIds: ['comm:sfx:ironbloom-home-kettle-cards'],
    ambientSilentCaptions: [
      '[View scratch & two legs] The elevated hut leans on two surviving legs above a silent entrance lane.',
      '[Distant radio punch] Another district’s clock punch clicks steadily across open radio.',
      '[Brass wall plate] Inside the fruit tree branches, the mounted brass plate reads: Apricot Street.',
    ],
    activeLandmarkCoords: Object.freeze({
      highHopperStool: 'C3',
      blueTimeRack: 'B2',
      freightLift: 'C1',
      enamelKilnWindow: 'C2',
      espalierFruitTree: 'C5',
    }),
  },
});

export interface IronbloomHomeProductionHooks {
  readonly onHandDistrictSkins: readonly string[];
  readonly onHandProps: readonly string[];
  readonly scoreTrackIds: readonly string[];
  readonly packagedSfxCueIds: readonly string[];
  readonly legacySpottingCues: readonly string[];
  readonly packagedVoiceCueIds: readonly string[];
  readonly commissionAssetRefs: readonly string[];
  readonly silentCaptionEquivalents: Readonly<Record<string, string>>;
}

export const IRONBLOOM_HOME_PRODUCTION_HOOKS: IronbloomHomeProductionHooks = Object.freeze({
  onHandDistrictSkins: Object.freeze(['worksCoalKiln', 'alleyWashCourt', 'alleySoupKitchen']),
  onHandProps: Object.freeze(['cyberCrateCluster', 'parkedCar', 'marketStall', 'streetLamp']),
  scoreTrackIds: Object.freeze(['overpass-lullaby', 'ironbloom-band-loop']),
  packagedSfxCueIds: Object.freeze([
    'comm:sfx:ironbloom-home-kettle-cards',
    'comm:amb:vesper-busy-street-bed',
    'camp:sfx:shutter-latch-phone',
  ]),
  legacySpottingCues: Object.freeze(['factory_bay_rollout', 'amb_oneshot_chime']),
  packagedVoiceCueIds: Object.freeze(['voice:tack:optional-weld-bark', 'voice:gate47:ib01-scale']),
  commissionAssetRefs: Object.freeze([
    'comm:art:ironbloom-home-hopper-chair-runners',
    'comm:art:ironbloom-home-punched-card-strip',
    'comm:art:ironbloom-home-paper-eruption-3sizes',
    'comm:art:ironbloom-home-interchangeable-hats',
    'comm:sfx:ironbloom-home-kettle-cards',
  ]),
  silentCaptionEquivalents: Object.freeze({
    hopperChairRing: '[Floor slats ring] Hollow iron resonance shakes dust along the hut stilts.',
    tractorAshMoths: '[Tractor horn] Horn pulse scatters pale ash moths off the felt hat toward the kiln.',
    paperEruptionSmall: '[Paper tongue · Size 1] First narrow card eruption knocks the Striker off the grate.',
    paperEruptionMedium: '[Canceled shifts · Size 2] Broad paper cascade fans down both alley junction arms.',
    paperEruptionLarge: '[Window cleared · Size 3] Final gust empties the booth and exposes the attendance medal case.',
    uncleanedKettle: '[Kettle sputter] Uneven white steam rings pop from the mineral-crusted kitchen kettle.',
    vennThroatClear:
      '[Venn throat-clear] Alley benches snap folded in unison, uncovering work boots and an invitation.',
  }),
});

export const IRONBLOOM_HAT_STITCHED_NOTE =
  'If stolen, dear thief, collect my pay as well. I hate to see a job half done. — Em' as const;

export const IRONBLOOM_DEFAULT_BAND_ARRANGEMENT: readonly IronbloomBandStationId[] = Object.freeze([
  'kiln_shutter',
  'clock_punch',
  'tack_kettle',
  'venn_throat_clear',
]);

// ============================================================================
// Playable Assignment Runners (Visits 1, 2, 3) + Carryover Recall + Post-Ending
// ============================================================================

export interface IronbloomVisit1Options {
  readonly approach?: IronbloomTractorApproach;
  readonly outcome: 'return-to-clerk' | 'press-hook' | 'canteen-singer' | 'decline';
  readonly timestampIso?: string;
}

export interface IronbloomVisit2Options {
  readonly testFirstTurnKnocksStriker?: boolean;
  readonly collectCatDishSlip?: boolean;
  readonly outcome: 'recruit-ibis-orange-stair' | 'skip-ibis' | 'decline';
  readonly timestampIso?: string;
}

export interface IronbloomVisit3Options {
  readonly startShutterEarlyForVennMimic?: boolean;
  readonly arrangement?: readonly IronbloomBandStationId[];
  readonly outcome: 'complete-3-station-loop-and-invite' | 'unadorned-knocking' | 'decline';
  readonly timestampIso?: string;
}

export interface IronbloomHomeAssignmentResult {
  readonly visitId: CampaignHomeVisitId;
  readonly phaseId: Exclude<IronbloomHomePhaseId, 'post_fracture'>;
  readonly declined: boolean;
  readonly choiceId: string | null;
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly commitResult: CampaignHomeCommitResult | null;
  readonly departResult: CampaignHomeDepartResult;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
  readonly physicalBeatsCompleted: readonly string[];
  readonly silentCaptions: readonly string[];
  readonly arrangedPhrase: readonly IronbloomBandStationId[] | null;
  readonly carryover: IronbloomHomeCarryoverSummary;
  readonly invariantsOk: boolean;
}

export interface IronbloomHomeCarryoverSummary {
  readonly chosenHatForMission02: IronbloomFlywheelHatId;
  readonly flywheelHatDescription: string;
  readonly bootInvoicePending: boolean;
  readonly copperEngineSaved: boolean;
  readonly stitchedNoteRecovered: boolean;
  readonly proxyClueAvailableForMission05: boolean;
  readonly ibisOrangeStairArrowAvailable: boolean;
  readonly catBrassDishRecovered: boolean;
  readonly proxyBoothFormNote: string;
  readonly factoryDoorsRecallForMission08: {
    readonly mode: 'recorded_phrase' | 'thirty_knocking_on_steel';
    readonly arrangementPattern: readonly IronbloomBandStationId[];
    readonly lodgingVoterPresent: boolean;
    readonly audioCueId: string;
    readonly missedPracticeVoiceCueId: string | null;
    readonly captionEquivalent: string;
  };
  readonly favorLedger: CampaignHomeFavorLedger;
}

export function resolveIronbloomHomeCarryover(profile: CampaignCommandProfileRecord): IronbloomHomeCarryoverSummary {
  const ledger = readCommandHomeFavorLedger(profile);
  const flags = profile.localStoryFlags;

  const rawHat = flags['ironbloom.hat_recipient'];
  let chosenHatForMission02: IronbloomFlywheelHatId = 'none';
  let flywheelHatDescription = 'Flywheel guard sits bare; nobody recovered the duty hat at the time office.';
  if (rawHat === 'return-to-clerk') {
    chosenHatForMission02 = 'folded_newspaper';
    flywheelHatDescription = 'A neatly folded newspaper perches on the nearest flywheel guard (clerk caught her bus).';
  } else if (rawHat === 'press-hook') {
    chosenHatForMission02 = 'duty_felt_hat';
    flywheelHatDescription =
      'The Year-3 duty felt hat hangs on the nearest flywheel guard (boot invoice waiting at gate).';
  } else if (rawHat === 'canteen-singer') {
    chosenHatForMission02 = 'canteen_ribbon_hat';
    flywheelHatDescription = 'The canteen singer’s ribboned duty hat crowns the nearest flywheel guard.';
  }

  const proxyClueAvailableForMission05 = flags['ironbloom.proxy_mark_known'] === true;
  const ibisOrangeStairArrowAvailable = flags['ironbloom.ibis_recruited'] === true;
  const catBrassDishRecovered = flags['ironbloom.cat_brass_dish_recovered'] === true || ibisOrangeStairArrowAvailable;
  const proxyBoothFormNote = proxyClueAvailableForMission05
    ? ibisOrangeStairArrowAvailable
      ? 'Clerk’s proxy stroke appears on the Mission 5 booth form; Ibis adds an arrow beside the cafe hand to the orange stair.'
      : 'Clerk’s proxy stroke appears on the Mission 5 booth form; a waiting worker points out the painted cafe hand.'
    : 'No proxy stroke carried forward; the Mission 5 booth form must be read cold on site.';

  const recorded = flags['ironbloom.band_phrase_recorded'] === true;
  const lodgingVoterPresent = flags['ironbloom.lodging_voter_present'] === true;
  const rawPattern = typeof flags['ironbloom.band_arrangement'] === 'string' ? flags['ironbloom.band_arrangement'] : '';
  const parsedPattern = rawPattern
    ? (rawPattern.split(',').filter(Boolean) as IronbloomBandStationId[])
    : recorded
      ? IRONBLOOM_DEFAULT_BAND_ARRANGEMENT
      : [];

  return Object.freeze({
    chosenHatForMission02,
    flywheelHatDescription,
    bootInvoicePending: flags['ironbloom.boot_invoice_pending'] === true,
    copperEngineSaved: flags['ironbloom.copper_engine_saved'] === true || rawHat === 'canteen-singer',
    stitchedNoteRecovered: chosenHatForMission02 !== 'none',
    proxyClueAvailableForMission05,
    ibisOrangeStairArrowAvailable,
    catBrassDishRecovered,
    proxyBoothFormNote,
    factoryDoorsRecallForMission08: Object.freeze({
      mode: recorded ? 'recorded_phrase' : 'thirty_knocking_on_steel',
      arrangementPattern: Object.freeze([...parsedPattern]),
      lodgingVoterPresent,
      audioCueId: recorded ? 'ironbloom-band-loop' : 'comm:sfx:foundry-gate-brakes-chalk',
      missedPracticeVoiceCueId: recorded ? null : 'voice:tack:optional-weld-bark',
      captionEquivalent: recorded
        ? `[Factory doors open] Recorded three-station phrase (${parsedPattern.join(' -> ')}) plays from the punch strip${lodgingVoterPresent ? ' with the lodging-house voter beside you' : ''}.`
        : '[Factory doors open] Unadorned sound of thirty people knocking steadily on bare steel plates.',
    }),
    favorLedger: ledger,
  });
}

function finalizeHomeVisit(
  session: CampaignHomeSession,
  store: CampaignProfileStore,
  phaseId: Exclude<IronbloomHomePhaseId, 'post_fracture'>,
  choiceId: string | null,
  beats: readonly string[],
  captions: readonly string[],
  timestampIso: string,
  extraFlags?: Readonly<Record<string, boolean | string | number>>,
  arrangedPhrase: readonly IronbloomBandStationId[] | null = null
): IronbloomHomeAssignmentResult {
  let activeStore = store;
  let commitResult: CampaignHomeCommitResult | null = null;
  if (choiceId) {
    session.stageOutingOutcome(choiceId);
    commitResult = session.returnAndCommitOuting(activeStore, timestampIso);
    activeStore = commitResult.store;
    if (extraFlags && Object.keys(extraFlags).length > 0) {
      const cur = activeStore.commands.ironbloom;
      activeStore = {
        ...activeStore,
        commands: {
          ...activeStore.commands,
          ironbloom: {
            ...cur,
            localStoryFlags: { ...cur.localStoryFlags, ...extraFlags },
          },
        },
      };
    }
  }
  const departResult = session.departToNextMission(activeStore, {
    declineIfUnfinished: choiceId === null,
    timestampIso,
  });
  const inv = session.auditInvariants(departResult.profile);
  return Object.freeze({
    visitId: session.visitId!,
    phaseId,
    declined: choiceId === null,
    choiceId,
    store: departResult.store,
    profile: departResult.profile,
    commitResult,
    departResult,
    nextMissionPlan: departResult.nextMissionPlan,
    physicalBeatsCompleted: Object.freeze([...beats]),
    silentCaptions: Object.freeze([...captions]),
    arrangedPhrase: arrangedPhrase ? Object.freeze([...arrangedPhrase]) : null,
    carryover: resolveIronbloomHomeCarryover(departResult.profile),
    invariantsOk: inv.ok,
  });
}

/** Visit 1 (after Ironbloom 01): "A hat going the wrong way". */
export function runIronbloomHomeVisit1(
  store: CampaignProfileStore,
  options: IronbloomVisit1Options
): IronbloomHomeAssignmentResult {
  const ts = options.timestampIso ?? '2026-10-10T08:15:00.000Z';
  const session = openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-1');
  const [strikerA, strikerB] = session.getUnits();
  const beats: string[] = [];
  const captions: string[] = [IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents.hopperChairRing];

  if (options.outcome === 'decline') {
    beats.push('direct-departure-freight-lift');
    captions.push('[Freight lift] Departed directly for Number Two Works without chasing the baggage tractor.');
    return finalizeHomeVisit(session, store, 'after_m1', null, beats, captions, ts);
  }

  session.moveUnitToZone(strikerA.id, 'job_accept_spot');
  session.acceptOuting(strikerA.id);
  const approach = options.approach ?? 'leave_lane_open';
  if (approach === 'leave_lane_open') {
    session.issueMoveOrder(strikerA.id, { coord: 'D2', x: 70, z: 30 });
    session.issueMoveOrder(strikerB.id, { coord: 'E1', x: 86, z: 12 });
    beats.push('leave-lane-open', 'hold-request-plate-white-light');
    captions.push('[Request plate white light] Second K-9 halts the baggage tractor cleanly behind the kiln.');
  } else {
    session.issueMoveOrder(strikerA.id, { coord: 'C4', x: 48, z: 62 });
    beats.push('block-lane-scatter-ash-moths', 'follow-moths-to-kiln-no-time-penalty');
    captions.push(IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents.tractorAshMoths);
  }
  session.performOutingStep('stop-tractor-ramp', strikerA.id);
  session.performOutingStep('inspect-hat-stitch', strikerB.id);
  beats.push('inspect-em-stitched-note');
  captions.push(`[Stitched hatband] "${IRONBLOOM_HAT_STITCHED_NOTE}"`);

  const extraFlags: Record<string, boolean | string> = {};
  if (options.outcome === 'canteen-singer') {
    beats.push('canteen-singer-ballad-thieves-assume-management');
    extraFlags['ironbloom.copper_engine_saved'] = true;
    captions.push('[Canteen ballad] Copper thieves assume management is inspecting the ramp; engine survives.');
  } else if (options.outcome === 'press-hook') {
    beats.push('kiln-press-tiny-hook-thieves-drop-boots');
    captions.push('[Press hook click] Scrap thieves flee across the fence leaving boots and an invoice tomorrow.');
  } else {
    beats.push('clerk-catches-bus-dawn-newspaper-hat');
    captions.push('[Bus doors shut] Clerk makes the five-minute bus; dawn kiln press wears a folded newspaper.');
  }

  return finalizeHomeVisit(session, store, 'after_m1', options.outcome, beats, captions, ts, extraFlags);
}

/** Visit 2 (after Ironbloom 04): "Open the window". */
export function runIronbloomHomeVisit2(
  store: CampaignProfileStore,
  options: IronbloomVisit2Options
): IronbloomHomeAssignmentResult {
  const ts = options.timestampIso ?? '2026-10-10T11:15:00.000Z';
  const session = openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-2');
  const [spider, k9East, k9West] = session.getUnits();
  const beats: string[] = [];
  const captions: string[] = [];

  if (options.outcome === 'decline') {
    beats.push('direct-departure-ticket-window-sealed');
    captions.push('[Freight lift] Departed directly for Iron Bastion with the ticket window still sealed.');
    return finalizeHomeVisit(session, store, 'after_m4', null, beats, captions, ts);
  }

  session.moveUnitToZone(spider.id, 'job_accept_spot');
  session.acceptOuting(spider.id);
  if (options.testFirstTurnKnocksStriker !== false) {
    beats.push('first-turn-white-tongue-knocks-striker');
    captions.push(IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents.paperEruptionSmall);
  }
  session.issueMoveOrder(spider.id, { coord: 'C3', x: 48, z: 44 });
  session.performOutingStep('anchor-hopper-chair', spider.id);
  beats.push('push-hopper-chair-low-bar-over-grate');
  captions.push(IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents.paperEruptionMedium);

  session.issueMoveOrder(k9East.id, { coord: 'D4', x: 68, z: 62 });
  session.issueMoveOrder(k9West.id, { coord: 'B4', x: 28, z: 62 });
  session.performOutingStep('catch-punched-strips', k9East.id);
  beats.push('catch-alley-strips-ahead-of-brooms');
  captions.push(IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents.paperEruptionLarge);

  const extraFlags: Record<string, boolean> = {};
  if (options.collectCatDishSlip !== false) {
    beats.push('factory-cat-slip-buys-brass-dish');
    extraFlags['ironbloom.cat_brass_dish_recovered'] = true;
  }
  if (options.outcome === 'recruit-ibis-orange-stair') {
    beats.push('ibis-recruited-orange-stair-arrow', 'clerk-proxy-stroke-ticket', 'attendance-medals-revealed');
  } else {
    beats.push('clerk-proxy-stroke-ticket', 'waiting-worker-notes-cafe-hand');
  }

  return finalizeHomeVisit(session, store, 'after_m4', options.outcome, beats, captions, ts, extraFlags);
}

/** Visit 3 (after Ironbloom 07): "Band practice". */
export function runIronbloomHomeVisit3(
  store: CampaignProfileStore,
  options: IronbloomVisit3Options
): IronbloomHomeAssignmentResult {
  const ts = options.timestampIso ?? '2026-10-10T14:15:00.000Z';
  const session = openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-3');
  const [shutterStriker, punchStriker] = session.getUnits();
  const beats: string[] = [];
  const captions: string[] = [];

  if (options.outcome === 'decline') {
    beats.push('direct-departure-no-band-rehearsal');
    captions.push('[Departure] Left without rehearsing; thirty hands knock on steel when the factory doors open.');
    return finalizeHomeVisit(session, store, 'after_m7', null, beats, captions, ts);
  }

  session.moveUnitToZone(shutterStriker.id, 'job_accept_spot');
  session.acceptOuting(shutterStriker.id);

  const rawArrangement = options.arrangement ?? IRONBLOOM_DEFAULT_BAND_ARRANGEMENT;
  const arrangement: IronbloomBandStationId[] =
    rawArrangement.length > 0 ? [...rawArrangement] : ['kiln_shutter', 'clock_punch', 'tack_kettle'];

  session.issueMoveOrder(shutterStriker.id, { coord: 'D2', x: 68, z: 30 });
  session.issueMoveOrder(punchStriker.id, { coord: 'B2', x: 28, z: 30 });
  session.performOutingStep('layer-three-stations', shutterStriker.id);
  beats.push('ore-cart-four-plates-assigned', 'steam-shapes-verified');
  captions.push(IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents.uncleanedKettle);

  const wantsVennMimic =
    options.outcome === 'complete-3-station-loop-and-invite' && options.startShutterEarlyForVennMimic !== false;
  if (wantsVennMimic) {
    session.performOutingStep('wake-venn-mimic', punchStriker.id);
    beats.push(
      'early-shutter-wakes-clerk-unlit-car',
      'venn-throat-clear-folds-alley-chairs',
      'lodging-invitation-found'
    );
    captions.push(IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents.vennThroatClear);
  }

  const extraFlags: Record<string, string | boolean> =
    options.outcome === 'complete-3-station-loop-and-invite'
      ? {
          'ironbloom.band_arrangement': arrangement.join(','),
          'ironbloom.band_phrase_recorded': true,
        }
      : {
          'ironbloom.band_arrangement': '',
          'ironbloom.band_phrase_recorded': false,
        };

  return finalizeHomeVisit(
    session,
    store,
    'after_m7',
    options.outcome,
    beats,
    captions,
    ts,
    extraFlags,
    options.outcome === 'complete-3-station-loop-and-invite' ? arrangement : []
  );
}

export interface IronbloomPostEndingRevisitOptions {
  readonly epiloguePlayed?: boolean;
  readonly replayDeclinedVisitId?: CampaignHomeVisitId;
  readonly replayChoiceId?: string;
  readonly timestampIso?: string;
}

export interface IronbloomPostEndingRevisitResult {
  readonly mode: CampaignHomeSession['mode'];
  readonly environment: IronbloomHomeEnvironmentState;
  readonly brassPlateText: string | null;
  readonly publicLineText: string;
  readonly replayPerformed: boolean;
  readonly replayedVisitId: CampaignHomeVisitId | null;
  readonly replayedChoiceId: string | null;
  readonly campaignRecordUnchanged: boolean;
  readonly store: CampaignProfileStore;
  readonly invariantsOk: boolean;
}

/**
 * Revisits the Time Office after the Fracture/ending ("When the room is empty"),
 * checks the two-legged hut & Apricot Street brass plate, and optionally replays a declined
 * home assignment from the chapter archive without rewriting the completed campaign record.
 */
export function revisitIronbloomPostEndingHome(
  store: CampaignProfileStore,
  options: IronbloomPostEndingRevisitOptions = {}
): IronbloomPostEndingRevisitResult {
  const ts = options.timestampIso ?? '2026-10-10T18:00:00.000Z';
  const epiloguePlayed = options.epiloguePlayed !== false;
  const idleSession = openHomeSessionFromStore(store, 'ironbloom', null, { catalog: CAMPAIGN_CATALOG });
  const publicLine = idleSession.inspectIdleView('public_line', { profile: store.commands.ironbloom });
  const idleInv = idleSession.auditInvariants(store.commands.ironbloom);

  const env = IRONBLOOM_HOME_ENVIRONMENTAL_STATES.post_fracture;
  const brassPlateText = epiloguePlayed ? env.fruitTreePlateText : null;

  if (!options.replayDeclinedVisitId) {
    return Object.freeze({
      mode: idleSession.mode,
      environment: env,
      brassPlateText,
      publicLineText: publicLine.kind === 'public_line' ? publicLine.neighborhoodLine : '',
      replayPerformed: false,
      replayedVisitId: null,
      replayedChoiceId: null,
      campaignRecordUnchanged: true,
      store,
      invariantsOk: idleInv.ok,
    });
  }

  const beforeRecord = JSON.stringify({
    completedMissionIds: store.commands.ironbloom.completedMissionIds,
    earnedPlans: store.commands.ironbloom.earnedPlans,
    paidSideJobRewardIds: store.commands.ironbloom.paidSideJobRewardIds,
    localStoryFlags: store.commands.ironbloom.localStoryFlags,
    lastFreightCard: store.commands.ironbloom.lastFreightCard,
  });

  const replaySession = openHomeSessionFromStore(store, 'ironbloom', options.replayDeclinedVisitId, {
    catalog: CAMPAIGN_CATALOG,
  });
  const unit = replaySession.getUnits()[0];
  replaySession.moveUnitToZone(unit.id, 'job_accept_spot');
  replaySession.acceptOuting(unit.id);
  for (const step of replaySession.outingSpec?.steps ?? []) {
    replaySession.performOutingStep(step.id, unit.id);
  }
  const choiceId = options.replayChoiceId ?? replaySession.outingSpec!.choices[0].id;
  replaySession.stageOutingOutcome(choiceId);
  const commit = replaySession.returnAndCommitOuting(store, ts);
  const replayInv = replaySession.auditInvariants(commit.profile);

  const afterRecord = JSON.stringify({
    completedMissionIds: commit.profile.completedMissionIds,
    earnedPlans: commit.profile.earnedPlans,
    paidSideJobRewardIds: commit.profile.paidSideJobRewardIds,
    localStoryFlags: commit.profile.localStoryFlags,
    lastFreightCard: commit.profile.lastFreightCard,
  });

  return Object.freeze({
    mode: replaySession.mode,
    environment: env,
    brassPlateText,
    publicLineText: publicLine.kind === 'public_line' ? publicLine.neighborhoodLine : '',
    replayPerformed: true,
    replayedVisitId: options.replayDeclinedVisitId,
    replayedChoiceId: choiceId,
    campaignRecordUnchanged:
      commit.wasArchiveReplay && commit.newlyPaidRewardIds.length === 0 && beforeRecord === afterRecord,
    store: commit.store,
    invariantsOk: idleInv.ok && replayInv.ok,
  });
}
