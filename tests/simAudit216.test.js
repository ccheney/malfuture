import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { SIM_DT, BUILDINGS, UNITS } from '../src/game/config.js';
import { BIOME } from '../src/game/mapGen.js';
import {
  CrystalSim,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_VOLTAIC,
  CRYSTAL_STARFIRE,
  updateCrystalSim,
  applyEnvironmentalHazards,
} from '../src/game/crystalSim.js';
import { CacheVaultSystem } from '../src/game/cacheVaultSystem.js';
import { DisasterSystem } from '../src/game/disasterSystem.js';
import { Simulation, HARV_STATE, SALVAGER_STATE } from '../src/game/simulation.js';
import { clearSyntheticTile, placeNearSpawn } from './helpers.js';

test('Issue #216 (1): projectile contract, post-mortem multipliers, wall siege, Cryo flash-boil, Maglev EMP & Catalyst Strike', () => {
  const sim = new Simulation({ mapId: 'maglev_ringline', enableAI: false });
  sim.teams[0].credits = 10000;
  sim.teams[0].alloy = 5000;

  // 1a. Aegis Disruptor projectile EMP-stuns Maglev train even if attacker died mid-flight
  const train = sim.worldMechanics.maglev.train;
  assert.ok(sim.worldMechanics.maglev.active && train.state !== 'derailed');
  sim._detonateProjectile({
    type: 'emp',
    projectile: 'emp',
    attackerType: 'empwalker',
    team: 0,
    attackerId: 999999,
    fromPurge: false,
    interceptable: false,
    targetId: 'maglev:train',
    targetPropId: null,
    x: train.x,
    y: train.y,
    z: train.z,
    prevX: train.x,
    prevY: train.y,
    prevZ: train.z,
    startX: train.x,
    startY: train.y,
    startZ: train.z,
    tx: train.x,
    ty: train.y,
    tz: train.z,
    speed: 30,
    progress: 1,
    duration: 0.1,
    damage: 28,
    splash: 3.2,
    empDuration: 3.0,
    canHitAir: true,
    bonusVsAir: 2.0,
    bonusVsVehicle: 1.0,
    bonusVsDroid: 1.6,
    bonusVsBuilding: 1.0,
  });
  assert.equal(train.state, 'derailed', 'emp SimProjectile must EMP-derail Maglev train even post-mortem');

  // 1b. In-flight flame projectile triggers Cryo Leak flash-boil
  const leak = sim.hazards.cryoLeaks[0];
  assert.ok(leak, 'maglev_ringline has a Cryo Leak');
  leak.steamTimer = 0;
  leak.sealed = false;
  sim.projectiles.push({
    type: 'flame',
    projectile: 'flame',
    attackerType: 'flamer',
    team: 0,
    attackerId: 999999,
    fromPurge: false,
    interceptable: false,
    targetId: null,
    targetPropId: null,
    x: leak.x,
    y: 0.5,
    z: leak.z,
    prevX: leak.x,
    prevY: 0.5,
    prevZ: leak.z,
    startX: leak.x,
    startY: 0.5,
    startZ: leak.z,
    tx: leak.x,
    ty: 0.5,
    tz: leak.z,
    speed: 22,
    progress: 0.5,
    duration: 0.5,
    damage: 34,
    splash: 2.0,
    empDuration: 0,
    canHitAir: false,
    bonusVsAir: 1.0,
    bonusVsVehicle: 1.0,
    bonusVsDroid: 1.45,
    bonusVsBuilding: 1.4,
  });
  sim.hazards.update(SIM_DT);
  assert.ok(leak.steamTimer > 0, 'In-flight flame projectile must trigger Cryo Leak flash-boil');
  sim.projectiles.length = 0;

  // 1c. Wall siege & light multipliers (post-mortem mortar, swarm, skimmer, railgun, catalyst_strike)
  const sw1 = sim.map.spawns[1];
  const wall = sim.placeBuilding(1, 'wall', sw1.tx + 4, sw1.tz + 4, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(wall);

  // Post-mortem mortar -> 1.15x
  const hpBeforeMortar = wall.hp;
  sim._applyWeaponDamage(
    wall,
    100,
    {
      type: 'mortar',
      team: 0,
      attackerId: 999999,
      fromPurge: false,
      interceptable: false,
      targetId: wall.id,
      targetPropId: null,
      x: wall.x,
      y: wall.y,
      z: wall.z,
      prevX: wall.x,
      prevY: wall.y,
      prevZ: wall.z,
      startX: wall.x,
      startY: wall.y,
      startZ: wall.z,
      tx: wall.x,
      ty: wall.y,
      tz: wall.z,
      speed: 18,
      progress: 1,
      duration: 0.5,
      damage: 100,
      splash: 3.0,
      empDuration: 0,
      canHitAir: false,
      bonusVsAir: 1.0,
      bonusVsVehicle: 1.0,
      bonusVsDroid: 1.0,
      bonusVsBuilding: 1.0,
    },
    null
  );
  assert.equal(Math.round(hpBeforeMortar - wall.hp), 115, 'Post-mortem mortar projectile must deal 1.15x wall siege');

  // Post-mortem SimActiveSwarm -> 0.45x
  const hpBeforeSwarm = wall.hp;
  sim._applyWeaponDamage(
    wall,
    100,
    {
      id: 1,
      launcherId: null,
      team: 0,
      faction: 'ironbloom',
      x: wall.x,
      y: wall.y,
      z: wall.z,
      prevX: wall.x,
      prevY: wall.y,
      prevZ: wall.z,
      targetX: wall.x,
      targetZ: wall.z,
      count: 18,
      maxCount: 18,
      phase: 'attacking',
      timer: 0.1,
      totalDmg: 100,
      weaveSeed: 0,
    },
    null
  );
  assert.equal(Math.round(hpBeforeSwarm - wall.hp), 45, 'Post-mortem SimActiveSwarm must deal 0.45x light wall damage');

  // Light skimmer (projectile: 'rail') -> 0.7x (even post-mortem)
  const hpBeforeSkimmer = wall.hp;
  sim._applyWeaponDamage(
    wall,
    100,
    {
      type: 'rail',
      projectile: 'rail',
      attackerType: 'skimmer',
      team: 0,
      attackerId: 999999,
      fromPurge: false,
      interceptable: false,
      targetId: wall.id,
      targetPropId: null,
      x: wall.x,
      y: wall.y,
      z: wall.z,
      prevX: wall.x,
      prevY: wall.y,
      prevZ: wall.z,
      startX: wall.x,
      startY: wall.y,
      startZ: wall.z,
      tx: wall.x,
      ty: wall.y,
      tz: wall.z,
      speed: 40,
      progress: 1,
      duration: 0.2,
      damage: 100,
      splash: 0.6,
      empDuration: 0,
      canHitAir: true,
      bonusVsAir: 1.0,
      bonusVsVehicle: 1.25,
      bonusVsDroid: 1.0,
      bonusVsBuilding: 1.0,
    },
    null
  );
  assert.equal(Math.round(hpBeforeSkimmer - wall.hp), 70, 'Skimmer rail must NOT get 1.15x wall siege multiplier');

  // Catalyst Strike -> 1.15x on enemy walls
  assert.ok(placeNearSpawn(sim, 0, 'power', { free: true, instant: true, ignoreInfluence: true }, -6, -2));
  assert.ok(placeNearSpawn(sim, 0, 'power', { free: true, instant: true, ignoreInfluence: true }, -6, 2));
  assert.ok(placeNearSpawn(sim, 0, 'tech', { free: true, instant: true, ignoreInfluence: true }, -4, 2));
  assert.ok(placeNearSpawn(sim, 0, 'superweapon', { free: true, instant: true, ignoreInfluence: true }, 4, -5));
  sim.recalculateEconomy();
  wall.hp = wall.maxHp;
  const hpBeforeCat = wall.hp;
  assert.equal(sim.castPower(0, 'catalyst_strike', wall.x, wall.z), true);
  // 420 baseDmg * 1.15 (wall siege) * falloff (d=0 => 1.0) = 483 (not 420 * 0.7 = 294)
  assert.ok(hpBeforeCat - wall.hp > 450, `Catalyst Strike must hit walls at 1.15x (lost ${hpBeforeCat - wall.hp})`);
});

test('Issue #216 (2): Scorched Earth Edict (volatileWrecks) damages enemies only, never friendly squads or buildings', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const sw0 = sim.map.spawns[0];
  sim.teams[0].research.add('upg_edict_scorched');
  assert.equal(sim.strategy.activateDirective(0, 'scorched_earth').ok, true);

  clearSyntheticTile(sim, 40, 40);
  const w = sim.map.tileToWorld(40, 40);
  const dyingFriend = sim.spawnUnit(0, 'droid', w.x, w.z);
  const nearbyFriend = sim.spawnUnit(0, 'droid', w.x + 1.9, w.z);
  const nearbyEnemy = sim.spawnUnit(1, 'droid', w.x - 1.9, w.z);
  const friendBld = sim.placeBuilding(0, 'power', sw0.tx - 5, sw0.tz - 5, { free: true, instant: true });
  const friendNextToDeath = sim.spawnUnit(0, 'droid', friendBld.x + 2.0, friendBld.z);
  const friendBldHpBefore = friendBld.hp;
  const nearbyFriendHpBefore = nearbyFriend.hp;
  const nearbyEnemyHpBefore = nearbyEnemy.hp;

  sim.killUnit(dyingFriend, nearbyEnemy);
  assert.equal(nearbyFriend.hp, nearbyFriendHpBefore, 'Scorched Earth must NOT damage friendly droids');
  assert.ok(nearbyEnemy.hp < nearbyEnemyHpBefore, 'Scorched Earth MUST damage nearby enemy units');

  sim.killUnit(friendNextToDeath, nearbyEnemy);
  assert.equal(friendBld.hp, friendBldHpBefore, 'Scorched Earth must NOT damage friendly structures');
});

test('Issue #216 (3-4): Aggressive scanRange uses sight*TILE_SIZE & vehicle repair micro-drones respect uppercase attack states', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  for (let tz = 34; tz <= 46; tz++) {
    for (let tx = 34; tx <= 54; tx++) clearSyntheticTile(sim, tx, tz);
  }
  sim.teams[0].alloy = 500;
  const p0 = sim.map.tileToWorld(38, 40);
  const scout = sim.spawnUnit(0, 'scout', p0.x, p0.z);
  // sight = 12 tiles = 24u; weapon range = 9.5u (old bug capped scanRange at 13.5u!)
  // Place enemy 18u away (> 13.5u and < 24u)
  const enemy = sim.spawnUnit(1, 'droid', p0.x + 18, p0.z);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.ok(
    scout.x > p0.x + 1.0 || scout.attackTargetId === enemy.id || enemy.hp < enemy.maxHp,
    `Aggressive scout (sight 12t = 24u) must acquire enemy at 18u (moved dx=${(scout.x - p0.x).toFixed(2)})`
  );

  // Vehicle self-repair micro-drones must NOT deploy in ATTACKING / ATTACK_PROP / ATTACK_MOVE / firingRevealTimer > 0
  const tank = sim.spawnUnit(0, 'tank', p0.x, p0.z + 6);
  tank.hp = Math.round(tank.maxHp * 0.5);
  tank.selfRepairCooldown = 0;
  tank.state = 'ATTACKING';
  sim.step(SIM_DT);
  assert.equal(
    sim.unitRepairDrones.filter((d) => d.ownerUnitId === tank.id).length,
    0,
    'ATTACKING tank must not deploy self-repair micro-drones'
  );
  assert.equal(tank.selfRepairActive, false);

  tank.state = 'ATTACK_PROP';
  sim.step(SIM_DT);
  assert.equal(
    sim.unitRepairDrones.filter((d) => d.ownerUnitId === tank.id).length,
    0,
    'ATTACK_PROP tank must not deploy self-repair micro-drones'
  );

  tank.state = 'IDLE';
  tank.firingRevealTimer = 1.5;
  sim.step(SIM_DT);
  assert.equal(
    sim.unitRepairDrones.filter((d) => d.ownerUnitId === tank.id).length,
    0,
    'Recently-firing tank must not deploy self-repair micro-drones'
  );

  // When idle & out of combat, micro-drones deploy; entering ATTACKING recalls them
  tank.firingRevealTimer = 0;
  tank.selfRepairCooldown = 0;
  sim.step(SIM_DT);
  const deployed = sim.unitRepairDrones.filter((d) => d.ownerUnitId === tank.id);
  assert.ok(deployed.length > 0, 'Idle damaged tank must deploy micro-drones');
  const attackDummy = sim.spawnUnit(1, 'droid', p0.x + 25, p0.z + 6);
  sim.issueAttack([tank.id], attackDummy.id);
  sim.step(SIM_DT);
  assert.equal(tank.state, 'ATTACKING');
  assert.ok(
    deployed.every((d) => d.phase === 'returning'),
    'Entering ATTACKING must recall deployed micro-drones'
  );
});

test('Issue #216 (5): placeBuilding validation, non-integer reject, NaN patrol reject, geotap limits, readyBuilding & MCV exit apron', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 5000;
  const sw0 = sim.map.spawns[0];

  // 5a. Non-buildable 'yard' rejected unless free:true
  assert.equal(sim.placeBuilding(0, 'yard', sw0.tx - 6, sw0.tz - 6), null, 'Cannot place yard without free:true');

  // 5b. Non-integer tx/tz rejected
  assert.equal(sim.canPlaceBuilding(0, 'power', sw0.tx - 5, sw0.tz + 0.5), false);
  assert.equal(sim.placeBuilding(0, 'power', sw0.tx - 5, sw0.tz + 0.5), null);
  assert.equal(sim.executeNetCommand(0, 'placeBuilding', { type: 'power', tx: sw0.tx - 5, tz: sw0.tz + 0.5 }), false);
  assert.equal(sim.canDeployMcvAt(0, sw0.tx - 5, sw0.tz + 0.5), false);

  // 5c. NaN patrol coordinate rejected without poisoning unit
  const droid = sim.spawnUnit(0, 'droid', 40, 40);
  assert.equal(
    sim.executeNetCommand(0, 'move', { unitIds: [droid.id], wx: 42, wz: 42, patrol: true, ax: NaN, az: 42 }),
    false
  );
  sim.step(SIM_DT);
  assert.ok(Number.isFinite(droid.x) && Number.isFinite(droid.z) && Number.isFinite(droid.yaw));

  // 5d. Ventless map rejects geotap; single vent allows only 1 geotap
  const ventless = new Simulation({ mapId: 'caldera', enableAI: false });
  ventless.hazards.geoVents.length = 0;
  const vSw = ventless.map.spawns[0];
  assert.equal(ventless.canPlaceBuilding(0, 'geotap', vSw.tx - 5, vSw.tz), false, 'Ventless map rejects geotap');

  const ventSim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  ventSim.teams[0].credits = 20000;
  ventSim.teams[0].alloy = 5000;
  const vent = ventSim.hazards.geoVents[0];
  if (vent) {
    const vt = ventSim.map.worldToTile(vent.x, vent.z);
    const pylon = ventSim.placeBuilding(0, 'relay_pylon', vt.tx + 3, vt.tz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    assert.ok(pylon);
    const tap1 = ventSim.placeBuilding(0, 'geotap', vt.tx - 1, vt.tz - 1, { instant: true });
    assert.ok(tap1, 'First geotap on vent succeeds');
    assert.equal(
      ventSim.canPlaceBuilding(0, 'geotap', vt.tx - 1, vt.tz + 2),
      false,
      'Second geotap on the same vent must be rejected'
    );
  }

  // 5e. Zero-building bypass fixed: terrain check still runs when team has 0 buildings
  const zeroSim = new Simulation({ mapId: 'caldera', enableAI: false });
  zeroSim.buildings = zeroSim.buildings.filter((b) => b.team !== 0);
  const waterIdx = zeroSim.map.biomes.findIndex((b) => b === BIOME.WATER || b === BIOME.SEEP);
  if (waterIdx >= 0) {
    const wtx = waterIdx % MAP_SIZE;
    const wtz = Math.floor(waterIdx / MAP_SIZE);
    assert.equal(
      zeroSim.placeBuilding(0, 'power', wtx, wtz),
      null,
      'Zero-building team cannot place building on water/seep'
    );
  }

  // 5f. free:true does not consume paid readyBuilding; queue-built wall keeps _paidCredits for upgrade refund
  sim.teams[0].readyBuilding = 'power';
  sim.teams[0]._readyPaidCredits = 300;
  const freePower = sim.placeBuilding(0, 'power', sw0.tx - 6, sw0.tz - 2, { free: true, instant: true });
  assert.ok(freePower);
  assert.equal(sim.teams[0].readyBuilding, 'power', 'free:true placement must not consume readyBuilding');
  sim.teams[0].readyBuilding = null;
  sim.teams[0]._readyPaidCredits = 0;

  assert.equal(sim.queueProduction(0, 'building', 'wall'), true);
  for (let i = 0; i < 60 && !sim.teams[0].readyBuilding; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, 'wall');
  assert.equal(
    sim.teams[0]._readyPaidCredits,
    BUILDINGS.wall.cost,
    'Queue-completed wall must retain _readyPaidCredits'
  );
  const qWall = sim.placeBuilding(0, 'wall', sw0.tx + 4, sw0.tz - 4);
  assert.ok(qWall);
  assert.equal(qWall._paidCredits, BUILDINGS.wall.cost);

  // 5g. Unit pushed out of building footprint lands on walkable ground with updated u.y
  const trapped = sim.spawnUnit(0, 'droid', (sw0.tx - 5) * TILE_SIZE + 1, (sw0.tz + 2) * TILE_SIZE + 1);
  // Make south of pad unwalkable water so fallback searches other walkable sides
  const padSouthZ = sw0.tz + 2 + 2;
  for (let dx = 0; dx < 2; dx++) {
    const idx = padSouthZ * MAP_SIZE + (sw0.tx - 5 + dx);
    sim.map.walkGrid[idx] = 0;
    sim.map.biomes[idx] = BIOME.WATER;
  }
  const pwrBld = sim.placeBuilding(0, 'power', sw0.tx - 5, sw0.tz + 2, { free: true, instant: true });
  assert.ok(pwrBld);
  assert.equal(
    sim.pathfinder.isWorldWalkableFast(trapped.x, trapped.z, sim._getAlliance(0), 0),
    true,
    'Displaced unit must be placed on walkable tile, not stranded in water'
  );
  assert.equal(trapped.y, sim.map.getHeightAtWorld(trapped.x, trapped.z));

  // 5h. canDeployMcvAt rejects overlapping exit apron
  const fac = placeNearSpawn(sim, 0, 'factory', { free: true, instant: true }, -8, 2);
  assert.ok(fac);
  const apron = sim.getBuildingExitApron('factory', fac.tx, fac.tz);
  assert.ok(apron.length > 0);
  assert.equal(
    sim.canDeployMcvAt(0, apron[0].tx, apron[0].tz),
    false,
    'canDeployMcvAt must reject Yard footprint overlapping a factory exit apron'
  );

  // 5i. 'hold' stance uses _getEffectiveRange (retains target within sat-optics boosted range)
  sim.teams[0].research.add('upg_sat_optics');
  const holdTank = sim.spawnUnit(0, 'tank', 50, 50);
  const effTankRange = sim._getEffectiveRange(0, holdTank.weapon, holdTank);
  const farEnemy = sim.spawnUnit(1, 'droid', 50 + UNITS.tank.weapon.range + 1.5, 50);
  assert.ok(Math.hypot(farEnemy.x - holdTank.x, farEnemy.z - holdTank.z) <= effTankRange + farEnemy.radius);
  holdTank.attackTargetId = farEnemy.id;
  sim.setUnitStance([holdTank.id], 'hold');
  assert.equal(
    holdTank.attackTargetId,
    farEnemy.id,
    'Hold stance must use _getEffectiveRange instead of raw weapon.range'
  );
});

test('Issue #216 (6): Sapper capture parity, cache invalidation, hive range/ROF, salvager wall check, Starfire priority & stalemate', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 5000;
  sim.teams[1].credits = 20000;
  sim.teams[1].alloy = 5000;
  const sw0 = sim.map.spawns[0];
  const sw1 = sim.map.spawns[1];

  // 6a. Salvager is unarmed -> does NOT prevent defeat in _checkVictory
  const vicSim = new Simulation({ mapId: 'caldera', enableAI: false });
  for (const b of vicSim.buildings) {
    if (b.team === 1) b.hp = 0;
  }
  for (const u of vicSim.units) {
    if (u.team === 1) u.hp = 0;
  }
  vicSim.spawnUnit(1, 'salvager', 100, 100);
  vicSim.step(SIM_DT);
  assert.equal(vicSim.gameOver, true, 'Unarmed salvager alone must not keep team alive in _checkVictory');
  assert.equal(vicSim.winner, 0);

  // 6b. Harvester prioritizes CRYSTAL_STARFIRE ahead of CRYSTAL_VOLTAIC at equal distance
  sim.crystalSim.amount.fill(0);
  for (let tz = 38; tz <= 42; tz++) {
    for (let tx = 38; tx <= 42; tx++) clearSyntheticTile(sim, tx, tz);
  }
  const ref0 = sim.buildings.find((b) => b.team === 0 && b.type === 'refinery');
  const midWorld = sim.map.tileToWorld(40, 40);
  if (ref0) {
    ref0.x = midWorld.x;
    ref0.z = midWorld.z;
  }
  const hUnit = sim.spawnUnit(0, 'harvester', midWorld.x, midWorld.z);
  const voltTx = 42,
    voltTz = 40;
  const starTx = 38,
    starTz = 40;
  const vIdx = voltTz * MAP_SIZE + voltTx;
  const sIdx = starTz * MAP_SIZE + starTx;
  sim.crystalSim.amount[vIdx] = 50;
  sim.crystalSim.variant[vIdx] = CRYSTAL_VOLTAIC;
  sim.crystalSim.amount[sIdx] = 50;
  sim.crystalSim.variant[sIdx] = CRYSTAL_STARFIRE;
  sim.crystalSim.rebuildRenderData();
  const picked = sim._findBestCrystalForHarvester(hUnit);
  assert.ok(picked);
  assert.equal(picked.tx, starTx, 'Harvester must prioritize CRYSTAL_STARFIRE ahead of CRYSTAL_VOLTAIC');

  // 6c. Salvager cannot mine scrap through solid wall
  for (let tz = 30; tz <= 36; tz++) {
    for (let tx = 30; tx <= 36; tx++) clearSyntheticTile(sim, tx, tz);
  }
  const wallBld = sim.placeBuilding(0, 'wall', 33, 33, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(wallBld);
  const scrapPos = sim.map.tileToWorld(34, 33);
  const salvPos = sim.map.tileToWorld(32, 33);
  const sf = { id: 9991, x: scrapPos.x, y: 0, z: scrapPos.z, amount: 100, maxAmount: 100, isWreckagePile: false };
  sim.scrapFields.push(sf);
  sim.scrapFieldById.set(sf.id, sf);
  const salv = sim.spawnUnit(0, 'salvager', salvPos.x, salvPos.z);
  assert.equal(sim._canGatherScrapFromHere(salv, sf), false, 'Wall between salvager and scrap blocks gather access');
  salv.targetScrapId = sf.id;
  salv.state = SALVAGER_STATE.GATHER_SCRAP;
  salv.stuckTimer = 5.0;
  sim._updateSalvager(salv, SIM_DT);
  assert.notEqual(salv.state, SALVAGER_STATE.GATHER_SCRAP, 'Salvager must not gather scrap through a solid wall');

  // 6d. Sapper capture: allianceTeam, repairDrones, launchpad rocket ownership, cache invalidation, harvester unload stop
  const enemyDepot = sim.placeBuilding(1, 'repairbay', sw1.tx - 5, sw1.tz - 5, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  const enemyRef = sim.buildings.find((b) => b.team === 1 && b.type === 'refinery');
  const enemyPad = sim.placeBuilding(1, 'launchpad', sw1.tx - 5, sw1.tz + 4, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(enemyDepot && enemyRef && enemyPad);

  // Deploy a repair drone from enemyDepot
  sim.repairDrones.push({
    id: sim.nextEntityId++,
    kind: 'repair_drone',
    team: 1,
    depotId: enemyDepot.id,
    targetId: enemyRef.id,
    targetKind: 'building',
    x: enemyDepot.x,
    y: enemyDepot.y + 2.4,
    z: enemyDepot.z,
    prevX: enemyDepot.x,
    prevY: enemyDepot.y + 2.4,
    prevZ: enemyDepot.z,
    yaw: 0,
    hp: 65,
    maxHp: 65,
    radius: 0.45,
    flying: true,
    hitFlash: 0,
    phase: 'outbound',
    beamActive: false,
    beamX: enemyRef.x,
    beamY: enemyRef.y,
    beamZ: enemyRef.z,
  });

  // Start a rocket launch on team 1's pad
  enemyPad.rocketStage = 'ready_to_launch';
  assert.equal(sim.launchpadAction(1, enemyPad.id, 'launch'), true);

  // Set enemy harvester unloading at enemyRef
  const enemyHarv = sim.units.find((u) => u.team === 1 && u.type === 'harvester');
  assert.ok(enemyHarv);
  enemyHarv.targetRefineryId = enemyRef.id;
  enemyHarv.state = HARV_STATE.UNLOADING;
  enemyHarv.cargo = 40;
  enemyHarv.cargoValue = 500;
  enemyHarv.unloadTimer = enemyHarv.unloadTime - SIM_DT * 0.5;

  // Capture depot, pad, and refinery via Sapper
  const captureWithSapper = (bld) => {
    const eng = sim.spawnUnit(0, 'engineer', bld.x, bld.z);
    sim.issueEngineerAction([eng.id], bld.id);
    for (let i = 0; i < 5 && bld.team !== 0; i++) sim.step(SIM_DT);
    assert.equal(bld.team, 0, `Sapper must capture ${bld.type}`);
  };
  const verBeforeCapture = sim._influenceVersion;
  captureWithSapper(enemyDepot);
  assert.ok(sim._influenceVersion > verBeforeCapture, 'Sapper capture must bump _influenceVersion');
  assert.equal(enemyDepot.allianceTeam, sim._getAlliance(0), 'Captured building must update allianceTeam');
  assert.ok(
    sim.repairDrones.every((d) => d.depotId !== enemyDepot.id || d.team === 0),
    'Active repairDrones from captured depot must belong to capturer team'
  );

  captureWithSapper(enemyRef);
  sim._updateHarvester(enemyHarv, SIM_DT);
  assert.notEqual(
    enemyHarv.state,
    HARV_STATE.UNLOADING,
    'Harvester must stop unloading at a Sapper-captured enemy refinery'
  );

  captureWithSapper(enemyPad);
  sim.step(SIM_DT);
  assert.notEqual(
    enemyPad.rocketStage,
    'launching',
    'Captured launchpad must not stay driven by previous owner mid-flight rocket'
  );

  // 6e. toggleBuildingPower bumps _influenceVersion
  const pwr = sim.placeBuilding(0, 'power', sw0.tx - 5, sw0.tz, { free: true, instant: true });
  const verBeforeToggle = sim._influenceVersion;
  sim.toggleBuildingPower(0, pwr.id);
  assert.ok(sim._influenceVersion > verBeforeToggle, 'toggleBuildingPower must bump _influenceVersion');

  // 6f. hive receives Ion-Storm 0.65x sortie range penalty and powered defenses reflect stratRateMult in charge
  const hive = sim.placeBuilding(0, 'hive', sw0.tx + 5, sw0.tz, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(hive && hive.weapon);
  const baseHiveRange = sim._getEffectiveRange(0, hive.weapon, hive);
  sim.disasters.ionStormActive = true;
  const stormHiveRange = sim._getEffectiveRange(0, hive.weapon, hive);
  assert.ok(
    Math.abs(stormHiveRange - baseHiveRange * 0.65) < 0.01,
    `Hive must get 0.65x Ion-Storm range (got ${stormHiveRange} vs ${baseHiveRange * 0.65})`
  );
  sim.disasters.ionStormActive = false;

  assert.ok(placeNearSpawn(sim, 0, 'power', { free: true, instant: true, ignoreInfluence: true }, -8, -4));
  assert.ok(placeNearSpawn(sim, 0, 'power', { free: true, instant: true, ignoreInfluence: true }, -8, 4));
  assert.ok(placeNearSpawn(sim, 0, 'power', { free: true, instant: true, ignoreInfluence: true }, -10, 0));
  assert.ok(placeNearSpawn(sim, 0, 'power', { free: true, instant: true, ignoreInfluence: true }, -10, 4));
  assert.ok(placeNearSpawn(sim, 0, 'tech', { free: true, instant: true, ignoreInfluence: true }, -4, 4));
  const obelisk = placeNearSpawn(sim, 0, 'obelisk', { free: true, instant: true, ignoreInfluence: true }, 6, -4);
  assert.ok(obelisk && obelisk.weapon && !sim.teams[0].lowPower);
  sim.teams[0].research.add('upg_edict_overdrive');
  sim.strategy.activateDirective(0, 'martial_overdrive');
  obelisk.cooldown = obelisk.weapon.cooldown / 1.15 / 2;
  sim._updateBuildings(SIM_DT);
  assert.ok(
    obelisk.charge > 0.45 && obelisk.charge < 0.56,
    `Powered defense charge must reflect stratRateMult (got ${obelisk.charge})`
  );
});

test('Issue #216 (7): Multi-instance determinism, zero Math.random(), symmetric CrystalSim & slot 1..5 parity', () => {
  // 7a. Interleaved Simulation runs stay bit-identical to isolated runs
  const isoA = new Simulation({ mapId: 'caldera', seed: 4242, enableAI: false });
  const isoB = new Simulation({ mapId: 'rustbasin', seed: 9876, enableAI: false });
  const intA = new Simulation({ mapId: 'caldera', seed: 4242, enableAI: false });
  const intB = new Simulation({ mapId: 'rustbasin', seed: 9876, enableAI: false });

  for (let i = 0; i < 40; i++) {
    isoA.step(SIM_DT);
    isoB.step(SIM_DT);
    intA.step(SIM_DT);
    intB.step(SIM_DT);
  }
  assert.deepEqual(intA._ambientUnitMask, isoA._ambientUnitMask, 'Interleaved sim A ambient mask matches isolated');
  assert.deepEqual(intB._ambientUnitMask, isoB._ambientUnitMask, 'Interleaved sim B ambient mask matches isolated');
  assert.equal(intA._ambientRng.state, isoA._ambientRng.state, 'Interleaved sim A _ambientRng matches isolated');
  assert.equal(intB._ambientRng.state, isoB._ambientRng.state, 'Interleaved sim B _ambientRng matches isolated');

  // 7b. CacheVaultSystem & DisasterSystem remain deterministic even without external sim.rng
  const origRandom = Math.random;
  Math.random = () => {
    throw new Error('Math.random() must not be called in simulation systems');
  };
  try {
    const cv1 = new CacheVaultSystem({
      seed: 777,
      units: [],
      map: { spawns: [], biomes: new Uint8Array(MAP_SIZE * MAP_SIZE) },
    });
    const cv2 = new CacheVaultSystem({
      seed: 777,
      units: [],
      map: { spawns: [], biomes: new Uint8Array(MAP_SIZE * MAP_SIZE) },
    });
    assert.deepEqual(
      cv1.caches.map((c) => [c.kind, c.x, c.z]),
      cv2.caches.map((c) => [c.kind, c.x, c.z]),
      'CacheVaultSystem without sim.rng is deterministic and never calls Math.random()'
    );
    const ds = new DisasterSystem({ seed: 777 });
    ds.rng = null;
    assert.ok(Number.isFinite(ds._rand()), 'DisasterSystem._rand() recovers deterministically without Math.random()');
  } finally {
    Math.random = origRandom;
  }

  // 7c. CrystalSim does not cascade newly sprouted tiles SE on the same tick
  const mapStub = {
    inBounds: (tx, tz) => tx >= 0 && tx < MAP_SIZE && tz >= 0 && tz < MAP_SIZE,
    walkGrid: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1),
    biomes: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(BIOME.DIRT),
    moisture: new Float32Array(MAP_SIZE * MAP_SIZE),
    initialCrystals: [{ tx: 40, tz: 40, amount: 80, variant: CRYSTAL_VIRIDIAN }],
    seepNodes: [],
    getHeightAtWorld: () => 0,
    tileToWorld: (tx, tz) => ({ x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE }),
    worldToTile: (wx, wz) => ({ tx: Math.floor(wx / TILE_SIZE), tz: Math.floor(wz / TILE_SIZE) }),
  };
  const cs = new CrystalSim(mapStub);
  cs.rebuildRenderData();
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      cs.roots[(40 + dz) * MAP_SIZE + (40 + dx)] = 0.44;
    }
  }
  updateCrystalSim({ crystalSim: cs, map: mapStub, pathfinder: { buildingGrid: null, propGrid: null } }, 0.5);
  assert.equal(
    cs.amount[42 * MAP_SIZE + 42],
    0,
    'Newly sprouted SE tile (41,41) must NOT cascade to (42,42) same tick'
  );

  // 7d. Slot 2 player (localTeam = 2) parity for corrosion, ready alert, relay capture & fog refresh
  const mpSim = new Simulation({ mapId: 'quadrant_megaplex', playerCount: 4, localTeam: 2, enableAI: false });
  mpSim.teams[2].isHuman = true;
  mpSim.teams[2].faction = 'ironbloom';
  mpSim.teams[2].credits = 5000;
  mpSim.teams[2].alloy = 1000;

  // Corrosion alert for localTeam = 2
  const corrTile = { tx: 45, tz: 45 };
  clearSyntheticTile(mpSim, corrTile.tx, corrTile.tz);
  const cIdx = corrTile.tz * MAP_SIZE + corrTile.tx;
  mpSim.crystalSim.amount[cIdx] = 80;
  mpSim.crystalSim.variant[cIdx] = CRYSTAL_VIRIDIAN;
  const cw = mpSim.map.tileToWorld(corrTile.tx, corrTile.tz);
  const corrDroid = mpSim.spawnUnit(2, 'droid', cw.x, cw.z);
  corrDroid.radResist = 0;
  applyEnvironmentalHazards(mpSim, SIM_DT);
  assert.ok(
    mpSim.alerts.some((a) => a.type === 'corrosion' && a.team === 2),
    'Slot 2 gets corrosion alert'
  );

  // Building ready alert for localTeam = 2
  assert.equal(mpSim.queueProduction(2, 'building', 'power'), true);
  mpSim.teams[2].queues.building[0].progress = mpSim.teams[2].queues.building[0].buildTime;
  mpSim._updateProduction(SIM_DT);
  assert.ok(
    mpSim.alerts.some((a) => a.type === 'ready' && a.team === 2),
    'Slot 2 gets building-ready alert'
  );

  // Salvage Relay capture alert for localTeam = 2
  const node = mpSim.salvageNodes[0];
  if (node) {
    mpSim.spawnUnit(2, 'scout', node.x, node.z);
    for (let i = 0; i < 80 && node.owner !== 2; i++) mpSim.step(SIM_DT);
    assert.equal(node.owner, 2);
    assert.ok(
      mpSim.alerts.some((a) => a.type === 'capture' && a.team === 2),
      'Slot 2 gets Salvage Relay capture alert'
    );
  }

  // Recon sweep refreshes fog immediately for localTeam = 2
  const sw2 = mpSim.map.spawns[2];
  const radar2 = mpSim.placeBuilding(2, 'radar', sw2.tx - 3, sw2.tz - 3, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(radar2);
  const fogVerBefore = mpSim.fog.version;
  assert.equal(mpSim.castPower(2, 'recon_sweep', 90, 90), true);
  assert.ok(mpSim.fog.version > fogVerBefore, 'Slot 2 recon_sweep must immediately refresh local fog');
});
