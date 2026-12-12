import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { detailTraffic } from '../src/assets/environment/traffic.js';
import type { ModelMap } from '../src/assets/models.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { fxDronesAndTrafficMethods } from '../src/engine/render/fxDronesAndTraffic.js';

const models: ModelMap = {};
detailTraffic(models);

test('Ambient traffic keeps three miniature single-part meshes with instanced liveries', () => {
  assert.deepEqual(Object.keys(models).sort(), ['civilian', 'groundCar', 'hoverCar']);
  for (const [id, model] of Object.entries(models)) {
    assert.deepEqual(Object.keys(model.parts), ['body']);
    const mesh = model.parts.body.mesh;
    assert.ok(mesh.triangleCount > 0 && mesh.triangleCount <= 360, id);
    assert.ok(mesh.vertices.every(Number.isFinite), id);
    const v = mesh.vertices,
      masks = new Set<number>();
    let low = Infinity,
      high = -Infinity;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
      low = Math.min(low, v[i + 1]);
      high = Math.max(high, v[i + 1]);
      masks.add(v[i + 13]);
    }
    assert.deepEqual(masks, new Set([0, 1, 2, 3, 4]), id);
    if (id !== 'hoverCar') assert.ok(Math.abs(low) < 1e-5, id + ' is grounded');
    const expectedHeight = id === 'civilian' ? 0.23 : id === 'hoverCar' ? 0.12 : 0.13;
    assert.ok(Math.abs(high - low - expectedHeight) < 0.01, id);
  }
});

test('Headlights and tail lights meet their existing trail origins', () => {
  const trails = fxDronesAndTrafficMethods._pushTrafficLightTrailsFx;
  for (const [id, list] of [
    ['hoverCar', 'hoverTraffic'],
    ['groundCar', 'groundTraffic'],
  ] as const) {
    // At unit scale, yaw zero, the world-space trail anchors are in model space.
    const starts: [number, number, number][] = [];
    const ctx = {
      _ambientCullBounds: { minX: -1, minZ: -1, maxX: 1, maxZ: 1 },
      _isWorldVisible: () => true,
      _pushGroundLine: (x: number, y: number, z: number) => starts.push([x, y, z]),
    };
    trails.call(
      ctx as unknown as ThisParameterType<typeof trails>,
      { [list]: [{ x: 0, y: 0, z: 0 }] },
      {} as Parameters<typeof trails>[1]
    );
    assert.equal(starts.length, 4);
    const v = models[id].parts.body.mesh.vertices;
    for (const [x, y, z] of starts) {
      let nearest = Infinity;
      for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
        if (v[i + 11] > 0.5) nearest = Math.min(nearest, Math.hypot(x - v[i], y - v[i + 1], z - v[i + 2]));
      }
      assert.ok(nearest < 0.024, id + ' must have an illuminated lens at each trail');
    }
  }
});
