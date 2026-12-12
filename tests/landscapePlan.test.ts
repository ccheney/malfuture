import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { BIOME, generateMap } from '../src/game/mapGen.js';
import { composeNeighborhoods } from '../src/engine/render/neighborhoods.js';
import { getLandscapePlan, paintLandscape } from '../src/engine/render/landscapePlan.js';
import { indexGroundCover, updateGroundCover, releaseGroundCover } from '../src/engine/render/groundCover.js';
import { woodlandTypes } from '../src/assets/environment/woodlands.js';
import type { RendererContext, RenderableItem } from '../src/engine/render/programsAndBuffers.js';
import { maglevClearance } from '../src/game/map/maglevClearance.js';
import { STREET_STAGE, FRONTAGE_DEPTH } from '../src/game/map/cityGrowth.js';
import { TILE_SIZE } from '../src/engine/math.js';

test('street ribbons extend beyond old district bounds while leaving bases, rails and passages clear', () => {
  for (const id of ['rustbasin', 'bridgehead', 'neon_undercity']) {
    const m = generateMap(id, 1337),
      s = m.size;
    const lots = m.props.filter((p) => p.stage === STREET_STAGE);
    assert.ok(lots.length >= 100);
    let beyond = 0;
    for (const p of lots) {
      const { tx, tz } = m.worldToTile(p.x, p.z),
        i = tz * s + tx;
      assert.ok(m.biomes[i] === BIOME.DIRT || m.biomes[i] === BIOME.MARSH);
      assert.ok(maglevClearance(m.maglevRoute, p.x, p.z) > 2.4);
      assert.ok(!m.fields?.anchorLanes?.[i]);
      assert.ok(m.fields!.distToRoad[i] <= FRONTAGE_DEPTH);
      assert.ok(m.spawns.every((a) => Math.max(Math.abs(tx - a.tx), Math.abs(tz - a.tz)) > 21));
      if (m.urbanDistricts!.every((d) => Math.hypot(tx - d.cx, tz - d.cz) > d.radius + 4)) beyond++;
    }
    assert.ok(beyond > lots.length * 0.16);
  }
});

test('woodland stands, patches and fields honor water and reveal no game state', () => {
  const m = generateMap('slag_delta', 1337),
    n = m.size;
  const before = structuredClone(m.props);
  const renderMap = m as unknown as Parameters<typeof getLandscapePlan>[0];
  const plan = getLandscapePlan(renderMap)!;
  assert.equal(plan, getLandscapePlan(renderMap));
  const pixels = new Float32Array(n * n * 4 * 14);
  paintLandscape(renderMap, pixels);
  const seen = new Set<string>();
  const covered = new Set<number>();
  const woods = new Set(woodlandTypes.rot);
  const dressed = composeNeighborhoods(renderMap);
  let rotting = 0;
  for (const p of dressed.slice(m.props.length)) {
    if (p.stage === 'marina') continue;
    const x = Math.floor(p.x! / TILE_SIZE),
      z = Math.floor(p.z! / TILE_SIZE),
      k = x + n * z;
    assert.equal(plan.occupied[k], 0);
    assert.ok(!covered.has(k));
    covered.add(k);
    assert.ok(Number.isFinite(p.y));
    seen.add(p.stage!);
    if (woods.has(p.type) && plan.toxicity[k] > 0.25) rotting++;
    assert.ok(pixels[k * 56 + 6] >= 2 && pixels[k * 56 + 6] <= 4);
    if (x + 1 < n) assert.equal(pixels[k * 56 + 20], pixels[(k + 1) * 56 + 6]);
  }
  assert.ok(rotting > 20);
  assert.deepEqual([...seen].sort(), ['brush', 'crop', 'trace', 'woodland']);
  assert.deepEqual(before, m.props);
});

test('only drawn entities open the canopy; roots clear at buildings and craters and recover when restored', () => {
  const info = { x: 5, z: 5, stage: 'woodland', type: woodlandTypes.pine[0] },
    data = new Float32Array([5, 0, 5, 1, 0, 0.4, -1, 0.4]);
  const batch = { type: info.type, chunks: [{ props: [info], data }], _dirty: false };
  const craterDepth = new Float32Array(64);
  const ctx = { map: { craterDepth }, mapSize: 8, _propBatches: [batch] } as unknown as RendererContext;
  indexGroundCover(ctx);
  const unit = { wx: 5, wz: 5, inCamera: true, inShadow: true, entity: { team: 0 } } as RenderableItem;
  updateGroundCover(ctx, [unit], null);
  assert.ok(data[6] < -1 && data[3] === 1);
  batch._dirty = false;
  updateGroundCover(ctx, [unit], null);
  assert.ok(!batch._dirty);
  updateGroundCover(ctx, [{ ...unit, inCamera: false }], null);
  assert.equal(data[6], -1);
  updateGroundCover(ctx, [{ ...unit, isBuilding: true }], null);
  assert.equal(data[3], 0);
  craterDepth[18] = 0.51;
  updateGroundCover(ctx, [], null, 1);
  assert.equal(data[3], 0);
  craterDepth[18] = 0;
  updateGroundCover(ctx, [], null, 2);
  assert.equal(data[3], 1);
  releaseGroundCover(ctx);
});
