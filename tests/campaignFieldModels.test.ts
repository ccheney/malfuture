import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildRoadHome } from '../src/assets/campaign/homes/rustborn.js';
import { buildQuarryLoader } from '../src/assets/campaign/quarryLoader.js';
import { MAP_SIZE, Mat4, TILE_SIZE } from '../src/engine/math.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import type { RendererContext, RenderSimulationLike } from '../src/engine/render/programsAndBuffers.js';
import { campaignFieldIdentity } from '../src/game/campaign/runtime/fieldIdentity.js';
import { BUILDINGS } from '../src/game/config.js';
import { FINISH } from '../src/game/destructionStyle.js';
import { syncFogMemory } from '../src/game/fogMemory.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';

const quarry = buildQuarryLoader();
const loader = {
  nativeScale: quarry.nativeScale,
  hasDrive: true,
  parts: Object.entries(quarry.parts).map(([role, p]) => ({
    role,
    pivot: p.pivot,
    vao: {},
    indexCount: p.mesh.indices.length,
    ...p.mesh,
  })),
};
const plant = { parts: [] },
  mantis = { parts: [] },
  skimmer = { parts: [] },
  valkyrie = { parts: [] },
  towrig = { parts: [] };
const flags = new Map<string, number | boolean>([
  ['ib06:west-loader', 1],
  ['ib06:east-loader', 2],
  ['gb09:mantis', 3],
  ['rb04:lot:0', 4],
  ['rb04:lot:1', 5],
  ['rb04:lot:2', 6],
  ['rb09:school', 7],
  ['rb09:mantis', 8],
  ['rb09:valkyrie', 9],
  ['ib08:cutter:10', true],
]);
const story = (scenarioId: string) => ({ scenarioId, getFlag: (key: string) => flags.get(key) });

function render() {
  const sight = { explored: true, visible: true };
  const vehicles = {
    campaign_road_house: { parts: [] },
    campaign_road_sunday: { parts: [] },
    campaign_road_school: { parts: [] },
  };
  const ctx = {
    ...entityPassMethods,
    _modelMat: Mat4.create(),
    _localPartMat: Mat4.create(),
    modelLibrary: {
      features: { campaign_quarry_loader: loader, ...vehicles },
      buildingsByFaction: { chitin: { power: plant } },
      unitsByFaction: {
        chitin: { droid: mantis },
        glassbone: { droid: skimmer },
        rustborn: { towrig },
        aurelia: { skimmer: valkyrie },
      },
    },
    _getEntityTeamColors: () => ({}),
    _isFriendlyTeam: (_sim: unknown, team: number) => team === 0,
    _isBuildingExplored: () => sight.explored,
    _isWorldVisible: () => sight.visible,
    sampleTerrainHeight: () => 0,
  } as unknown as RendererContext;
  const draw = (sim: RenderSimulationLike) => entityPassMethods._buildRenderables.call(ctx, sim, 1, 1);
  return { ctx, sight, draw, vehicles };
}

test('the gantry, suspended skip and its rigging fit the selectable industrial plot', () => {
  assert.equal(loader.nativeScale, true);
  let triangles = 0;
  for (const part of loader.parts) {
    triangles += part.triangleCount;
    assert.ok(part.vertices.every(Number.isFinite));
    assert.ok(part.indices.every((i) => i < part.vertexCount));
    for (let i = 0; i < part.vertices.length; i += VERTEX_STRIDE) {
      assert.ok(Math.abs(part.vertices[i]) < (BUILDINGS.power.w * TILE_SIZE) / 2);
      assert.ok(Math.abs(part.vertices[i + 2]) < (BUILDINGS.power.h * TILE_SIZE) / 2);
      if (part.role === 'drivePistonSkip') assert.ok(part.vertices[i + 1] > 0.7);
    }
  }
  assert.ok(triangles > 0 && triangles < 2000);
});

test('only the two quarry plants use gantries, and their skip stops moving outside active vision', () => {
  const { ctx, sight, draw } = render();
  const buildings = [1, 2, 4].map((id) => Object.freeze({ type: 'power', id, team: 1, x: 10 * id, z: 20, hp: 25 }));
  const fog = { size: MAP_SIZE, grid: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(FOG_VISIBLE) };
  const base = { buildings, fog, teams: [{}, { faction: 'chitin' }] };
  // Plants seen once and then left behind are drawn from the player's memory of them.
  const leaveBehind = (campaignRuntime: ReturnType<typeof story> | undefined) => {
    const seen = { ...base, campaignRuntime };
    fog.grid.fill(FOG_VISIBLE);
    syncFogMemory(seen, 0);
    fog.grid.fill(FOG_EXPLORED);
    return seen;
  };
  const sim = { ...base, campaignRuntime: story('ironbloom-06') };
  const [west, east, other] = draw(sim);
  assert.equal(west.model, loader);
  assert.equal(east.model, loader);
  assert.equal(other.model, plant);
  assert.equal(campaignFieldIdentity(sim.campaignRuntime, west.entity)?.name, 'West loader');
  assert.equal(campaignFieldIdentity(sim.campaignRuntime, east.entity)?.name, 'East loader');
  entityPassMethods._ensurePartMats.call(ctx, west, 1, sim);
  assert.notEqual(west._partMats![1]![13], 0);
  sight.visible = false;
  const left = leaveBehind(sim.campaignRuntime);
  const [remembered] = draw(left);
  assert.equal(remembered.model, loader);
  assert.equal(draw(left).length, 3);
  entityPassMethods._ensurePartMats.call(ctx, remembered, 2, sim);
  assert.equal(remembered._partMats![1]![13], 0);
  sight.explored = false;
  fog.grid.fill(FOG_UNEXPLORED);
  assert.equal(draw(left).length, 0);
  sight.explored = true;
  assert.equal(draw(leaveBehind(undefined))[0].model, plant);
  assert.equal(draw(leaveBehind(story('ironbloom-05')))[0].model, plant);
});

test('a visible collapse uses the gantry and loaded skip even when restored without a previous frame', () => {
  const { sight, draw } = render();
  const collapse = Object.freeze({
    id: 2,
    type: 'power',
    team: 1,
    prop: false,
    finish: FINISH.rail,
    span: 3,
    scale: 1,
    x: 22,
    y: 0,
    z: 8,
    yaw: 0,
    startedAt: 1,
    buildProgress: 1,
    impacts: 3,
    nextImpact: 0,
  });
  const sim = {
    campaignRuntime: story('ironbloom-06'),
    structuralBreakups: [collapse],
    teams: [{}, { faction: 'chitin' }],
  };
  const pieces = draw(sim);
  assert.ok(pieces.length > 2);
  assert.ok(pieces.some((p) => p.model.parts[0].role === 'drivePistonSkip'));
  sight.visible = false;
  assert.equal(draw(sim).length, 0);
});

test('only the allied Bell receiver uses Chitin geometry in Hand to Hand', () => {
  const { draw } = render();
  const receiver = Object.freeze({ id: 3, type: 'droid', team: 0, faction: 'glassbone' });
  const sim = { campaignRuntime: story('glassbone-09'), units: [receiver, { ...receiver, id: 4 }] };
  const [courier, squad] = draw(sim);
  assert.equal(courier.model, mantis);
  assert.equal(courier.entity, receiver);
  assert.equal(squad.model, skimmer);
  assert.equal(draw({ ...sim, units: [{ ...receiver, team: 1 }] })[0].model, skimmer);
  assert.equal(draw({ ...sim, campaignRuntime: story('glassbone-08') })[0].model, skimmer);
  assert.equal(draw({ ...sim, campaignRuntime: undefined })[0].model, skimmer);
});

test('the Rustborn convoy stows the porch, stools and parked tractors before crossing', () => {
  for (const id of ['house', 'sunday', 'school'] as const) {
    const model = buildRoadHome(id);
    const mesh = model.mesh!;
    assert.ok(mesh.triangleCount > 0 && mesh.triangleCount < 3000);
    assert.ok(mesh.vertices.every(Number.isFinite) && mesh.indices.every((i) => i < mesh.vertexCount));
    for (let i = 0; i < mesh.vertices.length; i += VERTEX_STRIDE) {
      assert.ok(Math.abs(mesh.vertices[i]) < 1.2);
      assert.ok(Math.abs(mesh.vertices[i + 2]) < 2.2);
      // Scenery spins around a district-space pivot. Road vehicles must keep
      // the pan and bell attached when the Tow-Rig turns.
      assert.ok(mesh.vertices[i + 12] < 10);
    }
  }
  const { draw, vehicles } = render();
  const units = [4, 5, 6, 7].map((id) => ({ team: 0, type: 'towrig', id, faction: 'rustborn' }));
  const lots = draw({ campaignRuntime: story('rustborn-04'), units });
  assert.equal(lots[0].model, vehicles.campaign_road_house);
  assert.equal(lots[1].model, vehicles.campaign_road_house);
  assert.equal(lots[2].model, vehicles.campaign_road_sunday);
  assert.equal(lots[3].model, towrig);
  const handoff = draw({
    campaignRuntime: story('rustborn-09'),
    units: [
      ...units,
      { id: 8, type: 'droid', team: 0, faction: 'rustborn' },
      { id: 9, type: 'skimmer', team: 0, faction: 'rustborn' },
    ],
  });
  assert.equal(handoff[2].model, towrig);
  assert.equal(handoff[3].model, vehicles.campaign_road_school);
  assert.equal(handoff[4].model, mantis);
  assert.equal(handoff[5].model, valkyrie);
});

test('the cutter label follows marked carts and leaves the scout chassis unchanged', () => {
  const actor = campaignFieldIdentity(story('ironbloom-08'), { team: 0, type: 'scout', id: 10 });
  assert.equal(actor?.name, 'Cutter Cart');
  assert.equal(actor?.model, undefined);
  assert.equal(campaignFieldIdentity(story('ironbloom-08'), { team: 0, type: 'scout', id: 11 }), undefined);
});
