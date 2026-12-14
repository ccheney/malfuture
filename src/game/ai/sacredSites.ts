/** Decisions for Sacred Resonators use scouted positions and the public victory clock. */
import { pointToSegmentDist } from '../map/worldGraph.js';
import { isAllyTeamFor } from './aiHelpers.js';
import { openingAt } from './battleOpenings.js';
import { assaultPower } from './baseAssault.js';
import type { AIPerceptionSnapshot, AISimulationLike, AIUnitState, KnownSacredSite } from './perception.js';
import type { VisibleEnemyLike } from './squadCommander.js';

type Point = { x: number; z: number };
type Snapshot = Partial<AIPerceptionSnapshot> | null | undefined;

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** The clock belongs to the alliance. Its two sites can have different owners. */
export function sacredLeader(
  sim: AISimulationLike | null | undefined,
  sites: readonly KnownSacredSite[],
  isEnemy: (team: number) => boolean
): number {
  for (let i = 0; i < sites.length; i++) {
    const owner = sites[i].owner;
    if (owner < 0 || !isEnemy(owner)) continue;
    for (let j = i + 1; j < sites.length; j++) {
      if (isAllyTeamFor(sim, owner, sites[j].owner)) return owner;
    }
  }
  return -1;
}

function crossingCut(snap: Snapshot, from: Point, site: KnownSacredSite): boolean {
  const onRoute = (p: Point) => pointToSegmentDist(p.x, p.z, from.x, from.z, site.x, site.z) < 10;
  return !!(
    snap?.knownBridges?.some((b) => b.state === 'destroyed' && onRoute(b)) ||
    snap?.knownChokes?.some((c) => c.state === 'collapsed' && onRoute(c))
  );
}

/** Favor nearby sites and keep an existing squad on course. A broken
 * crossing or entrenched defenders can make a longer route preferable. */
export function chooseSacredSite(
  sites: readonly KnownSacredSite[],
  snap: Snapshot,
  home: Point | null,
  committed?: ReadonlySet<KnownSacredSite['id']>
): KnownSacredSite | null {
  if (sites.length <= 1) return sites[0] ?? null;
  let best: KnownSacredSite | null = null;
  let bestCost = Infinity;
  for (const site of sites) {
    let opposition = 0;
    for (const unit of snap?.knownEnemyUnits?.values() ?? []) {
      if (!unit.isDecoy && distance(site, unit) < 16) opposition += unit.threatValue;
    }
    const travel = home ? distance(home, site) + (crossingCut(snap, home, site) ? 75 : 0) : 0;
    const gap = openingAt(snap, site.owner, site);
    let opportunity = 0;
    if (gap && travel <= 100 && snap?.myUnits) {
      const nearby = snap.myUnits.filter((u) => !u.flying && !u.anchored && distance(site, u) <= 100);
      if (assaultPower(nearby) >= Math.max(6, 1.5 * gap.remaining, opposition)) {
        opportunity = 34 + Math.min(42, 2 * gap.loss);
      }
    }
    const cost = travel + Math.min(70, opposition * 5) - (committed?.has(site.id) ? 55 : 0) - opportunity;
    if (cost < bestCost) {
      bestCost = cost;
      best = site;
    }
  }
  return best;
}

/** Send enough armed ground units into the actual 5.2-unit capture circle.
 * Plain moves let them shoot in passing without chasing a spotter away from
 * the ring. Once inside, concentrate fire on the units blocking the hold. */
export function occupySacredSite(
  sim: AISimulationLike,
  site: KnownSacredSite,
  squad: AIUnitState[],
  enemies: readonly VisibleEnemyLike[]
): void {
  if (!squad.length) return;
  const blocker = enemies.find((e) => !e.flying && !e.isDecoy && e.weapon && distance(e, site) <= 5.2);
  const advance: number[] = [];
  const clear: number[] = [];
  for (const u of squad) {
    const d = distance(u, site);
    if (d <= 5.2) {
      if (blocker && u.attackTargetId !== blocker.id && distance(u, blocker) <= (u.weapon?.range ?? 0))
        clear.push(u.id);
      continue;
    }
    if (u.state === 'MOVING' && u.moveGoal && distance(u.moveGoal, site) <= 5.2) continue;
    advance.push(u.id);
  }
  if (advance.length) sim.issueMove?.(advance, site.x, site.z, { attackMove: false });
  if (blocker && clear.length) sim.issueAttack?.(clear, blocker.id);
}
