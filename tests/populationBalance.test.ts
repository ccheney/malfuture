import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { UNITS, UNIT_ORDER, FACTION_ORDER, resolveUnitDef } from '../src/game/config.js';
import { placeNearSpawn } from './helpers.js';
import { must, connectGuestSimulation } from './simBatchHelpers.js';
import { capacityLimit, yardCapacity } from '../src/game/sim/population.js';

test('Yard previews use the leading tier, extra completed sites and the mode limit', () => {
  const yard = { type: 'yard', team: 0, hp: 1500 };
  const bases = [
    { ...yard, id: 1, yardTier: 1 },
    { ...yard, id: 2, yardTier: 3 },
    { ...yard, id: 3, yardTier: 4, packing: true },
    { ...yard, id: 4, yardTier: 4, team: 1 },
    { ...yard, id: 5, yardTier: 1, buildProgress: 0.85 },
  ];
  assert.equal(yardCapacity(bases, 0), 230);
  assert.equal(yardCapacity(bases, 0, 1), 230);
  assert.equal(yardCapacity(bases, 0, 2), 310);
  assert.equal(capacityLimit(1), 280);
  assert.equal(capacityLimit(2), 310);
  assert.equal(capacityLimit(), 340);
});

test('each faction uses the same half-slot scale, including workers, attack vehicles and unarmed support', () => {
  const expected: Record<string, number> = {
    droid: 1,
    rocket: 1,
    engineer: 1,
    purge: 1,
    harvester: 0.5,
    salvager: 0.5,
    mcv: 1,
    scout: 1,
    flamer: 2,
    tank: 2.5,
    siege: 3,
    railgun: 3,
    swarmer: 2.5,
    logistics: 2,
    empwalker: 2,
    gunship: 2.5,
    interceptor: 1.5,
    dropship: 2,
    towrig: 1.5,
    skimmer: 2,
    leviathan: 12,
  };
  assert.deepEqual(Object.keys(expected).sort(), UNIT_ORDER.slice().sort());
  for (const type of UNIT_ORDER) {
    assert.equal(UNITS[type].popCost, expected[type], type);
    for (const faction of FACTION_ORDER) {
      const def = resolveUnitDef(type, faction);
      if (def) assert.equal(def.popCost, expected[type], faction + ' ' + type);
    }
  }
});

test('a final half slot fits a worker but cannot be spent twice, even on a guest or after a load', () => {
  const opts = { mapId: 'rustbasin', enableAI: false, seed: 170 };
  const sim = new Simulation(opts);
  // Only a player's own (or allied) roster and queue are visible on the wire.
  const team = 1;
  const ts = sim.teams[team];
  const yard = must(sim.buildings.find((b) => b.type === 'yard' && b.team === team));
  for (const type of ['power', 'power', 'factory']) assert.ok(placeNearSpawn(sim, team, type));
  ts.credits = 40000;
  ts.alloy = 9000;
  const spawn = (type: string) => must(sim.spawnUnit(team, type, yard.x + 7, yard.z));
  const usage = () => sim.getPopUsage(team);
  while (usage().cap - usage().used >= 3) spawn('tank');
  while (usage().cap - usage().used >= 1) spawn('harvester');
  assert.equal(usage().used, 74.5);
  assert.equal(sim.queueProduction(team, 'vehicle', 'scout'), false);
  assert.ok(sim.queueProduction(team, 'vehicle', 'harvester'));
  assert.equal(usage().queued, 0.5);
  assert.equal(sim.queueProduction(team, 'vehicle', 'harvester'), false);
  const copy = new Simulation(opts);
  copy.restoreState(JSON.parse(JSON.stringify(sim.serializeState())));
  const guest = new Simulation({ ...opts, localTeam: team, isNetClient: true });
  const { sync } = connectGuestSimulation(sim, guest);
  for (const other of [copy, guest]) assert.deepEqual(other.getPopUsage(team), usage());
  sim._updateProduction(120);
  sync();
  assert.equal(usage().queued, 0);
  assert.equal(usage().used, 75);
  assert.deepEqual(guest.getPopUsage(team), usage());
});
