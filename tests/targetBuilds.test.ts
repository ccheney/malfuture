import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getShaderRegistry } from '../src/engine/gl.js';
import { buildForTargetsWhile, buildsForTargetsAtFirstDraw } from '../src/engine/render/targetBuilds.js';

const D3D = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const METAL = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)';
const THREE = 'layout(location = 0) out vec4 a;\nlayout(location = 1) out vec4 b;\nlayout(location = 2) out vec4 c;';
const SIGNAGE = `${THREE}\nuniform sampler2D uSignageTex;`;
const SAMPLER_2D = 0x8b5e;
const SAMPLER_2D_ARRAY = 0x8dc1;

/** Records what a draw sees. Every other call is accepted and ignored. */
function fakeGl(renderer: string, { failing = false } = {}) {
  const draws: { program: unknown; targets: number[]; units: number[] }[] = [];
  const units = new Map<string, number>();
  let program: { name: string } | null = null;
  let targets: number[] = [];
  let bound: unknown = 'game block';
  let left = 0;
  const known: Record<string, unknown> = {
    NONE: 0,
    COLOR_ATTACHMENT0: 10,
    COLOR_ATTACHMENT1: 11,
    COLOR_ATTACHMENT2: 12,
    FRAMEBUFFER_COMPLETE: 1,
    SIGNALED: 2,
    getExtension: () => null,
    getParameter: () => renderer,
    isContextLost: () => false,
    checkFramebufferStatus: () => 1,
    getProgramParameter: () => 2,
    getActiveUniform: (_: unknown, i: number) => ({ name: `s${i}`, type: i ? SAMPLER_2D_ARRAY : SAMPLER_2D, size: 1 }),
    getUniformLocation: (_: unknown, name: string) => name,
    getIndexedParameter: () => bound,
    bindBufferBase: (_target: number, _slot: number, buffer: unknown) => (bound = buffer),
    useProgram: (next: { name: string } | null) => (program = next),
    drawBuffers: (list: number[]) => (targets = list),
    uniform1i: (name: string, unit: number) => units.set(name, unit),
    getSyncParameter: () => 2,
    createFramebuffer: () => ({}),
    fenceSync: () => ({ left: left++ }),
    drawArrays: () => {
      if (failing) throw new Error('lost');
      draws.push({ program, targets, units: ['s0', 's1'].map((name) => units.get(name) ?? 0) });
    },
  };
  const gl = new Proxy(known, {
    get: (o, key: string) => (key in o ? o[key] : /^[A-Z]/.test(key) ? key : () => ({})),
    has: () => true,
  }) as unknown as WebGL2RenderingContext;
  return { gl, draws, units, bound: () => bound };
}

function link(gl: WebGL2RenderingContext, name: string, fsSrc: string): WebGLProgram {
  return getShaderRegistry(gl).register(name, fsSrc, { name, _hasCommonLightingUbo: true } as unknown as WebGLProgram);
}

globalThis.requestAnimationFrame ??= ((callback: () => void) => setTimeout(callback, 0)) as never;

test('Only Direct3D builds a shader again for the targets of its first draw', () => {
  assert.equal(buildsForTargetsAtFirstDraw(fakeGl(D3D).gl), true);
  assert.equal(buildsForTargetsAtFirstDraw(fakeGl(METAL).gl), false);
  assert.equal(buildsForTargetsAtFirstDraw(fakeGl('').gl), false);
});

test('On Direct3D every shader with several targets is drawn once for each set of targets before the start', async () => {
  const { gl, draws, units, bound } = fakeGl(D3D);
  const mesh = link(gl, 'mesh', THREE);
  link(gl, 'overlay', 'out vec4 a;');
  let finish = (_: string) => {};
  const all = buildForTargetsWhile(gl, new Promise<string>((resolve) => (finish = resolve)));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(
    draws.map((d) => d.program),
    [mesh],
    'a linked shader is drawn while others still link'
  );
  const signage = link(gl, 'signage', SIGNAGE);
  finish('programs');
  assert.equal(await all, 'programs');
  assert.deepEqual(
    draws.map(({ program, targets }) => [program, targets]),
    [
      [mesh, [10, 11, 12]],
      [signage, [10, 11, 12]],
      [signage, [0, 11, 12]],
    ]
  );
  assert.deepEqual(draws[0].units, [0, 1], 'two sampler types never share a unit in a draw');
  assert.equal(units.get('s1'), 0, 'the samplers are put back');
  assert.equal(bound(), 'game block', 'the lighting block is put back');
});

test('Other graphics systems draw nothing early', async () => {
  const { gl, draws } = fakeGl(METAL);
  link(gl, 'mesh', THREE);
  assert.equal(await buildForTargetsWhile(gl, Promise.resolve('programs')), 'programs');
  assert.equal(draws.length, 0);
});

test('A slow build is over before the next one starts, stored builds go together', async () => {
  for (const [ms, expected] of [
    [150, [1, 2, 3]],
    [0, [1, 3]],
  ] as const) {
    const { gl, draws } = fakeGl(D3D);
    for (const name of ['one', 'two', 'three']) link(gl, name, `${THREE}//${name}`);
    const finished: number[] = [];
    let since = 0;
    gl.fenceSync = () => ((since = performance.now()), {} as WebGLSync);
    gl.deleteSync = () => void finished.push(draws.length);
    gl.getSyncParameter = () => (performance.now() - since >= ms ? 2 : 0);
    await buildForTargetsWhile(gl, Promise.resolve());
    assert.deepEqual(finished, expected);
  }
});

test('A failed early draw does not stop the start, and a failed link is still reported', async () => {
  const { gl } = fakeGl(D3D, { failing: true });
  link(gl, 'mesh', THREE);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await buildForTargetsWhile(gl, Promise.resolve('programs')), 'programs');
    await assert.rejects(buildForTargetsWhile(gl, Promise.reject(new Error('link'))), /link/);
  } finally {
    console.warn = warn;
  }
});
