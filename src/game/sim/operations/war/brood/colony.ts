import { TILE_SIZE } from '../../../../../engine/math.js';
import { CRYSTAL_NONE, CRYSTAL_VIRIDIAN } from '../../../../crystalSim.js';
import { spendRepairAlloy } from '../../../repairCost.js';
import { distance, type Battle, type Cell } from '../battle.js';

type Point = { x: number; z: number };
type Place = Cell | Point;
type Eruption = 'warning' | 'sealed' | 'emerged';

function* bed(b: Battle, at: Place, radius: number) {
  const center = b.at(at),
    map = b.sim.map;
  const { tx, tz } = map.worldToTile(center.x, center.z);
  const r = Math.ceil(radius / TILE_SIZE);
  for (let z = tz - r; z <= tz + r; z++) {
    for (let x = tx - r; x <= tx + r; x++) {
      if (!map.inBounds(x, z) || distance(center, map.tileToWorld(x, z)) > radius) continue;
      yield { x, z, i: z * map.size + x };
    }
  }
}

export function aliveBed(b: Battle, at: Place, radius = 7): boolean {
  const c = b.sim.crystalSim;
  for (const { i } of bed(b, at, radius)) {
    if (c.amount[i] > 0 || c.roots[i] > 0.15) return true;
  }
  return false;
}

function soil(b: Battle, at: Point): Point | undefined {
  const { map, crystalSim: c, pathfinder: path } = b.sim;
  let closest: Point | undefined,
    range = 25;
  for (const { x, z } of bed(b, at, 24)) {
    if (!c.canTileGrowCrystal(x, z, path.buildingGrid, path.propGrid, true)) continue;
    const location = map.tileToWorld(x, z);
    const d = distance(at, location);
    if (d < range) {
      closest = location;
      range = d;
    }
  }
  return closest;
}

/** One physical substrate for ore, Chitin mending and radiation. Paving
 * rejects roots, so belts and vents follow the closest exposed soil. */
export function grow(b: Battle, at: Place, radius = 5, variant = CRYSTAL_VIRIDIAN): number {
  const { pathfinder: path, crystalSim: c } = b.sim;
  let changed = 0;
  for (const { x, z, i } of bed(b, at, radius)) {
    if (c.amount[i] || !c.canTileGrowCrystal(x, z, path.buildingGrid, path.propGrid, true)) continue;
    c.roots[i] = 0.9;
    c.rootVariant[i] = variant;
    c.amount[i] = 18;
    c.amountFrac[i] = 0;
    c.variant[i] = variant;
    c.growthScale[i] = 0.72;
    changed++;
  }
  if (changed) c.rebuildRenderData();
  return changed;
}

export function scorch(b: Battle, at: Place, radius = 7): number {
  const c = b.sim.crystalSim;
  let lost = 0;
  for (const { i } of bed(b, at, radius)) {
    if (!c.roots[i] && !c.amount[i]) continue;
    c.amount[i] = c.amountFrac[i] = c.roots[i] = c.growthScale[i] = 0;
    c.variant[i] = c.rootVariant[i] = CRYSTAL_NONE;
    lost++;
  }
  if (lost) c.rebuildRenderData();
  return lost;
}

export function takeOre(b: Battle, at: Place, radius: number, limit: number): number {
  const c = b.sim.crystalSim;
  let collected = 0;
  for (const { i, x, z } of bed(b, at, radius)) {
    if (!c.amount[i]) continue;
    collected += c.harvestTile(x, z, limit - collected).harvested;
    if (collected >= limit) break;
  }
  if (collected) c.rebuildRenderData();
  return collected;
}

export function between(start: Point, end: Point, fraction: number): Point {
  return { x: start.x + (end.x - start.x) * fraction, z: start.z + (end.z - start.z) * fraction };
}

/** Keep a narrow belt moving from each real loader. A captured belt pulls
 * green back out of that exact strip. A dead loader never runs again. */
export function belt(b: Battle, loaderKey: string, to: Place, team: number): boolean {
  const loader = b.building(loaderKey);
  if (!loader || loader.poweredOff || loader.empTimer > 0) return false;
  const forward = loader.team === team;
  const target = b.at(to);
  const count = Math.max(2, Math.ceil(distance(loader, target) / 5));
  const step = 'tooth:' + loaderKey;
  const tick = b.n(step);
  const phase = ((tick % count) + 1) / count;
  const tooth = between(loader, target, forward ? phase : 1 - phase);
  if (b.visible(loader) || loader.team === 0)
    b.fx('load', forward ? loader : target, forward ? target : loader, 3, phase, forward);
  if (b.every(step, 0.86, 0.05)) {
    b.add(step, 1);
    const ground = soil(b, tooth) ?? tooth;
    if (forward) {
      takeOre(b, loader, 12, 6);
      grow(b, ground, 3.3);
    } else scorch(b, ground, 5.5);
  }
  return forward;
}

/** The normal unarmed Leviathan already seeds roots while moving and projects
 * its escort aura. Live loaders also buy a small, interruptible carapace on
 * the Titan itself, out of the same Alloy as ordinary repairs. */
export function titan(b: Battle, key: string, feeds: number): void {
  const beast = b.unit(key);
  if (!beast) return;
  const green = aliveBed(b, beast, 3);
  if (green && feeds > 0 && b.every('carapace:' + key, 3, 1)) {
    const cap = 100 * feeds;
    const shell = beast.overshield ?? 0;
    const restored = spendRepairAlloy(b.sim, beast.team, Math.min(24 * feeds, cap - shell), 0.12, 3);
    if (restored > 0 || shell > 0) {
      b.sim.caches.grantOvershield(beast, shell + restored, 3.5);
      if (b.op.code === 'I6' && restored > 0 && beast.hp < beast.maxHp && b.visible(beast)) b.radio('I6');
    }
  }
  if (beast.team === 0 || b.visible(beast)) b.fx('shield', beast, undefined, 16, feeds * 0.5, green && feeds > 0);
}

/** A single finite clutch per key. The warning is a vulnerable physical
 * organ. Destroying it or burning out its bed permanently seals that mouth. */
export function erupt(
  b: Battle,
  key: string,
  team: number,
  cell: Cell,
  troops: readonly string[],
  to: Cell,
  seconds = 10
): Eruption {
  const name = 'mouth:' + key;
  const state = b.flag(name);
  if (state === 'emerged' || state === 'sealed') return state;
  if (!state) {
    const vent = b.health(b.post(name, cell, 'Burrow', team, 'silo', team === 0 ? 'support' : 'target'), 340);
    const surface = soil(b, vent) ?? vent;
    grow(b, surface, 4);
    // A vent under a paved yard can still be shelled. Only a living
    // feeder can be burned out from under one.
    b.set(name + ':rooted', aliveBed(b, surface, 4));
    b.set(name + ':x', surface.x);
    b.set(name + ':z', surface.z);
    b.set(name, 'warning');
    if (team === 0 || b.visible(vent))
      b.say(vent, team === 0 ? 'Clutch moving up.' : 'Rock breaking under the line.', 'burrow');
  }
  const vent = b.building(name);
  const ground = { x: b.n(name + ':x'), z: b.n(name + ':z') };
  if (!vent || vent.team !== team || (b.flag(name + ':rooted') && !aliveBed(b, ground, 4))) {
    if (vent?.team === team) b.strike(vent);
    return b.set(name, 'sealed');
  }
  const delay = team !== 0 && b.gentle ? seconds * 1.4 : seconds;
  const left = b.clock(name, delay);
  if (team === 0 || b.visible(vent)) {
    const feeder = b.flag(name + ':rooted') && b.visible(ground) ? ground : undefined;
    b.fx('burrow', vent, feeder, 9, 1 - left / delay, left <= 0);
    b.mark(name, true);
  }
  if (left > 0) return 'warning';
  // Once the burrow is visible its location is committed. A broken
  // sonar may redirect the attack, but cannot move an existing vent.
  const origin = b.sites.find((s) => s.id === vent.id && s.key === name)?.cell ?? b.cell(vent);
  const hatch = b.spawn(team, origin, troops);
  b.strike(vent);
  b.send(
    hatch.map((u) => u.id),
    to,
    true
  );
  return b.set(name, 'emerged');
}
