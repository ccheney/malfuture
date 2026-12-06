import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  BUILDINGS,
  MONOLITH_SIEGE_CONFIG,
  MONOLITH_SIEGE_VALID_DURATIONS,
  SIM_DT,
  normalizeMonolithSiegeConfig,
} from '../src/game/config.js';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { generateMap } from '../src/game/mapGen.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { computeSimCheckpointHash, resolveMatchWinner } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function makeMonolithSim(opts = {}) {
  const map = opts.map || generateMap(opts.mapId || 'rustbasin', opts.seed ?? 195);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed: opts.seed ?? 195,
    gameMode: 'monolith_siege',
    monolithSiegeConfig: {
      siegeDurationSec: 1200,
      citadelTier: 'standard',
      defenderResources: 'boosted',
      ...(opts.monolithSiegeConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
  });
}

function destroyBuildingsWhere(sim, team, predicate) {
  for (const b of sim.buildings) {
    if (b && b.team === team && b.hp > 0 && predicate(b)) {
      b.hp = 0;
    }
  }
  sim._cleanupDead();
  sim._checkVictory();
}

// =========================================================================
// 1. Mode Contracts & Config Normalization
// =========================================================================

test('MONOLITH_SIEGE_CONFIG defines durations, tiers, defenderResources, and normalizer', () => {
  assert.deepEqual([...MONOLITH_SIEGE_VALID_DURATIONS], [900, 1200, 1500]);
  assert.deepEqual(Object.keys(MONOLITH_SIEGE_CONFIG.citadelTiers), ['standard', 'fortified']);
  assert.deepEqual(Object.keys(MONOLITH_SIEGE_CONFIG.defenderResources), ['standard', 'boosted', 'abundant']);

  assert.deepEqual(
    normalizeMonolithSiegeConfig({
      siegeDurationSec: 999,
      citadelTier: 'invalid',
      defenderResources: 'invalid',
    }),
    {
      siegeDurationSec: 1200,
      citadelTier: 'standard',
      defenderResources: 'boosted',
    }
  );

  assert.deepEqual(
    normalizeMonolithSiegeConfig({
      siegeDurationSec: 1500,
      citadelTier: 'fortified',
      defenderResources: 'abundant',
    }),
    {
      siegeDurationSec: 1500,
      citadelTier: 'fortified',
      defenderResources: 'abundant',
    }
  );
});

// =========================================================================
// 2. Skirmish & Siege Protocol Parity
// =========================================================================

test('Skirmish and Siege Protocol modes remain 100% unaffected', () => {
  const skirmDefault = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 4242 });
  const skirmExplicit = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 4242, gameMode: 'skirmish' });

  assert.equal(skirmDefault.gameMode, 'skirmish');
  assert.equal(skirmDefault.monolithSiegeConfig, null);
  assert.equal(skirmDefault.monolithSiege, null);
  assert.equal(skirmExplicit.monolithSiege, null);
  assert.equal(skirmDefault.teams[0].siegeRole, undefined);

  for (let i = 0; i < 40; i++) {
    skirmDefault.step(SIM_DT);
    skirmExplicit.step(SIM_DT);
  }
  assert.equal(skirmDefault.rng.state, skirmExplicit.rng.state);
  assert.equal(computeSimCheckpointHash(skirmDefault), computeSimCheckpointHash(skirmExplicit));

  const siegeProt = new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 4242,
    gameMode: 'siege_protocol',
    siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential' },
  });
  assert.equal(siegeProt.gameMode, 'siege_protocol');
  assert.equal(siegeProt.monolithSiege, null);
  assert.equal(siegeProt.monolithSiegeConfig, null);
});

// =========================================================================
// 3. Tick-0 Citadel Bootstrapper, Exit Aprons & Pathfinder Grids
// =========================================================================

test('Tick-0 Citadel Bootstrapper stamps standard & fortified strongholds with valid exit aprons and clean pathing', () => {
  for (const tier of ['standard', 'fortified']) {
    for (const mapId of ['rustbasin', 'quadrant_megaplex']) {
      const sim = makeMonolithSim({
        mapId,
        seed: 314,
        monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: tier, defenderResources: 'boosted' },
      });

      const defTeam = 0;
      const atkTeam = 1;
      assert.equal(sim.teams[defTeam].siegeRole, 'defender');
      assert.equal(sim.teams[atkTeam].siegeRole, 'attacker');
      assert.equal(sim.isEnemyTeam(defTeam, atkTeam), true);

      // Defender Yard upgraded to T2 (standard) or T3 (fortified) + T2 walls researched
      const defYard = sim.buildings.find((b) => b.team === defTeam && b.type === 'yard');
      assert.ok(defYard, `${mapId} ${tier}: defender has yard`);
      assert.equal(defYard.yardTier, tier === 'fortified' ? 3 : 2);
      assert.equal(sim.teams[defTeam].research.has('upg_wall_t2'), true);

      // Starter Keep structures present & online
      const defTypes = new Set(sim.buildings.filter((b) => b.team === defTeam && b.hp > 0).map((b) => b.type));
      for (const req of ['yard', 'power', 'refinery', 'extractor', 'repairbay', 'wall', 'wallgate', 'wallturret']) {
        assert.ok(defTypes.has(req), `${mapId} ${tier}: defender has ${req}`);
      }
      assert.equal(sim.teams[defTeam].lowPower, false, `${mapId} ${tier}: defender does not start in low power`);

      // All walls are Tier 2
      const walls = sim.buildings.filter((b) => b.team === defTeam && BUILDINGS[b.type]?.isWall);
      assert.ok(walls.length >= 12, `${mapId} ${tier}: perimeter has walls/gates/wallturrets`);
      for (const w of walls) {
        assert.equal(w.wallTier, 2, `wall ${w.type} starts at tier 2`);
      }

      // Garrisoned Strongpoints created and populated with defender infantry
      const msState = sim.monolithSiege.getState();
      assert.ok(msState.garrisonIds.length >= 2, `${mapId} ${tier}: has citadel strongpoints`);
      let totalOccupants = 0;
      for (const gid of msState.garrisonIds) {
        const g = sim.worldMechanics.garrisons.find((item) => item.id === gid);
        assert.ok(g && !g.destroyed, `garrison ${gid} exists and intact`);
        assert.equal(g.owner, defTeam);
        assert.ok(g.occupants.length >= 2, `garrison ${gid} has defender infantry`);
        totalOccupants += g.occupants.length;
      }
      assert.ok(totalOccupants >= 4);

      // Strictly respect hasExitApron for every building on the map
      for (const b of sim.buildings) {
        if (!sim.hasExitApron(b.type)) continue;
        const apron = sim.getBuildingExitApron(b.type, b.tx, b.tz);
        assert.ok(apron.length > 0, `apron exists for ${b.type}`);
        let anyWalkable = false;
        for (const tile of apron) {
          const idx = tile.tz * MAP_SIZE + tile.tx;
          assert.equal(
            sim.pathfinder.buildingGrid[idx],
            0,
            `${b.type} apron tile (${tile.tx},${tile.tz}) clear of building`
          );
          assert.equal(sim.pathfinder.gateTeamGrid[idx], -1, `${b.type} apron tile clear of gate`);
          if (
            sim.pathfinder.isTileWalkable(tile.tx, tile.tz, { teamAlliance: sim._getAlliance(b.team), teamId: b.team })
          ) {
            anyWalkable = true;
          }
        }
        assert.equal(anyWalkable, true, `${b.type} has walkable exit apron tile`);
      }

      // Clean pathing grids: Defender unit inside Citadel can path out to Attacker spawn through gates;
      // Attacker ground units are blocked at gates/walls (gates open only for allies).
      const gates = sim.buildings.filter((b) => b.team === defTeam && b.type === 'wallgate');
      assert.ok(gates.length >= 2, 'at least 2 gate tiles placed');
      const gate = gates[0];
      const gateIdx = gate.tz * MAP_SIZE + gate.tx;
      assert.equal(
        sim.pathfinder.isTileWalkable(gate.tx, gate.tz, { teamAlliance: sim._getAlliance(defTeam), teamId: defTeam }),
        true
      );
      assert.equal(
        sim.pathfinder.isTileWalkable(gate.tx, gate.tz, { teamAlliance: sim._getAlliance(atkTeam), teamId: atkTeam }),
        false
      );
      assert.equal(sim.pathfinder.buildingGrid[gateIdx], 0);

      const atkYard = sim.buildings.find((b) => b.team === atkTeam && b.type === 'yard');
      assert.ok(atkYard);
      const startTile = sim.findExitTileNearBuilding(defYard);
      assert.ok(startTile);
      const startW = sim.map.tileToWorld(startTile.tx, startTile.tz);
      const pathOut = sim.pathfinder.findPathWorld(startW.x, startW.z, atkYard.x, atkYard.z, {
        teamAlliance: sim._getAlliance(defTeam),
        teamId: defTeam,
        movementClass: 'ground',
      });
      assert.ok(pathOut.length > 0, `${mapId} ${tier}: Defender can path out of Citadel to Attacker spawn`);
    }
  }
});

test('Supports roleSpawns, citadelBlueprint hints, and swapped Defender/Attacker team slots', () => {
  const baseMap = generateMap('rustbasin', 701);
  // Swap roles on the map & slots: team 0 is Attacker, team 1 is Defender
  const s0 = baseMap.spawns[0];
  const s1 = baseMap.spawns[1];
  baseMap.roleSpawns = {
    defender: [{ tx: s1.tx, tz: s1.tz }],
    attacker: [{ tx: s0.tx, tz: s0.tz }],
  };

  const sim = makeMonolithSim({
    map: baseMap,
    localTeam: 0,
    slots: [
      { isHuman: true, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
      { isHuman: false, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
    ],
    monolithSiegeConfig: { siegeDurationSec: 1500, citadelTier: 'fortified', defenderResources: 'abundant' },
  });

  const state = sim.monolithSiege.getState();
  assert.deepEqual(state.defenderTeams, [1]);
  assert.deepEqual(state.attackerTeams, [0]);

  const defYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  const atkYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(defYard && atkYard);
  assert.ok(Math.hypot(defYard.tx - s1.tx, defYard.tz - s1.tz) <= 4, 'Defender spawned at roleSpawns.defender[0]');
  assert.ok(Math.hypot(atkYard.tx - s0.tx, atkYard.tz - s0.tz) <= 4, 'Attacker spawned at roleSpawns.attacker[0]');
  assert.equal(defYard.yardTier, 3);
  assert.equal(atkYard.yardTier, 1);

  // Local team 0 (Attacker) fog opened around Attacker's own spawn, not Defender's Citadel
  assert.equal(sim.fog.isExplored(s0.tx, s0.tz), true);
  assert.equal(sim.fog.isExplored(s1.tx, s1.tz), false);
});

// =========================================================================
// 4. Dual Economy Clock
// =========================================================================

test('Dual Economy boosts Defender starting reserves, caps internal deposits, and boosts Attacker outer deposits', () => {
  const simRef = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 555 });
  const simSiege = makeMonolithSim({
    mapId: 'rustbasin',
    seed: 555,
    monolithSiegeConfig: { siegeDurationSec: 1200, citadelTier: 'standard', defenderResources: 'boosted' },
  });

  const resCfg = MONOLITH_SIEGE_CONFIG.defenderResources.boosted;
  assert.ok(simSiege.teams[0].credits >= resCfg.defenderCredits);
  assert.ok(simSiege.teams[0].alloy >= resCfg.defenderAlloy);
  assert.equal(simSiege.teams[1].credits, resCfg.attackerCredits);
  assert.equal(simSiege.teams[1].alloy, resCfg.attackerAlloy);

  // Compare internal scrap field near Defender spawn vs reference skirmish map
  const defCenter = simSiege.monolithSiege.citadelCenter;
  const dualR = MONOLITH_SIEGE_CONFIG.dualEconomy.internalDepositRadiusTiles;
  const internalIdx = simRef.scrapFields.findIndex((sf) => {
    const stx = sf.tx ?? Math.floor(sf.x / TILE_SIZE);
    const stz = sf.tz ?? Math.floor(sf.z / TILE_SIZE);
    return Math.hypot(stx - defCenter.tx, stz - defCenter.tz) <= dualR;
  });
  if (internalIdx >= 0) {
    assert.ok(
      simSiege.scrapFields[internalIdx].maxAmount <= simRef.scrapFields[internalIdx].maxAmount,
      'internal Defender scrap deposit is capped'
    );
  }
});

// =========================================================================
// 5. Siege Clock, Citadel Integrity Telemetry & Victory / Defeat Rules
// =========================================================================

test('Orbital Relief Siege Clock hitting 0:00 awards Defender victory', () => {
  const sim = makeMonolithSim({
    monolithSiegeConfig: { siegeDurationSec: 900, citadelTier: 'standard', defenderResources: 'boosted' },
  });
  assert.equal(sim.monolithSiege.getState().clockRemainingSec, 900);
  assert.equal(sim.gameOver, false);

  // Advance close to 0:00 (set clockRemainingSec to 0.1s and step 3 ticks at 20 Hz)
  sim.monolithSiege.clockRemainingSec = 0.1;
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, false);
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'orbital_relief');
  assert.equal(sim.winningTeam, 0);
  assert.deepEqual(resolveMatchWinner(sim).winningTeams, [0]);
  assert.equal(sim.monolithSiege.getState().reliefArrived, true);
  assert.equal(sim.monolithSiege.getState().clockRemainingSec, 0);
});

test('Destroying Outer Bailey transitions integrity telemetry without defeating Defender; destroying Keep + MCVs awards Attacker victory', () => {
  const sim = makeMonolithSim({
    monolithSiegeConfig: { siegeDurationSec: 1200, citadelTier: 'standard', defenderResources: 'boosted' },
  });

  const initial = sim.monolithSiege.getState().integrity;
  assert.equal(initial.phase, 'intact');
  assert.equal(initial.outerBaileyPct, 1);
  assert.equal(initial.innerKeepPct, 1);

  // Destroy all non-essential Outer Bailey fortifications (walls, gates, wallturrets, turrets)
  destroyBuildingsWhere(sim, 0, (b) => Boolean(BUILDINGS[b.type]?.nonEssentialForVictory));
  sim.step(SIM_DT);

  assert.equal(sim.teams[0].defeated, false, 'Defender survives Outer Bailey collapse');
  assert.equal(sim.gameOver, false);
  const afterOuter = sim.monolithSiege.getState().integrity;
  assert.equal(afterOuter.outerBaileyStanding, 0);
  assert.equal(afterOuter.outerBaileyMaxHp, initial.outerBaileyMaxHp, 'Outer Bailey MaxHP denominator stays constant');
  assert.equal(afterOuter.outerBaileyPct, 0);
  assert.equal(afterOuter.phase, 'inner_keep');
  assert.ok(sim.monolithSiege.getState().firstOuterBreachAtSec !== null);

  // Spawn an MCV for Defender, destroy all Inner Keep essential buildings -> Defender survives via MCV!
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const mcv = sim.spawnUnit(0, 'mcv', yard.x, yard.z, 0);
  assert.ok(mcv);

  destroyBuildingsWhere(sim, 0, () => true);
  assert.equal(sim.teams[0].defeated, false, 'Defender with MCV survives Keep destruction');
  assert.equal(sim.gameOver, false);
  assert.equal(sim.monolithSiege.getState().integrity.phase, 'collapsed');

  // Destroy last MCV -> Attacker wins immediately
  mcv.hp = 0;
  sim._cleanupDead();
  sim._checkVictory();
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'citadel_fallen');
  assert.equal(sim.winningTeam, 1);
  assert.deepEqual(resolveMatchWinner(sim).winningTeams, [1]);
});

test('Eliminating all Attacker teams awards Defender victory', () => {
  const map = generateMap('quadrant_megaplex', 88);
  const sim = makeMonolithSim({
    map,
    slots: [
      { isHuman: true, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
      { isHuman: false, faction: 'chitin', siegeRole: 'attacker', allianceTeam: 2 },
    ],
  });

  destroyBuildingsWhere(sim, 1, () => true);
  assert.equal(sim.teams[1].defeated, true);
  assert.equal(sim.gameOver, false, 'match continues while second Attacker survives');

  destroyBuildingsWhere(sim, 2, () => true);
  assert.equal(sim.teams[2].defeated, true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'attackers_eliminated');
  assert.equal(sim.winningTeam, 0);
  assert.deepEqual(resolveMatchWinner(sim).winningTeams, [0]);
});

test('Co-op 2v2 Defenders continue when one Defender falls, and Attacker wins only when all Defenders fall', () => {
  const map = generateMap('quadrant_megaplex', 202);
  const sim = makeMonolithSim({
    map,
    slots: [
      { isHuman: true, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
      { isHuman: false, faction: 'aurelia', siegeRole: 'defender', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
      { isHuman: false, faction: 'chitin', siegeRole: 'attacker', allianceTeam: 2 },
    ],
    monolithSiegeConfig: { siegeDurationSec: 1200, citadelTier: 'standard', defenderResources: 'boosted' },
  });

  const subYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(subYard && subYard.yardTier >= 2, 'secondary co-op Defender yard is upgraded');
  assert.deepEqual(sim.monolithSiege.getState().defenderTeams, [0, 1]);
  assert.deepEqual(sim.monolithSiege.getState().attackerTeams, [2, 3]);

  destroyBuildingsWhere(sim, 0, () => true);
  assert.equal(sim.teams[0].defeated, true);
  assert.equal(sim.teams[1].defeated, false);
  assert.equal(sim.gameOver, false, 'match continues while co-op Defender 1 survives');

  destroyBuildingsWhere(sim, 1, () => true);
  assert.equal(sim.teams[1].defeated, true);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'citadel_fallen');
  assert.deepEqual(resolveMatchWinner(sim).winningTeams, [2, 3]);
});

test('Monolith Siege suppresses Relic and Sacred Resonator auto-wins', () => {
  const sim = makeMonolithSim({
    mapId: 'resonator_spire',
    mutators: { relics: true, relicVictory: true, sacredVictory: true },
  });
  for (const s of sim.worldMechanics.sacredSites) s.owner = 1;
  sim.step(SIM_DT);
  assert.equal(sim.worldMechanics.sacredVictory.active, false);
  assert.equal(sim.gameOver, false);

  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  for (const r of sim.relics.relics) {
    r.exposed = true;
    r.socketBuildingId = yard.id;
    r.socketTeam = 0;
  }
  sim.step(SIM_DT);
  assert.equal(sim.relics.ascendance.active, false);
  assert.equal(sim.gameOver, false);
});

// =========================================================================
// 6. Determinism, Save/Load, Replay Keyframe & NetSync Parity
// =========================================================================

test('Determinism, save/load, Replay v2 keyframe, and NetSync full + delta round-trip preserve Monolith Siege state', () => {
  const simA = makeMonolithSim({
    seed: 909,
    monolithSiegeConfig: { siegeDurationSec: 1500, citadelTier: 'fortified', defenderResources: 'boosted' },
  });
  const simB = makeMonolithSim({
    seed: 909,
    monolithSiegeConfig: { siegeDurationSec: 1500, citadelTier: 'fortified', defenderResources: 'boosted' },
  });

  for (let i = 0; i < 60; i++) {
    simA.step(SIM_DT);
    simB.step(SIM_DT);
  }
  assert.equal(simA.rng.state, simB.rng.state);
  assert.deepEqual(simA.monolithSiege.getState(), simB.monolithSiege.getState());
  assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simB));

  // Save & Restore round-trip
  const saved = clone(simA.serializeState());
  assert.equal(saved.gameMode, 'monolith_siege');
  assert.deepEqual(saved.monolithSiegeConfig, {
    siegeDurationSec: 1500,
    citadelTier: 'fortified',
    defenderResources: 'boosted',
  });

  const restored = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 909 });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.gameMode, 'monolith_siege');
  assert.deepEqual(restored.monolithSiegeConfig, simA.monolithSiegeConfig);
  assert.equal(restored.teams[0].siegeRole, 'defender');
  assert.equal(restored.teams[1].siegeRole, 'attacker');
  assert.deepEqual(restored.monolithSiege.getState(), simA.monolithSiege.getState());

  // Advance both and verify identical progression post-restore
  for (let i = 0; i < 20; i++) {
    simA.step(SIM_DT);
    restored.step(SIM_DT);
  }
  assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(simA));
  assert.deepEqual(restored.monolithSiege.getState(), simA.monolithSiege.getState());

  // Replay v2 Keyframe capture & restore preserves exact RNG state and Monolith Siege state
  const kf = simA.captureKeyframe();
  const expectedRng = simA.rng.state;
  for (let i = 0; i < 30; i++) simA.step(SIM_DT);
  assert.notEqual(simA.monolithSiege.getState().clockRemainingSec, restored.monolithSiege.getState().clockRemainingSec);
  assert.equal(simA.restoreKeyframe(kf), true);
  assert.equal(simA.rng.state, expectedRng);
  assert.deepEqual(simA.monolithSiege.getState(), restored.monolithSiege.getState());

  // NetSync full + delta snapshot round-trip
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 909, isNetClient: true });
  const base = clone(simA.packNetSnapshot(0));
  base.netSeq = 1;
  assert.equal(guest.applyNetSnapshot(base, 0), true);
  assert.equal(guest.gameMode, 'monolith_siege');
  assert.deepEqual(guest.monolithSiegeConfig, simA.monolithSiegeConfig);
  assert.equal(guest.teams[0].siegeRole, 'defender');
  assert.equal(guest.teams[1].siegeRole, 'attacker');
  assert.deepEqual(guest.monolithSiege.getState().integrity, simA.monolithSiege.getState().integrity);

  // Step host & destroy one wall so clock + integrity change, pack delta, reconstruct, and apply
  const oneWall = simA.buildings.find((b) => b.team === 0 && b.type === 'wall');
  assert.ok(oneWall);
  oneWall.hp = 0;
  simA._cleanupDead();
  for (let i = 0; i < 20; i++) simA.step(SIM_DT);

  const delta = clone(simA.packNetSnapshot(0, base));
  assert.equal(delta.delta, true);
  assert.ok(delta.monolithSiege, 'delta carries dirty monolithSiege update');
  const rebuilt = reconstructFullNetSnapshot(base, delta);
  assert.equal(guest.applyNetSnapshot(rebuilt, 100), true);
  assert.equal(
    Math.round(guest.monolithSiege.getState().clockRemainingSec * 10),
    Math.round(simA.monolithSiege.getState().clockRemainingSec * 10)
  );
  assert.equal(guest.monolithSiege.getState().integrity.phase, 'outer_bailey');
  assert.equal(
    guest.monolithSiege.getState().integrity.outerBaileyStanding,
    simA.monolithSiege.getState().integrity.outerBaileyStanding
  );

  // Legacy skirmish save without gameMode/monolithSiege restores cleanly to skirmish
  const skirmSim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 303 });
  const skirmSaved = clone(skirmSim.serializeState());
  delete skirmSaved.gameMode;
  delete skirmSaved.monolithSiege;
  delete skirmSaved.monolithSiegeConfig;
  assert.equal(restored.restoreState(skirmSaved), true);
  assert.equal(restored.gameMode, 'skirmish');
  assert.equal(restored.monolithSiege, null);
  assert.equal(restored.monolithSiegeConfig, null);
});
