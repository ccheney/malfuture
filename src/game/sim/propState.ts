import type { Simulation, SimProp } from '../simulation.js';
import type { PropStateRow } from '../types.js';
import { publishPropChange } from './propChanges.js';

/** Crushed and fallen props have the same terminal state in live play, snapshots and saves. */
export function finishPropCollapse(prop: SimProp): void {
  prop.state = 'destroyed';
  prop.collapseProgress = 1;
  prop.collapsed = true;
  prop.collapseT = 1;
  prop.hp = 0;
  prop.scale = 0.0;
  prop.blocksPath = false;
}

export function destroyPropNow(sim: Simulation, prop: SimProp): void {
  finishPropCollapse(prop);
  sim.pathfinder.clearPropTiles(prop.blockedTiles);
  sim._unlockDemolishedTiles(prop.blockedTiles);
  sim._crystalObstructDirty = true;
  publishPropChange(sim, prop);
  sim.propsDirty = true;
}

// Stable ids survive map enumeration changes. Preserve the live collapse list's
// order since simultaneous drops consume ids in reverse order.
export function packPropStates(sim: Simulation): PropStateRow[] {
  const rows: PropStateRow[] = [];
  for (const p of sim.destructibleProps) {
    if (p.state === 'intact' && p.hp < p.maxHp) rows.push([p.propId, p.hp, -1, p.blocksPath ? 1 : 0]);
  }
  for (const p of sim._collapsingProps) {
    if (p.state === 'collapsing') rows.push([p.propId, 0, p.collapseProgress, p.blocksPath ? 1 : 0]);
  }
  return rows;
}

export function updateCollapsePose(p: SimProp) {
  const t = p.collapseProgress;
  p.y = p.baseY - t * t * (6.2 * (p.baseScale || 1));
  p.yaw = (p.baseYaw ?? p.yaw) + Math.sin(t * Math.PI * 14 + p.propId) * 0.045 * (1 - t * 0.4);
}

export function applyPropStates(sim: Simulation, rows: PropStateRow[], guest = false) {
  if (!Array.isArray(rows) || (!rows.length && !sim._collapsingProps.length)) return;
  const active: SimProp[] = [];
  let rebuild = false;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(Number.isFinite)) continue;
    const [id, hp, progress, blocking] = row;
    const p = sim._propById.get(id);
    if (!p) continue;
    if (progress < 0) {
      if (p.state === 'intact' && hp > 0) p.hp = Math.min(p.maxHp, hp);
      continue;
    }
    if (progress >= 1 || active.includes(p)) continue;
    active.push(p);
    const changed = p.state !== 'collapsing';
    p.state = 'collapsing';
    p.scale = p.baseScale;
    p.collapseProgress = progress;
    p.hp = 0;
    p.collapsed = false;
    if (progress > 0) updateCollapsePose(p);
    if (p.blocksPath !== !!blocking) {
      p.blocksPath = !!blocking;
      rebuild = true;
      if (!p.blocksPath) sim._unlockDemolishedTiles(p.blockedTiles);
    }
    if (changed && guest) publishPropChange(sim, p);
  }
  if (guest) {
    for (const p of sim._collapsingProps) {
      if (p.state === 'collapsing' && !active.includes(p)) destroyPropNow(sim, p);
    }
    if (rebuild) sim.pathfinder.updatePropObstacles(sim.destructibleProps);
    if (rebuild || active.length) sim._crystalObstructDirty = true;
  }
  sim._collapsingProps.length = 0;
  sim._collapsingProps.push(...active);
}
