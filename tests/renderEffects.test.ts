import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  DEAD_COLOR_STYLE,
  type PooledParticle,
  type RendererContext,
} from '../src/engine/render/programsAndBuffers.js';
import { generateMap } from '../src/game/mapGen.js';
import { createSignageDomHost, createSignageMockGl, loadVerifyShaders } from './mapRenderBatchHelpers.js';

/**
 * Turn a scalar GLSL function (float args, float locals, fract/smoothstep/mix) into a JS function,
 * so a test can run the real shader cadence instead of matching its source text.
 */
function scalarGlslFunction(source: string, name: string): (...args: number[]) => number {
  const m = source.match(new RegExp(`float\\s+${name}\\s*\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n\\}`));
  assert.ok(m, `GLSL function ${name} not found`);
  const params = m[1].split(',').map((p) => p.trim().split(/\s+/).pop() ?? '');
  const body = m[2].replace(/\bfloat\s+/g, 'let ');
  const prelude = [
    'const fract = (x) => x - Math.floor(x);',
    'const clamp = (x, a, b) => Math.min(Math.max(x, a), b);',
    'const mix = (a, b, t) => a + (b - a) * t;',
    'const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };',
    'const { sin, cos, floor, abs } = Math;',
  ].join('\n');
  return new Function(...params, `${prelude}\n${body}`) as (...args: number[]) => number;
}

/** The pivot-rotation lines of each spin branch (angle, relative offset and position writes). */
function spinBranchLines(source: string): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  for (const k of [1, 2, 3]) {
    const m = source.match(new RegExp(`spinPart == ${k}\\) \\{([\\s\\S]*?)\\n  \\}`));
    assert.ok(m, `spin branch ${k} not found`);
    out[k] = m[1]
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^(float ang|float cs|float sn|vec2 rel|animPos\.)/.test(l));
  }
  return out;
}

async function createCpuPropModelLibrary() {
  const { createModelLibrary } = await import('../src/assets/models.js');
  return createModelLibrary(
    null as unknown as Parameters<typeof createModelLibrary>[0],
    ((mesh: unknown) => mesh) as unknown as Parameters<typeof createModelLibrary>[1]
  ) as unknown as { props: Record<string, { parts?: { body?: { mesh?: { vertices?: Float32Array } } } }> };
}

function withSignageDomGlobals<T>(fn: (host: ReturnType<typeof createSignageDomHost>) => T): T {
  const prevDoc = globalThis.document;
  const prevOffscreen = globalThis.OffscreenCanvas;
  const host = createSignageDomHost();
  globalThis.document = host.document as unknown as Document;
  globalThis.OffscreenCanvas = host.OffscreenCanvasClass;
  try {
    return fn(host);
  } finally {
    globalThis.document = prevDoc;
    globalThis.OffscreenCanvas = prevOffscreen;
  }
}

test('mesh growth and merges preserve double precision, winding and independent GPU snapshots', async () => {
  const { MeshBuilder, VERTEX_STRIDE } = await import('../src/engine/meshBuilder.js');
  const part = new MeshBuilder();
  assert.equal(part._verts.length, 0);
  // Rounding this local X to float32 before translation would lose its low bit.
  const x = 2 ** 24;
  part.addTriangle([x, 0, 0], [x + 1, 0, 0], [x, 1, 0]);
  const saved = part.build();
  part.markSpinRange(0, 2, 3, 4);
  for (let i = 0; i < 13; i++) part.addBox(i, 2, 3, 1, 1, 1);
  assert.equal(part.vertexCount, 3 + 13 * 36);
  assert.equal(part._verts.length, part.vertexCount * VERTEX_STRIDE);
  assert.equal(saved.vertices.length, 3 * VERTEX_STRIDE);
  assert.equal(saved.vertices[12], 0);
  assert.deepEqual(Array.from(saved.indices), [0, 1, 2]);

  const combined = new MeshBuilder();
  combined.merge(part, -x);
  combined.merge(part, { pos: [x, 0, 0], scale: [-1, 1, 1] });
  const { vertices, indices } = combined.build();
  const base = part.vertexCount;
  assert.equal(vertices.length, base * 2 * VERTEX_STRIDE);
  assert.equal(vertices[VERTEX_STRIDE], 1);
  assert.equal(vertices[(base + 1) * VERTEX_STRIDE], -1);
  assert.deepEqual(Array.from(indices.slice(base, base + 3)), [base, base + 2, base + 1]);
  assert.equal(vertices[12], 20);
  assert.equal(vertices[6], 3);
  assert.equal(vertices[7], 4);
  assert.equal(vertices[3 * VERTEX_STRIDE + 12], 0);
});

test('#85: propInstanced shaders implement all 5 blink cadences, preserve commonLighting, and suppress dead props', async () => {
  const { PROP_INSTANCED_VS, PROP_INSTANCED_FS } = await import('../src/engine/shaders.js');
  const { BLINK_MODE, MeshBuilder, VERTEX_STRIDE } = await import('../src/engine/meshBuilder.js');
  const { compileShader } = await loadVerifyShaders();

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

  // Beacon cadence from the real shader: 40 blinks a minute, a short on pulse, phase from the instance origin.
  const beacon = scalarGlslFunction(PROP_INSTANCED_FS, 'blinkBeacon40Cpm');
  const samples = 600;
  let onCount = 0;
  let rises = 0;
  let prevOn = beacon(0, 0) > 0.75;
  for (let i = 1; i <= samples; i++) {
    const on = beacon((i / samples) * 60, 0) > 0.75; // one minute, 0.1 s steps
    if (on) onCount++;
    if (on && !prevOn) rises++;
    prevOn = on;
  }
  assert.ok(rises >= 39 && rises <= 41, `expected 40 blinks a minute, got ${rises}`);
  assert.ok(onCount / samples > 0.15 && onCount / samples < 0.45, 'beacon is on for a short part of each cycle');
  assert.ok(beacon(0.2, 0) > 1.0 && beacon(1.0, 0) < 0.2, 'beacon swings from bright to nearly off');
  assert.ok(Math.abs(beacon(0.2, 0.25) - beacon(0.2 + 0.25 / 0.6667, 0)) < 1e-9, 'phase shifts the cycle');

  const vsCompile = await compileShader({
    name: 'propInstanced.vert',
    source: PROP_INSTANCED_VS,
    stage: 'vertex',
  });
  const fsCompile = await compileShader({
    name: 'propInstanced.frag',
    source: PROP_INSTANCED_FS,
    stage: 'fragment',
  });
  assert.equal(vsCompile.ok, true, `propInstanced.vert compile failed: ${vsCompile.errors.join('\n')}`);
  assert.equal(fsCompile.ok, true, `propInstanced.frag compile failed: ${fsCompile.errors.join('\n')}`);

  // Verify all 5 blink modes appear on built prop meshes
  const lib = await createCpuPropModelLibrary();
  const collectBlinkModes = (propId: string) => {
    const modes = new Set<number>();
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
  const { compileShader } = await loadVerifyShaders();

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

  const lib = await createCpuPropModelLibrary();
  const collectSpinModes = (propId: string) => {
    const modes = new Set<number>();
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

  // The shadow pass must move each spinning part exactly as the colour pass does.
  const colourSpin = spinBranchLines(PROP_INSTANCED_VS);
  const shadowSpin = spinBranchLines(SHADOW_INSTANCED_VS);
  for (const k of [1, 2, 3]) {
    assert.ok(colourSpin[k].length >= 5, `spin branch ${k} rotates the position`);
    assert.deepEqual(shadowSpin[k], colourSpin[k], `spin branch ${k} differs between colour and shadow shaders`);
  }
  for (const vs of [PROP_INSTANCED_VS, SHADOW_INSTANCED_VS]) {
    assert.match(vs, /int spinPart = isDeadStyle \? 0 :/, 'Dead props (style 10) must stop spinning');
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
  const { compileShader } = await loadVerifyShaders();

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
  const smokeCols = collectHeroSmokeColumns(
    sim as unknown as Parameters<typeof collectHeroSmokeColumns>[0],
    props,
    camBounds
  );
  assert.equal(smokeCols.length, 3, 'Expected 1 refinery prop + 1 distant crash site + 1 refinery building');
  assert.ok(
    smokeCols.some((c) => c.kind === 'crash' && c.x === 92),
    'Distant crashed_ship smoke must be visible'
  );
  assert.ok(
    smokeCols.every((c) => c.height >= 14),
    'Hero smoke columns must rise as tall landmarks'
  );

  // Refinery smoke must align to the faction model's smokestack anchor and skip unfinished refineries
  const anchorModelLib = {
    buildingsByFaction: {
      rustborn: { refinery: { smokeAnchors: [[-2.4, 3.1, -1.0] as [number, number, number]] } },
    },
  };
  const alignedSim = {
    map: { sceneSites: [] },
    teams: [{ faction: 'rustborn' }],
    buildings: [
      { id: 10, type: 'refinery', team: 0, x: 50, y: 2, z: 60, hp: 400, buildProgress: 1.0 },
      { id: 11, type: 'refinery', team: 0, x: 80, y: 2, z: 60, hp: 400, buildProgress: 0.4 },
    ],
  };
  const alignedCols = collectHeroSmokeColumns(
    alignedSim as unknown as Parameters<typeof collectHeroSmokeColumns>[0],
    [],
    null,
    null,
    null,
    null,
    null,
    null,
    anchorModelLib
  );
  assert.equal(alignedCols.length, 1, 'Only completed refineries should emit smokestack plumes');
  assert.ok(
    Math.abs(alignedCols[0].x - (50 - 2.4 * 1.2)) < 0.01 &&
      Math.abs(alignedCols[0].z - (60 - 1.0 * 1.2)) < 0.01 &&
      Math.abs(alignedCols[0].y - (2 + 3.1 * 1.32 - 0.14)) < 0.01,
    'Refinery smoke must align directly to the transformed smokestack anchor'
  );

  // The signage shader compiles with the pre-bloom sprite and smoke paths (blending is covered in phase4Review)
  const vsRes = await compileShader({ name: 'signage.vert', source: SIGNAGE_VS, stage: 'vertex' });
  const fsRes = await compileShader({
    name: 'signage.frag',
    source: SIGNAGE_FS,
    stage: 'fragment',
  });
  assert.equal(vsRes.ok, true, `signage.vert compile failed: ${vsRes.errors.join('\n')}`);
  assert.equal(fsRes.ok, true, `signage.frag compile failed: ${fsRes.errors.join('\n')}`);
});

test('#89: wet aprons in rain, <=1 border searchlight sweep per scene, and ambient life gated at PerfGovernor level >= 2', async () => {
  const { bakeGroundDecalMap, createGroundLayersState } = await import('../src/engine/render/groundLayers.js');
  const { SEARCHLIGHT_SWEEP_SPECS, selectSearchlightSweepProps } = await import('../src/engine/wave2Renderer.js');
  const { isAmbientLifeEnabled, collectOpenFlatDustDevils, collectHighMastLampMoths, collectIndustrialSkyDrones } =
    await import('../src/engine/render/fxDronesAndTraffic.js');

  // 1. Wet aprons: the decal layer's wet-pad bit follows the composer's wetApron flag alone
  const wetBitAt = (sites: Array<Record<string, unknown>>, wx: number, wz: number) => {
    const st = createGroundLayersState();
    bakeGroundDecalMap(st, { size: 192, width: 192, height: 192, sceneSites: sites } as unknown as Parameters<
      typeof bakeGroundDecalMap
    >[1]);
    const px = Math.floor((wx / (192 * 2)) * st.size);
    const pz = Math.floor((wz / (192 * 2)) * st.size);
    let any = 0;
    for (let i = 3; i < st.decalPixels.length; i += 4) any |= st.decalPixels[i] & 0x80;
    return { centre: (st.decalPixels[(pz * st.size + px) * 4 + 3] & 0x80) !== 0, any: any !== 0 };
  };
  const padSite = {
    kitId: 'orbital_refuel_stop',
    state: 'intact',
    x: 101,
    z: 101,
    yaw: 0,
    padRadius: 2,
  };
  assert.deepEqual(wetBitAt([{ ...padSite, wetApron: true }], 101, 101), {
    centre: true,
    any: true,
  });
  assert.deepEqual(
    wetBitAt([{ ...padSite, wetApron: false }], 101, 101),
    { centre: false, any: false },
    'wetApron: false gives no wet apron, even on a paved pad with lane markings'
  );
  assert.equal(wetBitAt([{ ...padSite }], 101, 101).any, false, 'no wetApron flag, no wet apron');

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
        {
          kitId: 'refinery_flare_works',
          zone: 'industrial_fringe',
          state: 'abandoned',
          x: 95,
          z: 95,
        },
      ],
    },
  } as unknown as Parameters<typeof collectOpenFlatDustDevils>[0];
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

  const drones = collectIndustrialSkyDrones(
    sim as unknown as Parameters<typeof collectIndustrialSkyDrones>[0],
    [{ type: 'skyDrone', x: 25, z: 85, colorStyle: 0 }],
    bounds
  );
  assert.equal(drones.length, 2, 'Expected 1 landfill/industrial scene orbit + 1 live skyDrone orbit');
});

test('#93: HtmlSignageAtlas supports HTML-in-Canvas (texElementSubImage2D + requestPaint) and Canvas2D fallback with identical tile words', async () => {
  const { HtmlSignageAtlas, SIGNAGE_SLOTS, isHtmlInCanvasSupported } =
    await import('../src/engine/htmlSignageAtlas.js');

  withSignageDomGlobals(({ makeEl }) => {
    // 1. HTML-in-Canvas path active when texElementSubImage2D + requestPaint exist
    const canvas = makeEl('canvas');
    let paintRequests = 0;
    canvas.requestPaint = () => {
      paintRequests++;
    };
    const htmlGl = createSignageMockGl({ withElementUpload: true });
    assert.equal(isHtmlInCanvasSupported(htmlGl, canvas as unknown as HTMLCanvasElement), true);
    assert.equal(isHtmlInCanvasSupported(createSignageMockGl(), canvas as unknown as HTMLCanvasElement), false);

    const htmlAtlas = new HtmlSignageAtlas(htmlGl, canvas as unknown as HTMLCanvasElement);
    assert.equal(htmlAtlas.useHtmlInCanvas, true);
    assert.equal(canvas.getAttribute('content'), 'drawable');

    const sim = {
      time: 5,
      teams: [{ faction: 'ironbloom', credits: 1500, alloy: 200, powerProduced: 40, powerConsumed: 35 }],
      localTeam: 0,
      tradeMarket: { vitrixToAlloyRate: 1.5, trend: 0.25 },
    } as unknown as Parameters<typeof htmlAtlas.update>[0];
    htmlAtlas.update(sim, { night: 0.5, wetness: 0 }, 5, 100);
    assert.equal(paintRequests, 1, 'Expected requestPaint() to trigger for dirty HTML tiles');
    canvas.dispatchPaint();
    assert.ok(htmlGl.texElementCalls.length >= 1, 'Expected texElementSubImage2D to upload HTML atlas');
    assert.equal(htmlGl.texSubImageCalls.length, 0, 'HTML path should not fall back to texSubImage2D');

    // Collect DOM words across all 32 slots and compare against Canvas2D fallback descriptors
    const domRoot = canvas.children.find((c) => c.id === 'world-signage-atlas');
    assert.ok(domRoot);
    assert.equal(domRoot.children.length, SIGNAGE_SLOTS.length);

    const c2dGl = createSignageMockGl();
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
    const downgradeCanvas = makeEl('canvas');
    downgradeCanvas.requestPaint = () => {};
    const errGl = createSignageMockGl({ withElementUpload: true, throwOnElementUpload: true });
    const errAtlas = new HtmlSignageAtlas(errGl, downgradeCanvas as unknown as HTMLCanvasElement);
    assert.equal(errAtlas.useHtmlInCanvas, true);
    errAtlas.update(sim, { night: 0.5, wetness: 0 }, 5, 100);
    downgradeCanvas.dispatchPaint();
    assert.equal(errAtlas.useHtmlInCanvas, false, 'Must downgrade cleanly to Canvas2D if texElementSubImage2D throws');
    assert.ok(errGl.texSubImageCalls.length >= 1, 'Downgraded atlas must immediately upload Canvas2D fallback');

    htmlAtlas.dispose();
    c2dAtlas.dispose();
    errAtlas.dispose();
  });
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
  assert.equal(WAYFINDING_SQUARE_COUNT, 10);
  assert.equal(WAYFINDING_SLOTS.length, 58);

  // Verify non-overlapping slots inside 2048x2048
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
  assert.equal(areaSum, 48 * 512 * 128 + 10 * 256 * 256);

  const mapBlackout = generateMap('blackout_megaplex', 7541);
  const mapRustbasin = generateMap('rustbasin', 1337);
  type PlanMap = Parameters<typeof buildWayfindingPlan>[0];
  const planB = buildWayfindingPlan(mapBlackout as unknown as PlanMap);
  const planR = buildWayfindingPlan(mapRustbasin as unknown as PlanMap);

  // Each plate paints the words of the sign list entry that claimed it (counts per preset are
  // measured separately, since they change with generation).
  for (const plan of [planB, planR]) {
    assert.ok(plan.wideUsed <= WAYFINDING_WIDE_COUNT && plan.squareUsed <= WAYFINDING_SQUARE_COUNT);
    for (const plate of plan.plates) {
      const sign = plan.signBySlot.get(plate.slotIndex);
      assert.ok(sign, `plate ${plate.slotIndex} must come from a sign list entry`);
      const text = formatWayfindingPlateText(sign);
      assert.ok(text);
      assert.deepEqual([plate.kicker, plate.title, plate.sub], [text.kicker, text.title, text.sub]);
    }
  }

  // Verify Canvas2D bake once per match + 0 per-frame repaints + PerfGovernor >= 2 half-res
  const prevDoc = globalThis.document;
  const prevOffscreen = globalThis.OffscreenCanvas;
  const { texts: drawnTexts, OffscreenCanvasClass } = createSignageDomHost();
  globalThis.document = undefined as unknown as Document;
  globalThis.OffscreenCanvas = OffscreenCanvasClass;
  const mockGl = createSignageMockGl();

  try {
    const wf = new WayfindingAtlas(mockGl, null);
    assert.equal(wf.ensureBaked(mapBlackout as unknown as PlanMap, 0), true);
    assert.equal(wf.width, 2048);
    assert.equal(wf.height, 2048);
    assert.ok(wf.lastMemoryBytes <= 23_000_000, '2048x2048 RGBA8 + mipmaps must stay ~22 MB');
    assert.equal(wf.bakeCount, 1);
    assert.equal(wf.paintCount, 1);
    assert.equal(mockGl.texSubImageCalls.length, 1);
    assert.ok(mockGl.mipmapCount >= 1);
    for (const p of planB.plates) {
      for (const line of p.titleLines) {
        assert.ok(drawnTexts.includes(line), `Canvas2D fallback must paint "${line}"`);
      }
    }

    // Subsequent frames must perform 0 repaints
    for (let f = 0; f < 10; f++) {
      assert.equal(wf.ensureBaked(mapBlackout as unknown as PlanMap, 0), false);
    }
    assert.equal(wf.bakeCount, 1);
    assert.equal(wf.paintCount, 1);
    assert.equal(mockGl.texSubImageCalls.length, 1);

    // PerfGovernor level >= 2 halves atlas to 1024x1024
    assert.equal(wf.ensureBaked(mapBlackout as unknown as PlanMap, 2), true);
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
  const indexedGantry = { ...gantry };
  const options = {
    staticProps: [indexedGantry, { type: 'holoBillboard', x: 10, y: 0, z: 10, yaw: 0, colorStyle: 0 }],
    wayfindingPlan: { ...planB, slotBySignKey: new Map(planB.slotBySignKey) },
    camTargetX: gantry.x,
    camTargetZ: gantry.z,
    maxDist: 500,
    ignoreFog: true,
  };
  const quads = collectVisibleSignageQuads(options);
  assert.ok(expectedSlot >= 0);
  assert.ok(
    quads.some((q) => q.atlas === 'wayfinding' && q.slotIndex === expectedSlot),
    'the gantry face shows its own destination plate'
  );
  assert.ok(
    quads.some((q) => q.atlas === 'live'),
    'Expected non-wayfinding billboard to remain on live atlas'
  );
  // Reuse the spatial index across rebakes. The slots and the prop's position can change.
  options.wayfindingPlan.slotBySignKey.clear();
  assert.ok(collectVisibleSignageQuads(options).every((q) => q.atlas === 'live'));
  options.wayfindingPlan.slotBySignKey.set(`${destSign.propKey}#*`, expectedSlot);
  assert.ok(collectVisibleSignageQuads(options).some((q) => q.atlas === 'wayfinding'));
  indexedGantry.x += 1;
  assert.ok(collectVisibleSignageQuads(options).every((q) => q.atlas === 'live'));
});

test('#95: Street (<=1024, within 70u) and Ground (decals 10..15, zero quads) sign tiers', async () => {
  const { MAX_STREET_QUADS, collectVisibleSignageQuads } = await import('../src/engine/render/signagePass.js');
  const { DECAL_ATLAS_SIZE, DECAL_ID, bakeGroundDecalMap, buildProceduralDecalAtlas, createGroundLayersState } =
    await import('../src/engine/render/groundLayers.js');
  const { buildWayfindingPlan } = await import('../src/engine/wayfindingAtlas.js');

  assert.equal(MAX_STREET_QUADS, 1024);

  // 1. Street tier: every sign obeys the 70 u cut-off around the camera target.
  const streetMap = generateMap('rustbasin', 1337);
  const streetQuads = collectVisibleSignageQuads({
    staticProps: streetMap.props,
    sim: { map: streetMap } as unknown as Parameters<typeof collectVisibleSignageQuads>[0]['sim'],
    wayfindingPlan: buildWayfindingPlan(streetMap as unknown as Parameters<typeof buildWayfindingPlan>[0]),
    camTargetX: 0,
    camTargetZ: 0,
    maxDist: 70,
    ignoreFog: true,
  });
  assert.ok(streetQuads.length > 0, 'street signs near the camera target still show');
  assert.ok(
    streetQuads.every((q) => q.tier === 'street' && Math.hypot(q.cx, q.cz) <= 78),
    'Street quads must obey the 70 u distance cut-off'
  );

  // 2. Street tier stays strictly within 1,024 quads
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
    sim: { map: { size: 192, worldGraph: { places: [], links: [] } } } as unknown as Parameters<
      typeof collectVisibleSignageQuads
    >[0]['sim'],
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

  // The parking bay paints stall lines, not a filled block: under a scene-kit light the filled
  // version lit up as a hard-edged slab cut off at the decal's texel edges.
  {
    const id = DECAL_ID.PARKING_BAY;
    const col = id % 4;
    const row = Math.floor(id / 4);
    let inBox = 0;
    let painted = 0;
    const yStart = Math.floor(0.26 * tilePx);
    const yEnd = Math.ceil(0.74 * tilePx);
    const xStart = Math.floor(0.16 * tilePx);
    const xEnd = Math.ceil(0.84 * tilePx);
    for (let ly = yStart; ly < yEnd; ly++) {
      const v = (ly + 0.5) / tilePx;
      if (v <= 0.26 || v >= 0.74) continue;
      const rowOff = (row * tilePx + ly) * DECAL_ATLAS_SIZE + col * tilePx;
      for (let lx = xStart; lx < xEnd; lx++) {
        const u = (lx + 0.5) / tilePx;
        if (u <= 0.16 || u >= 0.84) continue;
        inBox++;
        if (atlas[(rowOff + lx) * 4] > 128) painted++;
      }
    }
    assert.ok(painted > 0, 'parking bay keeps its stall lines');
    assert.ok(painted / inBox < 0.3, `parking bay interior is mostly bare ground (${painted}/${inBox} painted)`);
  }

  const map = generateMap('rustbasin', 1337);
  const walkSnap = map.walkGrid.slice();
  const buildSnap = map.buildGrid.slice();
  const glState = createGroundLayersState();
  bakeGroundDecalMap(glState, map as unknown as Parameters<typeof bakeGroundDecalMap>[1]);
  assert.deepEqual(map.walkGrid, walkSnap, 'Ground road paint must never mutate walkGrid');
  assert.deepEqual(map.buildGrid, buildSnap, 'Ground road paint must never mutate buildGrid');

  const stampedRoadIds = new Set<number>();
  for (let i = 0; i < glState.decalPixels.length; i += 4) {
    const id = glState.decalPixels[i] & 0x0f;
    if (id >= 10 && id <= 15) stampedRoadIds.add(id);
  }
  assert.ok(
    stampedRoadIds.size >= 3,
    `Expected road paint decal IDs 10..15 stamped on map, got ${[...stampedRoadIds]}`
  );
});

test('#95: no place-name strip stands over bases, districts, portals or scenes (removed by owner decision)', async () => {
  const wayfinding = await import('../src/engine/wayfindingAtlas.js');
  const signage = await import('../src/engine/render/signagePass.js');
  const { WAYFINDING_SLOTS, buildWayfindingPlan } = wayfinding;
  const { collectVisibleSignageQuads } = signage;

  // The atlas has no strip slots and the modules export nothing for them.
  assert.ok(WAYFINDING_SLOTS.every((slot) => slot.kind === 'wide' || slot.kind === 'square'));
  const wfExports = wayfinding as Record<string, unknown>;
  for (const name of ['WAYFINDING_SKYLINE_COUNT', 'WAYFINDING_SKYLINE_FIRST_SLOT', 'SKYLINE_PLACE_RANK']) {
    assert.equal(wfExports[name], undefined, `wayfindingAtlas exports no ${name}`);
  }
  assert.equal(
    (signage as Record<string, unknown>).MAX_SKYLINE_QUADS,
    undefined,
    'signagePass exports no MAX_SKYLINE_QUADS'
  );

  for (const [mapId, seed] of [
    ['blackout_megaplex', 7541],
    ['rustbasin', 1337],
  ] as const) {
    const map = generateMap(mapId, seed);
    const plan = buildWayfindingPlan(map as unknown as Parameters<typeof buildWayfindingPlan>[0]);
    assert.equal('skylineSlotByPlaceId' in plan, false, `${mapId}: the plan maps no place to a strip`);
    // Every plate is a sign list entry's plate; none is a bare place name.
    for (const plate of plan.plates) {
      assert.ok(plan.signBySlot.has(plate.slotIndex), `${mapId}: plate ${plate.slotIndex} comes from a sign`);
    }
    // Over each base and district, with the whole map explored, only street signs within the 70 u
    // cut-off show, and every wayfinding quad is a sign's own plate.
    const places = map.worldGraph.places.filter((pl) => pl.kind === 'base' || pl.kind === 'district');
    assert.ok(places.length > 0);
    for (const pl of places) {
      const tx = (pl.tx + 0.5) * 2;
      const tz = (pl.tz + 0.5) * 2;
      const quads = collectVisibleSignageQuads({
        staticProps: map.props,
        sim: { map } as unknown as Parameters<typeof collectVisibleSignageQuads>[0]['sim'],
        wayfindingPlan: plan,
        camTargetX: tx,
        camTargetZ: tz,
        maxDist: 70,
        ignoreFog: true,
      });
      for (const q of quads) {
        assert.equal(q.tier, 'street', `${mapId}: every quad is a street sign`);
        assert.ok(Math.hypot(q.cx - tx, q.cz - tz) <= 78, `${mapId}: no quad stands beyond the street cut-off`);
        if (q.atlas === 'wayfinding') {
          assert.ok(
            q.slotIndex !== undefined && plan.signBySlot.has(q.slotIndex),
            `${mapId}: wayfinding quad ${q.slotIndex} is a sign's plate`
          );
        }
      }
    }
  }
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
    } as unknown as Parameters<typeof collectVisibleSignageQuads>[0]['sim'],
    camTargetX: 60,
    camTargetZ: 60,
    ignoreFog: true,
  });
  assert.equal(abandonedQuads.length, 2, 'Double-sided abandoned holoBillboard must emit 2 dead sign quads');
  for (const q of abandonedQuads) {
    assert.equal(q.dead, true);
    assert.ok(q.emissive <= 0.25, 'Dead sign quad must use low brightness');
    const abandonedSlot = q.slotIndex;
    assert.ok(
      abandonedSlot !== undefined && abandonedSlot >= 0 && abandonedSlot < SIGNAGE_SLOTS.length,
      'Dead sign must reuse existing atlas slots with zero new atlas cells'
    );
  }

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
  type SignageSim = Parameters<typeof collectVisibleSignageQuads>[0]['sim'];
  type ReactiveSim = Parameters<typeof updateReactiveSigns>[1];
  const signTint = () =>
    collectVisibleSignageQuads({
      staticProps: [districtSign],
      sim: sim as unknown as SignageSim,
      reactiveState: reactive,
      camTargetX: 33,
      camTargetZ: 41,
      ignoreFog: true,
    })[0].tint;
  // The collect pass reads fog per sign tile, so pass the real fog (ignoreFog only skips culling here).
  const signTintFogged = () =>
    collectVisibleSignageQuads({
      staticProps: [districtSign],
      sim: sim as unknown as SignageSim,
      reactiveState: reactive,
      camTargetX: 33,
      camTargetZ: 41,
      ignoreFog: false,
      isBuildingExplored: () => true,
    })[0].tint;

  // Enemy yard and impact tile in fog: no owner, no countdown, and the sign copies nothing.
  updateReactiveSigns(reactive, sim as unknown as ReactiveSim, false);
  assert.equal(reactive.districts.get('d_center')?.lastSeenTint, null, 'Fogged enemy building must not set an owner');
  assert.equal(reactive.lastSeenDisasterSec, null, 'Fogged disaster warning must not update until visible');
  const baseTint = signTintFogged();
  assert.equal(reactive.signs.size, 0, 'a sign memory starts empty');

  // Yard visible, sign tile still in fog: the district knows, the sign does not change.
  fogGrid[21 * mapSize + 21] = 2;
  fogGrid[20 * mapSize + 20] = 2;
  updateReactiveSigns(reactive, sim as unknown as ReactiveSim, false);
  const team1Tint = reactive.districts.get('d_center')?.lastSeenTint;
  assert.ok(Array.isArray(team1Tint) && team1Tint.length === 3, 'Visible enemy building sets the owner');
  assert.ok(Math.abs((reactive.lastSeenDisasterSec ?? 0) - 9.2) < 0.01);
  assert.deepEqual(signTintFogged(), baseTint, 'a sign in fog keeps what it showed');

  // Sign tile visible: it copies the owner tint.
  fogGrid[20 * mapSize + 16] = 2;
  assert.deepEqual(signTintFogged(), team1Tint);
  const seenSign = [...reactive.signs.values()][0];
  assert.ok(seenSign);
  assert.deepEqual(signTintFogged(), team1Tint);
  assert.equal([...reactive.signs.values()][0], seenSign, 'an unchanged visible tile reuses its sign memory');

  // Owner changes to team 2 while the sign tile is back in fog: the sign keeps team 1.
  fogGrid[20 * mapSize + 16] = 1;
  sim.buildings[0].team = 2;
  updateReactiveSigns(reactive, sim as unknown as ReactiveSim, false);
  const team2Tint = reactive.districts.get('d_center')?.lastSeenTint;
  assert.notDeepEqual(team2Tint, team1Tint);
  assert.deepEqual(signTintFogged(), team1Tint, 'Sign in fog must continue showing last-seen owner tint');
  fogGrid[20 * mapSize + 16] = 2;
  assert.deepEqual(signTintFogged(), team2Tint, 'Visible sign must update tint to new owner');
  assert.deepEqual(signTint(), team2Tint);

  // Substation (40,40) changes hands to enemy while fogged -> hidden; when visible -> triggers POWER LOST
  sim.worldMechanics.techLandmarks[0].owner = 1;
  updateReactiveSigns(reactive, sim as unknown as ReactiveSim, false);
  assert.equal(reactive.substations.get('substation_north')?.lastSeenPowerLost, false);
  assert.equal(reactive.anyVisiblePowerLost, false);

  fogGrid[40 * mapSize + 40] = 2;
  updateReactiveSigns(reactive, sim as unknown as ReactiveSim, false);
  assert.equal(reactive.substations.get('substation_north')?.lastSeenPowerLost, true);
  assert.equal(reactive.anyVisiblePowerLost, true);
  updateReactiveSigns(reactive, sim as unknown as ReactiveSim, false);
  assert.equal(reactive.anyVisiblePowerLost, true, 'stays lost on the next frame, not a one-frame blip');

  // Zone sign near substation routes to POWER LOST telemetry tile (slot 9) with substation owner tint
  const zoneQuads = collectVisibleSignageQuads({
    staticProps: [{ type: 'substationRelayTower', x: 82, y: 0, z: 82, yaw: 0, colorStyle: 0 }],
    sim: sim as unknown as SignageSim,
    reactiveState: reactive,
    camTargetX: 82,
    camTargetZ: 82,
    ignoreFog: true,
  });
  assert.equal(zoneQuads.length, 1);
  const atRadius = (x: number) =>
    collectVisibleSignageQuads({
      staticProps: [{ type: 'substationRelayTower', x, z: 80 }],
      sim: sim as unknown as SignageSim,
      reactiveState: reactive,
      camTargetX: x,
      camTargetZ: 80,
      ignoreFog: true,
    })[0];
  assert.equal(atRadius(132).slotIndex, 9, 'a sign exactly 26 tiles from the substation is in range');
  assert.notEqual(atRadius(132.02).slotIndex, 9, 'a sign beyond the substation radius keeps its own slot');
  assert.equal(
    zoneQuads[0].slotIndex,
    9,
    'Zone sign under compromised substation must display POWER LOST telemetry slot'
  );

  // Verify HtmlSignageAtlas descriptors render disaster countdown & POWER LOST
  const st = extractSignageStateFromSim(sim as unknown as Parameters<typeof extractSignageStateFromSim>[0], null, 40);
  assert.equal(st.zonePowerLost, false, 'the sim extract never sets the gated flags');
  assert.equal(st.disasterWarningSec, null);
  st.zonePowerLost = reactive.anyVisiblePowerLost;
  st.disasterWarningSec = reactive.lastSeenDisasterSec;
  const descriptors = HtmlSignageAtlas.prototype._buildTileDescriptors.call(
    { _economyHistory: [1, 1.1], _persistedCallsigns: {}, _persistedHeadline: '' } as unknown as InstanceType<
      typeof HtmlSignageAtlas
    >,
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
  updateReactiveSigns(reactive, sim as unknown as ReactiveSim, false);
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
  withSignageDomGlobals(({ makeEl }) => {
    const canvas = makeEl('canvas');
    let reqCount = 0;
    canvas.requestPaint = () => {
      reqCount++;
    };
    const htmlGl = createSignageMockGl({ withElementUpload: true });
    const atlas = new HtmlSignageAtlas(htmlGl, canvas as unknown as HTMLCanvasElement);
    const sim = {
      time: 0,
      teams: [{ faction: 'ironbloom', credits: 1000, alloy: 100, powerProduced: 40, powerConsumed: 30 }],
      localTeam: 0,
      tradeMarket: { vitrixToAlloyRate: 1.25, trend: 0.1 },
    };
    type AtlasSim = Parameters<typeof atlas.update>[0];

    // Initial bake
    atlas.update(sim as unknown as AtlasSim, null, 0.0, 1000);
    assert.equal(reqCount, 1);
    canvas.dispatchPaint();

    // Advance 100ms (~10 Hz): only <=4 hero slots repaint & upload individually
    sim.time = 0.12;
    atlas.update(sim as unknown as AtlasSim, null, 0.12, 1105);
    assert.equal(reqCount, 2);
    canvas.dispatchPaint();
    assert.ok(
      atlas.lastUploadedSlots.length >= 1 && atlas.lastUploadedSlots.length <= 4,
      `Expected <= 4 hero slots uploaded at 10Hz, got ${atlas.lastUploadedSlots}`
    );
    const heroIndices: readonly number[] = HERO_ANIM_SLOT_INDICES;
    assert.ok(
      atlas.lastUploadedSlots.every((idx) => heroIndices.includes(idx)),
      'Only hero slots should trigger 10Hz repaints'
    );

    // Explicit PaintEvent.changedElements uploads ONLY the reported element(s)
    const domRoot = canvas.children.find((c) => c.id === 'world-signage-atlas');
    assert.ok(domRoot);
    const hero0El = domRoot.children[HERO_ANIM_SLOT_INDICES[0]];
    assert.equal(hero0El.getAttribute('drawable'), '');
    sim.time = 0.24;
    atlas.update(sim as unknown as AtlasSim, null, 0.24, 1210);
    canvas.dispatchPaint({ changedElements: [hero0El] });
    assert.deepEqual(atlas.lastUploadedSlots, [HERO_ANIM_SLOT_INDICES[0]]);

    // Offscreen hero quad pausing: setVisibleSlots excluding hero tiles pauses all hero repaints
    atlas.setVisibleSlots(new Set([2, 4])); // non-hero tiles visible only
    assert.equal(atlas.getActiveHeroSlots().length, 0);
    const reqBeforePause = reqCount;
    sim.time = 0.45;
    atlas.update(sim as unknown as AtlasSim, null, 0.45, 1400);
    assert.equal(reqCount, reqBeforePause, 'Offscreen hero tiles must pause 10Hz repaints');

    // PerfGovernor >= 2 disables hero animBuckets completely even when visible
    atlas.setVisibleSlots(new Set(HERO_ANIM_SLOT_INDICES));
    assert.equal(atlas.getActiveHeroSlots().length, 4);
    atlas.setPerfLevel(2);
    assert.equal(atlas.getActiveHeroSlots().length, 0);
    const reqBeforePerf2 = reqCount;
    sim.time = 0.65;
    atlas.update(sim as unknown as AtlasSim, null, 0.65, 1600);
    sim.time = 0.85;
    atlas.update(sim as unknown as AtlasSim, null, 0.85, 1800);
    assert.equal(reqCount, reqBeforePerf2, 'PerfGovernor >= 2 must have 0 hero repaints');

    // Canvas2D fallback keeps hero tiles as static stills (0 animated slots, 0 10Hz repaints)
    const c2dGl = createSignageMockGl();
    const c2dAtlas = new HtmlSignageAtlas(c2dGl, null);
    assert.equal(c2dAtlas.getActiveHeroSlots().length, 0);
    c2dAtlas.update(sim as unknown as AtlasSim, null, 0.0, 1000);
    const uploadsAfterInit = c2dGl.texSubImageCalls.length;
    c2dAtlas.update(sim as unknown as AtlasSim, null, 0.12, 1110);
    c2dAtlas.update(sim as unknown as AtlasSim, null, 0.24, 1220);
    assert.equal(
      c2dGl.texSubImageCalls.length,
      uploadsAfterInit,
      'Canvas2D fallback must render static still with 0 10Hz repaints'
    );

    atlas.dispose();
    c2dAtlas.dispose();
  });
});

// ---- Searchlights: variety, fog-respecting targets and perf tier budget ----

interface SearchlightPropLike {
  id: number;
  type: 'searchlightWatchtower' | 'gantryCrane' | 'harborBeaconLighthouse';
  x: number;
  z: number;
  y: number;
  yaw: number;
  [key: string]: unknown;
}

function searchlightProps(count: number): SearchlightPropLike[] {
  const props: SearchlightPropLike[] = [];
  for (let i = 0; i < count; i++) {
    const type = i % 3 === 0 ? 'searchlightWatchtower' : i % 3 === 1 ? 'gantryCrane' : 'harborBeaconLighthouse';
    props.push({
      id: 100 + i,
      type,
      x: (i % 8) * 40 + 10,
      z: Math.floor(i / 8) * 40 + 10,
      y: 0,
      yaw: 0,
    });
  }
  return props;
}

function searchlightStepInput(overrides: Record<string, unknown>) {
  return {
    props: [] as SearchlightPropLike[],
    units: [] as Array<Record<string, unknown>>,
    dt: 1 / 60,
    alpha: 1,
    level: 0,
    night: 1,
    camX: 0,
    camZ: 0,
    bounds: null,
    isExplored: () => true,
    isVisible: () => true,
    canTrack: () => true,
    sampleHeight: () => 0,
    ...overrides,
  };
}

test('Searchlights: each light gets deterministic variety from a hash, within the documented ranges', async () => {
  const { SEARCHLIGHT_SWEEP_SPECS, SEARCHLIGHT_TINTS, searchlightVariety, searchlightHash } =
    await import('../src/engine/render/searchlights.js');
  const props = searchlightProps(48);
  const varieties = props.map((p) => {
    const spec = SEARCHLIGHT_SWEEP_SPECS[p.type];
    const a = searchlightVariety(p, spec, p.x, p.z);
    const b = searchlightVariety({ ...p }, spec, p.x, p.z);
    assert.deepEqual(a, b, 'same prop and position must give the same variety');
    assert.equal(searchlightHash(p, p.x, p.z), searchlightHash({ ...p }, p.x, p.z));
    assert.ok(a.speedMul >= 0.6 && a.speedMul <= 1.5, `speedMul ${a.speedMul}`);
    assert.ok(a.phase >= 0 && a.phase < Math.PI * 2, `phase ${a.phase}`);
    assert.ok(a.arcMul >= 0.6 && a.arcMul <= 1.35, `arcMul ${a.arcMul}`);
    assert.ok(a.intensity >= 0.7 && a.intensity <= 1.3, `intensity ${a.intensity}`);
    assert.ok(a.widthMul >= 0.8 && a.widthMul <= 1.25, `widthMul ${a.widthMul}`);
    assert.ok(a.dust >= 0.3 && a.dust <= 1.0, `dust ${a.dust}`);
    assert.ok(a.turnRate >= 1.2 && a.turnRate <= 2.2, `turnRate ${a.turnRate}`);
    assert.ok(a.flickerDepth >= 0.02 && a.flickerDepth <= 0.08, `flickerDepth ${a.flickerDepth}`);
    assert.ok(SEARCHLIGHT_TINTS[a.tint], `tint ${a.tint}`);
    for (const c of a.color) assert.ok(c > 0.3 && c <= 1.0, `colour channel ${c}`);
    if (p.type === 'harborBeaconLighthouse') {
      assert.equal(a.tracker, false, 'lighthouses never track units');
      assert.notEqual(a.tint, 'sodium');
    }
    return a;
  });
  // Lights differ from each other: speeds, phases and tints spread, and some (not all) track.
  const speeds = new Set(varieties.map((v) => v.speedMul.toFixed(3)));
  const phases = new Set(varieties.map((v) => v.phase.toFixed(3)));
  assert.ok(speeds.size >= 40, `speeds vary (${speeds.size} distinct)`);
  assert.ok(phases.size >= 40, `phases vary (${phases.size} distinct)`);
  assert.ok(new Set(varieties.map((v) => v.tint)).size >= 3, 'all three colour temperatures appear');
  const trackers = varieties.filter((v) => v.tracker).length;
  assert.ok(trackers > 0 && trackers < varieties.length, `some lights track (${trackers}/${varieties.length})`);
  // Moving the same prop changes its variety.
  const p0 = props[0];
  const spec0 = SEARCHLIGHT_SWEEP_SPECS[p0.type];
  assert.notDeepEqual(searchlightVariety(p0, spec0, p0.x, p0.z), searchlightVariety(p0, spec0, p0.x + 7, p0.z));
  // The controller module never reaches for unseeded randomness or wall-clock time.
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/engine/render/searchlights.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Math\.random\(|Date\.now\(|performance\.now\(/);
});

test('Searchlights: the perf tier budget scales down and adds no light or dust at the lowest tiers', async () => {
  const { searchlightBudget, SearchlightController } = await import('../src/engine/render/searchlights.js');
  const levels = [0, 1, 2, 3, 4].map((l) => searchlightBudget(l));
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i].maxTracking <= levels[i - 1].maxTracking);
    assert.ok(levels[i].motesPerBeam <= levels[i - 1].motesPerBeam);
    assert.ok(levels[i].maxPoolLights <= levels[i - 1].maxPoolLights);
  }
  assert.deepEqual(searchlightBudget(0), { maxTracking: 4, motesPerBeam: 6, maxPoolLights: 3 });
  for (const l of [3, 4]) {
    assert.equal(searchlightBudget(l).maxPoolLights, 0, `L${l} adds no point light`);
    assert.equal(searchlightBudget(l).motesPerBeam, 0, `L${l} draws no dust`);
  }
  assert.equal(searchlightBudget(4).maxTracking, 0);
  assert.deepEqual(searchlightBudget(undefined), searchlightBudget(0));
  assert.deepEqual(searchlightBudget(9), searchlightBudget(4));

  // A controller with many visible lights respects the cap at every level.
  const props = searchlightProps(24);
  const units = props.map((p, i) => ({ id: i + 1, x: p.x + 3, z: p.z + 2, hp: 50, team: 0 }));
  for (let level = 0; level <= 4; level++) {
    const ctl = new SearchlightController();
    for (let f = 0; f < 4; f++) ctl.step(searchlightStepInput({ props, units, level }));
    const b = searchlightBudget(level);
    assert.ok(ctl.beams.length > 10, 'beams still draw at every level');
    assert.ok(ctl.poolLights.length <= b.maxPoolLights, `L${level} pools ${ctl.poolLights.length}`);
    assert.ok(ctl.beams.filter((bm) => bm.tracking).length <= b.maxTracking, `L${level} trackers`);
    for (const bm of ctl.beams) assert.ok(bm.motes <= b.motesPerBeam);
    if (level <= 1) assert.equal(ctl.poolLights.length, b.maxPoolLights, `L${level} uses its pool budget`);
  }
});

test('Searchlights: lights only pick targets the local team can see and never point at hidden enemies', async () => {
  const { pickSearchlightTarget } = await import('../src/engine/render/searchlights.js');
  const hiddenEnemy = { id: 1, x: 2, z: 0, hp: 40, team: 1, hidden: true };
  const visibleEnemy = { id: 2, x: 6, z: 0, hp: 40, team: 1 };
  const friendly = { id: 3, x: 0, z: 8, hp: 40, team: 0 };
  const garrisoned = { id: 4, x: 1, z: 1, hp: 40, team: 0, garrisonedIn: 77 };
  const dead = { id: 5, x: 1, z: 0, hp: 0, team: 0 };
  const canTrack = (u: { [key: string]: unknown }) => !u.hidden;
  // The hidden enemy is nearest but must be skipped; so are garrisoned and dead units.
  const pick = pickSearchlightTarget(0, 0, 10, [hiddenEnemy, garrisoned, dead, visibleEnemy, friendly], 1, canTrack);
  assert.equal(pick?.unit.id, 2);
  assert.equal(pickSearchlightTarget(0, 0, 10, [hiddenEnemy], 1, canTrack), null);
  // Only a friendly in range: picked.
  assert.equal(pickSearchlightTarget(0, 0, 10, [hiddenEnemy, friendly], 1, canTrack)?.unit.id, 3);
  // Out of range: nothing.
  assert.equal(pickSearchlightTarget(0, 0, 5, [friendly], 1, canTrack), null);
  // Hysteresis: the current target is kept a little past range, a new one is not picked there.
  const drifting = { id: 9, x: 11.5, z: 0, hp: 40, team: 0 };
  assert.equal(pickSearchlightTarget(0, 0, 10, [drifting], 1, canTrack, 9)?.unit.id, 9);
  assert.equal(pickSearchlightTarget(0, 0, 10, [drifting], 1, canTrack, null), null);
  // A current target that becomes hidden is dropped at once.
  const nowHidden = { ...visibleEnemy, hidden: true };
  assert.equal(pickSearchlightTarget(0, 0, 10, [nowHidden], 1, canTrack, 2), null);
  // Positions interpolate by alpha.
  const moving = { id: 10, prevX: 0, prevZ: 0, x: 4, z: 0, hp: 10 };
  assert.equal(pickSearchlightTarget(0, 0, 10, [moving], 0.5, () => true)?.x, 2);
});

test('Searchlights: a tracking light follows a visible unit, holds, then resumes sweeping; pause freezes it', async () => {
  const { SearchlightController, SEARCHLIGHT_HOLD_SECONDS, SEARCHLIGHT_SWEEP_SPECS, searchlightVariety } =
    await import('../src/engine/render/searchlights.js');
  // Find a watchtower placement whose hashed variety tracks.
  let prop: SearchlightPropLike | null = null;
  for (let i = 0; i < 64 && !prop; i++) {
    const p: SearchlightPropLike = { id: 500 + i, type: 'searchlightWatchtower', x: 20, z: 20, y: 0, yaw: 0 };
    if (searchlightVariety(p, SEARCHLIGHT_SWEEP_SPECS[p.type], p.x, p.z).tracker) prop = p;
  }
  assert.ok(prop, 'a tracking watchtower exists');
  const unit = { id: 7, x: 20, z: 28, hp: 30, team: 1 };
  const towardUnit = Math.atan2(8, 0);
  const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  let visible = true;
  const ctl = new SearchlightController();
  // The renderer passes the same static prop list every frame; a new list rebuilds the lights.
  const props = [prop];
  const units = [unit];
  const input = (dt: number) =>
    searchlightStepInput({ props, units, dt, canTrack: () => visible, isVisible: () => true });

  for (let f = 0; f < 240; f++) ctl.step(input(1 / 60));
  assert.equal(ctl.beams.length, 1);
  assert.equal(ctl.beams[0].tracking, true);
  assert.ok(angDiff(ctl.beams[0].angle, towardUnit) < 0.05, 'beam points at the unit');
  assert.ok(Math.abs(Math.hypot(ctl.beams[0].endX - 20, ctl.beams[0].endZ - 20) - 8) < 0.5, 'beam reaches the unit');
  assert.equal(ctl.poolLights.length, 1, 'the tracked pool lights the ground');

  // Paused: dt = 0 freezes the clock and the aim.
  const clock = ctl.clock;
  const frozen = ctl.beams[0].angle;
  for (let f = 0; f < 30; f++) ctl.step(input(0));
  assert.equal(ctl.clock, clock);
  assert.equal(ctl.beams[0].angle, frozen);

  // The unit slips into fog: the light holds its aim for the hold time ...
  visible = false;
  for (let f = 0; f < Math.floor(SEARCHLIGHT_HOLD_SECONDS * 60) - 6; f++) ctl.step(input(1 / 60));
  assert.equal(ctl.beams[0].tracking, false, 'never follows a unit the local team cannot see');
  assert.ok(angDiff(ctl.beams[0].angle, frozen) < 1e-6, 'holds its last aim');
  // ... then eases back onto its sweep and locks to it.
  for (let f = 0; f < 600; f++) ctl.step(input(1 / 60));
  const entry = ctl.entries[0];
  assert.equal(entry.locked, true, 'resumed sweeping');
  const a1 = ctl.beams[0].angle;
  for (let f = 0; f < 30; f++) ctl.step(input(1 / 60));
  assert.ok(angDiff(ctl.beams[0].angle, a1) > 0.01, 'the beam moves again');
});

test('Searchlights: beams and pools only render on live-visible ground, stay dark under fog, and the gather adds pools', async () => {
  const { SearchlightController } = await import('../src/engine/render/searchlights.js');
  const props = searchlightProps(6);
  const ctl = new SearchlightController();
  ctl.step(searchlightStepInput({ props, isVisible: () => false }));
  assert.equal(ctl.beams.length, 0, 'no rotating beam on explored-only fogged ground');
  assert.equal(ctl.poolLights.length, 0, 'no pool light in fogged ground');
  ctl.step(searchlightStepInput({ props, isExplored: () => false, isVisible: () => false }));
  assert.equal(ctl.beams.length, 0, 'lamps on unexplored tiles are not drawn');
  ctl.step(searchlightStepInput({ props, night: 0 }));
  const dayPool = ctl.poolLights[0].intensity;
  ctl.step(searchlightStepInput({ props, night: 1, dt: 0 }));
  assert.ok(ctl.poolLights[0].intensity > dayPool * 1.5, 'pools are brighter at night');

  // The point-light gather adds the controller's pools.
  const fs = await import('node:fs');
  const lighting = fs.readFileSync(new URL('../src/engine/render/lighting.ts', import.meta.url), 'utf8');
  assert.match(lighting, /_searchlights\?\.poolLights/);
  const renderer = fs.readFileSync(new URL('../src/engine/renderer.ts', import.meta.url), 'utf8');
  const stepAt = renderer.indexOf('this._stepSearchlights(');
  const gatherAt = renderer.indexOf('this._gatherPointLights(');
  assert.ok(stepAt > 0 && stepAt < gatherAt, 'searchlights step before the point-light gather');
});

test('Building ground quad: unselected buildings push no FX quad; selection brackets still draw', async () => {
  const { placementOverlayMethods } = await import('../src/engine/render/placementOverlay.js');
  const quads: unknown[][] = [];
  const brackets: unknown[][] = [];
  const ctx = {
    _pushFxQuadRaw: (...args: unknown[]) => quads.push(args),
    _pushSelectionBrackets: (...args: unknown[]) => brackets.push(args),
    _pushGroundLine: () => {},
    sampleTerrainHeight: () => 0,
    _isFriendlyTeam: (_sim: unknown, team: number) => team === 0,
    _isWorldVisible: () => true,
    _isBuildingExplored: () => true,
  };
  const sim = {
    localTeam: 0,
    buildings: [
      { id: 1, type: 'power', team: 0, x: 20, z: 20, w: 2, h: 2, hp: 100, buildProgress: 1 },
      { id: 2, type: 'power', team: 1, x: 40, z: 40, w: 2, h: 2, hp: 100, buildProgress: 1 },
    ],
    units: [],
  };
  const bounds = { minX: 0, maxX: 100, minZ: 0, maxZ: 100 };
  type AuraCtx = ThisParameterType<typeof placementOverlayMethods._pushSelectionAndUnitAuras>;
  type AuraSim = Parameters<typeof placementOverlayMethods._pushSelectionAndUnitAuras>[0];
  type AuraSel = Parameters<typeof placementOverlayMethods._pushSelectionAndUnitAuras>[1];
  placementOverlayMethods._pushSelectionAndUnitAuras.call(
    ctx as unknown as AuraCtx,
    sim as unknown as AuraSim,
    { selectedIds: new Set() } as unknown as AuraSel,
    0,
    1,
    bounds
  );
  assert.equal(quads.length, 0, 'no per-building ground quad (it showed ~3% at the footprint edge)');
  assert.equal(brackets.length, 0);

  placementOverlayMethods._pushSelectionAndUnitAuras.call(
    ctx as unknown as AuraCtx,
    sim as unknown as AuraSim,
    { selectedIds: new Set([1]) } as unknown as AuraSel,
    0,
    1,
    bounds
  );
  assert.equal(brackets.length, 1, 'a selected building still gets its brackets');
  assert.equal(quads.length, 0);
});

test('Decal atlas: every lookup uses textureGrad with gradients from the continuous world position', async () => {
  const { TERRAIN_CEL_FS } = await import('../src/engine/shaders.js');
  const { compileShader } = await loadVerifyShaders();
  const main = TERRAIN_CEL_FS.slice(TERRAIN_CEL_FS.indexOf('void main()'));
  // Derivatives come first, in uniform control flow, before any early return.
  const dIdx = main.indexOf('vec3 worldPosDx = dFdx(vWorldPos);');
  assert.ok(dIdx > 0 && dIdx < main.indexOf('return;'), 'world derivatives are taken before the first return');
  assert.ok(main.includes('vec3 worldPosDy = dFdy(vWorldPos);'));
  assert.ok(main.includes('vec2 worldDx = worldPosDx.xz;'));
  assert.ok(main.includes('vec2 worldDy = worldPosDy.xz;'));
  // No plain texture() on the atlas: the fract() wrap and the NEAREST per-cell decal centres jump, and an
  // implicit derivative across that jump picks the coarsest mip (stray atlas texels around decal edges).
  assert.equal(/texture\(\s*uDecalAtlasTex/.test(TERRAIN_CEL_FS), false, 'no implicit-derivative atlas lookups');
  const grads = TERRAIN_CEL_FS.match(/textureGrad\(\s*uDecalAtlasTex/g) || [];
  assert.equal(grads.length, 2, 'stain and decal lookups both pass explicit gradients');
  assert.ok(main.includes('decalLocalX(worldDx.x, worldDx.y, decYaw)'), 'decal gradients rotate the world derivatives');
  assert.equal(/dFd[xy]\(\s*(localUv|stainLocal|sampleLocal|stainUv)/.test(TERRAIN_CEL_FS), false);
  const fs = await compileShader({
    name: 'terrainCel.frag',
    source: TERRAIN_CEL_FS,
    stage: 'fragment',
  });
  assert.equal(fs.ok, true, `terrainCel.frag compile failed: ${(fs.errors || []).join('\n')}`);
});

// ---------------------------------------------------------------------------------------------------------------
// Impact feel: impact frames, hitstop, shake reach, seek and fog gates (render-only; inputs come from a real sim)
// ---------------------------------------------------------------------------------------------------------------

test('the particle cap protects a core and fully resets a recycled slot on replacement', async () => {
  const { particlePoolMethods } = await import('../src/engine/render/particlePool.js');
  const ctx = {
    ...particlePoolMethods,
    _particles: [],
    _particleCursor: 0,
    perfRelief: { maxParticles: 1 },
  } as unknown as RendererContext;
  const motion = [1, 2, 3, 4, 5, 6, 7, 8] as const;
  const appearance = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;
  const emit = (kind: string, life: number, core = false) =>
    ctx._emitPooledParticle(kind, ...motion, life, ...appearance, core ? 'vehicle' : undefined, core ? 3 : undefined);
  emit('detonation', 0.7, true);
  const slot = ctx._particles[0];
  emit('smoke', 1.2);
  assert.equal(slot.life, 0.7);
  assert.equal(slot.finish, 3);
  emit('detonation', 0.25);
  assert.equal(ctx._particles[0], slot);
  assert.equal(slot.destruction, undefined);
  assert.equal(slot.finish, undefined);
  emit('smoke', 1.2);
  assert.equal(ctx._particles.length, 1);
  assert.equal(ctx._particles[0], slot);
  assert.equal(slot.kind, 'smoke');
  assert.equal(slot.life, 1.2);
  assert.equal(slot.life, slot.maxLife);
  assert.equal(slot.fxMode, 20);
});

async function makeFeelCtx() {
  const { particlePoolMethods } = await import('../src/engine/render/particlePool.js');
  const { blastParticleMethods } = await import('../src/engine/render/blastParticles.js');
  const ctx = Object.assign({}, particlePoolMethods, blastParticleMethods, {
    _particles: [] as Array<{ y: number; hitstopTime: number }>,
    _particleCursor: 0,
    _seenFxIds: new Set<number>(),
    _particleRng: 0x1234567,
    _ruinSmokeAccum: 0,
    perfRelief: { trimAmbientFx: true } as { trimAmbientFx?: boolean; maxParticles?: number },
    _ambientCullBounds: { minX: 0, maxX: 384, minZ: 0, maxZ: 384 },
    staticProps: [],
    ignoreFog: false,
    sampleTerrainHeight: () => 0,
    _isWorldVisible(
      sim: { fog?: { isWorldVisible?: (wx: number, wz: number) => boolean } } | null,
      wx: number,
      wz: number
    ) {
      return this.ignoreFog || !sim?.fog?.isWorldVisible || sim.fog.isWorldVisible(wx, wz);
    },
  });
  return ctx as unknown as {
    _particles: Array<{ y: number; hitstopTime: number }>;
    _seenFxIds: Set<number>;
    perfRelief: { trimAmbientFx?: boolean; maxParticles?: number };
    ignoreFog: boolean;
    _ingestAndStepParticles: (sim: unknown, cam: unknown, dt: number) => void;
    _pushParticle: (p: Record<string, unknown>) => void;
  };
}

async function makeFeelSim() {
  const { Simulation } = await import('../src/game/simulation.js');
  const sim = new Simulation({ mapId: 'quadrant_megaplex', seed: 4242, enableAI: false });
  sim.step();
  return sim;
}

async function cameraOver(x: number, z: number, height = 48) {
  const { RTSCamera } = await import('../src/engine/camera.js');
  const cam = new RTSCamera({
    targetX: x,
    targetZ: z,
    height,
    aspect: 16 / 9,
    reducedMotion: false,
  });
  cam.updateMatrices();
  return cam;
}

type FeelSim = Awaited<ReturnType<typeof makeFeelSim>>;
type FeelCtx = Awaited<ReturnType<typeof makeFeelCtx>>;

/** Kill a building the way the sim does (killBuilding, then the dead sweep that removes it). */
function destroyBuilding(sim: FeelSim, b: FeelSim['buildings'][number]) {
  b.hp = 0;
  sim.killBuilding(b, null);
  sim._cleanupDead();
}

async function destroyTeam0YardAndStep(sim: FeelSim, ctx: FeelCtx) {
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const cam = await cameraOver(yard.x, yard.z);
  ctx._ingestAndStepParticles(sim, cam, 0);
  destroyBuilding(sim, yard);
  ctx._ingestAndStepParticles(sim, cam, 0);
  return { yard, cam };
}

type DestructionCtx = RendererContext & Pick<FeelCtx, '_ingestAndStepParticles'>;

test('Destruction uses distinct shapes, a shared clock for secondary fireballs, and visible-only rendering', async () => {
  const ctx = (await makeFeelCtx()) as unknown as DestructionCtx;
  const camera = await cameraOver(92, 100);
  const modes: number[] = [];
  ctx._pushBillboardQuad = (...args) => {
    modes.push(args[9]);
  };
  ctx._pushFxQuad = (...args) => {
    modes.push(args[7]);
  };
  ctx._pushFxQuadRaw = (...args) => {
    modes.push(args[17]);
  };
  const blast = { type: 'explosion', x: 92, y: 1, z: 100, big: true, blastProfile: 'heavy_armor' };
  const shapes = (kind: PooledParticle['destruction'], profile: string) => {
    ctx._particles.length = 0;
    ctx._spawnBlastParticles({ ...blast, destruction: kind, blastProfile: profile }, profile);
    ctx._ingestAndStepParticles(null, camera, 0.09);
    modes.length = 0;
    ctx._renderPooledParticles(null, camera);
    assert.ok(!modes.includes(0), 'no solid quads');
    return new Set(modes);
  };
  assert.ok(shapes('droid', 'cyber_droid').has(45), 'forked arcs');
  assert.ok(shapes('harvester', 'crystal_vitrix').has(44), 'crystal facets');
  assert.ok(shapes('armor', 'heavy_armor').has(47), 'incandescent trails');
  assert.ok(modes.includes(86), 'a star flash opens the blast');
  assert.ok(!shapes(undefined, 'heavy_armor').has(40), 'a hit alone does not spawn a death plume');
  const { setImpactFrameReducedMotion } = await import('../src/engine/render/postProcess.js');
  setImpactFrameReducedMotion(ctx, true);
  assert.ok(!shapes('building', 'heavy_armor').has(86), 'reduced motion suppresses the sharp flash');
  assert.equal(modes.filter((mode) => mode === 40).length, 1);
  const core = ctx._particles.find((p) => p.destruction === 'building')!;
  const initial = core.life;
  ctx._ingestAndStepParticles(null, camera, 0);
  assert.equal(core.life, initial);
  ctx._ingestAndStepParticles(null, camera, 0.54);
  modes.length = 0;
  ctx._renderPooledParticles(null, camera);
  assert.equal(
    modes.filter((mode) => mode === 40).length,
    7,
    'five staggered blasts and a late flare beneath the main plume'
  );
  ctx._isWorldVisible = () => false;
  modes.length = 0;
  ctx._renderPooledParticles(null, camera);
  assert.deepEqual(modes, []);
});

test('A death burns in the colours of its faction, except when the cause has its own', async () => {
  const { FINISH } = await import('../src/game/destructionStyle.js');
  const ctx = (await makeFeelCtx()) as unknown as DestructionCtx;
  const camera = await cameraOver(92, 100);
  const looks = (finish: number, concealed = false) =>
    ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'].map((faction, id) => {
      ctx._particles.length = 0;
      const sim = {
        teams: [{ faction }],
        structuralBreakups: [{ team: 0, x: 92, z: 100, startedAt: 0, concealed }],
        effects: [
          { id: `${finish}${concealed}${id}`, type: 'explosion', x: 92, y: 1, z: 100, destruction: 'armor', finish },
        ].map((fx) => Object.freeze({ ...fx, blastProfile: 'heavy_armor' })),
      };
      ctx._ingestAndStepParticles(sim, camera, 0);
      const core = ctx._particles.find((p) => p.destruction)!;
      return { shape: core.fxMode, color: `${core.r},${core.g},${core.b}` };
    });
  const deaths = looks(FINISH.explosive);
  assert.equal(new Set(deaths.map((d) => d.shape)).size, 5);
  assert.equal(new Set(deaths.map((d) => d.color)).size, 5);
  assert.equal(new Set(looks(FINISH.emp).map((d) => d.color)).size, 1, 'plasma keeps its own colour');
  assert.equal(new Set(looks(FINISH.explosive, true).map((d) => d.shape)).size, 1, 'a hidden unit stays anonymous');
});

test('A weapon hit is one short core in the colours of the shooter, drawn once and only where visible', async () => {
  const { drawProjectiles } = await import('../src/engine/render/combatFx.js');
  const { fxPassMethods } = await import('../src/engine/render/fxPass.js');
  const { setImpactFrameReducedMotion } = await import('../src/engine/render/postProcess.js');
  const ctx = (await makeFeelCtx()) as unknown as DestructionCtx;
  const camera = await cameraOver(92, 100);
  const bounds = { minX: 0, maxX: 384, minZ: 0, maxZ: 384 };
  const modes: number[] = [];
  ctx._pushBillboardQuad = (...args) => void modes.push(args[9]);
  ctx._pushFxQuad = (...args) => void modes.push(args[7]);
  ctx._pushFxQuadRaw = (...args) => void modes.push(args[17]);
  ctx._pushTaperedBeam = (...args) => void modes.push(args[11]);
  const hit = Object.freeze({ type: 'explosion', x: 92, y: 1, z: 100, radius: 1.2, blastProfile: 'heavy_armor' });
  const strike = (id: string, faction: string) => {
    ctx._particles.length = 0;
    const shot = { type: 'shell', team: 0, x: 88, y: 2, z: 100, tx: 92, tz: 100 };
    drawProjectiles.call(ctx, { teams: [{ faction }], projectiles: [shot] }, camera, 0, 1, bounds);
    const scene = { teams: [{ faction }], effects: [{ ...hit, id }] };
    ctx._ingestAndStepParticles(scene, camera, 0.04);
    modes.length = 0;
    fxPassMethods._pushEffectsFx.call(ctx, scene, camera, 0, bounds);
    assert.deepEqual(modes, [], 'the event pass leaves a pooled hit alone');
    ctx._renderPooledParticles(scene, camera);
    return ctx._particles.find((p) => p.kind === 'impact')!;
  };
  const colors = new Set(
    ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'].map((faction) => {
      const core = strike(faction, faction);
      assert.equal(modes.filter((mode) => mode === 40).length, 1, 'one fireball, not a death plume');
      assert.ok(modes.includes(86) && core.maxLife <= 0.6);
      return [core.r, core.g, core.b].join();
    })
  );
  assert.equal(colors.size, 5);
  setImpactFrameReducedMotion(ctx, true);
  strike('still', 'chitin');
  assert.ok(modes.includes(40) && !modes.includes(86));
  ctx._isWorldVisible = () => false;
  modes.length = 0;
  ctx._renderPooledParticles(null, camera);
  assert.deepEqual(modes, []);
});

test('Saturated pools reserve destruction cores and clear them when reusing expired slots', async () => {
  const fixture = await makeFeelCtx();
  fixture.perfRelief.maxParticles = 4;
  const ctx = fixture as unknown as DestructionCtx;
  const camera = await cameraOver(55, 88);
  for (let i = 0; i < 3; i++) {
    ctx._spawnBlastParticles({ destruction: 'armor', x: 55 + i, z: 88 }, 'heavy_armor');
  }
  assert.equal(ctx._particles.length, 4);
  assert.equal(ctx._particles.filter((p) => p.destruction).length, 3);
  ctx._ingestAndStepParticles(null, camera, 3);
  assert.equal(ctx._particles.length, 0);
  ctx._spawnBlastParticles({ type: 'explosion' }, 'heavy_armor');
  assert.ok(ctx._particles.every((p) => !p.destruction));
});

test('Impact frames: prop collapses, explosive props and unit deaths are not heavy; a yard death in view is', async () => {
  const { getImpactFrameStats } = await import('../src/engine/render/particlePool.js');
  const sim = await makeFeelSim();
  const ctx = await makeFeelCtx();
  ctx.ignoreFog = true; // isolate the classification from fog here

  const props = (sim.map.props || []).filter((p) => p && p.state === 'intact');
  const plain = props.find((p) => !p.explosive);
  const explosive = props.find((p) => p.explosive);
  assert.ok(plain && explosive, 'the map has plain and explosive props');

  let cam = await cameraOver(plain.x, plain.z);
  ctx._ingestAndStepParticles(sim, cam, 0);
  sim._collapseProp(plain, null);
  assert.ok(
    sim.effects.some((e) => e.type === 'building_collapse'),
    'a prop collapse makes a building_collapse effect'
  );
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    0,
    'prop collapse: no impact frame'
  );

  cam = await cameraOver(explosive.x, explosive.z);
  sim._collapseProp(explosive, null);
  ctx._ingestAndStepParticles(sim, cam, 1);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    0,
    'explosive prop (big explosion off any building): no impact frame'
  );

  const sp = sim.map.spawns[0] as unknown as { x: number; z: number };
  const tank = sim.spawnUnit(0, 'tank', sp.x + 12, sp.z + 12);
  assert.ok(tank);
  cam = await cameraOver(tank.x, tank.z);
  ctx._ingestAndStepParticles(sim, cam, 1);
  tank.hp = 0;
  sim.killUnit(tank, null);
  sim._cleanupDead();
  ctx._ingestAndStepParticles(sim, cam, 1);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    0,
    'tank death: no impact frame'
  );

  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  cam = await cameraOver(yard.x, yard.z);
  ctx._ingestAndStepParticles(sim, cam, 1);
  destroyBuilding(sim, yard);
  assert.ok(!sim.buildings.includes(yard), 'the dead yard is gone from sim.buildings before the render sees it');
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    1,
    'yard destroyed in view: one impact frame'
  );
});

test('Impact frames: two structure deaths in quick succession give one; the cooldown is render time', async () => {
  const { getImpactFrameStats, IMPACT_FRAME_COOLDOWN_SECONDS } = await import('../src/engine/render/particlePool.js');
  const { placeNearSpawn } = await import('./helpers.js');
  const sim = await makeFeelSim();
  const ctx = await makeFeelCtx();
  const a = placeNearSpawn(sim, 0, 'power');
  const b = placeNearSpawn(sim, 0, 'power');
  const c = placeNearSpawn(sim, 0, 'power');
  assert.ok(a && b && c);
  const cam = await cameraOver((a.x + b.x) / 2, (a.z + b.z) / 2, 60);
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);

  destroyBuilding(sim, a);
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  destroyBuilding(sim, b);
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  assert.deepEqual(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]),
    { accepted: 1, rejected: 1 },
    'second death inside the cooldown is dropped'
  );

  for (let t = 0; t < IMPACT_FRAME_COOLDOWN_SECONDS + 0.05; t += 1 / 60) ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  destroyBuilding(sim, c);
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    2,
    'after the cooldown the next death lands'
  );
});

test('Impact frames: an enemy structure dying in fog or off screen gives no flash and no shake', async () => {
  const { getImpactFrameStats } = await import('../src/engine/render/particlePool.js');
  const sim = await makeFeelSim();
  const ctx = await makeFeelCtx();
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(enemyYard);
  const fog = sim.fog as unknown as { isWorldVisible: (x: number, z: number) => boolean };
  assert.equal(fog.isWorldVisible(enemyYard.x, enemyYard.z), false, 'enemy base starts in fog');
  const cam = await cameraOver(enemyYard.x, enemyYard.z);
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  destroyBuilding(sim, enemyYard);
  ctx._ingestAndStepParticles(sim, cam, 1 / 60);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    0,
    'fogged: no impact frame'
  );
  assert.equal((cam as unknown as { _shake: number })._shake, 0, 'fogged: no shake');
  assert.equal(ctx._particles.length, 0, 'fogged: no blast particles');

  // Own yard, but the camera looks at the far side of the map at the lowest height.
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const far = await cameraOver(yard.x + 60, yard.z, 20);
  ctx._ingestAndStepParticles(sim, far, 1 / 60);
  destroyBuilding(sim, yard);
  ctx._ingestAndStepParticles(sim, far, 1 / 60);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    0,
    'off screen: no impact frame'
  );
  assert.equal((far as unknown as { _shake: number })._shake, 0, 'off screen at height 20: no shake');
});

test('Hitstop: seconds, not frames, and it reaches particles that reuse slots in a full pool', async () => {
  const { HITSTOP_SECONDS } = await import('../src/engine/render/particlePool.js');
  const sim = await makeFeelSim();
  const ctx = await makeFeelCtx();
  ctx.perfRelief = { trimAmbientFx: true, maxParticles: 40 };
  for (let i = 0; i < 40; i++) {
    ctx._pushParticle({
      kind: 'spark',
      x: 0,
      y: 5,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 1,
      endSize: 1,
      life: 60,
      maxLife: 60,
      gravity: 0,
      drag: 0,
      bounce: 0,
      rot: 0,
      vrot: 0,
      r: 1,
      g: 1,
      b: 1,
      emissive: 0,
      alpha: 1,
      fxMode: 1,
    });
  }
  assert.equal(ctx._particles.length, 40, 'pool is full');
  const { cam } = await destroyTeam0YardAndStep(sim, ctx);
  const frozen = ctx._particles.filter((p) => p.hitstopTime > 0);
  assert.ok(frozen.length > 0, 'blast particles written into reused slots carry the hitstop');
  assert.equal(ctx._particles.length, 40);
  const probe = frozen[0];
  const y0 = probe.y;
  // At 240 Hz, a frame-counted hitstop would end after ~8 ms; this one lasts HITSTOP_SECONDS.
  const frames240 = Math.floor((HITSTOP_SECONDS - 0.004) * 240);
  for (let i = 0; i < frames240; i++) ctx._ingestAndStepParticles(sim, cam, 1 / 240);
  assert.equal(probe.y, y0, 'still frozen just before the hitstop time');
  for (let i = 0; i < 4; i++) ctx._ingestAndStepParticles(sim, cam, 1 / 240);
  assert.ok(probe.hitstopTime === 0, 'hitstop ended after its time');
});

test('Reduced motion and seeks: no impact frame or hitstop; seek fast-forward ingests nothing', async () => {
  const { getImpactFrameStats, setRenderFxSeeking } = await import('../src/engine/render/particlePool.js');
  const { setImpactFrameReducedMotion, isRenderReducedMotion } = await import('../src/engine/render/postProcess.js');
  const sim = await makeFeelSim();
  const ctx = await makeFeelCtx();
  setImpactFrameReducedMotion(ctx as unknown as Parameters<typeof setImpactFrameReducedMotion>[0], true);
  assert.equal(isRenderReducedMotion(ctx as unknown as Parameters<typeof isRenderReducedMotion>[0]), true);
  await destroyTeam0YardAndStep(sim, ctx);
  assert.equal(
    getImpactFrameStats(ctx as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted,
    0,
    'reduced motion: no impact frame'
  );
  assert.equal(ctx._particles.filter((p) => p.hitstopTime > 0).length, 0, 'reduced motion: no hitstop');
  setImpactFrameReducedMotion(ctx as unknown as Parameters<typeof setImpactFrameReducedMotion>[0], false);

  // Seek: effects created while fast-forwarding, and in the chunk after the last rendered frame, spawn nothing.
  const ctx2 = await makeFeelCtx();
  const sp0 = sim.map.spawns[0] as unknown as { x: number; z: number };
  const cam2 = await cameraOver(sp0.x, sp0.z);
  const cam2Shake = cam2 as unknown as { _shake: number };
  ctx2._ingestAndStepParticles(sim, cam2, 0);
  ctx2._particles.length = 0; // drop what the yard above left behind; count only what the seek adds
  cam2Shake._shake = 0;
  setRenderFxSeeking(ctx2 as unknown as Parameters<typeof setRenderFxSeeking>[0], true);
  const power = sim.buildings.find((b) => b.team === 0 && b.hp > 0);
  assert.ok(power);
  destroyBuilding(sim, power);
  ctx2._ingestAndStepParticles(sim, cam2, 1 / 60);
  const unit = sim.spawnUnit(0, 'tank', sp0.x + 6, sp0.z + 6);
  assert.ok(unit);
  unit.hp = 0;
  sim.killUnit(unit, null);
  sim._cleanupDead();
  setRenderFxSeeking(
    ctx2 as unknown as Parameters<typeof setRenderFxSeeking>[0],
    false,
    sim as unknown as Parameters<typeof setRenderFxSeeking>[2]
  );
  ctx2._ingestAndStepParticles(sim, cam2, 1 / 60);
  assert.equal(ctx2._particles.length, 0, 'no blast particles from skipped time');
  assert.equal(cam2Shake._shake, 0, 'no shake from skipped time');
  assert.equal(getImpactFrameStats(ctx2 as unknown as Parameters<typeof getImpactFrameStats>[0]).accepted, 0);
  for (const e of sim.effects) {
    assert.ok(e.id !== undefined && ctx2._seenFxIds.has(e.id), 'every effect from the seek is marked seen');
  }
});

test('Shake reach follows the camera: off screen at height 20 gives 0, on screen at height 102 stays strong', async () => {
  const { impactScreenFalloff } = await import('../src/engine/camera.js');
  const right = (cam: { targetX: number; targetZ: number; yaw: number }, d: number) => [
    cam.targetX + Math.cos(cam.yaw) * d,
    cam.targetZ + Math.sin(cam.yaw) * d,
  ];
  const low = await cameraOver(192, 192, 20);
  const high = await cameraOver(192, 192, 102);
  const [lx, lz] = right(low, 60);
  const [hx, hz] = right(high, 60);
  assert.equal(impactScreenFalloff(low.viewProj, 192, 0, 192), 1, 'centre of the screen: full');
  assert.equal(impactScreenFalloff(low.viewProj, lx, 0, lz), 0, 'height 20, 60 u to the side (off screen): 0');
  assert.ok(impactScreenFalloff(high.viewProj, hx, 0, hz) >= 0.8, 'height 102, 60 u to the side (on screen): strong');
  // The old fixed 75 u radius gave 0.43 for both; the camera now agrees with what is on screen.
  low.addShake(0.8, lx, lz);
  assert.equal(
    (low as unknown as { _shake: number })._shake,
    0,
    'addShake with world coordinates uses the same falloff'
  );
  high.addShake(0.8, hx, hz);
  assert.ok((high as unknown as { _shake: number })._shake >= 0.64);
  // Behind the camera
  assert.equal(
    impactScreenFalloff(low.viewProj, low.eye[0] - (192 - low.eye[0]) * 3, 0, low.eye[2] - (192 - low.eye[2]) * 3),
    0
  );
});

test('Sleeper rings: a hostile exposed sleeper rings only where the viewer can see; observers see all', async () => {
  const { ExpansionRenderer } = await import('../src/engine/expansionRenderer.js');
  const rings: Array<{ x: number; z: number }> = [];
  const noop = () => {};
  const erProto = ExpansionRenderer.prototype as unknown as {
    _isExplored: unknown;
    _isVisible: unknown;
    _buildFxGeometry: (sim: unknown, opts: unknown) => void;
  };
  const erSelf = {
    _lastTime: 0,
    renderer: { ignoreFog: false },
    _stepParticles: noop,
    _computeCullBounds: () => ({ minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 }),
    _isExplored: erProto._isExplored,
    _isVisible: erProto._isVisible,
    _sampleHeight: () => 0,
    _getTeamColors: () => ({ primary: [1, 1, 1], secondary: [1, 1, 1] }),
    _pushRing: (x: number, _y: number, z: number) => rings.push({ x, z }),
    _pushSiteMarking: noop,
    _pushBillboard: noop,
    _pushGroundGlyph: noop,
    _pushGroundLine: noop,
    _pushBeamRibbon: noop,
    _pushVerticalColumn: noop,
    _pushFxQuad: noop,
    _pushFxQuadRaw: noop,
    _particles: [],
    _fxVertCount: 0,
  };
  const seen = new Set(['10,10']);
  const sim = {
    time: 1,
    localTeam: 0,
    disasters: {},
    fog: { isWorldVisible: (x: number, z: number) => seen.has(`${x},${z}`) },
    sleepers: {
      sleepers: [
        { team: 1, x: 10, z: 10, exposedTimer: 3, state: 'dormant', blastRadius: 7 }, // hostile, exposed, visible
        { team: 1, x: 90, z: 90, exposedTimer: 3, state: 'dormant', blastRadius: 7 }, // hostile, exposed, in fog
        { team: 0, x: 50, z: 50, exposedTimer: 3, state: 'dormant', blastRadius: 7 }, // own
      ],
    },
  };
  erProto._buildFxGeometry.call(erSelf, sim, { time: 1, camera: null });
  const at = (x: number, z: number) => rings.filter((r) => r.x === x && r.z === z).length;
  assert.ok(at(10, 10) > 0, 'visible exposed hostile sleeper rings');
  assert.equal(at(90, 90), 0, 'exposedTimer is the sleeper’s, not the viewer’s: a fogged hostile sleeper stays hidden');
  assert.ok(at(50, 50) > 0, 'own sleeper rings');

  rings.length = 0;
  erSelf.renderer.ignoreFog = true;
  erProto._buildFxGeometry.call(erSelf, sim, { time: 1, camera: null });
  assert.ok(at(90, 90) > 0, 'an observer with full vision sees every exposed sleeper');
});

test('Brownout sag: friendly or observer only, scales the building glow, and holds still under reduced motion', async () => {
  const { buildingEmissiveLevel, brownoutEmissiveScale } = await import('../src/engine/render/entityPass.js');
  const base = {
    buildProgress: 1,
    poweredOff: false,
    charge: 0,
    yardTier: 1,
    time: 3.7,
    index: 2,
    reducedMotion: false,
  };
  // Not known (remembered enemy building in fog): full glow whatever that team's live power is.
  assert.equal(buildingEmissiveLevel({ ...base, type: 'power', lowPowerKnown: false }), 1);
  // Known brownout scales, never replaces: a charged obelisk and a tier 3 yard stay brighter than a plain building.
  const plain = buildingEmissiveLevel({ ...base, type: 'power', lowPowerKnown: true });
  const obelisk = buildingEmissiveLevel({
    ...base,
    type: 'obelisk',
    charge: 0.8,
    lowPowerKnown: true,
  });
  const yard = buildingEmissiveLevel({ ...base, type: 'yard', yardTier: 3, lowPowerKnown: true });
  assert.ok(plain < 0.6);
  assert.ok(Math.abs(obelisk - plain * (1 + 0.8 * 1.5)) < 1e-9, 'obelisk charge glow is scaled by the sag');
  assert.ok(Math.abs(yard - plain * (1 + 2 * 0.22)) < 1e-9, 'yard tier glow is scaled by the sag');
  // Reduced motion: dim, no flicker.
  const still = new Set<number>();
  for (let t = 0; t < 2; t += 0.05) still.add(brownoutEmissiveScale(t, 3, true));
  assert.deepEqual([...still], [0.45]);
  const moving = new Set<string>();
  for (let t = 0; t < 2; t += 0.05) moving.add(brownoutEmissiveScale(t, 3, false).toFixed(4));
  assert.ok(moving.size > 10, 'flicker without reduced motion');

  // The pass asks whose power it may show before reading lowPower, and passes reduced motion to tilt and flicker.
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/engine/render/entityPass.ts', import.meta.url), 'utf8');
  assert.match(
    src,
    /\(this\.ignoreFog \|\| this\._isFriendlyTeam\(sim, bTeam\)\) &&\s*Boolean\(\(sim\?\.teams\?\.\[bTeam\]/
  );
  assert.match(src, /if \(hitFlash > 0\.005 && !reducedMotion\)/);
  assert.match(src, /const reducedMotion = isRenderReducedMotion\(this\);/);
});

test('Positional cues: gunfire in fog stays silent; observers with full vision hear everything', async () => {
  const { isPositionalCueVisible } = await import('../src/game/observerGate.js');
  const view = { fog: { isWorldVisible: (x: number) => x < 100 } } as unknown as Parameters<
    typeof isPositionalCueVisible
  >[0];
  assert.equal(isPositionalCueVisible(view, false, 50, 50), true);
  assert.equal(isPositionalCueVisible(view, false, 150, 50), false, 'fogged weapon cue');
  assert.equal(isPositionalCueVisible(view, true, 150, 50), true, 'observer');
  assert.equal(isPositionalCueVisible(view, false, undefined, undefined), true, 'unpositioned cue');
  assert.equal(isPositionalCueVisible(null, false, 150, 50), true, 'no fog at all');

  // main.ts: the weapon and legacy shot cases ask the gate first, and no impact frame is triggered from the
  // audio stream any more (the fog-gated particle path owns impact frames).
  const fs = await import('node:fs');
  const main = fs.readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const weapon = main.slice(main.indexOf("case 'weapon':"), main.indexOf("case 'explosion': {"));
  assert.match(weapon, /if \(!cueVisible\(wx, wz\)\) break;/);
  const shot = main.slice(main.indexOf("case 'shot':"), main.indexOf('audio.playShot('));
  assert.match(shot, /if \(!cueVisible\(evX, evZ\)\) break;/);
  assert.equal(main.includes('triggerRenderImpactFrame'), false);
  assert.match(main, /isPositionalCueVisible\(cueView, cueIgnoreFog, x, z\)/);
  assert.match(main, /const cueView = getRenderSim\(\) \|\| sim;/);
  // Reduced motion reaches the renderer, and Auto mode follows the OS preference live.
  assert.match(main, /if \(renderer\) setImpactFrameReducedMotion\(renderer, effectiveReducedMotion\);/);
  assert.match(main, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)[\s\S]{0,200}addEventListener\?\.\('change'/);
  // Replay seeks hold render effects and release them with the sim, so skipped time bursts nothing.
  assert.match(main, /setRenderFxSeeking\(renderer, true\);/);
  assert.match(main, /setRenderFxSeeking\(renderer, false, sim as unknown as RenderSimulationLike\);/);
});

test('#221: context restore uploads each shared model mesh once & freeGpu=false, and dispose frees unique buffers once', async () => {
  const { uploadMesh } = await import('../src/engine/gl.js');
  const { hasMeshEdges } = await import('../src/engine/meshEdges.js');
  const { ComicRenderer, walkModelLibraryGpuMeshes } = await import('../src/engine/renderer.js');

  const deleted = { vaos: 0, buffers: 0, set: new Set<unknown>() };
  const fakeGlTarget: Record<string, unknown> = {
    isContextLost: () => false,
    getExtension: () => null,
    getParameter: () => 0,
    createVertexArray: () => ({ kind: 'vao' }),
    createBuffer: () => ({ kind: 'buf' }),
    createTexture: () => ({ kind: 'tex' }),
    createFramebuffer: () => ({ kind: 'fbo' }),
    createRenderbuffer: () => ({ kind: 'rbo' }),
    deleteVertexArray: (x: unknown) => {
      deleted.vaos++;
      assert.ok(!deleted.set.has(x), 'duplicate deleteVertexArray');
      deleted.set.add(x);
    },
    deleteBuffer: (x: unknown) => {
      deleted.buffers++;
      assert.ok(!deleted.set.has(x), 'duplicate deleteBuffer');
      deleted.set.add(x);
    },
  };
  const fakeGl = new Proxy(fakeGlTarget, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in target) return target[prop];
      if (typeof prop !== 'string') return undefined;
      if (/^[A-Z0-9_]+$/.test(prop)) return prop;
      return () => {};
    },
  }) as unknown as WebGL2RenderingContext;

  const verts = new Float32Array(14 * 3);
  const indices = new Uint32Array([0, 1, 2]);
  const meshA = uploadMesh(fakeGl, { vertices: verts, indices }, { edges: true });
  const meshB = uploadMesh(fakeGl, { vertices: verts, indices: new Uint16Array([0, 1, 2]) });
  // The renderer keeps parts as copies that point back at the mesh they share.
  const copyA = { ...meshA, role: 'turret', _batchGeometry: meshA };
  assert.equal(meshA.vertices, verts, 'uploadMesh preserves CPU vertices');
  assert.equal(meshA.indices, indices, 'uploadMesh preserves CPU indices');

  const modelLibrary = {
    buildings: { yard: { parts: [meshA] } },
    buildingsByFaction: {
      ironbloom: { yard: { parts: [meshA] } },
      synchro: { power: { parts: [meshB] } },
    },
    unitsByFaction: { ironbloom: { tank: { parts: [meshB, copyA] } } },
  };
  let visits = 0;
  walkModelLibraryGpuMeshes(modelLibrary as unknown as Parameters<typeof walkModelLibraryGpuMeshes>[0], () => {
    visits++;
  });
  assert.equal(visits, 3, 'shared parts across nested maps must be visited once');
  const oldA = meshA.vbo;
  const oldB = meshB.vbo;

  let expDisposeArg: boolean | null = null;
  let w2DisposeArg: boolean | null = null;
  let sigDisposeArg: boolean | null = null;
  const fakeRenderer = {
    gl: fakeGl,
    _contextLost: true,
    modelLibrary,
    map: { terrainMesh: { vao: { kind: 'tvao' }, vbo: { kind: 'tvbo' }, ebo: { kind: 'tebo' } } },
    programs: {},
    gbuffer: {},
    bloom: {},
    rtgi: {},
    quad: { vao: {}, vbo: {}, dispose() {} },
    panelInkTex: {},
    hatchTex: {},
    noiseTex: {},
    fogTex: {},
    signageAtlas: null,
    groundLayers: null,
    terrainLayerTex: null,
    snowTrackTex: null,
    _iconFbo: {},
    _iconColorTex: {},
    _iconDepthRb: {},
    _entityPartBatches: new Map(),
    _propBatches: new Map(),
    _debrisBatches: null,
    _ambientBatches: null,
    _fallbackShadowTex: null,
    _shadowDepthTex: null,
    _shadowFbo: null,
    _commonUbo: null,
    _unitOutlineProg: null,
    _iconProgram: null,
    _iconCache: { ironbloom: { a: 'x' } },
    _crystalVaos: new Map(),
    _crystalInstVbo: null,
    _voltaicInstVbo: null,
    crystalInstData: new Float32Array(16),
    _voltaicInstData: new Float32Array(16),
    _initCalled: false,
    fxBatch: { dispose() {} },
    expansionRenderer: {
      models: { x: {} } as Record<string, unknown>,
      dispose: (fg = true) => {
        expDisposeArg = fg;
        fakeRenderer.expansionRenderer.models = {};
      },
    },
    wave2Renderer: {
      models: { y: {} } as Record<string, unknown>,
      dispose: (fg = true) => {
        w2DisposeArg = fg;
        fakeRenderer.wave2Renderer.models = {};
      },
    },
    signagePass: {
      dispose: (fg = true) => {
        sigDisposeArg = fg;
      },
    },
    _initRenderTargets() {},
    _configureHdrBuffer() {},
    _initLighting() {},
    _initCommonLightingUbo() {},
    _initShadowMap() {},
    _ensureShadowMap() {},
    _disposeRenderTargets() {},
    _disposeEntityPartBatches() {},
    _disposePropBatches() {},
    _disposeDebrisBatches() {},
    _disposeAmbientBatches() {},
    _disposePreBloomBatch() {},
    _compileAllPrograms() {},
    compileShadersAsync: async () => {},
    _buildQuad() {},
    _uploadMapTex() {},
    setModelLibrary() {},
    initMap() {
      this._initCalled = true;
    },
  };
  (ComicRenderer.prototype as unknown as { _handleContextRestored: () => void })._handleContextRestored.call(
    fakeRenderer
  );
  assert.equal(fakeRenderer._contextLost, false);
  assert.ok(meshA.vao && meshA.vbo && meshA.ebo && meshA.vbo !== oldA, 'uploaded again');
  assert.deepEqual([copyA.vao, copyA.vbo, copyA.ebo], [meshA.vao, meshA.vbo, meshA.ebo]);
  assert.equal(copyA.vbo, meshA.vbo, 'copies still share one mesh, so units are still drawn together');
  assert.ok(meshB.vbo && meshB.vbo !== oldB && meshB.vbo !== meshA.vbo);
  assert.ok(hasMeshEdges(meshA.vbo) && !hasMeshEdges(meshB.vbo), 'inked corners come back with the mesh that had them');
  assert.ok(meshA.vertices && meshA.indices, 'CPU geometry preserved across restore');
  assert.equal(fakeRenderer.map.terrainMesh.vao, null);
  assert.equal(expDisposeArg, false, 'context restore passes freeGpu=false');
  assert.equal(w2DisposeArg, false);
  assert.equal(sigDisposeArg, false);
  assert.equal(fakeRenderer._initCalled, true);

  // Now re-assign fresh unique GPU handles and verify ComicRenderer.dispose frees each unique buffer once
  const handles = {
    aVao: { id: 'a_vao' },
    aVbo: { id: 'a_vbo' },
    aEbo: { id: 'a_ebo' },
    bVao: { id: 'b_vao' },
    bVbo: { id: 'b_vbo' },
    bEbo: { id: 'b_ebo' },
  };
  meshA.vao = handles.aVao as unknown as WebGLVertexArrayObject;
  meshA.vbo = handles.aVbo as unknown as WebGLBuffer;
  meshA.ebo = handles.aEbo as unknown as WebGLBuffer;
  meshB.vao = handles.bVao as unknown as WebGLVertexArrayObject;
  meshB.vbo = handles.bVbo as unknown as WebGLBuffer;
  meshB.ebo = handles.bEbo as unknown as WebGLBuffer;
  Object.assign(copyA, { vao: meshA.vao, vbo: meshA.vbo, ebo: meshA.ebo });
  ComicRenderer.prototype.dispose.call(fakeRenderer as unknown as InstanceType<typeof ComicRenderer>);
  for (const h of Object.values(handles)) {
    assert.ok(deleted.set.has(h), `dispose deleted ${h.id}`);
  }
  assert.equal(meshA.vao, null);
  assert.equal(meshB.ebo, null);
});

test('#221: HiDPI HtmlSignageAtlas & WayfindingAtlas scale slot offsets and fall back cleanly', async () => {
  const { HtmlSignageAtlas, SIGNAGE_SLOTS } = await import('../src/engine/htmlSignageAtlas.js');
  const { WayfindingAtlas } = await import('../src/engine/wayfindingAtlas.js');

  const prevDoc = globalThis.document;
  const prevWindow = globalThis.window;
  const { document, makeEl } = createSignageDomHost();
  globalThis.document = document as unknown as Document;

  const subUploads: Array<{ x: number; y: number; el: unknown }> = [];
  const fakeGl = createSignageMockGl({
    withElementUpload: true,
    onTexElementSubImage: (_t, _l, x, y, el) => subUploads.push({ x: x as number, y: y as number, el }),
  });

  const canvas = makeEl('canvas');
  canvas.requestPaint = () => {};
  try {
    globalThis.window = { devicePixelRatio: 1 } as unknown as Window & typeof globalThis;
    const atlas = new HtmlSignageAtlas(fakeGl, canvas as unknown as HTMLCanvasElement);
    const atlasInternal = atlas as unknown as { _texWidth: number; _tileEls: Array<{ el: unknown }> };
    assert.equal(atlas.useHtmlInCanvas, true);
    assert.equal(atlasInternal._texWidth, 2048);

    // Switching to DPR=2 triggers texture resize -> full upload, then dirty slot scales by 2
    globalThis.window.devicePixelRatio = 2;
    canvas.dispatchPaint();
    assert.equal(atlasInternal._texWidth, 4096);
    assert.equal(atlas.lastUploadedSlots.length, SIGNAGE_SLOTS.length, 'resize forces full upload');
    assert.deepEqual({ x: subUploads[0].x, y: subUploads[0].y }, { x: 0, y: 0 });

    subUploads.length = 0;
    const slot9El = atlasInternal._tileEls[9].el;
    canvas.dispatchPaint({ changedElements: [slot9El] });
    assert.equal(subUploads.length, 1);
    assert.deepEqual(
      { x: subUploads[0].x, y: subUploads[0].y },
      { x: SIGNAGE_SLOTS[9].x * 2, y: SIGNAGE_SLOTS[9].y * 2 },
      'dirty slot coordinates scale by effective DPR'
    );

    // WayfindingAtlas scales to 4096x4096 when HTMLInCanvas supports it and disables cleanly when > MAX_TEXTURE_SIZE
    interface WayfindingInternal {
      gl: unknown;
      canvas: unknown;
      texture: unknown;
      width: number;
      height: number;
      _texWidth: number;
      _texHeight: number;
      _useHtmlInCanvas: boolean;
      _maxTextureSize: number;
      _ensureTextureSize: (useHtml: boolean) => void;
      _fitsMaxTexForHtmlInCanvas: () => boolean;
    }
    const wf = Object.create(WayfindingAtlas.prototype) as WayfindingInternal;
    wf.gl = fakeGl;
    wf.canvas = canvas;
    wf.texture = { tex: true };
    wf.width = 2048;
    wf.height = 2048;
    wf._texWidth = 2048;
    wf._texHeight = 2048;
    wf._useHtmlInCanvas = true;
    wf._maxTextureSize = 4096;
    wf._ensureTextureSize(true);
    assert.equal(wf._texWidth, 4096);
    assert.ok(fakeGl._caps);
    fakeGl._caps.maxTextureSize = 2048;
    assert.equal(wf._fitsMaxTexForHtmlInCanvas(), false, 'exceeding MAX_TEXTURE_SIZE disables HTMLInCanvas cleanly');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWindow;
  }
});

test('HTML-in-Canvas raster scale tracks canvas backing-store ratio to prevent texElementSubImage2D overflow', async () => {
  const { getHtmlInCanvasRasterScale, fitsMaxTexForHtmlInCanvas } = await import('../src/engine/atlasUtils.js');
  const { HtmlSignageAtlas, SIGNAGE_SLOTS } = await import('../src/engine/htmlSignageAtlas.js');
  const prevWindow = globalThis.window;

  withSignageDomGlobals(({ makeEl }) => {
    const subUploads: Array<{ x: number; y: number }> = [];
    const fakeGl = createSignageMockGl({
      withElementUpload: true,
      onTexElementSubImage: (_t, _l, x, y) => subUploads.push({ x: x as number, y: y as number }),
    });
    if (fakeGl._caps) fakeGl._caps.maxTextureSize = 16384;

    // Simulate screening.html: backing canvas 1600x900 styled into 961.5x540.8 CSS box at DPR=1
    const canvas = makeEl('canvas');
    canvas.width = 1600;
    canvas.height = 900;
    (canvas as unknown as { getBoundingClientRect: () => { width: number; height: number } }).getBoundingClientRect =
      () => ({ width: 961.5, height: 540.84375 });
    canvas.requestPaint = () => {};
    (fakeGl as unknown as { canvas: unknown }).canvas = canvas;

    try {
      globalThis.window = { devicePixelRatio: 1 } as unknown as Window & typeof globalThis;
      const scale = getHtmlInCanvasRasterScale(fakeGl);
      assert.ok(Math.abs(scale - 1600 / 961.5) < 1e-4, `expected ~1.664 raster scale, got ${scale}`);
      assert.equal(fitsMaxTexForHtmlInCanvas(fakeGl, 2048), true);

      const atlas = new HtmlSignageAtlas(fakeGl, canvas as unknown as HTMLCanvasElement);
      const atlasInternal = atlas as unknown as {
        _texWidth: number;
        _texHeight: number;
        _tileEls: Array<{ el: unknown }>;
      };
      const expectedWidth = Math.ceil(2048 * scale);
      assert.equal(
        atlasInternal._texWidth,
        expectedWidth,
        'atlas backing texture must accommodate canvas raster scale'
      );
      assert.equal(atlasInternal._texHeight, Math.ceil(2048 * scale));

      // Narrow 768x900 viewport at DPR=2 (1600/721.9 ≈ 2.216 > DPR=2) must grow texture and clamp slot offsets inside bounds
      globalThis.window.devicePixelRatio = 2;
      (canvas as unknown as { getBoundingClientRect: () => { width: number; height: number } }).getBoundingClientRect =
        () => ({ width: 721.9, height: 406.06875 });
      canvas.dispatchPaint();
      const narrowScale = 1600 / 721.9;
      assert.equal(atlasInternal._texWidth, Math.ceil(2048 * narrowScale));
      assert.equal(atlasInternal._texHeight, Math.ceil(2048 * narrowScale));

      subUploads.length = 0;
      const lastIdx = SIGNAGE_SLOTS.length - 1;
      canvas.dispatchPaint({ changedElements: [atlasInternal._tileEls[lastIdx].el] });
      assert.equal(subUploads.length, 1);
      const slot = SIGNAGE_SLOTS[lastIdx];
      const scaledW = Math.ceil(slot.w * narrowScale);
      const scaledH = Math.ceil(slot.h * narrowScale);
      assert.ok(
        subUploads[0].x >= 0 && subUploads[0].x + scaledW <= atlasInternal._texWidth,
        `sub-upload X (${subUploads[0].x} + ${scaledW}) overflowed texWidth ${atlasInternal._texWidth}`
      );
      assert.ok(
        subUploads[0].y >= 0 && subUploads[0].y + scaledH <= atlasInternal._texHeight,
        `sub-upload Y (${subUploads[0].y} + ${scaledH}) overflowed texHeight ${atlasInternal._texHeight}`
      );
    } finally {
      globalThis.window = prevWindow;
    }
  });
});

test('#221: 3D colorblind palette & cache invalidation, reduced-motion impact frames, motion/barrel/vet/artillery/brownout & steady camera', async () => {
  const { COLORBLIND_TEAM_PRESETS, getPalette, getSemanticPalette, getActiveColorblindMode, setActiveColorblindMode } =
    await import('../src/assets/palette.js');
  const { lightingMethods } = await import('../src/engine/render/lighting.js');
  const { collectVisibleSignageQuads } = await import('../src/engine/render/signagePass.js');
  const { Wave2Renderer } = await import('../src/engine/wave2Renderer.js');
  const { entityPassMethods } = await import('../src/engine/render/entityPass.js');
  const { fxPassMethods } = await import('../src/engine/render/fxPass.js');
  const { RTSCamera } = await import('../src/engine/camera.js');
  const { InputController } = await import('../src/game/input.js');
  const { Mat4 } = await import('../src/engine/math.js');
  const fs = await import('node:fs');

  const prevCb = getActiveColorblindMode();
  try {
    // Tritanopia Team 0/1 remain distinct from enemyHex and clear of semantic colors (CIE76 DE >= 22)
    assert.equal(COLORBLIND_TEAM_PRESETS.tritanopia[0].hex, '#d55e00');
    assert.equal(COLORBLIND_TEAM_PRESETS.tritanopia[1].hex, '#9a5cff');

    setActiveColorblindMode('normal');
    assert.deepEqual(getPalette().fx.selectGreen, [0.5450980392156862, 1, 0.32941176470588235]);
    const sim2p = {
      _influenceVersion: 1,
      players: [{ team: 0 }, { team: 1 }],
      teams: [
        { team: 0, faction: 'ironbloom' },
        { team: 1, faction: 'synchro' },
      ],
    };
    const normCtx = { isTwoPlayerDistinct: true };
    const getTeam0BillboardTint = () =>
      collectVisibleSignageQuads({
        staticProps: [{ id: 1, type: 'holoBillboard', x: 20, z: 20, team: 0 }] as unknown as Parameters<
          typeof collectVisibleSignageQuads
        >[0]['staticProps'],
        sim: sim2p as unknown as Parameters<typeof collectVisibleSignageQuads>[0]['sim'],
        ignoreFog: true,
        camTargetX: 20,
        camTargetZ: 20,
      })[0].tint;
    type TeamColorsCtx = ThisParameterType<typeof lightingMethods._getEntityTeamColors>;
    type TeamColorsSim = Parameters<typeof lightingMethods._getEntityTeamColors>[0];
    const normalTeam0 = lightingMethods._getEntityTeamColors.call(
      normCtx as unknown as TeamColorsCtx,
      sim2p as unknown as TeamColorsSim,
      { team: 0 }
    );
    const normalSignageTint0 = getTeam0BillboardTint();

    setActiveColorblindMode('tritanopia');
    assert.deepEqual(getPalette().fx.selectGreen, getSemanticPalette('tritanopia').validRgb);
    const triTeam0 = lightingMethods._getEntityTeamColors.call(
      normCtx as unknown as TeamColorsCtx,
      sim2p as unknown as TeamColorsSim,
      { team: 0 }
    );
    const triSignageTint0 = getTeam0BillboardTint();
    assert.notDeepEqual([...triTeam0.primary], [...normalTeam0.primary], 'team cache invalidates on colorblind change');
    assert.notDeepEqual(
      triSignageTint0,
      normalSignageTint0,
      'signage tint invalidates & disables normal-only isTwoPlayerDistinct override'
    );
  } finally {
    setActiveColorblindMode(prevCb);
  }

  // main.ts passes real reducedMotion to triggerRenderImpactFrame and calls setImpactFrameReducedMotion
  const mainSrc = fs.readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(mainSrc, /setImpactFrameReducedMotion\(renderer,/);
  assert.doesNotMatch(mainSrc, /triggerRenderImpactFrame\([^\n]*,\s*false\s*\)/);

  // Wave2Renderer derives velocity from tick-stepped position deltas without dropping across sub-tick frames
  const w2 = Object.assign(Object.create(Wave2Renderer.prototype), {
    _lastTime: 0,
    _emitAccum: 0,
    _sparkAccum: 0,
    _tracks: [],
    _trackCursor: 0,
    _particles: [],
    _particleCursor: 0,
    _seenUnitIds: new Set(),
    _unitMotion: new Map<number, { vx: number; vz: number }>(),
    _wakePoints: new Float32Array(24 * 4),
    _wakeCount: 0,
    _syncMapCaches() {},
    _sampleHeight: () => 0,
    _getBiomeAt: () => 0,
    _isFriendlyTeam: () => true,
    _isVisible: () => true,
    _stampTrack() {},
  }) as InstanceType<typeof Wave2Renderer> & { _unitMotion: Map<number, { vx: number; vz: number }> };
  const unit = { id: 1, type: 'tank', x: 10, z: 10, yaw: 0, team: 0, hp: 100 };
  type W2Sim = Parameters<InstanceType<typeof Wave2Renderer>['update']>[0];
  w2.update({ tick: 10, units: [unit] } as unknown as W2Sim, 0.5, 0.016);
  unit.x = 10.25; // moved 5 units/sec over 1 tick (0.05s)
  w2.update({ tick: 11, units: [unit] } as unknown as W2Sim, 0.516, 0.016);
  assert.ok(Math.abs((w2._unitMotion.get(1)?.vx ?? 0) - 5.0) < 1e-4, 'derives vx from tick delta');
  w2.update({ tick: 11, units: [unit] } as unknown as W2Sim, 0.532, 0.016);
  assert.ok(Math.abs((w2._unitMotion.get(1)?.vx ?? 0) - 5.0) < 1e-4, 'preserves vx across sub-tick render frame');

  // Parent torso walk-bob + chassis pitch propagate to child barrel
  const childOut = Mat4.create();
  const dummyEntity = {
    id: 2,
    type: 'droid',
    yaw: 0,
    turretYaw: 0.4,
    walkPhase: Math.PI * 0.5,
    moving: true,
    chassisPitch: 0.1,
  };
  const parentTorso = { role: 'torso', pivot: [0, 1.0, 0] };
  const childBarrel = {
    role: 'barrel',
    parent: 'torso',
    _parentPart: parentTorso,
    pivot: [0, 0.2, 0.5],
  };
  const epCtx = {
    _tmpMatA: Mat4.create(),
    _tmpMatB: Mat4.create(),
    _tmpMatC: Mat4.create(),
    _localPartMat: Mat4.create(),
    _modelMat: Mat4.create(),
    _computePartMatrix: entityPassMethods._computePartMatrix,
    _shouldSkipPart: () => false,
    wave2Renderer: null,
  };
  const item: {
    entity: typeof dummyEntity;
    isBuilding: boolean;
    wx: number;
    wy: number;
    wz: number;
    yaw: number;
    pitch: number;
    roll: number;
    sx: number;
    sy: number;
    sz: number;
    model: { parts: unknown[] };
    _partMats?: Float32Array[];
  } = {
    entity: dummyEntity,
    isBuilding: false,
    wx: 0,
    wy: 0,
    wz: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    model: { parts: [parentTorso, childBarrel] },
  };
  entityPassMethods._ensurePartMats.call(
    epCtx as unknown as ThisParameterType<typeof entityPassMethods._ensurePartMats>,
    item as unknown as Parameters<typeof entityPassMethods._ensurePartMats>[0],
    0.25,
    null
  );
  assert.ok(item._partMats);
  const worldY = item._partMats[1][13];
  assert.ok(worldY > 1.25, `child barrel should inherit torso walk-bob (y=${worldY})`);
  assert.ok(Math.abs(childOut[0]) >= 0);

  // Artillery reticle draws inside visible fog even when shell position is fogged
  const pushedQuads: string[] = [];
  fxPassMethods._pushProjectilesFx.call(
    {
      _isWorldVisible: (_sim: unknown, x: number) => x > 50,
      sampleTerrainHeight: () => 0,
      _pushBillboardQuad: () => pushedQuads.push('shell'),
      _pushFxQuadRaw: () => pushedQuads.push('reticle'),
      _pushGroundLine: () => {},
    } as unknown as ThisParameterType<typeof fxPassMethods._pushProjectilesFx>,
    {
      projectiles: [{ kind: 'mortar', x: 10, z: 10, tx: 80, tz: 80, progress: 0.5, duration: 0.8 }],
    } as unknown as Parameters<typeof fxPassMethods._pushProjectilesFx>[0],
    {} as unknown as Parameters<typeof fxPassMethods._pushProjectilesFx>[1],
    0.5,
    1.0,
    { minX: 0, maxX: 200, minZ: 0, maxZ: 200 }
  );
  assert.deepEqual(
    pushedQuads,
    ['reticle', 'reticle'],
    'artillery telegraph renders when target visible and shell fogged'
  );

  // Building brownout / poweredOff dims signage emissive cleanly
  const getYardSignageQuads = (lowPower: boolean) =>
    collectVisibleSignageQuads({
      buildings: [{ id: 1, type: 'yard', team: 0, x: 20, z: 20, hp: 500, maxHp: 500 }],
      sim: { teams: [{ lowPower }] } as unknown as Parameters<typeof collectVisibleSignageQuads>[0]['sim'],
      ignoreFog: true,
      camTargetX: 20,
      camTargetZ: 20,
    });
  const litQuads = getYardSignageQuads(false);
  const brownoutQuads = getYardSignageQuads(true);
  assert.ok(litQuads.length > 0 && brownoutQuads[0].emissive < litQuads[0].emissive * 0.65);

  // Camera screenToWorld and frustum quad ignore transient shake (steadyInvViewProj)
  const cam = new RTSCamera({ reducedMotion: false });
  const beforePick = cam.screenToWorld(320, 180, 1280, 720);
  const beforeQuad = cam.getFrustumGroundQuad().map((p) => [...p]);
  cam.addShake(1.0);
  cam.update(0.016);
  assert.notDeepEqual([...cam.invViewProj], [...cam.steadyInvViewProj], 'invViewProj includes shake');
  const shakenPick = cam.screenToWorld(320, 180, 1280, 720);
  const shakenQuad = cam.getFrustumGroundQuad();
  assert.ok(beforePick && shakenPick);
  assert.ok(Math.hypot(shakenPick[0] - beforePick[0], shakenPick[2] - beforePick[2]) < 1e-4);
  assert.ok(Math.hypot(shakenQuad[0][0] - beforeQuad[0][0], shakenQuad[0][1] - beforeQuad[0][1]) < 1e-4);

  // Pan speed scales inversely with viewport height & sin(pitch)
  const panned: Array<[number, number]> = [];
  const fakeInput = {
    canvas: { clientHeight: 720 },
    camera: { height: 48, panBy: (dx: number, dz: number) => panned.push([dx, dz]) },
  };
  const panByScreenDelta = (
    InputController.prototype as unknown as { _panByScreenDelta: (dx: number, dy: number) => void }
  )._panByScreenDelta;
  panByScreenDelta.call(fakeInput, 100, 100);
  fakeInput.canvas.clientHeight = 1440;
  panByScreenDelta.call(fakeInput, 100, 100);
  assert.ok(Math.abs(panned[0][0] / panned[1][0] - 2.0) < 1e-5, 'pan scales inversely with viewportH');
  assert.ok(Math.abs(panned[0][1]) > Math.abs(panned[0][0]), 'vertical drag accounts for pitch foreshortening');
});

test('repair depot drones: weave in transit, weld sparks, multicolor beam, perf and reduced-motion gates', async () => {
  const {
    REPAIR_BEAM_COLORS: C,
    WEAVE_MAX_AMPLITUDE,
    createRepairDroneFlightState,
    stepRepairDroneFlight,
    repairWeldSpark,
    pushDepotRepairDroneFx,
  } = await import('../src/engine/render/repairDroneFx.js');
  const { fxDronesAndTrafficMethods } = await import('../src/engine/render/fxDronesAndTraffic.js');
  const { setImpactFrameReducedMotion } = await import('../src/engine/render/postProcess.js');
  const SIM_DT = 1 / 20;

  // 1. Weave: rises while the drone flies at transit speed, settles while it hovers, freezes when sim time stalls
  const flight = createRepairDroneFlightState(0, 1, 0);
  let x = 0;
  let simTime = 0;
  let maxLateral = 0;
  for (let tick = 0; tick < 40; tick++) {
    const prevX = x;
    x += 18 * SIM_DT;
    for (let f = 1; f <= 3; f++) {
      simTime = tick * SIM_DT + (f / 3) * SIM_DT;
      stepRepairDroneFlight(flight, {
        x,
        z: 0,
        prevX,
        prevZ: 0,
        simDt: SIM_DT,
        simTime,
        seed: 0.3,
      });
      maxLateral = Math.max(maxLateral, Math.abs(flight.lateral));
    }
  }
  assert.ok(flight.amp > WEAVE_MAX_AMPLITUDE * 0.85, `weave amplitude in transit ${flight.amp}`);
  assert.ok(maxLateral > 0.5, `drone swings sideways in transit (${maxLateral})`);
  assert.ok(Math.abs(flight.bank) > 0.01, 'drone banks into the weave');

  const frozen = { lateral: flight.lateral, travel: flight.travel, amp: flight.amp };
  for (let f = 0; f < 10; f++) {
    stepRepairDroneFlight(flight, {
      x: x + 1,
      z: 0,
      prevX: x,
      prevZ: 0,
      simDt: SIM_DT,
      simTime,
      seed: 0.3,
    });
  }
  assert.deepEqual(
    { lateral: flight.lateral, travel: flight.travel, amp: flight.amp },
    frozen,
    'no sim time passing (pause, seek) leaves the weave where it is'
  );

  for (let tick = 0; tick < 60; tick++) {
    simTime += SIM_DT;
    stepRepairDroneFlight(flight, {
      x,
      z: 0,
      prevX: x,
      prevZ: 0,
      simDt: SIM_DT,
      simTime,
      seed: 0.3,
    });
  }
  assert.ok(flight.amp < 0.05 && Math.abs(flight.lateral) < 0.05, `weave settles while hovering (${flight.amp})`);

  // 2. Weld sparks leave the weld spot, rise, then fall under gravity
  const spark = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0 };
  for (let i = 0; i < 8; i++) {
    let best: typeof spark | null = null;
    let peakY = -Infinity;
    let lastY = 0;
    let lastAge = -1;
    let fullCycles = 0;
    let wholeCycle = false;
    for (let t = 0; t < 1.2; t += 0.004) {
      repairWeldSpark(i, t, 1.7, spark);
      if (spark.age < lastAge) {
        // A new spark cycle started; judge the one that just ended (the first one was cut short by t = 0)
        if (wholeCycle) {
          assert.ok(lastY < peakY - 0.05, `spark ${i} falls after its peak`);
          fullCycles++;
        }
        wholeCycle = true;
        peakY = -Infinity;
      }
      peakY = Math.max(peakY, spark.y);
      lastY = spark.y;
      lastAge = spark.age;
      if (!best || spark.age < best.age) best = { ...spark };
    }
    assert.ok(fullCycles >= 1, `spark ${i} loops`);
    assert.ok(best);
    assert.ok(best.age < 0.02, 'sampled near spark birth');
    assert.ok(Math.hypot(best.x, best.y, best.z) < 0.05, `spark ${i} starts at the weld spot`);
    assert.ok(best.vy > 0, 'sparks leave upward before falling');
  }

  // 3. Drawing with a mock renderer: colors, perf scaling and reduced motion
  interface RecordedDroneCall {
    kind: 'billboard' | 'beam' | 'flat';
    cx?: number;
    cy?: number;
    cz?: number;
    hw?: number;
    col: number[];
    emissive: number;
    alpha?: number;
    mode: number;
    wa?: number;
    wb?: number;
  }
  const record = () => {
    const calls: RecordedDroneCall[] = [];
    return {
      calls,
      _pushBillboardQuad: (
        cx: number,
        cy: number,
        cz: number,
        hw: number,
        _hh: number,
        _cam: unknown,
        col: ArrayLike<number>,
        emissive: number,
        alpha: number,
        mode?: number
      ) =>
        calls.push({
          kind: 'billboard',
          cx,
          cy,
          cz,
          hw,
          col: Array.from(col),
          emissive,
          alpha,
          mode: mode ?? 0,
        }),
      _pushTaperedBeam: (
        _ax: number,
        _ay: number,
        _az: number,
        _bx: number,
        _by: number,
        _bz: number,
        wa: number,
        wb: number,
        _cam: unknown,
        col: ArrayLike<number>,
        emissive: number,
        alpha: number,
        mode?: number
      ) => calls.push({ kind: 'beam', col: Array.from(col), emissive, alpha, mode: mode ?? 0, wa, wb }),
      _pushFxQuadRaw: (...a: number[]) =>
        calls.push({ kind: 'flat', col: [a[12], a[13], a[14]], emissive: a[15], mode: a[17] }),
    };
  };
  const near = (a: readonly number[], b: readonly number[], tol = 0.08) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < tol;
  const welding = (overrides: Record<string, unknown> = {}) => ({
    id: 0,
    x: 10,
    y: 3,
    z: 10,
    groundY: 0,
    phase: 'repairing',
    hitFlash: 0,
    beamActive: true,
    beamX: 11,
    beamY: 0.8,
    beamZ: 11,
    weldGroundY: 0,
    flight: createRepairDroneFlightState(0),
    ...overrides,
  });
  const draw = (opts: Record<string, unknown>, d = welding(), time = 0.03) => {
    const ctx = record();
    pushDepotRepairDroneFx(
      ctx as unknown as Parameters<typeof pushDepotRepairDroneFx>[0],
      {} as unknown as Parameters<typeof pushDepotRepairDroneFx>[1],
      time,
      d as unknown as Parameters<typeof pushDepotRepairDroneFx>[3],
      { coreColor: [0.2, 0.8, 1.0], ...opts } as unknown as Parameters<typeof pushDepotRepairDroneFx>[4]
    );
    return ctx.calls;
  };

  const full = draw({ particleScale: 1, reducedMotion: false });
  const beamColors = full.filter((c) => c.kind === 'beam').map((c) => c.col);
  for (const [name, col] of Object.entries({
    cyan: C.strandAStart,
    emerald: C.strandAEnd,
    magenta: C.strandBStart,
    gold: C.strandBEnd,
  })) {
    assert.ok(
      beamColors.some((c) => near(c, col)),
      `welding beam carries the ${name} strand`
    );
  }
  assert.ok(
    full.some((c) => c.kind === 'beam' && c.mode === 17),
    'nanite cone (fxOverlay mode 17) under the strands'
  );
  assert.ok(
    full.some((c) => c.kind === 'beam' && c.emissive === 2.8 && c.mode === 0),
    'weld sparks streak off the hull'
  );
  assert.ok(
    full.some((c) => c.kind === 'billboard' && near(c.col, C.strobe, 1e-6)),
    'tail strobe blinks at the start of its cycle'
  );

  const low = draw({ particleScale: 0.3, reducedMotion: false });
  assert.ok(low.length < full.length, `fewer pushes under perf relief (${low.length} vs ${full.length})`);
  assert.ok(low.length > 20, 'the drone and its beam still draw under perf relief');

  const calm = draw({ particleScale: 1, reducedMotion: true });
  assert.ok(!calm.some((c) => c.kind === 'beam' && c.emissive === 2.8), 'no sparks under reduced motion');
  assert.ok(!calm.some((c) => near(c.col, C.strobe, 1e-6)), 'no strobe under reduced motion');
  assert.ok(
    calm.some((c) => c.kind === 'beam' && near(c.col, C.strandBEnd)),
    'the beam itself still draws under reduced motion'
  );

  // Chassis (ink oval, half-size 0.21) sits on the weave, or on the plain sim path under reduced motion
  const chassisAt = (calls: RecordedDroneCall[]) =>
    calls.find((c) => c.kind === 'billboard' && c.mode === 5 && c.hw === 0.21);
  const swinging = createRepairDroneFlightState(0, 1, 0);
  swinging.lateral = 0.6;
  swinging.lift = 0.2;
  const woven = chassisAt(draw({ particleScale: 1, reducedMotion: false }, welding({ flight: swinging })));
  assert.ok(woven && woven.cx !== undefined && woven.cz !== undefined);
  assert.ok(Math.hypot(woven.cx - 10, woven.cz - 10) > 0.5, 'weave moves the drone off the sim path');
  const plain = chassisAt(draw({ particleScale: 1, reducedMotion: true }, welding({ flight: swinging })));
  assert.ok(plain);
  assert.deepEqual([plain.cx, plain.cy, plain.cz], [10, 3, 10], 'no weave, lift or bob under reduced motion');

  const idle = draw({ particleScale: 1, reducedMotion: false }, welding({ beamActive: false }));
  assert.ok(!idle.some((c) => c.mode === 17), 'no beam when not welding');

  // 4. Light trail: age-limited at any frame rate, off under reduced motion and heavy perf relief
  const travelling = welding({ beamActive: false, phase: 'outbound' });
  travelling.flight.amp = WEAVE_MAX_AMPLITUDE;
  let trailPushes = 0;
  for (let f = 0; f <= 60; f++) {
    const t = 1 + f / 60;
    travelling.x = 10 + f * 0.3;
    const calls = draw({ particleScale: 1, reducedMotion: false }, travelling, t);
    trailPushes = calls.filter((c) => c.kind === 'beam' && c.emissive === 1.0 && c.mode === 1).length;
    for (let k = 3; k < travelling.flight.trail.length; k += 4) {
      assert.ok(t - travelling.flight.trail[k] <= 0.31, 'trail points drop off after their max age');
    }
  }
  assert.ok(trailPushes >= 4, `trail draws while travelling (${trailPushes} segments)`);
  const rmTrail = draw({ particleScale: 1, reducedMotion: true }, travelling, 3);
  assert.equal(rmTrail.filter((c) => c.kind === 'beam' && c.mode === 1).length, 0, 'no trail under reduced motion');
  assert.equal(travelling.flight.trail.length, 0, 'reduced motion clears the trail');

  // 5. Renderer wiring: depot drones draw through the new pass and their render state is forgotten once gone
  const ctx = {
    ...record(),
    perfRelief: { particleScale: 1 },
    sampleTerrainHeight: () => 0,
    _isFriendlyTeam: () => true,
    _isWorldVisible: () => true,
    _getFactionFxPalette: () => ({ core: [1, 0.5, 0.2] }),
  };
  const drone = {
    id: 7,
    team: 0,
    x: 20,
    y: 3,
    z: 20,
    prevX: 19.1,
    prevY: 3,
    prevZ: 20,
    hp: 40,
    phase: 'repairing',
    beamActive: true,
    beamX: 21,
    beamY: 0.8,
    beamZ: 21,
  };
  const sim = {
    time: 5,
    teams: [{ faction: 'ironbloom' }],
    repairDrones: [drone],
    buildings: [],
    units: [],
  };
  const bounds = { minX: 0, maxX: 100, minZ: 0, maxZ: 100 };
  type RepairDroneCtx = ThisParameterType<typeof fxDronesAndTrafficMethods._pushRepairDroneFx>;
  type RepairDroneSim = Parameters<typeof fxDronesAndTrafficMethods._pushRepairDroneFx>[0];
  type RepairDroneCam = Parameters<typeof fxDronesAndTrafficMethods._pushRepairDroneFx>[1];
  fxDronesAndTrafficMethods._pushRepairDroneFx.call(
    ctx as unknown as RepairDroneCtx,
    sim as unknown as RepairDroneSim,
    {} as unknown as RepairDroneCam,
    5,
    0.5,
    bounds
  );
  const drawn = ctx.calls.length;
  assert.ok(
    ctx.calls.some((c) => c.mode === 17),
    'depot drone draws the nanite beam'
  );
  assert.ok(
    ctx.calls.some((c) => c.kind === 'beam' && near(c.col, C.strandBEnd)),
    'depot drone draws the gold strand'
  );
  setImpactFrameReducedMotion(ctx as unknown as Parameters<typeof setImpactFrameReducedMotion>[0], true);
  ctx.calls.length = 0;
  fxDronesAndTrafficMethods._pushRepairDroneFx.call(
    ctx as unknown as RepairDroneCtx,
    sim as unknown as RepairDroneSim,
    {} as unknown as RepairDroneCam,
    5.1,
    0.5,
    bounds
  );
  assert.ok(
    !ctx.calls.some((c) => c.kind === 'beam' && c.emissive === 2.8),
    'renderer reduced motion reaches the drones'
  );
  assert.ok(ctx.calls.length < drawn, 'reduced motion draws less');
  sim.repairDrones = [];
  ctx.calls.length = 0;
  fxDronesAndTrafficMethods._pushRepairDroneFx.call(
    ctx as unknown as RepairDroneCtx,
    sim as unknown as RepairDroneSim,
    {} as unknown as RepairDroneCam,
    9,
    0.5,
    bounds
  );
  assert.equal(ctx.calls.length, 0, 'no drones, nothing drawn');
});

test('Sat-Scan shares the fog tile centre, rounds ion-storm range and gates live contacts', async () => {
  const { satScanField } = await import('../src/engine/render/satScan.js');
  const { fxPrimitivesMethods } = await import('../src/engine/render/fxPrimitives.js');
  const { TILE_SIZE } = await import('../src/engine/math.js');
  const zone = { x: 80.1, z: 40.3, tx: 40, tz: 20, radiusTiles: 13, life: 11.5, maxLife: 12, team: 0 };
  const field = satScanField(zone, 2, true, false);
  assert.equal(field.x, 40.5 * TILE_SIZE);
  assert.equal(field.z, 20.5 * TILE_SIZE);
  assert.equal(field.radius, 7 * TILE_SIZE);
  assert.equal(field.age, 0.5);
  assert.equal(satScanField(zone, 2, false, false).radius, 13 * TILE_SIZE);
  assert.deepEqual(satScanField(zone, 2, false, true), satScanField(zone, 200, false, true));
  const drawn: number[] = [];
  const cam = await cameraOver(field.x, field.z);
  const renderer = Object.assign({}, fxPrimitivesMethods, {
    _isFriendlyTeam: (_sim: unknown, team: number) => team === 0,
    _isWorldVisible: (_sim: unknown, x: number) => x !== field.x + 2,
    sampleTerrainHeight: () => 0,
    _pushFxQuadRaw: (...args: number[]) => drawn.push(args[17]),
    _pushBillboardQuad: (...args: unknown[]) => drawn.push(Number(args[9])),
    _pushOrbitalLaunchAndBurnupFx: () => {},
  }) as unknown as RendererContext;
  const units = [1, 2, 3, 50].map((dx) => ({
    id: dx,
    team: 1,
    hp: 100,
    x: field.x + dx,
    z: field.z,
    cloaked: dx === 3,
  }));
  renderer._pushRadarContactPings({ localTeam: 0, units }, field.x, field.z, field.radius, 0, cam);
  assert.deepEqual(drawn, [1, 46], 'Only the visible, non-cloaked enemy in range pings');
  drawn.length = 0;
  const sim = { localTeam: 0, reconZones: [zone, { ...zone, team: 1 }, { ...zone, life: 0 }] };
  renderer._pushTacticalMarkersFx(sim, cam, null, 2);
  assert.deepEqual(drawn, [7, 49, 1, 46], 'One allied acquisition pulse, no enemy or expired zones');
  drawn.length = 0;
  renderer._pushTacticalMarkersFx(sim, cam, { reducedMotion: true }, 2);
  assert.deepEqual(drawn, [7], 'Reduced motion holds the scan and suppresses the downlink');
});
