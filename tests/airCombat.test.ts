import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { resolveBuildingDef, resolveUnitDef, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { placeNearSpawn } from './helpers.js';

function battle(isNetClient = false) {
  return new Simulation({
    mapId: 'rustbasin',
    seed: 556,
    enableAI: false,
    weatherEnabled: false,
    isNetClient,
    playerFaction: 'ironbloom',
    aiFaction: 'chitin',
  });
}

test('Every SAM and interceptor is air-only, while gunships and rocket droids remain dual-purpose', () => {
  for (const faction of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    for (const def of [resolveBuildingDef('sam', faction), resolveUnitDef('interceptor', faction)]) {
      assert.ok(def?.weapon?.airOnly && def.weapon.canHitAir, faction);
    }
    for (const type of ['gunship', 'rocket']) {
      const def = resolveUnitDef(type, faction);
      assert.ok(def?.weapon?.canHitAir && !def.weapon.airOnly);
    }
  }
});

test('A powered battery ignores ground troops, hovercraft and structures, then immediately tracks a flight', () => {
  const sim = battle();
  placeNearSpawn(sim, 0, 'power');
  const sam = placeNearSpawn(sim, 0, 'sam')!;
  assert.ok(sam?.weapon && !sim.teams[0].lowPower);
  const tank = sim.spawnUnit(1, 'tank', sam.x + 6, sam.z)!;
  sim.spawnUnit(1, 'skimmer', sam.x + 7, sam.z);
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  assert.equal(sim._findBestTarget(yard.x, yard.z, 0, 20, sam.weapon), null);
  const initial = sam.turretYaw;
  for (let i = 0; i < 65; i++) sim._updateBuildings(SIM_DT);
  sim._fireWeapon(sam, sam.weapon, tank);
  assert.equal(sam.cooldown, 0);
  assert.equal(sam.turretYaw, initial);
  assert.equal(sim.projectiles.length, 0);
  const air = sim.spawnUnit(1, 'dropship', sam.x + 13, sam.z)!;
  sim._rebuildUnitSpatialGrid();
  air.stealthed = true;
  assert.equal(sim._findBestTarget(sam.x, sam.z, 0, 19, sam.weapon), null);
  air.stealthed = false;
  for (let i = 0; i < 25 && !sim.projectiles.length; i++) sim._updateBuildings(SIM_DT);
  assert.equal(sim.projectiles[0]?.targetId, air.id);
  sim._updateProjectiles(1);
  assert.ok(air.hp < air.maxHp);
  assert.equal(tank.hp, tank.maxHp);
});

test('Aerial splash after save and launcher loss only affects opposing flyers, never the surface below', () => {
  const host = battle();
  const sam = placeNearSpawn(host, 0, 'sam')!;
  sam.furnaceStacks = 2;
  host.teams[0].research.add('upg_voltaic_ammo');
  const yard = host.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const tank = host.spawnUnit(1, 'tank', yard.x, yard.z)!;
  // Put the surfaces beneath the burst even if the spawn pathfinder moved the tank.
  tank.x = yard.x;
  tank.z = yard.z;
  const main = host.spawnUnit(1, 'gunship', yard.x, yard.z)!;
  const wing = host.spawnUnit(1, 'interceptor', yard.x + 0.6, yard.z)!;
  const ally = host.spawnUnit(0, 'dropship', yard.x + 0.5, yard.z)!;
  host._fireWeapon(sam, sam.weapon!, main);
  const shot = host.projectiles[0];
  assert.ok(shot && shot.burnDps);
  host._updateProjectiles(shot.duration * 0.35);
  const sim = battle();
  assert.ok(sim.restoreState(JSON.parse(JSON.stringify(host.serializeState()))));
  const projectile = sim.projectiles[0];
  assert.equal(projectile.attackerType, 'sam');
  sim.buildingById.delete(sam.id);
  const terrain = sim.terrainVersion;
  const tower = sim.buildingById.get(yard.id)!;
  const below = sim.unitById.get(tank.id)!;
  below.x = tower.x;
  below.z = tower.z;
  sim._rebuildUnitSpatialGrid();
  const hp = (id: number) => sim.unitById.get(id)!.hp;
  sim._updateProjectiles(projectile.duration);
  assert.ok(hp(main.id) < main.hp);
  assert.ok(hp(wing.id) < wing.hp);
  assert.equal(hp(ally.id), ally.hp);
  assert.equal(hp(tank.id), tank.hp);
  assert.equal(tower.hp, yard.hp);
  assert.equal(sim.terrainVersion, terrain);
  assert.equal(sim.effects.filter((e) => e.type === 'airburst').length, 1);
  // A pre-change save could contain an in-flight shot aimed directly at the tank.
  sim._detonateProjectile({ ...projectile, targetId: tank.id });
  assert.equal(hp(tank.id), tank.hp);
  assert.equal(sim.terrainVersion, terrain);
});

test('Interceptor searches include a drone touching either range boundary and retain the first tie', () => {
  const sim = battle();
  const tank = sim.spawnUnit(0, 'tank', 80, 90)!;
  sim._ensureUnitRepairDronesDeployed(tank);
  const first = sim.unitRepairDrones[0];
  assert.ok(first);
  first.x = 83;
  first.z = 94;
  first.radius = 0.5;
  const other = { ...first, x: 80, z: 85, id: first.id + 100 };
  sim.unitRepairDrones.splice(1, sim.unitRepairDrones.length, other);
  const weapon = { ...resolveUnitDef('interceptor', 'chitin')!.weapon!, minRange: 5 };
  const search = (max = 4.5) => sim._findBestTarget(80, 90, 1, max, weapon);
  assert.equal(search(4.499), null);
  assert.equal(search(), first);
  first.x = 85.001;
  assert.equal(search(), other);
  other.z = 84.999;
  assert.equal(search(), null);
  first.x = 80;
  assert.equal(search(10), other);
  weapon.minRange = 4;
  assert.equal(search(), first);
});

test('A fighter refuses direct, queued and prop attacks on the ground, but can intercept a repair drone', () => {
  const sim = battle();
  const fighter = sim.spawnUnit(1, 'interceptor', 74, 90)!;
  const tank = sim.spawnUnit(0, 'tank', 80, 90)!;
  const prop = sim.destructibleProps.find((p) => p.state === 'intact')!;
  assert.ok(prop);
  assert.equal(sim.issueAttackProp(fighter.id, prop.propId), false);
  sim.issueAttack(fighter.id, tank.id);
  assert.equal(fighter.attackTargetId, null);
  sim.issueMove(fighter.id, 78, 90);
  sim.issueAttack(fighter.id, tank.id, { queue: true });
  assert.equal(fighter.waypoints?.length ?? 0, 0);
  sim._ensureUnitRepairDronesDeployed(tank);
  const drone = sim._findBestTarget(fighter.x, fighter.z, 1, 15, fighter.weapon);
  assert.ok(drone?.flying && drone.kind === 'unit_repair_drone');
  sim.issueAttack(fighter.id, drone.id);
  assert.equal(fighter.attackTargetId, drone.id);
  sim._fireWeapon(fighter, fighter.weapon!, drone);
  sim._updateProjectiles(1);
  assert.ok(drone.hp < drone.maxHp);
  assert.equal(tank.hp, tank.maxHp);
});

test('Guests replay the launcher, flight, burst and sound cues once without applying a second impact', () => {
  const host = battle(),
    guest = battle(true);
  const sam = placeNearSpawn(host, 0, 'sam')!;
  const gunship = host.spawnUnit(1, 'gunship', sam.x + 11, sam.z)!;
  const fighter = host.spawnUnit(0, 'interceptor', sam.x, sam.z + 2)!;
  const replay = (seq: number, time: number) => {
    const packet = decodeBinarySnapshot(encodeBinarySnapshot(host.packNetSnapshot(seq))!)!;
    guest.applyNetSnapshot(packet, time);
    guest.applyNetSnapshot(packet, time + 1);
    return host._netEventSeq;
  };
  const start = host._netEventSeq;
  host._fireWeapon(sam, sam.weapon!, gunship);
  host._fireWeapon(fighter, fighter.weapon!, gunship);
  host._fireWeapon(gunship, gunship.weapon!, fighter);
  const end = replay(start, 120);
  const sources = ['sam', 'interceptor', 'gunship'];
  assert.deepEqual(
    guest.projectiles.map((p) => p.attackerType),
    sources
  );
  assert.deepEqual(
    guest.effects.filter((e) => e.type === 'muzzle').map((e) => e.projectile),
    sources
  );
  assert.deepEqual(
    guest
      .drainAudioEvents()
      .filter((e) => e.kind === 'weapon')
      .map((e) => e.weaponType),
    sources
  );
  assert.ok(guest.projectiles.every((p) => !p.damage));
  let sawHit = false;
  for (let i = 0; i < 12; i++) {
    guest.stepNetClient(SIM_DT);
    sawHit ||= guest.effects.some((e) => e.type === 'impact' && e.projectile === 'gunship');
  }
  assert.equal(guest.unitById.get(gunship.id)?.hp, gunship.hp);
  assert.ok(sawHit);
  host._updateProjectiles(1);
  replay(end, 795);
  const bursts = guest.effects.filter((e) => e.type === 'airburst');
  assert.equal(bursts.length, 2);
  assert.ok(bursts.every((e) => e.team === 0 && Math.abs(e.y - gunship.y - 0.1) < 0.06));
  assert.equal(guest.drainAudioEvents().filter((e) => e.weaponType === 'airburst').length, 2);
});
