import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT } from '../src/game/config.js';
import { generateMap, type GameMapLike } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import {
  asSimMap,
  checkpointHash,
  findWalkableTileNear,
  getStrategy,
  makeGauntletSim as makeBaseGauntletSim,
  syncGuestFullAndDelta,
  type GauntletSimOpts,
} from './modeBatchHelpers.js';
import { deepClone, stepTicks } from './testModeHelpers.js';

function makeGauntletSim(opts: GauntletSimOpts = {}): Simulation {
  return makeBaseGauntletSim({
    mapId: opts.mapId || 'rustbasin',
    operationId: 'test_ai_op',
    seed: opts.seed ?? 212,
    enableAI: opts.enableAI ?? true,
    useDefaultSlots: false,
    ...opts,
  });
}

// =========================================================================
// 1. Macro AIController Replacement & Scripted Sector Setup
// =========================================================================

test('Gauntlet skips macro AIController for hostile teams while preserving Skirmish AIController', () => {
  const sim = makeGauntletSim({ enableAI: true, seed: 2120 });
  assert.equal(sim.aiControllers.length, 0, 'hostile Gauntlet team must not instantiate macro AIController');
  assert.equal(sim.ai, null);
  assert.equal(sim.enableAIForTeam(1, 'brutal'), false, 'enableAIForTeam rejects hostile Gauntlet team');
  assert.equal(sim.aiControllers.length, 0);

  // Skirmish remains unaffected
  const skirm = new Simulation(asSimMap(generateMap('rustbasin', 2120)), {
    enableAI: true,
    seed: 2120,
    gameMode: 'skirmish',
  });
  assert.ok(skirm.aiControllers.length >= 1, 'Skirmish still instantiates macro AIController');
});

// =========================================================================
// 2. Patrol Loops Cycle Cleanly Along patrolPoints
// =========================================================================

test('Sector patrol squads cycle cleanly along patrolPoints loops without stalling', () => {
  const map = generateMap('rustbasin', 2121);
  const center = Math.floor((map.size || 128) * 0.5);
  const p0 = findWalkableTileNear(map, center, center, 0, 12);
  const p1 = findWalkableTileNear(map, p0.tx + 4, p0.tz, 0, 6);
  const p2 = findWalkableTileNear(map, p0.tx + 4, p0.tz + 4, 0, 6);
  const p3 = findWalkableTileNear(map, p0.tx, p0.tz + 4, 0, 6);

  const sim = makeGauntletSim({ map, enableAI: true, seed: 2121 });
  // Move player squad far away so patrol runs unengaged
  for (const u of sim.units) {
    if (u.team === 0) {
      u.x = 12;
      u.z = 12;
    }
  }

  const tg = sim.tacticalGauntlet;
  assert.ok(tg);
  tg.defineSector({ id: 'sector_patrol', x: p0.x, z: p0.z, radius: 36, leashRadius: 42 });
  const patrolUnit = tg.spawnSectorUnit('sector_patrol', 'scout', p0.x, p0.z, {
    role: 'patrol',
    patrolPoints: [
      { x: p0.x, z: p0.z },
      { x: p1.x, z: p1.z },
      { x: p2.x, z: p2.z },
      { x: p3.x, z: p3.z },
    ],
  });
  assert.ok(patrolUnit);
  assert.equal(patrolUnit.patrolPoints?.length, 4);

  const visited = new Set<number | undefined>();
  for (let tick = 0; tick < 500; tick++) {
    sim.step(SIM_DT);
    visited.add(patrolUnit.patrolIndex);
    if (visited.size === 4 && tick > 150) break;
  }
  assert.equal(visited.size, 4, `patrol visited all 4 loop waypoints (saw ${Array.from(visited).join(',')})`);
});

// =========================================================================
// 3. Sleeper Ambush Pods Arm Immediately, Stay Armed Past 120s & Spring
// =========================================================================

test('Pre-placed Sleeper Ambush Pods arm immediately, retain battery past 120s, and spring on player approach', () => {
  const map = generateMap('rustbasin', 2122);
  const center = Math.floor((map.size || 128) * 0.5);
  const spot = findWalkableTileNear(map, center, center, 0, 12);

  const sim = makeGauntletSim({ map, enableAI: true, seed: 2122 });
  const tg = sim.tacticalGauntlet;
  assert.ok(tg);
  tg.defineSector({
    id: 'sector_ambush',
    x: spot.x,
    z: spot.z,
    radius: 30,
    leashRadius: 36,
    alarmDurationSec: 3.0,
  });

  const sleeperBld = tg.spawnSectorBuilding('sector_ambush', 'sleeper', spot.tx, spot.tz);
  assert.ok(sleeperBld);
  const sleeperState = sim.sleepers.getSleeperState?.(sleeperBld.id);
  assert.ok(sleeperState);
  assert.equal(sleeperState.state, 'armed', 'pre-placed Gauntlet sleeper arms immediately');
  assert.equal(sleeperState.stealthed, true);

  // Advance 130s (> standard 117s battery decay) with players far away -> remains armed
  for (const u of sim.units) {
    if (u.team === 0) {
      u.x = 12;
      u.z = 12;
    }
  }
  for (let i = 0; i < 2600; i++) {
    sim.step(SIM_DT);
  }
  assert.equal(sleeperState.state, 'armed', 'Gauntlet sector sleeper stays armed past 120s wait');
  assert.equal(sleeperState.stealthed, true);

  // Move a player tank into sleeper triggerRadius -> springs with EMP + burst damage
  const tank = sim.units.find((u) => u.team === 0 && u.type === 'tank');
  assert.ok(tank);
  const hpBefore = tank.hp;
  tank.x = sleeperBld.x + 2.0;
  tank.z = sleeperBld.z;
  for (let i = 0; i < 5; i++) sim.step(SIM_DT);

  assert.equal(sleeperState.state, 'sprung');
  assert.equal(sleeperState.stealthed, false);
  assert.ok(tank.hp < hpBefore, 'sleeper ambush damaged intruding player tank');
  assert.ok(tank.empTimer > 0, 'sleeper ambush applied EMP stun');
});

// =========================================================================
// 4. Strict Sector Aggro Leash & Return-to-Post (Sector 1 vs Sector 3 Boss)
// =========================================================================

test('Strict sector aggro leashes isolate Sector 1 combat from Sector 3 boss leviathan and return kited units cleanly', () => {
  const map = generateMap('rustbasin', 2123);
  const s1Spot = findWalkableTileNear(map, 16, 16, 0, 12);
  const s3Spot = findWalkableTileNear(map, (map.size || 128) - 18, (map.size || 128) - 18, 0, 12);

  const sim = makeGauntletSim({ map, enableAI: true, seed: 2123 });
  const tg = sim.tacticalGauntlet;
  assert.ok(tg);
  tg.defineSector({
    id: 'sector_1',
    x: s1Spot.x,
    z: s1Spot.z,
    radius: 22,
    leashRadius: 24,
    alarmDurationSec: 3.0,
  });
  tg.defineSector({
    id: 'sector_3',
    x: s3Spot.x,
    z: s3Spot.z,
    radius: 24,
    leashRadius: 26,
    alarmDurationSec: 4.0,
  });

  const s1Guard = tg.spawnSectorUnit('sector_1', 'tank', s1Spot.x, s1Spot.z, {
    role: 'garrison',
    stance: 'aggressive',
    leashRadius: 20,
  });
  const s3Boss = tg.spawnSectorUnit('sector_3', 'leviathan', s3Spot.x, s3Spot.z, {
    role: 'boss',
    leashRadius: 24,
  });
  assert.ok(s1Guard && s3Boss);

  const bossStartX = s3Boss.x;
  const bossStartZ = s3Boss.z;

  // Move player tank right next to Sector 1 guard to engage, then kite 50 units outside Sector 1 leash
  const pTank = sim.units.find((u) => u.team === 0 && u.type === 'tank');
  assert.ok(pTank);
  pTank.x = s1Spot.x + 12;
  pTank.z = s1Spot.z;
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);

  // Pull player tank well outside Sector 1's 20-unit leash
  const kiteSpot = findWalkableTileNear(map, s1Spot.tx + 12, s1Spot.tz, 0, 6);
  pTank.x = kiteSpot.x;
  pTank.z = kiteSpot.z;
  pTank.state = 'IDLE';

  let maxDistFromAnchor = 0;
  for (let i = 0; i < 200; i++) {
    sim.step(SIM_DT);
    const d = Math.hypot(s1Guard.x - s1Spot.x, s1Guard.z - s1Spot.z);
    if (d > maxDistFromAnchor) maxDistFromAnchor = d;
  }

  assert.ok(
    maxDistFromAnchor <= 22.5,
    `Sector 1 guard stayed strictly within leashRadius (~20, peaked at ${maxDistFromAnchor.toFixed(1)})`
  );
  const finalDistFromAnchor = Math.hypot(s1Guard.x - s1Spot.x, s1Guard.z - s1Spot.z);
  assert.ok(
    finalDistFromAnchor <= 4.0,
    `Sector 1 guard returned cleanly to its post after kite (dist=${finalDistFromAnchor.toFixed(1)})`
  );
  assert.equal(
    Math.hypot(s3Boss.x - bossStartX, s3Boss.z - bossStartZ),
    0,
    'Sector 3 boss leviathan never moved when Sector 1 was engaged'
  );
});

// =========================================================================
// 5. Alarm Countdown & Reserve Scramble (Thwarted vs Triggered)
// =========================================================================

test('Eliminating spotter before alarm timer thwarts reserve scramble; surviving spotter scrambles sector reserves only', () => {
  // Part A: Thwarted alarm (spotter killed before alarmDurationSec)
  const mapA = generateMap('rustbasin', 2124);
  const s1A = findWalkableTileNear(mapA, 24, 24, 0, 12);
  const r1A = findWalkableTileNear(mapA, s1A.tx + 7, s1A.tz + 7, 0, 6);
  const simA = makeGauntletSim({ map: mapA, enableAI: true, seed: 2124 });
  const tgA = simA.tacticalGauntlet;
  assert.ok(tgA);
  tgA.defineSector({
    id: 'sec_1',
    x: s1A.x,
    z: s1A.z,
    radius: 36,
    leashRadius: 42,
    alarmDurationSec: 4.0,
  });

  const spotterA = tgA.spawnSectorUnit('sec_1', 'droid', s1A.x, s1A.z, {
    role: 'patrol',
    patrolPoints: [s1A, { x: s1A.x + 4, z: s1A.z }],
  });
  const reserveA = tgA.spawnSectorUnit('sec_1', 'tank', r1A.x, r1A.z, { role: 'reserve' });
  assert.ok(spotterA && reserveA);
  const rStartAX = reserveA.x;
  const rStartAZ = reserveA.z;

  const pTankA = simA.units.find((u) => u.team === 0 && u.type === 'tank');
  assert.ok(pTankA);
  pTankA.stance = 'hold';
  pTankA.x = s1A.x - 10;
  pTankA.z = s1A.z - 8;
  for (let i = 0; i < 20; i++) simA.step(SIM_DT); // 1.0s < 4.0s
  assert.equal(tgA.getSectorState('sec_1')?.alarmState, 'alerting');
  assert.equal(tgA.getSectorState('sec_1')?.reservesScrambled, false);

  // Kill spotter before 4.0s elapses
  spotterA.hp = 0;
  simA._cleanupDead();
  for (let i = 0; i < 60; i++) simA.step(SIM_DT);
  assert.equal(tgA.getSectorState('sec_1')?.alarmState, 'calm', 'killing spotter resets alarm to calm');
  assert.equal(tgA.getSectorState('sec_1')?.reservesScrambled, false);
  assert.equal(Math.hypot(reserveA.x - rStartAX, reserveA.z - rStartAZ), 0, 'reserve stayed unscrambled');

  // Part B: Spotter survives >= alarmDurationSec -> reserves scramble inside Sector 1, Sector 2 stays calm
  const mapB = generateMap('rustbasin', 2125);
  const s1B = findWalkableTileNear(mapB, 24, 24, 0, 12);
  const r1B = findWalkableTileNear(mapB, s1B.tx + 6, s1B.tz + 6, 0, 6);
  const s2B = findWalkableTileNear(mapB, (mapB.size || 128) - 24, (mapB.size || 128) - 24, 0, 12);
  const simB = makeGauntletSim({ map: mapB, enableAI: true, seed: 2125 });
  const tgB = simB.tacticalGauntlet;
  assert.ok(tgB);
  tgB.defineSector({
    id: 'sec_1',
    x: s1B.x,
    z: s1B.z,
    radius: 32,
    leashRadius: 38,
    alarmDurationSec: 2.0,
  });
  tgB.defineSector({
    id: 'sec_2',
    x: s2B.x,
    z: s2B.z,
    radius: 28,
    leashRadius: 34,
    alarmDurationSec: 2.0,
  });

  const spotterB = tgB.spawnSectorUnit('sec_1', 'tank', s1B.x, s1B.z, {
    role: 'patrol',
    patrolPoints: [s1B, { x: s1B.x + 4, z: s1B.z }],
  });
  const reserveB = tgB.spawnSectorUnit('sec_1', 'tank', r1B.x, r1B.z, { role: 'reserve' });
  const sec2Reserve = tgB.spawnSectorUnit('sec_2', 'tank', s2B.x, s2B.z, { role: 'reserve' });
  assert.ok(spotterB && reserveB && sec2Reserve);

  const pTankB = simB.units.find((u) => u.team === 0 && u.type === 'tank');
  assert.ok(pTankB);
  pTankB.x = s1B.x + 8;
  pTankB.z = s1B.z;
  for (let i = 0; i < 60; i++) simB.step(SIM_DT); // 3.0s > 2.0s

  assert.equal(tgB.getSectorState('sec_1')?.alarmState, 'alarmed');
  assert.equal(tgB.getSectorState('sec_1')?.reservesScrambled, true);
  assert.equal(tgB.getUnitOrder(reserveB.id)?.scrambled, true);
  assert.ok(Math.hypot(reserveB.x - r1B.x, reserveB.z - r1B.z) > 1.0, 'Sector 1 reserve scrambled to intercept');
  assert.equal(tgB.getSectorState('sec_2')?.alarmState, 'calm', 'Sector 2 remains calm');
  assert.equal(tgB.getUnitOrder(sec2Reserve.id)?.scrambled, false, 'Sector 2 reserve did not scramble');
});

test('An online sector building reports contact without a patrol and drops it on blackout', () => {
  const sim = makeGauntletSim({ seed: 2126 });
  const tg = sim.tacticalGauntlet;
  assert.ok(tg);
  tg.defineSector({ id: 'station', tx: 40, tz: 40, radius: 28, leashRadius: 32, alarmDurationSec: 3 });
  const power = tg.spawnSectorBuilding('station', 'power', 36, 40);
  const tower = tg.spawnSectorBuilding('station', 'obelisk', 42, 40);
  const tank = sim.units.find((u) => u.type === 'tank' && u.team === 0);
  assert.ok(power && tower && tank);
  tank.x = tower.x + 8;
  tank.z = tower.z;
  tank.stance = 'hold';
  stepTicks(sim, 6);
  assert.equal(tg.getSectorState('station')?.alarmState, 'alerting');
  sim.damageBuilding(power, 9999, null);
  sim._cleanupDead();
  stepTicks(sim, 10);
  assert.equal(tg.getSectorState('station')?.blackedOut, true);
  assert.equal(tg.getSectorState('station')?.alarmState, 'calm');
});

// =========================================================================
// 6. Power-Grid Snipe & Sapper-Capture Blackout Links
// =========================================================================

test('Destroying or Sapper-capturing linked power plants immediately browns out linked obelisk, aegis_dome, and emptower', () => {
  // Part A: Destruction blackout (even while another sector still has power)
  const mapA = generateMap('rustbasin', 2126);
  const simA = makeGauntletSim({ map: mapA, enableAI: true, seed: 2126 });
  const tgA = simA.tacticalGauntlet;
  assert.ok(tgA);

  tgA.defineSector({ id: 'sec_1', tx: 40, tz: 40, radius: 28, leashRadius: 32 });
  tgA.defineSector({ id: 'sec_2', tx: 90, tz: 90, radius: 28, leashRadius: 32 });

  const pwr1 = tgA.spawnSectorBuilding('sec_1', 'power', 36, 40);
  const obelisk1 = tgA.spawnSectorBuilding('sec_1', 'obelisk', 42, 40);
  const dome1 = tgA.spawnSectorBuilding('sec_1', 'aegis_dome', 42, 44);
  const emp1 = tgA.spawnSectorBuilding('sec_1', 'emptower', 46, 40);

  const pwr2 = tgA.spawnSectorBuilding('sec_2', 'power', 86, 90);
  const obelisk2 = tgA.spawnSectorBuilding('sec_2', 'obelisk', 92, 90);
  assert.ok(pwr1 && obelisk1 && dome1 && emp1 && pwr2 && obelisk2);

  simA.step(SIM_DT);
  assert.equal(obelisk1.poweredOff, false);
  assert.equal(dome1.poweredOff, false);
  assert.equal(emp1.poweredOff, false);
  assert.equal(simA.teams[1].lowPower, false);

  // Verify Aegis Dome absorbs damage while powered
  const absorbBefore = getStrategy(simA).absorbDomeDamage(obelisk1, 200);
  assert.equal(absorbBefore.absorbed, 200);

  // Destroy Sector 1 power plant
  simA.damageBuilding(pwr1, 9999, null);
  simA._cleanupDead();

  assert.equal(tgA.getSectorState('sec_1')?.blackedOut, true, 'Sector 1 marked blackedOut immediately');
  assert.equal(obelisk1.poweredOff, true);
  assert.equal(obelisk1.lowPower, true);
  assert.equal(dome1.poweredOff, true);
  assert.equal(dome1.lowPower, true);
  assert.equal(emp1.poweredOff, true);
  assert.equal(emp1.lowPower, true);

  // Verify Aegis Dome absorbs 0 damage when browned out
  const absorbAfter = getStrategy(simA).absorbDomeDamage(obelisk1, 200);
  assert.equal(absorbAfter.absorbed, 0, 'browned-out Aegis Dome absorbs zero damage');

  // Verify Sector 1 obelisk cannot charge/fire while browned out, while Sector 2 obelisk stays online
  const pTarget = simA.units.find((u) => u.team === 0);
  assert.ok(pTarget);
  pTarget.x = obelisk1.x + 8;
  pTarget.z = obelisk1.z;
  const hpBefore = pTarget.hp;
  for (let i = 0; i < 60; i++) simA.step(SIM_DT);
  assert.equal(pTarget.hp, hpBefore, 'browned-out Sector 1 obelisk cannot fire');
  assert.equal(obelisk2.poweredOff, false, 'Sector 2 obelisk remains powered online');

  // Part B: Sapper-capturing Sector 1 power plant also immediately browns out Sector 1 defenses
  const mapB = generateMap('rustbasin', 2127);
  const simB = makeGauntletSim({ map: mapB, enableAI: true, seed: 2127 });
  const tgB = simB.tacticalGauntlet;
  assert.ok(tgB);
  tgB.defineSector({ id: 'sec_cap', tx: 50, tz: 50, radius: 28, leashRadius: 32 });
  const pwrB = tgB.spawnSectorBuilding('sec_cap', 'power', 46, 50);
  const obeliskB = tgB.spawnSectorBuilding('sec_cap', 'obelisk', 52, 50);
  const domeB = tgB.spawnSectorBuilding('sec_cap', 'aegis_dome', 52, 54);
  const empB = tgB.spawnSectorBuilding('sec_cap', 'emptower', 56, 50);
  assert.ok(pwrB && obeliskB && domeB && empB);

  const sapper = simB.units.find((u) => u.team === 0 && u.type === 'engineer');
  assert.ok(sapper);
  sapper.x = pwrB.x + pwrB.w * TILE_SIZE * 0.5 + 1.0;
  sapper.z = pwrB.z;
  assert.equal(simB.issueEngineerAction([sapper.id], pwrB.id), true);
  for (let i = 0; i < 10; i++) simB.step(SIM_DT);

  assert.equal(pwrB.team, 0, 'Sapper captured hostile power plant');
  assert.equal(tgB.getSectorState('sec_cap')?.blackedOut, true);
  assert.equal(obeliskB.poweredOff, true);
  assert.equal(domeB.poweredOff, true);
  assert.equal(empB.poweredOff, true);
  assert.equal(getStrategy(simB).absorbDomeDamage(obeliskB, 100).absorbed, 0);
});

// =========================================================================
// 7. Checkpoints (queueSkydrop), skydrop_pad Claim & nano_kit/nano_gantry
// =========================================================================

test('Checkpoints, skydrop_pad claims, and nano_kit/nano_gantry deliver reinforcements and recovery without soft-locking', () => {
  const map = generateMap('rustbasin', 2128);
  const cpSpot = findWalkableTileNear(map, 48, 48, 0, 12);
  const sim = makeGauntletSim({
    map,
    enableAI: true,
    seed: 2128,
    gauntletConfig: {
      loadout: 'combined_arms',
      checkpoints: [
        {
          id: 'cp_reinf',
          label: 'Forward Beacon',
          x: cpSpot.x,
          z: cpSpot.z,
          radius: 10,
          reinforcementType: 'droid_squad',
          grantNanoKit: true,
          skydropDelaySec: 0.5,
        },
      ],
    } as unknown as GauntletSimOpts['gauntletConfig'],
  });
  const tg = sim.tacticalGauntlet;
  assert.ok(tg);
  tg.setObjectives([
    {
      id: 'hold',
      label: 'Eliminate Boss',
      priority: 'primary',
      kind: 'destroy',
      targetBuildingType: 'turret',
    },
  ]);

  const scout = sim.units.find((u) => u.team === 0 && u.type === 'scout');
  assert.ok(scout);
  scout.hp = Math.round(scout.maxHp * 0.4);
  const initialCount = sim.units.filter((u) => u.team === 0 && u.hp > 0).length;

  scout.x = cpSpot.x;
  scout.z = cpSpot.z;
  sim.step(SIM_DT);

  assert.equal(tg.getState().checkpoints[0].reached, true);
  assert.equal(tg.getPendingSkydropCount(), 1, 'checkpoint queued skydrop');
  assert.equal(scout.hp, scout.maxHp, 'checkpoint nano_kit healed scout to full');
  assert.ok((scout.overshield || 0) > 0, 'checkpoint nano_kit granted overshield');

  // Advance until checkpoint skydrop lands (~0.5s)
  for (let i = 0; i < 15; i++) sim.step(SIM_DT);
  const afterCpCount = sim.units.filter((u) => u.team === 0 && u.hp > 0).length;
  assert.equal(afterCpCount, initialCount + 3, 'checkpoint drop-pod delivered 3 curated units (2 droid + 1 rocket)');

  // Claim skydrop_pad landmark -> queues curated skydrop automatically
  const skydropLm = sim.worldMechanics.techLandmarks.find((lm) => lm.type === 'skydrop_pad');
  assert.ok(skydropLm);
  const sapper = sim.units.find((u) => u.team === 0 && u.type === 'engineer');
  assert.ok(sapper);
  sapper.x = skydropLm.x + 1.0;
  sapper.z = skydropLm.z;
  assert.ok(sim.worldMechanics.captureLandmark(sapper, skydropLm.id));
  sim.step(SIM_DT);
  assert.equal(tg.getPendingSkydropCount(), 1, 'skydrop_pad claim queued curated reinforcement');
  for (let i = 0; i < 35; i++) sim.step(SIM_DT);
  assert.equal(sim.units.filter((u) => u.team === 0 && u.hp > 0).length, afterCpCount + 3);

  // Claim nano_gantry landmark -> repairs damaged units out of combat (+2.5 HP/s)
  const gantryLm = sim.worldMechanics.techLandmarks.find((lm) => lm.type === 'nano_gantry');
  assert.ok(gantryLm);
  sapper.x = gantryLm.x + 1.0;
  sapper.z = gantryLm.z;
  assert.ok(sim.worldMechanics.captureLandmark(sapper, gantryLm.id));
  const tank = sim.units.find((u) => u.team === 0 && u.type === 'tank');
  assert.ok(tank);
  tank.hp = Math.round(tank.maxHp * 0.5);
  tank.selfRepairCooldown = 0;
  const damagedHp = tank.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT); // 2.0s -> +5 HP
  assert.ok(tank.hp > damagedHp, 'nano_gantry repaired damaged unit out of combat');
});

// =========================================================================
// 8. Determinism, Save/Restore, Replay v2 Keyframes & NetSync Parity
// =========================================================================

test('Encounter Director is deterministic and preserves sectors, patrols, alarms, and blackouts across Save/Restore, Replay v2, and NetSync', () => {
  function buildScript(map: GameMapLike) {
    const s1 = findWalkableTileNear(map, 26, 26, 0, 12);
    const s2 = findWalkableTileNear(map, (map.size || 128) - 28, (map.size || 128) - 28, 0, 12);
    return {
      sectors: [
        {
          id: 'sec_alpha',
          label: 'Alpha Gate',
          x: s1.x,
          z: s1.z,
          radius: 28,
          leashRadius: 34,
          alarmDurationSec: 2.0,
        },
        {
          id: 'sec_omega',
          label: 'Omega Citadel',
          x: s2.x,
          z: s2.z,
          radius: 30,
          leashRadius: 36,
          alarmDurationSec: 4.0,
        },
      ],
      patrolRoutes: [
        {
          id: 'alpha_loop',
          sectorId: 'sec_alpha',
          points: [
            { x: s1.x, z: s1.z },
            { x: s1.x + 8, z: s1.z },
          ],
        },
      ],
      enemyPlacements: [
        {
          sectorId: 'sec_alpha',
          kind: 'building',
          type: 'power',
          tx: s1.tx - 2,
          tz: s1.tz,
          powerTag: 'grid_a',
        },
        {
          sectorId: 'sec_alpha',
          kind: 'building',
          type: 'obelisk',
          tx: s1.tx + 2,
          tz: s1.tz,
          linkedPowerTag: 'grid_a',
        },
        { sectorId: 'sec_alpha', kind: 'sleeper', type: 'sleeper', tx: s1.tx, tz: s1.tz + 3 },
        {
          sectorId: 'sec_alpha',
          kind: 'unit',
          type: 'droid',
          x: s1.x,
          z: s1.z,
          role: 'patrol',
          patrolRouteId: 'alpha_loop',
        },
        {
          sectorId: 'sec_alpha',
          kind: 'unit',
          type: 'tank',
          x: s1.x + 4,
          z: s1.z + 4,
          role: 'reserve',
        },
        { sectorId: 'sec_omega', kind: 'unit', type: 'leviathan', x: s2.x, z: s2.z, role: 'boss' },
      ],
      objectives: [
        {
          id: 'obj_blackout',
          label: 'Cut Alpha Grid',
          priority: 'primary',
          kind: 'blackout',
          x: s1.x,
          z: s1.z,
          radius: 20,
        },
      ],
    };
  }

  const mapA = generateMap('rustbasin', 2129);
  const mapB = generateMap('rustbasin', 2129);
  const simA = makeGauntletSim({
    map: mapA,
    enableAI: true,
    seed: 2129,
    gauntletScript: buildScript(mapA),
  });
  const simB = makeGauntletSim({
    map: mapB,
    enableAI: true,
    seed: 2129,
    gauntletScript: buildScript(mapB),
  });
  assert.ok(simA.tacticalGauntlet && simB.tacticalGauntlet);

  stepTicks(simA, 40);
  stepTicks(simB, 40);
  assert.equal(checkpointHash(simA), checkpointHash(simB));
  assert.deepEqual(simA.tacticalGauntlet.getAllSectors(), simB.tacticalGauntlet.getAllSectors());

  // Trigger alarm in sec_alpha on simA, then move tank out so projectiles clear before Save/Restore
  const s1Pos = simA.tacticalGauntlet.getSectorState('sec_alpha');
  const pTankA = simA.units.find((u) => u.team === 0 && u.type === 'tank');
  assert.ok(s1Pos && pTankA);
  pTankA.stance = 'hold';
  pTankA.x = s1Pos.anchorX - 10;
  pTankA.z = s1Pos.anchorZ;
  for (let i = 0; i < 55; i++) simA.step(SIM_DT);
  assert.equal(simA.tacticalGauntlet.getSectorState('sec_alpha')?.alarmState, 'alarmed');
  assert.equal(simA.tacticalGauntlet.getSectorState('sec_alpha')?.reservesScrambled, true);

  // Move tank outside firing range and step briefly so any in-flight projectiles resolve before serializeState()
  pTankA.x = 12;
  pTankA.z = 12;
  for (let i = 0; i < 20; i++) simA.step(SIM_DT);

  // Save & Restore mid-alarm
  const saved = deepClone(simA.serializeState());
  const restored = new Simulation(asSimMap(generateMap('rustbasin', 2129)), { enableAI: true, seed: 2129 });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.aiControllers.length, 0, 'restoreState keeps hostile AIControllers disabled');
  assert.ok(restored.tacticalGauntlet);
  assert.deepEqual(restored.tacticalGauntlet.getAllSectors(), simA.tacticalGauntlet.getAllSectors());
  assert.equal(checkpointHash(restored), checkpointHash(simA));

  for (let i = 0; i < 20; i++) {
    simA.step(SIM_DT);
    restored.step(SIM_DT);
  }
  assert.equal(checkpointHash(restored), checkpointHash(simA));

  assert.equal(restored.teams[1].upkeepPerMinute, 0, 'scripted forces remain exempt after a billing cycle');
  assert.ok(restored.teams[0].upkeepPerMinute > 0, 'the player still pays for the deployed column');

  // Replay v2 keyframe before power blackout -> restore back
  const kf = simA.captureKeyframe();
  const expectedSectors = deepClone(simA.tacticalGauntlet.getAllSectors());

  const pwrA = simA.buildings.find((b) => b.type === 'power' && b.team === 1);
  const obA = simA.buildings.find((b) => b.type === 'obelisk' && b.team === 1);
  assert.ok(pwrA && obA);

  // NetSync full + delta snapshot across blackout
  const guest = new Simulation(asSimMap(generateMap('rustbasin', 2129)), {
    enableAI: false,
    seed: 2129,
    isNetClient: true,
  });
  const { deltaSnap: delta } = syncGuestFullAndDelta(
    simA,
    guest,
    () => {
      assert.ok(guest.tacticalGauntlet);
      assert.deepEqual(guest.tacticalGauntlet.getAllSectors(), simA.tacticalGauntlet!.getAllSectors());

      // Destroy power plant -> blackout + victory
      simA.damageBuilding(pwrA, 9999, null);
      simA._cleanupDead();
      simA.step(SIM_DT);
      assert.equal(simA.tacticalGauntlet!.getSectorState('sec_alpha')?.blackedOut, true);
      assert.equal(obA.poweredOff, true);
      assert.equal(obA.lowPower, true);
    },
    100
  );
  assert.ok((delta as unknown as Record<string, unknown>).tacticalGauntlet);
  assert.equal(guest.tacticalGauntlet!.getSectorState('sec_alpha')?.blackedOut, true);
  const guestOb = guest.buildings.find((b) => b.id === obA.id);
  assert.ok(guestOb);
  assert.equal(guestOb.poweredOff, true);
  assert.equal(guestOb.lowPower, true);

  // Restore Replay v2 keyframe -> blackout reverted cleanly
  assert.equal(simA.restoreKeyframe(kf), true);
  assert.equal(simA.tacticalGauntlet.getSectorState('sec_alpha')?.blackedOut, false);
  assert.deepEqual(simA.tacticalGauntlet.getAllSectors(), expectedSectors);
});
