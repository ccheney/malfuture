import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import { Simulation } from '../src/game/simulation.js';
import { BIOME } from '../src/game/mapGen.js';
import { CRYSTAL_STARFIRE, CRYSTAL_VOLTAIC, CRYSTAL_VIRIDIAN } from '../src/game/crystalSim.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';

function newScene(guest = false) {
  return new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false, isNetClient: guest });
}

function pileTotals(sim: Simulation) {
  const cs = sim.crystalSim;
  const totals = [0, 0, 0, 0];
  for (let idx = 0; idx < cs.amount.length; idx++)
    if (cs.loose[idx]) {
      assert.ok(sim._isHarvestableCrystalTile(idx % MAP_SIZE, Math.floor(idx / MAP_SIZE)));
      totals[cs.variant[idx]] += cs.amount[idx];
    }
  return totals.slice(1);
}

test('Harvester wrecks drop physical cargo on pavement, from empty through upgraded capacity', () => {
  for (const load of [0, 1, 11, 26, 41]) {
    const sim = newScene();
    const u = sim.spawnUnit(0, 'harvester', 56, 348)!;
    if (load > 26) u.cargoCapacity = 41;
    u.cargo = load;
    u.cargoValue = load * 50;
    u.cargoVariant = CRYSTAL_VIRIDIAN;
    const cs = sim.crystalSim;
    const before = cs.amount.reduce((a, b) => a + b, 0);
    sim.damageUnit(u, 1e6);
    sim._scrubObstructedCrystals();
    assert.equal(cs.amount.reduce((a, b) => a + b, 0) - before, load);
    assert.deepEqual(pileTotals(sim), [load, 0, 0]);
    assert.equal(
      sim.effects.some((f) => f.type === 'voltaic_burst'),
      load > 0
    );
    assert.equal(sim.effects.find((f) => f.destruction === 'harvester')?.loadFraction, load / u.cargoCapacity);
    const indices = Array.from(cs.activeCrystalTiles!.subarray(0, cs.activeCrystalCount)).filter((i) => cs.loose[i]);
    if (load >= 26) assert.ok(indices.length >= 5);
    let collected = 0;
    for (const i of indices) {
      assert.ok(sim.map.biomes[i] === BIOME.CONCRETE || sim.map.biomes[i] === BIOME.ASPHALT);
      const x = i % MAP_SIZE,
        z = Math.floor(i / MAP_SIZE);
      assert.equal(cs.canTileGrowCrystal(x, z), false);
      collected += cs.harvestTile(x, z, 100).harvested;
      assert.equal(cs.loose[i], 0);
    }
    assert.equal(collected, load);
  }
});

test('Mixed spilled cargo survives a save and a binary snapshot with blocked nearby tiles', () => {
  const host = newScene();
  const u = host.spawnUnit(0, 'harvester', 56, 348)!;
  Object.assign(u, { cargo: 26, cargoVariant: CRYSTAL_STARFIRE, cargoStarfire: 4, cargoVoltaic: 9, cargoViridian: 13 });
  const { tx, tz } = host.map.worldToTile(u.x, u.z);
  host.pathfinder.buildingGrid[tz * MAP_SIZE + tx] = 1;
  const previous = host.packNetSnapshot(0);
  host.damageUnit(u, 1e6);
  host._cleanupDead();
  const expected = [13, 9, 4];
  assert.deepEqual(pileTotals(host), expected);
  assert.equal(host.crystalSim.amount[tz * MAP_SIZE + tx], 0);
  const next = host.packNetSnapshot(0);
  assert.notEqual(next.crystals?.version, previous.crystals?.version);
  const guest = newScene(true);
  guest.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(next)!)!, 100);
  assert.deepEqual(pileTotals(guest), expected);
  const other = newScene();
  assert.equal(other.restoreState(host.serializeState()), true);
  assert.deepEqual(pileTotals(other), expected);
});

test('The killing hit cannot immediately consume spilled Voltaic crystals', () => {
  const sim = newScene();
  const u = sim.spawnUnit(1, 'harvester', 56, 348)!;
  const tank = sim.spawnUnit(0, 'tank', 68, 348)!;
  u.cargo = 23;
  u.cargoVariant = CRYSTAL_VOLTAIC;
  u.cargoVoltaic = 23;
  u.hp = 1;
  sim._fireWeapon(tank, tank.weapon!, u);
  const shot = sim.projectiles[0];
  assert.ok(shot);
  shot.burnsVitrix = true;
  sim._detonateProjectile(shot);
  assert.equal(u.hp, 0);
  assert.deepEqual(pileTotals(sim), [0, 23, 0]);
});
