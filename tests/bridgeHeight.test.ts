import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Camera } from '../src/engine/camera.js';
import { MeshBuilder, VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { buildExpansionModels } from '../src/assets/expansionModels.js';
import { detailExpansion } from '../src/assets/environment/expansion.js';
import { buildSolarpunkBridgeExpansionModels } from '../src/assets/solarpunk/index.js';
import {
  BRIDGE_HOLO_SURFACE,
  BRIDGE_SOLID_SURFACE,
  bridgeSurfaceY,
  resolveBridgeGeometry,
} from '../src/game/map/bridgeGeometry.js';
import { Simulation } from '../src/game/simulation.js';
import { exportFogMemory, syncFogMemory } from '../src/game/fogMemory.js';
import { movementHeight } from '../src/game/sim/movementHeight.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { placementOverlayMethods } from '../src/engine/render/placementOverlay.js';
import { SELECTION_RING } from '../src/engine/render/selectionMark.js';
import { visibleBridgeSurface } from '../src/engine/render/bridgeSurface.js';
import { composeNeighborhoods } from '../src/engine/render/neighborhoods.js';
import { instancedBatchesMethods } from '../src/engine/render/instancedBatches.js';
import type { RendererContext } from '../src/engine/render/programsAndBuffers.js';
import { must, worldMech } from './simBatchHelpers.js';

function near(value: number, expected: number) {
  assert.ok(Math.abs(value - expected) < 1e-5, `${value} should be ${expected}`);
}

test('wheel and tread height clears the actual driving surface, including stripes and hard-light ribs', () => {
  const models = buildExpansionModels();
  detailExpansion(models);
  const solar = buildSolarpunkBridgeExpansionModels(MeshBuilder);
  for (const [span, height] of [
    [models.bridge_span_solid, BRIDGE_SOLID_SURFACE],
    [solar.sp_bridge_span_solid, BRIDGE_SOLID_SURFACE],
    [models.bridge_span_holo, BRIDGE_HOLO_SURFACE],
  ] as const) {
    const v = span.parts.body.mesh.vertices;
    let top = -Infinity;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
      // Exclude vertical guardrails and lamps.
      if (Math.abs(v[i]) < 2.1) top = Math.max(top, v[i + 1]);
    }
    near(height, top);
  }
});

test('diagonal crossings support both lanes, taper only outside the span and leave adjacent water alone', () => {
  const span = { x: 53, y: 0.71, z: 94, length: 14, yaw: Math.PI / 4, state: 'intact' };
  const world = { worldMechanics: { bridges: [span] } };
  const g = resolveBridgeGeometry(span);
  const top = g.deckY + BRIDGE_SOLID_SURFACE;
  const y = (along: number, side: number, terrain = -0.75) =>
    bridgeSurfaceY(world, span.x + along * g.dx + side * g.px, span.z + along * g.dz + side * g.pz, terrain) ?? terrain;
  for (const sign of [-1, 1]) {
    for (const lateral of [-2.2, 0, 2.2]) {
      for (let d = 0; d <= 14; d += 0.25) near(y(d * sign, lateral), top);
      near(y(15 * sign, lateral), (top - 0.75) * 0.5);
      near(y(16 * sign, lateral), -0.75);
    }
    near(y(0, 3 * sign), -0.75);
  }
  near(y(0, 0, 2), 2);
  span.state = 'destroyed';
  near(y(0, 0), -0.75);
  span.state = 'holo';
  near(y(0, 0), g.deckY + BRIDGE_HOLO_SURFACE);
});

test('a raised bank supports a unit on the triangle at a saddle above the deck', () => {
  const map = { size: 1, cornerHeights: Float32Array.of(0, 2, 2, 0), getHeightAtWorld: () => 1 };
  const world = { map, worldMechanics: { bridges: [{ x: 1, z: 1, y: 0.35, length: 6 }] } };
  near(movementHeight(world, {}, 1, 1), 2);
  near(movementHeight({ map }, {}, 1, 1), 1);
  near(movementHeight({ ...world, mutators: { bridges: false } }, {}, 1, 1), 1);
});

test('hover hulls climb over both side rails and return to their usual lift on water', () => {
  const br = { x: 60, z: 70, y: 0.23, length: 20, axis: 'x', state: 'intact' };
  const sim = { map: { getHeightAtWorld: () => -0.5 }, worldMechanics: { bridges: [br] } };
  for (const body of [{ maglev: true }, { movementClass: 'hover' }, { canCrossWater: true }]) {
    const y = (side: number) => movementHeight(sim, body, br.x, br.z + side);
    near(y(0), br.y + BRIDGE_SOLID_SURFACE + 0.35);
    for (const sign of [-1, 1]) {
      near(y(sign * 6), -0.15);
      near(y(sign * 2.48), br.y + 1.31 + 0.35);
      for (let i = 1; i <= 60; i++) {
        assert.ok(Math.abs(y((sign * i) / 10) - y((sign * (i - 1)) / 10)) < 0.16);
      }
    }
  }
  br.state = 'destroyed';
  near(movementHeight(sim, { maglev: true }, br.x, br.z + 2.48), -0.15);
});

test('the crossing under a visible unit uses the same last sighting as its road mesh', () => {
  const br = { id: 'near', x: 9, z: 9, y: 0.32, length: 5, state: 'intact' };
  const fog = new Uint8Array(100).fill(2);
  const sim = { localTeam: 0, worldMechanics: { bridges: [br] }, fog };
  const sample = () => visibleBridgeSurface(sim, false)!(9, 9, 0)!;
  const before = exportFogMemory(sim);
  near(sample(), br.y + BRIDGE_SOLID_SURFACE);
  assert.deepEqual(exportFogMemory(sim), before);
  syncFogMemory(sim, 0);
  fog.fill(1);
  br.state = 'destroyed';
  near(sample(), br.y + BRIDGE_SOLID_SURFACE);
  fog.fill(2);
  near(sample(), 0);
  syncFogMemory(sim, 0);
  fog.fill(1);
  br.state = 'holo';
  const old = exportFogMemory(sim);
  near(visibleBridgeSurface(sim, true)!(9, 9, 0)!, br.y + BRIDGE_HOLO_SURFACE);
  near(sample(), 0);
  assert.deepEqual(exportFogMemory(sim), old);
});

test('bridges, causeways and viaducts support ground and hover movement after terrain damage', () => {
  const kinds = new Set<string>();
  for (const mapId of ['rustbasin', 'nomad_badlands', 'helios_commons']) {
    const sim = new Simulation({ mapId, enableAI: false });
    const fixtures = composeNeighborhoods(sim.map).filter(
      (p) => p.type === 'viaductDeck' || p.type === 'causewayCulvert'
    );
    if (mapId !== 'helios_commons') assert.ok(fixtures.length > 0);
    for (const p of fixtures) {
      assert.ok(
        worldMech(sim).bridges.some((br) => {
          const g = resolveBridgeGeometry(br);
          const x = p.x! - g.wx,
            z = p.z! - g.wz;
          return Math.abs(x * g.px + z * g.pz) < 1e-5 && Math.abs(x * g.dx + z * g.dz) < g.lenWorld * 0.5;
        }),
        'under-deck lamps stay aligned with the bridge rails'
      );
    }
    for (const br of worldMech(sim).bridges) {
      kinds.add(br.kind);
      const y = br.y + BRIDGE_SOLID_SURFACE;
      sim.createCrater(br.x, br.z, 4, 1.35);
      const terrain = sim.map.getHeightAtWorld(br.x, br.z);
      assert.ok(terrain < br.y);
      near(movementHeight(sim, {}, br.x, br.z), y);
      near(movementHeight(sim, { movementClass: 'hover' }, br.x, br.z), y + 0.35);
      near(movementHeight(sim, { flying: true, hoverHeight: 4.5 }, br.x, br.z), terrain + 4.5);
      const tank = must(sim.spawnUnit(0, 'tank', br.x, br.z));
      const span = resolveBridgeGeometry(br);
      tank.path = [{ x: br.x + span.dx * 3, z: br.z + span.dz * 3 }];
      for (let i = 0; i < 8; i++) {
        sim._followPath(tank, 0.05);
        assert.ok(tank.y >= y - 1e-5);
      }
      assert.ok(Math.hypot(tank.x - br.x, tank.z - br.z) > 0.4, 'the unit moved on the damaged road');
    }
  }
  assert.deepEqual(kinds, new Set(['bridge', 'causeway', 'viaduct']));
});

test('sampled street traffic keeps the original world visibility and bridge surface', () => {
  const br = { id: 'lane', x: 25, z: 35, y: 1.07, length: 8, axis: 'z' };
  const world = { localTeam: 0, worldMechanics: { bridges: [br] } };
  const sampled = {
    groundTraffic: [
      { x: 25, z: 35, y: -0.45 },
      { x: 25, z: 38, y: -0.4 },
    ],
  };
  const batch = { maxCount: 2, count: 0, instData: new Float32Array(16), vbo: {} };
  const ctx = {
    gl: { bindBuffer() {}, bufferData() {}, bufferSubData() {} },
    _ambientBatches: { groundCar: batch },
    _computeAmbientCullBounds: () => ({ minX: 0, maxX: 55, minZ: 0, maxZ: 55 }),
    _isWorldVisible: (viewer: unknown, _x: number, z: number) => viewer === world && z < 37,
  } as unknown as RendererContext;
  instancedBatchesMethods._updateAmbientBatches.call(ctx, sampled, new Camera(), world);
  assert.equal(batch.count, 1);
  near(batch.instData[1], br.y + BRIDGE_SOLID_SURFACE);
});

test('a stationary hover tank follows collapse, repair, save, guest sync and expiry', () => {
  const opts = { mapId: 'bridgehead', enableAI: false };
  const sim = new Simulation(opts);
  const wm = worldMech(sim);
  const br = must(wm.bridges[0]);
  const u = must(sim.spawnUnit(0, 'railgun', br.x, br.z));
  near(u.y, br.y + BRIDGE_SOLID_SURFACE + 0.35);
  assert.equal(wm.destroyBridge(br.id), true);
  assert.ok(u.hp > 0);
  near(u.y, sim.map.getHeightAtWorld(u.x, u.z) + 0.35);
  const engineer = must(sim.spawnUnit(0, 'engineer', br.kioskX, br.kioskZ));
  assert.ok(wm.hackBridge(engineer, br.id));
  const y = br.y + BRIDGE_HOLO_SURFACE + 0.35;
  near(u.y, y);
  const restored = new Simulation(opts);
  assert.ok(restored.restoreState(sim.serializeState()));
  near(must(restored.unitById.get(u.id)).y, y);
  const guest = new Simulation({ ...opts, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(sim.packNetSnapshot(0)));
  near(must(guest.unitById.get(u.id)).y, y);
  wm._updateBridges(45.1);
  assert.equal(br.state, 'destroyed');
  near(u.y, sim.map.getHeightAtWorld(u.x, u.z) + 0.35);
});

test('interpolated models, shadows and selection use the same deck without moving the simulation', () => {
  const br = { id: 'crossing', x: 30, y: 1, z: 30, axis: 'x', length: 8, state: 'intact' };
  const y = br.y + BRIDGE_SOLID_SURFACE;
  const u = Object.freeze({
    id: 10,
    team: 0,
    type: 'tank',
    x: 39,
    y: 0,
    z: 30,
    prevX: 37,
    prevZ: 30,
    radius: 1,
    selected: true,
  });
  const sim = { localTeam: 0, worldMechanics: { bridges: [br] }, units: [u] };
  let ringY: number[] = [],
    shadowY = NaN;
  const ctx = {
    _getUnitModel: () => ({ parts: [] }),
    sampleTerrainHeight: () => -0.4,
    _isFriendlyTeam: () => true,
    _getEntityTeamColors: () => ({}),
    _pushFxQuadRaw: (...quad: number[]) => {
      if (quad[17] === SELECTION_RING) ringY = [quad[1], quad[4], quad[7], quad[10]];
      else shadowY = quad[1];
    },
  } as unknown as RendererContext;
  const item = entityPassMethods._buildRenderables.call(ctx, sim, 1, 0.5)[0];
  near(item.wx, 38);
  near(item.wy, y);
  placementOverlayMethods._pushSelectionAndUnitAuras.call(ctx, sim, null, 1, 0.5, {
    minX: 0,
    maxX: 60,
    minZ: 0,
    maxZ: 60,
  });
  assert.equal(ringY.length, 4);
  for (const corner of ringY) near(corner, y + 0.09);
  near(shadowY, y + 0.03);
  assert.equal(u.y, 0);
});
