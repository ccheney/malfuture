import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import {
  BUILDING_ORDER,
  BUILDINGS,
  UNIT_ORDER,
  UNITS,
  FACTION_ORDER,
  FACTIONS,
  FACTION_MECHANICS_CONSTANTS,
  COMBAT_RULES,
  getFactionBuildingOrder,
  getFactionUnitOrder,
  resolveBuildingDef,
  resolveUnitDef,
  type BuildingDef,
  type UnitDef,
} from '../src/game/config.js';
import { readRoster } from '../src/game/data/balance.js';

// The imported JSON is statically checked against the game interfaces. Check ranges and references
// on the base rows and the effective configurations produced by every faction override.
function positive(value: unknown, label: string) {
  assert.ok(typeof value === 'number' && Number.isFinite(value) && value > 0, label);
}
function fraction(value: number, label: string) {
  assert.ok(value >= 0 && value <= 1, label);
}
function validateRosterRow(row: BuildingDef | UnitDef) {
  const { id, weapon } = row;
  positive(row.hp, id + '.hp');
  positive(row.sight, id + '.sight');
  assert.ok(Number.isInteger(row.tier) && row.tier >= 1, id);
  assert.ok(row.cost >= 0 && row.alloyCost >= 0 && row.buildTime >= 0, id);
  for (const prereq of row.prereq) assert.ok(Object.hasOwn(BUILDINGS, prereq), id + ' requires ' + prereq);
  if (weapon) {
    assert.ok(weapon.projectile.length > 0, id);
    positive(weapon.damage, id + '.damage');
    positive(weapon.range, id + '.range');
    positive(weapon.cooldown, id + '.cooldown');
    assert.ok(weapon.speed >= 0 && weapon.splash >= 0, id);
    assert.ok((weapon.minRange ?? 0) >= 0 && (weapon.minRange ?? 0) < weapon.range, id);
    if (weapon.airOnly) assert.ok(weapon.canHitAir, id);
    for (const [key, value] of Object.entries(weapon)) {
      if (key.startsWith('bonusVs') || key.endsWith('Mult')) positive(value, id + '.' + key);
    }
  }
  if ('popCost' in row) {
    positive(row.radius, id + '.radius');
    positive(row.speed, id + '.speed');
    fraction(row.radResist, id + '.radResist');
    assert.ok(row.popCost >= 0 && Number.isInteger(row.popCost * 2), id);
    for (const trainer of [row.trainer, row.trainedAt]) if (trainer) assert.ok(Object.hasOwn(BUILDINGS, trainer), id);
  } else {
    for (const size of [row.w, row.h]) assert.ok(Number.isInteger(size) && size > 0, id);
  }
  if (row.droneMax) {
    assert.ok((row.droneSortieSize ?? 0) <= row.droneMax, id);
    fraction(row.droneLossMin ?? 0, id + '.droneLossMin');
    fraction(row.droneLossMax ?? 0, id + '.droneLossMax');
    assert.ok((row.droneLossMax ?? 0) >= (row.droneLossMin ?? 0), id);
  }
}

test('balance tables cover each roster and every faction override resolves to a valid loadout', () => {
  assert.deepEqual(Object.keys(UNITS).sort(), [...UNIT_ORDER].sort());
  assert.deepEqual(Object.keys(BUILDINGS).sort(), ['yard', ...BUILDING_ORDER].sort());
  assert.deepEqual(Object.keys(FACTIONS).sort(), [...FACTION_ORDER].sort());
  assert.deepEqual(Object.keys(FACTION_MECHANICS_CONSTANTS).sort(), [...FACTION_ORDER].sort());
  for (const row of [...Object.values(UNITS), ...Object.values(BUILDINGS)]) {
    validateRosterRow(row);
    for (const faction of FACTION_ORDER) {
      const resolved = 'popCost' in row ? resolveUnitDef(row.id, faction) : resolveBuildingDef(row.id, faction);
      if (row.allowedFactions) {
        const roster = 'popCost' in row ? getFactionUnitOrder(faction) : getFactionBuildingOrder(faction);
        assert.equal(roster.includes(row.id), row.allowedFactions.includes(faction));
      }
      assert.ok(resolved);
      validateRosterRow(resolved);
    }
  }
});

test('faction modifiers, mechanic references, combat factors and probability ranges are valid', () => {
  for (const id of FACTION_ORDER) {
    const def = FACTIONS[id];
    assert.equal(def.id, id);
    assert.ok(def.vitrixRegen >= 0);
    for (const [key, value] of Object.entries(def)) if (key.endsWith('Mult')) positive(value, id + '.' + key);
    const mechanics = FACTION_MECHANICS_CONSTANTS[id];
    assert.ok(Object.isFrozen(mechanics));
    for (const [key, value] of Object.entries(mechanics)) {
      const path = id + '.' + key;
      if (Array.isArray(value)) {
        assert.equal(new Set(value).size, value.length, path);
        for (const name of value) assert.ok(Object.hasOwn(UNITS, name) || Object.hasOwn(BUILDINGS, name), path);
      } else if (key === 'cultivationRadiiTiles') {
        for (const [name, radius] of Object.entries(value)) {
          assert.ok(Object.hasOwn(UNITS, name) || Object.hasOwn(BUILDINGS, name), path);
          positive(radius, path);
        }
      } else {
        assert.ok(typeof value === 'number', path);
        if (key.endsWith('DotThreshold')) assert.ok(Math.abs(value) <= 1, path);
        else if (key.endsWith('Frac') || key.endsWith('Fraction')) fraction(value, path);
        else positive(value, path);
      }
    }
  }
  for (const [section, rules] of Object.entries(COMBAT_RULES)) {
    assert.ok(Object.isFrozen(rules));
    for (const [key, value] of Object.entries(rules)) positive(value, section + '.' + key);
  }
  fraction(COMBAT_RULES.splash.unitFalloff, 'unit splash');
  fraction(COMBAT_RULES.splash.garrisonFalloff, 'garrison splash');
  fraction(COMBAT_RULES.movement.minCraterSpeedMult, 'minimum crater speed');
  assert.ok(FACTION_MECHANICS_CONSTANTS.ironbloom.citadelWallCoverMult <= COMBAT_RULES.wall.coverMult);
  assert.ok(COMBAT_RULES.wall.tier3Mult <= COMBAT_RULES.wall.tier2Mult);
});

test('the balance loader refuses mismatched IDs, unknown factions and invalid overrides', () => {
  const droid = UNITS.droid;
  assert.throws(() => readRoster<UnitDef>({ typo: droid }, FACTIONS), /Mismatched roster id/);
  assert.throws(
    () => readRoster<UnitDef>({ droid: { ...droid, allowedFactions: ['typo'] } }, FACTIONS),
    /Unknown faction/
  );
  const factionOverrides = { ...droid.factionOverrides, typo: { cost: 1 } };
  assert.throws(() => readRoster<UnitDef>({ droid: { ...droid, factionOverrides } }, FACTIONS), /Unknown faction/);
});
