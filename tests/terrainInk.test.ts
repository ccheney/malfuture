import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vite-plus/test';
import {
  INK_REACH,
  REGION_REACH,
  TERRAIN_INK_LAYERS,
  TERRAIN_INK_SIZE as SIZE,
  TERRAIN_INK_SPAN,
  terrainInkPixels,
} from '../src/engine/render/terrainInk.js';

const glsl = readFileSync(new URL('../src/engine/shaders/terrainMaterial.glsl', import.meta.url), 'utf8');
const pixels = terrainInkPixels();
const layerBytes = SIZE * SIZE * 4;

function constant(name: string) {
  const match = glsl.match(new RegExp(`const float ${name} = ([\\d.]+);`));
  assert.ok(match, `${name} is missing from terrainMaterial.glsl`);
  return Number(match[1]);
}

test('the ground shader reads the ink plates at the scale they were drawn for', () => {
  assert.equal(pixels.length, layerBytes * TERRAIN_INK_LAYERS);
  const order = ['GRAIN', 'REGIONS', 'SOIL', 'TURF', 'PAVEMENT', 'ROCK'];
  assert.equal(order.length, TERRAIN_INK_LAYERS);
  order.forEach((name, layer) => assert.equal(constant(`INK_${name}`), layer));
  assert.equal(constant('REGION_SPAN'), TERRAIN_INK_SPAN.regions);
  assert.equal(constant('SOIL_SPAN'), TERRAIN_INK_SPAN.soil);
  assert.equal(constant('TURF_SPAN'), TERRAIN_INK_SPAN.turf);
  assert.equal(constant('PAVEMENT_SPAN'), TERRAIN_INK_SPAN.pavement);
  assert.equal(constant('ROCK_SPAN'), TERRAIN_INK_SPAN.rock);
  // Region distances run REGION_REACH texels either way, and strokes run INK_REACH texels either way.
  assert.equal(constant('REGION_REACH'), (2 * REGION_REACH * TERRAIN_INK_SPAN.regions) / SIZE);
  assert.ok(Math.abs(constant('STROKE_SLOPE') - SIZE / (2 * INK_REACH)) < 0.5);
});

test('flat paint averages out to neutral, so the ground keeps its colour when zoomed out', () => {
  for (let layer = 2; layer < TERRAIN_INK_LAYERS; layer++)
    for (const channel of [2, 3]) {
      let sum = 0;
      for (let i = layer * layerBytes + channel; i < (layer + 1) * layerBytes; i += 4) sum += pixels[i];
      const mean = sum / (SIZE * SIZE);
      assert.ok(Math.abs(mean - 128) < 8, `layer ${layer} channel ${channel} averages ${mean.toFixed(1)}`);
    }
});

test('every ink plate tiles without a seam', () => {
  // Mean step between two neighbouring columns (or rows) of texels in one layer.
  const step = (layer: number, a: number, b: number, rows: boolean) => {
    let sum = 0;
    for (let i = 0; i < SIZE; i++)
      for (let c = 0; c < 4; c++) {
        const p = (rows ? a * SIZE + i : i * SIZE + a) * 4 + c;
        const q = (rows ? b * SIZE + i : i * SIZE + b) * 4 + c;
        sum += Math.abs(pixels[layer * layerBytes + p] - pixels[layer * layerBytes + q]);
      }
    return sum / (SIZE * 4);
  };
  for (let layer = 0; layer < TERRAIN_INK_LAYERS; layer++)
    for (const rows of [false, true]) {
      let widest = 0;
      for (let k = 1; k < SIZE; k += 7) widest = Math.max(widest, step(layer, k - 1, k, rows));
      const seam = step(layer, SIZE - 1, 0, rows);
      assert.ok(
        seam <= widest * 1.25,
        `layer ${layer} jumps ${seam.toFixed(2)} at its edge, ${widest.toFixed(2)} inside`
      );
    }
});
