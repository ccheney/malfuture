/**
 * Runtime asset URLs (music, sound effects, voices) are written relative to the app root
 * (`./assets/...`). Share links rewrite the address bar to `/r/<id>` after boot, and audio loads
 * lazily after the first click, so a plain relative URL would then resolve under `/r/`. Resolve
 * every runtime asset URL against the root captured when this module first loads instead.
 *
 * Web builds also add `?v=<content hash>`. `vercel.json` lets browsers keep those addresses for good,
 * so a return visit asks for nothing that has not changed. An address without a version still works,
 * but the browser checks it on every visit.
 */

import { ASSET_VERSIONS } from './assetVersions.js';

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

let versions = ASSET_VERSIONS;

/** Replace the known versions (tests). */
export function setAssetVersions(next: Readonly<Record<string, string>>): void {
  versions = next;
}

/**
 * Call once the server has a different build from this page. Its files may differ from the versions
 * this page knows, and the browser would keep them under the wrong version.
 */
export function forgetAssetVersions(): void {
  versions = {};
}

/** Resolve a `./`-relative runtime asset URL against the boot-time app root, with its version if it has one. */
export function resolveAssetUrl(url: string): string {
  if (!appRoot || typeof url !== 'string' || !url.startsWith('./')) return url;
  try {
    const href = new URL(url, appRoot).href;
    const path = url.slice('./assets/'.length);
    const version = versions[path] ?? versions[path.slice(0, path.lastIndexOf('/'))];
    return version ? `${href}?v=${version}` : href;
  } catch {
    return url;
  }
}
