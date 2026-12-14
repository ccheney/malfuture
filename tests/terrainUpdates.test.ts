import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE } from '../src/engine/math.js';
import {
  bakeGroundHeightField,
  createGroundLayersState,
  syncGroundHeightFieldBuildings,
} from '../src/engine/render/groundLayers.js';
import { terrainPassMethods } from '../src/engine/render/terrainPass.js';
import { buildTerrainMesh } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';

const sync = terrainPassMethods._syncDynamicTerrain;
const options = { mapId: 'rustbasin', enableAI: false, seed: 22408 };

function initialVertices(sim: Simulation) {
  return buildTerrainMesh(sim.map as unknown as Parameters<typeof buildTerrainMesh>[0]).vertices;
}

// Apply exactly the ranged sub-data writes received by WebGL. Drawing must
// leave the source revision intact for another consumer on the same map.
function terrainView(sim: Simulation, initial: Float32Array) {
  const vertices = initial.slice();
  const uploaded = initial.slice();
  const vbo = {};
  let bound: unknown;
  let bytes = 0;
  const ctx = {
    map: sim.map,
    mapSize: MAP_SIZE,
    terrainMesh: { vbo },
    _terrainVerts: vertices,
    _lastTerrainVersion: -1,
    gl: {
      bindBuffer(_target: number, buffer: unknown) {
        bound = buffer;
      },
      bufferSubData(_target: number, offset: number, data: Float32Array, start: number, count: number) {
        assert.equal(bound, vbo);
        assert.ok(count > 0 && start >= 0 && start + count <= vertices.length);
        uploaded.set(data.subarray(start, start + count), offset / Float32Array.BYTES_PER_ELEMENT);
        bytes += count * Float32Array.BYTES_PER_ELEMENT;
      },
    },
  };
  const draw = () => {
    bytes = 0;
    const bounds = sim.terrainDirtyBounds && { ...sim.terrainDirtyBounds };
    const full = sim.terrainFullDirty;
    const version = sim.terrainVersion;
    sync.call(ctx as unknown as ThisParameterType<typeof sync>, sim as unknown as Parameters<typeof sync>[0]);
    assert.equal(ctx._lastTerrainVersion, version);
    assert.equal(sim.terrainVersion, version);
    assert.deepEqual(sim.terrainDirtyBounds, bounds);
    assert.equal(sim.terrainFullDirty, full);
    assert.ok(!bound);
    assert.deepEqual(uploaded, vertices);
    return bytes;
  };
  return { draw, uploaded };
}

test('simultaneous distant impacts update the same terrain as separate frames without uploading the gap', () => {
  const sim = new Simulation(options);
  const initial = initialVertices(sim);
  const live = terrainView(sim, initial);
  const delayed = terrainView(sim, initial);
  assert.equal(live.draw(), 0);
  assert.equal(delayed.draw(), 0);
  sim.createCrater(3, 4, 4.5, 0.75);
  const first = live.draw();
  assert.ok(first > 0);
  sim.createCrater(377, 378, 4.5, 0.75);
  const second = live.draw();
  assert.ok(second > 0);
  const total = delayed.draw();
  assert.equal(total, first + second);
  assert.ok(total < initial.byteLength / 8);
  assert.deepEqual(delayed.uploaded, live.uploaded);
  assert.equal(delayed.draw(), 0);
});

test('a restored game catches up stale terrain views once and resumes small updates', () => {
  const sim = new Simulation(options);
  const initial = initialVertices(sim);
  const live = terrainView(sim, initial);
  const delayed = terrainView(sim, initial);
  const save = sim.serializeState();
  sim.createCrater(200, 188, 3.5, 1);
  assert.ok(live.draw() > 0);
  assert.equal(sim.restoreState(save), true);
  assert.equal(live.draw(), initial.byteLength);
  assert.equal(delayed.draw(), initial.byteLength);
  assert.deepEqual(delayed.uploaded, live.uploaded);
  assert.equal(live.draw(), 0);
  sim.createCrater(172, 94);
  const next = live.draw();
  assert.ok(next > 0 && next < initial.byteLength / 8);
  assert.equal(delayed.draw(), next);
  assert.deepEqual(delayed.uploaded, live.uploaded);
});

test('a guest applies crater events and falls back to the accumulated area when history expires', () => {
  const host = new Simulation(options);
  const guest = new Simulation({ ...options, isNetClient: true });
  const initial = initialVertices(guest);
  const view = terrainView(guest, initial);
  view.draw();
  host.createCrater(32, 32, 4, 1);
  host.createCrater(330, 320, 4, 1);
  assert.equal(guest.applyNetSnapshot(host.packNetSnapshot(0)), true);
  const bytes = view.draw();
  assert.ok(bytes > 0 && bytes < initial.byteLength / 5);
  assert.deepEqual(guest.map.craterDepth, host.map.craterDepth);
  guest.createCrater(96, 120);
  for (let i = 0; i < 260; i++) guest._mergeTerrainDirtyBounds(165, 166, 175, 176);
  assert.ok(view.draw() > initial.byteLength / 2);
  assert.equal(view.draw(), 0);
  guest.createCrater(250, 90);
  assert.ok(view.draw() < initial.byteLength / 8);
});

test('older impacts stay cold after a save and a delayed network snapshot', () => {
  const host = new Simulation(options);
  host.time = 15;
  host.createCrater(40, 90, 4, 1);
  host.time = 76;
  host.createCrater(300, 80, 4, 1);
  host.time = 80;
  const restored = new Simulation(options);
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(host.serializeState()))));
  assert.equal(
    restored.drainAudioEvents().some((e) => e.kind === 'crater_impact'),
    false
  );
  const guest = new Simulation({ ...options, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(host.packNetSnapshot(0)));
  for (const sim of [restored, guest]) {
    assert.deepEqual(
      sim.craters.map((c) => c.time),
      [15, 76]
    );
    assert.deepEqual(sim.map.craterDepth, host.map.craterDepth);
  }
});

test('collapse motion leaves static scenery cached until the prop and its lights disappear', () => {
  const sim = new Simulation(options);
  const prop = sim.destructibleProps.find((p) => !p.explosive);
  assert.ok(prop);
  const initial = sim.propsVersion;
  sim.damageProp(prop, 1e6, null);
  assert.equal(prop.state, 'collapsing');
  const started = sim.propsVersion;
  assert.ok(started > initial);
  const y = prop.y;
  sim._updateCollapsingProps(0.5);
  assert.ok(prop.y < y);
  assert.equal(sim.propsVersion, started);
  sim._updateCollapsingProps(1);
  assert.equal(prop.state, 'destroyed');
  assert.ok(sim.propsVersion > started);
});

test('craters skip unchanged height textures but resample the ground under buildings', () => {
  let height = 0;
  const map = { size: MAP_SIZE, getHeightAt: () => height };
  const state = createGroundLayersState();
  const sim = {
    tick: 10,
    fog: { version: 1 },
    terrainVersion: 0,
    buildings: [{ id: 1, team: 0, type: 'yard', tx: 25, tz: 60, hp: 100 }],
  };
  const syncHeight = () => syncGroundHeightFieldBuildings(state, sim, map);
  bakeGroundHeightField(state, map);
  assert.equal(syncHeight(), true);
  const prior = state.heightFieldPixels.slice();
  sim.terrainVersion++;
  assert.equal(syncHeight(), false);
  assert.deepEqual(state.heightFieldPixels, prior);
  height = -1;
  sim.terrainVersion++;
  assert.equal(syncHeight(), true);
  assert.notDeepEqual(state.heightFieldPixels, prior);
  bakeGroundHeightField(state, map);
  assert.equal(syncHeight(), true);
});

test('height patches restore both footprints after movement and reveal lower overlapping structures', () => {
  const groundLayers = createGroundLayersState();
  const size = groundLayers.size;
  const map = { size: MAP_SIZE, props: [] };
  bakeGroundHeightField(groundLayers, map);
  const base = groundLayers.heightFieldPixels.slice();
  const gpu = new Uint8Array(base.length);
  const low = { id: 7, team: 0, type: 'yard', hp: 100, tx: 11, tz: 20, w: 2, h: 3, y: 1 };
  const sim = { map, buildings: [low] };
  const writes: number[][] = [];
  let rowLength = 0;
  const gl = {
    UNPACK_ROW_LENGTH: 0xcf2,
    RG: 0x8227,
    bindTexture() {},
    pixelStorei(key: number, value: number) {
      assert.equal(key, gl.UNPACK_ROW_LENGTH);
      rowLength = value;
    },
    texSubImage2D(
      _target: number,
      _level: number,
      x: number,
      z: number,
      w: number,
      h: number,
      format: number,
      _type: number,
      data: Uint8Array,
      offset = 0
    ) {
      assert.equal(format, gl.RG);
      writes.push([x, z, w, h]);
      for (let row = 0; row < h; row++) {
        const src = offset + row * (rowLength || w) * 2;
        gpu.set(data.subarray(src, src + w * 2), ((z + row) * size + x) * 2);
      }
    },
  };
  const ctx = { gl, map, groundLayers, heightFieldTex: {}, _isFriendlyTeam: () => true };
  const update = terrainPassMethods._updateGroundLayers;
  const draw = () => {
    writes.length = 0;
    update.call(ctx as unknown as ThisParameterType<typeof update>, sim);
    assert.equal(rowLength, 0);
    assert.deepEqual(gpu, groundLayers.heightFieldPixels);
    return writes;
  };
  assert.deepEqual(draw(), [[0, 0, size, size]]);
  const onlyLow = gpu.slice();
  sim.buildings.push({ ...low, id: 8, y: 8 });
  assert.deepEqual(draw(), [[22, 40, 4, 6]]);
  assert.notDeepEqual(gpu, onlyLow);
  sim.buildings.pop();
  assert.deepEqual(draw(), [[22, 40, 4, 6]]);
  assert.deepEqual(gpu, onlyLow);
  // This move collides under the old base-31 footprint hash.
  low.tx -= 1;
  low.tz += 31;
  assert.deepEqual(draw(), [[20, 40, 6, 68]]);
  sim.buildings.pop();
  assert.deepEqual(draw(), [[20, 102, 4, 6]]);
  assert.deepEqual(gpu, base);
  assert.deepEqual(draw(), []);
});
