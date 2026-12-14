import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { coreDelayOffer, validDelayPayload, type DelayKind } from '../src/game/coreDelay.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { must, relicsOf, strat, worldMech } from './simBatchHelpers.js';

const options = { mapId: 'rustbasin', seed: 31781, enableAI: false };

function startCountdown() {
  const sim = new Simulation(options);
  const monument = must(placeNearSpawn(sim, 1, 'wonder'));
  const yard = must(sim.buildings.find((b) => b.type === 'yard' && b.team === 0));
  const store = relicsOf(sim);
  Object.assign(sim.teams[1], { credits: 12000, alloy: 5500 });
  const advance = () => sim.executeNetCommand(1, 'advanceWonder', { buildingId: monument.id });
  assert.ok(advance() && advance());
  const clock = strat(sim).wonderVictory;
  clock.timeLeft = 30;
  const bank = (index: number) => {
    const core = store.relics[index];
    Object.assign(core, { x: yard.x, z: yard.z, exposed: true, socketBuildingId: yard.id, socketTeam: 0 });
    return core;
  };
  return { sim, clock, store, bank, monument };
}

function spend(sim: Simulation, kind: DelayKind) {
  const offer = must(coreDelayOffer(sim, 0, kind));
  const order = must(offer.payload);
  assert.equal(sim.executeNetCommand(0, 'sacrificeCore', order), true);
  return order;
}

test('one banked Core buys exactly one minute, removes the bonus and cannot be spent twice', () => {
  const { sim, clock, store, bank } = startCountdown();
  const duration = clock.duration;
  assert.equal(coreDelayOffer(sim, 0, 'wonder')?.payload, null);
  const first = bank(0);
  bank(1);
  assert.equal(store.getTeamBonuses(0).coreCount, 2);
  const order = spend(sim, 'wonder');
  assert.equal(clock.timeLeft, 90);
  assert.equal(clock.duration, duration);
  assert.equal(store.getTeamBonuses(0).coreCount, 1);
  assert.ok(!store.relics.includes(first));
  assert.equal(sim.executeNetCommand(0, 'sacrificeCore', order), false);
  assert.equal(coreDelayOffer(sim, 0, 'wonder')?.remaining, 2);
  assert.equal(store.getTeamCoreCount(0), 1);
  assert.equal(clock.timeLeft, 90);
});

test('a saved three-sacrifice allowance spans different hostile clocks and their restarts', () => {
  const { sim, clock, store, bank } = startCountdown();
  while (store.relics.length < 4) store.spawnRelicAt(100, 100);
  for (let i = 0; i < 4; i++) bank(i);
  const spires = worldMech(sim).sacredVictory;
  Object.assign(spires, { active: true, timeLeft: 12, team: 1, alliance: sim.teams[1].allianceTeam });
  spend(sim, 'sacred');
  spend(sim, 'wonder');
  assert.equal(spires.timeLeft, 72);
  assert.equal(clock.timeLeft, 90);
  const saved = JSON.parse(JSON.stringify(sim.serializeState()));
  const restored = new Simulation(options);
  assert.ok(restored.restoreState(saved));
  assert.equal(coreDelayOffer(restored, 0, 'wonder')?.remaining, 1);
  assert.equal(strat(restored).wonderVictory.timeLeft, 90);
  assert.equal(worldMech(restored).sacredVictory.timeLeft, 72);
  spend(restored, 'wonder');
  const savedAgain = new Simulation(options);
  assert.ok(savedAgain.restoreState(restored.serializeState()));
  const later = worldMech(savedAgain).sacredVictory;
  Object.assign(later, { active: true, timeLeft: 355, team: 1 });
  assert.deepEqual(coreDelayOffer(savedAgain, 0, 'sacred'), { remaining: 0, banked: 1, payload: null });
  const last = must(relicsOf(savedAgain).relics.find((r) => r.socketTeam === 0));
  assert.equal(
    savedAgain.executeNetCommand(0, 'sacrificeCore', { kind: 'sacred', targetTeam: 1, buildingId: 0, coreId: last.id }),
    false
  );
  assert.equal(later.timeLeft, 355);
  assert.equal(relicsOf(savedAgain).getTeamCoreCount(0), 1);
});

test('own, allied, expired, captured or ineligible objectives cannot consume a Core', () => {
  const { sim, clock, store, bank, monument } = startCountdown();
  const core = bank(0);
  const order = must(coreDelayOffer(sim, 0, 'wonder')?.payload);
  const attempt = () => sim.executeNetCommand(0, 'sacrificeCore', order);
  assert.equal(coreDelayOffer(sim, 1, 'wonder'), null);
  assert.equal(coreDelayOffer(sim, -1, 'wonder'), null);
  const isEnemy = sim.isEnemyTeam.bind(sim);
  sim.isEnemyTeam = () => false;
  assert.equal(attempt(), false);
  sim.isEnemyTeam = isEnemy;
  clock.timeLeft = 0;
  assert.equal(attempt(), false);
  clock.timeLeft = 30;
  sim.teams[0].defeated = true;
  assert.equal(attempt(), false);
  sim.teams[0].defeated = false;
  sim.gameOver = true;
  assert.equal(attempt(), false);
  sim.gameOver = false;
  monument.team = 0;
  assert.equal(attempt(), false);
  monument.team = 1;
  core.carrierId = 400;
  assert.equal(attempt(), false);
  core.carrierId = null;
  assert.equal(store.getTeamCoreCount(0), 1);
  assert.equal(store.sacrifices[0], 0);
});

test('a new Core ends Ascendance immediately and that clock never accepts sacrifices', () => {
  const { sim, store, bank } = startCountdown();
  for (let i = 0; i < store.relics.length; i++) bank(i);
  store.update(0.05);
  assert.ok(store.ascendance.active);
  const order = { kind: 'relic', coreId: store.relics[0].id, targetTeam: 0, buildingId: 0 };
  assert.equal(validDelayPayload(order), false);
  assert.equal(sim.executeNetCommand(1, 'sacrificeCore', order), false);
  const extra = must(store.spawnRelicAt(144, 144, { source: 'vault' }));
  assert.equal(extra.socketBuildingId, null);
  assert.equal(store.ascendance.active, false);
  assert.equal(store.ascendance.totalCores, store.relics.length);
  assert.equal(store.ascendance.timeLeft, store.ascendance.duration);
});

test('the neutral Core floor recovers on schedule through a save and a natural drop fills the gap first', () => {
  const { sim, store, bank } = startCountdown();
  assert.equal(store.relics.length, 3);
  const sacrificed = bank(0).id;
  sim.time = 448;
  spend(sim, 'wonder');
  const saved = sim.serializeState();
  const copy = new Simulation(options);
  assert.ok(copy.restoreState(saved));
  const restored = relicsOf(copy);
  assert.equal(restored.replenishAt, 508);
  copy.time = 507.95;
  restored.update(0.05);
  assert.equal(restored.relics.length, 2);
  copy.time = 508;
  restored.update(0.05);
  assert.equal(restored.relics.length, 3);
  assert.equal(restored.replenishAt, 0);
  assert.equal(restored.sacrifices[0], 1);
  assert.equal(restored.getTeamCoreCount(0), 0);
  assert.ok(restored.relics.every((r) => r.id !== sacrificed));
  assert.equal(restored.relics.at(-1)?.source, 'replenishment');
  assert.equal(restored.relics.at(-1)?.socketTeam, -1);
  store.spawnRelicAt(100, 100, { source: 'orbital_crash' });
  sim.time = 509;
  store.update(0.05);
  assert.equal(store.relics.length, 3);
  assert.equal(store.replenishAt, 0);
});
