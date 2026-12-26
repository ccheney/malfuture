import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Mat4 } from '../src/engine/math.js';
import { FX_QUAD_FLOATS, FxQuads } from '../src/engine/render/fxInstances.js';
import { fxPrimitivesMethods } from '../src/engine/render/fxPrimitives.js';
import { particlePoolMethods } from '../src/engine/render/particlePool.js';
import { setImpactFrameReducedMotion } from '../src/engine/render/postProcess.js';
import type { RendererContext, RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import {
  getStoryEffects,
  setStoryEffects,
  type StoryEffect,
  type StoryEffectKind,
} from '../src/engine/render/story/effects.js';
import { StoryCompany } from '../src/engine/render/story/roles.js';
import { stageLaunches } from '../src/engine/render/story/launch.js';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';

const origin = [101, 4.5, 84] as const;
const camera = { eye: new Float32Array([101, 5, 87]), view: Mat4.create(), viewProj: Mat4.create() };
const cue = (kind: StoryEffectKind): StoryEffect => ({
  kind,
  x: 1,
  y: 2,
  z: -4,
  size: 1,
  strength: 0.88,
  dx: 0.2,
  dy: 0.5,
  dz: 0.1,
  seed: 17,
});
const all: StoryEffectKind[] = [
  'smoke',
  'steam',
  'mist',
  'spray',
  'sparks',
  'fire',
  'glow',
  'dust',
  'arc',
  'beam',
  'ripple',
  'flash',
  'rain',
  'snow',
  'bubbles',
  'explosion',
  'lightning',
  'spores',
  'trail',
  'shield',
  'hologram',
];

// Capture the actual interleaved world-space rows bound to the FX shader.
function capture() {
  const quads = new FxQuads();
  const ctx = {
    ...fxPrimitivesMethods,
    ...particlePoolMethods,
    _pushFxQuadRaw: quads.emit,
    _isWorldVisible: () => true,
    _isFriendlyTeam: () => true,
    sampleTerrainHeight: () => 0,
    _particles: [],
    _particleRng: 0x158ac,
    perfRelief: { maxParticles: 900 },
  } as unknown as RendererContext;
  const city = Object.freeze({ time: 0 });
  function draw(effects: readonly StoryEffect[], time: number) {
    setStoryEffects(city, effects, origin, time);
    quads.begin();
    particlePoolMethods._ingestAndStepParticles.call(ctx, city, camera, 0.05);
    ctx._renderPooledParticles(city, camera);
    ctx._drawWeatherParticles(city, camera, time);
    return quads.data.slice(0, quads.count * FX_QUAD_FLOATS);
  }
  return { ctx, city, quads, draw };
}

test('each cinematic emitter draws depth-tested game effects and survives skips and rewinds', () => {
  const { ctx, city, draw } = capture();
  for (const kind of all) {
    const list = Object.freeze([Object.freeze(cue(kind))]);
    const first = draw(list, 2.17);
    assert.ok(first.length > 0 && first.every(Number.isFinite), kind);
    for (let row = 0; row < first.length; row += FX_QUAD_FLOATS) {
      assert.ok(first[row + 17] > 0, kind + ' has shader coverage');
      assert.equal(first[row + 18], 0, kind + ' observes scene depth');
    }
    draw(all.map(cue), 16.24);
    assert.deepEqual(draw(list, 2.17), first, kind);
  }
  const effects = all.map(cue);
  const sampled = draw(effects, 0.39);
  assert.notDeepEqual(draw(effects, 0.59), sampled);
  assert.deepEqual(capture().draw(effects, 0.39), sampled, 'joining partway through a scene');
  const frame = getStoryEffects(city)!;
  const slot = frame.active[0];
  draw(effects, 1);
  assert.equal(frame.active[0], slot);
  assert.deepEqual(ctx._particles, []);
  assert.equal(ctx._particleRng, 0x158ac);
  ctx._isWorldVisible = () => false;
  assert.equal(draw(effects, 1).length, 0);
});

test('story effects respect the budget, keep world origins and never replace gameplay particles', () => {
  const { ctx, city, draw, quads } = capture();
  const match = { tick: 9 };
  setStoryEffects(match, [cue('sparks')], origin, 3);
  assert.equal(getStoryEffects(match), undefined);
  ctx._emitPooledParticle('smoke', 2, 3, 4, 0, 1, 0, 0.25, 1, 2, 0, 0, 0, 0, 0, 0.6, 0.6, 0.6, 0, 1, 1);
  const before = structuredClone(ctx._particles);
  assert.equal(draw([], 2).length, 0);
  ctx.perfRelief = { maxParticles: 4 };
  const batch = draw([cue('smoke'), cue('bubbles')], 2);
  assert.ok(batch.length <= 4 * FX_QUAD_FLOATS);
  assert.equal(getStoryEffects(city)?.active.length, 4);
  const beam = draw([{ ...cue('beam'), dx: 2, dy: 0, dz: 0 }], 2);
  assert.deepEqual([beam[0], beam[2], beam[6], beam[8]], [102, 80, 104, 80]);
  assert.deepEqual(ctx._particles, before);
  quads.begin();
  ctx._renderPooledParticles(match, camera);
  assert.equal(quads.count, 1);
});

test('reduced motion removes bright impact rays, ejected sparks and combat flashes', () => {
  const { ctx, draw } = capture();
  const cues = [cue('explosion'), cue('sparks'), cue('flash')];
  const modes = () => Array.from(draw(cues, 2)).filter((_, index) => index % FX_QUAD_FLOATS === 17);
  const full = modes();
  setImpactFrameReducedMotion(ctx, true);
  const still = modes();
  for (const mode of [42, 47, 62, 86]) {
    assert.ok(full.includes(mode));
    assert.ok(!still.includes(mode));
  }
  assert.ok(still.includes(40), 'the blast is still visible');
});

test('a story flight uses the orbital plumes without emitting into the match', () => {
  const { ctx, quads } = capture();
  const city: RenderSimulationLike = {};
  new StoryCompany({} as WebGL2RenderingContext, {}, {}).place(city, [], origin, 'ironbloom');
  const effects: StoryEffect[] = [];
  stageLaunches(
    city,
    [
      { x: 1, y: 0, z: 1, scale: 1, age: 1, mode: 'flight' },
      { x: -1, y: 0, z: 0, scale: 1, age: 0, mode: 'parked' },
    ],
    origin,
    effects,
    'ironbloom'
  );
  setStoryEffects(city, effects, origin, 1);
  ctx._pushOrbitalLaunchAndBurnupFx(city, camera, 1);
  assert.ok(quads.count > 0);
  assert.equal(ctx._particleRng, 0x158ac);
  assert.equal(ctx._particles.length, 0);
});

test('story shields use the live Aegis mesh at their authored height, without a building', () => {
  const model: number[] = [];
  const gl = {
    useProgram() {},
    enable() {},
    disable() {},
    cullFace() {},
    bindVertexArray() {},
    createBuffer() {
      return {};
    },
    bindBuffer() {},
    bufferData() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    vertexAttribDivisor() {},
    bufferSubData(_target: number, _offset: number, data: Float32Array, start: number, count: number) {
      model.push(...data.subarray(start, start + count));
    },
    drawElementsInstanced() {},
  } as unknown as WebGL2RenderingContext;
  const wave = new Wave2Renderer(gl, { deferPrograms: true });
  wave.programs.wave2HexDome = { _uniforms: { uModel: 'model' } } as unknown as WebGLProgram;
  wave._domeMesh = { vao: {}, indexCount: 12 } as typeof wave._domeMesh;
  const city = Object.freeze({ time: 0 });
  setStoryEffects(city, [{ ...cue('shield'), size: 3 }], origin, 1);
  wave._drawAegisHexDomes(city, null, null, 1);
  assert.deepEqual(model.slice(0, 3), [102, 6.5, 80]);
  assert.equal(model[3], 3);
  wave._drawAegisHexDomes({}, null, null, 1);
  assert.equal(model.length, 10);
});

test('localized rain can fall from a pipe onto a raised surface or behind the cast', () => {
  const { draw } = capture();
  const pipe = { ...cue('rain'), size: 0.15, dy: -0.7 };
  const patch = { ...cue('rain'), size: 4, dy: 0 };
  for (const rain of [pipe, patch]) {
    const rows = draw([rain], 4.6);
    const base = origin[1] + rain.y;
    assert.ok(rows.length > 0);
    for (let i = 0; i < rows.length; i += FX_QUAD_FLOATS) {
      const y = (rows[i + 7] + rows[i + 10]) * 0.5;
      if (rain === pipe) assert.ok(y <= base && y >= base + rain.dy);
      else assert.ok(y >= base && y <= base + rain.size * 1.3);
    }
  }
});

test('water spray uses frothy Mode-78 splash plumes (never weld sparks) and glow uses smooth Mode-77 optical halo', () => {
  const { draw } = capture();
  const sprayRows = draw([cue('spray')], 1.25);
  assert.ok(sprayRows.length > 0);
  const sprayModes = new Set<number>();
  for (let i = 0; i < sprayRows.length; i += FX_QUAD_FLOATS) sprayModes.add(sprayRows[i + 17]);
  assert.ok(sprayModes.has(78), `spray must emit Mode-78 water splash quads (got ${[...sprayModes].join(',')})`);
  assert.equal(sprayModes.has(42), false, 'spray must never emit welding spark quads');

  const glowRows = draw([cue('glow')], 1.25);
  assert.ok(glowRows.length > 0);
  const glowModes = new Set<number>();
  for (let i = 0; i < glowRows.length; i += FX_QUAD_FLOATS) glowModes.add(glowRows[i + 17]);
  assert.deepEqual([...glowModes], [77], 'glow must use smooth optical Mode 77 without hard circular Mode 1 discs');
});
