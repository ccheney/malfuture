import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MaglevPose } from '../src/engine/render/maglevPose.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { sampleClosedPath, WorldMechanics, type WorldMechanicsSimLike } from '../src/game/worldMechanics.js';

function railLoop() {
  return new WorldMechanics({ map: { waystations: [] } } as WorldMechanicsSimLike);
}

test('engine and both coaches move in six equal substeps through the loop seam and bends', () => {
  const { train, spline } = railLoop().maglev;
  assert.ok(spline);
  const pose = new MaglevPose();
  let previous: { x: number; z: number; yaw: number }[] | undefined;
  const step = 14.5 * SIM_DT;
  for (let tick = -20; tick <= 25; tick++) {
    const start = tick * step;
    const before = sampleClosedPath(spline, start);
    const end = (start + step + spline.totalLen) % spline.totalLen;
    Object.assign(train, sampleClosedPath(spline, end), {
      prevX: before.x,
      prevZ: before.z,
      arcDist: end,
      cars: [sampleClosedPath(spline, end - 4.8), sampleClosedPath(spline, end - 9.6)],
    });
    const snapshot = structuredClone(train);
    for (let frame = 0; frame < 6; frame++) {
      const alpha = frame / 6;
      const { lead, cars } = pose.sample(train, spline, alpha);
      const vehicles = [lead, ...cars];
      for (const [i, body] of vehicles.entries()) {
        const expected = sampleClosedPath(spline, start + step * alpha - i * 4.8);
        assert.ok(Math.hypot(body.x - expected.x, body.z - expected.z) < 1e-6);
        if (!previous) continue;
        const last = previous[i];
        const turn = body.yaw - last.yaw;
        assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.04);
      }
      previous = vehicles.map((v) => ({ ...v }));
    }
    assert.deepEqual(train, snapshot, 'rendering must leave simulation state untouched');
  }
});

test('a derailed train stays where it stopped across repeated interpolation cycles', () => {
  const world = railLoop();
  const { train, spline } = world.maglev;
  const pose = new MaglevPose();
  world._updateMaglev(SIM_DT);
  assert.notEqual(train.prevX, train.x);
  world.damageTrain(train.hp + 1);
  assert.equal(train.state, 'derailed');
  const stopped = structuredClone(pose.sample(train, spline, 1).lead);
  for (let tick = 0; tick < 4; tick++) {
    world._updateMaglev(SIM_DT);
    for (const alpha of [0, 0.15, 0.5, 0.85, 1]) {
      assert.deepEqual(pose.sample(train, spline, alpha).lead, stopped);
    }
  }
});

test('a guest can interpolate across several ticks using only the lead snapshot', () => {
  const host = railLoop();
  const guest = railLoop();
  for (let i = 0; i < 6; i++) host._updateMaglev(SIM_DT);
  guest.applyNet(host.packNet());
  const { train, spline } = guest.maglev;
  const pose = new MaglevPose();
  assert.ok(spline && train.arcDist && train.arcDist > 4);
  const expected = sampleClosedPath(spline, train.arcDist * 0.5 - 9.6);
  const halfway = pose.sample(train, spline, 0.5).cars[1];
  assert.ok(Math.hypot(expected.x - halfway.x, expected.z - halfway.z) < 1e-6);
});

test('guest frames advance through the buffered interval without moving the authoritative train', () => {
  const guest = new Simulation({ mapId: 'maglev_ringline', enableAI: false, isNetClient: true });
  const world = guest.worldMechanics as unknown as WorldMechanics;
  const { train, spline } = world.maglev;
  assert.ok(spline);
  const base = guest.packNetSnapshot();
  const frame = (offset: number, distance: number) => {
    const { x, z, yaw } = sampleClosedPath(spline, distance);
    const maglevTrain = [x, train.y, z, yaw, 'running', train.hp, 3];
    return {
      snap: { ...base, worldMechanics: { maglevTrain } },
      simTime: offset,
      serverTime: offset * 1000,
      arrivalMs: offset * 1000,
      netSeq: offset === 0 ? 1 : 2,
    };
  };
  const buffer = [frame(0, -0.75), frame(0.1, 0.75)];
  const snapshot = structuredClone(train);
  const pose = new MaglevPose();
  guest.time = 0;
  for (let i = 0; i < 5; i++) {
    guest.stepNetClient(1 / 120, buffer);
    const expected = sampleClosedPath(spline, -0.75 + guest.time * 15);
    const { lead } = pose.sample(train, spline, 0);
    assert.ok(Math.hypot(lead.x - expected.x, lead.z - expected.z) < 1e-6);
  }
  assert.deepEqual(train, snapshot);
  guest.stepNetClient(1 / 120, []);
  const { lead } = pose.sample(train, spline, 1);
  assert.ok(Math.hypot(lead.x - train.x, lead.z - train.z) < 1e-6);
});
