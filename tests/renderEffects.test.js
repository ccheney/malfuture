import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  SCENERY_LIGHT_PRIORITY,
  classifyAmbientEmitterPriority,
  compareSceneryLightPriority,
  computePropScanPhase,
  lightingMethods,
  selectPrioritizedSceneryLights,
} from '../src/engine/render/lighting.js';
import { DEAD_COLOR_STYLE, MAX_POINT_LIGHTS } from '../src/engine/render/programsAndBuffers.js';
import { generateMap } from '../src/game/mapGen.js';

function makeFakeLightingRenderer(overrides = {}) {
  return {
    ignoreFog: true,
    perfRelief: {},
    _envUniforms: { night: 0.5, wetness: 0.0 },
    _pointLightPosRad: new Float32Array(MAX_POINT_LIGHTS * 4),
    _pointLightColor: new Float32Array(MAX_POINT_LIGHTS * 4),
    _pointLightCount: 0,
    _cursorLight: null,
    staticProps: [],
    crystalInstCount: 0,
    crystalInstData: new Float32Array(0),
    voltaicInstCount: 0,
    _voltaicInstData: new Float32Array(0),
    sampleTerrainHeight: () => 0,
    _isWorldVisible: () => true,
    ...overrides,
  };
}

test('#84: hero scenery lights (warm, beacon, hero) claim slots before closer sampled prop lights', () => {
  assert.equal(classifyAmbientEmitterPriority({ kind: 'warm' }), SCENERY_LIGHT_PRIORITY.HERO);
  assert.equal(classifyAmbientEmitterPriority({ kind: 'beacon' }), SCENERY_LIGHT_PRIORITY.HERO);
  assert.equal(classifyAmbientEmitterPriority({ kind: 'flare', hero: true }), SCENERY_LIGHT_PRIORITY.HERO);
  assert.equal(classifyAmbientEmitterPriority({ kind: 'steam' }), SCENERY_LIGHT_PRIORITY.EMITTER);

  const candidates = [
    { id: 'prop_near_1', x: 1, z: 0, d2: 1, priority: SCENERY_LIGHT_PRIORITY.PROP },
    { id: 'prop_near_2', x: 11, z: 0, d2: 4, priority: SCENERY_LIGHT_PRIORITY.PROP },
    { id: 'emitter_mid', x: 22, z: 0, d2: 100, priority: SCENERY_LIGHT_PRIORITY.EMITTER },
    { id: 'hero_warm', x: 35, z: 0, d2: 400, priority: SCENERY_LIGHT_PRIORITY.HERO },
    { id: 'hero_beacon', x: 45, z: 0, d2: 625, priority: SCENERY_LIGHT_PRIORITY.HERO },
  ];

  // Even under tight PerfGovernor level 4 cap (maxEnvLights = 2), hero lights win both slots
  const lvl4 = selectPrioritizedSceneryLights(candidates, { maxEnvLights: 2, maxRemainingPointLights: 20 });
  assert.deepEqual(
    lvl4.map((c) => c.id),
    ['hero_warm', 'hero_beacon']
  );

  // Under level 3 (maxEnvLights = 4): heroes first, then emitter, then closest prop
  const lvl3 = selectPrioritizedSceneryLights(candidates, { maxEnvLights: 4, maxRemainingPointLights: 20 });
  assert.deepEqual(
    lvl3.map((c) => c.id),
    ['hero_warm', 'hero_beacon', 'emitter_mid', 'prop_near_1']
  );

  // _gatherPointLights honors hero priority and maxEnvLights shedding (14->10->6->4->2)
  const staticProps = Array.from({ length: 16 }, (_, idx) => ({
    type: 'streetLamp',
    x: 10 + idx * 10,
    y: 0,
    z: 10,
    colorStyle: 0,
  }));
  const deadHeroProp = {
    type: 'streetLamp',
    x: 10,
    y: 0,
    z: 10,
    colorStyle: DEAD_COLOR_STYLE,
  };
  const fakeRenderer = makeFakeLightingRenderer({
    perfRelief: { maxEnvLights: 2 },
    staticProps: [deadHeroProp, ...staticProps],
  });
  const fakeSim = {
    map: {
      ambientEmitters: [
        { x: 40, z: 40, kind: 'warm', intensity: 1.0, color: '#ffb848', hero: true },
        { x: 35, z: -10, kind: 'beacon', intensity: 0.9, color: '#ff4838', hero: true },
      ],
    },
  };
  lightingMethods._gatherPointLights.call(fakeRenderer, fakeSim, { targetX: 12, targetZ: 12 });
  assert.equal(fakeRenderer._pointLightCount, 2, 'Expected maxEnvLights=2 to admit the 2 hero lights');
  const lx0 = fakeRenderer._pointLightPosRad[0];
  const lx1 = fakeRenderer._pointLightPosRad[4];
  assert.deepEqual([lx0, lx1], [35, 40], 'Farther hero warm/beacon lights must beat closer streetLamps');

  // Verify comparator ordering explicitly
  assert.ok(
    compareSceneryLightPriority(
      { priority: SCENERY_LIGHT_PRIORITY.HERO, d2: 900 },
      { priority: SCENERY_LIGHT_PRIORITY.PROP, d2: 1 }
    ) < 0
  );
});

test('#84: computePropScanPhase rotates starting phase smoothly across frames without index bias', () => {
  const propCount = 2100; // stride = floor(2100/420) = 5
  const seenStarts = new Set();
  const seenResidues = new Set();
  const seenIndices = new Set();

  for (let tick = 0; tick < 12; tick++) {
    const phase = computePropScanPhase(propCount, tick, 420);
    assert.equal(phase.stride, 5);
    assert.ok(phase.startIndex >= 0 && phase.startIndex < propCount);
    seenStarts.add(phase.startIndex);
    seenResidues.add(phase.startIndex % phase.stride);
    for (let step = 0; step < Math.min(phase.sampleCount, 12); step++) {
      seenIndices.add((phase.startIndex + step * phase.stride) % propCount);
    }
  }

  assert.equal(seenStarts.size, 12, 'Each tick should advance to a distinct start index');
  assert.equal(seenResidues.size, 5, 'Consecutive ticks must cover every stride residue');
  assert.ok(seenIndices.size > 80, `Rotating scan should cover broad prop indices, saw ${seenIndices.size}`);

  // When stride === 1, consecutive ticks also rotate across the full array
  const smallStarts = new Set();
  for (let tick = 0; tick < 20; tick++) {
    const phase = computePropScanPhase(50, tick, 420);
    assert.equal(phase.stride, 1);
    smallStarts.add(phase.startIndex);
  }
  assert.equal(smallStarts.size, 20, 'Small prop arrays must also rotate start index across ticks');
});

test('#84: map generation emits warm/beacon hero emitters within cap and deterministic across seeds', () => {
  const m1 = generateMap('rustbasin', 1337);
  const m2 = generateMap('rustbasin', 1337);
  assert.ok(Array.isArray(m1.ambientEmitters));
  assert.deepEqual(m1.ambientEmitters, m2.ambientEmitters, 'ambientEmitters must remain deterministic');
  const heroCount = m1.ambientEmitters.filter((e) => e.kind === 'warm' || e.kind === 'beacon' || e.hero).length;
  assert.ok(heroCount >= 1, 'Expected scene-kit warm/beacon hero emitters to be emitted on generated map');
  const nonHazardCount = m1.ambientEmitters.filter(
    (e) => !e.color || !/^#(66ff33|aaf4ff|ff9914|b34dff)$/i.test(e.color)
  ).length;
  assert.ok(nonHazardCount <= 160, `Expected <= 160 non-hazard ambientEmitters, got ${nonHazardCount}`);
});

test('#85: propInstanced shaders implement all 5 blink cadences, preserve commonLighting, and suppress dead props', async () => {
  const { PROP_INSTANCED_VS, PROP_INSTANCED_FS } = await import('../src/engine/shaders.js');
  const { BLINK_MODE, MeshBuilder, VERTEX_STRIDE } = await import('../src/engine/meshBuilder.js');
  const { createModelLibrary } = await import('../src/assets/models.js');
  const { compileShader } = await import('../tools/verify-shaders.mjs');

  assert.equal(BLINK_MODE.BEACON_40CPM, 1);
  assert.equal(BLINK_MODE.SEQUENTIAL_STROBE, 2);
  assert.equal(BLINK_MODE.DYING_NEON, 3);
  assert.equal(BLINK_MODE.VALVE_INDICATOR, 4);
  assert.equal(BLINK_MODE.PIPELINE_PULSE, 5);

  // Verify vertex packing preserves raw emissive while encoding blinkMode in aFlags.x
  const mb = new MeshBuilder();
  mb.addBox(0, 0, 0, 1, 1, 1, { emissive: 1.4, factionMask: 3, blinkMode: BLINK_MODE.DYING_NEON });
  assert.ok(Math.abs(mb._verts[11] - 31.4) < 1e-4, 'Expected aFlags.x to pack emissive 1.4 + blinkMode 3 * 10 = 31.4');
  assert.equal(mb._verts[13], 3, 'Expected aFlags.z factionMask 3 preserved');
  assert.equal(VERTEX_STRIDE, 14);

  // Verify shader source includes all 5 blink cadence functions + 0.6667 Hz + dead suppression
  assert.ok(PROP_INSTANCED_VS.includes('vBlinkMode'), 'propInstanced.vert must pass vBlinkMode');
  assert.ok(PROP_INSTANCED_VS.includes('mod(aFlags.x, 10.0)'), 'propInstanced.vert must unpack emissive');
  for (const fnName of [
    'blinkBeacon40Cpm',
    'blinkSequentialStrobe',
    'blinkDyingNeon',
    'blinkValveIndicator',
    'blinkPipelinePulse',
    '0.6667',
  ]) {
    assert.ok(PROP_INSTANCED_FS.includes(fnName), `propInstanced.frag missing ${fnName}`);
  }
  assert.ok(PROP_INSTANCED_FS.includes('vStyleIdx > 9.5'), 'propInstanced.frag must check dead style');
  assert.ok(PROP_INSTANCED_FS.includes('outEmissive = isDead ? vec4(0.0)'), 'Dead props must emit zero');

  const vsCompile = await compileShader({ name: 'propInstanced.vert', source: PROP_INSTANCED_VS, stage: 'vertex' });
  const fsCompile = await compileShader({ name: 'propInstanced.frag', source: PROP_INSTANCED_FS, stage: 'fragment' });
  assert.equal(vsCompile.ok, true, `propInstanced.vert compile failed: ${vsCompile.errors.join('\n')}`);
  assert.equal(fsCompile.ok, true, `propInstanced.frag compile failed: ${fsCompile.errors.join('\n')}`);

  // Verify all 5 blink modes appear on built prop meshes
  const lib = createModelLibrary(null, (mesh) => mesh);
  const collectBlinkModes = (propId) => {
    const modes = new Set();
    const verts = lib.props[propId]?.parts?.body?.mesh?.vertices;
    assert.ok(verts, `Missing mesh for ${propId}`);
    for (let i = 11; i < verts.length; i += VERTEX_STRIDE) {
      const m = Math.floor(verts[i] / 10 + 0.05);
      if (m > 0) modes.add(m);
    }
    return modes;
  };
  assert.ok(collectBlinkModes('relayMast').has(BLINK_MODE.BEACON_40CPM));
  assert.ok(collectBlinkModes('reflectorPostRow').has(BLINK_MODE.SEQUENTIAL_STROBE));
  assert.ok(collectBlinkModes('holoBillboard').has(BLINK_MODE.DYING_NEON));
  assert.ok(collectBlinkModes('pipelineJunctionValve').has(BLINK_MODE.VALVE_INDICATOR));
  assert.ok(collectBlinkModes('pipelineStraight').has(BLINK_MODE.PIPELINE_PULSE));
});

test('#86: rotating prop sub-parts (turbines, radar dishes, crane jibs) stay aligned in colour & shadow shaders and stop when dead', async () => {
  const { PROP_INSTANCED_VS, SHADOW_INSTANCED_VS } = await import('../src/engine/shaders.js');
  const { MeshBuilder, SPIN_PART, VERTEX_STRIDE } = await import('../src/engine/meshBuilder.js');
  const { createModelLibrary } = await import('../src/assets/models.js');
  const { compileShader } = await import('../tools/verify-shaders.mjs');

  assert.equal(SPIN_PART.TURBINE_Z, 1);
  assert.equal(SPIN_PART.RADAR_Y, 2);
  assert.equal(SPIN_PART.CRANE_Y, 3);

  const mb = new MeshBuilder();
  mb.addBox(0, 0, 0, 1, 1, 1, { specHatch: 0.4 });
  const rotStart = mb.vertexCount;
  mb.addBox(0, 4.5, 0, 0.5, 1.5, 0.2, { specHatch: 0.3 });
  mb.markSpinRange(rotStart, SPIN_PART.TURBINE_Z, 0, 4.56);
  // First box stays static (spinPart 0)
  assert.ok(Math.abs(mb._verts[12] - 0.4) < 1e-4);
  // Second box gets spinPart 1 packed into aFlags.y and pivot in aUv
  assert.ok(Math.abs(mb._verts[rotStart * VERTEX_STRIDE + 12] - 10.3) < 1e-4);
  assert.ok(Math.abs(mb._verts[rotStart * VERTEX_STRIDE + 6] - 0) < 1e-4);
  assert.ok(Math.abs(mb._verts[rotStart * VERTEX_STRIDE + 7] - 4.56) < 1e-4);

  const lib = createModelLibrary(null, (mesh) => mesh);
  const collectSpinModes = (propId) => {
    const modes = new Set();
    const verts = lib.props[propId]?.parts?.body?.mesh?.vertices;
    assert.ok(verts, `Missing mesh for ${propId}`);
    for (let i = 12; i < verts.length; i += VERTEX_STRIDE) {
      modes.add(Math.floor(verts[i] / 10 + 0.05));
    }
    return modes;
  };
  assert.ok(collectSpinModes('windTurbine').has(SPIN_PART.TURBINE_Z), 'windTurbine blades must spin');
  assert.ok(collectSpinModes('windTurbine').has(SPIN_PART.NONE), 'windTurbine tower must stay static');
  assert.ok(collectSpinModes('relayMast').has(SPIN_PART.RADAR_Y), 'relayMast dishes must spin');
  assert.ok(collectSpinModes('radarDishArray').has(SPIN_PART.RADAR_Y), 'radarDishArray dishes must spin');
  assert.ok(collectSpinModes('commsRelayTower').has(SPIN_PART.RADAR_Y), 'commsRelayTower dishes must spin');
  assert.ok(collectSpinModes('magnetCrane').has(SPIN_PART.CRANE_Y), 'magnetCrane jib must slew');
  assert.ok(collectSpinModes('scrapRecyclerYard').has(SPIN_PART.CRANE_Y), 'scrapRecyclerYard jib must slew');

  for (const vs of [PROP_INSTANCED_VS, SHADOW_INSTANCED_VS]) {
    assert.ok(vs.includes('uTime'), 'Shader must read uTime');
    assert.ok(vs.includes('spinPart == 1') && vs.includes('spinPart == 2') && vs.includes('spinPart == 3'));
    assert.ok(vs.includes('isDeadStyle ? 0'), 'Dead props (style 10) must stop spinning');
  }
  const vsShadow = await compileShader({
    name: 'shadowInstanced.vert',
    source: SHADOW_INSTANCED_VS,
    stage: 'vertex',
  });
  assert.equal(vsShadow.ok, true, `shadowInstanced.vert compile failed: ${vsShadow.errors.join('\n')}`);
});

test('#87: pre-bloom emissive sprite shedding and hero smoke columns visible two screens away at all PerfGovernor levels', async () => {
  const { EMISSIVE_SPRITE_SPECS, collectEmissiveSpriteCandidates, collectHeroSmokeColumns } =
    await import('../src/engine/render/fxPass.js');
  const { SIGNAGE_FS, SIGNAGE_VS } = await import('../src/engine/shaders.js');
  const { compileShader } = await import('../tools/verify-shaders.mjs');

  assert.equal(EMISSIVE_SPRITE_SPECS.refineryColumnCluster.kind, 'flare');
  assert.equal(EMISSIVE_SPRITE_SPECS.magnetCrane.kind, 'weld');
  assert.equal(EMISSIVE_SPRITE_SPECS.relayMast.kind, 'beacon');
  assert.equal(EMISSIVE_SPRITE_SPECS.frontierBrazier.kind, 'brazier');

  const props = [
    { type: 'refineryColumnCluster', x: 20, y: 0, z: 20, colorStyle: 0 }, // hero
    { type: 'relayMast', x: 26, y: 0, z: 20, colorStyle: 0 }, // hero
    { type: 'magnetCrane', x: 32, y: 0, z: 20, colorStyle: 0 }, // non-hero
    { type: 'scrapPileMedium', x: 38, y: 0, z: 20, colorStyle: 0 }, // non-hero
    { type: 'frontierBrazier', x: 44, y: 0, z: 20, colorStyle: 0 }, // non-hero
    { type: 'barrelCluster', x: 50, y: 0, z: 20, colorStyle: 0 }, // non-hero
    { type: 'industrialFlareStack', x: 56, y: 0, z: 20, colorStyle: DEAD_COLOR_STYLE }, // dead -> suppressed
    { type: 'frontierBrazier', x: 60, y: 0, z: 20, state: 'destroyed' }, // destroyed -> suppressed
  ];

  const l0 = collectEmissiveSpriteCandidates(props, { reliefLevel: 0 });
  assert.equal(l0.length, 6, 'Level 0 emits all 6 live sprites (2 hero + 4 non-hero), excluding dead/destroyed');

  const l2 = collectEmissiveSpriteCandidates(props, { reliefLevel: 2 });
  assert.equal(l2.length, 4, 'Level 2 keeps both hero sprites and sheds non-hero sprites to half (4/2=2)');
  assert.equal(l2.filter((s) => s.hero).length, 2);

  const l4 = collectEmissiveSpriteCandidates(props, { reliefLevel: 4 });
  assert.equal(l4.length, 2, 'Level 4 keeps hero-only sprites');
  assert.ok(l4.every((s) => s.hero));

  // Hero smoke columns: visible from two screens away (e.g., camBounds [0..40] -> margin >= 50 -> reaches x=95)
  const camBounds = { minX: 0, maxX: 40, minZ: 0, maxZ: 40 };
  const sim = {
    map: {
      sceneSites: [
        { kitId: 'refinery_flare_works', state: 'intact', x: 20, z: 20 }, // deduped with refineryColumnCluster at 20,20
        { kitId: 'crashed_ship', state: 'ruined', x: 92, z: 24 }, // ~2 screens away
        { kitId: 'refinery_flare_works', state: 'abandoned', x: 80, z: 20 }, // abandoned -> no smoke
      ],
    },
    buildings: [{ id: 1, type: 'refinery', x: 10, z: 10, hp: 400 }],
  };
  const smokeCols = collectHeroSmokeColumns(sim, props, camBounds);
  assert.equal(smokeCols.length, 3, 'Expected 1 refinery prop + 1 distant crash site + 1 refinery building');
  assert.ok(
    smokeCols.some((c) => c.kind === 'crash' && c.x === 92),
    'Distant crashed_ship smoke must be visible'
  );
  assert.ok(
    smokeCols.every((c) => c.height >= 14),
    'Hero smoke columns must rise as tall landmarks'
  );

  // Verify signage shader compiles cleanly with pre-bloom MRT sprite & smoke paths
  assert.ok(SIGNAGE_FS.includes('outEmissive'), 'signage.frag must write outEmissive for pre-bloom');
  assert.ok(SIGNAGE_FS.includes('vFlags.x < -0.5'), 'signage.frag must handle pre-bloom sprite/smoke flags');
  const vsRes = await compileShader({ name: 'signage.vert', source: SIGNAGE_VS, stage: 'vertex' });
  const fsRes = await compileShader({ name: 'signage.frag', source: SIGNAGE_FS, stage: 'fragment' });
  assert.equal(vsRes.ok, true, `signage.vert compile failed: ${vsRes.errors.join('\n')}`);
  assert.equal(fsRes.ok, true, `signage.frag compile failed: ${fsRes.errors.join('\n')}`);
});

test('#89: wet aprons in rain, <=1 border searchlight sweep per scene, and ambient life gated at PerfGovernor level >= 2', async () => {
  const { collectWetApronQuads } = await import('../src/engine/render/fxPass.js');
  const { SEARCHLIGHT_SWEEP_SPECS, selectSearchlightSweepProps } = await import('../src/engine/wave2Renderer.js');
  const { isAmbientLifeEnabled, collectOpenFlatDustDevils, collectHighMastLampMoths, collectIndustrialSkyDrones } =
    await import('../src/engine/render/fxDronesAndTraffic.js');

  // 1. Wet aprons: sceneSites on concrete/asphalt pads emit wetApron and activate in rain
  const map = generateMap('rustbasin', 1337);
  const wetSites = (map.sceneSites || []).filter((s) => s.wetApron);
  assert.ok(wetSites.length >= 1, 'Expected generated map sceneSites with concrete/asphalt pads to mark wetApron');
  const rainQuads = collectWetApronQuads({ map }, null, 0.75, 0.0, true);
  assert.ok(rainQuads.length >= 1 && rainQuads.every((q) => q.reflectMask > 0.4));
  assert.equal(collectWetApronQuads({ map }, null, 0.0, 0.0, true).length, 0, 'Dry weather emits 0 wet aprons');
  assert.equal(collectWetApronQuads({ map }, null, 0.8, 0.0, false).length, 0, 'Disabled SSR emits 0 wet aprons');

  // 2. Searchlights: generalized to searchlightWatchtower, watchtowers, gantry/dock cranes, <=1 per scene, dead suppressed
  assert.ok(SEARCHLIGHT_SWEEP_SPECS.harborBeaconLighthouse);
  assert.ok(SEARCHLIGHT_SWEEP_SPECS.searchlightWatchtower);
  assert.ok(SEARCHLIGHT_SWEEP_SPECS.gantryCrane);
  const sweeps = selectSearchlightSweepProps([
    { type: 'searchlightWatchtower', x: 20, z: 20, colorStyle: 0 },
    { type: 'gantryCrane', x: 26, z: 22, colorStyle: 0 }, // same border scene (< 16u) -> capped to 1
    { type: 'searchlightWatchtower', x: 60, z: 20, colorStyle: DEAD_COLOR_STYLE }, // dead -> suppressed
    { type: 'gantryCrane', x: 100, z: 20, colorStyle: 0 }, // separate scene -> admitted
    { type: 'automatedDockCrane', x: 140, z: 20, state: 'destroyed' }, // destroyed -> suppressed
  ]);
  assert.equal(sweeps.length, 2, 'Expected <= 1 sweep per scene cluster and dead/destroyed props suppressed');
  assert.equal(sweeps[0].prop.type, 'searchlightWatchtower');
  assert.equal(sweeps[1].prop.type, 'gantryCrane');

  // 3. Small ambient life: PerfGovernor gating + dust devils + lamp moths + industrial skyDrones
  assert.equal(isAmbientLifeEnabled({ level: 0 }), true);
  assert.equal(isAmbientLifeEnabled({ level: 1 }), true);
  assert.equal(isAmbientLifeEnabled({ level: 2 }), false);
  assert.equal(isAmbientLifeEnabled({ level: 4 }), false);

  const bounds = { minX: 0, maxX: 120, minZ: 0, maxZ: 120 };
  const sim = {
    map: {
      sceneSites: [
        { kitId: 'nomad_camp', zone: 'open_flats', state: 'intact', x: 30, z: 30 },
        { kitId: 'landfill_flare', zone: 'scrap_wastes', state: 'intact', x: 70, z: 70 },
        { kitId: 'refinery_flare_works', zone: 'industrial_fringe', state: 'abandoned', x: 95, z: 95 },
      ],
    },
  };
  assert.equal(collectOpenFlatDustDevils(sim, bounds, 0.0, 0.0).length, 1);
  assert.equal(collectOpenFlatDustDevils(sim, bounds, 0.6, 0.0).length, 0, 'No dust devils in rain');

  const moths = collectHighMastLampMoths(
    [
      { type: 'streetLamp', x: 20, z: 20, colorStyle: 0 },
      { type: 'highwayLightPylon', x: 40, z: 20, colorStyle: DEAD_COLOR_STYLE },
      { type: 'gantryCrane', x: 60, z: 20, state: 'destroyed' },
    ],
    bounds
  );
  assert.equal(moths.length, 1, 'Only live high-mast lamps attract moths');

  const drones = collectIndustrialSkyDrones(sim, [{ type: 'skyDrone', x: 25, z: 85, colorStyle: 0 }], bounds);
  assert.equal(drones.length, 2, 'Expected 1 landfill/industrial scene orbit + 1 live skyDrone orbit');
});

test('#93: HtmlSignageAtlas supports HTML-in-Canvas (texElementSubImage2D + requestPaint) and Canvas2D fallback with identical tile words', async () => {
  const { HtmlSignageAtlas, SIGNAGE_SLOTS, isHtmlInCanvasSupported } =
    await import('../src/engine/htmlSignageAtlas.js');

  const prevDoc = globalThis.document;
  const prevOffscreen = globalThis.OffscreenCanvas;

  const mock2dCtx = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'measureText') return (s) => ({ width: String(s || '').length * 8 });
        return () => {};
      },
      set() {
        return true;
      },
    }
  );

  const makeMockElement = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const styleProps = {};
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      dataset: {},
      children,
      parentNode: null,
      style: new Proxy(styleProps, {
        set(t, k, v) {
          t[k] = v;
          return true;
        },
        get(t, k) {
          if (k === 'setProperty') return (prop, val) => (t[prop] = val);
          return t[k] ?? '';
        },
      }),
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      appendChild(child) {
        child.parentNode = this;
        children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (arr) {
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      dispatchPaint(ev = {}) {
        for (const fn of listeners.get('paint') || []) fn(ev);
      },
    };
    if (tag.toLowerCase() === 'canvas') {
      el.width = 0;
      el.height = 0;
      el.getContext = () => mock2dCtx;
    }
    return el;
  };

  const head = makeMockElement('head');
  const ids = new Map();
  globalThis.document = {
    head,
    getElementById: (id) => ids.get(id) ?? null,
    createElement: (tag) => {
      const el = makeMockElement(tag);
      const origDesc = Object.getOwnPropertyDescriptor(el, 'id');
      Object.defineProperty(el, 'id', {
        get: () => origDesc.value,
        set: (v) => {
          origDesc.value = v;
          if (v) ids.set(v, el);
        },
      });
      return el;
    },
    createElementNS: (_ns, tag) => makeMockElement(tag),
  };

  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return mock2dCtx;
    }
  };

  const makeMockGl = (withElementUpload, throwOnElementUpload = false) => {
    const texElementCalls = [];
    const texSubImageCalls = [];
    const gl = {
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      LINEAR: 0x2601,
      LINEAR_MIPMAP_LINEAR: 0x2703,
      CLAMP_TO_EDGE: 0x812f,
      RGBA8: 0x8058,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      UNPACK_ROW_LENGTH: 0x0cf2,
      UNPACK_SKIP_PIXELS: 0x0cf4,
      UNPACK_SKIP_ROWS: 0x0cf3,
      _caps: { maxTextureSize: 4096 },
      createTexture: () => ({ id: 'tex' }),
      deleteTexture() {},
      bindTexture() {},
      texParameteri() {},
      texParameterf() {},
      pixelStorei() {},
      texImage2D() {},
      generateMipmap() {},
      getExtension: () => null,
      texSubImage2D(...args) {
        texSubImageCalls.push(args);
      },
      texElementCalls,
      texSubImageCalls,
    };
    if (withElementUpload) {
      gl.texElementSubImage2D = (...args) => {
        texElementCalls.push(args);
        if (throwOnElementUpload) throw new Error('Simulated runtime texElementSubImage2D failure');
      };
    }
    return gl;
  };

  try {
    // 1. HTML-in-Canvas path active when texElementSubImage2D + requestPaint exist
    const canvas = makeMockElement('canvas');
    let paintRequests = 0;
    canvas.requestPaint = () => {
      paintRequests++;
    };
    canvas.getContext = () => mock2dCtx;
    const htmlGl = makeMockGl(true, false);
    assert.equal(isHtmlInCanvasSupported(htmlGl, canvas), true);
    assert.equal(isHtmlInCanvasSupported(makeMockGl(false), canvas), false);

    const htmlAtlas = new HtmlSignageAtlas(htmlGl, canvas);
    assert.equal(htmlAtlas.useHtmlInCanvas, true);
    assert.equal(canvas.getAttribute('content'), 'drawable');

    const sim = {
      time: 5,
      teams: [{ faction: 'ironbloom', credits: 1500, alloy: 200, powerProduced: 40, powerConsumed: 35 }],
      localTeam: 0,
      tradeMarket: { vitrixToAlloyRate: 1.5, trend: 0.25 },
    };
    htmlAtlas.update(sim, { night: 0.5, wetness: 0 }, 5, 100);
    assert.equal(paintRequests, 1, 'Expected requestPaint() to trigger for dirty HTML tiles');
    canvas.dispatchPaint();
    assert.ok(htmlGl.texElementCalls.length >= 1, 'Expected texElementSubImage2D to upload HTML atlas');
    assert.equal(htmlGl.texSubImageCalls.length, 0, 'HTML path should not fall back to texSubImage2D');

    // Collect DOM words across all 32 slots and compare against Canvas2D fallback descriptors
    const domRoot = canvas.children.find((c) => c.id === 'world-signage-atlas');
    assert.ok(domRoot);
    assert.equal(domRoot.children.length, SIGNAGE_SLOTS.length);

    const c2dGl = makeMockGl(false);
    const c2dAtlas = new HtmlSignageAtlas(c2dGl, null);
    assert.equal(c2dAtlas.useHtmlInCanvas, false);
    c2dAtlas.update(sim, { night: 0.5, wetness: 0 }, 5, 100);
    assert.ok(c2dGl.texSubImageCalls.length >= 1, 'Canvas2D fallback should upload via texSubImage2D');
    assert.deepEqual(
      htmlAtlas.slotSignatures.map((s) => s.replace(/\|a:\d+$/, '')),
      c2dAtlas.slotSignatures,
      'All 32 tile signatures/words must match'
    );

    // 2. Runtime downgrade to Canvas2D fallback if texElementSubImage2D throws inside paint
    const downgradeCanvas = makeMockElement('canvas');
    downgradeCanvas.requestPaint = () => {};
    const errGl = makeMockGl(true, true);
    const errAtlas = new HtmlSignageAtlas(errGl, downgradeCanvas);
    assert.equal(errAtlas.useHtmlInCanvas, true);
    errAtlas.update(sim, { night: 0.5, wetness: 0 }, 5, 100);
    downgradeCanvas.dispatchPaint();
    assert.equal(errAtlas.useHtmlInCanvas, false, 'Must downgrade cleanly to Canvas2D if texElementSubImage2D throws');
    assert.ok(errGl.texSubImageCalls.length >= 1, 'Downgraded atlas must immediately upload Canvas2D fallback');

    htmlAtlas.dispose();
    c2dAtlas.dispose();
    errAtlas.dispose();
  } finally {
    globalThis.document = prevDoc;
    globalThis.OffscreenCanvas = prevOffscreen;
  }
});

test('#94: WayfindingAtlas packs 2048x2048 worldGraph plates once per match, halves at PerfGovernor >= 2, and routes mounts in SignagePass', async () => {
  const {
    WAYFINDING_ATLAS_HEIGHT,
    WAYFINDING_ATLAS_WIDTH,
    WAYFINDING_SLOTS,
    WAYFINDING_SQUARE_COUNT,
    WAYFINDING_WIDE_COUNT,
    WayfindingAtlas,
    buildWayfindingPlan,
    formatWayfindingPlateText,
    resolveWayfindingSlotForProp,
  } = await import('../src/engine/wayfindingAtlas.js');
  const { collectVisibleSignageQuads } = await import('../src/engine/render/signagePass.js');

  assert.equal(WAYFINDING_ATLAS_WIDTH, 2048);
  assert.equal(WAYFINDING_ATLAS_HEIGHT, 2048);
  assert.equal(WAYFINDING_WIDE_COUNT, 48);
  assert.equal(WAYFINDING_SQUARE_COUNT, 16);
  assert.equal(WAYFINDING_SLOTS.length, 64);

  // Verify exact non-overlapping 2048x2048 partition
  let areaSum = 0;
  for (let i = 0; i < WAYFINDING_SLOTS.length; i++) {
    const a = WAYFINDING_SLOTS[i];
    areaSum += a.w * a.h;
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 2048 && a.y + a.h <= 2048);
    for (let j = i + 1; j < WAYFINDING_SLOTS.length; j++) {
      const b = WAYFINDING_SLOTS[j];
      const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
      assert.equal(overlap, false, `Wayfinding slots ${i} and ${j} must not overlap`);
    }
  }
  assert.equal(areaSum, 2048 * 2048);

  const mapBlackout = generateMap('blackout_megaplex', 7541);
  const mapRustbasin = generateMap('rustbasin', 1337);
  const planB = buildWayfindingPlan(mapBlackout);
  const planR = buildWayfindingPlan(mapRustbasin);

  // Each plate paints the words of the sign list entry that claimed it (counts per preset are
  // measured separately, since they change with generation).
  for (const plan of [planB, planR]) {
    assert.ok(plan.wideUsed <= WAYFINDING_WIDE_COUNT && plan.squareUsed <= WAYFINDING_SQUARE_COUNT);
    for (const plate of plan.plates) {
      const sign = plan.signBySlot.get(plate.slotIndex);
      assert.ok(sign, `plate ${plate.slotIndex} must come from a sign list entry`);
      const text = formatWayfindingPlateText(sign);
      assert.deepEqual([plate.kicker, plate.title, plate.sub], [text.kicker, text.title, text.sub]);
    }
  }

  // Verify Canvas2D bake once per match + 0 per-frame repaints + PerfGovernor >= 2 half-res
  const prevDoc = globalThis.document;
  const prevOffscreen = globalThis.OffscreenCanvas;
  const drawnTexts = [];
  const mock2dCtx = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'fillText') {
          return (text) => drawnTexts.push(String(text));
        }
        return () => {};
      },
      set() {
        return true;
      },
    }
  );
  globalThis.document = undefined;
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return mock2dCtx;
    }
  };
  let subImageUploads = 0;
  let mipmapCount = 0;
  const mockGl = {
    TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    LINEAR_MIPMAP_LINEAR: 0x2703,
    CLAMP_TO_EDGE: 0x812f,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    createTexture: () => ({ id: 'wfTex' }),
    deleteTexture() {},
    bindTexture() {},
    texParameteri() {},
    texParameterf() {},
    texImage2D() {},
    texSubImage2D() {
      subImageUploads++;
    },
    generateMipmap() {
      mipmapCount++;
    },
    getExtension: () => null,
  };

  try {
    const wf = new WayfindingAtlas(mockGl, null);
    assert.equal(wf.ensureBaked(mapBlackout, 0), true);
    assert.equal(wf.width, 2048);
    assert.equal(wf.height, 2048);
    assert.ok(wf.lastMemoryBytes <= 23_000_000, '2048x2048 RGBA8 + mipmaps must stay ~22 MB');
    assert.equal(wf.bakeCount, 1);
    assert.equal(wf.paintCount, 1);
    assert.equal(subImageUploads, 1);
    assert.ok(mipmapCount >= 1);
    for (const p of planB.plates) {
      for (const line of p.titleLines) {
        assert.ok(drawnTexts.includes(line), `Canvas2D fallback must paint "${line}"`);
      }
    }

    // Subsequent frames must perform 0 repaints
    for (let f = 0; f < 10; f++) {
      assert.equal(wf.ensureBaked(mapBlackout, 0), false);
    }
    assert.equal(wf.bakeCount, 1);
    assert.equal(wf.paintCount, 1);
    assert.equal(subImageUploads, 1);

    // PerfGovernor level >= 2 halves atlas to 1024x1024
    assert.equal(wf.ensureBaked(mapBlackout, 2), true);
    assert.equal(wf.width, 1024);
    assert.equal(wf.height, 1024);
    assert.ok(wf.lastMemoryBytes <= 6_000_000);
    wf.dispose();
  } finally {
    globalThis.document = prevDoc;
    globalThis.OffscreenCanvas = prevOffscreen;
  }

  // SignagePass shows a prop's own plate on its mount, and the live atlas everywhere else.
  const destSign = planB.signs.find(
    (sg) =>
      sg.kind === 'destination' &&
      sg.propType === 'highwayGantrySpan' &&
      sg.face === 0 &&
      planB.slotBySignKey.has(`${sg.propKey}#0`)
  );
  assert.ok(destSign);
  const gantry = mapBlackout.props.find(
    (pr) =>
      pr.type === 'highwayGantrySpan' &&
      `${pr.type}@${Math.round(pr.x * 100)},${Math.round(pr.z * 100)}` === destSign.propKey
  );
  assert.ok(gantry);
  const expectedSlot = resolveWayfindingSlotForProp(gantry, planB, 'highway', 0);
  const quads = collectVisibleSignageQuads({
    staticProps: [gantry, { type: 'holoBillboard', x: 10, y: 0, z: 10, yaw: 0, colorStyle: 0 }],
    wayfindingPlan: planB,
    camTargetX: gantry.x,
    camTargetZ: gantry.z,
    maxDist: 500,
    ignoreFog: true,
  });
  assert.ok(expectedSlot >= 0);
  assert.ok(
    quads.some((q) => q.atlas === 'wayfinding' && q.slotIndex === expectedSlot),
    'the gantry face shows its own destination plate'
  );
  assert.ok(
    quads.some((q) => q.atlas === 'live'),
    'Expected non-wayfinding billboard to remain on live atlas'
  );
});

test('#95: Skyline (<=32, exempt from 70u), Street (<=1024), and Ground (decals 10..15, zero quads) sign tiers', async () => {
  const { MAX_SKYLINE_QUADS, MAX_STREET_QUADS, collectVisibleSignageQuads } =
    await import('../src/engine/render/signagePass.js');
  const { DECAL_ATLAS_SIZE, DECAL_ID, bakeGroundDecalMap, buildProceduralDecalAtlas, createGroundLayersState } =
    await import('../src/engine/render/groundLayers.js');
  const { TERRAIN_CEL_FS } = await import('../src/engine/shaders.js');

  assert.equal(MAX_SKYLINE_QUADS, 32);
  assert.equal(MAX_STREET_QUADS, 1024);

  // 1. Skyline tier is exempt from 70 u maxDist cut-off and capped at 32 quads (1 per place)
  const places = Array.from({ length: 40 }, (_, i) => ({
    id: i,
    kind: i < 10 ? 'district' : 'scene',
    tx: 10 + (i % 8) * 20,
    tz: 10 + Math.floor(i / 8) * 20,
    name: `Place ${i}`,
  }));
  const skylineProps = places.map((pl) => ({
    type: 'vertSignTower',
    x: (pl.tx + 0.5) * 2,
    y: 0,
    z: (pl.tz + 0.5) * 2,
    yaw: 0,
    colorStyle: 0,
  }));
  const distantQuads = collectVisibleSignageQuads({
    staticProps: skylineProps,
    sim: { map: { size: 192, worldGraph: { places, links: [] } } },
    camTargetX: 0,
    camTargetZ: 0,
    maxDist: 70,
    ignoreFog: true,
  });
  const skylineOnly = distantQuads.filter((q) => q.tier === 'skyline');
  const streetOnly = distantQuads.filter((q) => q.tier === 'street');
  assert.equal(skylineOnly.length, 32, 'Skyline tier must emit up to 32 quads (1 per place)');
  assert.ok(
    skylineOnly.some((q) => Math.hypot(q.cx, q.cz) > 120),
    'Skyline quads beyond 70 u must remain visible at full zoom-out'
  );
  assert.ok(
    streetOnly.every((q) => Math.hypot(q.cx, q.cz) <= 78),
    'Street quads must obey the 70 u distance cut-off'
  );

  // 2. Street tier stays strictly within 1,024 quads while Skyline keeps its +32 budget
  const denseStreetProps = Array.from({ length: 300 }, (_, i) => ({
    type: 'vertSignTower',
    x: 100 + (i % 20) * 1.5,
    y: 0,
    z: 100 + Math.floor(i / 20) * 1.5,
    yaw: 0,
    colorStyle: 0,
  }));
  const denseQuads = collectVisibleSignageQuads({
    staticProps: denseStreetProps,
    sim: { map: { size: 192, worldGraph: { places: [], links: [] } } },
    camTargetX: 115,
    camTargetZ: 110,
    maxDist: 70,
    ignoreFog: true,
  });
  const denseStreetCount = denseQuads.filter((q) => q.tier === 'street').length;
  assert.equal(denseStreetCount, 1024, 'Street tier must stay strictly within 1,024 quads');

  // 3. Ground tier: procedural decal atlas tiles 10..15 populated cleanly & stamped onto roads
  const atlas = buildProceduralDecalAtlas(DECAL_ATLAS_SIZE);
  const tilePx = DECAL_ATLAS_SIZE / 4;
  for (let id = DECAL_ID.ROAD_PAINT_RESERVED_START; id <= DECAL_ID.ROAD_PAINT_RESERVED_END; id++) {
    const col = id % 4;
    const row = Math.floor(id / 4);
    let paintedPx = 0;
    for (let ly = 0; ly < tilePx; ly++) {
      for (let lx = 0; lx < tilePx; lx++) {
        const o = ((row * tilePx + ly) * DECAL_ATLAS_SIZE + (col * tilePx + lx)) * 4;
        if (atlas[o] > 128 && atlas[o + 3] > 128) paintedPx++;
      }
    }
    assert.ok(
      paintedPx >= 40,
      `Expected ground road-paint decal tile ${id} to have crisp painted pixels, got ${paintedPx}`
    );
  }

  const map = generateMap('rustbasin', 1337);
  const walkSnap = map.walkGrid.slice();
  const buildSnap = map.buildGrid.slice();
  const glState = createGroundLayersState();
  bakeGroundDecalMap(glState, map);
  assert.deepEqual(map.walkGrid, walkSnap, 'Ground road paint must never mutate walkGrid');
  assert.deepEqual(map.buildGrid, buildSnap, 'Ground road paint must never mutate buildGrid');

  const stampedRoadIds = new Set();
  for (let i = 0; i < glState.decalPixels.length; i += 4) {
    const id = glState.decalPixels[i] & 0x0f;
    if (id >= 10 && id <= 15) stampedRoadIds.add(id);
  }
  assert.ok(
    stampedRoadIds.size >= 3,
    `Expected road paint decal IDs 10..15 stamped on map, got ${[...stampedRoadIds]}`
  );
  assert.ok(
    TERRAIN_CEL_FS.includes('if (decalId == 3)'),
    'Only hazard rings (3) add bloom glow; road text 10..15 stay sharp'
  );
});

test('#96: dead signs on abandoned kits (zero new atlas cells) and FoW-gated read-only reactive signs', async () => {
  const { collectVisibleSignageQuads, createReactiveSignState, updateReactiveSigns } =
    await import('../src/engine/render/signagePass.js');
  const { HtmlSignageAtlas, SIGNAGE_SLOTS, extractSignageStateFromSim } =
    await import('../src/engine/htmlSignageAtlas.js');

  // 1. Abandoned scene kit with DEAD_COLOR_STYLE prop emits dead sign quad with zero new atlas slots
  const abandonedProps = [
    { type: 'holoBillboard', x: 60, y: 0, z: 60, yaw: 0, scale: 1, colorStyle: DEAD_COLOR_STYLE },
  ];
  const abandonedQuads = collectVisibleSignageQuads({
    staticProps: abandonedProps,
    sim: {
      map: {
        size: 192,
        sceneSites: [{ id: 'ab1', kitId: 'strip_mall', state: 'abandoned', tx: 30, tz: 30, x: 60, z: 60 }],
      },
    },
    camTargetX: 60,
    camTargetZ: 60,
    ignoreFog: true,
  });
  assert.equal(abandonedQuads.length, 1, 'Abandoned scene kit prop must emit 1 dead sign quad');
  assert.equal(abandonedQuads[0].dead, true);
  assert.ok(abandonedQuads[0].emissive <= 0.25, 'Dead sign quad must use low brightness');
  assert.ok(
    abandonedQuads[0].slotIndex >= 0 && abandonedQuads[0].slotIndex < SIGNAGE_SLOTS.length,
    'Dead sign must reuse existing atlas slots with zero new atlas cells'
  );

  // 2. FoW-gated reactive signs: strictly read-only on sim. Each sign copies reactive values only
  // while its own tile is visible; the zone flag and countdown only while the landmark or impact is.
  const mapSize = 64;
  const fogGrid = new Uint8Array(mapSize * mapSize).fill(1); // explored (not visible) initially
  const sim = {
    time: 40,
    localTeam: 0,
    fog: { grid: fogGrid },
    teams: [
      { id: 0, faction: 'ironbloom', lowPower: false },
      { id: 1, faction: 'glassbone', lowPower: false },
      { id: 2, faction: 'chitin', lowPower: false },
    ],
    buildings: [{ id: 1, type: 'yard', team: 1, tx: 20, tz: 20, w: 2, h: 2, hp: 1000, buildProgress: 1 }],
    worldMechanics: {
      techLandmarks: [{ id: 'substation_north', type: 'geo_reactor', tx: 40, tz: 40, owner: 0, powerLost: false }],
    },
    disasters: {
      getVisualState: () => ({
        warningReticle: { tx: 20, tz: 20, timeLeft: 9.2, duration: 12 },
      }),
    },
    map: {
      size: mapSize,
      urbanDistricts: [{ id: 'd_center', kind: 'commercial', cx: 20, cz: 20, radius: 10 }],
    },
  };
  const reactive = createReactiveSignState();
  // A district sign on tile (16,20): inside the district, outside the substation's 26-tile reach.
  const districtSign = { type: 'substationRelayTower', x: 33, y: 0, z: 41, yaw: 0, colorStyle: 0 };
  const signTint = () =>
    collectVisibleSignageQuads({
      staticProps: [districtSign],
      sim,
      reactiveState: reactive,
      camTargetX: 33,
      camTargetZ: 41,
      ignoreFog: true,
    })[0].tint;
  // The collect pass reads fog per sign tile, so pass the real fog (ignoreFog only skips culling here).
  const signTintFogged = () =>
    collectVisibleSignageQuads({
      staticProps: [districtSign],
      sim,
      reactiveState: reactive,
      camTargetX: 33,
      camTargetZ: 41,
      ignoreFog: false,
      isBuildingExplored: () => true,
    })[0].tint;

  // Enemy yard and impact tile in fog: no owner, no countdown, and the sign copies nothing.
  updateReactiveSigns(reactive, sim, false);
  assert.equal(reactive.districts.get('d_center').lastSeenTint, null, 'Fogged enemy building must not set an owner');
  assert.equal(reactive.lastSeenDisasterSec, null, 'Fogged disaster warning must not update until visible');
  const baseTint = signTintFogged();
  assert.equal(reactive.signs.size, 0, 'a sign memory starts empty');

  // Yard visible, sign tile still in fog: the district knows, the sign does not change.
  fogGrid[21 * mapSize + 21] = 2;
  fogGrid[20 * mapSize + 20] = 2;
  updateReactiveSigns(reactive, sim, false);
  const team1Tint = reactive.districts.get('d_center').lastSeenTint;
  assert.ok(Array.isArray(team1Tint) && team1Tint.length === 3, 'Visible enemy building sets the owner');
  assert.ok(Math.abs((reactive.lastSeenDisasterSec ?? 0) - 9.2) < 0.01);
  assert.deepEqual(signTintFogged(), baseTint, 'a sign in fog keeps what it showed');

  // Sign tile visible: it copies the owner tint.
  fogGrid[20 * mapSize + 16] = 2;
  assert.deepEqual(signTintFogged(), team1Tint);

  // Owner changes to team 2 while the sign tile is back in fog: the sign keeps team 1.
  fogGrid[20 * mapSize + 16] = 1;
  sim.buildings[0].team = 2;
  updateReactiveSigns(reactive, sim, false);
  const team2Tint = reactive.districts.get('d_center').lastSeenTint;
  assert.notDeepEqual(team2Tint, team1Tint);
  assert.deepEqual(signTintFogged(), team1Tint, 'Sign in fog must continue showing last-seen owner tint');
  fogGrid[20 * mapSize + 16] = 2;
  assert.deepEqual(signTintFogged(), team2Tint, 'Visible sign must update tint to new owner');
  assert.deepEqual(signTint(), team2Tint);

  // Substation (40,40) changes hands to enemy while fogged -> hidden; when visible -> triggers POWER LOST
  sim.worldMechanics.techLandmarks[0].owner = 1;
  updateReactiveSigns(reactive, sim, false);
  assert.equal(reactive.substations.get('substation_north').lastSeenPowerLost, false);
  assert.equal(reactive.anyVisiblePowerLost, false);

  fogGrid[40 * mapSize + 40] = 2;
  updateReactiveSigns(reactive, sim, false);
  assert.equal(reactive.substations.get('substation_north').lastSeenPowerLost, true);
  assert.equal(reactive.anyVisiblePowerLost, true);
  updateReactiveSigns(reactive, sim, false);
  assert.equal(reactive.anyVisiblePowerLost, true, 'stays lost on the next frame, not a one-frame blip');

  // Zone sign near substation routes to POWER LOST telemetry tile (slot 9) with substation owner tint
  const zoneQuads = collectVisibleSignageQuads({
    staticProps: [{ type: 'substationRelayTower', x: 82, y: 0, z: 82, yaw: 0, colorStyle: 0 }],
    sim,
    reactiveState: reactive,
    camTargetX: 82,
    camTargetZ: 82,
    ignoreFog: true,
  });
  assert.equal(zoneQuads.length, 1);
  assert.equal(
    zoneQuads[0].slotIndex,
    9,
    'Zone sign under compromised substation must display POWER LOST telemetry slot'
  );

  // Verify HtmlSignageAtlas descriptors render disaster countdown & POWER LOST
  const st = extractSignageStateFromSim(sim, null, 40);
  assert.equal(st.zonePowerLost, false, 'the sim extract never sets the gated flags');
  assert.equal(st.disasterWarningSec, null);
  st.zonePowerLost = reactive.anyVisiblePowerLost;
  st.disasterWarningSec = reactive.lastSeenDisasterSec;
  const descriptors = HtmlSignageAtlas.prototype._buildTileDescriptors.call(
    { _economyHistory: [1, 1.1], _persistedCallsigns: {}, _persistedHeadline: '' },
    st
  );
  assert.equal(descriptors[9].title, 'POWER LOST');
  assert.equal(descriptors[22].title, 'POWER LOST');
  assert.equal(descriptors[10].title, 'IMPACT IN 10S');

  // Verify strictly read-only on frozen sim
  const frozenBefore = JSON.stringify({
    buildings: sim.buildings,
    techLandmarks: sim.worldMechanics.techLandmarks,
    urbanDistricts: sim.map.urbanDistricts,
  });
  Object.freeze(sim.buildings[0]);
  Object.freeze(sim.worldMechanics.techLandmarks[0]);
  Object.freeze(sim.map.urbanDistricts[0]);
  Object.freeze(sim.map);
  Object.freeze(sim);
  updateReactiveSigns(reactive, sim, false);
  assert.equal(
    JSON.stringify({
      buildings: sim.buildings,
      techLandmarks: sim.worldMechanics.techLandmarks,
      urbanDistricts: sim.map.urbanDistricts,
    }),
    frozenBefore,
    'updateReactiveSigns must never mutate sim or sim.map'
  );
});

test('#97: shader animations (UV scroll, scanline wipe, flipbook) cost 0 repaints and <=4 hero animBuckets throttle at ~10Hz with changedElements + PerfGovernor >= 2 gating', async () => {
  const { HERO_ANIM_INTERVAL_MS, HERO_ANIM_SLOT_INDICES, HtmlSignageAtlas, MAX_HERO_ANIM_TILES } =
    await import('../src/engine/htmlSignageAtlas.js');
  const { SIGNAGE_ANIM_MODE, collectVisibleSignageQuads, resolveSignageAnimMode } =
    await import('../src/engine/render/signagePass.js');

  assert.equal(MAX_HERO_ANIM_TILES, 4);
  assert.ok(HERO_ANIM_SLOT_INDICES.length <= 4);
  assert.equal(HERO_ANIM_INTERVAL_MS, 100);

  // 1. Ordinary non-hero signs receive shader animation modes (UV scroll, scanline wipe, flipbook)
  assert.equal(resolveSignageAnimMode('marquee', 13, false, false), SIGNAGE_ANIM_MODE.UV_SCROLL);
  assert.equal(resolveSignageAnimMode('tall', 4, false, false), SIGNAGE_ANIM_MODE.SCANLINE_WIPE);
  assert.equal(resolveSignageAnimMode('ramen', 6, false, false), SIGNAGE_ANIM_MODE.FLIPBOOK);
  assert.equal(resolveSignageAnimMode('highway', 16, true, false), SIGNAGE_ANIM_MODE.STATIC);
  assert.equal(resolveSignageAnimMode('wide', 2, false, true), SIGNAGE_ANIM_MODE.STATIC);

  const quads = collectVisibleSignageQuads({
    staticProps: [
      { type: 'holoArcadePlaza', x: 50, y: 0, z: 50, yaw: 0, colorStyle: 0 },
      { type: 'ramenArcade', x: 54, y: 0, z: 50, yaw: 0, colorStyle: 0 },
      { type: 'vertSignTower', x: 58, y: 0, z: 50, yaw: 0, colorStyle: 0 },
    ],
    camTargetX: 54,
    camTargetZ: 50,
    ignoreFog: true,
  });
  assert.ok(quads.some((q) => q.animMode === SIGNAGE_ANIM_MODE.UV_SCROLL));
  assert.ok(quads.some((q) => q.animMode === SIGNAGE_ANIM_MODE.SCANLINE_WIPE));
  assert.ok(quads.some((q) => q.animMode === SIGNAGE_ANIM_MODE.FLIPBOOK));

  // 2. Hero animBucket gating: <=4 hero tiles, ~10Hz, changedElements-only, pause offscreen, 0 at PerfGovernor>=2, static still on C2D
  const prevDoc = globalThis.document;
  const prevOffscreen = globalThis.OffscreenCanvas;
  const mock2dCtx = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'measureText') return (s) => ({ width: String(s || '').length * 8 });
        return () => {};
      },
      set() {
        return true;
      },
    }
  );
  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const styleProps = {};
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      dataset: {},
      children,
      parentNode: null,
      width: 0,
      height: 0,
      getContext: () => mock2dCtx,
      style: new Proxy(styleProps, {
        set(t, k, v) {
          t[k] = v;
          return true;
        },
        get(t, k) {
          if (k === 'setProperty') return (prop, val) => (t[prop] = val);
          return t[k] ?? '';
        },
      }),
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      appendChild(c) {
        c.parentNode = this;
        children.push(c);
        return c;
      },
      removeChild(c) {
        const idx = children.indexOf(c);
        if (idx >= 0) children.splice(idx, 1);
        c.parentNode = null;
        return c;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener() {},
      dispatchPaint(ev = {}) {
        for (const fn of listeners.get('paint') || []) fn(ev);
      },
    };
    return el;
  };
  const head = makeEl('head');
  const ids = new Map();
  globalThis.document = {
    head,
    getElementById: (id) => ids.get(id) ?? null,
    createElement: (tag) => {
      const el = makeEl(tag);
      const d = Object.getOwnPropertyDescriptor(el, 'id');
      Object.defineProperty(el, 'id', {
        get: () => d.value,
        set: (v) => {
          d.value = v;
          if (v) ids.set(v, el);
        },
      });
      return el;
    },
    createElementNS: (_ns, tag) => makeEl(tag),
  };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return mock2dCtx;
    }
  };

  const makeGl = (withHtml) => {
    const texElementCalls = [];
    const texSubCalls = [];
    const gl = {
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      LINEAR: 0x2601,
      LINEAR_MIPMAP_LINEAR: 0x2703,
      CLAMP_TO_EDGE: 0x812f,
      RGBA8: 0x8058,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      _caps: { maxTextureSize: 4096 },
      createTexture: () => ({ id: 't' }),
      deleteTexture() {},
      bindTexture() {},
      texParameteri() {},
      texParameterf() {},
      pixelStorei() {},
      texImage2D() {},
      generateMipmap() {},
      getExtension: () => null,
      texSubImage2D(...a) {
        texSubCalls.push(a);
      },
      texElementCalls,
      texSubCalls,
    };
    if (withHtml) {
      gl.texElementSubImage2D = (...a) => texElementCalls.push(a);
    }
    return gl;
  };

  try {
    const canvas = makeEl('canvas');
    let reqCount = 0;
    canvas.requestPaint = () => {
      reqCount++;
    };
    const htmlGl = makeGl(true);
    const atlas = new HtmlSignageAtlas(htmlGl, canvas);
    const sim = {
      time: 0,
      teams: [{ faction: 'ironbloom', credits: 1000, alloy: 100, powerProduced: 40, powerConsumed: 30 }],
      localTeam: 0,
      tradeMarket: { vitrixToAlloyRate: 1.25, trend: 0.1 },
    };

    // Initial bake
    atlas.update(sim, null, 0.0, 1000);
    assert.equal(reqCount, 1);
    canvas.dispatchPaint();

    // Advance 100ms (~10 Hz): only <=4 hero slots repaint & upload individually
    sim.time = 0.12;
    atlas.update(sim, null, 0.12, 1105);
    assert.equal(reqCount, 2);
    canvas.dispatchPaint();
    assert.ok(
      atlas.lastUploadedSlots.length >= 1 && atlas.lastUploadedSlots.length <= 4,
      `Expected <= 4 hero slots uploaded at 10Hz, got ${atlas.lastUploadedSlots}`
    );
    assert.ok(
      atlas.lastUploadedSlots.every((idx) => HERO_ANIM_SLOT_INDICES.includes(idx)),
      'Only hero slots should trigger 10Hz repaints'
    );

    // Explicit PaintEvent.changedElements uploads ONLY the reported element(s)
    const domRoot = canvas.children.find((c) => c.id === 'world-signage-atlas');
    const hero0El = domRoot.children[HERO_ANIM_SLOT_INDICES[0]];
    assert.equal(hero0El.getAttribute('drawable'), '');
    sim.time = 0.24;
    atlas.update(sim, null, 0.24, 1210);
    canvas.dispatchPaint({ changedElements: [hero0El] });
    assert.deepEqual(atlas.lastUploadedSlots, [HERO_ANIM_SLOT_INDICES[0]]);

    // Offscreen hero quad pausing: setVisibleSlots excluding hero tiles pauses all hero repaints
    atlas.setVisibleSlots(new Set([2, 4])); // non-hero tiles visible only
    assert.equal(atlas.getActiveHeroSlots().length, 0);
    const reqBeforePause = reqCount;
    sim.time = 0.45;
    atlas.update(sim, null, 0.45, 1400);
    assert.equal(reqCount, reqBeforePause, 'Offscreen hero tiles must pause 10Hz repaints');

    // PerfGovernor >= 2 disables hero animBuckets completely even when visible
    atlas.setVisibleSlots(new Set(HERO_ANIM_SLOT_INDICES));
    assert.equal(atlas.getActiveHeroSlots().length, 4);
    atlas.setPerfLevel(2);
    assert.equal(atlas.getActiveHeroSlots().length, 0);
    const reqBeforePerf2 = reqCount;
    sim.time = 0.65;
    atlas.update(sim, null, 0.65, 1600);
    sim.time = 0.85;
    atlas.update(sim, null, 0.85, 1800);
    assert.equal(reqCount, reqBeforePerf2, 'PerfGovernor >= 2 must have 0 hero repaints');

    // Canvas2D fallback keeps hero tiles as static stills (0 animated slots, 0 10Hz repaints)
    const c2dGl = makeGl(false);
    const c2dAtlas = new HtmlSignageAtlas(c2dGl, null);
    assert.equal(c2dAtlas.getActiveHeroSlots().length, 0);
    c2dAtlas.update(sim, null, 0.0, 1000);
    const uploadsAfterInit = c2dGl.texSubCalls.length;
    c2dAtlas.update(sim, null, 0.12, 1110);
    c2dAtlas.update(sim, null, 0.24, 1220);
    assert.equal(
      c2dGl.texSubCalls.length,
      uploadsAfterInit,
      'Canvas2D fallback must render static still with 0 10Hz repaints'
    );

    atlas.dispose();
    c2dAtlas.dispose();
  } finally {
    globalThis.document = prevDoc;
    globalThis.OffscreenCanvas = prevOffscreen;
  }
});
