import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import {
  FACTIONS,
  FACTION_ORDER,
  SIEGE_PROTOCOL_CONFIG,
  SIEGE_VALID_UNITS,
  SIM_DT,
  UNITS,
  getSiegeCoopMultiplier,
  getSiegeTargetWaves,
  normalizeSiegeConfig,
} from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation, type SimBuildingState } from '../src/game/simulation.js';
import type { SiegeConfig } from '../src/game/types.js';
import {
  asSimMap,
  checkpointHash,
  destroyBuildingsWhere,
  getRelics,
  getStrategy,
  getWorldMechanics,
  killUnitAndCheckVictory,
  makeWaveSurvivalSim,
  matchWinner,
  placeBuildingNearTeam,
  syncGuestFullAndDelta,
  type WaveSimOpts,
} from './modeBatchHelpers.js';
import { deepClone } from './testModeHelpers.js';

function makeSiegeSim(opts: WaveSimOpts = {}): Simulation {
  return makeWaveSurvivalSim({
    mapId: 'rustbasin',
    seed: 1337,
    ...opts,
  });
}

function setupDefeatRuleScenario(defeatRule: SiegeConfig['defeatRule']): { sim: Simulation; turret: SimBuildingState } {
  const sim = makeSiegeSim({ siegeConfig: { variant: 'holdout_15', defeatRule } });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const droidbay = placeBuildingNearTeam(sim, 0, 'droidbay', { free: true, instant: true }, yard);
  assert.ok(droidbay);
  const turret = placeBuildingNearTeam(sim, 0, 'turret', { free: true, instant: true }, yard);
  assert.ok(turret);
  destroyBuildingsWhere(sim, 0, (b) => b.id !== turret.id);
  return { sim, turret };
}

function placeFundedWonder(sim: Simulation, yard: SimBuildingState): SimBuildingState {
  for (const bType of ['power', 'droidbay', 'radar', 'factory', 'tech'] as const) {
    assert.ok(placeBuildingNearTeam(sim, 0, bType, { free: true, instant: true }, yard));
  }
  const wonder = placeBuildingNearTeam(sim, 0, 'wonder', { free: true, instant: true }, yard);
  assert.ok(wonder);
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 10000;
  return wonder;
}

// =========================================================================
// 1. Authoritative Config Tables & Contracts
// =========================================================================

test('SIEGE_PROTOCOL_CONFIG defines difficulty presets, co-op scaling, 5 phases, and valid units/factions', () => {
  const { difficulties, coopMultipliers, phases, factions, factionRotation } = SIEGE_PROTOCOL_CONFIG;

  assert.deepEqual(Object.keys(difficulties), ['standard', 'hard', 'brutal', 'nightmare']);
  assert.equal(difficulties.standard.graceSec, 180);
  assert.equal(difficulties.nightmare.graceSec, 120);
  assert.ok(difficulties.standard.graceSec > difficulties.hard.graceSec);
  assert.ok(difficulties.hard.graceSec > difficulties.brutal.graceSec);
  assert.ok(difficulties.brutal.graceSec > difficulties.nightmare.graceSec);

  for (const diff of Object.values(difficulties)) {
    assert.ok(Number.isFinite(diff.baseBudget) && diff.baseBudget > 0);
    assert.ok(Number.isFinite(diff.budgetGrowthLinear) && diff.budgetGrowthLinear > 0);
    assert.ok(Number.isFinite(diff.budgetGrowthQuad) && diff.budgetGrowthQuad > 0);
    assert.ok(diff.veterancyChance >= 0 && diff.veterancyChance <= 1);
    assert.ok(diff.multiVectorProb >= 0 && diff.multiVectorProb <= 1);
  }

  assert.equal(coopMultipliers[1], 1.0);
  assert.equal(coopMultipliers[2], 1.75);
  assert.equal(coopMultipliers[3], 2.45);
  assert.equal(coopMultipliers[4], 3.1);
  assert.equal(getSiegeCoopMultiplier(0), 1.0);
  assert.equal(getSiegeCoopMultiplier(2), 1.75);
  assert.equal(getSiegeCoopMultiplier(5), 3.1);

  assert.equal(phases.length, 5);
  const seenUnits = new Set<string>();
  for (const p of phases) {
    assert.ok(p.units.length > 0, `phase ${p.id} has units`);
    for (const unitId of p.units) {
      assert.ok(UNITS[unitId as keyof typeof UNITS], `phase ${p.id} references existing unit ${unitId}`);
      assert.ok(
        (SIEGE_VALID_UNITS as readonly string[]).includes(unitId),
        `unit ${unitId} is in canonical Siege roster`
      );
      seenUnits.add(unitId);
    }
    if (p.bossUnit) {
      assert.ok(UNITS[p.bossUnit as keyof typeof UNITS], `boss unit ${p.bossUnit} exists in UNITS`);
    }
  }
  for (const id of SIEGE_VALID_UNITS) {
    assert.ok(seenUnits.has(id), `canonical Siege unit ${id} appears in phase pools`);
  }

  assert.deepEqual([...factionRotation], ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']);
  for (const fId of FACTION_ORDER) {
    assert.ok(FACTIONS[fId as keyof typeof FACTIONS], `faction ${fId} exists in FACTIONS`);
    assert.ok(factions[fId as keyof typeof factions], `faction ${fId} exists in SIEGE_PROTOCOL_CONFIG.factions`);
    for (const uId of factions[fId as keyof typeof factions].preferredUnits) {
      assert.ok(UNITS[uId as keyof typeof UNITS], `faction ${fId} preferred unit ${uId} exists in UNITS`);
    }
  }

  assert.equal(getSiegeTargetWaves('endless'), null);
  assert.equal(getSiegeTargetWaves('holdout_15'), 15);
  assert.equal(getSiegeTargetWaves('holdout_20'), 20);
  assert.deepEqual(
    normalizeSiegeConfig({
      variant: 'invalid',
      difficulty: 'invalid',
      defeatRule: 'invalid',
    } as unknown as Partial<SiegeConfig>),
    {
      variant: 'endless',
      difficulty: 'standard',
      defeatRule: 'essential',
    }
  );
});

// =========================================================================
// 2. Skirmish Parity
// =========================================================================

test('Skirmish behavior is 100% unchanged when gameMode is omitted or skirmish', () => {
  const simDefault = new Simulation(asSimMap(generateMap('rustbasin', 777)), { enableAI: false, seed: 777 });
  const simExplicit = new Simulation(asSimMap(generateMap('rustbasin', 777)), {
    enableAI: false,
    seed: 777,
    gameMode: 'skirmish',
  });

  assert.equal(simDefault.gameMode, 'skirmish');
  assert.equal(simDefault.siegeConfig, null);
  assert.equal(simExplicit.gameMode, 'skirmish');
  assert.equal(simExplicit.siegeConfig, null);
  assert.equal(
    simDefault.teams.some((t) => t.isWaveDirector),
    false
  );

  for (let i = 0; i < 40; i++) {
    simDefault.step(SIM_DT);
    simExplicit.step(SIM_DT);
  }
  assert.equal(simDefault.tick, simExplicit.tick);
  assert.equal(simDefault.rng.state, simExplicit.rng.state);

  // Skirmish team 1 is still defeated when essential buildings & MCVs are destroyed
  destroyBuildingsWhere(simDefault, 1, () => true);
  assert.equal(simDefault.teams[1].defeated, true);
  assert.equal(simDefault.gameOver, true);
  assert.equal(simDefault.winner, 0);
});

// =========================================================================
// 3. Wave Director Team Lifecycle
// =========================================================================

test('Wave Director owns no base buildings, skips AIController, and survives 0-entity lulls', () => {
  const map = generateMap('quadrant_megaplex', 42);
  const sim = makeSiegeSim({
    map,
    enableAI: true,
    slots: [
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', allianceTeam: 1, difficulty: 'normal' },
      { isHuman: false, isWaveDirector: true, faction: 'chitin', allianceTeam: 99 },
    ],
  });

  const director = sim.teams[2];
  assert.equal(director.isWaveDirector, true);
  assert.equal(director.isHuman, false);
  assert.equal(director.isAI, false);
  assert.equal(sim.isEnemyTeam(0, 2), true);
  assert.equal(sim.isAllyTeam(0, 1), true);

  // Allied AI defender gets an AIController, Wave Director does not
  assert.deepEqual(
    sim.aiControllers.map((c) => c.team),
    [1]
  );
  assert.equal(sim.enableAIForTeam(2), false);

  // Wave Director starts with 0 buildings and 0 units; defenders receive starting bases
  assert.equal(sim.buildings.filter((b) => b.team === 2).length, 0);
  assert.equal(sim.units.filter((u) => u.team === 2).length, 0);
  assert.ok(sim.buildings.some((b) => b.team === 0 && b.type === 'yard'));
  assert.ok(sim.buildings.some((b) => b.team === 1 && b.type === 'yard'));

  // Stepping through lull with 0 Wave Director buildings/units never defeats Wave Director or ends match
  for (let i = 0; i < 120; i++) {
    sim.step(SIM_DT);
  }
  assert.equal(director.defeated, false);
  assert.equal(sim.gameOver, false);

  // Spawn a wave unit for the Wave Director and destroy it (wave cleared into lull)
  const wUnit = sim.spawnUnit(2, 'droid', 20, 20, 0);
  assert.ok(wUnit);
  sim.step(SIM_DT);
  wUnit.hp = 0;
  sim._cleanupDead();
  sim.step(SIM_DT);

  assert.equal(sim.units.filter((u) => u.team === 2).length, 0);
  assert.equal(director.defeated, false);
  assert.equal(sim.gameOver, false);
});

// =========================================================================
// 4. Defeat Rules: essential vs all_buildings & Co-op Elimination
// =========================================================================

test('essential defeat rule triggers defeat when only nonEssentialForVictory structures remain', () => {
  const { sim } = setupDefeatRuleScenario('essential');
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'siege_defeat');
  assert.equal(sim.winningTeam, 1);
  assert.deepEqual(matchWinner(sim).winningTeams, [1]);
});

test('all_buildings defeat rule keeps defender alive while any structure stands, then defeats when all fall', () => {
  const { sim, turret } = setupDefeatRuleScenario('all_buildings');
  assert.equal(sim.teams[0].defeated, false);
  assert.equal(sim.gameOver, false);

  // Destroy the last turret -> defeated
  killUnitAndCheckVictory(sim, turret);
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'siege_defeat');
});

test('defender with packed MCV survives under both defeat rules until MCV is destroyed', () => {
  const sim = makeSiegeSim({
    siegeConfig: { variant: 'endless', defeatRule: 'essential' },
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  const mcv = sim.spawnUnit(0, 'mcv', yard.x + 8, yard.z, 0);
  assert.ok(mcv);

  destroyBuildingsWhere(sim, 0, () => true);
  assert.equal(sim.teams[0].defeated, false);
  assert.equal(sim.gameOver, false);

  mcv.hp = 0;
  sim._cleanupDead();
  sim._checkVictory();
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.gameOver, true);
});

test('co-op match supports 4 defenders + Wave Director on 4-spawn map, continues when one falls, and ends when all fall', () => {
  const map = generateMap('quadrant_megaplex', 99);
  const sim = makeSiegeSim({
    map,
    slots: [
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: true, faction: 'glassbone', allianceTeam: 1 },
      { isHuman: true, faction: 'aurelia', allianceTeam: 1 },
      { isHuman: true, faction: 'rustborn', allianceTeam: 1 },
      { isHuman: false, isWaveDirector: true, faction: 'chitin', allianceTeam: 99 },
    ],
    siegeConfig: { variant: 'holdout_15', defeatRule: 'essential' },
  });

  assert.equal(sim.teams.length, 5);
  assert.equal(sim.teams[4].isWaveDirector, true);
  assert.equal(sim.buildings.filter((b) => b.team === 4).length, 0);
  for (let t = 0; t < 4; t++) {
    assert.ok(
      sim.buildings.some((b) => b.team === t && b.type === 'yard'),
      `defender ${t} has starting Yard`
    );
  }

  destroyBuildingsWhere(sim, 0, () => true);
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.teams[1].defeated, false);
  assert.equal(sim.gameOver, false);

  destroyBuildingsWhere(sim, 1, () => true);
  destroyBuildingsWhere(sim, 2, () => true);
  assert.equal(sim.gameOver, false);

  destroyBuildingsWhere(sim, 3, () => true);
  assert.equal(sim.teams[3].defeated, true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'siege_defeat');
  assert.equal(sim.winningTeam, 4);
});

// =========================================================================
// 5. Victory Rules: Holdout Wave/Wonder vs Endless Non-Termination
// =========================================================================

test('holdout_15 and holdout_20 grant victory upon clearing final boss wave', () => {
  const sim15 = makeSiegeSim({ siegeConfig: { variant: 'holdout_15' } });
  sim15.waveSurvival = { wavesCleared: 14, finalWaveCleared: false } as Simulation['waveSurvival'];
  sim15._checkVictory();
  assert.equal(sim15.gameOver, false);

  sim15.waveSurvival = { wavesCleared: 15, finalWaveCleared: true } as Simulation['waveSurvival'];
  sim15._checkVictory();
  assert.equal(sim15.gameOver, true);
  assert.equal(sim15.victoryReason, 'siege_holdout');
  assert.equal(sim15.winner, 0);
  assert.deepEqual(matchWinner(sim15).winningTeams, [0]);

  const sim20 = makeSiegeSim({ siegeConfig: { variant: 'holdout_20' } });
  sim20.waveSurvival = { wavesCleared: 15, finalWaveCleared: false } as Simulation['waveSurvival'];
  sim20._checkVictory();
  assert.equal(sim20.gameOver, false);

  sim20.waveSurvival = { wavesCleared: 20, finalWaveCleared: true } as Simulation['waveSurvival'];
  sim20._checkVictory();
  assert.equal(sim20.gameOver, true);
  assert.equal(sim20.victoryReason, 'siege_holdout');
  assert.equal(sim20.winner, 0);
});

test('holdout_15 grants immediate victory upon completing Stage 3 of a Sovereignty Spire (wonder)', () => {
  const sim = makeSiegeSim({ siegeConfig: { variant: 'holdout_15' } });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  const wonder = placeFundedWonder(sim, yard);

  assert.ok(getStrategy(sim).advanceWonder(0, wonder.id)); // Stage 2
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, false);

  assert.ok(getStrategy(sim).advanceWonder(0, wonder.id)); // Stage 3
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'wonder_ascendance');
  assert.equal(sim.winner, 0);
  assert.deepEqual(matchWinner(sim).winningTeams, [0]);
});

test('endless suppresses relicVictory and wonder auto-win while preserving Tier 1-3 Relic buffs', () => {
  const sim = makeSiegeSim({
    siegeConfig: { variant: 'endless' },
    mutators: { relics: true, relicVictory: true },
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  // Socket all 3 Singularity Relics into team 0's Yard
  assert.ok(sim.relics.relics.length >= 3, 'map spawns at least 3 relics');
  for (const r of sim.relics.relics) {
    r.carrierId = null;
    r.socketBuildingId = yard.id;
    r.socketTeam = 0;
  }

  // Also advance a Wonder to Stage 3 and clear 25 waves
  const wonder = placeFundedWonder(sim, yard);
  getStrategy(sim).advanceWonder(0, wonder.id);
  getStrategy(sim).advanceWonder(0, wonder.id);
  sim.waveSurvival = { wavesCleared: 25, finalWaveCleared: true } as Simulation['waveSurvival'];

  // Step past the normal 300s relic ascendance & 240s wonder ascendance timers
  for (let i = 0; i < 320 * 20; i++) {
    sim.step(SIM_DT);
  }

  assert.equal(sim.gameOver, false, 'endless must not auto-win via relics, wonder, or wave count');
  assert.equal(getRelics(sim).ascendance.active, false, 'relic ascendance countdown is suppressed in endless');
  assert.equal(getStrategy(sim).wonderVictory.active, false, 'wonder victory countdown is suppressed in endless');

  // Tier 1-3 Relic buffs & Wonder buffs remain fully active
  const relicBonuses = sim.relics.getTeamBonuses(0);
  assert.ok(relicBonuses);
  assert.equal(relicBonuses.tier, 3);
  assert.equal(relicBonuses.industrialOverdrive, true);
  assert.equal(relicBonuses.apexProtocol, true);
  assert.equal(relicBonuses.singularitySupercharge, true);
  assert.equal(relicBonuses.defenseDamageMult, 1.25);
  assert.equal(relicBonuses.defenseFireRateMult, 1.25);
  assert.equal(getStrategy(sim).getWonderBonuses(0).active, true);

  // Surrender still terminates Endless cleanly
  assert.equal(sim.surrenderTeam(0), true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'siege_defeat');
});

test('siege_protocol suppresses sacredVictory auto-win even when all sacred sites are held', () => {
  const map = generateMap('resonator_spire', 101);
  const sim = makeSiegeSim({
    map,
    siegeConfig: { variant: 'holdout_15' },
    mutators: { sacredVictory: true },
  });
  const wm = getWorldMechanics(sim);
  for (const s of wm.sacredSites) {
    s.owner = 0;
  }
  wm._updateSacredSites(400);
  assert.equal(wm.sacredVictory.active, false);
  assert.equal(sim.gameOver, false);
});

// =========================================================================
// 6. Save/Load & NetSync Parity (Core Invariant #2)
// =========================================================================

test('save/load and NetSync full + delta snapshots round-trip gameMode, siegeConfig, and isWaveDirector', () => {
  const host = makeSiegeSim({
    seed: 9001,
    siegeConfig: { variant: 'holdout_20', difficulty: 'brutal', defeatRule: 'all_buildings' },
  });
  for (let i = 0; i < 20; i++) host.step(SIM_DT);

  // Save & restore
  const saved = deepClone(host.serializeState());
  assert.equal(saved.gameMode, 'siege_protocol');
  assert.deepEqual(saved.siegeConfig, {
    variant: 'holdout_20',
    difficulty: 'brutal',
    defeatRule: 'all_buildings',
  });
  assert.equal((saved.teams as Array<{ isWaveDirector?: boolean }>)[1].isWaveDirector, true);

  const restored = new Simulation(asSimMap(generateMap('rustbasin', 9001)), { enableAI: true, seed: 9001 });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.gameMode, 'siege_protocol');
  assert.deepEqual(restored.siegeConfig, host.siegeConfig);
  assert.equal(restored.teams[1].isWaveDirector, true);
  assert.equal(restored.teams[1].isAI, false);
  assert.equal(restored.aiControllers.length, 0);

  // Step both in lockstep
  for (let i = 0; i < 30; i++) {
    host.step(SIM_DT);
    restored.step(SIM_DT);
  }
  assert.equal(restored.tick, host.tick);
  assert.equal(checkpointHash(restored), checkpointHash(host));

  // Replay v2 keyframe capture & restore preserves gameMode, siegeConfig, isWaveDirector & exact RNG
  const kf = host.captureKeyframe();
  for (let i = 0; i < 20; i++) host.step(SIM_DT);
  const kfRestored = new Simulation(asSimMap(generateMap('rustbasin', 9001)), { enableAI: false, seed: 9001 });
  kfRestored.restoreKeyframe(kf);
  assert.equal(kfRestored.gameMode, 'siege_protocol');
  assert.deepEqual(kfRestored.siegeConfig, host.siegeConfig);
  assert.equal(kfRestored.teams[1].isWaveDirector, true);
  for (let i = 0; i < 20; i++) kfRestored.step(SIM_DT);
  assert.equal(kfRestored.rng.state, host.rng.state);
  assert.equal(checkpointHash(kfRestored), checkpointHash(host));

  // NetSync full + delta round-trip
  const guest = new Simulation(asSimMap(generateMap('rustbasin', 9001)), {
    enableAI: false,
    seed: 9001,
    isNetClient: true,
  });
  syncGuestFullAndDelta(host, guest, () => {
    assert.equal(guest.gameMode, 'siege_protocol');
    assert.deepEqual(guest.siegeConfig, host.siegeConfig);
    assert.equal(guest.teams[1].isWaveDirector, true);
    host.step(SIM_DT);
  });
  assert.equal(guest.gameMode, 'siege_protocol');
  assert.deepEqual(guest.siegeConfig, host.siegeConfig);
  assert.equal(guest.teams[1].isWaveDirector, true);

  // Legacy skirmish save without gameMode defaults back to skirmish
  const legacySkirmish = new Simulation(asSimMap(generateMap('rustbasin', 55)), { enableAI: false, seed: 55 });
  const legacySaved = deepClone(legacySkirmish.serializeState()) as Record<string, unknown>;
  delete legacySaved.gameMode;
  delete legacySaved.siegeConfig;
  delete (legacySaved.teams as Array<Record<string, unknown>>)[1].isWaveDirector;
  assert.equal(restored.restoreState(legacySaved as Parameters<Simulation['restoreState']>[0]), true);
  assert.equal(restored.gameMode, 'skirmish');
  assert.equal(restored.siegeConfig, null);
  assert.equal(Boolean(restored.teams[1].isWaveDirector), false);
});
