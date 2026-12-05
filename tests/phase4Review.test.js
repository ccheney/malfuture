// Review fixes for Phase 4 (#82 to #92, #113). Hand-made inputs only, no generated maps.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  SCENERY_LIGHT_PRIORITY,
  buildLitPropIndex,
  collectSceneKitHeroLights,
  lightingMethods,
  resolveSceneSiteFrame,
} from '../src/engine/render/lighting.js';
import { DEAD_COLOR_STYLE, MAX_POINT_LIGHTS } from '../src/engine/render/programsAndBuffers.js';
import { emitKitEmitters } from '../src/game/map/sceneComposer.js';
import {
  bakeGroundHeightField,
  bakeGroundLightMap,
  createGroundLayersState,
  syncGroundHeightFieldBuildings,
  syncGroundLightFogAndDestruction,
} from '../src/engine/render/groundLayers.js';

const MAP_TILES = 192;
const TILE = 2;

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

function acceptedLights(renderer) {
  const out = [];
  for (let i = 0; i < renderer._pointLightCount; i++) {
    out.push(Array.from(renderer._pointLightPosRad.slice(i * 4, i * 4 + 4)));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// #84: prop light pick, hero priority
// ---------------------------------------------------------------------------------------------

test('#84: a still camera accepts the same prop lights on consecutive frames', () => {
  // 4,000 props, one lit lamp in 40, spread over the map: the old rotating scan saw a
  // different slice of these on every frame.
  const props = [];
  for (let i = 0; i < 4000; i++) {
    const lit = i % 40 === 0;
    props.push({
      type: lit ? 'streetLamp' : 'rockCluster',
      x: 20 + ((i * 37) % 340),
      y: 0,
      z: 20 + ((i * 53) % 340),
      colorStyle: 0,
    });
  }
  const renderer = makeFakeLightingRenderer({ staticProps: props });
  const sim = { map: { ambientEmitters: [] }, propsVersion: 1 };
  const cam = { targetX: 180, targetZ: 180 };
  lightingMethods._gatherPointLights.call(renderer, sim, cam);
  const first = acceptedLights(renderer);
  assert.ok(first.length > 0, 'Expected some street lamps in range');
  for (let frame = 0; frame < 12; frame++) {
    lightingMethods._gatherPointLights.call(renderer, sim, cam);
    assert.deepEqual(acceptedLights(renderer), first, `Frame ${frame + 1} picked a different set of lamps`);
  }
  // The nearest lamps are the ones accepted.
  const lamps = props.filter((p) => p.type === 'streetLamp');
  const nearest = lamps
    .map((p) => ({ p, d2: (p.x - cam.targetX) ** 2 + (p.z - cam.targetZ) ** 2 }))
    .sort((a, b) => a.d2 - b.d2)[0].p;
  assert.ok(
    first.some(([x, , z]) => x === nearest.x && z === nearest.z),
    'The nearest lamp to the camera must be lit'
  );
});

test('#84: the lit-prop index lists lamp types only and is rebuilt when propsVersion changes', () => {
  const props = [
    { type: 'rockCluster', x: 0, z: 0 },
    { type: 'streetLamp', x: 10, z: 10 },
    { type: 'rockCluster', x: 0, z: 0 },
    { type: 'streetLamp', x: 12, z: 10, colorStyle: DEAD_COLOR_STYLE },
  ];
  assert.deepEqual(Array.from(buildLitPropIndex(props)), [1, 3]);

  const renderer = makeFakeLightingRenderer({ staticProps: props });
  const sim = { map: {}, propsVersion: 1 };
  lightingMethods._gatherPointLights.call(renderer, sim, { targetX: 10, targetZ: 10 });
  assert.equal(renderer._pointLightCount, 1, 'The dead lamp must not light');
  props[1].state = 'destroyed';
  sim.propsVersion = 2;
  lightingMethods._gatherPointLights.call(renderer, sim, { targetX: 10, targetZ: 10 });
  assert.equal(renderer._pointLightCount, 0, 'A destroyed lamp must go out');
});

test('#84: kit hero lights outrank closer lamps; emitters, tunnels and portals do not', () => {
  const lamps = Array.from({ length: 8 }, (_, i) => ({
    type: 'streetLamp',
    x: 10 + i * 9,
    y: 0,
    z: 10,
    colorStyle: 0,
  }));
  const getKit = (id) =>
    id === 'hero_kit'
      ? {
          lights: [
            { dx: 0, dz: 0, y: 3, color: '#ff8800', radius: 12, intensity: 1, dynamic: true },
            { dx: 0, dz: 6, color: '#ff2200', radius: 10, intensity: 1, dynamic: true },
            { dx: 0, dz: -6, color: '#ffffff', radius: 10, intensity: 1, dynamic: true },
            { dx: 3, dz: 0, color: '#ffffff', radius: 10, intensity: 1 },
          ],
        }
      : null;
  const heroes = collectSceneKitHeroLights(
    [{ kitId: 'hero_kit', state: 'intact', x: 50, z: 40, yaw: 0, propIds: [7] }],
    getKit
  );
  assert.equal(heroes.length, 2, 'A kit gives at most two hero lights, and only dynamic ones');
  assert.equal(
    collectSceneKitHeroLights([{ kitId: 'hero_kit', state: 'abandoned', x: 50, z: 40 }], getKit).length,
    0,
    'Abandoned sites have no hero lights'
  );

  // The real gather path, with a real kit that has a dynamic light (rule objective kits do).
  const renderer = makeFakeLightingRenderer({ perfRelief: { maxEnvLights: 2 }, staticProps: lamps });
  const sim = {
    map: {
      // Emitter and tunnel farther than the nearest lamp but inside range.
      ambientEmitters: [{ x: 40, z: 22, kind: 'flare', intensity: 1.0 }],
      tunnels: [{ ax: 20, az: 6 }],
      sceneSites: [{ kitId: 'rule_substation', rule: 'substation', state: 'intact', x: 44, z: 40, yaw: 0 }],
    },
  };
  lightingMethods._gatherPointLights.call(renderer, sim, { targetX: 12, targetZ: 12 });
  const accepted = acceptedLights(renderer);
  assert.equal(accepted.length, 2);
  assert.deepEqual(
    [accepted[0][0], accepted[0][2]],
    [44, 40],
    'The far kit hero light must take the first slot ahead of the near lamps'
  );
  assert.deepEqual(
    [accepted[1][0], accepted[1][2]],
    [10, 10],
    'The second slot goes by distance: the nearest lamp beats the emitter and the tunnel'
  );
  assert.equal(SCENERY_LIGHT_PRIORITY.HERO > SCENERY_LIGHT_PRIORITY.SCENERY, true);
});

test('#84: a hero light goes out with its site nucleus prop', () => {
  const nucleus = { id: 41, type: 'rockCluster', x: 60, y: 0, z: 44, colorStyle: 0 };
  const renderer = makeFakeLightingRenderer({ staticProps: [nucleus] });
  const sim = {
    map: {
      sceneSites: [
        {
          kitId: 'rule_substation',
          rule: 'substation',
          state: 'intact',
          x: 60,
          z: 44,
          yaw: 0,
          propIds: [41],
        },
      ],
    },
  };
  lightingMethods._gatherPointLights.call(renderer, sim, { targetX: 60, targetZ: 44 });
  assert.equal(renderer._pointLightCount, 1);
  nucleus.state = 'destroyed';
  lightingMethods._gatherPointLights.call(renderer, sim, { targetX: 60, targetZ: 44 });
  assert.equal(renderer._pointLightCount, 0);
});

// ---------------------------------------------------------------------------------------------
// Kit frame: rule kits snap and mirror; the bake and the hero lights use the composer's frame
// ---------------------------------------------------------------------------------------------

test('Scene site frame matches the composer: placed kits face the yaw, rule kits snap and mirror', () => {
  const placed = resolveSceneSiteFrame({ yaw: Math.PI / 2 });
  assert.ok(Math.abs(placed.fx - 1) < 1e-9 && Math.abs(placed.fz) < 1e-9);
  assert.ok(Math.abs(placed.rx - 0) < 1e-9 && Math.abs(placed.rz - 1) < 1e-9, 'Placed kits: right = (-fz, fx)');

  const ruleZ = resolveSceneSiteFrame({ yaw: 0, rule: 'relay' });
  assert.deepEqual(ruleZ, { fx: 0, fz: 1, rx: 1, rz: -0 });
  const ruleX = resolveSceneSiteFrame({ yaw: Math.PI / 2, rule: 'relay' });
  assert.deepEqual(ruleX, { fx: 1, fz: 0, rx: 0, rz: -1 });
  // A rule anchor yaw outside (1.0, 2.2) snaps to the z axis, whatever its value.
  assert.deepEqual(resolveSceneSiteFrame({ yaw: 2.6, rule: 'relay' }), ruleZ);

  // A rule kit light at dx = 2 lands two tiles along the mirrored right vector, not on the anchor.
  const kit = { lights: [{ dx: 2, dz: 0, color: '#ffffff', radius: 8, intensity: 1, dynamic: true }] };
  const [hl] = collectSceneKitHeroLights([{ kitId: 'k', rule: 'relay', x: 100, z: 100, yaw: 0 }], () => kit);
  assert.deepEqual([hl.x, hl.z], [100 + 2 * TILE, 100]);

  // The light map bake places the same light in the same texel.
  const state = createGroundLayersState();
  bakeGroundLightMap(state, {
    size: MAP_TILES,
    sceneSites: [{ kitId: 'rule_substation', rule: 'substation', state: 'intact', x: 100, z: 100, yaw: 0 }],
  });
  const scene = state.lights.filter((l) => l.sourceType === 'scene');
  assert.ok(scene.length >= 1);
  assert.deepEqual([scene[0].wx, scene[0].wz], [100, 100], 'rule_substation light sits on its anchor (dx = dz = 0)');
});

// ---------------------------------------------------------------------------------------------
// #84 / item 4: ambientEmitters holds emitters only
// ---------------------------------------------------------------------------------------------

function makeEmitterMap() {
  return { ambientEmitters: [], tileToWorld: (tx, tz) => ({ x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE }) };
}

const LIT_KIT = {
  id: 'lit_kit',
  sound: 'gas_flare',
  lights: [
    { dx: 0, dz: 0, color: '#ffaa44', radius: 10, intensity: 0.9, dynamic: true },
    { dx: 1, dz: 1, color: '#ff3322', radius: 8, intensity: 0.7, dynamic: true },
  ],
  emitters: [
    { dx: 0, dz: 0, kind: 'flare', color: '#ff6622' },
    { dx: 2, dz: 0, kind: 'steam', intensity: 0.4 },
  ],
};

test('Item 4: kit lights never enter ambientEmitters; emitters keep their base fields plus sound', () => {
  const map = makeEmitterMap();
  emitKitEmitters(map, LIT_KIT, {
    tileOf: (dx, dz) => [50 + dx, 60 + dz],
    cap: 160,
    defaultIntensity: 0.85,
    substituteHazardHue: true,
  });
  assert.deepEqual(map.ambientEmitters, [
    { x: 101, z: 121, kind: 'flare', intensity: 0.85, color: '#ff6622', sound: 'gas_flare' },
    { x: 105, z: 121, kind: 'steam', intensity: 0.4, sound: 'gas_flare' },
  ]);
  assert.ok(map.ambientEmitters.every((e) => e.kind !== 'warm' && e.kind !== 'beacon' && !('hero' in e)));
});

test('Item 4: rule kits keep base emitter rules (anchor tile, default 0.8, raw colour, cap 240)', () => {
  const map = makeEmitterMap();
  for (let i = 0; i < 200; i++) map.ambientEmitters.push({ x: 0, z: 0, kind: 'steam', intensity: 0.5 });
  const hazardHueKit = { ...LIT_KIT, sound: undefined, emitters: [{ dx: 3, dz: -2, kind: 'vent', color: '#ff4fd8' }] };
  emitKitEmitters(map, hazardHueKit, {
    tileOf: () => [70, 80],
    cap: 240,
    defaultIntensity: 0.8,
    substituteHazardHue: false,
  });
  assert.equal(map.ambientEmitters.length, 201, 'A rule kit still adds emitters between 160 and 240 entries');
  assert.deepEqual(map.ambientEmitters[200], { x: 141, z: 161, kind: 'vent', intensity: 0.8, color: '#ff4fd8' });

  const full = makeEmitterMap();
  for (let i = 0; i < 160; i++) full.ambientEmitters.push({ x: 0, z: 0, kind: 'steam', intensity: 0.5 });
  emitKitEmitters(full, LIT_KIT, { tileOf: () => [1, 1], cap: 160, defaultIntensity: 0.85, substituteHazardHue: true });
  assert.equal(full.ambientEmitters.length, 160, 'Placed kits stop at 160 as before');
});

// ---------------------------------------------------------------------------------------------
// Item 3 / #113: occluder channel follows the local player's knowledge of enemy buildings
// ---------------------------------------------------------------------------------------------

function makeFog(fill = 0) {
  const grid = new Uint8Array(MAP_TILES * MAP_TILES).fill(fill);
  return { grid, version: 1 };
}

function setFogRect(fog, tx0, tz0, w, h, v) {
  for (let tz = tz0; tz < tz0 + h; tz++) {
    for (let tx = tx0; tx < tx0 + w; tx++) fog.grid[tz * MAP_TILES + tx] = v;
  }
  fog.version++;
}

function bakedHeightState() {
  const state = createGroundLayersState();
  bakeGroundHeightField(state, { size: MAP_TILES, props: [] }, null);
  return state;
}

const ENEMY_YARD = { id: 900, team: 1, type: 'yard', tx: 100, tz: 100, w: 3, h: 3, hp: 500, buildProgress: 1 };

test('Item 3: an enemy building the player has never seen leaves the height field byte-identical', () => {
  for (const fogValue of [0, 1]) {
    const fog = makeFog(0);
    setFogRect(fog, 96, 96, 12, 12, fogValue);
    const without = bakedHeightState();
    syncGroundHeightFieldBuildings(without, { localTeam: 0, fog, buildings: [] }, null, null);
    const withEnemy = bakedHeightState();
    syncGroundHeightFieldBuildings(withEnemy, { localTeam: 0, fog, buildings: [{ ...ENEMY_YARD }] }, null, null);
    assert.deepEqual(
      withEnemy.heightFieldPixels,
      without.heightFieldPixels,
      `Unseen enemy building on a ${fogValue === 0 ? 'never explored' : 'explored, not visible'} tile leaked`
    );
  }
});

test('Item 3: an enemy building is stamped once seen, remembered in fog, and dropped when seen gone', () => {
  const fog = makeFog(1);
  const state = bakedHeightState();
  const o = ((100 * 2 + 1) * 384 + 100 * 2 + 1) * 2 + 1; // a texel inside the yard footprint
  const base = state.heightFieldPixels[o];
  const sim = { localTeam: 0, fog, buildings: [{ ...ENEMY_YARD }] };
  syncGroundHeightFieldBuildings(state, sim, null, null);
  assert.equal(state.heightFieldPixels[o], base, 'Not yet seen');

  setFogRect(fog, 100, 100, 3, 3, 2);
  assert.equal(syncGroundHeightFieldBuildings(state, sim, null, null), true);
  assert.ok(state.heightFieldPixels[o] > base, 'Seen enemy yard must be stamped');
  const stamped = state.heightFieldPixels[o];

  // Back in fog, then destroyed unseen: the player still remembers it standing.
  setFogRect(fog, 100, 100, 3, 3, 1);
  sim.buildings = [];
  syncGroundHeightFieldBuildings(state, sim, null, null);
  assert.equal(state.heightFieldPixels[o], stamped, 'Destroyed in fog: the remembered footprint stays');

  setFogRect(fog, 100, 100, 3, 3, 2);
  assert.equal(syncGroundHeightFieldBuildings(state, sim, null, null), true);
  assert.equal(state.heightFieldPixels[o], base, 'Seen gone: the footprint is dropped');

  // Observers with fog off see everything at once.
  const obs = bakedHeightState();
  syncGroundHeightFieldBuildings(obs, { localTeam: 0, fog: makeFog(0), buildings: [{ ...ENEMY_YARD }] }, null, null, {
    ignoreFog: true,
  });
  assert.ok(obs.heightFieldPixels[o] > base);
});

test('Item 7: a building placed or destroyed reaches the height field with no light-map change', () => {
  const state = bakedHeightState();
  const fog = makeFog(2);
  const own = { id: 5, team: 0, type: 'yard', tx: 40, tz: 40, w: 3, h: 3, hp: 500, buildProgress: 1 };
  const o = ((40 * 2 + 1) * 384 + 40 * 2 + 1) * 2 + 1;
  const base = state.heightFieldPixels[o];
  const sim = { localTeam: 0, fog, buildings: [] };
  syncGroundHeightFieldBuildings(state, sim, null, null);
  assert.equal(syncGroundHeightFieldBuildings(state, sim, null, null), false, 'Idle frames do no work');

  sim.buildings = [own];
  assert.equal(syncGroundHeightFieldBuildings(state, sim, null, null), true);
  assert.ok(state.heightFieldPixels[o] > base, 'Placed building is in the next frame');
  own.hp = 0;
  assert.equal(syncGroundHeightFieldBuildings(state, sim, null, null), true);
  assert.equal(state.heightFieldPixels[o], base, 'Destroyed building is gone on the next frame');
});

test('Item 7: the renderer syncs buildings even when the light map does not change', async () => {
  const { terrainPassMethods } = await import('../src/engine/render/terrainPass.js');
  const uploads = [];
  const gl = {
    TEXTURE_2D: 1,
    RG: 2,
    UNSIGNED_BYTE: 3,
    bindTexture() {},
    texSubImage2D(...args) {
      uploads.push(args);
    },
  };
  const groundLayers = bakedHeightState();
  const ctx = {
    gl,
    groundLayers,
    heightFieldTex: {},
    bakedLightTex: {},
    staticProps: [],
    map: { size: MAP_TILES },
    modelLibrary: null,
    ignoreFog: false,
    _isFriendlyTeam: (_sim, team) => team === 0,
    _uploadMapTex() {},
  };
  const sim = { localTeam: 0, fog: makeFog(2), buildings: [], map: { size: MAP_TILES } };
  terrainPassMethods._updateGroundLayers.call(ctx, sim);
  uploads.length = 0;
  terrainPassMethods._updateGroundLayers.call(ctx, sim);
  assert.equal(uploads.length, 0, 'Nothing changed, nothing uploaded');
  sim.buildings = [{ id: 1, team: 0, type: 'yard', tx: 40, tz: 40, w: 3, h: 3, hp: 500, buildProgress: 1 }];
  terrainPassMethods._updateGroundLayers.call(ctx, sim);
  assert.equal(uploads.length, 1, 'The new building is uploaded although no light changed');
});

// ---------------------------------------------------------------------------------------------
// Item 8: the light map bake and its per-frame gate
// ---------------------------------------------------------------------------------------------

function litMap() {
  return {
    size: MAP_TILES,
    props: [{ type: 'streetLamp', x: 241, y: 0, z: 241, tx: 120, tz: 120, colorStyle: 0, state: 'intact' }],
  };
}

test('Item 8: a lamp destroyed in fog is still lit after a save and load', () => {
  const map = litMap();
  const fog = makeFog(0);
  setFogRect(fog, 118, 118, 5, 5, 1); // explored, not visible
  const before = createGroundLayersState();
  bakeGroundLightMap(before, map);
  syncGroundLightFogAndDestruction(before, { fog, map }, false, map.props);
  const lit = before.lightPixels.slice();
  assert.ok(
    lit.some((v, i) => i % 4 !== 3 && v > 0),
    'The explored lamp lights the ground'
  );

  map.props[0].state = 'destroyed';
  fog.version++;
  syncGroundLightFogAndDestruction(before, { fog, map, propsVersion: 2 }, false, map.props);
  assert.deepEqual(before.lightPixels, lit, 'Destroyed out of sight: unchanged');

  // Save and load: the renderer bakes again from the restored (destroyed) props.
  const after = createGroundLayersState();
  bakeGroundLightMap(after, map);
  syncGroundLightFogAndDestruction(after, { fog, map, propsVersion: 2 }, false, map.props);
  assert.deepEqual(after.lightPixels, lit, 'A load must not show damage the player has not seen');

  // Once visible, it goes out.
  setFogRect(fog, 118, 118, 5, 5, 2);
  const res = syncGroundLightFogAndDestruction(after, { fog, map, propsVersion: 2 }, false, map.props);
  assert.equal(res.extinguishedCount, 1);
});

test('Item 8: the fog-gated light loop runs only when fog, props, hazards or the fog override change', () => {
  const map = litMap();
  const fog = makeFog(1);
  let reads = 0;
  const sim = {
    map,
    propsVersion: 1,
    fog: {
      version: 1,
      get grid() {
        reads++;
        return fog.grid;
      },
    },
  };
  const state = createGroundLayersState();
  bakeGroundLightMap(state, map);
  assert.equal(syncGroundLightFogAndDestruction(state, sim, false, map.props).updated, true);
  reads = 0;
  for (let i = 0; i < 5; i++) syncGroundLightFogAndDestruction(state, sim, false, map.props);
  assert.equal(reads, 0, 'Unchanged inputs: the loop must not run');
  sim.fog.version = 2;
  syncGroundLightFogAndDestruction(state, sim, false, map.props);
  assert.ok(reads > 0, 'A fog change runs the loop');
  reads = 0;
  sim.propsVersion = 2;
  syncGroundLightFogAndDestruction(state, sim, false, map.props);
  assert.ok(reads > 0, 'A props change runs the loop');
  reads = 0;
  sim.hazards = { streetTransformers: [{ destroyed: true }] };
  syncGroundLightFogAndDestruction(state, sim, false, map.props);
  assert.ok(reads > 0, 'A hazard change runs the loop');
});

// ---------------------------------------------------------------------------------------------
// Item 2 / #82: light map exposure
// ---------------------------------------------------------------------------------------------

function denseDistrictMap() {
  const props = [];
  for (let i = 0; i < 40; i++) {
    props.push({ type: 'streetLamp', x: 100 + (i % 8) * 6, y: 0, z: 100 + Math.floor(i / 8) * 6, colorStyle: 0 });
  }
  for (let i = 0; i < 20; i++) {
    props.push({ type: 'holoBillboard', x: 103 + (i % 5) * 7, y: 0, z: 104 + Math.floor(i / 5) * 7, colorStyle: 2 });
  }
  return {
    size: MAP_TILES,
    props,
    worldGraph: {
      links: [
        {
          cls: 'highway',
          path: [
            [40, 55],
            [80, 55],
          ],
        },
        {
          cls: 'maglev',
          path: [
            [50, 40],
            [50, 70],
          ],
        },
      ],
    },
    urbanDistricts: [
      { kind: 'commercial', cx: 60, cz: 60, radius: 12 },
      { kind: 'industrial', cx: 70, cz: 52, radius: 10 },
    ],
  };
}

test('Item 2: overlapping pools stay below the exposure ceiling and keep their hue', () => {
  const map = denseDistrictMap();
  const state = createGroundLayersState();
  bakeGroundLightMap(state, map);
  syncGroundLightFogAndDestruction(state, null, true, map.props);
  let lit = 0;
  let over = 0;
  let white = 0;
  for (let i = 0; i < state.size * state.size; i++) {
    const r = state.lightPixels[i * 4];
    const g = state.lightPixels[i * 4 + 1];
    const b = state.lightPixels[i * 4 + 2];
    if (Math.max(r, g, b) > 2) lit++;
    if (Math.max(r, g, b) > 0.8 * 255) over++;
    if (Math.min(r, g, b) > 0.8 * 255) white++;
  }
  assert.ok(lit > 2000, 'The test map lights a district');
  assert.equal(over, 0, 'No texel may pass 0.8, however many pools overlap');
  assert.equal(white, 0, 'No texel may read as white');

  // A lone warm lamp keeps its warm hue at the centre of its pool.
  const lone = createGroundLayersState();
  const loneMap = { size: MAP_TILES, props: [{ type: 'streetLamp', x: 300, y: 0, z: 300, colorStyle: 0 }] };
  bakeGroundLightMap(lone, loneMap);
  syncGroundLightFogAndDestruction(lone, null, true, loneMap.props);
  const o = (300 * lone.size + 300) * 4;
  const [r, g, b] = [lone.lightPixels[o], lone.lightPixels[o + 1], lone.lightPixels[o + 2]];
  assert.ok(r > g && g > b && b < r * 0.6, `A warm lamp must stay warm, got ${[r, g, b]}`);
});

test('Item 2: the bake tone curve maps luminance and caps the brightest channel', async () => {
  const { BAKE_LUMA_CEILING, tonemapBakedLightTexel } = await import('../src/engine/render/groundLayers.js');
  const out = [0, 0, 0];
  tonemapBakedLightTexel(40, 24, 8, out); // far past saturation
  const y = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  assert.ok(y <= BAKE_LUMA_CEILING + 1e-6);
  assert.ok(Math.max(...out) <= 1 + 1e-9);
  assert.ok(Math.abs(out[0] / out[1] - 40 / 24) < 1e-9, 'Channel ratios (hue) are kept');
  tonemapBakedLightTexel(0, 0, 0, out);
  assert.deepEqual(out, [0, 0, 0]);
});
