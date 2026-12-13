import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { TILE_SIZE } from '../src/engine/math.js';
import { AIInfluenceMap, GRID_SIZE } from '../src/game/ai/influenceMap.js';
import { BIOME } from '../src/game/mapGen.js';

function terrain() {
  const size = GRID_SIZE;
  const length = size * size;
  const map = {
    size,
    biomes: new Uint8Array(length).fill(BIOME.DIRT),
    walkGrid: new Uint8Array(length).fill(1),
    heights: new Float32Array(length),
  };
  return { map, aiControllers: [{}, {}, {}] };
}

function analyze(sim: ReturnType<typeof terrain>, worldSize = GRID_SIZE * TILE_SIZE) {
  const influence = new AIInfluenceMap(worldSize);
  influence._refreshTerrainCache(sim);
  return influence;
}

test('AI terrain reuse excludes known crossings, fog and mutations of another team’s layers', () => {
  const sim = terrain();
  const origin = 10 * GRID_SIZE + 10;
  sim.map.heights[origin] = 4;
  const first = analyze(sim);
  const x = 10.5 * TILE_SIZE;
  first._applyCrossingWalkability(sim, {
    knownBridges: [
      {
        id: 1,
        kind: 'bridge',
        x,
        z: x,
        kioskX: x,
        kioskZ: x,
        state: 'destroyed',
        hp: 0,
        maxHp: 50,
        holoTeam: -1,
        lastSeen: 0,
      },
    ],
  });
  assert.equal(first._walkable[origin], 0);
  first.threat.fill(100);
  first._baseWalkable.fill(0);
  first._hoverWalkable.fill(0);
  first.highGround.fill(0);
  const next = analyze(sim);
  assert.equal(next._walkable[origin], 1);
  assert.equal(next._baseWalkable[origin], 1);
  assert.equal(next._hoverWalkable[origin], 1);
  assert.equal(next.threat[origin], 0);
  assert.ok(next.highGround[origin] > 0);
  assert.equal(next._lastFog, null);
  assert.equal(first._walkable[origin], 0);
});

test('fresh AI maps check obstacles, biomes and live height samples even when map identity is unchanged', () => {
  const sim = terrain();
  const i = GRID_SIZE + 3;
  const first = analyze(sim);
  sim.map.heights[i] = 3;
  assert.ok(analyze(sim).highGround[i] > 0);
  sim.map.walkGrid[i] = 0;
  const blocked = analyze(sim);
  assert.equal(blocked._baseWalkable[i], 0);
  assert.equal(blocked._hoverWalkable[i], 0);
  assert.equal(blocked.highGround[i], 0);
  sim.map.biomes[i] = BIOME.WATER;
  const water = analyze(sim);
  assert.equal(water._hoverWalkable[i], 1);
  assert.ok(water._waterEdge[i + 1] > 0);
  assert.equal(first._waterEdge[i], 0);
  assert.equal(first._walkable[i], 1);
});

test('offset grid views and differently scaled AI maps agree with an independent analysis', () => {
  const sim = terrain();
  const n = GRID_SIZE * GRID_SIZE;
  const bytes = new Uint8Array(n + 8).fill(1);
  sim.map.walkGrid = bytes.subarray(4, n + 4);
  bytes[8] = 0;
  assert.equal(analyze(sim)._walkable[4], 0);
  sim.map.walkGrid = bytes.subarray(1, n + 1);
  assert.equal(analyze(sim)._walkable[7], 0);
  const scaled = GRID_SIZE * TILE_SIZE * 0.5;
  const next = analyze(sim, scaled);
  const independent = analyze({ ...sim, aiControllers: [] }, scaled);
  assert.deepEqual(next._baseWalkable, independent._baseWalkable);
});
