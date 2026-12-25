import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { CacheVaultSystem, NEUTRAL_TEAM } from '../src/game/cacheVaultSystem.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { forEachSpatialBuildingInRadius } from '../src/game/sim/simHelpers.js';
import { angleDiff, MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { computeSeparation, Pathfinder } from '../src/game/pathfinding.js';
import { BIOME } from '../src/game/mapGen.js';
import { FogOfWar, decayVisibility } from '../src/game/fogOfWar.js';
import { encodeBase64 } from '../src/game/storageManager.js';
import { must } from './simBatchHelpers.js';
// @ts-expect-error untyped mjs tool
import { summarizePairs } from '../tools/bench/pairs.mjs';

test('match comparisons keep run pairs intact across outliers, ties and zero baselines', () => {
  const runs = [8, 4, 1000, 2];
  const summary = summarizePairs(runs, [4, 4, 500, 4]);
  assert.deepEqual(runs, [8, 4, 1000, 2]);
  assert.equal(summary.before, 6);
  assert.equal(summary.after, 4);
  assert.equal(summary.lower, 2);
  assert.equal(summary.tied, 1);
  assert.equal(summary.pairedMedianPercent, -25);
  const counts = summarizePairs([0, 0, 2], [0, 1, 1]);
  assert.equal(counts.changePercent, null);
  assert.equal(counts.pairedMedianPercent, null);
  assert.equal(counts.lower, 1);
  assert.equal(counts.tied, 1);
  assert.throws(() => summarizePairs([1], [1, 2]));
  assert.throws(() => summarizePairs([1], [NaN]));
});

test('heading differences preserve remainder rounding at both sides of each wrap boundary', () => {
  const turn = 2 * Math.PI;
  const value = new Float64Array(1);
  const bits = new BigUint64Array(value.buffer);
  const compare = (a: number, b: number) => {
    let d = (b - a + Math.PI) % turn;
    if (d < 0) d += turn;
    assert.equal(angleDiff(a, b), d - Math.PI);
  };
  for (let k = -12; k <= 12; k++) {
    value[0] = turn * k;
    const center = bits[0];
    for (let i = -8; i <= 8; i++) {
      bits[0] = center + BigInt(i);
      compare(Math.PI, value[0]);
      compare(0, value[0] - Math.PI);
      compare(Math.PI - value[0], 0);
    }
  }
  for (const d of [0, -0, Math.PI, -Math.PI, 1e24, -1e24, Infinity, -Infinity, NaN]) compare(d, 0);
});

test('traffic footprints clear overlaps, replacement masks and oversized formations', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const ground = { ...must(sim.units[0]), x: 0, z: 0, hp: 1, flying: false };
  const far = { ...ground, x: MAP_SIZE * TILE_SIZE, z: MAP_SIZE * TILE_SIZE };
  const step = (...centers: number[]) => {
    const expected = new Uint8Array(MAP_SIZE * MAP_SIZE);
    for (const index of centers) {
      for (const offset of [0, 1, -1, MAP_SIZE, -MAP_SIZE]) expected[index + offset] = 1;
    }
    sim._updateAmbientCity(0.05);
    assert.deepEqual(sim._ambientUnitMask, expected);
  };
  const nearCenter = MAP_SIZE + 1;
  const farCenter = MAP_SIZE * MAP_SIZE - MAP_SIZE - 2;
  sim.units = [ground, { ...ground, x: 2 * TILE_SIZE }];
  step(nearCenter, nearCenter + 1);
  sim.units = [far, { ...ground, flying: true }, { ...ground, hp: 0 }];
  step(farCenter);
  sim._ambientUnitMask = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1);
  sim.units = [...Array.from({ length: 512 }, () => ground), far];
  step(nearCenter, farCenter);
  sim.units = [ground];
  step(nearCenter);
  sim.units = [];
  step();
});

test('traffic targets stay on the current or adjacent tile across portals, reversals and respawns', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const adjacent = (c: (typeof sim.groundTraffic)[number]) => Math.abs(c.nextTx - c.tx) + Math.abs(c.nextTz - c.tz);
  assert.ok(sim.groundTraffic.every((c) => adjacent(c) <= 1));
  const car = must(sim.groundTraffic.find((c) => adjacent(c) === 1));
  const other = must(sim.groundTraffic.find((c) => adjacent(c) === 1 && Math.abs(c.tx - car.tx) > 10));
  sim.groundTraffic = [car];
  sim.units.length = 0;
  sim.map.biomes.fill(BIOME.DIRT);
  sim.pathfinder.buildingGrid.fill(0);
  for (const c of [car, other]) {
    sim.map.biomes[c.tz * MAP_SIZE + c.tx] = BIOME.ASPHALT;
    sim.map.biomes[c.nextTz * MAP_SIZE + c.nextTx] = BIOME.ASPHALT;
  }
  // Arrive at a dead end with just one possible destination portal.
  const from = { tx: car.nextTx, tz: car.nextTz };
  const to = { tx: other.tx, tz: other.tz };
  Object.assign(sim.map, { edgePortals: [from, to] });
  car.laneOffset = 0.75;
  car.x = (from.tx + 0.5) * TILE_SIZE - (from.tz - car.tz) * car.laneOffset;
  car.z = (from.tz + 0.5) * TILE_SIZE + (from.tx - car.tx) * car.laneOffset;
  sim._updateAmbientCity(0.05);
  assert.deepEqual([car.tx, car.tz, car.nextTx, car.nextTz], [to.tx, to.tz, other.nextTx, other.nextTz]);
  sim.pathfinder.buildingGrid[car.nextTz * MAP_SIZE + car.nextTx] = 1;
  sim._updateAmbientCity(0.05);
  assert.deepEqual([car.tx, car.tz, car.nextTx, car.nextTz], [other.nextTx, other.nextTz, to.tx, to.tz]);
  car.alive = false;
  car.respawnTimer = 0;
  sim._updateAmbientCity(0.05);
  assert.equal(car.alive, true);
  assert.ok(adjacent(car) <= 1);
});

test('crystal patches retain historical rows and remove depleted roots without changing the terrain channels', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const cs = sim.crystalSim;
  const base = sim.packNetSnapshot();
  const tiles = must(base.crystals).tiles;
  const before = JSON.stringify(tiles);
  const [idx, amount] = must(tiles.find((row) => row[1] > 1));
  cs.harvestTile(idx % MAP_SIZE, Math.floor(idx / MAP_SIZE), 1);
  cs.rebuildRenderData();
  const delta = sim.packNetSnapshot(0, base);
  const rebuilt = reconstructFullNetSnapshot(base, delta);
  assert.deepEqual(rebuilt.crystals, sim.packNetSnapshot().crystals);
  assert.equal(JSON.stringify(tiles), before);
  assert.equal(cs.amount[idx], amount - 1);

  const tex = cs.rootTexData as Uint8Array;
  const terrain = tex.slice(idx * 4 + 2, idx * 4 + 4);
  cs.amount[idx] = 0;
  cs.roots[idx] = 0;
  cs.rebuildRenderData();
  const removed = reconstructFullNetSnapshot(rebuilt, sim.packNetSnapshot(0, rebuilt));
  assert.deepEqual(removed.crystals, sim.packNetSnapshot().crystals);
  assert.deepEqual(tex.slice(idx * 4, idx * 4 + 4), Uint8Array.of(0, 0, ...terrain));
  assert.equal(JSON.stringify(tiles), before);
});

test('host reuses only byte-identical crystal rows from the acknowledged baseline', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const cs = sim.crystalSim;
  const ids = [1, 9, 31, 32];
  for (const i of ids) sim.map.biomes[i] = BIOME.DIRT;
  const rows = ids.map((i) => [i, 22, 1, 120, 2, 201]);
  assert.ok(cs.applyNet?.({ version: 1, tiles: rows, seepReserves: [18] }));
  const base = sim.packNetSnapshot();
  const tiles = must(base.crystals).tiles;
  for (const row of tiles) Object.freeze(row);
  Object.freeze(tiles);

  cs.roots[9] += 0.0001;
  cs.growthScale[9] -= 0.0001;
  must(cs.seepReserves)[0] = 17;
  cs.rebuildRenderData();
  const meta = sim.packNetSnapshot(0, base);
  assert.deepEqual(meta.crystals?.tiles, []);
  const same = must(cs.packNet?.());
  assert.equal(same.tiles, tiles);
  assert.deepEqual(reconstructFullNetSnapshot(base, meta).crystals, same);

  cs.loose[9] = 1;
  cs.rebuildRenderData();
  const patch = sim.packNetSnapshot(0, base);
  const edited = must(cs.packNet?.());
  assert.notEqual(edited.tiles, tiles);
  assert.equal(edited.tiles[0], tiles[0]);
  assert.deepEqual(edited.tiles[1], [...tiles[1], 1]);
  assert.equal(edited.tiles[2], tiles[2]);
  assert.deepEqual(reconstructFullNetSnapshot(base, patch).crystals, edited);

  // Go back to the older baseline. Only its last row should disappear.
  cs.loose[9] = 0;
  cs.amount[32] = 0;
  cs.roots[32] = 0;
  cs.rebuildRenderData();
  const drop = sim.packNetSnapshot(0, base);
  assert.deepEqual(drop.crystals?.tiles, []);
  const shorter = must(cs.packNet?.());
  assert.deepEqual(shorter.tiles, rows.slice(0, 3));
  assert.deepEqual(reconstructFullNetSnapshot(base, drop).crystals, shorter);
  assert.deepEqual(tiles, rows);

  // A malformed root must retain the same strict-equality delta behavior.
  cs.roots[1] = NaN;
  cs.rebuildRenderData();
  const invalid = sim.packNetSnapshot();
  cs.rebuildRenderData();
  const resent = sim.packNetSnapshot(0, invalid);
  assert.deepEqual(resent.crystals?.tiles, [[1, [3, NaN]]]);
});

test('each root and loose cargo lane can independently invalidate an empty crystal block', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const cs = sim.crystalSim;
  const end = MAP_SIZE * MAP_SIZE;
  assert.ok(cs.applyNet?.({ version: 1, tiles: [], seepReserves: [] }));
  const texture = cs.rootTexData as Uint8Array;
  for (let i = end - 8; i < end; i++) {
    sim.map.biomes[i] = BIOME.DIRT;
    cs.roots[i] = 1;
    cs.rootVariant[i] = 2;
    assert.deepEqual(cs.packNet?.().tiles, [[i, 0, 0, 255, 2, 0]]);
    cs.rebuildRenderData();
    assert.equal(texture[i * 4 + 1], 255);
    cs.roots[i] = 0;
    cs.amount[i] = 256;
    cs.variant[i] = 2;
    cs.loose[i] = 1;
    assert.deepEqual(cs.packNet?.().tiles, [[i, 256, 2, 0, 2, 0, 1]]);
    cs.amount[i] = 0;
    cs.rebuildRenderData();
    assert.equal(texture[i * 4 + 1], 0);
    assert.equal(cs.loose[i], 0);
  }
});

test('sparse crystal publication handles word boundaries, duplicate rows, raw edits and rewind', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const cs = sim.crystalSim;
  const end = MAP_SIZE * MAP_SIZE - 1;
  for (const i of [0, 31, 32, 63, 64, end]) sim.map.biomes[i] = BIOME.DIRT;
  const tiles = [
    [end, 9, 1, 120, 1, 252, 1],
    [32, 0, 0, 42, 2, 0],
    [31, 15, 1, 80, 1, 200],
    [0, 2, 1, 5, 1, 128],
    [31, 4, 2, 50, 2, 230],
  ];
  assert.ok(cs.applyNet?.({ version: 1, tiles, seepReserves: [] }));
  assert.deepEqual(Array.from(must(cs.activeCrystalTiles).subarray(0, cs.activeCrystalCount)), [0, 31, end]);
  assert.deepEqual(cs.packNet?.().tiles, [tiles[3], tiles[4], tiles[1], tiles[0]]);
  const tex = cs.rootTexData as Uint8Array;
  assert.equal(tex[32 * 4 + 1], 42);
  const frame = sim.captureKeyframe();
  const expected = tex.slice();
  assert.ok(cs.applyNet?.({ version: 2, tiles: [[63, 0, 0, 199, 1, 0]], seepReserves: [] }));
  assert.equal(tex[32 * 4 + 1], 0);
  assert.equal(tex[63 * 4], 199);
  assert.equal(cs.loose[end], 0);
  assert.ok(sim.restoreKeyframe(frame));
  const restored = sim.crystalSim;
  assert.deepEqual(restored.rootTexData, expected);
  restored.loose[63] = 1;
  restored.roots[64] = 1;
  restored.rootVariant[64] = 2;
  restored.rebuildRenderData();
  assert.equal(restored.loose[63], 0);
  assert.equal((restored.rootTexData as Uint8Array)[64 * 4 + 1], 255);
  assert.deepEqual(restored.packNet?.().tiles.at(-2), [64, 0, 0, 255, 2, 0]);
});

test('snapshot events honor older acknowledgements, history overflow and sequence gaps', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.deepEqual(sim.packNetSnapshot().events, []);
  for (let i = 0; i < 1100; i++) {
    if (i === 700) sim._netEvents.length -= 7;
    // Old effects are forgotten, old destroyed props are not.
    if (i % 10 === 0) sim._recordNetEvent({ k: 'fx' });
    sim._recordNetEvent({ k: 'prop', propId: i });
  }
  assert.equal(sim._netEvents.length, 1000);
  const snapshots = [...sim._keptNetEvents, ...sim._netEvents];
  assert.equal(snapshots.filter((ev) => ev.k === 'prop').length, 1093);
  assert.equal(snapshots[0].k, 'prop');
  const full = sim.packNetSnapshot();
  assert.notEqual(full.events, sim._netEvents);
  for (const ack of [0, 93, 94, 240.5, 693, 695, 700, 701, 1099, 1100, 1101, NaN]) {
    const expected = snapshots.filter((ev) => (ev.seq ?? 0) > (ack || 0));
    assert.deepEqual(sim.packNetSnapshot(ack, full).events, expected);
  }
  sim._recordNetEvent({ k: 'prop', propId: 1100 });
  assert.deepEqual(full.events, snapshots);
});

test('entity deltas handle a stable prefix, reordered survivors, removals and spawns', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const base = sim.packNetSnapshot();
  const [removed] = sim.units.splice(1, 1);
  const last = must(sim.units.pop());
  last.hp--;
  sim.units.splice(1, 0, last);
  const added = must(sim.spawnUnit(0, 'droid', 51, 65));
  const rebuilt = reconstructFullNetSnapshot(base, sim.packNetSnapshot(0, base));
  const expected = new Map(sim.packNetSnapshot().units?.map((row) => [row[0], row]));
  assert.equal(expected.has(removed.id), false);
  assert.equal(expected.has(added.id), true);
  assert.deepEqual(
    must(rebuilt.units).map((row) => row[0]),
    [
      ...must(base.units)
        .map((row) => row[0])
        .filter((id) => id !== removed.id),
      added.id,
    ]
  );
  for (const row of must(rebuilt.units)) assert.deepEqual(row, expected.get(row[0]));
});

test('delta rows preserve immutable baselines for ordered, repeated and unsorted IDs', () => {
  const base = new Simulation({ mapId: 'rustbasin', enableAI: false }).packNetSnapshot();
  base.units = [
    [1, 'scout', 0],
    [4, 'droid', 0],
    [15, 'scout', 1],
  ];
  base.crystals = {
    version: 1,
    tiles: [
      [4, 2],
      [15, 3],
    ],
    seepReserves: [],
  };
  const prior = JSON.stringify(base);
  const delta = { ...base, delta: true, crystals: undefined, buildings: [] };
  const patched = reconstructFullNetSnapshot(base, { ...delta, units: [[4, [2, 1]]] });
  assert.notEqual(patched.units, base.units);
  assert.equal(patched.units[0], base.units[0]);
  assert.equal(patched.units[2], base.units[2]);
  assert.deepEqual(patched.units[1], [4, 'droid', 1]);

  const spawned = [21, 'tank', 1];
  const changed = reconstructFullNetSnapshot(base, {
    ...delta,
    removedUnits: [1, 15],
    units: [[4, [2, 2]], spawned, [23, 'scout', 2]],
  });
  assert.deepEqual(changed.units, [[4, 'droid', 2], spawned, [23, 'scout', 2]]);
  assert.equal(changed.units[1], spawned);
  const compacted = reconstructFullNetSnapshot(base, { ...delta, removedUnits: [1], units: [] });
  assert.equal(compacted.units[0], base.units[1]);
  assert.equal(compacted.units[1], base.units[2]);
  const reinserted = reconstructFullNetSnapshot(base, {
    ...delta,
    removedUnits: [15, 1, 15],
    units: [[1, [2, 2]], spawned, [1, 'scout', 1], [21, [2, 3]]],
  });
  assert.deepEqual(reinserted.units, [
    [4, 'droid', 0],
    [21, 'tank', 3],
    [1, 'scout', 1],
  ]);

  const edited = reconstructFullNetSnapshot(base, {
    ...delta,
    units: [
      [15, [2, 2]],
      [4, [1, 'tank']],
      [15, [1, 'droid']],
      [2, 'scout', 3],
    ],
    crystals: {
      version: 2,
      tiles: [
        [15, [1, 7]],
        [6, 9],
        [4, [1, 3]],
      ],
    },
  });
  assert.deepEqual(edited.units, [
    [1, 'scout', 0],
    [4, 'tank', 0],
    [15, 'droid', 2],
    [2, 'scout', 3],
  ]);
  assert.deepEqual(edited.crystals?.tiles, [
    [4, 3],
    [6, 9],
    [15, 7],
  ]);
  const repeated = {
    ...base,
    units: [
      [4, 'droid', 0],
      [1, 'tank', 0],
      [4, 'scout', 1],
    ],
  };
  assert.deepEqual(reconstructFullNetSnapshot(repeated, { ...delta, units: [[4, [2, 2]]] }).units, [
    [4, 'scout', 2],
    [1, 'tank', 0],
  ]);
  assert.equal(JSON.stringify(base), prior);
});

test('guest interpolation resolves repeated, compact and sparse IDs across reordered snapshots', () => {
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, isNetClient: true });
  const base = guest.packNetSnapshot();
  const ids = [0, 7, 1_000_000, -1];
  const units = ids.map((id) => {
    const u = must(guest.spawnUnit(0, 'droid', 100, 100));
    u.id = id;
    return u;
  });
  const frame = (offset: number) => {
    const rows = ids.map((id, i) => [id, 'droid', 0, 100 + offset + i, 0, 100, 0]);
    if (offset) rows.reverse();
    return {
      snap: { ...base, units: [[7, 'droid', 0, 40, 0, 100, 0], ...rows, [0, [3, 20]]] },
      simTime: offset / 20,
      serverTime: offset * 50,
      arrivalMs: offset * 50,
      netSeq: offset + 1,
    };
  };
  guest.time = 0;
  guest.stepNetClient(0.05, [frame(0), frame(2)]);
  assert.deepEqual(
    units.map((u) => u.x),
    [101, 102, 103, 104]
  );
});

test('guest reconciliation retains live references on stable and reordered rosters', () => {
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, isNetClient: true });
  const snap = guest.packNetSnapshot();
  const unit = must(guest.units[0]);
  const building = must(guest.buildings[0]);
  const unitHp = unit.hp - 1;
  const buildingHp = building.hp - 1;
  snap.units[0][7] = unitHp;
  snap.buildings[0][5] = buildingHp;
  assert.equal(guest.applyNetSnapshot(snap), true);
  assert.equal(guest.units[0], unit);
  assert.equal(guest.buildings[0], building);
  assert.equal(unit.hp, unitHp);
  assert.equal(building.hp, buildingHp);

  snap.units.reverse();
  snap.buildings.reverse();
  must(snap.units.at(-1))[7] = unitHp - 1;
  must(snap.buildings.at(-1))[5] = buildingHp - 1;
  assert.equal(guest.applyNetSnapshot(snap), true);
  assert.equal(guest.units[0], unit);
  assert.equal(guest.buildings[0], building);
  assert.equal(unit.hp, unitHp - 1);
  assert.equal(building.hp, buildingHp - 1);
  snap.units.pop();
  snap.buildings.pop();
  assert.equal(guest.applyNetSnapshot(snap), true);
  assert.ok(!guest.units.includes(unit));
  assert.ok(!guest.buildings.includes(building));
});

test('A* heap preserves tie order for siblings and replacement nodes at float precision', () => {
  const { _heap: heap } = new Pathfinder({
    walkGrid: new Uint8Array(MAP_SIZE * MAP_SIZE),
    worldToTile: (tx, tz) => ({ tx, tz }),
    tileToWorld: (x, z) => ({ x, z }),
  });
  const popOrder = (scores: number[]) => {
    scores.forEach((score, index) => heap.push(index, score));
    return scores.map(() => heap.pop());
  };
  assert.deepEqual(popOrder([0, 2, 2, 3, 4, 2, 4, 2, 5]), [0, 1, 7, 2, 5, 3, 4, 6, 8]);
  assert.deepEqual(popOrder([1, 1, 1, 1, 1]), [0, 4, 3, 2, 1]);
  assert.deepEqual(popOrder([0, 1.00000001, 1, 0.2, 4, 2, -1, 1, 1.0000000001]), [6, 0, 3, 2, 7, 1, 8, 5, 4]);
});

test('A* clears both open and closed markers when the search counter rolls over', () => {
  const pf = new Pathfinder({
    walkGrid: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1),
    worldToTile: (tx, tz) => ({ tx, tz }),
    tileToWorld: (x, z) => ({ x, z }),
  });
  pf.setBuildingFootprint(13, 7, 1, 9);
  const find = () => pf.findPath(10, 11, 20, 11, { smooth: false });
  const reference = find();
  assert.ok(reference.length > 11);
  pf._stamp = 0xfffc;
  assert.deepEqual(find(), reference);
  assert.equal(pf._stamp, 0xfffe);
  // Stale first-generation marks must not suppress a detour on reuse.
  pf._visitStamp.fill(2);
  pf._visitStamp.fill(1, 0, MAP_SIZE * 10);
  pf._gScore.fill(0);
  assert.deepEqual(find(), reference);
  assert.equal(pf._stamp, 2);
  assert.equal(pf._visitStamp[0], 0);
});

test('exhausted searches preserve partial path choice and invalidate when an obstacle opens', () => {
  const grid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (let z = 1; z < 32; z++) grid.fill(1, z * MAP_SIZE + 1, z * MAP_SIZE + 40);
  const makeFinder = () => {
    const pf = new Pathfinder({
      walkGrid: grid,
      worldToTile: (tx, tz) => ({ tx, tz }),
      tileToWorld: (x, z) => ({ x, z }),
    });
    pf.setBuildingFootprint(20, 1, 1, 31);
    pf.setBuildingFootprint(13, 5, 1, 15);
    return pf;
  };
  const pf = makeFinder();
  const opts = { teamId: 0, teamAlliance: 2 };
  assert.deepEqual(pf.findPath(3, 6, 27, 12, opts), []);
  const stamp = pf._stamp;
  assert.deepEqual(pf.findPath(9, 4, 30, 16, opts), []);
  assert.equal(pf._stamp, stamp);
  for (const [sx, sz, gx, gz] of [
    [3, 6, 27, 12],
    [5, 8, 29, 13],
    [12, 12, 33, 16],
    [4, 12, 27, 12],
  ]) {
    for (const smooth of [false, true]) {
      const partial = { ...opts, allowPartial: true, smooth };
      assert.deepEqual(pf.findPath(sx, sz, gx, gz, partial), makeFinder().findPath(sx, sz, gx, gz, partial));
    }
  }
  pf.setBuildingFootprint(20, 10, 1, 1, false);
  pf.gateTeamGrid[10 * MAP_SIZE + 20] = 1;
  assert.deepEqual(pf.findPath(3, 6, 27, 12, opts), []);
  assert.ok(pf.findPath(3, 6, 27, 12, { ...opts, teamAlliance: 1 }).length);
  pf.gateTeamGrid[10 * MAP_SIZE + 20] = -1;
  pf.invalidateReachabilityCache();
  assert.ok(pf.findPath(3, 6, 27, 12, opts).length);
});

test('smoothing skips clear routes but still finds a cheaper detour around a ford', () => {
  const size = MAP_SIZE * MAP_SIZE;
  const biomes = new Uint8Array(size).fill(BIOME.DIRT);
  const pf = new Pathfinder({
    walkGrid: new Uint8Array(size).fill(1),
    biomes,
    worldToTile: (tx, tz) => ({ tx, tz }),
    tileToWorld: (x, z) => ({ x, z }),
  });
  const stamp = pf._stamp;
  const direct = [
    { tx: 10, tz: 10 },
    { tx: 20, tz: 10 },
  ];
  assert.deepEqual(pf.findPath(10, 10, 20, 10), direct);
  assert.equal(pf._stamp, stamp);
  assert.equal(pf.findPath(10, 10, 20, 10, { smooth: false }).length, 11);

  biomes.fill(BIOME.FORD, 10 * MAP_SIZE + 12, 10 * MAP_SIZE + 19);
  pf.invalidateReachabilityCache();
  const raw = pf.findPath(10, 10, 20, 10, { smooth: false });
  const detour = pf.findPath(10, 10, 20, 10);
  assert.ok(detour.length > 2);
  assert.deepEqual(detour, pf.smoothTilePath(raw));
  assert.deepEqual(pf.findPath(10, 10, 20, 10, { movementClass: 'hover' }), direct);
});

test('world routes reuse detours without sharing waypoints or crossing gate permissions', () => {
  const walkGrid = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1);
  const pf = new Pathfinder({
    walkGrid,
    worldToTile: (x, z) => ({ tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) }),
    tileToWorld: (tx, tz) => ({ x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE }),
  });
  const gate = 10 * MAP_SIZE + 12;
  pf.gateOwnerGrid[gate] = 0;
  pf.allyMatrix = new Uint8Array(64);
  const enemy = { teamAlliance: 2, teamId: 1 };
  const order = (options = enemy, offset = 0) =>
    pf.findPathWorld(6 * TILE_SIZE, 10 * TILE_SIZE, 20 * TILE_SIZE + offset, 10 * TILE_SIZE, options);
  const path = order();
  assert.ok(path.length > 1);
  const stamp = pf._stamp;
  const original = structuredClone(path);
  path[0].x = -999;
  path.pop();
  const next = order(enemy, 0.25);
  assert.equal(pf._stamp, stamp);
  assert.deepEqual(next.slice(0, -1), original.slice(0, -1));
  assert.equal(next.at(-1)?.x, 20 * TILE_SIZE + 0.25);
  assert.equal(order({ teamAlliance: 2, teamId: 0 }).length, 1);
  assert.deepEqual(order(), original);
  pf.allyMatrix[1 << 3] = 1;
  pf.invalidateReachabilityCache();
  assert.equal(order().length, 1);
  pf.setBuildingFootprint(12, 10, 1, 1);
  assert.ok(order().length > 1);
  pf.setBuildingFootprint(12, 10, 1, 1, false);
  assert.equal(order().length, 1);
});

test('long orders reject enclosed goals early without changing partial paths or allied gate access', () => {
  const walkGrid = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1);
  const pf = new Pathfinder({ walkGrid, worldToTile: (tx, tz) => ({ tx, tz }), tileToWorld: (x, z) => ({ x, z }) });
  pf.setBuildingFootprint(95, 95, 4, 1);
  pf.setBuildingFootprint(95, 97, 4, 1);
  pf.setBuildingFootprint(98, 96, 1, 1);
  const gate = 96 * MAP_SIZE + 95;
  pf.gateTeamGrid[gate] = 1;
  const order = { teamAlliance: 2, smooth: false };
  assert.deepEqual(pf.findPath(2, 96, 96, 96, order), []);
  assert.ok(pf._visitStamp.filter((stamp) => stamp === pf._stamp).length < 100, 'avoid exhausting the open board');
  const partial = pf.findPath(2, 96, 96, 96, { ...order, allowPartial: true });
  assert.deepEqual(partial.at(-1), { tx: 94, tz: 96 });
  assert.deepEqual(pf.findPath(2, 96, 96, 96, { teamAlliance: 1 }).at(-1), { tx: 96, tz: 96 });
  assert.deepEqual(pf.findPath(96, 96, 97, 96, order), [
    { tx: 96, tz: 96 },
    { tx: 97, tz: 96 },
  ]);
  pf.gateTeamGrid[gate] = -1;
  pf.invalidateReachabilityCache();
  assert.deepEqual(pf.findPath(2, 96, 96, 96, order).at(-1), { tx: 96, tz: 96 });
});

test('partial orders skip adjacent sealed pockets but preserve the original path and gate edits', () => {
  const walkGrid = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1);
  const pf = new Pathfinder({ walkGrid, worldToTile: (tx, tz) => ({ tx, tz }), tileToWorld: (x, z) => ({ x, z }) });
  pf.setBuildingFootprint(93, 93, 7, 7);
  pf.setBuildingFootprint(96, 96, 1, 1, false);
  pf.setBuildingFootprint(94, 96, 1, 1, false);
  const opts = { allowPartial: true, smooth: false };
  const route = pf.findPath(5, 96, 96, 96, opts);
  assert.deepEqual(
    route,
    Array.from({ length: 88 }, (_, i) => ({ tx: i + 5, tz: 96 }))
  );
  assert.ok(pf._visitStamp.filter((stamp) => stamp === pf._stamp).length < 500);
  pf.setBuildingFootprint(93, 96, 1, 1, false);
  assert.deepEqual(pf.findPath(5, 96, 96, 96, opts).at(-1), { tx: 94, tz: 96 });
  pf.setBuildingFootprint(95, 96, 1, 1, false);
  assert.deepEqual(pf.findPath(5, 96, 96, 96, opts).at(-1), { tx: 96, tz: 96 });
});

test('nearest walkable search reuses frontiers across radius changes and stamp wrap', () => {
  const n = MAP_SIZE * MAP_SIZE;
  const pf = new Pathfinder({
    walkGrid: new Uint8Array(n).fill(1),
    heights: new Float32Array(n),
    biomes: new Uint8Array(n).fill(BIOME.DIRT),
    worldToTile: (tx, tz) => ({ tx, tz }),
    tileToWorld: (x, z) => ({ x, z }),
  });
  pf.setBuildingFootprint(95, 95, 3, 3);
  assert.equal(pf.findNearestWalkable(96, 96, 1), null);
  for (let i = 0; i < 520; i++) {
    const side = i % 2 ? 1 : -1;
    assert.deepEqual(pf.findNearestWalkable(96, 96, 2 + (i % 14), 96 + 4 * side, 96), { tx: 96 + 2 * side, tz: 96 });
  }
});

test('continuous unit fields start at positive zero and retain each spawn’s own health', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const scout = must(sim.spawnUnit(0, 'scout', 105, 105));
  const tank = must(sim.spawnUnit(0, 'tank', 115, 105));
  assert.notEqual(scout.maxHp, tank.maxHp);
  for (const unit of [scout, tank]) {
    assert.equal(unit.hp, unit.maxHp);
    assert.equal(unit._prevHp, unit.maxHp);
    assert.deepEqual(
      [
        unit.vx,
        unit.vz,
        unit.roll,
        unit.hitFlash,
        unit.cooldown,
        unit.recoil,
        unit.stuckTimer,
        unit.selfRepairCooldown,
      ],
      [0, 0, 0, 0, 0, 0, 0, 0]
    );
  }
});

test('nearest neutral lookup keeps the inclusive radius and last equal candidate', () => {
  const vaults = new CacheVaultSystem({ mutators: { caches: 'off' } });
  const spawn = (id: number, x: number, z: number) => ({
    id,
    x,
    z,
    vaultId: 1,
    type: 'guard',
    kind: 'neutral',
    team: NEUTRAL_TEAM,
    y: 0,
    turretYaw: 0,
    hp: 10,
    maxHp: 10,
  });
  const edge = spawn(1, 3, 4);
  const tie = spawn(2, 0, -5);
  const far = spawn(3, 5, 5);
  const dead = spawn(4, 1, 0);
  dead.hp = 0;
  vaults.neutralEntities.push(edge, tie, far, dead);
  assert.equal(vaults.getNearestNeutralTarget(0, 0, 4.999), null);
  assert.equal(vaults.getNearestNeutralTarget(0, 0, 5), tie);
  tie.z = -5.001;
  assert.equal(vaults.getNearestNeutralTarget(0, 0, 8), edge);
  // A squared-distance comparison would overflow for both candidates.
  edge.x = 1e200;
  tie.z = 2e200;
  far.hp = 0;
  assert.equal(vaults.getNearestNeutralTarget(0, 0, Infinity), edge);
});

test('target searches see mid-tick reinforcements, live alliances and restored cells', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const scout = must(sim.spawnUnit(0, 'scout', 105, 105));
  sim._rebuildUnitSpatialGrid();
  const frame = sim.captureKeyframe();
  const query = () => sim._findBestTarget(scout.x, scout.z, 0, 9);
  const across = must(sim.spawnUnit(1, 'droid', 111, 105));
  assert.equal(query(), across);
  const nearby = must(sim.spawnUnit(1, 'droid', 106, 105));
  assert.equal(query(), nearby);
  const treaty = must(sim.strategy.diplomacy?.['0:1']);
  treaty.stance = 'ally';
  sim._rebuildDiplomacyMatrices();
  assert.equal(query(), null);
  treaty.stance = 'war';
  sim._rebuildDiplomacyMatrices();
  assert.equal(query(), nearby);
  nearby.hp = 0;
  assert.equal(query(), across);
  assert.ok(sim.restoreKeyframe(frame));
  assert.equal(query(), null);
  const replacement = must(sim.spawnUnit(1, 'scout', 107, 105));
  assert.equal(query(), replacement);
});

test('the outward target search picks the same unit as checking every unit', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.units.length = 0;
  sim.buildings.length = 0;
  must(sim.caches).neutralEntities.length = 0;
  sim.teams[0].isWaveDirector = true; // sees everything, so only the search is under test
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  // Whole-unit positions make exact ties common, including across grid cells.
  const place = () => random(120) * 2;
  const types = ['droid', 'harvester', 'gunship', 'gunship'];
  const units = Array.from({ length: 60 }, (_, i) => must(sim.spawnUnit(1, types[i % 4], place(), place())));
  const weapons = [
    { canHitAir: false, airOnly: false },
    { canHitAir: true, airOnly: false, bonusVsAir: 2 },
    { canHitAir: true, airOnly: true, bonusVsAir: 2 },
    { canHitAir: true, airOnly: false, minRange: 12 },
  ] as unknown as NonNullable<Parameters<Simulation['_findBestTarget']>[4]>[];
  let found = 0;
  for (let round = 0; round < 250; round++) {
    for (const u of units) {
      u.x = place();
      u.z = place();
    }
    sim._rebuildUnitSpatialGrid();
    // Units move after the grid is built, so their cell can be slightly stale.
    for (const u of units) {
      u.x += random(3) - 1;
      u.z += random(3) - 1;
    }
    for (let shot = 0; shot < 40; shot++) {
      const [x, z, range, weapon] = [place(), place(), 30 + random(40), weapons[shot % 4]];
      let best = null;
      let bestScore = Infinity;
      for (const u of units) {
        if (u.flying ? !weapon.canHitAir : weapon.airOnly) continue;
        if (sim.hazards.isUnitConcealed?.(u, 0)) continue;
        const dist = Math.sqrt((u.x - x) ** 2 + (u.z - z) ** 2);
        if (dist > range + (u.radius || 0.5) || dist < (weapon.minRange ?? 0)) continue;
        const score = dist + (u.type === 'harvester' ? 2 : 0) + (u.flying && weapon.bonusVsAir ? -2 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = u;
        }
      }
      if (best) found++;
      assert.equal(sim._findBestTarget(x, z, 0, range, weapon), best, `round ${round}, shot ${shot}`);
    }
  }
  assert.ok(found > 9000, `the search should nearly always find something (${found})`);
});

test('building scans skip gaps and retain traversal, tie order and early exit after rebuilds', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const original = must(sim.buildings.find((b) => b.team === 1));
  const frame = sim.captureKeyframe();
  const all = () => sim._querySpatialBuildings(0, 0, Infinity, []);
  sim.buildings.length = 0;
  sim.units.length = 0;
  sim._rebuildUnitSpatialGrid();
  assert.equal(
    forEachSpatialBuildingInRadius(sim, 0, 0, Infinity, () => true),
    false
  );
  const east = { ...original, id: 501, x: 114, z: 100, w: 8, h: 8 };
  const west = { ...east, id: 502, x: 86 };
  const corner = { ...east, id: 503, x: 383, z: 383, w: 1, h: 1 };
  sim.buildings.push(east, west, corner);
  const visits: number[] = [];
  const scan = (stop: boolean) =>
    forEachSpatialBuildingInRadius(sim, 100, 100, 25, (b) => {
      visits.push(b.id);
      return stop;
    });
  assert.equal(scan(true), true);
  assert.deepEqual(visits, [west.id]);
  visits.length = 0;
  assert.equal(scan(false), false);
  assert.deepEqual(visits, [west.id, east.id]);
  assert.equal(sim._findBestTarget(100, 100, 0, 15), east);
  assert.deepEqual(all(), [east, west, corner]);
  assert.deepEqual(sim._querySpatialBuildings(383, 383, 0, []), [corner]);
  corner.x = 0;
  corner.z = 0;
  sim._bldSpatialVer++;
  assert.deepEqual(sim._querySpatialBuildings(383, 383, 0, []), []);
  assert.deepEqual(sim._querySpatialBuildings(0, 0, 0, []), [corner]);
  assert.ok(sim.restoreKeyframe(frame));
  assert.deepEqual(all(), sim.buildings);
  assert.equal(
    all().some((b) => b.id === original.id),
    true
  );
});

test('spatial combat preserves cross-cell ties and uses current positions for separation', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const first = must(sim.spawnUnit(1, 'droid', 105, 100));
  const second = must(sim.spawnUnit(1, 'droid', 95, 100));
  const near = must(sim.spawnUnit(0, 'scout', 99.9, 100));
  sim._rebuildUnitSpatialGrid();
  assert.equal(sim._findBestTarget(100, 100, 0, 6), first);
  // The separation pass moves units sequentially, after the grid was built.
  first.x = 100.1;
  second.x = near.x;
  sim._computeSeparationFast(near, false);
  const expected = computeSeparation(near, [second, first], 2.4);
  assert.deepEqual({ sx: sim._sepX, sz: sim._sepZ }, expected);
});

test('a unit pushed across a cell edge affects later units outside its original radius', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  // Isolate the sequential separation sweep from terrain and combat orders.
  sim.units.length = 0;
  sim._updateCombatUnit = () => {};
  sim.pathfinder.canMoveWorldFast = () => true;
  const add = (x: number) => {
    const unit = must(sim.spawnUnit(0, 'droid', 105, 105));
    unit.x = x;
    unit.z = 105;
    unit.radius = 0.5;
    return unit;
  };
  const first = add(99.99);
  for (let i = 0; i < 20; i++) add(99.8).anchored = true;
  const later = add(102.5);
  sim._updateUnits(0.05);
  assert.ok(first.x > 102 && first.x < 102.5);
  const force = computeSeparation({ ...later, x: 102.5 }, [first], 2.4);
  assert.ok(force.sx > 0);
  assert.equal(later.x, 102.5 + force.sx * 0.05);
});

test('fog decay and texture publication match the scalar result on full grids, tails and rewinds', () => {
  for (const size of [7, MAP_SIZE]) {
    const fog = new FogOfWar(size);
    for (let i = 0; i < fog.grid.length; i++) fog.grid[i] = i % 3;
    fog.syncTexData();
    const version = fog.textureVersion;
    fog.syncTexData();
    assert.equal(fog.textureVersion, version);
    fog.update([], [], 0);
    for (let i = 0; i < fog.grid.length; i++) {
      const value = i % 3 ? 115 : 0;
      if (fog.grid[i] !== (i % 3 ? 1 : 0) || fog.texData?.[4 * i] !== value || fog.texData?.[4 * i + 3] !== 255) {
        assert.fail(`fog mismatch at ${i}`);
      }
    }
    assert.notEqual(fog.textureVersion, version);
    fog.reset();
    assert.equal(fog.texData?.[4], 0);
    fog.revealCircle(2, 2, 2);
    fog.syncTexData();
    assert.equal(fog.texData?.[(2 * size + 2) * 4], 255);
  }
  const grid = Uint8Array.of(2, 0, 1, 2, 2, 0, 1);
  decayVisibility(grid.subarray(1));
  assert.deepEqual(grid, Uint8Array.of(2, 0, 1, 1, 1, 0, 1));
});

test('fog decay catches an isolated visible tile in every byte of a block and its tail', () => {
  const storage = new Uint8Array(4 + 75 + 4).fill(77);
  const grid = storage.subarray(4, -4);
  for (let i = 0; i < grid.length; i++) {
    grid.fill(1);
    grid[i] = 2;
    grid[(i + 3) % grid.length] = 0;
    const expected = grid.slice();
    expected[i] = 1;
    decayVisibility(grid);
    assert.deepEqual(grid, expected);
  }
  assert.equal(storage[3], 77);
  assert.equal(storage[storage.length - 4], 77);
});

test('fog scanlines reveal exactly the circle and advance exploration once per new area', () => {
  const size = 19;
  const fog = new FogOfWar(size);
  for (const offset of [4, 1]) {
    const bytes = new Uint8Array(offset + size * size + 4).fill(77);
    fog.grid = bytes.subarray(offset, offset + size * size);
    fog.grid.fill(0);
    const expected = fog.grid.slice();
    for (const [x, z, radius] of [
      [8.5, 8.5, 6],
      [8.5, 8.5, 6],
      [1.25, 9.75, Math.hypot(2.25, 3.25)],
      [17, 17.5, 4.75],
      [11.5, 5.5, 1],
      [-2, 5, 8],
      [9, 9, 20],
      [9, 9, 20],
    ]) {
      const version = fog.exploredVersion;
      let foundNew = false;
      for (let i = 0; i < expected.length; i++) {
        const dx = (i % size) + 0.5 - x;
        const dz = Math.floor(i / size) + 0.5 - z;
        if (dx * dx + dz * dz > radius * radius) continue;
        if (expected[i] === 0) foundNew = true;
        expected[i] = 2;
      }
      fog.revealCircle(x, z, radius);
      assert.deepEqual(fog.grid, expected);
      assert.equal(fog.exploredVersion, version + Number(foundNew));
      decayVisibility(fog.grid);
      for (let i = 0; i < expected.length; i++) if (expected[i]) expected[i] = 1;
    }
    assert.ok(bytes.subarray(0, offset).every((byte) => byte === 77));
    assert.ok(bytes.subarray(-4).every((byte) => byte === 77));
  }
});

test('shared save and replay encoder respects subarray boundaries and padding', () => {
  const bytes = Uint8Array.from({ length: 65542 }, (_, i) => i & 255);
  for (let i = 0; i < 3; i++) {
    const slice = bytes.subarray(3, bytes.length - i);
    assert.equal(encodeBase64(slice), Buffer.from(slice).toString('base64'));
  }
});

test('guest skips an unchanged tile array, but honors reserve updates and local invalidation', () => {
  const guest = new Simulation({ mapId: 'caldera', isNetClient: true });
  const cs = guest.crystalSim;
  const snapshot = must(cs.packNet?.());
  const [idx, amount] = must(snapshot.tiles.find((tile) => tile[1] > 1));
  assert.ok(cs.applyNet?.(snapshot));
  const first = cs.renderVersion;
  const metadata = { ...snapshot, version: snapshot.version + 1, seepReserves: [42] };
  assert.ok(cs.applyNet?.(metadata));
  assert.equal(cs.renderVersion, first);
  assert.equal(cs.seepReserves?.[0], 42);
  cs.harvestTile(idx % MAP_SIZE, Math.floor(idx / MAP_SIZE), 1);
  assert.ok(cs.applyNet?.(metadata));
  assert.equal(cs.amount[idx], amount);
  assert.notEqual(cs.renderVersion, first);
});
