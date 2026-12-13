import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { emitCatenaries } from '../src/engine/render/catenaries.js';
import { FX_QUAD_FLOATS } from '../src/engine/render/fxInstances.js';
import { Wave2Renderer, type Wave2Catenary } from '../src/engine/wave2Renderer.js';

const cable: Wave2Catenary = {
  ax: -3,
  ay: 2,
  az: 0,
  bx: 3,
  by: 2,
  bz: 0,
  sag: 2,
  color: [0.5, 1, 0.25],
  seed: 0,
};
const bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };

test('cable lights follow the moving low points in draw order and stay behind unexplored fog', () => {
  let explored = false;
  const wave = new Wave2Renderer(null, { isExplored: () => explored });
  wave._catenaries = [cable];
  const buf = wave._fxBuf;
  const draw = (time: number) => {
    buf.begin();
    emitCatenaries(wave, {}, null, bounds, time, 1);
  };
  draw(0);
  assert.equal(buf.vertCount, 0);
  explored = true;
  draw(0);
  const field = (row: number, i: number) => buf.data[row * FX_QUAD_FLOATS + i];
  assert.equal(buf.count, 8);
  assert.deepEqual(
    Array.from({ length: 8 }, (_, i) => field(i, 17)),
    [0, 0, 1, 0, 0, 1, 0, 0]
  );
  assert.equal(field(2, 0), Math.fround(-1 - 0.16));
  assert.equal(field(2, 1), Math.fround(2 - 16 / 9 - 0.08 - 0.16));
  assert.equal(field(5, 0), Math.fround(1 - 0.16));
  draw(Math.PI / 3.6);
  assert.equal(field(2, 0), Math.fround(-1 + 0.08 * Math.sin(Math.PI / 3) - 0.16));
  explored = false;
  draw(1);
  assert.equal(buf.count, 0);
});

test('span rejection skips work only if the sag, sway and both lights miss the view', () => {
  const wave = new Wave2Renderer(null);
  const buf = wave._fxBuf;
  const clip = new Float32Array(16);
  clip[0] = clip[5] = clip[10] = clip[15] = 1;
  const view = clip.slice();
  let segments = 0;
  const ribbon = wave._pushBeamRibbon.bind(wave);
  wave._pushBeamRibbon = (...args) => {
    segments++;
    ribbon(...args);
  };
  const draw = (span: Wave2Catenary, time = 0) => {
    wave._catenaries = [span];
    segments = 0;
    buf.begin(clip);
    emitCatenaries(wave, {}, { view }, bounds, time, 1);
    assert.equal(buf.vertCount, 32);
    return Array.from({ length: buf.count }, (_, i) => buf.data[i * FX_QUAD_FLOATS + 17]);
  };
  assert.deepEqual(draw({ ...cable, az: -4, bz: -4 }), []);
  assert.equal(segments, 0);
  assert.deepEqual(draw(cable), [0, 1, 0, 0, 1, 0]);
  assert.equal(segments, 6);
  const edge = { ...cable, ax: 1.24, bx: 1.24, ay: 0, by: 0, az: -0.5, bz: 0.5, sag: 0 };
  assert.deepEqual(draw(edge), []);
  assert.deepEqual(draw(edge, -Math.PI / 3.6), [1, 1]);
  view[0] = 9;
  assert.deepEqual(draw({ ...edge, ax: 2.3, bx: 2.3 }), [1, 1]);
});
