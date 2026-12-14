import { getBuildingEdgeDist } from '../worldSystemHelpers.js';

interface Site {
  id: number;
  team: number;
  x: number;
  z: number;
  w?: number;
  h?: number;
  hp: number;
  maxHp: number;
  buildProgress?: number;
}
interface Worker {
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  state?: string;
  isEngineer?: boolean;
  isDecoy?: boolean;
  garrisonedIn?: unknown;
  boardTargetId?: unknown;
  empTimer?: number;
  hasRelicId?: unknown;
  engineerTargetId?: unknown;
  waypoints?: readonly unknown[];
}

interface RepairWorld<T extends Worker = Worker> {
  units?: readonly T[];
  isAllyTeam?: (team: number, other: number) => boolean;
}

export const SAPPER_REACH = 2.4;

export function operationalSapper(u: Worker): boolean {
  return (
    (u.type === 'engineer' || !!u.isEngineer) &&
    u.hp > 0 &&
    !u.isDecoy &&
    u.garrisonedIn == null &&
    u.boardTargetId == null &&
    (u.empTimer ?? 0) <= 1.5
  );
}

/** The wrench calls one idle Sapper. Never redirect a Core carrier, an
 * existing repair, a queued order or a teammate's unit. */
export function availableWonderSapper<T extends Worker>(
  sim: RepairWorld<T>,
  team: number,
  wonder: Site
): T | undefined {
  if (wonder.team !== team || wonder.hp <= 0 || wonder.hp >= wonder.maxHp || (wonder.buildProgress ?? 1) < 1) return;
  let closest: T | undefined,
    best = Infinity;
  for (const u of sim.units ?? []) {
    if (u.team !== team || u.state !== 'IDLE' || u.hasRelicId != null || u.waypoints?.length || !operationalSapper(u))
      continue;
    const d = getBuildingEdgeDist(u.x, u.z, wonder);
    if (d < best) {
      best = d;
      closest = u;
    }
  }
  return closest;
}

/** Distinguish an on-site Sapper from one still travelling to the Wonder. */
export function hasWonderCrew(sim: RepairWorld, wonder: Site): boolean {
  for (const u of sim.units ?? []) {
    if (u.state !== 'ENGINEER_ACTION' || u.engineerTargetId !== wonder.id || !operationalSapper(u)) continue;
    if (u.team !== wonder.team && !sim.isAllyTeam?.(u.team, wonder.team)) continue;
    if (getBuildingEdgeDist(u.x, u.z, wonder) <= SAPPER_REACH) return true;
  }
  return false;
}
