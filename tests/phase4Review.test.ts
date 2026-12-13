// Review fixes for Phase 4 (#82 to #92, #113). Hand-made inputs only, no generated maps.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  SCENERY_LIGHT_PRIORITY,
  buildLitPropIndex,
  collectSceneKitHeroLights,
  lightingMethods,
  resolveSceneSiteFrame,
} from '../src/engine/render/lighting.js';
import { DEAD_COLOR_STYLE, MAX_POINT_LIGHTS } from '../src/engine/render/programsAndBuffers.js';
import { buildSceneProps, sceneSiteGroundAndSound } from '../src/game/map/sceneComposer.js';
import {
  bakeGroundHeightField,
  bakeGroundLightMap,
  createGroundLayersState,
  syncGroundHeightFieldBuildings,
  syncGroundLightFogAndDestruction,
} from '../src/engine/render/groundLayers.js';

const MAP_TILES = 192;
const TILE = 2;

interface FakeProp {
  id?: number;
  type: string;
  x: number;
  y?: number;
  z: number;
  tx?: number;
  tz?: number;
  yaw?: number;
  seed?: number;
  colorStyle?: number;
  state?: string;
}

interface FakeLightingRenderer {
  ignoreFog: boolean;
  perfRelief: Record<string, unknown>;
  _envUniforms: { night: number; wetness: number };
  _pointLightPosRad: Float32Array;
  _pointLightColor: Float32Array;
  _pointLightCount: number;
  _cursorLight: unknown;
  staticProps: FakeProp[];
  crystalInstCount: number;
  crystalInstData: Float32Array;
  voltaicInstCount: number;
  _voltaicInstData: Float32Array;
  sampleTerrainHeight: () => number;
  _isWorldVisible: () => boolean;
}

type GatherCtx = ThisParameterType<typeof lightingMethods._gatherPointLights>;
type GatherSim = Parameters<typeof lightingMethods._gatherPointLights>[0];
type GatherCam = Parameters<typeof lightingMethods._gatherPointLights>[1];

function gatherPointLights(renderer: FakeLightingRenderer, sim: unknown, cam: unknown): void {
  lightingMethods._gatherPointLights.call(
    renderer as unknown as GatherCtx,
    sim as unknown as GatherSim,
    cam as unknown as GatherCam
  );
}

function makeFakeLightingRenderer(overrides: Partial<FakeLightingRenderer> = {}): FakeLightingRenderer {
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

function acceptedLights(renderer: FakeLightingRenderer): number[][] {
  const out: number[][] = [];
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
  const props: FakeProp[] = [];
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
  gatherPointLights(renderer, sim, cam);
  const first = acceptedLights(renderer);
  assert.ok(first.length > 0, 'Expected some street lamps in range');
  for (let frame = 0; frame < 12; frame++) {
    gatherPointLights(renderer, sim, cam);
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
  const props: FakeProp[] = [
    { type: 'rockCluster', x: 0, z: 0 },
    { type: 'streetLamp', x: 10, z: 10 },
    { type: 'rockCluster', x: 0, z: 0 },
    { type: 'streetLamp', x: 12, z: 10, colorStyle: DEAD_COLOR_STYLE },
  ];
  assert.deepEqual(Array.from(buildLitPropIndex(props)), [1, 3]);

  const renderer = makeFakeLightingRenderer({ staticProps: props });
  const sim = { map: {}, propsVersion: 1 };
  gatherPointLights(renderer, sim, { targetX: 10, targetZ: 10 });
  assert.equal(renderer._pointLightCount, 1, 'The dead lamp must not light');
  props[1].state = 'destroyed';
  sim.propsVersion = 2;
  gatherPointLights(renderer, sim, { targetX: 10, targetZ: 10 });
  assert.equal(renderer._pointLightCount, 0, 'A destroyed lamp must go out');
});

test('lamp rejection precedes appearance lookup and keeps the exact boundary and fog live', () => {
  let reads = 0;
  const lamp = {
    type: 'streetLamp',
    x: 56.01,
    z: 10,
    get colorStyle() {
      reads++;
      return 0;
    },
  };
  const renderer = makeFakeLightingRenderer({ staticProps: [lamp] });
  const sim = { map: {}, propsVersion: 1 };
  const camera = { targetX: 10, targetZ: 10 };
  gatherPointLights(renderer, sim, camera);
  assert.equal(reads, 0);
  assert.equal(renderer._pointLightCount, 0);
  lamp.x = 56;
  gatherPointLights(renderer, sim, camera);
  assert.equal(renderer._pointLightCount, 1);
  renderer._isWorldVisible = () => false;
  gatherPointLights(renderer, sim, camera);
  assert.equal(renderer._pointLightCount, 0);
});

test('#84: kit hero lights outrank closer lamps; emitters, tunnels and portals do not', () => {
  const lamps: FakeProp[] = Array.from({ length: 8 }, (_, i) => ({
    type: 'streetLamp',
    x: 10 + i * 9,
    y: 0,
    z: 10,
    colorStyle: 0,
  }));
  const getKit = (id: string) =>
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
  const renderer = makeFakeLightingRenderer({
    perfRelief: { maxEnvLights: 2 },
    staticProps: lamps,
  });
  const sim = {
    map: {
      // Emitter and tunnel farther than the nearest lamp but inside range.
      ambientEmitters: [{ x: 40, z: 22, kind: 'flare', intensity: 1.0 }],
      tunnels: [{ ax: 20, az: 6 }],
      sceneSites: [{ kitId: 'rule_substation', rule: 'substation', state: 'intact', x: 44, z: 40, yaw: 0 }],
    },
  };
  gatherPointLights(renderer, sim, { targetX: 12, targetZ: 12 });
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
  const nucleus: FakeProp = { id: 41, type: 'rockCluster', x: 60, y: 0, z: 44, colorStyle: 0 };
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
  gatherPointLights(renderer, sim, { targetX: 60, targetZ: 44 });
  assert.equal(renderer._pointLightCount, 1);
  nucleus.state = 'destroyed';
  gatherPointLights(renderer, sim, { targetX: 60, targetZ: 44 });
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
  const kit = {
    lights: [{ dx: 2, dz: 0, color: '#ffffff', radius: 8, intensity: 1, dynamic: true }],
  };
  const [hl] = collectSceneKitHeroLights([{ kitId: 'k', rule: 'relay', x: 100, z: 100, yaw: 0 }], () => kit);
  assert.deepEqual([hl.x, hl.z], [100 + 2 * TILE, 100]);

  // The light map bake places the same light in the same texel.
  const state = createGroundLayersState();
  bakeGroundLightMap(state, {
    size: MAP_TILES,
    sceneSites: [{ kitId: 'rule_substation', rule: 'substation', state: 'intact', x: 100, z: 100, yaw: 0 }],
  } as unknown as Parameters<typeof bakeGroundLightMap>[1]);
  const scene = state.lights.filter((l) => l.sourceType === 'scene');
  assert.ok(scene.length >= 1);
  assert.deepEqual([scene[0].wx, scene[0].wz], [100, 100], 'rule_substation light sits on its anchor (dx = dz = 0)');
});

// ---------------------------------------------------------------------------------------------
// #84 / item 4: ambientEmitters holds emitters only
// ---------------------------------------------------------------------------------------------

function makeEmitterMap() {
  return {
    size: 192,
    props: [] as FakeProp[],
    ambientEmitters: [] as Array<Record<string, unknown>>,
    catenaryLinks: [] as unknown[],
    vignettes: [] as unknown[],
    tileToWorld: (tx: number, tz: number) => ({ x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE }),
    getHeightAtWorld: () => 0,
  };
}

interface TestKitLike {
  id: string;
  tier: string;
  sound?: string;
  soundId?: string;
  lights: Array<{ dx: number; dz: number; color: string; radius: number; intensity: number; dynamic?: boolean }>;
  emitters: unknown[];
  ground: { padRadius: number; padBiome?: string; markings?: string; wetReflect?: boolean };
}

const LIT_KIT: TestKitLike = {
  id: 'lit_kit',
  tier: 'major',
  sound: 'gas_flare',
  lights: [
    { dx: 0, dz: 0, color: '#ffaa44', radius: 10, intensity: 0.9, dynamic: true },
    { dx: 1, dz: 1, color: '#ff3322', radius: 8, intensity: 0.7, dynamic: true },
  ],
  emitters: [],
  ground: { padRadius: 2, padBiome: 'concrete', markings: 'depot' },
};

function plannedSite(
  kit: TestKitLike,
  emitters: Array<{
    tx: number;
    tz: number;
    dx: number;
    dz: number;
    kind: string;
    intensity: number;
    color?: string;
    sound?: string;
  }>,
  state = 'intact'
) {
  return {
    site: { kitId: kit.id, state, propIds: [] },
    kit,
    parts: [],
    emitters,
    unmetAtPlan: false,
  };
}

test('Item 4: kit lights never enter ambientEmitters; emitters keep their base fields plus sound', () => {
  const map = makeEmitterMap();
  buildSceneProps(
    map as unknown as Parameters<typeof buildSceneProps>[0],
    {
      sites: [
        plannedSite(LIT_KIT, [
          { tx: 50, tz: 60, dx: 0, dz: 0, kind: 'flare', intensity: 0.85, color: '#ff6622' },
          { tx: 52, tz: 60, dx: 0, dz: 0, kind: 'steam', intensity: 0.4, sound: 'harbor_cranes' },
        ]),
      ],
    } as unknown as Parameters<typeof buildSceneProps>[1]
  );
  assert.deepEqual(map.ambientEmitters, [
    { x: 101, z: 121, kind: 'flare', intensity: 0.85, color: '#ff6622', sound: 'gas_flare' },
    { x: 105, z: 121, kind: 'steam', intensity: 0.4, sound: 'harbor_cranes' },
  ]);
  assert.ok(map.ambientEmitters.every((e) => e.kind !== 'warm' && e.kind !== 'beacon' && !('hero' in e)));

  const quiet = makeEmitterMap();
  const soundless = { ...LIT_KIT, sound: undefined };
  buildSceneProps(
    quiet as unknown as Parameters<typeof buildSceneProps>[0],
    {
      sites: [plannedSite(soundless, [{ tx: 1, tz: 1, dx: 0, dz: 0, kind: 'vent', intensity: 0.8 }])],
    } as unknown as Parameters<typeof buildSceneProps>[1]
  );
  assert.equal('sound' in quiet.ambientEmitters[0], false, 'a kit with no sound adds none');
});

test('Item 15 (#89, #90): a site record carries its pad radius, wet-apron flag and sound from the kit', () => {
  type GroundAndSoundKit = Parameters<typeof sceneSiteGroundAndSound>[0];
  assert.deepEqual(sceneSiteGroundAndSound(LIT_KIT as unknown as GroundAndSoundKit), {
    padRadius: 2,
    wetApron: true,
    sound: 'gas_flare',
  });
  assert.deepEqual(
    sceneSiteGroundAndSound({
      ...LIT_KIT,
      sound: undefined,
      ground: { padRadius: 2, padBiome: 'dirt' },
    } as unknown as GroundAndSoundKit),
    { padRadius: 2, wetApron: false }
  );
  assert.deepEqual(
    sceneSiteGroundAndSound({
      ...LIT_KIT,
      ground: { padRadius: 3, padBiome: 'concrete', wetReflect: false },
    } as unknown as GroundAndSoundKit),
    { padRadius: 3, wetApron: false, sound: 'gas_flare' }
  );
  assert.deepEqual(
    sceneSiteGroundAndSound({
      ...LIT_KIT,
      soundId: undefined,
      sound: undefined,
      ground: { padRadius: 0 },
    } as unknown as GroundAndSoundKit),
    {}
  );
});

// ---------------------------------------------------------------------------------------------
// Item 3 / #113: occluder channel follows the local player's knowledge of enemy buildings
// ---------------------------------------------------------------------------------------------

interface SimpleFog {
  grid: Uint8Array;
  version: number;
}

function makeFog(fill = 0): SimpleFog {
  const grid = new Uint8Array(MAP_TILES * MAP_TILES).fill(fill);
  return { grid, version: 1 };
}

function setFogRect(fog: SimpleFog, tx0: number, tz0: number, w: number, h: number, v: number) {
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

const ENEMY_YARD = {
  id: 900,
  team: 1,
  type: 'yard',
  tx: 100,
  tz: 100,
  w: 3,
  h: 3,
  hp: 500,
  buildProgress: 1,
};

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
  const own = {
    id: 5,
    team: 0,
    type: 'yard',
    tx: 40,
    tz: 40,
    w: 3,
    h: 3,
    hp: 500,
    buildProgress: 1,
  };
  const o = ((40 * 2 + 1) * 384 + 40 * 2 + 1) * 2 + 1;
  const base = state.heightFieldPixels[o];
  const sim: { localTeam: number; fog: SimpleFog; buildings: Array<typeof own> } = {
    localTeam: 0,
    fog,
    buildings: [],
  };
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
  const uploads: unknown[][] = [];
  const gl = {
    TEXTURE_2D: 1,
    RG: 2,
    UNSIGNED_BYTE: 3,
    bindTexture() {},
    texSubImage2D(...args: unknown[]) {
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
    _isFriendlyTeam: (_sim: unknown, team: number) => team === 0,
    _uploadMapTex() {},
  };
  const sim: {
    localTeam: number;
    fog: SimpleFog;
    buildings: Array<{
      id: number;
      team: number;
      type: string;
      tx: number;
      tz: number;
      w: number;
      h: number;
      hp: number;
      buildProgress: number;
    }>;
    map: { size: number };
  } = { localTeam: 0, fog: makeFog(2), buildings: [], map: { size: MAP_TILES } };
  type UpdateGroundCtx = ThisParameterType<typeof terrainPassMethods._updateGroundLayers>;
  type UpdateGroundSim = Parameters<typeof terrainPassMethods._updateGroundLayers>[0];
  terrainPassMethods._updateGroundLayers.call(ctx as unknown as UpdateGroundCtx, sim as unknown as UpdateGroundSim);
  uploads.length = 0;
  terrainPassMethods._updateGroundLayers.call(ctx as unknown as UpdateGroundCtx, sim as unknown as UpdateGroundSim);
  assert.equal(uploads.length, 0, 'Nothing changed, nothing uploaded');
  sim.buildings = [{ id: 1, team: 0, type: 'yard', tx: 40, tz: 40, w: 3, h: 3, hp: 500, buildProgress: 1 }];
  terrainPassMethods._updateGroundLayers.call(ctx as unknown as UpdateGroundCtx, sim as unknown as UpdateGroundSim);
  assert.equal(uploads.length, 1, 'The new building is uploaded although no light changed');
});

// ---------------------------------------------------------------------------------------------
// Item 8: the light map bake and its per-frame gate
// ---------------------------------------------------------------------------------------------

function litMap() {
  return {
    size: MAP_TILES,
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
  const sim: {
    map: ReturnType<typeof litMap>;
    propsVersion: number;
    fog: { version: number; readonly grid: Uint8Array };
    hazards?: { streetTransformers: Array<{ destroyed: boolean }> };
  } = {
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
  const props: FakeProp[] = [];
  for (let i = 0; i < 40; i++) {
    props.push({
      type: 'streetLamp',
      x: 100 + (i % 8) * 6,
      y: 0,
      z: 100 + Math.floor(i / 8) * 6,
      colorStyle: 0,
    });
  }
  for (let i = 0; i < 20; i++) {
    props.push({
      type: 'holoBillboard',
      x: 103 + (i % 5) * 7,
      y: 0,
      z: 104 + Math.floor(i / 5) * 7,
      colorStyle: 2,
    });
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
          ] as Array<[number, number]>,
        },
        {
          cls: 'maglev',
          path: [
            [50, 40],
            [50, 70],
          ] as Array<[number, number]>,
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
  const loneMap = {
    size: MAP_TILES,
    props: [{ type: 'streetLamp', x: 300, y: 0, z: 300, colorStyle: 0 }],
  };
  bakeGroundLightMap(lone, loneMap);
  syncGroundLightFogAndDestruction(lone, null, true, loneMap.props);
  const o = (300 * lone.size + 300) * 4;
  const [r, g, b] = [lone.lightPixels[o], lone.lightPixels[o + 1], lone.lightPixels[o + 2]];
  assert.ok(r > g && g > b && b < r * 0.6, `A warm lamp must stay warm, got ${[r, g, b]}`);
});

test('Item 2: the bake tone curve maps luminance and caps the brightest channel', async () => {
  const { BAKE_LUMA_CEILING, tonemapBakedLightTexel } = await import('../src/engine/render/groundLayers.js');
  const out: [number, number, number] = [0, 0, 0];
  tonemapBakedLightTexel(40, 24, 8, out); // far past saturation
  const y = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
  assert.ok(y <= BAKE_LUMA_CEILING + 1e-6);
  assert.ok(Math.max(...out) <= 1 + 1e-9);
  assert.ok(Math.abs(out[0] / out[1] - 40 / 24) < 1e-9, 'Channel ratios (hue) are kept');
  tonemapBakedLightTexel(0, 0, 0, out);
  assert.deepEqual(out, [0, 0, 0]);
});

// ---------------------------------------------------------------------------------------------
// Items 5 and 12: pre-bloom sprites and smoke columns
// ---------------------------------------------------------------------------------------------

/** A WebGL2 stand-in that records every call; constants resolve to their own names. */
function makeRecordingGl() {
  const calls: Array<[string, ...unknown[]]> = [];
  const gl = new Proxy(
    {},
    {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined;
        if (/^[A-Z0-9_]+$/.test(prop)) return prop;
        return (...args: unknown[]) => {
          calls.push([prop, ...args]);
          return prop.startsWith('create') ? { name: prop } : undefined;
        };
      },
    }
  ) as unknown as WebGL2RenderingContext;
  return { gl, calls };
}

interface TileFogMock {
  grid: Uint8Array;
  version: number;
  isWorldVisible: (wx: number, wz: number) => boolean;
  isWorldExplored: (wx: number, wz: number) => boolean;
  isFootprintExplored: (tx: number, tz: number, w: number, h: number) => boolean;
}

/** Fog with an explicit per-tile state (0 unexplored, 1 explored, 2 visible). */
function makeTileFog(fill: number): TileFogMock {
  const grid = new Uint8Array(MAP_TILES * MAP_TILES).fill(fill);
  const at = (wx: number, wz: number) => grid[Math.floor(wz / TILE) * MAP_TILES + Math.floor(wx / TILE)];
  return {
    grid,
    version: 1,
    isWorldVisible: (wx, wz) => at(wx, wz) === 2,
    isWorldExplored: (wx, wz) => at(wx, wz) >= 1,
    isFootprintExplored: (tx, tz, w, h) => {
      for (let z = tz; z < tz + h; z++) for (let x = tx; x < tx + w; x++) if (grid[z * MAP_TILES + x] >= 1) return true;
      return false;
    },
  };
}

function setTileFog(fog: TileFogMock, wx: number, wz: number, radiusTiles: number, v: number) {
  const cx = Math.floor(wx / TILE);
  const cz = Math.floor(wz / TILE);
  for (let z = cz - radiusTiles; z <= cz + radiusTiles; z++) {
    for (let x = cx - radiusTiles; x <= cx + radiusTiles; x++) fog.grid[z * MAP_TILES + x] = v;
  }
  fog.version++;
}

function makePreBloomContext(gl: WebGL2RenderingContext, staticProps: FakeProp[]) {
  return {
    gl,
    programs: { signage: { _uniforms: { uHdrEnabled: 'uHdrEnabled' } } },
    gbuffer: { fbo: { name: 'gbufferFbo' }, width: 640, height: 360 },
    staticProps,
    ignoreFog: true,
    hdrActive: false,
    perfRelief: { level: 0 },
    _stats: { drawCalls: 0, triangles: 0 },
    _ambientCullBounds: { minX: 0, maxX: 120, minZ: 0, maxZ: 120 },
    _computeAmbientCullBounds() {
      return this._ambientCullBounds;
    },
    _bindCommonLightingUniforms() {},
    sampleTerrainHeight: () => 0,
    _isWorldVisible: lightingMethods._isWorldVisible,
    _isBuildingExplored: lightingMethods._isBuildingExplored,
  };
}

test('Item 5: sprites add to colour and emissive; smoke covers the glow behind it', async () => {
  const { fxPassMethods } = await import('../src/engine/render/fxPass.js');
  const { gl, calls } = makeRecordingGl();
  const props: FakeProp[] = [
    { type: 'refineryColumnCluster', x: 40, y: 0, z: 40, colorStyle: 0 }, // smoke column and flare sprite
    { type: 'relayMast', x: 60, y: 0, z: 40, colorStyle: 0 }, // beacon sprite
  ];
  const ctx = makePreBloomContext(gl, props);
  const camera = { view: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) };
  fxPassMethods._drawEmissiveSpritesAndSmokePass.call(
    ctx as unknown as ThisParameterType<typeof fxPassMethods._drawEmissiveSpritesAndSmokePass>,
    { map: { sceneSites: [] }, buildings: [] } as unknown as Parameters<
      typeof fxPassMethods._drawEmissiveSpritesAndSmokePass
    >[0],
    camera as unknown as Parameters<typeof fxPassMethods._drawEmissiveSpritesAndSmokePass>[1],
    1
  );

  const names = calls.map((c) => c[0]);
  const firstDraw = names.indexOf('drawElementsInstanced');
  assert.ok(firstDraw > 0, 'the pass draws');
  const bind = calls.findIndex((c) => c[0] === 'bindFramebuffer' && c[2] === ctx.gbuffer.fbo);
  assert.ok(
    bind >= 0 && bind < firstDraw,
    'the pass binds the G-buffer itself, so it does not rely on an earlier pass'
  );
  assert.deepEqual(
    calls.find((c) => c[0] === 'viewport'),
    ['viewport', 0, 0, 640, 360]
  );

  // Blend state in force at each draw.
  const draws: Array<[string, string, string, string]> = [];
  let blend: [string, string, string, string] | null = null;
  for (const c of calls) {
    if (c[0] === 'blendFuncSeparate') blend = c.slice(1, 5) as [string, string, string, string];
    if (c[0] === 'blendFunc') blend = [c[1] as string, c[2] as string, c[1] as string, c[2] as string];
    if (c[0] === 'drawElementsInstanced' && blend) {
      assert.equal(c[2], 6);
      assert.ok(Number(c[5]) > 0);
      draws.push(blend);
    }
  }
  assert.deepEqual(draws, [
    ['ONE', 'ONE_MINUS_SRC_ALPHA', 'ZERO', 'ONE'], // smoke: premultiplied "over"
    ['ONE', 'ONE', 'ZERO', 'ONE'], // sprites: additive
  ]);

  // Apply those factors to what signage.frag writes on the emissive attachment.
  const factor = (f: string, src: readonly [number, number, number, number]) =>
    f === 'ONE' ? 1 : f === 'ZERO' ? 0 : f === 'ONE_MINUS_SRC_ALPHA' ? 1 - src[3] : NaN;
  const blendOnto = (
    dst: readonly [number, number, number, number],
    src: readonly [number, number, number, number],
    [sRgb, dRgb, sA, dA]: readonly [string, string, string, string]
  ) => [src[0] * factor(sRgb, src) + dst[0] * factor(dRgb, src), src[3] * factor(sA, src) + dst[3] * factor(dA, src)];
  const reflectMask = 0.4;
  // A sprite writes emissive (glow, 0): the glow must land, and the reflect mask in alpha must survive.
  assert.deepEqual(blendOnto([0.1, 0, 0, reflectMask], [0.9, 0, 0, 0], draws[1]), [1.0, reflectMask]);
  // Smoke writes (ember * a, a): 70% coverage leaves 30% of the glow behind it.
  const [r, a] = blendOnto([1.0, 0, 0, reflectMask], [0.7 * 0.05, 0, 0, 0.7], draws[0]);
  assert.ok(Math.abs(r - (0.035 + 0.3)) < 1e-9 && a === reflectMask);

  let fbUnbind = -1;
  for (let i = calls.length - 1; i >= 0; i--) {
    if (calls[i][0] === 'bindFramebuffer') {
      fbUnbind = i;
      break;
    }
  }
  assert.ok(fbUnbind >= 0);
  assert.equal(calls[fbUnbind][2], null, 'the pass leaves no framebuffer bound');
});

test('Item 12: the pre-bloom pass runs after signage, outside the G-buffer pass', async () => {
  const { entityPassMethods } = await import('../src/engine/render/entityPass.js');
  const { ComicRenderer } = await import('../src/engine/renderer.js');
  // The G-buffer pass no longer draws it (it would run before signage, which then overdraws it).
  assert.ok(!String(entityPassMethods._drawGBufferPass).includes('_drawEmissiveSpritesAndSmokePass'));
  const src = String(ComicRenderer.prototype.render);
  const iSign = src.indexOf('this._drawSignagePass(');
  const iPre = src.indexOf('this._drawEmissiveSpritesAndSmokePass');
  const iBloom = src.indexOf('this._drawBloomPass(');
  assert.ok(iSign > 0 && iPre > iSign && iBloom > iPre, 'signage, then pre-bloom sprites, then bloom');
});

test('Item 12: sprites and prop smoke follow explored fog; building smoke follows live vision', async () => {
  const { collectEmissiveSpriteCandidates, collectHeroSmokeColumns } = await import('../src/engine/render/fxPass.js');
  const fog = makeTileFog(0);
  const ctx = { ignoreFog: false };
  const sim = {
    fog,
    localTeam: 0,
    map: { sceneSites: [] },
    buildings: [] as Array<{ id: number; team: number; type: string; x: number; z: number; hp: number }>,
  };
  type VisCtx = ThisParameterType<typeof lightingMethods._isWorldVisible>;
  type VisSim = Parameters<typeof lightingMethods._isWorldVisible>[0];
  const isExplored = (wx: number, wz: number) =>
    lightingMethods._isBuildingExplored.call(
      ctx as unknown as VisCtx,
      sim as unknown as VisSim,
      Math.floor(wx / TILE),
      Math.floor(wz / TILE),
      1,
      1
    );
  const isVisible = (wx: number, wz: number) =>
    lightingMethods._isWorldVisible.call(ctx as unknown as VisCtx, sim as unknown as VisSim, wx, wz);
  const props: FakeProp[] = [{ type: 'refineryColumnCluster', x: 40, y: 0, z: 40, colorStyle: 0 }];
  sim.buildings = [{ id: 7, team: 1, type: 'refinery', x: 80, z: 40, hp: 400 }];

  const sprites = () => collectEmissiveSpriteCandidates(props, { isWorldExplored: isExplored }).length;
  const smokeKinds = () =>
    collectHeroSmokeColumns(
      sim as unknown as Parameters<typeof collectHeroSmokeColumns>[0],
      props,
      null,
      isExplored,
      null,
      isVisible
    )
      .map((c) => c.x)
      .sort((x, y) => x - y);

  assert.equal(sprites(), 0, 'nothing on unexplored ground');
  assert.deepEqual(smokeKinds(), []);

  setTileFog(fog, 40, 40, 4, 1); // the stack is explored, not in sight
  setTileFog(fog, 80, 40, 4, 1); // so is the refinery building
  assert.equal(sprites(), 1, 'the flare shows in explored fog, as its prop does');
  const cols = smokeKinds();
  assert.equal(cols.length, 1, 'prop smoke shows in explored fog; building smoke does not');
  assert.ok(cols[0] < 60);

  setTileFog(fog, 80, 40, 4, 2);
  assert.equal(smokeKinds().length, 2, 'building smoke shows while the building is in sight');
});

function makeWorldVisibleCheck(ctx: { ignoreFog: boolean }, sim: unknown) {
  type VisCtx = ThisParameterType<typeof lightingMethods._isWorldVisible>;
  type VisSim = Parameters<typeof lightingMethods._isWorldVisible>[0];
  return (wx: number, wz: number) =>
    lightingMethods._isWorldVisible.call(ctx as unknown as VisCtx, sim as unknown as VisSim, wx, wz);
}

test('Item 12: a site column goes out with its nucleus prop, learned only while in sight', async () => {
  const { collectHeroSmokeColumns } = await import('../src/engine/render/fxPass.js');
  const fog = makeTileFog(1);
  const ctx = { ignoreFog: false };
  const nucleus: FakeProp = { id: 501, type: 'scrapPileMedium', x: 100, y: 0, z: 100, colorStyle: 0 };
  const props = [nucleus];
  const sim = {
    fog,
    map: {
      sceneSites: [{ kitId: 'crashed_ship', state: 'intact', x: 100, z: 100, propIds: [501] }],
    },
    buildings: [],
  };
  const isVisible = makeWorldVisibleCheck(ctx, sim);
  const columns = () =>
    collectHeroSmokeColumns(
      sim as unknown as Parameters<typeof collectHeroSmokeColumns>[0],
      props,
      null,
      null,
      null,
      isVisible
    ).length;

  assert.equal(columns(), 1);
  nucleus.state = 'destroyed'; // destroyed in fog
  assert.equal(columns(), 1, 'fog keeps the column the player last saw');
  setTileFog(fog, 100, 100, 3, 2);
  assert.equal(columns(), 0, 'seen destroyed, the column goes out');
  setTileFog(fog, 100, 100, 3, 1);
  assert.equal(columns(), 0, 'and stays out in fog');
});

test('Item 12: a beacon halo and its lamp share one blink phase', async () => {
  const { beaconBlinkPhase, collectEmissiveSpriteCandidates } = await import('../src/engine/render/fxPass.js');
  const { PROP_INSTANCED_VS } = await import('../src/engine/shaders.js');
  const m = PROP_INSTANCED_VS.match(/vBeaconPhase = fract\(iPosScale\.x \* ([\d.]+) \+ iPosScale\.z \* ([\d.]+)\);/);
  assert.ok(m, 'the prop vertex shader derives the beacon phase from the instance origin');
  const shaderPhase = (x: number, z: number) => {
    const v = x * Number(m[1]) + z * Number(m[2]);
    return v - Math.floor(v);
  };
  const props: FakeProp[] = [
    { type: 'relayMast', x: 37.5, y: 0, z: 211.25, yaw: 1.1, seed: 77, colorStyle: 0 },
    { type: 'relayMast', x: 300, y: 0, z: 12, yaw: 0, colorStyle: 0 },
  ];
  const sprites = collectEmissiveSpriteCandidates(props, {});
  assert.equal(sprites.length, 2);
  for (let i = 0; i < props.length; i++) {
    assert.equal(sprites[i].kind, 'beacon');
    assert.ok(Math.abs(sprites[i].seed - shaderPhase(props[i].x, props[i].z)) < 1e-9);
    assert.equal(sprites[i].seed, beaconBlinkPhase(props[i].x, props[i].z));
  }
});

test('Item 12: per-frame sprite and smoke collection reuses the per-map candidate list', async () => {
  const { collectEmissiveSpriteCandidates, collectHeroSmokeColumns } = await import('../src/engine/render/fxPass.js');
  let typeReads = 0;
  const props: FakeProp[] = [];
  for (let i = 0; i < 2000; i++) {
    const type = i % 400 === 0 ? 'refineryColumnCluster' : 'streetLamp';
    const p = { x: (i % 50) * 4, y: 0, z: Math.floor(i / 50) * 4, colorStyle: 0 } as FakeProp;
    Object.defineProperty(p, 'type', {
      get() {
        typeReads++;
        return type;
      },
    });
    props.push(p);
  }
  const sim = { map: { sceneSites: [] }, buildings: [] } as unknown as Parameters<typeof collectHeroSmokeColumns>[0];
  const first = collectEmissiveSpriteCandidates(props, {}).length;
  collectHeroSmokeColumns(sim, props, null);
  const coldReads = typeReads;
  typeReads = 0;
  for (let f = 0; f < 10; f++) {
    assert.equal(collectEmissiveSpriteCandidates(props, {}).length, first);
    collectHeroSmokeColumns(sim, props, null);
  }
  assert.ok(coldReads >= 2000, 'the first frame builds the list');
  assert.ok(typeReads <= 10 * 2 * 5 * 2, `later frames touch candidates only (read type ${typeReads} times)`);
});

test('Small: the dust-devil fallback lattice stays put while the camera pans', async () => {
  const { collectOpenFlatDustDevils } = await import('../src/engine/render/fxDronesAndTraffic.js');
  const size = MAP_TILES;
  const map = {
    size,
    biomes: new Uint8Array(size * size),
    walkGrid: new Uint8Array(size * size),
    sceneSites: [],
  };
  const sim = { map } as unknown as Parameters<typeof collectOpenFlatDustDevils>[0];
  const anchors = (minX: number, minZ: number) =>
    collectOpenFlatDustDevils(sim, { minX, maxX: minX + 90, minZ, maxZ: minZ + 90 }, 0, 0).map((a) => `${a.x},${a.z}`);
  const a = anchors(60, 60);
  const b = anchors(63.7, 61.3); // pan by less than one lattice step
  assert.ok(a.length > 0);
  const shared = a.filter((k) => b.includes(k));
  assert.ok(shared.length > 0, 'anchors in both views are the same anchors');
  for (const k of b) {
    const [x, z] = k.split(',').map(Number);
    assert.equal((x / TILE - 0.5) % 13, 0, 'x sits on the map lattice');
    assert.equal((z / TILE - 0.5) % 11, 0, 'z sits on the map lattice');
  }
});

// ---------------------------------------------------------------------------------------------
// Items 9 to 11: ambience beds and discovery cues
// ---------------------------------------------------------------------------------------------

interface FakeAudioParam {
  value: number;
  cancelScheduledValues: () => void;
  setValueAtTime: (v: number) => void;
  setTargetAtTime: (v: number) => void;
}

function makeParam(value: number): FakeAudioParam {
  return {
    value,
    cancelScheduledValues() {},
    setValueAtTime(v: number) {
      this.value = v;
    },
    setTargetAtTime(v: number) {
      this.value = v;
    },
  };
}

interface FakeAudioNode {
  outputs: unknown[];
  connect: <T>(dest: T) => T;
  disconnect: () => void;
}

function makeNode<T extends Record<string, unknown> = Record<string, unknown>>(extra: T = {} as T): FakeAudioNode & T {
  const node: FakeAudioNode = {
    outputs: [],
    connect<D>(dest: D): D {
      this.outputs.push(dest);
      return dest;
    },
    disconnect() {},
  };
  return Object.assign(node, extra);
}

interface FakeAudioBuffer {
  numberOfChannels: number;
  length: number;
  sampleRate: number;
  duration: number;
  getChannelData: (c: number) => Float32Array;
}

type FakeBufferSource = FakeAudioNode & {
  buffer: FakeAudioBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  start: () => void;
  stop: () => void;
};

/** A small AudioContext stand-in that records sources and buffers. */
class TinyAudioContext {
  state = 'running';
  currentTime = 1;
  sampleRate = 48000;
  destination = makeNode({ name: 'destination' });
  sources: FakeBufferSource[] = [];
  decodes = 0;

  resume() {
    return Promise.resolve();
  }
  createGain() {
    return makeNode({ gain: makeParam(1) });
  }
  createBiquadFilter() {
    return makeNode({ type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1) });
  }
  createStereoPanner() {
    return makeNode({ pan: makeParam(0) });
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeAudioBuffer {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (c) => data[c],
    };
  }
  createBufferSource(): FakeBufferSource {
    const src = makeNode({
      buffer: null as FakeAudioBuffer | null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      start() {},
      stop() {},
    });
    this.sources.push(src);
    return src;
  }
  decodeAudioData() {
    this.decodes++;
    // One second of a constant 0.1 signal at 1 kHz, two channels.
    const buf = this.createBuffer(2, 1000, 1000);
    buf.getChannelData(0).fill(0.1);
    buf.getChannelData(1).fill(0.1);
    return Promise.resolve(buf);
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

async function withMockFetch<T>(mockFetch: (...args: unknown[]) => unknown, fn: () => Promise<T>): Promise<T> {
  const g = globalThis as { fetch?: typeof fetch };
  const prevFetch = g.fetch;
  g.fetch = mockFetch as unknown as typeof fetch;
  try {
    return await fn();
  } finally {
    if (prevFetch === undefined) delete g.fetch;
    else g.fetch = prevFetch;
  }
}

async function withMockAudio<T>(fn: () => T | Promise<T>): Promise<T> {
  const g = globalThis as { Audio?: typeof Audio };
  const prevAudio = g.Audio;
  class MockAudio {
    src = '';
    volume = 0;
    currentTime = 0;
    paused = true;
    dataset: Record<string, string> = {};
    addEventListener() {}
    removeEventListener() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  }
  g.Audio = MockAudio as unknown as typeof Audio;
  try {
    return await fn();
  } finally {
    if (prevAudio === undefined) delete g.Audio;
    else g.Audio = prevAudio;
  }
}

test('Item 9: positional beds wait for explored fog; theme and district beds do not', async () => {
  const { selectAmbienceSlotAssignments } = await import('../src/engine/ambienceAudio.js');
  const explored = new Set<string>();
  const isExplored = (wx: number, wz: number) => explored.has(`${Math.floor(wx / TILE)},${Math.floor(wz / TILE)}`);
  const map = {
    mapTheme: { ambience: 'wind_dust' },
    ambientEmitters: [{ x: 100, z: 96, kind: 'flare', intensity: 1, sound: 'amb_flare_roar' }],
    sceneSites: [
      {
        id: 's',
        kitId: 'container_yard',
        state: 'intact',
        x: 92,
        z: 96,
        sound: 'amb_container_yard',
      },
    ],
    urbanDistricts: [{ id: 'd', kind: 'harbor', cx: 96, cz: 104, radius: 18 }],
  };
  const camera = { targetX: 96, targetZ: 96, height: 40, yaw: 0 };
  const kinds = (fn: ((wx: number, wz: number) => boolean) | null) =>
    selectAmbienceSlotAssignments(
      { map, camera, isExplored: fn } as unknown as Parameters<typeof selectAmbienceSlotAssignments>[0],
      6
    )
      .map((c) => c.sourceType)
      .sort();

  assert.deepEqual(kinds(isExplored), ['district', 'fallback'], 'black shroud: no emitter or site bed');
  explored.add('50,48'); // the flare emitter's tile
  assert.deepEqual(kinds(isExplored), ['district', 'emitter', 'fallback']);
  explored.add('46,48'); // the container yard site's tile
  assert.deepEqual(kinds(isExplored), ['district', 'emitter', 'fallback', 'site']);
  assert.deepEqual(kinds(null), ['district', 'emitter', 'fallback', 'site'], 'fog off: everything in range plays');
});

test('Item 11: the ambience bus joins the shared chain and does not apply master volume twice', async () => {
  const { AmbienceAudioEngine } = await import('../src/engine/ambienceAudio.js');
  const ctx = new TinyAudioContext();
  const compressor = makeNode({ name: 'compressor' });
  const queued: Array<{ priority: number; task: () => Promise<void> }> = [];
  const ambience = new AmbienceAudioEngine({ masterVolume: 0.5 });
  const fetched: unknown[] = [];
  await withMockFetch(
    (url) => {
      fetched.push(url);
      return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
    },
    async () => {
      ambience.unlock(ctx as unknown as AudioContext, {
        destination: compressor as unknown as AudioNode,
        enqueueLoad: (priority: number, task: () => Promise<void>) => {
          queued.push({ priority, task });
        },
      });
      const masterGain = ambience.masterGain as unknown as FakeAudioNode & { gain: FakeAudioParam };
      assert.deepEqual(masterGain.outputs, [compressor], 'the bus feeds the shared compressor');
      assert.equal(masterGain.gain.value, 1, 'master volume is left to the shared master gain');
      ambience.setMasterVolume(0.3);
      assert.equal(masterGain.gain.value, 1);
      ambience.setMuted(true);
      assert.equal(masterGain.gain.value, 0);
      ambience.setMuted(false);

      assert.equal(queued.length, 0, 'nothing loads at unlock');
      const map = {
        mapTheme: { ambience: 'wind_dust' },
        ambientEmitters: [{ x: 10, z: 10, kind: 'flare' }],
      };
      ambience.update(0.016, {
        map,
        camera: { targetX: 150, targetZ: 150, height: 40, yaw: 0 },
      } as unknown as Parameters<typeof ambience.update>[1]);
      await Promise.all(queued.map((q) => q.task()));
      assert.deepEqual(fetched.sort(), ['./assets/sfx/amb_flare.mp3', './assets/sfx/amb_wind.mp3']);
      assert.ok(
        queued.every((q) => q.priority === 3),
        'beds go through the shared queue'
      );
    }
  );

  // A standalone engine (no shared chain) still applies its own master volume.
  const solo = new AmbienceAudioEngine({ masterVolume: 0.5 });
  const soloCtx = new TinyAudioContext();
  solo.unlock(soloCtx as unknown as AudioContext);
  const soloGain = solo.masterGain as unknown as FakeAudioNode & { gain: FakeAudioParam };
  assert.equal(soloGain.gain.value, 0.5);
  assert.deepEqual(soloGain.outputs, [soloCtx.destination]);
});

test('Item 11: a decoded bed is levelled, loops past a crossfade, and replaces the procedural buffer', async () => {
  const { AmbienceAudioEngine, bedLevelTrim } = await import('../src/engine/ambienceAudio.js');
  const ctx = new TinyAudioContext();
  await withMockFetch(
    () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }),
    async () => {
      const ambience = new AmbienceAudioEngine();
      ambience.unlock(ctx as unknown as AudioContext);
      const map = { mapTheme: { ambience: 'wind_dust' } };
      const camera = { targetX: 96, targetZ: 96, height: 40, yaw: 0 };
      const updateArg = { map, camera } as unknown as Parameters<typeof ambience.update>[1];
      ambience.update(0.016, updateArg);
      const first = ctx.sources[0];
      assert.ok(first, 'the wind bed starts at once on the procedural buffer');
      assert.equal(first.loopStart, 0);

      await flush();
      await flush();
      assert.equal(ctx.decodes, 1);
      for (let i = 0; i < 40; i++) ambience.update(0.05, updateArg);
      const decodedSrc = ctx.sources.find((s) => s.buffer && s.buffer.sampleRate === 1000);
      assert.ok(decodedSrc && decodedSrc.buffer, 'the decoded buffer takes over');
      assert.equal(decodedSrc.loopStart, 0.25, 'loop starts after the folded crossfade');
      assert.equal(decodedSrc.loopEnd, 1);
      const level = decodedSrc.buffer.getChannelData(0)[500];
      assert.ok(Math.abs(level - 0.1 * bedLevelTrim('wind')) < 1e-6, 'the bed is trimmed to the common level');
    }
  );
});

test('Item 11: the loop crossfade removes the seam step and keeps the level', async () => {
  const { prepareLoopedBedChannels } = await import('../src/engine/ambienceAudio.js');
  const rate = 1000;
  const len = 4000;
  // A slow ramp: the raw file jumps from about +1 back to -1 at the seam.
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) raw[i] = -1 + (2 * i) / (len - 1);
  const data = raw.slice();
  const loopStart = prepareLoopedBedChannels([data], rate, 0.5, 0.25);
  assert.equal(loopStart, 250);
  const rawSeam = Math.abs(raw[0] - raw[len - 1]);
  const seam = Math.abs(data[loopStart] - data[len - 1]);
  let maxStep = 0;
  for (let i = loopStart + 1; i < len; i++) maxStep = Math.max(maxStep, Math.abs(data[i] - data[i - 1]));
  assert.ok(rawSeam > 1.9);
  assert.ok(seam <= maxStep * 1.01, `seam step ${seam} is no larger than a step inside the loop (${maxStep})`);
  assert.ok(Math.abs(data[1000] - raw[1000] * 0.5) < 1e-6, 'samples outside the fade are only trimmed');
  assert.equal(prepareLoopedBedChannels([new Float32Array(4)], rate), 0, 'too short to crossfade');
});

test('Item 11: emitters are re-ranked about ten times a second, and at once after a camera jump', async () => {
  const { AmbienceAudioEngine } = await import('../src/engine/ambienceAudio.js');
  const ctx = new TinyAudioContext();
  await withMockFetch(
    () => Promise.resolve({ ok: false, status: 404 }),
    async () => {
      const ambience = new AmbienceAudioEngine();
      ambience.unlock(ctx as unknown as AudioContext);
      let scans = 0;
      const emitters = [{ x: 100, z: 96, kind: 'flare', intensity: 1 }];
      const map = {
        mapTheme: { ambience: 'wind_dust' },
        get ambientEmitters() {
          scans++;
          return emitters;
        },
      };
      const camera = { targetX: 96, targetZ: 96, height: 40, yaw: 0 };
      const mkArg = (cam: typeof camera) => ({ map, camera: cam }) as unknown as Parameters<typeof ambience.update>[1];
      ambience.update(1 / 60, mkArg(camera));
      // A camera jump re-ranks on the same frame; that also measures the reads one ranking makes.
      scans = 0;
      ambience.update(1 / 60, mkArg({ ...camera, targetX: 160 }));
      const perRank = scans;
      assert.ok(perRank > 0, 'a camera jump re-ranks on the same frame');
      ambience.update(1 / 60, mkArg(camera));
      scans = 0;
      for (let i = 0; i < 60; i++) ambience.update(1 / 60, mkArg(camera));
      const ranks = scans / perRank;
      assert.ok(ranks >= 9 && ranks <= 11, `one second of frames ranks ${ranks} times`);
    }
  );
});

test('Item 10: a loaded save plays no cue for landmarks already explored; the next new one plays', async () => {
  const { MusicEngine } = await import('../src/engine/music.js');
  await withMockAudio(() => {
    const music = new MusicEngine();
    const played: string[] = [];
    music.playDiscoveryStinger = (id: string) => {
      played.push(id);
      return true;
    };
    const explored = new Set(['10,10', '30,30']);
    const sim = {
      tick: 5000,
      map: {
        size: 64,
        sceneSites: [
          { id: 'a', kitId: 'waterfront_cargo_harbor', tx: 10, tz: 10 },
          { id: 'b', kitId: 'crashed_ship', tx: 30, tz: 30 },
          { id: 'c', kitId: 'refinery_flare_works', tx: 50, tz: 50 },
        ],
      },
      fog: { isExplored: (tx: number, tz: number) => explored.has(`${tx},${tz}`) },
    } as unknown as Parameters<InstanceType<typeof MusicEngine>['checkLandmarkDiscovery']>[0];
    // Loading a save sets the match context, which clears the discovered set; the fog comes back explored.
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', mapSeed: 1 });
    for (let f = 0; f < 5; f++) assert.equal(music.checkLandmarkDiscovery(sim), null);
    assert.deepEqual([...played], [], 'no cue for what the save had already explored');
    explored.add('50,50');
    const next = music.checkLandmarkDiscovery(sim);
    assert.deepEqual(played, [next]);
    assert.equal(played.length, 1, 'the newly explored landmark plays one cue');
  });
});

test('Question on #91: mist plays no bed (the pump hiss is removed), not the harbour bed', async () => {
  const { resolveSoundBedKind } = await import('../src/engine/ambienceAudio.js');
  assert.equal(resolveSoundBedKind('mist'), null);
  assert.equal(resolveSoundBedKind('amb_greenhouse_mist'), null);
  assert.equal(resolveSoundBedKind('amb_conservatory_mist'), null);
  assert.equal(resolveSoundBedKind('amb_harbor_wash'), 'harbor', 'harbour kits keep the harbour bed');
});

type MusicPoolMode = 'ambient' | 'beatless' | 'battle';
/** The pool a match opens with: the map's and theme pack's own slots lead it. */
const resolveMusicPool = (music: unknown, mode: MusicPoolMode): string[] =>
  (music as { _resolvePool: (m: MusicPoolMode, preferMapSlots: boolean) => string[] })._resolvePool(mode, true);

test('Music order (#35, #92): map slots lead the match-start pool; the theme pack follows, and leads on a procedural map', async () => {
  const { MusicEngine, SOUNDTRACK_CATALOG, THEME_MUSIC_PACKS } = await import('../src/engine/music.js');
  const { PRESET_MAP_THEMES, PROCEDURAL_MAP_THEMES } = await import('../src/game/map/mapThemes.js');
  await withMockAudio(() => {
    const music = new MusicEngine();
    const packTracks = (slot: { ambient: string; beatless: string; battle: string }, mode: MusicPoolMode) =>
      mode === 'battle' ? [slot.battle] : mode === 'beatless' ? [slot.beatless] : [slot.ambient, slot.beatless];
    const presets = Object.keys(SOUNDTRACK_CATALOG.maps).filter((id) => PRESET_MAP_THEMES[id]);
    assert.equal(presets.length, 27, 'all 27 presets have music slots and a theme');
    for (const mapId of presets) {
      const mapSlot = SOUNDTRACK_CATALOG.maps[mapId];
      const pack = THEME_MUSIC_PACKS[PRESET_MAP_THEMES[mapId].music];
      assert.ok(pack, `${mapId} has a theme pack`);
      music.mapId = mapId;
      music.themeMusic = PRESET_MAP_THEMES[mapId].music;
      for (const mode of ['ambient', 'beatless', 'battle'] as const) {
        const pool = resolveMusicPool(music, mode);
        const own =
          mode === 'battle'
            ? [mapSlot.battle]
            : mode === 'beatless'
              ? [mapSlot.beatless]
              : [mapSlot.ambient, mapSlot.beatless];
        assert.ok(own.includes(pool[0]), `${mapId} ${mode}: first track ${pool[0]} is one of the map's slots`);
        if (mapSlot.exclusivePool) continue;
        const lastOwn = Math.max(...own.map((id) => pool.indexOf(id)));
        for (const id of packTracks(pack, mode)) {
          const at = pool.indexOf(id);
          assert.ok(at > lastOwn, `${mapId} ${mode}: pack track ${id} at ${at} follows the map's slots`);
        }
      }
    }
    music.mapId = 'procedural';
    for (const theme of Object.values(PROCEDURAL_MAP_THEMES)) {
      music.themeMusic = theme.music;
      const pack = THEME_MUSIC_PACKS[theme.music];
      for (const mode of ['ambient', 'beatless', 'battle'] as const) {
        const pool = resolveMusicPool(music, mode);
        assert.equal(pool[0], packTracks(pack, mode)[0], `procedural ${theme.id} ${mode}: the pack leads`);
      }
    }
  });
});

test('Music shuffle: after the map song opens a match, every change of song picks a random track not just heard', async () => {
  const { MusicEngine, SOUNDTRACK_CATALOG, TRACK_MAP } = await import('../src/engine/music.js');
  type MusicPriv = {
    _currentTrackId: string;
    _transitionMode(mode: string): void;
    _advanceTrack(immediate?: boolean): void;
  };
  const priv = (m: unknown) => m as MusicPriv;
  const isCombat = (id: string) => TRACK_MAP[id]?.mood === 'battle' || TRACK_MAP[id]?.mood === 'cataclysm';
  const slot = SOUNDTRACK_CATALOG.maps.rustbasin;
  await withMockAudio(() => {
    const firstBattle = new Set<string>();
    let firstBattleWasMapSlot = 0;
    const firstCalmAfterBattle = new Set<string>();
    const runs = 30;
    for (let run = 0; run < runs; run++) {
      const music = new MusicEngine();
      const now = () => priv(music)._currentTrackId;
      music.setContext({ mode: 'ambient', mapId: 'rustbasin', mapSeed: run, factionId: 'ironbloom' });
      assert.equal(now(), slot.ambient, 'the map song opens the match');
      const calm = [now()];
      const combat: string[] = [];

      priv(music)._transitionMode('battle');
      combat.push(now());
      firstBattle.add(now());
      if (now() === slot.battle) firstBattleWasMapSlot++;

      priv(music)._transitionMode('ambient');
      calm.push(now());
      firstCalmAfterBattle.add(now());

      priv(music)._transitionMode('battle');
      combat.push(now());
      music.setContext({ mode: 'cataclysm' });
      combat.push(now());
      music.setContext({ mode: 'ambient' });
      calm.push(now());
      priv(music)._advanceTrack(false);
      calm.push(now());

      assert.ok(combat.every(isCombat), 'battle and cataclysm play combat tracks');
      assert.ok(
        calm.every((id) => TRACK_MAP[id]?.mood === 'ambient'),
        'calm stretches play calm tracks'
      );
      assert.equal(new Set(combat).size, combat.length, `run ${run}: no combat track repeats (${combat.join(', ')})`);
      assert.equal(new Set(calm).size, calm.length, `run ${run}: no calm track repeats (${calm.join(', ')})`);
    }
    assert.ok(firstBattle.size >= 8, `the first battle track varies (${firstBattle.size} distinct in ${runs} runs)`);
    assert.ok(
      firstBattleWasMapSlot < runs / 3,
      `the map's battle track is not favoured (${firstBattleWasMapSlot}/${runs})`
    );
    assert.ok(firstCalmAfterBattle.size >= 10, `the calm track after a battle varies (${firstCalmAfterBattle.size})`);
    assert.ok(
      !firstCalmAfterBattle.has(slot.ambient),
      'the calm track after a battle is never the map song just heard'
    );
  });
});

/** A preset map with a theme pack and a procedural map with a theme pack, for the music-access tests. */
async function musicAccessSetups() {
  const { MusicEngine, TRACK_MAP, THEME_MUSIC_PACKS } = await import('../src/engine/music.js');
  const { PRESET_MAP_THEMES, PROCEDURAL_MAP_THEMES } = await import('../src/game/map/mapThemes.js');
  const setups = [
    { mapId: 'blackout_megaplex', themeMusic: PRESET_MAP_THEMES.blackout_megaplex.music },
    { mapId: 'procedural', themeMusic: PROCEDURAL_MAP_THEMES.wasteland.music },
  ];
  for (const s of setups) assert.ok(THEME_MUSIC_PACKS[s.themeMusic], `${s.mapId} has a theme pack`);
  const available = Object.values(TRACK_MAP).filter((t) => t && t.available !== false && !t.themeScope);
  const calmIds = available.filter((t) => t.mood === 'ambient').map((t) => t.id);
  return { MusicEngine, TRACK_MAP, setups, available, calmIds };
}

test('Music access: the jukebox lists and manually plays every calm track on a themed preset and procedural map', async () => {
  const { MusicEngine, TRACK_MAP, setups, calmIds } = await musicAccessSetups();
  const themeCalm = calmIds.filter((id) => id.startsWith('theme-'));
  assert.equal(themeCalm.length, 5, 'five of the eight theme-pack tracks are calm; the other three are battle');
  await withMockAudio(async () => {
    for (const { mapId, themeMusic } of setups) {
      const music = new MusicEngine();
      music.setContext({ mode: 'ambient', mapId, themeMusic, mapSeed: 7 });
      const listed = music.getCatalog().map((e) => e.id);
      assert.deepEqual([...listed].sort(), [...calmIds].sort(), `${mapId}: the jukebox lists every calm track`);
      for (const id of calmIds) {
        assert.equal(music.playTrack(id, { manual: true }), true, `${mapId}: ${id} plays manually`);
        const state = music.getState();
        assert.equal(state.trackId, id, `${mapId}: ${id} is the playing track`);
        assert.equal(state.manualMode, true, `${mapId}: ${id} plays in manual mode`);
      }
      for (const t of Object.values(TRACK_MAP)) {
        if (t.mood === 'battle' || t.mood === 'cataclysm') assert.equal(music.playTrack(t.id, { manual: true }), false);
      }
    }
  });
});

test('Music access: each rotation pool holds every track of its mood exactly once; the order only changes its front', async () => {
  const { MusicEngine, setups, available } = await musicAccessSetups();
  const expected = {
    ambient: available.filter((t) => t.mood === 'ambient'),
    beatless: available.filter((t) => t.mood === 'ambient' && t.beatless),
    battle: available.filter((t) => t.mood === 'battle' || t.mood === 'cataclysm'),
  };
  await withMockAudio(async () => {
    for (const { mapId, themeMusic } of setups) {
      const music = new MusicEngine();
      music.mapId = mapId;
      music.themeMusic = themeMusic;
      for (const mode of ['ambient', 'beatless', 'battle'] as const) {
        const pool = resolveMusicPool(music, mode);
        assert.equal(new Set(pool).size, pool.length, `${mapId} ${mode}: no track repeats`);
        assert.deepEqual(
          [...pool].sort(),
          expected[mode].map((t) => t.id).sort(),
          `${mapId} ${mode}: every track of the mood is in the pool`
        );
      }
    }
  });
});

test('Music access: next reaches every calm track within two passes, previous within one, from several starts', async () => {
  const { MusicEngine, TRACK_MAP, setups, calmIds } = await musicAccessSetups();
  const n = calmIds.length;
  const starts = calmIds.filter((_, i) => i % 5 === 0);
  await withMockAudio(async () => {
    for (const { mapId, themeMusic } of setups) {
      for (const start of starts) {
        for (const [dir, limit] of [
          ['next', 2 * n],
          ['prev', n - 1],
        ] as const) {
          const music = new MusicEngine();
          music.setContext({ mode: 'ambient', mapId, themeMusic, mapSeed: 7 });
          assert.equal(music.playTrack(start, { manual: true }), true);
          const seen = new Set([start]);
          let steps = 0;
          while (seen.size < n && steps < limit) {
            if (dir === 'next') music.nextTrack();
            else music.prevTrack();
            steps++;
            const id = music.getState().trackId;
            assert.ok(id);
            assert.equal(TRACK_MAP[id]?.mood, 'ambient', `${mapId} ${dir} from ${start}: ${id} is a calm track`);
            seen.add(id);
          }
          assert.equal(
            seen.size,
            n,
            `${mapId} ${dir} from ${start}: ${seen.size} of ${n} calm tracks in ${steps} steps`
          );
        }
      }
    }
  });
});

test('Item 12 (stage 2): a flare sprite learns its prop was destroyed only while the prop is in sight', async () => {
  const { collectEmissiveSpriteCandidates } = await import('../src/engine/render/fxPass.js');
  const fog = makeTileFog(1);
  const ctx = { ignoreFog: false };
  const sim = { fog, map: { sceneSites: [] }, buildings: [] };
  const isVisible = makeWorldVisibleCheck(ctx, sim);
  const stack: FakeProp = { type: 'refineryColumnCluster', x: 60, y: 0, z: 60, colorStyle: 0 };
  const props = [stack];
  const sprites = () => collectEmissiveSpriteCandidates(props, { isWorldVisible: isVisible }).length;

  assert.equal(sprites(), 1);
  stack.state = 'destroyed'; // destroyed in fog
  assert.equal(sprites(), 1, 'fog keeps the sprite the player last saw, as the column and light map do');
  setTileFog(fog, 60, 60, 3, 2);
  assert.equal(sprites(), 0, 'in sight, the sprite goes out');
  setTileFog(fog, 60, 60, 3, 1);
  assert.equal(sprites(), 0, 'and stays out in fog afterwards');
  assert.equal(
    collectEmissiveSpriteCandidates([{ ...stack, state: 'destroyed' }]).length,
    0,
    'no vision callback: live state'
  );
});
