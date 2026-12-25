/**
 * Smart OS and CPU architecture desktop installer resolver (`src/net/desktopDownload.ts`).
 *
 * Used on https://malfuture.com to wire the "Desktop App" download pill directly to the
 * matching multilingual installer on GitHub Releases (e.g., Apple Silicon vs Intel
 * macOS, Windows x64, Linux x64). Returns `null` inside the Tauri desktop app or on mobile.
 */

import { isTauriRuntime } from './tauriRuntime.js';

export type DesktopTargetId = 'macos-arm64' | 'macos-x64' | 'windows-x64' | 'linux-x64';
export type DesktopPlatformId = 'macos' | 'windows' | 'linux';
export type DesktopIconPlatform = DesktopPlatformId | 'generic';

export interface DesktopDownloadTarget {
  target: DesktopTargetId;
  platform: DesktopPlatformId;
  platformLabel: 'macOS' | 'Windows' | 'Linux';
  filename: string;
  url: string;
}

export interface DesktopDownloadCopySpec {
  platform: DesktopIconPlatform;
  buttonKey: string;
  buttonFallback: string;
  titleKey: string;
  titleFallback: string;
}

export interface DesktopPlatformIconSpec {
  platform: DesktopIconPlatform;
  viewBox: string;
  style: 'fill' | 'stroke';
  pathD: string;
  fillRule?: 'evenodd';
  strokeWidth?: string;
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

export const RELEASE_LATEST_URL = 'https://github.com/ccheney/malfuture/releases/latest';
const RELEASE_DOWNLOAD_BASE = `${RELEASE_LATEST_URL}/download`;

const ARTIFACT_BY_TARGET: Record<
  DesktopTargetId,
  { suffix: string; platform: DesktopPlatformId; platformLabel: 'macOS' | 'Windows' | 'Linux' }
> = {
  'macos-arm64': { suffix: 'macos-arm64.dmg', platform: 'macos', platformLabel: 'macOS' },
  'macos-x64': { suffix: 'macos-x64.dmg', platform: 'macos', platformLabel: 'macOS' },
  'windows-x64': { suffix: 'windows-x64-setup.exe', platform: 'windows', platformLabel: 'Windows' },
  'linux-x64': { suffix: 'linux-x64.AppImage', platform: 'linux', platformLabel: 'Linux' },
};

export const DESKTOP_DOWNLOAD_COPY_BY_PLATFORM: Readonly<Record<DesktopIconPlatform, DesktopDownloadCopySpec>> =
  Object.freeze({
    macos: Object.freeze({
      platform: 'macos',
      buttonKey: 'html.splash.downloadDesktopBtnMacos',
      buttonFallback: 'Download macOS App',
      titleKey: 'html.splash.downloadDesktopTitleMacos',
      titleFallback: 'Download MALFUTURE desktop app for macOS',
    }),
    windows: Object.freeze({
      platform: 'windows',
      buttonKey: 'html.splash.downloadDesktopBtnWindows',
      buttonFallback: 'Download Windows App',
      titleKey: 'html.splash.downloadDesktopTitleWindows',
      titleFallback: 'Download MALFUTURE desktop app for Windows',
    }),
    linux: Object.freeze({
      platform: 'linux',
      buttonKey: 'html.splash.downloadDesktopBtnLinux',
      buttonFallback: 'Download Linux App',
      titleKey: 'html.splash.downloadDesktopTitleLinux',
      titleFallback: 'Download MALFUTURE desktop app for Linux',
    }),
    generic: Object.freeze({
      platform: 'generic',
      buttonKey: 'html.splash.downloadDesktopBtn',
      buttonFallback: 'Download Desktop App',
      titleKey: 'html.splash.downloadDesktopTitleGeneric',
      titleFallback: 'Download MALFUTURE desktop app',
    }),
  });

export const DESKTOP_PLATFORM_ICONS: Readonly<Record<DesktopIconPlatform, DesktopPlatformIconSpec>> = Object.freeze({
  macos: Object.freeze({
    platform: 'macos',
    viewBox: '-0.5 -0.5 17 17',
    style: 'fill',
    pathD:
      'M11.182.008C11.148-.03 9.923.023 8.857 1.18c-1.066 1.156-.902 2.482-.878 2.516s1.52.087 2.475-1.258.762-2.391.728-2.43m3.314 11.733c-.048-.096-2.325-1.234-2.113-3.422s1.675-2.789 1.698-2.854-.597-.79-1.254-1.157a3.7 3.7 0 0 0-1.563-.434c-.108-.003-.483-.095-1.254.116-.508.139-1.653.589-1.968.607-.316.018-1.256-.522-2.267-.665-.647-.125-1.333.131-1.824.328-.49.196-1.422.754-2.074 2.237-.652 1.482-.311 3.83-.067 4.56s.625 1.924 1.273 2.796c.576.984 1.34 1.667 1.659 1.899s1.219.386 1.843.067c.502-.308 1.408-.485 1.766-.472.357.013 1.061.154 1.782.539.571.197 1.111.115 1.652-.105.541-.221 1.324-1.059 2.238-2.758q.52-1.185.473-1.282',
  }),
  windows: Object.freeze({
    platform: 'windows',
    viewBox: '0 0 16 16',
    style: 'fill',
    pathD: 'M1.5 1.5h5.75v5.75H1.5zm7.25 0h5.75v5.75H8.75zM1.5 8.75h5.75v5.75H1.5zm7.25 0h5.75v5.75H8.75z',
  }),
  linux: Object.freeze({
    platform: 'linux',
    viewBox: '0 0 16 16',
    style: 'fill',
    fillRule: 'evenodd',
    pathD:
      'M8 1C6.15 1 4.95 2.35 4.95 4.25c0 .75.15 1.3.3 1.75C3.9 7.1 2.55 8.85 2.05 10.55c-.22.72.24 1.25.88 1.05.58-.18 1.18-.68 1.62-1.35.02.98.3 1.85.85 2.48-.88.24-1.95.62-2.25 1.24-.22.45.14.98.78 1.02 1.02.06 2.15-.18 2.95-.55.34-.16.6-.46.72-.78.13.02.26.03.4.03s.27-.01.4-.03c.12.32.38.62.72.78.8.37 1.93.61 2.95.55.64-.04 1-.57.78-1.02-.3-.62-1.37-1-2.25-1.24.55-.63.83-1.5.85-2.48.44.67 1.04 1.17 1.62 1.35.64.2 1.1-.33.88-1.05-.5-1.7-1.85-3.45-3.2-4.55.15-.45.3-1 .3-1.75C11.05 2.35 9.85 1 8 1ZM6.75 3.1a.65.65 0 1 0 0 1.3.65.65 0 0 0 0-1.3Zm2.5 0a.65.65 0 1 0 0 1.3.65.65 0 0 0 0-1.3ZM6.75 4.75h2.5L8 5.95 6.75 4.75ZM8 6.85c-1.52 0-2.55 1.45-2.55 3.25 0 1.65 1.02 2.75 2.55 2.75s2.55-1.1 2.55-2.75c0-1.8-1.03-3.25-2.55-3.25Z',
  }),
  generic: Object.freeze({
    platform: 'generic',
    viewBox: '0 0 16 16',
    style: 'stroke',
    strokeWidth: '1.6',
    pathD: 'M8 2v8M4.5 6.8L8 10.3l3.5-3.5M2.5 13h11',
  }),
});

export function getDesktopDownloadCopySpec(platform?: DesktopPlatformId | null): DesktopDownloadCopySpec {
  return DESKTOP_DOWNLOAD_COPY_BY_PLATFORM[platform ?? 'generic'] ?? DESKTOP_DOWNLOAD_COPY_BY_PLATFORM.generic;
}

export function getDesktopPlatformIconSpec(platform?: DesktopIconPlatform | null): DesktopPlatformIconSpec {
  return DESKTOP_PLATFORM_ICONS[platform ?? 'generic'] ?? DESKTOP_PLATFORM_ICONS.generic;
}

export function buildDesktopDownloadTarget(target: DesktopTargetId): DesktopDownloadTarget {
  const spec = ARTIFACT_BY_TARGET[target];
  const filename = `MALFUTURE-${spec.suffix}`;
  return {
    target,
    platform: spec.platform,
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

function resolveMacTarget(archHint: string, webglRenderer: () => string | null): 'macos-arm64' | 'macos-x64' {
  const arch = archHint.toLowerCase();
  if (arch.includes('arm') || arch.includes('aarch64')) return 'macos-arm64';
  if (arch.includes('x86') || arch.includes('amd64') || arch.includes('intel')) return 'macos-x64';
  const renderer = (webglRenderer() || '').toLowerCase();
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
 * Resolves the best native desktop installer for the visitor's OS and CPU architecture.
 * Returns `null` inside the Tauri desktop app or on mobile devices.
 */
export async function detectDesktopDownloadTarget(env: DesktopDetectEnv = {}): Promise<DesktopDownloadTarget | null> {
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
    // A probe makes a whole WebGL context, so ask only when the browser does not name the processor.
    const renderer = () => (env.webglRenderer !== undefined ? env.webglRenderer : probeWebglRenderer());
    return buildDesktopDownloadTarget(resolveMacTarget(hiArch, renderer));
  }

  if (/\b(?:windows|win32|win64|wow64)\b/.test(combinedPlatform)) {
    return buildDesktopDownloadTarget('windows-x64');
  }

  if (/\b(?:linux|x11|cros|chrome os)\b/.test(combinedPlatform)) {
    return buildDesktopDownloadTarget('linux-x64');
  }

  return null;
}
