import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { buildLaunchingRocket, updateStarshipMissionKinematics } from '../src/game/sim/buildingsAndPowers.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { fxPrimitivesMethods } from '../src/engine/render/fxPrimitives.js';
import { burnupPose, launchPose, satellitePose } from '../src/engine/render/orbitalMotion.js';
import { snapshotDelay } from '../src/engine/render/motion.js';
import { sampleJoints } from '../src/engine/render/poseSamples.js';
import type { RendererContext } from '../src/engine/render/programsAndBuffers.js';

const camera = {} as Parameters<RendererContext['_pushOrbitalLaunchAndBurnupFx']>[1];

test('launch stages and exhaust share the flight trajectory without advancing the mission', () => {
  const rocket = buildLaunchingRocket(23, 45, 0, 86, 2, 120);
  rocket.age = 2.2;
  updateStarshipMissionKinematics(rocket, true);
  const sim = { time: 12, orbitalSats: [{ active: false, x: 0, z: 0, launchingRockets: [rocket] }] };
  const before = structuredClone(sim);
  const plumes: number[][] = [];
  const ctx = {
    ignoreFog: true,
    modelLibrary: { ambient: { orbital_booster: { parts: [] }, orbital_starship: { parts: [] } } },
    _getEntityTeamColors: () => ({}),
    _isFriendlyTeam: () => true,
    sampleTerrainHeight: () => 2,
    _randP: () => 1,
    _pushFxQuadRaw() {},
    _pushBillboardQuad() {},
    _pushTaperedBeam: (x: number, y: number, z: number) => plumes.push([x, y, z]),
  } as unknown as RendererContext;
  let lastHeight = 0;
  for (let frame = 0; frame <= 6; frame++) {
    const alpha = frame / 6;
    const t = sim.time - (1 - alpha) * SIM_DT;
    const [booster, ship] = entityPassMethods._buildRenderables.call(ctx, sim, t, alpha);
    plumes.length = 0;
    fxPrimitivesMethods._pushOrbitalLaunchAndBurnupFx.call(ctx, sim, camera, t, alpha);
    assert.ok(booster.wy > lastHeight && ship.wy > booster.wy);
    lastHeight = booster.wy;
    assert.deepEqual(plumes[0], [booster.wx, booster.wy, booster.wz]);
    assert.deepEqual(plumes[1], plumes[0]);
  }
  assert.equal(lastHeight, rocket.booster.y);
  assert.deepEqual(sim, before);
  const preview = { ...rocket, storyScale: 0.5 };
  assert.equal(launchPose(preview, SIM_DT), preview);
});

test('the orbital sweep uses the precise lane position between quantized guest updates', () => {
  const sat = { x: 120.6, z: 70, startX: 20, endX: 420, startZ: 70, endZ: 70, passDuration: 40, progress: 0.25 };
  const before = satellitePose(sat, snapshotDelay({ isNetClient: true, tick: 100, time: 4.945 }, 1));
  sat.x += 0.5;
  const after = satellitePose(sat, snapshotDelay({ isNetClient: true, tick: 101, time: 4.955 }, 1));
  assert.ok(Math.abs(after.x - before.x - 0.1) < 1e-8);
  const body = { x: 100, y: 30, z: 65, vx: 15, vy: -5, vz: 10, age: 0.5 };
  assert.deepEqual(burnupPose(body, 0.05), { ...body, x: 99.25, y: 30.25, z: 64.5, age: 0.45 });
});

test('the radar sweep and satellite contact track the same visible unit across a fog edge', () => {
  const seen: number[] = [];
  const ctx = {
    _isFriendlyTeam: () => false,
    _isWorldVisible: (_sim: unknown, x: number) => x < 14,
    sampleTerrainHeight: () => 0,
    _pushBillboardQuad: (x: number) => seen.push(x),
    _pushFxQuadRaw() {},
  } as unknown as RendererContext;
  const target = { id: 2, team: 1, hp: 10, prevX: 10, x: 12, z: 10 };
  const sim = { localTeam: 0, units: [target] };
  function scan() {
    seen.length = 0;
    fxPrimitivesMethods._pushRadarContactPings.call(ctx, sim, 8, 10, 20, 0, camera, 1, false, 0.25);
    fxPrimitivesMethods._pushOrbitalContactPings.call(ctx, sim, 8, 10, 1, 0, 20, 20, 0, camera, 0.25);
    return seen;
  }
  assert.deepEqual(scan(), [10.5, 10.5, 10.5]);
  target.x = 14;
  assert.deepEqual(scan(), []);
  target.prevX = 16;
  target.x = 12;
  assert.deepEqual(scan(), []);
});

test('the launchpad crane follows progress and restarts cleanly on a new assembly', () => {
  const ctx = { ignoreFog: false },
    sim = { tick: 1 },
    pad = { rocketProgress: 0.56 };
  sampleJoints(ctx, sim, pad, true, 1);
  pad.rocketProgress = 0.6;
  sim.tick++;
  assert.ok(Math.abs(sampleJoints(ctx, sim, pad, true, 0.75).rocketProgress! - 0.59) < 1e-6);
  pad.rocketProgress = 0;
  sim.tick++;
  assert.equal(sampleJoints(ctx, sim, pad, true, 0.01).rocketProgress, 0);
});
