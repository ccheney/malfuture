import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { StoryCompany } from '../src/engine/render/story/roles.js';
import { activeStoryWater, setStoryWater, storyCrestHeight, submergedLens } from '../src/engine/render/story/water.js';
import { waterWind } from '../src/engine/render/shoreline.js';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';

test('a single launch wave lifts floating props in order and settles after the crossing', () => {
  const height = (progress: number, z: number) => storyCrestHeight(progress, z, 8, 20);
  assert.equal(height(0, -10), 0);
  assert.equal(height(1, 10), 0);
  assert.ok(height(0.25, -5) > 0.9);
  assert.ok(height(0.25, 0) < 0.001);
  assert.equal(height(0.25, -5), height(0.75, 5));
  assert.ok(storyCrestHeight(0.5, 0, 12, 40) > height(0.5, 0), 'tunnel surge overtops pool wave');
  assert.equal(storyCrestHeight(0.5, 0, 0, 0), 0);
});

test('the field water pass stages a pool and a rising harbor together, even on a dry set', () => {
  const uniforms: Record<string, number[]> = {};
  const set = (name: string, ...values: number[]) => (uniforms[name] = values);
  const draws: (typeof uniforms)[] = [];
  const strips: Uint16Array[] = [];
  const disposed: string[] = [];
  const gl = {
    createVertexArray: () => 'vao',
    createBuffer: () => 'row',
    bufferData: (_target: number, data: Uint16Array) => strips.push(data),
    deleteVertexArray: (key: string) => disposed.push(key),
    deleteBuffer: (key: string) => disposed.push(key),
    bindVertexArray() {},
    bindBuffer() {},
    vertexAttribPointer() {},
    enableVertexAttribArray() {},
    useProgram() {},
    enable() {},
    disable() {},
    polygonOffset() {},
    uniform3f: set,
    uniform4f: set,
    drawArraysInstanced(_mode: number, _start: number, count: number, rows: number) {
      const [, , nx, nz] = uniforms.grid;
      assert.equal(count, 2 * (nx + 1));
      assert.equal(rows, nz);
      assert.ok(count * 2 <= strips[0].length);
      draws.push({ ...uniforms });
    },
  } as unknown as WebGL2RenderingContext;
  const renderer = {
    _stats: { drawCalls: 0, triangles: 0, fxVertices: 0 },
    _bindCommonLightingUniforms() {},
  };
  const pass = new Wave2Renderer(gl, { renderer, deferPrograms: true });
  pass.initialized = true;
  pass.programs.wave2Water = {
    _uniforms: { uStoryCenter: 'center', uStoryGrid: 'grid', uStoryFlow: 'flow', uStoryPulse: 'pulse' },
  } as unknown as WebGLProgram;

  const map = Object.freeze({ seed: 19, size: 1, biomes: Object.freeze([0]) });
  const city = Object.freeze({ map });
  const origin = [100, 4.5, 80];
  const pool = Object.freeze({ x: 2, y: 0.75, z: -2, width: 8, depth: 20, yaw: 90, wave: 0.25 });
  const harbor = { ...pool, x: -3, y: 0.125, z: -14, width: 52, depth: 15, yaw: 0, wave: 0 };
  new StoryCompany(gl, {}, {}).place(city, [], origin, 'ironbloom');
  setStoryWater(renderer, [pool, harbor], origin);
  assert.ok(submergedLens(renderer, city, [110, 5, 78]), 'camera inside rotated pool');
  assert.ok(!submergedLens(renderer, city, [102, 5, 86]), 'camera outside rotated pool');
  assert.ok(!submergedLens(renderer, city, [102, 5.3, 78]), 'above the waterline');
  assert.ok(!submergedLens(renderer, { map }, [110, 5, 78]), 'live game camera');
  assert.equal(activeStoryWater({}, city), undefined, 'other renderers have no staged geometry');
  pass.drawGBuffer(null, { map }, 1);
  assert.equal(draws.length, 0, 'a match cannot inherit a staged basin');
  pass.drawGBuffer(null, city, 1);
  assert.equal(draws.length, 2);
  assert.equal(renderer._stats.drawCalls, 2);
  assert.deepEqual(draws[0].center, [102, 5.25, 78, 0.75]);
  assert.deepEqual(draws[0].grid.slice(0, 2), [8, 20]);
  assert.equal(draws[0].flow[0], 1);
  const wind = waterWind(map.seed);
  assert.deepEqual(draws[0].flow.slice(2), [wind.x, wind.z]);
  assert.equal(draws[0].pulse[0], -5);
  assert.equal(draws[0].pulse[1], storyCrestHeight(pool.wave, -5, pool.width, pool.depth));
  assert.equal(draws[1].pulse[1], 0);
  assert.deepEqual(uniforms.grid, [0, 0, 0, 0], 'normal map vertices retain their own positions');

  setStoryWater(renderer, [{ ...harbor, y: 2 }], origin);
  pass.drawGBuffer(null, city, 2);
  assert.deepEqual(draws[2].center, [97, 6.5, 66, 2]);
  assert.equal(strips.length, 1, 'all frames and bodies share one GPU row');
  assert.deepEqual([...strips[0].slice(0, 8)], [0, 0, 0, 1, 1, 0, 1, 1], 'strip faces upward');
  setStoryWater(renderer, [], []);
  pass.drawGBuffer(null, city, 3);
  assert.equal(draws.length, 3);
  assert.deepEqual(disposed, ['vao', 'row']);
});
