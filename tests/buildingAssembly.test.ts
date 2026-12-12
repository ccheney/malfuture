import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import { computeCpuMeshBounds } from '../src/assets/buildings/primitives.js';
import {
  computeBuildingPartTransform,
  sampleBuildingDrive,
  shouldSkipBuildingPart,
  type BuildingPartTransform,
} from '../src/engine/render/buildingAnim.js';
import { animateAssembly } from '../src/engine/render/buildingAssembly.js';
import { BUILDINGS, FACTION_ORDER } from '../src/game/config.js';

const rest: BuildingPartTransform = { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, sx: 1, sy: 1, sz: 1 };
const mechanisms = {
  factory: ['gantryBridge', 'weldArmL', 'weldArmR', 'bayDoorL', 'bayDoorR', 'rolloutStrobe'],
  droidbay: ['podLift', 'fabArmL', 'fabArmR', 'musterGate'],
  helipad: ['liftDeck', 'umbilicalL', 'umbilicalR'],
};
const payload = { factory: 'workUnit', droidbay: 'workDroid', helipad: 'workAir' };
type Trainer = keyof typeof mechanisms;
const trainers = Object.keys(mechanisms) as Trainer[];

function pose(type: Trainer, role: string, tp: number, time = 10 * tp): BuildingPartTransform {
  const out = { ...rest };
  assert.ok(animateAssembly(role, type, tp, time, 4.11, out), role);
  return out;
}

test('assembly mechanisms park at idle and leave unrelated roles alone', () => {
  for (const type of trainers) {
    for (const role of mechanisms[type]) {
      assert.deepEqual(pose(type, role, 0), rest);
      if (role !== 'bayDoorL' && role !== 'bayDoorR' && role !== 'musterGate')
        assert.deepEqual(pose(type, role, 1), rest);
    }
    const out = { ...rest };
    assert.equal(animateAssembly('radar', type, 0.5, 10, 0, out), false);
    assert.deepEqual(out, rest);
  }
  assert.equal(animateAssembly('liftDeck', 'factory', 0.5, 10, 0, { ...rest }), false);
});

test('doors stay open at handoff and finish closing while the next order starts', () => {
  const renderer = {};
  for (const role of ['bayDoorL', 'bayDoorR', 'musterGate']) {
    const part = { role, vao: null, indexCount: 0 };
    const building = { type: role === 'musterGate' ? 'droidbay' : 'factory', trainProgress: 0.99 };
    const out = { ...rest };
    function opening(time: number): number {
      const drive = sampleBuildingDrive(renderer, building, null, time, false);
      computeBuildingPartTransform(part, building, null, time, true, out, drive);
      return Math.abs(out.tx) + out.ty;
    }
    const open = opening(1);
    building.trainProgress = 0.01;
    const closing = opening(1.1);
    assert.ok(closing > 0 && closing < open);
    assert.equal(opening(1.3), 0);
    assert.deepEqual(out, rest);
  }
});

test('only active, visible orders show a workpiece, including when production stalls at the population cap', () => {
  for (const type of trainers) {
    const part = { role: payload[type], vao: null, indexCount: 0 };
    const order = { type, trainProgress: 0.9 };
    assert.equal(shouldSkipBuildingPart(part, order, null, true), false);
    assert.equal(shouldSkipBuildingPart(part, order, null, false), true);
    for (const stop of [{ trainProgress: 1 }, { poweredOff: true }, { buildProgress: 0.4 }, { empTimer: 2 }]) {
      assert.equal(shouldSkipBuildingPart(part, { ...order, ...stop }, null, true), true);
    }
  }
});

test('sampling a complete job finds no transform jumps or singular scales', () => {
  const fields = Object.keys(rest) as (keyof BuildingPartTransform)[];
  for (const type of trainers) {
    for (const role of [...mechanisms[type], payload[type]]) {
      let previous = pose(type, role, 0);
      for (let i = 1; i <= 1000; i++) {
        const next = pose(type, role, i / 1000);
        assert.ok(next.sx > 0 && next.sy > 0 && next.sz > 0);
        for (const field of fields) {
          assert.ok(Math.abs(next[field] - previous[field]) < 0.04, `${role}.${field} jumped at ${i / 1000}`);
        }
        previous = next;
      }
    }
  }
});

test('ground workpieces stay on the apron until the spawned unit takes over', () => {
  const models = buildCpuModels().buildingsByFaction;
  for (const faction of FACTION_ORDER) {
    for (const type of ['factory', 'droidbay'] as const) {
      const { parts } = models[faction][type];
      const part = parts[payload[type]];
      const parentZ = part.parent ? (parts[part.parent].pivot?.[2] ?? 0) : 0;
      // The lift only translates vertically and the chassis levels out before handoff.
      const front = parentZ + (part.pivot?.[2] ?? 0) + computeCpuMeshBounds(part.mesh).maxZ;
      const travel = pose(type, payload[type], 1).tz;
      assert.ok(front + travel <= BUILDINGS[type].h, `${faction}.${type} overhangs the next tile`);
    }
  }
});

test('the bridge reverses for a second pass and the doors clear the full-width hull before rollout', () => {
  const bridge = (tp: number) => pose('factory', 'gantryBridge', tp).tz;
  assert.ok(bridge(0.2) < -0.7 && bridge(0.47) > 0.7 && bridge(0.71) < -0.7);
  for (const side of ['L', 'R']) {
    const arm = 'weldArm' + side;
    assert.notDeepEqual(pose('factory', arm, 0.5, 1), pose('factory', arm, 0.5, 2));
    assert.deepEqual(pose('factory', arm, 0.82), rest);
  }
  for (let i = 85; i <= 95; i++) {
    const tp = i / 100;
    const left = pose('factory', 'bayDoorL', tp);
    const right = pose('factory', 'bayDoorR', tp);
    assert.ok(right.tx > 1 && left.tx === -right.tx);
  }
  assert.ok(pose('factory', 'workUnit', 0.95).tz > 1);
});

test('droid indexes to each press in turn and faces the open muster gate before advancing', () => {
  for (const tp of [0.35, 0.58]) {
    const left = pose('droidbay', 'fabArmL', tp);
    const right = pose('droidbay', 'fabArmR', tp);
    const yaw = pose('droidbay', 'workDroid', tp).ry;
    assert.ok(tp < 0.5 ? yaw < 0 && left.rx > right.rx : yaw > 0 && right.rx > left.rx);
  }
  assert.equal(pose('droidbay', 'workDroid', 0.8).ry, 0);
  assert.ok(pose('droidbay', 'musterGate', 0.85).sy < 0.1);
  assert.ok(pose('droidbay', 'workDroid', 0.95).tz > 1.7);
});

test('aircraft lifts after disconnection and keeps climbing while the parent deck retracts', () => {
  assert.equal(pose('helipad', 'workAir', 0.8).ty, 0);
  assert.ok(pose('helipad', 'umbilicalL', 0.8).ry < 0);
  assert.ok(pose('helipad', 'umbilicalR', 0.8).ry > 0);
  let previous = 0;
  for (let i = 81; i <= 100; i++) {
    const tp = i / 100;
    const height = pose('helipad', 'liftDeck', tp).ty + pose('helipad', 'workAir', tp).ty;
    assert.ok(height > previous);
    previous = height;
  }
  assert.ok(previous > 2);
});
