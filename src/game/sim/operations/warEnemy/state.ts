import type { SurveyGridCoord as Cell } from '../../../campaign/types.js';
import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { SimBuildingState, SimUnitState } from '../../../simulation.js';
import type { Field } from '../types.js';
import type { warSites } from '../war/sites.js';
import type { Role } from './forces.js';
import type { WarFront } from './orders.js';

export interface Point {
  x: number;
  z: number;
}
export type Contact = SimUnitState | SimBuildingState;
export type WarOrder = 'attack' | 'defend' | 'withdraw';

export interface Column {
  ids: number[];
  role: Role;
  home: Cell;
  /** Time of release, independent of global clock/cinematics. */
  ready: number;
  /** Public route, not a list of privately tracked targets. */
  route: Cell[];
  leg: number;
  regroup?: number;
  probed?: boolean;
  protectedId?: number;
  diverted?: WarOrder;
  next?: Point;
  lastPosition?: Point;
  lastProgress?: number;
  heat?: { id: number; cell: Cell };
}

export interface Report extends Point {
  id: number;
  type: string;
  seen: number;
  heat: number;
}

/**
 * One record per seat. Persist the exact command state beside mission flags.
 * Members are positive entity IDs, never simulation pointers. No mutable module
 * cache survives a checkpoint rewind, new game or another concurrent match.
 */
export interface ArmyState {
  columns: Column[];
  works: number;
  yard: number;
  lastQueue: number;
  purchase: number;
  recruiting?: { type: string; trainer: number; before: number };
  stopped?: boolean;
  reserveUsed?: boolean;
  reports: Report[];
  ambush?: Point;
  /** Where the displaced Rustborn yard was last headed. */
  relocate?: Point;
  convoy?: number;
  salvaged?: boolean;
  resting?: Record<number, Point & { until: number }>;
}

export interface Command {
  sim: Field;
  op: WarOperation;
  team: number;
  front: WarFront;
  now: number;
  state: ArmyState;
  sites: ReturnType<typeof warSites>;
  visible: Contact[];
}

export function loadArmy(sim: Field, team: number): ArmyState | undefined {
  const encoded = sim.campaignRuntime?.getFlag(`dw:army:${team}`);
  if (typeof encoded !== 'string') return;
  return JSON.parse(encoded) as ArmyState;
}

export function saveArmy(sim: Field, team: number, state: ArmyState): void {
  sim.campaignRuntime!.setFlag(`dw:army:${team}`, JSON.stringify(state));
}

export function center(sim: Field, cell: Cell): Point {
  return sim.map.campaign.cells[cell].worldCenter;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function members(sim: Field, team: number, column: Column): SimUnitState[] {
  const units: SimUnitState[] = [];
  for (const id of column.ids) {
    const unit = sim.unitById.get(id);
    if (unit?.team === team && unit.hp > 0 && !unit.dead) units.push(unit);
  }
  return units;
}

export function commandTime(sim: Field): number {
  return Number(sim.campaignRuntime?.getFlag('dw:army:time') ?? 0);
}
