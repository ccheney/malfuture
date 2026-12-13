import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { placeNearSpawn } from './helpers.js';
import { Simulation } from '../src/game/simulation.js';
import { FOG_UNEXPLORED, FOG_EXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { MAP_SIZE, TILE_SIZE, Mat4 } from '../src/engine/math.js';
import {
  exportFogMemory,
  getRememberedBridge,
  getRememberedChoke,
  getRememberedCryoLeak,
  getRememberedGarrison,
  getRememberedGeoVent,
  getRememberedScrapField,
  getRememberedTransformer,
  syncFogMemory,
} from '../src/game/fogMemory.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  isIonStormActive,
  shouldPlayHudStrategySfx,
  shouldPlaySimStrategyAudio,
} from '../src/game/visibilityHelpers.js';
import { getInspectableMapObjects, describeMapObject } from '../src/game/mapObjects.js';
import { getUnitStealthFade, Wave2Renderer } from '../src/engine/wave2Renderer.js';
import { entityPassMethods } from '../src/engine/render/entityPass.js';
import { placementOverlayMethods } from '../src/engine/render/placementOverlay.js';
import { lightingMethods } from '../src/engine/render/lighting.js';
import { instancedBatchesMethods } from '../src/engine/render/instancedBatches.js';
import { fxPrimitivesMethods } from '../src/engine/render/fxPrimitives.js';
import { MinimapController } from '../src/ui/minimap.js';
import { renderMinimapLensOverlay } from '../src/ui/hudV2.js';
import { InputController } from '../src/game/input.js';
import { buildVisibleSnapshot, WebMcpBridge } from '../src/net/webmcp.js';
import type { FogOfWar } from '../src/game/fogOfWar.js';
import { asSimLike, must } from './simBatchHelpers.js';

interface Canvas2dCall {
  op: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  r?: number;
  fill?: string;
  stroke?: string;
}

function makeCanvas2dMock() {
  const calls: Canvas2dCall[] = [];
  const noop = () => {};
  const rawCtx: Record<string | symbol, unknown> = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: (x: number, y: number, w: number, h: number) =>
      calls.push({ op: 'fillRect', x, y, w, h, fill: String(rawCtx.fillStyle) }),
    strokeRect: (x: number, y: number, w: number, h: number) =>
      calls.push({ op: 'strokeRect', x, y, w, h, stroke: String(rawCtx.strokeStyle) }),
    arc: (x: number, y: number, r: number) =>
      calls.push({ op: 'arc', x, y, r, fill: String(rawCtx.fillStyle), stroke: String(rawCtx.strokeStyle) }),
    moveTo: noop,
    lineTo: noop,
    beginPath: noop,
    closePath: noop,
    fill: () => calls.push({ op: 'fill', fill: String(rawCtx.fillStyle) }),
    stroke: () => calls.push({ op: 'stroke', stroke: String(rawCtx.strokeStyle) }),
    save: noop,
    restore: noop,
    setLineDash: noop,
    drawImage: noop,
    clearRect: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: noop,
  };
  const ctx = new Proxy(rawCtx, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return noop;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

test('only visible segments, bridge spans and pumps refresh team fog memory', () => {
  const fog = { size: 8, grid: new Uint8Array(64) };
  const bridge = {
    id: 3,
    hp: 50,
    span: [
      { x: 2, z: 8 },
      { x: 6, z: 4 },
    ],
  };
  const choke = { id: 4, hp: 80, x: 4, z: 10, x2: 6, z2: 4 };
  const leak = { id: 5, sealed: true, pumpX: 6, pumpZ: 4 };
  const sim = {
    worldMechanics: { bridges: [bridge], collapsibleChokes: [choke] },
    hazards: { cryoLeaks: [leak] },
  };
  fog.grid[0] = FOG_VISIBLE;
  syncFogMemory(sim, 1, fog);
  assert.deepEqual(exportFogMemory(sim), []);
  const tile = 2 * fog.size + 3;
  fog.grid[tile] = FOG_VISIBLE;
  syncFogMemory(sim, 1, fog);
  const memory = exportFogMemory(sim);
  assert.equal(memory[0][1].length, 3);
  fog.grid[tile] = FOG_EXPLORED;
  bridge.hp = 21;
  choke.hp = 34;
  leak.sealed = false;
  syncFogMemory(sim, 1, fog);
  syncFogMemory(sim, 2, fog);
  assert.deepEqual(exportFogMemory(sim), memory);
  assert.equal(getRememberedBridge(sim, bridge, 1, false, fog).hp, 50);
  assert.equal(getRememberedChoke(sim, choke, 1, false, fog).hp, 80);
  assert.equal(getRememberedCryoLeak(sim, leak, 1, false, fog).sealed, true);
  assert.equal(getRememberedChoke(sim, choke, 1, false, fog, 0, 0).hp, 34);
  fog.grid[tile] = FOG_VISIBLE;
  assert.equal(getRememberedBridge(sim, bridge, 1, false, fog).hp, 21);
  assert.equal(getRememberedCryoLeak(sim, leak, 1, false, fog).sealed, false);
});

test('Issue #219 (1): fogMemory resolveGrid honors { data, size } overrides & remembers extended fields', () => {
  const sim = new Simulation();
  const grid = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(FOG_VISIBLE);
  const resolvedOverride = { data: grid, size: MAP_SIZE };

  const gv: { id: string; x: number; z: number; suppressed: boolean; tappedBuildingId: number | null } = {
    id: 'gv1',
    x: 50,
    z: 50,
    suppressed: false,
    tappedBuildingId: null,
  };
  const cl = { id: 'cl1', x: 55, z: 55, sealed: false, sealProgress: 0 };
  const xf = { id: 'xf1', x: 60, z: 60, destroyed: false, hp: 220 };
  const gr = {
    id: 'gr1',
    x: 70,
    z: 70,
    owner: -1,
    occupants: [] as number[],
    destroyed: false,
    hp: 1200,
    maxHp: 1200,
  };
  const br = {
    id: 'br1',
    x: 80,
    z: 80,
    state: 'intact',
    holoTeam: -1,
    hp: 900,
    maxHp: 900,
    holoTimer: 0,
  };
  const ch = {
    id: 'ch1',
    x: 90,
    z: 90,
    state: 'intact',
    hp: 240,
    maxHp: 240,
    debrisHp: 350,
    debrisMaxHp: 350,
  };
  const sf = { id: 'sf1', x: 100, z: 100, amount: 1400, maxAmount: 1400, depleted: false };

  const assertRememberedInitial = () => {
    const simLike = asSimLike(sim);
    assert.equal(getRememberedGeoVent(simLike, gv, 0, false, resolvedOverride).suppressed, false);
    assert.equal(getRememberedCryoLeak(simLike, cl, 0, false, resolvedOverride).sealed, false);
    assert.equal(getRememberedTransformer(simLike, xf, 0, false, resolvedOverride).destroyed, false);
    assert.equal(getRememberedGarrison(simLike, gr, 0, false, resolvedOverride).destroyed, false);
    assert.equal(getRememberedGarrison(simLike, gr, 0, false, resolvedOverride).hp, 1200);
    assert.equal(getRememberedBridge(simLike, br, 0, false, resolvedOverride).holoTimer, 0);
    assert.equal(getRememberedChoke(simLike, ch, 0, false, resolvedOverride).debrisHp, 350);
    assert.equal(getRememberedScrapField(simLike, sf, 0, false, resolvedOverride).amount, 1400);
    assert.equal(getRememberedScrapField(simLike, sf, 0, false, resolvedOverride).depleted, false);
  };

  // Record while FOG_VISIBLE through resolvedOverride ({ data, size })
  assertRememberedInitial();

  // Drop vision to FOG_EXPLORED and mutate live state out of sight
  grid.fill(FOG_EXPLORED);
  gv.suppressed = true;
  gv.tappedBuildingId = 999;
  cl.sealed = true;
  xf.destroyed = true;
  xf.hp = 0;
  gr.hp = 320;
  gr.destroyed = true;
  br.state = 'holo';
  br.holoTimer = 33;
  ch.state = 'collapsed';
  ch.debrisHp = 110;
  sf.amount = 0;
  sf.depleted = true;

  assertRememberedInitial();
});

test('Issue #219 (2): updateTeamFog grants garrison/relic vision, ion_storm halves reconZones, and enemy pings suppress concealed units & armed sleepers', () => {
  const sim = new Simulation();
  sim.localTeam = 0;

  // Test updateTeamFog for team 1 with garrison, relic, and ion_storm reconZone
  const garr = { id: 901, x: 48, z: 48, owner: 1, destroyed: false, occupants: [] as number[] };
  sim.worldMechanics.garrisons.push(garr);
  sim.relics.relics.push({
    id: 902,
    x: 160,
    z: 160,
    exposed: true,
    carrierId: null,
    socketBuildingId: null,
  });
  sim.disasters.ionStormActive = true;
  sim.reconZones.push({
    team: 1,
    tx: 40,
    tz: 40,
    x: 40.5 * TILE_SIZE,
    z: 40.5 * TILE_SIZE,
    radiusTiles: 10,
    life: 5,
    maxLife: 5,
  });

  const t1Fog = sim.updateTeamFog(1) as unknown as FogOfWar;
  assert.equal(t1Fog.isVisible(Math.floor(48 / TILE_SIZE), Math.floor(48 / TILE_SIZE)), true);
  assert.equal(t1Fog.isVisible(Math.floor(160 / TILE_SIZE), Math.floor(160 / TILE_SIZE)), true);
  // 10 tiles halved to 5 -> tile 48 (8 away) stays hidden, tile 43 (3 away) is visible
  assert.equal(t1Fog.isVisible(43, 40), true);
  assert.equal(t1Fog.isVisible(48, 40), false);

  // Place own tank 16u away from concealed enemies (within Tank 24u sight so tiles are FOG_VISIBLE, outside detector proximity)
  sim.disasters.ionStormActive = false;
  sim.alertPings.length = 0;
  const ownTank = must(sim.spawnUnit(0, 'tank', 108, 120));
  const park = { id: 'sp1', x: 124, z: 120, radius: 10 };
  sim.hazards.stealthParks.push(park);
  const concealedEnemy = must(sim.spawnUnit(1, 'droid', 124, 120));
  concealedEnemy.inStealthPark = true;
  const sleeperEnemy = sim.placeBuilding(1, 'sleeper', Math.floor(126 / TILE_SIZE), Math.floor(120 / TILE_SIZE), {
    free: true,
    instant: true,
  });
  if (sleeperEnemy) {
    sleeperEnemy.sleeperState = 'armed';
    sleeperEnemy.stealthed = true;
    sleeperEnemy.x = 126;
    sleeperEnemy.z = 120;
  }

  sim._updateFog();
  const enemyAlerts = sim.alertPings.filter((p) => p.label === 'ENEMY DETECTED');
  assert.equal(enemyAlerts.length, 0);
  assert.ok(ownTank.id > 0);
});

test('Issue #219 (3): 3D renderer, shaders, Wave2 tracks/wakes, ambient/debris batches, radar/orbital pings hide concealed & fogged threats', () => {
  // Shader shroud sampling in wave2Fx.frag + vWorldPos in fxOverlay.vert
  const vertSrc = fs.readFileSync('src/engine/shaders/fxOverlay.vert', 'utf8');
  const fragSrc = fs.readFileSync('src/engine/shaders/wave2Fx.frag', 'utf8');
  assert.match(vertSrc, /out vec3 vWorldPos;/);
  assert.match(fragSrc, /uniform sampler2D uFogTex;/);
  assert.match(fragSrc, /uIgnoreFog < 0\.5 && uMapWorldSize > 0\.0/);

  // getUnitStealthFade handles cryo steam clouds
  const unitInSteam = { id: 1, x: 40, z: 40, inSteamCloud: true };
  assert.ok(getUnitStealthFade(unitInSteam, null) > 0.7);
  const unitNearCryo = { id: 2, x: 50, z: 50 };
  const fakeSimSteam = {
    hazards: { cryoLeaks: [{ x: 51, z: 50, sealed: false, steamTimer: 4, radius: 5 }] },
  };
  assert.ok(getUnitStealthFade(unitNearCryo, fakeSimSteam) > 0.7);

  // Wave2Renderer hides enemy tracks & wakes when unrevealed or concealed, and syncs trackX/trackZ
  const w2 = new Wave2Renderer(null as any, {});
  const biomes = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1); // DIRT (for tracks), one FORD tile at (40,40)
  const fogHiddenSim: any = {
    localTeam: 0,
    tick: 1,
    time: 1,
    map: { size: MAP_SIZE, biomes },
    fog: {
      isWorldVisible: (wx: number) => wx < 50,
      isExplored: (tx: number) => tx * TILE_SIZE < 50,
    },
    units: [
      { id: 10, team: 1, type: 'tank', x: 100, z: 100, hp: 100, yaw: 0, stealthed: false },
      { id: 11, team: 1, type: 'skimmer', x: 100, z: 102, hp: 100, yaw: 0, movementClass: 'hover', stealthed: false },
    ],
    buildings: [],
  };
  w2.update(fogHiddenSim, 1, 0.05);
  fogHiddenSim.tick = 2;
  fogHiddenSim.units[0].x = 120;
  fogHiddenSim.units[1].x = 120;
  w2.update(fogHiddenSim, 1.05, 0.05);
  assert.equal(w2._tracks.length, 0);
  assert.equal(w2._wakeCount, 0);
  assert.equal(w2._unitMotion.get(10)?.trackX, 120);

  // Move to x = 40 (visible) while stealthed: still no tracks or wakes
  fogHiddenSim.units[0].x = 40;
  fogHiddenSim.units[0].stealthed = true;
  fogHiddenSim.units[1].x = 40;
  fogHiddenSim.units[1].stealthed = true;
  w2.update(fogHiddenSim, 1.1, 0.05);
  assert.equal(w2._tracks.length, 0);
  assert.equal(w2._wakeCount, 0);

  // Composite FX track culling drops tracks in unexplored shroud
  w2._tracks.push({
    ax: 150,
    ay: 0,
    az: 150,
    bx: 152,
    by: 0,
    bz: 152,
    hw: 0.2,
    col: [0.1, 0.1, 0.1],
    life: 10,
    maxLife: 10,
  });
  const trackCamera = { targetX: 150, targetZ: 150, height: 40 };
  w2._stampTrack(150.5, 0, 150.5, 152.5, 0.2, 150.5, 0.2, 0.1, [0.3, 0.2, 0.1]);
  w2._fxBuf.count = 0;
  w2._buildCompositeFxGeometry(fogHiddenSim, trackCamera, 1.2);
  assert.equal(w2._fxBuf.count, 0);
  fogHiddenSim.fog.isExplored = (tx: number, tz: number) =>
    tx === Math.floor(150 / TILE_SIZE) && tz === Math.floor(150 / TILE_SIZE);
  w2._buildCompositeFxGeometry(fogHiddenSim, trackCamera, 1.2);
  assert.ok(w2._fxBuf.count > 0);
  assert.equal(w2._fxBuf.data[17], 8, 'the first FX instance is the revealed tread track');
  assert.equal(w2._fxBuf.data[21 + 17], 8);
  assert.equal(w2._fxBuf.data[21 + 2], Math.fround(150.2));
  assert.equal(w2._fxBuf.data[42 + 2], Math.fround(150.6));
  w2._fxBuf.begin();
  fogHiddenSim.fog.isExplored = () => false;
  w2._buildCompositeFxGeometry(fogHiddenSim, trackCamera, 1.3);
  assert.equal(w2._fxBuf.count, 0, 'cached tread dimensions never bypass shroud checks');

  // fxPrimitives: _pushRadarContactPings, _pushOrbitalSatSwath, ion_storm reconZones, burnupSats
  const pushedQuads: unknown[][] = [];
  const pushedLines: unknown[][] = [];
  const fakeRendererCtx: any = {
    ignoreFog: false,
    _isFriendlyTeam: (s: { localTeam?: number } | null, t: number) => t === (s?.localTeam ?? 0),
    _isWorldVisible: (_s: unknown, wx: number) => wx < 50,
    _isBuildingExplored: (_s: unknown, tx: number) => tx * TILE_SIZE < 50,
    sampleTerrainHeight: () => 0,
    _pushBillboardQuad: (...args: unknown[]) => pushedQuads.push(args),
    _pushRadarContactPings: fxPrimitivesMethods._pushRadarContactPings,
    _pushOrbitalContactPings: fxPrimitivesMethods._pushOrbitalContactPings,
    _pushOrbitalSatSwath: fxPrimitivesMethods._pushOrbitalSatSwath,
    _pushGroundLine: (...args: unknown[]) => pushedLines.push(args),
    _pushGroundQuad: (...args: unknown[]) => pushedQuads.push(args),
    _pushVerticalColumn: () => {},
    _pushRadarDisc: () => {},
    _pushParticle: () => {},
    _randP: () => 0.99,
    _getEntityTeamColors: () => ({ primary: [1, 1, 1], secondary: [1, 1, 1], accent: [1, 1, 1] }),
    _getBuildingModel: () => ({ parts: [{ mesh: {}, offset: [0, 0, 0] }] }),
    _getUnitModel: () => ({ parts: [{ mesh: {}, offset: [0, 0, 0] }] }),
    modelLibrary: {},
  };
  const fxSim: any = {
    localTeam: 0,
    units: [{ id: 1, team: 1, type: 'droid', x: 20, z: 20, hp: 50, stealthed: true }],
    buildings: [
      {
        id: 2,
        team: 1,
        type: 'sleeper',
        x: 22,
        z: 22,
        hp: 100,
        stealthed: true,
        sleeperState: 'armed',
      },
    ],
  };
  fakeRendererCtx._pushRadarContactPings(fxSim, 20, 20, 20, 0, {});
  assert.equal(pushedQuads.length, 0);

  // Enemy burnupSat outside live vision is skipped even if pad was explored
  fxPrimitivesMethods._pushOrbitalLaunchAndBurnupFx.call(
    fakeRendererCtx,
    {
      localTeam: 0,
      orbitalSats: [{ team: 1, burnupSats: [{ team: 1, x: 180, y: 10, z: 180, age: 1, duration: 4 }] }],
    } as any,
    {} as any,
    1
  );
  assert.equal(pushedLines.length, 0);

  // instancedBatches hides enemy wreckage/civilians in fog and invalidates cache on fog.version change
  const uploaded: number[] = [];
  const debrisBatch = { maxCount: 10, count: 0, vbo: {}, instData: new Float32Array(80) };
  const batchCtx: any = {
    gl: {
      ARRAY_BUFFER: 1,
      DYNAMIC_DRAW: 2,
      bindBuffer: () => {},
      bufferData: () => {},
      bufferSubData: (_t: unknown, _o: unknown, slice: { length: number }) => uploaded.push(slice.length),
    },
    ignoreFog: false,
    _debrisBatches: {
      rubbleMound: debrisBatch,
      unitWreck: { maxCount: 10, count: 0, vbo: {}, instData: new Float32Array(80) },
    },
    _ambientBatches: {
      hoverCar: { maxCount: 10, count: 0, vbo: {}, instData: new Float32Array(80) },
      groundCar: { maxCount: 10, count: 0, vbo: {}, instData: new Float32Array(80) },
      civilian: { maxCount: 10, count: 0, vbo: {}, instData: new Float32Array(80) },
    },
    _isWorldVisible: (s: { revealX?: number }, wx: number) => wx <= (s.revealX ?? 0),
    sampleTerrainHeight: () => 0,
    _computeAmbientCullBounds: () => ({ minX: 0, maxX: 250, minZ: 0, maxZ: 250 }),
  };
  const batchSim: any = {
    revealX: 10,
    fog: { version: 1 },
    rubblePiles: [{ id: 1, x: 50, z: 50 }],
    civilians: [{ id: 2, x: 50, z: 50 }],
  };
  const syncDebrisAndAmbient = () => {
    instancedBatchesMethods._updateDebrisBatches.call(batchCtx, batchSim, {
      minX: 0,
      maxX: 250,
      minZ: 0,
      maxZ: 250,
    });
    instancedBatchesMethods._updateAmbientBatches.call(batchCtx, batchSim, {} as any);
  };
  syncDebrisAndAmbient();
  assert.equal(debrisBatch.count, 0);
  assert.equal(batchCtx._ambientBatches.civilian.count, 0);

  // Reveal x=50 and increment fog.version -> debris cache recomputes
  batchSim.revealX = 100;
  batchSim.fog.version = 2;
  syncDebrisAndAmbient();
  assert.equal(debrisBatch.count, 1);
  assert.equal(batchCtx._ambientBatches.civilian.count, 1);

  // Verify helpers imported in lighting, entityPass, and placementOverlay exist and function as expected
  assert.equal(typeof entityPassMethods._buildRenderables, 'function');
  assert.equal(typeof (placementOverlayMethods as Record<string, unknown>)._drawFxOverlay, 'undefined'); // check loaded
  assert.equal(typeof lightingMethods._gatherPointLights, 'function');
  assert.equal(isIonStormActive({ disasters: { ionStormActive: true } } as any), true);
});

test('Issue #219 (4): Minimap, HUD lenses, Input picking/orders & Combat drop concealed, hidden sleepers & black-fog objects', () => {
  // Minimap skips concealed units, armed enemy sleepers, and enemy orbitalSats; halves reconZones in ion_storm
  const { ctx, calls } = makeCanvas2dMock();
  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  g.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => makeCanvas2dMock().ctx }),
    getElementById: () => null,
  };
  const fogGrid = new Uint8Array(MAP_SIZE * MAP_SIZE).fill(FOG_VISIBLE);
  const mmSim: any = {
    localTeam: 0,
    map: {
      size: MAP_SIZE,
      terrainHeights: new Float32Array(MAP_SIZE * MAP_SIZE),
      biomes: new Uint8Array(MAP_SIZE * MAP_SIZE),
    },
    fog: { grid: fogGrid },
    teams: [{ faction: 'vitrix' }, { faction: 'ironbloom' }],
    disasters: { ionStormActive: true },
    buildings: [
      {
        id: 1,
        team: 1,
        type: 'sleeper',
        tx: 10,
        tz: 10,
        w: 1,
        h: 1,
        hp: 100,
        stealthed: true,
        sleeperState: 'armed',
      },
    ],
    units: [{ id: 2, team: 1, type: 'tank', x: 50, z: 50, hp: 100, cloaked: true }],
    reconZones: [{ team: 0, x: 40, z: 40, radius: 20, life: 5 }],
    orbitalSats: [
      {
        team: 1,
        active: true,
        x: 50,
        z: 50,
        startX: 0,
        startZ: 0,
        endX: 100,
        endZ: 100,
        radiusTiles: 20,
      },
    ],
    salvageNodes: [],
    alertPings: [],
  };
  try {
    const minimap = new MinimapController({
      width: 200,
      height: 200,
      getContext: () => ctx,
      addEventListener: () => {},
    } as any);
    (minimap as any)._cacheKey = 'test';
    (minimap as any)._terrainImageData = null;
    minimap.render(mmSim, { targetX: 40, targetZ: 40, height: 40 } as any, 1.0);
  } finally {
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
  }
  // No building rects (excluding full-canvas background/vignette fills) and no unit circles rendered
  const enemyRects = calls.filter(
    (c) => c.op === 'fillRect' && (c.w ?? 0) > 3 && (c.w ?? 0) < 50 && (c.h ?? 0) > 3 && (c.h ?? 0) < 50
  );
  assert.equal(enemyRects.length, 0);
  const unitDots = calls.filter((c) => c.op === 'arc' && Math.abs((c.r ?? 0) - 1.75) < 0.05);
  assert.equal(unitDots.length, 0);

  // HUD Threat lens hides concealed enemy & unrevealed sleeper
  const lensMock = makeCanvas2dMock();
  renderMinimapLensOverlay(lensMock.ctx, mmSim, 'threat', 200, 200, 1.0, false);
  assert.equal(lensMock.calls.filter((c) => c.op === 'arc').length, 0);

  // Input picking & black-fog crystal/scrap targeting
  const sim = new Simulation();
  sim.localTeam = 0;
  const enemyHiddenUnit = must(sim.spawnUnit(1, 'tank', 40, 40));
  enemyHiddenUnit.cloaked = true;
  const enemySleeper = sim.placeBuilding(1, 'sleeper', 12, 12, { free: true, instant: true });
  if (enemySleeper) {
    enemySleeper.sleeperState = 'armed';
    enemySleeper.stealthed = true;
  }
  sim.fog.grid.fill(FOG_UNEXPLORED);
  // Make unit tile visible (unit still cloaked) and sleeper tile explored (sleeper still armed/stealthed)
  sim.fog.grid[Math.floor(40 / TILE_SIZE) * MAP_SIZE + Math.floor(40 / TILE_SIZE)] = FOG_VISIBLE;
  sim.fog.grid[12 * MAP_SIZE + 12] = FOG_EXPLORED;
  sim.crystalSim.amount[30 * MAP_SIZE + 30] = 500;

  const vp = Mat4.identity(new Float32Array(16));
  const input = new InputController(
    {
      clientWidth: 1000,
      clientHeight: 1000,
      style: {},
      addEventListener: () => {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
    } as any,
    {
      camera: { viewProj: vp },
      getSim: () => sim,
      uiState: { mode: 'normal', selectedIds: [], orderMarkers: [], marquee: {}, placement: {} },
      audio: null,
    } as any
  );
  assert.equal(
    (input as any)._pickUnitAtScreen(sim, 500, 500, (u: { team: number }) => u.team === 1),
    null
  );
  assert.equal(
    (input as any)._pickBuildingAtScreen(
      sim,
      500,
      500,
      (b: { team: number; type: string }) => b.team === 1 && b.type === 'sleeper'
    ),
    null
  );
  assert.equal((input as any)._findCrystalNearWorld(sim, 30.5 * TILE_SIZE, 30.5 * TILE_SIZE), null);
  (input as any).destroy?.();

  // Commands refuse concealed units and hidden enemy sleepers
  const ownTank = must(sim.spawnUnit(0, 'tank', 20, 20));
  const ownEng = must(sim.spawnUnit(0, 'engineer', 22, 22));
  sim.issueAttack([ownTank.id], enemyHiddenUnit.id);
  assert.equal(ownTank.attackTargetId ?? null, null);
  if (enemySleeper) {
    assert.equal(sim.issueEngineerAction([ownEng.id], enemySleeper.id), false);
    sim.issueAttack([ownTank.id], enemySleeper.id);
    assert.equal(ownTank.attackTargetId ?? null, null);
  }
});

test('Issue #219 (5): mapObjects inspector prevents live leaks & supports localTeam < 0 observers', () => {
  const sim = new Simulation();
  sim.tick = 10;
  sim.fog.grid.fill(FOG_UNEXPLORED);

  // Place a guard inside unexplored fog -> local team must NOT see it, observer (< 0) DOES see it
  sim.caches.neutralEntities.push({
    id: 777,
    kind: 'neutral',
    type: 'sentry_mech',
    x: 180,
    y: 0,
    z: 180,
    hp: 300,
    maxHp: 380,
    vaultId: 1,
  });
  const simLike = asSimLike(sim);
  assert.equal(
    getInspectableMapObjects(simLike, 0).some((o) => o.kind === 'neutral_guard' && o.id === 777),
    false
  );
  assert.equal(
    getInspectableMapObjects(simLike, -1).some((o) => o.kind === 'neutral_guard' && o.id === 777),
    true
  );
  assert.equal(describeMapObject(simLike, { kind: 'neutral_guard', id: 777 }, 0), null);

  // GeoVent explored under fog: record live visible state first, then downgrade to FOG_EXPLORED and mutate live state
  const gvTx = 40;
  const gvTz = 40;
  const gvX = (gvTx + 0.5) * TILE_SIZE;
  const gvZ = (gvTz + 0.5) * TILE_SIZE;
  const gv: {
    id: string;
    tx: number;
    tz: number;
    x: number;
    z: number;
    suppressed: boolean;
    tappedBuildingId: number | null;
    eruptionTimer: number;
  } = {
    id: 'gv_test',
    tx: gvTx,
    tz: gvTz,
    x: gvX,
    z: gvZ,
    suppressed: false,
    tappedBuildingId: null,
    eruptionTimer: 35,
  };
  sim.hazards.geoVents.push(gv);
  sim.fog.grid[gvTz * MAP_SIZE + gvTx] = FOG_VISIBLE;
  assert.equal(describeMapObject(simLike, { kind: 'geovent', id: 'gv_test' }, 0)?.barLabel, 'ERUPTION');

  sim.fog.grid[gvTz * MAP_SIZE + gvTx] = FOG_EXPLORED;
  sim.fog.version = (Number(sim.fog.version) || 0) + 1;
  gv.suppressed = true;
  gv.tappedBuildingId = 55;
  gv.eruptionTimer = 12;
  const descFog = describeMapObject(simLike, { kind: 'geovent', id: 'gv_test' }, 0);
  assert.equal(descFog?.barLabel, 'ERUPTION');
  assert.equal(descFog?.barText, 'ACTIVE VENT');
});

test('Issue #219 (6): strategy audio FoW/single-playback gates & WebMCP sacredSites/concealment/hazards fixes', async () => {
  // Single playback on host/solo, direct feedback on net client
  assert.equal(shouldPlayHudStrategySfx(false), false);
  assert.equal(shouldPlayHudStrategySfx(true), true);

  // Enemy market_trade & edict_activate stay silent; own team plays; spatial enemy event plays only when visible
  assert.equal(
    shouldPlaySimStrategyAudio('market_trade', {
      evTeam: 1,
      localTeam: 0,
      ignoreFog: false,
      isPosVisible: () => true,
    }),
    false
  );
  assert.equal(
    shouldPlaySimStrategyAudio('edict_activate', {
      evTeam: 0,
      localTeam: 0,
      ignoreFog: false,
      isPosVisible: () => false,
    }),
    true
  );
  assert.equal(
    shouldPlaySimStrategyAudio('sleeper_sprung', {
      evTeam: 1,
      localTeam: 0,
      ignoreFog: false,
      isPosVisible: () => false,
    }),
    false
  );
  assert.equal(
    shouldPlaySimStrategyAudio('sleeper_sprung', {
      evTeam: 1,
      localTeam: 0,
      ignoreFog: false,
      isPosVisible: () => true,
    }),
    true
  );
  // Enemy sabotage out of sight is silent, victim team hears the alert
  assert.equal(
    shouldPlaySimStrategyAudio('factory_sabotaged', {
      evTeam: 1,
      victimTeam: 2,
      localTeam: 0,
      ignoreFog: false,
      isPosVisible: () => false,
    }),
    false
  );
  assert.equal(
    shouldPlaySimStrategyAudio('factory_sabotaged', {
      evTeam: 1,
      victimTeam: 0,
      localTeam: 0,
      ignoreFog: false,
      isPosVisible: () => false,
    }),
    true
  );

  // WebMCP: sacredSites, stealth-park/steam concealment, sleeperState === 'armed', and remembered hazards in sector geography
  const sim = new Simulation();
  sim.fog.grid.fill(FOG_VISIBLE);
  const parkUnit = must(sim.spawnUnit(1, 'droid', 80, 80));
  parkUnit.inStealthPark = true;
  sim.hazards.stealthParks.push({ id: 'pk_mcp', x: 80, z: 80, radius: 10 });
  const armedSleeper = must(placeNearSpawn(sim, 1, 'sleeper', { free: true, instant: true }));
  // Advance SleeperSystem past SLEEPER_GRACE_TIME (45s) so the pod arms into stealth naturally
  for (let t = 0; t < 46; t++) sim.sleepers.update(1.0);
  assert.equal(armedSleeper.sleeperState, 'armed');
  sim.worldMechanics.sacredSites.push({ id: 501, x: 95, z: 95, owner: -1 });

  const simLike = asSimLike(sim);
  const snap = must(buildVisibleSnapshot(sim as any, 0));
  assert.equal(
    snap.visibleEnemies.units.some((u) => u.id === parkUnit.id),
    false
  );
  assert.equal(
    snap.visibleEnemies.buildings.some((b) => b.id === armedSleeper.id),
    false
  );
  assert.equal(
    snap.visibleObjectives.sacredResonators.some((sr) => sr.id === 501),
    true
  );

  // Test get_sector_geography hazards & bridges remember state under fog
  const br = { id: 'br_mcp', x: 110, z: 110, state: 'intact', hp: 900, maxHp: 900 };
  const xf = { id: 'xf_mcp', x: 112, z: 112, destroyed: false, hp: 220 };
  const ch = { id: 'ch_mcp', x: 114, z: 114, state: 'intact', hp: 240 };
  sim.worldMechanics.bridges.push(br);
  sim.hazards.streetTransformers.push(xf as any);
  sim.worldMechanics.collapsibleChokes.push(ch);

  // Prime fog memory while visible
  getRememberedBridge(simLike, br, 0, false);
  getRememberedTransformer(simLike, xf, 0, false);
  getRememberedChoke(simLike, ch, 0, false);

  // Hide behind explored fog & mutate live state
  sim.fog.grid.fill(FOG_EXPLORED);
  br.state = 'destroyed';
  xf.destroyed = true;
  xf.hp = 0;
  ch.state = 'collapsed';

  const registered = new Map<
    string,
    { tool: { name: string; execute: (a: Record<string, unknown>) => Promise<string> | string }; signal?: AbortSignal }
  >();
  const mockBridge = new WebMcpBridge({
    modelContext: {
      registerTool: (tool: any, { signal }: { signal?: AbortSignal } = {}) => {
        registered.set(tool.name, { tool, signal });
      },
    },
    getSim: () => simLike,
    getLocalTeam: () => 0,
    camera: { jumpTo: () => {}, targetX: 0, targetZ: 0 },
  } as any);
  assert.equal(mockBridge.syncMatchState({ inMatch: true, modalOpen: false }), true);
  const secRes = JSON.parse(
    await must(registered.get('get_sector_geography')).tool.execute({ include: ['bridges', 'hazards'] })
  ) as {
    bridges: Array<{ id: string; state: string }>;
    hazards: {
      streetTransformers: Array<{ id: string; active: boolean }>;
      collapsibleChokes: Array<{ id: string; active: boolean }>;
    };
  };
  mockBridge.destroy();

  const foundBr = secRes.bridges.find((b) => b.id === 'br_mcp');
  const foundXf = secRes.hazards.streetTransformers.find((t) => t.id === 'xf_mcp');
  const foundCh = secRes.hazards.collapsibleChokes.find((c) => c.id === 'ch_mcp');
  assert.equal(foundBr?.state, 'intact');
  assert.equal(foundXf?.active, true);
  assert.equal(foundCh?.active, true);
  assert.equal(isEnemyUnitConcealedToViewer(parkUnit, sim as any, 0, false), true);
  assert.equal(isEnemySleeperHiddenToViewer(armedSleeper, sim as any, 0, false), true);
});
