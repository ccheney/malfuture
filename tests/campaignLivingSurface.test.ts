import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { districtSkins, softScenery, variants, variantSource } from '../src/assets/environment/catalog.js';
import { buildCpuModels, createModelLibrary, type CpuMesh, type ModelDef } from '../src/assets/models.js';
import { NON_BUILDING_PROP_TYPES } from '../src/assets/propClassification.js';
import {
  CAMPAIGN_NON_SHADOW_PROP_IDS,
  CAMPAIGN_PROP_FAMILIES,
  CAMPAIGN_PROP_IDS,
  CAMPAIGN_PROP_SPECS,
  CAMPAIGN_READABILITY_VIEWS,
  CAMPAIGN_WALKABLE_PROP_IDS,
  MAX_CAMPAIGN_PROP_TRIANGLES,
  MAX_CAMPAIGN_STREET_PROP_HEIGHT,
  MIN_CAMPAIGN_PROP_CONTRAST_RATIO,
  checkWalkwayClearanceWithProp,
  createCampaignProps,
  evaluateCampaignPropReadability,
  getCampaignPropCollision,
  isCampaignPropPassable,
  measureCampaignPropGeometry,
  type CampaignPropVariantId,
} from '../src/assets/campaign/props.js';
import { VERTEX_STRIDE_FLOATS, uploadMesh } from '../src/engine/gl.js';
import { TILE_SIZE } from '../src/engine/math.js';
import {
  LIVING_SURFACE_SKIRT_FS,
  LIVING_SURFACE_SKIRT_VS,
  LIVING_SURFACE_SKY_FS,
  LIVING_SURFACE_SKY_VS,
  applyLivingSurfaceAtmosphere,
  buildLivingSurfaceMesh,
  compareHorizonPassPlans,
  createCampaignPropVisibilityMemory,
  drawLivingSurfacePass,
  isCampaignSurfaceMap,
  projectCampaignPropsForView,
  releaseLivingSurface,
  resolveHorizonPassPlan,
  resolveHorizonRenderMode,
  syncLivingSurfaceForMap,
  type CampaignScenePropInstance,
} from '../src/engine/render/livingSurface.js';
import {
  NON_SHADOW_PROP_TYPES,
  type CameraLike,
  type RenderMapLike,
  type RenderSimulationLike,
  type RendererContext,
} from '../src/engine/render/programsAndBuffers.js';
import { drawWorldRim } from '../src/engine/render/worldRim.js';
import { initTerrainRelief, releaseTerrainRelief } from '../src/engine/render/terrainRelief.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { generateMap } from '../src/game/mapGen.js';
import { computeSimCheckpointHash } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';

interface VerifyShaderSingleResult {
  ok: boolean;
  errors: string[];
}

interface VerifyShadersModule {
  compileShader: (opts: { name: string; source: string; stage: string }) => Promise<VerifyShaderSingleResult>;
}

const verifyShadersPath = '../tools/verify-shaders.mjs';
const { compileShader } = (await import(verifyShadersPath)) as VerifyShadersModule;

function makeMockRenderHarness(): {
  ctx: RendererContext;
  camera: CameraLike;
  counts: { drawElements: number; drawArrays: number; deletedBuffers: number; deletedPrograms: number };
} {
  const counts = { drawElements: 0, drawArrays: 0, deletedBuffers: 0, deletedPrograms: 0 };
  const noop = () => {};
  const gl = {
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    STATIC_DRAW: 0x88e4,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
    UNSIGNED_INT: 0x1405,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ACTIVE_UNIFORMS: 0x8b86,
    FRAMEBUFFER: 0x8d40,
    DEPTH_TEST: 0x0b71,
    LEQUAL: 0x0203,
    BLEND: 0x0be2,
    CULL_FACE: 0x0b44,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    isContextLost: () => false,
    createVertexArray: () => ({ id: 'vao' }),
    createBuffer: () => ({ id: 'buf' }),
    createShader: () => ({ id: 'sh' }),
    shaderSource: noop,
    compileShader: noop,
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader: noop,
    createProgram: () => ({ id: 'prog' }),
    attachShader: noop,
    linkProgram: noop,
    getProgramParameter: (_p: unknown, pname: number) => (pname === 0x8b86 ? 0 : true),
    getProgramInfoLog: () => '',
    getActiveUniform: () => null,
    getUniformLocation: () => null,
    deleteProgram: () => {
      counts.deletedPrograms++;
    },
    bindVertexArray: noop,
    bindBuffer: noop,
    bufferData: noop,
    vertexAttribPointer: noop,
    enableVertexAttribArray: noop,
    deleteVertexArray: noop,
    deleteBuffer: () => {
      counts.deletedBuffers++;
    },
    bindFramebuffer: noop,
    viewport: noop,
    enable: noop,
    disable: noop,
    depthFunc: noop,
    depthMask: noop,
    useProgram: noop,
    uniformMatrix4fv: noop,
    uniform3fv: noop,
    uniform3f: noop,
    uniform2f: noop,
    uniform1f: noop,
    uniform1i: noop,
    activeTexture: noop,
    bindTexture: noop,
    drawElements: () => {
      counts.drawElements++;
    },
    drawArrays: () => {
      counts.drawArrays++;
    },
  };

  const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const camera: CameraLike = {
    viewProj: identity,
    view: identity,
    eye: new Float32Array([96, 48, 132]),
    targetX: 96,
    targetZ: 96,
    height: 48,
  };
  const ctx = {
    gl,
    map: null,
    mapSize: 96,
    mapWorldSize: 192,
    terrainMesh: { vao: {} as WebGLVertexArrayObject, vbo: {} as WebGLBuffer, ebo: {} as WebGLBuffer, indexCount: 6 },
    _terrainVerts: null,
    _lastTerrainVersion: 0,
    _uboSyncedCam: camera,
    programs: {},
    sunDir: new Float32Array([0.4, 0.85, 0.35]),
    sunColor: new Float32Array([1.0, 0.96, 0.9]),
    hazeColor: new Float32Array([0.12, 0.14, 0.2]),
    gbuffer: { fbo: {} as WebGLFramebuffer, width: 640, height: 360 },
    quad: { vao: {} as WebGLVertexArrayObject, vbo: {} as WebGLBuffer, vertexCount: 6 },
    _envUniforms: { night: 0, wetness: 0, snow: 0, lightning: 0 },
    _stats: { drawCalls: 0, triangles: 0, fxVertices: 0, signageQuads: 0 },
    _ambientCullBounds: null,
  } as unknown as RendererContext;

  return { ctx, camera, counts };
}

test('Campaign maps resolve intact/rising living surface while skirmish keeps its orbital sky and parent world untouched', () => {
  const narrowStreet = generateMap('campaign_narrow_street', 3451) as unknown as RenderMapLike;
  const harbor = generateMap('campaign_flooded_harbor', 3452) as unknown as RenderMapLike;
  const pharmacy = generateMap('campaign_night_pharmacy', 3453) as unknown as RenderMapLike;
  const skirmishQuad = generateMap('quadrant_megaplex', 3454) as unknown as RenderMapLike;
  const skirmishRust = generateMap('rustbasin', 3455) as unknown as RenderMapLike;
  const skirmishHelios = generateMap('helios_commons', 3456) as unknown as RenderMapLike;

  for (const cmap of [narrowStreet, harbor, pharmacy]) {
    assert.equal(isCampaignSurfaceMap(cmap), true);
    assert.equal(resolveHorizonRenderMode(cmap), 'intact');
    const plan = resolveHorizonPassPlan(cmap);
    assert.equal(plan.mode, 'intact');
    assert.equal(plan.passes.drawLivingSurface, true);
    assert.equal(plan.passes.drawAtmosphericSkyDome, true);
    assert.equal(plan.passes.drawSpaceSky, false);
    assert.equal(plan.passes.drawWorldRim, false);
    assert.equal(plan.passes.drawHomeworld, false);
    assert.equal(plan.passes.drawOrbitalIslands, false);
    assert.equal(plan.passes.drawRisingFissures, false);
    assert.ok(plan.forbiddenElements.includes('starfield'));
    assert.ok(plan.forbiddenElements.includes('sheared_world_rim'));
    assert.ok(plan.forbiddenElements.includes('detached_orbital_islands'));
    assert.ok(plan.forbiddenElements.includes('fractured_homeworld_mesh'));
  }

  // Day 12 Fracture lift map defaults to 'rising' transition state
  const liftMap = {
    ...narrowStreet,
    campaign: { specId: 'last-lift', missionId: 'last-lift' },
  } as unknown as RenderMapLike;
  const risingPlan = resolveHorizonPassPlan(liftMap);
  assert.equal(risingPlan.mode, 'rising');
  assert.equal(risingPlan.passes.drawLivingSurface, true);
  assert.equal(risingPlan.passes.drawRisingFissures, true);
  assert.equal(risingPlan.passes.drawSpaceSky, true);
  assert.equal(risingPlan.passes.drawWorldRim, false);
  assert.equal(risingPlan.passes.drawHomeworld, false);
  assert.equal(risingPlan.passes.drawOrbitalIslands, false);

  // Weather rain attenuation tightens horizon fog distance cleanly
  const clearPlan = resolveHorizonPassPlan(harbor, 'intact', { wetness: 0, night: 0 });
  const rainPlan = resolveHorizonPassPlan(harbor, 'intact', { wetness: 1, night: 0.7 });
  assert.ok(rainPlan.fog.startWorld < clearPlan.fog.startWorld);
  assert.ok(rainPlan.fog.endWorld < clearPlan.fog.endWorld);

  // Skirmish maps ALWAYS stay fractured and preserve every orbital pass
  for (const smap of [skirmishQuad, skirmishRust, skirmishHelios]) {
    assert.equal(isCampaignSurfaceMap(smap), false);
    assert.equal(resolveHorizonRenderMode(smap), 'fractured');
    assert.equal(resolveHorizonRenderMode(smap, 'intact'), 'fractured');
    const comparison = compareHorizonPassPlans(narrowStreet, smap);
    assert.equal(comparison.disablesAllOrbitalPassesInIntact, true);
    assert.equal(comparison.preservesAllSkirmishPasses, true);
    assert.equal(comparison.skirmish.passes.drawSpaceSky, true);
    assert.equal(comparison.skirmish.passes.drawWorldRim, true);
    assert.equal(comparison.skirmish.passes.drawHomeworld, true);
    assert.equal(comparison.skirmish.passes.drawOrbitalIslands, true);
    assert.equal(comparison.skirmish.passes.drawLivingSurface, false);
  }
});

test('Mock WebGL2 dispatch suppresses worldRim/homeworld on intact campaign maps and is a complete no-op on skirmish maps', () => {
  const campaignMap = generateMap('campaign_narrow_street', 3457) as unknown as RenderMapLike;
  const skirmishMap = generateMap('quadrant_megaplex', 3458) as unknown as RenderMapLike;

  // 1. Intact campaign map: living surface draws skirt + sky; worldRim/homeworld draw nothing
  const camp = makeMockRenderHarness();
  camp.ctx.map = campaignMap;
  initTerrainRelief(camp.ctx, campaignMap);
  const campPlan = syncLivingSurfaceForMap(camp.ctx, campaignMap);
  assert.equal(campPlan.mode, 'intact');

  const hazeBefore = Array.from(camp.ctx.hazeColor);
  applyLivingSurfaceAtmosphere(camp.ctx, { map: campaignMap } as RenderSimulationLike);
  assert.notDeepEqual(Array.from(camp.ctx.hazeColor), hazeBefore);

  const drawsBeforeRim = camp.counts.drawElements + camp.counts.drawArrays;
  drawWorldRim(camp.ctx);
  assert.equal(camp.counts.drawElements + camp.counts.drawArrays, drawsBeforeRim, 'worldRim must be disabled');

  drawLivingSurfacePass(camp.ctx, { map: campaignMap } as RenderSimulationLike, camp.camera, 1.0);
  assert.equal(camp.counts.drawElements, 1, 'intact living surface must draw skirt mesh');
  assert.equal(camp.counts.drawArrays, 1, 'intact living surface must draw far-depth sky dome');

  // Transition intact -> rising -> fractured restores orbital worldRim cleanly
  const risePlan = syncLivingSurfaceForMap(camp.ctx, campaignMap, 'rising');
  assert.equal(risePlan.mode, 'rising');
  const fracPlan = syncLivingSurfaceForMap(camp.ctx, campaignMap, 'fractured');
  assert.equal(fracPlan.mode, 'fractured');
  const drawsBeforeRestoredRim = camp.counts.drawElements + camp.counts.drawArrays;
  drawWorldRim(camp.ctx);
  assert.ok(
    camp.counts.drawElements + camp.counts.drawArrays > drawsBeforeRestoredRim,
    'switching to fractured must restore worldRim'
  );
  releaseTerrainRelief(camp.ctx, true);
  releaseLivingSurface(camp.ctx, true);

  // 2. Skirmish map: worldRim stays active, haze untouched, livingSurface performs zero draws
  const skir = makeMockRenderHarness();
  skir.ctx.map = skirmishMap;
  const skirmishHazeBefore = Array.from(skir.ctx.hazeColor);
  initTerrainRelief(skir.ctx, skirmishMap);
  const skirPlan = syncLivingSurfaceForMap(skir.ctx, skirmishMap);
  assert.equal(skirPlan.mode, 'fractured');
  applyLivingSurfaceAtmosphere(skir.ctx, { map: skirmishMap } as RenderSimulationLike);
  assert.deepEqual(Array.from(skir.ctx.hazeColor), skirmishHazeBefore, 'skirmish haze must be untouched');

  drawLivingSurfacePass(skir.ctx, { map: skirmishMap } as RenderSimulationLike, skir.camera, 1.0);
  assert.equal(skir.counts.drawElements, 0, 'skirmish must skip living surface skirt');
  assert.equal(skir.counts.drawArrays, 0, 'skirmish must skip living surface sky dome');

  drawWorldRim(skir.ctx);
  assert.ok(skir.counts.drawElements > 0, 'skirmish must still render worldRim / orbital islands / homeworld');

  // Safe context-loss release (dispose = false) must not delete dead handles
  const deletedBeforeLoss = skir.counts.deletedBuffers;
  releaseLivingSurface(skir.ctx, false);
  releaseTerrainRelief(skir.ctx, false);
  assert.equal(skir.counts.deletedBuffers, deletedBeforeLoss);
});

test('Living-surface GLSL ES 3.00 shaders compile and validate cleanly for WebGL2', async () => {
  const shaders: Array<{ name: string; source: string; stage: 'vertex' | 'fragment' }> = [
    { name: 'livingSurfaceSkirt.vert', source: LIVING_SURFACE_SKIRT_VS, stage: 'vertex' },
    { name: 'livingSurfaceSkirt.frag', source: LIVING_SURFACE_SKIRT_FS, stage: 'fragment' },
    { name: 'livingSurfaceSky.vert', source: LIVING_SURFACE_SKY_VS, stage: 'vertex' },
    { name: 'livingSurfaceSky.frag', source: LIVING_SURFACE_SKY_FS, stage: 'fragment' },
  ];

  for (const sh of shaders) {
    const res = await compileShader(sh);
    assert.equal(res.ok, true, `${sh.name} failed GLSL validation:\n${res.errors.join('\n')}`);
  }
});

test('Living-surface skirt builds deterministically under 50ms with watertight perimeter continuity', () => {
  const harbor = generateMap('campaign_flooded_harbor', 3459) as unknown as RenderMapLike;

  assert.equal(buildLivingSurfaceMesh(harbor, 'fractured'), null);

  const intactA = buildLivingSurfaceMesh(harbor, 'intact');
  const intactB = buildLivingSurfaceMesh(harbor, 'intact');
  assert.ok(intactA && intactB);
  assert.deepEqual(intactA.skirt.vertices, intactB.skirt.vertices);
  assert.deepEqual(intactA.skirt.indices, intactB.skirt.indices);
  assert.ok(intactA.buildTimeMs < 50, `Expected intact skirt build < 50ms, took ${intactA.buildTimeMs.toFixed(2)}ms`);
  assert.ok(intactA.outerReach >= 900);
  assert.equal(intactA.skirt.vertices.length % VERTEX_STRIDE_FLOATS, 0);
  assert.ok(intactA.skirt.vertices.every(Number.isFinite));
  assert.ok(intactA.skirt.triangleCount > 400 && intactA.skirt.triangleCount < 8000);
  assert.ok(intactA.featureCounts.skylineBlocks > 0);
  assert.ok(intactA.featureCounts.steamPlumes > 0);
  assert.ok(intactA.featureCounts.railSpans > 0);
  assert.equal(intactA.featureCounts.risingSlabs, 0);

  // Verify skirt spans well beyond every side of the 192x192 map
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const v = intactA.skirt.vertices;
  for (let i = 0; i < v.length; i += VERTEX_STRIDE_FLOATS) {
    if (v[i] < minX) minX = v[i];
    if (v[i] > maxX) maxX = v[i];
    if (v[i + 2] < minZ) minZ = v[i + 2];
    if (v[i + 2] > maxZ) maxZ = v[i + 2];
  }
  assert.ok(minX < -700 && maxX > 892 && minZ < -700 && maxZ > 892, 'skirt must continuously cover distant horizon');

  // Verify rising mode builds quickly with staggered slabs and 3 ancient quarry fissure ribbons
  const rising = buildLivingSurfaceMesh(harbor, 'rising');
  assert.ok(rising);
  assert.ok(rising.buildTimeMs < 50, `Expected rising skirt build < 50ms, took ${rising.buildTimeMs.toFixed(2)}ms`);
  assert.ok(rising.skirt.vertices.every(Number.isFinite));
  assert.ok(rising.featureCounts.risingSlabs >= 16);
  assert.equal(rising.featureCounts.fissureRibbons, 3);
});

test('All 15 reusable campaign props register cleanly without ID collisions and stay within mesh/scale budgets', () => {
  const cpuModels = buildCpuModels();
  const scenery = cpuModels.scenery;
  assert.ok(scenery, 'cpuModels.scenery must be defined');
  const standaloneProps = createCampaignProps();
  const envSkinIds = new Set([
    ...Object.values(districtSkins).flat(),
    ...Object.values(variants).flat(),
    ...Object.keys(variantSource),
    ...softScenery,
  ]);

  assert.equal(CAMPAIGN_PROP_IDS.length, 15);
  for (const family of CAMPAIGN_PROP_FAMILIES) {
    const familyIds = CAMPAIGN_PROP_IDS.filter((id) => CAMPAIGN_PROP_SPECS[id].family === family);
    assert.equal(familyIds.length, 3, `Expected 3 variants in campaign prop family ${family}`);
  }

  for (const id of CAMPAIGN_PROP_IDS) {
    assert.equal(id in cpuModels.props, false, `${id} must stay out of cpuModels.props wave registry`);
    assert.equal(id in cpuModels.buildings, false, `${id} must not collide with building IDs`);
    assert.equal(id in cpuModels.units, false, `${id} must not collide with unit IDs`);
    assert.equal(id in cpuModels.features, false, `${id} must not collide with feature IDs`);
    assert.equal(envSkinIds.has(id), false, `${id} must not collide with skirmish environment scenery IDs`);
    assert.ok(scenery[id], `${id} must be registered in cpuModels.scenery`);
    assert.ok(standaloneProps[id], `${id} must be produced by createCampaignProps()`);
    assert.equal(NON_BUILDING_PROP_TYPES.has(id), true, `${id} must be marked non-building`);

    const def: ModelDef<CpuMesh> = scenery[id];
    assert.equal(def.mesh, def.parts.body.mesh, `${id} body part must reference root mesh`);
    const mesh = def.mesh!;
    assert.ok(mesh.vertices.length > 0 && mesh.vertices.length % VERTEX_STRIDE_FLOATS === 0);
    assert.ok(mesh.indices.length > 0 && mesh.indices.length % 3 === 0);
    assert.ok(mesh.vertices.every(Number.isFinite), `${id} vertices must be finite`);
    for (let i = 0; i < mesh.indices.length; i++) {
      assert.ok(mesh.indices[i] < mesh.vertexCount, `${id} index out of range`);
    }

    const metrics = measureCampaignPropGeometry(id, def);
    assert.ok(
      metrics.triangleCount > 0 && metrics.triangleCount < MAX_CAMPAIGN_PROP_TRIANGLES,
      `${id} triangle count ${metrics.triangleCount} exceeds budget ${MAX_CAMPAIGN_PROP_TRIANGLES}`
    );
    assert.ok(
      metrics.bounds.maxY <= MAX_CAMPAIGN_STREET_PROP_HEIGHT + 0.05,
      `${id} maxY ${metrics.bounds.maxY.toFixed(2)} exceeds command-height cap ${MAX_CAMPAIGN_STREET_PROP_HEIGHT}`
    );
    assert.ok(
      Number.isFinite(def.lotRadius) && (def.lotRadius ?? 0) >= metrics.lotRadius - 1e-5,
      `${id} lotRadius must enclose all horizontal vertices`
    );
  }

  // Non-shadow decals and plates are registered so hardware shadow pass skips ground-flush geometry
  for (const nonShadowId of CAMPAIGN_NON_SHADOW_PROP_IDS) {
    assert.equal(NON_SHADOW_PROP_TYPES.has(nonShadowId), true, `${nonShadowId} must skip shadow map`);
  }

  // Confirm createModelLibrary merges scenery into renderer-usable props cleanly
  const { ctx } = makeMockRenderHarness();
  const gpuLib = createModelLibrary(ctx.gl, uploadMesh);
  for (const id of CAMPAIGN_PROP_IDS) {
    assert.ok(gpuLib.props[id], `${id} must be uploaded into ModelLibrary.props`);
  }
});

test('Campaign props maintain >= 3:1 contrast and distinct silhouettes across dark, bright, and color-limited views', () => {
  const cpuModels = buildCpuModels();
  const scenery = cpuModels.scenery;
  assert.ok(scenery, 'cpuModels.scenery must be defined');

  for (const id of CAMPAIGN_PROP_IDS) {
    for (const viewMode of CAMPAIGN_READABILITY_VIEWS) {
      const report = evaluateCampaignPropReadability(id, viewMode);
      assert.equal(
        report.passesMinContrast,
        true,
        `${id} failed readability in ${viewMode}: internal=${report.internalContrastRatio.toFixed(2)}, backdrop=${report.backdropContrastRatio.toFixed(2)} (min ${MIN_CAMPAIGN_PROP_CONTRAST_RATIO})`
      );
    }
  }

  // Verify every family differentiates states by non-color silhouette + pattern tags + measured 3D geometry
  for (const family of CAMPAIGN_PROP_FAMILIES) {
    const ids = CAMPAIGN_PROP_IDS.filter((id) => CAMPAIGN_PROP_SPECS[id].family === family);
    const silhouettes = new Set(ids.map((id) => CAMPAIGN_PROP_SPECS[id].silhouetteTag));
    const patterns = new Set(ids.map((id) => CAMPAIGN_PROP_SPECS[id].patternTag));
    const geoSignatures = new Set(
      ids.map((id) => {
        const m = measureCampaignPropGeometry(id, scenery[id]);
        return `${m.triangleCount}:${m.height.toFixed(2)}:${m.width.toFixed(2)}:${m.centerClearanceY.toFixed(2)}`;
      })
    );
    assert.equal(silhouettes.size, 3, `${family} variants must have unique silhouette tags`);
    assert.equal(patterns.size, 3, `${family} variants must have unique pattern tags`);
    assert.equal(geoSignatures.size, 3, `${family} variants must have distinct 3D geometry profiles`);
  }

  // Doors must physically open along center vertical aperture so state reads even in flat monochrome
  const doorClosed = measureCampaignPropGeometry('campaign_door_shutter_closed', scenery.campaign_door_shutter_closed);
  const doorLatch = measureCampaignPropGeometry('campaign_door_shutter_latch', scenery.campaign_door_shutter_latch);
  const doorOpen = measureCampaignPropGeometry('campaign_door_shutter_open', scenery.campaign_door_shutter_open);
  assert.ok(
    doorClosed.centerClearanceY < 0.25 &&
      doorLatch.centerClearanceY >= 0.35 &&
      doorLatch.centerClearanceY < 1.2 &&
      doorOpen.centerClearanceY >= 1.6,
    `Door aperture must rise closed(${doorClosed.centerClearanceY.toFixed(2)}) < latch(${doorLatch.centerClearanceY.toFixed(2)}) < open(${doorOpen.centerClearanceY.toFixed(2)})`
  );

  // Exchange plates rise physically from idle -> armed -> handover
  const plateIdle = measureCampaignPropGeometry('campaign_plate_idle', scenery.campaign_plate_idle);
  const plateArmed = measureCampaignPropGeometry('campaign_plate_armed', scenery.campaign_plate_armed);
  const plateHandover = measureCampaignPropGeometry('campaign_plate_handover', scenery.campaign_plate_handover);
  assert.ok(plateIdle.height < plateArmed.height && plateArmed.height < plateHandover.height);
});

test('Collision separation keeps decals/plates walkable and off-lane solid props clear of 2-droid walkways', () => {
  // Route paint, exchange plates, and open door portals must never block pathing
  const expectedWalkable: CampaignPropVariantId[] = [
    'campaign_door_shutter_open',
    'campaign_paint_loading_bay',
    'campaign_paint_broken_yellow',
    'campaign_paint_lane_arrow',
    'campaign_plate_idle',
    'campaign_plate_armed',
    'campaign_plate_handover',
  ];
  assert.deepEqual([...CAMPAIGN_WALKABLE_PROP_IDS].sort(), [...expectedWalkable].sort());

  for (const id of expectedWalkable) {
    assert.equal(isCampaignPropPassable(id), true);
    const col = getCampaignPropCollision(id)!;
    assert.equal(col.blocksMovement, false);
    assert.equal(col.collisionRadiusWorld, 0);
    const clearance = checkWalkwayClearanceWithProp(id, 0);
    assert.equal(clearance.unobstructed, true);
    assert.equal(clearance.fitsTwoDroidsAbreast, true);
  }

  // Solid curb props (lamps, signs) placed on the curb edge leave >= 2 droids abreast unobstructed
  const curbProps: CampaignPropVariantId[] = [
    'campaign_lamp_service_lit',
    'campaign_lamp_cut_answering',
    'campaign_lamp_off',
    'campaign_sign_civic_stop',
    'campaign_sign_warning_shutter',
    'campaign_sign_district_pylon',
  ];
  for (const id of curbProps) {
    assert.equal(isCampaignPropPassable(id), false);
    const col = getCampaignPropCollision(id)!;
    assert.equal(col.blocksMovement, true);
    assert.ok(col.collisionRadiusWorld > 0 && col.collisionRadiusWorld <= 0.4);
    const curbCheck = checkWalkwayClearanceWithProp(id, 2.0, 4.0, 0.36);
    assert.equal(curbCheck.fitsTwoDroidsAbreast, true, `${id} on curb must preserve 2-droid walkway`);
    assert.ok(curbCheck.clearWidthWorld >= 3.5);
  }

  // Closed & latching doors actively block their portal threshold
  for (const id of ['campaign_door_shutter_closed', 'campaign_door_shutter_latch'] as const) {
    assert.equal(isCampaignPropPassable(id), false);
    assert.equal(getCampaignPropCollision(id)?.blocksMovement, true);
  }
});

test('Campaign scene prop visibility strictly obeys Fog of War with zero hidden-state leaks', () => {
  const sim = new Simulation({ mapId: 'campaign_narrow_street', enableAI: false, seed: 3460 });
  const mapSize = sim.map.size;
  const fog = new Uint8Array(mapSize * mapSize).fill(FOG_UNEXPLORED);
  const memory = createCampaignPropVisibilityMemory();

  const tileCenter = (tx: number, tz: number) => ({ x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE });
  const setTileFog = (tx: number, tz: number, state: number) => {
    fog[tz * mapSize + tx] = state;
  };

  const pUnexplored = tileCenter(12, 12);
  const pBriefed = tileCenter(18, 18);
  const pDoor = tileCenter(24, 24);
  const pPlate = tileCenter(30, 30);

  const props: CampaignScenePropInstance[] = [
    {
      id: 'hidden_lamp',
      family: 'lamp',
      ...pUnexplored,
      liveState: 'campaign_lamp_cut_answering',
    },
    {
      id: 'briefed_door',
      family: 'door',
      ...pBriefed,
      liveState: 'campaign_door_shutter_open',
      surveyedInBriefing: true,
    },
    {
      id: 'street_door',
      family: 'door',
      ...pDoor,
      liveState: 'campaign_door_shutter_latch',
    },
    {
      id: 'dock_plate',
      family: 'exchange_plate',
      ...pPlate,
      liveState: 'campaign_plate_armed',
    },
  ];

  // Phase 1: Everything unexplored -> only briefing-surveyed baseline renders (no live state leak!)
  const phase1 = projectCampaignPropsForView(sim as unknown as RenderSimulationLike, props, {
    viewerTeam: 0,
    fogOverride: fog,
    memory,
  });
  assert.equal(phase1.length, 1);
  assert.equal(phase1[0].id, 'briefed_door');
  assert.equal(phase1[0].modelId, 'campaign_door_shutter_closed', 'briefed unexplored door must show static baseline');
  assert.equal(phase1[0].dimmedMemory, true);

  // Phase 2: Scout reveals street_door & dock_plate -> live states render & record into memory
  setTileFog(24, 24, FOG_VISIBLE);
  setTileFog(30, 30, FOG_VISIBLE);
  const phase2 = projectCampaignPropsForView(sim as unknown as RenderSimulationLike, props, {
    viewerTeam: 0,
    fogOverride: fog,
    memory,
  });
  const byId2 = new Map(phase2.map((p) => [p.id, p]));
  assert.equal(byId2.has('hidden_lamp'), false);
  assert.equal(byId2.get('street_door')?.modelId, 'campaign_door_shutter_latch');
  assert.equal(byId2.get('street_door')?.dimmedMemory, false);
  assert.equal(byId2.get('dock_plate')?.modelId, 'campaign_plate_armed');

  // Phase 3: Vision drops to EXPLORED and unseen live states mutate -> must NOT leak unseen state!
  setTileFog(24, 24, FOG_EXPLORED);
  setTileFog(30, 30, FOG_EXPLORED);
  const mutatedProps: CampaignScenePropInstance[] = props.map((p) =>
    p.id === 'street_door'
      ? { ...p, liveState: 'campaign_door_shutter_open' }
      : p.id === 'dock_plate'
        ? { ...p, liveState: 'campaign_plate_handover' }
        : p
  );
  const phase3 = projectCampaignPropsForView(sim as unknown as RenderSimulationLike, mutatedProps, {
    viewerTeam: 0,
    fogOverride: fog,
    memory,
  });
  const byId3 = new Map(phase3.map((p) => [p.id, p]));
  assert.equal(byId3.get('street_door')?.modelId, 'campaign_door_shutter_latch', 'explored tile must not leak opening');
  assert.equal(byId3.get('street_door')?.dimmedMemory, true);
  assert.equal(byId3.get('dock_plate')?.modelId, 'campaign_plate_armed', 'explored tile must not leak handover');
  assert.ok((byId3.get('dock_plate')?.emissiveScale ?? 1) < 0.5);

  // Phase 4: Re-entering direct vision updates cleanly to live state
  setTileFog(24, 24, FOG_VISIBLE);
  const phase4 = projectCampaignPropsForView(sim as unknown as RenderSimulationLike, mutatedProps, {
    viewerTeam: 0,
    fogOverride: fog,
    memory,
  });
  const door4 = phase4.find((p) => p.id === 'street_door');
  assert.equal(door4?.modelId, 'campaign_door_shutter_open');
  assert.equal(door4?.dimmedMemory, false);

  // Phase 5: Observer view (viewerTeam: -1) sees all props live without mutating fog
  const observerView = projectCampaignPropsForView(sim as unknown as RenderSimulationLike, mutatedProps, {
    viewerTeam: -1,
    fogOverride: fog,
  });
  assert.equal(observerView.length, 4);
  assert.equal(observerView.find((p) => p.id === 'hidden_lamp')?.modelId, 'campaign_lamp_cut_answering');
});

test('Living-surface drawing and campaign prop projection leave Simulation checkpoint hashes 100% unchanged', () => {
  const sampleProps: CampaignScenePropInstance[] = [
    { id: 'd1', family: 'door', x: 64, z: 64, liveState: 'campaign_door_shutter_latch' },
    { id: 'l1', family: 'lamp', x: 70, z: 64, liveState: 'campaign_lamp_service_lit' },
    { id: 'r1', family: 'route_paint', x: 76, z: 64, liveState: 'campaign_paint_broken_yellow' },
    { id: 'p1', family: 'exchange_plate', x: 82, z: 64, liveState: 'campaign_plate_handover' },
    { id: 's1', family: 'sign', x: 88, z: 64, liveState: 'campaign_sign_warning_shutter' },
  ];

  for (const mapId of ['campaign_narrow_street', 'campaign_flooded_harbor', 'quadrant_megaplex']) {
    const sim = new Simulation({ mapId, enableAI: false, seed: 3461 });
    for (let tick = 0; tick < 8; tick++) {
      sim.step(1 / 20);
    }

    const hashBefore = computeSimCheckpointHash(sim as unknown as Parameters<typeof computeSimCheckpointHash>[0]);
    const heightsBefore = new Float32Array(sim.map.heights);
    const biomesBefore = new Uint8Array(sim.map.biomes);
    const walkBefore = new Uint8Array(sim.map.walkGrid);
    const fogBefore = new Uint8Array(sim.fog.grid);

    const { ctx, camera } = makeMockRenderHarness();
    const mapLike = sim.map as unknown as RenderMapLike;
    const simLike = sim as unknown as RenderSimulationLike;
    ctx.map = mapLike;

    initTerrainRelief(ctx, mapLike);
    syncLivingSurfaceForMap(ctx, mapLike);
    applyLivingSurfaceAtmosphere(ctx, simLike);
    drawLivingSurfacePass(ctx, simLike, camera, 12.5);
    drawWorldRim(ctx);
    const memory = createCampaignPropVisibilityMemory();
    projectCampaignPropsForView(simLike, sampleProps, { viewerTeam: 0, memory });
    releaseTerrainRelief(ctx, true);
    releaseLivingSurface(ctx, true);

    const hashAfter = computeSimCheckpointHash(sim as unknown as Parameters<typeof computeSimCheckpointHash>[0]);
    assert.equal(hashAfter, hashBefore, `Simulation checkpoint hash changed after drawing ${mapId}`);
    assert.deepEqual(sim.map.heights, heightsBefore, `map.heights mutated on ${mapId}`);
    assert.deepEqual(sim.map.biomes, biomesBefore, `map.biomes mutated on ${mapId}`);
    assert.deepEqual(sim.map.walkGrid, walkBefore, `map.walkGrid mutated on ${mapId}`);
    assert.deepEqual(sim.fog.grid, fogBefore, `fog.grid mutated on ${mapId}`);
  }
});
