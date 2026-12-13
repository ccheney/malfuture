import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { BIOME } from '../src/game/mapGen.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { Simulation, type SimProp } from '../src/game/simulation.js';
import {
  stepChitinCombatPassives,
  type FactionMechanicsSimLike,
  type FactionUnitLike,
} from '../src/game/sim/factionMechanics.js';

function pounceUnit(id: number, team: number, x: number, type = 'tank'): FactionUnitLike {
  return { id, team, x, z: 50, hp: 100, maxHp: 100, radius: 0.5, type };
}

function pounceSim(units: FactionUnitLike[]): FactionMechanicsSimLike {
  return {
    units,
    teams: [1, 2, 1].map((allianceTeam, id) => ({ id, allianceTeam, faction: 'chitin', credits: 0 })),
    buildings: [],
  };
}

test('pounce keeps the last equidistant ground enemy across adjacent cells and rebuilds after reinforcement', () => {
  const stalker = pounceUnit(1, 0, 53, 'droid');
  const sim = pounceSim([
    stalker,
    pounceUnit(2, 1, 67),
    pounceUnit(3, 1, 39),
    pounceUnit(4, 2, 50),
    { ...pounceUnit(5, 1, 48), flying: true },
    { ...pounceUnit(6, 1, 45), hp: 0 },
    pounceUnit(7, 1, 52),
  ]);
  stepChitinCombatPassives(sim, 0.05);
  assert.equal(stalker.x, 41);
  assert.equal(stalker.leapCooldown, 8);
  sim.units.push(pounceUnit(8, 1, 48));
  stepChitinCombatPassives(sim, 8);
  assert.equal(stalker.x, 40.35);
  sim.units[2].hp = 0;
  stepChitinCombatPassives(sim, 8);
  assert.equal(stalker.x, 46.65);
});

test('a later opposing pounce sees an earlier leap into range in the same pass', () => {
  const first = pounceUnit(1, 0, 51, 'droid');
  const second = pounceUnit(2, 1, 76, 'droid');
  const sim = pounceSim([first, second, pounceUnit(3, 1, 65)]);
  stepChitinCombatPassives(sim, 0.05);
  assert.equal(first.x, 63);
  assert.equal(second.x, 64.35);
  assert.equal(second.leapCooldown, 8);
});

test('crystal growth keeps overlapping prop footprints and collision tiles through demolition and rewind', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const tx = 42;
  const tz = 30;
  const tile = tz * MAP_SIZE + tx;
  const prop: SimProp = {
    ...sim.destructibleProps[0],
    x: (tx + 0.5) * TILE_SIZE,
    z: (tz + 0.5) * TILE_SIZE,
    radius: TILE_SIZE,
    state: 'intact',
  };
  const first: SimProp = { ...prop, state: 'collapsing' };
  sim.map.props = [first, prop, { ...prop, type: 'skyDrone', x: prop.x + 2 * TILE_SIZE }];
  sim.pathfinder.propGrid.fill(0);
  sim.pathfinder.propGrid[tile + 1] = 1;
  sim._rebuildCrystalObstructGrid();
  const grid = sim.crystalObstructGrid;
  assert.ok(grid);
  const refresh = () => {
    sim._crystalObstructDirty = true;
    sim._ensureCrystalObstructGrid();
    assert.equal(sim.crystalObstructGrid, grid);
    assert.equal(sim._crystalObstructDirty, false);
    return Array.from(grid.subarray(tile, tile + 3));
  };
  assert.deepEqual(refresh(), [1, 1, 0]);
  prop.state = 'destroyed';
  assert.deepEqual(refresh(), [0, 1, 0]);
  sim.pathfinder.propGrid[tile + 1] = 0;
  assert.deepEqual(refresh(), [0, 0, 0]);
  first.state = 'intact';
  first.x += 2 * TILE_SIZE;
  sim._rebuildCrystalObstructGrid();
  assert.deepEqual(refresh(), [0, 0, 1]);
});

test('route smoothing borrows walkability only from the current search, including gates and corner heights', () => {
  const size = MAP_SIZE * MAP_SIZE;
  const heights = new Float32Array(size);
  const biomes = new Uint8Array(size).fill(BIOME.DIRT);
  const pf = new Pathfinder({
    walkGrid: new Uint8Array(size).fill(1),
    heights,
    biomes,
    worldToTile: (tx, tz) => ({ tx, tz }),
    tileToWorld: (x, z) => ({ x, z }),
  });
  const gate = 10 * MAP_SIZE + 12;
  pf.gateTeamGrid[gate] = 1;
  const friendly = { teamAlliance: 1 };
  const hostile = { teamAlliance: 2 };
  const direct = pf.findPath(10, 10, 14, 10, { ...friendly, smooth: false });
  assert.equal(pf._visitStamp[gate], pf._stamp);
  assert.equal(pf.hasLineOfSight(10, 10, 14, 10, hostile), false);
  assert.ok(pf.smoothTilePath(direct, hostile).length > 2);
  assert.ok(pf.findPath(10, 10, 14, 10, hostile).length > 2);
  assert.equal(pf.findPath(10, 10, 14, 10, friendly).length, 2);

  // A tile opened from one edge can remain inaccessible from another.
  heights[gate] = 2;
  heights[gate + MAP_SIZE] = 1;
  pf.invalidateReachabilityCache();
  const path = pf.findPath(10, 10, 14, 10, friendly);
  assert.ok(path.length > 2);
  const raw = pf.findPath(10, 10, 14, 10, { ...friendly, smooth: false });
  assert.deepEqual(path, pf.smoothTilePath(raw, friendly));
  assert.equal(pf.hasLineOfSight(11, 10, 12, 11, friendly), false);
  biomes[gate] = BIOME.RAMP;
  pf.invalidateReachabilityCache();
  assert.equal(pf.hasLineOfSight(11, 10, 12, 11, friendly), true);
});
