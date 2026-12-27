/**
 * Tauri v2 Desktop Runtime Bridge (`src/net/tauriRuntime.ts`).
 *
 * Zero runtime npm dependencies: talks directly to Tauri v2's injected
 * `window.__TAURI_INTERNALS__.invoke` IPC channel and degrades to a complete
 * no-op in regular browsers and Node tests.
 *
 * Responsibilities when running inside the MALFUTURE desktop app:
 *  1. Route `/api/matchmake`, `/api/signal`, and `/api/replays` through the
 *     allowlisted Rust `api_proxy` command (binary-safe via base64) so live
 *     multiplayer and replay sharing work from `tauri://localhost` without
 *     CORS failures or weakening `api/signal.ts`'s browser origin lock.
 *  2. Provide native OS fullscreen toggling via `toggle_fullscreen`.
 *  3. Open external `target="_blank"` links in the user's system browser via
 *     `open_external_url`.
 *  4. Map local desktop origins (`tauri://localhost`, `http://tauri.localhost`)
 *     to `https://malfuture.com/` when generating shareable room invite URLs.
 */

import { getContentLocale } from '../i18n/format.js';

export const PUBLIC_WEB_ORIGIN = 'https://malfuture.com';

const PROXIED_API_PATHS = ['/api/matchmake', '/api/signal', '/api/replays'] as const;
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

export interface TauriInternalsLike {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

export interface TauriEventApiLike {
  listen?: (event: string, handler: (ev: { payload?: unknown }) => void) => Promise<() => void> | (() => void);
}

export interface TauriGlobalLike {
  __TAURI_INTERNALS__?: TauriInternalsLike;
  __TAURI__?: { event?: TauriEventApiLike };
  fetch?: typeof fetch;
  location?: { origin?: string; href?: string; protocol?: string; hostname?: string };
}

export interface DesktopUpdateInfo {
  version: string;
  currentVersion: string;
  date?: string | null;
  body?: string | null;
}

export interface DesktopUpdateProgress {
  phase: 'downloading' | 'installing';
  downloaded: number;
  total: number | null;
}

export interface DesktopUpdaterAdapter {
  check: () => Promise<DesktopUpdateInfo | null>;
  install: () => Promise<void>;
  onProgress?: (handler: (progress: DesktopUpdateProgress) => void) => Promise<() => void>;
}

export interface ApiProxyResponseWire {
  status: number;
  headers?: Record<string, string>;
  bodyBase64?: string;
}

/** True when executing inside a Tauri v2 desktop WebView. */
export function isTauriRuntime(scope: unknown = globalThis): boolean {
  const g = scope as TauriGlobalLike | null | undefined;
  return Boolean(g && typeof g.__TAURI_INTERNALS__?.invoke === 'function');
}

/** True when a URL points to a non-shareable Tauri or local file origin. */
export function isLocalDesktopOrigin(urlOrOrigin: string | null | undefined): boolean {
  if (!urlOrOrigin) return false;
  try {
    const parsed = new URL(urlOrOrigin);
    if (parsed.protocol === 'tauri:' || parsed.protocol === 'file:' || parsed.protocol === 'asset:') {
      return true;
    }
    const host = parsed.hostname.toLowerCase();
    return host === 'tauri.localhost' || host.endsWith('.tauri.localhost');
  } catch {
    return false;
  }
}

/** Invoke a Rust Tauri command if running in the desktop shell. */
export async function invokeTauriCommand<T>(
  cmd: string,
  args?: Record<string, unknown>,
  scope: unknown = globalThis
): Promise<T> {
  const g = scope as TauriGlobalLike | null | undefined;
  if (!g || typeof g.__TAURI_INTERNALS__?.invoke !== 'function') {
    throw new Error(`Tauri runtime unavailable for command "${cmd}"`);
  }
  return (await g.__TAURI_INTERNALS__.invoke(cmd, args)) as T;
}

/** Extract a relative `/api/...` path if the request targets a proxied MALFUTURE API endpoint. */
export function extractProxiedApiPath(input: RequestInfo | URL): string | null {
  let raw = '';
  if (typeof input === 'string') {
    raw = input;
  } else if (input instanceof URL) {
    raw = `${input.pathname}${input.search}`;
  } else if (typeof input === 'object' && input !== null && 'url' in input && typeof input.url === 'string') {
    raw = input.url;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let pathWithQuery = trimmed;
  if (!pathWithQuery.startsWith('/')) {
    try {
      const parsed = new URL(pathWithQuery);
      if (!isLocalDesktopOrigin(parsed.href)) return null;
      pathWithQuery = `${parsed.pathname}${parsed.search}`;
    } catch {
      return null;
    }
  }

  const qIdx = pathWithQuery.indexOf('?');
  const pathname = qIdx >= 0 ? pathWithQuery.slice(0, qIdx) : pathWithQuery;
  if (!(PROXIED_API_PATHS as readonly string[]).includes(pathname)) {
    return null;
  }
  return pathWithQuery;
}

function normalizeHeaders(raw: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  if (typeof Headers !== 'undefined' && raw instanceof Headers) {
    raw.forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  if (Array.isArray(raw)) {
    for (const [key, value] of raw) {
      out[String(key).toLowerCase()] = String(value);
    }
    return out;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (value !== undefined) {
      out[key.toLowerCase()] = String(value);
    }
  }
  return out;
}

function decodeBase64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (!b64) return new Uint8Array(new ArrayBuffer(0));
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const buf = new ArrayBuffer(bin.length);
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  const nodeBuf = Buffer.from(b64, 'base64');
  const buf = new ArrayBuffer(nodeBuf.byteLength);
  const bytes = new Uint8Array(buf);
  bytes.set(nodeBuf);
  return bytes;
}

async function normalizeBody(body: BodyInit | null | undefined): Promise<string | undefined> {
  if (body === null || body === undefined) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    const view =
      body instanceof ArrayBuffer
        ? new Uint8Array(body)
        : new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    return new TextDecoder().decode(view);
  }
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    return await body.text();
  }
  return String(body);
}

/**
 * Create a Fetch-compatible wrapper that proxies allowlisted `/api/*` requests
 * through Tauri's Rust `api_proxy` command and delegates everything else to native `fetch`.
 */
export function createTauriApiFetch(scope: unknown = globalThis): typeof fetch {
  const g = scope as TauriGlobalLike;
  const nativeFetch = typeof g.fetch === 'function' ? g.fetch.bind(g) : null;

  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const proxiedPath = isTauriRuntime(scope) ? extractProxiedApiPath(input) : null;
    if (!proxiedPath) {
      if (!nativeFetch) {
        throw new Error('Fetch API is unavailable');
      }
      return nativeFetch(input, init);
    }

    const reqObj = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const method = (init?.method || reqObj?.method || 'GET').toUpperCase();
    const headers = {
      'accept-language': getContentLocale(),
      ...normalizeHeaders(reqObj?.headers),
      ...normalizeHeaders(init?.headers),
    };
    const body = init?.body !== undefined ? await normalizeBody(init.body) : reqObj ? await reqObj.text() : undefined;

    const wire = await invokeTauriCommand<ApiProxyResponseWire>(
      'api_proxy',
      {
        request: {
          path: proxiedPath,
          method,
          headers,
          ...(body !== undefined ? { body } : {}),
        },
      },
      scope
    );

    const status = Number(wire.status) || 502;
    const responseHeaders = new Headers(wire.headers || {});
    if (NULL_BODY_STATUSES.has(status)) {
      return new Response(null, { status, headers: responseHeaders });
    }
    const bytes = decodeBase64ToBytes(wire.bodyBase64 || '');
    return new Response(bytes, { status, headers: responseHeaders });
  }) as typeof fetch;
}

/** Returns a Tauri-proxied fetch inside the desktop app, or standard `globalThis.fetch` on the web. */
export function getApiFetch(scope: unknown = globalThis): typeof fetch {
  if (isTauriRuntime(scope)) {
    return createTauriApiFetch(scope);
  }
  const g = scope as TauriGlobalLike;
  if (typeof g.fetch === 'function') {
    return g.fetch.bind(g);
  }
  return createTauriApiFetch(scope);
}

/** Toggle native OS fullscreen in Tauri; returns null when not running in Tauri. */
export async function toggleTauriFullscreen(scope: unknown = globalThis): Promise<boolean | null> {
  if (!isTauriRuntime(scope)) return null;
  return await invokeTauriCommand<boolean>('toggle_fullscreen', undefined, scope);
}

/** Query native OS fullscreen state in Tauri; returns null when not running in Tauri. */
export async function getTauriFullscreenState(scope: unknown = globalThis): Promise<boolean | null> {
  if (!isTauriRuntime(scope)) return null;
  return await invokeTauriCommand<boolean>('is_fullscreen', undefined, scope);
}

/** Size in CSS pixels of the camera housing over the middle of the page's top edge. */
export interface TauriHousing {
  width: number;
  height: number;
}

/** Null when nothing covers the page. */
export async function getTauriHousing(scope: unknown = globalThis): Promise<TauriHousing | null> {
  if (!isTauriRuntime(scope)) return null;
  return (await invokeTauriCommand<TauriHousing | null>('camera_housing', undefined, scope)) ?? null;
}

/** Exit the native Tauri desktop application cleanly; returns false when not in Tauri. */
export async function quitTauriApp(scope: unknown = globalThis): Promise<boolean> {
  if (!isTauriRuntime(scope)) return false;
  await invokeTauriCommand<void>('quit_app', undefined, scope);
  return true;
}

/** Query the user's native OS locale inside the Tauri desktop app; returns null on the web. */
export async function getTauriSystemLocale(scope: unknown = globalThis): Promise<string | null> {
  if (!isTauriRuntime(scope)) return null;
  const raw = await invokeTauriCommand<string>('get_system_locale', undefined, scope);
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/** Update the native Tauri window title (used for localized desktop chrome). */
export async function setTauriWindowTitle(title: string, scope: unknown = globalThis): Promise<boolean> {
  if (!isTauriRuntime(scope)) return false;
  const clean = String(title || '').trim();
  if (!clean) return false;
  await invokeTauriCommand<void>('set_window_title', { title: clean }, scope);
  return true;
}

export const TAURI_UPDATE_PROGRESS_EVENT = 'malfuture://update-progress';
export const TAURI_WINDOW_REFOCUS_EVENT = 'malfuture://window-refocus';

async function listenTauriEvent(
  eventName: string,
  handler: (payload: unknown) => void,
  scope: unknown = globalThis
): Promise<() => void> {
  const g = scope as TauriGlobalLike | null | undefined;
  const listen = g?.__TAURI__?.event?.listen;
  if (typeof listen !== 'function') {
    return () => {};
  }
  const unlisten = await listen(eventName, (ev) => handler(ev?.payload));
  return typeof unlisten === 'function' ? unlisten : () => {};
}

/** Subscribe to native Tauri window focus/resize events (used to rebind macOS hardware cursors). */
export async function listenTauriWindowRefocus(
  handler: (reason: string) => void,
  scope: unknown = globalThis
): Promise<() => void> {
  return await listenTauriEvent(
    TAURI_WINDOW_REFOCUS_EVENT,
    (payload) => handler(typeof payload === 'string' ? payload : 'refocus'),
    scope
  );
}

/** Check for a signed desktop update via Tauri's Rust updater plugin. */
export async function checkForTauriUpdate(scope: unknown = globalThis): Promise<DesktopUpdateInfo | null> {
  if (!isTauriRuntime(scope)) return null;
  const result = await invokeTauriCommand<DesktopUpdateInfo | null>('check_for_update', undefined, scope);
  if (!result || typeof result.version !== 'string' || !result.version.trim()) return null;
  return result;
}

/** Download, verify, install, and relaunch into the pending Tauri desktop update. */
export async function installTauriUpdate(scope: unknown = globalThis): Promise<void> {
  if (!isTauriRuntime(scope)) {
    throw new Error('Desktop updater is only available inside the Tauri app');
  }
  await invokeTauriCommand<void>('install_update', undefined, scope);
}

/** Subscribe to Rust updater download/install progress events. Returns an unlisten callback. */
export async function listenTauriUpdateProgress(
  handler: (progress: DesktopUpdateProgress) => void,
  scope: unknown = globalThis
): Promise<() => void> {
  return await listenTauriEvent(
    TAURI_UPDATE_PROGRESS_EVENT,
    (payload) => {
      const p = payload as Partial<DesktopUpdateProgress> | null | undefined;
      if (!p || (p.phase !== 'downloading' && p.phase !== 'installing')) return;
      handler({
        phase: p.phase,
        downloaded: Number(p.downloaded) || 0,
        total: typeof p.total === 'number' && Number.isFinite(p.total) && p.total > 0 ? p.total : null,
      });
    },
    scope
  );
}

/** Create a DesktopUpdaterAdapter backed by Tauri's signed Rust updater commands. */
export function createTauriDesktopUpdater(scope: unknown = globalThis): DesktopUpdaterAdapter {
  return {
    check: () => checkForTauriUpdate(scope),
    install: () => installTauriUpdate(scope),
    onProgress: (handler) => listenTauriUpdateProgress(handler, scope),
  };
}

/** Open an external http(s) URL in the OS default browser when running in Tauri. */
export async function openExternalUrlInTauri(url: string, scope: unknown = globalThis): Promise<boolean> {
  if (!isTauriRuntime(scope)) return false;
  await invokeTauriCommand<void>('open_external_url', { url }, scope);
  return true;
}

let externalLinkHandlerInstalled = false;

/**
 * Intercept `<a href="https://..." target="_blank">` clicks inside Tauri so they open
 * in the user's real browser instead of being ignored or hijacking the game WebView.
 */
export function installTauriExternalLinkHandler(
  doc: Document | null = typeof document !== 'undefined' ? document : null
): () => void {
  if (externalLinkHandlerInstalled || !doc || !isTauriRuntime()) return () => {};
  const abort = new AbortController();
  externalLinkHandlerInstalled = true;
  doc.addEventListener(
    'click',
    (ev) => {
      const target = ev.target as Element | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const rawHref = anchor.getAttribute('href') || '';
      if (!/^https?:\/\//i.test(rawHref)) return;
      const opensExternally = anchor.target === '_blank' || !isLocalDesktopOrigin(rawHref);
      if (!opensExternally) return;
      ev.preventDefault();
      void openExternalUrlInTauri(rawHref).catch(() => {});
    },
    { signal: abort.signal }
  );
  return () => {
    abort.abort();
    externalLinkHandlerInstalled = false;
  };
}
