import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { emitCatenaries } from '../src/engine/render/catenaries.js';
import { FX_QUAD_FLOATS, FxQuads } from '../src/engine/render/fxInstances.js';
import { ExpansionRenderer } from '../src/engine/expansionRenderer.js';
import { CATENARY_LINK_CAP } from '../src/game/map/propPlacement.js';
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

const identity = () => {
  const matrix = new Float32Array(16);
  matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1;
  return matrix;
};
const pipe = { x0: -0.4, y0: 1.13, z0: 0, x1: 0.4, y1: 1.13, z1: 0, sag: 0, kind: 'pipe' };
const post = { x: 0, y: 0, z: 0 };
const camera = { targetX: 0, targetZ: 0, viewProj: identity(), view: identity() };

test('power spans and posts use their destination view and respect custom draw callbacks and fog', () => {
  const buf = new FxQuads();
  const host = { _fxBuf: buf, _pushFxQuadRaw: buf.emit };
  const er = new ExpansionRenderer(null as unknown as WebGL2RenderingContext, host);
  er.initialized = true;
  let visible = false;
  const sim = {
    map: { size: 192, catenaryLinks: [pipe], trackMarkers: [post] },
    fog: { isExplored: () => visible },
  };
  const away = identity();
  away[12] = 9;
  er._fxBuf.begin(away);
  buf.begin(camera.viewProj);
  const draw = () => er.renderFx(sim, { camera, time: 0, useRendererFx: true });
  draw();
  assert.equal(buf.vertCount, 0);
  visible = true;
  draw();
  assert.equal(buf.count, 8, 'the outer edge of the pipe intersects the padded clip plane');
  assert.equal(er._fxBuf.vertCount, 0);
  buf.begin(away);
  draw();
  assert.equal(buf.count, 0);
  assert.equal(buf.vertCount, 32);
  const custom = new FxQuads();
  host._pushFxQuadRaw = custom.emit;
  draw();
  assert.equal(custom.count, 8);
  assert.equal(buf.vertCount, 32);
});

test('offscreen groups consume the standalone cable and marker budgets before later visible spans', () => {
  const er = new ExpansionRenderer(null as unknown as WebGL2RenderingContext);
  er.initialized = true;
  const catenaryLinks = Array.from({ length: CATENARY_LINK_CAP }, () => ({ ...pipe, z0: 5, z1: 5 }));
  const trackMarkers = Array.from({ length: 256 }, () => ({ ...post, z: 5 }));
  catenaryLinks.push(pipe);
  trackMarkers.push(post);
  er.renderFx({ map: { catenaryLinks, trackMarkers } }, { camera, time: 0 });
  assert.equal(er._fxBuf.count, 0);
  assert.equal(er._fxBuf.vertCount, CATENARY_LINK_CAP * 16 + 256 * 8);
});
