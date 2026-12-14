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
    assert.equal(map.fields?.lanes[i], 0);
    assert.equal(map.fields?.anchorLanes?.[i], 0);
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
  'rustbasin',
  'vitrix_basin',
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
        const dx = (group[0] % size) - sp.tx,
          dz = Math.floor(group[0] / size) - sp.tz;
        if (Math.hypot(dx, dz) > 26) continue;
        flanks.add(Math.sign(dx * (size / 2 - sp.tz) - dz * (size / 2 - sp.tx)));
        assert.ok(group.length >= 9);
        if (id === 'rustbasin' || id === 'vitrix_basin') {
          assert.equal(group.length, 9);
          assert.ok(Math.min(Math.abs(dx), Math.abs(dz)) >= 8, 'rock stays near a corner');
        }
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

for (const id of ['rustbasin', 'vitrix_basin']) {
  test(`${id} leaves all four plateau sides open and a straight haul to each starter pile`, () => {
    const map = generateMap(id, 1337);
    const sim = new Simulation(map, { mapId: id, enableAI: false });
    const piles = sim.scrapFields.filter((f) => f.isStarter);
    assert.equal(piles.length, map.spawns.length);

    // Check the finished terrain and scenery without the yard occupying the origin.
    const ground = new Pathfinder(map);
    ground.propGrid.set(sim.pathfinder.propGrid);
    for (const [team, sp] of map.spawns.entries()) {
      const pile = piles[team];
      assert.equal(pile.amount, STARTER_SCRAP_ALLOY);
      assert.equal(ground.findPath(sp.tx, sp.tz, pile.tx, pile.tz).length, 2);
      const run = Math.max(Math.abs(pile.tx - sp.tx), Math.abs(pile.tz - sp.tz));
      const x = sp.tx + Math.round(((pile.tx - sp.tx) * 9) / run);
      const z = sp.tz + Math.round(((pile.tz - sp.tz) * 9) / run);
      assert.ok(sim.pathfinder.hasLineOfSight(x, z, pile.tx, pile.tz, { teamId: team }));

      // The old rock ring left only a pair of narrow highway exits. Count
      // uninterrupted lanes over the grade, including actual prop obstacles.
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        let open = 0;
        for (let offset = -9; offset <= 9; offset++) {
          const tx = sp.tx + dz * offset;
          const tz = sp.tz + dx * offset;
          if (ground.hasLineOfSight(tx, tz, tx + dx * 14, tz + dz * 14)) open++;
        }
        assert.ok(open >= 10, `base ${team} has only ${open} open lanes toward (${dx},${dz})`);
      }
    }
    for (const ridge of newRidges(map)) assertWallExtension(sim, map, ridge);
  });
}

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
