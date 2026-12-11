/**
 * Smart OS, CPU architecture, and locale desktop installer resolver (`src/net/desktopDownload.ts`).
 *
 * Used on https://malfuture.com to wire the "Desktop App" download pill directly to the
 * matching per-locale native installer on GitHub Releases (e.g., Apple Silicon vs Intel
 * macOS, Windows x64, Linux x64). Returns `null` inside the Tauri desktop app or on mobile.
 */

import { getContentLocale } from '../i18n/format.js';
import type { SupportedLocale } from '../i18n/types.js';
import { isTauriRuntime } from './tauriRuntime.js';

export type DesktopTargetId = 'macos-arm64' | 'macos-x64' | 'windows-x64' | 'linux-x64';

export interface DesktopDownloadTarget {
  target: DesktopTargetId;
  locale: SupportedLocale;
  platformLabel: 'macOS' | 'Windows' | 'Linux';
  filename: string;
  url: string;
}

export interface NavigatorUADataLike {
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{
    platform?: string;
    architecture?: string;
    bitness?: string;
    mobile?: boolean;
  }>;
}

export interface DesktopDetectEnv {
  inTauri?: boolean;
  userAgent?: string;
  platform?: string;
  userAgentData?: NavigatorUADataLike | null;
  webglRenderer?: string | null;
}

const RELEASE_DOWNLOAD_BASE = 'https://github.com/ccheney/malfuture/releases/latest/download';

const ARTIFACT_BY_TARGET: Record<DesktopTargetId, { suffix: string; platformLabel: 'macOS' | 'Windows' | 'Linux' }> = {
  'macos-arm64': { suffix: 'macos-arm64.dmg', platformLabel: 'macOS' },
  'macos-x64': { suffix: 'macos-x64.dmg', platformLabel: 'macOS' },
  'windows-x64': { suffix: 'windows-x64-setup.exe', platformLabel: 'Windows' },
  'linux-x64': { suffix: 'linux-x64.AppImage', platformLabel: 'Linux' },
};

export function buildDesktopDownloadTarget(
  target: DesktopTargetId,
  locale: SupportedLocale = getContentLocale()
): DesktopDownloadTarget {
  const spec = ARTIFACT_BY_TARGET[target];
  const filename = `MALFUTURE-${locale}-${spec.suffix}`;
  return {
    target,
    locale,
    platformLabel: spec.platformLabel,
    filename,
    url: `${RELEASE_DOWNLOAD_BASE}/${filename}`,
  };
}

function probeWebglRenderer(): string | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof renderer === 'string' && renderer.trim()) return renderer.trim();
    }
    const fallback = gl.getParameter(gl.RENDERER);
    return typeof fallback === 'string' && fallback.trim() ? fallback.trim() : null;
  } catch {
    return null;
  }
}

function resolveMacTarget(archHint: string, webglRenderer: string | null): 'macos-arm64' | 'macos-x64' {
  const arch = archHint.toLowerCase();
  if (arch.includes('arm') || arch.includes('aarch64')) return 'macos-arm64';
  if (arch.includes('x86') || arch.includes('amd64') || arch.includes('intel')) return 'macos-x64';
  const renderer = (webglRenderer || '').toLowerCase();
  if (renderer.includes('apple m') || renderer.includes('apple gpu')) return 'macos-arm64';
  if (/\b(?:intel|amd|radeon|nvidia|geforce)\b/.test(renderer)) return 'macos-x64';
  // Default modern macOS builds to Apple Silicon when high-entropy hints and GPU strings are masked.
  return 'macos-arm64';
}

function isMobileEnvironment(ua: string, uaDataMobile: boolean | undefined): boolean {
  if (uaDataMobile === true) return true;
  return /\b(?:Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile)\b/i.test(ua);
}

/**
 * Resolves the best native desktop installer for the visitor's OS, CPU architecture,
 * and active locale. Returns `null` inside the Tauri desktop app or on mobile devices.
 */
export async function detectDesktopDownloadTarget(
  locale: SupportedLocale = getContentLocale(),
  env: DesktopDetectEnv = {}
): Promise<DesktopDownloadTarget | null> {
  const inTauri = env.inTauri ?? isTauriRuntime();
  if (inTauri) return null;

  const nav =
    typeof navigator !== 'undefined' ? (navigator as Navigator & { userAgentData?: NavigatorUADataLike }) : null;
  const userAgent = env.userAgent ?? nav?.userAgent ?? '';
  const navPlatform = env.platform ?? nav?.platform ?? '';
  const uaData = env.userAgentData !== undefined ? env.userAgentData : (nav?.userAgentData ?? null);

  let hiPlatform = uaData?.platform || '';
  let hiArch = '';
  let hiMobile = uaData?.mobile;

  if (uaData && typeof uaData.getHighEntropyValues === 'function') {
    try {
      const vals = await uaData.getHighEntropyValues(['platform', 'architecture', 'bitness']);
      if (typeof vals?.platform === 'string' && vals.platform) hiPlatform = vals.platform;
      if (typeof vals?.architecture === 'string' && vals.architecture) hiArch = vals.architecture;
      if (typeof vals?.mobile === 'boolean') hiMobile = vals.mobile;
    } catch {
      // Fall back to low-entropy UA / WebGL heuristics.
    }
  }

  if (isMobileEnvironment(userAgent, hiMobile)) return null;

  const combinedPlatform = `${hiPlatform} ${navPlatform} ${userAgent}`.toLowerCase();

  if (/\b(?:macos|mac os|macintosh|macintel|darwin)\b/.test(combinedPlatform)) {
    const renderer = env.webglRenderer !== undefined ? env.webglRenderer : probeWebglRenderer();
    return buildDesktopDownloadTarget(resolveMacTarget(hiArch, renderer), locale);
  }

  if (/\b(?:windows|win32|win64|wow64)\b/.test(combinedPlatform)) {
    return buildDesktopDownloadTarget('windows-x64', locale);
  }

  if (/\b(?:linux|x11|cros|chrome os)\b/.test(combinedPlatform)) {
    return buildDesktopDownloadTarget('linux-x64', locale);
  }

  return null;
}
