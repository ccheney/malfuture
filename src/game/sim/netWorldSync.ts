/**
 * Host event history for guests, and the lasting world state (terrain damage, destroyed props, debris,
 * losses) a guest needs when it is too far behind for the history to repeat it.
 */

import { MAP_SIZE, clamp } from '../../engine/math.js';
import type { NetWorldState } from '../types.js';
import type { SimNetEvent, SimProp, Simulation } from '../simulation.js';
import { rememberEventAudience } from './netVisibility.js';
import { publishPropChange } from './propChanges.js';
import { MAX_RUBBLE_PILES, MAX_WRECKAGE } from './propsAndCraters.js';

/** Newest events of every kind the host keeps. */
const RECENT_EVENTS = 1000;
/** Older events that a guest must not miss. Past this it gets a `NetWorldState` instead. */
const KEPT_EVENTS = 1500;
const KEPT_OTHERS = 64;
const MAX_CRATERS = 120;
const MAX_LOSSES = 128;

/** Events whose effect stays on the map or in the match records. `NetWorldState` covers exactly these. */
const LASTING_KINDS: ReadonlySet<string> = new Set([
  'prop',
  'crater',
  'flat',
  'clearCrystal',
  'rubble',
  'wreck',
  'removeWreck',
  'loss',
]);

/** Sounds of combat and work. They carry no message and are stale within a second. */
const PASSING_SOUNDS: ReadonlySet<string> = new Set([
  'weapon',
  'explosion',
  'crater_impact',
  'aegis_pulse',
  'emp_pulse',
  'flame_burst',
  'prism_refract',
  'shield_break',
  'scrap_bolt',
  'voltaic_burst',
  'siege_anchor',
  'drone_launch',
  'drone_return',
  'repair_weld',
  'harvest_spark',
  'unload',
  'logistics_lock',
  'building_collapse',
  'smelter_arc_pour',
  'refinery_cracker_pulse',
  'wreckage_fire',
  'maglev_horn',
]);

export type NetEventLife = 'passing' | 'notice' | 'lasting';

/**
 * How long an event matters to a guest: `passing` effects and sounds for a moment, `notice` alerts and
 * announcements for a few seconds, everything else (unknown kinds too) until delivered.
 */
export function netEventLife(ev: { k?: unknown; aud?: unknown }): NetEventLife {
  if (ev.k === 'fx' || ev.k === 'beam' || ev.k === 'proj') return 'passing';
  if (ev.k !== 'aud') return 'lasting';
  const kind = (ev.aud as { kind?: string } | undefined)?.kind;
  return kind && PASSING_SOUNDS.has(kind) ? 'passing' : 'notice';
}

/** True for events a `NetWorldState` packed later already contains. */
export function isInNetWorldState(ev: { k?: unknown }): boolean {
  return typeof ev.k === 'string' && LASTING_KINDS.has(ev.k);
}

/** Host: add an event. Passing effects are forgotten first. */
export function recordNetEvent(sim: Simulation, ev: SimNetEvent): void {
  ev.seq = ++sim._netEventSeq;
  rememberEventAudience(sim, ev);
  sim._netEvents.push(ev);
  if (sim._netEvents.length <= RECENT_EVENTS) return;
  const old = sim._netEvents.shift()!;
  if (netEventLife(old) === 'passing') return;
  const kept = sim._keptNetEvents;
  kept.push(old);
  if (kept.length < KEPT_EVENTS * 2) return;
  const others: SimNetEvent[] = [];
  for (const e of kept.splice(0, kept.length - KEPT_EVENTS)) {
    if (isInNetWorldState(e)) sim._netWorldSeq = e.seq ?? 0;
    else if (netEventLife(e) === 'lasting') others.push(e);
  }
  // No state repeats these, and they are rare (a command yard changed its id).
  kept.unshift(...others.slice(-KEPT_OTHERS));
}

/** Host: every event after `after` that is still kept, oldest first. */
export function netEventsAfter(sim: Simulation, after: number): SimNetEvent[] {
  return [...eventsAfter(sim._keptNetEvents, after), ...eventsAfter(sim._netEvents, after)];
}

function eventsAfter(history: SimNetEvent[], after: number): SimNetEvent[] {
  // Events are appended in sequence order. Script setup can discard events
  // without rewinding the sequence, so count actual entries across gaps.
  let start = history.length;
  if (start && (history[0].seq ?? 0) > after) return history;
  while (start > 0 && (history[start - 1].seq ?? 0) > after) start--;
  return history.slice(start);
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;

// Terrain damage is 1.55 deep at most and raises rims by up to 0.44, so counting centimetres down from
// the highest rim keeps the usual values small.
const RIM_CM = 44;

/** Runs of consecutive changed cells: [first index, values...]. */
function packRuns(length: number, value: (i: number) => number | null): number[][] {
  const runs: number[][] = [];
  let run: number[] | null = null;
  for (let i = 0; i < length; i++) {
    const v = value(i);
    if (v === null) run = null;
    else if (run) run.push(v);
    else runs.push((run = [i, v]));
  }
  return runs;
}

function forEachRunValue(runs: unknown, length: number, visit: (i: number, value: number) => void): void {
  if (!Array.isArray(runs)) return;
  for (const run of runs) {
    if (!Array.isArray(run) || !Number.isInteger(run[0]) || run[0] < 0) continue;
    const end = Math.min(run.length - 1, length - run[0]);
    for (let i = 0; i < end; i++) {
      const v = run[i + 1];
      if (typeof v === 'number' && Number.isFinite(v)) visit(run[0] + i, v);
    }
  }
}

/** Host: the lasting world state, bounded by the map size and the debris limits. */
export function packNetWorldState(sim: Simulation): NetWorldState {
  const { cornerHeights, baseCornerHeights, craterDepth } = sim.map;
  const corners =
    cornerHeights && baseCornerHeights
      ? packRuns(cornerHeights.length, (i) => {
          const cm = Math.round((cornerHeights[i] - baseCornerHeights[i]) * 100);
          return cm === 0 ? null : RIM_CM - cm;
        })
      : [];
  const scorch = craterDepth
    ? packRuns(craterDepth.length, (i) => (craterDepth[i] > 0 ? Math.max(1, Math.round(craterDepth[i] * 100)) : null))
    : [];
  // Both sides build the same props from the map in the same order. Gaps are smaller than ids.
  const props: number[] = [];
  let last = 0;
  for (let i = 0; i < sim.destructibleProps.length; i++) {
    if (sim.destructibleProps[i].state !== 'destroyed') continue;
    props.push(i - last);
    last = i;
  }
  return {
    after: sim._netWorldSeq,
    corners,
    scorch,
    props,
    craters: sim.craters.map((c) => [r1(c.x), r1(c.z), r1(c.radius), r2(c.depth), r1(c.time)]),
    rubble: sim.rubblePiles.map((r) => [
      r.id,
      r1(r.x),
      r2(r.y),
      r1(r.z),
      r2(r.yaw),
      r2(r.scale),
      r1(r.bornAt),
      r.tx,
      r.tz,
    ]),
    wreckage: sim.wreckage.map((w) => [
      w.id,
      r1(w.x),
      r2(w.y),
      r1(w.z),
      r2(w.yaw),
      r2(w.scale),
      r1(w.bornAt),
      w.colorStyle,
    ]),
    losses: sim._recentLosses.map((l) => [l.kind, l.id, l.type, l.team, l.x, l.z, l.killerTeam, l.tick]),
  };
}

/** Guest: remove a prop without its collapse. */
export function destroyPropNow(sim: Simulation, prop: SimProp): void {
  prop.state = 'destroyed';
  prop.collapseProgress = 1;
  prop.collapsed = true;
  prop.hp = 0;
  prop.scale = 0.0;
  prop.blocksPath = false;
  sim.pathfinder.clearPropTiles(prop.blockedTiles);
  sim._unlockDemolishedTiles(prop.blockedTiles);
  sim._crystalObstructDirty = true;
  publishPropChange(sim, prop);
  sim.propsDirty = true;
}

/** The rows of a list from the wire that start with `numbers` finite numbers (null counts as 0). */
function numericRows(raw: unknown, limit: number, numbers: number): number[][] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-limit)
    .filter(
      (row) =>
        Array.isArray(row) && row.length >= numbers && row.slice(0, numbers).every((v: unknown) => Number.isFinite(v))
    ) as number[][];
}

/** Guest: replace terrain damage, destroyed props, debris and losses with the host's. */
export function applyNetWorldState(sim: Simulation, world: NetWorldState): void {
  if (!world || typeof world !== 'object') return;
  const { map } = sim;
  if (map.cornerHeights && map.baseCornerHeights) {
    const { cornerHeights, baseCornerHeights } = map;
    cornerHeights.set(baseCornerHeights);
    forEachRunValue(world.corners, cornerHeights.length, (i, v) => {
      cornerHeights[i] = baseCornerHeights[i] + clamp((RIM_CM - v) / 100, -10, 10);
    });
  }
  const scorch = (map.craterDepth ??= new Float32Array(MAP_SIZE * MAP_SIZE));
  scorch.fill(0);
  forEachRunValue(world.scorch, scorch.length, (i, v) => {
    scorch[i] = clamp(v / 100, 0, 1);
  });
  sim._mergeTerrainDirtyBounds(0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
  sim.pathfinder?.invalidateReachabilityCache?.();
  if (sim.crystalSim) {
    sim.crystalSim.invalidateWorldHeights?.(0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
    sim.crystalSim._dirty = true;
  }

  if (Array.isArray(world.props)) {
    let at = 0;
    for (const gap of world.props) {
      at += Number(gap);
      const prop = sim.destructibleProps[at];
      if (prop && prop.state !== 'destroyed') destroyPropNow(sim, prop);
    }
  }

  sim.craters = numericRows(world.craters, MAX_CRATERS, 5).map(([x, z, radius, depth, time]) => ({
    x,
    z,
    radius,
    depth,
    time,
  }));
  sim.rubblePiles = numericRows(world.rubble, MAX_RUBBLE_PILES, 9).map(([id, x, y, z, yaw, scale, bornAt, tx, tz]) => ({
    id,
    x,
    y,
    z,
    yaw,
    scale,
    kind: 'building',
    bornAt,
    smokeUntil: bornAt + 26,
    tx,
    tz,
  }));
  sim.rubbleVersion++;
  sim.wreckage = numericRows(world.wreckage, MAX_WRECKAGE, 8).map(([id, x, y, z, yaw, scale, bornAt, colorStyle]) => ({
    id,
    x,
    y,
    z,
    yaw,
    scale,
    colorStyle,
    bornAt,
    smokeUntil: bornAt + 18,
  }));
  sim.wreckageVersion++;

  if (Array.isArray(world.losses)) {
    sim._recentLosses = [];
    for (const row of world.losses.slice(-MAX_LOSSES)) {
      if (!Array.isArray(row)) continue;
      const [kind, id, type, team, x, z, killerTeam, tick] = row as unknown[];
      sim._recentLosses.push({
        kind: kind === 'building' ? 'building' : 'unit',
        id: Number(id) || 0,
        type: typeof type === 'string' ? type : 'unknown',
        team: Number(team) || 0,
        x: Number(x) || 0,
        z: Number(z) || 0,
        killerTeam: typeof killerTeam === 'number' ? killerTeam : null,
        tick: Number(tick) || 0,
      });
    }
  }
}
