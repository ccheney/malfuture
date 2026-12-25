// Compares the complete state of two simulations, for the replay keyframe tests. Everything
// reachable from a simulation is walked, including AI controllers, every team's fog, the map and
// which object refers to which, so a field a keyframe forgets shows up by name.
import type { Simulation } from '../src/game/simulation.js';

/** Counters that tell a view to redraw or a peer to resend. A restore moves them forward on purpose. */
const REDRAW_COUNTER = /version$|^_netVer$/i;

/** Results that stay valid until a counter of the simulation moves: compare whether they still are. */
const VALID_UNTIL: Record<string, '_influenceVersion' | 'terrainVersion'> = {
  _adjCacheInfVer: '_influenceVersion',
  _furnaceSyncInfVer: '_influenceVersion',
  _geoTapCacheInfVer: '_influenceVersion',
  _infVer: '_influenceVersion',
  _hVer: 'terrainVersion',
};

/** A cell keeps units that died after the grid was built. Every search skips them. */
const UNIT_CELL = /^_unitGrid\w*Cells\[\d+\]$/;

const IGNORED = new RegExp(
  `^(${[
    // Requests to redraw everything.
    'propsDirty|influenceDirty|terrainFullDirty|terrainDirtyBounds|_minimapDirty',
    // Filled again on the next use: heights under crystals, exit aprons, targets by name, supply sources.
    'crystalSim\\._crystalWorld[XYZ]|_exitApron(Grid|BuiltVer|BuiltLen)|_strTargetCache|_infSourcesCache',
    '_bldSpatialBuiltVer|_onlineTrainersBuf|_repairDroneTargetCounts|_yardCounts',
    // Drawn by the renderer only. `diffSimState` compares the used part of the tile list below.
    'crystalSim\\.(_instanceBuffer|instanceData|instanceCount|rootTexData|activeCrystalTiles)',
    // Scratch of finished path searches.
    'pathfinder\\.(_gScore|_cameFrom|_visitStamp|_stamp|_heap|_goalProbe)',
  ].join('|')})(\\W|$)`
);

export function diffSimState(a: Simulation, b: Simulation, limit = 20): string[] {
  const out = new Map<string, string>();
  const pairs = new Map<object, object>();
  const note = (path: string, text: string) => {
    const key = path.replace(/\[[^\]]*\]/g, '[]');
    if (!out.has(key)) out.set(key, `${path}: ${text}`);
  };
  const show = (v: unknown) => (typeof v === 'object' && v ? String(v.constructor?.name) : String(v)).slice(0, 60);
  const walk = (x: unknown, y: unknown, path: string, key: string): void => {
    if (out.size >= limit || Object.is(x, y) || IGNORED.test(path)) return;
    if (typeof x === 'function' && typeof y === 'function') return;
    if (!x || !y || typeof x !== 'object' || typeof y !== 'object') {
      if (typeof x === 'number' && typeof y === 'number' && REDRAW_COUNTER.test(key)) return;
      const counter = VALID_UNTIL[key];
      if (counter && (x === a[counter]) === (y === b[counter])) return;
      return note(path, `${show(x)} | ${show(y)}`);
    }
    const seen = pairs.get(x);
    if (seen) {
      if (seen !== y) note(path, 'refers to another object');
      return;
    }
    pairs.set(x, y);
    if (Object.getPrototypeOf(x) !== Object.getPrototypeOf(y)) return note(path, `${show(x)} | ${show(y)}`);
    if (ArrayBuffer.isView(x)) {
      const p = x as unknown as ArrayLike<number>;
      const q = y as unknown as ArrayLike<number>;
      if (p.length !== q.length) return note(path, `length ${p.length} | ${q.length}`);
      let cells = 0;
      let first = -1;
      for (let i = 0; i < p.length; i++) {
        if (p[i] !== q[i] && !Object.is(p[i], q[i])) {
          if (first < 0) first = i;
          cells++;
        }
      }
      if (cells) note(path, `${cells} cells, first ${first}: ${p[first]} | ${q[first]}`);
      return;
    }
    if (Array.isArray(x)) {
      let p = x;
      let q = y as unknown[];
      if (UNIT_CELL.test(path)) {
        p = x.filter((u: { hp: number }) => u.hp > 0);
        q = (y as Array<{ hp: number }>).filter((u) => u.hp > 0);
      }
      if (p.length !== q.length) return note(path, `length ${p.length} | ${q.length}`);
      for (let i = 0; i < p.length; i++) walk(p[i], q[i], `${path}[${i}]`, '');
      return;
    }
    if (x instanceof Map || x instanceof Set) {
      const p = [...x.entries()];
      const q = [...(y as Map<unknown, unknown>).entries()];
      if (p.length !== q.length) return note(path, `size ${p.length} | ${q.length}`);
      p.forEach(([k, v], i) => {
        walk(k, q[i][0], `${path}<key ${i}>`, '');
        walk(v, q[i][1], `${path}[${String(k)}]`, '');
      });
      return;
    }
    const p = x as Record<string, unknown>;
    const q = y as Record<string, unknown>;
    for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) walk(p[k], q[k], path ? `${path}.${k}` : k, k);
  };
  walk(a, b, '', '');
  const tiles = (sim: Simulation) => sim.crystalSim.activeCrystalTiles?.subarray(0, sim.crystalSim.activeCrystalCount);
  walk(tiles(a), tiles(b), 'crystal tile list', '');
  return [...out.values()];
}
