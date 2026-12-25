import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import { destroyMesh, uploadMesh, uploadStoredMesh } from '../src/engine/gl.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { computeEdgeDistances } from '../src/engine/meshEdges.js';
import {
  dropWanted,
  fillMesh,
  fillWanted,
  meshData,
  packWhenIdle,
  StoredMesh,
  wantMesh,
} from '../src/engine/meshStore.js';
import { reuploadModelMeshes, wantMatchModels } from '../src/engine/render/modelMeshes.js';
import { drawInstancedPartList, drawSinglePartMesh } from '../src/engine/render/partBatchPool.js';
import { packPartPositions } from '../src/engine/render/positionMesh.js';
import type { RendererContext, RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import { propColumn } from '../src/engine/render/propCulling.js';

interface Mesh {
  vertices: Float32Array;
  indices: Uint32Array;
}

function libraryMeshes(): Mesh[] {
  const meshes = new Set<Mesh>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return;
    if ('vertices' in value && 'indices' in value) meshes.add(value as Mesh);
    else for (const item of Object.values(value)) visit(item);
  };
  visit(buildCpuModels());
  return [...meshes];
}

const words = (list: Float32Array | Uint32Array) => Buffer.from(list.buffer, list.byteOffset, list.byteLength);
const same = (a: Mesh, b: Mesh) =>
  words(a.vertices).equals(words(b.vertices)) && words(a.indices).equals(words(b.indices));

/** Remembers what each buffer holds, and refuses to draw from an empty one. */
function fakeGl() {
  const held = new Map<unknown, ArrayBufferView>();
  const bound: Record<string, unknown> = {};
  const vaos = new Map<unknown, { buffers: Set<unknown>; elements?: unknown }>();
  let vao: { buffers: Set<unknown>; elements?: unknown } | undefined;
  let uploads = 0;
  const draw = () => {
    assert.ok(vao?.elements && held.has(vao.elements), 'drawn without its indices');
    for (const buffer of vao.buffers) assert.ok(held.has(buffer), 'drawn from an empty buffer');
  };
  const calls: Record<string, unknown> = {
    ARRAY_BUFFER: 'array',
    ELEMENT_ARRAY_BUFFER: 'elements',
    createVertexArray: () => {
      const id = {};
      vaos.set(id, { buffers: new Set() });
      return id;
    },
    createBuffer: () => ({}),
    bindVertexArray: (id: unknown) => (vao = vaos.get(id)),
    bindBuffer: (target: string, buffer: unknown) => {
      bound[target] = buffer;
      if (target === 'elements' && vao) vao.elements = buffer;
    },
    vertexAttribPointer: () => vao?.buffers.add(bound.array),
    bufferData: (target: string, data: Float32Array) => {
      uploads++;
      held.set(bound[target], data.slice());
    },
    drawElements: draw,
    drawElementsInstanced: draw,
  };
  const gl = new Proxy(calls, { get: (all, name) => all[name as string] ?? (() => 0) });
  return { gl: gl as unknown as WebGL2RenderingContext, held, uploads: () => uploads };
}

const panel = (): Mesh => ({
  vertices: Float32Array.from({ length: 6 * VERTEX_STRIDE }, (_, i) => (i % 5) / 3),
  indices: Uint32Array.of(0, 1, 2, 3, 4, 5),
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('every model of the library comes back from its packed form bit for bit, in a quarter of the space', () => {
  const meshes = libraryMeshes();
  assert.ok(meshes.length > 2000);
  let full = 0;
  let packed = 0;
  for (const mesh of meshes) {
    full += mesh.vertices.byteLength + mesh.indices.byteLength;
    const stored = new StoredMesh(structuredClone(mesh));
    stored.pack();
    const inside = (
      stored as unknown as { data: { values: Uint32Array[]; ids: Uint32Array[]; indices: Uint32Array | null } }
    ).data;
    assert.ok(same(stored.read(), mesh));
    for (const list of [...inside.values, ...inside.ids, inside.indices]) packed += list?.byteLength ?? 0;
  }
  assert.ok(packed < full / 4, `${packed} of ${full} bytes`);
});

test('packing keeps signed zeros, odd bit patterns, shared corners and lists too long for short ids', () => {
  const vertices = new Float32Array(70_000 * VERTEX_STRIDE).map((_, i) => i);
  vertices.set([0, -0, NaN, Infinity, -Infinity, 1e-45], 0);
  new Uint32Array(vertices.buffer)[6] = 0x7fc12345;
  for (const indices of [Uint32Array.of(2, 1, 0, 2, 3, 69_999), new Uint32Array(0)]) {
    const stored = new StoredMesh(structuredClone({ vertices, indices }));
    stored.pack();
    assert.ok(same(stored.read(), { vertices, indices }));
  }
});

test('work on the page reads the same geometry before and after packing', () => {
  const mesh = panel();
  const plain = { vao: {}, indexCount: 6, ...mesh };
  const stored = new StoredMesh(structuredClone(mesh));
  const part = { vao: {}, indexCount: 6, stored };
  for (const read of [propColumn.bind(null, [part], 1), packPartPositions.bind(null, part)]) {
    const before = read();
    assert.ok(before);
    stored.pack();
    assert.deepEqual(read(), before);
  }
  assert.deepEqual(propColumn([part], 1), propColumn([plain], 1));
  assert.ok(same(meshData({ mesh: part }) as Mesh, mesh), 'found inside a part that wraps its mesh');
});

test('a stored mesh uploads once, whole, when it is first drawn', () => {
  const { gl, held, uploads } = fakeGl();
  const cpu = panel();
  const mesh = uploadMesh(gl, cpu, { edges: true });
  assert.equal(uploads(), 0);
  assert.equal(mesh.vertices, undefined);
  drawSinglePartMesh(gl, mesh);
  assert.ok(same({ vertices: held.get(mesh.vbo) as Float32Array, indices: held.get(mesh.ebo) as Uint32Array }, cpu));
  assert.deepEqual([...held.values()][1], computeEdgeDistances(cpu.vertices, cpu.indices));
  drawSinglePartMesh(gl, mesh);
  assert.equal(uploads(), 3);
  const prop = uploadMesh(gl, cpu, { edges: true });
  drawInstancedPartList(gl, [{ vao: prop.vao, mesh: prop }], 3);
  assert.equal(uploads(), 6);
  destroyMesh(gl, mesh);
});

test('full lists give their memory back as soon as they are packed or uploaded, and not before', () => {
  const { gl } = fakeGl();
  const mesh = uploadMesh(gl, panel(), { edges: true });
  const full = mesh.stored!.read();
  fillMesh(gl, mesh.vbo);
  assert.ok(same(full, panel()), 'still the only copy');
  mesh.stored!.pack();
  assert.equal(full.vertices.length + full.indices.length, 0);
  const again = uploadStoredMesh(gl, mesh.stored!);
  const read = vi.spyOn(mesh.stored!, 'read');
  fillMesh(gl, again.vbo);
  assert.equal((read.mock.results[0].value as Mesh).vertices.length, 0);
  assert.ok(same(mesh.stored!.read(), panel()));
});

test('wanted meshes upload within a budget, the most urgent first, and a lost context forgets them', () => {
  const { gl, held } = fakeGl();
  const make = () => uploadMesh(gl, panel(), { edges: true });
  const [scenery, units, unasked] = [make(), make(), make()];
  wantMesh(gl, scenery.vbo);
  wantMesh(gl, units.vbo, false);
  assert.equal(fillWanted(gl, 0), 1);
  assert.ok(held.has(scenery.vbo) && !held.has(units.vbo));
  assert.equal(fillWanted(gl, 1000), 0);
  assert.ok(held.has(units.vbo) && !held.has(unasked.vbo));
  wantMesh(gl, unasked.vbo);
  dropWanted(gl);
  assert.equal(fillWanted(gl), 0);
  const again = uploadStoredMesh(gl, unasked.stored!);
  fillMesh(gl, again.vbo);
  assert.ok(held.has(again.vbo) && !held.has(unasked.vbo));
});

test('after a lost context a stored mesh waits for its first draw again, in every copy of the part', () => {
  const { gl, held } = fakeGl();
  const mesh = uploadMesh(gl, panel(), { edges: true });
  mesh.stored!.pack();
  const copy = { ...mesh };
  reuploadModelMeshes(gl, { yard: { parts: [mesh, copy] } });
  assert.ok(mesh.vbo && mesh.vbo === copy.vbo && !held.has(mesh.vbo));
  drawSinglePartMesh(gl, copy);
  assert.ok(
    same({ vertices: held.get(mesh.vbo) as Float32Array, indices: held.get(mesh.ebo) as Uint32Array }, panel())
  );
});

test('a browser that cannot free memory on demand keeps the full lists', async () => {
  const { transfer } = ArrayBuffer.prototype;
  vi.resetModules();
  try {
    delete (ArrayBuffer.prototype as Partial<ArrayBuffer>).transfer;
    const old = await import('../src/engine/meshStore.js');
    const stored = new old.StoredMesh(panel());
    stored.pack();
    assert.ok(!stored.packed && same(stored.read(), panel()));
  } finally {
    ArrayBuffer.prototype.transfer = transfer;
  }
});

test('a match asks for the models of everything in it, once, and for no others', () => {
  const { gl, held, uploads } = fakeGl();
  const model = () => ({ parts: [uploadMesh(gl, panel(), { edges: true })] });
  const units = { chitin_tank: model(), rustborn_tank: model(), rustborn_scout: model() };
  const yard = model();
  const ctx = {
    gl,
    _getUnitModel: (type: string, faction: string) => units[`${faction}_${type}` as keyof typeof units],
    _getBuildingModel: () => yard,
  } as unknown as RendererContext;
  const tank = { type: 'tank', team: 1 };
  const sim = {
    tick: 20,
    teams: [{ faction: 'rustborn' }, { faction: 'chitin' }],
    units: [tank, { ...tank }],
    buildings: [{ type: 'yard', team: 0 }],
  } as unknown as RenderSimulationLike;
  wantMatchModels(ctx, null);
  wantMatchModels(ctx, { ...sim, tick: 21 });
  assert.equal(fillWanted(gl, 1000), 0);
  assert.equal(uploads(), 0, 'it looks twice a second');
  wantMatchModels(ctx, sim);
  fillWanted(gl, 1000);
  const filled = [...Object.values(units), yard].map(({ parts }) => held.has(parts[0].vbo));
  assert.deepEqual(filled, [true, false, false, true]);
  wantMatchModels(ctx, sim);
  assert.equal(fillWanted(gl, 0), 0, 'nothing is asked for again');
});

test('packing waits for idle moments, and finishes without them', () => {
  const meshes = [1, 2, 3].map(() => new StoredMesh(panel()));
  const left = () => meshes.filter((mesh) => !mesh.packed).length;
  const idle: ((deadline: { timeRemaining: () => number }) => void)[] = [];
  vi.stubGlobal('requestIdleCallback', (work: (typeof idle)[number]) => idle.push(work));
  packWhenIdle(meshes);
  assert.equal(left(), 3, 'nothing happens at once');
  idle.shift()!({ timeRemaining: () => 0 });
  assert.equal(left(), 2, 'a busy page still makes progress');
  idle.shift()!({ timeRemaining: () => 50 });
  assert.equal(left(), 0);
  assert.equal(idle.length, 0);
  assert.ok(same(meshes[0].read(), panel()));

  vi.stubGlobal('requestIdleCallback', undefined);
  vi.useFakeTimers();
  const late = new StoredMesh(panel());
  packWhenIdle([late]);
  vi.runAllTimers();
  assert.ok(late.packed, 'packed in a browser without idle callbacks');
});
