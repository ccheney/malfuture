import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { BIOME } from '../src/game/map/constants.js';
import { landAround, shoreCorner, waterWind } from '../src/engine/render/shoreline.js';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';

test('the prevailing wind follows the map seed and a narrow channel knows both of its banks', () => {
  const wind = waterWind(1337);
  assert.deepEqual(wind, waterWind(1337));
  assert.notDeepEqual(wind, waterWind(1338));
  assert.ok(Math.abs(Math.hypot(wind.x, wind.z) - 1) < 1e-10);
  const tiles = new Uint8Array(16);
  for (let i = 1; i < 16; i += 4) tiles[i] = BIOME.WATER;
  tiles[9] = BIOME.FORD;
  const left = shoreCorner(tiles, 4, 1, 2);
  const right = shoreCorner(tiles, 4, 2, 2);
  const west = 0b001001001;
  assert.equal(landAround(tiles, 4, 1, 1), west | (west << 2));
  assert.equal(landAround(tiles, 4, 1, 0), 0b101101000, 'the sea runs on past the edge of the map');
  assert.equal(left.ford, 0.5);
  assert.equal(right.ford, 0.5);
});

test('wakes follow visible motion across ticks and discard any course through fog or concealment', () => {
  const renderer = new Wave2Renderer(null);
  const map = { size: 16, biomes: new Uint8Array(256).fill(BIOME.WATER) };
  const fog = { isWorldVisible: (x: number) => x < 20 };
  const frame = (tick: number, x: number, z: number, stealthed = false) => {
    const unit = Object.freeze({ id: 7, team: 1, type: 'skimmer', yaw: 0, x, z, stealthed });
    renderer.update({ localTeam: 0, tick, map, fog, units: [unit] }, tick * 0.05, 0.016);
  };
  frame(1, 21, 8);
  assert.equal(renderer._wakeCount, 0);
  frame(2, 19, 8);
  assert.equal(renderer._wakeCount, 1);
  assert.equal(renderer._wakePoints[3], 0, 'the first sighting gives no bearing');
  frame(3, 18.85, 8.2);
  frame(3, 18.85, 8.2);
  assert.ok(renderer._wakePoints[3] > 0);
  assert.ok(Math.abs(renderer._wakeDirections[0] + 0.6) < 1e-5);
  assert.ok(Math.abs(renderer._wakeDirections[1] - 0.8) < 1e-5);
  frame(4, 18.7, 8.4, true);
  assert.equal(renderer._wakeCount, 0);
  frame(5, 18.3, 8.6);
  assert.equal(renderer._wakePoints[3], 0);
  frame(6, 18, 8.6);
  assert.equal(renderer._wakeDirections[0], -1);
  frame(1, 14, 8);
  assert.equal(renderer._wakePoints[3], 0, 'a replay seek resets the wake');
});

test('offscreen units cannot exhaust the wake budget before an on-screen ford crossing', () => {
  const bounds = { minX: 8, maxX: 20, minZ: 8, maxZ: 20 };
  const renderer = new Wave2Renderer(null, { renderer: { _ambientCullBounds: bounds } });
  const map = { size: 32, biomes: new Uint8Array(1024).fill(BIOME.FORD) };
  const units = Array.from({ length: 25 }, (_, id) => ({ id, team: 0, type: 'tank', x: id === 24 ? 14 : 50, z: 12 }));
  renderer.update({ tick: 1, map, units }, 0.05, 0.05);
  assert.equal(renderer._wakeCount, 1);
  assert.equal(renderer._wakePoints[0], 14);
});
