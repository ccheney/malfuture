import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { FX_QUAD_FLOATS } from '../src/engine/render/fxInstances.js';
import { emitTireTracks } from '../src/engine/render/tireTracks.js';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';

const bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };

test('stationary tracks keep their exact rows until the shroud, material or opacity changes', () => {
  let revealed = true;
  const wave = new Wave2Renderer(null, { isExplored: (_sim, x) => revealed || x >= 3 });
  const buf = wave._fxBuf;
  const colour = [0.75, 0.5, 0.25];
  wave._stampTrack(0, 0, 0, 1, 0, 0, 0.2, 0.1, colour);
  wave._stampTrack(3, 0, 0, 4, 0, 0, 0.2, 0.1, [0.5, 0.25, 0]);
  const draw = () => {
    buf.begin();
    emitTireTracks(wave, {}, bounds);
    return buf.retained;
  };
  assert.equal(draw(), 0);
  const rows = buf.data.slice(0, 4 * FX_QUAD_FLOATS);
  assert.equal(draw(), 4);
  assert.deepEqual(buf.data.slice(0, rows.length), rows);
  colour[2] = 0.625;
  assert.equal(draw(), 0);
  assert.equal(buf.data[14], 0.625);
  assert.equal(draw(), 4);
  wave._tracks[1].life = 2;
  assert.equal(draw(), 1);
  assert.equal(buf.data[FX_QUAD_FLOATS + 16], Math.fround(0.28));
  wave._tracks[1].life = 1;
  assert.equal(draw(), 1);
  assert.equal(buf.data[FX_QUAD_FLOATS + 16], Math.fround(0.14));
  revealed = false;
  assert.equal(draw(), 0);
  assert.equal(buf.count, 2);
  assert.deepEqual(buf.data.slice(0, 2 * FX_QUAD_FLOATS), rows.slice(2 * FX_QUAD_FLOATS));
  assert.equal(draw(), 2);
  revealed = true;
  assert.equal(draw(), 0);
  assert.equal(buf.count, 4);
  assert.equal(buf.data[14], 0.625);
});

test('a cached rejection still consumes its budget and expires on camera changes and slot recycling', () => {
  const wave = new Wave2Renderer(null, { isExplored: () => true });
  const buf = wave._fxBuf;
  const matrix = new Float32Array(16);
  matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1;
  const draw = (vp: Float32Array | null) => {
    buf.begin(vp);
    emitTireTracks(wave, {}, bounds);
    assert.equal(buf.vertCount, 900 * 4);
    return buf.count;
  };
  for (let i = 0; i < 450; i++) wave._stampTrack(4, 0, 0, 5, 0, 0, 0.2, 0.1, [1, 0, 0]);
  assert.equal(draw(matrix), 0);
  assert.equal(draw(matrix), 0);
  assert.equal(draw(matrix.slice()), 0);
  wave._stampTrack(0, 0, 0, 1, 0, 0, 0.2, 0.1, [0, 1, 0]);
  assert.equal(draw(matrix), 2);
  assert.equal(draw(matrix.slice()), 2);
  assert.equal(buf.retained, 2);
  matrix[12] = -4;
  assert.equal(draw(matrix), 898);
  assert.equal(buf.retained, 0);
  assert.equal(draw(null), 900);
  assert.equal(draw(matrix), 898);
  assert.equal(buf.data[12], 1);
});
