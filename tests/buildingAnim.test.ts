import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  computeBuildingPartTransform,
  getBuildingTrainProgress,
  getEffectiveBuildingTier,
  shouldSkipBuildingPart,
  type BuildingPartTransform,
} from '../src/engine/render/buildingAnim.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { collectHeroSmokeColumns } from '../src/engine/render/fxPass.js';
import type {
  ModelPartLike,
  RenderEntityData,
  RenderSimulationLike,
  RendererContext,
} from '../src/engine/render/programsAndBuffers.js';
import { Mat4 } from '../src/engine/math.js';
import { MeshBuilder, VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { buildCpuModels, type MaterialDef } from '../src/assets/models.js';
import { enhanceBuildingsForWave4Scale } from '../src/assets/buildingScaleWave4.js';
import { BUILDINGS, FACTION_ORDER } from '../src/game/config.js';
import {
  NATIVE_PAD_H,
  NATIVE_TILE_SIZE,
  addArticulatedArm,
  addBaseApron,
  addBioSac,
  addDockRamp,
  addFlangedStack,
  addGantryFrame,
  addHazardStripes,
  addHoloRingAssembly,
  addMicroDroneMesh,
  addPipeRun,
  addRibbedArch,
  addSlopedBunker,
  addTrussTower,
  addUpgradeScaffold,
  addWallConnectors,
  addWindowBank,
  computeCpuMeshBounds,
  makeNativeModel,
  type ApronStyle,
} from '../src/assets/buildings/primitives.js';

function part(role: string, pivot: [number, number, number] = [0, 0, 0], parent: string | null = null): ModelPartLike {
  return { vao: null, indexCount: 0, role, pivot, parent };
}

function makeTransform(): BuildingPartTransform {
  return { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, sx: 1, sy: 1, sz: 1 };
}

test('multi-tier visibility gates across yard T1-T4, refinery/extractor T1-T3, silo T1-T2, wall T1-T3, wonder S1-S3, and upgradeRig', () => {
  // Yard T1..T4
  for (let t = 1; t <= 4; t++) {
    const yard: RenderEntityData = { type: 'yard', yardTier: t };
    assert.equal(getEffectiveBuildingTier(yard), t);
    assert.equal(shouldSkipBuildingPart(part('onlyTier1'), yard, null, true), t >= 2);
    assert.equal(shouldSkipBuildingPart(part('onlyTier2'), yard, null, true), t !== 2);
    assert.equal(shouldSkipBuildingPart(part('tier2'), yard, null, true), t < 2);
    assert.equal(shouldSkipBuildingPart(part('tier3'), yard, null, true), t < 3);
    assert.equal(shouldSkipBuildingPart(part('tier4'), yard, null, true), t < 4);
  }

  // Refinery & Extractor clamp to 1..3
  assert.equal(getEffectiveBuildingTier({ type: 'refinery', yardTier: 4 }), 3);
  assert.equal(shouldSkipBuildingPart(part('tier3'), { type: 'refinery', yardTier: 3 }, null, true), false);
  assert.equal(shouldSkipBuildingPart(part('tier4'), { type: 'refinery', yardTier: 4 }, null, true), true);
  assert.equal(getEffectiveBuildingTier({ type: 'extractor', yardTier: 2 }), 2);
  assert.equal(shouldSkipBuildingPart(part('onlyTier2'), { type: 'extractor', yardTier: 2 }, null, true), false);

  // Silo & AlloySilo clamp to 1..2
  assert.equal(getEffectiveBuildingTier({ type: 'silo', yardTier: 3 }), 2);
  assert.equal(shouldSkipBuildingPart(part('tier2'), { type: 'silo', yardTier: 2 }, null, true), false);
  assert.equal(shouldSkipBuildingPart(part('tier3'), { type: 'alloysilo', yardTier: 3 }, null, true), true);

  // Walls clamp to 1..3 & honor wallMask bits 1,2,4,8
  const wall: RenderEntityData = { type: 'wall', wallTier: 2, wallMask: 1 | 4 };
  assert.equal(getEffectiveBuildingTier(wall), 2);
  assert.equal(shouldSkipBuildingPart(part('connN'), wall, null, true), false);
  assert.equal(shouldSkipBuildingPart(part('connE'), wall, null, true), true);
  assert.equal(shouldSkipBuildingPart(part('connS'), wall, null, true), false);
  assert.equal(shouldSkipBuildingPart(part('connW'), wall, null, true), true);
  assert.equal(shouldSkipBuildingPart(part('tier2'), wall, null, true), false);
  assert.equal(shouldSkipBuildingPart(part('tier3'), wall, null, true), true);

  // Wonder stages 1..3 (supports both wonderStage and legacy stage)
  assert.equal(getEffectiveBuildingTier({ type: 'wonder', wonderStage: 3 }), 3);
  assert.equal(getEffectiveBuildingTier({ type: 'wonder', stage: 2 }), 2);
  assert.equal(shouldSkipBuildingPart(part('tier3'), { type: 'wonder', wonderStage: 3 }, null, true), false);
  assert.equal(shouldSkipBuildingPart(part('tier3'), { type: 'wonder', wonderStage: 2 }, null, true), true);

  // Upgrade scaffold rig visibility & rise scale
  const upgrading: RenderEntityData = { type: 'yard', yardTier: 1, upgradingTier: 2, upgradeProgress: 0.5 };
  assert.equal(shouldSkipBuildingPart(part('upgradeRig'), upgrading, null, true), false);
  assert.equal(shouldSkipBuildingPart(part('upgradeRig'), { type: 'yard', yardTier: 1 }, null, true), true);
  const tf = makeTransform();
  computeBuildingPartTransform(part('upgradeRig'), upgrading, null, 1.0, true, tf);
  assert.ok(Math.abs(tf.sy - (0.15 + 0.85 * 0.5)) < 1e-6);
});

test('3-stage factory, droidbay, and helipad work kinematics + host queue & guest trainProgress parity', () => {
  const tf = makeTransform();

  // Host sim queue routing: gunship trains on helipad, tank trains on factory, droid trains on droidbay
  const hostSim: RenderSimulationLike = {
    teams: [
      {
        queues: {
          droid: [{ type: 'droid', progress: 4, buildTime: 10 }],
          vehicle: [
            { type: 'gunship', progress: 9, buildTime: 10 },
            { type: 'tank', progress: 5, buildTime: 10 },
          ],
          building: [],
          research: [{ type: 'alloy_plating', progress: 2, buildTime: 10 }],
        },
      },
    ],
  };

  assert.ok(Math.abs(getBuildingTrainProgress({ type: 'factory', team: 0 }, hostSim) - 0.5) < 1e-6);
  assert.ok(Math.abs(getBuildingTrainProgress({ type: 'helipad', team: 0 }, hostSim) - 0.9) < 1e-6);
  assert.ok(Math.abs(getBuildingTrainProgress({ type: 'droidbay', team: 0 }, hostSim) - 0.4) < 1e-6);

  // Guest snapshot direct trainProgress override
  const factoryS1: RenderEntityData = { type: 'factory', team: 0, trainProgress: 0.15 };
  const factoryS2: RenderEntityData = { type: 'factory', team: 0, trainProgress: 0.55 };
  const factoryS3: RenderEntityData = { type: 'factory', team: 0, trainProgress: 0.92 };
  assert.equal(
    shouldSkipBuildingPart(part('workUnit'), { type: 'factory', team: 0, trainProgress: 0 }, null, true),
    true
  );
  assert.equal(shouldSkipBuildingPart(part('workUnit'), factoryS1, null, true), false);

  computeBuildingPartTransform(part('workUnit'), factoryS1, null, 2.0, true, tf);
  assert.ok(tf.sx > 0.35 && tf.sx < 0.7 && tf.ty > 0, 'Stage 1 lowers and scales workUnit 0.35->0.70');

  computeBuildingPartTransform(part('weldArmL'), factoryS2, null, 2.0, true, tf);
  assert.ok(tf.rx !== 0 && tf.ry !== 0, 'Stage 2 articulates welding arm');

  computeBuildingPartTransform(part('bayDoorL'), factoryS3, null, 2.0, true, tf);
  assert.ok(tf.tx < -0.5, 'Stage 3 slides left bay door open');
  computeBuildingPartTransform(part('bayDoorR'), factoryS3, null, 2.0, true, tf);
  assert.ok(tf.tx > 0.5, 'Stage 3 slides right bay door open');
  computeBuildingPartTransform(part('workUnit'), factoryS3, null, 2.0, true, tf);
  assert.ok(tf.tz > 0.5, 'Stage 3 rolls workUnit forward');
  computeBuildingPartTransform(part('rolloutStrobe'), factoryS3, null, 0.1, true, tf);
  assert.ok(tf.sx > 1.0, 'Stage 3 pulses rolloutStrobe');

  // Droidbay podLift & musterGate
  const dbS1: RenderEntityData = { type: 'droidbay', team: 0, trainProgress: 0.1 };
  const dbS3: RenderEntityData = { type: 'droidbay', team: 0, trainProgress: 0.9 };
  computeBuildingPartTransform(part('podLift'), dbS1, null, 1.0, true, tf);
  assert.ok(tf.ty < 0, 'Droidbay Stage 1 podLift rises from sub-floor');
  computeBuildingPartTransform(part('musterGate'), dbS3, null, 1.0, true, tf);
  assert.ok(tf.sy < 0.5 && tf.ty > 0.2, 'Droidbay Stage 3 retracts musterGate');

  // Helipad liftDeck, workAir, umbilicalL
  const heliS3: RenderEntityData = { type: 'helipad', team: 0, trainProgress: 0.9 };
  computeBuildingPartTransform(part('liftDeck'), heliS3, null, 1.0, true, tf);
  assert.ok(tf.ty > 0.15, 'Helipad Stage 3 holds liftDeck elevated');
  computeBuildingPartTransform(part('workAir'), heliS3, null, 1.0, true, tf);
  assert.ok(tf.ty > 0.2, 'Helipad Stage 3 spools workAir hover');
  computeBuildingPartTransform(part('umbilicalL'), heliS3, null, 1.0, true, tf);
  assert.ok(tf.ry < 0, 'Helipad Stage 3 retracts umbilical boom outward');
});

test('repairbay drones, refinery/extractor hoppers, launchpad stages, superweapon charge/recoil, and sleeper ambush', () => {
  const tf = makeTransform();
  const sim: RenderSimulationLike = {
    teams: [
      {
        credits: 1400,
        storageCap: 1500,
        alloy: 450,
        alloyStorageCap: 600,
        rawVtx: 250,
        rawVtxCap: 500,
        rawScrap: 150,
        rawScrapCap: 300,
        powerCooldowns: { catalyst_strike: 10 },
      },
    ],
  };

  // Repair bay droneSlot0..5 & fabPrinter
  const rbay: RenderEntityData = { type: 'repairbay', team: 0, droneReserve: 4, droneDeployed: 1, droneMax: 6 };
  assert.equal(shouldSkipBuildingPart(part('droneSlot3'), rbay, sim, true), false);
  assert.equal(shouldSkipBuildingPart(part('droneSlot4'), rbay, sim, true), true);
  computeBuildingPartTransform(part('fabPrinter'), rbay, sim, 1.3, true, tf);
  assert.ok(tf.tx !== 0 || tf.tz !== 0, 'fabPrinter animates when total drones < droneMax');

  // Refinery hopperCargo & active crusher
  const ref: RenderEntityData = { type: 'refinery', team: 0, processingActive: true };
  assert.equal(shouldSkipBuildingPart(part('hopperCargo'), ref, sim, true), false);
  computeBuildingPartTransform(part('hopperCargo'), ref, sim, 1.0, true, tf);
  assert.ok(Math.abs(tf.sy - (0.12 + 0.88 * 0.5)) < 1e-6);
  computeBuildingPartTransform(part('kilnDrum'), ref, sim, 1.0, true, tf);
  assert.ok(Math.abs(tf.ry - 5.2) < 1e-6);

  // Alloy silo ingotCargo & T2 stackerCrane; Silo pressureValve >= 85%
  const asilo: RenderEntityData = { type: 'alloysilo', team: 0, yardTier: 2 };
  assert.equal(shouldSkipBuildingPart(part('ingotCargo'), asilo, sim, true), false);
  computeBuildingPartTransform(part('ingotCargo'), asilo, sim, 1.0, true, tf);
  assert.ok(Math.abs(tf.sy - (0.08 + 0.92 * 0.75)) < 1e-6);
  computeBuildingPartTransform(part('stackerCrane'), asilo, sim, 1.0, true, tf);
  assert.ok(tf.tx !== 0, 'T2 alloysilo stackerCrane traverses');

  const silo: RenderEntityData = { type: 'silo', team: 0 };
  computeBuildingPartTransform(part('pressureValve'), silo, sim, 0.2, true, tf);
  assert.ok(tf.sx !== 1.0, 'Silo pressureValve pulses above 85% fill');

  // Launchpad weldRing climbing booster -> ship & payloadCrane swinging during building_sat
  const lpRocket: RenderEntityData = {
    type: 'launchpad',
    team: 0,
    rocketStage: 'building_rocket',
    rocketProgress: 0.75,
  };
  assert.equal(shouldSkipBuildingPart(part('weldRing'), lpRocket, sim, true), false);
  computeBuildingPartTransform(part('weldRing'), lpRocket, sim, 2.0, true, tf);
  assert.ok(tf.ty > 4.2 && tf.ry > 0, 'weldRing climbs past booster height onto ship while spinning');

  const lpSat: RenderEntityData = { type: 'launchpad', team: 0, rocketStage: 'building_sat', rocketProgress: 0.5 };
  assert.equal(shouldSkipBuildingPart(part('weldRing'), lpSat, sim, true), true);
  assert.equal(shouldSkipBuildingPart(part('payloadCrane'), lpSat, sim, true), false);
  computeBuildingPartTransform(part('payloadCrane'), lpSat, sim, 1.0, true, tf);
  assert.ok(tf.ry > 0.5 && tf.ty < -0.1, 'payloadCrane swings and lowers hook during building_sat');

  // Superweapon elevation pitch (charge ~89%) and post-fire recoil + vent (first 3s after firing)
  const swCharging: RenderEntityData = { type: 'superweapon', team: 0 };
  computeBuildingPartTransform(part('elevationCradle'), swCharging, sim, 1.0, true, tf);
  assert.ok(tf.rx < -0.5, 'Superweapon elevationCradle pitches up near full charge');

  const swJustFired: RenderEntityData = {
    type: 'superweapon',
    team: 0,
    cooldownRemaining: 88.8,
    fullCooldown: 90,
  };
  computeBuildingPartTransform(part('recoilSled'), swJustFired, sim, 1.0, true, tf);
  assert.ok(tf.tz < -0.05, 'Superweapon recoilSled recoils right after firing');
  computeBuildingPartTransform(part('heatVents'), swJustFired, sim, 1.0, true, tf);
  assert.ok(tf.rx < -0.3 && tf.ty > 0.05, 'Superweapon heatVents open right after firing');

  // Sleeper concealed vs sprung
  const sleeperHidden: RenderEntityData = { type: 'sleeper', stealthed: true, sleeperState: 'armed' };
  const sleeperSprung: RenderEntityData = {
    type: 'sleeper',
    stealthed: false,
    sleeperState: 'sprung',
    yaw: 0,
    turretYaw: 0.7,
  };
  assert.equal(shouldSkipBuildingPart(part('popTurret'), sleeperHidden, sim, true), true);
  assert.equal(shouldSkipBuildingPart(part('barrel'), sleeperHidden, sim, true), true);
  assert.equal(shouldSkipBuildingPart(part('popTurret'), sleeperSprung, sim, true), false);
  computeBuildingPartTransform(part('camouflageLid'), sleeperHidden, sim, 1.0, true, tf);
  assert.equal(tf.rx, 0, 'Concealed sleeper lid stays flush closed');
  computeBuildingPartTransform(part('camouflageLid'), sleeperSprung, sim, 1.0, true, tf);
  assert.ok(tf.rx < -1.0, 'Sprung sleeper lid swings open');
  computeBuildingPartTransform(part('popTurret'), sleeperSprung, sim, 1.0, true, tf);
  assert.ok(Math.abs(tf.ry - 0.7) < 1e-6, 'Sprung sleeper popTurret tracks turretYaw');

  // SAM missile reload gating
  const samReloading: RenderEntityData = { type: 'sam', charge: 0.5 };
  assert.equal(shouldSkipBuildingPart(part('missile0'), samReloading, sim, true), false);
  assert.equal(shouldSkipBuildingPart(part('missile1'), samReloading, sim, true), false);
  assert.equal(shouldSkipBuildingPart(part('missile2'), samReloading, sim, true), true);
  assert.equal(shouldSkipBuildingPart(part('missile3'), samReloading, sim, true), true);
});

test('strict Fog-of-War non-leakage when liveTelemetryAllowed is false (and globalTelemetry exception)', () => {
  const tf = makeTransform();
  const enemySim: RenderSimulationLike = {
    teams: [
      {
        credits: 1500,
        storageCap: 1500,
        alloy: 600,
        alloyStorageCap: 600,
        rawVtx: 500,
        rawVtxCap: 500,
        rawScrap: 300,
        rawScrapCap: 300,
        lowPower: true,
        powerCooldowns: { catalyst_strike: 0 },
        queues: {
          vehicle: [{ type: 'tank', progress: 9, buildTime: 10 }],
          research: [{ type: 'armor', progress: 5, buildTime: 10 }],
          building: [],
          droid: [],
        },
      },
    ],
  };

  // Visibility gates MUST hide live telemetry parts in fog memory
  assert.equal(
    shouldSkipBuildingPart(
      part('upgradeRig'),
      { type: 'yard', upgradingTier: 2, upgradeProgress: 0.6 },
      enemySim,
      false
    ),
    true
  );
  assert.equal(
    shouldSkipBuildingPart(part('workUnit'), { type: 'factory', team: 0, trainProgress: 0.9 }, enemySim, false),
    true
  );
  assert.equal(shouldSkipBuildingPart(part('hopperCargo'), { type: 'refinery', team: 0 }, enemySim, false), true);
  assert.equal(shouldSkipBuildingPart(part('ingotCargo'), { type: 'alloysilo', team: 0 }, enemySim, false), true);
  assert.equal(
    shouldSkipBuildingPart(part('weldRing'), { type: 'launchpad', rocketStage: 'building_rocket' }, enemySim, false),
    true
  );
  // Repairbay shows calm resting count of 3 drones regardless of actual reserve (0 or 6)
  assert.equal(
    shouldSkipBuildingPart(part('droneSlot2'), { type: 'repairbay', droneReserve: 0 }, enemySim, false),
    false
  );
  assert.equal(
    shouldSkipBuildingPart(part('droneSlot3'), { type: 'repairbay', droneReserve: 6 }, enemySim, false),
    true
  );
  // SAM shows all 4 missiles in fog regardless of reload charge
  assert.equal(shouldSkipBuildingPart(part('missile3'), { type: 'sam', charge: 0 }, enemySim, false), false);

  // Transforms MUST freeze in calm resting posture without reading live state or time
  computeBuildingPartTransform(
    part('crusher'),
    { type: 'refinery', team: 0, processingActive: true, unloading: true },
    enemySim,
    12.5,
    false,
    tf
  );
  assert.equal(tf.ry, 0);

  computeBuildingPartTransform(
    part('bayDoorL'),
    { type: 'factory', team: 0, trainProgress: 0.95 },
    enemySim,
    5.0,
    false,
    tf
  );
  assert.equal(tf.tx, 0);

  computeBuildingPartTransform(part('researchCore'), { type: 'tech', team: 0 }, enemySim, 5.0, false, tf);
  assert.equal(tf.ty, 0);
  assert.equal(tf.ry, 0);

  computeBuildingPartTransform(part('cargo'), { type: 'silo', team: 0 }, enemySim, 5.0, false, tf);
  assert.equal(tf.sy, 0.5, 'Silo in fog uses fixed resting fill 0.5 rather than leaking credits');

  // Superweapon frozen in fog when globalTelemetry is false, active when globalTelemetry is true
  computeBuildingPartTransform(part('elevationCradle'), { type: 'superweapon', team: 0 }, enemySim, 5.0, false, tf);
  assert.equal(tf.rx, 0, 'Enemy superweapon in fog must not leak charge without globalTelemetry');

  const globalSim: RenderSimulationLike = {
    ...enemySim,
    doomsday: { active: true, globalTelemetry: true },
  };
  computeBuildingPartTransform(part('elevationCradle'), { type: 'superweapon', team: 0 }, globalSim, 5.0, false, tf);
  assert.ok(tf.rx < -0.7, 'Enemy superweapon animates in fog when sim.doomsday.globalTelemetry is enabled');
});

test('entityPass parent chain composes building parent transforms (gantryBridge -> weldArmL, azimuthBase -> dish)', () => {
  const ctxStub = {
    _localPartMat: Mat4.create(),
    _tmpMatA: Mat4.create(),
    _tmpMatB: Mat4.create(),
    _tmpMatC: Mat4.create(),
    wave2Renderer: null,
  } as unknown as RendererContext;

  const baseMat = Mat4.create();
  Mat4.identity(baseMat);

  const gantry = part('gantryBridge', [0, 2.0, 0], null);
  const arm = part('weldArmL', [-1.0, -0.3, 0], 'gantryBridge');
  arm._parentPart = gantry;

  const outActive = Mat4.create();
  const outIdle = Mat4.create();
  entityPassMethods._computePartMatrix.call(
    ctxStub,
    outActive,
    baseMat,
    arm,
    { type: 'factory', trainProgress: 0.5 },
    true,
    2.0,
    null,
    [gantry, arm],
    null,
    null,
    true
  );
  entityPassMethods._computePartMatrix.call(
    ctxStub,
    outIdle,
    baseMat,
    arm,
    { type: 'factory', trainProgress: 0.0 },
    true,
    2.0,
    null,
    [gantry, arm],
    null,
    null,
    true
  );
  // Active gantryBridge shifts Z translation inherited by child weldArmL
  assert.notEqual(outActive[14], outIdle[14], 'Child weldArmL must inherit gantryBridge Z traversal');
});

test('primitives library, nativeScale preservation through Wave4 + buildCpuModels, and native smokeAnchors', () => {
  const matA: MaterialDef = { color: [0.4, 0.45, 0.5], specHatch: 0.5, emissive: 0, factionMask: 0 };
  const matB: MaterialDef = { color: [0.8, 0.3, 0.2], specHatch: 0.4, emissive: 0, factionMask: 1 };
  const glow: MaterialDef = { color: [0.2, 0.9, 1.0], specHatch: 0.8, emissive: 1.4, factionMask: 0 };

  // Test all 5 ApronStyles fit strictly within ±(wTiles - 0.07) x ±(hTiles - 0.07)
  const styles: ApronStyle[] = ['industrial', 'stealth', 'organic', 'orbital', 'scrap'];
  for (const style of styles) {
    const mb = new MeshBuilder();
    const y0 = addBaseApron(mb, 4, 3, matA, matB, glow, style);
    assert.equal(y0, NATIVE_PAD_H);
    const built = mb.build();
    assert.ok(built.triangleCount > 0, `Apron style ${style} must generate triangles`);
    const model = makeNativeModel('test_apron', { body: { mesh: built, pivot: [0, 0, 0], parent: null } });
    assert.equal(model.nativeScale, true);
    const maxLimX = 4 * NATIVE_TILE_SIZE * 0.5 - 0.07 + 0.01;
    const maxLimZ = 3 * NATIVE_TILE_SIZE * 0.5 - 0.07 + 0.01;
    assert.ok(model.bounds!.minX >= -maxLimX && model.bounds!.maxX <= maxLimX, `Style ${style} X stays in footprint`);
    assert.ok(model.bounds!.minZ >= -maxLimZ && model.bounds!.maxZ <= maxLimZ, `Style ${style} Z stays in footprint`);

    const conns = addWallConnectors(y0, 1.2, matA, matB, matA, glow, style);
    assert.ok(conns.connN.mesh.triangleCount > 0);
    assert.ok(conns.connE.mesh.triangleCount > 0);
    assert.ok(conns.connS.mesh.triangleCount > 0);
    assert.ok(conns.connW.mesh.triangleCount > 0);
  }

  // Exercise all architectural detail helpers into a single composite mesh
  const detail = new MeshBuilder();
  addTrussTower(detail, 0, 0.2, 0, 0.8, 0.8, 2.2, matA, matB);
  addFlangedStack(detail, 1.2, 0.2, -0.8, 0.22, 0.32, 2.5, matA, matB, glow);
  addSlopedBunker(detail, -1.0, 0.2, 0, 1.8, 1.6, 1.2, 0.78, matA, matB, glow);
  addArticulatedArm(detail, 0, 1.5, 0, 0.8, 0.7, 0.14, matA, matB, glow);
  addGantryFrame(detail, 0, 0.2, 0, 3.0, 2.4, 2.2, 0.16, matA, matB);
  addHoloRingAssembly(detail, 1.2, 12, 0.12, 0.14, glow, 2.0);
  addRibbedArch(detail, 0, 0.2, 0, 2.4, 1.6, 0.16, matA, glow);
  addBioSac(detail, 0, 1.0, 0, 0.6, 0.5, 0.6, glow, matA);
  addHazardStripes(detail, 0, 0.24, 1.2, 2.0, 0.08, 0.12, 6, 'x', matB, matA);
  addDockRamp(detail, 0, 0.2, 1.6, 1.4, 0.8, matA, matB, glow, '+z');
  addUpgradeScaffold(detail, 3, 2, 0.2, 2.4, matA, glow, 'industrial');
  addPipeRun(
    detail,
    [
      [0, 0.4, 0],
      [0, 1.4, 0],
      [1.0, 1.4, 0],
    ],
    0.08,
    matA,
    matB
  );
  addWindowBank(detail, 0, 1.0, 0.9, 1.4, 0.35, 0.12, 4, matA, glow, 'x');
  addMicroDroneMesh(detail, 0, 2.0, 0, 1.0, matA, matB, glow);
  const builtDetail = detail.build();
  assert.ok(builtDetail.triangleCount > 200);
  for (let i = 0; i < builtDetail.vertices.length; i++) {
    assert.ok(Number.isFinite(builtDetail.vertices[i]), 'All primitive vertices must be finite');
  }

  // Wave 4 scale enhancer MUST skip nativeScale: true models without distorting geometry or smokeAnchors
  const nativeAnchor: [number, number, number] = [-2.1, 3.8, -0.9];
  const nativeRefinery = makeNativeModel(
    'refinery',
    { body: { mesh: builtDetail, pivot: [0, 0, 0], parent: null } },
    { w: 4, h: 3, smokeAnchors: [nativeAnchor, [2.1, 3.8, -0.9]] }
  );
  const origTriCount = nativeRefinery.parts.body.mesh.triangleCount;
  const origBounds = { ...nativeRefinery.bounds! };
  enhanceBuildingsForWave4Scale({ ironbloom: { refinery: nativeRefinery } });
  assert.equal(nativeRefinery.nativeScale, true);
  assert.equal(nativeRefinery.parts.body.mesh.triangleCount, origTriCount, 'Wave4 must not alter nativeScale mesh');
  assert.deepEqual(nativeRefinery.bounds, origBounds, 'Wave4 must preserve nativeScale bounds');
  assert.deepEqual(nativeRefinery.smokeAnchors?.[0], nativeAnchor, 'Wave4 must not rescale nativeScale smokeAnchors');

  // collectHeroSmokeColumns uses 1:1 world scale and emits twin stacks for nativeScale models
  const smokeCols = collectHeroSmokeColumns(
    {
      map: null,
      teams: [{ faction: 'ironbloom' }],
      buildings: [{ id: 77, type: 'refinery', team: 0, x: 40, y: 1, z: 50, hp: 500, buildProgress: 1.0 }],
    },
    [],
    null,
    null,
    null,
    null,
    null,
    null,
    { buildingsByFaction: { ironbloom: { refinery: nativeRefinery } } }
  );
  assert.equal(smokeCols.length, 2, 'Twin smokeAnchors on a nativeScale refinery must both emit columns');
  assert.ok(
    Math.abs(smokeCols[0].x - (40 + nativeAnchor[0])) < 0.01 &&
      Math.abs(smokeCols[0].y - (1 + nativeAnchor[1] - 0.14)) < 0.01 &&
      Math.abs(smokeCols[0].z - (50 + nativeAnchor[2])) < 0.01,
    'nativeScale smokeAnchors must use exact 1:1 world scale'
  );

  // buildCpuModels() executes cleanly with buildNativeFactionBuildings hook
  const cpu = buildCpuModels();
  assert.ok(cpu.buildingsByFaction.ironbloom.yard?.parts.body.mesh.triangleCount > 0);
});

test('all 140 faction base buildings are nativeScale, within footprint bounds, and wire multi-tier & active-work parts', () => {
  const cpu = buildCpuModels();
  const buildingKeys = Object.keys(BUILDINGS);
  assert.equal(buildingKeys.length, 28);
  assert.equal(FACTION_ORDER.length, 5);

  const requiredRoles: Record<string, string[]> = {
    yard: ['tier2', 'tier3', 'tier4', 'upgradeRig', 'crane', 'radar'],
    refinery: ['tier2', 'tier3', 'upgradeRig', 'hopperCargo', 'crusher', 'beacon'],
    extractor: ['tier2', 'tier3', 'upgradeRig', 'hopperCargo', 'kilnDrum', 'heatVent'],
    silo: ['tier2', 'upgradeRig', 'cargo', 'pressureValve'],
    alloysilo: ['tier2', 'upgradeRig', 'ingotCargo', 'stackerCrane'],
    factory: ['gantryBridge', 'weldArmL', 'weldArmR', 'workUnit', 'bayDoorL', 'bayDoorR'],
    droidbay: ['podLift', 'fabArmL', 'fabArmR', 'workDroid', 'musterGate'],
    helipad: ['liftDeck', 'workAir', 'umbilicalL', 'umbilicalR'],
    repairbay: ['droneSlot0', 'droneSlot5', 'fabPrinter', 'crane'],
    launchpad: ['catchCarriage', 'chopstickL', 'chopstickR', 'weldRing', 'payloadCrane'],
    wonder: ['tier2', 'tier3', 'crownRing', 'apexCore'],
    sleeper: ['camouflageLid', 'popTurret'],
    superweapon: ['turret', 'elevationCradle', 'recoilSled', 'capBank0', 'capBank3'],
  };

  let totalModels = 0;
  for (const fac of FACTION_ORDER) {
    const fMap = cpu.buildingsByFaction[fac];
    assert.ok(fMap, `Missing buildingsByFaction.${fac}`);
    for (const key of buildingKeys) {
      totalModels++;
      const def = fMap[key];
      assert.ok(def, `Missing model ${fac}.${key}`);
      assert.equal(def.nativeScale, true, `${fac}.${key} must set nativeScale: true`);
      const cfg = BUILDINGS[key];
      const limX = cfg.w + 0.06;
      const limZ = cfg.h + 0.06;

      for (const [partName, part] of Object.entries(def.parts)) {
        if (part.parent) {
          assert.ok(def.parts[part.parent], `${fac}.${key}.${partName} has missing parent ${part.parent}`);
        }
        assert.ok(part.mesh.triangleCount > 0, `${fac}.${key}.${partName} must have triangles`);
        for (let i = 0; i < part.mesh.vertices.length; i++) {
          assert.ok(Number.isFinite(part.mesh.vertices[i]), `${fac}.${key}.${partName} has non-finite vertex`);
        }
        const isStatic =
          partName === 'body' ||
          partName === 'onlyTier1' ||
          partName === 'onlyTier2' ||
          partName === 'tier2' ||
          partName === 'tier3' ||
          partName === 'tier4' ||
          partName === 'upgradeRig';
        if (isStatic) {
          const b = computeCpuMeshBounds(part.mesh);
          const px = part.pivot?.[0] ?? 0;
          const pz = part.pivot?.[2] ?? 0;
          const maxX = Math.max(Math.abs(b.minX + px), Math.abs(b.maxX + px));
          const maxZ = Math.max(Math.abs(b.minZ + pz), Math.abs(b.maxZ + pz));
          assert.ok(
            maxX <= limX && maxZ <= limZ,
            `${fac}.${key}.${partName} exceeds footprint (${maxX.toFixed(2)}, ${maxZ.toFixed(2)})`
          );
        }
      }

      const expected = requiredRoles[key];
      if (expected) {
        for (const role of expected) {
          assert.ok(def.parts[role], `${fac}.${key} missing expected animated/tier part "${role}"`);
        }
      }

      // Every smokeAnchor must sit directly on an actual stack vertex visible at its minTier
      if (def.smokeAnchors) {
        for (let aIdx = 0; aIdx < def.smokeAnchors.length; aIdx++) {
          const anchor: readonly number[] = def.smokeAnchors[aIdx];
          const ax = anchor[0];
          const ay = anchor[1];
          const az = anchor[2];
          const minTier: number = anchor[3] ?? 1;
          let minDist = Infinity;
          for (const [partName, part] of Object.entries(def.parts)) {
            if (partName === 'onlyTier1' && minTier >= 2) continue;
            if (partName === 'onlyTier2' && minTier !== 2) continue;
            if (partName === 'tier2' && minTier < 2) continue;
            if (partName === 'tier3' && minTier < 3) continue;
            if (partName === 'tier4' && minTier < 4) continue;
            if (partName === 'upgradeRig') continue;
            const verts = part.mesh.vertices;
            const px = part.pivot?.[0] ?? 0;
            const py = part.pivot?.[1] ?? 0;
            const pz = part.pivot?.[2] ?? 0;
            for (let i = 0; i < verts.length; i += VERTEX_STRIDE) {
              const d = Math.hypot(verts[i] + px - ax, verts[i + 1] + py - ay, verts[i + 2] + pz - az);
              if (d < minDist) minDist = d;
            }
          }
          assert.ok(
            minDist <= 0.25,
            `${fac}.${key}.smokeAnchors[${aIdx}] (minTier=${minTier}) is floating (dist=${minDist.toFixed(3)})`
          );
        }
      }
    }
  }
  assert.equal(totalModels, 140);

  // Verify collectHeroSmokeColumns respects tier gates and emits zero plumes for smokeless factions
  const countSmoke = (faction: string, buildings: RenderEntityData[]) =>
    collectHeroSmokeColumns({ map: null, teams: [{ faction }], buildings }, [], null, null, null, null, null, null, cpu)
      .length;
  const mkRef = (id: number, yardTier: number): RenderEntityData => ({
    id,
    type: 'refinery',
    team: 0,
    x: 20,
    y: 0,
    z: 20,
    hp: 500,
    buildProgress: 1,
    yardTier,
  });

  assert.equal(countSmoke('ironbloom', [mkRef(1, 1)]), 1, 'Ironbloom T1 refinery must emit only its single T1 stack');
  assert.equal(countSmoke('ironbloom', [mkRef(1, 2)]), 2, 'Ironbloom T2 refinery unlocks its second smokestack');
  assert.equal(countSmoke('chitin', [mkRef(5, 1)]), 0, 'Chitin T1 refinery has no chimneys and must emit 0 plumes');
  assert.equal(countSmoke('chitin', [mkRef(5, 2)]), 2, 'Chitin T2 refinery emits twin bio-spore plumes');

  for (const smokelessFac of ['glassbone', 'aurelia'] as const) {
    const count = countSmoke(smokelessFac, [
      mkRef(2, 3),
      {
        id: 3,
        type: 'extractor',
        team: 0,
        x: 35,
        y: 0,
        z: 20,
        hp: 500,
        buildProgress: 1,
        yardTier: 3,
        processingActive: true,
      },
      { id: 4, type: 'factory', team: 0, x: 50, y: 0, z: 20, hp: 500, buildProgress: 1, trainProgress: 0.5 },
    ]);
    assert.equal(count, 0, `${smokelessFac} must emit 0 soot smoke columns`);
  }
});
