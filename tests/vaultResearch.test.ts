import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SeededRNG, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { getFactionResearchOrder, resolveUnitDef, SIM_DT } from '../src/game/config.js';
import { reconstructFullNetSnapshot, type NetDeltaSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { cachesOf } from './simBatchHelpers.js';

const config = { mapId: 'shattered_causeway', seed: 777, enableAI: false };

function openTechVault(sim: Simulation) {
  const caches = cachesOf(sim);
  const vault = caches.vaults[0];
  assert.ok(vault);
  vault.rewardType = 'tech';
  for (const guardId of vault.guardIds) caches.damageNeutralEntity(guardId, 9999, { team: 0 });
  assert.ok(vault.unlocked);
  assert.ok(sim.spawnUnit(0, 'scout', vault.x, vault.z));
  return vault;
}

test('a vault discovery upgrades an existing tank immediately and survives save and guest updates', () => {
  const host = new Simulation({ ...config, playerFaction: 'ironbloom' });
  const tank = host.spawnUnit(0, 'tank', 60, 60)!;
  tank.hp -= 25;
  const before = tank.maxHp;
  const vault = openTechVault(host);
  const guest = new Simulation({ ...config, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(host.packNetSnapshot(0)));
  assert.equal(guest.unitById.get(tank.id)?.maxHp, before);

  // The first draw from this seed selects Composite Chassis in Ironbloom's catalog.
  host.rng = new SeededRNG(18);
  const credits = host.teams[0].credits;
  cachesOf(host).update(SIM_DT);
  assert.equal(vault.crackedByTeam, 0);
  assert.deepEqual([...host.teams[0].research], ['upg_armor_hp']);
  assert.equal(host.teams[0].credits, credits);
  const baseHp = resolveUnitDef('tank', host.teams[0].faction)!.hp;
  assert.equal(tank.maxHp, Math.round(baseHp * host.getFaction(0).hpMult * 1.2));
  assert.equal(tank.hp, tank.maxHp - 25);

  const restored = new Simulation(config);
  assert.ok(restored.restoreState(host.serializeState()));
  assert.ok(guest.applyNetSnapshot(host.packNetSnapshot(0)));
  for (const copy of [restored, guest]) {
    assert.ok(copy.teams[0].research.has('upg_armor_hp'));
    assert.equal(copy.unitById.get(tank.id)?.maxHp, tank.maxHp);
    assert.equal(copy.unitById.get(tank.id)?.hp, tank.hp);
    assert.ok(cachesOf(copy).vaults.find((v) => v.id === vault.id)?.cracked);
  }
});

test('tech vaults fall back to supplies when only a paid project and a faction-exclusive tech remain', () => {
  const sim = new Simulation({ ...config, playerFaction: 'glassbone' });
  const team = sim.teams[0];
  const vault = openTechVault(sim);
  assert.ok(placeNearSpawn(sim, 0, 'droidbay'));
  assert.ok(sim.queueResearch(0, 'upg_rad_shield'));
  for (const id of getFactionResearchOrder(team.faction)) {
    if (id !== 'upg_rad_shield') team.research.add(id);
  }
  const credits = team.credits;
  sim.step(SIM_DT);
  assert.equal(vault.crackedByTeam, 0);
  assert.ok(team.credits >= credits + 1000);
  assert.ok(!team.research.has('upg_wall_t3'));
  assert.ok(!team.research.has('upg_rad_shield'));
  assert.equal(team.queues.research[0]?.id, 'upg_rad_shield');
});

test('paid projects and a later vault refresh existing guest workers and sight before fog updates', () => {
  const host = new Simulation({ ...config, playerFaction: 'ironbloom' });
  const guest = new Simulation({ ...config, isNetClient: true });
  for (const type of ['power', 'power', 'droidbay', 'radar', 'extractor']) assert.ok(placeNearSpawn(host, 0, type));
  for (const satellite of host.orbitalSats) satellite.active = false;
  const scout = host.spawnUnit(0, 'scout', WORLD_SIZE / 2, WORLD_SIZE / 2)!;
  const harvester = host.units.find((u) => u.team === 0 && u.type === 'harvester')!;
  const salvager = host.units.find((u) => u.team === 0 && u.type === 'salvager')!;
  const droid = host.units.find((u) => u.team === 0 && u.type === 'droid')!;
  const yard = host.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  const enemy = host.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const probeX = Math.floor(scout.x / TILE_SIZE) + scout.sight + 2;
  const probeZ = Math.floor(scout.z / TILE_SIZE);
  const baseline = host.packNetSnapshot(0);
  assert.ok(guest.applyNetSnapshot(baseline));
  const guestWorker = guest.unitById.get(harvester.id)!;
  const guestScout = guest.unitById.get(scout.id)!;
  const guestYard = guest.buildingById.get(yard.id)!;
  const baseCapacity = guestWorker.cargoCapacity;
  const baseSight = guestScout.sight;
  const yardSight = guestYard.sight;
  assert.equal(guest.fog.isVisible?.(probeX, probeZ), false);
  guest._applyResearchBonuses = () => assert.fail('a guest cannot replay host completion actions');

  for (const id of ['upg_harv_boost', 'upg_rad_shield', 'upg_sensors']) {
    host.depositCredits(0, 1000);
    host.depositAlloy(0, 300);
    assert.ok(host.queueResearch(0, id));
    host._updateProduction(60);
    assert.ok(host.teams[0].research.has(id));
  }
  // Simulate temporary HP values that differ from the unit definition.
  scout.maxHp += 55;
  scout.hp -= 40;
  const delta = host.packNetSnapshot(baseline.eventSeq, baseline) as NetDeltaSnapshot;
  assert.ok(delta.delta);
  assert.ok(guest.applyNetSnapshot(reconstructFullNetSnapshot(baseline, delta)));
  assert.equal(guest.unitById.get(harvester.id), guestWorker);
  assert.equal(guestWorker.cargoCapacity, baseCapacity + 15);
  assert.equal(guestWorker.harvestRate, harvester.harvestRate);
  assert.equal(guestScout.sight, baseSight + 3);
  assert.equal(guestYard.sight, yardSight + 3);
  assert.equal(guestScout.hp, scout.hp);
  assert.equal(guestScout.maxHp, scout.maxHp);
  assert.equal(guest.fog.isVisible?.(probeX, probeZ), true);
  assert.equal(guest.fog.isVisible?.(enemy.tx, enemy.tz), false);

  // This seed picks satellite optics from the remaining faction catalog.
  openTechVault(host);
  host.rng = new SeededRNG(1);
  cachesOf(host).update(SIM_DT);
  assert.ok(host.teams[0].research.has('upg_sat_optics'));
  const full = host.packNetSnapshot(0);
  assert.ok(guest.applyNetSnapshot(full));
  assert.ok(guest.applyNetSnapshot(full));
  const restored = new Simulation(config);
  assert.ok(restored.restoreState(host.serializeState()));
  for (const copy of [host, guest, restored]) {
    assert.equal(copy.unitById.get(scout.id)?.sight, baseSight + 7);
    assert.equal(copy.buildingById.get(yard.id)?.sight, yardSight + 7);
    assert.equal(copy.buildingById.get(enemy.id)?.sight, enemy.sight);
    assert.equal(copy.unitById.get(droid.id)?.radResist, 0.75);
    assert.equal(copy.unitById.get(harvester.id)?.cargoCapacity, baseCapacity + 15);
    const crawler = copy.unitById.get(salvager.id)!;
    assert.equal(crawler.cargoCapacity, salvager.cargoCapacity);
    assert.equal(crawler.cargoCapacity, salvager.cargoCapacity);
    assert.equal(crawler.harvestRate, salvager.harvestRate);
  }
  assert.ok(guest.applyNetSnapshot(baseline));
  assert.equal(guestWorker.cargoCapacity, baseCapacity);
  assert.equal(guestScout.sight, baseSight);
  assert.equal(guestYard.sight, yardSight);
  assert.equal(guest.fog.isVisible?.(probeX, probeZ), false);
});
