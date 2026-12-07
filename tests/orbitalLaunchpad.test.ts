import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT, LAUNCHPAD_CONFIG, BUILDINGS, getDefShort } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { getStarshieldPositions } from '../src/game/sim/buildingsAndPowers.js';
import {
  CARRIAGE,
  LAUNCHPAD_STACK,
  STACKED_SHIP_Y,
  armHeightForCarriage,
  parkedStackPose,
} from '../src/game/launchpadStack.js';
import type { BuildingState } from '../src/game/types.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';

const MAP_ID = 'metro_spine';
const TICK_TOL = SIM_DT + 1e-6;
const MISSION_TICKS = Math.ceil(LAUNCHPAD_CONFIG.missionDuration / SIM_DT) + 4;

function newSim() {
  const sim = new Simulation(generateMap(MAP_ID), { enableAI: false, seed: 4242 });
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 9000;
  return sim;
}

/** Power, Refinery, Radar and one Launchpad for team 0. */
function padSim() {
  const sim = newSim();
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  sim.placeBuilding(0, 'power', yard.tx - 6, yard.tz, { free: true, instant: true });
  sim.placeBuilding(0, 'power', yard.tx - 6, yard.tz + 4, { free: true, instant: true });
  sim.placeBuilding(0, 'refinery', yard.tx + 6, yard.tz, { free: true, instant: true });
  sim.placeBuilding(0, 'radar', yard.tx + 6, yard.tz + 4, { free: true, instant: true });
  const pad = sim.placeBuilding(0, 'launchpad', yard.tx, yard.tz - 6, {
    free: true,
    instant: true,
  });
  assert.ok(pad, 'Launchpad must be placeable once Refinery & Radar are built');
  return { sim, yard, pad };
}

/** Build the stack (18 s) and the payload (8 s) the way a player does. */
function armNaturally(sim: Simulation, pad: BuildingState) {
  assert.equal(sim.launchpadAction(0, pad.id, 'build_rocket'), true);
  for (let i = 0; i < 370; i++) sim.step(SIM_DT);
  assert.equal(pad.rocketStage, 'rocket_ready');
  assert.equal(sim.launchpadAction(0, pad.id, 'build_sat'), true);
  for (let i = 0; i < 170; i++) sim.step(SIM_DT);
  assert.equal(pad.rocketStage, 'ready_to_launch');
}

/** Skip the build timers for tests about the flight itself. */
function armDirectly(pad: BuildingState) {
  pad.rocketStage = 'ready_to_launch';
  pad.rocketTimer = 0;
  pad.rocketProgress = 0;
}

type StagePose = { x: number; y: number; z: number; yaw: number; pitch: number; roll: number };

function assertPoseEqualsParked(stage: StagePose, parked: StagePose, label: string, tol = 1e-9) {
  for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'roll'] as const) {
    assert.ok(
      Math.abs(stage[k] - parked[k]) <= tol,
      `${label}: ${k} ${stage[k]} must equal the parked ${k} ${parked[k]}`
    );
  }
}

/** The arms hold a stage when they are on its catch pins, inside its upper third. */
function assertArmsOnPins(
  pad: BuildingState,
  stage: { y: number; yaw: number },
  height: number,
  pinY: number,
  label: string
) {
  const arm = armHeightForCarriage(pad.catchCarriageY ?? 0);
  const base = stage.y - pad.y;
  assert.ok(
    arm >= base + (height * 2) / 3 && arm <= base + height,
    `${label}: arms at +${arm.toFixed(2)} must close on the upper third of the stage (+${(base + (height * 2) / 3).toFixed(2)} to +${(base + height).toFixed(2)})`
  );
  assert.ok(Math.abs(arm - (base + pinY)) < 1e-6, `${label}: arms at +${arm.toFixed(3)} must sit on the catch pins`);
  assert.ok(Math.abs(stage.yaw - LAUNCHPAD_STACK.padYaw) < 1e-9, `${label}: pins must face the arms (pad yaw)`);
}

/** Record every crash explosion the sim raises (booster 5.5, ship 6.0). */
function recordCrashes(sim: Simulation): string[] {
  const crashes: string[] = [];
  const orig = sim.pushEffect.bind(sim);
  sim.pushEffect = (fx) => {
    if (fx && fx.type === 'explosion' && fx.blastProfile === 'emp_plasma' && (fx.radius === 5.5 || fx.radius === 6.0)) {
      crashes.push(fx.radius === 5.5 ? 'booster_crash' : 'ship_crash');
    }
    return orig(fx);
  };
  return crashes;
}

test('Orbital Launchpad reusable two-stage Starship: stack once, payload per launch, issue milestones, catches on the pins & restack', () => {
  const { sim, pad } = padSim();
  assert.equal(pad.rocketStage, 'empty');
  assert.equal(pad.flightCount, 0);
  assert.equal(LAUNCHPAD_CONFIG.launchCost, 0, 'Launch action must have zero credit cost');
  assert.equal(LAUNCHPAD_CONFIG.launchAlloy, 0, 'Launch action must have zero alloy cost');
  armNaturally(sim, pad);

  const sat = sim.orbitalSats[0];
  assert.equal(sim.launchpadAction(0, pad.id, 'launch'), true);
  assert.equal(sim.launchpadAction(0, pad.id, 'launch'), false, 'A second launch in the same tick is refused');
  assert.equal(pad.rocketStage, 'launching');
  assert.equal(sat.launchingRockets.length, 1);
  const r = sat.launchingRockets[0];

  // T+0: the flight starts from exactly the pose the renderer draws for the parked stack
  const parked = parkedStackPose(pad.x, pad.y, pad.z);
  assertPoseEqualsParked(r.booster, parked.booster, 'Booster at T+0');
  assertPoseEqualsParked(r.ship, parked.ship, 'Ship at T+0');
  assert.equal(parked.booster.scale, LAUNCHPAD_STACK.stageScale);
  sim.step(SIM_DT);
  assertPoseEqualsParked(r.booster, parked.booster, 'Booster at T+0.05', 0.01);
  assertPoseEqualsParked(r.ship, parked.ship, 'Ship at T+0.05', 0.01);

  const milestones: {
    sep?: { age: number; boosterAlt: number };
    deploy?: { age: number; shipAlt: number; downrange: number; active: boolean; passes: number };
    boosterCatch?: { age: number };
    boosterOnMount?: { age: number; alt: number; caught: boolean };
    shipCatch?: { age: number };
  } = {};
  const phases = [r.phase];
  let doneAge: number | null = null;
  for (let i = 0; i < MISSION_TICKS && doneAge === null; i++) {
    const prev = {
      sep: r.stageSepFired,
      deploy: r.satsDeployed,
      bCatch: r.boosterCatchFired,
      sCatch: r.shipCatchFired,
    };
    sim.step(SIM_DT);
    if (!sat.launchingRockets.includes(r)) {
      doneAge = r.age;
      break;
    }
    if (phases[phases.length - 1] !== r.phase) phases.push(r.phase);
    if (!prev.sep && r.stageSepFired) {
      milestones.sep = { age: r.age, boosterAlt: r.booster.y - pad.y };
    }
    if (!prev.deploy && r.satsDeployed) {
      milestones.deploy = {
        age: r.age,
        shipAlt: r.ship.y - pad.y,
        downrange: Math.hypot(r.ship.x - pad.x, r.ship.z - pad.z),
        active: sat.active,
        passes: sat.passesRemaining,
      };
    }
    if (!prev.bCatch && r.boosterCatchFired) {
      milestones.boosterCatch = { age: r.age };
      assertArmsOnPins(pad, r.booster, LAUNCHPAD_STACK.boosterHeight, LAUNCHPAD_STACK.boosterPinY, 'Booster catch');
    }
    if (r.boosterCatchFired && r.age >= 13.05 && r.age < 14.0) {
      // While the arms lower the booster onto the mount they stay on its pins
      assertArmsOnPins(pad, r.booster, LAUNCHPAD_STACK.boosterHeight, LAUNCHPAD_STACK.boosterPinY, 'Booster lowering');
    }
    if (milestones.boosterOnMount === undefined && r.age >= 14.0) {
      milestones.boosterOnMount = {
        age: r.age,
        alt: r.booster.y - pad.y,
        caught: r.booster.caught,
      };
    }
    if (!prev.sCatch && r.shipCatchFired) {
      milestones.shipCatch = { age: r.age };
      assertArmsOnPins(pad, r.ship, LAUNCHPAD_STACK.shipHeight, LAUNCHPAD_STACK.shipPinY, 'Starship catch');
    }
    if (r.phase === 'restacking') {
      assertArmsOnPins(pad, r.ship, LAUNCHPAD_STACK.shipHeight, LAUNCHPAD_STACK.shipPinY, 'Restack');
    }
  }

  // Milestones from the issue's choreography table
  const sep = must(milestones.sep);
  const deploy = must(milestones.deploy);
  const boosterCatch = must(milestones.boosterCatch);
  const boosterOnMount = must(milestones.boosterOnMount);
  const shipCatch = must(milestones.shipCatch);
  assert.ok(Math.abs(sep.age - 4.0) <= TICK_TOL, `Separation at 4.0 s (got ${sep.age})`);
  assert.ok(
    sep.boosterAlt >= 18.5 && sep.boosterAlt <= 20.5,
    `Separation near +19 (got +${sep.boosterAlt.toFixed(2)})`
  );
  assert.ok(Math.abs(deploy.age - 10.0) <= TICK_TOL, `Deployment at 10 s (got ${deploy.age})`);
  assert.ok(Math.abs(deploy.shipAlt - 38) <= 1.0, `Deployment near +38 (got +${deploy.shipAlt.toFixed(2)})`);
  assert.ok(
    deploy.downrange >= 14 && deploy.downrange <= 18,
    `Deployment 14 to 18 units downrange (got ${deploy.downrange.toFixed(2)})`
  );
  assert.equal(deploy.active, true, 'Starshield pass 1 starts at deployment');
  assert.equal(deploy.passes, LAUNCHPAD_CONFIG.maxPasses);
  assert.ok(boosterCatch.age >= 12.8 && boosterCatch.age <= 13.0, 'Booster caught at 12.9 s');
  assert.ok(Math.abs(boosterOnMount.age - 14.0) <= TICK_TOL);
  assert.ok(Math.abs(boosterOnMount.alt - LAUNCHPAD_STACK.mountY) < 1e-9, 'Booster on the mount by 14.0 s');
  assert.equal(boosterOnMount.caught, true);
  assert.ok(Math.abs(shipCatch.age - 20.0) <= TICK_TOL, `Ship caught at 20.0 s (got ${shipCatch.age})`);
  assert.ok(Math.abs(must(doneAge) - 23.5) <= TICK_TOL, `Restack done at 23.5 s (got ${doneAge})`);
  assert.deepEqual(
    phases,
    [
      'liftoff',
      'stage_sep',
      'booster_return',
      'sat_deploy',
      'booster_catch',
      'ship_reentry',
      'ship_flip',
      'ship_catch',
      'restacking',
    ],
    'Telemetry phases advance in order and never step back'
  );

  // End of the restack: both stages are back in exactly the parked pose, the arms on the ship's pins
  assertPoseEqualsParked(r.booster, parked.booster, 'Booster after restack');
  assertPoseEqualsParked(r.ship, parked.ship, 'Ship after restack');
  assert.ok(Math.abs((pad.catchCarriageY ?? 0) - CARRIAGE.parked) < 1e-9);
  assert.ok(
    Math.abs(armHeightForCarriage(pad.catchCarriageY ?? 0) - (STACKED_SHIP_Y + LAUNCHPAD_STACK.shipPinY)) < 1e-9
  );
  assert.equal(pad.rocketStage, 'rocket_ready', 'Launchpad returns directly to rocket_ready after restack');
  assert.equal(pad.flightCount, 1);
  assert.equal(sat.launchingRockets.length, 0);

  // Repeat launch: payload only, no rebuild
  assert.equal(sim.launchpadAction(0, pad.id, 'build_rocket'), false, 'Cannot rebuild a stack that is ready');
  assert.equal(sim.launchpadAction(0, pad.id, 'build_sat'), true);
  for (let i = 0; i < 170; i++) sim.step(SIM_DT);
  assert.equal(pad.rocketStage, 'ready_to_launch');
  assert.equal(sim.launchpadAction(0, pad.id, 'launch'), true);
  for (let i = 0; i < MISSION_TICKS; i++) sim.step(SIM_DT);
  assert.equal(pad.rocketStage, 'rocket_ready');
  assert.equal(pad.flightCount, 2, 'Repeat launch increments flightCount to 2');
});

test('Orbital Launchpad natural Starshield run: pass 1 to the edge, gap, final pass ends at 75% and burns up inside the map', () => {
  const { sim, pad } = padSim();
  armNaturally(sim, pad);
  const sat = sim.orbitalSats[0];
  assert.equal(sim.launchpadAction(0, pad.id, 'launch'), true);

  const passStep = SIM_DT / LAUNCHPAD_CONFIG.passDuration;
  let pass1Max = 0;
  let sawGap = false;
  let finalLast = -1;
  let finalLane: [number, number, number, number, number] | null = null;
  let ticks = 0;
  while (sat.burnupSats.length === 0 && ticks < 3000) {
    const wasActive = sat.active;
    const wasPasses = sat.passesRemaining;
    if (wasActive) finalLane = [sat.startX, sat.startZ, sat.endX, sat.endZ, sat.passIndex];
    const progBefore = sat.progress;
    sim.step(SIM_DT);
    ticks++;
    if (sat.active && sat.passesRemaining === 2) pass1Max = Math.max(pass1Max, sat.progress);
    if (!sat.active && sat.passesRemaining === 1 && sat.burnupSats.length === 0) sawGap = true;
    if (sat.active && sat.passesRemaining === 1) finalLast = sat.progress;
    if (sat.burnupSats.length > 0) {
      assert.equal(wasActive, true);
      assert.equal(wasPasses, 1, 'Burn-up only ends the final pass');
      assert.ok(progBefore === finalLast);
    }
  }
  assert.ok(sat.burnupSats.length > 0, `Burn-up must start (ran ${ticks} ticks)`);
  assert.ok(pass1Max >= 1 - passStep - 1e-9, `Pass 1 sweeps to the far edge (max progress ${pass1Max})`);
  assert.equal(sawGap, true, 'A gap separates the two passes');
  assert.ok(
    finalLast < LAUNCHPAD_CONFIG.finalPassBurnupProgress &&
      finalLast + passStep >= LAUNCHPAD_CONFIG.finalPassBurnupProgress - 1e-9,
    `Final pass ends at 75% (last progress ${finalLast})`
  );
  assert.equal(sat.active, false);
  assert.equal(sat.passesRemaining, 0);
  assert.equal(sat.burnupSats.length, LAUNCHPAD_CONFIG.satCount);

  // The 5 burn-up satellites start where the 5 live satellites were at 75%
  const [sx, sz, ex, ez] = must(finalLane);
  const live = getStarshieldPositions({
    ...sat,
    startX: sx,
    startZ: sz,
    endX: ex,
    endZ: ez,
    progress: LAUNCHPAD_CONFIG.finalPassBurnupProgress,
  });
  for (let k = 0; k < live.length; k++) {
    const d = Math.hypot(sat.burnupSats[k].x - live[k].x, sat.burnupSats[k].z - live[k].z);
    assert.ok(d < 1.0, `Burn-up satellite ${k} hands off within 1 unit of its live position (got ${d.toFixed(2)})`);
  }
  for (let i = 0; i < 200 && sat.burnupSats.length > 0; i++) {
    sim.step(SIM_DT);
    for (const bs of sat.burnupSats) {
      assert.ok(bs.y <= 50, 'Burn-up stays in the visible sky');
      assert.ok(
        bs.x >= 0 && bs.x <= WORLD_SIZE && bs.z >= 0 && bs.z <= WORLD_SIZE,
        `Burn-up satellite disintegrates inside the map (${bs.x.toFixed(1)}, ${bs.z.toFixed(1)})`
      );
    }
  }
  assert.equal(sat.burnupSats.length, 0, 'Burn-up satellites finish disintegrating');
  assert.equal(pad.flightCount, 1);
});

test('Orbital Launchpad lost mid-mission: satellites still deploy, and every stage still in flight, in the arms or on the mount crashes', () => {
  const cases = [
    { label: 'destroyed at T+5', ticks: 100, mode: 'kill', deployed: true },
    { label: 'destroyed at T+15 (booster on the mount)', ticks: 300, mode: 'kill' },
    { label: 'destroyed at T+20.5 (ship in the arms)', ticks: 410, mode: 'kill' },
    { label: 'destroyed at T+22 (restack)', ticks: 440, mode: 'kill' },
    { label: 'sold at T+15', ticks: 300, mode: 'sell' },
  ];
  for (const c of cases) {
    const { sim, pad } = padSim();
    armDirectly(pad);
    const sat = sim.orbitalSats[0];
    assert.equal(sim.launchpadAction(0, pad.id, 'launch'), true, c.label);
    const r = sat.launchingRockets[0];
    for (let i = 0; i < c.ticks; i++) sim.step(SIM_DT);
    const crashes = recordCrashes(sim);
    if (c.mode === 'kill') pad.hp = 0;
    else assert.equal(sim.sellBuilding(0, pad.id), true, c.label);

    if (c.deployed) {
      // Satellites still go up at T+10 s with the pad gone
      for (let i = 0; i < 120; i++) sim.step(SIM_DT);
      assert.equal(r.satsDeployed, true, `${c.label}: satellites deploy`);
      assert.equal(sat.passesRemaining, LAUNCHPAD_CONFIG.maxPasses, `${c.label}: exactly 2 passes added`);
      assert.equal(sat.active, true, `${c.label}: pass 1 is running`);
    }
    for (let i = 0; i < 400 && sat.launchingRockets.includes(r); i++) sim.step(SIM_DT);

    assert.deepEqual(crashes, ['booster_crash', 'ship_crash'], `${c.label}: both stages crash once each`);
    assert.equal(r.booster.crashed, true, `${c.label}: booster crashed`);
    assert.equal(r.ship.crashed, true, `${c.label}: ship crashed`);
    assert.equal(sat.launchingRockets.includes(r), false, `${c.label}: mission ends`);
    assert.equal(r.satsDeployed, true, `${c.label}: satellites deployed`);
    const padShort = getDefShort(BUILDINGS.launchpad, sim._getTeamFactionId(0)).toUpperCase();
    assert.ok(
      sim.popups.some((p) => p.text === `${padShort} LOST — RECOVERY ABORTED`),
      `${c.label}: the abort popup names the team's own pad`
    );
  }
});

test('Orbital Launchpad save & restore mid-flight continues the exact same flight', () => {
  const { sim, pad } = padSim();
  armDirectly(pad);
  assert.equal(sim.launchpadAction(0, pad.id, 'launch'), true);
  for (let i = 0; i < 147; i++) sim.step(SIM_DT); // T+7.35: booster gliding back, ship climbing
  const saved = JSON.parse(JSON.stringify(sim.serializeState()));
  const sim2 = newSim();
  sim2.restoreState(saved);
  const pad2 = sim2.buildings.find((b) => b.id === pad.id);
  assert.ok(pad2);
  assert.equal(sim2.orbitalSats[0].launchingRockets.length, 1);

  for (let i = 0; i < 400; i++) {
    sim.step(SIM_DT);
    sim2.step(SIM_DT);
    const a = sim.orbitalSats[0].launchingRockets[0];
    const b = sim2.orbitalSats[0].launchingRockets[0];
    assert.equal(Boolean(a), Boolean(b), `tick ${i}: mission presence`);
    if (a) {
      assert.equal(b.phase, a.phase, `tick ${i}: phase`);
      for (const stage of ['booster', 'ship'] as const) {
        for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'throttle', 'caught', 'crashed', 'visible'] as const) {
          assert.equal(b[stage][k], a[stage][k], `tick ${i}: ${stage}.${k}`);
        }
      }
    }
    assert.equal(pad2.catchCarriageY, pad.catchCarriageY, `tick ${i}: carriage`);
    assert.equal(pad2.catchArmClose, pad.catchArmClose, `tick ${i}: arms`);
  }
  assert.equal(pad.rocketStage, 'rocket_ready');
  assert.equal(pad2.rocketStage, 'rocket_ready');
  assert.equal(pad2.flightCount, 1);
  assert.equal(sim2.orbitalSats[0].passesRemaining, sim.orbitalSats[0].passesRemaining);
  assert.equal(sim2.orbitalSats[0].progress, sim.orbitalSats[0].progress);
});

test('Orbital Launchpad saves from before the two-stage rework restore into a valid flight and a valid stack', () => {
  const { sim, pad } = padSim();
  armDirectly(pad);
  const base = JSON.parse(JSON.stringify(sim.serializeState()));

  // Old format, mid-flight: { id, buildingId, team, x, baseY, y, z, age, duration: 3.6 } and no new pad fields
  const flying = JSON.parse(JSON.stringify(base));
  const sb = flying.buildings.find((b: { id: number }) => b.id === pad.id);
  sb.rocketStage = 'launching';
  sb.rocketDuration = 3.6;
  sb.rocketTimer = 1.0;
  delete sb.flightCount;
  delete sb.catchCarriageY;
  delete sb.catchArmClose;
  delete sb.missionPhase;
  flying.orbitalSats[0].launchingRockets = [
    {
      id: 99999,
      buildingId: pad.id,
      team: 0,
      x: pad.x,
      baseY: pad.y,
      y: pad.y + 5,
      z: pad.z,
      age: 1.0,
      duration: 3.6,
    },
  ];
  const sim2 = newSim();
  sim2.restoreState(flying);
  const pad2 = must(sim2.buildings.find((b) => b.id === pad.id));
  const sat2 = sim2.orbitalSats[0];
  const r = sat2.launchingRockets[0];
  assert.ok(r);
  assert.equal(r.duration, LAUNCHPAD_CONFIG.missionDuration, 'Old 3.6 s duration is raised to the full mission');
  assert.equal(r.padX, pad.x);
  assert.equal(r.padY, pad.y);
  assert.equal(r.padZ, pad.z);
  const expectDir = Math.hypot(WORLD_SIZE / 2 - pad.x, WORLD_SIZE / 2 - pad.z);
  assert.ok(Math.abs(r.dirX - (WORLD_SIZE / 2 - pad.x) / expectDir) < 1e-9, 'Direction rebuilt from the pad');
  let ticks = 0;
  while (sat2.launchingRockets.length > 0 && ticks < 1000) {
    sim2.step(SIM_DT);
    ticks++;
    for (const stage of [r.booster, r.ship]) {
      for (const k of ['x', 'y', 'z', 'yaw', 'pitch'] as const) {
        assert.ok(Number.isFinite(stage[k]), `Old-format flight pose ${k} must stay finite`);
      }
    }
    assert.ok(Number.isFinite(pad2.catchCarriageY) && Number.isFinite(pad2.catchArmClose));
  }
  assert.equal(r.satsDeployed, true, 'The paid-for satellites deploy');
  assert.equal(sat2.passesRemaining, LAUNCHPAD_CONFIG.maxPasses);
  assert.equal(sat2.active, true);
  assert.equal(pad2.rocketStage, 'rocket_ready');
  assert.equal(pad2.flightCount, 1);

  // Old format, mid-build of the old rocket (10 s build): it finishes into a reusable stack
  const building = JSON.parse(JSON.stringify(base));
  const bb = building.buildings.find((b: { id: number }) => b.id === pad.id);
  bb.rocketStage = 'building_rocket';
  bb.rocketDuration = 10;
  bb.rocketTimer = 5;
  bb.rocketProgress = 0.5;
  delete bb.flightCount;
  delete bb.catchCarriageY;
  delete bb.catchArmClose;
  delete bb.missionPhase;
  building.orbitalSats[0].launchingRockets = [];
  const sim3 = newSim();
  sim3.restoreState(building);
  const pad3 = must(sim3.buildings.find((b) => b.id === pad.id));
  for (let i = 0; i < 120; i++) sim3.step(SIM_DT);
  assert.equal(pad3.rocketStage, 'rocket_ready');
  assert.equal(pad3.flightCount, 0);
  assert.ok(Math.abs((pad3.catchCarriageY ?? 0) - CARRIAGE.parked) < 1e-9);
  assert.equal(sim3.launchpadAction(0, pad3.id, 'build_sat'), true, 'The restored stack takes a payload');

  // Old format whose pad no longer exists: the poses stay finite and the stages crash
  const orphan = JSON.parse(JSON.stringify(base));
  orphan.orbitalSats[0].launchingRockets = [
    {
      id: 99998,
      buildingId: 424242,
      team: 0,
      x: 100,
      baseY: 2,
      y: 7,
      z: 120,
      age: 2.0,
      duration: 3.6,
    },
  ];
  const sim4 = newSim();
  sim4.restoreState(orphan);
  const r4 = sim4.orbitalSats[0].launchingRockets[0];
  for (let i = 0; i < 500 && sim4.orbitalSats[0].launchingRockets.length > 0; i++) sim4.step(SIM_DT);
  assert.equal(sim4.orbitalSats[0].launchingRockets.length, 0);
  assert.ok(Number.isFinite(r4.booster.x) && Number.isFinite(r4.ship.y));
  assert.equal(r4.satsDeployed, true);
  assert.equal(r4.booster.crashed && r4.ship.crashed, true);
});

test('Orbital Launchpad two pads on one team launch together; a payload the orbit cannot hold is refused', () => {
  const { sim, pad } = padSim();
  const padB = placeNearSpawn(sim, 0, 'launchpad');
  assert.ok(padB, 'Second launchpad must be placeable');
  armDirectly(pad);
  armDirectly(padB);
  const sat = sim.orbitalSats[0];
  assert.equal(sim.launchpadAction(0, pad.id, 'launch'), true);
  assert.equal(sim.launchpadAction(0, padB.id, 'launch'), true);
  assert.equal(sat.launchingRockets.length, 2);
  for (let i = 0; i < MISSION_TICKS; i++) sim.step(SIM_DT);
  assert.equal(sat.launchingRockets.length, 0);
  assert.equal(sat.passesRemaining, 2 * LAUNCHPAD_CONFIG.maxPasses, 'Both payloads add their passes');
  for (const p of [pad, padB]) {
    assert.equal(p.rocketStage, 'rocket_ready');
    assert.equal(p.flightCount, 1);
  }

  // 4 passes in orbit: a third payload fits the cap of 6, a fourth does not and costs nothing
  armDirectly(pad);
  armDirectly(padB);
  assert.equal(sim.launchpadAction(0, pad.id, 'launch'), true);
  const credits = sim.teams[0].credits;
  const alloy = sim.teams[0].alloy;
  assert.equal(sim.launchpadAction(0, padB.id, 'launch'), false, 'Launch refused while the orbit is full');
  assert.equal(padB.rocketStage, 'ready_to_launch', 'Refused payload stays on the pad');
  assert.equal(sim.teams[0].credits, credits);
  assert.equal(sim.teams[0].alloy, alloy);
  for (let i = 0; i < 220; i++) sim.step(SIM_DT);
  assert.equal(sat.passesRemaining, LAUNCHPAD_CONFIG.maxOrbitPasses);
});
