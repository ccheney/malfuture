import { UNITS } from '../config.js';
import { LEVIATHAN_AURA_RADIUS } from '../wave2Factions.js';
import { LOGISTICS } from '../sim/logisticsConfig.js';
import type { AIBuildingState, AISimulationLike, AIUnitState } from './perception.js';

type Point = { x: number; z: number };
const separation = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

/** Start with four deployed fighters, then grow a four-rig section. Each
 * additional set of three patients justifies another three-drone flight. */
export function desiredRepairRigs(units: readonly AIUnitState[]): number {
  let fighters = 0;
  for (const u of units) {
    if (u.hp <= 0 || u.isDecoy || u.garrisonedIn || u.boardTargetId != null || u.hasRelicId != null) continue;
    const def = UNITS[u.type];
    if (def?.weapon && !def.isTowRig && !def.weapon.airOnly) fighters++;
  }
  if (fighters < 7) return Math.max(0, fighters - 3);
  return Math.min(8, 4 + Math.floor((fighters - 7) / LOGISTICS.droneCount));
}

/** Support follows the deployed column. Never send it to a far-off attack
 * target or use a public Core beacon as a substitute for a visible contact. */
export function followColumns(
  sim: AISimulationLike,
  support: AIUnitState[],
  allies: AIUnitState[],
  buildings: AIBuildingState[],
  home: Point,
  wave: ReadonlySet<number>,
  retreating: Pick<ReadonlySet<number>, 'has'>
): void {
  if (!support.length) return;
  const force = allies.filter(
    (u) =>
      u.hp > 0 &&
      !u.flying &&
      !u.isDecoy &&
      !u.garrisonedIn &&
      u.boardTargetId == null &&
      u.hasRelicId == null &&
      u.weapon &&
      !u.weapon.airOnly &&
      !UNITS[u.type]?.isTowRig &&
      !retreating.has(u.id)
  );
  const fronts = force.map((lead) => {
    let mass = 0;
    for (const peer of force) {
      if (separation(lead, peer) > LOGISTICS.radius ** 2) continue;
      mass +=
        (UNITS[peer.type]?.category === 'vehicle' ? 2 : 1) +
        (wave.has(peer.id) ? 2 : 0) +
        (peer.state === 'ATTACKING' || peer._engagedTargetId != null ? 3 : 0) +
        (1 - peer.hp / Math.max(1, peer.maxHp));
    }
    return { lead, mass };
  });
  const covered: Point[] = [];
  for (const u of support) {
    const command = u.type === 'leviathan';
    const withdrawing = u.hp < u.maxHp * (command ? 0.4 : 0.35);
    let target = home;
    if (withdrawing) {
      let nearest = Infinity;
      for (const b of buildings) {
        if (b.type !== 'repairbay' || b.hp <= 0 || b.poweredOff || (b.buildProgress ?? 1) < 1) continue;
        const d = separation(b, u);
        if (d < nearest) {
          target = b;
          nearest = d;
        }
      }
    } else {
      let score = -Infinity;
      let anchor: Point | undefined;
      for (const { lead, mass } of fronts) {
        // Two beams can cover one patient. Each extra rig in the same area
        // makes an uncovered group more valuable, especially after a split.
        let assigned = 0;
        if (!command) for (const other of covered) if (separation(other, lead) < LOGISTICS.radius ** 2) assigned++;
        const value = mass / (1 + assigned) - Math.sqrt(separation(u, lead)) * 0.04;
        if (value > score) {
          score = value;
          anchor = lead;
        }
      }
      if (anchor) {
        // Stay on the homeward side. Protect short-range vehicles first and
        // leave enough room between the frontline and the command hull.
        const range = command ? LEVIATHAN_AURA_RADIUS : LOGISTICS.radius;
        const neighbors = command ? 0 : covered.filter((p) => separation(p, anchor) < range ** 2).length;
        const setback = Math.min(command ? 8 : 4 + neighbors, range / 2);
        const distance = Math.max(1, Math.sqrt(separation(home, anchor)));
        const dx = (home.x - anchor.x) / distance,
          dz = (home.z - anchor.z) / distance;
        const lateral = distance < setback ? 0 : (neighbors % 2 ? 1 : -1) * Math.ceil(neighbors / 2) * 1.8;
        target = {
          x: anchor.x + Math.min(distance, setback) * dx - lateral * dz,
          z: anchor.z + Math.min(distance, setback) * dz + lateral * dx,
        };
        if (!command) covered.push(target);
      }
    }
    const tolerance = withdrawing ? 5 : command ? 4 : 2.5;
    if (u.moveGoal && separation(u.moveGoal, target) <= tolerance ** 2) continue;
    if (!u.moveGoal && separation(u, target) <= tolerance ** 2) continue;
    sim.issueMove?.([u.id], target.x, target.z, { attackMove: false });
  }
}
