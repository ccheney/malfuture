import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';
import { angleDiff } from '../src/engine/math.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { instancedBatchesMethods } from '../src/engine/render/instancedBatches.js';
import { renderGroundY, renderHitch, renderYaw } from '../src/engine/render/motion.js';
import { sampleJoints } from '../src/engine/render/poseSamples.js';
import { sampleUnitPose } from '../src/engine/render/unitAnim.js';
import { computeBuildingPartTransform, type BuildingPartTransform } from '../src/engine/render/buildingAnim.js';
import type { RendererContext } from '../src/engine/render/programsAndBuffers.js';

const bounds = { minX: 0, maxX: 100, minZ: 0, maxZ: 100 };
const floor = (x: number, z: number) => 0.17 * x + 0.07 * z;
const near = (value: number, expected: number) =>
  assert.ok(Math.abs(value - expected) < 0.00001, `${value} vs ${expected}`);

function scene() {
  const batch = { maxCount: 2, count: 0, vbo: {}, instData: new Float32Array(16) };
  const rig = {
    id: 12,
    hp: 100,
    team: 0,
    type: 'towrig',
    radius: 0.8,
    yaw: Math.PI / 2,
    prevYaw: Math.PI / 2,
    x: 24,
    prevX: 23.73,
    z: 20,
    prevZ: 20,
    y: floor(24, 20),
    towingTargetId: 15 as number | null,
    towingTargetKind: 'wreck',
  };
  const wreck = { id: 15, x: 22.2, z: 20, y: floor(22.2, 20) };
  let reveal = 100;
  const visible = (_: unknown, x: number) => x <= reveal;
  const ctx = {
    gl: { bindBuffer() {}, bufferData() {}, bufferSubData() {} },
    _debrisBatches: { unitWreck: batch, rubbleMound: null },
    _getUnitModel: () => ({ parts: [] }),
    _getEntityTeamColors: () => ({}),
    _isFriendlyTeam: (_: unknown, team: number) => team === 0,
    _isWorldVisible: visible,
    sampleTerrainHeight: floor,
  } as unknown as RendererContext;
  const wave = new Wave2Renderer(null, { renderer: ctx, isVisible: visible, isExplored: () => false });
  wave._computeCullBounds = () => bounds;
  const lines: number[][] = [];
  wave._pushBeamRibbon = (x, y, z, tx, ty, tz) => {
    lines.push([x, y, z, tx, ty, tz]);
  };
  wave._pushFxQuadRaw = () => {};
  const sim = { localTeam: 0, tick: 10, map: {}, units: [rig], wreckage: [wreck], buildings: [] };
  function draw(alpha: number) {
    lines.length = 0;
    instancedBatchesMethods._updateDebrisBatches.call(ctx, sim, bounds, alpha);
    const item = entityPassMethods._buildRenderables.call(ctx, sim, 1, alpha)[0];
    wave._buildCompositeFxGeometry(sim, null, 1, null, alpha);
    return item;
  }
  return {
    draw,
    lines,
    sim,
    rig,
    wreck,
    batch,
    setFog: (x: number) => {
      reveal = x;
    },
  };
}

test('a fixed camera sees the chassis, hitch, cable and wreck cross a slope together at 120 Hz', () => {
  const { draw, lines, sim, rig, wreck, batch } = scene();
  let last: number | undefined;
  for (let tick = 0; tick < 8; tick++) {
    sim.tick++;
    rig.prevX = rig.x;
    rig.x += 0.27;
    rig.y = floor(rig.x, rig.z);
    wreck.x = rig.x - 1.8;
    wreck.y = floor(wreck.x, wreck.z);
    const snapshot = structuredClone(sim);
    for (let frame = 0; frame < 6; frame++) {
      const item = draw(frame / 6);
      const x = rig.prevX + 0.045 * frame;
      near(item.wx, x);
      near(item.wy, floor(x, rig.z));
      assert.equal(batch.count, 1);
      const [wx, wy, wz] = batch.instData;
      near(wx, x - 1.8);
      near(wy, floor(wx, wz));
      if (last !== undefined) near(wx - last, 0.045);
      last = wx;
      assert.equal(lines.length, 2);
      for (const [sx, sy, sz, tx, ty, tz] of lines) {
        near(sx, item.wx - rig.radius * 0.85);
        near(sy, item.wy + 0.75);
        near(sz, item.wz);
        near(tx, wx);
        near(ty, wy + 0.55);
        near(tz, wz);
      }
    }
    assert.deepEqual(sim, snapshot);
  }
  rig.towingTargetId = null;
  draw(0);
  near(batch.instData[0], wreck.x);
  assert.equal(lines.length, 0);
});

test('a tow swings through the short turn and cannot give away a hidden truck', () => {
  const { rig, draw, batch, setFog, lines } = scene();
  rig.prevYaw = Math.PI - 0.18;
  rig.yaw = -Math.PI + 0.18;
  const p = renderHitch(rig, 0.5);
  near(p.x, (rig.prevX + rig.x) / 2);
  near(p.z, rig.z + 1.8);
  rig.team = 1;
  setFog(rig.x - 0.02);
  assert.equal(draw(0.5), undefined);
  assert.equal(lines.length, 0);
  near(batch.instData[0], 22.2);
  setFog(100);
  draw(0.5);
  near(batch.instData[0], p.x);
  near(batch.instData[2], p.z);
  setFog(23);
  draw(0.5);
  assert.equal(lines.length, 0);
  near(batch.instData[0], 22.2);
});

test('ground lift is applied once, and stationary authored height survives', () => {
  const u = { x: 8, z: 8, prevX: 7, prevZ: 8, y: 5, maglev: true, hoverOffset: 0.6 };
  near(renderGroundY(u, 7.5, 8, 2), 2.6);
  near(
    renderGroundY(u, 7.5, 8, 2, () => 3),
    3.6
  );
  near(renderGroundY({ ...u, prevX: 8 }, 8, 8, 2), 5);
});

test('the turret stays aimed in world space as its parent turns across the angle seam', () => {
  const view = { ignoreFog: false };
  const sim = { time: 2, localTeam: 0 };
  const u = { type: 'tank', prevYaw: 3.05, yaw: 3.05, turretYaw: 3.02, recoil: 1, hitFlash: 1 };
  sampleJoints(view, sim, u, false, 1);
  sim.time += SIM_DT;
  u.yaw = -2.7;
  u.turretYaw = -3.04;
  u.recoil = 0.4;
  u.hitFlash = 0.7;
  for (let i = 0; i < 6; i++) {
    const alpha = i / 6;
    const body = renderYaw(u, alpha);
    const joints = sampleJoints(view, sim, u, false, alpha);
    const pose = sampleUnitPose(view, u, sim.time + i / 120, 20, 20, 1, 3, 'moving', false, body, joints.turretYaw);
    near(angleDiff(3.02, body + pose.aim), angleDiff(3.02, u.turretYaw) * alpha);
    near(joints.recoil!, 1 - alpha * 0.6);
    near(joints.hitFlash!, 1 - alpha * 0.3);
  }
  sim.time -= 1;
  near(sampleJoints(view, sim, u, false, 0).turretYaw!, u.turretYaw);
  sim.localTeam = 1;
  sim.time += SIM_DT;
  u.turretYaw = 0.4;
  near(sampleJoints(view, sim, u, false, 0).turretYaw!, 0.4);
});

test('building elevation, gates and mounts share a sample across shadow and colour passes', () => {
  const view = { ignoreFog: false };
  const sim = { tick: 8 };
  const b = { type: 'turret', buildProgress: 1, gateOpen: 0, turretYaw: 0, yaw: 0 };
  sampleJoints(view, sim, b, true, 1);
  sim.tick++;
  b.turretYaw = 0.6;
  b.gateOpen = 0.12;
  for (const t of [0, 0.25, 0.5, 0.5, 0.75, 1]) {
    const joints = sampleJoints(view, sim, b, true, t);
    const transform = {} as BuildingPartTransform;
    computeBuildingPartTransform(
      { role: 'turret', vao: null, indexCount: 0 },
      b,
      sim,
      1,
      true,
      transform,
      undefined,
      joints
    );
    near(transform.ry, 0.6 * t);
    near(joints.gateOpen!, 0.12 * t);
  }
  const site = { buildProgress: 0.5 };
  sampleJoints(view, sim, site, true, 1);
  sim.tick++;
  site.buildProgress = 0.6;
  near(sampleJoints(view, sim, site, true, 0.5).buildProgress!, 0.55);
});

test('a guest samples wheel speed from the playout clock, ignoring uneven packet arrivals', () => {
  const wave = new Wave2Renderer(null);
  const unit = { id: 3, team: 0, type: 'tank', x: 6, z: 9, yaw: 0 };
  const sim = { tick: 30, time: 1.2, units: [unit], isNetClient: true };
  for (let i = 0; i <= 48; i++) {
    if (i % 12 === 0) sim.tick += 2;
    sim.time += 1 / 120;
    unit.z += 0.05;
    wave.update(sim, sim.time, 1 / 120);
    if (i) near(wave._unitMotion.get(3)!.speed, 6);
  }
  sim.time = 0.5;
  unit.z = 3;
  wave.update(sim, sim.time, 1 / 120);
  near(wave._unitMotion.get(3)!.speed, 0);
  near(wave._unitMotion.get(3)!.pitch, 0);
});
