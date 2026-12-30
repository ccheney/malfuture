import { homeMapForVisit } from '../../campaign/content/homeMaps.js';
import { visitForId } from '../../campaign/deadWeight/preparations.js';
import { resolveAuthoredCampaignMapSpec } from '../../campaign/content/index.js';
import type { WarOperation } from '../../campaign/deadWeight/book.js';
import { departure } from '../../campaign/deadWeight/scenario.js';
import { SURVEY_GRID_COORDS, type CampaignHomeVisitId, type SurveyGridCoord as Cell } from '../../campaign/types.js';
import { warEnemyBases, warEnemyOrigins, warEnemyLanes } from '../../sim/operations/warEnemy/orders.js';
import { loadCampaignMap } from './loader.js';
import type {
  CampaignMapSpec,
  CampaignCellSpec,
  CampaignStarterDepositSpec,
  CampaignGameMap,
  CampaignRoadSpec,
} from './types.js';

const hardCover: Record<string, readonly Cell[]> = {
  I1: ['D1', 'E1', 'B5', 'D5', 'E5'],
  G4: ['B5', 'D1', 'E1', 'A5'],
  I6: ['A5', 'B5', 'C5', 'B4'],
  C6: ['A3', 'A1', 'D4', 'E5'],
  R5: ['A1', 'B4', 'C1', 'B5'],
  A9: ['B3', 'C3', 'B5', 'C5'],
  C8: ['A2', 'C1', 'E2', 'B5'],
  C9: ['B1', 'D1', 'A5', 'D5'],
};
const roads: Record<string, Cell[][]> = {
  I1: [
    ['B1', 'B2', 'C2', 'C3', 'D4'],
    ['A2', 'A3', 'B3', 'C4', 'D4'],
  ],
  I2: [
    ['B1', 'B2', 'B3', 'C4'],
    ['D1', 'D2', 'D3', 'C4'],
  ],
  I3: [
    ['B1', 'B3', 'C3', 'B5'],
    ['D1', 'D3', 'D4', 'B5'],
  ],
  I4: [
    ['A2', 'B3', 'C4', 'E5'],
    ['C1', 'E2', 'E5'],
  ],
  G4: [
    ['E3', 'D4', 'C4', 'B4', 'C5'],
    ['A1', 'B2', 'C3', 'C4'],
  ],
  I6: [
    ['C1', 'B2', 'B3', 'C3', 'D3'],
    ['C1', 'D2', 'E3', 'D3', 'C4'],
  ],
  C6: [
    ['B5', 'C4', 'D3', 'E2', 'E1', 'D1', 'C1', 'C2'],
    ['B5', 'A4', 'B3', 'B2', 'C2'],
  ],
  R5: [
    ['A3', 'B2', 'C2', 'D2', 'E2', 'E3', 'E4', 'E5'],
    ['A3', 'B3', 'C3', 'D4', 'E5'],
  ],
  A9: [
    ['D5', 'D4', 'D3', 'C2', 'B2', 'A3'],
    ['D5', 'E4', 'D3', 'E2', 'E1'],
  ],
  C8: [
    ['A1', 'B2', 'C2', 'D3', 'E4', 'E5'],
    ['E1', 'D2', 'C2', 'B3', 'A4', 'A5'],
  ],
  C9: [
    ['A4', 'B3', 'C3', 'D3', 'E3'],
    ['E1', 'D2', 'C3', 'B2', 'A1'],
  ],
};
const cellsByCode: Record<string, Partial<Record<Cell, string>>> = {
  I1: { A3: 'Boiler backs', B4: 'Shift bunker', C4: 'Die press' },
  I9: { C1: 'West vault' },
  G2: { E3: 'Nightshade ward' },
  G4: { C1: 'Archive yard', C5: 'Outbound track' },
  G9: { A1: 'Quarry yard' },
  I6: { B2: 'West terrace', D2: 'East terrace' },
  C6: { C3: 'Pump gallery', D4: 'Collapsed sluice' },
  R7: { C1: 'North plate' },
  C9: { B3: 'West heat sink', D3: 'East heat sink', D2: 'Shield pylon' },
  R5: { A5: 'Breach', E3: 'Ridge factory' },
};
const seams: Record<string, Cell[]> = {
  I6: ['B3', 'D3', 'C4'],
  I7: ['E4'],
  I9: ['A4', 'B3'],
  G2: ['A3', 'D2'],
  G6: ['B3', 'D3'],
  C1: ['A3', 'E3'],
  C2: ['E3', 'B4'],
  C3: ['B1', 'D1'],
  C4: ['A2'],
  C5: ['B3', 'D3'],
  C6: ['B3', 'D3', 'C4'],
  C7: ['A4', 'E4'],
  C8: ['B4', 'D4'],
  C9: ['C4', 'B3'],
  R5: ['A5', 'B3', 'C2', 'D2'],
  R8: ['C3'],
  A3: ['E3', 'B3', 'C3'],
  A7: ['B3'],
  A9: ['D4'],
};
function ore(op: WarOperation, origin: Cell): CampaignStarterDepositSpec[] {
  const bases = [...(op.mode === 'Detachment' || op.mode === 'Turnaround' ? [] : [origin]), ...warEnemyBases(op)];
  const deposits: CampaignStarterDepositSpec[] = [];
  for (const [i, coord] of bases.entries()) {
    const du = coord[0] === 'E' ? -0.35 : 0.35;
    const dv = coord[1] === '5' ? -0.36 : 0.36;
    deposits.push(
      {
        id: 'field-' + i,
        kind: 'vitrix',
        coord,
        amount: op.index > 4 ? 24500 : 13500,
        targetTiles: op.index === 2 ? 12 : 22,
        isStarter: true,
        offset: { du, dv },
      },
      { id: 'scrap-' + i, kind: 'scrap', coord, amount: 6400, offset: { du: -du, dv } }
    );
  }
  if (op.mode !== 'Detachment') {
    const coord = op.sectors[2].cell;
    deposits.push({
      id: 'contested-field',
      kind: 'vitrix',
      coord,
      offset: { du: -0.32, dv: -0.29 },
      targetTiles: 20,
      amount: 18500,
    });
  }
  for (const [i, coord] of (seams[op.code] ?? []).entries()) {
    const volatile = op.code === 'C3' || (op.code === 'A3' && coord !== 'C3') || (op.code === 'C5' && coord === 'B3');
    deposits.push({
      id: 'vein-' + i,
      kind: 'vitrix',
      coord,
      amount: 2300,
      variant: volatile ? 2 : 1,
      targetTiles: 13,
      offset: { du: 0.15, dv: 0.14 },
    });
  }
  return deposits;
}

// Keep the district's skyline, play bounds, landmarks and weather. Re-cut combat
// approaches and remove old passenger routes, forbidden work zones and cargo pins.
export function warMapSpec(op: WarOperation): CampaignMapSpec {
  const original = resolveAuthoredCampaignMapSpec(op.id);
  if (!original) throw new Error('Missing survey for ' + op.id);
  const origin = departure(op);
  const fronts = warEnemyOrigins(op);
  const blocked = new Set(hardCover[op.code] ?? []);
  const corridors = roads[op.code];
  const anchors = new Set([origin, ...fronts, ...warEnemyLanes(op), ...op.sectors.map((x) => x.cell)]);
  const cells = {} as Record<Cell, CampaignCellSpec>;
  for (const coord of SURVEY_GRID_COORDS) {
    const source = original.cells[coord];
    const wall = blocked.has(coord);
    const pier =
      source.surface === 'deep_water' ||
      source.surface === 'shallow_water' ||
      source.surface === 'seep' ||
      source.surface === 'cliff';
    const land = anchors.has(coord) || op.code === 'I2';
    const name = cellsByCode[op.code]?.[coord] ?? op.sectors.find((s) => s.cell === coord)?.label ?? source.name;
    cells[coord] = {
      ...source,
      coord,
      name,
      buildable: !wall,
      infantryOnly: false,
      noBuildReason: undefined,
      blockers: land || wall ? [] : source.blockers?.filter((x) => !x.postCarve),
      elevation: wall ? 2.8 : Math.max(0, Math.min(source.elevation, 1.8)),
      surface: wall
        ? 'cliff'
        : land && (pier || source.surface === 'marsh')
          ? 'courtyard'
          : pier
            ? 'shallow_water'
            : source.surface,
    };
  }
  const laneSpecs: CampaignRoadSpec[] = corridors
    ? corridors.map((path, i) => ({
        cells: path,
        id: op.code + '-route-' + i,
        name: i === 0 ? 'Main approach' : 'Flank',
        widthTiles: 4,
        cls: i === 0 ? 'arterial' : 'track',
        vehicleLane: true,
      }))
    : original.roads.map((r, i) => ({
        ...r,
        id: op.code + '-route-' + i,
        name: 'Approach ' + (i + 1),
        widthTiles: Math.max(4, r.widthTiles),
      }));
  const base = op.mode !== 'Detachment' && op.mode !== 'Turnaround';
  const { starterBase: _starter, ...terrain } = original;
  return {
    ...terrain,
    title: op.title,
    location: op.location,
    districtTitle: op.title,
    cells,
    roads: laneSpecs,
    closedBoundaries: original.closedBoundaries.filter((b) => !blocked.has(b.from) && !blocked.has(b.to)),
    crossings: original.crossings
      .filter((c) => !blocked.has(c.from) && !blocked.has(c.to))
      .map((c, i) => ({ ...c, name: 'Crossing ' + (i + 1), widthTiles: Math.max(4, c.widthTiles) })),
    noBuildZones: [],
    starterIncome: ore(op, origin),
    factionSpawns: [origin, ...fronts].map((coord, i) => ({
      id: 'force-' + i,
      team: i,
      faction: i === 0 ? op.commandId : op.enemies[i - 1],
      role: i === 0 ? 'player' : 'rival',
      coord,
      movementClasses: ['infantry', 'tracked'],
      facingYaw: i ? Math.PI : 0,
    })),
    accessTargets: op.sectors.map((s) => ({
      id: 'sector-' + s.cell,
      coord: s.cell,
      name: s.label,
      kind: 'objective',
      mandatory: true,
      requiredMovementClasses: ['infantry'],
      fromSpawnId: 'force-0',
    })),
    ...(base
      ? {
          starterBase: {
            spawnId: 'force-0',
            anchorCoord: origin,
            basePreset: op.index === 2 ? 'yard' : op.index < 5 ? 'works' : 'citadel',
            promisedStructures: ['yard'],
            requireSecondPower: false,
            requireReachableDeposit: true,
          },
        }
      : {}),
  };
}
export function loadWarMap(op: WarOperation, seed: number): CampaignGameMap {
  return loadCampaignMap(warMapSpec(op), { seed });
}

// A district keeps its architecture. Only this visit's evidence is an
// interaction target, even when the player returns through the archive.
export function warHomeMapSpec(id: CampaignHomeVisitId): CampaignMapSpec {
  const visit = visitForId(id);
  if (!visit) throw new Error('Unknown district ' + id);
  const terrain = homeMapForVisit(id);
  const cells = { ...terrain.cells };
  for (const coord of SURVEY_GRID_COORDS) {
    const cell = cells[coord];
    const spot = visit.evidence.find((item) => item.cell === coord);
    const name =
      spot?.label ??
      (visit.arrival === coord
        ? visit.district
        : visit.commandId === 'rustborn' && coord === 'C2'
          ? 'Tow dispatch'
          : cell.name);
    cells[coord] = { ...cell, name };
  }
  return {
    ...terrain,
    cells,
    title: visit.title,
    districtTitle: visit.district,
    location: visit.district,
    factionSpawns: terrain.factionSpawns.map((spawn) => ({ ...spawn, coord: visit.arrival })),
    accessTargets: visit.evidence.map((spot, i) => ({
      id: id + '-evidence-' + i,
      name: spot.label,
      coord: spot.cell,
      kind: 'objective',
      mandatory: false,
      requiredMovementClasses: ['infantry'],
      fromSpawnId: terrain.factionSpawns[0].id,
    })),
  };
}
