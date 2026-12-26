import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { TILE_SIZE } from '../src/engine/math.js';
import { hasWonderCrew } from '../src/game/sim/structureRepair.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { connectGuestSimulation, fogOf, must, strat } from './simBatchHelpers.js';

function match(isNetClient = false) {
  return new Simulation({
    mapId: 'hex_crossing',
    seed: 7170,
    enableAI: false,
    isNetClient,
    localTeam: isNetClient ? 1 : 0,
    slots: ['ironbloom', 'chitin', 'aurelia'].map((faction, i) => ({ faction, isHuman: true, allianceTeam: i + 1 })),
  });
}

function workshop(sim: Simulation, team: number) {
  const wonder = must(placeNearSpawn(sim, team, 'wonder'));
  wonder.hp -= 300;
  const x = wonder.x + (wonder.w * TILE_SIZE) / 2 + 1;
  const sapper = must(sim.spawnUnit(team, 'engineer', x, wonder.z));
  sim.teams[team].alloy = 500;
  return { wonder, sapper };
}

test('a guest sees a Wonder repair start, change buildings and stop across real command and snapshot deltas', async () => {
  const sim = match();
  const client = match(true);
  const { wonder, sapper } = workshop(sim, 1);
  const { host, guest, sync } = connectGuestSimulation(sim, client);
  const copy = must(client.unitById.get(sapper.id));
  const target = must(client.buildingById.get(wonder.id));
  assert.equal(hasWonderCrew(client, target), false);
  const ack = await guest.sendCommandAwaitAck('repairBuilding', { buildingId: wonder.id });
  assert.equal(ack.status, 'applied');
  assert.equal(sapper.engineerTargetId, wonder.id);
  assert.equal(copy.engineerTargetId, null, 'the guest waits for the authoritative order');
  sync();
  assert.equal(host.stats.deltasSent, 1);
  assert.equal(copy.engineerTargetId, wonder.id);
  assert.equal(hasWonderCrew(client, target), true);
  const saved = JSON.stringify(sim.serializeState());
  const before = wonder.hp;
  const funds = sim.teams[1].alloy;
  for (let i = 0; i < 12; i++) sim.step();
  assert.ok(wonder.hp > before && sim.teams[1].alloy < funds);
  sync();
  assert.equal(target.hp, Math.round(wonder.hp));
  assert.equal(client.teams[1].alloy, Math.round(sim.teams[1].alloy));

  const yard = must(sim.buildings.find((b) => b.type === 'yard' && b.team === 1));
  const unitIds = [sapper.id];
  const queued = await guest.sendCommandAwaitAck('attackTarget', { unitIds, targetId: yard.id, queue: true });
  assert.equal(queued.status, 'applied');
  sync();
  assert.equal(copy.engineerTargetId, wonder.id, 'queued repairs wait their turn');
  wonder.hp = wonder.maxHp;
  sim.step();
  sync();
  assert.equal(copy.state, 'ENGINEER_ACTION');
  assert.equal(copy.engineerTargetId, yard.id);
  assert.equal(hasWonderCrew(client, target), false, 'being close to the Wonder is insufficient');
  assert.equal((await guest.sendCommandAwaitAck('stop', { unitIds })).status, 'applied');
  sync();
  assert.equal(copy.engineerTargetId, null);

  const resumed = match();
  assert.ok(resumed.restoreState(JSON.parse(saved)));
  assert.equal(resumed.unitById.get(sapper.id)?.engineerTargetId, wonder.id);
  assert.ok(client.applyNetSnapshot(resumed.packNetSnapshot()));
  assert.equal(copy.engineerTargetId, wonder.id, 'a full snapshot restores the saved assignment');
});

test('shared snapshots resolve only allied repair crews, even when a stance changes without a new order', () => {
  const sim = match();
  const client = match(true);
  const { wonder, sapper } = workshop(sim, 0);
  assert.ok(sim.issueEngineerAction([sapper.id], wonder.id));
  const { sync } = connectGuestSimulation(sim, client);
  assert.equal(fogOf(client).isWorldVisible(wonder.x, wonder.z), false);
  assert.equal(client.unitById.has(sapper.id), false);
  assert.equal(client.buildingById.has(wonder.id), false);

  assert.ok(strat(sim).setDiplomacy(0, 1, 'ally', { force: true }));
  sync();
  const remote = must(client.unitById.get(sapper.id));
  const site = must(client.buildingById.get(wonder.id));
  assert.equal(remote.engineerTargetId, wonder.id);
  assert.equal(hasWonderCrew(client, site), true);

  assert.ok(strat(sim).setDiplomacy(0, 1, 'war', { force: true }));
  sync();
  assert.equal(client.unitById.has(sapper.id), false);
  assert.equal(client.buildingById.has(wonder.id), false);
  assert.equal(hasWonderCrew(client, site), false);
});
