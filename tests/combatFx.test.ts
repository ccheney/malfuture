import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { COMBAT_FX, drawProjectiles, drawBeams } from '../src/engine/render/combatFx.js';
import type { RendererContext, CameraLike } from '../src/engine/render/programsAndBuffers.js';

function capture() {
  const beams: number[][] = [];
  const lights: number[][] = [];
  const marks: number[] = [];
  const ctx = {
    _isFriendlyTeam: () => true,
    _isWorldVisible: () => true,
    sampleTerrainHeight: () => 0,
    _pushTaperedBeam: (...args: number[]) => beams.push(args),
    _pushBillboardQuad: (...args: number[]) => lights.push(args),
    _pushFxQuadRaw: (...args: number[]) => {
      if (args[17] === COMBAT_FX.arc) {
        beams.push([
          (args[0] + args[3]) / 2,
          (args[1] + args[4]) / 2,
          (args[2] + args[5]) / 2,
          (args[6] + args[9]) / 2,
          (args[7] + args[10]) / 2,
          (args[8] + args[11]) / 2,
          args[0],
          args[1],
          args[2],
          args[9],
          args[10],
          args[11],
          args[17],
        ]);
      } else marks.push(args[17]);
    },
  } as unknown as RendererContext;
  return { ctx, beams, lights, marks };
}

const bounds = { minX: 0, maxX: 200, minZ: 0, maxZ: 200 };
const camera = { view: new Float32Array([1, 0, 0, 0, 0, 0.8, 0.6, 0, 0, -0.6, 0.8, 0, 0, 0, 0, 1]) } as CameraLike;
test('Combat wakes meet the interpolated projectile, stop at the muzzle and preserve the input', () => {
  const cases = { tracer: 60, missile: 61, flame: 63, chem: 64, emp: 65, shell: 68, mortar: 68, artillery: 68 };
  for (const [type, mode] of Object.entries(cases)) {
    const { ctx, beams, lights, marks } = capture();
    const shot = Object.freeze({
      type,
      startX: 20,
      startY: 1,
      startZ: 10,
      prevX: 25,
      prevY: 3,
      prevZ: 10,
      x: 27,
      y: 4,
      z: 10,
      tx: 35,
      ty: 1,
      tz: 10,
      progress: 0.45,
      duration: 0.8,
      splash: 2.7,
    });
    drawProjectiles.call(ctx, { projectiles: [shot] }, camera, 1.4, 0.5, bounds);
    assert.ok(beams.length);
    assert.equal(beams[0][12], mode, type);
    assert.deepEqual(beams[0].slice(3, 6), [26, 3.5, 10]);
    assert.ok(beams.every((b) => b[0] >= 20 && b.slice(0, 8).every(Number.isFinite)));
    assert.ok(lights.some((b) => b[0] === 26));
    if (mode === 68) {
      assert.deepEqual(marks, [COMBAT_FX.warning, COMBAT_FX.warning]);
      assert.ok(beams.length > 1);
      for (let i = 1; i < beams.length; i++)
        assert.deepEqual(beams[i - 1].slice(6, 9), beams[i].slice(9, 12), 'ribbon joints are seamless');
    }
  }
});

test('Fog clips energy beams and suppresses hidden terminals and projectiles', () => {
  for (const kind of ['rail', 'prism']) {
    const { ctx, beams, lights } = capture();
    const scene = {
      beams: [{ kind, x0: 10, y0: 2, z0: 6, x1: 32, y1: 0.9, z1: 6, life: 0.23, maxLife: 0.3 }],
      projectiles: [{ type: 'flame', x: 30, z: 6 }],
    };
    ctx._isWorldVisible = (_scene, x) => x < 20;
    drawBeams.call(ctx, scene, camera, 0.3);
    drawProjectiles.call(ctx, scene, camera, 0.3, 1, bounds);
    assert.equal(beams.length, 1);
    assert.equal(beams[0][12], kind === 'rail' ? COMBAT_FX.rail : COMBAT_FX.prism);
    assert.ok(beams[0][3] < 20);
    assert.equal(lights.length, 1);
    assert.equal(lights[0][0], 10);
  }
});
