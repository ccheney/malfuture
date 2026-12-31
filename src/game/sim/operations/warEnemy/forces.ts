import type { CampaignCommandId, SurveyGridCoord as Cell } from '../../../campaign/types.js';
import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { WarFront } from './orders.js';

export type Role = 'guard' | 'probe' | 'line' | 'flank' | 'battery' | 'claim' | 'tow' | 'wing' | 'reserve';
export type Soldier =
  | 'droid'
  | 'rocket'
  | 'scout'
  | 'tank'
  | 'engineer'
  | 'purge'
  | 'flamer'
  | 'siege'
  | 'railgun'
  | 'towrig'
  | 'gunship'
  | 'interceptor'
  | 'skimmer'
  | 'empwalker'
  | 'swarmer'
  | 'logistics';

export interface Detachment {
  readonly role: Role;
  readonly cell: Cell;
  /** Earliest commitment in seconds. Every vehicle is killable from frame one. */
  readonly ready: number;
  readonly troops: readonly Soldier[];
}

type OrderOfBattle = Partial<Record<CampaignCommandId, readonly Detachment[]>>;

function squad(role: Role, cell: Cell, ready: number, mix: Partial<Record<Soldier, number>>): Detachment {
  const troops = (Object.keys(mix) as Soldier[]).flatMap((type) => Array<Soldier>(mix[type]!).fill(type));
  return { role, cell, ready, troops };
}

const assault = (cell: Cell, ready: number, mix: Partial<Record<Soldier, number>>) => squad('line', cell, ready, mix);
const guard = (cell: Cell, mix: Partial<Record<Soldier, number>>) => squad('guard', cell, 0, mix);
const claim = (cell: Cell, ready: number, count = 1) => squad('claim', cell, ready, { engineer: count });
const probe = (cell: Cell, ready: number, count = 1) => squad('probe', cell, ready, { scout: count });
const flank = (cell: Cell, ready: number, mix: Partial<Record<Soldier, number>>) => squad('flank', cell, ready, mix);
const tow = (cell: Cell, ready: number, count = 1) => squad('tow', cell, ready, { towrig: count });

/**
 * The scenario owns unique actors (crawler, train, bore, walker, etc.).
 * These are their escorts. Guarding, probing and reserve groups are separate
 * bodies on the map, so a raid on a muster point removes a future attack.
 */
const formations: Readonly<Record<string, OrderOfBattle>> = {
  I1: { aurelia: [assault('D2', 0, { droid: 4 }), flank('D4', 4, { scout: 2 })] },
  I2: { rustborn: [guard('C1', { droid: 2 }), assault('B1', 52, { droid: 2 }), flank('D1', 79, { droid: 2 })] },
  I3: {
    rustborn: [
      guard('B5', { droid: 2, rocket: 1 }),
      guard('C3', { tank: 1, droid: 1 }),
      probe('B3', 18),
      assault('B4', 54, { droid: 3, tank: 1 }),
      flank('C5', 81, { scout: 2 }),
      tow('C4', 11),
    ],
  },
  I4: {
    glassbone: [
      guard('A2', { droid: 2 }),
      guard('E5', { rocket: 1, droid: 2 }),
      probe('B1', 8),
      assault('C1', 41, { droid: 2, scout: 1 }),
      claim('B1', 54, 2),
    ],
  },
  I5: {
    aurelia: [
      guard('D1', { droid: 3, rocket: 1 }),
      guard('D3', { tank: 1, droid: 2 }),
      probe('E4', 19),
      assault('E5', 48, { tank: 2, droid: 2 }),
      flank('E5', 80, { skimmer: 2 }),
      claim('E4', 94),
    ],
  },
  I6: {
    chitin: [
      guard('B3', { rocket: 1, droid: 3 }),
      guard('D3', { droid: 2, tank: 1 }),
      assault('C4', 17, { droid: 4, tank: 2 }),
      flank('E4', 51, { scout: 2, droid: 3 }),
      squad('reserve', 'D5', 87, { droid: 4, rocket: 2 }),
    ],
  },
  I7: {
    aurelia: [
      guard('E3', { rocket: 3, tank: 1 }),
      squad('wing', 'E1', 20, { gunship: 2, interceptor: 1 }),
      assault('E2', 49, { droid: 3, tank: 1 }),
      flank('E1', 80, { skimmer: 2 }),
    ],
    chitin: [probe('A1', 7, 2), assault('A2', 24, { droid: 6, tank: 2 }), flank('B1', 61, { droid: 4, rocket: 2 })],
  },
  I8: {
    glassbone: [
      guard('B3', { droid: 2, rocket: 1 }),
      guard('C3', { tank: 2, rocket: 1 }),
      guard('E3', { droid: 3, rocket: 1 }),
      probe('C2', 15, 2),
      assault('D3', 38, { droid: 3, tank: 2 }),
      claim('D2', 63, 2),
    ],
    aurelia: [probe('D5', 2, 2), assault('E5', 11, { tank: 3, rocket: 2 }), flank('C5', 45, { skimmer: 2 })],
  },
  I9: {
    aurelia: [
      guard('E5', { tank: 2, rocket: 2 }),
      guard('C1', { droid: 4, rocket: 1 }),
      probe('D3', 12, 2),
      assault('E4', 30, { tank: 3, droid: 4, rocket: 2 }),
      claim('E4', 39, 2),
      squad('wing', 'E5', 65, { gunship: 2, interceptor: 2 }),
    ],
    chitin: [assault('A4', 7, { droid: 7, tank: 2 }), flank('A5', 44, { droid: 5, rocket: 3 }), claim('A5', 33)],
  },
  G1: { ironbloom: [guard('A1', { droid: 2 }), guard('A2', { droid: 1 }), assault('D3', 19, { droid: 2 })] },
  G2: {
    chitin: [
      guard('D2', { droid: 2 }),
      guard('A3', { droid: 2 }),
      assault('D2', 48, { droid: 3, rocket: 1 }),
      flank('A3', 76, { droid: 3 }),
    ],
  },
  G3: {
    rustborn: [
      guard('C3', { droid: 2, rocket: 1 }),
      guard('C1', { droid: 2 }),
      guard('E1', { droid: 2 }),
      probe('C1', 16, 2),
      assault('D2', 46, { droid: 2, tank: 1 }),
      tow('E1', 18),
    ],
  },
  G4: {
    ironbloom: [
      guard('A1', { droid: 2, rocket: 1 }),
      guard('B1', { droid: 2 }),
      assault('C1', 45, { tank: 1, droid: 2 }),
      claim('C1', 44, 2),
      squad('reserve', 'B2', 72, { droid: 3 }),
    ],
  },
  G5: {
    aurelia: [
      guard('E2', { tank: 2, rocket: 2 }),
      guard('B2', { droid: 3 }),
      probe('D2', 21),
      assault('D1', 51, { droid: 3, tank: 2 }),
      flank('E4', 78, { skimmer: 2 }),
      claim('E2', 78),
    ],
  },
  G6: {
    chitin: [assault('E5', 9, { droid: 6, tank: 2 }), flank('E4', 32, { droid: 5, rocket: 2 })],
    aurelia: [
      guard('B2', { skimmer: 2 }),
      guard('D2', { rocket: 2, tank: 1 }),
      assault('E3', 38, { tank: 2, skimmer: 1 }),
      squad('wing', 'E3', 72, { gunship: 2, interceptor: 1 }),
    ],
  },
  G7: {
    rustborn: [
      guard('E5', { droid: 3, tank: 1 }),
      probe('D4', 18, 2),
      tow('E5', 14, 2),
      assault('E4', 36, { droid: 4, tank: 2 }),
      flank('E5', 87, { flamer: 2 }),
    ],
    ironbloom: [
      guard('A1', { rocket: 2, tank: 1 }),
      assault('A2', 12, { droid: 4, tank: 2 }),
      squad('battery', 'A1', 21, { siege: 1 }),
      claim('B1', 34),
    ],
  },
  G8: {
    aurelia: [guard('C3', { droid: 2, rocket: 1 }), assault('D2', 22, { droid: 3 }), flank('C4', 42, { scout: 2 })],
    chitin: [assault('E4', 20, { droid: 4 }), flank('D4', 54, { rocket: 2, droid: 2 })],
  },
  G9: {
    ironbloom: [
      guard('E1', { tank: 2, rocket: 2 }),
      probe('D1', 10, 2),
      assault('D2', 23, { tank: 3, droid: 4 }),
      squad('battery', 'E1', 33, { siege: 2 }),
      claim('D1', 43, 2),
    ],
    aurelia: [
      guard('E5', { rocket: 2, droid: 3 }),
      assault('D4', 19, { tank: 2, droid: 3 }),
      flank('E3', 41, { skimmer: 2 }),
      claim('D4', 27, 2),
      squad('wing', 'E5', 71, { gunship: 2, interceptor: 1 }),
    ],
  },
  C1: { ironbloom: [guard('C5', { droid: 2 }), assault('C4', 17, { tank: 1, droid: 2 })] },
  C2: {
    rustborn: [
      guard('E1', { droid: 3 }),
      probe('B4', 23),
      assault('D2', 49, { droid: 3 }),
      flank('E2', 77, { scout: 1, droid: 2 }),
    ],
  },
  C3: {
    aurelia: [
      guard('B1', { droid: 2 }),
      guard('D1', { droid: 2, rocket: 1 }),
      probe('D2', 17),
      assault('C2', 42, { tank: 1, droid: 3 }),
      flank('E1', 69, { scout: 2 }),
    ],
  },
  C4: {
    glassbone: [
      guard('A2', { droid: 2 }),
      guard('E2', { droid: 2, rocket: 1 }),
      guard('E5', { droid: 2, tank: 1 }),
      probe('C3', 13),
      assault('D4', 47, { tank: 1, droid: 3 }),
      claim('E4', 70),
    ],
  },
  C5: {
    aurelia: [
      guard('E2', { rocket: 2, droid: 2 }),
      assault('D2', 30, { tank: 2, droid: 2 }),
      flank('E3', 61, { scout: 2 }),
    ],
    rustborn: [probe('E5', 2, 2), tow('E5', 8), assault('D5', 12, { tank: 2, droid: 2 })],
  },
  C6: {
    ironbloom: [
      guard('C1', { droid: 4, rocket: 2 }),
      guard('C2', { tank: 2, droid: 2 }),
      probe('D2', 8, 2),
      assault('C2', 27, { tank: 2, droid: 3 }),
      claim('D2', 24, 2),
      squad('reserve', 'B1', 61, { tank: 2, rocket: 2 }),
    ],
  },
  C7: {
    glassbone: [
      guard('B1', { rocket: 2, droid: 2 }),
      probe('A2', 13, 2),
      assault('B2', 33, { droid: 3, tank: 2 }),
      flank('B1', 75, { scout: 2, flamer: 1 }),
    ],
    aurelia: [
      guard('D1', { droid: 3, tank: 1 }),
      assault('D2', 38, { tank: 2, droid: 4 }),
      flank('E2', 47, { skimmer: 2 }),
      squad('wing', 'D1', 88, { gunship: 2 }),
    ],
  },
  C8: {
    rustborn: [probe('E1', 2, 2), assault('E1', 5, { tank: 2, droid: 4 }), flank('D2', 21, { scout: 2 })],
    ironbloom: [
      assault('A1', 3, { tank: 3, droid: 4 }),
      probe('A1', 1, 2),
      squad('battery', 'A1', 9, { siege: 1 }),
      claim('A1', 6),
    ],
  },
  // The two raiders have no factories. The opening clash at C2 puts all
  // four armies on each other's scopes before the player enters the fray.
  C9: {
    aurelia: [
      guard('E3', { droid: 3, tank: 1 }),
      assault('C2', 0, { droid: 3, tank: 1 }),
      flank('E1', 9, { tank: 2, skimmer: 2 }),
      claim('E2', 25, 2),
    ],
    ironbloom: [
      assault('C2', 0, { tank: 2, droid: 4 }),
      squad('battery', 'C2', 0, { siege: 2 }),
      flank('B2', 11, { tank: 2, droid: 4 }),
      claim('A1', 15, 2),
    ],
    // Crossing the stairs takes the capture team longer than the probes.
    // They can seize the radar after the guns have fired on the socket.
    glassbone: [assault('C1', 0, { droid: 4 }), probe('C2', 0, 2), claim('C1', 32, 2)],
    rustborn: [
      probe('D2', 0, 2),
      tow('C2', 0),
      tow('E5', 14),
      assault('E5', 7, { scout: 2, tank: 2 }),
      claim('E5', 18),
    ],
  },
  A1: {
    ironbloom: [guard('C1', { droid: 2 }), assault('D2', 14, { droid: 2 }), flank('B3', 29, { rocket: 1, droid: 1 })],
  },
  A2: {
    glassbone: [
      guard('E1', { rocket: 1, droid: 2 }),
      probe('D2', 26, 2),
      assault('E1', 57, { droid: 3 }),
      flank('C1', 63, { scout: 1, droid: 2 }),
    ],
  },
  A3: {
    chitin: [
      guard('C5', { droid: 3 }),
      probe('C4', 14, 2),
      assault('C5', 30, { droid: 5, tank: 1 }),
      flank('E4', 56, { droid: 3, rocket: 1 }),
    ],
  },
  A4: {
    rustborn: [
      guard('A3', { droid: 3, rocket: 1 }),
      guard('D4', { droid: 2 }),
      assault('C4', 31, { tank: 1, droid: 3 }),
      flank('E4', 48, { scout: 2 }),
      tow('B4', 25),
    ],
  },
  A5: {
    ironbloom: [
      guard('C1', { droid: 3, rocket: 2 }),
      assault('C2', 33, { tank: 3, droid: 2 }),
      squad('reserve', 'B1', 88, { tank: 2 }),
    ],
    glassbone: [probe('A1', 9, 2), flank('A2', 26, { tank: 2, scout: 2 }), claim('A1', 41)],
  },
  A6: {
    rustborn: [
      guard('A3', { droid: 3, tank: 1 }),
      guard('C1', { droid: 3, rocket: 2 }),
      probe('D2', 9, 2),
      assault('B2', 31, { tank: 2, rocket: 2 }),
      tow('C1', 22),
      flank('E3', 69, { scout: 2, flamer: 1 }),
    ],
  },
  A7: {
    chitin: [
      guard('E2', { tank: 1, droid: 4 }),
      assault('E3', 22, { droid: 5, tank: 2 }),
      flank('E4', 46, { droid: 3, rocket: 2 }),
    ],
    ironbloom: [
      guard('A2', { tank: 2, rocket: 2 }),
      assault('B3', 27, { droid: 3, tank: 2 }),
      squad('battery', 'A2', 47, { siege: 1 }),
      claim('A2', 74),
    ],
  },
  A8: {
    rustborn: [
      guard('E5', { droid: 3, tank: 1 }),
      probe('D4', 5, 2),
      assault('E5', 22, { droid: 4, tank: 1 }),
      tow('D5', 25),
    ],
    glassbone: [
      guard('C1', { droid: 3, rocket: 1 }),
      assault('E1', 10, { tank: 2, droid: 3 }),
      flank('C2', 30, { scout: 2 }),
    ],
  },
  A9: {
    ironbloom: [
      guard('A5', { tank: 2, rocket: 2 }),
      probe('B4', 6, 2),
      assault('C4', 17, { droid: 4, tank: 2 }),
      squad('reserve', 'A4', 62, { tank: 2, droid: 4 }),
      claim('A4', 43, 2),
    ],
    chitin: [
      assault('D4', 5, { tank: 2, droid: 5 }),
      flank('C4', 24, { droid: 4, rocket: 2 }),
      squad('reserve', 'A3', 68, { tank: 1, droid: 4 }),
    ],
  },
  R1: { aurelia: [guard('D4', { droid: 2 }), assault('D3', 12, { droid: 2 }), flank('D2', 23, { scout: 1 })] },
  R2: {
    glassbone: [
      guard('E5', { droid: 2 }),
      probe('E3', 19, 2),
      assault('D2', 43, { droid: 3 }),
      flank('C2', 69, { droid: 3 }),
    ],
  },
  R3: {
    ironbloom: [
      guard('B1', { droid: 2, rocket: 1 }),
      assault('B2', 37, { tank: 2, droid: 2 }),
      squad('reserve', 'B1', 79, { tank: 1, droid: 3 }),
    ],
  },
  R4: {
    aurelia: [
      guard('E1', { rocket: 2, droid: 2 }),
      assault('C2', 34, { tank: 1, skimmer: 2 }),
      flank('D2', 61, { scout: 2 }),
      claim('C3', 22),
    ],
  },
  R5: {
    chitin: [assault('A5', 21, { droid: 7, tank: 2 }), flank('A5', 46, { droid: 4, rocket: 2 })],
    glassbone: [
      guard('E5', { rocket: 2, tank: 2, droid: 2 }),
      guard('E3', { droid: 3 }),
      probe('E2', 23, 2),
      assault('D2', 42, { tank: 2, droid: 2 }),
      flank('E3', 74, { scout: 2 }),
    ],
  },
  R6: {
    aurelia: [
      guard('C4', { droid: 3, tank: 2, rocket: 1 }),
      probe('C1', 13, 2),
      assault('D3', 33, { tank: 2, droid: 2 }),
      squad('wing', 'C5', 56, { gunship: 2, interceptor: 1 }),
      flank('C3', 74, { skimmer: 2 }),
    ],
  },
  R7: {
    glassbone: [
      guard('E2', { rocket: 3, droid: 2 }),
      probe('D4', 9, 2),
      assault('D3', 31, { tank: 2, droid: 3 }),
      flank('E3', 71, { skimmer: 3 }),
      claim('E2', 56),
    ],
    ironbloom: [
      guard('C1', { rocket: 2, tank: 1 }),
      assault('C2', 25, { tank: 3, droid: 3 }),
      squad('reserve', 'B1', 78, { tank: 2, rocket: 3 }),
      claim('C1', 52),
    ],
  },
  R8: {
    chitin: [assault('C3', 5, { tank: 2, droid: 6 }), flank('D3', 41, { droid: 5, rocket: 2 })],
    ironbloom: [
      guard('E1', { tank: 2, rocket: 2 }),
      assault('E4', 18, { droid: 4, tank: 2 }),
      claim('E3', 38),
      tow('E4', 9),
    ],
  },
  R9: {
    // Both ground forces leave 15s for the C3 tow order. Keep their
    // approach staggered and the air raid and reserve on the original clock.
    aurelia: [
      guard('A1', { droid: 3, tank: 2, rocket: 2 }),
      probe('C2', 23, 2),
      assault('B2', 36, { droid: 4, tank: 3 }),
      flank('A2', 49, { skimmer: 3 }),
      squad('wing', 'A1', 60, { gunship: 2, interceptor: 2 }),
      claim('B2', 48, 2),
    ],
    chitin: [
      assault('C5', 22, { droid: 7, tank: 2 }),
      flank('D4', 47, { droid: 4, tank: 2 }),
      squad('reserve', 'C5', 68, { droid: 5, rocket: 2 }),
    ],
  },
};

export function startingGroups(op: WarOperation, front: WarFront): readonly Detachment[] {
  const groups = formations[op.code]?.[front.faction];
  if (!groups?.length) throw new Error(`No troops for ${front.faction} in ${op.id}`);
  return groups;
}
