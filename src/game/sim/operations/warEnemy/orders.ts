import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { CampaignCommandId, SurveyGridCoord as Cell } from '../../../campaign/types.js';
import { startingGroups } from './forces.js';

/** Each entry is one independent command, never an arrival lane or a wave. */
export interface WarFront {
  readonly faction: CampaignCommandId;
  readonly origin: Cell;
  readonly production: boolean;
  readonly advance: readonly Cell[];
  readonly flank: Cell;
}

function post(
  faction: CampaignCommandId,
  origin: Cell,
  advance: readonly Cell[],
  flank: Cell,
  production = false
): WarFront {
  return { faction, origin, advance, flank, production };
}

const I = 'ironbloom',
  G = 'glassbone',
  C = 'chitin',
  A = 'aurelia',
  R = 'rustborn';

// Public map objectives are valid navigation orders. Attacks against live units
// and assets still require the issuing seat's own visibility and detection.
const fronts: Readonly<Record<string, readonly WarFront[]>> = {
  I1: [post(A, 'E2', ['D2', 'C3', 'B3', 'B4'], 'D4')],
  I2: [post(R, 'C1', ['B2', 'B3', 'C4'], 'D3', true)],
  I3: [post(R, 'B5', ['B4', 'B3', 'B1'], 'C3', true)],
  I4: [post(G, 'B1', ['A2', 'B3', 'C5'], 'E5')],
  I5: [post(A, 'E5', ['D3', 'D1', 'A3'], 'C4', true)],
  I6: [post(C, 'C4', ['C3', 'C2', 'C1'], 'E3', true)],
  I7: [post(A, 'E1', ['E3', 'D4', 'C5'], 'B4', true), post(C, 'A1', ['B2', 'B4', 'D4'], 'E3')],
  I8: [post(G, 'E3', ['C3', 'B3', 'A3'], 'C2', true), post(A, 'D5', ['E3', 'C3', 'B3'], 'E2')],
  I9: [post(A, 'E5', ['D2', 'C1', 'B2'], 'C4', true), post(C, 'A5', ['B2', 'C1', 'D2'], 'C3')],
  G1: [post(I, 'A1', ['A2', 'C3', 'C5'], 'E3')],
  G2: [post(C, 'D2', ['C3', 'C5'], 'A3', true)],
  G3: [post(R, 'E1', ['C1', 'C3', 'A5'], 'E3', true)],
  G4: [post(I, 'C1', ['B2', 'C3', 'C4'], 'B4', true)],
  G5: [post(A, 'E2', ['B2', 'C3'], 'D4', true)],
  G6: [post(C, 'E5', ['D4', 'C4', 'B2', 'A5'], 'B4'), post(A, 'E3', ['D2', 'B2', 'A5'], 'C4', true)],
  G7: [post(R, 'E5', ['C3', 'A1', 'B5'], 'D3', true), post(I, 'A1', ['B2', 'C3', 'E5'], 'A3')],
  G8: [post(A, 'C3', ['D2', 'E3', 'B3'], 'C4'), post(C, 'E4', ['D2', 'C3', 'E3'], 'D3')],
  G9: [post(I, 'E1', ['C1', 'B3', 'A1'], 'C2', true), post(A, 'E5', ['D3', 'C1', 'B3'], 'D2', true)],
  C1: [post(I, 'C5', ['C4', 'C3', 'C1'], 'A3')],
  C2: [post(R, 'E1', ['B4', 'C2'], 'E3', true)],
  C3: [post(A, 'C1', ['D1', 'C3', 'B5'], 'B1', true)],
  C4: [post(G, 'E5', ['E2', 'A2', 'A5'], 'C4', true)],
  C5: [post(A, 'E2', ['D3', 'C3'], 'B3', true), post(R, 'E5', ['E2', 'D3', 'C3'], 'C4')],
  C6: [post(I, 'C2', ['D2', 'D3', 'C4', 'B5'], 'B3', true)],
  C7: [post(G, 'B1', ['A4', 'D1'], 'B3', true), post(A, 'D1', ['E4', 'B1'], 'D3', true)],
  C8: [post(R, 'E1', ['D2', 'C2', 'B3', 'A5'], 'D4'), post(I, 'A1', ['B2', 'C2', 'D3', 'E4', 'E5'], 'B4')],
  C9: [
    post(A, 'E1', ['E3', 'D3', 'C3'], 'C4', true),
    post(I, 'A1', ['B2', 'C2', 'D2', 'C3'], 'B3', true),
    post(G, 'C1', ['C2', 'B2', 'C3'], 'B3'),
    post(R, 'E5', ['D3', 'D2', 'C3'], 'C4'),
  ],
  A1: [post(I, 'C1', ['D2', 'B4', 'B5'], 'C3')],
  A2: [post(G, 'E1', ['D2', 'C4'], 'B2', true)],
  A3: [post(C, 'C5', ['C3', 'C1', 'C2'], 'E3', true)],
  A4: [post(R, 'A3', ['C4', 'D4', 'B2'], 'B4')],
  A5: [post(I, 'C1', ['C2', 'C4'], 'E1', true), post(G, 'A1', ['D2', 'C4'], 'B4')],
  A6: [post(R, 'C1', ['D2', 'C4', 'C5'], 'A3', true)],
  A7: [post(C, 'E2', ['D2', 'C3', 'C5'], 'E4', true), post(I, 'A2', ['B3', 'C3', 'D2'], 'C5', true)],
  A8: [post(R, 'E5', ['C5', 'C1'], 'A2'), post(G, 'E1', ['C1', 'A2'], 'E5')],
  A9: [post(I, 'A5', ['B4', 'C4', 'D4', 'D3'], 'A3', true), post(C, 'D4', ['D3', 'A3', 'C2'], 'E2')],
  R1: [post(A, 'D4', ['D3', 'D2'], 'B3')],
  R2: [post(G, 'E5', ['E3', 'D2', 'B2', 'B4'], 'C4', true)],
  R3: [post(I, 'B1', ['C2', 'B3', 'B5'], 'D3', true)],
  R4: [post(A, 'E1', ['C2', 'C3', 'A4'], 'B4', true)],
  R5: [post(C, 'A5', ['A4', 'A3', 'B3', 'C2', 'D2', 'E3'], 'D4'), post(G, 'E5', ['E3', 'C2', 'A3'], 'D4', true)],
  R6: [post(A, 'C4', ['D2', 'E3'], 'C1', true)],
  R7: [post(G, 'E2', ['D4', 'A5'], 'C2', true), post(I, 'C1', ['C2', 'A5'], 'D4', true)],
  R8: [post(C, 'C3', ['B4', 'E4'], 'C4'), post(I, 'E4', ['C3', 'B4'], 'E1')],
  R9: [post(A, 'A1', ['C1', 'C3', 'E4'], 'D4', true), post(C, 'C5', ['C3', 'E4', 'C1'], 'D4')],
};

export function warFronts(op: WarOperation): readonly WarFront[] {
  const orders = fronts[op.code];
  if (!orders || orders.length !== op.enemies.length || orders.some((plan, i) => plan.faction !== op.enemies[i])) {
    throw new Error(`Invalid battle order for ${op.id}`);
  }
  return orders;
}

export function warEnemyOrigins(op: WarOperation): readonly Cell[] {
  return warFronts(op).map((f) => f.origin);
}

export function warEnemyBases(op: WarOperation): readonly Cell[] {
  return warFronts(op)
    .filter((f) => f.production)
    .map((f) => f.origin);
}

/** Ready positions and objectives need a passable landing even off the main road. */
export function warEnemyLanes(op: WarOperation): readonly Cell[] {
  return warFronts(op).flatMap((front) => [
    ...front.advance,
    front.flank,
    ...startingGroups(op, front).map((group) => group.cell),
  ]);
}
