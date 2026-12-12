import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { BIOME, generateMap, getSpawnZoneBounds } from '../src/game/mapGen.js';
import { applyTerrainElevation } from '../src/game/map/elevation.js';
import { createFaultSampler } from '../src/game/map/fault.js';
import { buildTerrainStepMask } from '../src/game/map/fields.js';
import { buildCornerHeights } from '../src/game/map/terrainMesh.js';

test('faults produce broad walkable uplands and the same terrain in previews and matches', () => {
  for (const id of ['rustbasin', 'helios_commons', 'procedural']) {
    const config = id === 'procedural' ? { seed: 4242, players: 4, theme: 'wasteland' } : {};
    const map = generateMap(id, config);
    const preview = generateMap(id, { ...config, previewOnly: true });
    assert.deepEqual(preview.heights, map.heights);
    assert.deepEqual(map.cornerHeights, buildCornerHeights(map.heights));
    assert.deepEqual(map.baseCornerHeights, map.cornerHeights);
    const walkable = map.heights.filter((_, i) => map.walkGrid[i] === 1).sort();
    assert.ok(walkable[Math.floor(walkable.length * 0.9)] - walkable[Math.floor(walkable.length * 0.1)] > 2, id);

    const fault = createFaultSampler(map);
    let low = 0,
      high = 0,
      lowCount = 0,
      highCount = 0;
    for (let i = 0; i < map.heights.length; i++) {
      if (!map.walkGrid[i] || map.biomes[i] !== BIOME.DIRT) continue;
      const distance = fault((i % map.size) + 0.5, Math.floor(i / map.size) + 0.5);
      if (distance > 3 && distance < 8) {
        high += map.heights[i];
        highCount++;
      } else if (distance < -3 && distance > -8) {
        low += map.heights[i];
        lowCount++;
      }
    }
    assert.ok(highCount > 500 && lowCount > 500, id);
    assert.ok(high / highCount > low / lowCount + 0.8, `${id} signed fault follows the scarp`);
    for (const point of [...map.props, ...(map.scrapFields ?? []), ...(map.trackMarkers ?? [])]) {
      assert.equal(point.y, map.getHeightAtWorld(point.x, point.z), `${id} anchored at ${point.x},${point.z}`);
    }
  }
});

test('grading preserves every pathing step, spawn, water level, ramp and crossing deck', () => {
  // Start from a flat copy of a real planning layout with both sides of the 1.45 step threshold.
  const map = generateMap('sunken_harbor', { previewOnly: true });
  const { size, biomes, walkGrid, heights } = map;
  heights.fill(0);
  for (let z = 0; z < size; z++) {
    heights[z * size + 52] = 1.449999;
    heights[z * size + 88] = 1.450001;
    heights[z * size + 132] = 1.38;
    heights[z * size + 148] = 1.54;
  }
  const original = heights.slice();
  const oldCorners = buildCornerHeights(original);
  const before = buildTerrainStepMask(size, biomes, heights, walkGrid);
  const walk = walkGrid.slice();
  const build = map.buildGrid.slice();
  const graph = structuredClone(map.worldGraph);
  applyTerrainElevation(map);
  assert.deepEqual(map.walkGrid, walk);
  assert.deepEqual(map.buildGrid, build);
  assert.deepEqual(map.worldGraph, graph);
  assert.deepEqual(buildTerrainStepMask(size, biomes, heights, walkGrid), before);
  assert.ok(heights.some((h) => h > 3));
  const pinned = (x: number, z: number): void => {
    const i = z * size + x;
    assert.equal(heights[i], original[i]);
    const c = z * (size + 1) + x;
    for (const corner of [c, c + 1, c + size + 1, c + size + 2]) {
      assert.equal(map.cornerHeights[corner], oldCorners[corner]);
    }
  };
  for (const spawn of map.spawns) {
    const { minX, minZ, maxX, maxZ } = getSpawnZoneBounds(spawn);
    for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) pinned(x, z);
  }
  for (let i = 0; i < heights.length; i++) {
    const b = biomes[i];
    if ([BIOME.WATER, BIOME.SEEP, BIOME.FORD, BIOME.RAMP].includes(b)) pinned(i % size, Math.floor(i / size));
    if (b !== BIOME.ASPHALT || i % size === 0 || biomes[i - 1] !== b) continue;
    const rise = heights[i] - original[i];
    const previous = heights[i - 1] - original[i - 1];
    assert.ok(Math.abs(rise - previous) <= 0.14001);
  }
  for (const bridge of map.bridges ?? []) for (const tile of bridge.tiles) pinned(tile.tx, tile.tz);
});
