import type { SimBuildingState } from '../../../../simulation.js';
import { armed, distance, live, type Battle, type Cell } from '../battle.js';
import { bindSite, type WarActor, type WarSite } from '../sites.js';

export type Point = { x: number; z: number };
export function bind(b: Battle, key: string, label: string, actor: WarActor, role: WarSite['role'] = 'support') {
  bindSite(b.sim, {
    id: actor.id,
    team: actor.team,
    kind: 'tx' in actor ? 'building' : 'unit',
    cell: b.cell(actor),
    key,
    label,
    role,
  });
}
export function friendly(b: Battle, type: string) {
  return b.units.filter((u) => u.team === 0 && u.type === type && live(u) && !u.garrisonedIn);
}
export function works(b: Battle, type: string) {
  return b.buildings.filter((s) => s.team === 0 && s.type === type && s.hp > 0 && (s.buildProgress ?? 1) >= 1);
}
export function armedAt(b: Battle, at: Cell | Point, radius = 22) {
  return b.troops(at, radius).some(armed);
}
export function towAt(b: Battle, at: Cell | Point, radius = 21) {
  return friendly(b, 'towrig').find((u) => distance(u, b.at(at)) <= radius);
}
export function saveLocation(b: Battle, key: string, actor: Point) {
  b.set(key + ':x', actor.x);
  b.set(key + ':z', actor.z);
}
export function lastLocation(b: Battle, key: string, cell: Cell): Point {
  const p = b.at(cell);
  return { x: b.n(key + ':x', p.x), z: b.n(key + ':z', p.z) };
}
/** Wreck piles are the same material salvagers, road crews and Coil can actually
 * use. The real drop API respects walkability and merges overlapping piles. */
export function drop(b: Battle, at: Cell | Point, scrap: number) {
  const p = b.at(at);
  for (const r of [0, 3, 6, 9, 12, 16]) {
    for (let i = 0; i < (r ? 8 : 1); i++) {
      const x = p.x + Math.cos((i * Math.PI) / 4) * r,
        z = p.z + Math.sin((i * Math.PI) / 4) * r;
      const field = b.sim._dropWreckageScrap(x, z, scrap);
      if (field) return field;
    }
  }
}
export function scatter(b: Battle, at: Cell | Point, worth: number) {
  const pile = drop(b, at, worth);
  if (pile) b.fx('blast', pile, undefined, 8, 1, true);
}
export function nearest<T extends Point>(at: Point, actors: readonly T[]): T | undefined {
  let choice: T | undefined;
  let best = Infinity;
  for (const actor of actors) {
    const d = distance(at, actor);
    if (d < best) {
      choice = actor;
      best = d;
    }
  }
  return choice;
}
export function recoveredShop(b: Battle, key: string, label: string): SimBuildingState | undefined {
  const active = b.building(key);
  if (active?.team === 0) return active;
  const available = works(b, 'factory')[0];
  if (available) bind(b, key, label, available);
  return available;
}
