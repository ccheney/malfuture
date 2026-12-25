import assert from 'node:assert/strict';
import { Pathfinder, type PathOptions } from '../src/game/pathfinding.js';
import type { Simulation } from '../src/game/simulation.js';
import { pathfinderOf } from './simBatchHelpers.js';

/** A finder over the same live grids that never remembers an earlier search. */
export function forgetfulFinder(live: Pathfinder, Finder = Pathfinder): Pathfinder {
  const fresh = new Finder(live.map);
  fresh.buildingGrid = live.buildingGrid;
  fresh.gateTeamGrid = live.gateTeamGrid;
  fresh.gateOwnerGrid = live.gateOwnerGrid;
  fresh.propGrid = live.propGrid;
  const search = fresh.findPathWorld.bind(fresh);
  fresh.findPathWorld = (...args) => {
    fresh.map = live.map;
    fresh.allyMatrix = live.allyMatrix;
    fresh['_crossings'] = live['_crossings'];
    fresh.invalidateReachabilityCache();
    return search(...args);
  };
  return fresh;
}

/** Everything a search reads, so an edit that skipped the invalidation is caught at the next search. */
function gridInputs(pf: Pathfinder): Array<Uint8Array | Int8Array | Float32Array | null | undefined> {
  const { map } = pf;
  return [
    map.walkGrid,
    map.biomes,
    map.heights,
    pf.buildingGrid,
    pf.gateTeamGrid,
    pf.gateOwnerGrid,
    pf.propGrid,
    pf.allyMatrix,
    pf['_crossings']?.tiles,
    pf['_crossings']?.edges,
  ];
}

const bytes = (a: Uint8Array | Int8Array | Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

/**
 * Compare every route of a running match with a search that starts from nothing. Call it again
 * after a replay seek, which replaces the pathfinder.
 */
export function checkEveryRoute(sim: Simulation, Finder = Pathfinder) {
  const stats = { searches: 0, repeats: 0, edits: 0 };
  let watched: Pathfinder | null = null;
  const watch = () => {
    const pf = pathfinderOf(sim);
    if (pf === watched) return;
    watched = pf;
    const fresh = forgetfulFinder(pf, Finder);
    const cached = Pathfinder.prototype.findPathWorld;
    let version = -1;
    let before: Array<Buffer | null> = [];
    const asked = new Set<string>();
    // Not enumerable: a keyframe must not copy the check into the restored finder.
    Object.defineProperty(pf, 'findPathWorld', {
      configurable: true,
      value: (x0: number, z0: number, x1: number, z1: number, options?: PathOptions) => {
        const inputs = gridInputs(pf);
        if (version === pf._gridVersion) {
          inputs.forEach((now, i) =>
            assert.ok(now ? before[i]?.equals(bytes(now)) : !before[i], `grid input ${i} changed without notice`)
          );
        } else {
          version = pf._gridVersion;
          before = inputs.map((now) => (now ? Buffer.from(bytes(now)) : null));
          asked.clear();
          stats.edits++;
        }
        const route = cached.call(pf, x0, z0, x1, z1, options);
        const expected = fresh.findPathWorld(x0, z0, x1, z1, options);
        assert.deepEqual(route, expected, `tick ${sim.tick}: ${x0},${z0} to ${x1},${z1} ${JSON.stringify(options)}`);
        const a = pf.map.worldToTile(x0, z0);
        const b = pf.map.worldToTile(x1, z1);
        const key = JSON.stringify([a, b, options]);
        stats.searches++;
        if (asked.has(key)) stats.repeats++;
        asked.add(key);
        return route;
      },
    });
  };
  watch();
  return { stats, watch };
}
