/**
 * Runtime asset URLs (music, sound effects, voices) are written relative to the app root
 * (`./assets/...`). Share links rewrite the address bar to `/r/<id>` after boot, and audio loads
 * lazily after the first click, so a plain relative URL would then resolve under `/r/`. Resolve
 * every runtime asset URL against the root captured when this module first loads instead.
 */

function captureBootRoot(): string | null {
  try {
    if (typeof document !== 'undefined' && document.baseURI) return new URL('./', document.baseURI).href;
  } catch {
    // Fall through: no document (tests, workers) keeps URLs as written.
  }
  return null;
}

let appRoot: string | null = captureBootRoot();

/** Override the captured app root (tests, or a host that knows its root better). */
export function setAssetRoot(rootHref: string | null): void {
  appRoot = rootHref ? new URL('./', rootHref).href : null;
}

export function getAssetRoot(): string | null {
  return appRoot;
}

/** Resolve a `./`-relative runtime asset URL against the boot-time app root. */
export function resolveAssetUrl(url: string): string {
  if (!appRoot || typeof url !== 'string' || !url.startsWith('./')) return url;
  try {
    return new URL(url, appRoot).href;
  } catch {
    return url;
  }
}
