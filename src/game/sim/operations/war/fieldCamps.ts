import type { Battle, Cell } from './battle.js';
import { bindSite } from './sites.js';
import { deployTroop, placeCampBuilding } from './formation.js';

type Plot = readonly [type: string, dx: number, dz: number];
interface Camp {
  // Tiles from the departure cell, with an open lane on the fighting side.
  readonly plots: readonly Plot[];
  readonly front: Cell;
  readonly line: readonly [dx: number, dz: number];
}

// Coordinates in each plan are measured across the line and back from the
// front. Turn the whole camp, including the rally point, towards the objective.
const plans = {
  // The workshop row keeps the opposite flank clear for passing traffic.
  road: [
    ['yard', -5, 4],
    ['power', -10, -3],
    ['refinery', 6, 2],
    ['extractor', 10, 5],
  ],
  // Leave the center open for a production line.
  fork: [
    ['yard', 0, 5],
    ['power', 6, 5],
    ['refinery', -7, 6],
    ['extractor', -11, 2],
  ],
  // A deep rear line leaves room for emplacements around the forward yard.
  battery: [
    ['yard', 0, -1],
    ['power', 1, 6],
    ['refinery', -10, 0],
    ['extractor', 6, 7],
  ],
  // Clear the approach to the runway for a future hangar.
  port: [
    ['yard', -5, 5],
    ['power', 0, 5],
    ['refinery', 7, 3],
    ['extractor', 11, 6],
  ],
} satisfies Record<string, Plot[]>;

function camp(front: Cell, direction: 'N' | 'E' | 'S' | 'W', plan?: keyof typeof plans, ...services: Plot[]): Camp {
  const [x, z] = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[direction];
  const plots: Plot[] = plan ? [...plans[plan], ...services] : [['yard', 0, 0], ...services];
  const depth = plan ? 8 : 4;
  return {
    front,
    line: [depth * x, depth * z],
    plots: plots.map(([type, side, back]) => [type, -z * side - x * back, x * side - z * back]),
  };
}
const camps: Record<string, Camp> = {
  G3: camp('C3', 'E', 'road'),
  G5: camp('B2', 'W', 'fork'),
  G6: camp('B2', 'N', 'road'),
  G7: camp('C3', 'N', 'battery'),
  G9: camp('C1', 'E', 'port'),
  C2: camp('B4', 'S'),
  C3: camp('B1', 'N', 'fork'),
  C5: camp('B3', 'W', 'road'),
  C6: camp('B3', 'N', 'battery'),
  C7: camp('E4', 'E', 'fork'),
  C8: camp('C2', 'N', 'fork'),
  C9: camp('C3', 'E', 'battery'),
  A3: camp('C3', 'S', 'fork'),
  A5: camp('D2', 'E', 'road'),
  A6: camp('C4', 'N', 'port'),
  A7: camp('C3', 'N', 'battery', ['alloysilo', -10, 5]),
  A9: camp('A5', 'W', 'port'),
  R2: camp('B2', 'N', undefined, ['extractor', -6, 2]),
  R3: camp('B3', 'N', 'road'),
  R4: camp('C3', 'E', 'fork'),
  R5: camp('C2', 'E', 'road', ['factory', -6, -2]),
  R6: camp('C1', 'N', 'fork'),
  R7: camp('C2', 'N', 'port'),
  R9: camp('C3', 'W', 'fork'),

  // The player starts the casting line. Keep both roads to the beds open.
  I2: { front: 'C3', line: [0, 3], plots: [] },
  // Keep the cart road clear for armor.
  I3: {
    front: 'B3',
    line: [0, 6],
    plots: [
      ['yard', 0, -4],
      ['power', -6, 0],
      ['extractor', -10, 3],
      ['refinery', 6, 0],
    ],
  },
  // A boarding party at the rail works, without a construction yard.
  I4: { front: 'C4', line: [0, -7], plots: [] },
  // Open plots on the bridge approach.
  I5: {
    front: 'C3',
    line: [8, 0],
    plots: [
      ['yard', -5, 0],
      ['power', -6, -5],
      ['power', -6, 4],
      ['refinery', 7, 4],
      ['extractor', -3, 9],
    ],
  },
  // A battery above North Scale, with production flanking the two terraces.
  I6: {
    front: 'C2',
    line: [0, 7],
    plots: [
      ['yard', 0, -6],
      ['power', -5, -5],
      ['power', 5, -6],
      ['refinery', 10, 2],
      ['extractor', -10, 3],
    ],
  },
  // The airfield faces north between the kilns. The hangars sit behind the screen.
  I7: {
    front: 'C4',
    line: [0, -7],
    plots: [
      ['yard', 0, 5],
      ['power', -7, 0],
      ['power', 6, 7],
      ['refinery', 10, -4],
      ['extractor', -10, -5],
    ],
  },
  // Split the vehicle lines above and below the guns' aim point. The mission
  // places the named repair yard and breach engine in the gap between them.
  I8: {
    front: 'B3',
    line: [9, 0],
    plots: [
      ['yard', -9, 0],
      ['power', -7, -7],
      ['power', -7, 6],
      ['refinery', 5, 7],
      ['extractor', -10, 10],
    ],
  },
  // Pentad's column turns east for the vault. A rear guard watches the south road.
  I9: {
    front: 'C1',
    line: [9, 0],
    plots: [
      ['yard', -7, -4],
      ['power', -6, -8],
      ['power', -10, 0],
      ['refinery', 5, 8],
      ['extractor', -10, 6],
      ['power', -12, 10],
    ],
  },
};

export function buildCamp(b: Battle, cell: Cell, tier: number) {
  const camp = camps[b.op.code];
  if (!camp?.plots.length) {
    b.post('yard', cell, 'Yard', 0, 'yard', 'support', tier);
    return;
  }
  const { tx, tz } = b.sim.map.campaign.cells[cell].center;
  const [dx, dz] = camp.line;
  const rally = b.sim.map.tileToWorld(tx + dx, tz + dz);
  for (const [type, x, z] of camp.plots) {
    const site = placeCampBuilding(b.sim, 0, type, cell, x, z, tier);
    if (!site) throw new Error('No plot for ' + type + ' in ' + b.op.code);
    if (type === 'yard')
      bindSite(b.sim, {
        key: 'yard',
        cell,
        label: b.op.commandId === 'chitin' ? 'Nexus' : 'Yard',
        team: 0,
        id: site.id,
        kind: 'building',
        role: 'support',
      });
    if (type === 'factory' && b.op.code === 'R5')
      bindSite(b.sim, {
        key: 'garage',
        cell,
        label: 'Folding garage',
        team: 0,
        id: site.id,
        kind: 'building',
        role: 'support',
      });
    if (type === 'factory' || type === 'droidbay' || type === 'helipad') b.sim.setRallyPoint(site.id, rally.x, rally.z);
  }
}

export function formColumn(b: Battle, cell: Cell, types: readonly string[]) {
  const camp = camps[b.op.code];
  // The deep nest and brood chamber are already under siege. Garrison
  // their center instead of assembling the screen beyond the buildings.
  if (!camp || b.op.code === 'C6' || b.op.code === 'C9') return b.spawn(0, cell, types);
  const { tx, tz } = b.sim.map.campaign.cells[cell].center;
  const [dx, dz] = camp.line;
  const towards = b.at(camp.front);
  // Lead with armor. Fill ranks back towards the workshops, facing the route.
  const width = Math.min(5, types.length);
  return types.map((type, i) => {
    const side = (i % width) - Math.floor(width / 2);
    const row = Math.floor(i / width);
    const x = tx + dx + (dx ? -Math.sign(dx) * row : side);
    const z = tz + dz + (dz ? -Math.sign(dz) * row : side);
    const unit = deployTroop(b.sim, 0, type, x, z, towards);
    if (!unit) throw new Error('No room for ' + type + ' in ' + b.op.code);
    return unit;
  });
}
