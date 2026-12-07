import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';

import { DISTRICT_STYLE_NEONS, PALETTE, SOLARPUNK_TERRAIN_PALETTE, isSolarpunkMap } from '../src/assets/palette.js';
import { BIOME, DEAD_COLOR_STYLE, hazardHueBandOf } from '../src/game/map/constants.js';
import { buildTerrainMesh } from '../src/game/map/terrainMesh.js';
import { DISTRICT_STYLE_HEX, DISTRICT_STYLE_PRESETS } from '../src/ui/minimap.js';
import {
  PROP_INSTANCED_VS,
  PROP_INSTANCED_FS,
  SHADOW_INSTANCED_VS,
  TERRAIN_CEL_FS,
  WAVE2_WATER_FS,
  SIGNAGE_FS,
} from '../src/engine/shaders.js';
import { lightingMethods } from '../src/engine/render/lighting.js';
import { applyThemeHazeColor } from '../src/engine/render/groundLayers.js';
import {
  HtmlSignageAtlas,
  SOLARPUNK_SIGNAGE_POSTERS,
  extractSignageStateFromSim,
} from '../src/engine/htmlSignageAtlas.js';
import { collectVisibleSignageQuads } from '../src/engine/render/signagePass.js';
import { collectSolarpunkBirdFlocks, fxDronesAndTrafficMethods } from '../src/engine/render/fxDronesAndTraffic.js';
import { MAP_SIZE } from '../src/engine/math.js';

test('Solarpunk district palettes [11..14] stay strictly outside all 4 hazard hue bands (#80)', () => {
  assert.equal(DEAD_COLOR_STYLE, 10);
  assert.equal(DISTRICT_STYLE_NEONS.length, 15);
  assert.equal(DISTRICT_STYLE_HEX.length, 15);

  for (const idx of [10, 11, 12, 13, 14]) {
    const neons = DISTRICT_STYLE_NEONS[idx];
    assert.ok(neons, `DISTRICT_STYLE_NEONS[${idx}] must exist`);
    assert.equal(
      hazardHueBandOf([neons[0], neons[1], neons[2]]),
      null,
      `DISTRICT_STYLE_NEONS[${idx}] glow A must stay outside hazard hue bands`
    );
    assert.equal(
      hazardHueBandOf([neons[3], neons[4], neons[5]]),
      null,
      `DISTRICT_STYLE_NEONS[${idx}] glow B must stay outside hazard hue bands`
    );
    assert.equal(
      hazardHueBandOf(DISTRICT_STYLE_HEX[idx]),
      null,
      `DISTRICT_STYLE_HEX[${idx}] (${DISTRICT_STYLE_HEX[idx]}) must stay outside hazard hue bands`
    );
  }

  for (const [mode, list] of Object.entries(DISTRICT_STYLE_PRESETS)) {
    assert.equal(list.length, 15, `DISTRICT_STYLE_PRESETS.${mode} must cover indices 0..14`);
  }

  for (const idx of [11, 12, 13, 14]) {
    assert.ok(
      PROP_INSTANCED_VS.includes(`else if (idx == ${idx})`),
      `propInstanced.vert must define resolveBuildingPalette case ${idx}`
    );
  }
  assert.ok(PROP_INSTANCED_VS.includes('bool isDeadStyle = abs(styleIdx - 10.0) < 0.5;'));
  assert.ok(PROP_INSTANCED_FS.includes('bool isDead = abs(vStyleIdx - 10.0) < 0.5;'));
  assert.ok(SHADOW_INSTANCED_VS.includes('bool isDeadStyle = abs(iRotPhaseType.z - 10.0) < 0.5;'));
  assert.ok(TERRAIN_CEL_FS.includes('uSolarpunkMode'));
  assert.ok(WAVE2_WATER_FS.includes('uSolarpunkMode'));
  assert.ok(SIGNAGE_FS.includes('uSolarpunkMode'));
});

test('isSolarpunkMap strictly isolates Solarpunk from all cyberpunk maps', () => {
  assert.equal(isSolarpunkMap(null), false);
  assert.equal(isSolarpunkMap({ id: 'neon_basin', theme: 'megacity' }), false);
  assert.equal(isSolarpunkMap({ id: 'helios_commons' }), true);
  assert.equal(isSolarpunkMap({ theme: 'solarpunk' }), true);
  assert.equal(isSolarpunkMap({ mapTheme: { assetPack: 'solarpunk' } }), true);
});

test('Solarpunk terrainMesh uses travertine/sandstone/turquoise/limestone while keeping cyberpunk identical', () => {
  const N = MAP_SIZE * MAP_SIZE;
  const stride = MAP_SIZE + 1;
  const makeMap = (solarpunk: boolean) => {
    const biomes = new Uint8Array(N);
    const heights = new Float32Array(N);
    const moisture = new Float32Array(N);
    const cornerHeights = new Float32Array(stride * stride);
    // Tile (10,10)=CONCRETE, (20,10)=ASPHALT, (30,10)=MARSH, (40,10)=WATER, (50,10)=FORD, (60,10)=CLIFF
    biomes[10 * MAP_SIZE + 10] = BIOME.CONCRETE;
    biomes[10 * MAP_SIZE + 20] = BIOME.ASPHALT;
    biomes[10 * MAP_SIZE + 30] = BIOME.MARSH;
    biomes[10 * MAP_SIZE + 40] = BIOME.WATER;
    biomes[10 * MAP_SIZE + 50] = BIOME.FORD;
    biomes[10 * MAP_SIZE + 60] = BIOME.CLIFF;
    return {
      id: solarpunk ? 'helios_commons' : 'neon_basin',
      theme: solarpunk ? 'solarpunk' : 'megacity',
      seed: 42,
      biomes,
      heights,
      moisture,
      cornerHeights,
      baseCornerHeights: new Float32Array(cornerHeights),
      mapTheme: solarpunk
        ? { id: 'helios_commons', assetPack: 'solarpunk', ground: ['#7f8f64', '#5a6849', '#b8a982'] }
        : undefined,
    };
  };

  const spMap = makeMap(true);
  const cpMap = makeMap(false);
  buildTerrainMesh(spMap as unknown as Parameters<typeof buildTerrainMesh>[0]);
  buildTerrainMesh(cpMap as unknown as Parameters<typeof buildTerrainMesh>[0]);

  const spR = (spMap as unknown as { _baseCornerR: Float32Array })._baseCornerR;
  const spG = (spMap as unknown as { _baseCornerG: Float32Array })._baseCornerG;
  const spB = (spMap as unknown as { _baseCornerB: Float32Array })._baseCornerB;
  const cpR = (cpMap as unknown as { _baseCornerR: Float32Array })._baseCornerR;
  const cpB = (cpMap as unknown as { _baseCornerB: Float32Array })._baseCornerB;

  // Concrete corner (10,10) should be warm sunlit travertine (much brighter & warmer than dark cyberpunk concrete)
  const cIdx = 10 * stride + 10;
  assert.ok(
    spR[cIdx] > cpR[cIdx] + 0.15,
    `Solarpunk travertine R (${spR[cIdx]}) should be brighter than cyberpunk (${cpR[cIdx]})`
  );
  assert.ok(spR[cIdx] > spB[cIdx], 'Solarpunk travertine must be warm (R > B)');

  // Asphalt corner (20,10) should be pale sandstone promenade (much brighter than dark asphalt)
  const aIdx = 10 * stride + 20;
  assert.ok(spR[aIdx] > cpR[aIdx] + 0.15, 'Solarpunk promenade should be much brighter than dark asphalt');

  // Water corner (40,10) should be brighter turquoise
  const wIdx = 10 * stride + 40;
  assert.ok(spG[wIdx] > 0.42 && spB[wIdx] > cpB[wIdx], 'Solarpunk water should be luminous turquoise');
});

test('Solarpunk daylight -> breathable indigo-teal twilight lighting & haze curves', () => {
  const makeCtx = (map: Record<string, unknown>) => ({
    map,
    sunDir: new Float32Array(3),
    sunColor: new Float32Array(3),
    skyAmbient: new Float32Array(3),
    shadowTint: new Float32Array(3),
    hazeColor: new Float32Array(3),
    _envUniforms: { snow: 0, wetness: 0, night: 0, lightning: 0, disasterReentry: 0, ionStorm: 0, acidLevelOffset: 0 },
  });

  type LightingCtx = ThisParameterType<typeof lightingMethods._updateEnvironmentLighting>;
  type LightingSim = Parameters<typeof lightingMethods._updateEnvironmentLighting>[0];

  const spDayCtx = makeCtx({ id: 'helios_commons', theme: 'solarpunk' });
  lightingMethods._updateEnvironmentLighting.call(
    spDayCtx as unknown as LightingCtx,
    {
      map: spDayCtx.map,
      dayNight: { enabled: true, timeOfDay: 0.34 },
    } as unknown as LightingSim
  );
  assert.ok(
    spDayCtx.sunColor[0] > 1.0 && spDayCtx.sunColor[0] > spDayCtx.sunColor[2],
    'Day sun is golden-morning warm'
  );
  assert.ok(spDayCtx.skyAmbient[2] > spDayCtx.skyAmbient[0], 'Day sky ambient is crisp cool azure');
  assert.ok(Math.abs(spDayCtx.hazeColor[0] - SOLARPUNK_TERRAIN_PALETTE.dayHaze[0]) < 0.05);

  const spNightCtx = makeCtx({ id: 'helios_commons', theme: 'solarpunk' });
  lightingMethods._updateEnvironmentLighting.call(
    spNightCtx as unknown as LightingCtx,
    {
      map: spNightCtx.map,
      dayNight: { enabled: true, timeOfDay: 0.85 },
    } as unknown as LightingSim
  );
  assert.ok(spNightCtx._envUniforms.night > 0.95);
  assert.ok(
    spNightCtx.skyAmbient[1] >= 0.31 && spNightCtx.skyAmbient[2] >= 0.39,
    'Twilight ambient stays breathable indigo-teal'
  );

  const hazeOut = new Float32Array(3);
  applyThemeHazeColor(
    { id: 'helios_commons', theme: 'solarpunk' } as unknown as Parameters<typeof applyThemeHazeColor>[0],
    { dayNight: { enabled: true, timeOfDay: 0.85 } } as unknown as Parameters<typeof applyThemeHazeColor>[1],
    { night: 1.0, snow: 0 },
    hazeOut
  );
  assert.ok(Math.abs(hazeOut[0] - SOLARPUNK_TERRAIN_PALETTE.twilightHaze[0]) < 0.02);
  assert.ok(Math.abs(hazeOut[1] - SOLARPUNK_TERRAIN_PALETTE.twilightHaze[1]) < 0.02);
  assert.ok(Math.abs(hazeOut[2] - SOLARPUNK_TERRAIN_PALETTE.twilightHaze[2]) < 0.02);

  // Verify cyberpunk day lighting matches PALETTE defaults exactly
  const cpCtx = makeCtx({ id: 'neon_basin', theme: 'megacity' });
  lightingMethods._updateEnvironmentLighting.call(
    cpCtx as unknown as LightingCtx,
    {
      map: cpCtx.map,
      dayNight: { enabled: true, timeOfDay: 0.35 },
    } as unknown as LightingSim
  );
  assert.ok(Math.abs(cpCtx.sunColor[0] - PALETTE.sunLight[0]) < 0.02);
});

test('Solarpunk signage skin uses Art Nouveau enamel posters, civic headlines, and glitchAmt = 0', () => {
  assert.equal(SOLARPUNK_SIGNAGE_POSTERS.length, 4);
  const spState = extractSignageStateFromSim({ map: { id: 'helios_commons', theme: 'solarpunk' } }, null, 10);
  assert.equal(spState.solarpunk, true);

  const mockAtlas = Object.create(HtmlSignageAtlas.prototype) as HtmlSignageAtlas;
  (mockAtlas as unknown as { _economyHistory: number[]; _persistedCallsigns: Record<number, string> })._economyHistory =
    [1, 1.05];
  (mockAtlas as unknown as { _persistedCallsigns: Record<number, string> })._persistedCallsigns = {};
  const spDescriptors = mockAtlas._buildTileDescriptors(spState);
  const titles = spDescriptors.map((d) => d.title).join(' | ');
  assert.ok(titles.includes('HELIOS SOLAR GRID'));
  assert.ok(titles.includes('SUNWELL HARVEST CO-OP'));
  assert.ok(titles.includes('AQUEDUCT FLOW OPTIMAL'));
  assert.ok(titles.includes('GARDEN RINGLINE'));
  const posterUrls = new Set(spDescriptors.map((d) => d.posterUrl).filter(Boolean));
  for (const p of SOLARPUNK_SIGNAGE_POSTERS) {
    assert.ok(posterUrls.has(p.url), `Expected Solarpunk poster ${p.url} in tile descriptors`);
  }

  // Verify signagePass forces glitchAmt = 0 even on damaged props on Solarpunk maps
  const quads = collectVisibleSignageQuads({
    staticProps: [{ type: 'holoBillboard', x: 100, y: 0, z: 100, yaw: 0, scale: 1, hp: 10, maxHp: 100 }],
    sim: {
      map: { id: 'helios_commons', theme: 'solarpunk' } as unknown as NonNullable<
        Parameters<typeof collectVisibleSignageQuads>[0]['sim']
      >['map'],
    },
    camTargetX: 100,
    camTargetZ: 100,
    ignoreFog: true,
  });
  assert.ok(quads.length > 0);
  assert.equal(quads[0].glitchAmt, 0);
});

test('Solarpunk living sky emits soaring bird flocks in daylight, suppresses hover traffic, and spawns twilight spores', () => {
  const dayBirds = collectSolarpunkBirdFlocks(
    384,
    null,
    12.0,
    0.0,
    1.0,
    false,
    () => true,
    () => 0
  );
  assert.ok(dayBirds.length >= 8, 'Daylight Solarpunk sky must spawn soaring bird flocks');
  const nightBirds = collectSolarpunkBirdFlocks(
    384,
    null,
    12.0,
    1.0,
    1.0,
    false,
    () => true,
    () => 0
  );
  assert.equal(nightBirds.length, 0, 'Daytime bird flocks fade out completely at full twilight');

  let linesPushed = 0;
  let quadsPushed = 0;
  const mockCtx = {
    map: { id: 'helios_commons', theme: 'solarpunk', size: 192 },
    mapWorldSize: 384,
    staticProps: [{ type: 'spSupertreeTower', x: 192, y: 0, z: 192 }],
    _envUniforms: { night: 0.9, wetness: 0, snow: 0 },
    _ambientCullBounds: { minX: 150, maxX: 230, minZ: 150, maxZ: 230 },
    _isWorldVisible: () => true,
    sampleTerrainHeight: () => 0,
    _pushGroundLine: () => {
      linesPushed++;
    },
    _pushBillboardQuad: () => {
      quadsPushed++;
    },
  };

  // Cyberpunk hoverTraffic trails must be suppressed on Solarpunk maps
  fxDronesAndTrafficMethods._pushTrafficLightTrailsFx.call(
    mockCtx as unknown as ThisParameterType<typeof fxDronesAndTrafficMethods._pushTrafficLightTrailsFx>,
    {
      map: mockCtx.map,
      hoverTraffic: [{ x: 192, y: 5, z: 192, vx: 4, vz: 0, yaw: 0, scale: 1 }],
    } as unknown as Parameters<typeof fxDronesAndTrafficMethods._pushTrafficLightTrailsFx>[0],
    {} as Parameters<typeof fxDronesAndTrafficMethods._pushTrafficLightTrailsFx>[1]
  );
  assert.equal(linesPushed, 0, 'Cyberpunk hover-traffic light trails must be suppressed on Solarpunk maps');

  // Twilight ambient life emits golden-amber & aquamarine bioluminescent spores/fireflies
  fxDronesAndTrafficMethods._pushAmbientLifeFx.call(
    mockCtx as unknown as ThisParameterType<typeof fxDronesAndTrafficMethods._pushAmbientLifeFx>,
    { map: mockCtx.map } as unknown as Parameters<typeof fxDronesAndTrafficMethods._pushAmbientLifeFx>[0],
    {} as Parameters<typeof fxDronesAndTrafficMethods._pushAmbientLifeFx>[1],
    15.0,
    mockCtx._ambientCullBounds
  );
  assert.ok(quadsPushed > 0, 'Twilight Solarpunk ambient life must emit bioluminescent spores and fireflies');
});
