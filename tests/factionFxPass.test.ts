import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  FACTION_FX_CONSTANTS,
  getFactionUnitAlpha,
  renderFactionMechanicsFx,
  type FactionFxBuildingLike,
  type FactionFxRendererLike,
  type FactionFxSimLike,
  type FactionFxUnitLike,
} from '../src/engine/render/factionFxPass.js';
import type {
  CameraLike,
  RenderSimulationLike,
  RendererContext,
  RgbTuple,
} from '../src/engine/render/programsAndBuffers.js';

// Compile-time contract: real ComicRenderer (RendererContext) & RenderSimulationLike satisfy factionFxPass cleanly.
const _assertRendererAssignable = (ctx: RendererContext): FactionFxRendererLike => ctx;
const _assertSimAssignable = (sim: RenderSimulationLike): FactionFxSimLike => sim;
void _assertRendererAssignable;
void _assertSimAssignable;

interface RecordedQuad {
  cx: number;
  y: number;
  cz: number;
  halfW: number;
  halfD: number;
  r: number;
  g: number;
  b: number;
  emissive: number;
  alpha: number;
  mode: number;
  skipDepth: number;
  paramY: number;
  paramZ: number;
}

interface RecordedBeam {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  widthA: number;
  widthB: number;
  col: readonly [number, number, number];
  emissive: number;
  alpha: number;
  mode: number;
  skipDepth: number;
}

interface RecordedBillboard {
  cx: number;
  cy: number;
  cz: number;
  halfW: number;
  halfH: number;
  col: readonly [number, number, number];
  emissive: number;
  alpha: number;
  mode: number;
  skipDepth: number;
  phase: number;
  level: number;
}

interface RecordedColumn {
  cx: number;
  baseY: number;
  cz: number;
  height: number;
  halfW: number;
  col: readonly [number, number, number];
  emissive: number;
  alpha: number;
}

interface MockFxRecorder {
  renderer: FactionFxRendererLike;
  quads: RecordedQuad[];
  beams: RecordedBeam[];
  billboards: RecordedBillboard[];
  columns: RecordedColumn[];
  lines: RecordedBeam[];
  totalDraws: () => number;
  reset: () => void;
}

function makeCamera(): CameraLike {
  const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return {
    eye: new Float32Array([0, 25, 25]),
    view,
    viewProj: new Float32Array(16),
    targetX: 40,
    targetZ: 40,
    height: 25,
  };
}

function makeMockRenderer(ignoreFog = false): MockFxRecorder {
  const quads: RecordedQuad[] = [];
  const beams: RecordedBeam[] = [];
  const billboards: RecordedBillboard[] = [];
  const columns: RecordedColumn[] = [];
  const lines: RecordedBeam[] = [];

  const copyRgb = (col: RgbTuple): readonly [number, number, number] => [col[0] ?? 0, col[1] ?? 0, col[2] ?? 0];

  const renderer: FactionFxRendererLike = {
    ignoreFog,
    sampleTerrainHeight: () => 0,
    _pushFxQuadRaw(
      x0,
      y0,
      z0,
      x1,
      _y1,
      _z1,
      x2,
      _y2,
      z2,
      _x3,
      _y3,
      _z3,
      r,
      g,
      b,
      emissive,
      alpha,
      mode,
      skipDepth = 0,
      paramY = 1,
      paramZ = 0
    ) {
      quads.push({
        cx: (x0 + x2) * 0.5,
        y: y0,
        cz: (z0 + z2) * 0.5,
        halfW: Math.abs(x1 - x0) * 0.5,
        halfD: Math.abs(z2 - z0) * 0.5,
        r,
        g,
        b,
        emissive,
        alpha,
        mode,
        skipDepth,
        paramY,
        paramZ,
      });
    },
    _pushGroundLine(ax, ay, az, bx, by, bz, halfWidth, col, emissive, alpha, skipDepth = 0) {
      lines.push({
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        widthA: halfWidth,
        widthB: halfWidth,
        col: copyRgb(col),
        emissive,
        alpha,
        mode: 0,
        skipDepth,
      });
    },
    _pushTaperedBeam(ax, ay, az, bx, by, bz, widthA, widthB, _camera, col, emissive, alpha, mode, skipDepth = 0) {
      beams.push({
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        widthA,
        widthB,
        col: copyRgb(col),
        emissive,
        alpha,
        mode,
        skipDepth,
      });
    },
    _pushBillboardQuad(
      cx,
      cy,
      cz,
      halfW,
      halfH,
      _camera,
      col,
      emissive,
      alpha,
      mode,
      skipDepth = 0,
      phase = 1,
      level = 0
    ) {
      billboards.push({
        cx,
        cy,
        cz,
        halfW,
        halfH,
        col: copyRgb(col),
        emissive,
        alpha,
        mode,
        skipDepth,
        phase,
        level,
      });
    },
    _pushVerticalColumn(cx, baseY, cz, height, halfW, _camera, col, emissive, alpha) {
      columns.push({
        cx,
        baseY,
        cz,
        height,
        halfW,
        col: copyRgb(col),
        emissive,
        alpha,
      });
    },
  };

  return {
    renderer,
    quads,
    beams,
    billboards,
    columns,
    lines,
    totalDraws: () => quads.length + beams.length + billboards.length + columns.length + lines.length,
    reset: () => {
      quads.length = 0;
      beams.length = 0;
      billboards.length = 0;
      columns.length = 0;
      lines.length = 0;
    },
  };
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      if (val && typeof val === 'object' && !Object.isFrozen(val)) {
        deepFreeze(val);
      }
    }
  }
  return obj;
}

test('pure read-only invariant: renderFactionMechanicsFx never mutates deeply frozen simulation state', () => {
  const units: FactionFxUnitLike[] = [
    {
      id: 1,
      type: 'siege',
      team: 0,
      faction: 'ironbloom',
      x: 20,
      z: 20,
      hp: 300,
      maxHp: 300,
      anchored: true,
      anchorProgress: 1,
    },
    {
      id: 2,
      type: 'tank',
      team: 1,
      faction: 'aurelia',
      x: 30,
      z: 24,
      hp: 400,
      maxHp: 400,
      shieldHp: 120,
      maxShieldHp: 160,
      hitFlash: 0.8,
      corrosionStacks: 2,
      thermalMarkTimer: 4.0,
    },
    {
      id: 3,
      type: 'towrig',
      team: 2,
      faction: 'rustborn',
      x: 34,
      z: 24,
      hp: 320,
      maxHp: 320,
      scrapTier: 2,
      bountyTimer: 5.0,
    },
    {
      id: 4,
      type: 'droid',
      team: 3,
      faction: 'chitin',
      x: 38,
      z: 24,
      hp: 160,
      maxHp: 160,
      morphProgress: 0.6,
      harpoonedById: 3,
      harpoonedTimer: 3.5,
      preyMarkTimer: 6.0,
    },
    {
      id: 5,
      type: 'leviathan',
      team: 3,
      faction: 'chitin',
      x: 44,
      z: 24,
      hp: 1200,
      maxHp: 1200,
    },
  ];
  const buildings: FactionFxBuildingLike[] = [
    {
      id: 101,
      type: 'power',
      team: 0,
      faction: 'ironbloom',
      x: 16,
      z: 16,
      w: 2,
      h: 2,
      hp: 500,
      maxHp: 500,
      buildProgress: 1,
      furnaceStacks: 2,
    },
    {
      id: 102,
      type: 'relay_pylon',
      team: 4,
      faction: 'glassbone',
      x: 50,
      z: 20,
      w: 2,
      h: 2,
      hp: 450,
      maxHp: 450,
      buildProgress: 1,
      harmonicTier: 2,
    },
    {
      id: 103,
      type: 'obelisk',
      team: 4,
      faction: 'glassbone',
      x: 62,
      z: 20,
      w: 2,
      h: 2,
      hp: 700,
      maxHp: 700,
      buildProgress: 1,
      harmonicTier: 2,
    },
    {
      id: 104,
      type: 'relay_pylon',
      team: 3,
      faction: 'chitin',
      x: 44,
      z: 32,
      w: 2,
      h: 2,
      hp: 420,
      maxHp: 420,
      buildProgress: 1,
    },
    {
      id: 105,
      type: 'factory',
      team: 1,
      faction: 'aurelia',
      x: 28,
      z: 32,
      w: 3,
      h: 3,
      hp: 900,
      maxHp: 900,
      buildProgress: 1,
      shieldHp: 300,
      maxShieldHp: 400,
    },
  ];

  const simData: FactionFxSimLike = {
    time: 12.5,
    localTeam: -1,
    teams: [
      { faction: 'ironbloom' },
      { faction: 'aurelia' },
      { faction: 'rustborn' },
      { faction: 'chitin' },
      { faction: 'glassbone' },
    ],
    units,
    buildings,
    photonicLinks: [{ fromId: 102, toId: 103, team: 4, harmonicTier: 2 }],
    slagPools: [{ id: 1, x: 22, z: 22, radius: 2.8, life: 4.5, maxLife: 6.0 }],
    scrapCrates: [{ id: 7, x: 36, z: 26, amount: 40 }],
  };

  const beforeJson = JSON.stringify(simData);
  deepFreeze(simData);

  const mock = makeMockRenderer(true);
  const camera = makeCamera();
  renderFactionMechanicsFx(mock.renderer, simData, { camera, time: 12.5, viewerTeam: -1, ignoreFog: true });
  renderFactionMechanicsFx(mock.renderer, simData, { camera, time: 13.7, viewerTeam: -1, ignoreFog: true });

  assert.equal(JSON.stringify(simData), beforeJson, 'Simulation state must remain byte-for-byte unchanged');
  assert.ok(mock.totalDraws() > 20, 'Observer pass should emit draw primitives across all 5 factions');
});

test('strict FoW gating: hidden enemy Glassbone photonic conduits emit 0 draws, while visible/allied/observer views render', () => {
  const makeSim = (
    visibleFn: (wx: number, wz: number) => boolean,
    isAllyTeam?: (a: number, b: number) => boolean
  ): FactionFxSimLike => ({
    time: 5.0,
    localTeam: 0,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
    isAllyTeam,
    fog: { isWorldVisible: visibleFn },
    buildings: [
      { id: 10, type: 'relay_pylon', team: 1, faction: 'glassbone', x: 60, z: 60, hp: 400, buildProgress: 1 },
      { id: 11, type: 'obelisk', team: 1, faction: 'glassbone', x: 76, z: 60, hp: 650, buildProgress: 1 },
    ],
    photonicLinks: [{ fromId: 10, toId: 11, team: 1, harmonicTier: 2 }],
  });

  const camera = makeCamera();

  // 1. Non-allied viewer with both endpoints in fog -> 0 draw calls
  const hiddenMock = makeMockRenderer(false);
  renderFactionMechanicsFx(
    hiddenMock.renderer,
    makeSim(() => false),
    { camera, time: 5.0, viewerTeam: 0, ignoreFog: false }
  );
  assert.equal(hiddenMock.totalDraws(), 0, 'Hidden enemy photonic conduits must emit 0 draw calls');

  // 2. Non-allied viewer with only ONE endpoint visible -> still 0 conduit beams (no position leak into fog!)
  const partialMock = makeMockRenderer(false);
  renderFactionMechanicsFx(
    partialMock.renderer,
    makeSim((wx) => wx < 65),
    { camera, time: 5.0, viewerTeam: 0, ignoreFog: false }
  );
  assert.equal(partialMock.beams.length, 0, 'Enemy photonic conduit pointing into fog must emit 0 beam calls');
  // Also confirm enemy relay_pylon does NOT leak its 10-tile Optical Veil ring to non-allied viewer
  const enemyVeilQuads = partialMock.quads.filter(
    (q) => q.halfW >= FACTION_FX_CONSTANTS.OPTICAL_VEIL_RADIUS_WORLD - 0.1
  );
  assert.equal(enemyVeilQuads.length, 0, 'Enemy Glassbone Optical Veil ring must not leak to non-allied viewer');

  // 3. Non-allied viewer using `fog.isVisibleWorld` alias when hidden -> 0 draw calls
  const aliasSim: FactionFxSimLike = {
    time: 5.0,
    localTeam: 0,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
    fog: { isVisibleWorld: () => false },
    photonicLinks: [{ x0: 60, z0: 60, x1: 76, z1: 60, team: 1, harmonicTier: 1 }],
  };
  const aliasMock = makeMockRenderer(false);
  renderFactionMechanicsFx(aliasMock.renderer, aliasSim, { camera, time: 5.0, viewerTeam: 0, ignoreFog: false });
  assert.equal(aliasMock.totalDraws(), 0, 'fog.isVisibleWorld returning false must gate enemy conduits');

  // 4. Visible enemy conduit (both endpoints in live vision) -> emits crisp cyan-gold laser beams
  const visibleMock = makeMockRenderer(false);
  renderFactionMechanicsFx(
    visibleMock.renderer,
    makeSim(() => true),
    { camera, time: 5.0, viewerTeam: 0, ignoreFog: false }
  );
  assert.ok(visibleMock.beams.length >= 2, 'Visible enemy photonic conduit should emit sheath + core beams');

  // 5. Allied viewer (team 0 allied with team 1) even when fog says false -> renders conduits AND Optical Veil
  const alliedMock = makeMockRenderer(false);
  renderFactionMechanicsFx(
    alliedMock.renderer,
    makeSim(
      () => false,
      (a, b) => (a === 0 && b === 1) || a === b
    ),
    { camera, time: 5.0, viewerTeam: 0, ignoreFog: false }
  );
  assert.ok(alliedMock.beams.length >= 2, 'Allied viewer should see allied Glassbone photonic conduits');
  assert.ok(
    alliedMock.quads.some((q) => Math.abs(q.halfW - FACTION_FX_CONSTANTS.OPTICAL_VEIL_RADIUS_WORLD) < 0.05),
    'Allied viewer should see 10-tile Glassbone Optical Veil ring'
  );

  // 6. Observer unfiltered (`ignoreFog: true`, `viewerTeam: -1`) -> renders conduits AND Optical Veil
  const observerMock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    observerMock.renderer,
    makeSim(() => false),
    { camera, time: 5.0, viewerTeam: -1, ignoreFog: true }
  );
  assert.ok(observerMock.beams.length >= 2, 'Observer unfiltered view should see photonic conduits');
  assert.ok(
    observerMock.quads.some((q) => Math.abs(q.halfW - FACTION_FX_CONSTANTS.OPTICAL_VEIL_RADIUS_WORLD) < 0.05),
    'Observer unfiltered view should see 10-tile Optical Veil ring'
  );
});

test('strict FoW & stealth gating: cloaked enemy units return alpha 0.0 and emit 0 FX draw calls', () => {
  const cloakedEnemy: FactionFxUnitLike = {
    id: 20,
    type: 'tank',
    team: 1,
    faction: 'glassbone',
    x: 40,
    z: 40,
    hp: 400,
    maxHp: 400,
    stealthed: true,
    shieldHp: 120,
    maxShieldHp: 140,
    corrosionStacks: 2,
    scrapTier: 2,
    bountyTimer: 5,
    thermalMarkTimer: 5,
    preyMarkTimer: 5,
  };
  const sim: FactionFxSimLike = {
    time: 8.0,
    localTeam: 0,
    teams: [{ faction: 'ironbloom' }, { faction: 'glassbone' }],
    fog: { isWorldVisible: () => true },
    units: [cloakedEnemy],
  };

  // Unrevealed cloaked enemy -> 0.0 alpha and 0 draw calls even on a visible tile
  assert.equal(getFactionUnitAlpha(cloakedEnemy, 0, sim), 0.0);
  const enemyViewMock = makeMockRenderer(false);
  renderFactionMechanicsFx(enemyViewMock.renderer, sim, {
    camera: makeCamera(),
    time: 8.0,
    viewerTeam: 0,
    ignoreFog: false,
  });
  assert.equal(enemyViewMock.totalDraws(), 0, 'Unrevealed cloaked enemy unit must emit 0 FX draw calls');

  // Friendly viewer (team 1) -> 0.42 refractive cloak alpha and renders cloak shimmer + unit FX
  assert.equal(getFactionUnitAlpha(cloakedEnemy, 1, sim), FACTION_FX_CONSTANTS.CLOAK_FRIENDLY_ALPHA);
  const friendlyMock = makeMockRenderer(false);
  renderFactionMechanicsFx(friendlyMock.renderer, sim, {
    camera: makeCamera(),
    time: 8.0,
    viewerTeam: 1,
    ignoreFog: false,
  });
  assert.ok(friendlyMock.totalDraws() > 0, 'Friendly viewer should see refractive cloak shimmer and FX');

  // Observer unfiltered -> 0.42 refractive cloak alpha and renders unit FX
  assert.equal(getFactionUnitAlpha(cloakedEnemy, -1, sim, true), FACTION_FX_CONSTANTS.CLOAK_FRIENDLY_ALPHA);
  const observerMock = makeMockRenderer(true);
  renderFactionMechanicsFx(observerMock.renderer, sim, {
    camera: makeCamera(),
    time: 8.0,
    viewerTeam: -1,
    ignoreFog: true,
  });
  assert.ok(observerMock.totalDraws() > 0, 'Observer unfiltered view should see cloaked unit FX');

  // Revealed enemy cloaked unit (firingRevealTimer > 0) -> 1.0 alpha and visible FX
  const revealedEnemy: FactionFxUnitLike = { ...cloakedEnemy, firingRevealTimer: 1.5 };
  const revealedSim: FactionFxSimLike = { ...sim, units: [revealedEnemy] };
  assert.equal(getFactionUnitAlpha(revealedEnemy, 0, revealedSim), 1.0);
  const revealedMock = makeMockRenderer(false);
  renderFactionMechanicsFx(revealedMock.renderer, revealedSim, {
    camera: makeCamera(),
    time: 8.0,
    viewerTeam: 0,
    ignoreFog: false,
  });
  assert.ok(revealedMock.totalDraws() > 0, 'Revealed enemy cloaked unit should emit FX primitives');

  // Holographic decoy looks translucent to friendlies (0.68) and solid (1.0) to enemies
  const decoy: FactionFxUnitLike = { id: 21, type: 'tank', team: 1, hp: 200, isDecoy: true };
  assert.equal(getFactionUnitAlpha(decoy, 1, sim), FACTION_FX_CONSTANTS.DECOY_FRIENDLY_ALPHA);
  assert.equal(getFactionUnitAlpha(decoy, 0, sim), 1.0);
});

test('strict FoW gating: unexplored scrap crates, molten slag pools, hidden sleepers & fogged harpoon tethers emit 0 draws', () => {
  const sim: FactionFxSimLike = {
    time: 10.0,
    localTeam: 0,
    teams: [{ faction: 'ironbloom' }, { faction: 'chitin' }, { faction: 'rustborn' }],
    fog: { isWorldVisible: () => false },
    scrapCrates: [{ id: 1, x: 90, z: 90, amount: 50 }],
    slagPools: [{ id: 2, x: 92, z: 92, radius: 2.5, life: 4.0, maxLife: 6.0 }],
    buildings: [
      { id: 30, type: 'sleeper', team: 1, faction: 'chitin', x: 88, z: 88, hp: 300, stealthed: true, buildProgress: 1 },
      {
        id: 31,
        type: 'power',
        team: 2,
        faction: 'ironbloom',
        x: 86,
        z: 86,
        hp: 500,
        furnaceStacks: 2,
        buildProgress: 1,
      },
    ],
    units: [
      { id: 40, type: 'towrig', team: 2, faction: 'rustborn', x: 84, z: 84, hp: 300 },
      {
        id: 41,
        type: 'tank',
        team: 1,
        faction: 'chitin',
        x: 88,
        z: 84,
        hp: 350,
        harpoonedById: 40,
        harpoonedTimer: 3.0,
      },
    ],
  };

  const camera = makeCamera();
  const hiddenMock = makeMockRenderer(false);
  renderFactionMechanicsFx(hiddenMock.renderer, sim, { camera, time: 10.0, viewerTeam: 0, ignoreFog: false });
  assert.equal(
    hiddenMock.totalDraws(),
    0,
    'Unexplored crates, slag pools, hidden sleepers, and fogged tethers must emit 0 draws'
  );

  // Now reveal map in live vision (except armed enemy sleeper which stays stealthed!)
  const visibleSim: FactionFxSimLike = { ...sim, fog: { isWorldVisible: () => true } };
  const visibleMock = makeMockRenderer(false);
  renderFactionMechanicsFx(visibleMock.renderer, visibleSim, { camera, time: 10.0, viewerTeam: 0, ignoreFog: false });
  assert.ok(visibleMock.totalDraws() > 0, 'Visible crates, slag pools, and harpoon tether should emit draws');
  assert.ok(visibleMock.beams.length >= 2, 'Visible Magnetic Harpoon tether should emit orange + cyan beams');
  assert.ok(
    visibleMock.billboards.some((b) => b.cx === 90 && b.cz === 90 && b.mode === 62),
    'Visible scrap has a local glint'
  );
  assert.ok(!visibleMock.columns.some((c) => c.cx === 90 && c.cz === 90), 'Scrap does not draw a beacon pole');
  // Hidden enemy armed sleeper at (88, 88) must still NOT emit mycelial rings even when tile is visible!
  const sleeperRings = visibleMock.quads.filter((q) => Math.abs(q.cx - 88) < 0.01 && Math.abs(q.cz - 88) < 0.01);
  assert.equal(sleeperRings.length, 0, 'Armed stealthed enemy Chitin sleeper must emit 0 mycelial aura draws');

  // Observer unfiltered view sees everything including the stealthed sleeper
  const observerMock = makeMockRenderer(true);
  renderFactionMechanicsFx(observerMock.renderer, sim, { camera, time: 10.0, viewerTeam: -1, ignoreFog: true });
  const obsSleeperRings = observerMock.quads.filter(
    (q) => Math.abs(q.cx - 88) < 0.01 && Math.abs(q.cz - 88) < 0.01 && q.mode === 36.0
  );
  assert.ok(obsSleeperRings.length >= 1, 'Observer unfiltered view should see Chitin sleeper ethereal mycelial mist');
});

test('all 5 factions emit distinct expected FX primitives (Ironbloom, Chitin, Aurelia, Rustborn)', () => {
  const camera = makeCamera();

  // 1. Ironbloom: furnaceStacks 1 vs 2 + Siege Anchor bracket
  const mock1 = makeMockRenderer(true);
  renderFactionMechanicsFx(
    mock1.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'ironbloom' }],
      buildings: [{ id: 1, type: 'factory', team: 0, x: 20, z: 20, hp: 600, buildProgress: 1, furnaceStacks: 1 }],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  const mock2 = makeMockRenderer(true);
  renderFactionMechanicsFx(
    mock2.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'ironbloom' }],
      buildings: [{ id: 1, type: 'factory', team: 0, x: 20, z: 20, hp: 600, buildProgress: 1, furnaceStacks: 2 }],
      units: [{ id: 2, type: 'siege', team: 0, x: 26, z: 20, hp: 320, anchored: true }],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  assert.equal(mock1.quads.length, 1, 'Stoked (furnaceStacks=1) should emit 1 rectangular thermal frame');
  assert.equal(mock1.quads[0].mode, 14.0, 'Stoked Ironbloom frame should use Mode 14 forged perimeter shader');
  assert.notEqual(
    mock1.quads[0].halfW,
    mock1.quads[0].halfD,
    'Ironbloom thermal frame should hug rectangular 4x3 factory footprint instead of a square/circle'
  );
  assert.ok(
    mock2.quads.filter((q) => q.cx === 20).length >= 3,
    'Redline Overpressure (furnaceStacks=2) should emit 3 layered rectangular thermal frames'
  );
  assert.ok(
    mock2.quads.some((q) => q.cx === 26 && q.mode === 58 && q.paramZ === 1),
    'Deployed siege units light the anchor feet at full strength'
  );

  // Ironbloom Blast-Stack Turbine emits ground thermal conduits to adjacent stoked structures (and respects FoW)
  const conduitSim: FactionFxSimLike = {
    time: 4.0,
    localTeam: 0,
    teams: [{ faction: 'ironbloom' }, { faction: 'ironbloom' }],
    fog: { isWorldVisible: () => false },
    buildings: [
      { id: 10, type: 'power', team: 1, faction: 'ironbloom', x: 20, z: 20, hp: 500, buildProgress: 1 },
      {
        id: 11,
        type: 'factory',
        team: 1,
        faction: 'ironbloom',
        x: 28,
        z: 20,
        hp: 600,
        buildProgress: 1,
        furnaceStacks: 1,
      },
    ],
  };
  const foggedConduitMock = makeMockRenderer(false);
  renderFactionMechanicsFx(foggedConduitMock.renderer, conduitSim, {
    camera,
    time: 4.0,
    viewerTeam: 0,
    ignoreFog: false,
  });
  assert.equal(foggedConduitMock.totalDraws(), 0, 'Fogged enemy Ironbloom thermal conduits must emit 0 draws');

  const visibleConduitMock = makeMockRenderer(true);
  renderFactionMechanicsFx(visibleConduitMock.renderer, conduitSim, {
    camera,
    time: 4.0,
    viewerTeam: 0,
    ignoreFog: true,
  });
  assert.ok(
    visibleConduitMock.lines.length >= 2,
    'Visible Ironbloom Blast-Stack Turbine should emit molten thermal conduit lines to adjacent stoked structure'
  );

  // 2. Aurelia: clean idle full-shield silhouettes (0 hoops/hexes); recharging & hit shields emit soft grounded shimmer + flare
  const idleFullShieldMock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    idleFullShieldMock.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'aurelia' }],
      units: [{ id: 3, type: 'tank', team: 0, x: 30, z: 30, hp: 400, shieldHp: 200, maxShieldHp: 200, hitFlash: 0 }],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  assert.equal(
    idleFullShieldMock.totalDraws(),
    0,
    'Idle full-shield Aurelia unit must not draw permanent golden hoops or ground hex clutter'
  );

  const lowShieldMock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    lowShieldMock.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'aurelia' }],
      units: [{ id: 3, type: 'tank', team: 0, x: 30, z: 30, hp: 400, shieldHp: 20, maxShieldHp: 200, hitFlash: 0 }],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  const rechargeShieldMock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    rechargeShieldMock.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'aurelia' }],
      units: [{ id: 3, type: 'tank', team: 0, x: 30, z: 30, hp: 400, shieldHp: 160, maxShieldHp: 200, hitFlash: 0 }],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  const flashShieldMock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    flashShieldMock.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'aurelia' }],
      units: [{ id: 3, type: 'tank', team: 0, x: 30, z: 30, hp: 400, shieldHp: 140, maxShieldHp: 200, hitFlash: 0.9 }],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  const lowGlow = lowShieldMock.quads.find((q) => q.mode === 1.0);
  const rechargeGlow = rechargeShieldMock.quads.find((q) => q.mode === 1.0);
  const flashGlow = flashShieldMock.quads.find((q) => q.mode === 1.0);
  assert.ok(lowGlow && rechargeGlow && flashGlow, 'Recharging/impacted Aurelia unit should emit soft Mode 1 shimmer');
  assert.ok(rechargeGlow.alpha > lowGlow.alpha, 'Shield shimmer opacity must scale up with shieldHp / maxShieldHp');
  assert.ok(flashGlow.emissive > rechargeGlow.emissive, 'Shield impact flash must boost shimmer emissive brightness');
  assert.ok(
    flashShieldMock.billboards.some((b) => b.mode === 1.0) && !flashShieldMock.billboards.some((b) => b.mode === 3.0),
    'Shield impact flash should emit a soft Mode 1 glow without any Mode 3 vertical billboard ring'
  );

  // 3. Chitin: Leviathan mycelial rings, Corrosive Bile ring + bubbles, morph cocoon aura
  const chitinMock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    chitinMock.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'chitin' }],
      units: [
        { id: 4, type: 'leviathan', team: 0, x: 40, z: 40, hp: 1400 },
        { id: 5, type: 'tank', team: 0, x: 46, z: 40, hp: 320, corrosionStacks: 3, morphProgress: 0.5 },
      ],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  assert.ok(
    chitinMock.quads.filter((q) => q.cx === 40 && q.mode === 36.0).length >= 2,
    'Chitin Leviathan should emit orchid + acid-green ethereal mycelial mist'
  );
  assert.ok(
    chitinMock.billboards.some((b) => b.mode === 57 && b.level === 3),
    'One veil encodes all three acid droplets'
  );
  assert.ok(
    chitinMock.billboards.some((b) => b.mode === 56 && b.level === 0.5),
    'The chrysalis follows morph progress'
  );

  // Each salvage tier uses a single surface with a different number of lit ribbons.
  const tier1Mock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    tier1Mock.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'rustborn' }],
      units: [{ id: 6, type: 'tank', team: 0, x: 50, z: 50, hp: 360, scrapTier: 1 }],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  const tier2Mock = makeMockRenderer(true);
  renderFactionMechanicsFx(
    tier2Mock.renderer,
    {
      time: 4.0,
      teams: [{ faction: 'rustborn' }],
      units: [
        {
          id: 7,
          type: 'tank',
          team: 0,
          x: 50,
          z: 50,
          hp: 360,
          scrapTier: 2,
          bountyTimer: 4,
          thermalMarkTimer: 4,
          preyMarkTimer: 4,
        },
      ],
    },
    { camera, time: 4.0, viewerTeam: 0, ignoreFog: true }
  );
  assert.equal(tier1Mock.billboards.length, 1);
  assert.equal(tier1Mock.billboards[0].level, 1);
  assert.equal(tier2Mock.billboards[0].level, 2);
  assert.deepEqual(
    tier2Mock.billboards.map((b) => b.mode),
    [50, 51, 52, 53]
  );
  assert.ok(
    tier2Mock.billboards.every((b) => b.skipDepth === 0 && b.alpha < tier1Mock.billboards[0].alpha),
    'Stacked conditions share opacity, respect scene depth and stay on the hull'
  );
  assert.equal(tier2Mock.beams.length, 0, 'No detached crosshair or chevron strokes');
});

test('Disruption, exposure and corrosion coexist and hold their pose with reduced motion', () => {
  const unit = {
    id: 11,
    team: 0,
    type: 'tank',
    hp: 120,
    x: 18,
    z: 24,
    empTimer: 2,
    takingRad: true,
    corrosionStacks: 2,
  };
  const camera = makeCamera();
  const read = (time: number, reducedMotion: boolean) => {
    const mock = makeMockRenderer(true);
    renderFactionMechanicsFx(mock.renderer, { units: [unit] }, { camera, time, reducedMotion });
    return mock.billboards;
  };
  const still = read(1, true);
  assert.deepEqual(
    still.map((b) => b.mode),
    [54, 57, 55]
  );
  assert.deepEqual(still, read(25, true));
  assert.notEqual(read(1, false)[0].phase, read(25, false)[0].phase);
});
