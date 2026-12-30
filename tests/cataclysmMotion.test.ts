import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { resolveDisasterCameraTakeover } from '../src/engine/disasterCamera.js';
import { drawCataclysm } from '../src/engine/render/cataclysmFx.js';
import { drawDisasterMeshes, entryPose, hullPoint, type DisasterView } from '../src/engine/render/cataclysmMeshes.js';
import { freighterPose, sampleDisasterView } from '../src/engine/render/cataclysmMotion.js';
import { snapshotDelay } from '../src/engine/render/motion.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { disastersOf } from './simBatchHelpers.js';

const ground = () => 0;
const visible = () => true;

function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-7, `${a} differs from ${b}`);
}

function firstMesh(view: DisasterView, key: string) {
  const positions: number[][] = [];
  drawDisasterMeshes(
    view,
    (name, x, y, z) => {
      if (name === key) positions.push([x, y, z]);
    },
    ground,
    false,
    0,
    null
  );
  assert.ok(positions.length);
  return positions[0];
}

// Mode 84 is the plume. Average the corners of its narrow end at the ship or rock.
function trailHead(view: DisasterView) {
  const heads: number[][] = [];
  drawCataclysm(
    (...p) => {
      if (p[15] === 84) heads.push([(p[6] + p[9]) / 2, (p[7] + p[10]) / 2, (p[8] + p[11]) / 2]);
    },
    null,
    view,
    ground,
    visible,
    visible,
    null,
    null,
    null,
    0,
    false,
    false
  );
  assert.ok(heads.length);
  return heads[0];
}

test('120 Hz orbital hull, engine plume and both camera modes sample the same fall', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 522 });
  const d = disastersOf(sim);
  d.triggerDisaster('orbital_crash', { skipWarning: true, wx: 193, wz: 152 });
  d.update(2.45);
  const start = d.getVisualState().freighterPos!;
  d.update(SIM_DT);
  const source = d.getVisualState();
  const before = JSON.stringify([source, d.packNet()]);
  const siege = { activeDisaster: d.activeDisaster };
  const samples = [];
  for (let frame = 0; frame <= 6; frame++) {
    const alpha = frame / 6;
    const view = sampleDisasterView(source, snapshotDelay(sim, alpha));
    const pose = view.freighterPos!;
    if (!frame) {
      close(pose.x, start.x);
      close(pose.y, start.y);
      close(pose.z, start.z);
      close(pose.roll!, start.roll!);
    }
    for (const scenario of [d, siege]) {
      const camera = resolveDisasterCameraTakeover(scenario, { alpha });
      assert.ok(camera);
      assert.deepEqual(camera.flight, pose);
    }
    const model = firstMesh(view, 'orbital_freighter');
    close(model[0], pose.x);
    close(model[2], pose.z);
    const nozzle = hullPoint(entryPose(pose, ground, false), -1.01, -0.04, -7.54);
    const plume = trailHead(view);
    close(plume[0], nozzle.x);
    close(plume[1], nozzle.y);
    close(plume[2], nozzle.z);
    samples.push(pose.y);
  }
  assert.equal(new Set(samples).size, 7);
  assert.equal(JSON.stringify([source, d.packNet()]), before);
});

test('meteor and trail move continuously toward a common impact point', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 522 });
  const d = disastersOf(sim);
  d.triggerDisaster('meteor_shower', { wx: 193, wz: 152, duration: 20 });
  d.update(4.95);
  const source = d.getVisualState();
  const timeLeft = source.activeDisaster!.timeLeft;
  let previous = Infinity;
  for (let i = 0; i <= 6; i++) {
    const view = sampleDisasterView(source, snapshotDelay(sim, i / 6));
    const rock = firstMesh(view, 'falling_slag');
    const plume = trailHead(view);
    for (let j = 0; j < 3; j++) close(rock[j], plume[j]);
    assert.ok(rock[1] < previous);
    if (i) assert.ok(previous - rock[1] < 0.75);
    previous = rock[1];
  }
  assert.equal(source.activeDisaster!.timeLeft, timeLeft);
});

test('guest playout limits rewind to the current event and an explicit preview pose stays intact', () => {
  const delay = snapshotDelay({ isNetClient: true, tick: 100, time: 4.875 }, 1);
  assert.equal(delay, 0.125);
  const preview = { x: 1, y: 2, z: 3, progress: 0.1 };
  assert.equal(freighterPose(preview, delay), preview);
  assert.equal(freighterPose(null, delay), null);
  const entering = { ...preview, progress: 0.01, dirX: 20, dirY: -20, dirZ: 3 };
  assert.equal(freighterPose(entering, delay).progress, 0);
  assert.equal(freighterPose(entering, 0), entering);
});
