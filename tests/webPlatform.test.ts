import { appSource } from './appSource.js';
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TILE_SIZE } from '../src/engine/math.js';
import { BUILDINGS, POWERS, RELIC_TIERS, RESEARCH, TECH_LANDMARKS, UNITS, YARD_TIERS } from '../src/game/config.js';
import { DIRECTIVES, DOCTRINES } from '../src/game/strategySystem.js';
import { Simulation } from '../src/game/simulation.js';
import { FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import {
  WebMcpBridge,
  buildVisibleSnapshot,
  WEBMCP_TOOL_NAMES,
  WEBMCP_READONLY_TOOL_NAMES,
  WEBMCP_DEV_TOOL_NAMES,
  WEBMCP_ACTION_TOOL_NAMES,
  type ModelContextBridgeLike,
  type WebMcpSimLike,
  type WebMcpToolDefinitionLike,
} from '../src/net/webmcp.js';
import { findValidBuildingPlacements, inspectGeoVentReach } from '../src/net/webmcp/placementHelpers.js';
import { buildDecisionOptions } from '../src/net/webmcp/decisionSurface.js';
import {
  LocalAiManager,
  SUPPORTED_AI_FACTIONS,
  AI_COPY_SLOT_LIMITS,
  BANTER_JSON_SCHEMA,
  TICKER_JSON_SCHEMA,
  DEBRIEF_JSON_SCHEMA,
  SIGNAGE_BATCH_JSON_SCHEMA,
  sanitizePlainText,
  buildDeterministicOrbitalDebrief,
  buildDeterministicSectorHeadline,
  buildDeterministicMatchSignageCopy,
  type LocalLanguageModelApi,
  type LocalLanguageModelSession,
  type LocalLanguageDetectorApi,
  type LocalTranslatorApi,
} from '../src/ai/localAi.js';
import {
  NetSession,
  encodeManualToken,
  decodeManualToken,
  hasSnapSdpAttribute,
  inspectSnapNegotiation,
  type NetRoomLike,
} from '../src/net/netSync.js';
import { P2PRoom, type BroadcastChannelLike, type DataChannelLike, type PeerConnectionLike } from '../src/net/p2p.js';
import {
  HtmlSignageAtlas,
  SIGNAGE_ATLAS_WIDTH,
  SIGNAGE_ATLAS_HEIGHT,
  getAtlasSlotUv,
  extractSignageStateFromSim,
} from '../src/engine/htmlSignageAtlas.js';
import { collectVisibleSignageQuads } from '../src/engine/render/signagePass.js';
import {
  ShaderRegistry,
  compileProgramsAsync,
  detectDisplayColorCaps,
  configureHdrDrawingBuffer,
} from '../src/engine/gl.js';
import { ComicRenderer } from '../src/engine/renderer.js';
import { COMPOSITE_FS, RT_GI_FS } from '../src/engine/shaders.js';
import { InputController, NATIVE_RTS_LOCK_KEYS } from '../src/game/input.js';
import { PerfGovernor, PERF_RELIEF_LEVELS, type PressureObserverConstructorLike } from '../src/engine/perfGovernor.js';
import { WakeLockManager } from '../src/engine/wakeLock.js';
import {
  installAnchoredContainerQueries,
  wirePopoverAria,
  positionAnchoredFallback,
  attachFallbackTooltip,
} from '../src/ui/popoverHelpers.js';
import { createFakeElement, type FakeClassList, type FakeElement, type FakeStyle } from './testDom.js';
import { createProxyCanvas2dCtx, overrideGlobals, readRepoFile } from './uiBatchHelpers.js';

interface LmCreateOpts {
  monitor?: (m: { addEventListener(type: string, fn: (e: { loaded?: number; total?: number }) => void): void }) => void;
  samplingMode?: string;
  [key: string]: unknown;
}
type LmPromptOpts = Parameters<LocalLanguageModelSession['prompt']>[1];
type InputControllerInternal = InputController & {
  update(dt: number): void;
  _handleRightClick(ev: MouseEvent): void;
  _setRally(sim: unknown, ids: number[], x: number, z: number): void;
};

interface TestWorldGraphPlace {
  id: number;
  kind: string;
  tx: number;
  tz: number;
  name: string;
}

interface TestMapShape {
  vignettes?: Array<{
    id?: string;
    name?: string;
    kind?: string;
    tx?: number;
    tz?: number;
    x?: number;
    z?: number;
    cx?: number;
    cz?: number;
  }>;
  sceneSites?: Array<Record<string, unknown>>;
  worldGraph?: {
    places: TestWorldGraphPlace[];
    links: Array<Record<string, unknown>>;
  };
}

function asTestMap(map: unknown): TestMapShape {
  return map as TestMapShape;
}

interface MockEventPayload {
  type: string;
  [key: string]: unknown;
}

type MockEventListener = (ev: MockEventPayload) => void;

interface MockListenerOptions {
  capture?: boolean;
  signal?: AbortSignal;
}

interface MockEventTarget {
  addEventListener(type: string, fn: MockEventListener, opts?: boolean | MockListenerOptions): void;
  removeEventListener(type: string, fn: MockEventListener, opts?: boolean | MockListenerOptions): void;
  dispatchEvent(ev: MockEventPayload): boolean;
}

function createEventTargetMock<T extends object = Record<string, never>>(extra: T = {} as T): MockEventTarget & T {
  const listeners = new Map<string, Set<{ fn: MockEventListener; capture: boolean }>>();
  const target: MockEventTarget = {
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      const entry = { fn, capture };
      set.add(entry);
      if (typeof opts === 'object' && opts?.signal) {
        opts.signal.addEventListener('abort', () => listeners.get(type)?.delete(entry));
      }
    },
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const set = listeners.get(type);
      if (!set) return;
      for (const entry of set) {
        if (entry.fn === fn && entry.capture === capture) {
          set.delete(entry);
        }
      }
    },
    dispatchEvent(ev) {
      const set = listeners.get(ev.type);
      if (!set) return true;
      for (const entry of [...set]) {
        entry.fn(ev);
      }
      return true;
    },
  };
  return Object.defineProperties(target, Object.getOwnPropertyDescriptors(extra)) as MockEventTarget & T;
}

interface MockDomRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface MockDomElement extends MockEventTarget {
  tagName: string;
  id: string;
  hidden: boolean;
  value: string;
  type: string;
  min?: string;
  max?: string;
  step?: string;
  interestForElement?: unknown;
  dataset: Record<string, string | undefined>;
  style: FakeStyle;
  classList: FakeClassList;
  parentElement: FakeElement | null;
  offsetWidth: number;
  offsetHeight: number;
  textContent: string;
  setAttribute(k: string, v: unknown): void;
  getAttribute(k: string): string | null;
  hasAttribute(k: string): boolean;
  removeAttribute(k: string): void;
  getBoundingClientRect(): MockDomRect;
  closest(sel: string): FakeElement | null;
  matches(selector: string): boolean;
}

function createDomElementMock(
  tagName = 'div',
  {
    id = '',
    rect = { left: 100, top: 100, right: 160, bottom: 140, width: 60, height: 40 },
  }: { id?: string; rect?: MockDomRect } = {}
): MockDomElement {
  const base = createFakeElement(tagName, id);
  const events = createEventTargetMock();
  const el = base as unknown as MockDomElement;
  el.offsetWidth = rect.width;
  el.offsetHeight = rect.height;
  el.getBoundingClientRect = () => ({ ...rect });
  el.matches = () => false;
  el.addEventListener = events.addEventListener;
  el.removeEventListener = events.removeEventListener;
  el.dispatchEvent = events.dispatchEvent;
  return el;
}

interface VercelHeaderRule {
  source: string;
  headers?: Array<{ key: string; value: string }>;
}

interface VercelRedirectRule {
  source?: string;
  destination: string;
  statusCode?: number;
  has?: Array<{ type: string; value: string }>;
}

interface VercelConfig {
  headers?: VercelHeaderRule[];
  redirects?: VercelRedirectRule[];
}

function readVercelConfig(): VercelConfig {
  return JSON.parse(readRepoFile('vercel.json')) as VercelConfig;
}

interface MockRtsCanvas extends MockEventTarget {
  clientWidth: number;
  clientHeight: number;
  style: { cursor: string };
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
  requestPointerLock?: (opts?: Record<string, unknown>) => Promise<void>;
}

type MockRtsCanvasProps = Omit<MockRtsCanvas, keyof MockEventTarget>;

function createMockRtsCanvas(onPointerLock?: (opts?: Record<string, unknown>) => void): MockRtsCanvas {
  const extra: MockRtsCanvasProps = {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  };
  if (onPointerLock) {
    extra.requestPointerLock = (opts?: Record<string, unknown>) => {
      onPointerLock(opts);
      return Promise.resolve();
    };
  }
  return createEventTargetMock(extra);
}

interface MockRtsCamera {
  targetX: number;
  targetZ: number;
  goalTargetX: number;
  goalTargetZ: number;
  yaw: number;
  height: number;
  jumps: Array<[number, number]>;
  jumpTo(x: number, z: number): void;
}

function createMockRtsCamera(): MockRtsCamera {
  const cam: MockRtsCamera = {
    targetX: 50,
    targetZ: 50,
    goalTargetX: 50,
    goalTargetZ: 50,
    yaw: 0.78,
    height: 32,
    jumps: [],
    jumpTo(x: number, z: number) {
      cam.targetX = x;
      cam.targetZ = z;
      cam.goalTargetX = x;
      cam.goalTargetZ = z;
      cam.jumps.push([x, z]);
    },
  };
  return cam;
}

interface MockUiState {
  selectedIds: number[];
  selectedMapObject: unknown;
  mode: string;
  placement: { active: boolean; type: string | null; tx?: number; tz?: number; valid?: boolean };
  marquee: { active: boolean; x0: number; y0: number; x1: number; y1: number };
  orderMarkers: unknown[];
}

function createMockUiState(overrides: Partial<MockUiState> = {}): MockUiState {
  return {
    selectedIds: [],
    selectedMapObject: null,
    mode: 'normal',
    placement: { active: false, type: null },
    marquee: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 },
    orderMarkers: [],
    ...overrides,
  };
}

class MockDomEvent {
  type: string;
  constructor(type: string, init: Record<string, unknown> = {}) {
    this.type = type;
    Object.assign(this, init);
  }
}

interface FullscreenRtsEnv {
  mockWindow: MockEventTarget & { innerWidth: number; innerHeight: number; devicePixelRatio: number };
  mockDocument: MockEventTarget & {
    documentElement: MockEventTarget;
    body: { tagName: string };
    readonly fullscreenElement: unknown;
    readonly pointerLockElement: unknown;
    readonly hidden: boolean;
    elementFromPoint(): unknown;
    exitPointerLock(): void;
  };
  canvas: MockRtsCanvas;
  kbLockCalls: string[][];
  getKbUnlockCalls: () => number;
  pointerLockOptions: Array<Record<string, unknown> | null>;
  getLockRequests: () => number;
  setFullscreenEl: (el: unknown) => void;
  setHoverTarget: (el: unknown) => void;
  setDocHidden: (hidden: boolean) => void;
  restore: () => void;
}

function installFullscreenRtsEnv(
  opts: {
    initialFullscreen?: 'docEl' | 'canvas' | null;
    devicePixelRatio?: number;
    includeEvents?: boolean;
    includeNavigator?: boolean;
  } = {}
): FullscreenRtsEnv {
  const mockWindow = createEventTargetMock({
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: opts.devicePixelRatio ?? 1,
  });
  const mockDocEl = createEventTargetMock();
  let fullscreenEl: unknown = opts.initialFullscreen === 'docEl' ? mockDocEl : null;
  let pointerLockEl: unknown = null;
  let hoverTarget: unknown = null;
  let docHidden = false;
  let kbUnlockCalls = 0;
  let lockRequests = 0;
  const kbLockCalls: string[][] = [];
  const pointerLockOptions: Array<Record<string, unknown> | null> = [];

  const mockDocument = createEventTargetMock({
    documentElement: mockDocEl,
    body: { tagName: 'BODY' },
    get fullscreenElement() {
      return fullscreenEl;
    },
    get pointerLockElement() {
      return pointerLockEl;
    },
    get hidden() {
      return docHidden;
    },
    elementFromPoint() {
      return hoverTarget;
    },
    exitPointerLock() {
      pointerLockEl = null;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
    },
  });

  const canvas = createMockRtsCanvas((lockOpts) => {
    lockRequests++;
    pointerLockOptions.push(lockOpts || null);
    pointerLockEl = canvas;
    mockDocument.dispatchEvent({ type: 'pointerlockchange' });
  });
  if (opts.initialFullscreen === 'canvas') fullscreenEl = canvas;
  hoverTarget = canvas;

  const globals: Record<string, unknown> = {
    window: mockWindow,
    document: mockDocument,
  };
  if (opts.includeNavigator !== false) {
    globals.navigator = {
      keyboard: {
        async lock(keys: string[]) {
          kbLockCalls.push(keys);
        },
        unlock() {
          kbUnlockCalls++;
        },
      },
      permissions: {
        async query() {
          return { state: 'granted' };
        },
      },
    };
  }
  if (opts.includeEvents) {
    globals.Event = MockDomEvent;
    globals.MouseEvent = MockDomEvent;
    globals.PointerEvent = MockDomEvent;
  }
  const restore = overrideGlobals(globals);

  return {
    mockWindow,
    mockDocument,
    canvas,
    kbLockCalls,
    getKbUnlockCalls: () => kbUnlockCalls,
    pointerLockOptions,
    getLockRequests: () => lockRequests,
    setFullscreenEl: (el) => {
      fullscreenEl = el;
    },
    setHoverTarget: (el) => {
      hoverTarget = el;
    },
    setDocHidden: (h) => {
      docHidden = h;
    },
    restore,
  };
}

function createMockModelContext() {
  const registered = new Map<string, { tool: WebMcpToolDefinitionLike; signal?: AbortSignal }>();
  const abortedSignals: string[] = [];
  const mockModelContext: ModelContextBridgeLike = {
    registerTool(tool, opts) {
      const signal = opts?.signal;
      registered.set(tool.name, { tool, signal });
      signal?.addEventListener('abort', () => {
        abortedSignals.push(tool.name);
        registered.delete(tool.name);
      });
    },
  };
  const execTool = async (name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const entry = registered.get(name);
    assert.ok(entry, `tool ${name} registered`);
    return JSON.parse(await entry.tool.execute(args)) as Record<string, unknown>;
  };
  return { registered, abortedSignals, mockModelContext, execTool };
}

function createObserverSim(): Simulation {
  return new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 505,
    localTeam: -1,
    slots: [
      { faction: 'ironbloom', isHuman: true },
      { faction: 'glassbone', isHuman: true },
    ],
  });
}

// ============================================================================
// #5 WebMcpBridge
// ============================================================================
test('WebMcpBridge registers 16 tools with AbortController teardown, consequentialHint, FoW filtering, camera/pause/surrender, capture/salvage, guest/replay guards, and Permissions-Policy', async () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 101 });
  const simAsMcp = sim as unknown as WebMcpSimLike;
  // Graceful no-op when document.modelContext is unavailable
  const noopBridge = new WebMcpBridge({ getSim: () => simAsMcp });
  assert.equal(noopBridge.isSupported(), false);
  assert.equal(noopBridge.registerAll(), false);
  assert.equal(noopBridge.syncMatchState({ inMatch: true, modalOpen: false }), false);
  noopBridge.unregisterAll();
  noopBridge.destroy();

  // Mock document.modelContext with AbortController signal tracking
  const { registered, abortedSignals, mockModelContext, execTool } = createMockModelContext();

  const dispatched: Array<{ cmd: string; payload: Record<string, unknown> }> = [];
  const cameraMoves: Array<{ x: number; z: number; opts?: unknown }> = [];
  let pausedState = false;
  let onlineState = false;
  let replayState = false;
  let dispatchReturnValue = true;

  const bridge = new WebMcpBridge({
    modelContext: mockModelContext,
    getSim: () => simAsMcp,
    getLocalTeam: () => 0,
    setCameraFocus: (x, z, opts) => {
      cameraMoves.push({ x, z, opts });
      return true;
    },
    setPaused: (p) => {
      pausedState = Boolean(p);
      return true;
    },
    isPaused: () => pausedState,
    isOnline: () => onlineState,
    isReplay: () => replayState,
    dispatchCommand: (cmd, payload) => {
      dispatched.push({ cmd, payload: (payload ?? {}) as Record<string, unknown> });
      return dispatchReturnValue;
    },
  });

  assert.equal(bridge.isSupported(), true);
  assert.equal(bridge.syncMatchState({ inMatch: true, modalOpen: false }), true);
  assert.equal(bridge.isRegistered(), true);
  assert.equal(registered.size, WEBMCP_TOOL_NAMES.length);
  assert.deepEqual(bridge.getRegisteredToolNames(), [...WEBMCP_TOOL_NAMES]);

  // Verify readOnlyHint tools + 1 dev readOnlyHint tool and action tools with consequentialHint on sell_building, trigger_superweapon, surrender
  for (const name of [...WEBMCP_READONLY_TOOL_NAMES, ...WEBMCP_DEV_TOOL_NAMES]) {
    assert.equal(registered.get(name)?.tool.annotations?.readOnlyHint, true, `${name} must have readOnlyHint: true`);
  }
  assert.equal(WEBMCP_READONLY_TOOL_NAMES.length, 20);
  assert.equal(WEBMCP_DEV_TOOL_NAMES.length, 1);
  assert.equal(WEBMCP_ACTION_TOOL_NAMES.length, 27);

  const firstVig = asTestMap(sim.map).vignettes?.[0];
  if (firstVig) {
    const vtx = Math.floor((firstVig.cx ?? 0) / TILE_SIZE);
    const vtz = Math.floor((firstVig.cz ?? 0) / TILE_SIZE);
    sim.fog.revealCircle(vtx, vtz, 2);
  }
  const geoRes = (await execTool('get_sector_geography')) as {
    ok: boolean;
    urbanDistricts: Array<{ x: number; z: number; radius: number }>;
    bridges: unknown[];
    tunnels: unknown[];
    edgePortals: unknown[];
    places: unknown[];
    links: unknown[];
    crossings: unknown[];
    sceneSites: unknown[];
    vignettes: Array<{ x: number; z: number }>;
    hazards: unknown;
  };
  assert.equal(geoRes.ok, true);
  assert.ok(Array.isArray(geoRes.urbanDistricts) && geoRes.urbanDistricts.length > 0 && Array.isArray(geoRes.bridges));
  assert.ok(geoRes.urbanDistricts[0].x > 0 && geoRes.urbanDistricts[0].z > 0 && geoRes.urbanDistricts[0].radius > 0);
  assert.ok(Array.isArray(geoRes.tunnels) && Array.isArray(geoRes.edgePortals));
  assert.ok(Array.isArray(geoRes.places) && geoRes.places.length > 0 && Array.isArray(geoRes.links));
  assert.ok(Array.isArray(geoRes.crossings) && Array.isArray(geoRes.sceneSites));
  assert.ok(Array.isArray(geoRes.vignettes) && geoRes.vignettes.length > 0 && geoRes.hazards);
  assert.ok(geoRes.vignettes[0].x > 0 && geoRes.vignettes[0].z > 0);
  assert.equal(registered.get('sell_building')?.tool.annotations?.consequentialHint, true);
  assert.equal(registered.get('trigger_superweapon')?.tool.annotations?.consequentialHint, true);
  assert.equal(registered.get('surrender')?.tool.annotations?.consequentialHint, true);

  // Strict sim.fog zero-cheat filtering: hidden & cloaked enemies stay invisible
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(enemyYard);
  const fogHiddenTank = sim.spawnUnit(1, 'tank', enemyYard.x, enemyYard.z);
  const cloakedUnit = sim.spawnUnit(1, 'scout', 20 * TILE_SIZE, 20 * TILE_SIZE);
  assert.ok(fogHiddenTank && cloakedUnit);
  cloakedUnit.stealthed = true;

  // Ensure enemyYard & fogHiddenTank are strictly in fog
  sim.fog.grid.fill(FOG_UNEXPLORED);
  const ownYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(ownYard);
  const fogSize = Number(sim.fog.size);
  const ownTx = Math.floor(ownYard.x / TILE_SIZE);
  const ownTz = Math.floor(ownYard.z / TILE_SIZE);
  sim.fog.grid[ownTz * fogSize + ownTx] = FOG_VISIBLE;

  const snapFogged = buildVisibleSnapshot(simAsMcp, 0);
  assert.ok(snapFogged);
  assert.equal(
    snapFogged.visibleEnemies.units.some((u) => u.id === fogHiddenTank.id),
    false
  );
  assert.equal(
    snapFogged.visibleEnemies.buildings.some((b) => b.id === enemyYard.id),
    false
  );

  const visibleEnemiesRes = await execTool('get_visible_enemies');
  assert.equal(visibleEnemiesRes.ok, true);
  assert.equal(visibleEnemiesRes.unitCount, 0);
  assert.equal(visibleEnemiesRes.buildingCount, 0);

  // Attack order & set_camera_focus against fogged enemy must be rejected
  const ownUnit = sim.units.find((u) => u.team === 0);
  assert.ok(ownUnit);
  const fogOrderRes = await execTool('issue_unit_order', {
    unitIds: [ownUnit.id],
    order: 'attackTarget',
    targetId: fogHiddenTank.id,
  });
  assert.equal(fogOrderRes.ok, false);
  assert.match(String(fogOrderRes.error), /Fog of War/i);

  const fogCamRes = await execTool('set_camera_focus', { entityId: fogHiddenTank.id });
  assert.equal(fogCamRes.ok, false);
  assert.match(String(fogCamRes.error), /Fog of War/i);

  // Reveal all fog: uncloaked enemy appears, cloaked enemy remains hidden
  sim.fog.grid.fill(FOG_VISIBLE);
  const snapRevealed = buildVisibleSnapshot(simAsMcp, 0);
  assert.ok(snapRevealed);
  assert.equal(
    snapRevealed.visibleEnemies.units.some((u) => u.id === fogHiddenTank.id),
    true
  );
  assert.equal(
    snapRevealed.visibleEnemies.units.some((u) => u.id === cloakedUnit.id),
    false
  );
  assert.equal(
    snapRevealed.visibleEnemies.buildings.some((b) => b.id === enemyYard.id),
    true
  );

  // set_camera_focus, toggle_pause, and surrender tools
  const camRes = await execTool('set_camera_focus', { x: 84, z: 96 });
  assert.equal(camRes.ok, true);
  assert.equal(cameraMoves[0].x, 84);
  assert.equal(cameraMoves[0].z, 96);

  const pauseRes = await execTool('toggle_pause', { paused: true });
  assert.equal(pauseRes.ok, true);
  assert.equal(pauseRes.paused, true);
  assert.equal(pausedState, true);

  onlineState = true;
  const onlinePauseRes = await execTool('toggle_pause', { paused: false });
  assert.equal(onlinePauseRes.ok, false);
  onlineState = false;
  pausedState = false;

  // 'capture' order validation (requires engineer + visible techLandmark) & 'salvage' validation
  const nonEngCapture = await execTool('issue_unit_order', {
    unitIds: [ownUnit.id],
    order: 'capture',
    landmarkId: 999,
  });
  assert.equal(nonEngCapture.ok, false);
  assert.match(String(nonEngCapture.error), /engineer/i);

  const eng = sim.spawnUnit(0, 'engineer', ownYard.x + 4, ownYard.z);
  assert.ok(eng);
  sim.worldMechanics = sim.worldMechanics || ({} as typeof sim.worldMechanics);
  sim.worldMechanics.techLandmarks = [
    {
      id: 707,
      type: 'relay',
      x: ownYard.x + 12,
      z: ownYard.z,
      owner: -1,
    } as unknown as (typeof sim.worldMechanics.techLandmarks)[number],
  ];
  const capRes = await execTool('issue_unit_order', {
    unitIds: [eng.id],
    order: 'capture',
    landmarkId: 707,
  });
  assert.equal(capRes.ok, true);
  assert.equal(dispatched[dispatched.length - 1].cmd, 'captureLandmark');
  assert.equal(dispatched[dispatched.length - 1].payload.landmarkId, 707);

  const badSalvage = await execTool('issue_unit_order', {
    unitIds: [ownUnit.id],
    order: 'salvage',
  });
  assert.equal(badSalvage.ok, false);
  sim.scrapFields = [
    { id: 808, x: ownYard.x + 8, z: ownYard.z + 4, amount: 400 } as unknown as (typeof sim.scrapFields)[number],
  ];
  const salvageRes = await execTool('issue_unit_order', {
    unitIds: [ownUnit.id],
    order: 'salvage',
    scrapFieldId: 808,
  });
  assert.equal(salvageRes.ok, true);
  assert.equal(dispatched[dispatched.length - 1].cmd, 'salvage');
  assert.equal(dispatched[dispatched.length - 1].payload.scrapFieldId, 808);

  // Action tools route through dispatchCommand
  const prevLen = dispatched.length;
  const sellRes = await execTool('sell_building', { buildingId: ownYard.id });
  assert.equal(sellRes.ok, true);
  assert.equal(dispatched[prevLen].cmd, 'sellBuilding');

  const swRes = await execTool('trigger_superweapon', { powerId: 'catalyst_strike', x: 100, z: 120 });
  assert.equal(swRes.ok, true);
  assert.equal(dispatched[prevLen + 1].cmd, 'usePower');

  const surrRes = await execTool('surrender');
  assert.equal(surrRes.ok, true);
  assert.equal(dispatched[prevLen + 2].cmd, 'surrender');

  // Dropped guest (sim.isNetClient && dispatchCommand returns false) & replay mode return { ok: false }
  sim.isNetClient = true;
  dispatchReturnValue = false;
  const droppedGuestRes = await execTool('surrender');
  assert.equal(droppedGuestRes.ok, false);
  assert.equal(droppedGuestRes.remote, true);
  sim.isNetClient = false;
  dispatchReturnValue = true;

  replayState = true;
  const replayActionRes = await execTool('surrender');
  assert.equal(replayActionRes.ok, false);
  assert.match(String(replayActionRes.error), /replay/i);
  replayState = false;

  // Verify vercel.json defines Permissions-Policy: tools=(self)
  const vercelCfg = readVercelConfig();
  const rootHeaders = (vercelCfg.headers ?? []).find((h) => h.source === '/(.*)')?.headers ?? [];
  assert.ok(
    rootHeaders.some((h) => h.key === 'Permissions-Policy' && h.value.includes('tools=(self)')),
    'vercel.json must expose Permissions-Policy: tools=(self)'
  );

  // AbortController teardown on modal open / disable / match teardown
  bridge.syncMatchState({ inMatch: true, modalOpen: true });
  assert.equal(bridge.isRegistered(), false);
  assert.equal(registered.size, 0);
  assert.equal(abortedSignals.length, WEBMCP_TOOL_NAMES.length);

  bridge.syncMatchState({ inMatch: true, modalOpen: false });
  assert.equal(registered.size, WEBMCP_TOOL_NAMES.length);
  bridge.setEnabled(false);
  assert.equal(registered.size, 0);
  bridge.destroy();
});

// ============================================================================
// #6 LocalAiManager
// ============================================================================
test('LocalAiManager checks availability without auto-download, supports explicit download, banter cooldowns, debrief & translate fallbacks, and destroy()', async () => {
  assert.equal(sanitizePlainText('<script>alert(1)</script><b>Hold the line!</b>'), 'alert(1) Hold the line!');

  let createCalls = 0;
  let promptSessionDestroyed = 0;
  let detectorDestroyed = 0;
  let translatorDestroyed = 0;
  let clockMs = 100_000;

  const mockLanguageModel: LocalLanguageModelApi = {
    async availability() {
      return createCalls > 0 ? 'available' : 'downloadable';
    },
    async create(opts?: LmCreateOpts) {
      createCalls++;
      const listeners = new Map<string, (e: { loaded?: number; total?: number }) => void>();
      const monitor = {
        addEventListener(type: string, fn: (e: { loaded?: number; total?: number }) => void) {
          listeners.set(type, fn);
        },
      };
      opts?.monitor?.(monitor);
      listeners.get('downloadprogress')?.({ loaded: 0.5, total: 1 });
      listeners.get('downloadprogress')?.({ loaded: 1, total: 1 });
      return {
        async prompt() {
          return '';
        },
        async clone() {
          return {
            async prompt(_p: string, pOpts?: LmPromptOpts) {
              const props = (pOpts?.responseConstraint as { properties?: Record<string, unknown> } | undefined)
                ?.properties;
              if (props?.text) {
                return JSON.stringify({ text: '<img src=x onerror=alert(1)>Hold the ridge!' });
              }
              if (props?.tacticalGrade) {
                return JSON.stringify({
                  headline: '<b>Ironbloom Prevails</b>',
                  tacticalGrade: 'A',
                  turningPoint: 'Captured <i>central</i> relay.',
                  strengths: ['Fast economy'],
                  improvements: ['Scout earlier'],
                  commanderSignoff: 'Steel holds.',
                });
              }
              return '<img src=x onerror=alert(1)>Hold the ridge!';
            },
            destroy() {
              promptSessionDestroyed++;
            },
          };
        },
        destroy() {
          promptSessionDestroyed++;
        },
      };
    },
  };

  // 1. Offline / fallback checks without triggering model download
  const offlineAi = new LocalAiManager({
    LanguageModel: mockLanguageModel,
    now: () => clockMs,
    banterCooldownMs: 30_000,
  });

  const avail = await offlineAi.checkAvailability();
  assert.equal(avail, 'downloadable');
  assert.equal(createCalls, 0, 'checkAvailability must never auto-download model');

  // Banter across all 5 factions falls back cleanly without calling create()
  for (const faction of SUPPORTED_AI_FACTIONS) {
    const res = await offlineAi.generateFactionBanter({ faction, event: 'match_start' });
    assert.equal(res.source, 'fallback');
    assert.equal(res.suppressed, false);
    assert.ok(res.text && res.text.length > 5);
    assert.equal(/[<>]/.test(res.text), false);
  }
  assert.equal(createCalls, 0, 'Banter must never auto-download when status is downloadable');

  // Per-(faction, event) cooldown enforcement & bypass
  const throttled = await offlineAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
  });
  assert.equal(throttled.source, 'cooldown');
  assert.equal(throttled.suppressed, true);
  assert.equal(throttled.text, null);

  const bypassed = await offlineAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
    bypassCooldown: true,
  });
  assert.equal(bypassed.source, 'fallback');
  assert.ok(bypassed.text);

  clockMs += 31_000;
  const afterCooldown = await offlineAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
  });
  assert.equal(afterCooldown.source, 'fallback');

  // Offline Orbital Debrief fallback schema & translate fallback
  const fallbackDebrief = await offlineAi.generateOrbitalDebrief({
    victory: true,
    faction: 'aurelia',
    duration: 360,
    creditsHarvested: 9500,
    enemiesDestroyed: 14,
    unitsLost: 4,
    buildingsBuilt: 8,
  });
  assert.equal(fallbackDebrief.source, 'fallback');
  assert.ok(['S', 'A', 'B', 'C', 'D'].includes(fallbackDebrief.tacticalGrade));
  assert.ok(fallbackDebrief.strengths.length >= 1 && fallbackDebrief.improvements.length >= 2);
  assert.deepEqual(buildDeterministicOrbitalDebrief({ victory: false, faction: 'rustborn' }).source, 'fallback');

  const fallbackTr = await offlineAi.detectAndTranslate('<b>Hola</b> comandante', 'en');
  assert.deepEqual(fallbackTr, { translated: null, sourceLang: null, original: 'Hola comandante' });
  offlineAi.destroy();

  // 2. Explicit user-gesture download + AI debrief + translation + destroy()
  const mockDetector: LocalLanguageDetectorApi = {
    async availability() {
      return 'available';
    },
    async create() {
      return {
        async detect() {
          return [{ detectedLanguage: 'es', confidence: 0.96 }];
        },
        destroy() {
          detectorDestroyed++;
        },
      };
    },
  };
  const mockTranslator: LocalTranslatorApi = {
    async availability() {
      return 'available';
    },
    async create() {
      return {
        async translate() {
          return '<script>bad</script>Hello commander';
        },
        destroy() {
          translatorDestroyed++;
        },
      };
    },
  };

  const ai = new LocalAiManager({
    LanguageModel: mockLanguageModel,
    LanguageDetector: mockDetector,
    Translator: mockTranslator,
    now: () => clockMs,
  });

  const progressUpdates: number[] = [];
  const dl = await ai.downloadModel({ onProgress: (p) => progressUpdates.push(p) });
  assert.equal(dl.ok, true);
  assert.equal(dl.availability, 'available');
  assert.equal(progressUpdates[progressUpdates.length - 1], 1);

  const aiBanter = await ai.generateFactionBanter({ faction: 'glassbone', event: 'superweapon' });
  assert.equal(aiBanter.source, 'ai');
  assert.ok(aiBanter.text);
  assert.equal(aiBanter.text.includes('<'), false);

  const aiDebrief = await ai.generateOrbitalDebrief({ victory: true, faction: 'ironbloom' });
  assert.equal(aiDebrief.source, 'ai');
  assert.equal(aiDebrief.headline, 'Ironbloom Prevails');
  assert.equal(aiDebrief.turningPoint, 'Captured central relay.');

  const tr = await ai.detectAndTranslate('Hola comandante', 'en-US');
  assert.equal(tr.translated, 'bad Hello commander');
  assert.equal(tr.sourceLang, 'es');
  assert.equal(tr.targetLang, 'en-US');

  // Default >= 35s per-speaker cooldown blocks different events from the same speaker
  const speakerAi = new LocalAiManager({
    LanguageModel: mockLanguageModel,
    LanguageDetector: mockDetector,
    Translator: mockTranslator,
    now: () => clockMs,
  });
  const firstSpeak = await speakerAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
  });
  assert.equal(firstSpeak.source, 'ai');
  const crossEventThrottled = await speakerAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'superweapon',
  });
  assert.equal(crossEventThrottled.source, 'cooldown');
  assert.equal(crossEventThrottled.suppressed, true);
  // Different speaker is unaffected
  const otherSpeaker = await speakerAi.generateFactionBanter({
    faction: 'rustborn',
    event: 'superweapon',
  });
  assert.equal(otherSpeaker.source, 'ai');
  clockMs += 34_999;
  assert.equal((await speakerAi.generateFactionBanter({ faction: 'ironbloom', event: 'disaster' })).source, 'cooldown');
  clockMs += 2;
  assert.equal((await speakerAi.generateFactionBanter({ faction: 'ironbloom', event: 'disaster' })).source, 'ai');

  // durationSec debrief accuracy (both deterministic fallback & AI prompt telemetry)
  const shortDebrief = buildDeterministicOrbitalDebrief({
    victory: true,
    faction: 'ironbloom',
    durationSec: 180,
    victoryReason: 'Elimination',
    teams: [
      { id: 0, faction: 'ironbloom', allianceTeam: 0, isHuman: true },
      { id: 1, faction: 'chitin', allianceTeam: 1, defeated: true, kills: 3 },
    ],
    creditsHarvested: 6000,
    enemiesDestroyed: 10,
    unitsLost: 2,
    buildingsBuilt: 6,
  });
  assert.ok(shortDebrief.turningPoint.includes('3 min'));
  assert.ok(shortDebrief.turningPoint.includes('Chitin'));

  // releaseSessions() destroys cached sessions while keeping LocalAiManager reusable
  const destroyedBeforeRelease = promptSessionDestroyed;
  await speakerAi.detectAndTranslate('Hola', 'en');
  speakerAi.releaseSessions();
  assert.ok(promptSessionDestroyed > destroyedBeforeRelease, 'releaseSessions must destroy cached base session');
  clockMs += 36_000;
  const reusedAfterRelease = await speakerAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
  });
  assert.equal(reusedAfterRelease.source, 'ai', 'LocalAiManager must remain reusable after releaseSessions()');
  speakerAi.destroy();

  ai.destroy();
  assert.ok(promptSessionDestroyed >= 1);
  assert.equal(detectorDestroyed, 2);
  assert.equal(translatorDestroyed, 2);
});

// ============================================================================
// #7 WebRTC SNAP & Vercel 301 Redirect
// ============================================================================
test('WebRTC SNAP SDP attributes survive token encode/decode, handle mixed handshakes, expose NetSession telemetry, and vercel.json defines 301 redirect', async () => {
  const snapSdp = [
    'v=0',
    'o=- 123456 2 IN IP4 127.0.0.1',
    's=-',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=sctp-init:AAAAAQIDBAUGBwgJCgsMDQ4PEA==',
    'a=sctp-port:5000',
  ].join('\r\n');
  const legacySdp = [
    'v=0',
    'o=- 987654 2 IN IP4 127.0.0.1',
    's=-',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=sctp-port:5000',
  ].join('\r\n');

  assert.equal(hasSnapSdpAttribute(snapSdp), true);
  assert.equal(hasSnapSdpAttribute(legacySdp), false);

  assert.deepEqual(inspectSnapNegotiation(snapSdp, snapSdp), {
    localSnap: true,
    remoteSnap: true,
    snapNegotiated: true,
  });
  assert.deepEqual(inspectSnapNegotiation(snapSdp, legacySdp), {
    localSnap: true,
    remoteSnap: false,
    snapNegotiated: false,
  });

  const offerToken = encodeManualToken('MF-OFFER-', {
    id: 'tok1',
    peerId: '-MF0100-HOST12345678',
    roomCode: 'MALF-7K4Q',
    callsign: 'Host',
    sdp: snapSdp,
  });
  const decodedOffer = decodeManualToken(offerToken, 'MF-OFFER-');
  assert.equal(decodedOffer.sdp, snapSdp);
  assert.equal(hasSnapSdpAttribute(decodedOffer.sdp), true);

  const session = new NetSession();
  const baseStatus = session.getStatus();
  assert.equal(baseStatus.snapNegotiated, false);
  assert.equal(baseStatus.dataChannelOpenMs, null);
  assert.equal(typeof baseStatus.connectionPhase, 'string');

  // Verify NetSession.getStatus aggregates room peer SNAP telemetry
  session.room = {
    getStatus: () => ({
      role: 'host',
      roomCode: 'MALF-7K4Q',
      peerId: '-MF0100-HOST12345678',
      snapNegotiated: true,
      dataChannelOpenMs: 18,
      connectionPhase: 'connected',
    }),
    getPeers: () => [{ peerId: '-MF0100-PEER1', snapNegotiated: true, dataChannelOpenMs: 18 }],
  } as unknown as NetRoomLike;
  const liveStatus = session.getStatus();
  assert.equal(liveStatus.snapNegotiated, true);
  assert.equal(liveStatus.dataChannelOpenMs, 18);
  assert.equal(liveStatus.connectionPhase, 'connected');

  // Verify vercel.json 301 redirect from malfuture.cheney.dev -> https://malfuture.com/:path*
  const vercelCfg = readVercelConfig();
  const redirects = vercelCfg.redirects ?? [];
  const legacyRedirect = redirects.find(
    (r) =>
      r.destination === 'https://malfuture.com/:path*' &&
      r.statusCode === 301 &&
      Array.isArray(r.has) &&
      r.has.some((h) => h.type === 'host' && h.value === 'malfuture.cheney.dev')
  );
  assert.ok(
    legacyRedirect,
    'vercel.json must define statusCode: 301 redirect from malfuture.cheney.dev -> https://malfuture.com/:path*'
  );

  // Verify P2PRoom handshakeStartedAt timing & onReconnectFailed on transient guest drop
  const reconnectEvents: Array<{ roomCode?: string | null; reason: string }> = [];
  class MockBC implements BroadcastChannelLike {
    onmessage: ((ev: { data?: unknown }) => void) | null = null;
    postMessage() {}
    close() {}
  }
  const restoreBc = overrideGlobals({ BroadcastChannel: MockBC });
  try {
    const room = new P2PRoom({
      reconnectTimeoutMs: 50,
      enableTrackers: false,
      createBroadcastChannel: () => new MockBC(),
      onReconnectFailed: (info) => reconnectEvents.push(info),
    });
    room.role = 'guest';
    room.roomCode = 'MALF-9999';

    // 1. handshakeStartedAt measures actual handshake instead of stale idle offerCreatedAt
    const now = Date.now();
    const peer = room._registerPeer('-MF0100-HOST99999999', {
      pc: {
        localDescription: { sdp: snapSdp },
        remoteDescription: { sdp: snapSdp },
        close() {},
      } as unknown as PeerConnectionLike,
      dc: null,
      role: 'host',
      callsign: 'Host',
      transport: 'webrtc',
      offerCreatedAt: now - 30_000,
      handshakeStartedAt: now - 25,
    });
    const fakeDc: DataChannelLike = {
      readyState: 'open',
      send() {},
      close() {},
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
    };
    room._attachDataChannel(peer, fakeDc);
    fakeDc.onopen?.();
    assert.ok(
      typeof peer.dataChannelOpenMs === 'number' && peer.dataChannelOpenMs < 2000,
      `dataChannelOpenMs must track handshakeStartedAt (~25ms), got ${peer.dataChannelOpenMs}`
    );

    // 2. Transient in-lobby guest drop triggers reconnect attempt, then onReconnectFailed
    room.hostPeerId = peer.peerId;
    peer.joinedEmitted = true;
    room.setInMatch(false);
    room._removePeer(peer.peerId, 'dc_closed');
    assert.equal((room as unknown as { _reconnecting: boolean })._reconnecting, true);

    await new Promise((r) => setTimeout(r, 90));
    assert.equal(reconnectEvents.length, 1);
    assert.equal(reconnectEvents[0].roomCode, 'MALF-9999');
    assert.equal(reconnectEvents[0].reason, 'dc_closed');
    assert.equal(room.state, 'closed');
    room.close();
  } finally {
    restoreBc();
  }
});

// ============================================================================
// #8, #9, #15 Engine/Gfx (HtmlSignageAtlas, HDR/P3, ShaderRegistry + Async)
// ============================================================================
test('HtmlSignageAtlas falls back to Canvas2D, extracts disaster/prop-HP state; HDR/P3 & composite.frag; ShaderRegistry + compileProgramsAsync', async () => {
  // 1. HtmlSignageAtlas Canvas2D fallback + state extraction + prop HP glitch
  const uploadedTextures: unknown[][] = [];
  const mockCanvas2dCtx = createProxyCanvas2dCtx();
  class MockOffscreenCanvas {
    width: number;
    height: number;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return mockCanvas2dCtx;
    }
  }
  const restoreOffscreen = overrideGlobals({ OffscreenCanvas: MockOffscreenCanvas });

  let createdPrograms = 0;
  let deletedPrograms = 0;
  let linkReady = false;
  const mockGl = {
    TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    RGBA8: 0x8058,
    RGBA16F: 0x881a,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ACTIVE_UNIFORMS: 0x8b86,
    drawingBufferWidth: 1280,
    drawingBufferHeight: 720,
    drawingBufferColorSpace: 'srgb',
    _storageFmt: 0,
    _caps: { colorBufferFloat: true, parallelShaderCompile: true },
    _parallelShaderExt: { COMPLETION_STATUS_KHR: 0x91b1 },
    drawingBufferStorage(fmt: number) {
      this._storageFmt = fmt;
    },
    createTexture: () => ({ id: 'tex' }),
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    texSubImage2D(...args: unknown[]) {
      uploadedTextures.push(args);
    },
    createShader: (type: number) => ({ type }),
    shaderSource() {},
    compileShader() {},
    deleteShader() {},
    createProgram: () => ({ id: ++createdPrograms }),
    attachShader() {},
    linkProgram() {},
    deleteProgram() {
      deletedPrograms++;
    },
    getShaderParameter: () => true,
    getProgramParameter(_p: unknown, pname: number) {
      if (pname === 0x91b1) return linkReady;
      if (pname === 0x8b82) return true;
      if (pname === 0x8b86) return 0;
      return true;
    },
    getExtension(name: string) {
      return name === 'KHR_parallel_shader_compile' ? this._parallelShaderExt : null;
    },
  };
  const gl = mockGl as unknown as WebGL2RenderingContext;

  try {
    const atlas = new HtmlSignageAtlas(gl, null);
    assert.equal(atlas.useHtmlInCanvas, false);
    assert.equal(atlas.width, SIGNAGE_ATLAS_WIDTH);
    assert.equal(atlas.height, SIGNAGE_ATLAS_HEIGHT);

    const uv = getAtlasSlotUv(0);
    assert.equal(uv.length, 4);
    assert.ok(uv[0] >= 0 && uv[2] <= 1 && uv[0] < uv[2]);

    const simState = extractSignageStateFromSim(
      {
        disasters: { reentryActive: true, reentryIntensity: 1.1 },
        tradeMarket: { vitrixToAlloyRate: 1.35, trend: 0.4 },
        bounties: [{ targetFaction: 'chitin', reward: 450, active: true }],
        teams: [{ faction: 'aurelia' }],
        localTeam: 0,
      },
      { ionStorm: 0.7 },
      10
    );
    assert.equal(simState.disasterReentry, 1.1);
    assert.equal(simState.ionStorm, 0.7);
    assert.equal(simState.marketRate, 1.35);
    assert.equal(simState.bounty?.reward, 450);
    assert.equal(simState.dominantFaction, 'aurelia');

    // Real simulation shapes: sim.tradeMarket as a method, sim.strategy.marketPrice / bounties Record, and maglev.train
    const realShapeState = extractSignageStateFromSim(
      {
        tradeMarket() {
          throw new Error('Method must not be read as market object');
        },
        strategy: {
          marketPrice: 142,
          marketDemand: 0.65,
          bounties: {
            1: { total: 650, contributors: [0] },
          },
        },
        worldMechanics: {
          maglev: {
            train: { state: 'boarding', waitTimer: 3 },
          },
        },
        teams: [{ faction: 'ironbloom' }, { faction: 'rustborn' }],
        localTeam: 0,
      },
      null,
      12
    );
    assert.equal(realShapeState.marketRate, 1.42);
    assert.equal(realShapeState.marketTrend, 0.65);
    assert.equal(realShapeState.bounty?.reward, 650);
    assert.equal(realShapeState.bounty?.targetFaction, 'rustborn');
    assert.equal(realShapeState.trainStatus, 'BOARDING');
    assert.equal(realShapeState.trainEtaSec, 3);

    atlas.update(
      {
        disasters: { reentryActive: true, reentryIntensity: 1.0 },
        teams: [{ faction: 'ironbloom' }],
      },
      null,
      2,
      100
    );
    assert.equal(uploadedTextures.length, 1, 'Canvas2D fallback must upload atlas via gl.texSubImage2D');
    // Throttled within 80ms interval
    atlas.update(null, null, 2.02, 120);
    assert.equal(uploadedTextures.length, 1);

    const quads = collectVisibleSignageQuads({
      staticProps: [
        { type: 'holoBillboard', x: 10, z: 10, hp: 20, maxHp: 100 },
        { type: 'holoBillboard', x: 12, z: 10, hp: 90, maxHp: 100 },
      ],
      waystations: [{ type: 'waystation', x: 14, z: 10, yaw: 0 }],
      camTargetX: 10,
      camTargetZ: 10,
      ignoreFog: true,
      sampleTerrainHeight: () => 3.5,
    });
    assert.equal(quads.length, 5);
    assert.ok(quads[0].glitchAmt > 0.5, 'Damaged prop (<60% HP) must set glitchAmt > 0');
    assert.ok(quads[1].glitchAmt > 0.5, 'Damaged double-sided prop back face must set glitchAmt > 0');
    assert.equal(quads[2].glitchAmt, 0, 'Healthy prop (>=60% HP) must have glitchAmt === 0');
    assert.equal(quads[3].glitchAmt, 0, 'Healthy double-sided prop back face must have glitchAmt === 0');
    assert.ok(quads[4].cy > 3.5, 'Waystation signage quad must elevate by sampleTerrainHeight fallback');

    // 2. HDR + Display-P3 caps & composite.frag uniforms
    const capsHeadless = detectDisplayColorCaps();
    assert.deepEqual(capsHeadless, { hdrDisplay: false, p3Gamut: false });

    const hdrRes = configureHdrDrawingBuffer(gl, 1280, 720, {
      hdrEnabled: true,
      caps: { hdrDisplay: true, p3Gamut: true },
    });
    assert.deepEqual(hdrRes, {
      hdrActive: true,
      colorSpace: 'display-p3-linear',
      storageFormat: 'RGBA16F',
    });

    const sdrRes = configureHdrDrawingBuffer(gl, 1280, 720, {
      hdrEnabled: false,
      caps: { hdrDisplay: true, p3Gamut: true },
    });
    assert.deepEqual(sdrRes, { hdrActive: false, colorSpace: 'srgb', storageFormat: 'RGBA8' });

    assert.match(COMPOSITE_FS, /layout\s*\(\s*std140\s*\)\s*uniform\s+CommonLighting/);
    assert.match(COMPOSITE_FS, /#define\s+uHdrEnabled\b/);
    assert.match(COMPOSITE_FS, /uniform\s+vec2\s+uFilmStock/);
    assert.match(COMPOSITE_FS, /#define\s+uHdrP3\b/);

    // 3. ShaderRegistry deduplication + compileProgramsAsync (KHR_parallel_shader_compile + fallback)
    const reg = new ShaderRegistry(gl);
    const pA = reg.acquire('vs1', 'fs1');
    const pB = reg.acquire('vs1', 'fs1');
    assert.equal(pA, pB);
    assert.equal(reg.size, 1);
    assert.equal(reg.release(pA), false, 'First release decrements refCount without deleting');
    assert.equal(reg.release(pB), true, 'Final release deletes program');
    assert.equal(deletedPrograms, 1);

    // Parallel shader compile path
    linkReady = false;
    setTimeout(() => {
      linkReady = true;
    }, 5);
    const progressKhr: Array<{ completed: number; total: number; ratio: number }> = [];
    const compiledKhr = await compileProgramsAsync(
      gl,
      {
        a: { vs: 'vsA', fs: 'fsA' },
        b: { vs: 'vsA', fs: 'fsA' }, // duplicate pair -> deduplicated
        c: { vs: 'vsC', fs: 'fsC' },
      },
      { registry: reg, onProgress: (info) => progressKhr.push(info) }
    );
    assert.equal(compiledKhr.a, compiledKhr.b);
    assert.notEqual(compiledKhr.a, compiledKhr.c);
    assert.equal(progressKhr[progressKhr.length - 1].ratio, 1);

    // Frame-yield fallback path (no KHR_parallel_shader_compile)
    const mockGlNoExt = {
      ...mockGl,
      _caps: { colorBufferFloat: false, parallelShaderCompile: false },
      _parallelShaderExt: null,
      getExtension: () => null,
    } as unknown as WebGL2RenderingContext;
    const progressFallback: Array<{ completed: number; total: number; ratio: number }> = [];
    const compiledFallback = await compileProgramsAsync(
      mockGlNoExt,
      {
        x: { vs: 'vsX', fs: 'fsX' },
        y: { vs: 'vsY', fs: 'fsY' },
        z: { vs: 'vsZ', fs: 'fsZ' },
      },
      { fallbackBatchSize: 2, onProgress: (info) => progressFallback.push(info) }
    );
    assert.equal(Object.keys(compiledFallback).length, 3);
    assert.equal(progressFallback[progressFallback.length - 1].completed, 3);
    assert.equal(progressFallback[progressFallback.length - 1].ratio, 1);
  } finally {
    restoreOffscreen();
  }
});

// ============================================================================
// #10 Native RTS Controls
// ============================================================================
test('InputController supports 1..9 control groups, F1..F4 bookmarks, ./, idle cycling, Shift-queued orders, and fullscreen/pointer lock guards', async () => {
  const env = installFullscreenRtsEnv({ initialFullscreen: null });
  const { mockWindow, canvas, kbLockCalls, pointerLockOptions } = env;

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 505 });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const harv = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
  assert.ok(yard && harv);
  const tank1 = sim.spawnUnit(0, 'tank', yard.x + 6, yard.z);
  const tank2 = sim.spawnUnit(0, 'tank', yard.x + 8, yard.z);
  assert.ok(tank1 && tank2);

  const camera = createMockRtsCamera();
  const uiState = createMockUiState();
  let modalOpen = false;
  let helpOpened = 0;
  let selectAllCalled = 0;
  const dispatched: Array<{ cmd: string; payload: Record<string, unknown> }> = [];

  const controller = new InputController(canvas as unknown as HTMLCanvasElement, {
    camera: camera as never,
    getSim: () => sim as never,
    uiState: uiState as never,
    isModalOpen: () => modalOpen,
    onOpenHelp: () => helpOpened++,
    onSelectAllArmy: () => selectAllCalled++,
    dispatchCommand: (cmd, payload) => {
      dispatched.push({ cmd, payload: (payload ?? {}) as Record<string, unknown> });
      return true;
    },
    nativeRtsControls: true,
  });

  try {
    // 1..9 Control Groups: Ctrl assign, Shift add, Alt steal, bare recall + double-tap center
    uiState.selectedIds = [tank1.id];
    mockWindow.dispatchEvent({
      type: 'keydown',
      code: 'Digit1',
      ctrlKey: true,
      preventDefault() {},
    });
    assert.deepEqual([...(controller.groups.get(1) ?? [])], [tank1.id]);

    uiState.selectedIds = [tank2.id];
    mockWindow.dispatchEvent({
      type: 'keydown',
      code: 'Digit1',
      shiftKey: true,
      preventDefault() {},
    });
    assert.deepEqual([...(controller.groups.get(1) ?? [])].sort(), [tank1.id, tank2.id].sort());

    uiState.selectedIds = [tank2.id];
    mockWindow.dispatchEvent({
      type: 'keydown',
      code: 'Digit2',
      altKey: true,
      preventDefault() {},
    });
    assert.deepEqual([...(controller.groups.get(1) ?? [])], [tank1.id]);
    assert.deepEqual([...(controller.groups.get(2) ?? [])], [tank2.id]);

    uiState.selectedIds = [];
    const jumpCountBefore = camera.jumps.length;
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Digit2', preventDefault() {} });
    assert.deepEqual(uiState.selectedIds, [tank2.id]);
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Digit2', preventDefault() {} });
    assert.equal(camera.jumps.length, jumpCountBefore + 1, 'Double-tap Digit2 must center camera');

    // F1..F4 bookmarks & unset F1/F2 fallbacks
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F1', preventDefault() {} });
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F2', preventDefault() {} });
    assert.equal(helpOpened, 1);
    assert.equal(selectAllCalled, 1);

    camera.jumpTo(120, 140);
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F3', ctrlKey: true, preventDefault() {} });
    const bookmarks = (
      controller as unknown as { getCameraBookmarks(): Record<number, { x: number; z: number }> }
    ).getCameraBookmarks();
    assert.equal(bookmarks[3].x, 120);
    camera.jumpTo(10, 10);
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F3', preventDefault() {} });
    assert.equal(camera.targetX, 120);
    assert.equal(camera.targetZ, 140);

    // ./, idle worker & combat cycling
    harv.state = 'IDLE';
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Period', preventDefault() {} });
    assert.deepEqual(uiState.selectedIds, [harv.id]);

    tank1.state = 'IDLE';
    tank2.state = 'IDLE';
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Comma', preventDefault() {} });
    const firstIdle = uiState.selectedIds[0];
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Comma', preventDefault() {} });
    const secondIdle = uiState.selectedIds[0];
    assert.notEqual(firstIdle, secondIdle, 'Repeated Comma must cycle across idle combat units');

    // Shift-queued orders: Simulation waypoint/patrol queueing & InputController Shift+orders
    assert.ok(NATIVE_RTS_LOCK_KEYS.includes('KeyT'), 'NATIVE_RTS_LOCK_KEYS must include KeyT');
    assert.ok(NATIVE_RTS_LOCK_KEYS.includes('KeyN'), 'NATIVE_RTS_LOCK_KEYS must include KeyN');

    uiState.selectedIds = [tank1.id];
    sim.issueMove([tank1.id], tank1.x + 4, tank1.z);
    sim.issueMove([tank1.id], tank1.x + 8, tank1.z, { queue: true });
    assert.equal(tank1.waypoints.length, 1, 'Shift/queued move must append waypoint');

    // issueAttack({ queue: true }) queues attack waypoint when unit is busy
    const enemyTarget = sim.spawnUnit(1, 'scout', tank1.x + 14, tank1.z);
    assert.ok(enemyTarget);
    sim.issueAttack([tank1.id], enemyTarget.id, { queue: true });
    assert.equal(tank1.waypoints.length, 2, 'Queued attack must append attack waypoint');
    const queuedWp = tank1.waypoints[1] as unknown as { kind?: string; targetId?: number };
    assert.equal(queuedWp.kind, 'attack');
    assert.equal(queuedWp.targetId, enemyTarget.id);

    // serializeState / restoreState and packNetSnapshot / applyNetSnapshot round-trip waypoints
    const savedState = sim.serializeState();
    const simRestored = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 505 });
    simRestored.restoreState(savedState);
    const restoredTank1 = simRestored.units.find((u) => u.id === tank1.id);
    assert.ok(restoredTank1);
    assert.equal(restoredTank1.waypoints.length, 2, 'serializeState/restoreState must round-trip unit waypoints');
    assert.equal((restoredTank1.waypoints[1] as unknown as { kind?: string }).kind, 'attack');

    const netSnap = sim.packNetSnapshot(0);
    const simSnapTarget = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 505 });
    simSnapTarget.applyNetSnapshot(netSnap);
    const snappedTank1 = simSnapTarget.units.find((u) => u.id === tank1.id);
    assert.ok(snappedTank1);
    assert.equal(snappedTank1.waypoints.length, 2, 'packNetSnapshot/applyNetSnapshot must round-trip unit waypoints');
    assert.equal((snappedTank1.waypoints[1] as unknown as { targetId?: number }).targetId, enemyTarget.id);

    // combat.ts drains queued waypoints after killing an immediate attack target
    const weakEnemy = sim.spawnUnit(1, 'droid', tank2.x + 3, tank2.z);
    assert.ok(weakEnemy);
    weakEnemy.hp = 1;
    sim.issueAttack([tank2.id], weakEnemy.id);
    sim.issueMove([tank2.id], tank2.x + 12, tank2.z + 4, { queue: true });
    assert.equal(tank2.waypoints.length, 1);
    for (let s = 0; s < 40 && weakEnemy.hp > 0; s++) sim.step(0.05);
    assert.ok(weakEnemy.hp <= 0, 'Weak enemy must be killed');
    for (let s = 0; s < 10 && tank2.waypoints.length > 0; s++) sim.step(0.05);
    assert.equal(tank2.waypoints.length, 0, 'combat.ts must drain queued waypoint after kill');
    assert.equal(tank2.state, 'MOVING', 'Tank must transition to queued move waypoint after kill');

    sim.issuePatrol([tank1.id], tank1.x + 8, tank1.z + 4, undefined, undefined, { queue: true });
    assert.ok(
      Array.isArray(tank1.patrolPoints) && tank1.patrolPoints.length >= 2,
      'Queued patrol must set patrolPoints'
    );

    // 'harvest' cursor mode when hovering scrap field or crystal with worker selected
    sim.scrapFields = [
      { id: 901, x: harv.x + 6, z: harv.z + 6, amount: 500, radius: 3 } as unknown as (typeof sim.scrapFields)[number],
    ];
    const salvager = sim.spawnUnit(0, 'salvager', harv.x + 2, harv.z);
    assert.ok(salvager);
    uiState.selectedIds = [salvager.id];
    uiState.mode = 'normal';
    controller.screenToWorld = () => ({ wx: harv.x + 6, wy: 0, wz: harv.z + 6 });
    assert.equal(
      controller._getCursorMode(),
      'harvest',
      'Hovering scrap field with salvager must yield harvest cursor'
    );

    uiState.selectedIds = [tank1.id];
    controller.screenToWorld = () => ({ wx: tank1.x + 12, wy: 0, wz: tank1.z + 6 });
    dispatched.length = 0;
    controller._issueAttackMoveAtPointer({ shiftKey: true } as KeyboardEvent);
    assert.equal(dispatched[0].cmd, 'move');
    assert.equal(dispatched[0].payload.attackMove, true);
    assert.equal(dispatched[0].payload.queue, true);
    controller._issuePatrolAtPointer({ shiftKey: true } as KeyboardEvent);
    assert.equal(dispatched[1].cmd, 'move');
    assert.equal(dispatched[1].payload.patrol, true);
    assert.equal(dispatched[1].payload.queue, true);

    // Default edgeScrollEnabled must be true so RTS edge panning works out-of-the-box
    assert.equal(controller.edgeScrollEnabled, true);
    mockWindow.dispatchEvent({ type: 'pointermove', clientX: 2, clientY: 360 });
    assert.equal(controller.pointerInside, true, 'window pointermove over HUD must keep pointerInside active');

    // Fullscreen Keyboard Lock & Confined Pointer Lock + release on blur/modal
    env.setFullscreenEl(canvas);
    controller.edgeScrollEnabled = true;
    const kbOk = await controller.acquireKeyboardLock();
    assert.equal(kbOk, true);
    assert.deepEqual(kbLockCalls[0], [...NATIVE_RTS_LOCK_KEYS]);
    assert.equal(controller.isKeyboardLocked(), true);

    const ptrOk = await controller.requestConfinedPointer();
    assert.equal(ptrOk, true);
    assert.notEqual(
      pointerLockOptions[0]?.unadjustedMovement,
      true,
      'Fullscreen RTS pointer lock should keep OS-adjusted tracking speed'
    );
    assert.equal(controller.isPointerLocked(), true);
    assert.equal(controller.getVirtualCursor().active, true);

    // Pointer-locked pointermove updates virtual cursor coordinates immediately & tracks HUD check cleanly
    const prevVcX = controller.pointerClientX;
    canvas.dispatchEvent({
      type: 'pointermove',
      clientX: 0,
      clientY: 0,
      movementX: 18,
      movementY: -12,
    });
    assert.equal(controller.pointerClientX, prevVcX + 18);
    assert.equal(controller.isPointerOverHud(), false);

    // Blur releases all locks immediately
    mockWindow.dispatchEvent({ type: 'blur' });
    assert.equal(controller.isKeyboardLocked(), false);
    assert.equal(controller.isPointerLocked(), false);
    assert.ok(env.getKbUnlockCalls() >= 1);

    // Modal open also releases locks in update()
    await controller.acquireKeyboardLock();
    assert.equal(controller.isKeyboardLocked(), true);
    modalOpen = true;
    (controller as InputControllerInternal).update(0.016);
    assert.equal(controller.isKeyboardLocked(), false);

    controller.destroy();
  } finally {
    env.restore();
  }
});

// ============================================================================
// #11 PerfGovernor & #18 WakeLockManager
// ============================================================================
test('PerfGovernor escalates/steps down with hysteresis across PressureObserver and frame-time fallback without mutating settings', () => {
  let nowMs = 0;
  let observerCallback: ((records: Array<{ state: string }>) => void) | null = null;
  let disconnected = false;
  class MockPressureObserver {
    constructor(cb: (records: Array<{ state: string }>) => void) {
      observerCallback = cb;
    }
    observe() {
      return Promise.resolve();
    }
    disconnect() {
      disconnected = true;
    }
  }

  const userSettings = { dprCap: 2.0, rtGi: true };
  const transitions: number[] = [];
  const gov = new PerfGovernor({
    now: () => nowMs,
    PressureObserverCtor: MockPressureObserver as unknown as PressureObserverConstructorLike,
    PerformanceObserverCtor: null,
    seriousEscalateMs: 4000,
    criticalEscalateMs: 3000,
    cooldownMs: 9000,
  });
  gov.onChange((st) => transitions.push(st.level));

  // Verify dprCap & maxParticles across L0, L1, L2
  assert.equal(PERF_RELIEF_LEVELS[0].dprCap, null);
  assert.equal(PERF_RELIEF_LEVELS[0].maxParticles, 900);
  assert.equal(PERF_RELIEF_LEVELS[1].dprCap, 1.25);
  assert.equal(PERF_RELIEF_LEVELS[1].maxParticles, 500);
  assert.equal(PERF_RELIEF_LEVELS[2].dprCap, 1.0);
  assert.equal(PERF_RELIEF_LEVELS[2].maxParticles, 250);

  const firePressure = (state: string) => {
    assert.ok(observerCallback);
    observerCallback([{ state }]);
  };

  const play = (ms: number, seconds: number) => {
    for (const end = nowMs + seconds * 1000; nowMs < end;) {
      nowMs += ms;
      gov.recordFrameMs(ms, nowMs);
    }
  };

  // Pressure alone changes nothing while frames are on time
  firePressure('critical');
  play(16, 20);
  assert.equal(gov.getReliefState().level, 0);
  assert.equal(gov.getReliefState().pressureState, 'critical');

  // Sustained serious pressure with slow frames -> L1 after 4s
  firePressure('serious');
  play(26, 3.5);
  assert.equal(gov.getReliefState().level, 0);
  play(26, 1);
  assert.equal(gov.getReliefState().level, 1);
  assert.equal(gov.getReliefState().dprCap, 1.25);
  assert.equal(gov.getReliefState().maxParticles, 500);

  // Still slow under sustained critical pressure -> L2 after 3s
  firePressure('critical');
  play(26, 5);
  assert.equal(gov.getReliefState().level, 2);
  assert.equal(gov.getReliefState().source, 'frame-time');
  assert.equal(gov.getReliefState().maxPointLights, 12);
  assert.equal(gov.getReliefState().dprCap, 1.0);
  assert.equal(gov.getReliefState().maxParticles, 250);
  assert.equal(gov.getReliefState().allowRtGi, false);

  // User settings remain untouched
  assert.deepEqual(userSettings, { dprCap: 2.0, rtGi: true });

  // Step-down one level at a time after 9s calm
  firePressure('nominal');
  play(16, 11);
  assert.equal(gov.getReliefState().level, 1);
  play(16, 11);
  assert.equal(gov.getReliefState().level, 0);

  // L2 -> L1 step-down when frame pacing recovers into L1 band (25ms) without hitting calmFrameMs (20ms)
  const govBand = new PerfGovernor({
    now: () => nowMs,
    PressureObserverCtor: null,
    PerformanceObserverCtor: null,
    criticalEscalateMs: 1000,
    cooldownMs: 2000,
    emaAlpha: 1.0,
  });
  for (let i = 0; i < 28; i++) {
    nowMs += 40;
    govBand.recordFrameMs(40, nowMs);
  }
  assert.equal(govBand.getReliefState().level, 2);
  // Drop into L1 band (between l1FrameMs 23.8 and l2FrameMs 35.7)
  for (let i = 0; i < 140; i++) {
    nowMs += 25;
    govBand.recordFrameMs(25, nowMs);
  }
  assert.equal(govBand.getReliefState().level, 1, 'L2 must step down to L1 when frame pacing enters L1 band');
  govBand.destroy();

  // Frame-time EMA fallback when PressureObserver is unavailable
  const govFallback = new PerfGovernor({
    now: () => nowMs,
    PressureObserverCtor: null,
    PerformanceObserverCtor: null,
    seriousEscalateMs: 1000,
    cooldownMs: 2000,
  });
  for (let i = 0; i < 40; i++) {
    nowMs += 30;
    govFallback.recordFrameMs(30, nowMs);
  }
  assert.equal(govFallback.getReliefState().level, 1);
  govFallback.setEnabled(false);
  assert.equal(govFallback.getReliefState().level, 0);

  // ComicRenderer.setCursorLightEnabled() / getEffectiveDprCap() & rtGi.frag cursor occlusion uniforms
  const fakeRenderer = Object.create(ComicRenderer.prototype) as ComicRenderer & {
    graphics: { cursorLight: boolean };
    cursorLightEnabled: boolean;
    _cursorLight: {
      active: boolean;
      intensity: number;
      worldX: number;
      worldY: number;
      worldZ: number;
      targetX: number;
      targetY: number;
      targetZ: number;
    };
    sampleTerrainHeight: () => number;
    perfRelief: { dprCap: number };
    _updateCursorLight(
      state: { hoverWorld: { wx: number; wz: number; active: boolean }; modalOpen: boolean },
      dt: number
    ): void;
  };
  fakeRenderer.graphics = { cursorLight: true } as typeof fakeRenderer.graphics;
  fakeRenderer.cursorLightEnabled = true;
  fakeRenderer._cursorLight = {
    active: false,
    intensity: 0,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
  };
  fakeRenderer.sampleTerrainHeight = () => 2.5;
  fakeRenderer.perfRelief = { dprCap: 1.25 };
  assert.equal(fakeRenderer.getEffectiveDprCap(2.0), 1.25);
  fakeRenderer._updateCursorLight({ hoverWorld: { wx: 20, wz: 30, active: true }, modalOpen: false }, 0.016);
  assert.equal(fakeRenderer._cursorLight.active, true);
  assert.ok(fakeRenderer._cursorLight.intensity > 0);
  assert.equal(fakeRenderer._cursorLight.worldX, 20);
  assert.equal(fakeRenderer._cursorLight.worldZ, 30);
  // Moving active cursor must snap world position immediately (zero exponential lag)
  fakeRenderer._updateCursorLight({ hoverWorld: { wx: 44, wz: 62, active: true }, modalOpen: false }, 0.016);
  assert.equal(fakeRenderer._cursorLight.worldX, 44, 'Flashlight worldX must snap with zero smoothing lag');
  assert.equal(fakeRenderer._cursorLight.worldZ, 62, 'Flashlight worldZ must snap with zero smoothing lag');
  fakeRenderer._updateCursorLight({ hoverWorld: { wx: 20, wz: 30, active: true }, modalOpen: true }, 0.016);
  assert.equal(fakeRenderer._cursorLight.active, false, 'modalOpen must suppress cursor flashlight');
  fakeRenderer.setCursorLightEnabled(false);
  assert.equal(fakeRenderer.getCursorLightEnabled(), false);
  assert.equal(fakeRenderer.graphics.cursorLight, false);

  assert.match(RT_GI_FS, /uniform\s+vec4\s+uCursorLightScreen/);
  assert.match(RT_GI_FS, /uniform\s+vec3\s+uCursorLightColor/);
  assert.match(RT_GI_FS, /#define\s+uHdrEnabled\b/);
  assert.match(RT_GI_FS, /uNormalDepthIdTex/);

  gov.destroy();
  govFallback.destroy();
  assert.equal(disconnected, true);
  assert.ok(transitions.includes(1) && transitions.includes(2));
});

test('WakeLockManager handles acquire, sentinel release, visibilitychange re-acquire, and NotAllowedError silently', async () => {
  const doc = createEventTargetMock({ visibilityState: 'visible' });
  let releaseCalls = 0;
  let shouldReject = false;
  const sentinels: unknown[] = [];

  const mockNav = {
    wakeLock: {
      async request(type: string) {
        assert.equal(type, 'screen');
        if (shouldReject) {
          const err = new Error('Battery saver active');
          err.name = 'NotAllowedError';
          throw err;
        }
        const sentinel = createEventTargetMock({
          released: false,
          release: async () => {},
        });
        sentinel.release = async () => {
          sentinel.released = true;
          releaseCalls++;
          sentinel.dispatchEvent({ type: 'release' });
        };
        sentinels.push(sentinel);
        return sentinel;
      },
    },
  };

  const wlm = new WakeLockManager({
    navigator: mockNav as unknown as Navigator,
    document: doc as unknown as Document,
    enabled: true,
  });
  assert.equal(wlm.isSupported(), true);

  assert.equal(await wlm.setWanted(true, 'match'), true);
  assert.equal(wlm.getState().active, true);
  assert.equal(sentinels.length, 1);

  // Document hidden -> releases; visible -> re-acquires automatically
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await Promise.resolve();
  assert.equal(wlm.getState().active, false);
  assert.equal(releaseCalls, 1);

  doc.visibilityState = 'visible';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(wlm.getState().active, true);
  assert.equal(sentinels.length, 2);

  // NotAllowedError swallowed silently without throwing
  await wlm.setWanted(false);
  shouldReject = true;
  assert.equal(await wlm.setWanted(true, 'retry'), false);
  assert.equal(wlm.getState().active, false);

  await wlm.destroy();
});

// ============================================================================
// #17 Popover Helpers & Safari Hint Guard
// ============================================================================
class MockInterestButtonElement {
  get interestForElement(): unknown {
    return null;
  }
}

test('popoverHelpers wires WCAG ARIA, clamps fallback placement, and performs instant hover sweep', () => {
  // wirePopoverAria for tooltip & dialog kinds
  const triggerBtn = createDomElementMock('button');
  const tooltipPop = createDomElementMock('div', { id: 'hud-tip' });
  const unbindTip = wirePopoverAria(triggerBtn as unknown as HTMLElement, tooltipPop as unknown as HTMLElement, {
    kind: 'tooltip',
  });
  assert.equal(tooltipPop.getAttribute('role'), 'tooltip');
  assert.equal(triggerBtn.getAttribute('aria-describedby'), 'hud-tip');
  assert.equal(tooltipPop.getAttribute('aria-hidden'), 'true');
  tooltipPop.dispatchEvent({ type: 'toggle', newState: 'open' });
  assert.equal(tooltipPop.getAttribute('aria-hidden'), 'false');
  unbindTip();

  const dlgBtn = createDomElementMock('button');
  const dlgPop = createDomElementMock('div', { id: 'vault-dlg' });
  const unbindDlg = wirePopoverAria(dlgBtn as unknown as HTMLElement, dlgPop as unknown as HTMLElement, {
    kind: 'dialog',
  });
  assert.equal(dlgPop.getAttribute('role'), 'dialog');
  assert.equal(dlgBtn.getAttribute('aria-controls'), 'vault-dlg');
  assert.equal(dlgBtn.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(dlgBtn.getAttribute('aria-expanded'), 'false');
  dlgPop.dispatchEvent({ type: 'toggle', newState: 'open' });
  assert.equal(dlgBtn.getAttribute('aria-expanded'), 'true');
  unbindDlg();

  // Viewport-clamped fallback positioning
  const edgeTrigger = createDomElementMock('button', {
    rect: { left: 10, top: 8, right: 90, bottom: 38, width: 80, height: 30 },
  });
  const sharedPop = createDomElementMock('div', {
    id: 'build-info-card',
    rect: { left: 0, top: 0, right: 260, bottom: 120, width: 260, height: 120 },
  });
  const pos = positionAnchoredFallback(edgeTrigger as unknown as HTMLElement, sharedPop as unknown as HTMLElement, {
    placement: 'left',
    gap: 8,
    margin: 12,
  });
  assert.ok(pos && pos.left >= 12 && pos.top >= 12, 'Fallback position must clamp inside viewport margin');
  assert.equal(sharedPop.dataset.fallbackPositioned, '1');

  // Instant hover sweep between sibling triggers sharing a popover
  const tA = createDomElementMock('button', {
    rect: { left: 200, top: 200, right: 260, bottom: 240, width: 60, height: 40 },
  });
  const tB = createDomElementMock('button', {
    rect: { left: 280, top: 200, right: 340, bottom: 240, width: 60, height: 40 },
  });
  const updated: string[] = [];
  const offA = attachFallbackTooltip(
    tA as unknown as HTMLElement,
    sharedPop as unknown as HTMLElement,
    (tr) => updated.push(tr === (tA as unknown as HTMLElement) ? 'A' : 'B'),
    {
      startDelayMs: 0,
      endDelayMs: 500,
      sweepWindowMs: 300,
    }
  );
  const offB = attachFallbackTooltip(
    tB as unknown as HTMLElement,
    sharedPop as unknown as HTMLElement,
    (tr) => updated.push(tr === (tA as unknown as HTMLElement) ? 'A' : 'B'),
    {
      startDelayMs: 180,
      endDelayMs: 500,
      sweepWindowMs: 300,
    }
  );

  tA.dispatchEvent({ type: 'pointerenter' });
  assert.equal(tA.classList.contains('interest-source'), true);
  assert.equal(sharedPop.classList.contains('is-open'), true);

  // Sweeping to tB while open must switch immediately (0ms) even though tB has startDelayMs: 180
  tA.dispatchEvent({ type: 'pointerleave' });
  tB.dispatchEvent({ type: 'pointerenter' });
  assert.equal(tA.classList.contains('interest-source'), false);
  assert.equal(tB.classList.contains('interest-source'), true);
  assert.deepEqual(updated, ['A', 'B']);

  offA();
  offB();

  // Compound corner fallbacks in ANCHORED_CONTAINER_CSS via installAnchoredContainerQueries
  const restoreCss = overrideGlobals({
    CSS: { supports: (prop: string, val?: string) => prop === 'container-type' && val === 'anchored' },
  });
  try {
    const headChildren: unknown[] = [];
    const anchorDoc = {
      head: { appendChild: (node: unknown) => headChildren.push(node) },
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
    };
    const styleEl = installAnchoredContainerQueries(anchorDoc as unknown as Document);
    assert.ok(styleEl, 'installAnchoredContainerQueries must inject style element');
    assert.ok(styleEl.textContent?.includes('@container anchored(fallback: flip-inline flip-block)'));
    assert.ok(styleEl.textContent?.includes('@container anchored(fallback: flip-block flip-inline)'));
  } finally {
    restoreCss();
  }

  // Native interestfor: 'interest' / 'loseinterest' toggle .interest-source without leaking on pointerenter,
  // while non-button triggers without 'interestForElement' still receive JS pointerenter fallback.
  const restoreBtn = overrideGlobals({ HTMLButtonElement: MockInterestButtonElement });
  try {
    const nativePop = createDomElementMock('div', { id: 'native-tip' });
    const nativeBtn = createDomElementMock('button');
    nativeBtn.interestForElement = nativePop; // 'interestForElement' in nativeBtn === true

    const nonBtnDiv = createDomElementMock('div'); // 'interestForElement' in nonBtnDiv === false

    const nativeUpdated: string[] = [];
    const offNativeBtn = attachFallbackTooltip(
      nativeBtn as unknown as HTMLElement,
      nativePop as unknown as HTMLElement,
      () => nativeUpdated.push('btn')
    );
    const offNonBtn = attachFallbackTooltip(
      nonBtnDiv as unknown as HTMLElement,
      nativePop as unknown as HTMLElement,
      () => nativeUpdated.push('div'),
      { startDelayMs: 0 }
    );

    // pointerenter on native button must NOT add .interest-source or trigger JS fallback
    nativeBtn.dispatchEvent({ type: 'pointerenter' });
    assert.equal(nativeBtn.classList.contains('interest-source'), false);
    assert.deepEqual(nativeUpdated, []);

    // Native interest / loseinterest on popover toggles .interest-source cleanly
    nativePop.dispatchEvent({ type: 'interest', source: nativeBtn });
    assert.equal(nativeBtn.classList.contains('interest-source'), true);
    assert.deepEqual(nativeUpdated, ['btn']);
    nativePop.dispatchEvent({ type: 'loseinterest' });
    assert.equal(nativeBtn.classList.contains('interest-source'), false);

    // Non-button element lacks interestForElement -> still gets JS pointerenter fallback
    nonBtnDiv.dispatchEvent({ type: 'pointerenter' });
    assert.equal(nonBtnDiv.classList.contains('interest-source'), true);
    assert.deepEqual(nativeUpdated, ['btn', 'div']);

    offNativeBtn();
    offNonBtn();
  } finally {
    restoreBtn();
  }
});

test('a press takes the tooltip away before it can close or cover the panel the press opens', async () => {
  const doc = createEventTargetMock();
  const restore = overrideGlobals({ document: doc as unknown as Document });
  const rect = { left: 200, top: 0, right: 260, bottom: 40, width: 60, height: 40 };
  const tip = createDomElementMock('div', { id: 'press-tip' });
  const opener = createDomElementMock('button', { rect });
  const card = createDomElementMock('button', { rect });
  opener.closest = (sel: string) => (sel.includes('[popovertarget]') ? (opener as unknown as FakeElement) : null);
  card.closest = () => null;
  const asEl = (el: unknown) => el as HTMLElement;
  const shown = () => tip.classList.contains('is-open');
  const due = () => new Promise((resolve) => setTimeout(resolve, 30));
  const offs = [opener, card].map((el) =>
    attachFallbackTooltip(asEl(el), asEl(tip), null, { startDelayMs: 10, sweepWindowMs: -1 })
  );
  try {
    // Safari has no hint popovers. The attribute stays, so the browser never treats the tooltip as a panel.
    assert.equal(tip.getAttribute('popover'), 'hint');

    opener.dispatchEvent({ type: 'pointerenter' });
    await due();
    assert.equal(shown(), true, 'a rest on the button shows the tooltip');
    doc.dispatchEvent({ type: 'pointerdown', target: opener });
    assert.equal(shown(), false, 'the press takes it away');

    opener.dispatchEvent({ type: 'pointerenter' });
    doc.dispatchEvent({ type: 'pointerdown', target: opener });
    await due();
    assert.equal(shown(), false, 'a press right after reaching the button stops the tooltip that was due');

    // The game's own cursor in fullscreen sends a click without a pointerdown.
    opener.dispatchEvent({ type: 'pointerenter' });
    doc.dispatchEvent({ type: 'click', target: opener });
    await due();
    assert.equal(shown(), false, 'so does its click on a button that opens a panel');
    card.dispatchEvent({ type: 'pointerenter' });
    await due();
    doc.dispatchEvent({ type: 'click', target: card });
    assert.equal(shown(), true, 'a build card keeps its costs in view while the player queues more');
    assert.equal(tip.getAttribute('popover'), 'hint');
  } finally {
    for (const off of offs) off();
    restore();
  }
});

// ============================================================================
// #19 Fullscreen RTS Persistent Pointer Lock over HUD & Cinematic Input Lock
// ============================================================================
test('Fullscreen RTS mode keeps pointer lock across HUD hover/clicks, routes Shift+Click & hover, and honors isInputLocked()', async () => {
  const env = installFullscreenRtsEnv({ initialFullscreen: 'docEl', includeEvents: true });
  const { mockWindow, canvas } = env;

  const hudBtn = createDomElementMock('button', { id: 'hud-test-build-btn' });
  hudBtn.parentElement = null;
  hudBtn.closest = (sel: string) =>
    sel.includes('button') || sel.includes('.build-card') ? (hudBtn as unknown as FakeElement) : null;
  const hudEvents: Array<{ type: string; shiftKey: boolean }> = [];
  for (const evt of ['pointerenter', 'pointerleave', 'click']) {
    hudBtn.addEventListener(evt, (ev) => hudEvents.push({ type: evt, shiftKey: Boolean(ev.shiftKey) }));
  }

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 818 });
  const camera = createMockRtsCamera();
  const uiState = createMockUiState();
  let inputLocked = false;

  const controller = new InputController(canvas as unknown as HTMLCanvasElement, {
    camera: camera as never,
    getSim: () => sim as never,
    uiState: uiState as never,
    nativeRtsControls: true,
    edgeScrollEnabled: true,
    isModalOpen: () => false,
    isInputLocked: () => inputLocked,
  });

  try {
    // Even in fullscreen before pointer lock engages, RTS virtual cursor remains active
    mockWindow.dispatchEvent({ type: 'pointermove', clientX: 600, clientY: 360 });
    assert.equal(
      controller.getVirtualCursor().active,
      true,
      'Fullscreen RTS must keep virtual cursor active even pre-lock'
    );

    await controller.acquireKeyboardLock();
    await controller.requestConfinedPointer();
    assert.equal(controller.isPointerLocked(), true);

    // Moving onto a HUD button must NOT drop pointer lock and must emit synthetic hover & Shift+Click
    env.setHoverTarget(hudBtn);
    canvas.dispatchEvent({
      type: 'pointermove',
      movementX: 40,
      movementY: 20,
      clientX: 0,
      clientY: 0,
    });
    assert.equal(controller.isPointerLocked(), true, 'Hovering HUD in fullscreen RTS must NEVER drop pointer lock');
    assert.equal(controller.isPointerOverHud(), true);
    assert.equal(hudBtn.classList.contains('rts-virtual-hover'), true);
    assert.ok(hudEvents.some((e) => e.type === 'pointerenter'));

    canvas.dispatchEvent({
      type: 'pointerdown',
      button: 0,
      shiftKey: true,
      clientX: 0,
      clientY: 0,
      preventDefault() {},
    });
    assert.equal(controller.isPointerLocked(), true, 'Clicking HUD in fullscreen RTS must keep pointer lock active');
    assert.ok(
      hudEvents.some((e) => e.type === 'click' && e.shiftKey === true),
      'Locked HUD click must preserve shiftKey'
    );

    // Moving back onto map clears HUD hover state without dropping lock
    env.setHoverTarget(canvas);
    canvas.dispatchEvent({
      type: 'pointermove',
      movementX: -40,
      movementY: -20,
      clientX: 0,
      clientY: 0,
    });
    assert.equal(controller.isPointerLocked(), true);
    assert.equal(controller.isPointerOverHud(), false);
    assert.equal(hudBtn.classList.contains('rts-virtual-hover'), false);
    assert.ok(hudEvents.some((e) => e.type === 'pointerleave'));

    // Cinematic lock via isInputLocked() releases locks cleanly in update()
    inputLocked = true;
    (controller as InputControllerInternal).update(0.016);
    assert.equal(controller.isKeyboardLocked(), false);
    assert.equal(controller.isPointerLocked(), false);

    controller.destroy();
  } finally {
    env.restore();
  }
});

test('Fullscreen RTS mode locks the pointer only after a pre-lock HUD click lands, and forwards locked slider clicks', async () => {
  const env = installFullscreenRtsEnv({ initialFullscreen: 'docEl', includeEvents: true });
  const { mockWindow, canvas } = env;

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 818 });
  const controller = new InputController(canvas as unknown as HTMLCanvasElement, {
    camera: createMockRtsCamera() as never,
    getSim: () => sim as never,
    uiState: createMockUiState() as never,
    nativeRtsControls: true,
    edgeScrollEnabled: true,
    isModalOpen: () => false,
    isInputLocked: () => false,
  });
  const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  try {
    mockWindow.dispatchEvent({ type: 'pointermove', clientX: 600, clientY: 360 });
    assert.equal(controller.isPointerLocked(), false);

    // A press on a HUD tab before the lock: locking at pointerdown would move the pointerup to the
    // canvas and the browser would drop the tab's click.
    const tab = createDomElementMock('button', { id: 'obs-tab' });
    mockWindow.dispatchEvent({ type: 'pointerdown', button: 0, target: tab });
    await nextTask();
    assert.equal(env.getLockRequests(), 0, 'no pointer lock while the HUD press is still down');
    mockWindow.dispatchEvent({ type: 'pointerdown', button: 0, target: tab });
    mockWindow.dispatchEvent({ type: 'pointerup', button: 0, target: tab });
    assert.equal(env.getLockRequests(), 0, 'the lock waits until the click has been dispatched');
    await nextTask();
    assert.equal(env.getLockRequests(), 1, 'the lock is requested once, after the click');
    assert.equal(controller.isPointerLocked(), true);

    // A press on the canvas itself still locks straight away.
    controller.releasePointerLock();
    mockWindow.dispatchEvent({ type: 'pointerdown', button: 0, target: canvas });
    await nextTask();
    assert.equal(env.getLockRequests(), 2);

    // Locked click on the replay range slider moves it to the virtual cursor and fires input/change.
    const slider = createDomElementMock('input', {
      id: 'obs-slider',
      rect: { left: 0, top: 600, right: 1280, bottom: 620, width: 1280, height: 20 },
    });
    slider.type = 'range';
    slider.min = '0';
    slider.max = '1000';
    slider.step = '';
    slider.value = '0';
    slider.closest = (sel: string) => (sel.includes('input') ? (slider as unknown as FakeElement) : null);
    const sliderEvents: string[] = [];
    for (const type of ['input', 'change', 'click']) slider.addEventListener(type, () => sliderEvents.push(type));
    env.setHoverTarget(slider);
    controller.pointerClientX = 960;
    controller.pointerClientY = 610;
    canvas.dispatchEvent({
      type: 'pointerdown',
      button: 0,
      clientX: 0,
      clientY: 0,
      preventDefault() {},
    });
    assert.equal(slider.value, '750');
    assert.deepEqual(sliderEvents, ['input', 'change']);
    assert.equal(controller.isPointerLocked(), true, 'scrubbing keeps the pointer lock');

    controller.destroy();
  } finally {
    env.restore();
  }
});

test('InputController normalizes HiDPI locked movementX/Y via self-calibration and clamps OS lock spikes', async () => {
  const env = installFullscreenRtsEnv({
    initialFullscreen: 'canvas',
    devicePixelRatio: 2,
    includeNavigator: false,
  });
  const { mockWindow, canvas } = env;

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 901 });
  const camera = createMockRtsCamera();

  const runCalibrationCase = async (sampleMoveX: number, sampleMoveY: number) => {
    const ctrl = new InputController(canvas as unknown as HTMLCanvasElement, {
      camera: camera as never,
      getSim: () => sim as never,
      uiState: createMockUiState() as never,
      nativeRtsControls: true,
      edgeScrollEnabled: true,
    });
    mockWindow.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 100,
      clientY: 100,
      movementX: 0,
      movementY: 0,
    });
    mockWindow.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 120,
      clientY: 110,
      movementX: sampleMoveX,
      movementY: sampleMoveY,
    });
    await ctrl.requestConfinedPointer();
    return ctrl;
  };

  try {
    // 1. Physical-pixel movementX (ratio ~ 2.0 on DPR=2) -> scale 0.5
    const ctrlPhys = await runCalibrationCase(40, 20);
    const x0 = ctrlPhys.pointerClientX;
    const y0 = ctrlPhys.pointerClientY;
    canvas.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 0,
      clientY: 0,
      movementX: 40,
      movementY: -20,
    });
    assert.equal(ctrlPhys.pointerClientX, x0 + 20, 'Physical-pixel movementX must scale by 1/DPR (0.5)');
    assert.equal(ctrlPhys.pointerClientY, y0 - 10, 'Physical-pixel movementY must scale by 1/DPR (0.5)');
    // Glitch spike > maxJump must be ignored cleanly
    canvas.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 0,
      clientY: 0,
      movementX: 5000,
      movementY: 0,
    });
    assert.equal(ctrlPhys.pointerClientX, x0 + 20, 'Extreme OS pointer-lock delta spikes must be ignored');
    ctrlPhys.destroy();

    // 2. CSS-pixel movementX (ratio ~ 1.0 on DPR=2) -> scale 1.0
    const ctrlCss = await runCalibrationCase(20, 10);
    const cx0 = ctrlCss.pointerClientX;
    canvas.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 0,
      clientY: 0,
      movementX: 40,
      movementY: 0,
    });
    assert.equal(ctrlCss.pointerClientX, cx0 + 40, 'CSS-pixel movementX must preserve 1.0x speed');
    ctrlCss.destroy();
  } finally {
    env.restore();
  }
});

test('attachFallbackTooltip handles synthetic virtual-cursor hovers even when native interestfor is present', async () => {
  const restoreBtn = overrideGlobals({ HTMLButtonElement: MockInterestButtonElement });

  const makeEl = (id: string) => {
    const el = createDomElementMock('button', {
      id,
      rect: { left: 900, top: 200, right: 980, bottom: 260, width: 80, height: 60 },
    });
    el.offsetWidth = 280;
    el.offsetHeight = 120;
    el.interestForElement = null;
    return el;
  };

  try {
    const trigger = makeEl('prod-droid-btn');
    const popover = makeEl('build-info-card');
    let updates = 0;
    const cleanup = attachFallbackTooltip(
      trigger as unknown as HTMLElement,
      popover as unknown as HTMLElement,
      () => {
        updates++;
      },
      { startDelayMs: 0, endDelayMs: 5 }
    );

    // Real trusted OS pointerenter is deferred to Chrome's native interestfor
    trigger.dispatchEvent({ type: 'pointerenter', isTrusted: true });
    assert.equal(updates, 0, 'Trusted pointerenter defers to native interestfor');
    assert.equal(popover.classList.contains('is-open'), false);

    // Synthetic Fullscreen RTS virtual-cursor pointerenter opens the info card
    trigger.dispatchEvent({ type: 'pointerenter', isTrusted: false });
    assert.equal(updates, 1, 'Synthetic virtual-cursor hover must render HUD info card');
    assert.equal(trigger.classList.contains('interest-source'), true);
    assert.equal(popover.classList.contains('is-open'), true);

    trigger.dispatchEvent({ type: 'pointerleave', isTrusted: false });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(popover.classList.contains('is-open'), false, 'Synthetic pointerleave closes HUD info card');
    cleanup();
  } finally {
    restoreBtn();
  }
});

// The jukebox button carries `anchor-name: --anchor-music-picker` and a ribbon tooltip. When the tooltip claimed the
// button it wrote an inline `anchor-name: --hud-active-anchor` over that name, so the open jukebox lost its anchor and
// fell to the top-left corner of the viewport.
test('ribbon tooltip keeps a trigger’s own anchor-name so its popover stays anchored', () => {
  const sheetAnchor = new Map<unknown, string>();
  // Interest invokers exist, but the mock triggers lack `interestForElement`, so pointer and focus fallbacks still run.
  const restore = overrideGlobals({
    HTMLButtonElement: MockInterestButtonElement,
    CSS: {
      supports: (prop: string) => prop === 'position-area' || prop === 'anchor-name',
    },
    // Inline style wins over the stylesheet, as in the browser cascade.
    getComputedStyle: (el: MockDomElement) => ({
      getPropertyValue: (prop: string) =>
        prop === 'anchor-name' ? el.style.getPropertyValue('anchor-name') || sheetAnchor.get(el) || 'none' : '',
    }),
  });
  try {
    const tooltip = createDomElementMock('div', { id: 'hud-tooltip-popover' });
    const musicBtn = createDomElementMock('button', { id: 'btn-music-picker' });
    const speedBtn = createDomElementMock('button', { id: 'btn-speed' });
    sheetAnchor.set(musicBtn, '--anchor-music-picker');
    const opts = { placement: 'bottom' as const, startDelayMs: 0, endDelayMs: 0, sweepWindowMs: 300 };
    const offMusic = attachFallbackTooltip(
      musicBtn as unknown as HTMLElement,
      tooltip as unknown as HTMLElement,
      null,
      opts
    );
    const offSpeed = attachFallbackTooltip(
      speedBtn as unknown as HTMLElement,
      tooltip as unknown as HTMLElement,
      null,
      opts
    );
    const anchorNames = (el: MockDomElement) =>
      getComputedStyle(el as unknown as Element)
        .getPropertyValue('anchor-name')
        .split(',')
        .map((n) => n.trim());

    musicBtn.dispatchEvent({ type: 'pointerenter' });
    assert.equal(tooltip.classList.contains('is-open'), true);
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker', '--hud-active-anchor']);

    // Showing the same trigger again does not repeat the shared name.
    musicBtn.dispatchEvent({ type: 'focusin' });
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker', '--hud-active-anchor']);

    // Sweeping to a trigger with no anchor of its own hands it the bare name and gives the jukebox button its own back.
    speedBtn.dispatchEvent({ type: 'pointerenter' });
    assert.deepEqual(anchorNames(speedBtn), ['--hud-active-anchor']);
    assert.equal(musicBtn.style.getPropertyValue('anchor-name'), '');
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker']);

    // The native `interest` path writes the same merged name.
    tooltip.dispatchEvent({ type: 'interest', source: musicBtn });
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker', '--hud-active-anchor']);
    tooltip.dispatchEvent({ type: 'toggle', newState: 'closed' });
    assert.equal(musicBtn.style.getPropertyValue('anchor-name'), '');
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker']);

    offMusic();
    offSpeed();
  } finally {
    restore();
  }
});

// ============================================================================
// #101 WebMCP WorldGraph routes, place descriptions, FoW-clean geography & dev-only audit_map
// ============================================================================
test('WebMcpBridge exposes FoW-clean worldGraph geography, find_route, describe_place, rule objectives, and dev-only audit_map (#101)', async () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 202 });
  const simAsMcp = sim as unknown as WebMcpSimLike;
  const { registered, mockModelContext, execTool } = createMockModelContext();
  const bridge = new WebMcpBridge({
    modelContext: mockModelContext,
    getSim: () => simAsMcp,
    getLocalTeam: () => 0,
  });
  assert.equal(bridge.syncMatchState({ inMatch: true, modalOpen: false }), true);

  // Prepare deterministic FoW state: keep only ownYard radius explored, fog everything else
  const fogSize = Number(sim.fog.size);
  sim.fog.grid.fill(FOG_UNEXPLORED);
  const ownYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(ownYard);
  const ownTx = Math.floor(ownYard.x / TILE_SIZE);
  const ownTz = Math.floor(ownYard.z / TILE_SIZE);
  const revealDisk = (cx: number, cz: number, r = 6) => {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (tx >= 0 && tz >= 0 && tx < fogSize && tz < fogSize) {
          sim.fog.grid[tz * fogSize + tx] = FOG_VISIBLE;
        }
      }
    }
  };
  revealDisk(ownTx, ownTz, 7);

  // Find a scene site & a hazard on the far side of the map and ensure they are fogged
  const farTx = fogSize - 12;
  const farTz = fogSize - 12;
  const mapShape = asTestMap(sim.map);
  mapShape.vignettes = mapShape.vignettes || [];
  mapShape.vignettes.push({
    id: 'secret_fog_vignette',
    name: 'Shadowed Vault Vignette',
    kind: 'ruin',
    tx: farTx,
    tz: farTz,
    x: (farTx + 0.5) * TILE_SIZE,
    z: (farTz + 0.5) * TILE_SIZE,
  });
  mapShape.sceneSites = mapShape.sceneSites || [];
  mapShape.sceneSites.push({
    id: 'secret_fog_site',
    kitId: 'cooling_tower_ruin',
    name: 'Hidden Reactor Ruin',
    zone: 'industrial_fringe',
    state: 'ruined',
    tier: 'major',
    blocking: 'offLane',
    access: 'none',
    tx: farTx,
    tz: farTz,
    x: (farTx + 0.5) * TILE_SIZE,
    z: (farTz + 0.5) * TILE_SIZE,
    yaw: 0,
    footprint: [4, 4],
    placeId: null,
    spurLinkId: null,
    utilityLinkIds: [],
    propIds: [],
  });
  const simHazards = sim.hazards as unknown as {
    cryoLeaks?: Array<{ id: string; tx: number; tz: number; x: number; z: number }>;
    stealthParks?: Array<{ id: string; tx: number; tz: number; x: number; z: number }>;
  };
  simHazards.cryoLeaks = [
    ...(simHazards.cryoLeaks || []),
    {
      id: 'fogged_cryo_hazard',
      tx: farTx,
      tz: farTz,
      x: (farTx + 0.5) * TILE_SIZE,
      z: (farTz + 0.5) * TILE_SIZE,
    },
  ];
  // Add an explored hazard near ownYard to verify explored hazards ARE present
  simHazards.stealthParks = [
    ...(simHazards.stealthParks || []),
    {
      id: 'explored_stealth_park',
      tx: ownTx + 2,
      tz: ownTz + 2,
      x: (ownTx + 2.5) * TILE_SIZE,
      z: (ownTz + 2.5) * TILE_SIZE,
    },
  ];

  // Unexplored scene place in worldGraph must also be omitted from geography & routing
  const worldGraph = mapShape.worldGraph;
  assert.ok(worldGraph);
  const hiddenScenePlaceId = worldGraph.places.length;
  worldGraph.places.push({
    id: hiddenScenePlaceId,
    kind: 'scene',
    tx: farTx,
    tz: farTz,
    name: 'Hidden Reactor Ruin',
  });

  // Rule site: hidden in fog -> omitted from get_map_objectives; revealed -> included
  mapShape.sceneSites.push({
    id: 'rule_fog_site',
    kitId: 'relay_mast',
    name: 'North Relay Mast',
    zone: 'energy_belt',
    state: 'intact',
    tier: 'major',
    blocking: 'offLane',
    access: 'none',
    tx: farTx - 2,
    tz: farTz - 2,
    x: (farTx - 1.5) * TILE_SIZE,
    z: (farTz - 1.5) * TILE_SIZE,
    yaw: 0,
    footprint: [3, 3],
    placeId: null,
    spurLinkId: null,
    utilityLinkIds: [],
    propIds: [],
    rule: { host: 'relay' },
  });

  const geoFogged = (await execTool('get_sector_geography')) as {
    ok: boolean;
    vignettes: Array<{ id: string }>;
    sceneSites: Array<{ id: string }>;
    places: Array<{ name: string; tx: number; tz: number }>;
    links: Array<{ fromName: string; toName: string }>;
    crossings: Array<{ tx: number; tz: number }>;
    hazards: { cryoLeaks: Array<{ id: string }>; stealthParks: Array<{ id: string }> };
  };
  assert.equal(geoFogged.ok, true);
  assert.equal(
    geoFogged.vignettes.some((v) => v.id === 'secret_fog_vignette'),
    false,
    'Unexplored vignettes must be omitted completely'
  );
  assert.equal(
    geoFogged.sceneSites.some((s) => s.id === 'secret_fog_site'),
    false,
    'Unexplored sceneSites must be omitted completely'
  );
  assert.equal(
    geoFogged.places.some((p) => p.name === 'Hidden Reactor Ruin'),
    false,
    'Unexplored scene places must be omitted from worldGraph places'
  );
  assert.equal(
    geoFogged.hazards.cryoLeaks.some((h) => h.id === 'fogged_cryo_hazard'),
    false,
    'Unexplored hazards must be omitted completely'
  );
  assert.equal(
    geoFogged.hazards.stealthParks.some((h) => h.id === 'explored_stealth_park'),
    true,
    'Explored hazards must appear'
  );
  // Only explored places are listed, so every listed place, link end and crossing is on explored ground.
  const exploredAt = (tx: number, tz: number) =>
    sim.fog.grid[Math.floor(tz) * fogSize + Math.floor(tx)] !== FOG_UNEXPLORED;
  assert.ok(geoFogged.places.every((p) => exploredAt(p.tx, p.tz)));
  const listedNames = new Set(geoFogged.places.map((p) => p.name));
  assert.ok(geoFogged.links.every((l) => listedNames.has(l.fromName) && listedNames.has(l.toName)));
  assert.ok(geoFogged.crossings.every((c) => exploredAt(c.tx, c.tz)));

  const objFogged = (await execTool('get_map_objectives')) as { ruleSites: Array<{ id: string }> };
  assert.equal(
    objFogged.ruleSites.some((r) => r.id === 'rule_fog_site'),
    false,
    'Fogged rule kits must be omitted from get_map_objectives'
  );

  // Reveal the rule site and verify it appears in get_map_objectives
  revealDisk(farTx - 2, farTz - 2, 2);
  const objRevealed = (await execTool('get_map_objectives')) as { ruleSites: Array<{ id: string }> };
  assert.equal(
    objRevealed.ruleSites.some((r) => r.id === 'rule_fog_site'),
    true,
    'Visible rule kits must appear in get_map_objectives'
  );

  // find_route: rejects numeric IDs & unexplored scene names; routes between two canonical base/district names
  const idRouteRes = await execTool('find_route', { from: '0', to: '1' });
  assert.equal(idRouteRes.ok, false);
  assert.match(String(idRouteRes.error), /canonical place name/i);

  // Give the hidden place a road, so only the fog gate can refuse the route. The rule-site reveal above
  // also uncovered its corner, so fog it again first.
  for (let tz = farTz - 4; tz < fogSize; tz++) {
    for (let tx = farTx - 4; tx < fogSize; tx++) sim.fog.grid[tz * fogSize + tx] = FOG_UNEXPLORED;
  }
  const linkFrom = worldGraph.places[0];
  worldGraph.links.push({
    id: worldGraph.links.length,
    from: linkFrom.id,
    to: hiddenScenePlaceId,
    cls: 'arterial',
    state: 'intact',
    path: [
      [linkFrom.tx, linkFrom.tz],
      [farTx, farTz],
    ],
    crossings: [],
  });
  const fogRouteRes = await execTool('find_route', {
    from: linkFrom.name,
    to: 'Hidden Reactor Ruin',
  });
  assert.equal(fogRouteRes.ok, false);
  assert.match(String(fogRouteRes.error), /Unknown or unexplored place "Hidden Reactor Ruin"/);

  const basePlaces = worldGraph.places.filter((p) => p.kind === 'base');
  assert.ok(basePlaces.length >= 2);
  // Unexplored places follow the minimap rule: a route to a fogged base fails like an unknown name.
  const fogBaseRes = await execTool('find_route', { from: basePlaces[0].name, to: basePlaces[1].name });
  const unknownRes = await execTool('find_route', { from: basePlaces[0].name, to: 'No Such Place' });
  assert.equal(fogBaseRes.ok, false);
  assert.equal(
    String(fogBaseRes.error).replace(basePlaces[1].name, 'X'),
    String(unknownRes.error).replace('No Such Place', 'X')
  );
  // Once every graph place has been explored, the base-to-base route resolves.
  for (const p of worldGraph.places) revealDisk(p.tx, p.tz, 0);
  const routeRes = (await execTool('find_route', {
    from: basePlaces[0].name,
    to: basePlaces[1].name,
  })) as {
    ok: boolean;
    linkChain: unknown[];
    crossings: unknown[];
    totalPathLengthTiles: number;
    totalPathLengthWorld: number;
  };
  assert.equal(routeRes.ok, true);
  assert.ok(Array.isArray(routeRes.linkChain) && routeRes.linkChain.length > 0);
  assert.ok(Array.isArray(routeRes.crossings));
  assert.ok(routeRes.totalPathLengthTiles > 0 && routeRes.totalPathLengthWorld > 0);

  // describe_place: returns zone, lore, nearby resources, and omits unexplored secrets
  const nearbyPlace =
    worldGraph.places.find((p) => p.kind === 'base' && Math.hypot(p.tx - ownTx, p.tz - ownTz) < 12) || basePlaces[0];
  revealDisk(nearbyPlace.tx, nearbyPlace.tz, 6);
  const simCaches = sim.caches as unknown as {
    caches: Array<{ id: string; kind: string; x: number; z: number; collected: boolean }>;
    vaults: unknown[];
  };
  simCaches.caches = [
    ...(simCaches.caches || []),
    {
      id: 'visible_cache_near',
      kind: 'credits',
      x: (nearbyPlace.tx + 1.5) * TILE_SIZE,
      z: (nearbyPlace.tz + 1.5) * TILE_SIZE,
      collected: false,
    },
    {
      id: 'fogged_cache_near',
      kind: 'credits',
      x: (nearbyPlace.tx + 10.5) * TILE_SIZE,
      z: (nearbyPlace.tz + 10.5) * TILE_SIZE,
      collected: false,
    },
  ];
  const descRes = (await execTool('describe_place', { name: nearbyPlace.name })) as {
    ok: boolean;
    zone: string;
    lore: string;
    nearbySecrets: { caches: Array<{ id: string }> };
  };
  assert.equal(descRes.ok, true);
  assert.ok(typeof descRes.zone === 'string' && descRes.zone.length > 0);
  assert.ok(typeof descRes.lore === 'string' && descRes.lore.length > 0);
  assert.equal(
    descRes.nearbySecrets.caches.some((c) => c.id === 'visible_cache_near'),
    true
  );
  assert.equal(
    descRes.nearbySecrets.caches.some((c) => c.id === 'fogged_cache_near'),
    false,
    'Unexplored secrets near a place must be omitted when fogged'
  );

  // audit_map dev-only check
  assert.equal(registered.get('audit_map')?.tool.annotations?.readOnlyHint, true);
  const auditRes = (await execTool('audit_map')) as { ok: boolean; signTruth?: { passed: boolean } };
  assert.equal(auditRes.ok, true);
  assert.ok(auditRes.signTruth && typeof auditRes.signTruth.passed === 'boolean');

  // When allowDevTools is false (simulating prod guard), audit_map is absent
  const prodRegistered = new Map<string, WebMcpToolDefinitionLike>();
  const prodBridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool) {
        prodRegistered.set(tool.name, tool);
      },
    },
    getSim: () => simAsMcp,
    allowDevTools: false,
  });
  prodBridge.syncMatchState({ inMatch: true, modalOpen: false });
  assert.equal(prodRegistered.has('audit_map'), false, 'audit_map must be absent when dev tools are disabled');

  // The shipped gate: a production build (import.meta.env.DEV false) registers no audit_map, even with
  // the runtime option left at its default.
  const { vi } = await import('vite-plus/test');
  vi.stubEnv('DEV', false);
  const shippedRegistered = new Map<string, WebMcpToolDefinitionLike>();
  const shippedBridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool) {
        shippedRegistered.set(tool.name, tool);
      },
    },
    getSim: () => simAsMcp,
  });
  try {
    shippedBridge.syncMatchState({ inMatch: true, modalOpen: false });
    assert.equal(shippedRegistered.has('find_route'), true);
    assert.equal(shippedRegistered.has('audit_map'), false, 'audit_map must be absent from a production build');
  } finally {
    shippedBridge.destroy();
    vi.unstubAllEnvs();
  }

  prodBridge.destroy();
  bridge.destroy();
});

// ============================================================================
// #102 Prompt API copy grounded in canonical map place names & authored fallbacks
// ============================================================================
test('LocalAiManager grounds signage batch, ticker, banter & debrief in canonical place names with strict schemas, samplingMode, and zero src/game leaks (#102)', async () => {
  // 1. Offline fallbacks across all 6 SignTone themes weave canonical place names and obey max slot lengths
  const sampleInput = {
    mapId: 'rustbasin',
    mapName: 'Rustbasin Fringe',
    faction: 'ironbloom',
    districtNames: ['Slag Quarter', 'Cinder Market'],
    landmarkNames: ['Cooling Tower Nine', 'Vesper Viaduct'],
    sites: [
      {
        id: 'site_tower',
        name: 'Cooling Tower Nine',
        kitId: 'cooling_tower_ruin',
        zone: 'industrial_fringe',
        authoredLore: 'Collapsed hyperbolic condenser venting bitter coolant mist.',
      },
      {
        id: 'site_viaduct',
        name: 'Vesper Viaduct',
        kitId: 'ruined_overpass',
        zone: 'border',
        authoredLore: 'Sheared highway deck overlooking the basin approach.',
      },
    ],
  };

  for (const tone of ['corporate', 'industrial', 'frontier', 'bio', 'military', 'blackout'] as const) {
    const res = buildDeterministicMatchSignageCopy({ ...sampleInput, signTone: tone });
    assert.equal(res.source, 'fallback');
    assert.equal(res.themeTone, tone);
    assert.ok(res.tickerLines.length >= 2 && res.adSlogans.length >= 2 && res.shopNames.length >= 2);
    for (const line of res.tickerLines) {
      assert.ok(line.length <= AI_COPY_SLOT_LIMITS.tickerHeadline, `${tone} ticker exceeds max length`);
    }
    for (const ad of res.adSlogans) {
      assert.ok(ad.length <= AI_COPY_SLOT_LIMITS.adSlogan, `${tone} ad exceeds max length`);
    }
    for (const shop of res.shopNames) {
      assert.ok(shop.length <= AI_COPY_SLOT_LIMITS.shopName, `${tone} shop exceeds max length`);
    }
    assert.ok(res.siteLore['Cooling Tower Nine'] && res.siteLore['site_tower']);
    assert.ok(res.siteLore['Cooling Tower Nine'].length <= AI_COPY_SLOT_LIMITS.siteLore);
    const combinedPlaces = [...res.tickerLines, ...res.adSlogans].join(' ');
    assert.ok(
      combinedPlaces.includes('SLAG QUARTER') || combinedPlaces.includes('COOLING TOWER NINE'),
      `${tone} fallback must ground copy in canonical place names`
    );
  }

  // Deterministic sector ticker weaves landmarkNames + respects 76-char limit
  const tickerOffline = buildDeterministicSectorHeadline({
    mapName: 'Rustbasin Fringe',
    districtNames: ['Slag Quarter'],
    landmarkNames: ['Cooling Tower Nine'],
    activeDisaster: 'ion_storm',
    matchTimeSec: 36,
  });
  assert.equal(tickerOffline.source, 'fallback');
  assert.ok(tickerOffline.headline.includes('COOLING TOWER NINE'));
  assert.ok(tickerOffline.headline.length <= AI_COPY_SLOT_LIMITS.tickerHeadline);

  // Deterministic debrief weaves placeKillCounts hotspots
  const debriefOffline = buildDeterministicOrbitalDebrief({
    victory: true,
    faction: 'ironbloom',
    mapName: 'Rustbasin Fringe',
    placeNames: ['Slag Quarter', 'Cooling Tower Nine'],
    placeKillCounts: [
      { placeName: 'Vesper Viaduct', kills: 11, losses: 2 },
      { placeName: 'Slag Quarter', kills: 4, losses: 1 },
    ],
    durationSec: 300,
    creditsHarvested: 8000,
    enemiesDestroyed: 15,
    unitsLost: 3,
    buildingsBuilt: 7,
  });
  assert.equal(debriefOffline.source, 'fallback');
  assert.ok(debriefOffline.turningPoint.includes('Vesper Viaduct') && debriefOffline.turningPoint.includes('11'));
  assert.ok(debriefOffline.strengths.some((s) => s.includes('Vesper Viaduct')));

  // 2. Online mock LanguageModel: every prompt carries responseConstraint; samplingMode is a create() option
  // (one session per mode), never a prompt() one, and raw temperature/topK are never passed.
  const recordedCalls: Array<{
    promptText: string;
    opts?: LmPromptOpts;
    mode: string | null;
  }> = [];
  const mockLanguageModel: LocalLanguageModelApi = {
    async availability() {
      return 'available';
    },
    async create(createOpts?: LmCreateOpts) {
      assert.equal('temperature' in (createOpts || {}), false, 'create() must not pass raw temperature');
      assert.equal('topK' in (createOpts || {}), false, 'create() must not pass raw topK');
      const mode = createOpts?.samplingMode ?? null;
      return {
        async prompt() {
          return '';
        },
        async clone() {
          return {
            async prompt(promptText: string, opts?: LmPromptOpts) {
              recordedCalls.push({ promptText, opts, mode });
              assert.ok(opts?.responseConstraint, 'Every prompt call must pass responseConstraint');
              assert.equal('samplingMode' in (opts || {}), false, 'samplingMode belongs to create()');
              assert.equal('temperature' in (opts || {}), false, 'prompt() must not pass raw temperature');
              assert.equal('topK' in (opts || {}), false, 'prompt() must not pass raw topK');

              if (opts.responseConstraint === SIGNAGE_BATCH_JSON_SCHEMA) {
                return JSON.stringify({
                  tickerLines: [
                    'AURELIA WIRE // CONVOY SURGE REPORTED ACROSS VESPER VIADUCT & SLAG QUARTER',
                    'NEON EXCHANGE // COOLING TOWER NINE SUBSTATION ROUTING +22% SURPLUS',
                  ],
                  adSlogans: ['CHROME OPTICS // SEE PAST VESPER VIADUCT', 'SLAG-CAST STEEL IN SLAG QUARTER'],
                  shopNames: ['VESPER RAMEN SYNTH', 'SLAG ARC WELDING'],
                  siteLore: [
                    {
                      siteName: 'Cooling Tower Nine',
                      lore: 'Twin floodlights pierce coolant steam rising beside Slag Quarter.',
                    },
                  ],
                });
              }
              if (opts.responseConstraint === TICKER_JSON_SCHEMA) {
                return JSON.stringify({
                  headline: 'ORBITAL ALERT // HEAVY ARMOR SPOTTED AT COOLING TOWER NINE APPROACH',
                });
              }
              if (opts.responseConstraint === BANTER_JSON_SCHEMA) {
                return JSON.stringify({
                  text: 'Union armor rolling past Slag Quarter — keep harvesters covered!',
                });
              }
              if (opts.responseConstraint === DEBRIEF_JSON_SCHEMA) {
                return JSON.stringify({
                  headline: 'Vesper Viaduct Secured',
                  tacticalGrade: 'S',
                  turningPoint: 'Decisive armor ambush at Vesper Viaduct broke the enemy flank.',
                  strengths: ['Controlled Vesper Viaduct with 11 kills'],
                  improvements: ['Expand earlier to Slag Quarter'],
                  commanderSignoff: 'Steel holds.',
                });
              }
              throw new Error('Unexpected schema');
            },
            destroy() {},
          };
        },
        destroy() {},
      };
    },
  };

  const ai = new LocalAiManager({ LanguageModel: mockLanguageModel });
  const batch = await ai.generateMatchSignageCopyBatch({ ...sampleInput, signTone: 'corporate' });
  assert.equal(batch.source, 'ai');
  assert.equal(recordedCalls.length, 1, 'Signage batch must execute in ONE prompt call');
  assert.equal(recordedCalls[0].mode, 'creative', 'ads and shop names use the creative session');
  assert.ok(batch.tickerLines[0].includes('VESPER VIADUCT'));
  assert.ok(batch.siteLore['site_tower'].includes('Slag Quarter'));
  // The place names reach the model: they are in the prompt text, not only in the mock's reply.
  assert.ok(recordedCalls[0].promptText.includes('Cooling Tower Nine'));
  assert.ok(recordedCalls[0].promptText.includes('Slag Quarter'));

  const tickerAi = await ai.generateSectorTickerHeadline({
    mapName: 'Rustbasin Fringe',
    districtNames: ['Slag Quarter'],
    landmarkNames: ['Cooling Tower Nine'],
  });
  assert.equal(tickerAi.source, 'ai');
  assert.equal(recordedCalls[1].mode, 'creative');
  assert.ok(recordedCalls[1].promptText.includes('Cooling Tower Nine'));

  const banterAi = await ai.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
    context: { placeNames: ['Slag Quarter'] },
  });
  assert.equal(banterAi.source, 'ai');
  assert.equal(recordedCalls[2].mode, 'creative');
  assert.ok(recordedCalls[2].promptText.includes('Slag Quarter'), 'banter context reaches the prompt');

  const debriefAi = await ai.generateOrbitalDebrief({
    victory: true,
    faction: 'ironbloom',
    placeNames: ['Vesper Viaduct', 'Slag Quarter'],
    placeKillCounts: [{ placeName: 'Vesper Viaduct', kills: 11, losses: 2 }],
  });
  assert.equal(debriefAi.source, 'ai');
  assert.equal(recordedCalls[3].mode, 'predictable');
  assert.ok(recordedCalls[3].promptText.includes('Vesper Viaduct: 11 enemy losses seen'));
  assert.ok(debriefAi.turningPoint.includes('Vesper Viaduct'));

  // 3. Zero src/ai/ imports inside src/game/
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const gameDir = path.join(rootDir, 'src/game');
  const walkTs = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTs(full));
      else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
    }
    return out;
  };
  const srcAiDir = path.join(rootDir, 'src/ai') + path.sep;
  for (const file of walkTs(gameDir)) {
    const src = fs.readFileSync(file, 'utf8');
    const importMatches = src.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g);
    for (const match of importMatches) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), spec);
      assert.equal(
        resolved.startsWith(srcAiDir) || resolved === path.join(rootDir, 'src/ai/localAi.js'),
        false,
        `${path.relative(rootDir, file)} must NOT import from src/ai/ (found ${spec})`
      );
    }
  }

  ai.destroy();
});

test('Observer gate: replay viewers and spectating hosts cannot surrender (#123)', async () => {
  const { ObserverGate } = await import('../src/game/observerGate.js');
  const state = { playbackActive: false, spectatorHost: false, localTeam: 0 };
  const gate = new ObserverGate(() => state);
  assert.equal(gate.canSurrender(false), true, 'a player with a team can surrender a running match');
  assert.equal(gate.canSurrender(true), false, 'nothing to surrender once the match is over');
  state.playbackActive = true;
  assert.equal(gate.canSurrender(false), false, 'a replay viewer cannot surrender');
  state.playbackActive = false;
  state.spectatorHost = true;
  assert.equal(gate.canSurrender(false), false, 'a spectating host cannot surrender');
  state.spectatorHost = false;
  state.localTeam = -1;
  assert.equal(gate.canSurrender(false), false, 'a client with no team cannot surrender');

  // The surrender handler asks the gate before it surrenders, toasts or sends the chat line.
  const mainSrc = appSource;
  const body = mainSrc.slice(mainSrc.indexOf('const handleSurrender = () => {'));
  const guard = body.indexOf('observerGate.canSurrender(');
  assert.ok(guard > 0 && guard < body.indexOf('surrenderTeam'), 'the gate is asked first');
  // The command menu's two-step surrender is offered only when the gate allows it.
  assert.match(
    mainSrc,
    /canSurrender: !replayManager\.playback && observerGate\.canSurrender\(Boolean\(live\.sim\?\.gameOver\)\)/
  );
});

test('Observer gate: replay playback and spectator hosts refuse every local command path, with or without a fog POV (#123)', async () => {
  const { ObserverGate, createPovSimView, PovViewCache, isVoiceActionAllowedWhileObserving } =
    await import('../src/game/observerGate.js');
  const { computeSimCheckpointHash } = await import('../src/game/replayManager.js');

  // 1. One flag: playback (playing, paused, seeking or ended), spectator host, or no local team.
  const state = { playbackActive: false, spectatorHost: false, localTeam: 0 };
  const gate = new ObserverGate(() => state);
  assert.equal(gate.isObserving(), false, 'a player with a team commands normally');
  state.playbackActive = true;
  assert.equal(gate.isObserving(), true, 'replay playback observes whether it is playing or paused');
  state.playbackActive = false;
  state.spectatorHost = true;
  assert.equal(gate.isObserving(), true, 'a spectator host observes');
  state.spectatorHost = false;
  state.localTeam = -1;
  assert.equal(gate.isObserving(), true, 'no local team observes');

  // 2. The POV is a render view: the sim's localTeam, playerTeam and fog never change.
  const sim = createObserverSim();
  const simFog = sim.fog;
  const povSim = sim as unknown as {
    localTeam: number;
    playerTeam?: number;
    fog: { grid: Uint8Array };
    propsDirty?: boolean;
    teamFogs: Array<{ grid: Uint8Array }>;
  };
  const pov = createPovSimView(povSim, 1);
  assert.equal(pov.view.localTeam, 1);
  assert.equal(pov.view.playerTeam, 1);
  assert.notEqual(pov.view.fog, simFog);
  assert.deepEqual(Array.from(pov.view.fog.grid), Array.from(sim.teamFogs[1].grid));
  pov.view.localTeam = 0;
  pov.view.propsDirty = true;
  assert.equal(sim.localTeam, -1, 'POV never writes sim.localTeam');
  assert.equal((sim as unknown as { playerTeam?: number }).playerTeam ?? -1, -1);
  assert.equal(sim.fog, simFog, 'POV never swaps sim.fog');
  assert.equal(sim.propsDirty, true, 'render-side dirty flags still reach the sim');
  const cache = new PovViewCache();
  assert.equal(cache.get(povSim, 1), cache.get(povSim, 1), 'one view per sim and team');

  // 3. Every input path is refused while read-only, with units of a POV team selected.
  const calls: string[] = [];
  const simRecord = sim as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const key of Object.getOwnPropertyNames(Object.getPrototypeOf(sim))) {
    if (!/^(issue|queue|place|sell|repair|toggle|execute|cancel|upgrade|setRally|launch|deploy|pack)/.test(key))
      continue;
    if (typeof simRecord[key] !== 'function') continue;
    const orig = simRecord[key].bind(sim);
    simRecord[key] = (...args: unknown[]) => {
      calls.push(key);
      return orig(...args);
    };
  }
  const mockWindow = createEventTargetMock();
  const restoreDom = overrideGlobals({
    window: mockWindow,
    document: createEventTargetMock({ documentElement: createEventTargetMock() }),
  });
  const canvas = createMockRtsCanvas();
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(yard);
  const tank = sim.spawnUnit(1, 'tank', yard.x + 6, yard.z);
  const enemy = sim.spawnUnit(0, 'tank', yard.x + 12, yard.z);
  assert.ok(tank && enemy);
  const uiState = createMockUiState({
    selectedIds: [tank.id, yard.id],
    placement: { active: true, type: 'power', tx: yard.tx + 8, tz: yard.tz, valid: true },
  });
  const dispatched: Array<{ cmd: string; payload: unknown }> = [];
  const controller = new InputController(canvas as unknown as HTMLCanvasElement, {
    camera: createMockRtsCamera() as never,
    getSim: () => pov.view as never,
    uiState: uiState as never,
    dispatchCommand: (cmd, payload) => {
      dispatched.push({ cmd, payload });
      return false;
    },
  });
  try {
    controller.setReadOnly(true);
    const hashBefore = computeSimCheckpointHash(sim as never);
    controller.screenToWorld = () => ({ wx: enemy.x, wy: 0, wz: enemy.z });
    for (const code of ['KeyZ', 'KeyS', 'KeyA', 'KeyP', 'KeyX', 'KeyH', 'Delete']) {
      mockWindow.dispatchEvent({ type: 'keydown', code, preventDefault() {} });
      mockWindow.dispatchEvent({ type: 'keyup', code, preventDefault() {} });
    }
    const ctrlInternal = controller as InputControllerInternal;
    ctrlInternal._handleRightClick({ shiftKey: false } as MouseEvent);
    controller._issueAttackMoveAtPointer({ shiftKey: false } as KeyboardEvent);
    controller._issuePatrolAtPointer({ shiftKey: false } as KeyboardEvent);
    controller._confirmPlacement();
    controller._castPowerAtPointer('catalyst_strike');
    controller._castCalldownAtPointer('reconSweep');
    controller._issueRallyAtPointer();
    controller._repairAtPointer();
    controller._sellAtPointer();
    ctrlInternal._setRally(sim, [yard.id], enemy.x, enemy.z);
    assert.equal(controller._getLocalTeam(pov.view as never), -1, 'read-only input owns no team');
    assert.deepEqual(dispatched, [], 'no command leaves read-only input');
    assert.deepEqual(calls, [], 'no sim mutation runs from read-only input');
    assert.equal(yard.rallyPoint ?? null, null);
    for (let i = 0; i < 20; i++) sim.step(1 / 20);
    const ref = createObserverSim();
    ref.spawnUnit(1, 'tank', yard.x + 6, yard.z);
    ref.spawnUnit(0, 'tank', yard.x + 12, yard.z);
    assert.equal(computeSimCheckpointHash(ref as never), hashBefore);
    for (let i = 0; i < 20; i++) ref.step(1 / 20);
    assert.equal(
      computeSimCheckpointHash(sim as never),
      computeSimCheckpointHash(ref as never),
      'observer input left the sim as it was'
    );
  } finally {
    controller.destroy?.();
    restoreDom();
  }

  // 4. WebMCP refuses while observing, paused or not.
  const registered = new Map<string, WebMcpToolDefinitionLike>();
  const mcpDispatched: Array<{ cmd: string; payload: unknown }> = [];
  let paused = false;
  const bridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool) {
        registered.set(tool.name, tool);
      },
    },
    getSim: () => sim as unknown as WebMcpSimLike,
    getLocalTeam: () => 1,
    isPaused: () => paused,
    isObserving: () => true,
    dispatchCommand: (cmd, payload) => {
      mcpDispatched.push({ cmd, payload });
      return true;
    },
  });
  bridge.syncMatchState({ inMatch: true, modalOpen: false });
  const surrenderTool = registered.get('surrender');
  assert.ok(surrenderTool);
  for (const p of [false, true]) {
    paused = p;
    const res = JSON.parse(await surrenderTool.execute({})) as { ok: boolean; error: string };
    assert.equal(res.ok, false);
    assert.match(res.error, /observer|replay|paused/i);
  }
  assert.deepEqual(mcpDispatched, []);
  bridge.destroy();

  // 5. Voice: only camera, selection, pause and audio actions are allowed while observing.
  for (const a of [
    'train',
    'build',
    'stop',
    'retreat',
    'attackMove',
    'power',
    'upgradeYard',
    'cancelBuild',
    'packOrDeploy',
  ]) {
    assert.equal(isVoiceActionAllowedWhileObserving(a), false, `voice "${a}" is an order`);
  }
  for (const a of ['selectAllArmy', 'cameraHome', 'pause', 'toggleMute']) {
    assert.equal(isVoiceActionAllowedWhileObserving(a), true);
  }

  // 6. main.ts: every local command entry point asks the gate first.
  const mainSrc = appSource;
  const entry = (re: RegExp) => {
    const m = mainSrc.match(re);
    assert.ok(m && m.index !== undefined, `entry point ${re} exists`);
    return mainSrc.slice(m.index, m.index + 850);
  };
  assert.match(entry(/const dispatchCommand = \(/), /isObserving\(\)/);
  assert.match(entry(/function triggerProductionClick\(/), /isObserving\(\)/);
  assert.match(entry(/const activatePower = \(/), /isObserving\(\)/);
  assert.match(entry(/const runPlayerCommand = \(/), /isObserving\(\)/);
  assert.match(entry(/function handleVoiceCommand\(/), /isObserving\(\)/);
  assert.match(entry(/onIssueMove: \(/), /isObserving\(\)/);
  assert.match(entry(/const webMcpOptions: WebMcpBridgeOptions = \{/), /isObserving\(\)/);
  assert.match(entry(/webMcp = new WebMcpBridge\(/), /^webMcp = new WebMcpBridge\(\{ \.\.\.webMcpOptions,/);
  assert.doesNotMatch(mainSrc, /sim\.localTeam = idx|sim\.playerTeam = idx|sim\.fog = targetFog/);
});

test('Issue #123: the mobile spectate bypass covers spectating only; every way into the full game restores the gate', async () => {
  const { SpectatorBypass, spectatorBypassEnds } = await import('../src/game/observerGate.js');
  const playing = { playbackActive: true, playbackEnded: false };
  type BypassEvent = Parameters<typeof spectatorBypassEnds>[0];
  const cases: ReadonlyArray<readonly [string, BypassEvent, boolean]> = [
    // [path, event, ends the bypass]
    ['pause menu (MENU) over a replay still playing', { kind: 'lobby-open', isPauseMenu: true, ...playing }, false],
    [
      'MENU once the replay has ended',
      { kind: 'lobby-open', isPauseMenu: true, playbackActive: true, playbackEnded: true },
      true,
    ],
    [
      'lobby opened with no replay playing (Exit, briefing lobby, load error)',
      { kind: 'lobby-open', isPauseMenu: false, playbackActive: false, playbackEnded: false },
      true,
    ],
    [
      'MENU with no replay playing',
      { kind: 'lobby-open', isPauseMenu: true, playbackActive: false, playbackEnded: false },
      true,
    ],
    [
      'endgame CHANGE SETUP after a replay',
      { kind: 'lobby-open', isPauseMenu: false, playbackActive: true, playbackEnded: true },
      true,
    ],
    ['setup lobby over a live replay', { kind: 'lobby-open', isPauseMenu: false, ...playing }, true],
    ['Resume Autosave or Load Slot (restoreSavedPayload)', { kind: 'restore-save' }, true],
    ['a skirmish or online match', { kind: 'start-match', isReplay: false }, true],
    ['the replay itself starting', { kind: 'start-match', isReplay: true }, false],
  ];
  for (const [label, event, ends] of cases) {
    assert.equal(spectatorBypassEnds(event), ends, label);
    const bypass = new SpectatorBypass();
    const seen: boolean[] = [];
    bypass.onChange = (b) => seen.push(b.active);
    bypass.start();
    assert.equal(bypass.handle(event), ends, label);
    assert.equal(bypass.active, !ends, label);
    assert.deepEqual(seen, ends ? [true, false] : [true], `${label}: the gate is redrawn when the bypass ends`);
  }

  // A share link that fails to load ends the bypass with its reason, and a later end keeps it.
  const failed = new SpectatorBypass();
  failed.start();
  assert.equal(failed.end('Replay could not load: Replay not found or expired.'), true);
  assert.equal(failed.notice, 'Replay could not load: Replay not found or expired.');
  assert.equal(failed.handle({ kind: 'start-match', isReplay: false }), false, 'already ended');
  assert.equal(failed.notice, 'Replay could not load: Replay not found or expired.', 'the reason stays on the gate');
  failed.start();
  assert.equal(failed.notice, '', 'a new bypass clears the old reason');

  // Every lobby open, from any button, reports itself before the dialog shows.
  const { DialogsController } = await import('../src/ui/dialogs.js');
  const opened: boolean[] = [];
  const fakeDialogs = {
    skirmishDialog: { open: false, showModal() {} },
    btnResumeSkirmish: null,
    hasActiveMatch: true,
    onLobbyOpen: (info: { isPauseMenu: boolean }) => opened.push(info.isPauseMenu),
    applySettingsToUI() {},
    _renderLobbyAll() {},
    onPauseChange() {},
    _syncOpenLobbiesPolling() {},
  };
  DialogsController.prototype.openSkirmish.call(fakeDialogs as never, { isPauseMenu: true });
  DialogsController.prototype.openSkirmish.call(fakeDialogs as never, { isPauseMenu: false });
  assert.deepEqual(opened, [true, false]);

  // main.ts routes the lobby, restores and match starts through the helper, and the gate shows the notice.
  const mainSrc = appSource;
  assert.match(mainSrc, /onLobbyOpen: \(\{ isPauseMenu \}\) => \{\s*spectatorBypass\.handle\(\{\s*kind: 'lobby-open'/);
  assert.match(mainSrc, /spectatorBypass\.handle\(\{ kind: 'restore-save' \}\)/);
  assert.match(mainSrc, /spectatorBypass\.handle\(\{ kind: 'start-match', isReplay: Boolean\(opts\.isReplay\) \}\)/);
  assert.match(
    mainSrc,
    /spectatorBypass\.end\(\s*t\('uiFront\.main\.replayCouldNotLoad',\s*\{\s*reason\s*\},\s*`Replay could not load: \$\{reason\}`\)\s*\)/
  );
  assert.match(mainSrc, /mobileGateNotice\.textContent = bypass\.notice/);
  const html = readRepoFile('index.html');
  assert.match(html, /id="mobile-gate-notice"[^>]*hidden/);
});

test('og:video tags point at a small silent mp4 share clip', () => {
  const html = readRepoFile('index.html');
  const meta = (prop: string) => {
    const m = html.match(new RegExp(`<meta property="${prop.replace(/[:.]/g, '\\$&')}" content="([^"]*)">`));
    return m ? m[1] : null;
  };
  const videoUrl = 'https://malfuture.com/assets/og-video.mp4';
  assert.equal(meta('og:type'), 'video.other');
  assert.equal(meta('og:video'), videoUrl);
  assert.equal(meta('og:video:secure_url'), videoUrl);
  assert.equal(meta('og:video:type'), 'video/mp4');
  assert.equal(meta('og:video:width'), '1280');
  assert.equal(meta('og:video:height'), '720');
  // The preview frame and X's large image card stay.
  assert.equal(meta('og:image'), 'https://malfuture.com/assets/og-image.png');
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);

  const file = path.resolve('assets/og-video.mp4');
  assert.ok(fs.existsSync(file), 'assets/og-video.mp4 is missing');
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(4, 8).toString('latin1'), 'ftyp');
  assert.ok(bytes.length < 5 * 1024 * 1024, `og-video.mp4 is ${bytes.length} bytes, over 5 MB`);
});

test('Issue #223: LocalAiManager prevents VRAM/session/translator leaks and serializes clone-less prompts', async () => {
  // 1. Late-resolving downloadModel session after stall timeout is destroyed instead of leaking
  let leakedResolvedDestroyed = 0;
  let resolveLate: ((session: LocalLanguageModelSession) => void) | null = null;
  const stalledLm: LocalLanguageModelApi = {
    async availability() {
      return 'downloadable';
    },
    create() {
      return new Promise<LocalLanguageModelSession>((resolve) => {
        resolveLate = resolve;
      });
    },
  };
  const stallAi = new LocalAiManager({ LanguageModel: stalledLm });
  const dlRes = await stallAi.downloadModel({ stallTimeoutMs: 15 });
  assert.equal(dlRes.ok, false);
  assert.equal(dlRes.stalled, true);
  assert.ok(resolveLate);
  (resolveLate as (session: LocalLanguageModelSession) => void)({
    async prompt() {
      return '';
    },
    destroy() {
      leakedResolvedDestroyed++;
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(leakedResolvedDestroyed, 1, 'late-resolving downloadModel session must be destroyed');
  stallAi.destroy();

  // 2. _ensureModeSession does not allocate idle _baseSession when samplingMode create succeeds,
  //    and clone-less sessions serialize concurrent prompts instead of overlapping.
  let createCalls = 0;
  let activePrompts = 0;
  let maxConcurrentPrompts = 0;
  const modeLm: LocalLanguageModelApi = {
    async availability() {
      return 'available';
    },
    async create(opts?: LmCreateOpts) {
      createCalls++;
      assert.ok(opts?.samplingMode, 'samplingMode session created directly without idle base session');
      return {
        async prompt() {
          activePrompts++;
          maxConcurrentPrompts = Math.max(maxConcurrentPrompts, activePrompts);
          await new Promise((r) => setTimeout(r, 12));
          activePrompts--;
          return JSON.stringify({ headline: 'SECTOR 07 GRID SURGE ACROSS SLAG QUARTER' });
        },
        destroy() {},
      };
    },
  };
  const modeAi = new LocalAiManager({ LanguageModel: modeLm });
  const [t1, t2] = await Promise.all([
    modeAi.generateSectorTickerHeadline({ mapName: 'Rustbasin', districtNames: ['Slag Quarter'] }),
    modeAi.generateSectorTickerHeadline({ mapName: 'Rustbasin', districtNames: ['Slag Quarter'] }),
  ]);
  assert.equal(createCalls, 1, 'only one creative session created (no idle base session)');
  assert.equal(maxConcurrentPrompts, 1, 'clone-less session prompts serialize without overlap');
  assert.equal(t1.source, 'ai');
  assert.equal(t2.source, 'ai');
  modeAi.destroy();

  // 3. Concurrent detectAndTranslate calls deduplicate LanguageDetector.create & Translator.create
  let detCreateCalls = 0;
  let trCreateCalls = 0;
  const dedupeAi = new LocalAiManager({
    LanguageDetector: {
      async availability() {
        return 'available';
      },
      async create() {
        detCreateCalls++;
        await new Promise((r) => setTimeout(r, 10));
        return {
          async detect() {
            return [{ detectedLanguage: 'es', confidence: 0.99 }];
          },
          destroy() {},
        };
      },
    },
    Translator: {
      async availability() {
        return 'available';
      },
      async create() {
        trCreateCalls++;
        await new Promise((r) => setTimeout(r, 10));
        return {
          async translate(s: string) {
            return `EN:${s}`;
          },
          destroy() {},
        };
      },
    },
  });
  const [tr1, tr2] = await Promise.all([
    dedupeAi.detectAndTranslate('Hola', 'en'),
    dedupeAi.detectAndTranslate('Adios', 'en'),
  ]);
  assert.equal(detCreateCalls, 1, 'LanguageDetector.create deduplicated');
  assert.equal(trCreateCalls, 1, 'Translator.create deduplicated');
  assert.equal(tr1.translated, 'EN:Hola');
  assert.equal(tr2.translated, 'EN:Adios');
  dedupeAi.destroy();
});

test('Issue #223: vercel.json scopes immutable caching to Vite hashed files and sets baseline security headers', () => {
  const vercelCfg = readVercelConfig();
  const rootHeaders = (vercelCfg.headers ?? []).find((h) => h.source === '/(.*)')?.headers ?? [];
  for (const [key, expected] of [
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['X-Frame-Options', 'SAMEORIGIN'],
  ]) {
    assert.ok(
      rootHeaders.some((h) => h.key === key && h.value === expected),
      `vercel.json missing ${key}: ${expected}`
    );
  }
  const immutableEntry = (vercelCfg.headers ?? []).find((h) =>
    (h.headers ?? []).some((hdr) => hdr.key === 'Cache-Control' && hdr.value.includes('immutable'))
  );
  assert.ok(immutableEntry, 'vercel.json defines immutable cache rule');
  assert.notEqual(immutableEntry.source, '/assets/(.*)', 'must not mark unhashed /assets/* immutable');
  const re = new RegExp(`^${immutableEntry.source}$`);
  assert.equal(re.test('/assets/index-AbCd1234.js'), true);
  assert.equal(re.test('/assets/hud-Xy90Zw12.css'), true);
  assert.equal(re.test('/assets/chakra-petch-500-De56Fg78.woff2'), true);
  assert.equal(re.test('/assets/lobby-bg-1600-DFIgrEGd.webp'), true);
  assert.equal(re.test('/assets/apple-touch-icon.png'), false);
  assert.equal(re.test('/assets/lobby-bg/lobby-bg-1600.webp'), false);
  assert.equal(re.test('/assets/music/ironbloom.mp3'), false);
  assert.equal(re.test('/assets/og-image.png'), false);
});

test('WebMCP placementHelpers & decisionSurface: relay_pylon extends outer perimeter, walls stay 1-tile crisp, and spend unifies shared budget', () => {
  const yardTx = 40;
  const yardTz = 40;
  const yardCx = yardTx + 2;
  const yardCz = yardTz + 2;
  const wallCoords = [
    [53, 37],
    [53, 38],
    [53, 39],
  ];
  const buildings: Array<Record<string, unknown>> = [
    {
      id: 1,
      team: 0,
      type: 'yard',
      tx: yardTx,
      tz: yardTz,
      x: yardCx * TILE_SIZE,
      z: yardCz * TILE_SIZE,
      w: 4,
      h: 4,
      hp: 2000,
      buildProgress: 1,
    },
    ...wallCoords.map(([tx, tz], idx) => ({
      id: 10 + idx,
      team: 0,
      type: 'wall',
      tx,
      tz,
      x: (tx + 0.5) * TILE_SIZE,
      z: (tz + 0.5) * TILE_SIZE,
      w: 1,
      h: 1,
      hp: 1200,
      buildProgress: 1,
    })),
  ];

  // Explored untapped geoVent outside the Yard's 22-tile build influence (at tx=72, tz=42 -> dist ~30)
  const outVent = { tx: 72, tz: 42 };
  const occupied = new Set(wallCoords.map(([tx, tz]) => `${tx},${tz}`));
  const mockSim = {
    map: { size: 128, geoVents: [outVent] },
    buildings,
    units: [],
    salvageNodes: [],
    fog: {
      isExplored: () => true,
      isVisible: () => true,
      isWorldVisible: () => true,
      isWorldExplored: () => true,
    },
    isInBuildInfluence: (_team: number, tx: number, tz: number) => Math.hypot(tx - yardCx, tz - yardCz) <= 22,
    canPlaceBuilding: (_team: number, type: string, tx: number, tz: number) => {
      if (tx < 2 || tz < 2 || tx > 124 || tz > 124) return false;
      if (occupied.has(`${tx},${tz}`)) return false;
      if (type === 'geotap')
        return tx === outVent.tx && tz === outVent.tz && Math.hypot(tx - yardCx, tz - yardCz) <= 22;
      return Math.hypot(tx - yardCx, tz - yardCz) <= 22;
    },
  } as unknown as WebMcpSimLike;

  // 1. GeoVent reach distinguishes out-of-reach explored vents
  const reach = inspectGeoVentReach(mockSim, 0);
  assert.equal(reach.inReachGeoVents, 0);
  assert.equal(reach.outOfReachGeoVents, 1);

  // 2. Relay Pylon places at the outer build perimeter (>= 15 tiles from Yard), steering toward the out-of-reach GeoVent
  const pylonHits = findValidBuildingPlacements(mockSim, 0, 'relay_pylon', { maxResults: 3 });
  assert.ok(pylonHits.length > 0, 'relay_pylon should find outer perimeter extension spot');
  const bestPylon = pylonHits[0];
  assert.ok(
    bestPylon.distTiles >= 15,
    `relay_pylon must extend outside core base (>=15 tiles), got ${bestPylon.distTiles}`
  );
  assert.ok(
    bestPylon.tx > yardCx + 14,
    `relay_pylon should steer east toward out-of-reach GeoVent (tx=${bestPylon.tx})`
  );

  // 3. Walls stay strictly on ring 11, never attach T-junction stubs, and leave cardinal gate openings open
  const wallHits = findValidBuildingPlacements(mockSim, 0, 'wall', { maxResults: 8 });
  assert.ok(wallHits.length > 0);
  for (const h of wallHits) {
    assert.equal(Math.max(Math.abs(h.tx - yardCx), Math.abs(h.tz - yardCz)), 11, 'wall must stay strictly on ring 11');
    assert.notEqual(`${h.tx},${h.tz}`, '52,38', 'must not attach T-junction stub to middle wall tile');
    assert.notEqual(`${h.tx},${h.tz}`, '54,38', 'must not attach T-junction stub to middle wall tile');
    const isCardinalGap =
      (Math.abs(h.tx - yardCx) <= 1 && Math.abs(h.tz - yardCz) === 11) ||
      (Math.abs(h.tz - yardCz) <= 1 && Math.abs(h.tx - yardCx) === 11);
    assert.equal(isCardinalGap, false, 'plain wall must leave cardinal gate slots open for harvesters/gates');
  }

  // 4. Unified `spend` decision surface + strategicContext (plan, history, intel, faction, tech tree, groupStatus, transformer & sleeper)
  const mockSimWithTeams = {
    ...mockSim,
    teams: [
      { id: 0, name: 'P1', faction: 'ironbloom', defeated: false },
      { id: 1, name: 'P2', faction: 'aurelia', defeated: false },
      { id: 2, name: 'P3', faction: 'chitin', defeated: false },
    ],
  } as unknown as WebMcpSimLike;

  const surface = buildDecisionOptions({
    sim: mockSimWithTeams,
    activePlan: { focus: 'save_for:factory', setAtSec: 5, setAtTick: 25 },
    recentDecisions: [{ timeSec: 18, tool: 'train_unit', summary: 'Train droid', ok: true }],
    snapshot: {
      localTeam: 0,
      match: { tick: 100, timeSec: 20, faction: 'ironbloom' },
      economy: {
        credits: 450,
        alloy: 80,
        powerProduced: 40,
        powerConsumed: 55,
        lowPower: true,
        popUsed: 2,
        popCap: 32,
        queueLengths: { vehicle: 0 },
      },
      ownStats: { kills: 6, unitsLost: 3, buildingsLost: 0, unitsBuilt: 10, buildingsBuilt: 4 },
      mapSummary: { sizeWorld: 512, ownBase: { x: yardCx * TILE_SIZE, z: yardCz * TILE_SIZE } },
      ownBuildings: [
        {
          id: 1,
          type: 'yard',
          x: yardCx * TILE_SIZE,
          z: yardCz * TILE_SIZE,
          hp: 2000,
          maxHp: 2000,
          constructing: false,
        },
        {
          id: 2,
          type: 'power',
          x: (yardCx - 4) * TILE_SIZE,
          z: yardCz * TILE_SIZE,
          hp: 300,
          maxHp: 810,
          constructing: true,
        },
        {
          id: 3,
          type: 'sleeper',
          x: (yardCx + 7) * TILE_SIZE,
          z: yardCz * TILE_SIZE,
          hp: 600,
          maxHp: 600,
          constructing: false,
        },
        {
          id: 4,
          type: 'factory',
          x: (yardCx + 4) * TILE_SIZE,
          z: (yardCz - 3) * TILE_SIZE,
          hp: 1500,
          maxHp: 1500,
          constructing: false,
        },
      ],
      ownUnits: [
        {
          id: 50,
          type: 'scout',
          x: (yardCx + 3) * TILE_SIZE,
          z: yardCz * TILE_SIZE,
          hp: 100,
          maxHp: 100,
          isIdle: true,
        },
      ],
      visibleEnemies: {
        units: [{ id: 99, type: 'droid', team: 1, x: (yardCx + 8) * TILE_SIZE, z: yardCz * TILE_SIZE }],
        buildings: [],
      },
      tacticalMap: {
        activeTransformers: [{ id: 7, x: (yardCx + 9) * TILE_SIZE, z: yardCz * TILE_SIZE }],
      },
      underAttack: {
        active: true,
        buildings: [{ id: 1, type: 'yard', x: yardCx * TILE_SIZE, z: yardCz * TILE_SIZE, hp: 1800 }],
      },
      objectives: {},
    },
    techOptions: {
      buildings: [
        { id: 'wall', cost: 55, alloyCost: 0, prereqsMet: true, canQueue: true },
        { id: 'relay_pylon', cost: 360, alloyCost: 60, prereqsMet: true, canQueue: true },
        { id: 'geotap', cost: 1200, alloyCost: 260, prereqsMet: true, canQueue: true },
        { id: 'droidbay', cost: 900, alloyCost: 0, prereqsMet: true, canQueue: false },
        { id: 'factory', cost: 2200, alloyCost: 360, prereqsMet: true, canQueue: false },
        { id: 'tech', cost: 2800, alloyCost: 850, prereqsMet: false, missingPrereqs: ['radar'], canQueue: false },
      ],
      units: [{ id: 'droid', cost: 180, alloyCost: 0, role: 'infantry', prereqsMet: true, canQueue: true }],
      research: [
        {
          id: 'upg_armor_hp',
          name: 'Reinforced Plating',
          cost: 650,
          alloyCost: 150,
          prereqsMet: false,
          completed: false,
        },
      ],
    },
    unitGroups: { raiders: [50] },
  });

  assert.equal('build' in surface.questions, false, 'legacy split build question replaced by unified spend');
  assert.equal('train' in surface.questions, false, 'legacy split train question replaced by unified spend');
  assert.ok(surface.questions.spend, 'unified spend question must exist');
  assert.ok(surface.questions.plan, 'self-chosen strategic plan question must exist when heldSec >= 12');
  assert.ok(surface.questions.plan.criteria.plan_droidbay, 'plan allows saving for unowned droidbay');
  assert.equal(
    surface.questions.plan.criteria.plan_factory,
    undefined,
    'already-owned factory is not re-offered as save_for plan'
  );
  assert.equal((surface.state.activePlan as Record<string, unknown>).focus, 'save_for:factory');
  assert.equal((surface.state.activePlan as Record<string, unknown>).creditsProgress, '450/2200');
  assert.deepEqual((surface.state.ownBase as Record<string, unknown>).idleProduction, ['factory']);
  assert.equal((surface.state.ownStats as Record<string, unknown>).kills, 6);
  assert.ok(Array.isArray(surface.state.recentDecisions) && surface.state.recentDecisions.length === 1);
  assert.equal((surface.state.factionProfile as Record<string, unknown>).id, 'ironbloom');
  assert.ok(
    (surface.state.techProgression as Record<string, unknown>).lockedStructures,
    'techProgression previews locked tech'
  );
  assert.equal((surface.state.intel as Record<string, unknown>).exploredPct, 100);
  assert.equal((surface.state.intel as Record<string, unknown>).playersAlive, 3);
  assert.ok(
    (surface.state.ownBase as { groupStatus?: Record<string, unknown> }).groupStatus?.raiders,
    'rich groupStatus exposed'
  );
  assert.ok(
    surface.questions.group_raiders_order?.criteria.engage_near_transformer,
    'transformer EMP opportunity offered'
  );
  assert.ok(surface.questions.utility?.criteria.spring_sleeper, 'sleeper ambush trigger offered when enemy nearby');
  assert.ok(
    surface.questions.spend.criteria.save.includes('droidbay'),
    'save option lists unlocked unaffordable unowned targets'
  );
  assert.equal(
    surface.questions.spend.criteria.save.includes('factory'),
    false,
    'save does not bait saving for already-owned factory'
  );
  assert.ok(surface.questions.spend.criteria.train_droid, 'unit training competes directly in spend');
  assert.ok(surface.questions.spend.criteria.build_wall, 'placeable wall appears in spend');
  assert.ok(surface.questions.spend.criteria.build_relay_pylon, 'placeable relay_pylon appears in spend');
  assert.equal(
    surface.questions.spend.criteria.build_geotap,
    undefined,
    'unplaceable geotap (no in-reach vent) is omitted'
  );
  assert.equal(
    (surface.state.economy as Record<string, unknown>).pendingPower,
    100,
    'pendingPower reflects constructing Turbine Plant'
  );
  assert.equal((surface.state.ownBase as Record<string, unknown>).combatUnitCount, 1);
  assert.equal((surface.state.mapReach as Record<string, unknown>).outOfReachGeoVents, 1);
  assert.ok(surface.questions.utility?.criteria.pack_yard, 'pack_yard is offered when a completed Yard exists');
});

test('WebMCP broadcasts all timer-based victory countdowns, MCV expansion orders, and lost-Yard guard', async () => {
  const { buildDecisionOptions } = await import('../src/net/webmcp/decisionSurface.js');
  const { buildVictoryCountdowns } = await import('../src/net/webmcp/strategicContext.js');

  const simWithCountdowns = {
    time: 400,
    gameOver: false,
    teams: [
      { id: 0, name: 'Alpha', faction: 'ironbloom', allianceTeam: 1, defeated: false },
      { id: 1, name: 'Beta', faction: 'aurelia', allianceTeam: 2, defeated: false },
      { id: 2, name: 'Gamma', faction: 'chitin', allianceTeam: 3, defeated: false },
    ],
    isAllyTeam: (a: number, b: number) => a === b,
    isEnemyTeam: (a: number, b: number) => a !== b,
    buildings: [
      { id: 10, type: 'yard', team: 0, x: 80, z: 80, hp: 2000 },
      { id: 201, type: 'wonder', team: 1, x: 420, z: 410, hp: 5000, wonderStage: 3 },
      { id: 301, type: 'yard', team: 2, x: 440, z: 90, hp: 2500 },
    ],
    strategy: {
      wonderVictory: { active: true, team: 1, alliance: 2, buildingId: 201, timeLeft: 142.4, duration: 240 },
    },
    relics: {
      ascendance: { active: true, team: 2, alliance: 3, timeLeft: 215.0, duration: 300, totalCores: 5 },
      relics: [
        { id: 1, socketBuildingId: 301, socketTeam: 2, x: 440, z: 90, exposed: true },
        { id: 2, socketBuildingId: 301, socketTeam: 2, x: 440, z: 90, exposed: true },
      ],
    },
    worldMechanics: {
      sacredVictory: { active: true, team: 1, alliance: 2, timeLeft: 310.5, duration: 360 },
      sacredSites: [{ id: 1, owner: 1, x: 256, z: 256 }],
    },
  } as unknown as WebMcpSimLike;

  const countdowns = buildVictoryCountdowns(simWithCountdowns, 0, null);
  assert.equal(countdowns.length, 3, 'all 3 active countdowns broadcast');
  assert.equal(countdowns[0].kind, 'wonder_ascendance', 'sorted by most imminent timeLeftSec first');
  assert.equal(countdowns[0].relation, 'enemy');
  assert.deepEqual(countdowns[0].targetPos, { x: 420, z: 410 });
  assert.equal(countdowns[1].kind, 'relic_ascendance');
  assert.deepEqual(countdowns[1].targetPos, { x: 440, z: 90 });
  assert.equal(countdowns[2].kind, 'sacred_resonators');
  assert.deepEqual(countdowns[2].targetPos, { x: 256, z: 256 });

  const ownPerspective = buildVictoryCountdowns(simWithCountdowns, 1, null);
  const ownWonder = ownPerspective.find((c) => c.kind === 'wonder_ascendance');
  assert.equal(ownWonder?.relation, 'own');

  // Decision surface exposes victoryCountdowns + contest orders + dedicated mcv_order
  const surface = buildDecisionOptions({
    sim: simWithCountdowns,
    unitGroups: {},
    snapshot: {
      localTeam: 0,
      match: { tick: 2000, timeSec: 400, faction: 'ironbloom' },
      economy: {
        credits: 1200,
        alloy: 200,
        powerProduced: 200,
        powerConsumed: 100,
        popUsed: 4,
        popCap: 32,
        queueLengths: {},
      },
      mapSummary: { sizeWorld: 512, ownBase: { x: 80, z: 80 } },
      ownBuildings: [{ id: 10, type: 'yard', x: 80, z: 80, hp: 2000, maxHp: 2000, constructing: false }],
      ownUnits: [
        { id: 51, type: 'tank', x: 100, z: 100, hp: 400, maxHp: 400 },
        { id: 52, type: 'mcv', x: 90, z: 90, hp: 1000, maxHp: 1000 },
      ],
      visibleEnemies: { units: [], buildings: [] },
      objectives: {
        scrapFields: [{ id: 1, x: 260, z: 260 }],
      },
    },
    techOptions: { buildings: [], units: [], research: [] },
  });

  assert.ok(Array.isArray(surface.state.victoryCountdowns) && surface.state.victoryCountdowns.length === 3);
  assert.ok(
    surface.questions.unassigned_units_order?.criteria.contest_wonder_ascendance,
    'contest_wonder_ascendance order offered'
  );
  assert.deepEqual(surface.actions.unassigned_units_order?.contest_wonder_ascendance.args, {
    unitIds: [51],
    order: 'attackMove',
    x: 420,
    z: 410,
  });
  assert.ok(
    surface.questions.unassigned_units_order?.criteria.contest_relic_ascendance,
    'contest_relic_ascendance order offered'
  );
  assert.ok(
    surface.questions.unassigned_units_order?.criteria.contest_sacred_resonators,
    'contest_sacred_resonators order offered'
  );
  assert.ok(surface.questions.mcv_order?.criteria.deploy_mcv, 'mcv_order offers deploy_mcv');
  assert.ok(
    surface.questions.mcv_order?.criteria.move_mcv_scrap_expansion,
    'mcv_order offers driving to distant scrap expansion'
  );
  assert.ok(surface.questions.mcv_order?.criteria.move_mcv_se, 'mcv_order offers driving to expansion sector');

  // Rival standings report exposed socketedCores & Stage-3 Wonder without leaking hidden buildings
  const rivals = (
    surface.state.intel as { rivals: Array<{ team: number; socketedCores: number; wonderStage: number }> }
  ).rivals;
  assert.equal(rivals.find((r) => r.team === 2)?.socketedCores, 2);
  assert.equal(rivals.find((r) => r.team === 1)?.wonderStage, 3);

  // Lost-Yard guard: when no Yard and no MCV remain, hide impossible save_for:<building> plans
  const lostYardSurface = buildDecisionOptions({
    sim: null,
    unitGroups: {},
    activePlan: { focus: 'save_for:droidbay', setAtSec: 398, setAtTick: 1990 },
    snapshot: {
      localTeam: 0,
      match: { tick: 2000, timeSec: 400, faction: 'ironbloom' },
      economy: {
        credits: 300,
        alloy: 0,
        powerProduced: 100,
        powerConsumed: 50,
        popUsed: 0,
        popCap: 0,
        queueLengths: {},
      },
      mapSummary: { sizeWorld: 512, ownBase: { x: 80, z: 80 } },
      ownBuildings: [{ id: 11, type: 'factory', x: 96, z: 80, hp: 1200, maxHp: 1200, constructing: false }],
      ownUnits: [],
      visibleEnemies: { units: [], buildings: [] },
      objectives: {},
    },
    techOptions: {
      buildings: [{ id: 'droidbay', cost: 900, alloyCost: 0, prereqsMet: true, canQueue: false }],
      units: [{ id: 'mcv', cost: 1600, alloyCost: 200, role: 'builder', prereqsMet: true, canQueue: false }],
      research: [],
    },
  });

  assert.ok(lostYardSurface.questions.plan, 'invalidated save_for:droidbay plan immediately re-opens questions.plan');
  assert.equal(
    lostYardSurface.questions.plan?.criteria.plan_droidbay,
    undefined,
    'impossible building save_for is hidden without Yard/MCV'
  );
  assert.equal(
    lostYardSurface.questions.utility?.criteria.pack_yard,
    undefined,
    'pack_yard hidden when no Yard exists'
  );
});

test('WebMCP Phase 2: focus-fire, core intercept, retreat/repair, strike dodge, calldowns, power shed, garrisons, multi-base, crystals, and 6P diplomacy', async () => {
  const { buildDecisionOptions } = await import('../src/net/webmcp/decisionSurface.js');
  const { TILE_SIZE } = await import('../src/engine/math.js');

  const mapSize = 128;
  const crystals = new Float32Array(mapSize * mapSize);
  crystals[20 * mapSize + 22] = 150;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      crystals[(100 + dz) * mapSize + (100 + dx)] = 400;
    }
  }

  const simPhase2 = {
    time: 600,
    gameOver: false,
    map: { size: mapSize, width: mapSize, height: mapSize },
    crystals: { amount: crystals, size: mapSize },
    fog: {
      isExplored: (tx: number, tz: number) => tx < 64 && tz < 64,
      isVisible: (tx: number, tz: number) => tx < 64 && tz < 64,
    },
    teams: ['ironbloom', 'aurelia', 'chitin', 'cobalt'].map((faction, id) => ({
      id,
      name: `Team${id + 1}`,
      faction,
      allianceTeam: id + 1,
      isHuman: true,
      defeated: false,
    })),
    isAllyTeam: (a: number, b: number) => a === b,
    isEnemyTeam: (a: number, b: number) => a !== b,
    buildings: [
      { id: 1, type: 'yard', team: 0, x: 20 * TILE_SIZE, z: 20 * TILE_SIZE, hp: 2000 },
      { id: 2, type: 'yard', team: 0, x: 100 * TILE_SIZE, z: 100 * TILE_SIZE, hp: 2000 },
    ],
    strategy: {
      bounties: { 1: { total: 600, contributors: { 2: 600 } } },
      getDiplomacy: () => 'war',
    },
    relics: {
      getTeamBonuses: () => ({ coreCount: 2, dropBunkerUnlocked: true, dropBunkerCooldown: 0 }),
      relics: [{ id: 1, socketBuildingId: 500, socketTeam: 1, x: 400, z: 400, exposed: true }],
    },
    worldMechanics: {
      techLandmarks: [{ type: 'skydrop_pad', owner: 0 }],
      skyDropCooldowns: { 0: 0 },
    },
    doomsday: {
      getState: () => ({
        globalTelemetry: true,
        pendingStrikes: [{ id: 's1', team: 1, x: 26 * TILE_SIZE, z: 26 * TILE_SIZE, remaining: 4.5, radius: 8 }],
      }),
    },
  } as unknown as WebMcpSimLike;

  const surface = buildDecisionOptions({
    sim: simPhase2,
    unitGroups: {},
    snapshot: {
      localTeam: 0,
      match: { tick: 3000, timeSec: 600, faction: 'ironbloom' },
      economy: {
        credits: 1500,
        alloy: 300,
        powerProduced: 80,
        powerConsumed: 140,
        lowPower: true,
        popUsed: 10,
        popCap: 56,
        queueLengths: {},
      },
      mapSummary: { sizeWorld: mapSize * TILE_SIZE, ownBase: { x: 20 * TILE_SIZE, z: 20 * TILE_SIZE } },
      ownBuildings: [
        { id: 1, type: 'yard', x: 20 * TILE_SIZE, z: 20 * TILE_SIZE, hp: 2000, maxHp: 2000, constructing: false },
        { id: 2, type: 'yard', x: 100 * TILE_SIZE, z: 100 * TILE_SIZE, hp: 2000, maxHp: 2000, constructing: false },
        { id: 3, type: 'repairbay', x: 22 * TILE_SIZE, z: 20 * TILE_SIZE, hp: 1000, maxHp: 1000, constructing: false },
        {
          id: 4,
          type: 'radar',
          x: 18 * TILE_SIZE,
          z: 20 * TILE_SIZE,
          hp: 800,
          maxHp: 800,
          constructing: false,
          poweredOff: false,
        },
        { id: 5, type: 'factory', x: 24 * TILE_SIZE, z: 20 * TILE_SIZE, hp: 200, maxHp: 1200, constructing: false },
        { id: 6, type: 'power', x: 18 * TILE_SIZE, z: 22 * TILE_SIZE, hp: 200, maxHp: 800, constructing: true },
      ],
      ownUnits: [
        { id: 60, type: 'droid', x: 26 * TILE_SIZE, z: 26 * TILE_SIZE, hp: 40, maxHp: 100 },
        { id: 61, type: 'tank', x: 27 * TILE_SIZE, z: 26 * TILE_SIZE, hp: 120, maxHp: 400 },
      ],
      visibleEnemies: {
        units: [
          { id: 90, type: 'scout', team: 1, x: 35 * TILE_SIZE, z: 35 * TILE_SIZE },
          { id: 91, type: 'tank', team: 1, x: 40 * TILE_SIZE, z: 40 * TILE_SIZE },
        ],
        buildings: [
          { id: 95, type: 'wall', team: 1, x: 36 * TILE_SIZE, z: 36 * TILE_SIZE },
          { id: 96, type: 'wonder', team: 1, x: 41 * TILE_SIZE, z: 40 * TILE_SIZE, wonderStage: 2 },
        ],
      },
      objectives: {
        salvageNodes: [{ id: 1, owner: -1, x: 50 * TILE_SIZE, z: 50 * TILE_SIZE }],
        relics: [{ id: 3, state: 'carried', ownerTeam: 1, carrierId: 90, x: 35 * TILE_SIZE, z: 35 * TILE_SIZE }],
        garrisons: [
          { id: 70, type: 'fortified_ruin', x: 30 * TILE_SIZE, z: 30 * TILE_SIZE, owner: -1, occupants: 0 },
          { id: 71, type: 'fortified_ruin', x: 24 * TILE_SIZE, z: 24 * TILE_SIZE, owner: 0, occupants: 2 },
        ],
      },
    },
    techOptions: {
      buildings: [
        { id: 'refinery', cost: 1000, alloyCost: 0, prereqsMet: true, canQueue: true },
        { id: 'turret', cost: 400, alloyCost: 0, prereqsMet: true, canQueue: true },
      ],
      units: [],
      research: [],
      powers: [
        { id: 'recon_sweep', ready: true },
        { id: 'catalyst_strike', ready: true },
      ],
    },
  });

  assert.ok(
    surface.questions.unassigned_units_order?.criteria.intercept_core_carrier,
    'intercept_core_carrier offered'
  );
  assert.ok(
    surface.questions.unassigned_units_order?.criteria.focus_enemy_wonder,
    'focus_enemy_wonder offered over closer wall'
  );
  assert.ok(
    surface.questions.unassigned_units_order?.criteria.retreat_to_repair,
    'wounded squad offered retreat_to_repair'
  );
  assert.ok(
    surface.questions.unassigned_units_order?.criteria.dodge_incoming_strike,
    'squad inside strike blast offered dodge_incoming_strike'
  );
  assert.ok(
    surface.questions.utility?.criteria.power_recon_sweep.includes('unexplored'),
    'recon_sweep targets unexplored sector'
  );
  assert.ok(
    surface.questions.utility?.criteria.power_catalyst_strike.includes('wonder'),
    'catalyst_strike targets high-value wonder cluster'
  );
  assert.ok((surface.state.calldowns as Record<string, unknown>)?.dropBunker, 'dropBunker surfaced in state.calldowns');
  assert.ok(surface.questions.utility?.criteria.calldown_drop_bunker, 'calldown_drop_bunker offered when ready');
  assert.ok(surface.questions.utility?.criteria.calldown_drop_pod, 'calldown_drop_pod offered when ready');
  assert.ok(surface.questions.utility?.criteria.power_down_radar, 'power_down_radar offered during brownout');
  assert.ok(
    surface.questions.utility?.criteria.sell_damaged_building,
    'sell_damaged_building offered on <35% HP building'
  );
  assert.ok(
    surface.questions.utility?.criteria.cancel_construction,
    'cancel_construction offered on constructing building'
  );
  assert.ok(
    surface.questions.unassigned_units_order?.criteria.garrison_strongpoint,
    'garrison_strongpoint offered to infantry'
  );
  assert.ok(
    surface.questions.utility?.criteria.ungarrison_strongpoint,
    'ungarrison_strongpoint offered for occupied garrison'
  );
  assert.ok(surface.questions.utility?.criteria.set_rally_forward, 'set_rally_forward offered for factory');

  const ownBase = surface.state.ownBase as Record<string, unknown>;
  assert.equal(ownBase.sector, 'nw');
  assert.equal(ownBase.yardCount, 2);
  assert.equal(ownBase.nearbyCrystalRemaining, 150);
  assert.equal(ownBase.expansionCrystalRemaining, 10000);
  assert.ok(surface.questions.spend?.criteria.build_expansion_turret, 'multi-base expansion turret offered');
  assert.deepEqual(
    surface.actions.spend?.build_refinery?.args.near,
    { x: 100 * TILE_SIZE, z: 100 * TILE_SIZE },
    'refinery auto-anchors to richer crystal Yard'
  );
  assert.ok(Array.isArray(surface.state.bounties) && surface.state.bounties.length === 1);
  assert.ok(surface.questions.utility?.criteria.diplomacy_ceasefire_1, 'multi-rival diplomacy includes rival 1');
  assert.ok(surface.questions.utility?.criteria.diplomacy_ceasefire_2, 'multi-rival diplomacy includes rival 2');
  assert.ok(surface.questions.utility?.criteria.diplomacy_ceasefire_3, 'multi-rival diplomacy includes rival 3');
});

test('WebMCP counter stats, save_for:<unit> plans, Alloy gating, and 4-cardinal wallgate cap', async () => {
  const { buildDecisionOptions } = await import('../src/net/webmcp/decisionSurface.js');
  const { findValidBuildingPlacements } = await import('../src/net/webmcp/placementHelpers.js');
  const { TILE_SIZE } = await import('../src/engine/math.js');

  const yardCx = 50;
  const yardCz = 50;
  const wallgateSim = {
    map: { size: 128, width: 128, height: 128, geoVents: [] },
    fog: { isExplored: () => true, isVisible: () => true },
    buildings: [
      {
        id: 1,
        type: 'yard',
        team: 0,
        tx: yardCx - 1,
        tz: yardCz - 1,
        w: 3,
        h: 3,
        x: yardCx * TILE_SIZE,
        z: yardCz * TILE_SIZE,
        hp: 2000,
      },
      // Existing walls on ring 11 + 1 existing wallgate on the north cardinal entrance
      {
        id: 2,
        type: 'wall',
        team: 0,
        tx: yardCx + 5,
        tz: yardCz - 11,
        w: 1,
        h: 1,
        x: (yardCx + 5) * TILE_SIZE,
        z: (yardCz - 11) * TILE_SIZE,
        hp: 1200,
      },
      {
        id: 3,
        type: 'wallgate',
        team: 0,
        tx: yardCx,
        tz: yardCz - 11,
        w: 1,
        h: 1,
        x: yardCx * TILE_SIZE,
        z: (yardCz - 11) * TILE_SIZE,
        hp: 1050,
      },
    ],
    canPlaceBuilding: (_t: number, _type: string, tx: number, tz: number) => tx > 5 && tz > 5 && tx < 120 && tz < 120,
  } as unknown as WebMcpSimLike;

  const gateHits = findValidBuildingPlacements(wallgateSim, 0, 'wallgate', { maxResults: 12 });
  assert.ok(gateHits.length > 0, 'wallgate finds remaining cardinal entrances');
  for (const g of gateHits) {
    const isCardinal =
      (Math.abs(g.tx - yardCx) <= 1 && Math.abs(g.tz - yardCz) === 11) ||
      (Math.abs(g.tz - yardCz) <= 1 && Math.abs(g.tx - yardCx) === 11);
    assert.equal(isCardinal, true, 'wallgate auto-placement stays strictly on cardinal entrances');
    assert.ok(Math.hypot(g.tx - yardCx, g.tz - (yardCz - 11)) >= 5, 'does not stack second gate on north entrance');
  }

  const surface = buildDecisionOptions({
    sim: null,
    unitGroups: {},
    activePlan: { focus: 'save_for:tank', setAtSec: 100, setAtTick: 500 },
    snapshot: {
      localTeam: 0,
      match: { tick: 700, timeSec: 140, faction: 'ironbloom' },
      economy: {
        credits: 950,
        alloy: 90,
        powerProduced: 200,
        powerConsumed: 100,
        popUsed: 6,
        popCap: 32,
        marketPrice: 380,
        storageCap: 3000,
        alloyStorageCap: 800,
        queueLengths: {},
      },
      mapSummary: { sizeWorld: 512, ownBase: { x: 200, z: 200 } },
      ownBuildings: [
        { id: 1, type: 'yard', x: 200, z: 200, hp: 2000, maxHp: 2000, constructing: false },
        { id: 2, type: 'factory', x: 216, z: 200, hp: 1500, maxHp: 1500, constructing: false },
      ],
      ownUnits: [],
      visibleEnemies: { units: [], buildings: [] },
      objectives: {},
    },
    techOptions: {
      buildings: [{ id: 'repairbay', cost: 2500, alloyCost: 500, prereqsMet: true, canQueue: false }],
      units: [
        { id: 'droid', cost: 180, alloyCost: 0, prereqsMet: true, canQueue: true },
        { id: 'flamer', cost: 660, alloyCost: 140, prereqsMet: true, canQueue: false },
        { id: 'tank', cost: 820, alloyCost: 180, prereqsMet: true, canQueue: false },
        { id: 'empwalker', cost: 920, alloyCost: 240, prereqsMet: true, canQueue: false },
      ],
      research: [],
    },
  });

  assert.equal((surface.state.activePlan as Record<string, unknown>).creditsProgress, '950/820');
  assert.equal((surface.state.activePlan as Record<string, unknown>).alloyProgress, '90/180');
  assert.equal((surface.state.activePlan as Record<string, unknown>).affordableNow, false);
  assert.ok(
    surface.questions.spend?.criteria.save.includes('Active plan "save_for:tank"'),
    'spend.save echoes active unit plan'
  );
  assert.ok(
    surface.questions.spend?.criteria.save.includes('+60% vs droids'),
    'spend.save shows counter stats on unaffordable flamer'
  );
  assert.ok(surface.questions.spend?.criteria.train_droid.includes('310 HP'), 'train_droid shows factual combat stats');
  assert.ok(surface.questions.plan?.criteria.plan_unit_flamer, 'questions.plan allows save_for:flamer');
  assert.ok(surface.questions.plan?.criteria.plan_unit_empwalker, 'questions.plan allows save_for:empwalker');
  assert.ok(
    surface.questions.plan?.criteria.plan_repairbay?.includes('repair drones'),
    'plan_repairbay includes building description so models know what repairbay does before affording it'
  );
  const unaff = surface.state.unlockedButUnaffordable as Array<{ id: string; desc?: string }>;
  assert.ok(
    unaff.find((b) => b.id === 'repairbay')?.desc?.includes('repair drones'),
    'unlockedButUnaffordable includes building description'
  );
  assert.deepEqual((surface.state.economy as { alloyGatedUnits?: string[] }).alloyGatedUnits, [
    'flamer',
    'tank',
    'empwalker',
  ]);
  assert.ok(
    surface.questions.utility?.criteria.market_buy_alloy.includes('flamer, tank'),
    'Black Market notes Alloy-gated unlocked units'
  );
  assert.ok(
    Array.isArray(surface.state.unlockedUnits) && surface.state.unlockedUnits.length === 4,
    'state.unlockedUnits lists all unlocked combat units with stats'
  );

  // Hazard-only Vitrix corrosion must NOT trigger combat underAttack/defend_base; MCV stays trainable at popCap=0
  const hazardAndMcv = buildDecisionOptions({
    sim: null,
    unitGroups: {},
    snapshot: {
      localTeam: 0,
      match: { tick: 900, timeSec: 180, faction: 'glassbone' },
      economy: {
        credits: 2700,
        alloy: 700,
        powerProduced: 100,
        powerConsumed: 60,
        popUsed: 2,
        popCap: 0,
        queueLengths: {},
      },
      mapSummary: { sizeWorld: 512, ownBase: { x: 200, z: 200 } },
      ownBuildings: [{ id: 2, type: 'factory', x: 200, z: 200, hp: 1500, maxHp: 1500, constructing: false }],
      ownUnits: [{ id: 80, type: 'droid', x: 225, z: 200, hp: 120, maxHp: 145 }],
      visibleEnemies: { units: [], buildings: [] },
      underAttack: {
        active: true,
        buildings: [],
        units: [{ id: 80, type: 'droid', x: 225, z: 200, hp: 120, nearbyEnemyIds: [] }],
      },
      objectives: {},
    },
    techOptions: {
      buildings: [],
      units: [{ id: 'mcv', cost: 2600, alloyCost: 550, prereqsMet: true, canQueue: true }],
      research: [],
    },
  });

  assert.equal(
    (hazardAndMcv.state.threats as Record<string, unknown>).underAttack,
    false,
    'corrosion is not combat underAttack'
  );
  assert.equal((hazardAndMcv.state.threats as Record<string, unknown>).environmentalHazardDamage, true);
  assert.equal(
    hazardAndMcv.questions.unassigned_units_order?.criteria.defend_base,
    undefined,
    'must not march army into own crystal corrosion'
  );
  assert.ok(hazardAndMcv.questions.unassigned_units_order?.criteria.evacuate_hazard, 'offers evacuate_hazard instead');
  assert.ok(hazardAndMcv.questions.spend?.criteria.train_mcv, 'MCV remains trainable at popCap=0 to rebuild lost Yard');
});

test('all units, buildings, research, powers, yard tiers, landmarks, doctrines, and directives carry descriptions', () => {
  const checkRegistry = (label: string, entries: Array<[string, { desc?: string }]>) => {
    assert.ok(entries.length > 0, `${label} must be non-empty`);
    for (const [id, entry] of entries) {
      assert.ok(
        typeof entry?.desc === 'string' && entry.desc.trim().length >= 12,
        `${label}.${id} must have a descriptive desc string`
      );
    }
  };
  checkRegistry('UNITS', Object.entries(UNITS));
  checkRegistry('BUILDINGS', Object.entries(BUILDINGS));
  checkRegistry('RESEARCH', Object.entries(RESEARCH));
  checkRegistry('POWERS', Object.entries(POWERS));
  checkRegistry('YARD_TIERS', Object.entries(YARD_TIERS));
  checkRegistry('TECH_LANDMARKS', Object.entries(TECH_LANDMARKS));
  checkRegistry(
    'RELIC_TIERS',
    RELIC_TIERS.map((r) => [r.id, r])
  );
  checkRegistry('DOCTRINES', Object.entries(DOCTRINES));
  checkRegistry('DIRECTIVES', Object.entries(DIRECTIVES));

  const surface = buildDecisionOptions({
    sim: null,
    unitGroups: {},
    snapshot: {
      localTeam: 0,
      match: { tick: 600, timeSec: 120, faction: 'ironbloom' },
      economy: {
        credits: 4000,
        alloy: 2000,
        powerProduced: 200,
        powerConsumed: 80,
        popUsed: 8,
        popCap: 32,
        queueLengths: {},
      },
      mapSummary: { sizeWorld: 512, ownBase: { x: 180, z: 180 } },
      ownBuildings: [
        { id: 1, type: 'yard', x: 180, z: 180, hp: 3000, maxHp: 3000, constructing: false },
        { id: 2, type: 'tech', x: 196, z: 180, hp: 1400, maxHp: 1400, constructing: false },
      ],
      ownUnits: [{ id: 10, type: 'engineer', x: 185, z: 185, hp: 100, maxHp: 100 }],
      visibleEnemies: { units: [{ id: 90, type: 'tank', team: 1, x: 300, z: 300 }], buildings: [] },
      underAttack: { active: false },
      objectives: {
        techLandmarks: [{ id: 'lm1', type: 'nano_gantry', owner: -1, x: 250, z: 250 }],
      },
    },
    techOptions: {
      yardUpgrade: {
        buildingId: 1,
        currentTier: 1,
        nextTier: 2,
        nextTierName: YARD_TIERS[2].name,
        desc: YARD_TIERS[2].desc,
        cost: 800,
        alloyCost: 250,
        popCapAfter: 56,
        upgrading: false,
        canUpgrade: true,
      },
      buildings: [
        { id: 'repairbay', cost: 700, alloyCost: 140, prereqsMet: true, canQueue: true },
        { id: 'aegis_dome', cost: 1300, alloyCost: 280, prereqsMet: false, missingPrereqs: ['radar'], canQueue: false },
      ],
      units: [
        { id: 'tank', cost: 750, alloyCost: 180, prereqsMet: true, canQueue: true },
        { id: 'railgun', cost: 1600, alloyCost: 500, prereqsMet: false, missingPrereqs: ['tech'], canQueue: false },
      ],
      research: [{ id: 'upg_armor_hp', cost: 650, alloyCost: 100, prereqsMet: true, completed: false, canQueue: true }],
      powers: [{ id: 'catalyst_strike', ready: true }],
      doctrines: {
        activeId: null,
        options: [
          {
            id: 'ironbloom_bastion',
            branch: 'defense',
            name: DOCTRINES.ironbloom_bastion.name,
            desc: DOCTRINES.ironbloom_bastion.desc,
          },
        ],
      },
      directives: {
        activeId: null,
        cooldownTimer: 0,
        options: [
          {
            id: 'martial_overdrive',
            name: DIRECTIVES.martial_overdrive.name,
            desc: DIRECTIVES.martial_overdrive.desc,
            unlocked: true,
          },
        ],
      },
    },
  });

  const techProg = surface.state.techProgression as {
    lockedStructures?: Array<{ id: string; desc: string }>;
    lockedUnits?: Array<{ id: string; desc: string }>;
    upcomingResearch?: Array<{ id: string; desc: string }>;
  };
  assert.ok(
    techProg.lockedStructures?.some((b) => b.id === 'aegis_dome' && b.desc.includes('hexagonal energy shield'))
  );
  assert.ok(techProg.lockedUnits?.some((u) => u.id === 'railgun' && u.desc.includes('maglev railgun')));
  assert.ok(techProg.upcomingResearch?.some((r) => r.id === 'upg_armor_hp' && r.desc.includes('+20% maximum HP')));
  assert.ok(
    surface.questions.spend?.criteria.build_repairbay?.includes('repair vehicles, walls, and structures'),
    'build_repairbay carries full untruncated description'
  );
  assert.ok(
    surface.questions.spend?.criteria.upgrade_yard?.includes('+15% Yard HP'),
    'upgrade_yard carries Yard tier description'
  );
  assert.ok(
    surface.questions.strategy?.criteria.doc_ironbloom_bastion?.includes('+18% armor'),
    'doctrine choice carries effect description'
  );
  assert.ok(
    surface.questions.strategy?.criteria.dir_martial_overdrive?.includes('+20% unit speed'),
    'directive choice carries effect description'
  );
  assert.ok(
    surface.questions.utility?.criteria.power_catalyst_strike?.includes('800 AoE damage'),
    'commander power choice carries effect description'
  );
  assert.ok(
    surface.questions.engineer_order?.criteria.capture_landmark?.includes('Restores +2.5 HP/s'),
    'capture_landmark carries Tech Landmark effect description'
  );
});

test('decisionSurface gates advance_wonder on cost, exposes defense combat profiles, and issue_unit_order supports string targetId + stale-target fallback', async () => {
  const unaffordableWonder = buildDecisionOptions({
    sim: null,
    unitGroups: {},
    snapshot: {
      localTeam: 0,
      match: { tick: 600, timeSec: 120, faction: 'ironbloom' },
      economy: { credits: 500, alloy: 200, powerProduced: 200, powerConsumed: 80, popUsed: 8, popCap: 32 },
      mapSummary: { sizeWorld: 512, ownBase: { x: 180, z: 180 } },
      ownBuildings: [
        { id: 1, type: 'yard', x: 180, z: 180, hp: 3000, maxHp: 3000, constructing: false },
        { id: 5, type: 'wonder', x: 196, z: 180, hp: 4000, maxHp: 4000, constructing: false, wonderStage: 1 },
      ],
      ownUnits: [],
      visibleEnemies: { units: [], buildings: [] },
      underAttack: { active: false },
      objectives: {},
    },
    techOptions: {
      buildings: [
        { id: 'turret', cost: 400, alloyCost: 0, prereqsMet: true, canQueue: true },
        { id: 'obelisk', cost: 1300, alloyCost: 260, prereqsMet: true, canQueue: true },
      ],
      units: [],
      research: [],
    },
  });
  assert.equal(
    unaffordableWonder.questions.strategy?.criteria.advance_wonder,
    undefined,
    'advance_wonder must not be offered when player cannot afford Stage 2'
  );
  assert.ok(
    unaffordableWonder.questions.spend?.criteria.save?.includes('wonder_stage_2'),
    'save choice surfaces Wonder stage cost while saving'
  );
  assert.ok(
    unaffordableWonder.questions.spend?.criteria.build_obelisk?.includes('dmg') &&
      unaffordableWonder.questions.spend?.criteria.build_turret?.includes('pwr'),
    'defensive buildings display HP/DMG/power stats'
  );

  // Verify issue_unit_order accepts prefixed string targetId (neutral vault) and falls back on vanished target with coords
  const sim = new Simulation({ mapId: 'quadrant_megaplex', seed: 4242, enableAI: false });
  const ownDroid = sim.spawnUnit(0, 'droid', 160, 160);
  assert.ok(ownDroid);
  const bridge = new WebMcpBridge({ getSim: () => sim as unknown as WebMcpSimLike, getLocalTeam: () => 0 });

  // Stale/vanished targetId WITHOUT coords still fails FoW-safely
  const noCoordsRes = (await bridge.invokeTool('issue_unit_order', {
    unitIds: [ownDroid.id],
    order: 'attackTarget',
    targetId: 999999,
  })) as { ok: boolean };
  assert.equal(noCoordsRes.ok, false, 'vanished target without fallback coords returns ok:false');

  // Stale/vanished targetId WITH fallback coords gracefully falls back to attackMove
  const fallbackRes = (await bridge.invokeTool('issue_unit_order', {
    unitIds: [ownDroid.id],
    order: 'attackTarget',
    targetId: 999999,
    x: 180,
    z: 180,
  })) as { ok: boolean };
  assert.equal(fallbackRes.ok, true, 'vanished target with fallback coords falls back to attackMove');

  // Prefixed string targetId ("neutral:<id>") on a visible Data Vault succeeds
  const vault = (sim.caches as { neutralEntities?: Array<{ id: number; x: number; z: number; hp: number }> } | null)
    ?.neutralEntities?.[0];
  if (vault && vault.hp > 0) {
    const scoutNearVault = sim.spawnUnit(0, 'droid', vault.x + 2, vault.z + 2);
    assert.ok(scoutNearVault);
    sim.step(1 / 20);
    const vaultRes = (await bridge.invokeTool('issue_unit_order', {
      unitIds: [scoutNearVault.id],
      order: 'attackTarget',
      targetId: `neutral:${vault.id}`,
    })) as { ok: boolean };
    assert.equal(vaultRes.ok, true, 'visible neutral vault accepts prefixed string targetId');
  }
});

test('decisionSurface gates Drop-Bunker to Ironbloom, checks multi-pop popCost, uses sell_building for cancel_construction, gates powered-off powers, and halts defeated teams', async () => {
  // 1. Non-Ironbloom faction with 2 cores must NOT receive calldown_drop_bunker
  const aureliaSim = {
    time: 300,
    gameOver: false,
    teams: [{ id: 0, faction: 'aurelia', defeated: false }],
    relics: { getTeamBonuses: () => ({ coreCount: 2, apex: true, dropBunkerCooldown: 0 }) },
  } as unknown as WebMcpSimLike;
  const aureliaSurface = buildDecisionOptions({
    sim: aureliaSim,
    unitGroups: {},
    snapshot: {
      localTeam: 0,
      match: { tick: 1000, timeSec: 300, faction: 'aurelia' },
      economy: { credits: 2000, alloy: 1000, powerProduced: 200, powerConsumed: 100, popUsed: 55, popCap: 56 },
      mapSummary: { sizeWorld: 512, ownBase: { x: 200, z: 200 } },
      ownBuildings: [
        { id: 1, type: 'yard', x: 200, z: 200, hp: 3000, maxHp: 3000, constructing: false },
        { id: 9, type: 'radar', x: 210, z: 200, hp: 300, maxHp: 800, constructing: true },
      ],
      ownUnits: [],
      visibleEnemies: { units: [], buildings: [] },
      underAttack: { active: false },
      objectives: {},
    },
    techOptions: {
      buildings: [],
      units: [
        { id: 'droid', cost: 120, alloyCost: 0, prereqsMet: true, canQueue: true },
        { id: 'flamer', cost: 600, alloyCost: 140, prereqsMet: true, canQueue: true },
        { id: 'siege', cost: 1350, alloyCost: 380, prereqsMet: true, canQueue: true },
      ],
      research: [],
    },
  });
  assert.equal(
    aureliaSurface.questions.utility?.criteria.calldown_drop_bunker,
    undefined,
    'non-Ironbloom faction with 2 cores must not be offered Drop-Bunker'
  );
  assert.ok(aureliaSurface.questions.spend?.criteria.train_droid, '1-pop droid still fits at 55/56 pop');
  assert.equal(
    aureliaSurface.questions.spend?.criteria.train_flamer,
    undefined,
    '2-pop flamer must be excluded at 55/56 pop'
  );
  assert.equal(
    aureliaSurface.questions.spend?.criteria.train_siege,
    undefined,
    '4-pop siege must be excluded at 55/56 pop'
  );
  assert.equal(
    aureliaSurface.actions.utility?.cancel_construction?.tool,
    'sell_building',
    'cancel_construction invokes sell_building on in-progress structure'
  );

  // 2. Defeated team returns empty questions and state.defeated = true
  const defeatedSim = {
    time: 400,
    gameOver: false,
    teams: [{ id: 0, faction: 'glassbone', defeated: true }],
  } as unknown as WebMcpSimLike;
  const defeatedSurface = buildDecisionOptions({
    sim: defeatedSim,
    unitGroups: {},
    snapshot: {
      localTeam: 0,
      match: { tick: 2000, timeSec: 400, faction: 'glassbone' },
      economy: { credits: 900, alloy: 500, popUsed: 0, popCap: 0 },
      ownBuildings: [{ id: 99, type: 'wall', x: 100, z: 100, hp: 500, maxHp: 500, constructing: false }],
      ownUnits: [],
    },
    techOptions: { buildings: [], units: [], research: [] },
  });
  assert.equal((defeatedSurface.state as { defeated?: boolean }).defeated, true);
  assert.equal(defeatedSurface.questionCount, 0, 'defeated team receives zero decision questions');

  // 3. Powered-off Radar suppresses recon_sweep.ready in get_tech_and_build_options
  const sim = new Simulation({ mapId: 'quadrant_megaplex', seed: 5151, enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  const radar = {
    ...yard,
    id: 7777,
    type: 'radar',
    buildProgress: 1,
    constructing: false,
    poweredOff: true,
  };
  sim.buildings.push(radar);
  const bridge = new WebMcpBridge({ getSim: () => sim as unknown as WebMcpSimLike, getLocalTeam: () => 0 });
  const techOff = (await bridge.invokeTool('get_tech_and_build_options', { kind: 'powers' })) as {
    powers: Array<{ id: string; ready: boolean }>;
  };
  assert.equal(
    techOff.powers.find((p) => p.id === 'recon_sweep')?.ready,
    false,
    'powered-off Radar must not report recon_sweep as ready'
  );
  radar.poweredOff = false;
  const techOn = (await bridge.invokeTool('get_tech_and_build_options', { kind: 'powers' })) as {
    powers: Array<{ id: string; ready: boolean }>;
  };
  assert.equal(
    techOn.powers.find((p) => p.id === 'recon_sweep')?.ready,
    true,
    'powered-on Radar reports recon_sweep as ready'
  );
});

test('mutators.wonders=false disables building Wonders completely, and yardUpgrade uses raw YARD_TIERS costs for discounted factions', async () => {
  const sim = new Simulation({
    mapId: 'quadrant_megaplex',
    seed: 6262,
    enableAI: false,
    factions: ['chitin', 'ironbloom'],
    mutators: { wonders: false, relics: false, relicVictory: false, sacredVictory: false, diplomacy: false },
  });
  const ts = sim.teams[0];
  ts.credits = 2900; // Below raw YARD_TIERS[4] (3200 cr) but above Chitin's 0.88x discounted cost
  ts.alloy = 2000;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  yard.yardTier = 3;

  const bridge = new WebMcpBridge({ getSim: () => sim as unknown as WebMcpSimLike, getLocalTeam: () => 0 });
  const techOpts = (await bridge.invokeTool('get_tech_and_build_options', {})) as {
    buildings: Array<{ id: string }>;
    yardUpgrade: { cost: number; alloyCost: number; canUpgrade: boolean };
  };
  assert.equal(
    techOpts.buildings.some((b) => b.id === 'wonder'),
    false,
    'wonder must be omitted from build options when mutators.wonders is false'
  );
  assert.equal(techOpts.yardUpgrade.cost, YARD_TIERS[4].cost, 'yardUpgrade reports raw YARD_TIERS credit cost');
  assert.equal(
    techOpts.yardUpgrade.canUpgrade,
    false,
    'Chitin with 2900 cr cannot upgrade to Tier 4 (3200 cr raw) and must not get canUpgrade=true'
  );

  // Direct placement of Wonder is rejected by sim when mutators.wonders === false
  ts.credits = 20000;
  ts.alloy = 10000;
  assert.equal(
    sim.placeBuilding(0, 'wonder', yard.tx + 4, yard.tz + 4),
    null,
    'placeBuilding refuses wonder when mutators.wonders is false'
  );

  const dec = (await bridge.invokeTool('get_decision_options', {})) as {
    state: { rules: { victoryConditions: string } };
  };
  assert.ok(
    dec.state.rules.victoryConditions.includes('Pure elimination'),
    'victoryConditions reflects pure elimination when wonders/relics/sacred are disabled'
  );
});
