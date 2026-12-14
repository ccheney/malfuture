import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SandboxWorld } from '../src/dev/sandbox/world.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { BUILDINGS, FACTION_ORDER, RESEARCH, UNITS } from '../src/game/config.js';
import { FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { Simulation } from '../src/game/simulation.js';

test('sandbox keeps every faction playable on a two-pad map without changing skirmish rules', () => {
  const world = new SandboxWorld('rustbasin');
  assert.equal(world.map.spawns.length, 2);
  assert.deepEqual(
    world.teams.map((t) => t.faction),
    FACTION_ORDER
  );
  assert.equal(world.aiControllers.length, 0);
  assert.equal(world.units.length + world.buildings.length, 0);
  for (const team of world.teams) {
    world.control(team.id);
    world.step();
    world.updateTeamFog(0);
    assert.equal(world.gameOver, false);
    assert.equal(world.playerTeam, team.id);
    assert.ok(world.fog.grid.every((v) => v === FOG_VISIBLE));
    assert.deepEqual(team.research, new Set(Object.keys(RESEARCH)));
    assert.equal(team.defeated, false);
  }
  const match = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(match.teams.length, 2);
  assert.ok(match.buildings.length > 0 && match.teams[0].research.size === 0);
  assert.ok(match.fog.grid.some((v) => v !== FOG_VISIBLE));
  assert.ok(match.getEffectiveCost(0, 100) > 0);
});

test('all building and unit types are available immediately without spending or queueing', () => {
  const world = new SandboxWorld('procedural', 872, { players: 6, waterLevel: 'dry' });
  assert.equal(world.map.seed, 872);
  assert.equal(world.map.spawns.length, 6);
  world.control(4);
  const owner = world.teams[4];
  const { credits, alloy } = owner;
  for (const [i, type] of Object.keys(BUILDINGS).entries()) {
    const x = 30 + (i % 7) * 40;
    const z = 30 + Math.floor(i / 7) * 40;
    assert.ok(world.stamp({ kind: 'building', type }, x, z), type);
    const b = world.buildings.at(-1)!;
    assert.equal(b.team, 4);
    assert.equal(b.type, type);
    assert.equal(b.buildProgress, 1);
    assert.equal(world.stamp({ kind: 'building', type }, x, z), false);
  }
  for (const type of Object.keys(UNITS)) {
    assert.ok(world.stamp({ kind: 'unit', type }, 240, 240), type);
    assert.equal(world.units.at(-1)?.team, 4);
    assert.equal(world.units.at(-1)?.type, type);
  }
  assert.equal(owner.lowPower, false);
  assert.equal(owner.credits, credits);
  assert.equal(owner.alloy, alloy);
  assert.equal(world.stamp({ kind: 'building', type: 'yard' }, 0, 0), false);
  world.step();
  assert.equal(world.gameOver, false);
});

test('prop edits preserve damage and update rendering, targeting and movement grids', () => {
  const world = new SandboxWorld('rustbasin');
  const before = world.destructibleProps[0];
  before.hp--;
  const hp = before.hp;
  const index = world.map.biomes.findIndex(
    (b, i) => b === 0 && world.map.walkGrid[i] === 1 && !world.pathfinder.propGrid[i] && !world.crystalObstructGrid?.[i]
  );
  assert.ok(index >= 0);
  const { x, z } = world.map.tileToWorld(index % world.map.size, Math.floor(index / world.map.size));
  const version = world.propsVersion;
  assert.ok(world.stamp({ kind: 'prop', type: 'cyberSpire' }, x, z, Math.PI));
  const prop = world.map.props!.at(-1)!;
  assert.equal(world._propById.get(prop.propId), prop);
  assert.equal(world.pickDestructibleProp(x, z), prop);
  assert.equal(prop.yaw, Math.PI);
  assert.equal(world.pathfinder.propGrid[index], 1);
  assert.ok(world.propsVersion > version);
  assert.ok(world.erase(x, z));
  assert.equal(prop.state, 'destroyed');
  assert.equal(world.pathfinder.propGrid[index], 0);
  assert.ok(world.stamp({ kind: 'prop', type: 'streetLamp' }, x, z));
  assert.equal(prop.state, 'destroyed');
  assert.equal(before.hp, hp);
});

test('base, unit and resource brushes work while paused and can be erased', () => {
  const world = new SandboxWorld('rustbasin');
  const { tx, tz } = world.map.spawns[0];
  const { x, z } = world.map.tileToWorld(tx, tz);
  const i = tz * world.map.size + tx;
  assert.ok(world.stamp({ kind: 'resource', type: 'Starfire' }, x, z));
  assert.ok(world.crystalSim.amount[i] > 0);
  assert.ok(world.erase(x, z));
  assert.equal(world.crystalSim.amount[i], 0);
  assert.ok(world.stamp({ kind: 'base', type: 'yard' }, x, z));
  assert.equal(world.units.length, 3);
  const yard = world.buildings[0];
  assert.equal(yard.yardTier, 4);
  assert.equal(world.pathfinder.buildingGrid[i], 1);
  assert.ok(world.erase(x, z, yard.id));
  assert.equal(world.buildingById.has(yard.id), false);
  assert.equal(world.pathfinder.buildingGrid[i], 0);
  const u = world.units[0];
  assert.ok(world.erase(u.x, u.z, u.id));
  assert.equal(world.unitById.has(u.id), false);
  assert.equal(world.tick, 0);
  assert.equal(world.stamp({ kind: 'unit', type: 'tank' }, -TILE_SIZE, z), false);
});
