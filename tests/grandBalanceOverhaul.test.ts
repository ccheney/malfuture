import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  AI_DIFFICULTIES,
  BUILDINGS,
  BUILDING_ORDER,
  CHITIN_ACID_SURGE_HP_MULT,
  EXPANSION_YARD_POP_BONUS,
  FACTION_ORDER,
  MAX_TOTAL_POP_CAP,
  SIM_DT,
  UNITS,
  VETERANCY,
  YARD_TIERS,
  getUnitVetXpThreshold,
  resolveUnitDef,
} from '../src/game/config.js';
import { FACTION_LORE } from '../src/game/factionLore.js';
import { buildCpuModels } from '../src/assets/models.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AIPerception } from '../src/game/ai/perception.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { AIUtilityBrain, selectOpener } from '../src/game/ai/utilityBrain.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import { BIOME, generateMap } from '../src/game/mapGen.js';
import { MAP_SIZE } from '../src/engine/math.js';
import { Simulation } from '../src/game/simulation.js';
import { clearSyntheticTile, placeNearSpawn } from './helpers.js';
import { asSimLike, cachesOf, disastersOf, must, worldMech } from './simBatchHelpers.js';

function makeSim(playerFaction = 'ironbloom', aiFaction = 'aurelia'): Simulation {
  return new Simulation({
    mapId: 'rustbasin',
    seed: 4242,
    playerFaction,
    aiFaction,
    enableAI: false,
    weatherEnabled: false,
  });
}

test('bonusVsSiege applies to scout, skimmer, gunship, and artillery against siege, railgun, and swarmer only', () => {
  const sim = makeSim('aurelia', 'ironbloom');
  const attackerSpecs: Array<{
    kind: 'unit' | 'building';
    type: string;
    expectedMult: number;
  }> = [
    { kind: 'unit', type: 'scout', expectedMult: 1.65 },
    { kind: 'unit', type: 'skimmer', expectedMult: 1.5 },
    { kind: 'unit', type: 'gunship', expectedMult: 1.65 },
    { kind: 'building', type: 'artillery', expectedMult: 1.5 },
  ];

  const siegeTargets = ['siege', 'railgun', 'swarmer'] as const;

  for (const spec of attackerSpecs) {
    const weapon = spec.kind === 'unit' ? must(UNITS[spec.type].weapon) : must(BUILDINGS[spec.type].weapon);
    assert.equal(weapon.bonusVsSiege, spec.expectedMult, `${spec.type} bonusVsSiege`);

    const attacker =
      spec.kind === 'unit'
        ? must(sim.spawnUnit(0, spec.type, 40, 40, 0))
        : must(placeNearSpawn(sim, 0, 'artillery', { free: true, instant: true, ignoreInfluence: true }));

    // Against each siege-class target: damage = base * bonusVsVehicle * bonusVsSiege (all 3 are vehicles)
    for (const targetType of siegeTargets) {
      const target = must(sim.spawnUnit(1, targetType, attacker.x + 10, attacker.z, 0));
      target.shieldHp = 0;
      target.maxShieldHp = 0;
      target.hp = target.maxHp = 5000;
      const before = target.hp;
      sim._applyWeaponDamage(target, weapon.damage, weapon, attacker);
      const dealt = before - target.hp;
      const expected = weapon.damage * (weapon.bonusVsVehicle ?? 1.0) * spec.expectedMult;
      assert.ok(
        Math.abs(dealt - expected) < 1e-5,
        `${spec.type} vs ${targetType}: dealt ${dealt}, expected ${expected}`
      );
      target.hp = 0;
    }

    // Against a standard tank (non-siege vehicle): bonusVsSiege must NOT apply
    const tank = must(sim.spawnUnit(1, 'tank', attacker.x + 10, attacker.z, 0));
    tank.shieldHp = 0;
    tank.maxShieldHp = 0;
    tank.hp = tank.maxHp = 5000;
    const beforeTank = tank.hp;
    sim._applyWeaponDamage(tank, weapon.damage, weapon, attacker);
    const dealtTank = beforeTank - tank.hp;
    const expectedTank = weapon.damage * (weapon.bonusVsVehicle ?? 1.0);
    assert.ok(
      Math.abs(dealtTank - expectedTank) < 1e-5,
      `${spec.type} vs tank must not apply bonusVsSiege (dealt ${dealtTank}, expected ${expectedTank})`
    );
    tank.hp = 0;
  }
});

test('minRange blind spot on siege (5.5) and artillery (6.0): refuses point-blank shots, fires at valid range, artillery is ground-only', () => {
  assert.equal(UNITS.siege.weapon?.minRange, 5.5);
  assert.equal(BUILDINGS.artillery.weapon?.minRange, 6.0);
  assert.equal(BUILDINGS.artillery.weapon?.range, 23.5);
  assert.equal(BUILDINGS.artillery.weapon?.canHitAir, false);

  const sim = makeSim('ironbloom', 'glassbone');
  // Clear a wide flat arena around (40, 40) tile -> world (80, 80)
  for (let tz = 30; tz <= 50; tz++) {
    for (let tx = 30; tx <= 50; tx++) clearSyntheticTile(sim, tx, tz);
  }
  const center = sim.map.tileToWorld(40, 40);

  // 1. Siege Strider point-blank blind spot (< 5.5) vs valid range (12.0)
  const siege = must(sim.spawnUnit(0, 'siege', center.x, center.z, 0));
  sim.setUnitStance([siege.id], 'hold');
  const closeEnemy = must(sim.spawnUnit(1, 'tank', center.x + 3.5, center.z, 0));
  sim.setUnitStance([closeEnemy.id], 'hold');
  closeEnemy.weapon = null; // isolate siege firing behavior
  closeEnemy.hp = closeEnemy.maxHp = 3000;

  sim.projectiles.length = 0;
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  assert.equal(closeEnemy.hp, 3000, 'Siege Strider must NOT fire at point-blank target inside 5.5 minRange');
  assert.equal(
    sim.projectiles.filter((p) => p.team === 0).length,
    0,
    'Siege Strider spawns 0 projectiles for blind-spot target'
  );

  // Move enemy out to valid range (12.0) -> Siege acquires & fires cleanly
  closeEnemy.x = center.x + 12.0;
  closeEnemy.z = center.z;
  let siegeFired = false;
  for (let i = 0; i < 80; i++) {
    sim.step(SIM_DT);
    if (sim.projectiles.some((p) => p.team === 0 && p.type === 'mortar') || closeEnemy.hp < 3000) {
      siegeFired = true;
      break;
    }
  }
  assert.equal(siegeFired, true, 'Siege Strider fires cleanly once target is outside 5.5 minRange');
  siege.hp = 0;
  closeEnemy.hp = 0;
  sim._cleanupDead();

  // 2. Artillery Bastion point-blank blind spot (< 6.0), air immunity, and valid ground engagement (14.0)
  for (let i = 0; i < 3; i++) {
    assert.ok(placeNearSpawn(sim, 0, 'power', { free: true, instant: true, ignoreInfluence: true }));
  }
  const arty = must(
    sim.placeBuilding(0, 'artillery', 39, 39, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    })
  );
  sim.recalculateEconomy();
  assert.equal(sim.teams[0].lowPower, false);

  const nearTarget = must(sim.spawnUnit(1, 'tank', arty.x + 4.0, arty.z, 0));
  sim.setUnitStance([nearTarget.id], 'hold');
  nearTarget.weapon = null;
  nearTarget.hp = nearTarget.maxHp = 3000;

  const airTarget = must(sim.spawnUnit(1, 'gunship', arty.x + 14.0, arty.z, 0));
  sim.setUnitStance([airTarget.id], 'hold');
  airTarget.weapon = null;
  airTarget.hp = airTarget.maxHp = 2000;

  sim.projectiles.length = 0;
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  assert.equal(nearTarget.hp, 3000, 'Artillery must NOT fire at ground target inside 6.0 minRange');
  assert.equal(airTarget.hp, 2000, 'Artillery must NOT fire at airborne gunships (canHitAir: false)');
  assert.equal(
    sim.projectiles.filter((p) => p.type === 'artillery').length,
    0,
    'Artillery spawns 0 shells when only blind-spot or air targets exist'
  );

  // Move ground target to 14.0 (within [6.0, 23.5]) -> Artillery fires cleanly
  nearTarget.x = arty.x + 14.0;
  nearTarget.z = arty.z;
  let artyFired = false;
  for (let i = 0; i < 80; i++) {
    sim.step(SIM_DT);
    if (sim.projectiles.some((p) => p.type === 'artillery') || nearTarget.hp < 3000) {
      artyFired = true;
      break;
    }
  }
  assert.equal(artyFired, true, 'Artillery fires cleanly at ground target within [6.0, 23.5]');
});

test('damage-dealt vetXp promotes at 4x/10x base HP, ignores repair drones & decoys, supports Combat Chip +50%, and round-trips save & netSync', () => {
  assert.equal(VETERANCY[1].xpMult, 4.0);
  assert.equal(VETERANCY[2].xpMult, 10.0);

  const sim = makeSim('ironbloom', 'glassbone');
  const attacker = must(sim.spawnUnit(0, 'scout', 60, 60, 0));
  const baseDefHp = resolveUnitDef('scout', 'ironbloom')?.hp ?? UNITS.scout.hp;
  const r1Thresh = getUnitVetXpThreshold(baseDefHp, 1);
  const r2Thresh = getUnitVetXpThreshold(baseDefHp, 2);
  assert.equal(r1Thresh, Math.round(baseDefHp * 4.0));
  assert.equal(r2Thresh, Math.round(baseDefHp * 10.0));

  // 1. Destroying enemy decoys and micro-repair drones must award ZERO vetXp and ZERO promotion
  const decoy = must(sim.spawnUnit(1, 'tank', 64, 60, 0));
  decoy.isDecoy = true;
  sim.damageUnit(decoy, 5000, attacker);
  assert.equal(attacker.vetXp ?? 0, 0, 'Damaging/killing a decoy grants 0 vetXp');
  assert.equal(attacker.vetRank, 0);

  const enemyTank = must(sim.spawnUnit(1, 'tank', 68, 60, 0));
  sim.setUnitStance([enemyTank.id], 'hold');
  sim.teams[1].alloy = 200;
  sim.damageUnit(enemyTank, 200, null);
  enemyTank._prevHp = enemyTank.hp;
  enemyTank.selfRepairCooldown = 0;
  sim.step(SIM_DT);
  const microDrones = sim.unitRepairDrones.filter((d) => d.ownerUnitId === enemyTank.id && d.hp > 0);
  assert.ok(microDrones.length >= 1, 'Enemy tank deploys micro-repair drones');
  for (const dr of microDrones) {
    sim.damageUnitRepairDrone(dr, 999, attacker);
  }
  assert.equal(attacker.vetXp ?? 0, 0, 'Destroying micro-repair drones grants 0 vetXp');
  assert.equal(attacker.vetRank, 0);

  // 2. Real damage to enemy building AND enemy unit accumulates vetXp cleanly
  const enemyPower = must(placeNearSpawn(sim, 1, 'power', { free: true, instant: true, ignoreInfluence: true }));
  const bldHpBefore = enemyPower.hp;
  sim.damageBuilding(enemyPower, 400, attacker, { bypassArmor: true });
  const bldDamageDealt = bldHpBefore - enemyPower.hp;
  assert.ok(Math.abs((attacker.vetXp ?? 0) - bldDamageDealt) < 1e-6, 'Enemy building damage awards exact vetXp');

  const unitHpBefore = enemyTank.hp;
  sim.damageUnit(enemyTank, 300, attacker);
  const unitDamageDealt = unitHpBefore - enemyTank.hp;
  assert.ok(
    Math.abs((attacker.vetXp ?? 0) - (bldDamageDealt + unitDamageDealt)) < 1e-6,
    'Enemy unit damage adds to vetXp'
  );

  // 3. Round-trip vetXp through serializeState/restoreState AND packNetSnapshot/applyNetSnapshot
  const saved = sim.serializeState();
  const restored = makeSim('ironbloom', 'glassbone');
  assert.equal(restored.restoreState(saved), true);
  const restoredAttacker = must(restored.units.find((u) => u.id === attacker.id));
  assert.ok(
    Math.abs((restoredAttacker.vetXp ?? 0) - (attacker.vetXp ?? 0)) < 1e-4,
    'serializeState/restoreState preserves vetXp'
  );

  const client = new Simulation({
    mapId: 'rustbasin',
    seed: 4242,
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
    isNetClient: true,
  });
  assert.equal(client.applyNetSnapshot(sim.packNetSnapshot(0)), true);
  const netAttacker = must(client.units.find((u) => u.id === attacker.id));
  assert.equal(
    netAttacker.vetXp,
    Math.round(attacker.vetXp ?? 0),
    'packNetSnapshot/applyNetSnapshot round-trips integer vetXp'
  );

  // 4. Combat Chip grants +50% of next rank XP threshold and promotes cleanly when crossing threshold
  const chipUnit = must(sim.spawnUnit(0, 'droid', 76, 76, 0));
  const droidBaseHp = resolveUnitDef('droid', 'ironbloom')?.hp ?? UNITS.droid.hp;
  const droidR1 = getUnitVetXpThreshold(droidBaseHp, 1);
  const chipGain = Math.ceil(droidR1 * 0.5);
  const caches = cachesOf(sim);
  const chip1 = must(caches.spawnCache('combat_chip', chipUnit.x, chipUnit.z, { isDropPod: false }));
  caches._applyCacheReward(chip1, chipUnit);
  assert.equal(chipUnit.vetXp, chipGain, 'First Combat Chip grants +50% of Rank 1 XP threshold');
  assert.equal(chipUnit.vetRank, 0, 'Single Combat Chip leaves unit at 50% progress to Rank 1');

  const chip2 = must(caches.spawnCache('combat_chip', chipUnit.x, chipUnit.z, { isDropPod: false }));
  caches._applyCacheReward(chip2, chipUnit);
  assert.equal(chipUnit.vetRank, 1, 'Second Combat Chip crosses 100% threshold and promotes to Rank 1');

  // 5. Threshold boundary check for Rank 2 (10.0x base HP)
  attacker.vetXp = r2Thresh - 50;
  sim._checkVeterancy(attacker);
  assert.equal(attacker.vetRank, 1, 'Just below 10x base HP stays Rank 1');
  const dummy = must(sim.spawnUnit(1, 'tank', 64, 64, 0));
  sim.damageUnit(dummy, 200, attacker);
  assert.equal(attacker.vetRank, 2, 'Crossing 10x base HP promotes to Elite (Rank 2)');
});

test('YARD_TIERS (75/130/200/280), +30 POP per expansion Yard capped at 340, and half-slot workers and one-slot scouts', () => {
  assert.deepEqual(
    [YARD_TIERS[1].popCap, YARD_TIERS[2].popCap, YARD_TIERS[3].popCap, YARD_TIERS[4].popCap],
    [75, 130, 200, 280]
  );
  assert.equal(EXPANSION_YARD_POP_BONUS, 30);
  assert.equal(MAX_TOTAL_POP_CAP, 340);
  assert.equal(UNITS.harvester.popCost, 0.5);
  assert.equal(UNITS.salvager.popCost, 0.5);
  assert.equal(UNITS.scout.popCost, 1);

  const sim = makeSim();
  const mainYard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  assert.equal(sim.getPopCap(0), 75);
  assert.equal(sim.getPopUsage(0).maxCap, MAX_TOTAL_POP_CAP);

  // Place 2nd expansion Yard -> 75 + 30 = 105
  for (let tz = 30; tz <= 52; tz++) {
    for (let tx = 30; tx <= 52; tx++) clearSyntheticTile(sim, tx, tz);
  }
  const expYard1 = must(sim.placeBuilding(0, 'yard', 34, 34, { free: true, instant: true, ignoreInfluence: true }));
  assert.equal(sim.getPopCap(0), 105, '2nd Yard adds +30 POP cap (75 -> 105)');

  // Upgrade main Yard to Tier 4 (280) + 1 expansion Yard -> 310
  mainYard.yardTier = 4;
  assert.equal(sim.getPopCap(0), 310, 'T4 Yard (280) + 1 expansion Yard (+30) = 310');

  // 3rd Yard -> 340 (cap)
  const expYard2 = must(sim.placeBuilding(0, 'yard', 40, 34, { free: true, instant: true, ignoreInfluence: true }));
  assert.equal(sim.getPopCap(0), 340, 'T4 Yard + 2 expansion Yards reaches MAX_TOTAL_POP_CAP (340)');

  // 4th Yard -> still capped at 340
  const expYard3 = must(sim.placeBuilding(0, 'yard', 46, 34, { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(expYard1 && expYard2 && expYard3);
  assert.equal(sim.getPopCap(0), 340, 'Expansion Yard bonus caps cleanly at 340 POP');
});

test('Tier-2 helipad (factory + radar) and AI parallel factory + helipad vehicle queue', () => {
  assert.equal(BUILDINGS.helipad.tier, 2);
  assert.deepEqual(BUILDINGS.helipad.prereq, ['factory', 'radar']);
  assert.equal(UNITS.gunship.tier, 2);
  assert.equal(UNITS.gunship.trainedAt, 'helipad');

  const sim = makeSim('ironbloom', 'aurelia');
  const ts = sim.teams[1];
  ts.credits = 12000;
  ts.alloy = 4000;
  for (let i = 0; i < 4; i++) {
    assert.ok(placeNearSpawn(sim, 1, 'power', { free: true, instant: true, ignoreInfluence: true }));
  }
  assert.ok(placeNearSpawn(sim, 1, 'refinery', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(sim, 1, 'factory', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(sim, 1, 'radar', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(sim, 1, 'helipad', { free: true, instant: true, ignoreInfluence: true }));
  sim.recalculateEconomy();

  // Verify AI queues both a factory vehicle AND a helipad gunship concurrently in ts.queues.vehicle
  const perc = new AIPerception(sim as any, 1, AI_DIFFICULTIES.hard);
  const snap = perc.perceive(true);
  const solver = new AIEconomicSolver(sim as any, 1, AI_DIFFICULTIES.hard);
  solver.update(5.0, snap, null, null);
  solver.update(5.0, snap, null, null);

  const queuedTypes = ts.queues.vehicle.map((q) => q.type);
  const hasFactoryUnit = queuedTypes.some((t) => (resolveUnitDef(t, ts.faction)?.trainedAt ?? 'factory') === 'factory');
  const hasHelipadUnit = queuedTypes.some((t) => resolveUnitDef(t, ts.faction)?.trainedAt === 'helipad');
  assert.equal(hasFactoryUnit, true, `AI queued a factory vehicle (${queuedTypes.join(', ')})`);
  assert.equal(hasHelipadUnit, true, `AI concurrently queued a helipad gunship (${queuedTypes.join(', ')})`);
});

test('artillery 5-faction completeness (config, lore, 3D models) and wallturret T1/T2/T3 range scaling (16.5 -> 18.0 -> 19.5)', () => {
  assert.ok(BUILDING_ORDER.includes('artillery'), 'artillery is in BUILDING_ORDER');
  assert.equal(BUILDINGS.artillery.tier, 2);
  assert.equal(BUILDINGS.artillery.weapon?.range, 23.5);
  assert.equal(BUILDINGS.artillery.weapon?.minRange, 6.0);
  assert.equal(BUILDINGS.artillery.weapon?.canHitAir, false);

  const cpu = buildCpuModels();
  for (const fac of FACTION_ORDER) {
    const lore = FACTION_LORE[fac].buildings.artillery;
    assert.ok(
      lore && lore.name.length > 0 && lore.short.length > 0 && (lore.desc?.length ?? 0) > 10,
      `${fac} artillery lore`
    );
    const model = cpu.buildingsByFaction[fac]?.artillery;
    assert.ok(model, `${fac} artillery 3D model exists`);
    assert.equal(model.nativeScale, true, `${fac} artillery model is nativeScale`);
    assert.ok(model.parts.body && model.parts.turret && model.parts.barrel, `${fac} artillery has body/turret/barrel`);
  }

  // Wallturret range progression: T1 = 16.5 -> T2 = 18.0 -> T3 = 19.5 (Ironbloom)
  const sim = makeSim('ironbloom', 'glassbone');
  assert.equal(BUILDINGS.wallturret.weapon?.range, 16.5);
  const wt = must(placeNearSpawn(sim, 0, 'wallturret', { free: true, instant: true, ignoreInfluence: true }));
  assert.equal(wt.weapon?.range, 16.5, 'Wallturret T1 range is 16.5');

  sim.teams[0].research.add('upg_wall_t2');
  sim._applyWallTierStats(wt, 2);
  assert.equal(wt.weapon?.range, 18.0, 'Wallturret T2 range is 18.0');

  sim.teams[0].research.add('upg_wall_t3');
  sim._applyWallTierStats(wt, 3);
  assert.equal(wt.weapon?.range, 19.5, 'Wallturret T3 range is 19.5');
});

test('Chitin Acid Surge: 0 flood damage, immediate +5% max HP (+delta) for existing & new units, clean revert across repeated surges, save parity & inspector badge', () => {
  assert.equal(CHITIN_ACID_SURGE_HP_MULT, 1.05);

  const sim = makeSim('chitin', 'ironbloom');
  const dis = disastersOf(sim);
  // Create a flat flooded lowland patch at (40, 40) where height = 0.0 <= acidLevelOffset (0.2) + 0.35
  for (let tz = 38; tz <= 42; tz++) {
    for (let tx = 38; tx <= 42; tx++) {
      clearSyntheticTile(sim, tx, tz);
      sim.map.heights[tz * MAP_SIZE + tx] = 0.0;
    }
  }
  const lowPos = sim.map.tileToWorld(40, 40);
  const chitinTank = must(sim.spawnUnit(0, 'tank', lowPos.x, lowPos.z, 0));
  const enemyTank = must(sim.spawnUnit(1, 'tank', lowPos.x + 2.5, lowPos.z, 0));
  sim.setUnitStance([chitinTank.id, enemyTank.id], 'hold');
  chitinTank.weapon = null;
  enemyTank.weapon = null;

  const baseMaxHp = chitinTank.maxHp;
  const expectedBoostedMaxHp = Math.round(baseMaxHp * CHITIN_ACID_SURGE_HP_MULT);
  const enemyStartHp = enemyTank.hp;

  // Trigger Acid Seep Surge -> immediate +5% maxHp & +delta HP on live Chitin unit
  dis._startAcidSurge({ skipCinematic: true });
  assert.equal(dis.acidSurgeActive, true);
  assert.equal(chitinTank.maxHp, expectedBoostedMaxHp, 'Live Chitin tank gains +5% maxHp immediately');
  assert.equal(chitinTank.hp, expectedBoostedMaxHp, 'Healthy Chitin tank receives +5% HP delta immediately');

  // Newly spawned Chitin unit during active Acid Surge also gets +5% maxHp
  const spawnedDuringSurge = must(sim.spawnUnit(0, 'droid', lowPos.x - 2.0, lowPos.z, 0));
  const droidDefHp = resolveUnitDef('droid', 'chitin')?.hp ?? UNITS.droid.hp;
  const expectedSpawnedDroidMaxHp = Math.round(
    droidDefHp * (sim.getFaction(0).hpMult ?? 1) * CHITIN_ACID_SURGE_HP_MULT
  );
  assert.equal(
    spawnedDuringSurge.maxHp,
    expectedSpawnedDroidMaxHp,
    'Chitin unit spawned during Acid Surge receives +5% maxHp'
  );

  // Step through flooded lowland: Chitin takes 0 Acid Surge damage while non-Chitin takes flood damage
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.equal(chitinTank.takingAcidSurge, false, 'Chitin unit is immune to Acid Surge flooding');
  assert.equal(chitinTank.hp, expectedBoostedMaxHp, 'Chitin unit takes 0 damage during Acid Surge');
  assert.ok(enemyTank.hp < enemyStartHp, 'Non-Chitin ground unit in lowland takes Acid Surge flood damage');

  // Read-only inspector displays Acid Surge +5% HP badge without mutating state
  const hpBeforeInspect = chitinTank.hp;
  const maxHpBeforeInspect = chitinTank.maxHp;
  const insp = must(getEntityInspectorData(asSimLike(sim), chitinTank));
  assert.ok(
    insp.buffs.some((b) => b.label === 'Acid Surge +5% HP'),
    `Inspector must show Acid Surge +5% HP badge (${insp.buffs.map((b) => b.label).join(', ')})`
  );
  assert.equal(chitinTank.hp, hpBeforeInspect);
  assert.equal(chitinTank.maxHp, maxHpBeforeInspect);

  // Serialize/restore mid-surge preserves exact boosted HP without double-applying +5%
  const saved = sim.serializeState();
  const restored = makeSim('chitin', 'ironbloom');
  assert.equal(restored.restoreState(saved), true);
  assert.equal(disastersOf(restored).acidSurgeActive, true);
  const restoredChitin = must(restored.units.find((u) => u.id === chitinTank.id));
  assert.equal(restoredChitin.maxHp, expectedBoostedMaxHp, 'Restored Chitin unit preserves exact +5% maxHp');
  assert.equal(restoredChitin.hp, expectedBoostedMaxHp, 'Restored Chitin unit preserves exact HP without double-apply');

  // Ending Acid Surge reverts maxHp cleanly and clamps HP back to baseline (on both live & restored sims)
  dis._endActiveDisaster();
  assert.equal(dis.acidSurgeActive, false);
  assert.equal(chitinTank.maxHp, baseMaxHp, 'Chitin maxHp reverts cleanly when Acid Surge ends');
  assert.equal(chitinTank.hp, baseMaxHp, 'Chitin hp clamps cleanly to restored base maxHp');

  disastersOf(restored)._endActiveDisaster();
  assert.equal(restoredChitin.maxHp, baseMaxHp, 'Restored Chitin unit reverts cleanly after surge end');

  // Second Acid Surge cycle causes zero permanent HP creep
  dis._startAcidSurge({ skipCinematic: true });
  assert.equal(chitinTank.maxHp, expectedBoostedMaxHp, '2nd Acid Surge applies exact +5% with no creep');
  dis._endActiveDisaster();
  assert.equal(chitinTank.maxHp, baseMaxHp, '2nd Acid Surge end reverts cleanly with zero creep');
});

test('AI full-feature coverage & 5-faction strategic variety: silo T2 upgrades, seeded openers, Aurelia Launchpad, Purge anti-garrison & Sapper capture', () => {
  // 1. Deterministic seeded opener variety across all 5 factions
  for (const fac of FACTION_ORDER) {
    const first = selectOpener(1, fac, 'hard', 1001, 'boom', null);
    const repeat = selectOpener(1, fac, 'hard', 1001, 'boom', null);
    assert.equal(first, repeat, `selectOpener(${fac}) is deterministic for fixed seed`);
    const seen = new Set<string>();
    for (let s = 1; s <= 40; s++) {
      seen.add(selectOpener(1, fac, 'hard', s * 97, 'boom', null));
    }
    assert.ok(seen.size >= 4, `${fac} exhibits >=4 distinct openers across seeds (got ${[...seen].join(', ')})`);
  }

  // 2. Silo & Alloy Silo Tier-2 upgrades when storage >= 72%
  const siloSim = makeSim('ironbloom', 'aurelia');
  const ts1 = siloSim.teams[1];
  for (let i = 0; i < 4; i++) {
    assert.ok(placeNearSpawn(siloSim, 1, 'power', { free: true, instant: true, ignoreInfluence: true }));
  }
  const vtxSilo = must(placeNearSpawn(siloSim, 1, 'silo', { free: true, instant: true, ignoreInfluence: true }));
  const alloySilo = must(placeNearSpawn(siloSim, 1, 'alloysilo', { free: true, instant: true, ignoreInfluence: true }));
  siloSim.recalculateEconomy();
  ts1.credits = Math.ceil(ts1.storageCap * 0.9);
  ts1.alloy = Math.ceil(ts1.alloyStorageCap * 0.9);
  const siloSolver = new AIEconomicSolver(siloSim as any, 1, AI_DIFFICULTIES.hard);
  const myBlds = siloSim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const myUnits = siloSim.units.filter((u) => u.team === 1 && u.hp > 0);
  assert.equal(siloSolver._tryUpgradeSilos(ts1 as any, myBlds as any, myUnits as any), true);
  assert.equal(siloSolver._tryUpgradeSilos(ts1 as any, myBlds as any, myUnits as any), true);
  assert.equal(vtxSilo.upgradingTier, 2, 'AI upgrades VTX silo to Tier 2 when near storage cap');
  assert.equal(alloySilo.upgradingTier, 2, 'AI upgrades Alloy silo to Tier 2 when near storage cap');

  // 3. Aurelia early Tier-2 Launchpad priority (aurelia_orbital_dominance)
  const auSim = makeSim('ironbloom', 'aurelia');
  auSim.teams[1].credits = 2200;
  auSim.teams[1].alloy = 600;
  for (let i = 0; i < 4; i++) {
    assert.ok(placeNearSpawn(auSim, 1, 'power', { free: true, instant: true, ignoreInfluence: true }));
  }
  assert.ok(placeNearSpawn(auSim, 1, 'refinery', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(auSim, 1, 'extractor', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(auSim, 1, 'droidbay', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(auSim, 1, 'factory', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(auSim, 1, 'radar', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(auSim, 1, 'helipad', { free: true, instant: true, ignoreInfluence: true }));
  assert.ok(placeNearSpawn(auSim, 1, 'turret', { free: true, instant: true, ignoreInfluence: true }));
  for (let i = 0; i < 6; i++) {
    assert.ok(placeNearSpawn(auSim, 1, 'wall', { free: true, instant: true, ignoreInfluence: true }));
  }
  auSim.recalculateEconomy();
  const auPerc = new AIPerception(auSim as any, 1, AI_DIFFICULTIES.hard);
  const auSnap = auPerc.perceive(true);
  const auBrain = new AIUtilityBrain(1, 'aurelia', AI_DIFFICULTIES.hard, 4242, null);
  const auBrainState = auBrain.evaluate(auSim as any, auSnap ?? {}, null, 1.0);
  const auSolver = new AIEconomicSolver(auSim as any, 1, AI_DIFFICULTIES.hard);
  const auBlds = auSim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const auUnits = auSim.units.filter((u) => u.team === 1 && u.hp > 0);
  const auPick = auSolver.chooseNextBuilding(
    auSim.teams[1] as any,
    auBlds as any,
    auUnits as any,
    auSnap,
    null,
    auBrainState
  );
  assert.equal(
    auPick?.type,
    'launchpad',
    `Aurelia prioritizes early Launchpad (got ${auPick?.type}:${auPick?.reason})`
  );
  assert.equal(auPick?.reason, 'aurelia_orbital_dominance');

  // 4. Purge Trooper flushes enemy-occupied garrison + Sapper captures exposed enemy refinery in Skirmish
  const tacSim = makeSim('ironbloom', 'rustborn');
  const wm = worldMech(tacSim);
  const garrison = must(wm.garrisons[0], 'rustbasin has a garrison');
  const enemyDroid = must(tacSim.spawnUnit(0, 'droid', garrison.x + 0.5, garrison.z, 0));
  assert.equal(wm.enterGarrison(enemyDroid, garrison.id), true);
  const purge = must(tacSim.spawnUnit(1, 'purge', garrison.x + 8, garrison.z, 0));
  const enemyRef = must(placeNearSpawn(tacSim, 0, 'refinery', { free: true, instant: true, ignoreInfluence: true }));
  const sapper = must(tacSim.spawnUnit(1, 'engineer', enemyRef.x + 3.0, enemyRef.z, 0));
  // Keep enemy defenders away from enemyRef so Sapper considers it exposed
  for (const u of tacSim.units) {
    if (u.team === 0 && u.hp > 0 && Math.hypot(u.x - enemyRef.x, u.z - enemyRef.z) < 20) {
      u.hp = 0;
    }
  }
  tacSim._cleanupDead();
  // Give team 1 vision on garrison & refinery
  tacSim.step(SIM_DT);
  const tacPerc = new AIPerception(tacSim as any, 1, AI_DIFFICULTIES.hard);
  const tacSnap = tacPerc.perceive(true);
  const squad = new AISquadCommander(tacSim as any, 1, AI_DIFFICULTIES.hard);
  const home1 = must(tacSim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  squad._handleGarrisons([purge] as any, tacSnap, null, { x: home1.x, z: home1.z }, null);
  assert.equal(
    purge.attackTargetId,
    `garrison:${garrison.id}`,
    'Purge Trooper actively targets enemy-occupied garrison to flush it'
  );
  // Isolate the visible refinery from competing objectives. Depending on the terrain,
  // the same sight radius can include a higher-priority yard or a neutral substation.
  const knownRefinery = must(tacSnap?.knownEnemyBuildings.get(enemyRef.id));
  squad._handleSappers(
    tacSim.teams[1] as any,
    tacSim.buildings.filter((b) => b.team === 1) as any,
    [sapper] as any,
    { ...tacSnap, knownEnemyBuildings: new Map([[enemyRef.id, knownRefinery]]), knownLandmarks: [] },
    null,
    { x: home1.x, z: home1.z }
  );
  assert.equal(sapper.engineerTargetId, enemyRef.id);
  for (let i = 0; i < 5 / SIM_DT && enemyRef.team === 0; i++) tacSim.step(SIM_DT);
  assert.equal(enemyRef.team, 1, 'the sapper must actually capture the exposed refinery');
});

test('3-zone gradient VTX crystal distribution: base accent pockets, mid-map contested pockets, and richest central fields', () => {
  const cases: Array<{ label: string; map: ReturnType<typeof generateMap> }> = [
    { label: 'rustbasin', map: generateMap('rustbasin', 101) },
    { label: 'caldera', map: generateMap('caldera', 202) },
    { label: 'pentad_concourse', map: generateMap('pentad_concourse', 303) },
    { label: 'resonator_spire', map: generateMap('resonator_spire', 404) },
    { label: 'procedural-2P', map: generateMap('procedural', 505, { players: 2 }) },
    { label: 'procedural-4P', map: generateMap('procedural', 606, { players: 4 }) },
  ];

  const cx = MAP_SIZE * 0.5;
  const cz = MAP_SIZE * 0.5;
  const forbiddenBiomes = new Set<number>([BIOME.WATER, BIOME.ASPHALT, BIOME.CONCRETE, BIOME.FORD]);

  for (const { label, map } of cases) {
    const crystals = map.initialCrystals || [];
    assert.ok(crystals.length > 0, `${label} has crystals`);

    const avgSpawnR =
      map.spawns.reduce((acc, s) => acc + Math.hypot(s.tx - cx, s.tz - cz), 0) / Math.max(1, map.spawns.length);
    const midOuterR = Math.max(64, avgSpawnR * 0.74);

    let centerHighVal = 0;
    let centerStarfire = 0;
    let midHighVal = 0;
    const spawnAccentCounts = map.spawns.map(() => 0);

    for (const c of crystals) {
      const idx = c.tz * MAP_SIZE + c.tx;
      assert.equal(map.walkGrid[idx], 1, `${label} crystal (${c.tx},${c.tz}) must sit on walkable tile`);
      assert.equal(
        forbiddenBiomes.has(map.biomes[idx]),
        false,
        `${label} crystal (${c.tx},${c.tz}) must not sit on water/road/concrete/ford`
      );
      const variant = c.variant ?? 1;
      if (variant < 2) continue;

      const dCenter = Math.hypot(c.tx - cx, c.tz - cz);
      if (dCenter < 34) {
        centerHighVal++;
        if (variant === 3) centerStarfire++;
      } else if (dCenter <= midOuterR) {
        midHighVal++;
      }

      for (let si = 0; si < map.spawns.length; si++) {
        const sp = map.spawns[si];
        if (Math.hypot(c.tx - sp.tx, c.tz - sp.tz) <= 28) {
          spawnAccentCounts[si]++;
        }
      }
    }

    assert.ok(
      centerHighVal >= 12 && centerStarfire >= 3,
      `${label} center must hold rich Voltaic+Starfire field (highVal=${centerHighVal}, starfire=${centerStarfire})`
    );
    assert.ok(midHighVal >= 8, `${label} mid-map ring must hold contested rich pockets (midHighVal=${midHighVal})`);
    for (let si = 0; si < spawnAccentCounts.length; si++) {
      assert.ok(
        spawnAccentCounts[si] >= 2,
        `${label} spawn ${si} outer base area must have small rich accent pocket (got ${spawnAccentCounts[si]})`
      );
    }
  }
});
