import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { CasterView, ClipPlanes, frameViews } from '../src/engine/render/propCulling.js';
import { visiblePartPasses, OUTLINE, SHADOW, SURFACE } from '../src/engine/render/entityInstances.js';
import { packPartPositions } from '../src/engine/render/positionMesh.js';
import type {
  CameraLike,
  ModelPartLike,
  RenderableItem,
  RendererContext,
} from '../src/engine/render/programsAndBuffers.js';

const colors = { primary: [0.25, 0.5, 0], secondary: [1, 0.75, 0], accent: [0, 0.25, 1] };
const camera: CameraLike = {
  height: 76,
  viewProj: new Float32Array(16),
  view: new Float32Array(16),
  eye: new Float32Array(3),
};
function mesh(indexCount = 6): ModelPartLike {
  return { vao: {}, vbo: {}, ebo: {}, indexCount, indexType: 5123 };
}

function item(id: number, part: ModelPartLike, inCamera = true, inShadow = true): RenderableItem {
  return {
    entity: { id, team: 0, type: 'tank' },
    model: { parts: [part] },
    isBuilding: false,
    inCamera,
    inShadow,
    wx: id,
    wy: 2,
    wz: 3,
    yaw: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    objectId: id / 256,
    factionColors: colors,
    hitFlash: 0.25,
    emissiveBoost: 1.5,
    buildProgress: 0.75,
  };
}

interface InstanceBuffer {
  data: Float32Array;
  used: number;
}

interface Attribute {
  buffer: InstanceBuffer;
  stride: number;
  offset: number;
  divisor: number;
}
interface Draw {
  pass: string;
  indices: number;
  count: number;
  positions: number[];
  ids: number[];
}

// Read back the values the shader would fetch from the bound VAO. Uploads
// alone cannot detect reusing a buffer with a stale divisor or wrong offset.
function renderer(sourceIndexType = 5123) {
  const uploads: Float32Array[] = [];
  const allocations: number[] = [];
  const geometryUploads: Array<Float32Array | Uint16Array> = [];
  const deleted = new Set<object>();
  const draws: Draw[] = [];
  const ensured: number[] = [];
  let lost = false;
  let program = '';
  let vao: { attributes?: Attribute[] };
  let buffer: InstanceBuffer;
  let modelX = 0;
  let objectId = 0;

  function record(indices: number, count: number, type: number) {
    const attrs = vao.attributes;
    if (!attrs) {
      draws.push({ pass: program, indices, count, positions: [modelX], ids: [objectId] });
      return;
    }
    const packed = program === 'outline' && geometryUploads.length > 0;
    assert.equal(type, packed ? 5123 : sourceIndexType);
    assert.equal(attrs[0].stride, packed ? 3 : 14);
    const divisor = program === 'outline' ? 8 : 1;
    const positions: number[] = [];
    const ids: number[] = [];
    const slots = program === 'shadow' ? 3 : program === 'outline' ? 4 : 8;
    for (let i = 0; i < slots; i++) {
      const a: Attribute = attrs[5 + i];
      assert.equal(a.divisor, divisor);
      assert.equal(a.buffer, attrs[5].buffer);
      if (program === 'shadow') assert.ok(a.stride === 12 || a.stride === 36);
      else assert.equal(a.stride, 36);
      assert.equal(a.offset, program === 'outline' && i === 3 ? 32 : 4 * i);
    }
    for (let i = 0; i < count; i += divisor) {
      const read = (slot: number, component: number) => {
        const a: Attribute = attrs[slot];
        const at = (i / a.divisor) * a.stride + a.offset + component;
        assert.ok(at < a.buffer.used);
        return a.buffer.data[at];
      };
      positions.push(read(5, 3));
      if (program !== 'shadow') ids.push(read(8, 3));
    }
    draws.push({ pass: program, indices, count, positions, ids });
  }

  const gl = {
    ARRAY_BUFFER: 34962,
    ELEMENT_ARRAY_BUFFER: 34963,
    UNSIGNED_SHORT: 5123,
    createBuffer: () => ({ used: 0 }),
    createVertexArray: () => ({ attributes: [] }),
    bindVertexArray(v: typeof vao) {
      vao = v;
    },
    bindBuffer(target: number, b: InstanceBuffer) {
      if (target === gl.ARRAY_BUFFER) buffer = b;
    },
    bufferData(_target: number, size: number | Float32Array | Uint16Array) {
      if (typeof size !== 'number') {
        geometryUploads.push(size);
        return;
      }
      allocations.push(size);
      buffer.data = new Float32Array(size / 4);
      buffer.used = 0;
    },
    bufferSubData(_target: number, offset: number, data: Float32Array, from: number, length: number) {
      const slice = data.slice(from, from + length);
      assert.equal(offset, from * 4);
      buffer.data.set(slice, offset / 4);
      buffer.used = Math.max(buffer.used, from + length);
      uploads.push(slice);
    },
    enableVertexAttribArray() {},
    vertexAttribPointer(slot: number, _n: number, _type: number, _norm: boolean, stride: number, offset: number) {
      vao.attributes![slot] = { buffer, stride: stride / 4, offset: offset / 4, divisor: 0 };
    },
    vertexAttribDivisor(slot: number, divisor: number) {
      vao.attributes![slot].divisor = divisor;
    },
    useProgram(p: { name: string }) {
      program = p.name;
    },
    drawElementsInstanced(_mode: number, indices: number, type: number, _offset: number, count: number) {
      record(indices, count, type);
    },
    drawElements(_mode: number, indices: number, type: number) {
      record(indices, 1, type);
    },
    isContextLost: () => lost,
    deleteVertexArray(v: object) {
      assert.ok(!deleted.has(v));
      deleted.add(v);
    },
    deleteBuffer(b: object) {
      assert.ok(!deleted.has(b));
      deleted.add(b);
    },
    uniformMatrix4fv(_u: unknown, _transpose: boolean, m: Float32Array) {
      modelX = m[12];
    },
    uniform1f(_u: unknown, id: number) {
      objectId = id;
    },
    uniformMatrix3fv() {},
    uniform3f() {},
    bindFramebuffer() {},
    viewport() {},
    depthMask() {},
    disable() {},
    enable() {},
    blendFunc() {},
    activeTexture() {},
    bindTexture() {},
  };
  const legacy = (name: string) => ({ name, _uniforms: { uModel: 1, uObjectId: 2, uOutlineColor: 3 } });
  const ctx = {
    gl,
    width: 1280,
    height: 720,
    gbuffer: { rt1: {} },
    _frameRenderSeq: 0,
    _stats: { drawCalls: 0, triangles: 0 },
    _envUniforms: { snow: 0.5 },
    _computeNormalMat3() {},
    _bindCommonLightingUniforms() {},
    _ensurePartMats(o: RenderableItem) {
      ensured.push(o.wx);
      o._partMats = o.model.parts.map(
        () => new Float32Array([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, o.wx, o.wy, o.wz, 1])
      );
    },
    programs: {
      shadowMatrixInstanced: { name: 'shadow', _uniforms: {} },
      meshCelInstanced: { name: 'surface', _uniforms: {} },
      unitOutlineInstanced: { name: 'outline', _uniforms: {} },
      shadowDepth: legacy('single shadow'),
      meshCel: legacy('single surface'),
      unitOutline: legacy('single outline'),
    },
  } as unknown as RendererContext;
  function frame(list: RenderableItem[], shadows = true, height = 76) {
    draws.length = uploads.length = ensured.length = 0;
    ctx._frameRenderSeq = (ctx._frameRenderSeq ?? 0) + 1;
    if (shadows) entityPassMethods._drawEntitiesShadowInstanced.call(ctx, list, null, 1);
    entityPassMethods._drawEntitiesGBuffer.call(ctx, list, null, camera, 1);
    entityPassMethods._drawUnitZoomOutlines.call(ctx, list, null, { ...camera, height }, 1);
  }
  return {
    ctx,
    frame,
    uploads,
    draws,
    ensured,
    allocations,
    geometryUploads,
    deleted,
    loseContext() {
      lost = true;
    },
  };
}

test('the outline pass uses the observed CSS width and preserves the standalone canvas fallback', () => {
  const { ctx } = renderer();
  let reads = 0;
  Object.assign(ctx, {
    canvas: {
      get clientWidth() {
        reads++;
        return 640;
      },
    },
  });
  const sizes: number[][] = [];
  Object.assign(ctx.programs.unitOutlineInstanced!._uniforms, { uOutlineRadiusNdc: 1 });
  Object.assign(ctx.gl, { uniform2f: (_: unknown, x: number, y: number) => sizes.push([x, y]) });
  const list = [item(1, mesh())];
  for (const width of [640, 1280, 640]) {
    entityPassMethods._drawUnitZoomOutlines.call(ctx, list, null, camera, 1, width);
  }
  assert.equal(reads, 0);
  entityPassMethods._drawUnitZoomOutlines.call(ctx, list, null, camera, 1);
  assert.equal(reads, 1);
  assert.equal(sizes.length, 4);
  assert.deepEqual(sizes[0], sizes[3]);
  assert.deepEqual(
    sizes[1].map((v) => v * 2),
    sizes[3]
  );
  assert.deepEqual(sizes[2], sizes[3]);
});

test('outline indices preserve position bits across seams and allocate only on first outline use', () => {
  const vertices = new Float32Array(4 * 14 + 3).subarray(3);
  vertices.set([1, 0, 2, 1], 0);
  vertices.set([1, 0, 2, -1], 14);
  vertices.set([1, -0, 2, 1], 28);
  vertices.set([3, 4, 5, 1], 42);
  const indices = Uint32Array.of(3, 2, 1, 3, 0, 2);
  const part = { ...mesh(), indexType: 5125, vertices, indices };
  const packed = packPartPositions(part);
  assert.ok(packed);
  assert.deepEqual(packed.indices, Uint16Array.of(0, 1, 2, 0, 2, 1));
  assert.deepEqual(packed.vertices, Float32Array.of(3, 4, 5, 1, -0, 2, 1, 0, 2));
  assert.equal(packPartPositions({ ...part, indexCount: 3 }), null);
  assert.equal(packPartPositions({ ...part, indices: Uint32Array.of(0, 1, 2, 3, 4, 5) }), null);
  assert.equal(packPartPositions({ ...part, vertices: new Float32Array(65536 * 14) }), null);

  const { frame, ctx, geometryUploads, deleted, draws } = renderer(part.indexType);
  frame([item(1, part)], true, 12);
  assert.deepEqual(geometryUploads, []);
  frame([item(1, part)]);
  frame([item(2, part), item(3, part, false)]);
  assert.deepEqual(geometryUploads, [packed.vertices, packed.indices]);
  assert.deepEqual(
    draws.map((d) => d.positions),
    [[2, 3], [2], [2]]
  );
  entityPassMethods._disposeEntityPartBatches.call(ctx);
  assert.equal(deleted.size, 7, 'two position buffers, two instance buffers and three VAOs');
  for (const handle of [part.vao, part.vbo, part.ebo]) assert.ok(handle && !deleted.has(handle));
});

test('one upload supplies all three passes with exact transforms, surface attributes and outline IDs', () => {
  const { frame, uploads, draws, ensured, ctx } = renderer();
  const part = mesh();
  const first = item(1, part);
  first.entity.stealthed = true;
  first.finish = 3;
  first.fractureAge = 0.125;
  frame([first, item(2, { ...part, _batchGeometry: part })]);
  assert.deepEqual(ensured, [1, 2]);
  assert.equal(uploads.length, 1);
  const expected = [
    [1, 4, 7, 1],
    [2, 5, 8, 2],
    [3, 6, 9, 3],
    [...colors.primary, 1 / 256],
    [255 + 191 * 256, 64 * 256 + 255 * 65536, 0.25, 1.5],
    [1, 0.84, 0.25, 0],
    [1, 1, 1, 0.75],
    [0.25, 0.72, 3, 0.125],
    [0.39, 0.78, 0, 1 / 256],
  ];
  assert.deepEqual(uploads[0].slice(0, 36), new Float32Array(expected.flat()));
  assert.deepEqual(
    draws.map((d) => [d.pass, d.count, d.positions]),
    [
      ['shadow', 2, [1, 2]],
      ['surface', 2, [1, 2]],
      ['outline', 16, [1, 2]],
    ]
  );
  assert.deepEqual(draws[1].ids, [1 / 256, 2 / 256]);
  assert.deepEqual(draws[2].ids, draws[1].ids);
  assert.deepEqual(ctx._stats, { drawCalls: 3, triangles: 40 });
});

test('only cargo gets the load tint, and reusing material storage clears the previous team outline', () => {
  const { frame, uploads } = renderer();
  const body = mesh();
  const harvester = item(1, body);
  harvester.entity.type = 'harvester';
  harvester.entity.cargoVariant = 3;
  harvester.model.parts = [{ ...body, role: 'cargo', _batchGeometry: body }, body];
  const structure = item(2, body);
  structure.isBuilding = true;
  structure.factionColors = { ...colors, primary: [1, 0, 0] };
  frame([harvester, structure]);
  const rows = uploads[0];
  assert.deepEqual(rows.slice(24, 27), new Float32Array([1, 0.41, 0.19]));
  assert.deepEqual(rows.slice(36 + 24, 36 + 27), new Float32Array([1, 1, 1]));
  assert.deepEqual(rows.slice(72 + 12, 72 + 15), new Float32Array([1, 0, 0]));
  assert.deepEqual(rows.slice(72 + 32, 72 + 36), new Float32Array([0, 0, 0, structure.objectId]));
  harvester.entity.type = 'salvager';
  frame([harvester, structure]);
  assert.deepEqual(uploads[0].slice(24, 27), new Float32Array([1, 1, 1]));
});

test('rig batch lookups stay local to the renderer and follow geometry replacement', () => {
  const a = renderer(),
    b = renderer();
  const geometry = mesh();
  const unit = item(5, { ...geometry, _batchGeometry: geometry });
  a.frame([unit]);
  b.frame([unit]);
  assert.equal(a.uploads.length, 1);
  assert.equal(b.uploads.length, 1);
  unit.model.parts[0]._batchGeometry = mesh(15);
  a.frame([unit]);
  assert.deepEqual(
    a.draws.map((draw) => draw.indices),
    [15, 15, 15]
  );
  unit.model.parts[0]._batchGeometry = geometry;
  a.frame([unit]);
  assert.deepEqual(
    a.draws.map((draw) => draw.indices),
    [6, 6, 6]
  );
  assert.equal(a.uploads.length, 0);
});

test('mixed visibility preserves the first geometry and row order independently in each pass', () => {
  const { frame, draws, ensured, uploads } = renderer();
  const a = mesh(6),
    b = mesh(9);
  const building = item(4, b);
  building.isBuilding = true;
  const prop = item(6, b);
  delete prop.entity.team;
  const list = [
    item(1, a, false),
    item(2, b, true, false),
    item(3, a),
    building,
    item(5, a),
    prop,
    item(7, a, false, false),
  ];
  frame(list);
  assert.deepEqual(ensured, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(
    draws.map((d) => [d.pass, d.indices, d.positions]),
    [
      ['shadow', 6, [1, 3, 5]],
      ['shadow', 9, [4, 6]],
      ['surface', 9, [2, 4, 6]],
      ['surface', 6, [3, 5]],
      ['outline', 9, [2]],
      ['outline', 6, [3, 5]],
    ]
  );
  assert.deepEqual(
    uploads.map((data) => data.length),
    [3 * 12, 2 * 12, 3 * 36, 2 * 36],
    'both outlines reuse camera data, including the shorter prefix of mesh B'
  );
  list[0].inCamera = true;
  list[2].inShadow = false;
  list[4].inCamera = false;
  frame(list);
  assert.deepEqual(
    draws.map((d) => d.positions),
    [[1, 5], [4, 6], [1, 3], [2, 4, 6], [1, 3], [2]]
  );
  assert.equal(uploads[0].length, 12, 'only the changed caster transform, without material or ID');
  assert.equal(uploads[0][3], 5);
  frame(list, false, 36);
  assert.deepEqual(
    draws.map((d) => [d.pass, d.positions]),
    [
      ['surface', [1, 3]],
      ['surface', [2, 4, 6]],
    ]
  );
  frame(list, false);
  assert.deepEqual(
    draws.map((d) => d.positions),
    [[1, 3], [2, 4, 6], [1, 3], [2]]
  );
});

test('pooled renderables drop enemies leaving vision, even on frames with no shadow update', () => {
  const { frame, draws, uploads, ctx } = renderer();
  const model = { parts: [mesh()] };
  let visible = true;
  Object.assign(ctx, {
    _getUnitModel: () => model,
    _getEntityTeamColors: () => colors,
    _isFriendlyTeam: (_sim: unknown, team: number) => team === 0,
    _isWorldVisible: () => visible,
    sampleTerrainHeight: () => 0,
  });
  const units = [
    Object.freeze({ id: 1, type: 'tank', team: 1, x: 8, z: 5 }),
    Object.freeze({ id: 2, type: 'tank', team: 0, x: 3, z: 5 }),
  ];
  const build = () => entityPassMethods._buildRenderables.call(ctx, { units }, 1, 1);
  const list = build();
  frame(list);
  assert.deepEqual(draws[1].positions, [8, 3]);
  visible = false;
  assert.equal(build(), list);
  frame(list, false);
  assert.deepEqual(
    draws.map((d) => d.positions),
    [[3], [3]]
  );
  assert.equal(uploads[0].length, 36);
  units.pop();
  frame(build());
  assert.equal(draws.length, 0);
  assert.equal(uploads.length, 0);
  visible = true;
  frame(build());
  assert.deepEqual(
    draws.map((d) => d.positions),
    [[8], [8], [8]]
  );
});

function testViews() {
  const matrix = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  const camera = new ClipPlanes();
  const light = new ClipPlanes();
  const views = { camera, light, casters: new CasterView(camera, light), outlined: new ClipPlanes() };
  views.camera.update(matrix);
  views.outlined.update(matrix, 0.1, 0.1);
  matrix[12] = -6;
  views.light.update(matrix);
  return views;
}

test('clipping a first occurrence preserves later geometry order and off-camera casters', () => {
  const { ctx, frame, draws } = renderer();
  frameViews.set(ctx, testViews());
  const point = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  const a = { ...mesh(), bounds: point };
  const b = { ...mesh(9), bounds: point };
  const list = [item(1, a), item(2, b), item(3, a), item(4, b), item(5, mesh(12))];
  const positions = [100, 0.25, -0.5, 6, 110];
  list.forEach((entry, i) => {
    entry.wx = positions[i];
    entry.wy = entry.wz = 0;
  });
  frame(list);
  assert.deepEqual(
    draws.map((d) => [d.pass, d.positions]),
    [
      ['shadow', [6]],
      ['shadow', [110]],
      ['surface', [-0.5]],
      ['surface', [0.25]],
      ['surface', [110]],
      ['outline', [-0.5]],
      ['outline', [0.25]],
      ['outline', [110]],
    ]
  );
  // Only the part without bounds fails open. No stale batches survive a cull.
  frame(list.slice(0, 1), false);
  assert.equal(draws.length, 0);
});

test('clip bounds cover mirrored and sheared parts, and allow outlines past the camera edge', () => {
  const views = testViews();
  const m = Float32Array.of(-2, 0, 0, 0, 4, 1, 0, 0, 0, 0, 1, 0, 6, 0, 0, 1);
  const box = { minX: 1, maxX: 2, minY: -1, maxY: 0, minZ: 0, maxZ: 0 };
  assert.equal(visiblePartPasses(views, box, m, SURFACE), SURFACE);
  m[12] = 1.1;
  const point = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  assert.equal(visiblePartPasses(views, point, m, SURFACE | SHADOW), 0);
  assert.equal(visiblePartPasses(views, point, m, SURFACE | OUTLINE), SURFACE | OUTLINE);
  m[12] = 6;
  assert.equal(visiblePartPasses(views, point, m, SURFACE | OUTLINE | SHADOW), SHADOW);
  assert.equal(visiblePartPasses(views, point, m, SURFACE), 0);
});

test('instance transfers skip identical rows, replace a middle range and survive changing pass subsets', () => {
  const { ctx, frame, draws, uploads, deleted } = renderer();
  const part = mesh();
  const list = [1, 2, 3, 4].map((id) => item(id, part));
  frame(list);
  frame(list);
  assert.equal(uploads.length, 0);
  list[1].wx = 21;
  list[2].wx = 22;
  frame(list);
  assert.deepEqual(
    uploads.map((data) => data.length),
    [2 * 36]
  );
  for (const draw of draws) assert.deepEqual(draw.positions, [1, 21, 22, 4]);
  list[1].wx = 31;
  list[2].wx = 32;
  frame(list);
  for (const draw of draws) assert.deepEqual(draw.positions, [1, 31, 32, 4]);
  frame(list);
  assert.equal(uploads.length, 0, 'a reused copy range contains the latest rows');
  list[1].wx = 21;
  list[2].wx = 22;
  frame(list);
  frame(list.slice(0, 2), false);
  assert.equal(uploads.length, 0);
  assert.deepEqual(draws[0].positions, [1, 21]);
  list[1].inCamera = false;
  list[2].inShadow = false;
  frame(list);
  assert.deepEqual(
    draws.map((d) => d.positions),
    [
      [1, 21, 4],
      [1, 22, 4],
      [1, 22, 4],
    ]
  );
  assert.deepEqual(
    uploads.map((data) => data.length),
    [3 * 12, 2 * 36]
  );
  frame(list);
  assert.equal(uploads.length, 0);
  list[1].inCamera = list[2].inShadow = true;
  frame(list);
  for (const draw of draws) assert.deepEqual(draw.positions, [1, 21, 22, 4]);
  entityPassMethods._disposeEntityPartBatches.call(ctx);
  assert.equal(deleted.size, 5, 'release separate depth and shared buffers, plus three VAOs');
});

test('storage grows for a busy frame, then uploads only live records and releases its own GPU objects', () => {
  const { ctx, frame, uploads, allocations, deleted, draws } = renderer();
  const part = mesh(),
    list = [item(1, part)];
  frame(list);
  for (let i = 2; i <= 65; i++) list.push(item(i, part));
  frame(list);
  assert.deepEqual(
    draws[2].positions,
    list.map((o) => o.wx)
  );
  assert.equal(uploads[0].length, 65 * 36);
  list.length = 1;
  list[0].wx = 55;
  frame(list);
  assert.deepEqual(draws[0].positions, [55]);
  assert.equal(uploads[0].length, 36);
  assert.equal(allocations.length, 2);
  entityPassMethods._disposeEntityPartBatches.call(ctx);
  entityPassMethods._disposeEntityPartBatches.call(ctx);
  assert.equal(deleted.size, 3);
  assert.equal(ctx._entityFrame, undefined);
  assert.equal(ctx._entityPartBatches?.size, 0);
  for (const handle of [part.vao, part.vbo, part.ebo]) assert.ok(handle && !deleted.has(handle));
  frame(list);
  assert.equal(allocations.length, 3);
});

test('context loss and explicit abandonment discard CPU caches without WebGL deletes', () => {
  for (const lost of [true, false]) {
    const { ctx, frame, deleted, loseContext } = renderer();
    frame([item(1, mesh())]);
    if (lost) loseContext();
    entityPassMethods._disposeEntityPartBatches.call(ctx, lost);
    assert.equal(deleted.size, 0);
    assert.equal(ctx._entityFrame, undefined);
    assert.equal(ctx._entityPartBatches?.size, 0);
  }
});

test('unbatchable parts and unavailable instanced programs keep the legacy draw paths', () => {
  const { ctx, frame, draws } = renderer();
  const single = item(7, { vao: {}, indexCount: 3 });
  const list = [single, item(8, mesh())];
  frame(list);
  assert.deepEqual(
    draws.map((d) => [d.pass, d.positions, d.count]),
    [
      ['shadow', [8], 1],
      ['single shadow', [7], 1],
      ['surface', [8], 1],
      ['single surface', [7], 1],
      ['outline', [8], 8],
      ['single outline', [7], 8],
    ]
  );
  assert.deepEqual(draws[5].ids, [7 / 256]);
  Object.assign(ctx.programs, { shadowMatrixInstanced: null, meshCelInstanced: null, unitOutlineInstanced: null });
  assert.equal(entityPassMethods._drawEntitiesShadowInstanced.call(ctx, list, null, 1), false);
  single.inCamera = false;
  frame(list, false);
  assert.deepEqual(
    draws.map((d) => [d.pass, d.positions]),
    [
      ['single surface', [8]],
      ['single outline', [8]],
    ]
  );
});

test('a changed list or repeated pass rebuilds the stream even when the frame counter is unchanged', () => {
  const { ctx, frame, draws } = renderer();
  const part = mesh();
  const list = [item(1, part)];
  frame(list, false, 36);
  const other = [item(2, part)];
  entityPassMethods._drawUnitZoomOutlines.call(ctx, other, null, camera, 1);
  other[0].wx = 3;
  entityPassMethods._drawUnitZoomOutlines.call(ctx, other, null, camera, 1);
  ctx._frameRenderSeq = undefined;
  entityPassMethods._drawEntitiesShadowInstanced.call(ctx, list, null, 1);
  list[0].wx = 4;
  entityPassMethods._drawEntitiesGBuffer.call(ctx, list, null, camera, 1);
  assert.deepEqual(
    draws.map((d) => d.positions),
    [[1], [2], [3], [1], [4]]
  );
});

test('one fullscreen outline draw handles every visible unit without replaying mesh geometry', () => {
  const { ctx, frame, draws } = renderer();
  let fullscreen = 0;
  Object.assign(ctx, { quad: { vao: {} } });
  Object.assign(ctx.programs, { unitOutlineScreen: { name: 'screen', _uniforms: {} } });
  Object.assign(ctx.gl, {
    drawArrays(_mode: number, _start: number, count: number) {
      assert.equal(count, 6);
      fullscreen++;
    },
  });
  const body = mesh();
  frame(Array.from({ length: 300 }, (_, i) => item((i % 254) + 1, body)));
  assert.equal(fullscreen, 1);
  assert.equal(
    draws.some((d) => d.pass === 'outline'),
    false
  );
  frame([item(1, body)], true, 36);
  assert.equal(fullscreen, 1);
});
