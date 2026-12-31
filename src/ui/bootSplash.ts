/**
 * Animated Boot Splash Controller for MALFUTURE: NEON MONOLITH.
 * Drives the #boot-fx-canvas (neon embers, mist streaks, hexagonal monolith radar reticle,
 * and progressive link-by-link `worldGraph` road network during match loading),
 * staged WebGL2/simulation boot progress, active map name + MapTheme line, rotating tactical tips,
 * audio unlock/mute pill, and 480ms crossfade dismissal with a 1.3s minimum presentation floor.
 */

import { claimDesktopOffer } from './browserEntry.js';
import { clamp } from '../engine/math.js';
import { getLocalizedMapName, getLocalizedThemeDesc, getLocalizedThemeName } from '../i18n/catalogFormat.js';
import { t } from '../i18n/format.js';
import { resolveMapTheme } from '../game/map/mapThemes.js';
import type { GameModeId, MapTheme, SiegePortalDef } from '../game/types.js';
import {
  RELEASE_LATEST_URL,
  detectDesktopDownloadTarget,
  getDesktopDownloadCopySpec,
  getDesktopPlatformIconSpec,
  type DesktopDownloadTarget,
  type DesktopIconPlatform,
} from '../net/desktopDownload.js';
import { detectWebCryptoPqcSupport } from '../net/pqc.js';
import {
  drawWorldGraphDiagram,
  extractWorldGraphDiagramData,
  resolveThemeAccentColor,
  type WorldGraphDiagramData,
  type WorldGraphDrawStats,
  type WorldGraphSource,
} from './worldGraphDiagram.js';

export { drawWorldGraphDiagram, extractWorldGraphDiagramData, resolveThemeAccentColor };

// These tips show on the boot splash, before a faction is chosen, so they keep the generic
// unit and building names on purpose (#125); in-match text uses the faction lore names.
export const BOOT_TACTICAL_TIPS: readonly string[] = Object.freeze([
  'Vitrix runs out. Expand toward Voltaic and Starfire fields before your rivals claim them.',
  'Each Alloy Smelter comes with a free Salvage Crawler. Give it an escort for the trip to the central scrap yards.',
  'Upgrade your Construction Yard from Tier I to Tier IV to raise your population cap to 120.',
  'Even through the storm clouds of the Fog of War, you can see the faint glow of distant Megacity districts.',
  'Hide a squad in a Stealth Bio-Park to catch enemy Salvage Crawlers on the flank.',
  'With a Salvage Crawler selected, right-click a scrap field or a wreck to haul Alloy back to base.',
  'Press [Space] to pause and mute, [T] to open the Tech Tree or [H] to jump to your Yard.',
  'From the lobby you can host or join an online skirmish for 2–6 players.',
]);

const EMBER_COLORS = ['#2cf6ff', '#f5b93b', '#c842ff', '#9eff38', '#7ef9ff'];

export interface BootMusicStateLike {
  title?: string;
  muted?: boolean;
  unlocked?: boolean;
}

export interface BootMusicLike {
  unlocked?: boolean;
  muted?: boolean;
  unlock?: () => void;
  getState?: () => BootMusicStateLike | null;
}

export interface BootMatchContext {
  mapId?: string;
  mapName?: string;
  mapTheme?: MapTheme | string | null;
  themeLabel?: string;
  gameMode?: GameModeId;
  worldGraph?: WorldGraphSource;
  breachPortals?: ReadonlyArray<Partial<SiegePortalDef>> | null;
  mapSize?: number;
  linkProgress?: number;
  revealedLinks?: number;
}

export interface BootSplashOptions {
  music?: BootMusicLike | null;
  onUnlockAudio?: (() => void) | null;
  onToggleMute?: (() => void) | null;
  minDisplayMs?: number;
  fadeDurationMs?: number;
  matchContext?: BootMatchContext | null;
}

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  color: string;
}

interface MistStreak {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
  alpha: number;
  tint: string;
}

export interface DesktopDownloadLinkLike {
  href: string;
  hidden: boolean | string;
  setAttribute(name: string, value: string): void;
  removeAttribute?(name: string): void;
  querySelector?(selector: string): Element | null;
}

/**
 * Updates a desktop download link (`#boot-desktop-download` or `#lobby-desktop-download`) with the
 * matching OS installer URL, platform logo SVG, and OS-specific `data-i18n*` keys so
 * subsequent locale changes keep the platform-specific label and tooltip instead of reverting.
 */
export function applyDesktopDownloadButton(
  link: DesktopDownloadLinkLike,
  target: DesktopDownloadTarget | null,
  opts: { revealFallback?: boolean } = {}
): void {
  const platform: DesktopIconPlatform = target?.platform ?? 'generic';
  const copy = getDesktopDownloadCopySpec(target?.platform ?? null);
  const icon = getDesktopPlatformIconSpec(platform);
  const labelText = t(copy.buttonKey, undefined, copy.buttonFallback);
  const tipText = t(copy.titleKey, undefined, copy.titleFallback);

  if (target) {
    link.href = target.url;
    link.setAttribute('download', target.filename);
  } else {
    link.href = RELEASE_LATEST_URL;
    link.removeAttribute?.('download');
  }

  link.setAttribute('data-desktop-platform', platform);
  link.setAttribute('data-i18n-title', copy.titleKey);
  link.setAttribute('data-i18n-aria', copy.titleKey);
  link.setAttribute('title', tipText);
  link.setAttribute('aria-label', tipText);

  const labelEl =
    typeof link.querySelector === 'function' ? (link.querySelector('[data-i18n]') ?? link.querySelector('span')) : null;
  if (labelEl) {
    labelEl.setAttribute('data-i18n', copy.buttonKey);
    labelEl.textContent = labelText;
  }

  const svgEl = typeof link.querySelector === 'function' ? link.querySelector('svg') : null;
  if (svgEl) {
    svgEl.setAttribute('viewBox', icon.viewBox);
    svgEl.setAttribute('data-platform-icon', icon.platform);
    svgEl.setAttribute('data-icon-style', icon.style);
    if (icon.style === 'fill') {
      svgEl.setAttribute('fill', 'currentColor');
      svgEl.removeAttribute('stroke');
      svgEl.removeAttribute('stroke-width');
      svgEl.removeAttribute('stroke-linecap');
      svgEl.removeAttribute('stroke-linejoin');
    } else {
      svgEl.setAttribute('fill', 'none');
      svgEl.setAttribute('stroke', 'currentColor');
      svgEl.setAttribute('stroke-width', icon.strokeWidth ?? '1.6');
      svgEl.setAttribute('stroke-linecap', 'round');
      svgEl.setAttribute('stroke-linejoin', 'round');
    }

    const pathEl = typeof svgEl.querySelector === 'function' ? svgEl.querySelector('path') : null;
    if (pathEl) {
      pathEl.setAttribute('d', icon.pathD);
      if (icon.fillRule) {
        pathEl.setAttribute('fill-rule', icon.fillRule);
      } else {
        pathEl.removeAttribute('fill-rule');
      }
    }
  }

  link.hidden = !target && !opts.revealFallback;
}

export class BootSplashController {
  music: BootMusicLike | null;
  onUnlockAudio: (() => void) | null;
  onToggleMute: (() => void) | null;
  minDisplayMs: number;
  fadeDurationMs: number;
  root: HTMLElement | null;
  canvas: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  progressFillEl: HTMLElement | null;
  progressPctEl: HTMLElement | null;
  stageTextEl: HTMLElement | null;
  tipTextEl: HTMLElement | null;
  audioBtn: HTMLButtonElement | null;
  audioTitleEl: HTMLElement | null;
  audioKickerEl: HTMLElement | null;
  startWrap: HTMLElement | null;
  startBtn: HTMLButtonElement | null;
  hintEl: HTMLElement | null;
  matchMetaEl: HTMLElement | null;
  mapNameEl: HTMLElement | null;
  mapThemeEl: HTMLElement | null;
  private _worldGraphData: WorldGraphDiagramData | null;
  private _roadRevealCurrent: number;
  private _roadRevealTarget: number | null;
  private _matchAccentColor: string;
  private _activeMapTheme: MapTheme | null;
  private _eventsBound: boolean;
  private _startedAt: number;
  private _targetPct: number;
  private _displayPct: number;
  private _rafId: number | null;
  private _tipTimer: ReturnType<typeof setInterval> | null;
  private _dismissTimer: ReturnType<typeof setTimeout> | null;
  private _floorTimer: ReturnType<typeof setTimeout> | null;
  private _dismissed: boolean;
  private _dismissing: boolean;
  private _readyToStart: boolean;
  private _desktopOffer: { link: HTMLAnchorElement; target: DesktopDownloadTarget } | null = null;
  private _startResolver: (() => void) | null;
  /** Settles as the start button appears, or the splash goes without one. */
  readonly offered: Promise<void>;
  private _offer: () => void = () => {};
  private _lastStageLabel: string;
  private _tipIndex: number;
  private _embers: EmberParticle[];
  private _mistStreaks: MistStreak[];
  private _mistGradCache: CanvasGradient[];
  private _mistGradWidth: number;
  private _sweepGradCache: CanvasGradient | null;
  private _sweepGradKey: string;
  private _width: number;
  private _height: number;
  private _dpr: number;
  private _onRootPointerDown: (e: PointerEvent) => void;
  private _onAudioBtnClick: (e: MouseEvent) => void;
  private _onStartBtnClick: (e: MouseEvent) => void;
  private _onKeyDown: (e: KeyboardEvent) => void;
  private _onResize: () => void;

  constructor({
    music = null,
    onUnlockAudio = null,
    onToggleMute = null,
    minDisplayMs = 1320,
    fadeDurationMs = 480,
    matchContext = null,
  }: BootSplashOptions = {}) {
    this.music = music;
    this.onUnlockAudio = typeof onUnlockAudio === 'function' ? onUnlockAudio : null;
    this.onToggleMute = typeof onToggleMute === 'function' ? onToggleMute : null;
    this.minDisplayMs = Math.max(0, Number(minDisplayMs) || 1320);
    this.fadeDurationMs = Math.max(0, Number(fadeDurationMs) || 480);

    this.root = typeof document !== 'undefined' ? document.getElementById('boot-splash') : null;
    this.canvas =
      typeof document !== 'undefined' ? (document.getElementById('boot-fx-canvas') as HTMLCanvasElement | null) : null;
    this.ctx = this.canvas?.getContext?.('2d') || null;
    this.progressFillEl = typeof document !== 'undefined' ? document.getElementById('boot-progress-fill') : null;
    this.progressPctEl = typeof document !== 'undefined' ? document.getElementById('boot-progress-pct') : null;
    this.stageTextEl = typeof document !== 'undefined' ? document.getElementById('boot-stage-text') : null;
    this.tipTextEl = typeof document !== 'undefined' ? document.getElementById('boot-tip-text') : null;
    this.audioBtn =
      typeof document !== 'undefined' ? (document.getElementById('boot-audio-btn') as HTMLButtonElement | null) : null;
    this.audioTitleEl = typeof document !== 'undefined' ? document.getElementById('boot-audio-title') : null;
    this.audioKickerEl = (this.audioBtn?.querySelector?.('.boot-audio-kicker') as HTMLElement | null) || null;
    this.startWrap = typeof document !== 'undefined' ? document.getElementById('boot-start-wrap') : null;
    this.startBtn =
      typeof document !== 'undefined' ? (document.getElementById('boot-start-btn') as HTMLButtonElement | null) : null;
    this.hintEl = (this.root?.querySelector?.('.boot-hint') as HTMLElement | null) || null;
    this.matchMetaEl = typeof document !== 'undefined' ? document.getElementById('boot-match-meta') : null;
    this.mapNameEl = typeof document !== 'undefined' ? document.getElementById('boot-map-name') : null;
    this.mapThemeEl = typeof document !== 'undefined' ? document.getElementById('boot-map-theme') : null;
    const pqcInfoEl = typeof document !== 'undefined' ? document.getElementById('boot-pqc-info') : null;
    const versionEl = typeof document !== 'undefined' ? document.getElementById('boot-version') : null;
    if (versionEl && typeof __MALFUTURE_VERSION__ === 'string' && __MALFUTURE_VERSION__.trim()) {
      versionEl.textContent = `v${__MALFUTURE_VERSION__.trim()}`;
    }
    if (pqcInfoEl) {
      // Gate the post-quantum badge truthfully: only reveal when native WebCrypto PQC
      // or the Tauri Rust FIPS 203/204 backend is actually active (hidden in Safari/Firefox web).
      pqcInfoEl.hidden = true;
      void detectWebCryptoPqcSupport().then((caps) => {
        pqcInfoEl.hidden = !caps.supported;
      });
    }
    if (typeof document !== 'undefined') {
      const intro = document.getElementById('boot-desktop-download') as HTMLAnchorElement | null;
      const home = document.getElementById('lobby-desktop-download') as HTMLAnchorElement | null;
      if (intro || home) {
        // Resolve while loading. A late or unavailable platform hint must never delay play.
        void detectDesktopDownloadTarget()
          .then((target) => {
            if (!target) return;
            if (home) applyDesktopDownloadButton(home, target);
            if (intro) this._desktopOffer = { link: intro, target };
          })
          .catch(() => {});
      }
    }

    this._worldGraphData = null;
    this._roadRevealCurrent = 0;
    this._roadRevealTarget = null;
    this._matchAccentColor = '#2cf6ff';
    this._activeMapTheme = null;
    this._eventsBound = false;
    this.offered = new Promise((resolve) => (this._offer = resolve));

    // The page has shown the splash since its first paint, long before this script ran.
    this._startedAt = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? performance.now();
    this._targetPct = 4;
    this._displayPct = 0;
    this._rafId = null;
    this._tipTimer = null;
    this._dismissTimer = null;
    this._floorTimer = null;
    this._dismissed = false;
    this._dismissing = false;
    this._readyToStart = false;
    this._startResolver = null;
    this._lastStageLabel = '';
    this._tipIndex = Math.floor(Math.random() * BOOT_TACTICAL_TIPS.length);

    this._embers = [];
    this._mistStreaks = [];
    this._mistGradCache = [];
    this._mistGradWidth = 0;
    this._sweepGradCache = null;
    this._sweepGradKey = '';
    this._width = 1280;
    this._height = 720;
    this._dpr = 1;

    this._onRootPointerDown = (e: PointerEvent) => {
      if (this._dismissed) return;
      if (e.target instanceof Element && e.target.closest('a, button:not(#boot-start-btn)')) return;
      if (this.audioBtn && e.target instanceof Node && this.audioBtn.contains(e.target)) return;
      this._unlockMusic();
    };

    this._onAudioBtnClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (this._dismissed) return;
      const wasUnlocked = Boolean(this.music?.unlocked);
      const wasMuted = Boolean(this.music?.muted);
      this._unlockMusic();
      if ((wasUnlocked || wasMuted) && this.onToggleMute) {
        this.onToggleMute();
      }
      this.syncAudio();
    };

    this._onStartBtnClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this._triggerStart();
    };

    this._onKeyDown = (e: KeyboardEvent) => {
      if (!this._readyToStart || this._dismissed || this._dismissing) return;
      if (e.target instanceof Element && e.target.closest('a, button:not(#boot-start-btn)')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this._triggerStart();
      }
    };

    this._onResize = () => this._resizeCanvas();

    if (this.root) {
      this._ensureMatchMetaDom();
      this._initParticles();
      this._resizeCanvas();
      this._bindEvents();
      this._applyTip(this._tipIndex);
      this.setStage(6, t('uiFront.boot.stage.initConsole', undefined, 'INITIALIZING TACTICAL CONSOLE'));
      this.syncAudio();
      if (matchContext) {
        this.setMatchContext(matchContext);
      }
      this._startLoop();
    } else if (matchContext) {
      this.setMatchContext(matchContext);
    }
  }

  _ensureMatchMetaDom(): void {
    if (!this.root || typeof document === 'undefined') return;
    if (this.matchMetaEl && this.mapNameEl && this.mapThemeEl) return;

    const existing = this.root.querySelector?.('#boot-match-meta') as HTMLElement | null;
    if (existing) {
      this.matchMetaEl = existing;
      this.mapNameEl = existing.querySelector?.('#boot-map-name') as HTMLElement | null;
      this.mapThemeEl = existing.querySelector?.('#boot-map-theme') as HTMLElement | null;
      return;
    }

    const meta = document.createElement('div');
    meta.id = 'boot-match-meta';
    meta.className = 'boot-match-meta';
    meta.hidden = true;

    const kicker = document.createElement('span');
    kicker.className = 'boot-match-kicker';
    kicker.textContent = t('uiFront.boot.sectorDeployment', undefined, 'SECTOR DEPLOYMENT');

    const nameEl = document.createElement('div');
    nameEl.id = 'boot-map-name';
    nameEl.className = 'boot-map-name';

    const themeEl = document.createElement('p');
    themeEl.id = 'boot-map-theme';
    themeEl.className = 'boot-map-theme';

    meta.appendChild(kicker);
    meta.appendChild(nameEl);
    meta.appendChild(themeEl);

    const center = this.root.querySelector?.('.boot-center') as HTMLElement | null;
    const progressPanel = center?.querySelector?.('.boot-progress-panel') as HTMLElement | null;
    if (center && progressPanel && typeof center.insertBefore === 'function') {
      center.insertBefore(meta, progressPanel);
    } else if (center) {
      center.appendChild(meta);
    } else {
      this.root.appendChild(meta);
    }

    this.matchMetaEl = meta;
    this.mapNameEl = nameEl;
    this.mapThemeEl = themeEl;
  }

  _triggerStart(): void {
    if (!this._readyToStart || this._dismissed || this._dismissing) return;
    this._unlockMusic();
    const resolve = this._startResolver;
    this._startResolver = null;
    resolve?.();
  }

  _bindEvents(): void {
    if (this._eventsBound) return;
    this._eventsBound = true;
    this.root?.addEventListener('pointerdown', this._onRootPointerDown);
    this.audioBtn?.addEventListener('click', this._onAudioBtnClick);
    this.startBtn?.addEventListener('click', this._onStartBtnClick);
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize);
      window.addEventListener('keydown', this._onKeyDown);
    }
    this._tipTimer = setInterval(() => {
      this._tipIndex = (this._tipIndex + 1) % BOOT_TACTICAL_TIPS.length;
      this._applyTip(this._tipIndex);
    }, 3200);
  }

  _unlockMusic(): void {
    try {
      this.onUnlockAudio?.();
      this.music?.unlock?.();
    } catch {
      // Ignore autoplay errors before valid gesture
    }
    this.syncAudio();
  }

  _applyTip(idx: number): void {
    if (!this.tipTextEl) return;
    const tipIndex = idx % BOOT_TACTICAL_TIPS.length;
    const nextTip = t(`uiFront.boot.tip.${tipIndex}`, undefined, BOOT_TACTICAL_TIPS[tipIndex]);
    this.tipTextEl.style.opacity = '0.25';
    this.tipTextEl.textContent = nextTip;
    requestAnimationFrame(() => {
      if (this.tipTextEl) this.tipTextEl.style.opacity = '1';
    });
  }

  _initParticles(): void {
    this._embers = [];
    for (let i = 0; i < 48; i++) {
      this._embers.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.018,
        vy: -(0.018 + Math.random() * 0.042),
        size: 1.1 + Math.random() * 2.4,
        alpha: 0.25 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
        color: EMBER_COLORS[i % EMBER_COLORS.length],
      });
    }

    this._mistStreaks = [];
    for (let i = 0; i < 10; i++) {
      this._mistStreaks.push({
        x: Math.random(),
        y: 0.14 + Math.random() * 0.74,
        w: 0.18 + Math.random() * 0.28,
        h: 18 + Math.random() * 38,
        speed: (0.012 + Math.random() * 0.022) * (i % 2 === 0 ? 1 : -1),
        alpha: 0.03 + Math.random() * 0.05,
        tint: i % 3 === 0 ? '44, 246, 255' : i % 3 === 1 ? '200, 66, 255' : '124, 178, 218',
      });
    }
  }

  _resizeCanvas(): void {
    if (!this.canvas) return;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const w = Math.max(1, this.canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280));
    const h = Math.max(1, this.canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720));
    this._dpr = dpr;
    this._width = w;
    this._height = h;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  _startLoop(): void {
    if (this._rafId != null || typeof requestAnimationFrame !== 'function') return;
    let lastTs = performance.now();
    const tick = (now: number) => {
      if (this._dismissed) {
        this._rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) * 0.001));
      lastTs = now;

      // Smoothly ease progress readout toward targetPct
      if (this._displayPct < this._targetPct) {
        this._displayPct = Math.min(
          this._targetPct,
          this._displayPct + Math.max(0.8, (this._targetPct - this._displayPct) * 0.24)
        );
        this._renderProgressDom(this._displayPct);
      }

      this._drawFx(now * 0.001, dt);
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _drawFx(timeSec: number, dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this._width;
    const h = this._height;
    ctx.save();
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 1. Drifting atmospheric mist streaks (cached gradients relative to local origin)
    if (this._mistGradWidth !== w) {
      this._mistGradWidth = w;
      this._mistGradCache.length = 0;
    }
    for (let i = 0; i < this._mistStreaks.length; i++) {
      const m = this._mistStreaks[i];
      m.x += m.speed * dt;
      if (m.x > 1.3) m.x = -m.w;
      if (m.x < -m.w - 0.3) m.x = 1.1;
      const sx = m.x * w;
      const sy = m.y * h;
      const sw = m.w * w;
      let grad = this._mistGradCache[i];
      if (!grad) {
        grad = ctx.createLinearGradient(0, 0, sw, 0);
        grad.addColorStop(0, `rgba(${m.tint}, 0)`);
        grad.addColorStop(0.5, `rgba(${m.tint}, ${m.alpha})`);
        grad.addColorStop(1, `rgba(${m.tint}, 0)`);
        this._mistGradCache[i] = grad;
      }
      ctx.save();
      ctx.translate(sx, sy - m.h * 0.5);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, sw, m.h);
      ctx.restore();
    }

    // 2. Vector Hexagonal Monolith Radar Reticle behind the title lockup
    const cx = w * 0.5;
    const cy = h * 0.43;
    const baseR = Math.min(w, h) * 0.28;

    ctx.save();
    ctx.translate(cx, cy);

    // Outer dashed hexagonal frame
    ctx.save();
    ctx.rotate(timeSec * 0.08);
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.20)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * baseR;
      const py = Math.sin(a) * baseR;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();

    // Counter-rotating inner hex with monolith corner ticks
    ctx.save();
    ctx.rotate(-timeSec * 0.14);
    const innerR = baseR * 0.72;
    ctx.strokeStyle = 'rgba(200, 66, 255, 0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const px = Math.cos(a) * innerR;
      const py = Math.sin(a) * innerR;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.34)';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (innerR - 6), Math.sin(a) * (innerR - 6));
      ctx.lineTo(Math.cos(a) * (innerR + 8), Math.sin(a) * (innerR + 8));
      ctx.stroke();
    }
    ctx.restore();

    // Radar sweep wedge + concentric pulse ring (cached radial gradient per size)
    const sweepAngle = timeSec * 0.85;
    const sweepKey = `${innerR}:${baseR}`;
    if (!this._sweepGradCache || this._sweepGradKey !== sweepKey) {
      this._sweepGradKey = sweepKey;
      const sg = ctx.createRadialGradient(0, 0, innerR * 0.2, 0, 0, baseR);
      sg.addColorStop(0, 'rgba(44, 246, 255, 0.01)');
      sg.addColorStop(0.75, 'rgba(44, 246, 255, 0.07)');
      sg.addColorStop(1, 'rgba(44, 246, 255, 0.0)');
      this._sweepGradCache = sg;
    }
    ctx.fillStyle = this._sweepGradCache;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, baseR, sweepAngle - 0.42, sweepAngle);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(44, 246, 255, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(sweepAngle) * baseR, Math.sin(sweepAngle) * baseR);
    ctx.stroke();

    const pulseR = ((timeSec * 0.38) % 1) * baseR;
    const pulseAlpha = (1 - pulseR / baseR) * 0.24;
    ctx.strokeStyle = `rgba(158, 255, 56, ${pulseAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle crosshair lines
    ctx.strokeStyle = 'rgba(124, 178, 218, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-baseR * 1.18, 0);
    ctx.lineTo(-baseR * 0.82, 0);
    ctx.moveTo(baseR * 0.82, 0);
    ctx.lineTo(baseR * 1.18, 0);
    ctx.moveTo(0, -baseR * 1.15);
    ctx.lineTo(0, -baseR * 0.82);
    ctx.moveTo(0, baseR * 0.82);
    ctx.lineTo(0, baseR * 1.15);
    ctx.stroke();

    ctx.restore();

    // 2b. Active Match worldGraph Road Network (drawn progressively link-by-link; omitted on initial boot)
    if (this._worldGraphData) {
      const total = this._worldGraphData.links.length;
      if (this._roadRevealTarget !== null) {
        if (this._roadRevealCurrent < this._roadRevealTarget) {
          const stepRate = Math.max(8, total * 1.5);
          this._roadRevealCurrent = Math.min(this._roadRevealTarget, this._roadRevealCurrent + stepRate * dt);
        } else if (this._roadRevealCurrent > this._roadRevealTarget) {
          this._roadRevealCurrent = this._roadRevealTarget;
        }
      } else if (this._roadRevealCurrent < total) {
        const autoRate = Math.max(5, total * 0.65);
        this._roadRevealCurrent = Math.min(total, this._roadRevealCurrent + autoRate * dt);
      }

      const diagSize = Math.min(w, h) * 0.44;
      const dx = (w - diagSize) * 0.5;
      const dy = cy - diagSize * 0.5;
      drawWorldGraphDiagram(ctx, this._worldGraphData, {
        x: dx,
        y: dy,
        width: diagSize,
        height: diagSize,
        revealedLinks: this._roadRevealCurrent,
        drawBackdrop: false,
        compact: false,
        accentColor: this._matchAccentColor,
        alpha: 0.82,
        pulseTimeSec: timeSec,
      });
    }

    // 3. Drifting Neon Embers
    for (let i = 0; i < this._embers.length; i++) {
      const p = this._embers[i];
      p.x += (p.vx + Math.sin(timeSec * 1.4 + p.phase) * 0.008) * dt;
      p.y += p.vy * dt;
      if (p.y < -0.04) {
        p.y = 1.04;
        p.x = Math.random();
      }
      if (p.x < -0.04) p.x = 1.04;
      if (p.x > 1.04) p.x = -0.04;

      const px = p.x * w;
      const py = p.y * h;
      const flicker = 0.65 + 0.35 * Math.sin(timeSec * 3.8 + p.phase);
      ctx.globalAlpha = p.alpha * flicker;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _renderProgressDom(pct: number): void {
    const clamped = Math.max(0, Math.min(100, pct));
    if (this.progressFillEl) {
      this.progressFillEl.style.width = `${clamped.toFixed(1)}%`;
    }
    if (this.progressPctEl) {
      this.progressPctEl.textContent = `${Math.round(clamped)}%`;
    }
  }

  setMatchContext(context: BootMatchContext | null): void {
    if (!context || (!context.mapName && !context.mapId && !context.mapTheme && !context.worldGraph)) {
      this.clearMatchContext();
      return;
    }

    this._ensureMatchMetaDom();
    const resolvedTheme =
      context.mapTheme && typeof context.mapTheme === 'object'
        ? context.mapTheme
        : resolveMapTheme(context.mapId || '', typeof context.mapTheme === 'string' ? context.mapTheme : undefined);

    this._activeMapTheme = resolvedTheme;
    this._matchAccentColor = resolveThemeAccentColor(resolvedTheme);

    const defaultDeployment = t('uiFront.boot.sectorDeployment', undefined, 'SECTOR DEPLOYMENT');
    const displayName = String(
      (context.mapId ? getLocalizedMapName(context.mapId, context.mapName) : context.mapName) || defaultDeployment
    ).trim();
    const rawThemeFallback =
      context.themeLabel ||
      String(resolvedTheme.id || '')
        .replace(/_/g, ' ')
        .trim();
    const rawThemeLabel =
      context.themeLabel ||
      (resolvedTheme.id ? getLocalizedThemeName(resolvedTheme.id, rawThemeFallback) : rawThemeFallback);
    const themeTitle = rawThemeLabel ? rawThemeLabel.toUpperCase() : '';
    const themeBrief = String(
      resolvedTheme.id ? getLocalizedThemeDesc(resolvedTheme.id, resolvedTheme.brief) : resolvedTheme.brief || ''
    ).trim();
    const themeLine = themeTitle && themeBrief ? `${themeTitle} — ${themeBrief}` : themeBrief || themeTitle;

    if (this.mapNameEl) {
      this.mapNameEl.textContent = displayName.toUpperCase();
    }
    if (this.mapThemeEl) {
      this.mapThemeEl.textContent = themeLine;
    }
    const kickerEl = this.matchMetaEl?.querySelector?.('.boot-match-kicker') as HTMLElement | null;
    if (kickerEl) {
      const modeKickers: Record<string, string> = {
        siege_protocol: t('modes.siege_protocol.deploymentBanner', undefined, 'SIEGE PROTOCOL // SECTOR DEPLOYMENT'),
        monolith_siege: t('modes.monolith_siege.deploymentBanner', undefined, 'MONOLITH SIEGE // SECTOR DEPLOYMENT'),
        superweapon_race: t(
          'modes.superweapon_race.deploymentBanner',
          undefined,
          'DOOMSDAY PROTOCOL // SECTOR DEPLOYMENT'
        ),
        nomadic_mcv: t('modes.nomadic_mcv.deploymentBanner', undefined, 'NOMADIC PROTOCOL // SECTOR DEPLOYMENT'),
        tactical_gauntlet: t(
          'modes.tactical_gauntlet.deploymentBanner',
          undefined,
          'TACTICAL GAUNTLET // SECTOR DEPLOYMENT'
        ),
      };
      kickerEl.textContent = (context.gameMode && modeKickers[context.gameMode]) || defaultDeployment;
    }
    if (this.matchMetaEl) {
      this.matchMetaEl.hidden = false;
    }
    if (this.root) {
      this.root.classList.add('has-match-context');
      this.root.style?.setProperty?.('--boot-theme-accent', this._matchAccentColor);
    }

    if (context.worldGraph) {
      this.setWorldGraph(context.worldGraph, {
        mapSize: context.mapSize,
        linkProgress: context.linkProgress,
        revealedLinks: context.revealedLinks,
        accentColor: this._matchAccentColor,
        breachPortals: context.breachPortals,
      });
    }
  }

  setWorldGraph(
    source: WorldGraphSource,
    opts: {
      mapSize?: number;
      linkProgress?: number;
      revealedLinks?: number;
      accentColor?: string;
      breachPortals?: ReadonlyArray<Partial<SiegePortalDef>> | null;
    } = {}
  ): void {
    const rawPortals =
      opts.breachPortals && opts.breachPortals.length > 0
        ? opts.breachPortals
        : source && typeof source === 'object' && 'breachPortals' in source
          ? source.breachPortals
          : undefined;
    const data = extractWorldGraphDiagramData(
      rawPortals && source && typeof source === 'object' && 'places' in source
        ? { worldGraph: source, breachPortals: rawPortals, size: opts.mapSize }
        : rawPortals && source && typeof source === 'object' && ('worldGraph' in source || 'bases' in source)
          ? { ...source, breachPortals: rawPortals }
          : source,
      opts.mapSize
    );
    this._worldGraphData = data;
    if (opts.accentColor) {
      this._matchAccentColor = opts.accentColor;
    }
    const total = data.links.length;
    if (typeof opts.revealedLinks === 'number' && Number.isFinite(opts.revealedLinks)) {
      const clamped = clamp(opts.revealedLinks, 0, total);
      this._roadRevealTarget = clamped;
      this._roadRevealCurrent = clamped;
    } else if (typeof opts.linkProgress === 'number' && Number.isFinite(opts.linkProgress)) {
      const clamped = clamp(opts.linkProgress, 0, 1) * total;
      this._roadRevealTarget = clamped;
      this._roadRevealCurrent = clamped;
    } else {
      this._roadRevealTarget = null;
      this._roadRevealCurrent = 0;
    }
  }

  setRoadProgress(progressOrCount: number, isCount = false): void {
    if (!this._worldGraphData) return;
    const total = this._worldGraphData.links.length;
    const target = isCount ? clamp(progressOrCount, 0, total) : clamp(progressOrCount, 0, 1) * total;
    this._roadRevealTarget = target;
  }

  advanceRoadLink(count = 1): void {
    if (!this._worldGraphData) return;
    const total = this._worldGraphData.links.length;
    const base = this._roadRevealTarget !== null ? this._roadRevealTarget : this._roadRevealCurrent;
    this._roadRevealTarget = clamp(base + count, 0, total);
  }

  getWorldGraphState(): {
    active: boolean;
    totalLinks: number;
    targetRevealedLinks: number;
    currentRevealedLinks: number;
    bases: number;
    districts: number;
    portals: number;
    mapTheme: MapTheme | null;
  } {
    const total = this._worldGraphData?.links.length ?? 0;
    return {
      active: Boolean(this._worldGraphData),
      totalLinks: total,
      targetRevealedLinks: this._roadRevealTarget !== null ? this._roadRevealTarget : this._roadRevealCurrent,
      currentRevealedLinks: this._roadRevealCurrent,
      bases: this._worldGraphData?.bases.length ?? 0,
      districts: this._worldGraphData?.districts.length ?? 0,
      portals: this._worldGraphData?.breachPortals?.length ?? 0,
      mapTheme: this._activeMapTheme,
    };
  }

  drawWorldGraphOverlay(
    ctx: CanvasRenderingContext2D | null | undefined,
    width = this._width,
    height = this._height,
    revealedOverride?: number
  ): WorldGraphDrawStats | null {
    if (!this._worldGraphData || !ctx) return null;
    const diagSize = Math.min(width, height) * 0.44;
    const dx = (width - diagSize) * 0.5;
    const dy = height * 0.43 - diagSize * 0.5;
    const revealed =
      typeof revealedOverride === 'number'
        ? revealedOverride
        : this._roadRevealTarget !== null
          ? this._roadRevealTarget
          : this._roadRevealCurrent;

    return drawWorldGraphDiagram(ctx, this._worldGraphData, {
      x: dx,
      y: dy,
      width: diagSize,
      height: diagSize,
      revealedLinks: revealed,
      drawBackdrop: false,
      compact: false,
      accentColor: this._matchAccentColor,
      alpha: 0.82,
    });
  }

  clearMatchContext(): void {
    this._worldGraphData = null;
    this._roadRevealCurrent = 0;
    this._roadRevealTarget = null;
    this._matchAccentColor = '#2cf6ff';
    this._activeMapTheme = null;
    if (this.mapNameEl) this.mapNameEl.textContent = '';
    if (this.mapThemeEl) this.mapThemeEl.textContent = '';
    if (this.matchMetaEl) this.matchMetaEl.hidden = true;
    if (this.root) {
      this.root.classList.remove('has-match-context');
      this.root.style?.removeProperty?.('--boot-theme-accent');
    }
  }

  showForMatch(
    context: BootMatchContext,
    stagePct = 12,
    stageLabel = t('uiFront.boot.stage.generatingTopology', undefined, 'GENERATING SECTOR TOPOLOGY')
  ): void {
    this._dismissed = false;
    this._dismissing = false;
    this._readyToStart = false;
    this._startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._targetPct = stagePct;
    this._displayPct = stagePct;
    if (this.startWrap) this.startWrap.hidden = true;
    if (this.root) {
      this.root.hidden = false;
      this.root.setAttribute('aria-hidden', 'false');
      this.root.classList.remove('is-dismissing');
      this._bindEvents();
      this._resizeCanvas();
    }
    if (typeof document !== 'undefined') {
      document.body?.classList?.add('is-booting');
    }
    this.setMatchContext(context);
    this.setStage(stagePct, stageLabel);
    this._startLoop();
  }

  setStage(progressPct: number, stageLabel?: string): void {
    if (this._dismissed) return;
    const clamped = Math.max(0, Math.min(100, Number(progressPct) || 0));
    this._targetPct = Math.max(this._targetPct, clamped);
    if (this.stageTextEl && stageLabel && this._lastStageLabel !== stageLabel) {
      this._lastStageLabel = stageLabel;
      this.stageTextEl.textContent = stageLabel;
    }
    if (clamped >= 100) {
      this._displayPct = 100;
      this._renderProgressDom(100);
    }
    this.syncAudio();
  }

  syncAudio(musicState: BootMusicStateLike | null = null): void {
    const state = musicState || this.music?.getState?.() || null;
    if (!state) return;
    if (this.audioTitleEl && state.title) {
      const title = String(state.title).toUpperCase();
      this.audioTitleEl.textContent = title;
      // The chip has a fixed width and ellipsizes a long title; the tooltip keeps the full name.
      this.audioTitleEl.title = title;
    }
    if (this.audioBtn) {
      const muted = Boolean(state.muted);
      const locked = !state.unlocked;
      this.audioBtn.classList.toggle('is-muted', muted);
      this.audioBtn.classList.toggle('is-locked', locked && !muted);
      this.audioBtn.setAttribute('aria-pressed', String(muted));
      if (this.audioKickerEl) {
        this.audioKickerEl.textContent = muted
          ? t('uiFront.boot.audio.muted', undefined, 'CHILL OST · MUTED')
          : locked
            ? t('uiFront.boot.audio.locked', undefined, 'CHILL OST · CLICK TO PLAY')
            : t('uiFront.boot.audio.playing', undefined, 'CHILL OST · PLAYING');
      }
    }
  }

  /** How long until the splash has been up for its shortest time, which the start button waits for. */
  get waitMs(): number {
    return Math.max(0, this._startedAt + Math.min(this.minDisplayMs, 750) - performance.now());
  }

  private _needsStart(): boolean {
    // Native launches and unsupported browsers keep the normal Start Command action.
    if (!this._desktopOffer || !this.startWrap) return true;
    if (!claimDesktopOffer()) return false;
    const { link, target } = this._desktopOffer;
    applyDesktopDownloadButton(link, target);
    this.root?.classList.add('is-desktop-offer');
    return true;
  }

  /** Wait for a first launch gesture when needed, and for the scene underneath to be ready. */
  async complete({
    instant = false,
    waitForStart = true,
    until,
  }: { instant?: boolean; waitForStart?: boolean; until?: Promise<void> } = {}): Promise<void> {
    if (instant) await until;
    if (this._dismissed) return;
    this.setStage(100, t('uiFront.boot.stage.ready', undefined, 'SYSTEMS ONLINE — READY TO DEPLOY'));

    if (instant) {
      this.skipImmediate();
      return;
    }

    const { waitMs } = this;
    if (waitMs > 0) {
      await new Promise<void>((resolve) => {
        this._floorTimer = setTimeout(resolve, waitMs);
      });
    }
    if (this._dismissed) return;

    this._offer();
    if (waitForStart && this.startBtn && this._needsStart()) {
      this._readyToStart = true;
      if (this.startWrap) this.startWrap.hidden = false;
      if (this.hintEl) {
        this.hintEl.textContent = t('uiFront.boot.footerHint', undefined, 'NO ADS // NO COOKIES // OPEN SOURCE');
      }
      this.startBtn.focus?.({ preventScroll: true });
      await new Promise<void>((resolve) => {
        this._startResolver = resolve;
      });
    }
    await until;
    if (this._dismissed) return;

    this._dismissing = true;
    if (this.root) {
      this.root.classList.add('is-dismissing');
    }
    if (typeof document !== 'undefined') {
      document.body?.classList.remove('is-booting');
    }

    await new Promise<void>((resolve) => {
      this._dismissTimer = setTimeout(resolve, this.fadeDurationMs);
    });
    this.destroy();
  }

  skipImmediate(): void {
    if (this._dismissed) return;
    const resolve = this._startResolver;
    this._startResolver = null;
    if (typeof document !== 'undefined') {
      document.body?.classList.remove('is-booting');
    }
    this.destroy();
    resolve?.();
  }

  destroy(): void {
    if (this._dismissed) return;
    this._dismissed = true;
    this._offer();
    this._dismissing = false;
    this._readyToStart = false;
    this._eventsBound = false;
    const resolve = this._startResolver;
    this._startResolver = null;
    resolve?.();
    if (this._rafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this._tipTimer != null) {
      clearInterval(this._tipTimer);
      this._tipTimer = null;
    }
    if (this._floorTimer != null) {
      clearTimeout(this._floorTimer);
      this._floorTimer = null;
    }
    if (this._dismissTimer != null) {
      clearTimeout(this._dismissTimer);
      this._dismissTimer = null;
    }
    this.root?.removeEventListener('pointerdown', this._onRootPointerDown);
    this.audioBtn?.removeEventListener('click', this._onAudioBtnClick);
    this.startBtn?.removeEventListener('click', this._onStartBtnClick);
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
      window.removeEventListener('keydown', this._onKeyDown);
    }
    if (this.root) {
      this.root.classList.remove('is-dismissing', 'is-desktop-offer');
      if (this._desktopOffer) this._desktopOffer.link.hidden = true;
      this.root.hidden = true;
      this.root.setAttribute('aria-hidden', 'true');
    }
  }
}
