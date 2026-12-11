import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  PUBLIC_WEB_ORIGIN,
  TAURI_UPDATE_PROGRESS_EVENT,
  checkForTauriUpdate,
  createTauriApiFetch,
  createTauriDesktopUpdater,
  extractProxiedApiPath,
  installTauriUpdate,
  isLocalDesktopOrigin,
  isTauriRuntime,
  quitTauriApp,
  listenTauriUpdateProgress,
  openExternalUrlInTauri,
  toggleTauriFullscreen,
  type DesktopUpdateProgress,
  type TauriGlobalLike,
} from '../src/net/tauriRuntime.js';
import { UpdateNoticeController } from '../src/ui/updateNotice.js';
import { buildRoomInviteUrl } from '../src/ui/dialogs.js';
import { P2PRoom } from '../src/net/p2p.js';
import { MatchmakerClient } from '../src/net/matchmaker.js';
import { InputController } from '../src/game/input.js';
import { buildHardwareCursorCssValue } from '../src/ui/hardwareCursors.js';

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
    const fakeCanvas = {
      width: 1440,
      height: 900,
      clientWidth: 1440,
      clientHeight: 900,
      style: { cursor: '' },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900 }),
      addEventListener: () => {},
      removeEventListener: () => {},
      requestPointerLock: () => Promise.resolve(),
    };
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
