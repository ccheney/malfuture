import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { TILE_SIZE } from '../src/engine/math.js';
import {
  GAUNTLET_LOADOUTS,
  SIM_DT,
  TACTICAL_GAUNTLET_CONFIG,
  UNITS,
  getGauntletLoadoutSpec,
  normalizeGameModeId,
  normalizeGauntletCheckpoint,
  normalizeGauntletConfig,
  normalizeGauntletLoadoutId,
  normalizeGauntletObjective,
  splitGauntletLoadout,
} from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation, type SimulationOptions } from '../src/game/simulation.js';
import { evaluateGauntletMedal } from '../src/game/tacticalGauntletSystem.js';
import type { GameModeId, GauntletConfig, GauntletLoadoutId } from '../src/game/types.js';
import {
  asSimMap,
  assertLegacySkirmishRestore,
  checkpointHash,
  makeGauntletSim as makeBaseGauntletSim,
  syncGuestFullAndDelta,
  type GauntletSimOpts,
} from './modeBatchHelpers.js';
import { deepClone, stepTicks } from './testModeHelpers.js';

const EXPECTED_GAUNTLET_LOADOUTS: Record<GauntletLoadoutId, Record<string, number>> = {
  combined_arms: { scout: 1, tank: 2, rocket: 2, droid: 2, engineer: 1, towrig: 1 },
  stealth_specops: { skimmer: 2, empwalker: 1, purge: 2, rocket: 2, engineer: 2, towrig: 1 },
  heavy_breacher: { siege: 1, tank: 2, flamer: 1, swarmer: 1, engineer: 1, towrig: 1 },
};

function makeGauntletSim(opts: GauntletSimOpts = {}): Simulation {
  return makeBaseGauntletSim({
    mapId: opts.mapId || 'rustbasin',
    operationId: 'test_op',
    seed: opts.seed ?? 210,
    enableAI: opts.enableAI ?? false,
    useDefaultSlots: false,
    ...opts,
  });
}

function countByType(units: Array<{ type: string }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const u of units) {
    counts[u.type] = (counts[u.type] || 0) + 1;
  }
  return counts;
}

// =========================================================================
// 1. Contracts & Loadout Definitions
// =========================================================================

test('TACTICAL_GAUNTLET_CONFIG defines mode id, 3 loadouts (>=1 engineer + >=1 towrig), and normalizers', () => {
  assert.equal(normalizeGameModeId('tactical_gauntlet'), 'tactical_gauntlet');
  assert.equal(normalizeGameModeId('unknown_mode'), 'skirmish');

  assert.equal(normalizeGauntletLoadoutId('combined_arms'), 'combined_arms');
  assert.equal(normalizeGauntletLoadoutId('stealth_specops'), 'stealth_specops');
  assert.equal(normalizeGauntletLoadoutId('heavy_breacher'), 'heavy_breacher');
  assert.equal(normalizeGauntletLoadoutId('bogus'), 'combined_arms');

  for (const [id, expected] of Object.entries(EXPECTED_GAUNTLET_LOADOUTS) as Array<
    [GauntletLoadoutId, Record<string, number>]
  >) {
    const spec = getGauntletLoadoutSpec(id);
    assert.equal(spec.id, id);
    assert.ok(GAUNTLET_LOADOUTS[id]);
    const actual: Record<string, number> = {};
    let total = 0;
    for (const entry of spec.units) {
      assert.ok(UNITS[entry.type as keyof typeof UNITS], `unit type ${entry.type} exists in UNITS`);
      actual[entry.type] = (actual[entry.type] || 0) + entry.count;
      total += entry.count;
    }
    assert.deepEqual(actual, expected);
    assert.equal(spec.totalUnits, total);
    assert.ok((actual.engineer || 0) >= 1, `${id} includes >= 1 engineer`);
    assert.ok((actual.towrig || 0) >= 1, `${id} includes >= 1 towrig`);
  }

  const normCfg = normalizeGauntletConfig({
    loadout: 'invalid' as GauntletLoadoutId,
    operationId: '  gauntlet_blackout  ',
    objectives: [
      { id: 'p1', label: 'Power Down', priority: 'primary', kind: 'blackout', tx: 20, tz: 30 },
      {
        id: 's1',
        label: 'Secondary',
        priority: 'secondary',
        kind: 'reach',
        x: 100,
        z: 120,
        radius: 10,
      },
    ],
    checkpoints: [{ id: 'cp1', label: 'Bridgehead', tx: 15, tz: 18, radius: 9 }],
  } as unknown as Partial<GauntletConfig>);
  assert.equal(normCfg.loadout, TACTICAL_GAUNTLET_CONFIG.defaults.loadout);
  assert.equal(normCfg.operationId, 'gauntlet_blackout');
  assert.equal(normCfg.allowSapperCapture, true);
  assert.equal(normCfg.allowSkydrop, true);
  assert.equal(normCfg.objectives.length, 2);
  assert.equal(normCfg.objectives[0].x, 20.5 * TILE_SIZE);
  assert.equal(normCfg.objectives[0].z, 30.5 * TILE_SIZE);
  assert.equal(normCfg.checkpoints[0].x, 15.5 * TILE_SIZE);
  assert.equal(normCfg.checkpoints[0].z, 18.5 * TILE_SIZE);
  assert.equal(normalizeGauntletObjective(null), null);
  assert.equal(normalizeGauntletCheckpoint(null), null);
});

// =========================================================================
// 2. Zero Cross-Mode Interference
// =========================================================================

test('Skirmish, Siege Protocol, Monolith Siege, Nomadic Protocol, and Doomsday Protocol remain unaffected', () => {
  const skirmA = new Simulation(asSimMap(generateMap('rustbasin', 210)), { enableAI: false, seed: 210 });
  const skirmB = new Simulation(asSimMap(generateMap('rustbasin', 210)), {
    enableAI: false,
    seed: 210,
    gameMode: 'skirmish',
  });

  assert.equal(skirmA.gameMode, 'skirmish');
  assert.equal(skirmA.tacticalGauntlet, null);
  assert.equal(skirmA.gauntletConfig, null);
  assert.ok(skirmA.buildings.some((b) => b.team === 0 && b.type === 'yard'));
  assert.ok(skirmA.canQueueProduction(0, 'building', 'power'));

  for (let i = 0; i < 30; i++) {
    skirmA.step(SIM_DT);
    skirmB.step(SIM_DT);
  }
  assert.equal(checkpointHash(skirmA), checkpointHash(skirmB));

  const otherModes: Array<[GameModeId, Partial<SimulationOptions>]> = [
    ['siege_protocol', { siegeConfig: { variant: 'holdout_15' } }],
    ['monolith_siege', { monolithSiegeConfig: { siegeDurationSec: 900 } }],
    ['nomadic_mcv', { nomadicConfig: { depletionRate: 'fast' } }],
    ['superweapon_race', { superweaponConfig: { economyPace: 'fast' } }],
  ];
  for (const [mode, extra] of otherModes) {
    const other = new Simulation(asSimMap(generateMap('rustbasin', 210)), {
      enableAI: false,
      seed: 210,
      gameMode: mode,
      ...extra,
    });
    assert.equal(other.gameMode, mode);
    assert.equal(other.tacticalGauntlet, null);
    assert.equal(other.gauntletConfig, null);
  }
});

// =========================================================================
// 3. All 3 Loadouts Spawn Cleanly (1P Solo & 2P Co-op Split)
// =========================================================================

test('All 3 Strike Loadouts spawn exact compositions with zero Yards/Refineries in 1P Solo and 2P Co-op', () => {
  for (const [loadout, expected] of Object.entries(EXPECTED_GAUNTLET_LOADOUTS) as Array<
    [GauntletLoadoutId, Record<string, number>]
  >) {
    // 1P Solo
    const solo = makeGauntletSim({ seed: 301, gauntletConfig: { loadout } });
    assert.ok(solo.tacticalGauntlet);
    assert.equal(solo.buildings.length, 0, `${loadout} 1P spawns zero Construction Yards or Refineries`);
    const p0Units = solo.units.filter((u) => u.team === 0 && u.hp > 0);
    assert.deepEqual(countByType(p0Units), expected, `${loadout} 1P spawns exact loadout`);
    assert.equal(solo.units.filter((u) => u.team === 1).length, 0, 'hostile team spawns no skirmish escorts');
    assert.equal(solo.tacticalGauntlet.initialSquadCount, getGauntletLoadoutSpec(loadout).totalUnits);

    // 2P Co-op + 1 Hostile Garrison
    const coop = makeGauntletSim({
      seed: 302,
      gauntletConfig: { loadout },
      slots: [
        { name: 'Alpha', isHuman: true, allianceTeam: 1, faction: 'ironbloom' },
        { name: 'Bravo', isHuman: true, allianceTeam: 1, faction: 'glassbone' },
        { name: 'Garrison', isHuman: false, allianceTeam: 2, faction: 'aurelia' },
      ],
    });
    assert.ok(coop.tacticalGauntlet);
    assert.equal(coop.buildings.length, 0, `${loadout} 2P spawns zero bases`);
    assert.deepEqual(coop.tacticalGauntlet.playerTeams, [0, 1]);
    assert.deepEqual(coop.tacticalGauntlet.hostileTeams, [2]);

    const t0Units = coop.units.filter((u) => u.team === 0 && u.hp > 0);
    const t1Units = coop.units.filter((u) => u.team === 1 && u.hp > 0);
    assert.ok(t0Units.length >= 3, `${loadout} 2P P1 receives a real slice`);
    assert.ok(t1Units.length >= 3, `${loadout} 2P P2 receives a real slice`);
    assert.deepEqual(countByType([...t0Units, ...t1Units]), expected, `${loadout} 2P combined total matches loadout`);

    const splitPreview = splitGauntletLoadout(loadout, 2);
    assert.equal(splitPreview[0].length, t0Units.length);
    assert.equal(splitPreview[1].length, t1Units.length);
    assert.equal(coop.tacticalGauntlet.initialSquadCount, getGauntletLoadoutSpec(loadout).totalUnits);
  }
});

// =========================================================================
// 4. Zero-Base Enforcement + Sapper Capture + Skydrop Pad Allowance
// =========================================================================

test('Zero-base mode rejects queueBuilding/placeBuilding/trainUnit/deployMcv while allowing Sapper capture & skydrop_pad', () => {
  const sim = makeGauntletSim({ seed: 410, gauntletConfig: { loadout: 'combined_arms' } });
  const ts0 = sim.teams[0];
  ts0.credits = 5000;
  ts0.alloy = 1500;

  // Direct API rejections
  assert.equal(sim.canQueueProduction(0, 'building', 'power'), false);
  assert.equal(sim.getProductionFailureReason(0, 'building', 'power')?.code, 'ZERO_BASE_MODE');
  assert.equal(sim.queueProduction(0, 'building', 'power'), false);

  assert.equal(sim.canQueueProduction(0, 'droid', 'droid'), false);
  assert.equal(sim.getProductionFailureReason(0, 'droid', 'droid')?.code, 'ZERO_BASE_MODE');
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), false);

  assert.equal(sim.getBuildCostFailureReason(0, 'power')?.code, 'ZERO_BASE_MODE');
  assert.equal(sim.getPlacementFailureReason(0, 'power', 40, 40), 'ZERO_BASE_MODE');
  assert.equal(sim.canPlaceBuilding(0, 'power', 40, 40), false);
  assert.equal(sim.placeBuilding(0, 'power', 40, 40), null);

  // NetCommand pre-check & execution rejections
  assert.equal(sim.getNetCommandFailureReason(0, 'queueBuilding', { type: 'power' })?.code, 'ZERO_BASE_MODE');
  assert.equal(sim.executeNetCommand(0, 'queueBuilding', { type: 'power' }), false);

  assert.equal(
    sim.getNetCommandFailureReason(0, 'placeBuilding', { type: 'power', tx: 40, tz: 40 })?.code,
    'ZERO_BASE_MODE'
  );
  assert.equal(sim.executeNetCommand(0, 'placeBuilding', { type: 'power', tx: 40, tz: 40 }), false);

  assert.equal(
    sim.getNetCommandFailureReason(0, 'trainUnit', { type: 'tank', category: 'vehicle' })?.code,
    'ZERO_BASE_MODE'
  );
  assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'tank', category: 'vehicle' }), false);

  assert.equal(sim.getNetCommandFailureReason(0, 'deployMcv', {})?.code, 'ZERO_BASE_MODE');
  assert.equal(sim.executeNetCommand(0, 'deployMcv', { unitId: 1 }), false);
  assert.equal(sim.getNetCommandFailureReason(0, 'packYard', {})?.code, 'ZERO_BASE_MODE');
  assert.equal(sim.getNetCommandFailureReason(0, 'upgradeYard', {})?.code, 'ZERO_BASE_MODE');

  // Scenario setup with free: true works cleanly; Sapper captures enemy building (and even after capturing a droidbay, training stays rejected)
  const enemyBay = sim.placeBuilding(1, 'droidbay', 60, 60, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(enemyBay, 'free: true places scenario/enemy structures');
  const sapper = sim.units.find((u) => u.team === 0 && u.type === 'engineer');
  assert.ok(sapper);
  sapper.x = enemyBay.x + enemyBay.w * TILE_SIZE * 0.5 + 1.0;
  sapper.z = enemyBay.z;
  assert.equal(sim.issueEngineerAction([sapper.id], enemyBay.id), true);
  for (let i = 0; i < 10; i++) sim.step(SIM_DT);

  assert.equal(enemyBay.team, 0, 'Sapper captures enemy structure in tactical_gauntlet');
  assert.equal(
    sim.executeNetCommand(0, 'trainUnit', { type: 'droid', category: 'droid' }),
    false,
    'training remains disabled even after capturing a droidbay'
  );

  // Add a fresh Sapper and verify skydrop_pad landmark capture + reinforcement calldown work
  const sapper2 = sim.spawnUnit(0, 'engineer', 50, 50, 0);
  assert.ok(sapper2);
  const skydropLm = sim.worldMechanics.techLandmarks.find((lm) => lm.type === 'skydrop_pad');
  assert.ok(skydropLm, 'map has a skydrop_pad landmark');
  sapper2.x = skydropLm.x + 1.0;
  sapper2.z = skydropLm.z;
  assert.equal(
    sim.executeNetCommand(0, 'captureLandmark', {
      unitIds: [sapper2.id],
      landmarkId: skydropLm.id,
    }),
    true,
    'Sapper captures skydrop_pad via net command'
  );
  assert.equal(skydropLm.owner, 0);

  const countBeforeDrop = sim.units.filter((u) => u.team === 0 && u.hp > 0).length;
  assert.equal(
    sim.executeNetCommand(0, 'triggerDropPod', { x: sapper2.x + 4, z: sapper2.z + 4 }),
    true,
    'skydrop_pad calldown succeeds in tactical_gauntlet'
  );
  const countAfterDrop = sim.units.filter((u) => u.team === 0 && u.hp > 0).length;
  assert.equal(countAfterDrop, countBeforeDrop + 4, 'drop pod spawns 3 droids + 1 rocket');
});

// =========================================================================
// 5. Objectives (destroy, capture, reach, blackout) & Checkpoints
// =========================================================================

test('Deterministic evaluation of destroy, capture, reach, blackout objectives and checkpoints', () => {
  const sim = makeGauntletSim({ seed: 515, gauntletConfig: { loadout: 'stealth_specops' } });
  const tg = sim.tacticalGauntlet;
  assert.ok(tg);

  const enemyPower = sim.placeBuilding(1, 'power', 50, 50, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  const enemyTurret = sim.placeBuilding(1, 'turret', 56, 50, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(enemyPower && enemyTurret);

  const spire = sim.worldMechanics.techLandmarks.find((lm) => lm.type === 'overwatch_spire');
  assert.ok(spire);

  const cpX = 72 * TILE_SIZE;
  const cpZ = 72 * TILE_SIZE;
  const reachX = 80 * TILE_SIZE;
  const reachZ = 80 * TILE_SIZE;

  tg.setCheckpoints([{ id: 'cp_mid', label: 'Relay Ridge', x: cpX, z: cpZ, radius: 8 }]);
  tg.setObjectives([
    {
      id: 'obj_blackout',
      label: 'Cut Sector Power',
      priority: 'primary',
      kind: 'blackout',
      targetBuildingIds: [enemyPower.id],
    },
    {
      id: 'obj_destroy',
      label: 'Destroy Bunker Turret',
      priority: 'primary',
      kind: 'destroy',
      targetBuildingIds: [enemyTurret.id],
    },
    {
      id: 'obj_capture',
      label: 'Capture Overwatch Spire',
      priority: 'primary',
      kind: 'capture',
      targetLandmarkIds: [spire.id],
    },
    {
      id: 'obj_reach',
      label: 'Reach Extraction',
      priority: 'secondary',
      kind: 'reach',
      x: reachX,
      z: reachZ,
      radius: 8,
    },
  ]);

  // Step 1: nothing completed yet
  sim.step(SIM_DT);
  let st = tg.getState();
  assert.equal(st.primaryCompleted, 0);
  assert.equal(st.primaryTotal, 3);
  assert.equal(st.secondaryCompleted, 0);
  assert.equal(st.checkpoints[0].reached, false);
  assert.equal(sim.gameOver, false);

  // Checkpoint + Secondary Reach
  const skimmer = sim.units.find((u) => u.team === 0 && u.type === 'skimmer');
  assert.ok(skimmer);
  skimmer.x = cpX;
  skimmer.z = cpZ;
  sim.step(SIM_DT);
  st = tg.getState();
  assert.equal(st.checkpoints[0].reached, true);
  assert.ok((st.checkpoints[0].reachedAtSec ?? 0) > 0);

  skimmer.x = reachX;
  skimmer.z = reachZ;
  sim.step(SIM_DT);
  st = tg.getState();
  assert.equal(st.secondaryCompleted, 1);
  assert.equal(sim.gameOver, false, 'secondary completion alone does not end match');

  // Blackout via EMP/sabotage/destruction
  enemyPower.hp = 0;
  sim._cleanupDead();
  sim.step(SIM_DT);
  st = tg.getState();
  assert.equal(st.objectives.find((o) => o.id === 'obj_blackout')?.completed, true);
  assert.equal(st.primaryCompleted, 1);
  assert.equal(sim.gameOver, false);

  // Capture Overwatch Spire
  const sapper = sim.units.find((u) => u.team === 0 && u.type === 'engineer');
  assert.ok(sapper);
  sapper.x = spire.x + 1.0;
  sapper.z = spire.z;
  assert.ok(sim.worldMechanics.captureLandmark(sapper, spire.id));
  sim.step(SIM_DT);
  st = tg.getState();
  assert.equal(st.objectives.find((o) => o.id === 'obj_capture')?.completed, true);
  assert.equal(st.primaryCompleted, 2);
  assert.equal(sim.gameOver, false);

  // Destroy final primary target -> Victory!
  enemyTurret.hp = 0;
  sim._cleanupDead();
  sim.step(SIM_DT);
  st = tg.getState();
  assert.equal(st.allPrimaryComplete, true);
  assert.equal(st.outcome, 'victory');
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'gauntlet_victory');
  assert.equal(sim.winner, 0);
  assert.equal(st.medal, 'gold');

  // Also test blackout via streetTransformers directly
  const simTf = makeGauntletSim({ seed: 516 });
  assert.ok(simTf.tacticalGauntlet);
  const tf = simTf.hazards.streetTransformers[0];
  assert.ok(tf);
  simTf.tacticalGauntlet.setObjectives([
    {
      id: 'tf_blackout',
      label: 'Pop Transformer',
      priority: 'primary',
      kind: 'blackout',
      targetTransformerIds: [tf.id],
    },
  ]);
  simTf.step(SIM_DT);
  assert.equal(simTf.gameOver, false);
  simTf.hazards.damageTransformer(tf.id, 999, null);
  simTf.step(SIM_DT);
  assert.equal(simTf.gameOver, true);
  assert.equal(simTf.victoryReason, 'gauntlet_victory');
});

// =========================================================================
// 6. Squad-Wipe Defeat, Pending Skydrop Grace & Garrisoned Squad Protection
// =========================================================================

test('Defeat triggers when all combat/specialist units are lost and no pending skydrops remain', () => {
  const sim = makeGauntletSim({ seed: 610, gauntletConfig: { loadout: 'heavy_breacher' } });
  const tg = sim.tacticalGauntlet;
  assert.ok(tg);
  tg.setObjectives([
    {
      id: 'hold',
      label: 'Eliminate Target',
      priority: 'primary',
      kind: 'destroy',
      targetBuildingType: 'turret',
    },
  ]);

  // Queue a pending skydrop before wiping the starting squad
  const drop = tg.queueSkydrop(0, 48, 48, 0.5, ['droid', 'rocket']);
  assert.ok(drop);
  assert.equal(tg.getPendingSkydropCount(), 1);

  for (const u of sim.units) {
    if (u.team === 0) u.hp = 0;
  }
  sim._cleanupDead();
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, false, 'pending skydrop prevents premature defeat');
  assert.equal(tg.getState().outcome, 'ongoing');

  // Advance until pending skydrop lands (~0.5s = 10 ticks)
  for (let i = 0; i < 15; i++) sim.step(SIM_DT);
  assert.equal(tg.getPendingSkydropCount(), 0);
  const droppedUnits = sim.units.filter((u) => u.team === 0 && u.hp > 0);
  assert.equal(droppedUnits.length, 2, 'pending skydrop landed 2 reinforcement units');
  assert.equal(sim.gameOver, false);

  // Now wipe the remaining units with no pending skydrops -> Defeat!
  for (const u of droppedUnits) u.hp = 0;
  sim._cleanupDead();
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'gauntlet_defeat');
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(tg.getState().outcome, 'defeat');
  assert.equal(tg.getState().medal, null);

  // Garrisoned infantry keep the strike squad alive when all field units fall
  const simGarrison = makeGauntletSim({ seed: 611, gauntletConfig: { loadout: 'combined_arms' } });
  assert.ok(simGarrison.tacticalGauntlet);
  simGarrison.tacticalGauntlet.setObjectives([
    {
      id: 'hold_g',
      label: 'Eliminate Target',
      priority: 'primary',
      kind: 'destroy',
      targetBuildingType: 'turret',
    },
  ]);
  const garrison = simGarrison.worldMechanics.garrisons[0];
  const rocket = simGarrison.units.find((u) => u.team === 0 && u.type === 'rocket');
  assert.ok(garrison && rocket);
  rocket.x = garrison.x;
  rocket.z = garrison.z;
  assert.equal(simGarrison.worldMechanics.enterGarrison(rocket, garrison.id), true);
  for (const u of simGarrison.units) {
    if (u.team === 0) u.hp = 0;
  }
  simGarrison._cleanupDead();
  simGarrison.step(SIM_DT);
  assert.equal(simGarrison.gameOver, false, 'garrisoned infantry prevent false squad-wipe defeat');
  assert.equal(simGarrison.tacticalGauntlet.countAlivePlayerSquadUnits(), 1);
});

// =========================================================================
// 7. Gold / Silver / Bronze Medal Scoring
// =========================================================================

test('Deterministic Gold / Silver / Bronze medal scoring from time, preservation %, and secondary solves', () => {
  const gold = evaluateGauntletMedal({
    completionTimeSec: 300,
    squadAlive: 8,
    squadInitial: 10,
    secondaryCompleted: 1,
    secondaryTotal: 1,
  });
  assert.equal(gold.medal, 'gold');
  assert.equal(gold.squadPreservationPct, 80);
  assert.equal(gold.secondaryPct, 100);

  // Missed secondary -> Silver (even with fast time & high preservation)
  const silverMissedSecondary = evaluateGauntletMedal({
    completionTimeSec: 300,
    squadAlive: 8,
    squadInitial: 10,
    secondaryCompleted: 0,
    secondaryTotal: 1,
  });
  assert.equal(silverMissedSecondary.medal, 'silver');

  // Slower time & 50% preservation -> Silver
  const silverTime = evaluateGauntletMedal({
    completionTimeSec: 600,
    squadAlive: 5,
    squadInitial: 10,
    secondaryCompleted: 1,
    secondaryTotal: 1,
  });
  assert.equal(silverTime.medal, 'silver');

  // Over Silver time limit -> Bronze
  const bronzeSlow = evaluateGauntletMedal({
    completionTimeSec: 900,
    squadAlive: 9,
    squadInitial: 10,
    secondaryCompleted: 1,
    secondaryTotal: 1,
  });
  assert.equal(bronzeSlow.medal, 'bronze');

  // Heavy losses (<40% preservation) -> Bronze
  const bronzeLosses = evaluateGauntletMedal({
    completionTimeSec: 250,
    squadAlive: 2,
    squadInitial: 10,
    secondaryCompleted: 1,
    secondaryTotal: 1,
  });
  assert.equal(bronzeLosses.medal, 'bronze');
});

// =========================================================================
// 8. Determinism, Save/Restore, Replay v2 Keyframes & NetSync Full + Delta
// =========================================================================

test('Determinism, Save/Restore, Replay v2 keyframes, and NetSync full + delta round-trips preserve Tactical Gauntlet state', () => {
  const cfg = {
    loadout: 'heavy_breacher' as const,
    operationId: 'op_roundtrip',
    objectives: [
      {
        id: 'p1',
        label: 'Reach Zone',
        priority: 'primary' as const,
        kind: 'reach' as const,
        x: 100,
        z: 100,
        radius: 10,
      },
      {
        id: 's1',
        label: 'Optional Capture',
        priority: 'secondary' as const,
        kind: 'capture' as const,
        targetLandmarkType: 'skydrop_pad',
      },
    ],
    checkpoints: [{ id: 'cp1', label: 'Rally Point', x: 64, z: 64, radius: 12 }],
  } as unknown as Partial<GauntletConfig>;

  const simA = makeGauntletSim({ seed: 910, gauntletConfig: cfg });
  const simB = makeGauntletSim({ seed: 910, gauntletConfig: cfg });
  assert.ok(simA.tacticalGauntlet && simB.tacticalGauntlet);

  stepTicks(simA, 40);
  stepTicks(simB, 40);
  assert.equal(simA.rng.state, simB.rng.state);
  assert.deepEqual(simA.tacticalGauntlet.getState(), simB.tacticalGauntlet.getState());
  assert.equal(checkpointHash(simA), checkpointHash(simB));

  // Queue a pending skydrop and reach checkpoint before Save/Load
  assert.ok(simA.tacticalGauntlet.queueSkydrop(0, 72, 72, 2.0, ['droid', 'rocket']));
  const tankA = simA.units.find((u) => u.team === 0 && u.type === 'tank');
  assert.ok(tankA);
  tankA.x = 64;
  tankA.z = 64;
  simA.step(SIM_DT);
  assert.equal(simA.tacticalGauntlet.getState().checkpoints[0].reached, true);

  // Save & Restore
  const saved = deepClone(simA.serializeState());
  assert.equal(saved.gameMode, 'tactical_gauntlet');
  assert.equal((saved.gauntletConfig as GauntletConfig | undefined)?.loadout, 'heavy_breacher');

  const restored = new Simulation(asSimMap(generateMap('rustbasin', 910)), { enableAI: false, seed: 910 });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.gameMode, 'tactical_gauntlet');
  assert.ok(restored.tacticalGauntlet);
  assert.deepEqual(restored.tacticalGauntlet.getState(), simA.tacticalGauntlet.getState());

  for (let i = 0; i < 20; i++) {
    simA.step(SIM_DT);
    restored.step(SIM_DT);
  }
  assert.equal(checkpointHash(restored), checkpointHash(simA));
  assert.deepEqual(restored.tacticalGauntlet.getState(), simA.tacticalGauntlet.getState());

  // Replay v2 Keyframe capture & restore
  const kf = simA.captureKeyframe();
  const expectedRng = simA.rng.state;
  const expectedState = deepClone(simA.tacticalGauntlet.getState());
  tankA.x = 100;
  tankA.z = 100;
  for (let i = 0; i < 30; i++) simA.step(SIM_DT); // Triggers reach victory + lands skydrop
  assert.equal(simA.gameOver, true);
  assert.equal(simA.tacticalGauntlet.getState().outcome, 'victory');

  assert.equal(simA.restoreKeyframe(kf), true);
  assert.equal(simA.gameOver, false);
  assert.equal(simA.rng.state, expectedRng);
  assert.deepEqual(simA.tacticalGauntlet.getState(), expectedState);

  // NetSync full + delta round-trip
  const guest = new Simulation(asSimMap(generateMap('rustbasin', 910)), {
    enableAI: false,
    seed: 910,
    isNetClient: true,
  });
  const { deltaSnap: delta } = syncGuestFullAndDelta(
    simA,
    guest,
    () => {
      assert.equal(guest.gameMode, 'tactical_gauntlet');
      assert.equal(guest.gauntletConfig?.loadout, 'heavy_breacher');
      assert.ok(guest.tacticalGauntlet);
      assert.equal(guest.tacticalGauntlet.getState().checkpoints[0].reached, true);
      assert.equal(guest.tacticalGauntlet.getState().pendingSkydropCount, 1);

      // Advance host to complete primary reach objective -> Victory
      const hostTank = simA.units.find((u) => u.team === 0 && u.type === 'tank');
      assert.ok(hostTank);
      hostTank.x = 100;
      hostTank.z = 100;
      stepTicks(simA, 30);
      assert.equal(simA.gameOver, true);
    },
    100
  );
  assert.equal((delta as unknown as Record<string, unknown>).delta, true);
  assert.ok(
    (delta as unknown as Record<string, unknown>).tacticalGauntlet,
    'delta snapshot carries tacticalGauntlet state update'
  );
  assert.equal(guest.gameOver, true);
  assert.equal(guest.victoryReason, 'gauntlet_victory');
  assert.ok(guest.tacticalGauntlet);
  assert.equal(guest.tacticalGauntlet.getState().outcome, 'victory');
  const medal = guest.tacticalGauntlet.getState().medal;
  assert.ok(medal && ['gold', 'silver', 'bronze'].includes(medal));

  // Legacy Skirmish save without gauntlet fields restores cleanly to Skirmish
  assertLegacySkirmishRestore(restored, ['gauntletConfig', 'tacticalGauntlet']);
});
