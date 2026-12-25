import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { ExpansionRenderer } from '../src/engine/expansionRenderer.js';

type Sim = Parameters<ExpansionRenderer['renderShadow']>[0];
type Internals = {
  _partBatches: Map<{ role: string; indexCount: number }, unknown>;
  _drawItemsPool: { modelKey: string; model: { parts: unknown[] } }[];
};

/** A context that knows which vertex arrays and buffers exist, and refuses to draw or bind a deleted one. */
function liveGl() {
  const live = new Set<object>();
  const draws: number[] = [];
  let deletions = 0;
  const create = (): object => {
    const handle = {};
    live.add(handle);
    return handle;
  };
  const remove = (handle: object): void => {
    assert.ok(live.delete(handle), 'every object is deleted once');
    deletions++;
  };
  const bind = (handle: object | null): void => assert.ok(!handle || live.has(handle), 'a deleted object was used');
  const known: Record<string, unknown> = {
    createVertexArray: create,
    createBuffer: create,
    deleteVertexArray: remove,
    deleteBuffer: remove,
    bindVertexArray: bind,
    bindBuffer: (_target: number, handle: object | null) => bind(handle),
    drawElementsInstanced: (_mode: number, count: number) => draws.push(count),
    isContextLost: () => false,
  };
  const gl = new Proxy(known, {
    get: (target, name: string) => target[name] ?? (/^[A-Z]/.test(name) ? name : () => null),
  }) as unknown as WebGL2RenderingContext;
  return { gl, live, draws, deletions: () => deletions };
}

/** A map with its own track, and vaults that move the track to another slot of the draw item pool. */
const city = (id: string, east: number, vaults = 0): Sim =>
  ({
    time: 1,
    map: {
      id,
      maglevRoute: [
        [10, 10],
        [east, 10],
        [east, 40],
        [10, 40],
      ],
    },
    vaults: Array.from({ length: vaults }, (_, i) => ({ id: i + 1, x: 20 + 4 * i, z: 20 })),
  }) as unknown as Sim;

function setup() {
  const context = liveGl();
  const programs = Object.fromEntries(
    ['meshCel', 'meshCelInstanced', 'shadowDepth', 'shadowMatrixInstanced', 'fxOverlay'].map((key) => [
      key,
      { _uniforms: {} },
    ])
  );
  const part = { vao: {}, vbo: {}, ebo: {}, indexCount: 12, vertices: null, role: 'body' };
  for (const handle of [part.vao, part.vbo, part.ebo]) context.live.add(handle);
  const host = { programs, _frameRenderSeq: 0, _stats: { drawCalls: 0, triangles: 0 }, ignoreFog: true };
  const renderer = new ExpansionRenderer(
    context.gl,
    host as unknown as ConstructorParameters<typeof ExpansionRenderer>[1],
    { singularity_core: { parts: [part] }, corporate_vault: { parts: [part] } }
  );
  renderer.init(programs as unknown as Parameters<ExpansionRenderer['init']>[0]);
  const inner = renderer as unknown as Internals;
  const frame = (sim: Sim): number[] => {
    host._frameRenderSeq++;
    context.draws.length = 0;
    renderer.renderShadow(sim, { time: 1 } as Parameters<ExpansionRenderer['renderShadow']>[1]);
    renderer.renderGBuffer(sim, { time: 1 } as Parameters<ExpansionRenderer['renderGBuffer']>[1]);
    return context.draws.slice();
  };
  const heldTracks = (): number =>
    new Set(inner._drawItemsPool.filter((i) => i?.modelKey === 'maglev_viaduct').flatMap((i) => i.model.parts)).size;
  return { ...context, renderer, inner, frame, heldTracks };
}

test('a new map frees the track of the last one, its instance batch and the pooled items that drew it', () => {
  const { live, inner, frame, heldTracks } = setup();
  frame(city('first', 40, 6));
  const objects = live.size;
  const batches = inner._partBatches.size;
  for (let i = 0; i < 12; i++) {
    // Fewer vaults each time leave the old track's slot behind instead of overwriting it.
    const draws = frame(city(`map${i}`, 41 + i, 6 - (i % 6)));
    assert.equal(
      draws.filter((count) => count > 1000).length,
      2,
      'the track is drawn in the shadow and surface passes'
    );
    assert.equal(live.size, objects, `map ${i} keeps no vertex array or buffer of the map before it`);
    assert.equal(inner._partBatches.size, batches);
    assert.equal(heldTracks(), 1);
  }
});

test('a rematch on the same map keeps its track, and a map without one frees it', () => {
  const { live, inner, frame, deletions, heldTracks } = setup();
  const first = frame(city('same', 40, 2));
  const parts = [...inner._partBatches.keys()];
  const objects = live.size;
  const before = deletions();
  for (let i = 0; i < 5; i++) assert.deepEqual(frame(city('same', 40, 2)), first);
  assert.equal(deletions(), before);
  assert.deepEqual([...inner._partBatches.keys()], parts);

  frame({ time: 1, map: { id: 'plain' } } as unknown as Sim);
  assert.equal(inner._partBatches.size, parts.length - 1);
  assert.equal(heldTracks(), 0);
  // Vertex array, vertices and indices of the mesh, then a vertex array and rows for each pass.
  assert.equal(live.size, objects - 7);
  assert.deepEqual(frame(city('same', 40, 2)), first, 'the track is built again when its map returns');
});

test('a restored context forgets the track without deleting handles that died with the old one', () => {
  const { renderer, inner, frame, deletions } = setup();
  const sim = city('kept', 40);
  const first = frame(sim);
  const before = deletions();
  renderer.dispose(false);
  assert.equal(deletions(), before);
  assert.equal(inner._partBatches.size, 0);
  renderer.init(renderer.renderer?.programs as unknown as Parameters<ExpansionRenderer['init']>[0]);
  assert.deepEqual(frame(sim), first);
});
