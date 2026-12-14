import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SeededRNG } from '../src/engine/math.js';
import { getFactionResearchOrder, resolveUnitDef, SIM_DT } from '../src/game/config.js';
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
