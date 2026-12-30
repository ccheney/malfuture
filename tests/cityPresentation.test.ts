import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SeededRNG } from '../src/engine/math.js';
import { fxDronesAndTrafficMethods } from '../src/engine/render/fxDronesAndTraffic.js';
import { instancedBatchesMethods } from '../src/engine/render/instancedBatches.js';
import { SIM_DT } from '../src/game/config.js';
import { activeCity, cityFrame } from '../src/game/sim/cityPresentation.js';
import type { Simulation } from '../src/game/simulation.js';

function street() {
  const pose = { x: 10, y: 4, z: 9, scale: 1, yaw: 0 };
  return {
    tick: 0,
    time: 0,
    effects: [],
    _ambientRng: new SeededRNG(22),
    _ambientUnitMask: new Uint8Array(0),
    hoverTraffic: [{ ...pose, vx: 0, vz: 15 }],
    groundTraffic: [{ ...pose, y: 0, alive: true, yaw: Math.PI - 0.1 }],
    civilians: [{ ...pose, y: 0, bobPhase: 0 }],
    _updateAmbientCity(this: Simulation) {
      const car = this.hoverTraffic[0];
      car.z += 0.75;
      car.y += 0.125;
      const road = this.groundTraffic[0];
      road.x += 0.25;
      road.yaw = -Math.PI + 0.1;
      this.civilians[0].bobPhase += 0.5;
      this.civilians[0].x += 0.125;
    },
  } as unknown as Simulation;
}

test('120 Hz city frames keep the traffic mesh and headlight trails together between 20 Hz ticks', () => {
  const sim = street();
  const frame = cityFrame(sim, sim);
  const batch = { count: 0, maxCount: 1, instData: new Float32Array(8) };
  const lights: number[] = [];
  const ctx = {
    gl: { bindBuffer() {}, bufferData() {}, bufferSubData() {} },
    _ambientBatches: { hoverCar: batch },
    _computeAmbientCullBounds: () => ({ minX: 0, minZ: 0, maxX: 30, maxZ: 30 }),
    _isWorldVisible: () => true,
    _pushGroundLine: (_x: number, _y: number, z: number) => lights.push(z),
  };
  const meshes = instancedBatchesMethods._updateAmbientBatches;
  const trails = fxDronesAndTrafficMethods._pushTrafficLightTrailsFx;
  const camera = {} as Parameters<typeof meshes>[1];
  const world = frame as unknown as Parameters<typeof meshes>[0];
  sim.tick++;
  for (let i = 0; i <= 6; i++) {
    assert.equal(cityFrame(sim, sim, i / 6), frame);
    lights.length = 0;
    meshes.call(ctx as unknown as ThisParameterType<typeof meshes>, world, camera);
    trails.call(ctx as unknown as ThisParameterType<typeof trails>, world, camera);
    assert.equal(batch.count, 1);
    const z = 9 + i / 8;
    assert.equal(batch.instData[2], z);
    assert.equal(lights[1], z + 0.24);
    assert.equal(frame.groundTraffic[0].x, 10 + i / 24);
    assert.equal(frame.civilians[0].x, 10 + i / 48);
    assert.equal(frame.civilians[0].bobPhase, i / 12);
    if (i === 3) {
      assert.equal(batch.instData[1], 4.0625);
      assert.ok(Math.abs(frame.groundTraffic[0].yaw - Math.PI) < 1e-6);
    }
  }
  assert.equal(sim.hoverTraffic[0].z, 9);
  assert.equal(sim.groundTraffic[0].x, 10);
  assert.equal(sim.civilians[0].bobPhase, 0);
  assert.equal(activeCity(sim)!.hoverTraffic[0].z, 9.75);
});

test('guest city follows the playout clock independently of arriving ticks', () => {
  const sim = street();
  cityFrame(sim, sim, 1, true);
  sim.tick = 5;
  sim.time = SIM_DT * 1.5;
  const frame = cityFrame(sim, sim, 1, true);
  assert.equal(frame.hoverTraffic[0].z, 9.375);
  sim.tick = 8;
  assert.equal(cityFrame(sim, sim, 1, true).hoverTraffic[0].z, 9.375);
  sim.time = SIM_DT * 2.5;
  assert.equal(cityFrame(sim, sim, 1, true).hoverTraffic[0].z, 10.125);
});

test('catch-up samples only the final interval and a route wrap never crosses the map', () => {
  const sim = street();
  cityFrame(sim, sim);
  sim.tick = 3;
  const frame = cityFrame(sim, sim, 0.5);
  assert.equal(frame.hoverTraffic[0].z, 9 + 2.5 * 0.75);
  const actors = activeCity(sim)!;
  actors.hoverTraffic[0].z = 240;
  actors.groundTraffic[0].alive = false;
  assert.equal(cityFrame(sim, sim, 0.5).hoverTraffic[0].z, 240);
  assert.equal(frame.groundTraffic[0].alive, false);
  sim.tick = 0;
  assert.equal(cityFrame(sim, sim, 0.5).hoverTraffic[0].z, 9);
});
