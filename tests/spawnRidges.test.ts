import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { generateMap, BIOME, STARTER_SCRAP_ALLOY, type GameMapLike } from '../src/game/mapGen.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { maglevBlocksTile } from '../src/game/map/maglevClearance.js';
import { forEachCardinalNeighbor } from '../src/game/map/constants.js';
import { stampSpawnRidges } from '../src/game/map/spawnRidges.js';

// The graph-only recipe ends before freight, objective and ridge placement.
// Compare with that terrain to distinguish new rock from existing mesas.
function newRidges(map: GameMapLike) {
  const before = generateMap(map.id, map.seed, { players: map.spawns.length, graphOnly: true });
  const rock = new Set<number>();
  for (let i = 0; i < map.biomes.length; i++) {
    if (map.biomes[i] !== BIOME.CLIFF || before.biomes[i] === BIOME.CLIFF) continue;
    assert.equal(before.biomes[i], BIOME.DIRT);
    assert.equal(map.walkGrid[i], 0);
    assert.equal(map.buildGrid[i], 0);
    assert.ok(map.heights[i] > before.heights[i] + 0.5);
    assert.ok(map.fields && map.fields.distToRoad[i] > 0, 'road and track centerlines stay clear');
    assert.equal(map.fields.lanes[i], 0);
    assert.equal(map.fields.anchorLanes?.[i], 0);
    assert.equal(maglevBlocksTile(map.maglevRoute, i), false);
    rock.add(i);
  }
  const groups: number[][] = [];
  for (const start of rock) {
    const group = [start];
    rock.delete(start);
    for (const i of group)
      forEachCardinalNeighbor(i, map.size, (n) => {
        if (rock.delete(n)) group.push(n);
      });
    groups.push(group);
  }
  return groups;
}

for (const id of [
  'caldera',
  'terrace_mesa',
  'triad_foundry',
  'hex_crossing',
  'fourway_overpass',
  'pentad_concourse',
  'spire_citadel_hex',
]) {
  test(`${id} leaves a wall anchor on each flank, clear of the starting yard and travel lanes`, () => {
    const map = generateMap(id, undefined, { previewOnly: true });
    const { size, spawns } = map;
    const groups = newRidges(map);
    assert.equal(groups.length, spawns.length * 2);
    assert.equal(new Set(groups.map((g) => g.length)).size, 1);
    for (const sp of spawns) {
      const flanks = new Set<number>();
      for (const group of groups) {
        const xs = group.map((i) => (i % size) - sp.tx);
        const zs = group.map((i) => Math.floor(i / size) - sp.tz);
        const dx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const dz = (Math.min(...zs) + Math.max(...zs)) / 2;
        if (Math.hypot(dx, dz) > 26) continue;
        flanks.add(Math.sign(dx * (size / 2 - sp.tz) - dz * (size / 2 - sp.tx)));
        assert.ok(group.length >= 9);
        for (const i of group)
          forEachCardinalNeighbor(i, size, (n) => {
            if (group.includes(n)) return;
            assert.equal(map.walkGrid[n], 1);
            assert.equal(map.buildGrid[n], 1);
          });
      }
      assert.deepEqual(flanks, new Set([-1, 1]));
      for (let z = -10; z <= 10; z++)
        for (let x = -10; x <= 10; x++) {
          const i = (sp.tz + z) * size + sp.tx + x;
          assert.equal(map.walkGrid[i], 1);
          assert.equal(map.buildGrid[i], 1);
        }
    }
  });
}

// Inclusive rectangles of surviving rock, measured in pad-relative tiles on
// the original layouts. These include the narrow elbows beside the highways.
type Rect = readonly [left: number, top: number, right: number, bottom: number];
const rustSW: Rect[] = [
  [-7, -13, -1, -13],
  [-7, -12, -2, -11],
  [12, 2, 13, 2],
  [11, 3, 13, 6],
  [-13, 8, -11, 10],
  [-13, 11, -1, 13],
];
const rustNE: Rect[] = [
  [1, -12, 14, -11],
  [11, -10, 14, -8],
  [-12, -6, -11, -1],
  [3, 11, 7, 13],
  [2, 14, 7, 14],
];
const basinSouth: Rect[] = [
  [-12, -12, -2, -12],
  [3, -12, 12, -12],
  [11, -8, 14, 10],
  [-12, 10, -11, 10],
  [-12, 11, -8, 13],
  [9, 11, 14, 13],
];
const basinNorth: Rect[] = [
  [-12, -13, -8, -11],
  [9, -13, 14, -11],
  [-12, -10, -11, -10],
  [11, -10, 14, 10],
];
const transpose = (rects: Rect[]): Rect[] => rects.map(([x0, z0, x1, z1]) => [z0, x0, z1, x1]);

for (const [id, rims, piles] of [
  [
    'rustbasin',
    [rustSW, rustNE],
    [
      [1, 14],
      [-1, -13],
    ],
  ],
  [
    'vitrix_basin',
    [basinSouth, basinNorth, transpose(basinNorth), transpose(basinSouth)],
    [
      [3, 14],
      [-13, -3],
      [-14, 3],
      [3, -13],
    ],
  ],
] as const) {
  test(`${id} cuts only the selected rim sections and leaves a buildable wall end and clear starter routes`, () => {
    const map = generateMap(id, 1337);
    const before = generateMap(id, 1337, { graphOnly: true });
    const sim = new Simulation(map, { mapId: id, enableAI: false });
    const scrap = sim.scrapFields.filter((f) => f.isStarter);
    assert.equal(scrap.length, map.spawns.length);
    const ground = new Pathfinder(map);
    ground.propGrid.set(sim.pathfinder.propGrid);
    for (const [team, sp] of map.spawns.entries()) {
      const pile = scrap[team];
      const dx = pile.tx - sp.tx,
        dz = pile.tz - sp.tz;
      assert.deepEqual([dx, dz], piles[team]);
      assert.equal(pile.amount, STARTER_SCRAP_ALLOY);
      assert.equal(ground.findPath(sp.tx, sp.tz, pile.tx, pile.tz).length, 2);
      const run = Math.max(Math.abs(dx), Math.abs(dz));
      assert.ok(
        sim.pathfinder.hasLineOfSight(
          sp.tx + Math.round((dx * 9) / run),
          sp.tz + Math.round((dz * 9) / run),
          pile.tx,
          pile.tz,
          { teamId: team }
        )
      );
      // The northern lip of Vitrix Basin stays in place. Harvesters can
      // take the short ramp through it rather than cutting through rock.
      assert.ok(
        map.initialCrystals.some((c) => {
          const direct = Math.hypot(c.tx - sp.tx, c.tz - sp.tz);
          if (direct > 27) return false;
          const path = ground.findPath(sp.tx, sp.tz, c.tx, c.tz);
          if (path.length < 2 || path.at(-1)?.tx !== c.tx || path.at(-1)?.tz !== c.tz) return false;
          let distance = 0;
          for (let n = 1; n < path.length; n++)
            distance += Math.hypot(path[n].tx - path[n - 1].tx, path[n].tz - path[n - 1].tz);
          return distance <= direct + 3;
        }),
        'starter Vitrix stays within a short haul'
      );

      const opened: number[] = [];
      for (let z = -15; z <= 15; z++) {
        for (let x = -15; x <= 15; x++) {
          const tx = sp.tx + x,
            tz = sp.tz + z;
          const i = tz * map.size + tx;
          const kept = rims[team].some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
          assert.equal(map.biomes[i] === BIOME.CLIFF, kept, `base ${team} wall at ${x},${z}`);
          if (kept) {
            assert.equal(before.biomes[i], BIOME.CLIFF);
            assert.equal(map.heights[i], before.heights[i]);
            assert.equal(map.walkGrid[i], 0);
            assert.equal(map.buildGrid[i], 0);
          } else if (before.biomes[i] === BIOME.CLIFF) {
            assert.ok(sim.pathfinder.isTileWalkable(tx, tz, { teamId: team }));
            if (map.buildGrid[i]) opened.push(i);
          }
        }
      }
      const tip = opened.find(
        (i) =>
          [1, -1, map.size, -map.size].some((d) => map.biomes[i + d] === BIOME.CLIFF) &&
          sim.canPlaceBuilding(team, 'wall', i % map.size, Math.floor(i / map.size))
      );
      assert.ok(tip);
      assert.ok(
        sim.placeBuilding(team, 'wall', tip % map.size, Math.floor(tip / map.size), { instant: true, free: true })
      );
    }
  });
}

test('a wide district building cannot overhang a cut beside the north Vitrix Basin ramp', () => {
  const sim = new Simulation({ mapId: 'vitrix_basin', seed: 23757, enableAI: false });
  const sp = sim.map.spawns[1];
  for (const z of [9, 10]) assert.ok(sim.pathfinder.isTileWalkable(sp.tx - 12, sp.tz + z, { teamId: 1 }));
});

function assertWallExtension(sim: Simulation, map: GameMapLike, ridge: number[]): void {
  const { size } = map;
  const tx = ridge[0] % size,
    tz = Math.floor(ridge[0] / size);
  const team = map.spawns.findIndex((s) => Math.hypot(s.tx - tx, s.tz - tz) < 26);
  for (const i of ridge) {
    const x = i % size,
      z = Math.floor(i / size);
    for (const movementClass of ['ground', 'hover'])
      assert.equal(sim.pathfinder.isTileWalkable(x, z, { movementClass }), false);
    assert.equal(sim.pathfinder.isTileWalkable(x, z, { movementClass: 'air' }), true);
  }
  const extension = [-1, 1, -size, size]
    .map((d) => ridge[0] + d)
    .find((i) => map.walkGrid[i] && sim.canPlaceBuilding(team, 'wall', i % size, Math.floor(i / size)));
  assert.ok(extension);
  const x = extension % size,
    z = Math.floor(extension / size);
  const wall = sim.placeBuilding(team, 'wall', x, z, { instant: true, free: true });
  assert.ok(wall);
  assert.equal(sim.pathfinder.isTileWalkable(x, z), false);
}

test('ground and hover units must go around rock, and the player can extend it with a wall', () => {
  const map = generateMap('caldera');
  const [ridge] = newRidges(map);
  const sim = new Simulation(map, { mapId: map.id, enableAI: false });
  assertWallExtension(sim, map, ridge);
});

test('open presets and a formation that cannot fit at every start stay open', () => {
  const map = generateMap('quadrant_megaplex', undefined, { previewOnly: true });
  assert.equal(newRidges(map).length, 0);
  const occupied = new Set<number>();
  const sp = map.spawns[1];
  for (let z = -24; z <= 24; z++) for (let x = -24; x <= 24; x++) occupied.add((sp.tz + z) * map.size + sp.tx + x);
  const before = map.biomes.slice();
  stampSpawnRidges({ ...map, id: 'caldera' }, [], occupied);
  assert.deepEqual(map.biomes, before);
});
