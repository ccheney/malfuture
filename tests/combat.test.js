import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT, BUILDINGS, FACTIONS } from '../src/game/config.js';
import { generateMap, BIOME } from '../src/game/mapGen.js';
import {
  detonateCrystal,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_VOLTAIC,
  CRYSTAL_STARFIRE,
  STARFIRE_VALUE,
} from '../src/game/crystalSim.js';
import { MUTATOR_DEFAULTS } from '../src/game/expansionConfig.js';
import { Simulation, HARV_STATE } from '../src/game/simulation.js';
import { clearSyntheticTile, placeNearSpawn } from './helpers.js';

// 4. Vitrix Corrosion Hazard
test('Vitrix corrosion damages unshielded Enforcer Droids while Purge Droids & Harvesters remain immune', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const tx = 35,
    tz = 45;
  clearSyntheticTile(sim, tx, tz);
  const idx = tz * MAP_SIZE + tx;
  sim.crystalSim.amount[idx] = 80;
  sim.crystalSim.variant[idx] = CRYSTAL_VIRIDIAN;

  const w = sim.map.tileToWorld(tx, tz);
  const enforcer = sim.spawnUnit(0, 'droid', w.x, w.z);
  const purge = sim.spawnUnit(0, 'purge', w.x + 0.2, w.z);
  const startEnforcerHp = enforcer.hp;
  const startPurgeHp = purge.hp;

  let sawCorrosionPopup = false;
  for (let i = 0; i < 40; i++) {
    sim.step(SIM_DT);
    if (sim.popups.some((p) => p.text === 'CORROSION!')) sawCorrosionPopup = true;
  }

  assert.ok(
    enforcer.hp < startEnforcerHp,
    'Unshielded Enforcer Droid must take Vitrix corrosion DPS on dense crystals'
  );
  assert.equal(enforcer.takingRad, true);
  assert.equal(purge.hp, startPurgeHp, 'Purge Droid must be 100% immune to Vitrix corrosion');
  assert.equal(purge.takingRad, false);
  assert.ok(sawCorrosionPopup, 'Friendly unit corrosion must emit CORROSION! popup');
  assert.equal(sim.alerts.filter((a) => a.type === 'corrosion').length, 1, 'Corrosion alert must be throttled per 4s');
});

// 5. Voltaic Chain Detonation
test('Voltaic chain-reaction detonation damages units, chains neighbors, and spawns FX', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const coords = [
    [30, 30],
    [31, 30],
    [32, 30],
    [32, 31],
  ];
  for (const [tx, tz] of coords) {
    const idx = tz * MAP_SIZE + tx;
    sim.map.walkGrid[idx] = 1;
    sim.map.biomes[idx] = BIOME.DIRT;
    sim.crystalSim.amount[idx] = 75;
    sim.crystalSim.variant[idx] = CRYSTAL_VOLTAIC;
  }

  const targetPos = sim.map.tileToWorld(32, 31);
  const tank = sim.spawnUnit(1, 'tank', targetPos.x, targetPos.z);
  const startHp = tank.hp;
  const prevFxCount = sim.effects.length;

  const detonated = detonateCrystal(30, 30, 1.0, sim);
  assert.equal(detonated, 4, 'All 4 linked Voltaic crystals must chain-detonate');
  assert.ok(tank.hp < startHp, 'Nearby unit must suffer Voltaic blast damage');
  assert.ok(sim.effects.length > prevFxCount, 'Detonation must emit burst/spore FX');
  assert.ok(sim.lights.length > 0, 'Detonation must emit point-light flash');
});

// 10. Combat, Prism Beams, Kills & Victory
test('Combat targeting, projectiles, Prism Obelisk beams, and victory detection', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.placeBuilding(0, 'power', sw.tx - 6, sw.tz - 5, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', sw.tx - 4, sw.tz + 2, { free: true, instant: true });
  const obelisk = sim.placeBuilding(0, 'obelisk', sw.tx - 1, sw.tz - 5, { free: true, instant: true });
  assert.ok(obelisk);
  assert.equal(sim.teams[0].lowPower, true, '1 power plant is insufficient for refinery+tech+obelisk');

  const enemyTank = sim.spawnUnit(1, 'tank', obelisk.x + 6, obelisk.z - 6);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(sim.beams.length, 0, 'Obelisk must stay offline during low power');

  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
  assert.equal(sim.teams[0].lowPower, false, '2 power plants bring grid online');

  const friendlyTank = sim.spawnUnit(0, 'tank', obelisk.x + 2, obelisk.z - 2);
  sim.issueAttack([friendlyTank.id], enemyTank.id);

  let sawBeam = false;
  let sawProj = false;
  let sawHitFlash = false;
  for (let i = 0; i < 120; i++) {
    sim.step(SIM_DT);
    if (sim.beams.length > 0) sawBeam = true;
    if (sim.projectiles.length > 0) {
      sawProj = true;
      assert.ok(Number.isFinite(sim.projectiles[0].prevX), 'Projectile prevX must be snapshotted');
    }
    if (enemyTank.hitFlash > 0) sawHitFlash = true;
    if (enemyTank.hp <= 0) break;
  }
  assert.ok(sawBeam, 'Prism Obelisk must fire instant beam');
  assert.ok(sawProj, 'Tank must fire shell projectile');
  assert.ok(sawHitFlash, 'Damaged unit must trigger hitFlash');
  assert.ok(enemyTank.hp <= 0, 'Enemy tank must be destroyed by combined fire');
  const team0Kills = [...sim.units, ...sim.buildings]
    .filter((e) => e.team === 0)
    .reduce((sum, e) => sum + (e.kills || 0), 0);
  assert.ok(team0Kills >= 1, 'Killer entity must increment .kills');
  assert.ok(
    Number.isFinite(friendlyTank.prevX) && Number.isFinite(obelisk.buildProgress),
    'prevX & buildProgress populated'
  );

  sim.damageUnit(friendlyTank, 10);
  assert.equal(friendlyTank.hitFlash, 1.0);
  assert.ok(sim.alerts.some((a) => a.type === 'attack' && a.message === 'UNDER ATTACK!'));
  assert.ok(sim.audioEvents.length <= 64 && sim.audioEvents.some((e) => e.type === 'prism'));
  for (let i = 1; i < sim.audioEvents.length; i++) {
    assert.ok(sim.audioEvents[i].seq > sim.audioEvents[i - 1].seq, 'audioEvents seq must be strictly monotonic');
  }

  const vTile = { tx: 36, tz: 36 };
  const vIdx = vTile.tz * MAP_SIZE + vTile.tx;
  sim.map.walkGrid[vIdx] = 1;
  sim.map.biomes[vIdx] = BIOME.DIRT;
  sim.crystalSim.amount[vIdx] = 60;
  sim.crystalSim.variant[vIdx] = CRYSTAL_VOLTAIC;
  const vWorld = sim.map.tileToWorld(vTile.tx, vTile.tz);
  sim._detonateProjectile({
    type: 'chem',
    team: 0,
    attackerId: friendlyTank.id,
    targetId: null,
    tx: vWorld.x,
    ty: 0,
    tz: vWorld.z,
    damage: 24,
    splash: 1.6,
  });
  assert.equal(sim.crystalSim.amount[vIdx], 60, 'Purge chem splash must NOT detonate Voltaic crystal');
  sim._detonateProjectile({
    type: 'shell',
    team: 0,
    attackerId: friendlyTank.id,
    targetId: null,
    tx: vWorld.x,
    ty: 0,
    tz: vWorld.z,
    damage: 90,
    splash: 1.6,
  });
  assert.equal(sim.crystalSim.amount[vIdx], 0, 'Tank shell splash MUST detonate Voltaic crystal');

  for (const b of sim.buildings) {
    if (b.team === 1) b.hp = 0;
  }
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.winner, 0);
});

// 15. Veterancy Promotion (2 kills -> Rank 1, 5 kills -> Rank 2 + 3 HP/s regen)
test('Veterancy promotion at 2 and 5 kills, PROMOTED ★! popup, promote audioEvent, and Elite regen', () => {
  const sim = new Simulation({ mapId: 'caldera', playerFaction: 'glassbone', enableAI: false });
  const tank = sim.spawnUnit(0, 'tank', 20, 140);
  const baseMaxHp = tank.maxHp;

  for (let k = 1; k <= 5; k++) {
    const victim = sim.spawnUnit(1, 'droid', 22 + k, 140);
    sim.damageUnit(victim, 9999, tank);
    if (k === 2) {
      assert.equal(tank.vetRank, 1, 'Rank 1 at 2 kills');
      assert.equal(tank.maxHp, Math.round(baseMaxHp * 1.15), '+15% HP at Rank 1');
    }
  }

  assert.equal(tank.kills, 5);
  assert.equal(tank.vetRank, 2, 'Rank 2 at 5 kills');
  assert.equal(tank.maxHp, Math.round(baseMaxHp * 1.3), '+30% HP at Rank 2');
  assert.ok(
    sim.popups.some((p) => p.text === 'PROMOTED ★!' && p.color === '#f5c438'),
    'Gold PROMOTED ★! popup emitted'
  );
  assert.ok(
    sim.audioEvents.some((e) => e.type === 'promote'),
    'promote audioEvent emitted'
  );

  // Verify Elite 3 HP/s regen
  tank.hp -= 30;
  const damagedHp = tank.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT); // 2 seconds -> +6 HP
  assert.ok(tank.hp >= damagedHp + 5.8, `Elite must regen at 3 HP/s (went from ${damagedHp} to ${tank.hp})`);
});

// 16. Combat Stances (hold/guard/aggressive), Queued Waypoints & Patrol
test('Combat stances (hold, guard, aggressive), queued waypoints, and patrol loop', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  // Hold stance: never chases out of weapon range
  const holdTank = sim.spawnUnit(0, 'tank', 40, 40);
  const holdStartX = holdTank.x;
  const holdStartZ = holdTank.z;
  sim.setUnitStance([holdTank.id], 'hold');
  const farEnemy = sim.spawnUnit(1, 'droid', holdStartX + 22, holdStartZ); // dist 22 > tank range 11
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.equal(
    Math.hypot(holdTank.x - holdStartX, holdTank.z - holdStartZ) < 0.5,
    true,
    'Hold unit must not chase out of weapon range'
  );
  farEnemy.hp = 0;

  // Guard stance: chases within 1.4x range then returns
  const guardTank = sim.spawnUnit(0, 'tank', 40, 60);
  const guardStartX = guardTank.x;
  const guardStartZ = guardTank.z;
  sim.setUnitStance([guardTank.id], 'guard');
  const midEnemy = sim.spawnUnit(1, 'droid', guardStartX + 14, guardStartZ); // dist 14 <= 11 * 1.4 = 15.4
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(guardTank.x > guardStartX + 0.5, 'Guard unit should step out to engage threat within 1.4x range');
  midEnemy.hp = 0;
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.ok(
    Math.hypot(guardTank.x - guardStartX, guardTank.z - guardStartZ) < 2.0,
    'Guard unit must return to guard anchor'
  );

  // Queued waypoints (clear corridor around 30..35, 30..35 so no random district prop blocks synthetic test)
  for (let tz = 28; tz <= 36; tz++) {
    for (let tx = 28; tx <= 36; tx++) clearSyntheticTile(sim, tx, tz);
  }
  const scout = sim.spawnUnit(0, 'scout', 60, 60);
  sim.issueMove([scout.id], 68, 60);
  sim.issueMove([scout.id], 68, 68, { queue: true });
  assert.equal(scout.waypoints.length, 1);
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(scout.x - 68, scout.z - 68) < 2.5, 'Unit must traverse queued waypoints sequentially');

  // Patrol loop
  for (let tz = 28; tz <= 32; tz++) {
    for (let tx = 38; tx <= 48; tx++) clearSyntheticTile(sim, tx, tz);
  }
  const patrolDroid = sim.spawnUnit(0, 'droid', 80, 60);
  sim.issuePatrol([patrolDroid.id], 80, 60, 92, 60);
  assert.equal(patrolDroid.patrolPoints.length, 2);
  let reachedB = false;
  let returnedA = false;
  for (let i = 0; i < 200; i++) {
    sim.step(SIM_DT);
    if (patrolDroid.x > 90) reachedB = true;
    if (reachedB && patrolDroid.x < 82) {
      returnedA = true;
      break;
    }
  }
  assert.ok(reachedB && returnedA, 'Patrol unit must shuttle between A and B');
});

// 17. Sapper Engineer Capture/Repair & Repair Depot Auto-Heal
test('Repair Depot heals nearby units (repair_spark) & Sapper Droid repairs and captures enemy buildings', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
  const depot = sim.placeBuilding(0, 'repairbay', sw.tx - 4, sw.tz + 2, { free: true, instant: true });
  assert.ok(depot);

  const hurtTank = sim.spawnUnit(0, 'tank', depot.x + 2.5, depot.z);
  hurtTank.hp = 200;
  for (let i = 0; i < 25; i++) sim.step(SIM_DT);
  assert.ok(hurtTank.hp >= 228, `Repair Depot should heal at 24 HP/s (got ${hurtTank.hp})`);
  assert.ok(
    sim.effects.some((e) => e.type === 'repair_spark'),
    'Repair Depot must emit repair_spark FX'
  );

  // Engineer repairs friendly building
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  yard.hp = yard.maxHp - 100;
  const engRepair = sim.spawnUnit(0, 'engineer', yard.x - 4, yard.z);
  sim.issueEngineerAction([engRepair.id], yard.id);
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  assert.ok(yard.hp > yard.maxHp - 100, 'Sapper Droid must repair friendly building');

  // Engineer captures enemy building
  const enemyRef = sim.buildings.find((b) => b.team === 1 && b.type === 'refinery');
  const engCapture = sim.spawnUnit(0, 'engineer', enemyRef.x - 5, enemyRef.z);
  sim.issueEngineerAction([engCapture.id], enemyRef.id);
  for (let i = 0; i < 80; i++) {
    sim.step(SIM_DT);
    if (enemyRef.team === 0) break;
  }
  assert.equal(enemyRef.team, 0, 'Sapper Droid must capture enemy building on contact (range 2.4)');
  assert.ok(engCapture.hp <= 0, 'Sapper Droid is consumed on capture');
  assert.ok(sim.alerts.some((a) => a.type === 'capture' && a.message === 'STRUCTURE CAPTURED!'));
});

// 18. Flying Gunship over River/Cliff, SAM Anti-Air, Flamer & Purge Crystal Suppression
test('Flying Gunship traverses rivers/cliffs, SAM/Rocket anti-air vs Tank ground-only, and Purge chem reduction', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  sim.teams[0].credits = 6000;
  sim.teams[0].alloy = 2000;
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, 2);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 2, 4);
  const helipad = placeNearSpawn(sim, 0, 'helipad', { free: true, instant: true }, -6, 5);
  assert.ok(helipad);

  // Train gunship from helipad
  assert.equal(sim.queueProduction(0, 'vehicle', 'gunship'), true);
  for (let i = 0; i < 320; i++) sim.step(SIM_DT);
  const gunship = sim.units.find((u) => u.team === 0 && u.type === 'gunship');
  assert.ok(gunship, 'Helipad must train Wasp Gunship');
  assert.equal(gunship.flying, true);

  // Find a genuine impassable BIOME.SEEP river tile
  let seepTile = null;
  for (let tz = 30; tz < MAP_SIZE - 30 && !seepTile; tz++) {
    for (let tx = 30; tx < MAP_SIZE - 30; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (sim.map.biomes[idx] === BIOME.SEEP && sim.map.walkGrid[idx] === 0) {
        seepTile = { tx, tz };
        break;
      }
    }
  }
  assert.ok(seepTile, 'Map must contain impassable SEEP river tile');
  const seepWorld = sim.map.tileToWorld(seepTile.tx, seepTile.tz);
  gunship.x = seepWorld.x - 8;
  gunship.z = seepWorld.z;
  sim.issueMove([gunship.id], seepWorld.x, seepWorld.z);
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.ok(
    Math.hypot(gunship.x - seepWorld.x, gunship.z - seepWorld.z) < 2.0,
    'Gunship must fly directly over walkGrid===0 river'
  );
  assert.ok(gunship.y >= sim.map.getHeightAtWorld(gunship.x, gunship.z) + 3.5, 'Gunship hovers at hoverHeight 3.8');

  // Ground-only enemy Tank cannot target Gunship; enemy SAM Site CAN target Gunship
  const enemyTank = sim.spawnUnit(1, 'tank', gunship.x + 4, gunship.z);
  const hpBeforeTank = gunship.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.equal(gunship.hp, hpBeforeTank, 'Ground-only Tank (canHitAir: false) must NOT hit flying Gunship');
  enemyTank.hp = 0;

  placeNearSpawn(sim, 1, 'power', { free: true, instant: true }, 3, 2);
  const enemySam = placeNearSpawn(sim, 1, 'sam', { free: true, instant: true }, 6, 2);
  assert.ok(enemySam, 'Enemy SAM Site must place');
  assert.equal(sim.teams[1].lowPower, false, 'Team 1 power must be online for SAM Site');
  const gunshipNearSam = sim.spawnUnit(0, 'gunship', enemySam.x + 5, enemySam.z);
  const hpBeforeSam = gunshipNearSam.hp;
  let sawMissile = false;
  for (let i = 0; i < 50; i++) {
    sim.step(SIM_DT);
    if (sim.projectiles.some((p) => p.type === 'missile')) sawMissile = true;
  }
  assert.ok(sawMissile, 'SAM Site must fire missile projectiles');
  assert.ok(gunshipNearSam.hp < hpBeforeSam, 'SAM Site (canHitAir: true) must hit flying Gunship with missiles');

  // Arc-Rocket Droid fires missiles with bonusVsAir & Flamer fires flame with bonusVsDroid
  const rocketDroid = sim.spawnUnit(0, 'rocket', 40, 120);
  const enemyGunship = sim.spawnUnit(1, 'gunship', 45, 120);
  const gunHpBefore = enemyGunship.hp;
  sim.issueAttack([rocketDroid.id], enemyGunship.id);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(enemyGunship.hp < gunHpBefore, 'Arc-Rocket Droid must hit flying Gunship');

  const flamer = sim.spawnUnit(0, 'flamer', 40, 100);
  const enemyInf = sim.spawnUnit(1, 'droid', 44, 100);
  sim.issueAttack([flamer.id], enemyInf.id);
  let sawFlame = false;
  for (let i = 0; i < 20; i++) {
    sim.step(SIM_DT);
    if (sim.projectiles.some((p) => p.type === 'flame')) sawFlame = true;
  }
  assert.ok(sawFlame, 'Thermite Crawler must fire flame projectiles');

  // Purge Droid chem splash reduces crystal density by 4
  const cTile = { tx: 36, tz: 36 };
  const cIdx = cTile.tz * MAP_SIZE + cTile.tx;
  sim.map.walkGrid[cIdx] = 1;
  sim.map.biomes[cIdx] = BIOME.DIRT;
  sim.crystalSim.amount[cIdx] = 50;
  sim.crystalSim.variant[cIdx] = CRYSTAL_VIRIDIAN;
  const cWorld = sim.map.tileToWorld(cTile.tx, cTile.tz);
  const purge = sim.spawnUnit(0, 'purge', cWorld.x - 3, cWorld.z);
  const targetEnemy = sim.spawnUnit(1, 'droid', cWorld.x, cWorld.z);
  sim.issueAttack([purge.id], targetEnemy.id);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(
    sim.crystalSim.amount[cIdx] <= 46,
    `Purge chem splash should reduce crystal density (got ${sim.crystalSim.amount[cIdx]})`
  );
});

// 20. Commander Powers: Recon Sweep & Catalyst Strike
test('Commander Powers: Recon Sweep fog reveal/cooldown & Catalyst Strike beam/damage/Voltaic seeding', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -9, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -9, 2);
  const radar = placeNearSpawn(sim, 0, 'radar', { free: true, instant: true }, 2, -5);
  const tech = placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 2, 3);
  const superw = placeNearSpawn(sim, 0, 'superweapon', { free: true, instant: true }, -6, 3);
  assert.ok(radar && tech && superw);
  assert.equal(sim.teams[0].lowPower, false);

  // Recon Sweep on deep unexplored tile (45, 45) -> world (91, 91). Master used tile (100, 100): the
  // start-of-match reveal of the nearest relay now covers it, because #64 moves the relays onto
  // contested ground, which on caldera includes the map centre. Pick another unexplored tile if the
  // relays move again; it is not a fog bug.
  assert.equal(sim.fog.isWorldVisible(91, 91), false);
  assert.equal(sim.castPower(0, 'recon_sweep', 91, 91), true);
  assert.equal(sim.teams[0].powerCooldowns.recon_sweep, 35);
  assert.equal(sim.reconZones.length, 1);
  assert.equal(sim.fog.isWorldVisible(91, 91), true, 'Recon Sweep must reveal Fog of War');
  assert.ok(
    sim.effects.some((e) => e.type === 'recon_ring'),
    'Recon Sweep must emit recon_ring FX'
  );
  assert.equal(sim.castPower(0, 'recon_sweep', 121, 121), false, 'Cannot cast while on cooldown');

  // Verify upg_sensors reduces Recon Sweep cooldown to 22s
  sim.teams[0].powerCooldowns.recon_sweep = 0;
  sim.teams[0].research.add('upg_sensors');
  assert.equal(sim.castPower(0, 'recon_sweep', 100, 100), true);
  assert.equal(sim.teams[0].powerCooldowns.recon_sweep, 22, 'upg_sensors reduces Recon cooldown to 22s');

  // Catalyst Strike on cluster of enemies & Voltaic crystals
  const strikeX = 80,
    strikeZ = 120;
  const vTile = sim.map.worldToTile(strikeX, strikeZ);
  clearSyntheticTile(sim, vTile.tx, vTile.tz);
  const vIdx = vTile.tz * MAP_SIZE + vTile.tx;
  sim.crystalSim.amount[vIdx] = 70;
  sim.crystalSim.variant[vIdx] = CRYSTAL_VOLTAIC;

  const targetTank = sim.spawnUnit(1, 'tank', strikeX, strikeZ);
  const startTankHp = targetTank.hp;
  assert.equal(sim.castPower(0, 'catalyst_strike', strikeX, strikeZ), true);
  assert.equal(sim.teams[0].powerCooldowns.catalyst_strike, 90);
  assert.ok(
    sim.effects.some((e) => e.type === 'catalyst_beam'),
    'Catalyst Strike must emit catalyst_beam FX'
  );
  assert.ok(
    targetTank.hp <= startTankHp - 420,
    `Catalyst Strike must deal 420 AoE damage (remaining ${targetTank.hp})`
  );
  assert.notEqual(
    sim.crystalSim.amount[vIdx],
    70,
    'Existing Voltaic crystal must detonate on Catalyst Strike (and may re-seed fresh crystal)'
  );

  // Verify fresh volatile Voltaic crystals were seeded nearby
  let seededVoltaic = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const idx = (vTile.tz + dz) * MAP_SIZE + (vTile.tx + dx);
      if (sim.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && sim.crystalSim.amount[idx] > 0) {
        seededVoltaic++;
      }
    }
  }
  assert.ok(seededVoltaic >= 1, 'Catalyst Strike must seed volatile Voltaic crystals');
});

// 21 (Test #23). Futuristic Arsenal: Drone Swarms, EMP Counters, Maglev Rail-Tank & New Tech
test('Futuristic Arsenal: Swarm Hive/Carrier, EMP Pylon/Disruptor/Shockwave interception & stun, Rail-Tank & Sat/AI/Swarm research', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 9000;
  sim.teams[0].alloy = 4000;
  sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz + 2, { free: true, instant: true });
  sim.placeBuilding(0, 'radar', sw.tx - 1, sw.tz + 3, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', sw.tx + 2, sw.tz + 3, { free: true, instant: true });
  const empTower = sim.placeBuilding(0, 'emptower', sw.tx - 1, sw.tz - 5, { free: true, instant: true });
  const hive = sim.placeBuilding(0, 'hive', sw.tx - 4, sw.tz + 2, { free: true, instant: true });
  assert.ok(empTower && hive);

  // Queue upg_sat_optics, upg_ai_telemetry, upg_swarm_ai and step to complete
  for (const id of ['upg_sat_optics', 'upg_ai_telemetry', 'upg_swarm_ai']) {
    assert.equal(sim.queueResearch(0, id), true, `Queue ${id}`);
  }
  for (let i = 0; i < 1200; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].research.has('upg_sat_optics'), true);
  assert.equal(sim.teams[0].research.has('upg_ai_telemetry'), true);
  assert.equal(sim.teams[0].research.has('upg_swarm_ai'), true);

  // Swarm Carrier & Swarm Hive launch returning swarm sorties into sim.activeSwarms (24 base + 6 from upg_swarm_ai)
  const swarmer = sim.spawnUnit(0, 'swarmer', hive.x + 2, hive.z);
  const railgun = sim.spawnUnit(0, 'railgun', hive.x + 5, hive.z);
  const enemyTarget = sim.spawnUnit(1, 'tank', hive.x + 12, hive.z);
  sim._fireWeapon(swarmer, swarmer.weapon, enemyTarget);
  const friendlySorties = sim.activeSwarms.filter((s) => s.team === 0);
  assert.ok(friendlySorties.length >= 1, 'Swarm Carrier must launch a live returning swarm sortie');
  assert.ok(
    friendlySorties[0].count >= 30,
    `upg_swarm_ai should boost sortie count to 30 drones (got ${friendlySorties[0].count})`
  );

  // EMP Shockwave commander power vaporizes enemy activeSwarms and stuns enemy mech (empTimer > 0)
  const enemySwarmer = sim.spawnUnit(1, 'swarmer', 150, 150);
  const enemyBot = sim.spawnUnit(1, 'tank', 152, 150);
  sim._fireWeapon(enemySwarmer, enemySwarmer.weapon, swarmer);
  const enemySwarmsBefore = sim.activeSwarms.filter((s) => s.team === 1).length;
  assert.ok(enemySwarmsBefore >= 1);
  assert.equal(
    sim.castPower(0, 'emp_shockwave', 151, 150),
    true,
    'castPower emp_shockwave succeeds with emptower online'
  );
  const enemySwarmsAfter = sim.activeSwarms.filter((s) => s.team === 1).length;
  assert.equal(enemySwarmsAfter, 0, 'EMP Shockwave must intercept enemy swarm sorties in flight');
  assert.ok((enemyBot.empTimer || 0) >= 4.5, `EMP Shockwave must apply 5s stun (got ${enemyBot.empTimer})`);
  assert.ok(
    sim.effects.some((e) => e.type === 'emp_dome'),
    'EMP Shockwave emits emp_dome effect'
  );

  // Aegis Disruptor (empwalker) + Maglev Rail-Tank
  const empWalker = sim.spawnUnit(0, 'empwalker', 145, 160);
  const railTarget = sim.spawnUnit(1, 'tank', 155, 160);
  const railHp0 = railTarget.hp;
  sim._fireWeapon(railgun, railgun.weapon, railTarget);
  assert.ok(railTarget.hp < railHp0 - 90, 'Maglev Rail-Tank deals heavy hypersonic rail damage');
  const empTarget = sim.spawnUnit(1, 'tank', 152, 160);
  sim._fireWeapon(empWalker, empWalker.weapon, empTarget);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.ok((empTarget.empTimer || 0) > 0, 'EMP Disruptor projectile stuns enemy target');
});

// 28 (Test #30). Chitin Covenant 3rd Faction Mechanics (Vitrix Immunity, +6 HP/s Regen, Multipliers)
test('Chitin Covenant faction: Vitrix immunity, +6 HP/s crystal regen with bio_spark, and cost/build/harvest multipliers', () => {
  assert.ok(FACTIONS.chitin, 'FACTIONS.chitin must exist');
  assert.equal(FACTIONS.chitin.vitrixImmune, true);
  assert.equal(FACTIONS.chitin.vitrixRegen, 6.0);

  const sim = new Simulation({ mapId: 'caldera', playerFaction: 'chitin', aiFaction: 'ironbloom', enableAI: false });
  assert.equal(sim.teams[0].faction, 'chitin');

  // Cost multiplier (0.85x) & buildSpeedMult (1.28x)
  const expectedPowerCost = Math.round(BUILDINGS.power.cost * FACTIONS.chitin.costMult);
  assert.equal(
    sim.getEffectiveCost(0, BUILDINGS.power.cost),
    expectedPowerCost,
    'Chitin building cost uses 0.85x costMult'
  );

  sim.teams[0].credits = 5000;
  assert.equal(sim.queueProduction(0, 'building', 'power'), true);
  assert.equal(sim.teams[0].credits, 5000 - expectedPowerCost, 'Queueing Chitin power deducts discounted cost');
  // At 1.28x build speed, 7.0s power plant finishes in <= 5.6s (~112 ticks) vs 140 ticks base
  for (let i = 0; i < 116; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, 'power', 'Chitin 1.28x buildSpeedMult completes buildings faster');

  // Vitrix immunity + +6 HP/s crystal regeneration + bio_spark FX
  const tx = 40;
  const tz = 48;
  clearSyntheticTile(sim, tx, tz);
  const idx = tz * MAP_SIZE + tx;
  sim.crystalSim.amount[idx] = 85;
  sim.crystalSim.variant[idx] = CRYSTAL_VIRIDIAN;

  const w = sim.map.tileToWorld(tx, tz);
  const chitinDroid = sim.spawnUnit(0, 'droid', w.x, w.z);
  chitinDroid.hp = Math.floor(chitinDroid.maxHp * 0.5);
  const startHp = chitinDroid.hp;

  let sawBioSpark = false;
  for (let i = 0; i < 40; i++) {
    // 2.0s -> ~+12 HP
    sim.step(SIM_DT);
    if (sim.effects.some((e) => e.type === 'bio_spark')) sawBioSpark = true;
  }
  assert.equal(chitinDroid.takingRad, false, 'Chitin units must be 100% immune to Vitrix corrosion');
  assert.ok(
    chitinDroid.hp >= startHp + 10.5,
    `Chitin unit must regenerate +6 HP/s on Vitrix crystals (start=${startHp}, now=${chitinDroid.hp})`
  );
  assert.ok(sawBioSpark, 'Chitin Vitrix regeneration must emit bio_spark FX');

  // Harvest multiplier (1.25x live harvestAccum rate on identical crystal tiles)
  const simHarv = new Simulation({
    mapId: 'caldera',
    playerFaction: 'chitin',
    aiFaction: 'ironbloom',
    enableAI: false,
    mutators: { relics: false, caches: false, disasters: false },
  });
  const cT0 = { tx: 42, tz: 52 };
  const cT1 = { tx: 52, tz: 52 };
  for (const t of [cT0, cT1]) {
    clearSyntheticTile(simHarv, t.tx, t.tz);
    const cIdx = t.tz * MAP_SIZE + t.tx;
    simHarv.map.walkGrid[cIdx] = 1;
    simHarv.pathfinder.propGrid[cIdx] = 0;
    simHarv.map.biomes[cIdx] = BIOME.DIRT;
    simHarv.crystalSim.amount[cIdx] = 95;
    simHarv.crystalSim.variant[cIdx] = CRYSTAL_VIRIDIAN;
  }
  const w0 = simHarv.map.tileToWorld(cT0.tx, cT0.tz);
  const w1 = simHarv.map.tileToWorld(cT1.tx, cT1.tz);
  const chitinHarv = simHarv.spawnUnit(0, 'harvester', w0.x, w0.z);
  const ironHarv = simHarv.spawnUnit(1, 'harvester', w1.x, w1.z);
  chitinHarv.state = HARV_STATE.HARVESTING;
  chitinHarv.targetCrystal = { tx: cT0.tx, tz: cT0.tz };
  ironHarv.state = HARV_STATE.HARVESTING;
  ironHarv.targetCrystal = { tx: cT1.tx, tz: cT1.tz };
  for (let i = 0; i < 40; i++) simHarv.step(SIM_DT);
  assert.ok(
    chitinHarv.cargo > ironHarv.cargo,
    `Chitin Harvester must harvest faster via 1.25x harvestMult (chitin=${chitinHarv.cargo}, ironbloom=${ironHarv.cargo})`
  );
});

// 42 (Test #44). Dynamic Weather, Day/Night Toggles, Snow Tracks & Windstorm Airborne Crashes
test('Dynamic Weather & Day/Night toggles, snow accumulation + snowTrackGrid carving, and windstorm airborne deflection & crashes', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];

  // Toggle Day/Night & Weather off -> locks cleanly to clear daytime
  sim.setTimeOfDay(0.04);
  sim.setDayNightEnabled(false);
  assert.equal(sim.dayNight.enabled, false);
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  assert.ok(Math.abs(sim.dayNight.timeOfDay - 0.28) < 0.08, 'Disabling Day/Night settles cleanly toward daytime');

  sim.setWeather('blizzard', { instant: true });
  assert.equal(sim.weather.type, 'blizzard');
  assert.ok(sim.weather.snowDepth > 0.9, 'Instant blizzard builds full snow depth');

  // Drive a tank across snow -> stamps snowTrackGrid & increments snowTrackVersion
  const tank = sim.spawnUnit(0, 'tank', (sw.tx + 2) * TILE_SIZE, sw.tz * TILE_SIZE);
  const startVer = sim.snowTrackVersion;
  sim.issueMove([tank.id], (sw.tx + 8) * TILE_SIZE, sw.tz * TILE_SIZE);
  for (let i = 0; i < 50; i++) sim.step(SIM_DT);
  let stampedCells = 0;
  for (let i = 0; i < sim.snowTrackGrid.length; i++) {
    if (sim.snowTrackGrid[i] > 0) stampedCells++;
  }
  assert.ok(stampedCells > 0, 'Ground vehicles moving across snow must carve tracks into snowTrackGrid');
  assert.ok(sim.snowTrackVersion > startVer, 'Carving snow tracks increments snowTrackVersion for GPU upload');

  // Turn weather off -> reverts smoothly to clear
  sim.setWeatherEnabled(false);
  assert.equal(sim.weather.enabled, false);
  assert.equal(sim.weather.type, 'clear', 'Disabling weather forces clear conditions');

  // Enable windstorm & force gunship drift directly into a tall obstacle building -> crashes!
  sim.setWeatherEnabled(true);
  sim.setWeather('windstorm', { instant: true });
  sim.weather.windAngle = 0; // Blow strictly +X
  sim.weather.windSpeed = 16;
  sim.weather.windX = 16;
  sim.weather.windZ = 0;

  const tech = placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, -6, -3);
  assert.ok(tech);
  const gunship = sim.spawnUnit(0, 'gunship', tech.x - 1.6, tech.z);
  const gStartX = gunship.x;
  let sawWindRoll = false;
  for (let i = 0; i < 100 && gunship.hp > 0; i++) {
    sim.step(SIM_DT);
    if (Math.abs(gunship.windRoll || 0) > 0.001) sawWindRoll = true;
  }
  assert.ok(sawWindRoll || gunship.hp <= 0, 'Windstorm must buffet airborne Gunship with visible windRoll');
  assert.ok(
    gunship.hp <= 0 && (sim.popups.some((p) => p.text === 'WIND CRASH!') || gunship.x > gStartX),
    'Severe wind pushing Gunship into a tall building destroys it with WIND CRASH!'
  );
});

// 59. Smarter Elimination (Walls/Turrets/Silos Don't Stall Victory) & Surrender
test('Destroying all non-essential/core buildings defeats team despite leftover walls/turrets/silos, and surrenderTeam ends match', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[1].credits = 20000;
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  // Give Team 1 a leftover turret, wall, and silo (all nonEssentialForVictory)
  for (let dz = -5; dz <= 5; dz++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (sim.canPlaceBuilding(1, 'turret', enemyYard.tx + dx, enemyYard.tz + dz)) {
        sim.placeBuilding(1, 'turret', enemyYard.tx + dx, enemyYard.tz + dz, { instant: true, free: true });
        dx = 99;
        dz = 99;
      }
    }
  }
  for (let dz = -5; dz <= 5; dz++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (sim.canPlaceBuilding(1, 'wall', enemyYard.tx + dx, enemyYard.tz + dz)) {
        sim.placeBuilding(1, 'wall', enemyYard.tx + dx, enemyYard.tz + dz, { instant: true, free: true });
        dx = 99;
        dz = 99;
      }
    }
  }
  // Destroy Team 1's essential buildings & any combat units, leaving turret + wall + harvester
  for (const b of sim.buildings) {
    if (b.team === 1 && !BUILDINGS[b.type]?.nonEssentialForVictory) b.hp = 0;
  }
  for (const u of sim.units) {
    if (u.team === 1 && u.type !== 'harvester') u.hp = 0;
  }
  sim.step(SIM_DT);
  assert.equal(sim.teams[1].defeated, true, 'Team 1 with only walls/turrets/harvester must be eliminated');
  assert.equal(sim.gameOver, true, 'Match must end when opponent only has walls/turrets left');
  assert.equal(sim.winner, 0, 'Team 0 must win');

  // Test explicit surrender command on a fresh match
  const sim2 = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(sim2.executeNetCommand(0, 'surrender', {}), true, 'surrender net command must succeed');
  assert.equal(sim2.teams[0].surrendered, true);
  assert.equal(sim2.teams[0].defeated, true);
  assert.equal(sim2.gameOver, true);
  assert.equal(sim2.winner, 1, 'Enemy team must win when Team 0 surrenders');
});

// ============================================================================
// WAVE 1 FLAGSHIP EXPANSION TESTS (#60–#68)
// ============================================================================

// 60. Singularity Relics: Pickup, Carrier Penalties, Tier 1/2/3 Bonuses, Base Heist & Ascendance
test('Singularity Relics: carrier penalties, global exposure, tier bonuses (yield/armor/chain/regen/Drop-Bunker), heist & Ascendance', () => {
  const sim = new Simulation({
    mapId: 'orbital_graveyard',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
  assert.ok(sim.relics && sim.relics.relics.length >= 3, 'Expansion map must spawn >=3 Singularity Relics');

  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const sapper = sim.spawnUnit(0, 'engineer', yard.x + 6, yard.z);
  const relic1 = sim.relics.relics[0];
  relic1.x = sapper.x + 1.0;
  relic1.z = sapper.z;
  relic1.cooldown = 0;

  const baseSpeed = sapper.speed;
  const picked = sim.relics.tryPickup(sapper, relic1.id);
  assert.ok(picked, 'Eligible ground unit / Sapper must pick up adjacent Singularity Relic');
  assert.equal(sapper.hasRelicId, relic1.id);
  assert.equal(relic1.exposed, true, 'Carried relic must be globally exposed');
  assert.ok(sapper.speed < baseSpeed * 0.72, 'Carrier speed must be reduced by 35%');
  assert.equal(sapper.stealthBlocked, true);

  // Move to yard and socket Core 1 -> +20% yield & +15% build speed
  sapper.x = yard.x;
  sapper.z = yard.z + 2.5;
  const sock1 = sim.relics.trySocket(sapper, yard);
  assert.ok(sock1, 'Returning carrier to Yard must socket Relic');
  assert.equal(sapper.hasRelicId, null);
  let b0 = sim.relics.getTeamBonuses(0);
  assert.equal(b0.tier, 1);
  assert.equal(b0.yieldMult, 1.2);
  assert.equal(b0.buildSpeedMult, 1.15);

  // Core 2 -> Ironbloom Apex Protocol (armor + siegeSplash + Drop-Bunker)
  const r2 = sim.relics.relics[1];
  r2.x = sapper.x;
  r2.z = sapper.z;
  r2.cooldown = 0;
  assert.ok(sim.relics.tryPickup(sapper, r2.id));
  assert.ok(sim.relics.trySocket(sapper, yard));
  b0 = sim.relics.getTeamBonuses(0);
  assert.equal(b0.tier, 2);
  assert.equal(b0.armorMult, 1.2);
  assert.ok(b0.siegeSplashBonus > 0);
  assert.equal(
    sim.relics.triggerDropBunker(0, yard.x + 10, yard.z),
    true,
    'Ironbloom Tier 2 must trigger Orbital Drop-Bunker'
  );

  // Check Sapper base heist on Team 1 Yard with socketed relic
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  const enemyCarrier = sim.spawnUnit(1, 'droid', enemyYard.x, enemyYard.z + 2.5);
  const r3 = sim.relics.relics[2];
  r3.x = enemyCarrier.x;
  r3.z = enemyCarrier.z;
  r3.cooldown = 0;
  assert.ok(sim.relics.tryPickup(enemyCarrier, r3.id));
  assert.ok(sim.relics.trySocket(enemyCarrier, enemyYard));
  const heistSapper = sim.spawnUnit(0, 'engineer', enemyYard.x, enemyYard.z + 2.5);
  const stolen = sim.relics.infiltrateSocket(heistSapper, enemyYard);
  assert.ok(stolen.length >= 1, 'Enemy Sapper must steal/eject socketed Relics on base heist');
  assert.equal(heistSapper.hasRelicId, r3.id, 'Heist Sapper must escape carrying stolen Relic');
});

// 61. Supply Caches, Drop-Pods & Guarded Corporate Vaults
test('Supply Caches, Orbital Drop-Pods (incl. chaos decoy), and Guarded Vaults unlock on guard defeat', () => {
  const sim = new Simulation({
    mapId: 'maglev_ringline',
    enableAI: false,
    mutators: { ...MUTATOR_DEFAULTS, caches: 'chaos' },
  });
  assert.ok(sim.caches && sim.caches.caches.length > 0, 'Must initialize Supply Caches');
  assert.ok(
    sim.caches.vaults.length > 0 && sim.caches.neutralEntities.length > 0,
    'Must spawn Guarded Vaults and Rogue guards'
  );

  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const sw = sim.map.spawns[0];
  let cacheWorld = sim.map.tileToWorld(sw.tx, sw.tz - 6);
  for (let dz = -8; dz <= 8; dz++) {
    for (let dx = -8; dx <= 8; dx++) {
      const cx = sw.tx + dx;
      const cz = sw.tz + dz;
      if (!sim.map.inBounds(cx, cz)) continue;
      const idx = cz * MAP_SIZE + cx;
      if (sim.map.walkGrid[idx] === 1 && sim.pathfinder.buildingGrid[idx] === 0 && sim.pathfinder.propGrid[idx] === 0) {
        cacheWorld = sim.map.tileToWorld(cx, cz);
        break;
      }
    }
  }
  const c0 = sim.caches.spawnCache('vitrix_canister', cacheWorld.x, cacheWorld.z);
  const creditsBefore = sim.teams[0].credits;
  sim.spawnUnit(0, 'droid', c0.x, c0.z);
  sim.caches.update(0.1);
  assert.equal(c0.collected, true, 'Unit walking onto Supply Cache must collect it');
  assert.ok(sim.teams[0].credits > creditsBefore, 'vitrix_canister cache must award VTX credits');

  const pod = sim.caches.spawnOrbitalDropPod(yard.x, yard.z - 12);
  assert.ok(pod, 'spawnOrbitalDropPod must spawn a new Supply Cache pod');

  // Vault guards take damage & killing all guards of vault[0] unlocks it
  const vault = sim.caches.vaults[0];
  assert.equal(vault.unlocked, false);
  for (const gid of vault.guardIds) {
    sim.caches.damageNeutralEntity(gid, 9999, { team: 0 });
  }
  assert.equal(vault.unlocked, true, 'Defeating all vault guards must unlock the Vault');
});

// 62. Cataclysmic Disasters: Orbital Crash + Starfire ($24) + Ion Storm + Acid Surge
test('Cataclysmic Disasters: Orbital Derelict Crash spawns crater/hulks/Starfire ($24/unit), Ion Storm & Acid Surge', () => {
  const sim = new Simulation({ mapId: 'blackout_megaplex', enableAI: false });
  const resCrash = sim.disasters.triggerDisaster('orbital_crash', { wx: WORLD_SIZE * 0.5, wz: WORLD_SIZE * 0.5 });
  assert.equal(Boolean(resCrash?.active), true, 'triggerDisaster(orbital_crash) must activate warning phase');
  assert.equal(sim.disasters.activeDisaster.type, 'orbital_crash');

  // Step through 12s warning + impact
  for (let i = 0; i < 300; i++) sim.disasters.update(SIM_DT);
  assert.ok(sim.disasters.crashedHulks.length >= 1, 'Orbital impact must leave crashed dreadnought hulks');
  let starfireCount = 0;
  for (let i = 0; i < sim.crystalSim.variant.length; i++) {
    if (sim.crystalSim.variant[i] === CRYSTAL_STARFIRE && sim.crystalSim.amount[i] > 0) starfireCount++;
  }
  assert.ok(starfireCount > 0, 'Orbital Crash must seed Tier-3 CRYSTAL_STARFIRE ($24/unit)');
  assert.equal(STARFIRE_VALUE, 24);

  // Ion Storm + Acid Surge
  assert.equal(Boolean(sim.disasters.triggerDisaster('ion_storm')?.active), true);
  assert.equal(sim.disasters.ionStormActive, true);
  for (let i = 0; i < 40; i++) sim.disasters.update(SIM_DT);
  assert.ok(sim.disasters.getSortieRangeMult({ type: 'swarmer' }) < 1.0, 'Ion Storm must reduce drone sortie range');

  assert.equal(Boolean(sim.disasters.triggerDisaster('acid_surge')?.active), true);
  assert.equal(sim.disasters.acidSurgeActive, true);
  sim.disasters.update(SIM_DT);
  assert.ok(sim.disasters.acidLevelOffset > 0, 'Acid Surge must raise acid seepage level');
});

// 63. World Mechanics: Tech Landmarks, Maglev Train, Bridges, Garrisons, High Ground, Sacred Resonators, Chokes
test('World Mechanics: 4 Tech Landmarks, Maglev Freight, Destructible/Holo Bridges, Garrisons, High Ground, Sacred Victory & Chokes', () => {
  const sim = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  const wm = sim.worldMechanics;
  assert.ok(
    wm && wm.techLandmarks.length >= 4,
    'Expansion map must have all 4 Tech Landmarks plus substations/watch_posts'
  );
  for (const kind of ['overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor', 'substation', 'watch_post']) {
    assert.ok(
      wm.techLandmarks.some((l) => l.type === kind),
      `Expansion map must include ${kind}`
    );
  }

  // Capture all landmarks with a Sapper (4 unique + substations + watch_posts)
  const sapper = sim.spawnUnit(0, 'engineer', 50, 50);
  const subCount = wm.techLandmarks.filter((l) => l.type === 'substation').length;
  for (const lm of wm.techLandmarks) {
    sapper.x = lm.x;
    sapper.z = lm.z;
    assert.ok(wm.captureLandmark(sapper, lm.id), `Must capture ${lm.type}`);
  }
  assert.equal(
    wm.getTeamPowerBonus(0),
    90 + subCount * 60,
    `Geo-Reactor (+90) + ${subCount} Substations (+60 each) must sum cleanly (#56)`
  );
  assert.equal(wm.hasSkydropPad(0), true);
  assert.equal(wm.triggerDropPod(0, 60, 60), true, 'Skydrop Pad must deploy reinforcement drop-pod');

  // Destructible Bridge + Sapper Holo-Bridge restore
  assert.ok(wm.bridges.length >= 1, 'shattered_causeway must have bridges');
  const br = wm.bridges[0];
  wm.destroyBridge(br.id);
  assert.equal(br.state, 'destroyed');
  sapper.x = br.kioskX;
  sapper.z = br.kioskZ;
  assert.ok(wm.hackBridge(sapper, br.id), 'Sapper must activate Holo-Bridge from kiosk');
  assert.equal(br.state, 'holo');

  // Garrison enter + eject
  assert.ok(wm.garrisons.length >= 1, 'Map must have Garrisonable Strongpoints');
  const sp = wm.garrisons[0];
  const d1 = sim.spawnUnit(0, 'droid', sp.x + 1.0, sp.z);
  assert.equal(wm.enterGarrison(d1, sp.id), true, 'Infantry droid must enter garrison');
  assert.equal(sp.occupants.length, 1);
  assert.equal(wm.ejectGarrison(0, sp.id).length, 1, 'Eject garrison must restore unit to field');

  // Sacred Resonator 3-site victory on resonator_spire
  const simSac = new Simulation({ mapId: 'resonator_spire', enableAI: false });
  assert.equal(simSac.worldMechanics.sacredSites.length, 3, 'resonator_spire must have 3 Sacred Resonator sites');
  for (const s of simSac.worldMechanics.sacredSites) {
    simSac.spawnUnit(0, 'tank', s.x, s.z);
  }
  for (let i = 0; i < 100; i++) simSac.worldMechanics.update(SIM_DT);
  assert.equal(
    simSac.worldMechanics.sacredVictory.active,
    true,
    'Controlling all 3 Sacred Resonators must start Sacred Victory countdown'
  );
});

// 72. Sleeper Drone Ambush System
test('SleeperSystem: arms after grace timer, conceals from enemies, reveals on Recon Sweep, and springs on proximity/manual trigger', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  const sleeperB = sim.placeBuilding(0, 'sleeper', sw.tx + 6, sw.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(sleeperB);
  const s = sim.sleepers.registerSleeper(sleeperB);
  assert.ok(s);
  sim.sleepers.update(46.0);
  assert.equal(s.stealthed, true, 'Sleeper arms into stealth after 45s grace');
  assert.equal(sim.sleepers.isVisibleToTeam(sleeperB, 1), false, 'Armed sleeper hidden from team 1');

  sim.sleepers.exposeInRadius(sleeperB.x, sleeperB.z, 15, 6.0, 1);
  assert.equal(sim.sleepers.isVisibleToTeam(sleeperB, 1), true, 'exposeInRadius reveals armed sleeper');

  const foe = sim.spawnUnit(1, 'tank', sleeperB.x + 2, sleeperB.z);
  const foeHpBefore = foe.hp;
  const sprung = sim.sleepers.springSleeper(0, sleeperB.id);
  assert.ok(sprung, 'Manual springSleeper succeeds');
  assert.equal(s.state, 'sprung');
  assert.ok(foe.hp < foeHpBefore, 'Springing sleeper damages nearby enemies');
});

// 73. HazardSystem: Stealth Bio-Park, Geo-Vent + Geo-Tap Power, Cryo Flash-Boil & Street Transformer EMP
test('HazardSystem handles Stealth Bio-Parks, Geo-Vents/+120 Geo-Tap power, Cryo Leaks & Street Transformer EMP', () => {
  const sim = new Simulation({ mapId: 'terrace_mesa', enableAI: false });
  const park = sim.hazards.stealthParks[0];
  const d0 = sim.spawnUnit(0, 'droid', park.x, park.z);
  d0.x = park.x;
  d0.z = park.z;
  sim.hazards.update(0.2);
  assert.equal(sim.hazards.isUnitConcealed(d0, 1), true, 'Unit inside Stealth Bio-Park concealed from enemies');
  d0.firingRevealTimer = 1.5;
  assert.equal(sim.hazards.isUnitConcealed(d0, 1), false, 'Unit firing inside Stealth Bio-Park reveals');

  const vent = sim.hazards.geoVents[0];
  const vTile = sim.map.worldToTile(vent.x, vent.z);
  const tap = sim.placeBuilding(0, 'geotap', vTile.tx - 1, vTile.tz - 1, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(tap);
  sim.recalculateEconomy();
  assert.ok(sim.hazards.getGeoTapPowerBonus(0) >= 120, 'Geo-Tap on vent grants >=120 bonus power');

  const cryo = sim.hazards.cryoLeaks[0];
  const tank = sim.spawnUnit(0, 'tank', cryo.x, cryo.z);
  tank.x = cryo.x;
  tank.z = cryo.z;
  const scout = sim.spawnUnit(0, 'scout', cryo.x + 0.5, cryo.z);
  scout.x = cryo.x + 0.5;
  scout.z = cryo.z;
  const skimmer = sim.spawnUnit(0, 'skimmer', cryo.x, cryo.z + 0.5);
  skimmer.x = cryo.x;
  skimmer.z = cryo.z + 0.5;
  assert.ok(sim.hazards.getTerrainSpeedMult(tank) <= 0.65, 'Cryo leak slows heavy vehicle by 40%');
  assert.ok(sim.hazards.getTerrainSpeedMult(scout) <= 0.8, 'Cryo leak slows light ground vehicle');
  assert.equal(sim.hazards.getTerrainSpeedMult(skimmer), 1.0, 'Hover unit glides above cryo leak');
  sim.hazards.update(0.1);
  assert.equal(tank.inCryoLeak, true, 'Ground unit inside cryo leak gets inCryoLeak flag');
  assert.ok((tank.cryoChillTimer ?? 0) > 0, 'Ground unit inside cryo leak accumulates cryoChillTimer');
  sim.hazards.triggerFlashBoil(cryo.x, cryo.z, 3.0);
  sim.hazards.update(0.1);
  assert.ok(
    cryo.steamTimer > 0 && sim.hazards.getAccuracyMult(tank) < 1.0,
    'Flash-boil creates blinding steam accuracy debuff'
  );

  const tr = sim.hazards.streetTransformers[0];
  const nearEnemy = sim.spawnUnit(1, 'tank', tr.x + 2, tr.z);
  sim.hazards.damageTransformer(tr.id, 300, d0);
  assert.equal(tr.destroyed, true);
  assert.ok(nearEnemy.empTimer > 0, 'Destroyed Street Transformer EMP-stuns nearby units');
});

// 76. Salvage Tow-Rig, Tier-4 Leviathan Aura, Compound Lockdown & Sapper Sabotage
test('Tow-Rig tow + alloy salvage, Leviathan command aura, Compound Lockdown 60% DR & Sapper Factory Sabotage', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'rustborn', aiFaction: 'aurelia', enableAI: false });
  const sw = sim.map.spawns[0];
  const ref = sim.placeBuilding(0, 'refinery', sw.tx - 5, sw.tz - 2, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(ref);
  const rig = sim.spawnUnit(0, 'towrig', ref.x + 2, ref.z);
  const stunnedFoe = sim.spawnUnit(1, 'tank', rig.x + 2, rig.z);
  stunnedFoe.empTimer = 6.0;

  assert.ok(sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: stunnedFoe.id }));
  const alloyBefore = sim.teams[0].alloy;
  rig.x = ref.x;
  rig.z = ref.z + 2;
  sim.strategy.update(0.1);
  assert.ok(sim.teams[0].alloy > alloyBefore, 'Delivering towed target to Refinery awards salvage Alloy');

  const lev = sim.spawnUnit(0, 'leviathan', ref.x + 12, ref.z);
  const wing = sim.spawnUnit(0, 'tank', lev.x + 3, lev.z);
  assert.ok(
    sim.strategy.getLeviathanAura(wing).damageMult >= 1.15,
    'Leviathan grants +15% command aura to nearby allies'
  );

  assert.ok(sim.executeNetCommand(0, 'triggerLockdown', { buildingId: ref.id }));
  const hp0 = ref.hp;
  sim.damageBuilding(ref, 100);
  assert.equal(ref.hp, hp0 - 40, 'Compound Lockdown applies 60% damage reduction');

  const ne = sim.map.spawns[1];
  const foeFac = sim.placeBuilding(1, 'factory', ne.tx + 4, ne.tz - 2, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(foeFac);
  const sapper = sim.spawnUnit(0, 'engineer', foeFac.x, foeFac.z + 2.5);
  assert.ok(sim.executeNetCommand(0, 'sabotageFactory', { unitIds: [sapper.id], buildingId: foeFac.id }));
  assert.equal(sim.strategy.isBuildingSabotaged(foeFac), true, 'Sabotage disables enemy factory production');
});

// 77. 3-Stage Wonder Ascendance & 3P-6P Live Diplomacy + Public Bounties
test('3-Stage Wonder completion starts Ascendance countdown; 3P+ Diplomacy between humans changes enemy/ally rules & claims Bounties', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 8000;
  const wonder = sim.placeBuilding(0, 'wonder', sw.tx + 4, sw.tz, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(wonder);
  assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: wonder.id }));
  assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: wonder.id }));
  assert.equal(sim.strategy.wonderVictory.active, true, 'Stage 3 Wonder activates Ascendance countdown');

  const sim3 = new Simulation(generateMap('hex_crossing'), {
    enableAI: false,
    slots: [
      { slotIndex: 0, isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { slotIndex: 1, isHuman: true, faction: 'glassbone', allianceTeam: 2 },
      { slotIndex: 2, isHuman: true, faction: 'chitin', allianceTeam: 3 },
    ],
  });
  sim3.teams[0].credits = 3000;
  assert.equal(sim3.isEnemyTeam(0, 1), true);
  assert.ok(sim3.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }));
  assert.equal(sim3.isAllyTeam(0, 1), true, 'Diplomacy ally updates sim.isAllyTeam');
  assert.equal(sim3.isEnemyTeam(0, 1), false, 'Allied teams are no longer enemies');

  assert.ok(sim3.executeNetCommand(0, 'postBounty', { targetTeam: 2, amount: 300 }));
  assert.equal(sim3.strategy.bounties[2].total, 300);
  const cBefore = sim3.teams[0].credits;
  const enemyYard = sim3.buildings.find((b) => b.team === 2 && b.type === 'yard');
  const killer = sim3.spawnUnit(0, 'tank', enemyYard.x + 2, enemyYard.z);
  sim3.damageBuilding(enemyYard, enemyYard.maxHp + 500, killer);
  assert.ok(sim3.teams[0].credits > cBefore, 'Destroying bountied enemy Yard pays out Bounty');
});

// 78. Forced-Watch Cataclysm Cinematics, AI/Unit Freeze, Fog Reveal, Yard Blast & Sync Parity
test('Cataclysm cinematics lock AI/units, reveal fog around focal zone, damage Yards on crash & round-trip state', () => {
  const sim = new Simulation({ mapId: 'blackout_megaplex', enableAI: true, seed: 909 });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const sw = sim.map.spawns[0];
  const mover = sim.spawnUnit(0, 'tank', (sw.tx + 2) * TILE_SIZE, (sw.tz + 2) * TILE_SIZE);
  sim.issueMove([mover.id], mover.x + 24, mover.z);
  const moverX0 = mover.x;
  assert.ok(moverX0 > 0);

  // Seed both Voltaic and Viridian crystals inside the upcoming crash zone to verify detonation/clearing
  const cTx1 = Math.min(MAP_SIZE - 3, yard.tx + 2);
  const cTz1 = Math.min(MAP_SIZE - 3, yard.tz + 2);
  const cTx2 = Math.min(MAP_SIZE - 2, cTx1 + 1);
  const cIdx1 = cTz1 * MAP_SIZE + cTx1;
  const cIdx2 = cTz1 * MAP_SIZE + cTx2;
  sim.map.walkGrid[cIdx1] = 1;
  sim.map.walkGrid[cIdx2] = 1;
  sim.map.biomes[cIdx1] = BIOME.DIRT;
  sim.map.biomes[cIdx2] = BIOME.DIRT;
  sim.crystalSim.amount[cIdx1] = 80;
  sim.crystalSim.variant[cIdx1] = CRYSTAL_VOLTAIC;
  sim.crystalSim.amount[cIdx2] = 80;
  sim.crystalSim.variant[cIdx2] = CRYSTAL_VIRIDIAN;
  sim.crystalSim.rebuildRenderData();

  // 1. Trigger Dreadnought (orbital_crash) over Yard -> warning first, then impact enters forced-watch cinematic lock
  const res = sim.disasters.triggerDisaster('orbital_crash', { wx: yard.x, wz: yard.z });
  assert.equal(Boolean(res?.active), true);
  assert.equal(sim.isCinematicLocked(), false, 'Warning phase must still let players react before reentry lock');

  for (let i = 0; i < 165; i++) sim.step(SIM_DT);
  assert.equal(sim.isCinematicLocked(), true, 'Dreadnought reentry phase must activate cinematic lock');
  assert.equal(sim.disasters.cinematic?.type, 'orbital_crash');
  assert.ok(
    (sim.disasters.activeDisaster?.freighterPos?.scale ?? 0) >= 5.0,
    'Descending Dreadnought must use >=5.0x colossal scale'
  );

  const moverLockedX = mover.x;
  for (let i = 0; i < 6; i++) sim.step(SIM_DT);
  assert.equal(mover.x, moverLockedX, 'Units must stay frozen while sim.isCinematicLocked() is true');

  const cin = sim.disasters.cinematic;
  assert.ok(cin && cin.active);
  const fTx = Math.floor(cin.focusX / TILE_SIZE);
  const fTz = Math.floor(cin.focusZ / TILE_SIZE);
  assert.equal(sim.fog.isExplored(fTx, fTz), true, 'Cinematic focal tile must be revealed in Fog of War');

  // Verify serializeState/restoreState and packNetSnapshot/applyNetSnapshot preserve cinematic state
  const saved = sim.serializeState();
  const simRestored = new Simulation({ mapId: 'blackout_megaplex', enableAI: false, seed: 111 });
  simRestored.restoreState(saved);
  assert.equal(simRestored.disasters.cinematic?.active, true);
  assert.equal(simRestored.disasters.cinematic?.type, 'orbital_crash');

  const snap = sim.packNetSnapshot();
  const simClient = new Simulation({ mapId: 'blackout_megaplex', enableAI: false, seed: 222 });
  simClient.applyNetSnapshot(snap);
  assert.equal(simClient.disasters.cinematic?.active, true);
  assert.equal(simClient.disasters.cinematic?.type, 'orbital_crash');

  // Advance through touchdown impact
  const yardHpBefore = yard.hp;
  for (let i = 0; i < 200; i++) sim.disasters.update(SIM_DT);
  assert.ok(sim.disasters.crashedHulks.length >= 1, 'Dreadnought must leave crashed hulk after touchdown');
  assert.ok(
    (sim.disasters.crashedHulks[0]?.pieces?.[0]?.scale ?? 0) >= 2.5,
    'Crashed Dreadnought hulk must be scaled >=2.5x'
  );
  assert.equal(sim.crystalSim.amount[cIdx1], 0, 'Voltaic crystals inside Dreadnought impact must detonate');
  assert.equal(sim.crystalSim.amount[cIdx2], 0, 'Viridian crystals inside Dreadnought impact must vaporize');
  assert.ok(
    yard.hp < yardHpBefore || yard.hp <= 0,
    'Dreadnought blast must damage even Construction Yards inside blast radius'
  );

  // Verify Ion Storm & Acid Surge also activate forced-watch cinematics
  assert.equal(Boolean(sim.disasters.triggerDisaster('ion_storm')?.active), true);
  assert.equal(sim.isCinematicLocked(), true);
  assert.equal(sim.disasters.cinematic?.type, 'ion_storm');

  assert.equal(Boolean(sim.disasters.triggerDisaster('acid_surge')?.active), true);
  assert.equal(sim.isCinematicLocked(), true);
  assert.equal(sim.disasters.cinematic?.type, 'acid_surge');
});

// 79. Map Claimability: Unlocked Vault Crack Radius (4.0u) & Ground-Unit Tech Landmark Capture
test('Unlocked Corporate Vaults crack for adjacent units (4.0u) and ground combat units capture Tech Landmarks', () => {
  const sim = new Simulation({ mapId: 'shattered_causeway', enableAI: false, seed: 777 });
  const vault = sim.caches.vaults[0];
  assert.ok(vault);
  for (const gid of vault.guardIds) {
    sim.caches.damageNeutralEntity(gid, 9999, { team: 0 });
  }
  assert.equal(vault.unlocked, true);

  const looter = sim.spawnUnit(0, 'tank', vault.x + 4.0, vault.z);
  assert.ok(looter);
  sim.step(SIM_DT);
  assert.equal(vault.cracked, true, 'Unlocked vault must crack cleanly for unit parked at 4.0u perimeter');

  const lm = sim.worldMechanics.techLandmarks.find((item) => item.owner !== 0);
  assert.ok(lm);
  sim.spawnUnit(0, 'tank', lm.x + 3.2, lm.z);
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.equal(lm.owner, -1, 'Landmark must not be claimed after 4.0s under 6.0s hold (Decision 10)');
  for (let i = 0; i < 50; i++) sim.step(SIM_DT);
  assert.equal(lm.owner, 0, 'Any ground unit holding uncontested inside landmark radius must claim it over 6.0s');
});

// Phase 2b (#56-#59): Watch Post radar, Fortified Ruin (3 infantry), Sealable Cryo Leaks & Causeway/Viaduct/Tunnel mechanics
test('Phase 2b (#56-#59): Watch Post 10u radar, Fortified Ruin 3-unit cap, Sealable Cryo Leak & Viaduct/Causeway/Tunnel links', () => {
  // 1. Watch Post (#56): unique IDs & 10-tile fog radar radius
  const simWp = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const wps = simWp.worldMechanics.techLandmarks.filter((l) => l.type === 'watch_post');
  assert.ok(wps.length >= 2, 'Expected mirrored watch_post landmarks');
  assert.equal(new Set(wps.map((w) => w.id)).size, wps.length, 'Watch posts must have unique IDs');
  const wp0 = wps[0];
  const engWp = simWp.spawnUnit(0, 'engineer', wp0.x, wp0.z);
  assert.ok(simWp.worldMechanics.captureLandmark(engWp, wp0.id));
  simWp._updateFog();
  const wpTx = Math.floor(wp0.x / TILE_SIZE);
  const wpTz = Math.floor(wp0.z / TILE_SIZE);
  assert.equal(simWp.fog.isVisible(wpTx + 9, wpTz), true, 'Watch Post must reveal 10-tile radar radius');

  // 2. Fortified Ruin (#57): max 3 infantry, and less HP than an Urban Strongpoint (neither has armour)
  const ruins = simWp.worldMechanics.garrisons.filter((g) => g.type === 'fortified_ruin');
  const strongpoints = simWp.worldMechanics.garrisons.filter((g) => g.type === 'garrison_strongpoint');
  assert.ok(ruins.length >= 2 && strongpoints.length >= 1, 'Expected fortified_ruin and garrison_strongpoint');
  const ruin = ruins[0];
  const strong = strongpoints[0];
  for (let k = 0; k < 3; k++) {
    const d = simWp.spawnUnit(0, 'droid', ruin.x + 0.5, ruin.z);
    assert.equal(simWp.worldMechanics.enterGarrison(d, ruin.id), true, `Infantry #${k + 1} must enter fortified_ruin`);
  }
  const d4 = simWp.spawnUnit(0, 'droid', ruin.x + 0.5, ruin.z);
  assert.equal(simWp.worldMechanics.enterGarrison(d4, ruin.id), false, 'fortified_ruin must cap at 3 infantry');
  assert.equal(ruin.maxHp, 850, 'fortified_ruin has 850 HP');
  assert.ok(ruin.maxHp < strong.maxHp, 'fortified_ruin must hold less HP than garrison_strongpoint');
  assert.ok(
    simWp.worldMechanics.garrisonFireRange(ruin, false) < simWp.worldMechanics.garrisonFireRange(strong, false),
    'fortified_ruin must fire over a shorter range than garrison_strongpoint'
  );

  // 3. Sealable Cryo Leak (#58): engineer contact at pump house seals leak; inert when sceneRules=false
  const simCryo = new Simulation({ mapId: 'terrace_mesa', enableAI: false, seed: 55 });
  const leak = simCryo.hazards.cryoLeaks[0];
  assert.ok(leak && leak.sealed === false);
  const heavy = simCryo.spawnUnit(0, 'tank', leak.x, leak.z);
  assert.ok(simCryo.hazards.getTerrainSpeedMult(heavy) < 1.0, 'Unsealed cryo leak slows heavy tanks');
  const engSeal = simCryo.spawnUnit(0, 'engineer', leak.pumpX + 0.5, leak.pumpZ);
  assert.ok(engSeal);
  simCryo.hazards.update(SIM_DT);
  assert.equal(leak.sealed, true, 'Engineer contacting pump house seals cryo leak');
  assert.equal(simCryo.hazards.getTerrainSpeedMult(heavy), 1.0, 'Sealed cryo leak no longer slows units');
  assert.equal(simCryo.hazards.triggerFlashBoil(leak.x, leak.z, 5), 0, 'Sealed cryo leak cannot flash-boil');

  const simCryoOff = new Simulation({
    mapId: 'terrace_mesa',
    enableAI: false,
    seed: 55,
    mutators: { sceneRules: false },
  });
  const leakOff = simCryoOff.hazards.cryoLeaks[0];
  const engOff = simCryoOff.spawnUnit(0, 'engineer', leakOff.pumpX, leakOff.pumpZ);
  assert.equal(simCryoOff.hazards.sealCryoLeak(engOff, leakOff.id), null);
  simCryoOff.hazards.update(SIM_DT);
  assert.equal(leakOff.sealed, false, 'With sceneRules off, cryo leaks cannot be sealed');

  // 4. Destroyable causeways & viaducts + collapsible tunnels toggle worldGraph link.state (#59)
  const orbMap = generateMap('orbital_graveyard', 101);
  const roadLinkForViaduct = orbMap.worldGraph.links.find(
    (l) => (l.cls === 'highway' || l.cls === 'arterial') && l.state === 'intact' && l.path.length >= 2
  );
  assert.ok(roadLinkForViaduct);
  const [vx0, vz0] = roadLinkForViaduct.path[0];
  const [vx1, vz1] = roadLinkForViaduct.path[1];
  const vtx = Math.round((vx0 + vx1) * 0.5);
  const vtz = Math.round((vz0 + vz1) * 0.5);
  const vw = orbMap.tileToWorld(vtx, vtz);
  orbMap.viaducts.push({
    id: 'viaduct_test_0',
    kind: 'viaduct',
    tx: vtx,
    tz: vtz,
    x: vw.x,
    z: vw.z,
    ax: vx0,
    az: vz0,
    bx: vx1,
    bz: vz1,
    length: 6,
    axis: Math.abs(vx1 - vx0) >= Math.abs(vz1 - vz0) ? 'x' : 'z',
    kioskTx: vtx,
    kioskTz: vtz,
    kioskX: vw.x,
    kioskZ: vw.z,
    tiles: [{ tx: vtx, tz: vtz }],
  });
  roadLinkForViaduct.crossings.push({ kind: 'viaduct', a: [vx0, vz0], b: [vx1, vz1], bridgeId: 'viaduct_test_0' });

  const simCross = new Simulation(orbMap, { enableAI: false });
  const wm = simCross.worldMechanics;
  const viaduct = wm.bridges.find((b) => b.kind === 'viaduct');
  assert.ok(viaduct, 'Viaducts must register as destroyable crossings');
  assert.equal(wm.destroyBridge(viaduct.id), true, 'Viaduct must be destroyable');
  assert.equal(viaduct.state, 'destroyed');
  assert.equal(simCross.map.walkGrid[viaduct.tiles[0].idx], 0, 'Destroyed viaduct blocks walkGrid');
  const viaductLink = simCross.map.worldGraph.links.find((l) =>
    l.crossings?.some((cr) => cr.bridgeId === String(viaduct.id))
  );
  assert.ok(viaductLink);
  assert.equal(viaductLink.state, 'severed', 'Destroying viaduct marks matching worldGraph link severed');
  const sapperV = simCross.spawnUnit(0, 'engineer', viaduct.kioskX, viaduct.kioskZ);
  assert.ok(wm.hackBridge(sapperV, viaduct.id), 'Engineer must repair destroyed viaduct into holo span');
  assert.equal(viaductLink.state, 'intact', 'Repairing viaduct restores worldGraph link state to intact');

  // Causeway kind check
  const simCauseway = new Simulation({ mapId: 'shattered_causeway', enableAI: false, seed: 101 });
  const cw = simCauseway.worldMechanics.bridges.find((b) => b.kind === 'causeway' || b.kind === 'bridge');
  assert.ok(cw);
  assert.equal(simCauseway.worldMechanics.destroyBridge(cw.id), true);
  assert.equal(cw.state, 'destroyed');

  // Collapsible tunnel portal check
  const tunChoke = wm.collapsibleChokes.find((c) => c.kind === 'tunnel');
  assert.ok(tunChoke, 'orbital_graveyard tunnels must initialize as collapsible chokes');
  assert.equal(wm.collapseChoke(tunChoke.id), true, 'collapseChoke must collapse tunnel portal');
  assert.equal(tunChoke.state, 'collapsed');
  assert.equal(simCross.map.walkGrid[tunChoke.tiles[0].idx], 0, 'Collapsed tunnel blocks walkGrid');
  const tunLink = simCross.map.worldGraph.links.find((l) =>
    l.crossings?.some(
      (cr) =>
        cr.kind === 'tunnel' &&
        Math.hypot((cr.a[0] + cr.b[0]) * 0.5 - tunChoke.tx, (cr.a[1] + cr.b[1]) * 0.5 - tunChoke.tz) <= 10
    )
  );
  assert.ok(tunLink);
  assert.equal(tunLink.state, 'severed', 'Collapsed tunnel marks matching worldGraph link severed');
  assert.equal(wm.clearChoke(tunChoke.id), true, 'Clearing tunnel reopens route');
  assert.equal(tunLink.state, 'intact', 'Clearing tunnel restores worldGraph link state to intact');
});

// Phase 2b (#57, #60): the strongpoint and the bunker play as on master, with sceneRules on and off:
// no armour, 1,100 HP, and master's 12-unit range (14 with a rocket droid) and 0.75 s volleys.
test('Phase 2b (#60): strongpoints and bunkers keep master HP, damage, range and fire rate', () => {
  for (const sceneRules of [true, false]) {
    const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, mutators: { sceneRules } });
    const wm = sim.worldMechanics;
    for (const type of ['garrison_strongpoint', 'precinct_bunker']) {
      const g = wm.garrisons.find((it) => it.type === type);
      assert.ok(g, `${type} present (sceneRules ${sceneRules})`);
      assert.equal(g.maxHp, 1100, `${type} max HP is 1,100 (sceneRules ${sceneRules})`);
      const hp0 = g.hp;
      wm.damageGarrison(g.id, 100);
      assert.equal(hp0 - g.hp, 100, `100 damage removes 100 HP from ${type} (sceneRules ${sceneRules})`);
      assert.equal(wm.garrisonFireRange(g, false), 12, `${type} range 12 (sceneRules ${sceneRules})`);
      assert.equal(
        wm.garrisonFireRange(g, true),
        14,
        `${type} range 14 with a rocket droid (sceneRules ${sceneRules})`
      );
      assert.equal(wm.garrisonFireCooldown(g), 0.75, `${type} fires every 0.75 s (sceneRules ${sceneRules})`);
    }
  }
});

// Capture points (tech landmarks, maglev waystations, sacred resonators): only armed ground units hold or contest.
const CAPTURE_POINT_RIGS = {
  watch_post: () => {
    const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 4242 });
    const point = sim.worldMechanics.techLandmarks.find((l) => l.type === 'watch_post');
    return { sim, point, holdSec: 6.0 };
  },
  waystation: () => {
    const sim = new Simulation(generateMap('maglev_ringline'), { enableAI: false, seed: 4242 });
    return { sim, point: sim.worldMechanics.maglev.waystations[0], holdSec: 3.0 };
  },
  sacred_site: () => {
    const sim = new Simulation({ mapId: 'resonator_spire', enableAI: false, seed: 4242 });
    return { sim, point: sim.worldMechanics.sacredSites[0], holdSec: 4.0 };
  },
};

/** Run world mechanics for `sec` of sim time through the unit-grid path or the fallback loop. */
function runCapture(sim, sec, branch) {
  const ticks = Math.round(sec / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    if (branch === 'grid') sim._rebuildUnitSpatialGrid();
    else sim._unitGridBuiltTick = -1;
    sim.worldMechanics.update(SIM_DT);
  }
}

/** A fresh rig with the point reset to neutral. */
function neutralRig(makeRig) {
  const rig = makeRig();
  assert.ok(rig.point, 'capture point must exist');
  rig.point.owner = -1;
  rig.point.captureTeam = -1;
  rig.point.captureProgress = 0;
  return rig;
}

for (const [kind, makeRig] of Object.entries(CAPTURE_POINT_RIGS)) {
  for (const branch of ['grid', 'fallback']) {
    test(`Capture point ${kind} (${branch}): a harvester parked inside the radius for 10s does not capture`, () => {
      const { sim, point } = neutralRig(makeRig);
      const harv = sim.spawnUnit(0, 'harvester', point.x + 1, point.z);
      assert.equal(harv.weapon, null, 'harvester is unarmed');
      runCapture(sim, 10, branch);
      assert.ok(harv.hp > 0, 'harvester survives the run');
      assert.equal(point.owner, -1, `${kind}: a harvester must not capture`);
      assert.equal(point.captureTeam, -1, `${kind}: a harvester must not start a hold`);
      assert.equal(point.captureProgress, 0, `${kind}: a harvester must not build hold progress`);
    });

    test(`Capture point ${kind} (${branch}): an armed ground unit captures after the configured hold`, () => {
      const { sim, point, holdSec } = neutralRig(makeRig);
      const tank = sim.spawnUnit(0, 'tank', point.x - 1, point.z);
      runCapture(sim, holdSec - 0.5, branch);
      assert.equal(point.owner, -1, `${kind}: no capture before the ${holdSec}s hold`);
      assert.equal(point.captureTeam, 0, `${kind}: the tank holds the point`);
      runCapture(sim, 1.0, branch);
      assert.ok(tank.hp > 0, 'tank survives the run');
      assert.equal(point.owner, 0, `${kind}: an armed ground unit captures after the hold`);
    });

    test(`Capture point ${kind} (${branch}): a harvester inside the radius does not contest an armed enemy`, () => {
      const { sim, point, holdSec } = neutralRig(makeRig);
      sim.spawnUnit(0, 'harvester', point.x + 1, point.z);
      sim.spawnUnit(1, 'tank', point.x - 1, point.z);
      runCapture(sim, holdSec + 0.5, branch);
      assert.equal(point.owner, 1, `${kind}: a harvester must not contest an armed enemy`);
    });
  }
}
