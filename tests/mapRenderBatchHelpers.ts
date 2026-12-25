import assert from 'node:assert/strict';
import { TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { generateMap, generateProceduralMap } from '../src/game/mapGen.js';
import { SKYLINE_SIGN_PROP_TYPES } from '../src/game/map/constants.js';
import { getSceneKitById } from '../src/game/map/sceneKits/index.js';
import type { SceneKit } from '../src/game/map/sceneKits/types.js';
import { NetSession, type NetSessionOptions } from '../src/net/netSync.js';
import { createFakeElement, type FakeElement } from './testDom.js';

export type GeneratedMap = ReturnType<typeof generateMap>;

/** Two standard procedural maps used across network/scene test suites. */
export function generateStandardProceduralSamplePair(): GeneratedMap[] {
  return [
    generateProceduralMap({ players: 2, theme: 'megacity', waterLevel: 'rivers', seed: 1001 }),
    generateProceduralMap({ players: 4, theme: 'wasteland', waterLevel: 'dry', seed: 3002 }),
  ];
}

/** Skyline sign tiles of lit scene sites that are not abandoned, overgrown or ruined (the audit's rule). */
export function startViewSignTiles(map: GeneratedMap): Array<{ tx: number; tz: number }> {
  const ids = new Set<number>();
  for (const site of map.sceneSites || []) {
    if (site.rule || site.hazardKind) continue;
    if (site.state === 'abandoned' || site.state === 'overgrown' || site.state === 'ruined') continue;
    if ((getSceneKitById(site.kitId)?.lights.length ?? 0) === 0) continue;
    for (const id of site.propIds) ids.add(id);
  }
  return map.props
    .filter((p) => p.id !== undefined && ids.has(p.id) && SKYLINE_SIGN_PROP_TYPES.has(p.type))
    .map((p) => ({ tx: Math.floor(p.x / TILE_SIZE), tz: Math.floor(p.z / TILE_SIZE) }));
}

/** Build a valid minimal SceneKit fixture for sceneComposer & theme unit tests. */
export function makeTestSceneKit(overrides: Partial<SceneKit> & Pick<SceneKit, 'id' | 'name'>): SceneKit {
  return {
    zones: ['industrial_fringe', 'scrap_wastes', 'open_flats', 'energy_belt', 'border', 'waterfront', 'market_fringe'],
    tier: 'minor',
    site: {
      want: [['flat', 2]],
      veto: ['spawnZone', 'resourceKeepout'],
      spacing: 20,
      footprint: [3, 3],
    },
    access: 'none',
    nucleus: { propType: 'supplyHelipad', dx: 0, dz: 0, surface: 'land', blocksPath: false },
    satellites: [],
    ground: { padRadius: 0, padBiome: 'none' },
    needs: [],
    lights: [],
    emitters: [],
    signs: [],
    states: ['intact'],
    blocking: 'none',
    maxCount: 1,
    ...overrides,
  };
}

/** Build a scene kit with a utility feed requirement plus light/emitter/sign to test abandoned degradation. */
export function makeUtilityNeedSceneKit(
  id: string,
  name: string,
  need: 'power' | 'pipeline',
  lightColor: string,
  satellites: SceneKit['satellites'] = []
): SceneKit {
  return makeTestSceneKit({
    id,
    name,
    satellites,
    needs: [need],
    lights: [{ dx: 0, dz: 1, color: lightColor, radius: 8, intensity: 0.9, dynamic: true }],
    emitters: [{ dx: 0, dz: 0, kind: 'steam', intensity: 0.8 }],
    signs: [{ dx: 1, dz: 0, propType: 'cantileverSignMast' }],
    states: ['intact', 'abandoned'],
  });
}

/** Create an app/body/document mock compatible with createMatchIntroOverlay. */
export function createIntroOverlayDomHost(): {
  bodyEl: FakeElement;
  appEl: FakeElement;
  mockDoc: {
    body: FakeElement;
    createElement(tag: string): FakeElement;
    getElementById(id: string): FakeElement | null;
  };
} {
  const makeEl = (tag: string): FakeElement => {
    const el = createFakeElement(tag);
    el.offsetWidth = 1280;
    el.removeChild = (child: FakeElement) => {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    };
    return el;
  };
  const bodyEl = makeEl('body');
  const appEl = makeEl('div');
  appEl.id = 'app';
  const mockDoc = {
    body: bodyEl,
    createElement: (tag: string) => makeEl(tag),
    getElementById: (id: string) => (id === 'app' ? appEl : null),
  };
  appEl.ownerDocument = mockDoc;
  return { bodyEl, appEl, mockDoc };
}

export interface IntroWireMessage {
  from: string;
  to: string;
  msg: Record<string, unknown>;
}

export interface IntroMultiplayerMesh {
  hostNet: NetSession;
  addGuest(peerId: string, callsign?: string): NetSession;
  wireMessages: IntroWireMessage[];
  peers: Map<string, { peerId: string; callsign: string }>;
  setFailGuestSends(fail: boolean): void;
}

/** Shared in-memory Host + N Guests NetSession mesh for match-intro sync tests. */
export function createIntroMultiplayerMesh(
  opts: { introTimeoutMs?: number; roomCode?: string; playerCount?: number; rttMs?: number } = {}
): IntroMultiplayerMesh {
  const { introTimeoutMs = 5000, roomCode = 'MALF-SYNC', playerCount = 3, rttMs = 8 } = opts;
  const peers = new Map<string, { peerId: string; callsign: string }>();
  const guests = new Map<string, NetSession>();
  const wireMessages: IntroWireMessage[] = [];
  let failGuestSends = false;
  let hostNet!: NetSession;

  const hostRoom = {
    localPeerId: 'host-1',
    peers,
    getPeers: () => [...peers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => rttMs,
    close() {},
    send(peerId: string, msg: Record<string, unknown>) {
      wireMessages.push({ from: 'host-1', to: peerId, msg });
      const g = guests.get(peerId);
      if (g) g.room.onMessage?.('host-1', msg);
    },
    broadcast(msg: Record<string, unknown>) {
      wireMessages.push({ from: 'host-1', to: '*', msg });
      for (const g of guests.values()) g.room.onMessage?.('host-1', msg);
      return guests.size;
    },
    sendToHost() {
      return false;
    },
  };

  hostNet = new NetSession({
    room: hostRoom as unknown as NonNullable<NetSessionOptions['room']>,
    callsign: 'Host',
    introTimeoutMs,
  });
  hostNet.role = 'host';
  hostNet.localTeam = 0;
  hostNet.roomCode = roomCode;
  hostNet._peerToSlot.set('host-1', 0);
  hostNet.lobbyState = hostNet._buildInitialLobbyState({ playerCount });

  const addGuest = (peerId: string, callsign = peerId): NetSession => {
    const gRoom: {
      localPeerId: string;
      peers: Map<string, unknown>;
      getPeers(): Array<{ peerId: string; callsign: string }>;
      getStatus(): { state: string };
      getRttMs(): number;
      close(): void;
      send(): void;
      broadcast(): void;
      sendToHost(msg: Record<string, unknown>): boolean;
      onPeerJoined?: (info: { peerId: string }) => void;
    } = {
      localPeerId: peerId,
      peers: new Map(),
      getPeers: () => [{ peerId: 'host-1', callsign: 'Host' }],
      getStatus: () => ({ state: 'connected' }),
      getRttMs: () => rttMs,
      close() {},
      send() {},
      broadcast() {},
      sendToHost(msg: Record<string, unknown>) {
        if (failGuestSends) return false;
        wireMessages.push({ from: peerId, to: 'host-1', msg });
        hostNet.room.onMessage?.(peerId, msg);
        return true;
      },
    };
    const gNet = new NetSession({
      room: gRoom as unknown as NonNullable<NetSessionOptions['room']>,
      callsign,
      introTimeoutMs,
    });
    gNet.role = 'guest';
    gNet.roomCode = roomCode;
    guests.set(peerId, gNet);
    peers.set(peerId, { peerId, callsign });
    gRoom.onPeerJoined?.({ peerId: 'host-1' });
    return gNet;
  };

  return {
    hostNet,
    addGuest,
    wireMessages,
    peers,
    setFailGuestSends: (fail: boolean) => {
      failGuestSends = fail;
    },
  };
}

/** Assert a camera-path sample keeps fixed 48° pitch, stays in world bounds, and stays on the player side. */
export function assertIntroSampleOnPlayerSide(
  sample: { x: number; z: number; pitchDeg: number },
  spawnWorld: { x: number; z: number },
  enemySpawns: ReadonlyArray<{ x: number; z: number }>,
  label: string,
  minEnemyDist = 0
): void {
  assert.equal(sample.pitchDeg, 48);
  assert.ok(sample.x >= 0 && sample.x <= WORLD_SIZE);
  assert.ok(sample.z >= 0 && sample.z <= WORLD_SIZE);
  const dPlayer = Math.hypot(sample.x - spawnWorld.x, sample.z - spawnWorld.z);
  for (const enemy of enemySpawns) {
    const dEnemy = Math.hypot(sample.x - enemy.x, sample.z - enemy.z);
    assert.ok(
      dPlayer <= dEnemy,
      `${label}: intro path crossed onto enemy side (dPlayer=${dPlayer.toFixed(1)}, dEnemy=${dEnemy.toFixed(1)})`
    );
    if (minEnemyDist > 0) {
      assert.ok(dEnemy >= minEnemyDist, `${label}: intro path approached enemy base (dEnemy=${dEnemy.toFixed(1)})`);
    }
  }
}

export interface SignagePaintEventLike {
  changedElements?: unknown[];
}

export interface SignageFakeElement {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  dataset: Record<string, string>;
  children: SignageFakeElement[];
  parentNode: SignageFakeElement | null;
  width: number;
  height: number;
  style: Record<string, string> & { setProperty: (prop: string, val: string) => void };
  setAttribute: (k: string, v: unknown) => void;
  getAttribute: (k: string) => string | null;
  appendChild: (child: SignageFakeElement) => SignageFakeElement;
  removeChild: (child: SignageFakeElement) => SignageFakeElement;
  addEventListener: (type: string, fn: (ev: SignagePaintEventLike) => void) => void;
  removeEventListener: (type: string, fn: (ev: SignagePaintEventLike) => void) => void;
  dispatch: (type: string, ev?: SignagePaintEventLike) => void;
  dispatchPaint: (ev?: SignagePaintEventLike) => void;
  getContext: () => CanvasRenderingContext2D;
  requestPaint?: () => void;
}

export interface SignageFakeDocument {
  head: SignageFakeElement;
  getElementById: (id: string) => SignageFakeElement | null;
  createElement: (tag: string) => SignageFakeElement;
  createElementNS: (_ns: string, tag: string) => SignageFakeElement;
}

/** Shared fake DOM + Canvas2D + OffscreenCanvas host for HTML-in-Canvas signage & wayfinding tests. */
export function createSignageDomHost(): {
  document: SignageFakeDocument;
  makeEl: (tag: string) => SignageFakeElement;
  ctx2d: CanvasRenderingContext2D & { texts: string[] };
  texts: string[];
  OffscreenCanvasClass: typeof OffscreenCanvas;
} {
  const texts: string[] = [];
  const ctx2d = new Proxy(
    { texts },
    {
      get(t, prop) {
        if (prop === 'texts') return t.texts;
        if (prop === 'fillText') return (text: unknown) => t.texts.push(String(text));
        if (prop === 'measureText') return (s: unknown) => ({ width: String(s || '').length * 8 });
        return () => {};
      },
      set() {
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D & { texts: string[] };

  const makeEl = (tag: string): SignageFakeElement => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(ev: SignagePaintEventLike) => void>>();
    const children: SignageFakeElement[] = [];
    const styleProps: Record<string, string> = {};
    const style = new Proxy(styleProps, {
      set(t, k, v) {
        if (typeof k === 'string') t[k] = String(v);
        return true;
      },
      get(t, k) {
        if (k === 'setProperty') {
          return (prop: string, val: string) => {
            t[prop] = val;
          };
        }
        return typeof k === 'string' ? (t[k] ?? '') : undefined;
      },
    }) as Record<string, string> & { setProperty: (prop: string, val: string) => void };

    const el: SignageFakeElement = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      dataset: {},
      children,
      parentNode: null,
      width: 0,
      height: 0,
      style,
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      appendChild(child) {
        child.parentNode = el;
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
        const arr = listeners.get(type);
        if (arr) arr.push(fn);
        else listeners.set(type, [fn]);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatch(type, ev = {}) {
        for (const fn of listeners.get(type) || []) fn(ev);
      },
      dispatchPaint(ev = {}) {
        el.dispatch('paint', ev);
      },
      getContext: () => ctx2d,
    };
    return el;
  };

  const head = makeEl('head');
  const ids = new Map<string, SignageFakeElement>();
  const document: SignageFakeDocument = {
    head,
    getElementById: (id) => ids.get(id) ?? null,
    createElement: (tag) => {
      const el = makeEl(tag);
      let idVal = '';
      Object.defineProperty(el, 'id', {
        get: () => idVal,
        set: (v: string) => {
          idVal = v;
          if (v) ids.set(v, el);
        },
      });
      return el;
    },
    createElementNS: (_ns, tag) => makeEl(tag),
  };

  class MockOffscreenCanvas {
    width: number;
    height: number;
    constructor(w = 0, h = 0) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return ctx2d;
    }
  }

  return {
    document,
    makeEl,
    ctx2d,
    texts,
    OffscreenCanvasClass: MockOffscreenCanvas as unknown as typeof OffscreenCanvas,
  };
}

export interface SignageMockGl extends WebGL2RenderingContext {
  texElementCalls: unknown[][];
  texSubImageCalls: unknown[][];
  mipmapCount: number;
  texElementSubImage2D?: (...args: unknown[]) => void;
}

/** Shared WebGL2 texture mock for HtmlSignageAtlas and WayfindingAtlas tests. */
export function createSignageMockGl(
  options: {
    withElementUpload?: boolean;
    throwOnElementUpload?: boolean;
    onTexSubImage?: (...args: unknown[]) => void;
    onTexElementSubImage?: (...args: unknown[]) => void;
  } = {}
): SignageMockGl {
  const { withElementUpload = false, throwOnElementUpload = false, onTexSubImage, onTexElementSubImage } = options;
  const texElementCalls: unknown[][] = [];
  const texSubImageCalls: unknown[][] = [];
  const gl: Record<string, unknown> = {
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
    UNPACK_ALIGNMENT: 0x0cf5,
    MAX_TEXTURE_SIZE: 0x0d33,
    _caps: { maxTextureSize: 4096 },
    mipmapCount: 0,
    texElementCalls,
    texSubImageCalls,
    getParameter: (p: number) => (p === 0x0d33 ? 4096 : null),
    getExtension: () => null,
    isContextLost: () => false,
    createTexture: () => ({ id: 'tex' }),
    deleteTexture() {},
    bindTexture() {},
    texParameteri() {},
    texParameterf() {},
    pixelStorei() {},
    texImage2D() {},
    generateMipmap() {
      gl.mipmapCount = (gl.mipmapCount as number) + 1;
    },
    texSubImage2D(...args: unknown[]) {
      texSubImageCalls.push(args);
      onTexSubImage?.(...args);
    },
  };
  if (withElementUpload) {
    gl.texElementSubImage2D = (...args: unknown[]) => {
      texElementCalls.push(args);
      onTexElementSubImage?.(...args);
      if (throwOnElementUpload) throw new Error('Simulated runtime texElementSubImage2D failure');
    };
  }
  return gl as unknown as SignageMockGl;
}

/** Shared Proxy WebGL2 stub for Canvas2D signage & SignagePass tests. */
export function createProxySignageGl(options: { omitCreateTexture?: boolean } = {}): WebGL2RenderingContext {
  const base: Record<string, unknown> = options.omitCreateTexture
    ? {}
    : { _caps: { maxTextureSize: 4096 }, getExtension: () => null, isContextLost: () => false };
  return new Proxy(base, {
    get(target, prop) {
      if (options.omitCreateTexture && prop === 'createTexture') return undefined;
      if (typeof prop === 'string' && prop in target) return target[prop];
      if (typeof prop === 'string' && /^[A-Z_0-9]+$/.test(prop)) return 1;
      return () => ({});
    },
  }) as unknown as WebGL2RenderingContext;
}

export interface VerifyShaderSingleResult {
  ok: boolean;
  errors: string[];
}

export interface VerifyShadersModule {
  compileAllShaders: () => Promise<{
    ok: boolean;
    count: number;
    elapsedMs: number;
    errors: Array<{ file: string; log: string }>;
  }>;
  compileShader: (opts: { name: string; source: string; stage: string }) => Promise<VerifyShaderSingleResult>;
}

/** Load tools/verify-shaders.mjs with strict TypeScript types. */
export async function loadVerifyShaders(): Promise<VerifyShadersModule> {
  const modPath = '../tools/verify-shaders.mjs';
  return (await import(modPath)) as VerifyShadersModule;
}
