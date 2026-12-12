import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import {
  computeBuildingPartTransform,
  sampleBuildingDrive,
  shouldSkipBuildingPart,
} from '../src/engine/render/buildingAnim.js';
import { drawBuildingWork } from '../src/engine/render/buildingWorkFx.js';
import { collectHeroSmokeColumns } from '../src/engine/render/fxPass.js';
import { Mat4 } from '../src/engine/math.js';
import type {
  CameraLike,
  ModelPartLike,
  RenderableItem,
  RendererContext,
  RenderSimulationLike,
} from '../src/engine/render/programsAndBuffers.js';
import { armHeightForCarriage, CARRIAGE, LAUNCHPAD_STACK } from '../src/game/launchpadStack.js';

const part = (role: string): ModelPartLike => ({ role, vao: null, indexCount: 3 });
const rest = { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, sx: 1, sy: 1, sz: 1 };

test('replacement mechanisms and roof-mounted equipment follow the floor that supports them', () => {
  for (let tier = 1; tier <= 4; tier++) {
    const b = { type: 'yard', yardTier: tier };
    for (let stage = 1; stage <= 4; stage++) {
      assert.equal(shouldSkipBuildingPart(part('driveFloat' + stage), b, null, true), tier !== stage);
      assert.equal(shouldSkipBuildingPart(part('onlyTier' + stage), b, null, false), tier !== stage);
    }
    const antenna = { ...part('radar'), minTier: 2, maxTier: 3 };
    assert.equal(shouldSkipBuildingPart(antenna, b, null, true), tier === 1 || tier === 4);
  }
  const clock = { ...rest };
  for (const offset of Object.values(CARRIAGE)) {
    const carriage = { ...part('catchCarriage'), pivot: [0, LAUNCHPAD_STACK.carriagePivotY, 0] };
    computeBuildingPartTransform(carriage, { type: 'launchpad', catchCarriageY: offset }, null, 2, true, clock);
    assert.ok(Math.abs(clock.ty + carriage.pivot[1] - armHeightForCarriage(offset)) < 1e-5);
  }
});

test('drive changes speed without jumping phase, and independent views never share its clock', () => {
  const view = {};
  const t = 6800;
  const b = { type: 'refinery', id: 18, processingActive: false };
  const drive = sampleBuildingDrive(view, b, null, t, false);
  b.processingActive = true;
  sampleBuildingDrive(view, b, null, t + 1 / 60, false);
  assert.ok(drive.phase > 0 && drive.phase < 5.21 / 60);
  assert.ok(drive.load > 0 && drive.load < 1);
  const sameFrame = { ...drive };
  sampleBuildingDrive(view, b, null, drive.time, false);
  assert.deepEqual(drive, sameFrame);
  sampleBuildingDrive(view, b, null, t + 0.18, true);
  assert.equal(drive.phase, sameFrame.phase);
  const other = sampleBuildingDrive({}, b, null, t + 0.18, false);
  assert.equal(other.phase, 0);
  assert.equal(other.load, 1);
  const out = { ...rest };
  computeBuildingPartTransform(part('driveWheel'), b, null, drive.time, true, out, drive);
  const positive = out.rx;
  computeBuildingPartTransform(part('driveWheelReverse'), b, null, drive.time, true, out, drive);
  assert.equal(out.rx, -positive);
  const privateSim = {
    get teams(): never {
      throw new Error('read hidden production');
    },
  };
  computeBuildingPartTransform(part('drivePiston'), b, privateSim, drive.time, false, out, drive);
  assert.deepEqual(out, rest);
});

test('native stack emissions agree between the host queue and a guest and stop when offline or out of vision', () => {
  const library = buildCpuModels();
  const entity = { type: 'factory', team: 0, hp: 100, x: 40, z: 70, faction: 'ironbloom', buildProgress: 1 };
  const host = { buildings: [entity], teams: [{ queues: { vehicle: [{ type: 'tank', progress: 4, buildTime: 8 }] } }] };
  const columns = (sim: RenderSimulationLike, visible = true) =>
    collectHeroSmokeColumns(sim, [], null, null, null, () => visible, null, null, library);
  const plumes = columns(host);
  assert.ok(plumes.length > 0);
  assert.deepEqual(plumes, columns({ buildings: [{ ...entity, trainProgress: 0.5 }] }));
  assert.equal(columns(host, false).length, 0);
  assert.equal(columns({ buildings: [entity] }).length, 0);
  assert.equal(columns({ buildings: [{ ...entity, type: 'power', poweredOff: true }] }).length, 0);
  assert.equal(columns({ buildings: [{ ...entity, type: 'power' }] }).length, 2);
});

test('welding follows the actual tool matrices and cannot emit from fog memories, damaged fragments or idle bays', () => {
  const source = Mat4.identity(new Float32Array(16));
  source[12] = 42;
  const parts = [part('workUnit'), part('weldArmL'), part('weldArmR')];
  const fixture = {
    entity: { type: 'factory', trainProgress: 0.44, id: 12 },
    isBuilding: true,
    inCamera: true,
    buildProgress: 1,
    liveTelemetryAllowed: true,
    _matsReady: true,
    model: { parts },
    _partMats: [Mat4.identity(new Float32Array(16)), source, null],
  } as RenderableItem;
  const beams: number[] = [];
  const ctx = {
    _drawListBuf: [fixture],
    _pushTaperedBeam: (x: number) => {
      beams.push(x);
    },
    _pushBillboardQuad: () => {},
  } as unknown as RendererContext;
  const camera = {} as CameraLike;
  drawBuildingWork(ctx, camera, null, 1);
  assert.equal(beams[0], 42);
  assert.ok(beams.length > 1);
  beams.length = 0;
  for (const disabled of [
    { liveTelemetryAllowed: false },
    { inCamera: false },
    { fractureAge: 1 },
    { buildProgress: 0.35 },
    { entity: { ...fixture.entity, trainProgress: 0 } },
    { entity: { ...fixture.entity, empTimer: 1 } },
  ]) {
    ctx._drawListBuf = [{ ...fixture, ...disabled }];
    drawBuildingWork(ctx, camera, null, 2);
  }
  assert.equal(beams.length, 0);
});
