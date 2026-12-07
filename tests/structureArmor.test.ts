import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { BUILDINGS, STRUCTURE_SMALL_ARMS_MULT, UNITS } from '../src/game/config.js';
import { Simulation, type SimBuildingState } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';

function makeSim(): Simulation {
  return new Simulation({ mapId: 'rustbasin', playerFaction: 'rustborn', aiFaction: 'aurelia', enableAI: false });
}

/** Damage one shot of `unitType`'s weapon deals to `b`, through the normal weapon damage path. */
function shotDamage(sim: Simulation, b: SimBuildingState, unitType: string): number {
  const weapon = must(UNITS[unitType].weapon);
  const attacker = must(sim.spawnUnit(1, unitType, b.x + 12, b.z, 0));
  b.hp = b.maxHp;
  sim._applyWeaponDamage(b, weapon.damage, weapon, attacker);
  return b.maxHp - b.hp;
}

test('small arms deal a reduced share to structures; heavy weapons hit in full', () => {
  const sim = makeSim();
  const power = must(placeNearSpawn(sim, 0, 'power'), 'power plant placed');
  const droid = shotDamage(sim, power, 'droid');
  assert.ok(Math.abs(droid - UNITS.droid.weapon!.damage * STRUCTURE_SMALL_ARMS_MULT) < 1e-6, `K-9 shot dealt ${droid}`);
  const tank = shotDamage(sim, power, 'tank');
  assert.ok(Math.abs(tank - UNITS.tank.weapon!.damage) < 1e-6, `tank shot dealt ${tank}`);

  // One K-9 Striker now needs well over a minute to level a power plant.
  const w = UNITS.droid.weapon!;
  const secondsToKill = power.maxHp / ((w.damage * STRUCTURE_SMALL_ARMS_MULT) / w.cooldown);
  assert.ok(secondsToKill > 75, `power plant falls in ${secondsToKill.toFixed(0)}s`);
});

test('walls keep their own armor model', () => {
  const sim = makeSim();
  const wall = must(placeNearSpawn(sim, 0, 'wall'), 'wall placed');
  const droid = shotDamage(sim, wall, 'droid');
  // Tier-1 wall light-hit armor (0.45), not the structure rule on top of it.
  assert.ok(Math.abs(droid - UNITS.droid.weapon!.damage * 0.45) < 1e-6, `K-9 shot on a wall dealt ${droid}`);
  assert.equal(BUILDINGS.wall.hp, 1200, 'wall HP is unchanged');
});
