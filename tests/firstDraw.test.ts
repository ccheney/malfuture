import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vite-plus/test';

// Uploading ahead would hide a first draw that fills nothing.
vi.mock('../src/engine/meshStore.js', async (original) => ({
  ...(await original<typeof import('../src/engine/meshStore.js')>()),
  fillWanted: () => 0,
}));

import { createCampaignScenery, createModelLibrary } from '../src/assets/models.js';
import { Camera } from '../src/engine/camera.js';
import { createGL, uploadMesh, type CpuMeshInput } from '../src/engine/gl.js';
import { ComicRenderer } from '../src/engine/renderer.js';
import { computeVertexBounds } from '../src/engine/render/programsAndBuffers.js';
import { createModelStudio, prepareModel } from '../src/dev/modelStudio.js';
import { FACTION_ORDER, UNIT_ORDER } from '../src/game/config.js';
import { FINISH } from '../src/game/destructionStyle.js';
import { beginBreakup } from '../src/game/sim/structuralDebris.js';
import { Simulation } from '../src/game/simulation.js';

afterEach(() => vi.unstubAllGlobals());

const anything = (own: Record<string, unknown>): unknown =>
  new Proxy(own, {
    get: (all, name) => (name in all ? all[name as string] : () => 0),
  });
const canvas2d = () => ({
  width: 0,
  height: 0,
  style: {},
  getContext: () =>
    anything({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      measureText: () => ({ width: 1 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    }),
  toDataURL: () => '',
  addEventListener() {},
});

interface Vao {
  attributes: Map<number, object | null>;
  elements: object | null;
}

/** A context that knows which buffers hold data, and which of them each draw reads. */
function fakeGl() {
  const constants = new Map<string, number>();
  const constant = (name: string) =>
    constants.get(name) ?? (constants.set(name, 1000 + constants.size), constants.get(name)!);
  const held = new WeakSet<object>();
  const targets = new Map<number, object | null>();
  const vaos = new WeakMap<object, Vao>();
  const plain: Vao = { attributes: new Map(), elements: null };
  let vao = plain;
  const draws: string[] = [];
  const state = { pass: '', draws, empty: draws.slice() };
  const draw = () => {
    draws.push(state.pass);
    for (const buffer of [vao.elements, ...vao.attributes.values()])
      if (!buffer || !held.has(buffer)) state.empty.push(state.pass);
  };
  const own: Record<string, unknown> = {
    createVertexArray: () => {
      const id = {};
      vaos.set(id, { attributes: new Map(), elements: null });
      return id;
    },
    bindVertexArray: (id: object | null) => (vao = (id && vaos.get(id)) || plain),
    bindBuffer: (target: number, buffer: object | null) => {
      if (target === constant('ELEMENT_ARRAY_BUFFER')) vao.elements = buffer;
      else targets.set(target, buffer);
    },
    bufferData: (target: number) => {
      const buffer = target === constant('ELEMENT_ARRAY_BUFFER') ? vao.elements : targets.get(target);
      if (buffer) held.add(buffer);
    },
    vertexAttribPointer: (index: number) => vao.attributes.set(index, targets.get(constant('ARRAY_BUFFER')) ?? null),
    vertexAttribIPointer: (index: number) => vao.attributes.set(index, targets.get(constant('ARRAY_BUFFER')) ?? null),
    drawArrays() {
      if (state.pass !== 'outline') return;
      draws.push(state.pass);
      for (const buffer of vao.attributes.values()) if (!buffer || !held.has(buffer)) state.empty.push(state.pass);
    },
    drawElements: draw,
    drawElementsInstanced: draw,
    getExtension: () => null,
    getSupportedExtensions: () => [],
    getShaderParameter: () => true,
    getProgramParameter: (_program: unknown, name: number) => name === constant('LINK_STATUS') || 0,
    getParameter: () => 16,
    getUniformLocation: (_program: unknown, name: string) => ({ name }),
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
    isContextLost: () => false,
  };
  for (const kind of ['Buffer', 'Texture', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader'])
    own[`create${kind}`] = () => ({ kind });
  const gl = new Proxy(own, {
    get: (all, key) => {
      const name = String(key);
      return all[name] ?? (/^[A-Z][A-Z0-9_]+$/.test(name) ? constant(name) : () => 0);
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, state };
}

/** The parts of the renderer this test drives. */
type Renderer = ComicRenderer & Record<string, (...args: unknown[]) => unknown>;

function start() {
  vi.stubGlobal('document', { createElement: canvas2d });
  const { gl, state } = fakeGl();
  const canvas = { ...canvas2d(), width: 1280, height: 720, getContext: () => gl } as unknown as HTMLCanvasElement;
  createGL(canvas);
  const upload = ((ctx: WebGL2RenderingContext, mesh: CpuMeshInput) =>
    Object.assign(uploadMesh(ctx, mesh, { edges: true }), {
      bounds: computeVertexBounds(mesh.vertices as Float32Array, 14),
    })) as never;
  const renderer = new ComicRenderer(canvas, createModelLibrary(gl, upload) as never, {
    campaignScenery: () => createCampaignScenery(gl, upload) as never,
  }) as Renderer;
  for (const [pass, method] of Object.entries({
    shadow: '_drawShadowPass',
    surface: '_drawGBufferPass',
    outline: '_drawUnitZoomOutlines',
  })) {
    const original = renderer[method];
    (renderer as Record<string, unknown>)[method] = (...args: unknown[]) => {
      state.pass = pass;
      original.apply(renderer, args);
      state.pass = 'rest';
    };
  }
  return { renderer, state };
}

/** Every building, unit and crystal kind near one another, and collapsing buildings, close and from afar. */
function battle(renderer: Renderer, mapId: string): void {
  const sim = new Simulation({ mapId, seed: 5 });
  renderer.setMap(sim.map as never);
  renderer.ignoreFog = true;
  const { x, z } = sim.buildings[0];
  let n = 0;
  for (const type of UNIT_ORDER) sim.spawnUnit(n++ % 2, type, x + (n % 9) * 2, z + Math.floor(n / 9) * 2);
  const camera = new Camera();
  for (const height of [40, 100]) {
    camera.height = height;
    camera.jumpTo(x, z, true);
    sim.step();
    renderer.render(sim as never, camera as never, null, height / 50, 1);
    for (const building of sim.buildings.slice(0, 2)) beginBreakup(sim, building, 1, FINISH.prism);
  }
}

test('no pass draws from a buffer that was never given data', () => {
  const { renderer, state } = start();
  battle(renderer, 'rustbasin');
  for (const program of ['shadowMatrixInstanced', 'meshCelInstanced', 'unitOutlineInstanced'])
    delete renderer.programs[program];
  battle(renderer, 'helios_commons');
  state.pass = 'icons';
  for (const faction of FACTION_ORDER) renderer.bakeFactionIcons(faction);
  state.pass = 'studio';
  const draw = createModelStudio(renderer);
  const view = { yaw: 0, pitch: 0.3, zoom: 1, panX: 0, panY: 0, paper: new Float32Array(3), light: 0, ink: true };
  for (const [kind, category] of [
    ['_getUnitModel', 'units'],
    ['_getBuildingModel', 'buildings'],
  ])
    draw(prepareModel(renderer, renderer[kind]('tank', 'chitin') as never, 'tank', 'chitin', category), view);
  assert.deepEqual(state.empty, []);
  assert.equal(
    state.draws.filter((pass) => pass === 'outline').length,
    2,
    'one fullscreen outline for each zoomed-out battle'
  );
  for (const pass of ['shadow', 'surface', 'icons', 'studio'])
    assert.ok(state.draws.filter((name) => name === pass).length > 5, `${pass} was not drawn`);
});
