import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SIM_DT, SIM_TICK_HZ } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';

const options = { mapId: 'rustbasin', seed: 1337, enableAI: false, weatherEnabled: false };

function startCollectors() {
  const sim = new Simulation(options);
  const smelter = must(placeNearSpawn(sim, 0, 'extractor'));
  const worker = (type: string) => must(sim.units.find((u) => u.team === 0 && u.type === type));
  return { sim, smelter, crawler: worker('salvager'), harvester: worker('harvester') };
}

test('mixed and queued attack-moves let workers resume collection, including after a save', () => {
  const { sim, crawler, harvester } = startCollectors();
  const guard = must(sim.units.find((u) => u.team === 0 && u.type === 'droid'));
  const ids = [crawler.id, harvester.id, guard.id];
  sim.issueMove(ids, guard.x, guard.z, { attackMove: true });
  sim.issueMove(ids, crawler.x, crawler.z, { attackMove: true, queue: true });
  const restored = new Simulation(options);
  assert.equal(restored.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))), true);
  const salv = must(restored.unitById.get(crawler.id));
  const harv = must(restored.unitById.get(harvester.id));
  assert.equal(salv.waypoints.length, 1);
  restored.step();
  assert.equal(restored.unitById.get(guard.id)?.state, 'ATTACK_MOVE');
  let hauled = false;
  let mined = false;
  for (let i = 0; i < 90 * SIM_TICK_HZ && !(hauled && mined); i++) {
    restored.step();
    if (salv.cargo > 0) hauled = true;
    if (harv.cargo > 0) mined = true;
  }
  assert.ok(hauled && mined, 'both workers should resume collection without another order');
  for (const u of [salv, harv]) {
    assert.equal(u.waypoints.length, 0);
    assert.equal(u.attackMove, false);
  }
});

test('a crawler skips a covered pile, delivers the last partial load and seeks the next field', () => {
  const { sim, crawler, smelter } = startCollectors();
  const [covered, open, next] = sim.scrapFields;
  Object.assign(covered, { x: smelter.x, z: smelter.z, tx: smelter.tx + 1, tz: smelter.tz + 1 });
  const tile = { tx: smelter.tx, tz: smelter.tz + smelter.h + 2 };
  Object.assign(open, tile, sim.map.tileToWorld(tile.tx, tile.tz), { amount: 3 });
  sim.scrapFields = [covered, open, next];
  assert.equal(sim._findBestScrapForSalvager(crawler)?.id, open.id);
  let returned = false;
  for (let i = 0; i < 30 * SIM_TICK_HZ; i++) {
    sim._updateSalvager(crawler, SIM_DT);
    if (crawler.state === 'RETURN_SMELTER' && crawler.cargo === 3) returned = true;
    if (crawler.targetScrapId === next.id) break;
  }
  assert.ok(returned, 'return even when the last scraps fill less than half a load');
  assert.equal(crawler.cargo, 0);
  assert.ok(sim.teams[0].rawScrap > 0);
  assert.equal(open.amount, 0);
  assert.equal(covered.amount, covered.maxAmount);
  assert.equal(crawler.targetScrapId, next.id);
});

test('a Hard commander leaves a crawler on its own gather and delivery loop', () => {
  const sim = new Simulation({ ...options, enableAI: true, difficulty: 'hard' });
  const firstCrawler = () => sim.units.find((u) => u.team === 1 && u.type === 'salvager');
  while (!firstCrawler() && sim.tick < 150 * SIM_TICK_HZ && !sim.gameOver) sim.step();
  const crawler = must(firstCrawler());
  const orders: string[] = [];
  for (const name of ['issueMove', 'issueAttack', 'issueSalvage', 'issueReturnScrap', 'issueReturnCargo'] as const) {
    const original = sim[name].bind(sim);
    Object.assign(sim, {
      [name](ids: number | number[], ...args: unknown[]) {
        if (ids === crawler.id || (Array.isArray(ids) && ids.includes(crawler.id))) orders.push(name);
        return Reflect.apply(original, sim, [ids, ...args]);
      },
    });
  }
  let trips = 0;
  for (let tick = 0; tick < 150 * SIM_TICK_HZ && trips < 3; tick++) {
    const unloading = crawler.state === 'UNLOAD_SCRAP' && crawler.cargo > 0;
    sim.step();
    if (unloading && crawler.cargo === 0) trips++;
  }
  assert.equal(trips, 3);
  assert.deepEqual(orders, []);
});
