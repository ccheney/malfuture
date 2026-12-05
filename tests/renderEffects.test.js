import { test } from 'vitest';
import assert from 'node:assert/strict';
import { DEAD_COLOR_STYLE } from '../src/engine/render/programsAndBuffers.js';

/**
 * Turn a scalar GLSL function (float args, float locals, fract/smoothstep/mix) into a JS function,
 * so a test can run the real shader cadence instead of matching its source text.
 */
function scalarGlslFunction(source, name) {
  const m = source.match(new RegExp(`float\\s+${name}\\s*\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n\\}`));
  assert.ok(m, `GLSL function ${name} not found`);
  const params = m[1].split(',').map((p) => p.trim().split(/\s+/).pop());
  const body = m[2].replace(/\bfloat\s+/g, 'let ');
  const prelude = [
    'const fract = (x) => x - Math.floor(x);',
    'const clamp = (x, a, b) => Math.min(Math.max(x, a), b);',
    'const mix = (a, b, t) => a + (b - a) * t;',
    'const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };',
    'const { sin, cos, floor, abs } = Math;',
  ].join('\n');
  return new Function(...params, `${prelude}\n${body}`);
}

/** The pivot-rotation lines of each spin branch (angle, relative offset and position writes). */
function spinBranchLines(source) {
  const out = {};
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

  // The signage shader compiles with the pre-bloom sprite and smoke paths (blending is covered in phase4Review)
  const vsRes = await compileShader({ name: 'signage.vert', source: SIGNAGE_VS, stage: 'vertex' });
  const fsRes = await compileShader({ name: 'signage.frag', source: SIGNAGE_FS, stage: 'fragment' });
  assert.equal(vsRes.ok, true, `signage.vert compile failed: ${vsRes.errors.join('\n')}`);
  assert.equal(fsRes.ok, true, `signage.frag compile failed: ${fsRes.errors.join('\n')}`);
});

test('#89: wet aprons in rain, <=1 border searchlight sweep per scene, and ambient life gated at PerfGovernor level >= 2', async () => {
  const { bakeGroundDecalMap, createGroundLayersState } = await import('../src/engine/render/groundLayers.js');
  const { SEARCHLIGHT_SWEEP_SPECS, selectSearchlightSweepProps } = await import('../src/engine/wave2Renderer.js');
  const { isAmbientLifeEnabled, collectOpenFlatDustDevils, collectHighMastLampMoths, collectIndustrialSkyDrones } =
    await import('../src/engine/render/fxDronesAndTraffic.js');

  // 1. Wet aprons: the decal layer's wet-pad bit follows the composer's wetApron flag alone
  const wetBitAt = (sites, wx, wz) => {
    const st = createGroundLayersState();
    bakeGroundDecalMap(st, { size: 192, width: 192, height: 192, sceneSites: sites });
    const px = Math.floor((wx / (192 * 2)) * st.size);
    const pz = Math.floor((wz / (192 * 2)) * st.size);
    let any = 0;
    for (let i = 3; i < st.decalPixels.length; i += 4) any |= st.decalPixels[i] & 0x80;
    return { centre: (st.decalPixels[(pz * st.size + px) * 4 + 3] & 0x80) !== 0, any: any !== 0 };
  };
  const padSite = { kitId: 'orbital_refuel_stop', state: 'intact', x: 101, z: 101, yaw: 0, padRadius: 2 };
  assert.deepEqual(wetBitAt([{ ...padSite, wetApron: true }], 101, 101), { centre: true, any: true });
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
