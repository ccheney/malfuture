import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Mat4, projectToScreen } from '../src/engine/math.js';
import { MeshBuilder, VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { ICON_STUDIO_FS, ICON_STUDIO_VS, iconBakerMethods, inkDepthBreaks } from '../src/engine/render/iconBaker.js';
import type { ModelPartLike, RendererContext } from '../src/engine/render/programsAndBuffers.js';
import { createProxySignageGl, loadVerifyShaders } from './mapRenderBatchHelpers.js';
import { createProxyCanvas2dCtx } from './uiBatchHelpers.js';

test('the icon studio compiles shared unit finishes without the live lighting block', async () => {
  const { compileShader } = await loadVerifyShaders();
  for (const [name, source, stage] of [
    ['iconStudio.vert', ICON_STUDIO_VS, 'vertex'],
    ['iconStudio.frag', ICON_STUDIO_FS, 'fragment'],
  ]) {
    const result = await compileShader({ name, source, stage });
    assert.ok(result.ok, result.errors.join('\n'));
  }
});

test('unit previews fit the unloaded machine at rest, including nested moving parts', () => {
  const box = new MeshBuilder().addBox(0, 0, 0, 0.5, 0.5, 0.5).build();
  const part = (role: string, pivot: number[], parent?: ModelPartLike): ModelPartLike => ({
    role,
    pivot,
    parent: parent?.role,
    _parentPart: parent,
    vao: {},
    vertices: box.vertices,
    indexCount: box.indices.length,
  });
  const body = part('body', [0.25, 0.5, 0]);
  const scoop = part('scoop', [-0.25, 0, 0.5], body);
  const cutter = { ...part('cutter', [0, -0.25, 0.5]), parent: 'scoop' };
  // Visible cargo or ore at these heights would pull the camera away from the machine.
  const cargo = part('cargo', [0, 3, 0]);
  const ore = part('feedStone', [0, 4, 0]);
  ore.feedPath = [
    [0, 0, 1],
    [0, 0.5, 0.5],
    [0, 0.75, 0],
  ];
  const harvester = { parts: [cutter, body, cargo, scoop, ore] };
  const poses: Float32Array[] = [];
  let viewProj = Mat4.create();
  const gl = createProxySignageGl();
  const uModel = {};
  const uViewProj = {};
  gl.uniformMatrix4fv = (key, _transpose, matrix) => {
    if (key === uModel) poses.push(new Float32Array(matrix));
    if (key === uViewProj) viewProj = new Float32Array(matrix);
  };
  const renderer = {
    ...entityPassMethods,
    gl,
    modelLibrary: { unitsByFaction: { chitin: { harvester } } },
    programs: { iconStudio: { _uniforms: { uModel, uViewProj } } },
    _iconCache: {},
    _normalMat: new Float32Array(9),
    wave2Renderer: { _unitMotion: { get: () => assert.fail('preview read live movement') } },
  } as unknown as RendererContext;
  const previous = globalThis.document;
  try {
    globalThis.document = {
      createElement: () => ({ getContext: createProxyCanvas2dCtx, toDataURL: () => 'preview' }),
    } as unknown as Document;
    const icons = iconBakerMethods.bakeFactionIcons.call(renderer, 'chitin');
    assert.deepEqual(icons, { harvester: 'preview' });
  } finally {
    globalThis.document = previous;
  }

  assert.deepEqual(
    poses.map((m) => Array.from(m.slice(12, 15))),
    [
      [0, 0.25, 1],
      [0.25, 0.5, 0],
      [0, 0.5, 0.5],
    ]
  );
  const xs: number[] = [],
    ys: number[] = [];
  for (const pose of poses) {
    const clip = Mat4.multiply(Mat4.create(), viewProj, pose);
    const v = box.vertices;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
      const point = projectToScreen(v[i], v[i + 1], v[i + 2], clip, 96, 96)!;
      xs.push(point.x);
      ys.push(point.y);
    }
  }
  for (const axis of [xs, ys]) assert.ok(Math.abs(Math.max(...axis) + Math.min(...axis) - 96) < 0.001);
  const margin = Math.min(...xs, ...ys);
  assert.ok(margin > 3 && margin < 5);
});

test('icon ink falls behind the nearer part and leaves the background clear', () => {
  const size = 8;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(200);
  const at = (x: number, y: number) => (y * size + x) * 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Empty column, a near part, then a far part.
      pixels[at(x, y) + 3] = x === 0 ? 0 : x < 4 ? 80 : 160;
    }
  }
  inkDepthBreaks(pixels, size);
  const row = Array.from({ length: size }, (_, x) => [pixels[at(x, 4)], pixels[at(x, 4) + 3]]);
  assert.deepEqual(row, [
    [200, 0],
    [200, 255],
    [200, 255],
    [200, 255],
    [7, 255],
    [7, 255],
    [200, 255],
    [200, 255],
  ]);
});
