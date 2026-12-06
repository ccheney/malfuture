import { test } from 'vitest';
import assert from 'node:assert/strict';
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
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { computeSimCheckpointHash, resolveMatchWinner } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function makeSiegeSim(opts = {}) {
  const map = opts.map || generateMap('rustbasin', opts.seed ?? 1337);
  return new Simulation(map, {
    enableAI: false,
    seed: opts.seed ?? 1337,
    gameMode: 'siege_protocol',
    siegeConfig: {
      variant: 'holdout_15',
      difficulty: 'standard',
      defeatRule: 'essential',
      ...(opts.siegeConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.enableAI !== undefined ? { enableAI: opts.enableAI } : {}),
  });
}

function destroyAllBuildingsOfType(sim, team, predicate) {
  for (const b of sim.buildings) {
    if (b && b.team === team && b.hp > 0 && predicate(b)) {
      b.hp = 0;
    }
  }
  sim._cleanupDead();
  sim._checkVictory();
}

function placeNearYard(sim, team, type, yard) {
  for (let r = 4; r <= 24; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = yard.tx + dx;
        const tz = yard.tz + dz;
        const b = sim.placeBuilding(team, type, tx, tz, { free: true, instant: true });
        if (b) return b;
      }
    }
  }
  return null;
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
  const seenUnits = new Set();
  for (const p of phases) {
    assert.ok(p.units.length > 0, `phase ${p.id} has units`);
    for (const unitId of p.units) {
      assert.ok(UNITS[unitId], `phase ${p.id} references existing unit ${unitId}`);
      assert.ok(SIEGE_VALID_UNITS.includes(unitId), `unit ${unitId} is in canonical Siege roster`);
      seenUnits.add(unitId);
    }
    if (p.bossUnit) {
      assert.ok(UNITS[p.bossUnit], `boss unit ${p.bossUnit} exists in UNITS`);
    }
  }
  for (const id of SIEGE_VALID_UNITS) {
    assert.ok(seenUnits.has(id), `canonical Siege unit ${id} appears in phase pools`);
  }

  assert.deepEqual([...factionRotation], ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']);
  for (const fId of FACTION_ORDER) {
    assert.ok(FACTIONS[fId], `faction ${fId} exists in FACTIONS`);
    assert.ok(factions[fId], `faction ${fId} exists in SIEGE_PROTOCOL_CONFIG.factions`);
    for (const uId of factions[fId].preferredUnits) {
      assert.ok(UNITS[uId], `faction ${fId} preferred unit ${uId} exists in UNITS`);
    }
  }

  assert.equal(getSiegeTargetWaves('endless'), null);
  assert.equal(getSiegeTargetWaves('holdout_15'), 15);
  assert.equal(getSiegeTargetWaves('holdout_20'), 20);
  assert.deepEqual(normalizeSiegeConfig({ variant: 'invalid', difficulty: 'invalid', defeatRule: 'invalid' }), {
    variant: 'endless',
    difficulty: 'standard',
    defeatRule: 'essential',
  });
});

// =========================================================================
// 2. Skirmish Parity
// =========================================================================

test('Skirmish behavior is 100% unchanged when gameMode is omitted or skirmish', () => {
  const simDefault = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 777 });
  const simExplicit = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 777, gameMode: 'skirmish' });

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
  destroyAllBuildingsOfType(simDefault, 1, () => true);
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
  const sim = makeSiegeSim({
    siegeConfig: { variant: 'holdout_15', defeatRule: 'essential' },
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  // Place a non-essential turret beside the yard (turret requires droidbay)
  const droidbay = placeNearYard(sim, 0, 'droidbay', yard);
  assert.ok(droidbay);
  const turret = placeNearYard(sim, 0, 'turret', yard);
  assert.ok(turret);

  // Destroy essential buildings (yard, refinery, droidbay) while turret survives -> defeated under 'essential'
  destroyAllBuildingsOfType(sim, 0, (b) => b.id !== turret.id);
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'siege_defeat');
  assert.equal(sim.winningTeam, 1);
  assert.deepEqual(resolveMatchWinner(sim).winningTeams, [1]);
});

test('all_buildings defeat rule keeps defender alive while any structure stands, then defeats when all fall', () => {
  const sim = makeSiegeSim({
    siegeConfig: { variant: 'holdout_15', defeatRule: 'all_buildings' },
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  const droidbay = placeNearYard(sim, 0, 'droidbay', yard);
  assert.ok(droidbay);
  const turret = placeNearYard(sim, 0, 'turret', yard);
  assert.ok(turret);

  // Destroy yard, refinery & droidbay; turret still stands -> NOT defeated under 'all_buildings'
  destroyAllBuildingsOfType(sim, 0, (b) => b.id !== turret.id);
  assert.equal(sim.teams[0].defeated, false);
  assert.equal(sim.gameOver, false);

  // Destroy the last turret -> defeated
  turret.hp = 0;
  sim._cleanupDead();
  sim._checkVictory();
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

  destroyAllBuildingsOfType(sim, 0, () => true);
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

  destroyAllBuildingsOfType(sim, 0, () => true);
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.teams[1].defeated, false);
  assert.equal(sim.gameOver, false);

  destroyAllBuildingsOfType(sim, 1, () => true);
  destroyAllBuildingsOfType(sim, 2, () => true);
  assert.equal(sim.gameOver, false);

  destroyAllBuildingsOfType(sim, 3, () => true);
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
  sim15.waveSurvival = { wavesCleared: 14, finalWaveCleared: false };
  sim15._checkVictory();
  assert.equal(sim15.gameOver, false);

  sim15.waveSurvival = { wavesCleared: 15, finalWaveCleared: true };
  sim15._checkVictory();
  assert.equal(sim15.gameOver, true);
  assert.equal(sim15.victoryReason, 'siege_holdout');
  assert.equal(sim15.winner, 0);
  assert.deepEqual(resolveMatchWinner(sim15).winningTeams, [0]);

  const sim20 = makeSiegeSim({ siegeConfig: { variant: 'holdout_20' } });
  sim20.waveSurvival = { wavesCleared: 15, finalWaveCleared: false };
  sim20._checkVictory();
  assert.equal(sim20.gameOver, false);

  sim20.waveSurvival = { wavesCleared: 20, finalWaveCleared: true };
  sim20._checkVictory();
  assert.equal(sim20.gameOver, true);
  assert.equal(sim20.victoryReason, 'siege_holdout');
  assert.equal(sim20.winner, 0);
});

test('holdout_15 grants immediate victory upon completing Stage 3 of a Sovereignty Spire (wonder)', () => {
  const sim = makeSiegeSim({ siegeConfig: { variant: 'holdout_15' } });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  // Place prerequisites (power, droidbay, radar, factory, tech) + wonder
  assert.ok(placeNearYard(sim, 0, 'power', yard));
  assert.ok(placeNearYard(sim, 0, 'droidbay', yard));
  assert.ok(placeNearYard(sim, 0, 'radar', yard));
  assert.ok(placeNearYard(sim, 0, 'factory', yard));
  assert.ok(placeNearYard(sim, 0, 'tech', yard));
  const wonder = placeNearYard(sim, 0, 'wonder', yard);
  assert.ok(wonder);

  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 10000;

  assert.ok(sim.strategy.advanceWonder(0, wonder.id)); // Stage 2
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, false);

  assert.ok(sim.strategy.advanceWonder(0, wonder.id)); // Stage 3
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'wonder_ascendance');
  assert.equal(sim.winner, 0);
  assert.deepEqual(resolveMatchWinner(sim).winningTeams, [0]);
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
  assert.ok(placeNearYard(sim, 0, 'power', yard));
  assert.ok(placeNearYard(sim, 0, 'droidbay', yard));
  assert.ok(placeNearYard(sim, 0, 'radar', yard));
  assert.ok(placeNearYard(sim, 0, 'factory', yard));
  assert.ok(placeNearYard(sim, 0, 'tech', yard));
  const wonder = placeNearYard(sim, 0, 'wonder', yard);
  assert.ok(wonder);
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 10000;
  sim.strategy.advanceWonder(0, wonder.id);
  sim.strategy.advanceWonder(0, wonder.id);
  sim.waveSurvival = { wavesCleared: 25, finalWaveCleared: true };

  // Step past the normal 300s relic ascendance & 240s wonder ascendance timers
  for (let i = 0; i < 320 * 20; i++) {
    sim.step(SIM_DT);
  }

  assert.equal(sim.gameOver, false, 'endless must not auto-win via relics, wonder, or wave count');
  assert.equal(sim.relics.ascendance.active, false, 'relic ascendance countdown is suppressed in endless');
  assert.equal(sim.strategy.wonderVictory.active, false, 'wonder victory countdown is suppressed in endless');

  // Tier 1-3 Relic buffs & Wonder buffs remain fully active
  const relicBonuses = sim.relics.getTeamBonuses(0);
  assert.equal(relicBonuses.tier, 3);
  assert.equal(relicBonuses.industrialOverdrive, true);
  assert.equal(relicBonuses.apexProtocol, true);
  assert.equal(relicBonuses.singularitySupercharge, true);
  assert.equal(relicBonuses.defenseDamageMult, 1.25);
  assert.equal(relicBonuses.defenseFireRateMult, 1.25);
  assert.equal(sim.strategy.getWonderBonuses(0).active, true);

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
  for (const s of sim.worldMechanics.sacredSites) {
    s.owner = 0;
  }
  sim.worldMechanics._updateSacredSites(400);
  assert.equal(sim.worldMechanics.sacredVictory.active, false);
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
  const saved = clone(host.serializeState());
  assert.equal(saved.gameMode, 'siege_protocol');
  assert.deepEqual(saved.siegeConfig, {
    variant: 'holdout_20',
    difficulty: 'brutal',
    defeatRule: 'all_buildings',
  });
  assert.equal(saved.teams[1].isWaveDirector, true);

  const restored = new Simulation({ mapId: 'rustbasin', enableAI: true, seed: 9001 });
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
  assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(host));

  // Replay v2 keyframe capture & restore preserves gameMode, siegeConfig, isWaveDirector & exact RNG
  const kf = host.captureKeyframe();
  for (let i = 0; i < 20; i++) host.step(SIM_DT);
  const kfRestored = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 9001 });
  kfRestored.restoreKeyframe(kf);
  assert.equal(kfRestored.gameMode, 'siege_protocol');
  assert.deepEqual(kfRestored.siegeConfig, host.siegeConfig);
  assert.equal(kfRestored.teams[1].isWaveDirector, true);
  for (let i = 0; i < 20; i++) kfRestored.step(SIM_DT);
  assert.equal(kfRestored.rng.state, host.rng.state);
  assert.equal(computeSimCheckpointHash(kfRestored), computeSimCheckpointHash(host));

  // NetSync full + delta round-trip
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 9001, isNetClient: true });
  const fullSnap = clone(host.packNetSnapshot(0));
  fullSnap.netSeq = 1;
  assert.equal(guest.applyNetSnapshot(fullSnap, 0), true);
  assert.equal(guest.gameMode, 'siege_protocol');
  assert.deepEqual(guest.siegeConfig, host.siegeConfig);
  assert.equal(guest.teams[1].isWaveDirector, true);

  // Advance host and send delta snapshot
  host.step(SIM_DT);
  const deltaSnap = clone(host.packNetSnapshot(0, fullSnap));
  deltaSnap.netSeq = 2;
  const reconstructed = reconstructFullNetSnapshot(fullSnap, deltaSnap);
  assert.equal(reconstructed.gameMode, 'siege_protocol');
  assert.deepEqual(reconstructed.siegeConfig, host.siegeConfig);
  assert.equal(guest.applyNetSnapshot(reconstructed, 0), true);
  assert.equal(guest.teams[1].isWaveDirector, true);

  // Legacy skirmish save without gameMode defaults back to skirmish
  const legacySkirmish = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 55 });
  const legacySaved = clone(legacySkirmish.serializeState());
  delete legacySaved.gameMode;
  delete legacySaved.siegeConfig;
  delete legacySaved.teams[1].isWaveDirector;
  assert.equal(restored.restoreState(legacySaved), true);
  assert.equal(restored.gameMode, 'skirmish');
  assert.equal(restored.siegeConfig, null);
  assert.equal(Boolean(restored.teams[1].isWaveDirector), false);
});
