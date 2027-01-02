import { constructionGrant } from './mobilization.js';
import { refitCompany, refitWorks, returningCompany } from './company.js';
import { departure } from '../../../campaign/deadWeight/scenario.js';
import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { Battle, Cell } from './battle.js';
import { repeat } from './battle.js';
import { spawnSiteBuilding } from './sites.js';
import { buildCamp, formColumn } from './fieldCamps.js';

export function openingFunds(op: WarOperation) {
  const grant = constructionGrant(op);
  if (grant) return grant.credits;
  if (op.mode === 'Detachment') return 0;
  if (op.index === 2) return 3990;
  if (op.mode === 'Turnaround') return 2850;
  return op.index < 5 ? 3670 : op.index < 8 ? 5200 : 6750;
}

const roster: Record<string, string[]> = {
  I1: ['tank', 'tank', ...repeat(4, 'droid'), 'scout'],
  I2: repeat(4, 'droid'),
  I3: ['tank', 'scout', 'rocket', 'engineer', ...repeat(4, 'droid')],
  I4: ['tank', 'tank', 'engineer', 'engineer', 'scout', 'rocket', 'rocket', ...repeat(5, 'droid')],
  I6: ['tank', 'engineer', 'rocket', ...repeat(3, 'droid')],
  I7: ['tank', 'engineer', 'rocket', ...repeat(3, 'droid')],
  I8: ['tank', 'engineer', 'rocket', ...repeat(3, 'droid')],
  G1: ['skimmer', 'skimmer', 'scout', 'scout', 'scout', 'scout', ...repeat(4, 'rocket')],
  G2: ['skimmer', 'skimmer', 'engineer', 'engineer', ...repeat(4, 'droid')],
  G3: ['engineer', 'scout', 'tank', 'rocket', ...repeat(4, 'droid')],
  G4: [...repeat(4, 'scout'), 'engineer', 'engineer', ...repeat(3, 'skimmer')],
  G8: [
    'skimmer',
    'skimmer',
    'skimmer',
    'engineer',
    'engineer',
    'scout',
    'scout',
    ...repeat(5, 'rocket'),
    ...repeat(6, 'droid'),
  ],
  C1: [...repeat(13, 'droid'), ...repeat(4, 'rocket'), 'scout'],
  C2: [...repeat(7, 'droid'), 'rocket', 'rocket', 'engineer'],
  C4: ['engineer', 'engineer', ...repeat(3, 'tank'), ...repeat(10, 'droid'), ...repeat(4, 'rocket')],
  C6: ['tank', ...repeat(3, 'droid'), 'engineer'],
  C7: ['engineer', 'tank', ...repeat(3, 'droid'), 'rocket'],
  C8: [...repeat(3, 'droid'), 'rocket'],
  C9: [...repeat(3, 'droid'), 'rocket', 'tank', 'engineer'],
  A1: ['scout', 'scout', 'scout', 'skimmer', 'skimmer', ...repeat(5, 'droid'), 'rocket', 'rocket'],
  A2: ['tank', 'tank', 'scout', 'engineer', ...repeat(4, 'droid')],
  A4: ['engineer', 'engineer', 'engineer', 'tank', 'tank', 'skimmer', 'skimmer', 'scout', ...repeat(5, 'droid')],
  A8: [
    'dropship',
    'dropship',
    'gunship',
    'gunship',
    'interceptor',
    'engineer',
    'engineer',
    ...repeat(6, 'droid'),
    'rocket',
    'rocket',
  ],
  A9: ['tank', 'engineer', ...repeat(3, 'droid'), 'rocket'],
  R1: ['towrig', 'scout', 'scout', 'scout', 'tank', 'rocket', 'rocket', ...repeat(4, 'droid')],
  R2: ['salvager', 'towrig', 'tank', 'rocket', ...repeat(5, 'droid')],
  R3: ['towrig', 'towrig', 'scout', 'tank', ...repeat(4, 'droid')],
  R4: ['towrig', 'towrig', 'scout', 'tank', 'rocket', 'engineer'],
  R5: ['scout', 'tank', 'towrig'],
  R8: [
    'towrig',
    'towrig',
    'salvager',
    'scout',
    'tank',
    'tank',
    'tank',
    'rocket',
    'rocket',
    'rocket',
    ...repeat(6, 'droid'),
  ],
  R9: ['towrig', 'towrig', 'tank', 'scout', 'engineer', ...repeat(3, 'droid'), 'rocket'],
};

export function powerUp(b: Battle, home: Cell, team = 0) {
  b.sim.recalculateEconomy();
  for (let i = 0; i < 6 && b.sim.teams[team].lowPower; i++) {
    spawnSiteBuilding(b.sim, team, home, 'power', 1, i);
    b.sim.recalculateEconomy();
  }
}
export function outpost(b: Battle, cell: Cell, tier = 2) {
  const base = (type: string) => spawnSiteBuilding(b.sim, 0, cell, type, tier, b.buildings.length);
  if (!b.buildings.some((x) => x.team === 0 && x.hp > 0 && x.type === 'yard')) base('yard');
  for (const type of ['power', 'refinery', 'droidbay', 'factory']) {
    if (!b.buildings.some((x) => x.team === 0 && x.hp > 0 && x.type === type)) base(type);
  }
  refitWorks(b);
  powerUp(b, cell);
  b.say(cell, 'Field works online', 'forge');
}

export function muster(b: Battle) {
  const { op, player } = b,
    cell = departure(op),
    funds = openingFunds(op);
  const tier = op.index === 2 ? 1 : op.index < 5 ? 2 : 3;
  player.baseAlloyStorage = Math.max(player.baseAlloyStorage, constructionGrant(op)?.alloy ?? 0);
  player.baseStorage = Math.max(2000, funds);
  player.credits = funds;
  if (op.mode === 'Build' || op.mode === 'Mobile') buildCamp(b, cell, tier);
  const { types, crews } = returningCompany(b, openingUnits(op));
  refitCompany(b, formColumn(b, cell, types), crews);
  refitWorks(b);
  if (op.code === 'C9') b.pawn('observer', 'C2', 'Locust', 0, 'scout', 'support');
  // The I2 grant already includes the chapter stipend. The extra hull never
  // changes the amount available for the first three buildings.
  if (op.code === 'I2' && b.past('I1', 'press')) b.pawn('loan', 'C4', 'Press hull', 0, 'tank', 'support', false);
  if (op.code === 'I9' && b.past('I8', 'venn')) {
    const reserves = b.spawn(0, 'B1', ['siege', 'siege', 'rocket', 'rocket']);
    if (reserves.length) b.radio('I9', 'B1');
  }
  if (op.code === 'A2' && b.past('A1', 'pier')) b.post('pier', 'C4', 'Pier gun', 0, 'turret', 'support');
  if (op.code === 'C7' && b.past('C6', 'titan'))
    b.pawn('survivor', 'A4', 'Hive-Titan', 0, 'leviathan', 'support', false);
  if (op.code === 'G5' && b.past('G4', 'gun')) b.spawn(0, 'C3', ['siege']);
  if (op.code === 'R6' && b.past('R5', 'garage')) b.spawn(0, cell, ['tank', 'towrig']);
}

export function fund(b: Battle) {
  const { op, player } = b;
  if (op.mode !== 'Detachment' && op.index !== 2 && op.mode !== 'Turnaround') powerUp(b, departure(op));
  b.sim.recalculateEconomy();
  player.credits = openingFunds(op);
  player.alloy = Math.min(
    player.alloyStorageCap,
    constructionGrant(op)?.alloy ??
      (op.code === 'C1' ? 180 : op.mode === 'Detachment' ? 0 : op.index === 2 ? 100 : op.index < 6 ? 400 : 825)
  );
}

export function openingUnits(op: WarOperation) {
  // Construction missions start with a screen. The player produces the
  // line troops and air wing, with the same crew slots on victory and arrival.
  return roster[op.code] ?? ['tank', 'engineer', 'scout', ...repeat(op.index === 3 ? 4 : 3, 'droid'), 'rocket'];
}
