/**
 * HtmlSignageAtlas — Live HTML-in-Canvas (`content="drawable"` + `gl.texElementSubImage2D`)
 * cyberpunk signage texture atlas with seamless Canvas2D fallback.
 *
 * Packs 16 reactive signage tiles into a single 2048x1024 RGBA8 texture atlas:
 *  - 0..3   : Wide Billboards (512x256)
 *  - 4..7   : Tall Neo-Tokyo Vertical Blades (256x512)
 *  - 8..11  : Square Holo-Ads & Monument Plaques (256x256)
 *  - 12..15 : Ultra-Wide Ticker & Maglev Marquees (512x128)
 */

import { clamp } from './math.js';
import { createTexture2D } from './gl.js';

export const SIGNAGE_ATLAS_WIDTH = 2048;
export const SIGNAGE_ATLAS_HEIGHT = 1024;
export const SIGNAGE_UPDATE_INTERVAL_MS = 80; // 12.5 Hz throttled upload (< 0.5 ms/frame)

export type SignageSlotKind = 'wide' | 'tall' | 'square' | 'marquee';

export interface SignageSlotDef {
  id: string;
  kind: SignageSlotKind;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SignageBountyInfo {
  targetFaction: string;
  reward: number;
}

export interface SignageState {
  time: number;
  disasterReentry: number;
  ionStorm: number;
  acidSurge: number;
  weatherNight: number;
  weatherWetness: number;
  marketRate: number;
  marketTrend: number;
  bounty: SignageBountyInfo | null;
  trainStatus: string;
  trainEtaSec: number;
  dominantFaction: string;
}

export interface SignageTileDescriptor {
  kicker: string;
  title: string;
  sub: string;
  border: string;
  accent: string;
  alert: boolean;
  ion: boolean;
}

interface SignageTileRefs {
  el: HTMLDivElement;
  kicker: HTMLDivElement;
  title: HTMLDivElement;
  sub: HTMLDivElement;
}

interface DrawableCanvasLike extends HTMLCanvasElement {
  requestPaint?: () => void;
}

interface DrawableWebGL2Context extends WebGL2RenderingContext {
  texElementSubImage2D?: (
    target: number,
    level: number,
    xoffset: number,
    yoffset: number,
    formatOrElement: number | HTMLElement,
    type?: number,
    element?: HTMLElement
  ) => void;
}

export const SIGNAGE_SLOTS: readonly SignageSlotDef[] = [
  // Row 0: 4 Wide Billboards (512x256)
  { id: 'wide_market', kind: 'wide', x: 0, y: 0, w: 512, h: 256 },
  { id: 'wide_bounty', kind: 'wide', x: 512, y: 0, w: 512, h: 256 },
  { id: 'wide_faction', kind: 'wide', x: 1024, y: 0, w: 512, h: 256 },
  { id: 'wide_synth', kind: 'wide', x: 1536, y: 0, w: 512, h: 256 },

  // Left half rows 1-2: 4 Tall Vertical Blades (256x512)
  { id: 'tall_kanji', kind: 'tall', x: 0, y: 256, w: 256, h: 512 },
  { id: 'tall_hotel', kind: 'tall', x: 256, y: 256, w: 256, h: 512 },
  { id: 'tall_ramen', kind: 'tall', x: 512, y: 256, w: 256, h: 512 },
  { id: 'tall_corp', kind: 'tall', x: 768, y: 256, w: 256, h: 512 },

  // Right half top: 4 Square Holo-Ads (256x256)
  { id: 'sq_monument', kind: 'square', x: 1024, y: 256, w: 256, h: 256 },
  { id: 'sq_telemetry', kind: 'square', x: 1280, y: 256, w: 256, h: 256 },
  { id: 'sq_hazard', kind: 'square', x: 1536, y: 256, w: 256, h: 256 },
  { id: 'sq_bazaar', kind: 'square', x: 1792, y: 256, w: 256, h: 256 },

  // Right half mid: 4 Ultra-Wide Marquees (512x128)
  { id: 'marq_maglev', kind: 'marquee', x: 1024, y: 512, w: 512, h: 128 },
  { id: 'marq_ticker', kind: 'marquee', x: 1536, y: 512, w: 512, h: 128 },
  { id: 'marq_mall', kind: 'marquee', x: 1024, y: 640, w: 512, h: 128 },
  { id: 'marq_alert', kind: 'marquee', x: 1536, y: 640, w: 512, h: 128 },
];

export const SIGNAGE_SLOTS_BY_KIND: Record<string, readonly number[]> = {
  wide: [0, 1, 2, 3],
  tall: [4, 5, 6, 7],
  square: [8, 9, 10, 11],
  marquee: [12, 13, 14, 15],
  maglev: [12],
  market: [0, 14],
  bounty: [1, 13],
  hotel: [5],
  ramen: [6, 11],
  monument: [8, 9],
};

interface FactionSignageBrand {
  name: string;
  slogan: string;
  primary: string;
  accent: string;
}

const FACTION_SIGNAGE_BRANDS: Record<string, FactionSignageBrand> = {
  ironbloom: { name: 'IRONBLOOM', slogan: 'FORGE UNION // SOLIDARITY', primary: '#ff7a3c', accent: '#ffd166' },
  glassbone: { name: 'GLASSBONE', slogan: 'PRISM CORP // ZERO DEFECT', primary: '#3ce8ff', accent: '#ffd666' },
  chitin: { name: 'CHITIN SWARM', slogan: 'BIO-SYNTHESIS // EVOLVE', primary: '#52ff9c', accent: '#e05cff' },
  aurelia: { name: 'AURELIA', slogan: 'ORBITAL ELITE // SOVEREIGN', primary: '#ffe074', accent: '#62e6ff' },
  rustborn: { name: 'RUSTBORN', slogan: 'FREE SECTOR // SCRAP & FIRE', primary: '#ff5238', accent: '#ffc24a' },
};

const ATLAS_STYLE_ID = 'world-signage-atlas-styles';

/**
 * Return normalized `[u0, v0, u1, v1]` texture coordinates for atlas slot `slotIndex`.
 * `v0` corresponds to top of tile (`y`), `v1` to bottom (`y + h`) under WebGL2 default UNPACK_FLIP_Y=false.
 */
export function getAtlasSlotUv(slotIndex: number): [number, number, number, number] {
  const slot = SIGNAGE_SLOTS[slotIndex] || SIGNAGE_SLOTS[0];
  const padX = 2 / SIGNAGE_ATLAS_WIDTH;
  const padY = 2 / SIGNAGE_ATLAS_HEIGHT;
  return [
    slot.x / SIGNAGE_ATLAS_WIDTH + padX,
    slot.y / SIGNAGE_ATLAS_HEIGHT + padY,
    (slot.x + slot.w) / SIGNAGE_ATLAS_WIDTH - padX,
    (slot.y + slot.h) / SIGNAGE_ATLAS_HEIGHT - padY,
  ];
}

/**
 * Feature-detect Chrome HTML-in-Canvas support (`canvas[content="drawable"]` + `gl.texElementSubImage2D`).
 */
export function isHtmlInCanvasSupported(gl: WebGL2RenderingContext | null, canvas: HTMLCanvasElement | null): boolean {
  if (!gl || !canvas || typeof document === 'undefined') return false;
  if (typeof (gl as DrawableWebGL2Context).texElementSubImage2D !== 'function') return false;
  if (typeof (canvas as DrawableCanvasLike).requestPaint !== 'function') return false;
  return true;
}

/**
 * Extract live match reactivity state for cyberpunk billboards from simulation & env uniforms.
 * Pure & safe against partial/mocked sim objects.
 */
export function extractSignageStateFromSim(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sim: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  envUniforms: any = null,
  timeSec = 0
): SignageState {
  const dVis = sim?.disasters?.getVisualState?.() || sim?.disasters || null;
  const reentryActive = Boolean(
    dVis?.skyTint === 'reentry' || dVis?.reentryActive || dVis?.warningReticle || dVis?.warning?.active
  );
  const disasterReentry = clamp(
    envUniforms?.disasterReentry ?? (reentryActive ? (dVis?.reentryIntensity ?? dVis?.skyTintIntensity ?? 0.9) : 0),
    0,
    1.5
  );
  const ionActive = Boolean(dVis?.ionStormActive || dVis?.skyTint === 'ion');
  const ionStorm = clamp(
    envUniforms?.ionStorm ?? (ionActive ? (dVis?.ionIntensity ?? dVis?.skyTintIntensity ?? 0.9) : 0),
    0,
    1.5
  );
  const acidSurge = clamp(envUniforms?.acidLevelOffset ?? dVis?.acidLevelOffset ?? 0, 0, 2);

  // Market exchange rate (Vitrix -> Alloy); never read sim.tradeMarket when it's a method
  const market =
    typeof sim?.tradeMarket === 'object' && sim.tradeMarket !== null
      ? sim.tradeMarket
      : typeof sim?.market === 'object' && sim.market !== null
        ? sim.market
        : null;
  const stratMarketPrice = sim?.strategy?.marketPrice;
  const stratMarketDemand = sim?.strategy?.marketDemand;
  const marketRate: number = Number.isFinite(market?.vitrixToAlloyRate)
    ? market.vitrixToAlloyRate
    : Number.isFinite(market?.rate)
      ? market.rate
      : Number.isFinite(stratMarketPrice)
        ? stratMarketPrice / 100
        : 1.0 + Math.sin((timeSec || 0) * 0.25) * 0.14;
  const marketTrend: number = Number.isFinite(market?.trend)
    ? market.trend
    : Number.isFinite(stratMarketDemand)
      ? stratMarketDemand
      : Math.cos((timeSec || 0) * 0.25);

  // Active bounties (supports array or Record<teamId, { total, contributors }>)
  const rawBounties = sim?.bounties || sim?.strategy?.bounties || [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let topBounty: any = null;
  let topBountyAmt = 0;
  if (Array.isArray(rawBounties)) {
    for (let i = 0; i < rawBounties.length; i++) {
      const b = rawBounties[i];
      const amt = Number(b?.total ?? b?.reward ?? 0);
      if (b && (b.active === undefined || b.active) && amt > 0) {
        if (!topBounty || amt > topBountyAmt) {
          topBounty = b;
          topBountyAmt = amt;
        }
      }
    }
  } else if (rawBounties && typeof rawBounties === 'object') {
    for (const [key, rawVal] of Object.entries(rawBounties)) {
      if (rawVal == null) continue;
      const b =
        typeof rawVal === 'number'
          ? { total: rawVal }
          : (rawVal as {
              total?: number;
              reward?: number;
              active?: boolean;
              targetTeam?: number;
              targetFaction?: string;
              faction?: string;
            });
      const amt = Number(b.total ?? b.reward ?? 0);
      if ((b.active === undefined || b.active) && amt > 0 && (!topBounty || amt > topBountyAmt)) {
        const parsedTeam = Number(key);
        topBounty = {
          ...b,
          targetTeam: b.targetTeam ?? (Number.isFinite(parsedTeam) ? parsedTeam : undefined),
        };
        topBountyAmt = amt;
      }
    }
  }

  // Maglev train status (check sim.worldMechanics.maglev.train first)
  const maglev = sim?.worldMechanics?.maglev || null;
  const train = maglev?.train || sim?.worldMechanics?.train || sim?.maglevTrain || null;
  let trainStatus = 'ONLINE';
  let trainEtaSec = 12;
  if (train) {
    if (train.derailed || train.state === 'derailed') {
      trainStatus = 'DERAILED';
      trainEtaSec = Math.max(0, Math.round(train.derailTimer ?? 0));
    } else if (train.stopped || train.docked || train.state === 'boarding') {
      trainStatus = 'BOARDING';
      trainEtaSec = Math.max(0, Math.round(train.waitTimer ?? 4));
    } else {
      trainStatus = 'EXPRESS';
      if (Number.isFinite(train.eta)) {
        trainEtaSec = Math.max(1, Math.round(train.eta));
      } else if (Number.isFinite(train.segIdx) && Number.isFinite(train.segT)) {
        const segRem = 1.0 - clamp(Number(train.segT), 0, 1);
        const speed = Math.max(1, Number(train.speed) || 10);
        trainEtaSec = Math.max(1, Math.round((segRem * 64) / speed));
      } else {
        trainEtaSec = Math.max(1, Math.round(14 - ((timeSec || 0) % 14)));
      }
    }
  }

  // Dominant faction from teams / localTeam
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const localTeam: number = sim?.localTeam ?? sim?.playerTeam ?? 0;
  const dominantFaction: string = teams[localTeam]?.faction || teams[0]?.faction || 'ironbloom';

  return {
    time: Number.isFinite(timeSec) ? timeSec : (sim?.time ?? 0),
    disasterReentry,
    ionStorm,
    acidSurge,
    weatherNight: clamp(envUniforms?.night ?? 0, 0, 1),
    weatherWetness: clamp(envUniforms?.wetness ?? 0, 0, 1),
    marketRate,
    marketTrend,
    bounty: topBounty
      ? {
          targetFaction:
            topBounty.targetFaction || topBounty.faction || teams[topBounty.targetTeam]?.faction || 'SYNDICATE',
          reward: Math.round(topBountyAmt || 250),
        }
      : null,
    trainStatus,
    trainEtaSec,
    dominantFaction,
  };
}

function injectAtlasStylesOnce(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(ATLAS_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = ATLAS_STYLE_ID;
  style.textContent = `
    #world-signage-atlas {
      position: relative;
      width: ${SIGNAGE_ATLAS_WIDTH}px;
      height: ${SIGNAGE_ATLAS_HEIGHT}px;
      overflow: hidden;
      pointer-events: none;
      background: #060911;
      color: #eaf7ff;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      user-select: none;
    }
    #world-signage-atlas .sg-tile {
      position: absolute;
      box-sizing: border-box;
      border: 4px solid var(--sg-border, #2eeeff);
      background: radial-gradient(circle at 30% 25%, rgba(25, 45, 78, 0.96), #070a13 85%);
      padding: 16px 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      box-shadow: inset 0 0 26px rgba(46, 238, 255, 0.22);
      animation: sg-neon-flicker 4.2s ease-in-out infinite;
    }
    #world-signage-atlas .sg-tile::after {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: repeating-linear-gradient(
        to bottom,
        rgba(255, 255, 255, 0.04) 0px,
        rgba(255, 255, 255, 0.04) 2px,
        transparent 2px,
        transparent 12px
      );
    }
    #world-signage-atlas .sg-tile.is-alert {
      border-color: #ff3850;
      background: radial-gradient(circle at 50% 50%, rgba(92, 14, 22, 0.96), #140409 90%);
      animation: sg-alert-pulse 0.65s infinite alternate;
    }
    #world-signage-atlas .sg-tile.is-ion {
      border-color: #9e6dff;
      background: radial-gradient(circle at 50% 50%, rgba(44, 20, 88, 0.96), #0a0518 90%);
    }
    #world-signage-atlas .sg-kicker {
      font-size: 18px;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: var(--sg-accent, #2eeeff);
      font-weight: 700;
    }
    #world-signage-atlas .sg-title {
      font-size: 38px;
      line-height: 1.08;
      font-weight: 900;
      letter-spacing: 0.06em;
      text-shadow: 0 0 12px var(--sg-border, #2eeeff);
    }
    #world-signage-atlas .sg-sub {
      font-size: 20px;
      color: #b7d2eb;
      letter-spacing: 0.08em;
    }
    #world-signage-atlas .sg-wide .sg-sub,
    #world-signage-atlas .sg-square .sg-sub {
      padding-right: 126px;
    }
    #world-signage-atlas .sg-eq {
      position: absolute;
      right: 20px;
      bottom: 18px;
      height: 34px;
      display: flex;
      align-items: flex-end;
      gap: 4px;
      pointer-events: none;
    }
    #world-signage-atlas .sg-eq-bar {
      width: 10px;
      height: 100%;
      transform-origin: bottom center;
      background: var(--sg-border, #2eeeff);
      animation: sg-eq-bounce 0.85s ease-in-out infinite alternate;
    }
    #world-signage-atlas .sg-eq-bar:nth-child(odd) {
      background: var(--sg-accent, #ffd666);
    }
    #world-signage-atlas .sg-tall .sg-title {
      writing-mode: vertical-rl;
      text-orientation: upright;
      font-size: 36px;
      margin: auto;
      letter-spacing: 0.14em;
    }
    #world-signage-atlas .sg-marquee .sg-title {
      font-size: 32px;
      white-space: nowrap;
      animation: sg-ticker-scroll 7s linear infinite;
    }
    @keyframes sg-neon-flicker {
      0%, 92%, 100% {
        box-shadow: inset 0 0 26px rgba(46, 238, 255, 0.22);
        filter: brightness(1);
      }
      94% {
        box-shadow: inset 0 0 14px rgba(46, 238, 255, 0.10);
        filter: brightness(0.84);
      }
      96% {
        box-shadow: inset 0 0 30px rgba(46, 238, 255, 0.30);
        filter: brightness(1.08);
      }
    }
    @keyframes sg-eq-bounce {
      0% { transform: scaleY(0.24); }
      100% { transform: scaleY(1.0); }
    }
    @keyframes sg-alert-pulse {
      from { filter: brightness(0.95); }
      to { filter: brightness(1.35); }
    }
    @keyframes sg-ticker-scroll {
      0% { transform: translateX(10%); }
      50% { transform: translateX(-12%); }
      100% { transform: translateX(10%); }
    }
  `;
  document.head?.appendChild(style);
}

/**
 * Manages the 2048x1024 WebGL2 cyberpunk signage atlas texture, supporting both
 * HTML-in-Canvas (`gl.texElementSubImage2D`) and procedural Canvas2D fallback (`gl.texSubImage2D`).
 */
export class HtmlSignageAtlas {
  gl: WebGL2RenderingContext;
  canvas: DrawableCanvasLike | null;
  width: number;
  height: number;
  enabled: boolean;
  useHtmlInCanvas: boolean;
  updateIntervalMs: number;
  texture: WebGLTexture | null;
  private _texWidth: number;
  private _texHeight: number;
  private _state: SignageState;
  private _lastUploadMs: number;
  private _dirty: boolean;
  private _paintPending: boolean;
  private _atlasEl: HTMLDivElement | null;
  private _tileEls: SignageTileRefs[];
  private _tileCache: string[];
  private _boundOnPaint: (() => void) | null;
  private _fallbackCanvas: HTMLCanvasElement | OffscreenCanvas | null;
  private _fallbackCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

  constructor(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement | null = null) {
    this.gl = gl;
    this.canvas = canvas;
    this.width = SIGNAGE_ATLAS_WIDTH;
    this.height = SIGNAGE_ATLAS_HEIGHT;
    this.enabled = true;
    this.useHtmlInCanvas = false;
    this.updateIntervalMs = SIGNAGE_UPDATE_INTERVAL_MS;

    this.texture = createTexture2D(gl, this.width, this.height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });
    this._texWidth = this.width;
    this._texHeight = this.height;

    this._state = extractSignageStateFromSim(null, null, 0);
    this._lastUploadMs = -Infinity;
    this._dirty = true;
    this._paintPending = false;

    this._atlasEl = null;
    this._tileEls = [];
    this._tileCache = new Array<string>(SIGNAGE_SLOTS.length).fill('');
    this._boundOnPaint = null;

    this._fallbackCanvas = null;
    this._fallbackCtx = null;

    this._initBackend();
  }

  private _getEffectiveDpr(): number {
    const raw =
      typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
        ? Math.max(1, window.devicePixelRatio)
        : 1;
    const maxTex =
      this.gl?._caps?.maxTextureSize && this.gl._caps.maxTextureSize > 0 ? this.gl._caps.maxTextureSize : 8192;
    return Math.min(raw, Math.max(1, maxTex / Math.max(1, this.width)));
  }

  private _ensureTextureSize(useDpr: boolean): void {
    const gl = this.gl;
    if (!gl || !this.texture || gl.isContextLost?.()) return;
    const scale = useDpr ? this._getEffectiveDpr() : 1;
    const targetW = Math.max(1, Math.round(this.width * scale));
    const targetH = Math.max(1, Math.round(this.height * scale));
    if (this._texWidth === targetW && this._texHeight === targetH) return;
    this._texWidth = targetW;
    this._texHeight = targetH;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, targetW, targetH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private _initBackend(): void {
    const canvas = this.canvas;
    if (canvas && isHtmlInCanvasSupported(this.gl, canvas)) {
      try {
        if (canvas.getAttribute('content') !== 'drawable') {
          canvas.setAttribute('content', 'drawable');
        }
        injectAtlasStylesOnce();

        const root = document.createElement('div');
        root.id = 'world-signage-atlas';
        root.setAttribute('drawable', '');
        root.setAttribute('aria-hidden', 'true');

        this._tileEls = SIGNAGE_SLOTS.map((slot, slotIdx) => {
          const el = document.createElement('div');
          el.className = `sg-tile sg-${slot.kind}`;
          el.dataset.slot = slot.id;
          el.style.left = `${slot.x}px`;
          el.style.top = `${slot.y}px`;
          el.style.width = `${slot.w}px`;
          el.style.height = `${slot.h}px`;

          const kicker = document.createElement('div');
          kicker.className = 'sg-kicker';
          const title = document.createElement('div');
          title.className = 'sg-title';
          const sub = document.createElement('div');
          sub.className = 'sg-sub';

          el.appendChild(kicker);
          el.appendChild(title);
          el.appendChild(sub);

          if (slot.kind === 'wide' || slot.kind === 'square') {
            const eq = document.createElement('div');
            eq.className = 'sg-eq';
            for (let b = 0; b < 8; b++) {
              const bar = document.createElement('div');
              bar.className = 'sg-eq-bar';
              bar.style.animationDelay = `${-((slotIdx * 0.19 + b * 0.11) % 1.2).toFixed(2)}s`;
              bar.style.animationDuration = `${(0.55 + ((b * 3 + slotIdx) % 5) * 0.12).toFixed(2)}s`;
              eq.appendChild(bar);
            }
            el.appendChild(eq);
          }

          root.appendChild(el);
          return { el, kicker, title, sub };
        });

        canvas.appendChild(root);
        this._atlasEl = root;
        this.useHtmlInCanvas = true;
        this._ensureTextureSize(true);

        this._boundOnPaint = () => {
          this._paintPending = false;
          if (!this.texture || !this._atlasEl || this.gl.isContextLost?.()) return;
          try {
            this._ensureTextureSize(true);
            this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
            (this.gl as DrawableWebGL2Context).texElementSubImage2D?.(this.gl.TEXTURE_2D, 0, 0, 0, this._atlasEl);
            this.gl.bindTexture(this.gl.TEXTURE_2D, null);
          } catch {
            // Gracefully downgrade to Canvas2D fallback if runtime texElementSubImage2D rejects
            this._teardownDomBackend();
            this._initFallbackCanvas();
            this._uploadFallbackCanvas();
          }
        };
        canvas.addEventListener('paint', this._boundOnPaint);
      } catch {
        this._teardownDomBackend();
      }
    }

    if (!this.useHtmlInCanvas) {
      this._initFallbackCanvas();
    }
  }

  private _initFallbackCanvas(): void {
    this.useHtmlInCanvas = false;
    this._ensureTextureSize(false);
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = this.width;
      c.height = this.height;
      this._fallbackCanvas = c;
      this._fallbackCtx = c.getContext('2d');
    } else if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(this.width, this.height);
      this._fallbackCanvas = c;
      this._fallbackCtx = c.getContext('2d');
    }
  }

  private _teardownDomBackend(): void {
    if (this.canvas && this._boundOnPaint) {
      this.canvas.removeEventListener('paint', this._boundOnPaint);
    }
    this._boundOnPaint = null;
    if (this._atlasEl && this._atlasEl.parentNode) {
      this._atlasEl.parentNode.removeChild(this._atlasEl);
    }
    this._atlasEl = null;
    this._tileEls = [];
    this.useHtmlInCanvas = false;
  }

  private _stateChanged(next: SignageState): boolean {
    const prev = this._state;
    if (
      prev.disasterReentry !== next.disasterReentry ||
      prev.ionStorm !== next.ionStorm ||
      prev.acidSurge !== next.acidSurge ||
      prev.weatherNight !== next.weatherNight ||
      prev.weatherWetness !== next.weatherWetness ||
      prev.marketRate !== next.marketRate ||
      prev.marketTrend !== next.marketTrend ||
      prev.trainStatus !== next.trainStatus ||
      prev.trainEtaSec !== next.trainEtaSec ||
      prev.dominantFaction !== next.dominantFaction
    ) {
      return true;
    }
    const prevB = prev.bounty;
    const nextB = next.bounty;
    if (Boolean(prevB) !== Boolean(nextB)) return true;
    if (prevB && nextB && (prevB.targetFaction !== nextB.targetFaction || prevB.reward !== nextB.reward)) {
      return true;
    }
    return false;
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next && !this.enabled) {
      this._dirty = true;
    } else if (next) {
      this._dirty = true;
    }
    this.enabled = next;
  }

  updateState(partialState: Partial<SignageState> = {}): void {
    const nextState: SignageState = { ...this._state, ...partialState };
    if (this._stateChanged(nextState) || this._lastUploadMs < 0) {
      this._dirty = true;
    }
    this._state = nextState;
  }

  /**
   * Update signage state from sim & throttle GPU atlas repaint/upload to ~12.5 Hz
   * (updating promptly when `setEnabled(true)` or meaningful `updateState()` marks dirty).
   */
  update(
    sim: unknown,
    envUniforms: unknown = null,
    timeSec = 0,
    nowMs: number = performance?.now?.() ?? Date.now()
  ): void {
    if (!this.enabled) return;

    if (sim || envUniforms) {
      const nextState = extractSignageStateFromSim(sim, envUniforms, timeSec);
      if (this._stateChanged(nextState)) {
        this._dirty = true;
      }
      this._state = nextState;
    }

    if (!this._dirty && nowMs - this._lastUploadMs < this.updateIntervalMs) {
      return;
    }

    this._lastUploadMs = nowMs;
    this._dirty = false;

    const descriptors = this._buildTileDescriptors(this._state);
    if (this.useHtmlInCanvas && this._atlasEl) {
      this._syncDomTiles(descriptors);
      if (!this._paintPending && typeof this.canvas?.requestPaint === 'function') {
        this._paintPending = true;
        try {
          this.canvas.requestPaint();
        } catch {
          this._paintPending = false;
        }
      }
    } else if (this._fallbackCtx) {
      this._paintFallbackCanvas(descriptors, this._state.time || timeSec);
      this._uploadFallbackCanvas();
    }
  }

  _buildTileDescriptors(st: SignageState): SignageTileDescriptor[] {
    const reentry = (st.disasterReentry || 0) > 0.15;
    const ion = (st.ionStorm || 0) > 0.15;
    const acid = (st.acidSurge || 0) > 0.15;
    const brand = FACTION_SIGNAGE_BRANDS[st.dominantFaction] || FACTION_SIGNAGE_BRANDS.ironbloom;

    const rateStr = (st.marketRate ?? 1.0).toFixed(2);
    const trendArrow = (st.marketTrend ?? 0) >= 0 ? '▲' : '▼';
    const bountyText = st.bounty
      ? `WANTED: ${String(st.bounty.targetFaction).toUpperCase()} // ${st.bounty.reward} VTX`
      : 'SECTOR BOUNTY BOARD // ACTIVE';

    const trainText =
      st.trainStatus === 'DERAILED'
        ? 'MAGLEV // DERAILED - TRACK HAZARD'
        : st.trainStatus === 'BOARDING'
          ? `MAGLEV // BOARDING (${st.trainEtaSec}s)`
          : `MAGLEV EXPRESS // ETA ${st.trainEtaSec}s`;

    const emergencyKicker = reentry
      ? '!! ORBITAL RE-ENTRY ALERT !!'
      : ion
        ? '!! ION STORM INTERFERENCE !!'
        : acid
          ? '!! ACID SURGE WARNING !!'
          : null;

    return [
      // 0..3: Wide
      {
        kicker: emergencyKicker || 'VITRIX COMMODITIES // LIVE',
        title: reentry ? 'EVACUATE DROP ZONE' : `VTX/ALY ${rateStr} ${trendArrow}`,
        sub: reentry ? 'THERMAL IMPACT IMMINENT' : 'NEON EXCHANGE · SECTOR 04',
        border: reentry ? '#ff3850' : '#2eeeff',
        accent: '#ffd666',
        alert: reentry,
        ion,
      },
      {
        kicker: ion ? 'COMMS DISRUPTED' : 'SYNDICATE CONTRACT',
        title: ion ? 'ION INTERFERENCE' : st.bounty ? `${st.bounty.reward} VTX` : 'BOUNTY ACTIVE',
        sub: ion ? 'SHIELD CAPACITORS OVERLOADED' : bountyText,
        border: ion ? '#a970ff' : '#ff4d8d',
        accent: '#ffdf66',
        alert: reentry,
        ion,
      },
      {
        kicker: `${brand.name} CONTROL`,
        title: brand.name,
        sub: brand.slogan,
        border: brand.primary,
        accent: brand.accent,
        alert: false,
        ion,
      },
      {
        kicker: 'SYNTH BROADCAST // 88.4',
        title: acid ? 'ACID RAIN ADVISORY' : 'NEO-SECTOR LIVE',
        sub: acid ? 'CORROSIVE TIDE RISING' : 'VITRIX GRID NOMINAL // 24H',
        border: acid ? '#62ff5e' : '#ff47a3',
        accent: '#3ce8ff',
        alert: acid && !ion,
        ion,
      },

      // 4..7: Tall
      {
        kicker: '新東京',
        title: '電脳都市',
        sub: 'CYBER CORE',
        border: '#2eeeff',
        accent: '#ff47a3',
        alert: reentry,
        ion,
      },
      {
        kicker: 'PODS 24H',
        title: reentry ? 'LOCKDOWN' : 'CAPSULE',
        sub: reentry ? 'SHELTER NOW' : 'VACANCY',
        border: '#ff47a3',
        accent: '#2eeeff',
        alert: reentry,
        ion,
      },
      {
        kicker: '夜食 // 24H',
        title: '合成麺処',
        sub: 'CYBER RAMEN',
        border: '#ff9438',
        accent: '#ffe066',
        alert: false,
        ion,
      },
      {
        kicker: brand.name,
        title: 'VITRIX',
        sub: 'CORP TOWER',
        border: brand.primary,
        accent: brand.accent,
        alert: reentry,
        ion,
      },

      // 8..11: Square
      {
        kicker: 'MONUMENT',
        title: brand.name.slice(0, 6),
        sub: 'SECTOR ARCHIVE',
        border: brand.accent,
        accent: brand.primary,
        alert: false,
        ion,
      },
      {
        kicker: 'DATA NODE',
        title: ion ? 'ERR//99' : 'SYNC OK',
        sub: 'QUANTUM BUS',
        border: '#3ce8ff',
        accent: '#62ff9c',
        alert: false,
        ion,
      },
      {
        kicker: 'REACTOR',
        title: acid ? 'HAZARD' : 'HIGH V',
        sub: 'FUEL & POWER',
        border: '#ffaa38',
        accent: '#ff4444',
        alert: reentry || acid,
        ion,
      },
      {
        kicker: 'BAZAAR',
        title: 'OPEN',
        sub: 'NIGHT MARKET',
        border: '#ff52b2',
        accent: '#ffdf66',
        alert: false,
        ion,
      },

      // 12..15: Marquee
      {
        kicker: 'TRANSIT AUTHORITY',
        title: trainText,
        sub: 'MAGLEV LINE A',
        border: st.trainStatus === 'DERAILED' ? '#ff3850' : '#2eeeff',
        accent: '#ffd666',
        alert: st.trainStatus === 'DERAILED',
        ion,
      },
      {
        kicker: 'MARKET FEED',
        title: `${bountyText} · VTX ${rateStr} ${trendArrow}`,
        sub: 'LIVE FEED',
        border: '#ff47a3',
        accent: '#3ce8ff',
        alert: reentry,
        ion,
      },
      {
        kicker: 'MEGA PLAZA',
        title: `${brand.name} COMMERCIAL DISTRICT // OPEN 24H`,
        sub: 'LEVELS 1-8',
        border: brand.primary,
        accent: brand.accent,
        alert: false,
        ion,
      },
      {
        kicker: 'SECTOR DISPATCH',
        title: emergencyKicker || 'ALL TRANSIT CORRIDORS CLEAR',
        sub: 'GRID TELEMETRY',
        border: emergencyKicker ? '#ff3850' : '#62ff9c',
        accent: '#ffd666',
        alert: Boolean(emergencyKicker),
        ion,
      },
    ];
  }

  private _syncDomTiles(descriptors: readonly SignageTileDescriptor[]): void {
    for (let i = 0; i < this._tileEls.length; i++) {
      const slot = SIGNAGE_SLOTS[i];
      const d = descriptors[i];
      const refs = this._tileEls[i];
      const sig = `${d.kicker}|${d.title}|${d.sub}|${d.border}|${d.accent}|${d.alert}|${d.ion}`;
      if (this._tileCache[i] === sig) continue;
      this._tileCache[i] = sig;

      refs.el.className = `sg-tile sg-${slot.kind}${d.alert ? ' is-alert' : ''}${d.ion ? ' is-ion' : ''}`;
      refs.el.style.setProperty('--sg-border', d.border);
      refs.el.style.setProperty('--sg-accent', d.accent);
      refs.kicker.textContent = d.kicker;
      refs.title.textContent = d.title;
      refs.sub.textContent = d.sub;
    }
  }

  private _paintFallbackCanvas(descriptors: readonly SignageTileDescriptor[], timeSec: number): void {
    const ctx = this._fallbackCtx;
    if (!ctx) return;

    ctx.fillStyle = '#060911';
    ctx.fillRect(0, 0, this.width, this.height);

    for (let i = 0; i < SIGNAGE_SLOTS.length; i++) {
      const s = SIGNAGE_SLOTS[i];
      const d = descriptors[i];

      // Background
      ctx.fillStyle = d.alert ? '#26080f' : d.ion ? '#170b2b' : '#091224';
      ctx.fillRect(s.x + 2, s.y + 2, s.w - 4, s.h - 4);

      // Neon border
      ctx.strokeStyle = d.border;
      ctx.lineWidth = 4;
      ctx.strokeRect(s.x + 4, s.y + 4, s.w - 8, s.h - 8);

      // Subtle scanline & waveform accent bars
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      for (let y = s.y + 12; y < s.y + s.h - 8; y += 12) {
        ctx.fillRect(s.x + 8, y, s.w - 16, 2);
      }

      if (s.kind === 'tall') {
        // Kicker header
        ctx.fillStyle = d.accent;
        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(d.kicker, s.x + s.w * 0.5, s.y + 18, s.w - 24);

        // Vertical character stack
        ctx.fillStyle = '#f2fbff';
        ctx.font = '900 34px monospace';
        const chars = Array.from(d.title).slice(0, 8);
        const stepY = Math.min(44, (s.h - 130) / Math.max(1, chars.length));
        const startY = s.y + (s.h - chars.length * stepY) * 0.5;
        for (let c = 0; c < chars.length; c++) {
          ctx.fillText(chars[c], s.x + s.w * 0.5, startY + c * stepY);
        }

        ctx.fillStyle = d.border;
        ctx.font = 'bold 18px monospace';
        ctx.fillText(d.sub, s.x + s.w * 0.5, s.y + s.h - 40, s.w - 24);
      } else if (s.kind === 'marquee') {
        ctx.fillStyle = d.accent;
        ctx.font = 'bold 16px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(d.kicker, s.x + 18, s.y + 14, s.w - 36);

        const scrollOffset = ((timeSec * 48 + i * 70) % 120) - 60;
        ctx.save();
        ctx.beginPath();
        ctx.rect(s.x + 12, s.y + 38, s.w - 24, s.h - 52);
        ctx.clip();
        ctx.fillStyle = '#f2fbff';
        ctx.font = '900 30px monospace';
        ctx.fillText(d.title, s.x + 22 - scrollOffset * 0.4, s.y + 50);
        ctx.restore();
      } else {
        ctx.fillStyle = d.accent;
        ctx.font = 'bold 18px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(d.kicker, s.x + 18, s.y + 18, s.w - 36);

        ctx.fillStyle = '#f2fbff';
        ctx.font = s.kind === 'square' ? '900 32px monospace' : '900 38px monospace';
        ctx.fillText(d.title, s.x + 18, s.y + s.h * 0.42, s.w - 36);

        // Animated audio/market equalizer bars on wide/square tiles
        const barCount = 8;
        const barW = 10;
        for (let b = 0; b < barCount; b++) {
          const bh = 8 + Math.abs(Math.sin(timeSec * 3.8 + i * 1.7 + b * 0.8)) * 26;
          ctx.fillStyle = b % 2 === 0 ? d.border : d.accent;
          ctx.fillRect(s.x + s.w - 22 - (barCount - b) * (barW + 4), s.y + s.h - 18 - bh, barW, bh);
        }

        ctx.fillStyle = '#b9d6f0';
        ctx.font = 'bold 17px monospace';
        ctx.fillText(d.sub, s.x + 18, s.y + s.h - 40, s.w - 140);
      }
    }
  }

  private _uploadFallbackCanvas(): void {
    const gl = this.gl;
    if (!gl || !this.texture || !this._fallbackCanvas || gl.isContextLost?.()) return;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this._fallbackCanvas);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  dispose(): void {
    this._teardownDomBackend();
    if (this.texture && !this.gl.isContextLost?.()) {
      this.gl.deleteTexture(this.texture);
    }
    this.texture = null;
    this._fallbackCanvas = null;
    this._fallbackCtx = null;
  }
}
