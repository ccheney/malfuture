import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  getTauriHousing,
  PUBLIC_WEB_ORIGIN,
  TAURI_UPDATE_PROGRESS_EVENT,
  TAURI_WINDOW_REFOCUS_EVENT,
  checkForTauriUpdate,
  createTauriApiFetch,
  createTauriDesktopUpdater,
  extractProxiedApiPath,
  installTauriUpdate,
  isLocalDesktopOrigin,
  isTauriRuntime,
  quitTauriApp,
  listenTauriUpdateProgress,
  listenTauriWindowRefocus,
  openExternalUrlInTauri,
  toggleTauriFullscreen,
  type DesktopUpdateProgress,
  type TauriGlobalLike,
} from '../src/net/tauriRuntime.js';
import {
  DESKTOP_PLATFORM_ICONS,
  RELEASE_LATEST_URL,
  buildDesktopDownloadTarget,
  detectDesktopDownloadTarget,
} from '../src/net/desktopDownload.js';
import { applyDesktopDownloadButton } from '../src/ui/bootSplash.js';
import { applyDomTranslations, initI18n, setLocaleForTest } from '../src/i18n/index.js';
import { createFakeElement } from './testDom.js';
import { UpdateNoticeController } from '../src/ui/updateNotice.js';
import { buildRoomInviteUrl } from '../src/ui/dialogs.js';
import { P2PRoom } from '../src/net/p2p.js';
import { MatchmakerClient } from '../src/net/matchmaker.js';
import { InputController } from '../src/game/input.js';
import {
  buildHardwareCursorCssValue,
  installHardwareRtsCursors,
  refreshHardwareRtsCursor,
  shouldUseWebkitImageSetCursor,
} from '../src/ui/hardwareCursors.js';

function makeMockTauriScope(
  handler: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> | unknown,
  fallbackFetch?: typeof fetch
): TauriGlobalLike {
  return {
    __TAURI_INTERNALS__: {
      invoke: async (cmd, args) => await handler(cmd, args),
    },
    ...(fallbackFetch ? { fetch: fallbackFetch } : {}),
  };
}

test('isTauriRuntime and isLocalDesktopOrigin distinguish Tauri WebView from web origins', () => {
  assert.equal(isTauriRuntime({}), false);
  assert.equal(isTauriRuntime({ __TAURI_INTERNALS__: {} }), false);
  assert.equal(isTauriRuntime(makeMockTauriScope(() => null)), true);

  assert.equal(isLocalDesktopOrigin('tauri://localhost/'), true);
  assert.equal(isLocalDesktopOrigin('http://tauri.localhost/'), true);
  assert.equal(isLocalDesktopOrigin('https://tauri.localhost/'), true);
  assert.equal(isLocalDesktopOrigin('file:///Applications/MALFUTURE.app'), true);
  assert.equal(isLocalDesktopOrigin('https://malfuture.com/'), false);
  assert.equal(isLocalDesktopOrigin('http://localhost:5173/'), false);
});

test('extractProxiedApiPath allowlists only MALFUTURE /api/{matchmake,signal,replays}', () => {
  assert.equal(extractProxiedApiPath('/api/matchmake'), '/api/matchmake');
  assert.equal(extractProxiedApiPath('/api/matchmake?pqc=1'), '/api/matchmake?pqc=1');
  assert.equal(extractProxiedApiPath('/api/signal'), '/api/signal');
  assert.equal(extractProxiedApiPath('/api/replays?id=abc123'), '/api/replays?id=abc123');
  assert.equal(extractProxiedApiPath('tauri://localhost/api/signal'), '/api/signal');
  assert.equal(extractProxiedApiPath('http://tauri.localhost/api/matchmake?sign=1'), '/api/matchmake?sign=1');

  assert.equal(extractProxiedApiPath('./assets/music/test.mp3'), null);
  assert.equal(extractProxiedApiPath('/version.json'), null);
  assert.equal(extractProxiedApiPath('/api/other'), null);
  assert.equal(extractProxiedApiPath('https://malfuture.com/api/signal'), null);
});

test('createTauriApiFetch proxies allowlisted API requests (including binary replays) and delegates static assets', async () => {
  const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const binaryPayload = Uint8Array.from([0x1f, 0x8b, 0x08, 0x00, 0xde, 0xad, 0xbe, 0xef]);

  const fallbackCalls: string[] = [];
  const fallbackFetch = (async (input: RequestInfo | URL) => {
    fallbackCalls.push(String(input));
    return new Response('asset-ok', { status: 200 });
  }) as typeof fetch;

  const scope = makeMockTauriScope((cmd, args) => {
    calls.push({ cmd, args });
    const req = (args?.request || {}) as { path?: string };
    if (req.path === '/api/replays?id=demo') {
      return {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
        bodyBase64: Buffer.from(binaryPayload).toString('base64'),
      };
    }
    if (req.path === '/api/signal') {
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        bodyBase64: Buffer.from(JSON.stringify({ ok: true, hostSecret: 'a'.repeat(32) }), 'utf8').toString('base64'),
      };
    }
    return { status: 204, headers: {}, bodyBase64: '' };
  }, fallbackFetch);

  const apiFetch = createTauriApiFetch(scope);

  const signalResp = await apiFetch('/api/signal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Malfuture-Signal': '1' },
    body: JSON.stringify({ action: 'host' }),
  });
  assert.equal(signalResp.status, 200);
  const signalJson = (await signalResp.json()) as { ok: boolean; hostSecret: string };
  assert.equal(signalJson.ok, true);
  assert.equal(calls[0]?.cmd, 'api_proxy');
  const firstReq = (calls[0]?.args?.request || {}) as {
    path: string;
    method: string;
    headers: Record<string, string>;
    body: string;
  };
  assert.equal(firstReq.path, '/api/signal');
  assert.equal(firstReq.method, 'POST');
  assert.equal(firstReq.headers['x-malfuture-signal'], '1');

  const replayResp = await apiFetch('/api/replays?id=demo');
  assert.equal(replayResp.status, 200);
  const replayBytes = new Uint8Array(await replayResp.arrayBuffer());
  assert.deepEqual(Array.from(replayBytes), Array.from(binaryPayload));

  const noContentResp = await apiFetch('/api/matchmake', { method: 'DELETE' });
  assert.equal(noContentResp.status, 204);

  const staticResp = await apiFetch('./assets/music/test.mp3');
  assert.equal(await staticResp.text(), 'asset-ok');
  assert.deepEqual(fallbackCalls, ['./assets/music/test.mp3']);
});

test('The camera housing is asked of the Mac app and is null everywhere else', async () => {
  const scope = (housing: unknown) => ({ __TAURI_INTERNALS__: { invoke: async () => housing } });
  assert.deepEqual(await getTauriHousing(scope({ width: 185, height: 32 })), { width: 185, height: 32 });
  assert.equal(await getTauriHousing(scope(null)), null);
  assert.equal(await getTauriHousing({}), null);
});

test('Tauri fullscreen and external URL commands invoke expected Rust handlers', async () => {
  const seen: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const scope = makeMockTauriScope((cmd, args) => {
    seen.push({ cmd, args });
    if (cmd === 'toggle_fullscreen') return true;
    return undefined;
  });

  assert.equal(await toggleTauriFullscreen(scope), true);
  assert.equal(await openExternalUrlInTauri('https://github.com/ccheney/malfuture', scope), true);
  assert.equal(await toggleTauriFullscreen({}), null);
  assert.equal(await openExternalUrlInTauri('https://github.com/ccheney/malfuture', {}), false);

  assert.deepEqual(seen, [
    { cmd: 'toggle_fullscreen', args: undefined },
    { cmd: 'open_external_url', args: { url: 'https://github.com/ccheney/malfuture' } },
  ]);
});

test('buildRoomInviteUrl maps Tauri desktop origins to public https://malfuture.com', () => {
  assert.equal(
    buildRoomInviteUrl('MALF-7K4Q', 'tauri://localhost/', 'tauri://localhost/index.html'),
    `${PUBLIC_WEB_ORIGIN}/?room=MALF-7K4Q`
  );
  assert.equal(
    buildRoomInviteUrl('MALF-7K4Q', 'http://tauri.localhost/', 'http://tauri.localhost/'),
    `${PUBLIC_WEB_ORIGIN}/?room=MALF-7K4Q`
  );
  assert.equal(
    buildRoomInviteUrl('MALF-7K4Q', 'https://malfuture.com/', 'https://malfuture.com/r/abc'),
    'https://malfuture.com/?room=MALF-7K4Q'
  );
});

test('P2PRoom and MatchmakerClient work cleanly through Tauri API proxy under tauri://localhost', async () => {
  const prevTauri = (globalThis as TauriGlobalLike).__TAURI_INTERNALS__;
  const invokedPaths: string[] = [];
  (globalThis as TauriGlobalLike).__TAURI_INTERNALS__ = {
    invoke: async (_cmd, args) => {
      const req = (args?.request || {}) as { path?: string };
      invokedPaths.push(String(req.path || ''));
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        bodyBase64: Buffer.from(JSON.stringify({ ok: true, rooms: [] }), 'utf8').toString('base64'),
      };
    },
  };
  try {
    const room = new P2PRoom({ enableTrackers: true });
    assert.equal(room._canUseSignal(), true);

    const mm = new MatchmakerClient({ pqcMode: 'off' });
    const listed = await mm.listRooms();
    assert.equal(listed.ok, true);
    assert.deepEqual(listed.rooms, []);
    assert.deepEqual(invokedPaths, ['/api/matchmake']);
  } finally {
    if (prevTauri === undefined) {
      delete (globalThis as TauriGlobalLike).__TAURI_INTERNALS__;
    } else {
      (globalThis as TauriGlobalLike).__TAURI_INTERNALS__ = prevTauri;
    }
  }
});

test('Tauri updater IPC helpers check, install, and stream progress events', async () => {
  const invoked: string[] = [];
  const progressListeners: Array<(ev: { payload?: unknown }) => void> = [];
  let unlistened = false;

  const scope: TauriGlobalLike = {
    __TAURI_INTERNALS__: {
      invoke: async (cmd) => {
        invoked.push(cmd);
        if (cmd === 'check_for_update') {
          return { version: '1.2.0', currentVersion: '1.0.0', date: '2026-12-10', body: 'New patch' };
        }
        return undefined;
      },
    },
    __TAURI__: {
      event: {
        listen: async (eventName, handler) => {
          assert.equal(eventName, TAURI_UPDATE_PROGRESS_EVENT);
          progressListeners.push(handler);
          return () => {
            unlistened = true;
          };
        },
      },
    },
  };

  const info = await checkForTauriUpdate(scope);
  assert.deepEqual(info, { version: '1.2.0', currentVersion: '1.0.0', date: '2026-12-10', body: 'New patch' });

  const seenProgress: DesktopUpdateProgress[] = [];
  const unlisten = await listenTauriUpdateProgress((p) => seenProgress.push(p), scope);
  for (const fn of progressListeners) {
    fn({ payload: { phase: 'downloading', downloaded: 50, total: 100 } });
    fn({ payload: { phase: 'installing', downloaded: 100, total: 100 } });
  }
  unlisten();

  await installTauriUpdate(scope);
  assert.deepEqual(invoked, ['check_for_update', 'install_update']);
  assert.deepEqual(seenProgress, [
    { phase: 'downloading', downloaded: 50, total: 100 },
    { phase: 'installing', downloaded: 100, total: 100 },
  ]);
  assert.equal(unlistened, true);

  assert.equal(await checkForTauriUpdate({}), null);
  const adapter = createTauriDesktopUpdater(scope);
  assert.equal((await adapter.check())?.version, '1.2.0');
});

test('UpdateNoticeController runs desktop updater checks outside gameplay and ignores live matches', async () => {
  let inLobby = false;
  let checkCalls = 0;
  let installCalls = 0;

  const controller = new UpdateNoticeController({
    currentBuildId: 'dev',
    isNonGameplayScreen: () => inLobby,
    desktopUpdater: {
      check: async () => {
        checkCalls++;
        return { version: '1.1.0', currentVersion: '1.0.0' };
      },
      install: async () => {
        installCalls++;
      },
    },
  });

  // In live gameplay: skips automatic check
  assert.equal(await controller.checkNow(), false);
  assert.equal(checkCalls, 0);

  // Enter lobby: detects desktop update version
  inLobby = true;
  assert.equal(await controller.checkNow({ force: true }), true);
  assert.equal(checkCalls, 1);
  assert.equal(controller.availableBuildId, '1.1.0');
  assert.equal(installCalls, 0);
  controller.destroy();

  // start() immediately checks on launch for desktop updater even before lobby opens
  let launchChecks = 0;
  const launchController = new UpdateNoticeController({
    currentBuildId: 'dev',
    isNonGameplayScreen: () => false,
    pollMs: 60_000,
    desktopUpdater: {
      check: async () => {
        launchChecks++;
        return null;
      },
      install: async () => {},
    },
  });
  launchController.start();
  await Promise.resolve();
  assert.equal(launchChecks, 1);
  launchController.destroy();
});

function makeFakeInputCanvas(onAddListener?: (type: string, fn: (e: unknown) => void) => void) {
  return {
    width: 1440,
    height: 900,
    clientWidth: 1440,
    clientHeight: 900,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900 }),
    addEventListener: onAddListener || (() => {}),
    removeEventListener: () => {},
    requestPointerLock: () => Promise.resolve(),
  };
}

test('InputController preserves OS hardware RTS cursor in unlocked Tauri desktop instead of forcing cursor:none', () => {
  const prevTauri = (globalThis as TauriGlobalLike).__TAURI_INTERNALS__;
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as TauriGlobalLike).__TAURI_INTERNALS__ = {
    invoke: async () => true,
  };
  (globalThis as { document?: unknown }).document = {
    hidden: false,
    fullscreenElement: null,
    pointerLockElement: null,
    activeElement: null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  let cursorActive = true;
  let lastCursorMode = '';
  try {
    const fakeCanvas = makeFakeInputCanvas();
    const input = new InputController(fakeCanvas as never, {
      camera: { zoom: 1 } as never,
      getSim: () => null,
      uiState: { selectedIds: [], placement: null, mode: 'attack' } as never,
      nativeRtsControls: true,
      edgeScrollEnabled: true,
      isModalOpen: () => false,
      isInputLocked: () => false,
      onCursorChange: (vc) => {
        cursorActive = Boolean(vc?.active);
        lastCursorMode = vc?.mode || '';
      },
    });
    void input.syncPlatformLocks();
    assert.equal(cursorActive, false, 'Unlocked Tauri fullscreen must keep OS hardware RTS cursor visible');
    assert.equal(lastCursorMode, 'attack', 'Cursor mode still updates for hardware reticle swaps');
    input.destroy();
  } finally {
    if (prevTauri === undefined) {
      delete (globalThis as TauriGlobalLike).__TAURI_INTERNALS__;
    } else {
      (globalThis as TauriGlobalLike).__TAURI_INTERNALS__ = prevTauri;
    }
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});

test('InputController clears stuck WASD keys on focus loss, modifier/IME release, and updates pointer pos on enter', () => {
  const prevWin = (globalThis as { window?: unknown }).window;
  const prevDoc = (globalThis as { document?: unknown }).document;
  const winListeners = new Map<string, Array<(e: unknown) => void>>();
  const canvasListeners = new Map<string, Array<(e: unknown) => void>>();
  let focused = true;

  const addTo = (map: Map<string, Array<(e: unknown) => void>>, type: string, fn: (e: unknown) => void) => {
    const list = map.get(type) || [];
    list.push(fn);
    map.set(type, list);
  };
  const fire = (map: Map<string, Array<(e: unknown) => void>>, type: string, ev: unknown) => {
    for (const fn of map.get(type) || []) fn(ev);
  };

  (globalThis as { window?: unknown }).window = {
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener: (type: string, fn: (e: unknown) => void) => addTo(winListeners, type, fn),
    removeEventListener: () => {},
  };
  (globalThis as { document?: unknown }).document = {
    hidden: false,
    fullscreenElement: null,
    pointerLockElement: null,
    activeElement: null,
    hasFocus: () => focused,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const panCalls: Array<[number, number]> = [];
  try {
    const fakeCanvas = makeFakeInputCanvas((type, fn) => addTo(canvasListeners, type, fn));
    const input = new InputController(fakeCanvas as never, {
      camera: {
        zoom: 1,
        height: 42,
        yaw: Math.PI / 4,
        pan: (dx: number, dz: number) => panCalls.push([dx, dz]),
      } as never,
      getSim: () => null,
      uiState: { selectedIds: [], placement: { active: false }, mode: 'normal' } as never,
      nativeRtsControls: false,
      edgeScrollEnabled: true,
      isModalOpen: () => false,
      isInputLocked: () => false,
    });

    // 1. Hold W, then lose OS focus without document.hidden turning true -> update() clears stuck keys
    fire(winListeners, 'keydown', { code: 'KeyW', key: 'w', preventDefault: () => {} });
    assert.equal(input.keysDown.has('KeyW'), true);
    focused = false;
    input.update(0.016);
    assert.equal(input.keysDown.size, 0, 'Unfocused window clears held WASD keys');
    assert.equal(panCalls.length, 0);

    // 2. Keyup with missing e.code still releases via e.key fallback
    focused = true;
    fire(winListeners, 'keydown', { code: 'KeyD', key: 'd', preventDefault: () => {} });
    assert.equal(input.keysDown.has('KeyD'), true);
    fire(winListeners, 'keyup', { code: '', key: 'd' });
    assert.equal(input.keysDown.has('KeyD'), false);

    // 3. Alt/Option or dead-key clears pan keys so macOS composed releases cannot stick
    fire(winListeners, 'keydown', { code: 'KeyA', key: 'a', preventDefault: () => {} });
    fire(winListeners, 'keydown', { code: 'AltLeft', key: 'Alt', altKey: true });
    assert.equal(input.keysDown.size, 0);

    // 4. pointerenter at center updates coordinates instead of edge-scrolling from (0, 0)
    fire(canvasListeners, 'pointerenter', { clientX: 720, clientY: 450 });
    input.update(0.016);
    assert.equal(panCalls.length, 0, 'pointerenter at center must not edge-scroll from stale (0,0)');

    // 5. Holding WASD FIRST, then pressing Ctrl (e.g. Ctrl+1 squad bind or macOS Ctrl+Click) clears held pan keys
    fire(winListeners, 'keydown', { code: 'KeyW', key: 'w', preventDefault: () => {} });
    assert.equal(input.keysDown.has('KeyW'), true);
    fire(winListeners, 'keydown', { code: 'ControlLeft', key: 'Control', ctrlKey: true });
    assert.equal(input.keysDown.has('KeyW'), false, 'Ctrl chord pressed after WASD must clear held pan key');

    // 6. macOS Press-and-Hold accent IME compositionstart / keyCode 229 clears held A/S pan keys
    fire(winListeners, 'keydown', { code: 'KeyA', key: 'a', preventDefault: () => {} });
    assert.equal(input.keysDown.has('KeyA'), true);
    fire(winListeners, 'compositionstart', {});
    assert.equal(input.keysDown.has('KeyA'), false, 'IME compositionstart clears held pan key whose keyup OS swallows');

    // 7. Stationary cursor left inside 20px edge-scroll border does not keep panning after WASD takeover
    fire(winListeners, 'pointermove', { clientX: 6, clientY: 450 });
    panCalls.length = 0;
    fire(winListeners, 'keydown', { code: 'KeyW', key: 'w', preventDefault: () => {} });
    fire(winListeners, 'keyup', { code: 'KeyW', key: 'w' });
    input.update(0.016);
    assert.equal(panCalls.length, 0, 'Stationary edge cursor must not keep drifting after WASD release');
    // Moving the mouse >= 3px inside the edge band re-enables intentional edge-scroll
    fire(winListeners, 'pointermove', { clientX: 10, clientY: 454 });
    input.update(0.016);
    assert.equal(panCalls.length, 1, 'Intentional mouse movement at edge resumes edge-scroll');

    // 8. Window mouseout (relatedTarget: null) clears unlocked pointerInside so exiting window stops edge-scroll
    fire(winListeners, 'mouseout', { relatedTarget: null });
    assert.equal(input.pointerInside, false, 'Exiting window clears unlocked pointerInside');

    // 9. Solo repeating WASD key self-heals if OS repeat stream dies without keyup, while diagonal W+D stays held
    fire(winListeners, 'keydown', { code: 'KeyS', key: 's', repeat: false, preventDefault: () => {} });
    fire(winListeners, 'keydown', { code: 'KeyS', key: 's', repeat: true, preventDefault: () => {} });
    assert.equal(input.keysDown.has('KeyS'), true);
    input._lastPanKeyEventAt.set('KeyS', (typeof performance !== 'undefined' ? performance.now() : Date.now()) - 700);
    for (let f = 0; f < 6; f++) input.update(0.016);
    assert.equal(input.keysDown.has('KeyS'), false, 'Stalled solo OS key-repeat stream self-heals stuck pan key');

    input.destroy();
  } finally {
    if (prevWin === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWin;
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('buildHardwareCursorCssValue formats Retina image-set and fallback hardware cursors cleanly', () => {
  const retina = buildHardwareCursorCssValue(
    'data:image/png;base64,AAA',
    'data:image/png;base64,BBB',
    'crosshair',
    true
  );
  assert.equal(
    retina,
    '-webkit-image-set(url("data:image/png;base64,AAA") 1x, url("data:image/png;base64,BBB") 2x) 12 12, crosshair'
  );
  const standard = buildHardwareCursorCssValue('data:image/png;base64,AAA', null, 'copy', false);
  assert.equal(standard, 'url("data:image/png;base64,AAA") 12 12, copy');
});

test('installHardwareRtsCursors emits distinct primary/alt reticle bitmaps and refresh toggles without OS crosshair flash', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const props = new Map<string, string>();
  const classSet = new Set<string>();
  const styleNodes = new Map<string, { id: string; textContent: string }>();
  let variantDrawCount = 0;

  (globalThis as { document?: unknown }).document = {
    documentElement: {
      style: {
        setProperty: (k: string, v: string) => props.set(k, v),
      },
      classList: {
        toggle: (cls: string) => {
          if (classSet.has(cls)) {
            classSet.delete(cls);
            return false;
          }
          classSet.add(cls);
          return true;
        },
        contains: (cls: string) => classSet.has(cls),
      },
    },
    head: {
      appendChild: (node: { id: string; textContent: string }) => {
        styleNodes.set(node.id, node);
      },
    },
    getElementById: (id: string) => styleNodes.get(id) ?? null,
    createElement: (tag: string) => {
      if (tag === 'style') return { id: '', textContent: '' };
      if (tag === 'canvas') {
        let hadVariantPixel = false;
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            save: () => {},
            restore: () => {},
            scale: () => {},
            beginPath: () => {},
            arc: () => {},
            stroke: () => {},
            fill: () => {},
            moveTo: () => {},
            lineTo: () => {},
            fillRect: () => {
              hadVariantPixel = true;
            },
          }),
          toDataURL: () => {
            variantDrawCount++;
            return `data:image/png;base64,${hadVariantPixel ? 'ALT' : 'PRI'}${variantDrawCount}`;
          },
        };
      }
      return {};
    },
  };

  try {
    assert.equal(installHardwareRtsCursors(), true);
    const sheet = styleNodes.get('malfuture-hw-cursors')?.textContent || '';
    assert.match(sheet, /#game-canvas \{ cursor: url\("data:image\/png;base64,PRI\d+"\) 3 2, default; \}/);
    assert.match(
      sheet,
      /html\.hw-cursor-alt #game-canvas \{ cursor: url\("data:image\/png;base64,ALT\d+"\) 3 2, default; \}/
    );
    assert.match(sheet, /#app\[data-cursor='emp_shockwave'\] #game-canvas/);
    for (const mode of ['select', 'move']) {
      assert.match(
        sheet,
        new RegExp(`#app\\[data-cursor='${mode}'\\] #game-canvas \\{ cursor: url\\([^)]+\\) 12 12, `)
      );
    }
    assert.match(sheet, /html\.is-tauri #skirmish-dialog/);
    assert.match(sheet, /html\.is-tauri\.hw-cursor-alt #match-setup/);
    assert.doesNotMatch(sheet, /crosshair\s*!important/);

    const before = classSet.has('hw-cursor-alt');
    refreshHardwareRtsCursor(true);
    assert.equal(classSet.has('hw-cursor-alt'), !before);
    refreshHardwareRtsCursor(true);
    assert.equal(classSet.has('hw-cursor-alt'), before);
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});

test('quitTauriApp invokes quit_app in Tauri desktop and returns false on web', async () => {
  assert.equal(await quitTauriApp({}), false);
  const invoked: string[] = [];
  const ok = await quitTauriApp({
    __TAURI_INTERNALS__: {
      invoke: async (cmd: string) => {
        invoked.push(cmd);
        return undefined;
      },
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(invoked, ['quit_app']);
});

test('shouldUseWebkitImageSetCursor avoids WebKit/Tauri image-set cursor bugs and enables Chromium web', () => {
  const chromeUa =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';
  const safariUa =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15';
  assert.equal(shouldUseWebkitImageSetCursor(chromeUa, true), false, 'Tauri WebViews always use plain PNG url()');
  assert.equal(
    shouldUseWebkitImageSetCursor(safariUa, false),
    false,
    'Safari WebKit avoids -webkit-image-set data URLs'
  );
  assert.equal(shouldUseWebkitImageSetCursor(chromeUa, false), true, 'Chromium desktop web uses 1x/2x image-set');
});

test('listenTauriWindowRefocus subscribes to malfuture://window-refocus events', async () => {
  const reasons: string[] = [];
  let registeredEvent = '';
  const handlers: Array<(ev: { payload?: unknown }) => void> = [];
  const scope: TauriGlobalLike = {
    __TAURI__: {
      event: {
        listen: async (eventName: string, handler: (ev: { payload?: unknown }) => void) => {
          registeredEvent = eventName;
          handlers.push(handler);
          return () => {};
        },
      },
    },
  };
  const unlisten = await listenTauriWindowRefocus((reason) => reasons.push(reason), scope);
  assert.equal(registeredEvent, TAURI_WINDOW_REFOCUS_EVENT);
  for (const h of handlers) {
    h({ payload: 'focused' });
    h({ payload: 'resized' });
  }
  assert.deepEqual(reasons, ['focused', 'resized']);
  unlisten();
});

test('detectDesktopDownloadTarget resolves the shared installer for each OS and architecture on web and hides in Tauri/mobile', async () => {
  assert.equal(
    await detectDesktopDownloadTarget({ inTauri: true, userAgent: 'Macintosh', platform: 'MacIntel' }),
    null
  );
  assert.equal(
    await detectDesktopDownloadTarget({
      inTauri: false,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      platform: 'iPhone',
      userAgentData: null,
    }),
    null
  );

  const macArm = await detectDesktopDownloadTarget({
    inTauri: false,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    platform: 'MacIntel',
    userAgentData: {
      mobile: false,
      platform: 'macOS',
      getHighEntropyValues: async () => ({ platform: 'macOS', architecture: 'arm', bitness: '64' }),
    },
    get webglRenderer() {
      return assert.fail('the browser named the processor');
    },
  });
  assert.deepEqual(macArm, buildDesktopDownloadTarget('macos-arm64'));
  assert.equal(macArm?.platform, 'macos');
  assert.equal(macArm?.url, 'https://github.com/ccheney/malfuture/releases/latest/download/MALFUTURE-macos-arm64.dmg');

  const macIntelSafari = await detectDesktopDownloadTarget({
    inTauri: false,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
    platform: 'MacIntel',
    userAgentData: null,
    webglRenderer: 'Intel(R) Iris(TM) Plus Graphics 655',
  });
  assert.equal(macIntelSafari?.target, 'macos-x64');
  assert.equal(macIntelSafari?.platform, 'macos');
  assert.equal(
    macIntelSafari?.url,
    'https://github.com/ccheney/malfuture/releases/latest/download/MALFUTURE-macos-x64.dmg'
  );

  const win = await detectDesktopDownloadTarget({
    inTauri: false,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    platform: 'Win32',
    userAgentData: null,
  });
  assert.equal(win?.target, 'windows-x64');
  assert.equal(win?.platform, 'windows');
  assert.equal(
    win?.url,
    'https://github.com/ccheney/malfuture/releases/latest/download/MALFUTURE-windows-x64-setup.exe'
  );

  const linux = await detectDesktopDownloadTarget({
    inTauri: false,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
    platform: 'Linux x86_64',
    userAgentData: null,
  });
  assert.equal(linux?.target, 'linux-x64');
  assert.equal(linux?.platform, 'linux');
  assert.equal(
    linux?.url,
    'https://github.com/ccheney/malfuture/releases/latest/download/MALFUTURE-linux-x64.AppImage'
  );
});

test('applyDesktopDownloadButton sets OS label, monochrome logo SVG, and preserves OS label across locale switches', async () => {
  const makeLink = (id: string) => {
    const link = createFakeElement('a', id);
    link.hidden = true;
    const svg = createFakeElement('svg');
    const path = createFakeElement('path');
    svg.appendChild(path);
    const label = createFakeElement('span');
    label.setAttribute('data-i18n', 'html.splash.downloadDesktopBtn');
    label.textContent = 'Download Desktop App';
    link.appendChild(svg);
    link.appendChild(label);
    return { link, svg, path, label };
  };

  try {
    await initI18n({ locale: 'en', applyDom: false });

    const root = createFakeElement('div');
    const boot = makeLink('boot-desktop-download');
    const lobby = makeLink('lobby-desktop-download');
    root.appendChild(boot.link);
    root.appendChild(lobby.link);

    // 1. macOS -> Apple logo + "Download macOS App" on both splash and lobby buttons
    const macTarget = buildDesktopDownloadTarget('macos-arm64');
    applyDesktopDownloadButton(boot.link as never, macTarget);
    applyDesktopDownloadButton(lobby.link as never, macTarget);
    for (const item of [boot, lobby]) {
      assert.equal(item.link.hidden, false);
      assert.equal(item.link.href, macTarget.url);
      assert.equal(item.link.getAttribute('download'), macTarget.filename);
      assert.equal(item.link.getAttribute('data-desktop-platform'), 'macos');
      assert.equal(item.label.textContent, 'Download macOS App');
      assert.equal(item.label.getAttribute('data-i18n'), 'html.splash.downloadDesktopBtnMacos');
      assert.equal(item.link.getAttribute('title'), 'Download MALFUTURE desktop app for macOS');
      assert.equal(item.link.getAttribute('aria-label'), 'Download MALFUTURE desktop app for macOS');
      assert.equal(item.svg.getAttribute('data-platform-icon'), 'macos');
      assert.equal(item.svg.getAttribute('data-icon-style'), 'fill');
      assert.equal(item.svg.getAttribute('fill'), 'currentColor');
      assert.equal(item.svg.getAttribute('stroke'), null);
      assert.equal(item.path.getAttribute('d'), DESKTOP_PLATFORM_ICONS.macos.pathD);
      assert.equal(item.path.getAttribute('fill-rule'), null);
    }

    // 2. Switching locale after boot re-applies data-i18n WITHOUT reverting to generic "Desktop App"
    await setLocaleForTest('ja');
    applyDomTranslations(root as unknown as Element);
    assert.equal(boot.label.textContent, 'macOS 版をダウンロード');
    assert.equal(lobby.label.textContent, 'macOS 版をダウンロード');
    assert.equal(boot.link.getAttribute('title'), 'macOS 向け MALFUTURE デスクトップ版をダウンロード');
    assert.equal(lobby.link.getAttribute('aria-label'), 'macOS 向け MALFUTURE デスクトップ版をダウンロード');

    await setLocaleForTest('ko');
    applyDomTranslations(root as unknown as Element);
    assert.equal(boot.label.textContent, 'macOS 앱 다운로드');
    assert.equal(lobby.label.textContent, 'macOS 앱 다운로드');

    // 3. Windows -> sharp 4-pane logo + "Download Windows App"
    await setLocaleForTest('en');
    const winTarget = buildDesktopDownloadTarget('windows-x64');
    applyDesktopDownloadButton(boot.link as never, winTarget);
    assert.equal(boot.label.textContent, 'Download Windows App');
    assert.equal(boot.label.getAttribute('data-i18n'), 'html.splash.downloadDesktopBtnWindows');
    assert.equal(boot.svg.getAttribute('data-platform-icon'), 'windows');
    assert.equal(boot.svg.getAttribute('data-icon-style'), 'fill');
    assert.equal(boot.path.getAttribute('d'), DESKTOP_PLATFORM_ICONS.windows.pathD);

    // 4. Linux -> Tux penguin mark (evenodd) + "Download Linux App"
    const linuxTarget = buildDesktopDownloadTarget('linux-x64');
    applyDesktopDownloadButton(boot.link as never, linuxTarget);
    assert.equal(boot.label.textContent, 'Download Linux App');
    assert.equal(boot.label.getAttribute('data-i18n'), 'html.splash.downloadDesktopBtnLinux');
    assert.equal(boot.svg.getAttribute('data-platform-icon'), 'linux');
    assert.equal(boot.svg.getAttribute('data-icon-style'), 'fill');
    assert.equal(boot.path.getAttribute('d'), DESKTOP_PLATFORM_ICONS.linux.pathD);
    assert.equal(boot.path.getAttribute('fill-rule'), 'evenodd');

    // 5. Fallback / generic OS -> download-tray stroke icon + "Download Desktop App"
    applyDesktopDownloadButton(boot.link as never, null);
    assert.equal(boot.link.hidden, true);
    assert.equal(boot.link.href, RELEASE_LATEST_URL);
    assert.equal(boot.link.getAttribute('download'), null);
    assert.equal(boot.label.textContent, 'Download Desktop App');
    assert.equal(boot.label.getAttribute('data-i18n'), 'html.splash.downloadDesktopBtn');
    assert.equal(boot.svg.getAttribute('data-platform-icon'), 'generic');
    assert.equal(boot.svg.getAttribute('data-icon-style'), 'stroke');
    assert.equal(boot.svg.getAttribute('fill'), 'none');
    assert.equal(boot.svg.getAttribute('stroke'), 'currentColor');
    assert.equal(boot.path.getAttribute('d'), DESKTOP_PLATFORM_ICONS.generic.pathD);
    assert.equal(boot.path.getAttribute('fill-rule'), null);
  } finally {
    await initI18n({ locale: 'en', applyDom: false });
  }
});

test('HTML and CSS wire both desktop download buttons with platform SVG fill/stroke overrides and proper casing', () => {
  const root = process.cwd();
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const loadingCss = readFileSync(join(root, 'styles/loading.css'), 'utf8');
  const frontMenuCss = readFileSync(join(root, 'styles/hud/frontMenu.css'), 'utf8');

  assert.match(html, /id="boot-desktop-download"[\s\S]*?data-platform-icon="generic"[\s\S]*?Download Desktop App/);
  assert.match(html, /id="lobby-desktop-download"[\s\S]*?data-platform-icon="generic"[\s\S]*?Download Desktop App/);
  assert.match(loadingCss, /\.boot-desktop-download\s*\{[\s\S]*?text-transform:\s*none;/);
  assert.match(loadingCss, /\.boot-desktop-download\s+svg\[data-icon-style='fill'\]\s*\{[\s\S]*?fill:\s*currentColor;/);
  assert.match(frontMenuCss, /\.fm-desktop-dl\s*\{[\s\S]*?text-transform:\s*none;/);
  assert.match(
    frontMenuCss,
    /\.front-menu\s+\.fm-desktop-dl\s+svg\[data-icon-style='fill'\]\s*\{[\s\S]*?fill:\s*currentColor;[\s\S]*?stroke:\s*none;/
  );
});

test('manifest.webmanifest provides 192x192 and 512x512 PNG icons on disk for Chrome PWA installability', () => {
  const root = process.cwd();
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8')) as {
    id?: string;
    icons: Array<{ src: string; sizes: string; type: string }>;
  };
  assert.equal(manifest.id, '/');
  const icon192 = manifest.icons.find((i) => i.sizes === '192x192' && i.type === 'image/png');
  const icon512 = manifest.icons.find((i) => i.sizes === '512x512' && i.type === 'image/png');
  assert.ok(icon192, 'manifest.webmanifest must declare a 192x192 PNG icon');
  assert.ok(icon512, 'manifest.webmanifest must declare a 512x512 PNG icon');
  assert.ok(existsSync(join(root, icon192.src.replace(/^\//, ''))), `missing ${icon192.src}`);
  assert.ok(existsSync(join(root, icon512.src.replace(/^\//, ''))), `missing ${icon512.src}`);
});

test('CSS ensures [hidden] beats .bt/.hud-icon-btn display and hides fullscreen toggles in Tauri', () => {
  const tokensCss = readFileSync(join(process.cwd(), 'styles/hud/tokens.css'), 'utf8');
  assert.match(tokensCss, /\.hud-icon-btn\[hidden\][\s\S]*?display:\s*none\s*!important/);
  assert.match(tokensCss, /html\.is-tauri\s+#btn-fullscreen[\s\S]*?display:\s*none\s*!important/);
});
