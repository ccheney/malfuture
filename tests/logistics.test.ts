import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { BUILDINGS, REPAIR_CONFIG, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { updateLogistics } from '../src/game/sim/logistics.js';
import { LOGISTICS } from '../src/game/sim/logisticsConfig.js';
import { must, strat, computeCheckpointHash } from './simBatchHelpers.js';
import { placeNearSpawn } from './helpers.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';

function setup(isNetClient = false, localTeam = 0) {
  const sim = new Simulation({
    mapId: 'hex_crossing',
    isNetClient,
    localTeam,
    seed: 1717,
    enableAI: false,
    weatherEnabled: false,
    slots: ['ironbloom', 'aurelia', 'rustborn'].map((faction, i) => ({
      faction,
      isHuman: true,
      allianceTeam: i === 2 ? 2 : 1,
    })),
  });
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const x = yard.x + 4,
    z = yard.z + 4;
  const spawn = (type: string, dx: number, team = 0) => {
    const unit = must(sim.spawnUnit(team, type, x, z));
    unit.x = x + dx;
    unit.z = z;
    return unit;
  };
  const rig = spawn('logistics', 0);
  sim.teams[0].alloy = 100;
  sim.teams[1].alloy = 100;
  sim._updateFog();
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      sim.tick++;
      sim.time += SIM_DT;
      sim._updateRepairDrones(SIM_DT);
      updateLogistics(sim, SIM_DT);
    }
  };
  return { sim, rig, spawn, step, yard };
}

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `got ${actual}, expected ${expected}`);
}

test('rig reserves one lock per ally then transfers the spare under visible focus fire', () => {
  const { sim, spawn, step, rig } = setup();
  assert.equal(rig.weapon, null);
  assert.equal(rig.selfRepairDronesMax, 0);
  const scout = spawn('scout', -2),
    tank = spawn('tank', 2),
    hauler = spawn('harvester', 1);
  scout.hp *= 0.18;
  tank.hp *= 0.55;
  hauler.hp *= 0.8;
  step(2);
  const flight = sim.repairDrones;
  assert.equal(flight.length, 3);
  const ids = flight.map((d) => d.id);
  const locks = (id: number) => flight.filter((d) => d.targetId === id).length;
  assert.equal(locks(scout.id), 1);
  assert.equal(locks(tank.id), 1);
  assert.equal(locks(hauler.id), 1);
  const enemies = Array.from({ length: 3 }, () => spawn('tank', 6, 2));
  for (const enemy of enemies) {
    enemy._engagedTargetId = tank.id;
    enemy.state = 'ATTACKING';
  }
  enemies[2].stealthed = true;
  step(2);
  assert.equal(locks(tank.id), 1);
  enemies[2].stealthed = false;
  step(2);
  assert.equal(locks(tank.id), 2);
  assert.equal(locks(scout.id), 1);
  assert.deepEqual(
    flight.map((d) => d.id),
    ids
  );
  sim.killUnit(tank);
  step(2);
  assert.equal(locks(tank.id), 0);
  assert.equal(locks(hauler.id), 1);
  assert.equal(locks(scout.id), 2);
});

test('overlapping allied flights cap repairs, bill providers alone and respect both radii', () => {
  const { sim, spawn, step } = setup();
  spawn('logistics', 0, 1);
  const tank = spawn('tank', 10, 1);
  tank.hp -= 250;
  const hp = tank.hp;
  step(4);
  assert.equal(tank.hp, hp);
  assert.equal(sim.repairDrones.length, 2);
  step(12);
  const after = tank.hp;
  const budget = sim.teams[0].alloy + sim.teams[1].alloy;
  step(20);
  close(tank.hp, after + 30);
  close(budget - sim.teams[0].alloy - sim.teams[1].alloy, 30 * REPAIR_CONFIG.fieldAlloyPerHp);
  tank.x += 2.01;
  step();
  close(tank.hp, after + 30);
  assert.ok(sim.repairDrones.every((d) => !d.beamActive));
});

test('a pair circles all four quadrants at varying radii and heights without losing its beams', () => {
  const { sim, spawn, step } = setup();
  const tank = spawn('tank', 4);
  tank.hp -= 650;
  step(24);
  const [a, b] = sim.repairDrones;
  const sectors = new Set<number>();
  const heights: number[] = [],
    radii: number[] = [];
  const hp = tank.hp;
  for (let i = 0; i < 120; i++) {
    const x = a.x,
      z = a.z;
    step();
    assert.ok(a.beamActive && b.beamActive);
    assert.ok(Math.hypot(a.x - x, a.z - z) <= SIM_DT * LOGISTICS.droneSpeed + 1e-8);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2);
    const dx = a.x - tank.x,
      dz = a.z - tank.z;
    sectors.add(Number(dx > 0) + 2 * Number(dz > 0));
    radii.push(Math.hypot(dx, dz));
    heights.push(a.y);
  }
  assert.equal(sectors.size, 4);
  assert.ok(Math.max(...radii) - Math.min(...radii) > 0.6);
  assert.ok(Math.max(...heights) - Math.min(...heights) > 0.5);
  close(tank.hp - hp, 180);
});

test('mutual repairs orbit a shared center without drifting out of range', () => {
  const { sim, spawn, step, rig } = setup();
  const tank = spawn('tank', 2);
  tank.hp -= 300;
  step(3);
  // Leave only the two wounded craft available on the next triage scan.
  rig.logisticsSlots![2] = 0;
  const [a, b] = sim.repairDrones;
  tank.hp = tank.maxHp;
  a.x = rig.x - 1;
  b.x = rig.x + 1;
  a.z = b.z = rig.z;
  sim.damageRepairDrone(a, 140);
  sim.damageRepairDrone(b, 140);
  const x = rig.x,
    z = rig.z;
  for (let i = 0; i < 60; i++) {
    sim.step();
    if (i < 5) continue;
    assert.ok(a.beamActive && b.beamActive);
    assert.equal(a.targetId, b.id);
    assert.equal(b.targetId, a.id);
    assert.ok(Math.hypot((a.x + b.x) / 2 - x, (a.z + b.z) / 2 - z) < 0.1);
  }
});

test('nearby shells chip rig drones and repeated artillery can destroy them without targeting aircraft', () => {
  const { sim, spawn, step, rig } = setup();
  spawn('tank', 2).hp -= 600;
  step(12);
  const d = must(sim.repairDrones[0]);
  const enemy = spawn('siege', 11, 2);
  const ship = spawn('gunship', 2);
  ship.x = d.x;
  ship.z = d.z;
  const depotDrone = { ...d, id: sim.nextEntityId++, ownerUnitId: undefined };
  sim.repairDrones.push(depotDrone);
  const shell = must(UNITS.tank.weapon);
  const mortar = must(UNITS.siege.weapon);
  const artillery = must(BUILDINGS.artillery.weapon);
  const blast = (weapon: typeof shell, offset = 0) =>
    sim._applySplash(d.x + offset, d.z, weapon.splash, weapon.damage * 0.75, enemy, null, weapon);
  blast(mortar, mortar.splash + d.radius + 0.1);
  sim._applySplash(d.x, d.z, 3, 100, rig, null, mortar);
  sim._applySplash(d.x, d.z, 3, 100, enemy, d.id, mortar);
  close(d.hp, d.maxHp);
  blast(shell);
  close(d.hp, 180 - 5.952);
  blast(artillery);
  close(d.hp, 180 - 5.952 - 21.75);
  close(rig.logisticsSlots![d.slotIndex!], d.hp);
  assert.equal(d.hitFlash, 1);
  for (let i = 0; i < 7; i++) blast(mortar);
  assert.ok(d.hp > 0);
  blast(mortar);
  assert.equal(d.hp, 0);
  assert.equal(d.beamActive, false);
  assert.equal(rig.logisticsSlots![d.slotIndex!], 0);
  close(depotDrone.hp, depotDrone.maxHp);
  close(ship.hp, ship.maxHp);
});

test('heavy drones reject buildings, their own rig, cargo, garrisons and enemies', () => {
  const { sim, spawn, step, rig, yard } = setup();
  rig.hp -= 100;
  yard.hp -= 200;
  const unit = spawn('droid', 1);
  unit.hp -= 30;
  unit.garrisonedIn = 1;
  spawn('scout', 2, 2).hp -= 100;
  step(2);
  assert.equal(sim.repairDrones.length, 0);
  unit.garrisonedIn = undefined;
  sim.teams[0].alloy = REPAIR_CONFIG.fieldAlloyPerHp * 0.25;
  step(2);
  close(unit.hp, unit.maxHp - 29.75);
  assert.equal(sim.teams[0].alloy, 0);
  step(25);
  assert.equal(sim.repairDrones.length, 0);
  close(yard.hp, yard.maxHp - 200);
  close(rig.hp, rig.maxHp - 100);
});

test('heavy drones can repair a working sibling, retain wounds when docked and fall on owner death', () => {
  const { sim, spawn, step, rig } = setup();
  const ally = spawn('tank', 2);
  ally.hp -= 500;
  step(2);
  const first = must(sim.repairDrones[0]);
  sim.damageRepairDrone(first, 100);
  assert.equal(first.hp, 100);
  step(4);
  assert.ok(first.hp > 100 && first.beamActive);
  assert.equal(sim.repairDrones.filter((d) => d.targetId === first.id).length, 1);
  rig.empTimer = 1;
  const frozen = first.hp;
  step(2);
  close(first.hp, frozen);
  assert.ok(sim.repairDrones.every((d) => !d.beamActive));
  rig.empTimer = 0;
  sim.teams[0].alloy = 0;
  step(30);
  assert.equal(sim.repairDrones.length, 0);
  close(rig.logisticsSlots![first.slotIndex!], frozen);
  sim.teams[0].alloy = 10;
  step(2);
  assert.ok(sim.repairDrones.some((d) => d.hp < d.maxHp));
  const ids = sim.repairDrones.map((d) => d.id),
    hp = ally.hp;
  sim.killUnit(rig);
  assert.equal(sim.repairDrones.length, 0);
  for (const id of ids) assert.equal(sim.findEntityById(id), null);
  step(10);
  assert.equal(ally.hp, hp);
});

test('shot-down drones rebuild one at a time after four quiet seconds, with no free repair on renewed fire', () => {
  const { sim, spawn, step, rig } = setup();
  const tank = spawn('tank', 1);
  tank.hp -= 400;
  step(2);
  for (const d of [...sim.repairDrones]) sim.killRepairDrone(d);
  tank.hp = tank.maxHp;
  step(18 * 20);
  assert.equal(rig.logisticsSlots!.filter((hp) => hp === 0).length, 2);
  sim.damageUnit(rig, 1);
  step(3 * 20);
  assert.equal(rig.logisticsSlots!.filter((hp) => hp === 0).length, 2);
  step(3 * 20);
  assert.equal(rig.logisticsSlots!.filter((hp) => hp === 0).length, 1);
  step(15 * 20);
  assert.deepEqual(rig.logisticsSlots, [180, 180, 180]);
});

test('non-local humans get live vision for rig launches, allied coverage and hostile air locks', () => {
  const { sim, spawn, rig } = setup();
  const other = spawn('logistics', 3, 2);
  const target = spawn('tank', 5, 2);
  target.hp -= 100;
  const hp = target.hp;
  sim.teams[2].alloy = 50;
  const fighter = spawn('interceptor', 6);
  sim.getTeamFog(2).grid.fill(0);
  fighter.empTimer = 3;
  for (let step = 0; step < 5; step++) sim.step();
  const d = must(sim.repairDrones.find((d) => d.ownerUnitId === other.id));
  assert.ok(target.hp > hp);
  assert.equal(
    sim.repairDrones.some((d) => d.ownerUnitId === rig.id && d.targetId === target.id),
    false
  );
  fighter.empTimer = 0;
  assert.ok(sim._findBestTarget(fighter.x, fighter.z, 0, 15, fighter.weapon)?.kind === 'repair_drone');
  sim.issueAttack(fighter.id, d.id);
  assert.equal(fighter.attackTargetId, d.id);
  sim.getTeamFog(0).grid.fill(0);
  assert.equal(sim._findBestTarget(fighter.x, fighter.z, 0, 15, fighter.weapon), null);
  sim._updateCombatUnit(fighter, SIM_DT);
  assert.equal(fighter.attackTargetId, null);
});

test('repair checks visibility and alliance before each paid transfer and leaves shields alone', () => {
  const { sim, spawn, step } = setup();
  const ally = spawn('skimmer', 1, 1);
  ally.hp -= 100;
  const hp = ally.hp,
    shield = ally.shieldHp;
  step(2);
  assert.ok(ally.hp > hp);
  assert.equal(ally.shieldHp, shield);
  assert.equal(sim.teams[1].alloy, 100);
  sim.getTeamFog(0).grid.fill(0);
  const blindHp = ally.hp;
  step();
  assert.equal(ally.hp, blindHp);
  sim._updateFog();
  step();
  assert.ok(ally.hp > blindHp);
  assert.ok(strat(sim).setDiplomacy(0, 1, 'ceasefire', { force: true }));
  const prior = ally.hp;
  step(2);
  assert.equal(ally.hp, prior);
});

test('individual micro-drones and Depot drones can both receive heavy repairs', () => {
  const { sim, spawn } = setup();
  const tank = spawn('tank', 1);
  sim._ensureUnitRepairDronesDeployed(tank);
  const micro = must(sim.unitRepairDrones[0]);
  micro.hp -= 10;
  const depot = must(placeNearSpawn(sim, 0, 'repairbay'));
  tank.hp -= 100;
  sim.teams[0].lowPower = false;
  depot.droneReserve = 1;
  depot.dispatchCooldown = 0;
  sim._updateBuildings(SIM_DT);
  const depotDrone = must(sim.repairDrones.find((d) => d.depotId === depot.id));
  depotDrone.hp = 30;
  depotDrone.x = tank.x;
  depotDrone.z = tank.z;
  sim.tick = 2;
  updateLogistics(sim, SIM_DT);
  close(depotDrone.hp, 30 + 18 * SIM_DT);
  close(micro.hp, micro.maxHp - 10 + 18 * SIM_DT);
});

test('command speed, armor and single-drone EMP operate independently of repair rate', () => {
  const { sim, spawn, step, rig } = setup();
  const target = spawn('tank', 10);
  target.hp -= 300;
  const lev = spawn('leviathan', -3);
  step(2);
  const d = must(sim.repairDrones[0]);
  close(d.x - rig.x, 1.2);
  sim.damageRepairDrone(d, 100);
  close(d.hp, 120);
  sim.damageRepairDrone(d, 10, null, true);
  close(d.hp, 110);
  lev.empTimer = 1;
  step();
  close(d.x - rig.x, 2.2);
  d.empTimer = 1;
  step(10);
  assert.equal(d.beamActive, false);
  const before = target.hp;
  step();
  close(target.hp - before, 18 * SIM_DT);
  assert.ok(d.hp > 110);
  d.empTimer = 0;
  d.hp = d.maxHp;
  step(12);
  const resumed = target.hp;
  step();
  close(target.hp - resumed, 30 * SIM_DT);
});

test('damaged drone flight survives save, binary snapshot, delta handoff and owner removal', () => {
  const { sim, spawn, step, rig } = setup();
  const tank = spawn('tank', 10);
  sim.damageUnit(tank, 200);
  step(3);
  const d = must(sim.repairDrones[0]);
  sim.damageRepairDrone(d, 6.25);
  const save = sim.serializeState();
  const restored = setup().sim;
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(save))));
  const guest = setup(true).sim;
  const snap = sim.packNetSnapshot();
  const apply = (state: typeof snap) =>
    guest.applyNetSnapshot(must(decodeBinarySnapshot(must(encodeBinarySnapshot(state)))));
  apply(snap);
  const check = (world: Simulation) => {
    const local = must(world.repairDroneById.get(d.id));
    const owner = must(world.unitById.get(rig.id));
    assert.equal(local.ownerUnitId, rig.id);
    assert.equal(local.slotIndex, d.slotIndex);
    assert.equal(local.targetId, d.targetId);
    assert.equal(local.targetKind, d.targetKind);
    assert.equal(local.phase, d.phase);
    assert.equal(local.hp, d.hp);
    assert.equal(local.beamActive, d.beamActive);
    close(local.lockTime!, d.lockTime!);
    close(local.approachDistance!, d.approachDistance!);
    assert.deepEqual(local.recentHullDamage, d.recentHullDamage);
    assert.deepEqual(owner.logisticsSlots, rig.logisticsSlots);
    assert.deepEqual(owner.logisticsCooldown, rig.logisticsCooldown);
    assert.deepEqual(world.unitById.get(tank.id)?.recentHullDamage, tank.recentHullDamage);
  };
  check(restored);
  check(guest);
  for (let i = 0; i < 9; i++) {
    step();
    restored.tick++;
    restored.time += SIM_DT;
    updateLogistics(restored, SIM_DT);
  }
  check(restored);
  const next = reconstructFullNetSnapshot(snap, sim.packNetSnapshot(0, snap));
  const afterLoad = must(restored.repairDroneById.get(d.id));
  close(afterLoad.x, d.x);
  close(afterLoad.y, d.y);
  close(afterLoad.z, d.z);
  apply(next);
  check(guest);
  close(restored.teams[0].alloy, sim.teams[0].alloy);
  sim.killUnit(rig);
  apply(reconstructFullNetSnapshot(next, sim.packNetSnapshot(0, next)));
  assert.equal(guest.repairDroneById.has(d.id), false);
});

test('binary recall clears optional lock fields on an existing drone and checkpoints detect retargeting', () => {
  const { sim, spawn, step } = setup();
  const tank = spawn('tank', 10);
  tank.hp -= 100;
  step(7);
  const guest = setup(true).sim;
  const d = must(sim.repairDrones[0]);
  const apply = () =>
    guest.applyNetSnapshot(must(decodeBinarySnapshot(must(encodeBinarySnapshot(sim.packNetSnapshot())))));
  apply();
  const copy = must(guest.repairDroneById.get(d.id));
  assert.equal(copy.targetId, tank.id);
  const before = computeCheckpointHash(sim);
  d.targetId = undefined;
  assert.notEqual(computeCheckpointHash(sim), before);
  d.targetId = tank.id;
  tank.hp = tank.maxHp;
  step();
  apply();
  assert.equal(guest.repairDroneById.get(d.id), copy);
  assert.equal(copy.phase, 'returning');
  assert.equal(copy.targetId, undefined);
  assert.equal(copy.targetKind, undefined);
  assert.equal(copy.approachDistance, undefined);
});

test('standby never bills Alloy, routine assignments hold, and a burst can preempt them', () => {
  const { sim, spawn, step, rig } = setup();
  const tank = spawn('tank', 1);
  const attackers = Array.from({ length: 3 }, () => spawn('tank', 6, 2));
  for (const enemy of attackers) enemy._engagedTargetId = tank.id;
  step(2);
  assert.equal(sim.repairDrones.length, 1);
  assert.equal(sim.repairDrones[0].beamActive, false);
  assert.equal(sim.teams[0].alloy, 100);
  for (const enemy of attackers) enemy._engagedTargetId = null;
  const others = [spawn('tank', -1), spawn('tank', 2), spawn('tank', -2)];
  for (const unit of others) unit.hp *= 0.67;
  step(2);
  assert.equal(sim.repairDrones.length, 3);
  tank.hp *= 0.43;
  step(2);
  assert.ok(sim.repairDrones.every((d) => d.targetId !== tank.id));
  sim.damageUnit(tank, tank.maxHp * 0.15, null, { bypassArmor: true });
  assert.ok(tank.hp > tank.maxHp * 0.25);
  step(2);
  assert.equal(sim.repairDrones.filter((d) => d.targetId === tank.id).length, 2);
  assert.equal(rig.logisticsCooldown, 0);
});

test('enemy EMP disables surviving drones and support wrecks never trigger offensive Nitro blasts', () => {
  const { sim, spawn, step, rig } = setup();
  const ally = spawn('tank', 1);
  ally.hp -= 300;
  step(2);
  assert.equal(sim._interceptProjectilesInRadius(rig.x, rig.z, 8, 2, 5), 0);
  for (const drone of sim.repairDrones) {
    assert.equal(drone.hp, 84);
    assert.equal(drone.empTimer, 5);
    assert.equal(drone.beamActive, false);
  }
  const hp = ally.hp;
  for (const type of ['leviathan', 'logistics']) {
    const rust = spawn(type, 2, 2);
    rust.scrapTier = 2;
    sim.killUnit(rust);
  }
  assert.equal(ally.hp, hp);
});

test('the same field dispatch occurs on tick two for host, guest commander and spectator views', () => {
  for (const viewer of [0, 1, -1]) {
    const { sim } = setup(false, viewer);
    sim.step();
    const rig = must(sim.spawnUnit(1, 'logistics', 180, 130));
    const tank = must(sim.spawnUnit(1, 'tank', 180, 128));
    rig.x = tank.x = 180;
    rig.z = 130;
    tank.z = 128;
    tank.hp -= 100;
    const hp = tank.hp;
    sim.getTeamFog(1).grid.fill(0);
    sim.step();
    assert.equal(
      sim.repairDrones.filter((d) => d.ownerUnitId === rig.id && d.targetId === tank.id).length,
      2,
      'localTeam ' + viewer
    );
    close(tank.hp - hp, 30 * SIM_DT);
  }
});

test('only patients inside a friendly rig radius retain recent damage, and idle history expires', () => {
  const { sim, spawn, step, rig } = setup();
  const far = spawn('tank', 17);
  const hostile = spawn('tank', 1, 2);
  const near = spawn('tank', 2);
  sim.damageUnit(far, 20);
  sim.damageUnit(hostile, 20);
  sim.damageUnit(near, 20);
  assert.equal(far.recentHullDamage, undefined);
  assert.equal(hostile.recentHullDamage, undefined);
  assert.deepEqual(near.recentHullDamage, [sim.time, 20]);
  step(2);
  const d = must(sim.repairDrones[0]);
  sim.damageRepairDrone(d, 20);
  assert.deepEqual(d.recentHullDamage, [sim.time, 16]);
  d.empTimer = 2;
  step(21);
  assert.equal(d.recentHullDamage, undefined);
  assert.equal(near.recentHullDamage, undefined);
  sim.killUnit(rig);
  sim.damageUnit(near, 30);
  assert.equal(near.recentHullDamage, undefined);
});
