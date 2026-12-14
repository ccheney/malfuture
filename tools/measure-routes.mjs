/**
 * Capture a seeded match in memory, then replay its world orders without the
 * rest of the simulation. Check waypoints before measuring the warmed search.
 * bun build tools/measure-routes.mjs --target=node --outfile=/tmp/routes.mjs
 * node /tmp/routes.mjs [duel|battle|ring|late] [runs]
 */
import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { Simulation } from '../src/game/simulation.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { SIM_DT } from '../src/game/config.js';
import { matchConfig, deployArmies } from './bench/scenarios.mjs';
import { median } from './bench/pairs.mjs';

const scenarios = {
  duel: [2, 5000, 'rustbasin', 0, 1337],
  battle: [6, 2000, 'helios_commons', 80, 31781],
  ring: [6, 1600, 'six_sector_ring', 80, 8675309],
  late: [6, 12000, 'helios_commons', 0, 1337],
};
const scenario = process.argv[2] ?? 'duel';
const runs = Number(process.argv[3] ?? 5);
if (!Object.hasOwn(scenarios, scenario) || !Number.isSafeInteger(runs) || runs < 1 || process.argv.length > 4)
  throw new Error('Expected duel, battle, ring or late and a positive run count');

function bytes(view) {
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
}

// Many revisions change just one obstacle layer. Share unchanged copies
// between consecutive revisions, never a view of a live simulation grid.
function copyLayers(source, keys, previous) {
  const copy = {};
  for (const key of keys) {
    const value = source[key];
    const old = previous?.[key];
    if (value == null) copy[key] = value;
    else if (old?.constructor === value.constructor && Buffer.compare(bytes(old), bytes(value)) === 0) copy[key] = old;
    else copy[key] = value.slice();
  }
  return copy;
}

function capture(players, ticks, mapId, reinforcements, seed) {
  const host = new Simulation({ ...matchConfig(players, mapId, true), seed });
  const pf = host.pathfinder;
  const find = pf.findPathWorld;
  const groups = [];
  const hash = createHash('sha256');
  pf.findPathWorld = function (...args) {
    let group = groups.at(-1);
    if (!group || group.version !== pf._gridVersion) {
      // The wide demolition tiles alone don't describe the deck rails.
      // Keep one copy of the geometry per change to the crossing roster.
      const bridges = host.worldMechanics?.bridges ?? [];
      const collapsibleChokes = host.worldMechanics?.collapsibleChokes ?? [];
      const same = (prev, live) => prev?.length === live.length && live.every((span, i) =>
        span.id === prev[i].id && span.state === prev[i].state
      );
      const unchanged = same(group?.crossings.bridges, bridges) && same(group?.crossings.collapsibleChokes, collapsibleChokes);
      group = {
        version: pf._gridVersion,
        crossings: unchanged ? group.crossings : structuredClone({bridges, collapsibleChokes}),
        map: copyLayers(pf.map, ['walkGrid', 'biomes', 'heights'], group?.map),
        grid: copyLayers(pf, ['buildingGrid', 'propGrid', 'gateTeamGrid', 'gateOwnerGrid', 'allyMatrix'], group?.grid),
        requests: [],
      };
      groups.push(group);
    }
    const path = find.apply(pf, args);
    // Units consume their arrays of waypoints after the order returns.
    group.requests.push(structuredClone({ args, path }));
    hash.update(JSON.stringify([args, path]));
    return path;
  };
  deployArmies(host, players, reinforcements);
  for (let i = 0; i < ticks && !host.gameOver; i++) host.step(SIM_DT);
  if (!groups.length || host.pathfinder !== pf) throw new Error('Incomplete route capture');
  const coordinates = {
    worldToTile: pf.map.worldToTile.bind(pf.map),
    tileToWorld: pf.map.tileToWorld.bind(pf.map),
  };
  return { groups, coordinates, ticks: host.tick, hash: hash.digest('hex') };
}

function replay({ groups, coordinates }, verify) {
  const map = { ...coordinates, ...groups[0].map };
  const pf = new Pathfinder(map);
  let previousCrossings;
  let orders = 0, searches = 0, waypoints = 0, elapsed = 0;
  for (const group of groups) {
    Object.assign(map, group.map);
    Object.assign(pf, group.grid);
    pf.invalidateReachabilityCache(previousCrossings === group.crossings ? undefined : group.crossings);
    previousCrossings = group.crossings;
    const start = performance.now();
    for (const { args, path } of group.requests) {
      const previous = pf._stamp;
      const result = pf.findPathWorld(...args);
      if (verify) deepStrictEqual(result, path, `Route ${orders} differed at obstacle revision ${group.version}`);
      if (pf._stamp !== previous) searches++;
      orders++;
      waypoints += result.length;
    }
    elapsed += performance.now() - start;
  }
  return { elapsed, counts: { orders, searches, waypoints } };
}

const trace = capture(...scenarios[scenario]);
const { counts } = replay(trace, true);
const times = [];
for (let i = 0; i < runs; i++) {
  const sample = replay(trace, false);
  deepStrictEqual(sample.counts, counts);
  times.push(sample.elapsed);
}
const result = {
  scenario, ticks: trace.ticks, revisions: trace.groups.length, ...counts,
  hash: trace.hash, medianMs: median(times), samplesMs: times,
};
process.stdout.write(JSON.stringify(result) + '\n', () => process.exit(0));
