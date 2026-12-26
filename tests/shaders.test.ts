import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import * as shaderExports from '../src/engine/shaders.js';
interface VerifyShaderAllResult {
  ok: boolean;
  count: number;
  elapsedMs: number;
  errors: Array<{ file: string; log: string }>;
}

interface VerifyShaderSingleResult {
  ok: boolean;
  errors: string[];
}

interface VerifyShadersModule {
  compileAllShaders: () => Promise<VerifyShaderAllResult>;
  compileShader: (opts: { name: string; source: string; stage: string }) => Promise<VerifyShaderSingleResult>;
}

const verifyShadersPath = '../tools/verify-shaders.mjs';
const { compileAllShaders, compileShader } = (await import(verifyShadersPath)) as VerifyShadersModule;
import {
  DEAD_COLOR_STYLE as BATCH_DEAD_COLOR_STYLE,
  isDeadPropColorStyle as batchIsDeadPropColorStyle,
} from '../src/engine/render/instancedBatches.js';
import {
  DEAD_COLOR_STYLE,
  isDeadPropColorStyle,
  resolvePropCityGlow,
} from '../src/engine/render/programsAndBuffers.js';
import { lightingMethods, resolveStaticPropPointLight } from '../src/engine/render/lighting.js';
import { collectVisibleSignageQuads } from '../src/engine/render/signagePass.js';
import {
  DECAL_ATLAS_SIZE,
  DECAL_HUE_ID,
  DECAL_ID,
  DECAL_STAIN_OVERLAY,
  GROUND_LAYER_COMBINED_BUDGET_BYTES,
  GROUND_LAYER_SIZE,
  HEIGHT_FIELD_MAX_Y,
  HEIGHT_FIELD_MIN_Y,
  applyThemeHazeColor,
  bakeGroundDecalMap,
  bakeGroundHeightField,
  bakeGroundLightMap,
  createGroundLayersState,
  encodeHeightFieldByte,
  getGroundLayerGpuMemoryBytes,
  resolveBaseThemeHazeRgb,
  syncGroundHeightFieldBuildings,
  syncGroundLightFogAndDestruction,
} from '../src/engine/render/groundLayers.js';
import { ARCHETYPE_THEMES, PRESET_MAP_THEMES } from '../src/game/map/mapThemes.js';

test('Every exported shader string starts with #version 300 es and has no unresolved @include', () => {
  const entries = Object.entries(shaderExports);
  assert.equal(entries.length, 41, `Expected 41 shader exports, got ${entries.length}`);

  for (const [name, source] of entries) {
    assert.equal(typeof source, 'string', `${name} must be a string`);
    assert.ok(source.startsWith('#version 300 es'), `${name} must start with #version 300 es`);
    assert.ok(!source.includes('@include'), `${name} contains unresolved @include directive`);
  }
});

test('All 40 GLSL shader files compile and validate cleanly for WebGL2 in under 1000ms', async () => {
  const result = await compileAllShaders();
  assert.equal(result.count, 40, `Expected 40 shader files, found ${result.count}`);
  assert.equal(
    result.errors.length,
    0,
    `Expected 0 shader compilation errors, got:\n${result.errors.map((e) => `${e.file}: ${e.log}`).join('\n')}`
  );
  assert.equal(result.ok, true);
  assert.ok(result.elapsedMs < 1000, `Expected shader validation < 1000ms, took ${result.elapsedMs.toFixed(1)}ms`);
});

test('Negative test: compiling an intentionally broken shader fails with undeclared identifier', async () => {
  const brokenFragmentShader = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  fragColor = vec4(tileUv, 0.0, 1.0);
}
`;
  const result = await compileShader({
    name: 'brokenTest.frag',
    source: brokenFragmentShader,
    stage: 'fragment',
  });
  assert.equal(result.ok, false, 'Broken shader must fail compilation');
  const combinedErrors = result.errors.join('\n');
  assert.ok(
    combinedErrors.includes("'tileUv' : undeclared identifier"),
    `Expected "'tileUv' : undeclared identifier" in error log, got: ${combinedErrors}`
  );
});

test('terrainCel.frag stays within 16 texture units and UBO shaders declare CommonLighting std140 block', () => {
  const { TERRAIN_CEL_FS } = shaderExports;
  const samplerMatches = TERRAIN_CEL_FS.match(/uniform\s+sampler2D\s+/g) || [];
  assert.ok(samplerMatches.length <= 16, `Expected <= 16 sampler2D uniforms, found ${samplerMatches.length}`);
  assert.ok(TERRAIN_CEL_FS.includes('uDisableWetCurbSsr'), 'terrainCel.frag must declare uDisableWetCurbSsr');
  assert.ok(TERRAIN_CEL_FS.includes('uBakedLightTex'), 'terrainCel.frag must declare uBakedLightTex');
  assert.ok(TERRAIN_CEL_FS.includes('uDecalMapTex'), 'terrainCel.frag must declare uDecalMapTex');
  assert.ok(TERRAIN_CEL_FS.includes('uDecalAtlasTex'), 'terrainCel.frag must declare uDecalAtlasTex');

  for (const [key, src] of [
    ['TERRAIN_CEL_VS', shaderExports.TERRAIN_CEL_VS],
    ['TERRAIN_CEL_FS', shaderExports.TERRAIN_CEL_FS],
    ['MESH_CEL_VS', shaderExports.MESH_CEL_VS],
    ['MESH_CEL_FS', shaderExports.MESH_CEL_FS],
    ['MESH_CEL_INSTANCED_VS', shaderExports.MESH_CEL_INSTANCED_VS],
    ['MESH_CEL_INSTANCED_FS', shaderExports.MESH_CEL_INSTANCED_FS],
    ['PROP_INSTANCED_VS', shaderExports.PROP_INSTANCED_VS],
    ['PROP_INSTANCED_FS', shaderExports.PROP_INSTANCED_FS],
    ['CRYSTAL_INSTANCED_VS', shaderExports.CRYSTAL_INSTANCED_VS],
    ['CRYSTAL_INSTANCED_FS', shaderExports.CRYSTAL_INSTANCED_FS],
    ['WAVE2_WATER_VS', shaderExports.WAVE2_WATER_VS],
    ['WAVE2_WATER_FS', shaderExports.WAVE2_WATER_FS],
    ['SIGNAGE_VS', shaderExports.SIGNAGE_VS],
    ['SIGNAGE_FS', shaderExports.SIGNAGE_FS],
    ['UNIT_OUTLINE_INSTANCED_VS', shaderExports.UNIT_OUTLINE_INSTANCED_VS],
    ['UNIT_OUTLINE_INSTANCED_FS', shaderExports.UNIT_OUTLINE_INSTANCED_FS],
  ]) {
    assert.ok(src.includes('layout(std140) uniform CommonLighting'), `${key} must declare std140 CommonLighting UBO`);
  }

  const signageSamplers = shaderExports.SIGNAGE_FS.match(/uniform\s+sampler2D\s+/g) || [];
  assert.ok(signageSamplers.length <= 16, `Expected <= 16 samplers in signage.frag, found ${signageSamplers.length}`);
  // What the signage shader does with these is checked by running its functions (tests/phase5Review.test.js).
});

test('Dead colour style (#77): DEAD_COLOR_STYLE === 10 exported cleanly and propInstanced shaders handle abandoned props', () => {
  assert.equal(DEAD_COLOR_STYLE, 10);
  assert.equal(BATCH_DEAD_COLOR_STYLE, 10);
  assert.equal(isDeadPropColorStyle(10), true);
  assert.equal(batchIsDeadPropColorStyle(10), true);

  for (const activeStyle of [-1, 0, 1, 5, 9, 11, 12, 13, 14, undefined, null, NaN]) {
    assert.equal(isDeadPropColorStyle(activeStyle), false, `Style ${String(activeStyle)} must not be treated as dead`);
  }

  const { PROP_INSTANCED_VS, PROP_INSTANCED_FS } = shaderExports;
  assert.ok(
    PROP_INSTANCED_VS.includes('else if (idx == 9)'),
    'propInstanced.vert must distinguish style 9 from dead 10 and Solarpunk 11..14'
  );
  assert.ok(
    PROP_INSTANCED_VS.includes('abs(styleIdx - 10.0) < 0.5'),
    'propInstanced.vert must treat only style 10 as dead so Solarpunk styles 11..14 stay active'
  );
  assert.ok(
    PROP_INSTANCED_VS.includes('aFlags.x > 0.1') && PROP_INSTANCED_VS.includes('aFlags.z <= 0.5'),
    'propInstanced.vert must weather both emissive sign/trim faces and unstyled props when dead'
  );

  assert.ok(
    PROP_INSTANCED_FS.includes('bool isDead = abs(vStyleIdx - 10.0) < 0.5;'),
    'propInstanced.frag must check abs(vStyleIdx - 10.0) < 0.5 so styles 11..14 stay active'
  );
  assert.ok(
    PROP_INSTANCED_FS.includes('float isLit = isDead ? 0.0'),
    'propInstanced.frag must force facade window isLit = 0.0 for dead props'
  );
  assert.ok(
    PROP_INSTANCED_FS.includes('windowGlow = isDead ? vec3(0.0)'),
    'propInstanced.frag must force windowGlow = vec3(0.0) for dead props'
  );
  assert.ok(
    PROP_INSTANCED_FS.includes('if (!isDead && vFlags.x > 0.1)'),
    'propInstanced.frag must suppress emissive vFlags.x > 0.1 glow on dead props'
  );
  assert.ok(
    PROP_INSTANCED_FS.includes('outEmissive = vec4(isDead ? vec3(0.0) : outGlow'),
    'propInstanced.frag must force emissive light to zero on dead props'
  );
});

test('Dead colour style (#77): suppresses point lights, city glow splats, and holographic signage quads', () => {
  const emitterTypes = ['streetLamp', 'holoBillboard', 'holoMall', 'megastructureRib'];

  for (const type of emitterTypes) {
    assert.ok(
      resolveStaticPropPointLight({ type, x: 100, z: 100, colorStyle: 0 }) !== null,
      `${type} with colorStyle 0 must emit a point light`
    );
    assert.ok(
      resolveStaticPropPointLight({ type, x: 100, z: 100 }) !== null,
      `${type} with undefined colorStyle must emit a point light`
    );
    assert.equal(
      resolveStaticPropPointLight({ type, x: 100, z: 100, colorStyle: DEAD_COLOR_STYLE }),
      null,
      `${type} with DEAD_COLOR_STYLE (10) must not emit a point light`
    );

    assert.ok(
      resolvePropCityGlow({ type, x: 100, z: 100, colorStyle: 0 }) !== null,
      `${type} with colorStyle 0 must contribute city glow`
    );
    assert.equal(
      resolvePropCityGlow({ type, x: 100, z: 100, colorStyle: DEAD_COLOR_STYLE }),
      null,
      `${type} with DEAD_COLOR_STYLE (10) must not wrap 10 % 10 === 0 or splat city glow`
    );
  }

  // Verify _gatherPointLights end-to-end with dead vs lit staticProps
  const makeMockCtx = (staticProps: Array<{ type: string; x: number; y: number; z: number; colorStyle: number }>) => ({
    _pointLightPosRad: new Float32Array(24 * 4),
    _pointLightColor: new Float32Array(24 * 4),
    _pointLightCount: 0,
    _envUniforms: { night: 1.0, wetness: 0.0 },
    staticProps,
    crystalInstData: new Float32Array(0),
    _voltaicInstData: new Float32Array(0),
    viridianInstCount: 0,
    voltaicInstCount: 0,
    _isWorldVisible: () => true,
    sampleTerrainHeight: () => 0,
  });

  type GatherCtx = ThisParameterType<typeof lightingMethods._gatherPointLights>;
  type GatherSim = Parameters<typeof lightingMethods._gatherPointLights>[0];
  type GatherCam = Parameters<typeof lightingMethods._gatherPointLights>[1];

  const deadOnlyCtx = makeMockCtx([
    { type: 'streetLamp', x: 100, y: 0, z: 100, colorStyle: DEAD_COLOR_STYLE },
    { type: 'holoMall', x: 112, y: 0, z: 100, colorStyle: DEAD_COLOR_STYLE },
    { type: 'megastructureRib', x: 100, y: 0, z: 114, colorStyle: DEAD_COLOR_STYLE },
  ]);
  lightingMethods._gatherPointLights.call(
    deadOnlyCtx as unknown as GatherCtx,
    { map: {} } as unknown as GatherSim,
    { targetX: 104, targetZ: 104 } as unknown as GatherCam
  );
  assert.equal(deadOnlyCtx._pointLightCount, 0, 'Dead-style props must emit zero point lights');

  const litCtx = makeMockCtx([
    { type: 'streetLamp', x: 100, y: 0, z: 100, colorStyle: 0 },
    { type: 'holoMall', x: 112, y: 0, z: 100, colorStyle: DEAD_COLOR_STYLE },
  ]);
  lightingMethods._gatherPointLights.call(
    litCtx as unknown as GatherCtx,
    { map: {} } as unknown as GatherSim,
    { targetX: 104, targetZ: 104 } as unknown as GatherCam
  );
  assert.equal(litCtx._pointLightCount, 1, 'Only active (non-dead) prop must emit a point light');

  // Verify signage overlay suppression for dead-style city props
  const activeQuads = collectVisibleSignageQuads({
    staticProps: [{ type: 'holoBillboard', x: 100, y: 0, z: 100, yaw: 0, scale: 1, colorStyle: 0 }],
    camTargetX: 100,
    camTargetZ: 100,
    ignoreFog: true,
  });
  assert.ok(activeQuads.length > 0, 'Active holoBillboard must emit signage quads');

  const deadQuads = collectVisibleSignageQuads({
    staticProps: [
      {
        type: 'holoBillboard',
        x: 100,
        y: 0,
        z: 100,
        yaw: 0,
        scale: 1,
        colorStyle: DEAD_COLOR_STYLE,
      },
    ],
    camTargetX: 100,
    camTargetZ: 100,
    ignoreFog: true,
  });
  assert.equal(deadQuads.length, 0, 'Dead-style holoBillboard must emit zero signage quads');
});

test('Baked light map (#82): 384x384 RGBA8 fog-aware baking and visible-only destruction updates', () => {
  const state = createGroundLayersState();
  assert.equal(state.size, GROUND_LAYER_SIZE);
  assert.equal(GROUND_LAYER_SIZE, 384);
  assert.equal(state.lightPixels.byteLength, 384 * 384 * 4);
  assert.ok(state.lightPixels.byteLength * 2 < GROUND_LAYER_COMBINED_BUDGET_BYTES);

  const mapSize = 192;
  const map = {
    size: mapSize,
    worldGraph: {
      links: [
        {
          cls: 'highway',
          state: 'intact',
          path: [
            [10, 10],
            [14, 10],
          ],
        },
      ],
    },
    urbanDistricts: [{ kind: 'commercial', cx: 30, cz: 30, radius: 6 }],
    ambientEmitters: [{ x: 101, z: 101, kind: 'flare', intensity: 1.0, color: '#ff6622' }],
    sceneSites: [
      {
        id: 's1',
        kitId: 'refinery_flare_works',
        state: 'intact',
        tx: 70,
        tz: 70,
        x: 141,
        z: 141,
        yaw: 0,
      },
    ],
    geoVents: [{ id: 'gv1', tx: 90, tz: 90, x: 181, z: 181 }],
    props: [
      {
        type: 'streetLamp',
        x: 241,
        y: 0,
        z: 241,
        tx: 120,
        tz: 120,
        colorStyle: 0,
        state: 'intact',
      },
    ],
  };

  bakeGroundLightMap(state, map as unknown as Parameters<typeof bakeGroundLightMap>[1]);

  const sampleRgb = (wx: number, wz: number): [number, number, number] => {
    const px = Math.floor((wx / (mapSize * 2)) * state.size);
    const pz = Math.floor((wz / (mapSize * 2)) * state.size);
    const o = (pz * state.size + px) * 4;
    return [state.lightPixels[o], state.lightPixels[o + 1], state.lightPixels[o + 2]];
  };

  // Links and districts are baked immediately so they shine through unexplored fog
  const [lr, lg, lb] = sampleRgb(24, 21);
  assert.ok(lr + lg + lb > 10, 'Road link should be lit in base layer through fog');
  const [dr, dg, db] = sampleRgb(61, 61);
  assert.ok(dr + dg + db > 10, 'District should be lit in base layer through fog');

  // Unexplored scene, emitter, hazard, and prop lights remain 0 under fog
  const fogGrid = new Uint8Array(mapSize * mapSize);
  const sim = { fog: { grid: fogGrid, version: 1 }, map };
  type LightSyncSim = Parameters<typeof syncGroundLightFogAndDestruction>[1];
  syncGroundLightFogAndDestruction(state, sim as unknown as LightSyncSim, false, map.props);

  assert.deepEqual(sampleRgb(101, 101), [0, 0, 0], 'Unexplored ambientEmitter must stay hidden');
  assert.deepEqual(sampleRgb(141, 141), [0, 0, 0], 'Unexplored sceneSite light must stay hidden');
  assert.deepEqual(sampleRgb(181, 181), [0, 0, 0], 'Unexplored hazard light must stay hidden');
  assert.deepEqual(sampleRgb(241, 241), [0, 0, 0], 'Unexplored prop lamp must stay hidden');

  // Explore the scene site: its kit light joins the light map
  const siteSum = () => {
    let sum = 0;
    for (let wz = 125; wz <= 157; wz += 2) for (let wx = 125; wx <= 157; wx += 2) sum += sampleRgb(wx, wz)[0];
    return sum;
  };
  assert.equal(siteSum(), 0, 'Nothing around the unexplored site is lit');
  for (let tz = 62; tz <= 78; tz++) for (let tx = 62; tx <= 78; tx++) fogGrid[tz * mapSize + tx] = 1;
  sim.fog.version = 2;
  syncGroundLightFogAndDestruction(state, sim as unknown as LightSyncSim, false, map.props);
  assert.ok(siteSum() > 200, 'The refinery_flare_works kit light joins once its tiles are explored');

  // Explore the prop lamp & hazard tiles (fog = 1)
  fogGrid[90 * mapSize + 90] = 1;
  fogGrid[120 * mapSize + 120] = 1;
  sim.fog.version = 3;
  const revealRes = syncGroundLightFogAndDestruction(state, sim as unknown as LightSyncSim, false, map.props);
  assert.equal(revealRes.updated, true);
  assert.equal(revealRes.revealedCount, 2);
  const [hr, hg] = sampleRgb(181, 181);
  assert.ok(hr > 20 && hg > 10, 'Explored geoVent hazard light should join baked light map');
  const [pr, pg] = sampleRgb(241, 241);
  assert.ok(pr > 20 && pg > 10, 'Explored streetLamp should join baked light map');

  // Destroy the lamp while its tile is only explored (fog = 1, NOT visible): texels must NOT change yet
  const litLamp = sampleRgb(241, 241);
  map.props[0].state = 'destroyed';
  const hiddenDestroyRes = syncGroundLightFogAndDestruction(state, sim as unknown as LightSyncSim, false, map.props);
  assert.equal(hiddenDestroyRes.extinguishedCount, 0);
  assert.deepEqual(sampleRgb(241, 241), litLamp, 'A lamp destroyed in fog stays lit until seen');

  // Once the tile becomes visible (fog = 2), the destroyed lamp's texels extinguish cleanly
  fogGrid[120 * mapSize + 120] = 2;
  sim.fog.version = 4;
  const visibleDestroyRes = syncGroundLightFogAndDestruction(state, sim as unknown as LightSyncSim, false, map.props);
  assert.equal(visibleDestroyRes.updated, true);
  assert.equal(visibleDestroyRes.extinguishedCount, 1);
  assert.deepEqual(sampleRgb(241, 241), [0, 0, 0], 'Destroyed lamp texels must extinguish once visible');
});

test('Ground decal layer (#83): < 2 MB combined memory, markings, hazard hues, stains, wet pads, track tint & walkGrid purity', () => {
  const state = createGroundLayersState();
  assert.equal(state.decalPixels.byteLength, 384 * 384 * 4);
  assert.equal(state.decalAtlasPixels.byteLength, DECAL_ATLAS_SIZE * DECAL_ATLAS_SIZE * 4);
  const combinedBytes = getGroundLayerGpuMemoryBytes(state);
  assert.ok(
    combinedBytes < GROUND_LAYER_COMBINED_BUDGET_BYTES,
    `Expected combined ground layer GPU memory < 2 MB, got ${combinedBytes} bytes`
  );
  assert.equal(DECAL_ID.ROAD_PAINT_RESERVED_START, 10);
  assert.equal(DECAL_ID.ROAD_PAINT_RESERVED_END, 15);

  const mapSize = 192;
  const walkGrid = new Uint8Array(mapSize * mapSize).fill(1);
  const buildGrid = new Uint8Array(mapSize * mapSize).fill(1);
  const walkSnap = walkGrid.slice();
  const buildSnap = buildGrid.slice();

  const map = {
    size: mapSize,
    walkGrid,
    buildGrid,
    worldGraph: {
      links: [
        {
          cls: 'track',
          state: 'intact',
          path: [
            [15, 15],
            [22, 15],
          ],
        },
      ],
    },
    sceneSites: [
      {
        id: 'heli',
        kitId: 'logistics_helipad_depot',
        state: 'intact',
        tx: 40,
        tz: 40,
        x: 81,
        z: 81,
        yaw: 0,
        padRadius: 2,
        wetApron: true, // set by the composer; the decal layer follows it
      },
      {
        id: 'motor',
        kitId: 'roadside_motor_pool',
        state: 'intact',
        tx: 60,
        tz: 40,
        x: 121,
        z: 81,
        yaw: 0.4,
      },
      {
        id: 'crash',
        kitId: 'crashed_ship',
        state: 'ruined',
        tx: 80,
        tz: 40,
        x: 161,
        z: 81,
        yaw: 0,
      },
    ],
    geoVents: [{ id: 'gv', tx: 100, tz: 60, x: 201, z: 121 }],
    cryoLeaks: [{ id: 'cl', tx: 120, tz: 60, x: 241, z: 121 }],
    streetTransformers: [{ id: 'st', tx: 140, tz: 60, x: 281, z: 121 }],
    seepNodes: [{ tx: 160, tz: 60, x: 321, z: 121 }],
  };

  bakeGroundDecalMap(state, map as unknown as Parameters<typeof bakeGroundDecalMap>[1]);

  // Must never mutate walkGrid or buildGrid
  assert.deepEqual(walkGrid, walkSnap, 'bakeGroundDecalMap must not alter walkGrid');
  assert.deepEqual(buildGrid, buildSnap, 'bakeGroundDecalMap must not alter buildGrid');

  const sampleDecal = (wx: number, wz: number) => {
    const px = Math.floor((wx / (mapSize * 2)) * state.size);
    const pz = Math.floor((wz / (mapSize * 2)) * state.size);
    const o = (pz * state.size + px) * 4;
    const r = state.decalPixels[o];
    const a = state.decalPixels[o + 3];
    return {
      decalId: r & 0x0f,
      hueId: (r >> 4) & 0x07,
      stainOverlay: (a >> 5) & 0x03,
      wetPad: (a & 0x80) !== 0,
    };
  };

  // Track link ballast tint
  const trackD = sampleDecal(36, 31);
  assert.equal(trackD.decalId, DECAL_ID.TRACK_BALLAST);
  assert.equal(trackD.hueId, DECAL_HUE_ID.TRACK);

  // Helipad H + oil stain + wet apron hook
  const heliD = sampleDecal(81, 81);
  assert.equal(heliD.decalId, DECAL_ID.HELIPAD_H);
  assert.equal(heliD.stainOverlay, DECAL_STAIN_OVERLAY.OIL);
  assert.equal(heliD.wetPad, true);

  // Parking bay markings
  const motorD = sampleDecal(121, 81);
  assert.equal(motorD.decalId, DECAL_ID.PARKING_BAY);

  // Crashed ship scorch stain
  const crashD = sampleDecal(161, 81);
  assert.equal(crashD.stainOverlay, DECAL_STAIN_OVERLAY.SCORCH);

  // Hazard #80 chevron rings in hazard family hues
  assert.equal(sampleDecal(201, 121).decalId, DECAL_ID.HAZARD_CHEVRON_RING);
  assert.equal(sampleDecal(201, 121).hueId, DECAL_HUE_ID.HEAT);
  assert.equal(sampleDecal(241, 121).decalId, DECAL_ID.HAZARD_CHEVRON_RING);
  assert.equal(sampleDecal(241, 121).hueId, DECAL_HUE_ID.CRYO);
  assert.equal(sampleDecal(281, 121).decalId, DECAL_ID.HAZARD_CHEVRON_RING);
  assert.equal(sampleDecal(281, 121).hueId, DECAL_HUE_ID.EMP);

  // Acid outfall stain fading outward
  const acidCenter = sampleDecal(321, 121);
  const acidOuter = sampleDecal(328, 121);
  assert.equal(acidCenter.decalId, DECAL_ID.ACID_STAIN);
  assert.equal(acidCenter.hueId, DECAL_HUE_ID.ACID);
  assert.equal(acidOuter.stainOverlay, DECAL_STAIN_OVERLAY.ACID);
});

test('Theme haze and sky look (#88): distinct haze RGB per theme at identical time of day + height/zoom fade', async () => {
  const wasteMap = { mapTheme: ARCHETYPE_THEMES.wasteland };
  const cityMap = { mapTheme: ARCHETYPE_THEMES.megacity };
  const marshMap = { mapTheme: ARCHETYPE_THEMES.acid_marsh };
  assert.ok(PRESET_MAP_THEMES.blackout_megaplex, 'blackout_megaplex has a preset theme');
  const blackoutMap = { mapTheme: PRESET_MAP_THEMES.blackout_megaplex };

  const simDay = { dayNight: { enabled: true, timeOfDay: 0.28 } };
  const simNight = { dayNight: { enabled: true, timeOfDay: 0.85 } };

  const outWasteDay = new Float32Array(3);
  const outCityDay = new Float32Array(3);
  const outMarshDay = new Float32Array(3);
  applyThemeHazeColor(wasteMap, simDay, { night: 0, snow: 0 }, outWasteDay);
  applyThemeHazeColor(cityMap, simDay, { night: 0, snow: 0 }, outCityDay);
  applyThemeHazeColor(marshMap, simDay, { night: 0, snow: 0 }, outMarshDay);

  const dist = (a: ArrayLike<number>, b: ArrayLike<number>): number =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  assert.ok(dist(outWasteDay, outCityDay) > 0.15, 'Wasteland vs Megacity day haze must differ measurably');
  assert.ok(dist(outCityDay, outMarshDay) > 0.08, 'Megacity vs Acid Marsh day haze must differ measurably');
  assert.ok(outWasteDay[0] > outWasteDay[2], 'Wasteland dust haze must be warm (R > B)');
  assert.ok(outCityDay[2] > outCityDay[0], 'Megacity haze must be cool slate (B > R)');

  const outWasteNight = new Float32Array(3);
  const outCityNight = new Float32Array(3);
  const outBlackoutNight = new Float32Array(3);
  applyThemeHazeColor(wasteMap, simNight, { night: 1, snow: 0 }, outWasteNight);
  applyThemeHazeColor(cityMap, simNight, { night: 1, snow: 0 }, outCityNight);
  applyThemeHazeColor(blackoutMap, simNight, { night: 1, snow: 0 }, outBlackoutNight);
  assert.ok(dist(outWasteNight, outCityNight) > 0.03, 'Different themes must stay distinct at identical night time');
  assert.ok(outBlackoutNight[2] < 0.2, 'Night haze must remain dark enough not to wash out night scenes');

  // Fallback by biome when mapTheme is absent
  const marshBiomes = new Uint8Array(64).fill(3);
  const urbanBiomes = new Uint8Array(64).fill(1);
  const marshFallback = resolveBaseThemeHazeRgb({ biomes: marshBiomes });
  const urbanFallback = resolveBaseThemeHazeRgb({ biomes: urbanBiomes });
  assert.ok(dist(marshFallback, urbanFallback) > 0.08, 'Biome fallback haze must distinguish marsh vs urban');

  // The composite pass feeds the theme haze and the camera height to the uniforms composite.frag declares
  const hazeColor = new Float32Array(outCityNight);
  const composite = await runPassAgainstShader('_drawCompositePass', shaderExports.COMPOSITE_FS, { hazeColor }, [
    { eye: [0, 63.5, 0] },
  ]);
  const hazeUniform = composite.uniforms.get('uHazeColor')?.[0] as Float32Array | undefined;
  assert.ok(hazeUniform);
  assert.deepEqual([...hazeUniform], [...hazeColor]);
  assert.deepEqual(composite.uniforms.get('uCameraHeight'), [63.5]);
  assert.deepEqual(composite.unboundSamplers, [], 'every composite.frag sampler gets a texture unit');
});

/**
 * Run a post-process pass with a recording WebGL stand-in whose program exposes exactly the uniforms
 * the shader source declares. Returns the values set per uniform and the texture bound per sampler.
 */
async function runPassAgainstShader(
  method: '_drawCompositePass' | '_drawRayTracePass',
  fragSource: string,
  extras: Record<string, unknown>,
  args: unknown[]
) {
  const { postProcessMethods } = await import('../src/engine/render/postProcess.js');
  const names = [
    ...[...fragSource.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]),
    ...[...fragSource.matchAll(/^#define\s+(u\w+)\s+/gm)].map((m) => m[1]),
  ];
  const samplers = [...fragSource.matchAll(/uniform\s+sampler2D\s+(\w+)\s*;/g)].map((m) => m[1]);
  const uniformsObj = Object.fromEntries(names.map((n) => [n, n]));
  const prog = { _uniforms: uniformsObj };
  const uniforms = new Map<string, unknown[]>();
  const unitTexture = new Map<number, unknown>();
  let activeUnit = 0;
  const gl = new Proxy(
    {},
    {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        if (/^TEXTURE(\d+)$/.test(prop)) return Number(prop.slice(7));
        if (/^[A-Z0-9_]+$/.test(prop)) return prop;
        return (...a: unknown[]) => {
          if (prop === 'activeTexture') activeUnit = a[0] as number;
          if (prop === 'bindTexture') unitTexture.set(activeUnit, a[1]);
          if (prop.startsWith('uniform') && typeof a[0] === 'string') {
            uniforms.set(a[0], prop.startsWith('uniformMatrix') ? a.slice(2) : a.slice(1));
          }
        };
      },
    }
  );
  const ctx = {
    gl,
    programs: { composite: prog, rtGi: prog, rtBlur: { _uniforms: {} } },
    gbuffer: { rt0: 'rt0', rt1: 'rt1', rt2: 'rt2', width: 640, height: 360 },
    bloom: { levels: [{ tex: 'bloom' }] },
    rtgi: { texA: 'rtA', texB: 'rtB', fboA: 'fboA', fboB: 'fboB', width: 160, height: 90 },
    quad: { vao: 'quad' },
    width: 640,
    height: 360,
    inkColor: new Float32Array([0, 0, 0]),
    hazeColor: new Float32Array([0, 0, 0]),
    graphics: { bloom: true, outlines: true, rayTracing: true },
    perfRelief: {},
    _envUniforms: { night: 1, wetness: 0, snow: 0, lightning: 0 },
    _stats: { drawCalls: 0, triangles: 0 },
    _cursorLight: null,
    sampleTerrainHeight: () => 0,
    mapWorldSize: 384,
    ...extras,
  };
  (postProcessMethods[method] as (...a: unknown[]) => void).apply(ctx, args);
  const samplerUnits = samplers.map((n) => uniforms.get(n)?.[0] as number);
  return {
    uniforms,
    samplerTexture: Object.fromEntries(samplers.map((n, i) => [n, unitTexture.get(samplerUnits[i])])),
    samplerUnits,
    unboundSamplers: samplers.filter((n) => !uniforms.has(n)),
  };
}

test('Height-field RTGI (#113): 384x384 RG8 height encoding, dynamic building sync, < 2 MB budget & shader invariants', async () => {
  const state = createGroundLayersState();
  assert.equal(state.heightFieldPixels.byteLength, 384 * 384 * 2);
  const totalBytes = getGroundLayerGpuMemoryBytes(state);
  assert.ok(
    totalBytes < GROUND_LAYER_COMBINED_BUDGET_BYTES,
    `Expected combined ground + height-field GPU memory < 2 MB, got ${totalBytes} bytes`
  );

  const mapSize = 192;
  const heights = new Float32Array(mapSize * mapSize).fill(0);
  // Elevate a plateau at tile (40, 40)
  heights[40 * mapSize + 40] = 4.0;
  const map = {
    size: mapSize,
    heights,
    props: [{ type: 'megaTower', x: 101, y: 0, z: 101, scale: 1.0, state: 'intact' }],
  };
  const modelLibrary = {
    props: { megaTower: { bounds: { minX: -2, minY: 0, minZ: -2, maxX: 2, maxY: 12, maxZ: 2 } } },
    buildings: { power: { bounds: { minX: -2, minY: 0, minZ: -2, maxX: 2, maxY: 5, maxZ: 2 } } },
  };

  bakeGroundHeightField(
    state,
    map as unknown as Parameters<typeof bakeGroundHeightField>[1],
    modelLibrary as unknown as Parameters<typeof bakeGroundHeightField>[2]
  );

  const sampleHF = (wx: number, wz: number) => {
    const px = Math.floor((wx / (mapSize * 2)) * state.size);
    const pz = Math.floor((wz / (mapSize * 2)) * state.size);
    const o = (pz * state.size + px) * 2;
    const decode = (b: number) => HEIGHT_FIELD_MIN_Y + (b / 255) * (HEIGHT_FIELD_MAX_Y - HEIGHT_FIELD_MIN_Y);
    return {
      terrainY: decode(state.heightFieldPixels[o]),
      topY: decode(state.heightFieldPixels[o + 1]),
    };
  };

  const plateau = sampleHF(81, 81);
  assert.ok(Math.abs(plateau.terrainY - 4.0) < 0.25, `Expected terrain height ~4.0, got ${plateau.terrainY}`);
  const tower = sampleHF(101, 101);
  assert.ok(tower.topY > 10.0, `Expected static megaTower top height > 10.0, got ${tower.topY}`);

  // Dynamic building stamps into G channel and clears cleanly when destroyed
  const sim = {
    terrainVersion: 1,
    buildings: [{ id: 1, type: 'power', tx: 60, tz: 60, w: 2, h: 2, hp: 100, buildProgress: 1.0 }],
  };
  const syncArgs = [
    sim as unknown as Parameters<typeof syncGroundHeightFieldBuildings>[1],
    map as unknown as Parameters<typeof syncGroundHeightFieldBuildings>[2],
    modelLibrary as unknown as Parameters<typeof syncGroundHeightFieldBuildings>[3],
  ] as const;
  const updatedAdd = syncGroundHeightFieldBuildings(state, ...syncArgs);
  assert.equal(updatedAdd, true);
  assert.ok(sampleHF(122, 122).topY > 4.0, 'Live building must raise height-field top channel');

  // Idle frame does zero work
  assert.equal(syncGroundHeightFieldBuildings(state, ...syncArgs), false);

  // Destroyed building clears top channel back to ground
  sim.buildings[0].hp = 0;
  const updatedDel = syncGroundHeightFieldBuildings(state, ...syncArgs);
  assert.equal(updatedDel, true);
  assert.ok(sampleHF(122, 122).topY < 0.5, 'Destroyed building must clear height-field top channel');
  assert.equal(
    encodeHeightFieldByte(0),
    Math.round(((0 - HEIGHT_FIELD_MIN_Y) / (HEIGHT_FIELD_MAX_Y - HEIGHT_FIELD_MIN_Y)) * 255)
  );

  // The traced pass binds the height field and the baked light map to the samplers rtGi.frag declares,
  // each on its own unit, within the 16-unit budget, and turns the trace on.
  const bakedLightTex = { name: 'bakedLight' };
  const heightFieldTex = { name: 'heightField' };
  const rt = await runPassAgainstShader(
    '_drawRayTracePass',
    shaderExports.RT_GI_FS,
    { bakedLightTex, heightFieldTex },
    [1, { invViewProj: new Float32Array(16), eye: [0, 60, 0] }]
  );
  assert.deepEqual(rt.unboundSamplers, [], 'every rtGi.frag sampler gets a texture unit');
  assert.equal(new Set(rt.samplerUnits).size, rt.samplerUnits.length, 'samplers use distinct units');
  assert.ok(rt.samplerUnits.every((unit) => unit >= 0 && unit < 16));
  assert.equal(rt.samplerTexture.uHeightFieldTex, heightFieldTex);
  assert.equal(rt.samplerTexture.uBakedLightTex, bakedLightTex);
  assert.deepEqual(rt.uniforms.get('uHasHeightField'), [1]);
  // Rays keep their length on screen when the target is smaller than half the canvas.
  assert.deepEqual(rt.uniforms.get('uResolution'), [320, 180]);
});

test('#221: Bloom chain, half-res GBuffer offset, HDR sub-1.0 math, SDR sRGB, light-view snap & panelInkTex periodicity', async () => {
  const { postProcessMethods } = await import('../src/engine/render/postProcess.js');
  const { configureHdrDrawingBuffer } = await import('../src/engine/gl.js');
  const { createProceduralTextures } = await import('../src/engine/proceduralTextures.js');
  const { Mat4 } = await import('../src/engine/math.js');

  // 1. The bloom chain halves the glow step by step, then adds every size back into the next larger one
  const draws: Array<{ tex: unknown; texelSize: number[] | null; into: unknown; fromPaint: number | null }> = [];
  let texelSize: number[] | null = null;
  let tex: unknown = null;
  let into: unknown = null;
  let fromPaint: number | null = null;
  const bloomGl = new Proxy(
    {},
    {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        if (prop === 'TEXTURE0') return 0;
        if (/^[A-Z0-9_]+$/.test(prop)) return prop;
        return (...a: unknown[]) => {
          if (prop === 'bindTexture') tex = a[1];
          if (prop === 'bindFramebuffer') into = a[1];
          if (prop === 'uniform2f') texelSize = a.slice(1) as number[];
          if (prop === 'uniform1f' && a[0] === 'uFromPaint') fromPaint = a[1] as number;
          if (prop === 'drawArrays') draws.push({ tex, texelSize, into, fromPaint });
        };
      },
    }
  );
  const level = (n: number) => ({ fbo: `fbo${n}`, tex: `tex${n}`, width: 640 >> n, height: 360 >> n });
  const bloomStats = { drawCalls: 0, triangles: 0 };
  postProcessMethods._drawBloomPass.call({
    gl: bloomGl,
    programs: {
      bloomDown: { _uniforms: { uTexelSize: 'uTexelSize', uTex: 'uTex', uFromPaint: 'uFromPaint' } },
      bloomUp: { _uniforms: { uTexelSize: 'uTexelSize', uTex: 'uTex', uSpread: 'uSpread' } },
    },
    gbuffer: { width: 1280, height: 720, rt2: 'gbRt2' },
    bloom: { width: 640, height: 360, levels: [level(0), level(1), level(2)] },
    quad: { vao: 'quad' },
    _stats: bloomStats,
  } as unknown as ThisParameterType<typeof postProcessMethods._drawBloomPass>);
  assert.deepEqual(
    draws.map((d) => [d.tex, d.into]),
    [
      ['gbRt2', 'fbo0'],
      ['tex0', 'fbo1'],
      ['tex1', 'fbo2'],
      ['tex2', 'fbo1'],
      ['tex1', 'fbo0'],
    ]
  );
  assert.deepEqual(draws[0].texelSize, [1 / 1280, 1 / 720]);
  assert.deepEqual(draws[1].texelSize, [1 / 640, 1 / 360]);
  assert.deepEqual(
    draws.slice(0, 3).map((d) => d.fromPaint),
    [1, 0, 0],
    'only the first step reads paint, the rest already hold light'
  );
  assert.equal(bloomStats.drawCalls, 5);

  // 2. Half-res RT-GI/RT-Blur G-buffer center offset & shader safeguards
  assert.match(shaderExports.RT_GI_FS, /sampleGBufferNormalDepthId\(/);
  assert.match(shaderExports.RT_GI_FS, /0\.5\s*\*\s*invSz/);
  assert.match(shaderExports.RT_BLUR_FS, /sampleGBufferNormalDepthId\(/);
  assert.match(shaderExports.RT_BLUR_FS, /0\.5\s*\*\s*invSz/);
  assert.match(shaderExports.MESH_CEL_FS, /uvDepth\.z\s*<=\s*0\.001/);
  assert.match(shaderExports.COMPOSITE_FS, /vec3 paint = clamp\(vividPaint\(inked\), 0\.0, 1\.0\);/);
  assert.match(shaderExports.COMPOSITE_FS, /lightOverPaint\(srgbToLinear\(paint\), light, uFilmStock\)/);
  assert.match(shaderExports.COMPOSITE_FS, /pow\(max\(\(x \+ 0\.055\) \/ 1\.055, vec3\(1e-5\)\), vec3\(2\.4\)\)/);
  assert.match(shaderExports.COMPOSITE_FS, /0\.2126,\s*0\.7152,\s*0\.0722/);
  assert.match(shaderExports.MESH_CEL_FS, /0\.2126,\s*0\.7152,\s*0\.0722/);
  assert.match(shaderExports.SIGNAGE_FS, /gl_FrontFacing \? 1\.0 : -1\.0/);
  assert.match(shaderExports.SIGNAGE_FS, /glowCol = spriteCol \* emBoost \* fogVis \* introWave;/);

  // Decorrelated IGN dither between world-pass commonLighting and screen-pass composite
  const commonDither = shaderExports.MESH_CEL_FS.match(/float ignTriangularDither\(vec2 p\)\s*\{([^}]+)\}/)?.[1] || '';
  const compDither = shaderExports.COMPOSITE_FS.match(/float ignTriangularDither\(vec2 p\)\s*\{([^}]+)\}/)?.[1] || '';
  assert.ok(
    commonDither && compDither && commonDither !== compDither,
    'IGN dither must differ across world and screen passes'
  );

  // 3. SDR drawingBufferColorSpace must always resolve to 'srgb' when HDR is inactive (no P3 over-saturation)
  const fakeSdrGl = { drawingBufferColorSpace: 'display-p3', unpackColorSpace: 'display-p3' };
  const sdrCfg = configureHdrDrawingBuffer(fakeSdrGl as unknown as WebGL2RenderingContext, 1280, 720, {
    hdrEnabled: false,
    wideGamutSdr: true,
  });
  assert.equal(sdrCfg.hdrActive, false);
  assert.equal(sdrCfg.colorSpace, 'srgb');
  assert.equal(fakeSdrGl.drawingBufferColorSpace, 'srgb');

  // 4. Light-view XY shadow snap keeps a fixed world point at identical fractional texel across camera pans
  const lightCtx = {
    sunDir: new Float32Array([0.58, 0.72, 0.38]),
    mapWorldSize: 384,
    _lightTarget: new Float32Array(3),
    _lightEye: new Float32Array(3),
    _lightUp: new Float32Array([0, 1, 0]),
    _lightView: Mat4.create(),
    _lightProj: Mat4.create(),
    _lightViewProj: Mat4.create(),
    _getShadowHalfSpan: lightingMethods._getShadowHalfSpan,
  };
  const worldPt = [120, 4, 90];
  const shadowTexelPhase = (mvp: Float32Array): [number, number] => {
    const xClip = mvp[0] * worldPt[0] + mvp[4] * worldPt[1] + mvp[8] * worldPt[2] + mvp[12];
    const yClip = mvp[1] * worldPt[0] + mvp[5] * worldPt[1] + mvp[9] * worldPt[2] + mvp[13];
    const tx = (xClip * 0.5 + 0.5) * 2048;
    const ty = (yClip * 0.5 + 0.5) * 2048;
    return [tx - Math.floor(tx), ty - Math.floor(ty)];
  };
  type LightMatrixCtx = ThisParameterType<typeof lightingMethods._updateLightMatrix>;
  type LightMatrixCam = Parameters<typeof lightingMethods._updateLightMatrix>[0];
  lightingMethods._updateLightMatrix.call(
    lightCtx as unknown as LightMatrixCtx,
    {
      targetX: 100.13,
      targetZ: 100.27,
      height: 48,
    } as unknown as LightMatrixCam
  );
  const phaseA = shadowTexelPhase(lightCtx._lightViewProj);
  lightingMethods._updateLightMatrix.call(
    lightCtx as unknown as LightMatrixCtx,
    {
      targetX: 100.71,
      targetZ: 100.89,
      height: 48,
    } as unknown as LightMatrixCam
  );
  const phaseB = shadowTexelPhase(lightCtx._lightViewProj);
  assert.ok(
    Math.abs(phaseA[0] - phaseB[0]) < 1e-3 || Math.abs(Math.abs(phaseA[0] - phaseB[0]) - 1) < 1e-3,
    `Shadow X fractional texel phase drifted across pan: ${phaseA[0]} vs ${phaseB[0]}`
  );
  assert.ok(
    Math.abs(phaseA[1] - phaseB[1]) < 1e-3 || Math.abs(Math.abs(phaseA[1] - phaseB[1]) - 1) < 1e-3,
    `Shadow Y fractional texel phase drifted across pan: ${phaseA[1]} vs ${phaseB[1]}`
  );

  // 5. panelInkTex alpha channel is strictly 1-periodic across REPEAT boundary (y=0 vs y=size-1)
  const uploadedTextures: Array<{ w: number; h: number; pixels: Uint8Array }> = [];
  const texGl = {
    TEXTURE_2D: 0x0de1,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    LINEAR_MIPMAP_LINEAR: 0x2703,
    LINEAR: 0x2601,
    REPEAT: 0x2901,
    CLAMP_TO_EDGE: 0x812f,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    UNPACK_ALIGNMENT: 0x0cf5,
    createTexture: () => ({ id: uploadedTextures.length }),
    bindTexture: () => {},
    pixelStorei: () => {},
    texParameteri: () => {},
    generateMipmap: () => {},
    texImage2D: (
      _t: number,
      _l: number,
      _ifmt: number,
      w: number,
      h: number,
      _b: number,
      _fmt: number,
      _type: number,
      pixels: ArrayBufferView
    ) => {
      uploadedTextures.push({ w, h, pixels: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength) });
    },
    getExtension: () => null,
  };
  createProceduralTextures(texGl as unknown as WebGL2RenderingContext);
  const panelTex = uploadedTextures.find((t) => t.w === 256 && t.h === 256);
  assert.ok(panelTex, 'panelInkTex 256x256 generated');
  let maxRowDiff = 0;
  for (let x = 0; x < 256; x++) {
    const topA = panelTex.pixels[x * 4 + 3];
    const botA = panelTex.pixels[(255 * 256 + x) * 4 + 3];
    maxRowDiff = Math.max(maxRowDiff, Math.abs(topA - botA));
  }
  assert.ok(maxRowDiff <= 8, `panelInkTex top/bottom alpha seam too large: ${maxRowDiff}`);
});

test('the ground and rim shaders keep all screen-space derivatives in uniform control flow (Apple M5 / Metal 4 AGX safety)', () => {
  const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const { TERRAIN_CEL_FS, WORLD_RIM_FS } = shaderExports;
  for (const [name, source] of Object.entries({ TERRAIN_CEL_FS, WORLD_RIM_FS })) {
    const code = stripComments(source);
    const mainStart = code.indexOf('void main()');
    assert.ok(mainStart > 0, `${name} must define void main()`);
    const derivative = /\b(dFdx|dFdy|fwidth)\s*\(/;
    assert.equal(
      derivative.test(code.slice(0, mainStart)),
      false,
      `Helper functions included by ${name} (such as shadeHomeworld/shadeWorldRim) must not call dFdx/dFdy/fwidth inside divergent branches`
    );
    const mainBody = code.slice(mainStart);
    const firstBranch = mainBody.search(/\bif\s*\(/);
    assert.ok(firstBranch > 0, `${name} main() should contain branches`);
    assert.equal(
      derivative.test(mainBody.slice(firstBranch)),
      false,
      `${name} must hoist all dFdx/dFdy/fwidth calls above the first branch in main()`
    );
  }
});

test('the ground and the world below it are separate programs, since Metal cannot build them as one in Firefox', () => {
  const { TERRAIN_CEL_FS, WORLD_RIM_FS } = shaderExports;
  assert.equal(/shadeWorldRim|shadeHomeworld/.test(TERRAIN_CEL_FS), false);
  assert.ok(/shadeWorldRim/.test(WORLD_RIM_FS) && /shadeHomeworld/.test(WORLD_RIM_FS));
  assert.equal(/seepSurface\(vWorldPos|uDecalMapTex/.test(WORLD_RIM_FS), false);
});

test('instanced cel fits conservative WebGL2 attribute and varying budgets', () => {
  const vertex = shaderExports.MESH_CEL_INSTANCED_VS;
  assert.ok((vertex.match(/^layout\(location.* in /gm) ?? []).length <= 13);
  assert.ok((vertex.match(/^(flat )?out vec/gm) ?? []).length <= 13);
  assert.match(shaderExports.MESH_CEL_FS, /sampler2DShadow uShadowMap/);
  assert.match(shaderExports.MESH_CEL_INSTANCED_FS, /#define INSTANCED/);
});
