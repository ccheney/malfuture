import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { WarVisit } from '../../../campaign/deadWeight/preparations.js';
import { missionSurveys } from '../../../campaign/missionSurveys.js';
import {
  SURVEY_GRID_COORDS,
  createSurveyGrid,
  type CampaignCommandId,
  type CampaignMissionId,
  type SurveyGridCoord as Cell,
} from '../../../campaign/types.js';
import {
  CAMPAIGN_MOVEMENT_CLASSES,
  type CampaignCellSpec,
  type CampaignCellSurface,
  type CampaignCrossingSpec,
  type CampaignMapSpec,
  type CampaignRoadSpec,
} from '../types.js';
import battlefields from './battlefields.json';
import districts from './districts.json';

// Only the physical survey is shared with the old authoring kit. Do not import a
// whole scenario, run it through the loader, and then carve a second map for play.
type Road = [
  cls: CampaignRoadSpec['cls'],
  cells: Cell[],
  width: number,
  vehicleLane: boolean,
  convoyApronCells?: Cell[],
];
type Crossing = [
  id: string,
  kind: CampaignCrossingSpec['kind'],
  from: Cell,
  to: Cell,
  width: number,
  options?: Pick<CampaignCrossingSpec, 'publicWalkway' | 'state' | 'surface'> & { allowedClasses?: 'all' | 'foot' },
];
type CellFeatures = Omit<CampaignCellSpec, 'coord' | 'name' | 'surface' | 'elevation' | 'buildable'>;
interface Battlefield extends Pick<CampaignMapSpec, 'seed' | 'theme' | 'outerWorld' | 'forceNight' | 'neonRain'> {
  id?: string;
  surfaces?: Partial<Record<CampaignCellSurface, Cell[]>>;
  elevations?: Partial<Record<Cell, number>>;
  features?: Partial<Record<Cell, CellFeatures>>;
  spawn?: Cell;
  closedBoundaries?: CampaignMapSpec['closedBoundaries'];
  roads?: Road[];
  crossings: Crossing[];
}
const fields = battlefields as unknown as Record<CampaignMissionId, Battlefield>;
const access = { all: CAMPAIGN_MOVEMENT_CLASSES, foot: ['infantry', 'hover', 'air'] } as const;

// Route names are assigned after combat lanes and blocked crossings are resolved.
function road([cls, cells, widthTiles, vehicleLane, convoyApronCells]: Road): CampaignRoadSpec {
  return {
    id: '',
    name: '',
    cls,
    cells,
    widthTiles,
    vehicleLane,
    ...(convoyApronCells ? { convoyApronCells, minConvoyApronTiles: 4 } : {}),
  };
}
function crossing([id, kind, from, to, widthTiles, options]: Crossing): CampaignCrossingSpec {
  const { allowedClasses, ...details } = options ?? {};
  return {
    id,
    name: '',
    kind,
    from,
    to,
    widthTiles,
    ...details,
    ...(allowedClasses ? { allowedClasses: access[allowedClasses] } : {}),
  };
}

export function battlefield(op: WarOperation): CampaignMapSpec {
  const data = fields[op.id];
  if (!data) throw new Error('Missing survey for ' + op.id);
  const {
    footprint: [widthTiles, heightTiles],
    gridRows,
  } = missionSurveys[op.id];
  const grid = createSurveyGrid(gridRows);
  const surfaces = new Map<Cell, CampaignCellSurface>();
  for (const [kind, cells] of Object.entries(data.surfaces ?? {}))
    for (const coord of cells) surfaces.set(coord, kind as CampaignCellSurface);
  const cells = {} as Record<Cell, CampaignCellSpec>;
  for (const coord of SURVEY_GRID_COORDS) {
    const surface = surfaces.get(coord) ?? 'courtyard';
    cells[coord] = {
      coord,
      name: grid[coord],
      surface,
      elevation: data.elevations?.[coord] ?? (surface === 'shallow_water' ? 0.04 : 0.24),
      buildable: false,
      ...(coord === data.spawn ? { landmarkKind: 'base', tags: ['spawn'] } : data.features?.[coord]),
    };
  }
  const roads = data.roads?.map(road) ?? [];
  const crossings = data.crossings.map(crossing);
  // The two foundry surveys predate the shared map format. Keep their original
  // map IDs, field order and absence of weather flags in serialized specs.
  return {
    id: data.id ?? 'campaign_' + op.id.replace('-', '_'),
    missionId: op.id,
    title: op.title,
    districtTitle: op.title,
    location: op.location,
    seed: data.seed,
    theme: data.theme,
    footprint: { widthTiles, heightTiles },
    outerWorld: data.outerWorld,
    cells,
    closedBoundaries: data.closedBoundaries ?? [],
    ...(data.id ? { roads, crossings } : { crossings, roads }),
    starterIncome: [],
    factionSpawns: [],
    accessTargets: [],
    minWalkwayWidthTiles: 2,
    ...(data.id ? {} : { forceNight: data.forceNight, neonRain: data.neonRain }),
  };
}

interface VisitStage extends Pick<CampaignMapSpec, 'id' | 'forceNight' | 'neonRain'> {
  names?: Partial<Record<Cell, string>>;
}
interface District extends Omit<CampaignMapSpec, 'id' | 'title' | 'location' | 'districtTitle' | 'cells'> {
  noBuildReason?: string;
  cells: Record<Cell, [name: string, surface: CampaignCellSurface, elevation: number, features: CellFeatures]>;
  stages: [VisitStage, VisitStage, VisitStage];
}
const neighborhoods = districts as unknown as Record<CampaignCommandId, District>;

// Replays use the selected visit's lights and signs, regardless of later progress.
export function district(visit: WarVisit): CampaignMapSpec {
  const { stages, noBuildReason, ...layout } = neighborhoods[visit.commandId];
  const { id, names, ...weather } = stages[Number(visit.id.at(-1)) - 1];
  const cells = {} as Record<Cell, CampaignCellSpec>;
  for (const coord of SURVEY_GRID_COORDS) {
    const [name, surface, elevation, features] = layout.cells[coord];
    cells[coord] = {
      coord,
      name: names?.[coord] ?? name,
      surface,
      elevation,
      buildable: false,
      ...(noBuildReason ? { noBuildReason } : {}),
      ...features,
    };
  }
  return {
    id,
    title: visit.title,
    districtTitle: visit.district,
    location: visit.district,
    ...layout,
    ...weather,
    cells,
    homeVisitId: visit.id,
  };
}
