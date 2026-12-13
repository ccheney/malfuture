import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  AI_DIFFICULTIES,
  BUILDINGS,
  FACTIONS,
  FACTION_ORDER,
  RESEARCH,
  SIM_DT,
  UNITS,
  getFactionBuildingOrder,
  getFactionResearchOrder,
  getFactionUnitOrder,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveResearchDef,
  resolveUnitDef,
} from '../src/game/config.js';
import { DOCTRINES, TOWRIG_HARPOON_RANGE } from '../src/game/strategySystem.js';
import { DROP_BUNKER_APEX_COOLDOWN, DROP_BUNKER_COOLDOWN } from '../src/game/relicSystem.js';
import { Simulation } from '../src/game/simulation.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AIPerception } from '../src/game/ai/perception.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import type { FactionId } from '../src/game/types.js';
import { clearSyntheticTile, placeNearSpawn } from './helpers.js';
import { aiOf, must, relicsOf, strat } from './simBatchHelpers.js';

const ALL_FACTIONS: readonly FactionId[] = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];

test('Definition caches share base records and canonicalize mixed-case overrides independently', () => {
  for (const [table, resolve] of [
    [BUILDINGS, resolveBuildingDef],
    [UNITS, resolveUnitDef],
    [RESEARCH, resolveResearchDef],
  ] as const) {
    for (const [id, base] of Object.entries(table)) {
      assert.equal(resolve(id), base);
      assert.equal(resolve(id, 'constructor'), base);
      assert.equal(resolve(id, '__proto__'), base);
      for (const faction of ALL_FACTIONS) {
        const mixed = resolve(id, faction.toUpperCase());
        assert.equal(resolve(id, faction), mixed);
        if (base.factionOverrides?.[faction]) {
          assert.notEqual(mixed, base);
          assert.ok(Object.isFrozen(mixed));
        } else {
          assert.equal(mixed, base);
        }
      }
    }
    assert.equal(resolve('missing', 'ironbloom'), undefined);
  }
});

test('Registry gating (isAllowedForFaction) and faction orders across all 5 factions', () => {
  assert.deepEqual([...FACTION_ORDER], [...ALL_FACTIONS]);

  const expectedBuildings: Record<string, readonly FactionId[]> = {
    aegis_dome: ['aurelia', 'glassbone'],
    sleeper: ['chitin', 'glassbone'],
  };
  for (const [bId, allowed] of Object.entries(expectedBuildings)) {
    for (const f of ALL_FACTIONS) {
      const ok = allowed.includes(f);
      assert.equal(isAllowedForFaction(BUILDINGS[bId], f), ok, `${bId} allowed for ${f}`);
      assert.equal(getFactionBuildingOrder(f).includes(bId), ok, `getFactionBuildingOrder(${f}) for ${bId}`);
    }
  }

  const expectedUnits: Record<string, readonly FactionId[]> = {
    towrig: ['rustborn', 'ironbloom'],
    skimmer: ['aurelia', 'glassbone'],
  };
  for (const [uId, allowed] of Object.entries(expectedUnits)) {
    for (const f of ALL_FACTIONS) {
      const ok = allowed.includes(f);
      assert.equal(isAllowedForFaction(UNITS[uId], f), ok, `${uId} allowed for ${f}`);
      assert.equal(getFactionUnitOrder(f).includes(uId), ok, `getFactionUnitOrder(${f}) for ${uId}`);
    }
  }

  for (const f of ALL_FACTIONS) {
    const ok = f === 'ironbloom';
    assert.equal(isAllowedForFaction(RESEARCH.upg_wall_t3, f), ok, `upg_wall_t3 allowed for ${f}`);
    assert.equal(getFactionResearchOrder(f).includes('upg_wall_t3'), ok, `getFactionResearchOrder(${f})`);
  }
});

test('Faction overrides: Aurelia hover fleet, Glassbone prism, Ironbloom Cybertruck, Chitin swarmer & Rustborn splash', () => {
  // Aurelia: 5 hover units cross water + fireOnMove on tank/skimmer + boosted Aegis Dome
  for (const uType of ['harvester', 'scout', 'skimmer', 'tank', 'railgun'] as const) {
    const def = must(resolveUnitDef(uType, 'aurelia'));
    assert.equal(def.movementClass, 'hover', `aurelia ${uType} must be hover`);
    assert.equal(def.canCrossWater, true, `aurelia ${uType} must have canCrossWater`);
  }
  assert.equal(must(resolveUnitDef('tank', 'aurelia')).weapon?.fireOnMove, true);
  assert.equal(must(resolveUnitDef('skimmer', 'aurelia')).weapon?.fireOnMove, true);
  assert.equal(must(resolveBuildingDef('aegis_dome', 'aurelia')).shieldHp, 3200);
  assert.equal(must(resolveBuildingDef('aegis_dome', 'aurelia')).shieldRegen, 48);

  // Glassbone: prism tank (Obsidian Wraith), hover droid, prism splits, cheaper relay
  const gbTank = must(resolveUnitDef('tank', 'glassbone'));
  assert.equal(gbTank.hp, 1050);
  assert.equal(gbTank.speed, 5.8);
  assert.equal(gbTank.weapon?.projectile, 'prism');
  assert.equal(gbTank.weapon?.prismSplitCount, 2);
  assert.equal(must(resolveUnitDef('droid', 'glassbone')).canCrossWater, true);
  assert.equal(must(resolveUnitDef('skimmer', 'glassbone')).weapon?.projectile, 'prism');
  assert.equal(must(resolveUnitDef('railgun', 'glassbone')).weapon?.prismSplitCount, 2);
  assert.equal(must(resolveBuildingDef('obelisk', 'glassbone')).weapon?.prismSplitCount, 2);
  assert.equal(must(resolveBuildingDef('relay_pylon', 'glassbone')).cost, 320);

  // Ironbloom: 660 HP Cybertruck, Vitrix-burning flamer, piercing railgun, burning obelisk
  const ibScout = must(resolveUnitDef('scout', 'ironbloom'));
  assert.equal(ibScout.hp, 660);
  assert.equal(must(resolveUnitDef('flamer', 'ironbloom')).weapon?.burnsVitrix, true);
  assert.equal(must(resolveUnitDef('flamer', 'ironbloom')).weapon?.bonusVsGarrison, 1.5);
  assert.equal(must(resolveUnitDef('railgun', 'ironbloom')).weapon?.piercingLine, true);
  assert.equal(must(resolveBuildingDef('obelisk', 'ironbloom')).weapon?.burnDps, 14);

  // Chitin: 160 droneMax swarmer, 110 hive, corrosive weapons, cheaper rad shield
  const chSwarmer = must(resolveUnitDef('swarmer', 'chitin'));
  assert.equal(chSwarmer.droneMax, 160);
  assert.equal(chSwarmer.droneRegenRate, 5.4);
  assert.equal(chSwarmer.weapon?.corrosiveStacks, 1);
  assert.equal(must(resolveBuildingDef('hive', 'chitin')).droneMax, 110);
  assert.equal(must(resolveUnitDef('flamer', 'chitin')).weapon?.corrosiveStacks, 3);
  assert.equal(must(resolveResearchDef('upg_rad_shield', 'chitin')).cost, 650);
  assert.equal(FACTIONS.chitin.vitrixRegen, 8.0);

  // Rustborn: splash turret & obelisk, fast flamer, cheap scout, EMP-strip rocket
  assert.equal(must(resolveBuildingDef('turret', 'rustborn')).weapon?.splash, 1.8);
  const rbObelisk = must(resolveBuildingDef('obelisk', 'rustborn'));
  assert.equal(rbObelisk.weapon?.range, 17.5);
  assert.equal(rbObelisk.weapon?.splash, 2.8);
  assert.equal(rbObelisk.weapon?.damage, 175);
  assert.equal(must(resolveUnitDef('flamer', 'rustborn')).speed, 6.4);
  assert.equal(must(resolveUnitDef('scout', 'rustborn')).cost, 380);
  assert.equal(must(resolveUnitDef('rocket', 'rustborn')).weapon?.empShieldMult, 1.6);
});

test('All 10 Landmark Doctrines mechanical flags and Ironbloom baseline Drop-Bunker (0 Relics)', () => {
  const expectedDoctrineFlags: Record<string, Record<string, unknown>> = {
    ironbloom_bastion: { dropBunkerBaseline: true, wallWeldAura: true },
    ironbloom_armored_spearhead: { rammingPlow: true, tankSlagPools: true },
    glassbone_prism_grid: { mobilePrismConduit: true, domeReflectPct: 0.25 },
    glassbone_phantom_raiders: { fastCloak: true, mirageDecoy: true },
    chitin_symbiosis: { voltaicImmune: true },
    chitin_brood_swarm: { twinMantis: true, deathSporelingsAll: true },
    aurelia_orbital_aegis: { shieldCap50Pct: true, combatShieldRegen: true },
    aurelia_precision_strike: { orbitalDropPods: true, eliteAntiHeavy: true },
    rustborn_scrap_fortress: { fastPackConvoy: true, spawnScrapTier1: true },
    rustborn_diesel_convoy: { nitroCharge: true, permanentVolatileWrecks: true, doubleRaidBounty: true },
  };

  assert.equal(Object.keys(DOCTRINES).length, 10);
  for (const [docId, expectedFlags] of Object.entries(expectedDoctrineFlags)) {
    const def = (DOCTRINES as Record<string, Record<string, unknown>>)[docId];
    assert.ok(def, `Doctrine ${docId} must exist`);
    for (const [flag, val] of Object.entries(expectedFlags)) {
      assert.equal(def[flag], val, `${docId}.${flag} must equal ${String(val)}`);
    }
  }

  // Ironbloom baseline Drop-Bunker works with 0 Relics once ironbloom_bastion is chosen (75s CD -> 45s at 2+ Relics)
  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
  const rel = relicsOf(sim);
  const s = strat(sim);
  assert.equal(rel.getTeamCoreCount(0), 0);
  assert.equal(rel.canUseDropBunker(0), false, 'Ironbloom without Doctrine A or 2 Relics cannot use Drop-Bunker');

  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 4, 0);
  assert.ok(s.chooseDoctrine(0, 'ironbloom_bastion'));
  assert.equal(s.getDoctrineBonuses(0).dropBunkerBaseline, true);
  assert.equal(rel.canUseDropBunker(0), true, 'Doctrine A unlocks Drop-Bunker with 0 Relics');

  clearSyntheticTile(sim, 40, 40);
  const w = sim.map.tileToWorld(40, 40);
  assert.equal(rel.triggerDropBunker(0, w.x, w.z), true, 'Ironbloom Doctrine A casts Drop-Bunker at 0 Relics');
  assert.equal(rel.dropBunkerCooldowns[0], DROP_BUNKER_COOLDOWN, 'Baseline Drop-Bunker cooldown is 75s');

  // Verify 2-core Apex reduces Drop-Bunker cooldown to 45s
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const carrier = must(sim.spawnUnit(0, 'droid', yard.x, yard.z + 2));
  for (let i = 0; i < 2; i++) {
    const r = rel.relics[i] ?? must(rel.spawnRelicAt(carrier.x, carrier.z, { force: true, expose: true }));
    r.x = carrier.x;
    r.z = carrier.z;
    r.cooldown = 0;
    assert.ok(rel.tryPickup(carrier, r.id));
    assert.ok(rel.trySocket(carrier, yard));
  }
  rel.dropBunkerCooldowns[0] = 0;
  clearSyntheticTile(sim, 46, 46);
  const w2 = sim.map.tileToWorld(46, 46);
  assert.equal(rel.triggerDropBunker(0, w2.x, w2.z), true);
  assert.equal(rel.dropBunkerCooldowns[0], DROP_BUNKER_APEX_COOLDOWN, '2+ Relic Apex Drop-Bunker cooldown is 45s');
});

test('AI 2.0 faction gating, decoy threat discounting, and faction tactical abilities', () => {
  // 1. EconomicSolver never picks or saves for faction-locked buildings, units, or research
  for (const faction of ALL_FACTIONS) {
    const sim = new Simulation({
      mapId: 'rustbasin',
      playerFaction: 'ironbloom',
      aiFaction: faction,
      difficulty: 'brutal',
      enableAI: false,
    });
    sim.teams[1].credits = 8000;
    sim.teams[1].alloy = 3000;
    placeNearSpawn(sim, 1, 'power', { free: true, instant: true }, -4, -1);
    placeNearSpawn(sim, 1, 'power', { free: true, instant: true }, -4, 2);
    placeNearSpawn(sim, 1, 'droidbay', { free: true, instant: true }, 4, -2);
    placeNearSpawn(sim, 1, 'factory', { free: true, instant: true }, 4, 2);
    placeNearSpawn(sim, 1, 'radar', { free: true, instant: true }, -4, 5);
    placeNearSpawn(sim, 1, 'tech', { free: true, instant: true }, 0, 5);
    sim.teams[1].research.add('upg_wall_t2');
    sim.recalculateEconomy();

    const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.brutal);
    const myBlds = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
    const myUnits = sim.units.filter((u) => u.team === 1 && u.hp > 0);

    for (const locked of ['aegis_dome', 'sleeper'] as const) {
      const spot = solver.findBuildSpot(locked, myBlds);
      if (!isAllowedForFaction(BUILDINGS[locked], faction)) {
        assert.equal(spot, null, `${faction} must not find build spot for disallowed ${locked}`);
      }
    }

    const plan = solver.chooseNextBuilding(sim.teams[1], myBlds, myUnits);
    if (plan) {
      assert.equal(
        isAllowedForFaction(BUILDINGS[plan.type], faction),
        true,
        `${faction} chose disallowed building ${plan.type}`
      );
    }

    const nextResearch = solver.chooseNextResearch(sim.teams[1], myBlds, myUnits);
    if (nextResearch) {
      assert.equal(
        isAllowedForFaction(RESEARCH[nextResearch], faction),
        true,
        `${faction} chose disallowed research ${nextResearch}`
      );
    }

    const nextVeh = solver.chooseNextUnit('vehicle', sim.teams[1], myBlds, myUnits);
    if (nextVeh) {
      assert.equal(
        isAllowedForFaction(UNITS[nextVeh], faction),
        true,
        `${faction} chose disallowed vehicle ${nextVeh}`
      );
    }
  }

  // 2. Decoy threat discounting in AIPerception & AIUtilityBrain
  const simDecoy = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'glassbone',
    aiFaction: 'aurelia',
    enableAI: false,
  });
  const ne = simDecoy.map.spawns[1];
  const neW = simDecoy.map.tileToWorld(ne.tx, ne.tz);
  const realTank = must(simDecoy.spawnUnit(0, 'tank', neW.x + 6, neW.z));
  const decoyTank = must(simDecoy.spawnUnit(0, 'tank', neW.x + 8, neW.z));
  decoyTank.isDecoy = true;
  const perc = new AIPerception(simDecoy, 1, AI_DIFFICULTIES.brutal);
  const snap = must(perc.update(1.0));
  const realRec = must(snap.knownEnemyUnits.get(realTank.id));
  const decoyRec = must(snap.knownEnemyUnits.get(decoyTank.id));
  assert.ok(
    decoyRec.threatValue < realRec.threatValue * 0.35,
    `Mirage decoy threat (${decoyRec.threatValue}) must be heavily discounted vs real tank (${realRec.threatValue})`
  );
  assert.equal(snap.observedThreats.heavy, 1, 'Decoy tank must not inflate observedThreats.heavy');

  const brain = new AIUtilityBrain(1, 'aurelia', AI_DIFFICULTIES.brutal, 1337);
  const ownReal = must(simDecoy.spawnUnit(1, 'tank', neW.x + 2, neW.z));
  const ownDecoy = must(simDecoy.spawnUnit(1, 'tank', neW.x + 3, neW.z));
  ownDecoy.isDecoy = true;
  assert.equal(
    brain._estimateArmyPower([ownReal, ownDecoy]),
    brain._estimateArmyPower([ownReal]),
    'Own decoys must not inflate army power estimation'
  );

  // 3. AISquadCommander: Ironbloom Doctrine A Drop-Bunker & Siege Anchor, Rustborn Harpoon & Scrap Crates
  const simIb = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'rustborn',
    aiFaction: 'ironbloom',
    difficulty: 'brutal',
    enableAI: false,
  });
  placeNearSpawn(simIb, 1, 'tech', { free: true, instant: true }, -4, 0);
  assert.ok(strat(simIb).chooseDoctrine(1, 'ironbloom_bastion'));
  const ibYard = must(simIb.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  const ibSiege = must(simIb.spawnUnit(1, 'siege', ibYard.x - 6, ibYard.z));
  const enemyTarget = must(simIb.spawnUnit(0, 'tank', ibSiege.x - 24, ibSiege.z));
  const anchorCalls: number[][] = [];
  (
    simIb as unknown as { toggleSiegeAnchor: (team: number, ids: number | readonly number[]) => boolean }
  ).toggleSiegeAnchor = (_team, ids) => {
    const arr = Array.isArray(ids) ? [...ids] : [ids];
    anchorCalls.push(arr);
    ibSiege.anchored = !ibSiege.anchored;
    return true;
  };
  const ibCmd = new AISquadCommander(simIb, 1, AI_DIFFICULTIES.brutal);
  const ibPerc = new AIPerception(simIb, 1, AI_DIFFICULTIES.brutal);
  // Reveal enemy target in FoW via temporary scout near enemy
  must(simIb.spawnUnit(1, 'scout', enemyTarget.x + 4, enemyTarget.z));
  const ibSnap = ibPerc.update(1.0);
  ibCmd.update(0.5, ibSnap, null, null);
  assert.ok(
    (relicsOf(simIb).dropBunkerCooldowns[1] || 0) > 0,
    'Ironbloom AI must trigger Doctrine A Drop-Bunker even with 0 Relics'
  );
  assert.ok(anchorCalls.length >= 1 && ibSiege.anchored === true, 'Ironbloom Siege must anchor at 20..28 range');

  // Rustborn AI: harpoons high-value enemy tank and routes combat unit to visible scrap crate
  const simRb = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'aurelia',
    aiFaction: 'rustborn',
    difficulty: 'brutal',
    enableAI: false,
  });
  const rbYard = must(simRb.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  clearSyntheticTile(simRb, rbYard.tx - 4, rbYard.tz);
  clearSyntheticTile(simRb, rbYard.tx - 6, rbYard.tz);
  const rigPos = simRb.map.tileToWorld(rbYard.tx - 4, rbYard.tz);
  const foePos = simRb.map.tileToWorld(rbYard.tx - 6, rbYard.tz);
  const rbRig = must(simRb.spawnUnit(1, 'towrig', rigPos.x, rigPos.z));
  const auTank = must(simRb.spawnUnit(0, 'tank', foePos.x, foePos.z));
  rbRig.x = rigPos.x;
  rbRig.z = rigPos.z;
  auTank.x = foePos.x;
  auTank.z = foePos.z;
  assert.ok(Math.hypot(rbRig.x - auTank.x, rbRig.z - auTank.z) <= TOWRIG_HARPOON_RANGE);
  const rbTank = must(simRb.spawnUnit(1, 'tank', rbYard.x, rbYard.z + 6));
  const cratePos = { x: rbTank.x + 6, z: rbTank.z };
  (
    simRb as unknown as { scrapCrates: Array<{ id: number; x: number; z: number; amount: number; life: number }> }
  ).scrapCrates = [{ id: 1, x: cratePos.x, z: cratePos.z, amount: 1, life: 45 }];

  const rbPerc = new AIPerception(simRb, 1, AI_DIFFICULTIES.brutal);
  const rbCmd = new AISquadCommander(simRb, 1, AI_DIFFICULTIES.brutal);
  const rbSnap = rbPerc.update(1.0);
  rbCmd.update(0.5, rbSnap, null, null);
  assert.ok((auTank.harpoonedTimer || 0) > 0, 'Rustborn Tow-Rig must harpoon high-value enemy tank in range');

  // Once enemy threat is cleared, idle Rustborn combat unit routes to visible scrap crate within 12u
  auTank.hp = 0;
  rbTank.state = 'IDLE';
  rbTank.attackTargetId = null;
  const rbSnap2 = rbPerc.update(1.0);
  rbCmd.update(0.5, rbSnap2, null, null);
  assert.equal(rbTank.state, 'MOVING', 'Rustborn combat unit must route toward visible scrap crate within 12u');

  // Chitin AI: triggers morphUnit on surplus veteran Chitin tank when tech is online and funds allow
  const simCh = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'chitin',
    difficulty: 'brutal',
    enableAI: false,
  });
  simCh.teams[1].credits = 5000;
  simCh.teams[1].alloy = 2000;
  placeNearSpawn(simCh, 1, 'tech', { free: true, instant: true }, -4, 0);
  const chYard = must(simCh.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  const chTank1 = must(simCh.spawnUnit(1, 'tank', chYard.x - 4, chYard.z + 2));
  chTank1.vetRank = 1;
  must(simCh.spawnUnit(1, 'tank', chYard.x - 6, chYard.z + 2));
  const morphCalls: Array<{ ids: number[]; type: string }> = [];
  (
    simCh as unknown as {
      startChitinMorph: (team: number, ids: number | readonly number[], morphType: string) => boolean;
    }
  ).startChitinMorph = (_team, ids, morphType) => {
    morphCalls.push({ ids: Array.isArray(ids) ? [...ids] : [ids], type: morphType });
    return true;
  };
  const chPerc = new AIPerception(simCh, 1, AI_DIFFICULTIES.brutal);
  const chCmd = new AISquadCommander(simCh, 1, AI_DIFFICULTIES.brutal);
  chCmd.update(0.5, chPerc.update(1.0), null, null);
  assert.equal(morphCalls.length, 1, 'Chitin AI must morph surplus veteran tank when tech is online');
  assert.equal(morphCalls[0].ids[0], chTank1.id);
  assert.ok(morphCalls[0].type === 'railgun' || morphCalls[0].type === 'siege');

  // Aurelia AI: pulls wounded shield-depleted hover tank back and targets +50/+150 surplus power
  const simAu = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'aurelia',
    difficulty: 'brutal',
    enableAI: false,
  });
  const auYard = must(simAu.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  placeNearSpawn(simAu, 1, 'droidbay', { free: true, instant: true }, -4, -1);
  placeNearSpawn(simAu, 1, 'refinery', { free: true, instant: true }, -4, 3);
  simAu.teams[1].powerProduced = 140;
  simAu.teams[1].powerConsumed = 100; // +40 surplus < +55 early Aurelia Helios target
  const auSolver = new AIEconomicSolver(simAu, 1, AI_DIFFICULTIES.brutal);
  const auPlan = auSolver.chooseNextBuilding(
    simAu.teams[1],
    simAu.buildings.filter((b) => b.team === 1 && b.hp > 0),
    simAu.units.filter((u) => u.team === 1 && u.hp > 0)
  );
  assert.equal(auPlan?.type, 'power', 'Aurelia AI must build power to reach +50 early Helios surplus');

  const auHover = must(simAu.spawnUnit(1, 'tank', auYard.x - 10, auYard.z));
  auHover.maxShieldHp = 210;
  auHover.shieldHp = 0;
  auHover.hp = Math.round(auHover.maxHp * 0.65);
  must(simAu.spawnUnit(0, 'tank', auHover.x - 10, auHover.z));
  const auPerc = new AIPerception(simAu, 1, AI_DIFFICULTIES.brutal);
  const auCmd = new AISquadCommander(simAu, 1, AI_DIFFICULTIES.brutal);
  auCmd.update(0.5, auPerc.update(1.0), null, null);
  assert.equal(auHover.state, 'MOVING', 'Wounded Aurelia hover tank with 0 shield must pull back to recharge');
});

test('AI 2.0 600-tick smoke across all 5 factions: zero invalid faction builds and zero stalled queues', () => {
  for (const faction of ALL_FACTIONS) {
    const sim = new Simulation({
      mapId: 'rustbasin',
      playerFaction: 'ironbloom',
      aiFaction: faction,
      difficulty: 'brutal',
      enableAI: true,
    });
    sim.teams[1].credits = 6000;
    sim.teams[1].alloy = 1800;

    const invalidAttempts: string[] = [];
    const origQueueProd = sim.queueProduction.bind(sim);
    sim.queueProduction = (team: number, category: 'building' | 'droid' | 'vehicle', type: string) => {
      if (team === 1) {
        const def = category === 'building' ? BUILDINGS[type] : UNITS[type];
        if (!isAllowedForFaction(def, faction)) {
          invalidAttempts.push(`${category}:${type}`);
        }
      }
      return origQueueProd(team, category, type);
    };

    const origQueueRes = sim.queueResearch.bind(sim);
    sim.queueResearch = (team: number, id: string) => {
      if (team === 1 && !isAllowedForFaction(RESEARCH[id], faction)) {
        invalidAttempts.push(`research:${id}`);
      }
      return origQueueRes(team, id);
    };

    let activeBuilds = 0;
    let activeUnits = 0;
    for (let tick = 0; tick < 600; tick++) {
      sim.step(SIM_DT);
      if (sim.teams[1].queues.building.length > 0 || sim.teams[1].readyBuilding) activeBuilds++;
      if (sim.teams[1].queues.droid.length > 0 || sim.teams[1].queues.vehicle.length > 0) activeUnits++;

      const solver = aiOf(sim, 0).economy;
      if (solver._savingForBuilding?.type && solver._savingForBuilding.type !== 'harvester') {
        const bDef = BUILDINGS[solver._savingForBuilding.type];
        if (bDef && !isAllowedForFaction(bDef, faction)) {
          invalidAttempts.push(`saving_building:${solver._savingForBuilding.type}`);
        }
      }
      if (solver._savingForResearch?.id) {
        const rDef = RESEARCH[solver._savingForResearch.id];
        if (rDef && !isAllowedForFaction(rDef, faction)) {
          invalidAttempts.push(`saving_research:${solver._savingForResearch.id}`);
        }
      }
    }

    assert.deepEqual(
      invalidAttempts,
      [],
      `${faction} AI attempted or saved for disallowed items: ${invalidAttempts.join(', ')}`
    );
    const builtCount = sim.stats[1].buildingsBuilt || 0;
    const trainedCount = sim.stats[1].unitsBuilt || 0;
    assert.ok(
      builtCount >= 1 || activeBuilds > 0,
      `${faction} AI stalled building queue across 600 ticks (built=${builtCount}, activeTicks=${activeBuilds})`
    );
    assert.ok(
      trainedCount >= 1 || activeUnits > 0,
      `${faction} AI stalled unit production across 600 ticks (trained=${trainedCount}, activeTicks=${activeUnits})`
    );
    assert.ok(
      sim.buildings
        .filter((b) => b.team === 1 && b.hp > 0)
        .every((b) => isAllowedForFaction(BUILDINGS[b.type], faction)),
      `${faction} AI must only own faction-allowed buildings`
    );
    assert.ok(
      sim.units.filter((u) => u.team === 1 && u.hp > 0).every((u) => isAllowedForFaction(UNITS[u.type], faction)),
      `${faction} AI must only own faction-allowed units`
    );
  }
});

test('Tech Tree DAG includes Aegis Dome for Aurelia/Glassbone with zero node collisions and faction-gated unlocks', async () => {
  const { TECH_TREE_LAYOUT, getTechTreeUnlocks } = await import('../src/ui/dialogs.js');
  for (const faction of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'] as const) {
    const rows = TECH_TREE_LAYOUT.filter((r) => {
      if (r.kind === 'building') return isAllowedForFaction(BUILDINGS[r.id], faction);
      if (r.kind === 'research') return isAllowedForFaction(RESEARCH[r.id], faction);
      return true;
    });
    const coords = new Set<string>();
    for (const r of rows) {
      const key = `${r.col}:${r.row}`;
      assert.ok(!coords.has(key), `${faction} Tech Tree collision at ${key} (${r.id})`);
      coords.add(key);
    }
    const ids = new Set(rows.map((r) => r.id));
    assert.equal(ids.has('aegis_dome'), faction === 'aurelia' || faction === 'glassbone');
    assert.equal(ids.has('upg_wall_t3'), faction === 'ironbloom');
    const unlocks = getTechTreeUnlocks(ids, faction);
    const facUnlocks = new Set((unlocks.get('factory') || []).map((u) => u.id));
    const radUnlocks = new Set((unlocks.get('radar') || []).map((u) => u.id));
    assert.equal(facUnlocks.has('towrig'), faction === 'ironbloom' || faction === 'rustborn');
    assert.equal(radUnlocks.has('skimmer'), faction === 'aurelia' || faction === 'glassbone');
    assert.equal(radUnlocks.has('sleeper'), faction === 'chitin' || faction === 'glassbone');
  }
});
