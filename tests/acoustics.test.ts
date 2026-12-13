import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { AcousticField, type AcousticView } from '../src/engine/acoustics/field.js';
import { propagation, doppler } from '../src/engine/acoustics/propagation.js';
import { BIOME } from '../src/game/map/constants.js';

const ear = { x: 5, z: 5, height: 22, yaw: 0 };
const air = { transmission: 1, cutoff: 18000, hardness: 0.25, detour: 0 };
const source = { x: 30, z: 5, heavy: true, range: 190 };

test('distance shifts energy toward reflections before the impact fades out of range', () => {
  const [near, mid, far] = [4, 42, 115].map((x) => propagation(ear, { ...source, x: ear.x + x }, air));
  assert.ok(near.direct > mid.direct && mid.direct > far.direct);
  assert.ok(near.direct > near.wet * 5 && far.direct < far.wet);
  assert.ok(far.gain > near.gain * 0.2);
  assert.ok(near.delay === 0 && mid.delay > 0.12 && far.delay > 0.4);
  assert.ok(near.cutoff > 12000 && far.cutoff < 2200);
  const edge = propagation(ear, { ...source, x: ear.x + source.range }, air);
  assert.equal(edge.audible, false);
  const global = propagation(ear, { ...source, x: 400, floor: 1 }, air);
  assert.ok(global.audible && global.delay <= 0.48);
});

test('camera yaw, height and source height place sounds relative to the view', () => {
  const ground = propagation(ear, source, air);
  const rotated = (yaw: number) => propagation({ ...ear, yaw }, source, air);
  assert.ok(ground.pan > 0 && rotated(Math.PI).pan < 0);
  assert.ok(rotated(Math.PI / 2).back < 0 && rotated(-Math.PI / 2).back > 0);
  const high = propagation({ ...ear, height: 95 }, source, air);
  assert.ok(high.pan < ground.pan && high.gain < ground.gain && high.cutoff < ground.cutoff);
  assert.ok(ground.y < 0 && propagation(ear, { ...source, elevation: 7 }, air).y > 0);
  assert.ok(doppler(-14) > 1 && doppler(14) < 1 && doppler(0) === 1);
  assert.ok(doppler(-10000) < 1.1 && doppler(10000) > 0.9);
});

test('visible ridges, structures and props have distinct losses, edges and probe budgets', () => {
  const field = new AcousticField();
  const size = 40;
  const heights = new Float32Array(size * size);
  const biomes = new Uint8Array(size * size);
  const buildingGrid = new Uint8Array(size * size);
  const propGrid = new Uint8Array(size * size);
  let hidden = false;
  const view = {
    map: { size, heights, biomes },
    localTeam: 0,
    pathfinder: { buildingGrid, propGrid },
    fog: { isWorldVisible: (x: number) => !hidden || x < 12 || x > 18 },
  } as unknown as AcousticView;
  let time = 0;
  function probe() {
    field.begin(view, false, ear, ++time, 0);
    return field.trace(ear, source.x, source.z, 0);
  }
  const clear = probe();
  const i = 2 * size + 7;
  propGrid[i] = 1;
  const prop = probe();
  buildingGrid[i] = 1;
  const edge = probe();
  buildingGrid[i - size] = buildingGrid[i + 2 * size] = 1;
  const wall = probe();
  heights[i] = 6;
  biomes[i] = BIOME.CLIFF;
  const ridge = probe();
  assert.ok(clear.transmission > prop.transmission && prop.transmission > edge.transmission);
  assert.ok(edge.transmission > wall.transmission && wall.transmission > ridge.transmission);
  assert.ok(edge.cutoff > wall.cutoff && ridge.cutoff < wall.cutoff);
  assert.ok(wall.detour > edge.detour && edge.detour > 0);
  hidden = true;
  assert.deepEqual(probe(), clear, 'a hidden change cannot color a visible source');
  field.begin(view, true, ear, time, 0);
  assert.deepEqual(field.trace(ear, source.x, source.z, 0), ridge);
  for (let n = 0; n < 100; n++) field.trace(ear, source.x, source.z, 0);
  assert.equal(field.queries, 1);
  for (const [shed, limit] of [
    [0, 8],
    [1, 3],
    [2, 0],
  ]) {
    field.begin(view, true, ear, ++time, shed);
    for (let n = 0; n < 500; n++) field.trace(ear, 20 + (n % 50), 5 + (n % 70), 0);
    assert.equal(field.queries, limit);
  }
});
