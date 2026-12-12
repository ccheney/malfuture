import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { MAPS, MAP_CATALOG, getSelectableMapPlayerCounts } from '../src/game/config.js';
import { PROCEDURAL_MAP_THEMES } from '../src/game/map/mapThemes.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  SOUNDTRACK_CATALOG,
  MusicEngine,
  MAP_INTRO_STINGERS,
  OPERATION_INTRO_CUES,
  resolveIntroStinger,
} from '../src/engine/music.js';
import { FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { Simulation } from '../src/game/simulation.js';

import { CAMERA_DEFAULTS, RTSCamera } from '../src/engine/camera.js';
import {
  CAMERA_PATH_FIXED_PITCH_DEG,
  applyCameraPathPose,
  buildMatchIntroPath,
  buildPlaceTourPath,
  sampleCameraPath,
  type CameraPath,
} from '../src/engine/cameraPath.js';
import { createMatchIntroOverlay } from '../src/ui/matchIntro.js';
import { WebMcpBridge } from '../src/net/webmcp.js';
import {
  clearIntroSettingsMemoryFallback,
  DEFAULT_MATCH_INTRO_MODE,
  DEFAULT_RESET_CAMERA_AT_START,
  hasVisitedMap,
  INTRO_SETTINGS_STORAGE_KEY,
  loadIntroSettings,
  markMapVisited,
  matchStingerTiming,
  MatchIntroSession,
  prefersReducedMotion,
  resolveMatchCameraPose,
  saveIntroSettings,
  shouldPlayMatchIntro,
} from '../src/ui/introSettings.js';
import { createFakeElement, type FakeElement } from './testDom.js';
import { assertIntroSampleOnPlayerSide, createIntroOverlayDomHost } from './mapRenderBatchHelpers.js';

function assertIntroCoverage(engine: MusicEngine) {
  const ids = Object.keys(MAPS).filter((id) => id !== 'procedural');
  assert.deepEqual([...Object.keys(MAP_INTRO_STINGERS), ...Object.keys(OPERATION_INTRO_CUES)].sort(), ids.sort());
  const check = (id: string, themeMusic?: string) => {
    const cue = resolveIntroStinger(id, themeMusic);
    if (id !== 'procedural') assert.equal(cue.mapId, OPERATION_INTRO_CUES[id] ?? id);
    const expected = SOUNDTRACK_CATALOG.maps[cue.mapId];
    assert.equal(engine.resolveIntroHandOverTrack(id, themeMusic), expected.ambient);
    engine.startIntroPad({ mapId: id, themeMusic });
    assert.equal(engine.getState().trackId, expected.beatless);
    engine.openIntroAmbient({ mapId: id, themeMusic });
    assert.equal(engine.getState().trackId, expected.ambient);
  };
  for (const id of ids) check(id);
  for (const theme of Object.values(PROCEDURAL_MAP_THEMES)) check('procedural', theme.music);
}

test('Only fresh starts get a stinger, independently of visual preferences or having a team', () => {
  const timing = (opts: Parameters<typeof shouldPlayMatchIntro>[0]) =>
    matchStingerTiming(shouldPlayMatchIntro({ reducedMotion: false, ...opts }));
  assert.equal(timing({}), 'title');
  assert.equal(timing({ isObserver: true }), 'start');
  assert.equal(timing({ reducedMotion: true }), 'start');
  assert.equal(timing({ settings: { matchIntroMode: 'never', visitedMapIds: [] } }), 'start');
  assert.equal(
    timing({ mapId: 'caldera', settings: { matchIntroMode: 'first_visit', visitedMapIds: ['caldera'] } }),
    'start'
  );
  for (const guard of [{ isReplay: true }, { isReconnect: true }, { isLoadedSave: true }, { startPaused: true }]) {
    assert.equal(timing(guard), 'none');
    assert.equal(timing({ ...guard, isObserver: true }), 'none');
  }
});

test('Phase 6 (#106): all 27 map intro stingers exist on disk (>50 KB), match each map ambient track BPM, and MusicEngine handles headless playback/stop', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const presetMapIds = Object.keys(SOUNDTRACK_CATALOG.maps) as Array<keyof typeof SOUNDTRACK_CATALOG.maps>;
  assert.equal(presetMapIds.length, 27, 'Expected 27 preset maps in SOUNDTRACK_CATALOG.maps');

  const seenStingerUrls = new Set<string>();
  for (const mapId of presetMapIds) {
    const spec = MAP_INTRO_STINGERS[mapId];
    assert.ok(spec, `Missing MAP_INTRO_STINGERS entry for preset map "${mapId}"`);
    assert.equal(spec.mapId, mapId);
    assert.equal(
      seenStingerUrls.has(spec.url),
      false,
      `${mapId}: intro stinger must use its own unique MP3 (${spec.url})`
    );
    seenStingerUrls.add(spec.url);
    const ambId = SOUNDTRACK_CATALOG.maps[mapId].ambient;
    assert.equal(spec.ambientTrack, ambId, `${mapId}: intro stinger ambientTrack mismatch`);
    const ambBpm = SOUNDTRACK_CATALOG.tracks[ambId as keyof typeof SOUNDTRACK_CATALOG.tracks]?.bpm;
    assert.equal(
      spec.bpm,
      ambBpm,
      `${mapId}: intro stinger BPM (${spec.bpm}) must match ambient track ${ambId} (${ambBpm})`
    );
    assert.ok(spec.key.length > 0, `${mapId}: intro stinger key required`);

    const rel = spec.url.replace(/^\.\//, '');
    const abs = path.join(rootDir, rel);
    assert.ok(fs.existsSync(abs), `Missing intro stinger MP3 on disk: ${rel}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 50_000, `Intro stinger ${rel} too small (${stat.size} bytes)`);
  }

  // Procedural theme fallback resolves cleanly
  assert.equal(resolveIntroStinger('procedural', 'neon_pulse')?.mapId, 'blackout_megaplex');
  assert.equal(resolveIntroStinger('procedural', 'toxic_drift')?.mapId, 'slag_delta');
  assert.equal(resolveIntroStinger('procedural', 'reactor_surge')?.mapId, 'caldera');
  assert.equal(resolveIntroStinger('procedural', 'frontier_rust')?.mapId, 'rustbasin');

  // MusicEngine playback / stop safety via mock Audio
  const g = globalThis as unknown as { Audio?: unknown };
  const prevAudio = g.Audio;
  const createdAudio: Array<{ src: string; paused: boolean; currentTime: number }> = [];
  class MockIntroAudio {
    src = '';
    preload = '';
    loop = false;
    volume = 1;
    currentTime = 0;
    paused = true;
    dataset: Record<string, string> = {};
    constructor() {
      createdAudio.push(this);
    }
    addEventListener() {}
    removeEventListener() {}
    load() {}
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }
  g.Audio = MockIntroAudio;
  try {
    const engine = new MusicEngine();
    engine.unlock();
    assertIntroCoverage(engine);
    assert.equal(engine.playIntroStinger('blackout_megaplex'), true);
    const stingerEl = createdAudio.find((a) => String(a.src).includes('intro-blackout_megaplex.mp3'));
    assert.ok(stingerEl, 'Expected intro stinger element playing intro-blackout_megaplex.mp3');
    assert.equal(stingerEl.paused, false);
    engine.stopIntroStinger();
    assert.equal(stingerEl.paused, true);
    assert.equal(stingerEl.currentTime, 0);
    engine.setMuted(true);
    assert.equal(engine.playIntroStinger('gauntlet_blackout'), false);
    engine.setMuted(false);
    engine.setMasterVolume(0);
    assert.equal(engine.playIntroStinger('gauntlet_blackout'), false);
    engine.setMasterVolume(1);
    assert.equal(engine.playIntroStinger('gauntlet_blackout'), true);
    assert.equal(stingerEl.paused, false, 'a rematch can play the same cue again');
    engine.stopIntroStinger();
  } finally {
    g.Audio = prevAudio;
  }
});

test('Phase 6 (#109): worldGraph diagram drawer renders districts, road links, and bases while excluding rule kits, caches, and hazards', async () => {
  const { drawWorldGraphDiagram, extractWorldGraphDiagramData } = await import('../src/ui/worldGraphDiagram.js');

  const createTrackingCtx = () => {
    const ops: {
      arcs: Array<{ x: number; y: number; r: number; fillStyle: string; strokeStyle: string }>;
      rects: Array<{ kind: 'fill' | 'stroke'; x: number; y: number; w: number; h: number }>;
      paths: Array<{ pts: Array<[number, number]>; strokeStyle: string; lineWidth: number }>;
      currentPath: Array<[number, number]> | null;
    } = {
      arcs: [],
      rects: [],
      paths: [],
      currentPath: null,
    };
    return {
      ops,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: '',
      lineJoin: '',
      globalAlpha: 1,
      save() {},
      restore() {},
      setLineDash() {},
      beginPath() {
        ops.currentPath = [];
      },
      moveTo(x: number, y: number) {
        if (ops.currentPath) ops.currentPath.push([x, y]);
      },
      lineTo(x: number, y: number) {
        if (ops.currentPath) ops.currentPath.push([x, y]);
      },
      arc(x: number, y: number, r: number) {
        ops.arcs.push({ x, y, r, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle });
      },
      fill() {},
      stroke() {
        if (ops.currentPath && ops.currentPath.length >= 2) {
          ops.paths.push({
            pts: ops.currentPath,
            strokeStyle: this.strokeStyle,
            lineWidth: this.lineWidth,
          });
        }
      },
      fillRect(x: number, y: number, w: number, h: number) {
        ops.rects.push({ kind: 'fill', x, y, w, h });
      },
      strokeRect(x: number, y: number, w: number, h: number) {
        ops.rects.push({ kind: 'stroke', x, y, w, h });
      },
    };
  };

  // 1. Real generated map with sceneSites (rule kits, caches, vaults, hazards) + utility links
  const fullMap = generateMap('bridgehead', 4242);
  const extracted = extractWorldGraphDiagramData(fullMap);
  assert.ok(extracted.bases.length >= 2, 'Expected player bases in extracted worldGraph diagram');
  assert.ok(extracted.districts.length >= 1, 'Expected districts in extracted worldGraph diagram');
  assert.ok(extracted.links.length >= 1, 'Expected road links in extracted worldGraph diagram');
  for (const link of extracted.links) {
    assert.ok(
      link.cls === 'highway' || link.cls === 'arterial' || link.cls === 'track',
      `Unexpected non-road link class in diagram: ${link.cls}`
    );
  }

  // 2. Synthetic worldGraph containing disallowed scene/vault/cache/hazard/ruleKit nodes & links
  const syntheticMap = {
    size: 100,
    worldGraph: {
      places: [
        { id: 0, kind: 'base', tx: 10, tz: 10, name: 'Base 1' },
        { id: 1, kind: 'base', tx: 90, tz: 90, name: 'Base 2' },
        { id: 2, kind: 'district', tx: 50, tz: 50, name: 'Central Core' },
        { id: 3, kind: 'scene', tx: 25, tz: 75, name: 'Vault Site 1' },
        { id: 4, kind: 'scene', tx: 75, tz: 25, name: 'Supply Cache' },
        { id: 5, kind: 'scene', tx: 30, tz: 30, name: 'Cryo Leak Hazard', hazardKind: 'cryo' },
        { id: 6, kind: 'resource', tx: 80, tz: 20, name: 'Vitrix Node' },
        { id: 7, kind: 'district', tx: 40, tz: 60, name: 'Rule Host', rule: { host: 'cache' } },
      ],
      links: [
        {
          id: 10,
          cls: 'highway',
          from: 0,
          to: 2,
          path: [
            [10, 10],
            [50, 50],
          ],
          crossings: [],
          state: 'intact',
        },
        {
          id: 11,
          cls: 'arterial',
          from: 2,
          to: 1,
          path: [
            [50, 50],
            [90, 90],
          ],
          crossings: [],
          state: 'intact',
        },
        {
          id: 12,
          cls: 'track',
          from: 0,
          to: 1,
          path: [
            [10, 10],
            [10, 90],
            [90, 90],
          ],
          crossings: [],
          state: 'intact',
        },
        // Must be excluded: non-road links & links touching scene/rule/vault/hazard places
        {
          id: 13,
          cls: 'power',
          from: 0,
          to: 2,
          path: [
            [10, 10],
            [50, 50],
          ],
          crossings: [],
          state: 'intact',
        },
        {
          id: 14,
          cls: 'pipeline',
          from: 2,
          to: 1,
          path: [
            [50, 50],
            [90, 90],
          ],
          crossings: [],
          state: 'intact',
        },
        {
          id: 15,
          cls: 'highway',
          from: 2,
          to: 3,
          path: [
            [50, 50],
            [25, 75],
          ],
          crossings: [],
          state: 'intact',
        },
        {
          id: 16,
          cls: 'track',
          from: 2,
          to: 5,
          path: [
            [50, 50],
            [30, 30],
          ],
          crossings: [],
          state: 'intact',
        },
      ],
    },
    sceneSites: [{ id: 'rule_site', tx: 65, tz: 65, rule: { host: 'vault' }, hazardKind: 'emp' }],
    vaultSpawns: [{ id: 'v0', tx: 25, tz: 75 }],
    cacheSpawns: [{ id: 'c0', tx: 75, tz: 25 }],
    cryoLeaks: [{ id: 'cr0', tx: 30, tz: 30 }],
  };

  const synMapInput = syntheticMap as unknown as Parameters<typeof extractWorldGraphDiagramData>[0];
  const synData = extractWorldGraphDiagramData(synMapInput);
  assert.equal(synData.bases.length, 2, 'Only valid base places should remain');
  assert.equal(synData.districts.length, 1, 'Only non-rule district places should remain');
  assert.equal(synData.links.length, 3, 'Only valid road links (excluding power/pipeline/scene spurs) should remain');

  // Verify draw coordinates never touch forbidden coords (25,75), (75,25), (30,30), (40,60), (65,65), (80,20)
  const ctxFull = createTrackingCtx();
  const fullStats = drawWorldGraphDiagram(ctxFull as unknown as CanvasRenderingContext2D, synMapInput, {
    width: 100,
    height: 100,
    padding: 0,
    drawBackdrop: false,
    revealedLinks: 3,
  });
  assert.equal(fullStats.totalLinks, 3);
  assert.equal(fullStats.drawnLinks, 3);
  assert.equal(fullStats.basesDrawn, 2);
  assert.equal(fullStats.districtsDrawn, 1);

  const forbiddenCoords = [
    [25, 75],
    [75, 25],
    [30, 30],
    [40, 60],
    [65, 65],
    [80, 20],
  ];
  for (const [fx, fy] of forbiddenCoords) {
    assert.equal(
      ctxFull.ops.arcs.some((a) => Math.hypot(a.x - fx, a.y - fy) < 2),
      false,
      `Forbidden vault/cache/hazard/rule coordinate (${fx},${fy}) must never be drawn as arc`
    );
    assert.equal(
      ctxFull.ops.rects.some((r) => Math.hypot(r.x + r.w * 0.5 - fx, r.y + r.h * 0.5 - fy) < 2),
      false,
      `Forbidden vault/cache/hazard/rule coordinate (${fx},${fy}) must never be drawn as rect`
    );
    assert.equal(
      ctxFull.ops.paths.some((p) => p.pts.some(([px, py]) => Math.hypot(px - fx, py - fy) < 2)),
      false,
      `Forbidden coordinate (${fx},${fy}) must never appear in drawn road links`
    );
  }

  // 3. Verify progressive link-by-link drawing (0 -> 1 -> 1.5 -> 3)
  const ctxZero = createTrackingCtx();
  const zeroStats = drawWorldGraphDiagram(ctxZero as unknown as CanvasRenderingContext2D, synMapInput, {
    width: 100,
    height: 100,
    padding: 0,
    revealedLinks: 0,
  });
  assert.equal(zeroStats.drawnLinks, 0);
  assert.equal(zeroStats.activeTip, null);
  assert.equal(ctxZero.ops.paths.length, 0);

  const ctxPartial = createTrackingCtx();
  const partialStats = drawWorldGraphDiagram(ctxPartial as unknown as CanvasRenderingContext2D, synMapInput, {
    width: 100,
    height: 100,
    padding: 0,
    revealedLinks: 1.5,
  });
  assert.equal(partialStats.drawnLinks, 2, '1.5 revealedLinks must draw 1 full link + 1 partial link');
  assert.ok(partialStats.activeTip, 'Partial link must emit activeTip tracer coordinate');
  assert.ok(Math.abs(partialStats.activeTip[0] - 70) < 1e-3 && Math.abs(partialStats.activeTip[1] - 70) < 1e-3);
});

test('Phase 6 (#109): Lobby map cards cache previewOnly worldGraph diagrams and BootSplash displays MapTheme + link-by-link road progress', async () => {
  const { DialogsController } = await import('../src/ui/dialogs.js');
  const { BootSplashController } = await import('../src/ui/bootSplash.js');
  const { resolveMapTheme } = await import('../src/game/map/mapThemes.js');

  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const lobbyCss = fs.readFileSync(path.join(rootDir, 'styles', 'hud', 'lobbyMaps.css'), 'utf8');
  const loadingCss = fs.readFileSync(path.join(rootDir, 'styles', 'loading.css'), 'utf8');
  assert.match(lobbyCss, /\.lobby-map-card-thumb/, 'lobbyMaps.css must style .lobby-map-card-thumb');
  assert.match(lobbyCss, /\.lobby-map-card-canvas/, 'lobbyMaps.css must style .lobby-map-card-canvas');
  assert.match(loadingCss, /\.boot-match-meta/, 'loading.css must style .boot-match-meta');
  assert.match(loadingCss, /\.boot-map-name/, 'loading.css must style .boot-map-name');
  assert.match(loadingCss, /\.boot-map-theme/, 'loading.css must style .boot-map-theme');

  const g = globalThis as unknown as { document?: unknown };
  const prevDoc = g.document;
  type Mock2dCtx = ReturnType<typeof makeMock2dCtx>;
  const cardCanvasDrawCounts: Mock2dCtx[] = [];
  const makeMock2dCtx = () => {
    let strokes = 0;
    let arcs = 0;
    let rects = 0;
    return {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: '',
      lineJoin: '',
      globalAlpha: 1,
      save() {},
      restore() {},
      setLineDash() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arc() {
        arcs++;
      },
      fill() {},
      stroke() {
        strokes++;
      },
      fillRect() {
        rects++;
      },
      strokeRect() {
        rects++;
      },
      getCounts: () => ({ strokes, arcs, rects }),
    };
  };

  const makeEl = (tag: string): FakeElement => {
    const el = createFakeElement(tag);
    el.width = 0;
    el.height = 0;
    el.insertBefore = (child: FakeElement, ref: FakeElement | null) => {
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, child);
      else el.children.push(child);
      child.parentNode = el;
      child.parentElement = el;
      return child;
    };
    if (el.tagName === 'CANVAS') {
      const ctx = makeMock2dCtx();
      cardCanvasDrawCounts.push(ctx);
      el.getContext = () => ctx as unknown as ReturnType<FakeElement['getContext']>;
    }
    return el;
  };

  const bootRoot = makeEl('section');
  bootRoot.id = 'boot-splash';
  const bootCenter = makeEl('main');
  bootCenter.className = 'boot-center';
  const bootProgress = makeEl('div');
  bootProgress.className = 'boot-progress-panel';
  bootCenter.appendChild(bootProgress);
  bootRoot.appendChild(bootCenter);

  const byId = new Map<string, FakeElement>([['boot-splash', bootRoot]]);
  g.document = {
    createElement: (tag: string) => makeEl(tag),
    getElementById: (id: string) => byId.get(id) || null,
    querySelectorAll: () => [],
    body: makeEl('body'),
  };

  try {
    // 1. Test Lobby Map Cards (_renderMapCards): placeholders first, graphs built one per idle callback
    const cardsHost = makeEl('div');
    const proto = DialogsController.prototype as unknown as {
      _buildCardGraph(this: unknown, mapId: string, theme?: string): unknown;
      _drawCardGraph(this: unknown, job: unknown, graph: unknown): void;
      _cancelCardQueue(this: unknown): void;
      _renderMapCards(this: unknown): void;
    };
    const mockLobbySelf = Object.assign(Object.create(DialogsController.prototype), {
      lobbyMapCards: cardsHost,
      lobbyState: {
        category: '2',
        mapId: 'rustbasin',
        procedural: { enabled: false, players: 2 },
        slots: [
          { colorIndex: 0, faction: 'ironbloom', allianceTeam: 1, isHuman: true },
          { colorIndex: 1, faction: 'glassbone', allianceTeam: 2, isHuman: false },
        ],
      },
      _previewMapCache: new Map<string, unknown>(),
      _cardGraphCache: new Map<string, { data?: { links?: unknown[]; bases: unknown[] } }>(),
      _cardQueue: [] as Array<{ mapId: string; theme?: string }>,
      _cardIdleHandle: null as unknown,
      _renderMapPreview: () => {},
      _renderSummaryPill: () => {},
      _notifyMpHostConfig: () => {},
      onUiClick: () => {},
    }) as {
      _previewMapCache: Map<string, unknown>;
      _cardGraphCache: Map<string, { data?: { links?: unknown[]; bases: unknown[] } }>;
      _cardQueue: Array<{ mapId: string; theme?: string }>;
      _cancelCardQueue: typeof proto._cancelCardQueue;
      _drawCardGraph: typeof proto._drawCardGraph;
      _buildCardGraph: typeof proto._buildCardGraph;
      _getCachedPreviewMap: (id: string) => unknown;
    };
    const drainCards = () => {
      const jobs = mockLobbySelf._cardQueue.slice();
      mockLobbySelf._cancelCardQueue.call(mockLobbySelf);
      // The idle pump is cancelled above; draw what it would have drawn, one job at a time
      for (const job of jobs) {
        mockLobbySelf._drawCardGraph(job, mockLobbySelf._buildCardGraph(job.mapId, job.theme));
      }
    };

    const twoPlayerMaps = MAP_CATALOG.filter((m) => getSelectableMapPlayerCounts(m.id)?.includes(2) ?? m.players === 2);
    proto._renderMapCards.call(mockLobbySelf);
    assert.equal(cardsHost.children.length, twoPlayerMaps.length);
    assert.equal(mockLobbySelf._cardQueue.length, twoPlayerMaps.length, 'Opening a tab queues cards, generates none');
    assert.equal(mockLobbySelf._cardGraphCache.size, 0);
    drainCards();
    assert.equal(mockLobbySelf._cardGraphCache.size, twoPlayerMaps.length);
    assert.equal(mockLobbySelf._previewMapCache.size, 0, 'Cards keep the graph only, never whole maps');

    for (const mapMeta of twoPlayerMaps) {
      const cached =
        mockLobbySelf._cardGraphCache.get(mapMeta.id) || mockLobbySelf._cardGraphCache.get(`${mapMeta.id}:2`);
      assert.ok((cached?.data?.links?.length ?? 0) > 0, `Card graph for ${mapMeta.id} must have road links`);
      assert.ok((cached?.data?.bases.length ?? 0) >= 2, `Card graph for ${mapMeta.id} must have bases`);
    }
    assert.ok(
      cardCanvasDrawCounts.length >= twoPlayerMaps.length &&
        cardCanvasDrawCounts.every((c) => {
          const counts = c.getCounts();
          return counts.strokes > 0 && counts.arcs >= 2 && counts.rects > 0;
        }),
      'Every lobby map card canvas must render worldGraph road links, player bases, and districts'
    );

    // Re-rendering cards draws every card at once from the graph cache, with nothing queued
    proto._renderMapCards.call(mockLobbySelf);
    assert.equal(mockLobbySelf._cardQueue.length, 0);
    assert.equal(mockLobbySelf._cardGraphCache.size, twoPlayerMaps.length);
    mockLobbySelf._cancelCardQueue.call(mockLobbySelf);

    // 2. Test BootSplashController: crisp pre-match boot vs active match theme + link-by-link progression
    const splash = new BootSplashController({ minDisplayMs: 0, fadeDurationMs: 0 });
    assert.equal(splash.getWorldGraphState().active, false);
    assert.equal(splash.matchMetaEl?.hidden, true, 'Initial pre-match boot splash must hide match meta banner');
    assert.equal(
      splash.drawWorldGraphOverlay(makeMock2dCtx() as unknown as CanvasRenderingContext2D, 800, 600),
      null,
      'Pre-match boot splash must draw zero worldGraph overlay when no map graph is active'
    );

    const rustPreview = mockLobbySelf._getCachedPreviewMap('rustbasin');
    const rustTheme = resolveMapTheme('rustbasin', 'wasteland');
    splash.setMatchContext({
      mapId: 'rustbasin',
      mapName: 'Rustbasin Gulch',
      mapTheme: rustTheme,
      worldGraph: rustPreview as NonNullable<
        Parameters<InstanceType<typeof BootSplashController>['setMatchContext']>[0]
      >['worldGraph'],
      linkProgress: 0,
    });

    assert.equal(splash.matchMetaEl?.hidden, false);
    assert.equal(splash.mapNameEl?.textContent, 'RUSTBASIN GULCH');
    assert.ok(
      splash.mapThemeEl?.textContent?.includes(rustTheme.brief),
      'Loading screen must display active MapTheme theme line'
    );

    const state0 = splash.getWorldGraphState();
    assert.equal(state0.active, true);
    assert.ok(state0.totalLinks >= 2 && state0.bases >= 2);

    const bootCtx0 = makeMock2dCtx();
    const res0 = splash.drawWorldGraphOverlay(bootCtx0 as unknown as CanvasRenderingContext2D, 800, 600);
    assert.equal(res0?.drawnLinks, 0, 'linkProgress=0 must draw 0 road links initially');

    splash.setRoadProgress(0.5);
    const bootCtxHalf = makeMock2dCtx();
    const resHalf = splash.drawWorldGraphOverlay(bootCtxHalf as unknown as CanvasRenderingContext2D, 800, 600);
    assert.ok(
      resHalf && resHalf.drawnLinks > 0 && resHalf.drawnLinks <= state0.totalLinks,
      'linkProgress=0.5 must progressively draw intermediate road links'
    );

    splash.setRoadProgress(1);
    const bootCtxFull = makeMock2dCtx();
    const resFull = splash.drawWorldGraphOverlay(bootCtxFull as unknown as CanvasRenderingContext2D, 800, 600);
    assert.equal(resFull?.drawnLinks, state0.totalLinks, 'linkProgress=1 must draw all filtered road links');

    splash.clearMatchContext();
    assert.equal(splash.getWorldGraphState().active, false);
    assert.equal(splash.matchMetaEl?.hidden, true);
    splash.destroy();
  } finally {
    g.document = prevDoc;
  }
});

test('cameraPath (#103): fixed 48° pitch, player-side bounds, exact defaultPose & preserved saved zoom', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  const graph = sim.map?.worldGraph as Parameters<typeof buildMatchIntroPath>[0] | undefined;
  assert.ok(graph && Array.isArray(graph.places) && graph.places.length > 0);
  const graphBefore = JSON.stringify(graph);

  const p0Spawn = sim.map.spawns[0];
  const p1Spawn = sim.map.spawns[1];
  const spawnWorld = { x: (p0Spawn.tx + 0.5) * TILE_SIZE, z: (p0Spawn.tz + 0.5) * TILE_SIZE };
  const enemyWorld = { x: (p1Spawn.tx + 0.5) * TILE_SIZE, z: (p1Spawn.tz + 0.5) * TILE_SIZE };

  const savedZoomHeight = 72;
  const defaultPose = { x: spawnWorld.x, z: spawnWorld.z, height: savedZoomHeight };
  const introPath = buildMatchIntroPath(graph, spawnWorld, defaultPose, {
    enemySpawns: [enemyWorld],
  });

  assert.equal(CAMERA_PATH_FIXED_PITCH_DEG, 48);
  assert.equal(introPath.fixedPitchDeg, 48);
  assert.equal(introPath.durationSec, 10);
  assert.ok(introPath.keyframes.length >= 6);

  // Every sampled keyframe stays strictly closer to player spawn than enemy spawn (never crosses to enemy side)
  for (let t = 0; t <= introPath.durationSec; t += 0.25) {
    const sample = sampleCameraPath(introPath, t);
    assertIntroSampleOnPlayerSide(sample, spawnWorld, [enemyWorld], `Intro sample at t=${t}`);
  }

  // Final sample lands on exact defaultPose and preserves saved zoom
  const endSample = sampleCameraPath(introPath, introPath.durationSec);
  assert.equal(endSample.x, defaultPose.x);
  assert.equal(endSample.z, defaultPose.z);
  assert.equal(endSample.height, savedZoomHeight);
  assert.equal(endSample.done, true);

  // Apply to RTSCamera enforces 48° pitch and exact target/height
  const cam = new RTSCamera({ height: savedZoomHeight });
  applyCameraPathPose(cam, endSample);
  assert.equal(cam.targetX, defaultPose.x);
  assert.equal(cam.targetZ, defaultPose.z);
  assert.equal(cam.height, savedZoomHeight);
  assert.ok(Math.abs(cam.pitch - (CAMERA_DEFAULTS.pitchDeg * Math.PI) / 180) < 1e-6);

  // Pure render-only reading of worldGraph (zero mutation)
  assert.equal(JSON.stringify(graph), graphBefore);

  // buildPlaceTourPath visits explored places and returns cleanly to returnPose
  const explored = graph.places.slice(0, 3);
  const returnPose = { x: 94, z: 212, height: 61 };
  const tourPath = buildPlaceTourPath(graph, explored, returnPose);
  assert.equal(tourPath.fixedPitchDeg, 48);
  const tourStart = sampleCameraPath(tourPath, 0);
  const tourEnd = sampleCameraPath(tourPath, tourPath.durationSec);
  assert.equal(tourStart.x, returnPose.x);
  assert.equal(tourStart.z, returnPose.z);
  assert.equal(tourStart.height, returnPose.height);
  assert.equal(tourEnd.x, returnPose.x);
  assert.equal(tourEnd.z, returnPose.z);
  assert.equal(tourEnd.height, returnPose.height);
});

test('matchIntro (#105): direct DOM title card & letterbox use .textContent, theme accent, and honor reduced-motion/skip', () => {
  const { bodyEl, appEl } = createIntroOverlayDomHost();

  const overlay = createMatchIntroOverlay(appEl as unknown as HTMLElement);
  bodyEl.classList.add('is-match-intro');
  overlay.setCurtainOpacity(1);
  assert.equal(overlay.curtain.style.opacity, '1.000');
  assert.equal(overlay.curtain.hidden, false);

  overlay.showLetterbox();
  assert.equal(overlay.root.classList.contains('is-letterbox'), true);

  // XSS-safe .textContent rendering + theme accent color
  const xssTitle = '<img src=x onerror=alert(1)> Rustbasin';
  overlay.showTitleCard({
    mapName: xssTitle,
    themeLine: 'Acid canyon highways & shattered overpasses.',
    accentColor: '#ff8a2b',
  });
  assert.equal(overlay.titleEl.textContent, xssTitle);
  assert.equal(overlay.themeEl.textContent, 'Acid canyon highways & shattered overpasses.');
  assert.equal(overlay.ruleEl.style.backgroundColor, '#ff8a2b');
  assert.equal(overlay.titleCard.hidden, false);
  assert.equal(overlay.titleCard.classList.contains('is-visible'), true);

  // Retract letterbox fades HUD back in
  overlay.retractLetterboxAndShowHud();
  assert.equal(overlay.root.classList.contains('is-letterbox'), false);
  assert.equal(overlay.root.classList.contains('is-retracting'), true);
  assert.equal(bodyEl.classList.contains('is-match-intro'), false);

  // Reduced motion shows title without letterbox bars
  overlay.showReducedMotionTitle({
    mapName: 'Neon Monolith',
    themeLine: 'Corporate glass towers in neon rain.',
    accentColor: '#2cf6ff',
  });
  assert.equal(overlay.root.classList.contains('is-reduced-motion'), true);
  assert.equal(overlay.root.classList.contains('is-letterbox'), false);
  assert.equal(overlay.titleEl.textContent, 'Neon Monolith');

  // Skip immediate resets synchronously
  overlay.skipImmediate();
  assert.equal(overlay.root.hidden, true);
  assert.equal(overlay.titleCard.hidden, true);
  assert.equal(overlay.curtain.hidden, true);
  overlay.dispose();
});

test('WebMcpBridge tour_map (#110): visits explored place names only, rejects IDs & fogged places, returns to pose, mutates zero sim/fog', async () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 1337 });
  const graph = sim.map?.worldGraph as
    | { places: Array<{ id: number; kind: string; name: string; tx: number; tz: number }> }
    | undefined;
  assert.ok(graph && graph.places.length >= 2);

  // No-op when document.modelContext is absent
  const mcpSim = sim as unknown as NonNullable<
    ReturnType<NonNullable<NonNullable<ConstructorParameters<typeof WebMcpBridge>[0]>['getSim']>>
  >;
  const noopBridge = new WebMcpBridge({ getSim: () => mcpSim });
  assert.equal(noopBridge.isSupported(), false);
  assert.equal(noopBridge.registerAll(), false);

  // Reveal two canonical places and keep another place strictly fogged
  sim.fog.grid.fill(FOG_UNEXPLORED);
  const basePlace = graph.places.find((p) => p.kind === 'base')!;
  const distPlace = graph.places.find((p) => p.kind === 'district' && p.name !== basePlace?.name)!;
  const foggedPlace = graph.places.find(
    (p) => p.id !== basePlace?.id && p.id !== distPlace?.id && Math.hypot(p.tx - basePlace.tx, p.tz - basePlace.tz) > 12
  )!;
  assert.ok(basePlace && distPlace && foggedPlace);

  const fogSize = (sim.fog as unknown as { size: number }).size;
  const markTileExplored = (tx: number, tz: number) => {
    const gx = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(tx)));
    const gz = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(tz)));
    sim.fog.grid[gz * fogSize + gx] = FOG_VISIBLE;
  };
  markTileExplored(basePlace.tx, basePlace.tz);
  markTileExplored(distPlace.tx, distPlace.tz);

  const fogBefore = Uint8Array.from(sim.fog.grid);
  const tickBefore = sim.tick;
  const unitsBefore = sim.units.length;
  const buildingsBefore = sim.buildings.length;

  const registered = new Map<
    string,
    { tool: { name: string; execute(args: Record<string, unknown>): Promise<string> | string }; signal?: AbortSignal }
  >();
  const playedPaths: CameraPath[] = [];
  const savedCameraPose = { x: 88, z: 244, height: 63, pitchDeg: 48 };
  const bridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool, { signal }: { signal?: AbortSignal } = {}) {
        registered.set(tool.name, { tool, signal });
      },
    },
    getSim: () => mcpSim,
    getLocalTeam: () => 0,
    getCameraPose: () => ({ ...savedCameraPose }),
    playCameraPath: (path) => {
      playedPaths.push(path);
      return true;
    },
  });
  bridge.syncMatchState({ inMatch: true, modalOpen: false });
  const tourTool = registered.get('tour_map')?.tool;
  assert.ok(tourTool, 'tour_map must be registered');

  // Rejects numeric IDs
  const idReject = JSON.parse(await tourTool.execute({ places: ['0', '1'] }));
  assert.equal(idReject.ok, false);
  assert.match(idReject.error, /name/i);

  // Rejects unexplored places
  const fogReject = JSON.parse(await tourTool.execute({ places: [basePlace.name, foggedPlace.name] }));
  assert.equal(fogReject.ok, false);
  assert.match(fogReject.error, /unexplored|unknown/i);
  assert.equal(playedPaths.length, 0);

  // Tours explored places by canonical name and returns cleanly to previous camera pose
  const okTour = JSON.parse(await tourTool.execute({ places: [basePlace.name, distPlace.name] }));
  assert.equal(okTour.ok, true);
  assert.deepEqual(okTour.visitedPlaces, [basePlace.name, distPlace.name]);
  assert.equal(okTour.fixedPitchDeg, 48);
  assert.equal(playedPaths.length, 1);

  const tourPath = playedPaths[0];
  const endPose = sampleCameraPath(tourPath, tourPath.durationSec);
  assert.equal(endPose.x, savedCameraPose.x);
  assert.equal(endPose.z, savedCameraPose.z);
  assert.equal(endPose.height, savedCameraPose.height);

  // Zero tiles explored and zero simulation mutation
  assert.deepEqual(sim.fog.grid, fogBefore);
  assert.equal(sim.tick, tickBefore);
  assert.equal(sim.units.length, unitsBefore);
  assert.equal(sim.buildings.length, buildingsBefore);
  bridge.destroy();
});

test('Match intro settings persist safely (SSR/Node fallback), honor reduced motion & guards, preserve zoom, and skip in <100ms (#107)', () => {
  // 1. SSR/Node fallback without global localStorage
  clearIntroSettingsMemoryFallback();
  const initialFallback = loadIntroSettings();
  assert.equal(initialFallback.matchIntroMode, DEFAULT_MATCH_INTRO_MODE);
  assert.equal(initialFallback.matchIntroMode, 'always');
  assert.equal(initialFallback.resetCameraAtStart, DEFAULT_RESET_CAMERA_AT_START);
  assert.deepEqual(initialFallback.visitedMapIds, []);

  saveIntroSettings({ matchIntroMode: 'first_visit', resetCameraAtStart: true, savedCameraHeight: 68 });
  const reloadedFallback = loadIntroSettings();
  assert.equal(reloadedFallback.matchIntroMode, 'first_visit');
  assert.equal(reloadedFallback.resetCameraAtStart, true);
  assert.equal(reloadedFallback.savedCameraHeight, 68);
  clearIntroSettingsMemoryFallback();

  // 2. Explicit localStorage mock + malformed JSON & quota error resilience
  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => (backing.has(k) ? (backing.get(k) ?? null) : null),
    setItem: (k: string, v: string) => {
      backing.set(k, String(v));
    },
    removeItem: (k: string) => {
      backing.delete(k);
    },
  };
  backing.set(INTRO_SETTINGS_STORAGE_KEY, '{not-valid-json');
  assert.equal(loadIntroSettings(mockStorage).matchIntroMode, 'always');

  // Legacy default ('first_visit' without introDefaultV2) upgrades to 'always'; explicit 'never' stays 'never'
  backing.set(
    INTRO_SETTINGS_STORAGE_KEY,
    JSON.stringify({ matchIntroMode: 'first_visit', resetCameraAtStart: false, visitedMapIds: ['rustbasin'] })
  );
  assert.equal(loadIntroSettings(mockStorage).matchIntroMode, 'always');
  backing.set(
    INTRO_SETTINGS_STORAGE_KEY,
    JSON.stringify({ matchIntroMode: 'never', resetCameraAtStart: false, visitedMapIds: ['rustbasin'] })
  );
  assert.equal(loadIntroSettings(mockStorage).matchIntroMode, 'never');
  backing.clear();

  saveIntroSettings({ matchIntroMode: 'first_visit', resetCameraAtStart: false }, mockStorage);
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: loadIntroSettings(mockStorage),
      reducedMotion: false,
    }).play,
    true
  );

  const afterVisit = markMapVisited('rustbasin', mockStorage);
  assert.equal(hasVisitedMap('rustbasin', afterVisit), true);
  assert.equal(
    shouldPlayMatchIntro({ mapId: 'rustbasin', settings: afterVisit, reducedMotion: false }).reason,
    'already_visited'
  );
  assert.equal(shouldPlayMatchIntro({ mapId: 'bridgehead', settings: afterVisit, reducedMotion: false }).play, true);

  // 'always' plays even on visited maps; 'never' suppresses even on unvisited maps
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: { matchIntroMode: 'always', visitedMapIds: ['rustbasin'] },
      reducedMotion: false,
    }).play,
    true
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'bridgehead',
      settings: { matchIntroMode: 'never', visitedMapIds: [] },
      reducedMotion: false,
    }).reason,
    'setting_never'
  );

  // 3. Replays, reconnects, loaded saves, startPaused, and prefers-reduced-motion NEVER play intro
  const alwaysSettings = { matchIntroMode: 'always' as const, visitedMapIds: [] as string[] };
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: alwaysSettings,
      isReplay: true,
      reducedMotion: false,
    }).reason,
    'replay'
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: alwaysSettings,
      isReconnect: true,
      reducedMotion: false,
    }).reason,
    'reconnect'
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: alwaysSettings,
      isLoadedSave: true,
      reducedMotion: false,
    }).reason,
    'loaded_save'
  );
  assert.equal(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: alwaysSettings,
      startPaused: true,
      reducedMotion: false,
    }).reason,
    'start_paused'
  );
  assert.equal(
    shouldPlayMatchIntro({ mapId: 'rustbasin', settings: alwaysSettings, reducedMotion: true }).reason,
    'reduced_motion'
  );
  assert.equal(prefersReducedMotion(null), false);
  assert.equal(
    prefersReducedMotion({
      matchMedia: (q: string) => ({ matches: q.includes('prefers-reduced-motion: reduce') }),
    }),
    true
  );

  // 4. Reset camera off preserves saved zoom; Reset camera on returns to default pose
  const defaultPose = { x: 40, z: 240, height: 48, yaw: Math.PI * 0.25 };
  const preserved = resolveMatchCameraPose(defaultPose, 76, false);
  assert.equal(preserved.x, 40);
  assert.equal(preserved.z, 240);
  assert.equal(preserved.height, 76);

  const resetPose = resolveMatchCameraPose(defaultPose, 76, true);
  assert.equal(resetPose.height, 48);
  assert.equal(resetPose.yaw, defaultPose.yaw);

  // 5. Instant skip from frame 0 unlocks camera & HUD synchronously in < 100ms
  const session = new MatchIntroSession();
  const t0 = performance.now();
  session.start({ playIntro: true, isMultiplayer: false, nowMs: t0 });
  assert.equal(session.introPlaying, true);
  assert.equal(session.cameraLocked, true);
  assert.equal(session.hudLocked, true);
  const skipRes = session.skip(performance.now());
  assert.equal(skipRes.skipped, true);
  assert.ok(skipRes.elapsedMs < 100, `Skip must complete in < 100ms (got ${skipRes.elapsedMs.toFixed(2)}ms)`);
  assert.equal(session.cameraLocked, false);
  assert.equal(session.hudLocked, false);
  assert.equal(session.simClockHeld, false);

  // 6. Settings modal HTML & DialogsController wiring check
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('id="set-match-intro"'), 'Settings modal must expose #set-match-intro');
  assert.ok(indexHtml.includes('id="set-reset-camera"'), 'Settings modal must expose #set-reset-camera');
  assert.ok(indexHtml.includes('value="first_visit"'), '#set-match-intro must include first_visit');
  assert.ok(indexHtml.includes('value="always"'), '#set-match-intro must include always');
  assert.ok(indexHtml.includes('value="never"'), '#set-match-intro must include never');
});
