import { UNITS } from '../config.js';
import { LEVIATHAN_AURA_RADIUS } from '../wave2Factions.js';
import { LOGISTICS } from '../sim/logisticsConfig.js';
import type { AIBuildingState, AISimulationLike, AIUnitState } from './perception.js';

type Point = { x: number; z: number };
const separation = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

/** Support follows the deployed column. Never send it to a far-off attack
 * target or use a public Core beacon as a substitute for a visible contact. */
export function followColumns(
  sim: AISimulationLike,
  support: AIUnitState[],
  allies: AIUnitState[],
  buildings: AIBuildingState[],
  home: Point,
  wave: ReadonlySet<number>,
  retreating: ReadonlySet<number>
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
        const assigned = !command && covered.some((other) => separation(other, lead) < LOGISTICS.radius ** 2);
        const value = mass * (assigned ? 0.45 : 1) - Math.sqrt(separation(u, lead)) * 0.04;
        if (value > score) {
          score = value;
          anchor = lead;
        }
      }
      if (anchor) {
        // Stay on the homeward side. Protect short-range vehicles first and
        // leave enough room between the frontline and the command hull.
        const range = command ? LEVIATHAN_AURA_RADIUS : LOGISTICS.radius;
        const setback = Math.min(command ? 8 : 4, range / 2);
        const f = Math.min(1, setback / Math.max(1, Math.sqrt(separation(home, anchor))));
        target = { x: anchor.x + f * (home.x - anchor.x), z: anchor.z + f * (home.z - anchor.z) };
        if (!command) covered.push(target);
      }
    }
    const tolerance = withdrawing ? 5 : command ? 4 : 2.5;
    if (u.moveGoal && separation(u.moveGoal, target) <= tolerance ** 2) continue;
    if (!u.moveGoal && separation(u, target) <= tolerance ** 2) continue;
    sim.issueMove?.([u.id], target.x, target.z, { attackMove: false });
  }
}
