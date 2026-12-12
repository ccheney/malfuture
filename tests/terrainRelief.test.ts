import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { BIOME } from '../src/game/map/constants.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { VERTEX_STRIDE_FLOATS } from '../src/engine/gl.js';
import { bakeBiomeWeights } from '../src/engine/render/terrainPass.js';
import {
  buildTerrainRelief,
  initTerrainRelief,
  drawTerrainRelief,
  releaseTerrainRelief,
} from '../src/engine/render/terrainRelief.js';
import { shoreCorner } from '../src/engine/render/shoreline.js';
import {
  bakeGroundDecalMap,
  createGroundLayersState,
  DECAL_ID,
  buildProceduralDecalAtlas,
} from '../src/engine/render/groundLayers.js';
import type { RenderMapLike, RendererContext } from '../src/engine/render/programsAndBuffers.js';

function field(size: number) {
  return {
    size,
    seed: 49,
    biomes: new Uint8Array(size * size),
    walkGrid: new Uint8Array(size * size).fill(1),
    heights: new Float32Array(size * size),
    cornerHeights: new Float32Array((size + 1) ** 2),
    mapTheme: { naturalSet: 'arid' },
  };
}

test('relief follows blocked cliff centres, leaving ramp centres and the simulation surface alone', () => {
  const m = field(8);
  m.biomes[26] = BIOME.CLIFF;
  m.biomes[27] = BIOME.RAMP;
  m.biomes[28] = BIOME.CLIFF;
  assert.equal(buildTerrainRelief(m), null);
  m.walkGrid[26] = m.walkGrid[28] = 0;
  m.heights[26] = m.heights[28] = 2;
  const before = structuredClone(m);
  const relief = buildTerrainRelief(m);
  assert.ok(relief);
  assert.deepEqual(buildTerrainRelief(m), relief);
  assert.deepEqual(m, before);
  const { vertices, offsets, span } = relief;
  assert.equal(offsets[span * span] * VERTEX_STRIDE_FLOATS, vertices.length);
  assert.ok(vertices.every(Number.isFinite));
  let maxY = 0,
    steepFace = false;
  for (let i = 0; i < vertices.length; i += VERTEX_STRIDE_FLOATS) {
    const x = vertices[i],
      y = vertices[i + 1];
    maxY = Math.max(maxY, y);
    if (Math.abs(vertices[i + 4]) < 0.25 && y > 1) steepFace = true;
    if (y > 0) assert.ok(Math.abs(x - 3.5 * TILE_SIZE) > 0.1, 'the rendered rim leaves the pass open');
  }
  assert.ok(maxY > 3 && steepFace);
});

test('diagonal outcrops stay separate, including across terrain chunks', () => {
  const m = field(33);
  for (const p of [0, 14 + 14 * m.size, 15 + 15 * m.size, 32 + 32 * m.size]) {
    m.biomes[p] = BIOME.CLIFF;
    m.walkGrid[p] = 0;
  }
  const geom = buildTerrainRelief(m)!;
  const step = VERTEX_STRIDE_FLOATS;
  assert.ok(geom.vertices.every(Number.isFinite));
  for (let k = 1; k < geom.offsets.length; k++) assert.ok(geom.offsets[k] >= geom.offsets[k - 1]);
  for (let i = 0; i < geom.vertices.length; i += step * 3) {
    const x0 = geom.vertices[i],
      z0 = geom.vertices[i + 2];
    for (let j = 1; j <= 2; j++) {
      const dx = geom.vertices[i + j * step] - x0,
        dz = geom.vertices[i + j * step + 2] - z0;
      assert.ok(Math.hypot(dx, dz) < TILE_SIZE * 1.16, 'no diagonal bridge between isolated rocks');
    }
  }
});

test('terrain buffer is culled, replaced, and dropped safely on context loss', () => {
  const m = field(64);
  m.biomes[0] = BIOME.CLIFF;
  m.walkGrid[0] = 0;
  let deletes = 0,
    draws = 0;
  const noop = () => {};
  const ctx = {
    gl: {
      createVertexArray: () => ({}),
      createBuffer: () => ({}),
      bindVertexArray: noop,
      bindBuffer: noop,
      bufferData: noop,
      vertexAttribPointer: noop,
      enableVertexAttribArray: noop,
      deleteVertexArray: () => deletes++,
      deleteBuffer: () => deletes++,
      drawArrays: () => draws++,
    },
    _stats: { drawCalls: 0, triangles: 0 },
    _ambientCullBounds: { minX: 80, maxX: 95, minZ: 80, maxZ: 95 },
  } as unknown as RendererContext;
  initTerrainRelief(ctx, m);
  drawTerrainRelief(ctx);
  assert.equal(draws, 0);
  ctx._ambientCullBounds = null;
  drawTerrainRelief(ctx);
  assert.equal(draws, 1);
  assert.ok(ctx._stats.triangles > 0);
  initTerrainRelief(ctx, m);
  assert.equal(deletes, 2);
  releaseTerrainRelief(ctx, false);
  drawTerrainRelief(ctx);
  assert.equal(draws, 1);
  assert.equal(deletes, 2);
});

test('shore bends at projecting and recessed corners and shares a continuous ford depth', () => {
  const m = field(4);
  const sample = () => shoreCorner(m.biomes, 4, 2, 2, 31);
  m.biomes[5] = BIOME.WATER;
  assert.ok(sample().x < 0 && sample().z < 0);
  m.biomes[6] = BIOME.FORD;
  assert.equal(sample().ford, 0.5);
  m.biomes[9] = BIOME.WATER;
  assert.ok(sample().x > 0 && sample().z > 0);
  m.biomes[10] = BIOME.FORD;
  assert.equal(sample().ford, 0.5);
  assert.ok(sample().x === 0 && sample().z === 0);
  for (let p = 0; p < 256; p++) {
    const corner = shoreCorner(m.biomes, 4, 1, 1, p);
    assert.ok(Math.abs(corner.x) < TILE_SIZE * 0.5 && Math.abs(corner.z) < TILE_SIZE * 0.5);
  }
});

test('water and ramp shoulders fade through their neighbors without crossing the neutral ground value', () => {
  const m = field(9);
  m.biomes[37] = BIOME.FORD;
  m.biomes[43] = BIOME.RAMP;
  const pixels = new Uint8Array(9 * 9 * 4);
  bakeBiomeWeights(pixels, m.biomes, 9);
  const at = (i: number) => pixels[i * 4 + 3];
  assert.ok(at(37) > at(38) && at(38) > at(39));
  assert.equal(at(40), 128);
  assert.ok(at(41) > at(42) && at(42) > at(43));
});

test('road decals use six distinct two-ink stencils and at most one advisory across many highways', () => {
  const atlas = buildProceduralDecalAtlas(256),
    patterns = new Set<string>();
  for (let id = 10; id < 16; id++) {
    const mask = [];
    for (let v = 0; v < 64; v++)
      for (let u = 0; u < 64; u++) {
        const offset = 4 * ((64 * (id >> 2) + v) * 256 + 64 * (id & 3) + u);
        mask.push(atlas[offset + 1] + 2 * atlas[offset + 2]);
      }
    assert.ok(mask.includes(255) && mask.includes(510));
    patterns.add(mask.join(','));
  }
  assert.equal(patterns.size, 6);
  const m = field(192);
  m.biomes.fill(BIOME.ASPHALT);
  m.biomes.fill(BIOME.CONCRETE, 0, 192 * 40);
  const links = Array.from({ length: 13 }, (_, i) => ({
    cls: 'highway',
    state: 'intact',
    path: [
      [10, i * 12 + 7],
      [182, i * 12 + 7],
    ],
    crossings: [],
  }));
  const ground = createGroundLayersState();
  bakeGroundDecalMap(ground, { ...m, worldGraph: { links, places: [] } } as unknown as RenderMapLike);
  const words = new Set<number>(),
    marks = new Set<number>();
  for (let i = 0; i < ground.decalPixels.length; i += 4) {
    const r = ground.decalPixels[i],
      id = r & 15;
    if (!id) continue;
    const row = Math.floor(i / 4 / ground.size);
    assert.ok(row >= 80, 'no paint on the concrete apron');
    if (id === DECAL_ID.ROAD_TEXT_SLOW) words.add(Math.round(row + 0.5 - (ground.decalPixels[i + 2] / 255 - 0.5) * 32));
    if (id === DECAL_ID.ROAD_ARROW_STRAIGHT) marks.add((r >> 4) & 7);
  }
  assert.equal(words.size, 1);
  assert.ok(marks.size >= 6);
});

test('each wind-blown blade keeps one fixed root when the ground craters', () => {
  const m = field(16);
  m.biomes.fill(BIOME.MARSH);
  const { vertices } = buildTerrainRelief({ ...m, moisture: new Float32Array(256).fill(1) })!;
  const stride = VERTEX_STRIDE_FLOATS;
  assert.ok(vertices.length);
  for (let i = 0; i < vertices.length; i += stride * 3) {
    for (let j = 0; j < 3; j++) {
      const at = i + j * stride;
      assert.equal(vertices[at + 11], 3);
      assert.equal(vertices[at + 6], vertices[i + 6]);
      assert.equal(vertices[at + 13], vertices[i + 13]);
      assert.equal(vertices[at + 7], j === 2 ? 1 : 0);
    }
  }
});
