import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { TILE_SIZE } from '../src/engine/math.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';

function setup(type: string) {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 31781, enableAI: false, playerFaction: 'ironbloom' });
  const site = must(placeNearSpawn(sim, 0, type));
  site.hp -= 150;
  const hp = site.hp;
  const account = sim.teams[0];
  account.credits = 0;
  account.alloy = 10;
  const worker = () => must(sim.spawnUnit(0, 'engineer', site.x + (site.w * TILE_SIZE) / 2 + 1, site.z));
  const repair = () => sim.executeNetCommand(0, 'repairBuilding', { buildingId: site.id });
  return { sim, site, hp, account, worker, repair };
}

test('Wonder wrench dispatches one free Sapper per call, skips Core carriers and cannot start passive repairs', () => {
  const { sim, site, hp, account, worker, repair } = setup('wonder');
  site.repairing = true;
  sim._updateBuildings(5);
  assert.equal(site.hp, hp);
  assert.equal(site.repairing, false);
  assert.equal(repair(), false);
  const carrier = worker();
  carrier.hasRelicId = 123;
  assert.equal(repair(), false);
  const first = worker(),
    second = worker();
  assert.equal(repair(), true);
  assert.equal(second.state, 'IDLE');
  assert.equal(repair(), true);
  assert.equal(repair(), false);
  sim._updateEngineer(first, 1);
  assert.equal(site.hp, hp + 12);
  sim._updateEngineer(second, 1);
  assert.equal(site.hp, hp + 24);
  assert.ok(Math.abs(account.alloy - 7.6) < 1e-8);
  assert.equal(account.credits, 0);
});

test('a depot drone can restore a Wonder alone at a tenth of normal speed, until its Alloy runs out', () => {
  const { sim, site, hp, account } = setup('wonder');
  const depot = must(placeNearSpawn(sim, 0, 'repairbay'));
  account.lowPower = false;
  depot.droneReserve = 1;
  depot.dispatchCooldown = 0;
  assert.equal(sim._findRepairDroneTarget(depot, null)?.id, site.id);
  sim._updateBuildings(1);
  const drone = must(sim.repairDrones[0]);
  drone.x = site.x;
  drone.z = site.z;
  sim._updateRepairDrones(1);
  assert.ok(Math.abs(site.hp - hp - 4.4) < 1e-8);
  assert.ok(Math.abs(account.alloy - 9.56) < 1e-8);
  account.alloy = 0;
  const before = site.hp;
  sim._updateRepairDrones(1);
  assert.equal(site.hp, before);
  assert.equal(account.credits, 0);
});

test('ordinary wrench and Sapper pause without Alloy and pay only for HP restored', () => {
  const { sim, site, hp, account, worker, repair } = setup('power');
  site.selfRepairCooldown = 20;
  assert.equal(repair(), true);
  sim._updateBuildings(1);
  assert.equal(site.hp, hp + 25);
  assert.equal(account.alloy, 9);
  account.alloy = 0;
  sim._updateBuildings(1);
  assert.equal(site.hp, hp + 25);
  assert.equal(repair(), true);
  const sapper = worker();
  assert.ok(sim.issueEngineerAction([sapper.id], site.id));
  sim._updateEngineer(sapper, 1);
  assert.equal(site.hp, hp + 25);
  account.alloy = 2;
  sim._updateEngineer(sapper, 1);
  assert.equal(site.hp, hp + 70);
  sim._updateEngineer(sapper, 1);
  assert.equal(site.hp, hp + 75);
  assert.equal(account.alloy, 0);
  site.hp = site.maxHp - 1;
  account.alloy = 1;
  sim._updateEngineer(sapper, 1);
  assert.equal(site.hp, site.maxHp);
  assert.equal(account.alloy, 0.96);
  assert.equal(account.credits, 0);
});
