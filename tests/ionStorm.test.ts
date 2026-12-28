import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import type { DisasterSystem } from '../src/game/disasterSystem.js';
import { Simulation } from '../src/game/simulation.js';
import { drawCataclysm } from '../src/engine/render/cataclysmFx.js';
import {
  CELLS,
  HEADS,
  HEAD_HEIGHT,
  HEAD_LIFE,
  STORM_REACH,
  drawStorm,
  gapOnScreen,
  headStrength,
  stormOf,
  stormSteps,
  updateStorm,
} from '../src/engine/render/ionStorm.js';
import type { CameraLike, RendererContext, RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import { ION_STORM_FS } from '../src/engine/shaders.js';

type Bolt = DisasterSystem['lightningBolts'][number];

const bolt = (id: number, x: number, z: number): Bolt => ({
  id,
  x,
  y: 3,
  z,
  startX: x,
  startY: 45,
  startZ: z,
  trunk: Array.from({ length: 8 }, (_, i) => [x, 45 - i * 6, z]),
  branches: [],
  radius: 3.5,
  life: 0.48,
  maxLife: 0.48,
});

/** A storm under way, seen by a viewer who has vision west of x = 200 only. */
function scene(elapsed = 10) {
  const storm = { id: 7, type: 'ion_storm', wx: 150, wz: 160, duration: 45, timeLeft: 45 - elapsed };
  const sim = {
    disasters: { activeDisaster: storm as typeof storm | null, lightningBolts: [] as Bolt[] },
    fog: { isWorldVisible: (x: number) => x < 200 },
  };
  const ctx = { sampleTerrainHeight: () => 2, ignoreFog: false } as unknown as RendererContext;
  const step = (dt = 0, still = false, pointer?: { wx: number; wz: number; active: boolean }) => {
    updateStorm(ctx, sim as unknown as RenderSimulationLike, dt, 0, still, pointer);
    return stormOf(ctx);
  };
  return { sim, storm, ctx, step };
}

test('clouds gather, stay through the storm and clear up before it ends', () => {
  const strength = (elapsed: number) => scene(elapsed).step()!.strength;
  assert.equal(strength(0), 0);
  assert.ok(strength(1) > 0.1 && strength(1) < 0.9);
  assert.equal(strength(10), 1);
  assert.equal(strength(40), 1);
  assert.ok(strength(43.5) < 0.6);
  assert.ok(strength(44.9) < 0.01);
  const { sim, step } = scene();
  assert.ok(step());
  sim.disasters.activeDisaster = null;
  assert.equal(step(0.1), null);
});

test('a guest who hears of the storm in steps still sees it turn evenly', () => {
  const { storm, step } = scene();
  let last = step()!.turn;
  for (let frame = 1; frame <= 60; frame++) {
    if (frame % 15 === 0) storm.timeLeft -= 0.25;
    const { turn } = step(1 / 60)!;
    assert.ok(turn > last && turn - last < 0.003, String(turn - last));
    last = turn;
  }
});

test('every strike in sight gets its own cloud for a while, and the rest are not given away', () => {
  const { sim, step } = scene();
  sim.disasters.lightningBolts = [bolt(1, 120, 90), bolt(2, 300, 90)];
  assert.deepEqual(
    step()!.heads.map(({ id, x, y, z }) => ({ id, x, y, z })),
    [{ id: 1, x: 120, y: 3 + HEAD_HEIGHT, z: 90 }]
  );
  assert.equal(step(0.1)!.heads.length, 1);
  sim.disasters.lightningBolts = [];
  assert.equal(step(HEAD_LIFE - 0.2)!.heads.length, 1);
  assert.equal(step(0.2)!.heads.length, 0);
  assert.ok(headStrength(0.2) > 0.8);
  assert.equal(headStrength(HEAD_LIFE), 0);
});

test('a cloud over the last strike outlives the storm', () => {
  const { sim, step } = scene();
  sim.disasters.lightningBolts = [bolt(1, 120, 90)];
  step();
  sim.disasters = { activeDisaster: null, lightningBolts: [] };
  const after = step(0.5)!;
  assert.equal(after.strength, 0);
  assert.equal(after.heads.length, 1);
  assert.equal(step(HEAD_LIFE), null);
});

test('any number of strikes fits what the shader takes, and its lights lie in the clouds', () => {
  const { sim, step } = scene();
  let view = step()!;
  for (let i = 0; i < 12; i++) {
    sim.disasters.lightningBolts = [bolt(i, 100 + i, 90)];
    view = step(0.05)!;
    assert.ok(view.heads.length <= HEADS);
    assert.equal(view.cells.length, CELLS * 4);
    assert.ok(view.cells.every(Number.isFinite));
  }
  for (let i = 0; i < CELLS; i++) {
    const [x, y, z, light] = view.cells.slice(i * 4, i * 4 + 4);
    assert.ok(light >= 0);
    if (view.heads.some((head) => head.x === x && head.z === z)) continue;
    assert.ok(Math.hypot(x - view.x, z - view.z) < STORM_REACH, `light ${i} is out in the open`);
    assert.ok(y > view.base);
  }
  for (const [name, size] of [
    ['uStormHeads', HEADS],
    ['uStormCells', CELLS],
  ])
    assert.match(ION_STORM_FS, new RegExp(`uniform vec4 ${name}\\[${size}\\];`));
});

test('reduced motion holds the clouds and their light still', () => {
  const { storm, step } = scene();
  const first = step(0, true)!;
  const lights = [...first.cells];
  for (let i = 0; i < 30; i++) {
    storm.timeLeft -= 0.1;
    const view = step(0.1, true)!;
    assert.equal(view.turn, 0);
    assert.deepEqual([...view.cells], lights);
  }
});

test('the clouds part around the pointer and close again without it', () => {
  const { step } = scene();
  const over = { wx: 160, wz: 150, active: true };
  for (let i = 0; i < 60; i++) step(1 / 60, false, over);
  const { gap } = step(0, false, over)!;
  assert.ok(gap.open > 0.95);
  assert.deepEqual([gap.x, gap.y, gap.z], [160, 2, 150]);
  const camera = {
    // Looks along -z from 40 in front of the pointer's place.
    viewProj: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, -160, -2, 0, 190]),
    proj: new Float32Array([2, 0, 0, 0, 0, 3]),
    eye: new Float32Array([160, 2, 190]),
  } as unknown as CameraLike;
  const at = gapOnScreen(gap, camera, new Float32Array(4));
  assert.ok(Math.abs(at[0] - 0.5) < 1e-6 && Math.abs(at[1] - 0.5) < 1e-6);
  assert.ok(at[2] > 0.3 && at[2] < 0.7);
  for (let i = 0; i < 120; i++) step(1 / 60);
  assert.deepEqual([...gapOnScreen(step()!.gap, camera, new Float32Array(4))], [0, 0, 0, 0]);
});

test('a struggling or low-quality picture marches fewer steps', () => {
  const steps = (quality: string, level: number) =>
    stormSteps({ graphics: { quality }, perfRelief: { level } } as unknown as RendererContext);
  assert.ok(steps('high', 0) > steps('high', 2) && steps('high', 2) > steps('high', 4));
  assert.ok(steps('low', 0) < steps('high', 0));
  assert.ok(steps('low', 4) >= 12);
});

test('without a storm, or without its shader, nothing is drawn', () => {
  const { ctx, step } = scene();
  let draws = 0;
  Object.assign(ctx, {
    gl: new Proxy({}, { get: (_, key) => (key === 'drawArrays' ? () => draws++ : () => undefined) }),
    programs: {},
    gbuffer: { rt0: 'c', rt1: 'n', rt2: 'e' },
    quad: { vao: 'q' },
    smokeNoise3D: 'noise',
    _stats: { drawCalls: 0, triangles: 0 },
    _syncCommonLightingUbo: () => true,
  });
  const camera = { proj: new Float32Array(16).fill(1), viewProj: new Float32Array(16) } as unknown as CameraLike;
  drawStorm(ctx, camera, 0);
  step();
  drawStorm(ctx, camera, 0);
  assert.equal(draws, 0);
  Object.assign(ctx.programs, { ionStorm: { _hasCommonLightingUbo: true, _uniforms: {} } });
  drawStorm(ctx, camera, 0);
  assert.equal(draws, 1);
});

test('a bolt is drawn from its cloud down to the strike', () => {
  const heights: number[] = [];
  const draw = (visible: boolean) => {
    heights.length = 0;
    drawCataclysm(
      ((...v: number[]) => heights.push(v[1], v[4], v[7], v[10])) as never,
      { view: new Float32Array(16), viewProj: new Float32Array(16), eye: new Float32Array([120, 48, 130]) } as never,
      { activeDisaster: null, lightningBolts: [bolt(1, 120, 90)] } as never,
      () => 0,
      () => true,
      () => visible,
      null,
      null,
      null,
      1,
      false,
      false
    );
    return heights;
  };
  assert.ok(draw(true).length > 0);
  assert.ok(Math.max(...heights) < 3 + HEAD_HEIGHT + 3, String(Math.max(...heights)));
  assert.ok(Math.min(...heights) < 4);
  assert.equal(draw(false).length, 0);
});

test('looking at a storm changes nothing in the match', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 7, enableAI: false });
  const d = sim.disasters as unknown as DisasterSystem;
  d.triggerDisaster('ion_storm', { skipCinematic: true });
  for (let t = 0; t < 1; t += SIM_DT) sim.step();
  const before = JSON.stringify(d.serialize());
  const ctx = { sampleTerrainHeight: () => 0, ignoreFog: true } as unknown as RendererContext;
  for (let i = 0; i < 30; i++) updateStorm(ctx, sim as unknown as RenderSimulationLike, 1 / 60, 0.5, false);
  assert.ok(stormOf(ctx)!.strength > 0);
  assert.equal(JSON.stringify(d.serialize()), before);
});
