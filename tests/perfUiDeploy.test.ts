import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { FogOfWar } from '../src/game/fogOfWar.js';
import { InputController } from '../src/game/input.js';
import { BIOME, generateMap } from '../src/game/mapGen.js';
import { keptMap, lobbyMap, mapKey } from '../src/game/matchMap.js';
import { createBiomeAdjacency, hasAdjacentBiome, type ProceduralMapOptions } from '../src/game/map/constants.js';
import { buildTerrainMesh } from '../src/game/map/terrainMesh.js';
import {
  relaysOutsideContestedBand,
  relaysOutsideContestedBandWithCosts,
} from '../src/game/map/resourcesAndObjectives.js';
import { DialogsController } from '../src/ui/dialogs.js';
import {
  FtueCoachController,
  clearFtueMemoryFallback,
  type FtueSimBuildingLike,
  type FtueSimLike,
} from '../src/ui/ftueCoach.js';
import { HUDController } from '../src/ui/hud.js';
import { renderMinimapLensOverlay } from '../src/ui/hudV2.js';
import { MinimapController } from '../src/ui/minimap.js';
import { extractWorldGraphDiagramData } from '../src/ui/worldGraphDiagram.js';
import { createFakeCanvasCtx, createFakeClassList, createFakeElement, type FakeElement } from './testDom.js';
import { createMinimalFtueSim, overrideGlobals } from './uiBatchHelpers.js';

function createTrackedClassList(initial = '') {
  const host = { _className: initial };
  const cl = createFakeClassList(host);
  cl._sync(initial);
  return cl;
}

test('order markers age by the real clock while the picture clock of a paused match stands still', () => {
  const restoreWin = overrideGlobals({ window: { devicePixelRatio: 1 } });
  try {
    const hud = Object.create(HUDController.prototype) as HUDController;
    const ctx = createFakeCanvasCtx();
    Object.assign(hud, { overlayCanvas: { width: 1280, height: 720 }, overlayCtx: ctx, _projScratch: {} });
    for (const name of [
      '_drawMapObjectOverlay',
      '_drawHarvesterTethers',
      '_drawWaypointAndPatrolPaths',
      '_drawEntityOverlays',
      '_drawDoomsdayStrikeReticles',
      '_drawFtueObjectiveCue',
      '_drawCampaignObjectivePins',
      '_drawFloatingPopups',
    ]) {
      Object.assign(hud, { [name]: () => {} });
    }
    const uiState = { orderMarkers: [{ kind: 'move', wx: 0, wz: 0, bornAt: 100 }] };
    const camera = { viewProj: new Float32Array(16) };
    // The picture stopped at 40 s; the marker was placed at 100 s on the real clock.
    hud.renderOverlay({} as never, camera, uiState, 40, 1280, 720, 100.5);
    assert.equal(uiState.orderMarkers.length, 1);
    hud.renderOverlay({} as never, camera, uiState, 40, 1280, 720, 101);
    assert.equal(uiState.orderMarkers.length, 0, 'a marker that never ends would keep a paused match drawing');
  } finally {
    restoreWin();
  }
});

test('Issue #227 Pillar 1: HUD.renderOverlay and InputController._getCanvasRect avoid per-frame layout reads', () => {
  let overlayClientReads = 0;
  const mockCtx = {
    ...createFakeCanvasCtx(),
    measureText: () => ({ width: 20 }),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
  };
  const mockOverlayCanvas = {
    width: 1280,
    height: 720,
    get clientWidth() {
      overlayClientReads++;
      return 1280;
    },
    get clientHeight() {
      overlayClientReads++;
      return 720;
    },
    getContext: () => mockCtx,
  };

  const restoreWin = overrideGlobals({ window: { devicePixelRatio: 1 } });
  try {
    const fakeHud = {
      overlayCanvas: mockOverlayCanvas,
      overlayCtx: mockCtx,
      _drawMapObjectOverlay() {},
      _drawHarvesterTethers() {},
      _drawWaypointAndPatrolPaths() {},
      _drawEntityOverlays() {},
      _drawOrderMarkers() {},
      _drawFtueObjectiveCue() {},
      _drawFloatingPopups() {},
    };
    HUDController.prototype.renderOverlay.call(
      fakeHud as unknown as HUDController,
      null,
      { viewProj: new Float32Array(16) } as never,
      {} as never,
      1.0,
      1280,
      720
    );
    assert.equal(overlayClientReads, 0, 'renderOverlay uses cachedCanvasCssW/H without reading clientWidth/Height');
  } finally {
    restoreWin();
  }

  let inputLayoutReads = 0;
  const mockCanvas = {
    width: 1280,
    height: 720,
    style: { cursor: '' },
    get clientWidth() {
      inputLayoutReads++;
      return 1280;
    },
    get clientHeight() {
      inputLayoutReads++;
      return 720;
    },
    getBoundingClientRect() {
      inputLayoutReads++;
      return { left: 0, top: 0, width: 1280, height: 720 };
    },
    addEventListener() {},
  };
  const ic = new InputController(mockCanvas as unknown as HTMLCanvasElement, {
    camera: { height: 48, panBy() {}, viewProj: new Float32Array(16) } as never,
    getSim: () => null,
    uiState: {
      selectedIds: [],
      mode: 'normal',
      placement: { active: false },
      marquee: { active: false },
    } as never,
  });
  const firstRect = ic._getCanvasRect();
  assert.equal(firstRect.width, 1280);
  const readsAfterWarmup = inputLayoutReads;
  assert.ok(readsAfterWarmup > 0);
  for (let i = 0; i < 60; i++) {
    const r = ic._getCanvasRect();
    assert.equal(r.width, 1280);
    assert.equal(r.height, 720);
  }
  assert.equal(inputLayoutReads, readsAfterWarmup, 'cached canvas rect serves 60+ reads with zero reflows');
  ic._invalidateCanvasRect();
  ic._getCanvasRect();
  assert.ok(inputLayoutReads > readsAfterWarmup, 'invalidation triggers fresh measurement once');
  ic.destroy();
});

test('Issue #227 Pillar 2: _renderBuildInfoCard avoids 20 Hz innerHTML rebuilds and FtueCoachController gates on sim.tick', () => {
  let innerHtmlWrites = 0;
  const vtxChip = { classList: createTrackedClassList('ch info-cost-chip vtx lack') };
  const alloyChip = { classList: createTrackedClassList('ch info-cost-chip alloy lack') };
  let lastHtml = '';
  const fakeCard = {
    dataset: {},
    querySelector: (sel: string) =>
      sel === '.info-cost-chip.vtx' ? vtxChip : sel === '.info-cost-chip.alloy' ? alloyChip : null,
    get innerHTML(): string {
      return lastHtml;
    },
    set innerHTML(val: string) {
      innerHtmlWrites++;
      lastHtml = val;
    },
  };

  const fakeHud = {
    buildInfoCard: fakeCard,
    _lastBuildInfoKey: '',
    _buildInfoVtxChip: null,
    _buildInfoAlloyChip: null,
    _activeFaction: 'ironbloom',
    _keybinds: { powerEmp: 'KeyE', powerRecon: 'KeyR', powerCatalyst: 'KeyT' },
  };
  const tankDef = {
    id: 'tank',
    name: 'Heavy Tank',
    cost: 600,
    alloyCost: 120,
    buildTime: 14,
    hp: 450,
    tier: 2,
    prereq: ['factory'],
    popCost: 3,
  };
  const sim = {
    localTeam: 0,
    buildings: [
      { id: 1, team: 0, type: 'yard', hp: 2000, dead: false },
      { id: 2, team: 0, type: 'factory', hp: 1000, dead: false },
    ],
    teams: [{ faction: 'ironbloom', credits: 100, alloy: 20, research: new Set<string>(), yardTier: 1 }],
    getPopUsage: () => ({ used: 4, queued: 0, cap: 32 }),
    hasResearch: () => false,
  };

  HUDController.prototype._renderBuildInfoCard.call(
    fakeHud as unknown as HUDController,
    'unit',
    tankDef as never,
    sim as never,
    'Q'
  );
  assert.equal(innerHtmlWrites, 1);
  assert.equal(vtxChip.classList.contains('lack'), true);
  assert.equal(alloyChip.classList.contains('lack'), true);

  // Simulate 20 Hz harvester trickle across 20 ticks, crossing VTX & Alloy affordability thresholds
  for (let i = 0; i < 20; i++) {
    sim.teams[0].credits += 50;
    sim.teams[0].alloy += 10;
    HUDController.prototype._renderBuildInfoCard.call(
      fakeHud as unknown as HUDController,
      'unit',
      tankDef as never,
      sim as never,
      'Q'
    );
  }
  assert.equal(innerHtmlWrites, 1, 'card.innerHTML is never rebuilt while resources trickle or cross cost');
  assert.equal(vtxChip.classList.contains('lack'), false, 'VTX .lack toggled off in place');
  assert.equal(alloyChip.classList.contains('lack'), false, 'Alloy .lack toggled off in place');

  // Pop cap or yard tier change still invalidates cardKey cleanly
  sim.getPopUsage = () => ({ used: 31, queued: 0, cap: 32 });
  HUDController.prototype._renderBuildInfoCard.call(
    fakeHud as unknown as HUDController,
    'unit',
    tankDef as never,
    sim as never,
    'Q'
  );
  assert.equal(innerHtmlWrites, 2, 'popCap change rebuilds card');

  // FtueCoachController skips re-evaluation when sim.tick is unchanged
  clearFtueMemoryFallback();
  const doc = {
    createElement(tag: string): FakeElement {
      const node = createFakeElement(tag);
      node.ownerDocument = doc;
      return node;
    },
  };
  const restoreDoc = overrideGlobals({ document: doc });
  try {
    const rootEl = doc.createElement('aside');
    const coach = new FtueCoachController({ rootEl: rootEl as unknown as HTMLElement });
    const ftueSim = createMinimalFtueSim('ironbloom', { tick: 10 }) as unknown as FtueSimLike & {
      tick: number;
      buildings: FtueSimBuildingLike[];
    };
    coach.startMatch(ftueSim, { force: true });
    assert.equal(coach.getSnapshot().activeStepId, 'build_power');

    // Mutate buildings without advancing sim.tick -> skipped
    ftueSim.buildings.push({
      id: 2,
      team: 0,
      type: 'power',
      x: 24,
      z: 20,
      hp: 650,
      buildProgress: 1,
    });
    coach.update(ftueSim, { paused: false, modalOpen: false, introHeld: false, dt: 0.016 });
    assert.equal(coach.getSnapshot().activeStepId, 'build_power', 'same sim.tick skips entity scan');

    // Advance sim.tick -> re-evaluates
    ftueSim.tick = 11;
    coach.update(ftueSim, { paused: false, modalOpen: false, introHeld: false, dt: 0.016 });
    assert.notEqual(coach.getSnapshot().activeStepId, 'build_power', 'new sim.tick evaluates milestone');
  } finally {
    restoreDoc();
  }
});

test('Issue #227 Pillar 3: FogOfWar.exploredVersion, Minimap Uint32Array skip, and DPR Economy Lens', () => {
  const fow = new FogOfWar(MAP_SIZE, { trackTexture: false });
  const initExpVer = fow.exploredVersion;
  const units = [{ id: 1, team: 0, type: 'tank', x: 60 * TILE_SIZE, z: 60 * TILE_SIZE, hp: 300, sight: 12 }];
  fow.update(units as never, [], 0);
  const afterFirstReveal = fow.exploredVersion;
  assert.ok(afterFirstReveal > initExpVer, 'first reveal increments exploredVersion');

  // Shrink sight & move inside already-explored 12-tile radius (only 1 <-> 2 vision changes, zero 0 -> >0 transitions)
  units[0].sight = 6;
  units[0].x = 62 * TILE_SIZE;
  const verBeforeSmallMove = fow.version;
  fow.update(units as never, [], 0);
  assert.ok(fow.version > verBeforeSmallMove, 'vision version increments on 1 <-> 2 movement');
  assert.equal(fow.exploredVersion, afterFirstReveal, 'exploredVersion unchanged when no new tile explored');

  // Move unit far outside explored area -> 0 -> 2 transition
  units[0].sight = 10;
  units[0].x = 120 * TILE_SIZE;
  fow.update(units as never, [], 0);
  assert.ok(fow.exploredVersion > afterFirstReveal, 'exploring shroud increments exploredVersion');

  fow.reset();
  assert.ok(fow.exploredVersion > afterFirstReveal + 1, 'reset increments exploredVersion');

  // Verify MinimapController skips crystal putImageData when exploredVersion is unchanged
  interface MockImgData {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  }
  let crystalPutCount = 0;
  let fogPutCount = 0;
  let lastCrystalImg: MockImgData | null = null;
  let lastFogImg: MockImgData | null = null;
  const makeImgCtx = (kind: string) => ({
    ...createFakeCanvasCtx(),
    putImageData(img: MockImgData) {
      if (kind === 'crystal') {
        crystalPutCount++;
        lastCrystalImg = img;
      } else if (kind === 'fog') {
        fogPutCount++;
        lastFogImg = img;
      }
    },
    createRadialGradient: () => ({ addColorStop() {} }),
  });

  let canvasIdx = 0;
  const kinds = ['terrain', 'crystal', 'fog', 'influence', 'bezel'];
  const doc: {
    getElementById: () => null;
    createElement: (tag: string) => Record<string, unknown>;
  } = {
    getElementById: () => null,
    createElement: (tag: string) => {
      if (tag === 'canvas') {
        const k = kinds[canvasIdx++] || 'extra';
        const c = makeImgCtx(k);
        return { width: 0, height: 0, getContext: () => c, addEventListener() {} };
      }
      return { width: 0, height: 0, getContext: () => makeImgCtx('extra'), addEventListener() {} };
    },
  };
  const restoreEnv = overrideGlobals({
    document: doc,
    window: { devicePixelRatio: 2 },
  });
  try {
    const mainCtx = makeImgCtx('main');
    const mini = new MinimapController({
      width: 456,
      height: 456,
      getContext: () => mainCtx,
      addEventListener() {},
    } as unknown as HTMLCanvasElement);

    const miniFow = new FogOfWar(MAP_SIZE, { trackTexture: false });
    const miniUnits = [{ id: 1, team: 0, type: 'tank', x: 50 * TILE_SIZE, z: 50 * TILE_SIZE, hp: 300, sight: 12 }];
    miniFow.update(miniUnits as never, [], 0);

    const crystalAmount = new Float32Array(MAP_SIZE * MAP_SIZE);
    const crystalVariant = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const idxVis = 50 * MAP_SIZE + 50;
    const idxHidden = 150 * MAP_SIZE + 150;
    crystalAmount[idxVis] = 80;
    crystalVariant[idxVis] = 2; // voltaic
    crystalAmount[idxHidden] = 80;
    crystalVariant[idxHidden] = 3; // starfire

    const sim = {
      localTeam: 0,
      teams: [{ faction: 'ironbloom' }],
      map: {
        id: 'perf_test',
        seed: 1,
        biomes: new Uint8Array(MAP_SIZE * MAP_SIZE),
        heights: new Float32Array(MAP_SIZE * MAP_SIZE),
      },
      fog: miniFow,
      crystalSim: { version: 1, amount: crystalAmount, variant: crystalVariant },
      units: miniUnits,
      buildings: [],
      salvageNodes: [],
      scrapFields: [],
    };
    const cam = { getFrustumGroundQuad: () => null };

    mini.render(sim as never, cam as never, 1.0);
    assert.equal(crystalPutCount, 1);
    assert.equal(fogPutCount, 1);
    const crystalImg = lastCrystalImg as MockImgData | null;
    const fogImg = lastFogImg as MockImgData | null;
    assert.ok(crystalImg && fogImg);
    // Verify packed Uint32Array RGBA bytes on crystal & fog buffers
    assert.equal(crystalImg.data[idxVis * 4], 160);
    assert.equal(crystalImg.data[idxVis * 4 + 1], 246);
    assert.equal(crystalImg.data[idxVis * 4 + 2], 255);
    assert.equal(crystalImg.data[idxVis * 4 + 3], 225);
    assert.equal(crystalImg.data[idxHidden * 4 + 3], 0, 'unexplored crystal stays transparent');
    assert.equal(fogImg.data[idxVis * 4 + 3], 0, 'visible tile fog alpha = 0');
    assert.equal(fogImg.data[idxHidden * 4 + 3], 232, 'unexplored tile fog alpha = 232');

    // Shrink sight & move inside already-explored radius -> fog.version changes, exploredVersion does NOT
    miniUnits[0].sight = 6;
    miniUnits[0].x = 52 * TILE_SIZE;
    miniFow.update(miniUnits as never, [], 0);
    mini.render(sim as never, cam as never, 1.1);
    assert.equal(fogPutCount, 2, 'fog overlay updates for vision shift');
    assert.equal(crystalPutCount, 1, 'crystal layer skips re-bake when exploredVersion unchanged');

    // Move unit into unexplored territory -> exploredVersion increments -> crystal layer re-bakes
    miniUnits[0].x = 150 * TILE_SIZE;
    miniUnits[0].z = 150 * TILE_SIZE;
    miniFow.update(miniUnits as never, [], 0);
    mini.render(sim as never, cam as never, 1.2);
    assert.equal(crystalPutCount, 2, 'crystal layer re-bakes when new tiles are explored');

    // Economy Lens: scales offscreen canvas by DPR=2 and invalidates cache on effectiveIgnore toggle
    const econTransforms: number[][] = [];
    const econCanvases: Array<{ width: number; height: number; getContext: () => Record<string, unknown> }> = [];
    doc.createElement = () => {
      const ec = {
        width: 0,
        height: 0,
        getContext: () => ({
          setTransform: (...args: number[]) => econTransforms.push(args),
          clearRect() {},
          beginPath() {},
          arc() {},
          fill() {},
          fillStyle: '',
        }),
      };
      econCanvases.push(ec);
      return ec;
    };
    const lensOps: Array<{ w: number; h: number; dw: number; dh: number }> = [];
    const lensCtx = {
      save() {},
      restore() {},
      fillRect() {},
      drawImage: (img: { width: number; height: number }, _x: number, _y: number, w: number, h: number) =>
        lensOps.push({ w: img.width, h: img.height, dw: w, dh: h }),
      beginPath() {},
      arc() {},
      stroke() {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
    };
    renderMinimapLensOverlay(
      lensCtx as unknown as CanvasRenderingContext2D,
      sim as never,
      'economy',
      228,
      228,
      1.0,
      false
    );
    assert.equal(econCanvases[0].width, 456, 'economy lens backing canvas scaled by DPR=2');
    assert.equal(econCanvases[0].height, 456);
    assert.deepEqual(econTransforms[0], [2, 0, 0, 2, 0, 0]);
    const drawsBefore = econTransforms.length;
    renderMinimapLensOverlay(
      lensCtx as unknown as CanvasRenderingContext2D,
      sim as never,
      'economy',
      228,
      228,
      1.1,
      false
    );
    assert.equal(econTransforms.length, drawsBefore, 'cached economy lens reused when key unchanged');
    renderMinimapLensOverlay(
      lensCtx as unknown as CanvasRenderingContext2D,
      sim as never,
      'economy',
      228,
      228,
      1.2,
      true
    );
    assert.equal(econTransforms.length, drawsBefore + 1, 'toggling ignoreFog invalidates _econLensKey');
  } finally {
    restoreEnv();
  }
});

test('Issue #227 Pillar 4: graphOnly lobby cards, Dijkstra cost reuse, createBiomeAdjacency & bit-for-bit map determinism', () => {
  // 1. graphOnly produces identical bases, districts, and unsplit road graph for lobby cards
  for (const mapId of ['rustbasin', 'quadrant_megaplex', 'six_sector_ring']) {
    const full = generateMap(mapId);
    const graphOnlyMap = generateMap(mapId, undefined, { previewOnly: true, graphOnly: true });
    const dFull = extractWorldGraphDiagramData(full);
    const dGraph = extractWorldGraphDiagramData(graphOnlyMap);
    assert.equal(dGraph.mapSize, dFull.mapSize, `${mapId} mapSize`);
    assert.deepEqual(dGraph.bases, dFull.bases, `${mapId} bases match`);
    assert.deepEqual(dGraph.districts, dFull.districts, `${mapId} districts match`);
    assert.ok(dGraph.links.length > 0, `${mapId} graphOnly has road links`);
    assert.equal(graphOnlyMap.props.length, 0, `${mapId} graphOnly skips props`);
  }
  const procFull = generateMap('procedural', 918273, {
    players: 4,
    theme: 'megacity',
    seed: 918273,
  });
  const procGraphOnly = generateMap('procedural', 918273, {
    players: 4,
    theme: 'megacity',
    seed: 918273,
    previewOnly: true,
    graphOnly: true,
  });
  const dProcFull = extractWorldGraphDiagramData(procFull);
  const dProcGraph = extractWorldGraphDiagramData(procGraphOnly);
  assert.deepEqual(dProcGraph.bases, dProcFull.bases, 'procedural graphOnly bases match');
  assert.deepEqual(dProcGraph.districts, dProcFull.districts, 'procedural graphOnly districts match');
  assert.ok(dProcGraph.links.length > 0, 'procedural graphOnly has road links');

  // 2. DialogsController._buildCardGraph keeps no whole map, and lobbyMap returns the one it keeps
  const restoreDoc = overrideGlobals({
    document: {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    },
  });
  try {
    const proto = DialogsController.prototype;
    const mockLobby = {
      _cardGraphCache: new Map(),
      _peekCardGraph: proto._peekCardGraph,
      _buildCardGraph: proto._buildCardGraph,
    };
    const g1 = mockLobby._buildCardGraph('rustbasin', 'wasteland');
    assert.equal(keptMap(mapKey('rustbasin')), undefined, '_buildCardGraph keeps no whole map');
    assert.ok(g1.data.links.length > 0 && g1.data.bases.length >= 2);
    assert.equal(lobbyMap('rustbasin'), lobbyMap('rustbasin'), 'lobbyMap returns the map it keeps');
  } finally {
    restoreDoc();
  }

  // 3. createBiomeAdjacency matches hasAdjacentBiome across every tile on rustbasin
  const rust = generateMap('rustbasin');
  const hasBiomeNear = createBiomeAdjacency(rust.biomes);
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      assert.equal(hasBiomeNear(tx, tz, BIOME.ASPHALT, 1), hasAdjacentBiome(rust.biomes, tx, tz, BIOME.ASPHALT, 1));
      assert.equal(hasBiomeNear(tx, tz, BIOME.MARSH, 2), hasAdjacentBiome(rust.biomes, tx, tz, BIOME.MARSH, 2));
      assert.equal(hasBiomeNear(tx, tz, BIOME.SEEP, 3), hasAdjacentBiome(rust.biomes, tx, tz, BIOME.SEEP, 3));
    }
  }

  // 4. relaysOutsideContestedBandWithCosts matches relaysOutsideContestedBand
  const resWithCosts = relaysOutsideContestedBandWithCosts(rust.salvageNodes, rust.spawns, rust);
  const resPlain = relaysOutsideContestedBand(rust.salvageNodes, rust.spawns, rust);
  assert.deepEqual(resWithCosts.outside, resPlain);
  assert.equal(resWithCosts.costs?.length, rust.spawns.length);

  // 5. Repeated generateMap + buildTerrainMesh determinism (bit-for-bit typed arrays & graph/props/coverFields)
  const cases: ReadonlyArray<readonly [string, ProceduralMapOptions | undefined]> = [
    ['rustbasin', undefined],
    ['quadrant_megaplex', undefined],
    ['six_sector_ring', undefined],
    ['procedural', { players: 4, theme: 'voltaic_caldera', seed: 424242 }],
  ];
  for (const [id, opts] of cases) {
    const a = generateMap(id, opts);
    const b = generateMap(id, opts);
    assert.deepEqual(a.biomes, b.biomes, `${id} biomes deterministic`);
    assert.deepEqual(a.heights, b.heights, `${id} heights deterministic`);
    assert.deepEqual(a.walkGrid, b.walkGrid, `${id} walkGrid deterministic`);
    assert.deepEqual(a.worldGraph, b.worldGraph, `${id} worldGraph deterministic`);
    assert.deepEqual(a.props, b.props, `${id} props deterministic`);
    assert.deepEqual(a.coverFields, b.coverFields, `${id} coverFields deterministic`);
    const meshA = buildTerrainMesh(a);
    const meshB = buildTerrainMesh(b);
    assert.deepEqual(meshA.vertices, meshB.vertices, `${id} terrain vertices deterministic`);
    assert.deepEqual(meshA.indices, meshB.indices, `${id} terrain indices deterministic`);
  }
});
