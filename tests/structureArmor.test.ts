import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  BUILDINGS,
  STRUCTURE_BREACHER_MULT,
  STRUCTURE_DIRECT_ARMOR_MULT,
  STRUCTURE_ROCKET_MULT,
  STRUCTURE_SMALL_ARMS_MULT,
  UNITS,
} from '../src/game/config.js';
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

test('4-tier structural armor matrix: light 0.25x, rocket 0.35x, direct armor 0.55x, breacher 0.85x, siege 1.75x', () => {
  const sim = makeSim();
  const power = must(placeNearSpawn(sim, 0, 'power'), 'power plant placed');

  // Tier 1: light / small arms (tracer, skimmer) -> 0.25x
  const droid = shotDamage(sim, power, 'droid');
  assert.ok(
    Math.abs(droid - UNITS.droid.weapon!.damage * STRUCTURE_SMALL_ARMS_MULT) < 1e-6,
    `droid shot dealt ${droid}`
  );
  const skimmer = shotDamage(sim, power, 'skimmer');
  assert.ok(
    Math.abs(skimmer - UNITS.skimmer.weapon!.damage * STRUCTURE_SMALL_ARMS_MULT) < 1e-6,
    `skimmer shot dealt ${skimmer}`
  );

  // Tier 2: droid rockets -> 0.35x
  const rocket = shotDamage(sim, power, 'rocket');
  assert.ok(
    Math.abs(rocket - UNITS.rocket.weapon!.damage * STRUCTURE_ROCKET_MULT) < 1e-6,
    `rocket shot dealt ${rocket}`
  );

  // Tier 3: direct armor (tank shell, railgun) -> 0.55x (railgun has NO bonusVsBuilding)
  const tank = shotDamage(sim, power, 'tank');
  assert.ok(Math.abs(tank - UNITS.tank.weapon!.damage * STRUCTURE_DIRECT_ARMOR_MULT) < 1e-6, `tank shot dealt ${tank}`);
  assert.equal(UNITS.railgun.weapon!.bonusVsBuilding, undefined, 'railgun must not have bonusVsBuilding');
  const railgun = shotDamage(sim, power, 'railgun');
  assert.ok(
    Math.abs(railgun - UNITS.railgun.weapon!.damage * STRUCTURE_DIRECT_ARMOR_MULT) < 1e-6,
    `railgun shot dealt ${railgun}`
  );

  // Breacher (flamer): 0.85x structural armor * 1.35x bonusVsBuilding
  const flamer = shotDamage(sim, power, 'flamer');
  const expectedFlamer = UNITS.flamer.weapon!.damage * UNITS.flamer.weapon!.bonusVsBuilding! * STRUCTURE_BREACHER_MULT;
  assert.ok(Math.abs(flamer - expectedFlamer) < 1e-6, `flamer shot dealt ${flamer}, expected ${expectedFlamer}`);

  // Tier 4: true siege (mortar / siege unit) -> 1.0x structural armor * 1.75x bonusVsBuilding
  const siege = shotDamage(sim, power, 'siege');
  const expectedSiege = UNITS.siege.weapon!.damage * UNITS.siege.weapon!.bonusVsBuilding!;
  assert.equal(UNITS.siege.weapon!.bonusVsBuilding, 1.75);
  assert.ok(Math.abs(siege - expectedSiege) < 1e-6, `siege shot dealt ${siege}, expected ${expectedSiege}`);

  // One K-9 Striker needs well over two minutes to level a power plant.
  const w = UNITS.droid.weapon!;
  const secondsToKill = power.maxHp / ((w.damage * STRUCTURE_SMALL_ARMS_MULT) / w.cooldown);
  assert.ok(secondsToKill > 120, `power plant falls in ${secondsToKill.toFixed(0)}s`);
});

test('walls use 2000 HP and tiered wall armor: light 0.25x, direct/railgun 0.55x, true siege 1.25x', () => {
  const sim = makeSim();
  const wall = must(placeNearSpawn(sim, 0, 'wall'), 'wall placed');
  assert.equal(BUILDINGS.wall.hp, 2000, 'wall HP is 2000');

  // Light hits (droid tracer, skimmer) -> 0.25x
  const droid = shotDamage(sim, wall, 'droid');
  assert.ok(Math.abs(droid - UNITS.droid.weapon!.damage * 0.25) < 1e-6, `droid shot on wall dealt ${droid}`);
  const skimmer = shotDamage(sim, wall, 'skimmer');
  assert.ok(Math.abs(skimmer - UNITS.skimmer.weapon!.damage * 0.25) < 1e-6, `skimmer shot on wall dealt ${skimmer}`);

  // Medium direct hits (tank shell AND railgun) -> 0.55x (railgun must NOT get wall siege bonus!)
  const tank = shotDamage(sim, wall, 'tank');
  assert.ok(Math.abs(tank - UNITS.tank.weapon!.damage * 0.55) < 1e-6, `tank shot on wall dealt ${tank}`);
  const railgun = shotDamage(sim, wall, 'railgun');
  assert.ok(
    Math.abs(railgun - UNITS.railgun.weapon!.damage * 0.55) < 1e-6,
    `railgun shot on wall dealt ${railgun} (must be 0.55x, not siege)`
  );

  // True siege (siege walker mortar) -> 1.75x bonusVsBuilding * 1.25x wall siege
  const siege = shotDamage(sim, wall, 'siege');
  const expectedSiege = UNITS.siege.weapon!.damage * UNITS.siege.weapon!.bonusVsBuilding! * 1.25;
  assert.ok(Math.abs(siege - expectedSiege) < 1e-6, `siege shot on wall dealt ${siege}, expected ${expectedSiege}`);
});
