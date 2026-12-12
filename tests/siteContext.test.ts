import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { BIOME, generateMap } from '../src/game/mapGen.js';
import { entranceYaw, siteContext } from '../src/engine/render/siteContext.js';
import { makeSiteGround } from '../src/engine/render/siteGround.js';
import { computeBuildingPartTransform, type BuildingPartTransform } from '../src/engine/render/buildingAnim.js';
import type { RenderMapLike } from '../src/engine/render/programsAndBuffers.js';

test('service approaches face the nearest accessible street and leave the physical map untouched', () => {
  const size = 16,
    tiles = size * size,
    biomes = new Uint8Array(tiles).fill(BIOME.DIRT);
  for (let z = 0; z < size; z++) {
    biomes[12 + z * size] = BIOME.ASPHALT;
    if (z !== 9) biomes[7 + z * size] = BIOME.WATER;
  }
  const map = {
    size,
    biomes,
    heights: new Float32Array(tiles),
    walkGrid: new Uint8Array(tiles).fill(1),
    cornerHeights: new Float32Array((size + 1) ** 2),
    salvageNodes: [{ tx: 4, tz: 7 }],
    props: [{ type: 'test', x: 21, z: 19, passable: false }],
  };
  const before = structuredClone(map);
  const plan = siteContext(map)!;
  const site = plan.sites.get(4 + 7 * size)!;
  assert.equal(site.kind, 'relay');
  assert.equal(siteContext(map), plan);
  assert.equal(entranceYaw(map, 9, 15), site.yaw);
  assert.ok(site.approach.includes(7 + 9 * size));
  assert.ok(!site.approach.includes(10 + 9 * size));
  assert.equal(biomes[site.approach.at(-1)!], BIOME.ASPHALT);
  assert.ok(site.approach.every((k) => biomes[k] !== BIOME.WATER));
  const front = site.approach[0];
  assert.equal(Math.atan2((front % size) - 4, Math.floor(front / size) - 7), site.yaw);
  let count = 0;
  const render = makeSiteGround(map, plan, (a, b, c) => {
    count++;
    for (const point of [a, b, c]) assert.ok(point.every(Number.isFinite));
  });
  render(site);
  assert.ok(count > 8);
  assert.deepEqual(map, before);
});

test('generated relief and site materials share continuous grounded entrances', () => {
  const map = generateMap('rustbasin', 1337) as unknown as RenderMapLike;
  const plan = siteContext(map)!;
  const kinds = new Set([...plan.sites.values()].map((s) => s.kind));
  for (const id of ['yard', 'relay', 'garden', 'station', 'vent', 'grid', 'shrine', 'core', 'leak'] as const)
    assert.ok(kinds.has(id));
  let connected = 0;
  for (const s of plan.sites.values()) {
    const route = s.approach;
    if (!route.length) continue;
    assert.equal(map.biomes![route.at(-1)!], BIOME.ASPHALT);
    for (let i = 1; i < route.length; i++) {
      assert.ok(Math.abs((route[i] % plan.size) - (route[i - 1] % plan.size)) <= 1);
      assert.ok(Math.abs(route[i] - route[i - 1]) <= plan.size + 1);
    }
    connected++;
  }
  assert.ok(connected > 10);
});

test('recycling machinery slews independently and only the remembered stack shrinks', () => {
  const pose = (type: string, role: string, cargo: number, time: number, moving = true) => {
    const out = {} as BuildingPartTransform;
    computeBuildingPartTransform({ role, vao: null, indexCount: 3 }, { type, cargo, moving }, null, time, false, out);
    return out;
  };
  assert.deepEqual(pose('salvageNode', 'body', 0, 1), pose('salvageNode', 'body', 0, 3));
  assert.notEqual(pose('salvageNode', 'ring', 0, 1).ry, pose('salvageNode', 'ring', 0, 3).ry);
  assert.equal(pose('salvageNode', 'ring', 0, 1, false).ry, 0);
  assert.equal(pose('salvageNode', 'ring', 0, 1).ty, 0);
  assert.equal(pose('scrapPile', 'body', 0.25, 1).sy, 1);
  assert.equal(pose('scrapPile', 'cargo', 1, 1).sy, 1);
  assert.ok(pose('scrapPile', 'cargo', 0.25, 1).sy < 0.4);
});
