import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { BUILDINGS, UNITS } from '../src/game/config.js';
import { updateUpkeep, upkeepFactor } from '../src/game/sim/upkeep.js';
import { Simulation } from '../src/game/simulation.js';

function match() {
  return new Simulation({ mapId: 'rustbasin', seed: 31781, enableAI: false });
}

test('all live field, transport and garrison assets have upkeep for both human and AI teams', () => {
  const sim = match();
  const bill = (n: number) => Math.max(0.25, n / 500);
  sim.units.length = sim.buildings.length = 0;
  for (const team of [0, 1]) {
    const asset = { team, hp: 1 };
    sim.buildings.push(
      ...(Object.keys(BUILDINGS).map((type) => ({
        ...asset,
        type,
        poweredOff: true,
        buildProgress: 0.3,
      })) as typeof sim.buildings)
    );
    sim.units.push(...(Object.keys(UNITS).map((type) => ({ ...asset, type })) as typeof sim.units));
    sim.units.push({ ...asset, type: 'tank', isDecoy: true } as (typeof sim.units)[number]);
    sim.units.push({ ...asset, type: 'tank', hp: 0 } as (typeof sim.units)[number]);
    const unit = sim.units.find((u) => u.team === team)!;
    Object.assign(unit, { passengers: [{ ...asset, type: 'engineer' }] });
    sim.worldMechanics!.garrisons.push({
      owner: team,
      occupants: [{ ...asset, type: 'droid' }],
    } as (typeof sim.worldMechanics.garrisons)[number]);
    sim.teams[team].credits = 1500;
  }
  sim.time = 60;
  updateUpkeep(sim, 60);
  const cost =
    Object.values(BUILDINGS).reduce((s, b) => s + bill(b.cost), 0) +
    Object.values(UNITS).reduce((s, u) => s + bill(u.cost), 0) +
    bill(UNITS.engineer.cost) +
    bill(UNITS.droid.cost);
  for (const t of sim.teams) {
    assert.ok(Math.abs(t.upkeepPerMinute - cost) < 1e-7);
    assert.ok(Math.abs(t.credits - 1500 + cost) < 1e-7);
    assert.equal(t.upkeepShortfallSec, 0);
  }
});

test('missed payments have a grace period, gradual cap, no debt and faster recovery', () => {
  const sim = match();
  const t = sim.teams[0];
  t.credits = 0;
  function advance(dt: number) {
    sim.time += dt;
    updateUpkeep(sim, dt);
    return upkeepFactor(t.upkeepShortfallSec);
  }
  assert.equal(advance(30), 1);
  assert.equal(advance(60), 0.9);
  assert.equal(advance(1000), 0.8);
  assert.equal(t.credits, 0);
  t.credits = t.upkeepPerMinute / 120;
  advance(1);
  assert.equal(t.credits, 0);
  assert.equal(t.upkeepShortfallSec, 149);
  t.credits = 500;
  assert.equal(advance(40), 1);
  advance(10);
  assert.equal(t.upkeepShortfallSec, 0);
});

test('unpaid units move and cycle fire more slowly without taking damage', () => {
  const sim = match();
  const u = sim.units.find((u) => u.team === 0)!;
  u.flying = true;
  const { hp, x, z } = u;
  function run(seconds: number) {
    sim.teams[0].upkeepShortfallSec = seconds;
    Object.assign(u, { x, z, path: [{ x: x + 12, z }] });
    sim._followPath(u, 0.05);
    const moved = u.x - x;
    u.cooldown = 2;
    sim._updateUnits(0.05);
    assert.equal(u.hp, hp);
    return [moved, 2 - u.cooldown];
  }
  const paid = run(0),
    slow = run(150);
  for (let i = 0; i < 2; i++) {
    assert.ok(paid[i] > 0);
    assert.ok(Math.abs(slow[i] / paid[i] - 0.8) < 1e-7);
  }
});
