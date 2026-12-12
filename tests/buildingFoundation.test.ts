import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Mat4 } from '../src/engine/math.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { placementOverlayMethods } from '../src/engine/render/placementOverlay.js';
import type { RendererContext, RenderableItem } from '../src/engine/render/programsAndBuffers.js';

test('a sloping building site gets a buried footing under the same construction and shadow item', () => {
  const corners = new Float32Array(9 * 9).fill(3);
  const footing = { vao: {}, indexCount: 36 };
  const ctx = {
    map: { size: 8, cornerHeights: corners },
    modelLibrary: { features: { foundation: { parts: [footing] } } },
    _modelMat: Mat4.create(),
    _shouldSkipPart: () => false,
    _computePartMatrix: (out: Float32Array, parent: Float32Array) => out.set(parent),
  } as unknown as RendererContext;
  const model = { parts: [{ vao: {}, indexCount: 24 }] };
  const entity = Object.freeze({ type: 'factory', w: 5, h: 3, tx: 2, tz: 1, team: 0 });
  function prepare(visible: boolean, scaleY: number) {
    const item = {
      entity,
      model,
      isBuilding: true,
      liveTelemetryAllowed: visible,
      wx: 9,
      wy: 3,
      wz: 5,
      yaw: 0,
      sx: 1,
      sy: scaleY,
      sz: 1,
    } as RenderableItem;
    entityPassMethods._ensurePartMats.call(ctx, item, 0, null);
    return item;
  }
  assert.equal(prepare(true, 1).model, model);
  corners[2 * 9 + 7] = 1.75;
  assert.equal(prepare(false, 1).model, model);
  const starting = prepare(true, 0.14),
    finished = prepare(true, 1);
  assert.equal(starting.model.parts[1], footing);
  assert.equal(finished.model, starting.model);
  assert.equal(model.parts.length, 1);
  const matrix = starting._partMats![1]!;
  assert.ok(matrix[13] - matrix[5] < 1.75);
  assert.deepEqual(matrix, finished._partMats![1]);
  assert.ok(starting._partMats![0]![5] < finished._partMats![0]![5]);
});

test('placement quads follow all four terrain corners on a slope', () => {
  const sampleTerrainHeight = (x: number, z: number) => x * 0.12 + z * 0.04;
  const quads: number[][] = [];
  const ctx = {
    sampleTerrainHeight,
    _pushGroundLine: () => {},
    _pushFxQuadRaw: (...q: number[]) => quads.push(q),
  } as unknown as RendererContext;
  placementOverlayMethods._pushPlacementOverlay.call(
    ctx,
    null,
    { placement: { type: 'wall', tx: 5, tz: 4, valid: true, lineTiles: [{ tx: 5, tz: 4, valid: true }] } },
    0
  );
  assert.equal(quads.length, 1);
  for (let i = 0; i < 12; i += 3)
    assert.equal(quads[0][i + 1], sampleTerrainHeight(quads[0][i], quads[0][i + 2]) + 0.14);
});
