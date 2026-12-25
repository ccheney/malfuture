/**
 * HtmlSignageAtlas — Live HTML-in-Canvas (`content="drawable"` + `gl.texElementSubImage2D`)
 * cyberpunk signage texture atlas with seamless Canvas2D fallback.
 *
 * Packs 32 reactive signage tiles into a 2048x2048 RGBA8 mipmapped texture atlas
 * across 8 rows of 256px:
 *  - 0..3   : Wide Billboards (512x256, y=0)
 *  - 4..7   : Tall Neo-Tokyo Vertical Blades (256x512, y=256..768 left)
 *  - 8..11  : Square Holo-Ads & Monument Plaques (256x256, y=256 right)
 *  - 12..15 : Ultra-Wide Ticker & Maglev Marquees (512x128, y=512..768 right)
 *  - 16..19 : Wave 6 Highway, Harbor, Tunnel & Portal Signage (512x256, y=768)
 *  - 20..22 : Player Structure Telemetry w/ Vector SVG Gauges (Refinery, Superweapon, Power/Edicts, y=1024)
 *  - 23..28 : Multiplayer HQ Callsign Marquees for Teams 0..5 (512x256, y=1280..1792)
 *  - 29..31 : Wave 6 Fuel Canopy, Toll Gantry & AI Sector News Ticker (1024x256, y=1536..2048)
 */

import { writeText } from '../ui/domUtils.js';
import { clamp } from './math.js';
import { isSolarpunkMap } from '../assets/palette.js';
import { t } from '../i18n/format.js';
import { resolveAssetUrl } from './assetUrl.js';
import {
  allocateAtlasTextureStorage,
  announceAtlasChange,
  createAtlasCanvas,
  createMipmappedAtlasTexture,
  deleteAtlasTexture,
  detachAtlasDomBackend,
  fitsMaxTexForHtmlInCanvas,
  generateTextureMipmapsSafe,
  getEffectiveAtlasDpr,
  type DrawableCanvasLike,
  type DrawableWebGL2Context,
} from './atlasUtils.js';

export const SIGNAGE_ATLAS_WIDTH = 2048;
export const SIGNAGE_ATLAS_HEIGHT = 2048;
export const SIGNAGE_UPDATE_INTERVAL_MS = 80; // 12.5 Hz throttled upload (< 0.5 ms/frame)
export const HERO_ANIM_INTERVAL_MS = 100; // ~10 Hz hero animated tile cadence (#97)
export const MAX_HERO_ANIM_TILES = 4;
export const HERO_ANIM_SLOT_INDICES: readonly number[] = [0, 12, 21, 31];
const HERO_ANIM_SLOT_SET = new Set<number>(HERO_ANIM_SLOT_INDICES);

export type SignageSlotKind = 'wide' | 'tall' | 'square' | 'marquee' | 'banner' | 'hq' | 'telemetry';
export type SignageSvgKind = 'sparkline' | 'ring' | 'powerbar';

export interface SignageSlotDef {
  id: string;
  kind: SignageSlotKind;
  x: number;
  y: number;
  w: number;
  h: number;
  svgKind?: SignageSvgKind;
}

export interface SignageBountyInfo {
  targetFaction: string;
  reward: number;
}

export interface SignageTeamSummary {
  teamId: number;
  faction: string;
  callsign: string;
  yardTier: number;
  yardHpRatio: number;
  superweaponCharge: number;
  superweaponReady: boolean;
  powerProduced: number;
  powerConsumed: number;
  lowPower: boolean;
  activeEdict: string | null;
  credits: number;
  alloy: number;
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
  homeTitle?: string;
  newsHeadline?: string;
  playerCallsigns?: Record<number, string>;
  streetGuest?: { name: string; slot: number };
  teamSummaries?: SignageTeamSummary[];
  localCredits?: number;
  localAlloy?: number;
  localPowerProduced?: number;
  localPowerConsumed?: number;
  localLowPower?: boolean;
  localSuperweaponCharge?: number;
  localSuperweaponReady?: boolean;
  hasSuperweaponBuilding?: boolean;
  activeEdict?: string | null;
  economyHistory?: number[];
  bridgesDestroyed?: number;
  bridgesHolo?: number;
  nextGeoEruptionSec?: number | null;
  cryoBreachCount?: number;
  disasterWarningSec?: number | null;
  zonePowerLost?: boolean;
  /** Match ad slogan and shop name from the Prompt API batch or its authored fallback (#102). */
  adSlogan?: string;
  shopName?: string;
  /** True when rendering Art Nouveau enamel signage on a Solarpunk map (e.g. helios_commons). */
  solarpunk?: boolean;
}

export interface SignagePosterMeta {
  id: string;
  url: string;
  slotId: string;
  slotIndex: number;
  subject: string;
}

export const SIGNAGE_POSTERS: readonly SignagePosterMeta[] = [
  {
    id: 'ironbloom_corp',
    url: './assets/posters/poster_ironbloom_corp.png',
    slotId: 'wide_faction',
    slotIndex: 2,
    subject: 'Ironbloom heavy industry foundry & orbital forge union',
  },
  {
    id: 'glassbone_grid',
    url: './assets/posters/poster_glassbone_grid.png',
    slotId: 'sq_monument',
    slotIndex: 8,
    subject: 'Glassbone stealth prism security lattice showcase',
  },
  {
    id: 'chitin_covenant',
    url: './assets/posters/poster_chitin_covenant.png',
    slotId: 'wide_synth',
    slotIndex: 3,
    subject: 'Chitin Covenant bioluminescent bio-synthesis emblem',
  },
  {
    id: 'vitrix_hazard',
    url: './assets/posters/poster_vitrix_hazard.png',
    slotId: 'sq_hazard',
    slotIndex: 10,
    subject: 'High-voltage Vitrix refinery reactor hazard placard',
  },
  {
    id: 'noodle_bazaar',
    url: './assets/posters/poster_noodle_bazaar.png',
    slotId: 'sq_bazaar',
    slotIndex: 11,
    subject: 'Night-market synth-noodle cyber bazaar neon sign',
  },
  {
    id: 'salvage_depot',
    url: './assets/posters/poster_salvage_depot.png',
    slotId: 'wide_fuel',
    slotIndex: 29,
    subject: 'Scrapyard alloy crane & refueling gantry depot poster',
  },
  {
    id: 'maglev_ringline',
    url: './assets/posters/poster_maglev_ringline.png',
    slotId: 'wide_highway',
    slotIndex: 16,
    subject: 'Maglev transit ringline & arterial expressway corridor map',
  },
  {
    id: 'blackout_sector',
    url: './assets/posters/poster_blackout_sector.png',
    slotId: 'wide_portal',
    slotIndex: 19,
    subject: 'Blackout frontier perimeter storm lockdown advisory',
  },
];

export const SOLARPUNK_SIGNAGE_POSTERS: readonly SignagePosterMeta[] = [
  {
    id: 'sp_harvest_coop',
    url: './assets/posters/solarpunk/poster_sp_harvest_coop.png',
    slotId: 'wide_faction',
    slotIndex: 2,
    subject: 'Sunwell Harvest Cooperative botanical civic poster',
  },
  {
    id: 'sp_solar_grid',
    url: './assets/posters/solarpunk/poster_sp_solar_grid.png',
    slotId: 'sq_monument',
    slotIndex: 8,
    subject: 'Helios Solar Grid telemetry and micro-grid civic emblem',
  },
  {
    id: 'sp_water_commons',
    url: './assets/posters/solarpunk/poster_sp_water_commons.png',
    slotId: 'wide_harbor',
    slotIndex: 17,
    subject: 'Aqueduct Water Guild daylighted freshwater commons poster',
  },
  {
    id: 'sp_transit_ring',
    url: './assets/posters/solarpunk/poster_sp_transit_ring.png',
    slotId: 'wide_highway',
    slotIndex: 16,
    subject: 'Garden Ringline Art Nouveau civic transit map',
  },
];

export interface SignageTileDescriptor {
  kicker: string;
  title: string;
  sub: string;
  border: string;
  accent: string;
  alert: boolean;
  ion: boolean;
  posterUrl?: string;
  svgKind?: SignageSvgKind | null;
  svgRatio?: number;
  svgValues?: number[];
  svgAlert?: boolean;
  animBucket?: number;
  solarpunk?: boolean;
  streetGuest?: boolean;
  enamelTone?: 'parchment' | 'teal';
}

interface SignageTileRefs {
  el: HTMLDivElement;
  posterImg?: HTMLImageElement | null;
  kicker: HTMLDivElement;
  title: HTMLDivElement;
  sub: HTMLDivElement;
  svgWrap?: HTMLDivElement | null;
  svgPrimary?: SVGElement | null;
  svgSecondary?: SVGElement | null;
  svgBars?: SVGElement[];
}

export const SIGNAGE_SLOTS: readonly SignageSlotDef[] = [
  // Row 0 (y=0..256): 4 Wide Billboards (512x256)
  { id: 'wide_market', kind: 'wide', x: 0, y: 0, w: 512, h: 256, svgKind: 'sparkline' },
  { id: 'wide_bounty', kind: 'wide', x: 512, y: 0, w: 512, h: 256 },
  { id: 'wide_faction', kind: 'wide', x: 1024, y: 0, w: 512, h: 256 },
  { id: 'wide_synth', kind: 'wide', x: 1536, y: 0, w: 512, h: 256 },

  // Rows 1-2 left (y=256..768, x=0..1024): 4 Tall Neo-Tokyo Vertical Blades (256x512)
  { id: 'tall_kanji', kind: 'tall', x: 0, y: 256, w: 256, h: 512 },
  { id: 'tall_hotel', kind: 'tall', x: 256, y: 256, w: 256, h: 512 },
  { id: 'tall_ramen', kind: 'tall', x: 512, y: 256, w: 256, h: 512 },
  { id: 'tall_corp', kind: 'tall', x: 768, y: 256, w: 256, h: 512 },

  // Row 1 right (y=256..512, x=1024..2048): 4 Square Holo-Ads (256x256)
  { id: 'sq_monument', kind: 'square', x: 1024, y: 256, w: 256, h: 256 },
  { id: 'sq_telemetry', kind: 'square', x: 1280, y: 256, w: 256, h: 256, svgKind: 'powerbar' },
  { id: 'sq_hazard', kind: 'square', x: 1536, y: 256, w: 256, h: 256 },
  { id: 'sq_bazaar', kind: 'square', x: 1792, y: 256, w: 256, h: 256 },

  // Row 2 right (y=512..768, x=1024..2048): 4 Ultra-Wide Marquees (512x128)
  { id: 'marq_maglev', kind: 'marquee', x: 1024, y: 512, w: 512, h: 128 },
  { id: 'marq_ticker', kind: 'marquee', x: 1536, y: 512, w: 512, h: 128 },
  { id: 'marq_mall', kind: 'marquee', x: 1024, y: 640, w: 512, h: 128 },
  { id: 'marq_alert', kind: 'marquee', x: 1536, y: 640, w: 512, h: 128 },

  // Row 3 (y=768..1024): 4 Wave-6 Infrastructure Billboards (512x256)
  { id: 'wide_highway', kind: 'wide', x: 0, y: 768, w: 512, h: 256 },
  { id: 'wide_harbor', kind: 'wide', x: 512, y: 768, w: 512, h: 256 },
  { id: 'wide_tunnel', kind: 'wide', x: 1024, y: 768, w: 512, h: 256 },
  { id: 'wide_portal', kind: 'wide', x: 1536, y: 768, w: 512, h: 256 },

  // Row 4 (y=1024..1280): Player Structure Telemetry Slots w/ SVG Micro-Charts
  { id: 'bldg_refinery', kind: 'telemetry', x: 0, y: 1024, w: 512, h: 256, svgKind: 'sparkline' },
  { id: 'bldg_superweapon', kind: 'telemetry', x: 512, y: 1024, w: 512, h: 256, svgKind: 'ring' },
  { id: 'bldg_power', kind: 'banner', x: 1024, y: 1024, w: 1024, h: 256, svgKind: 'powerbar' },

  // Row 5 (y=1280..1536): Multiplayer HQ Callsign Marquees (Teams 0..3)
  { id: 'hq_team_0', kind: 'hq', x: 0, y: 1280, w: 512, h: 256 },
  { id: 'hq_team_1', kind: 'hq', x: 512, y: 1280, w: 512, h: 256 },
  { id: 'hq_team_2', kind: 'hq', x: 1024, y: 1280, w: 512, h: 256 },
  { id: 'hq_team_3', kind: 'hq', x: 1536, y: 1280, w: 512, h: 256 },

  // Row 6 (y=1536..1792): Multiplayer HQ Callsign Marquees (Teams 4..5) + Fuel Canopy Banner
  { id: 'hq_team_4', kind: 'hq', x: 0, y: 1536, w: 512, h: 256 },
  { id: 'hq_team_5', kind: 'hq', x: 512, y: 1536, w: 512, h: 256 },
  { id: 'wide_fuel', kind: 'banner', x: 1024, y: 1536, w: 1024, h: 256 },

  // Row 7 (y=1792..2048): Toll Plaza Banner + AI Sector News Ticker Banner
  { id: 'wide_toll', kind: 'banner', x: 0, y: 1792, w: 1024, h: 256 },
  { id: 'wide_news', kind: 'banner', x: 1024, y: 1792, w: 1024, h: 256 },
];

export const SIGNAGE_SLOTS_BY_KIND: Record<string, readonly number[]> = {
  wide: [0, 1, 2, 3, 16, 17],
  roster: [2],
  tall: [4, 5, 6, 7],
  square: [8, 9, 10, 11],
  marquee: [12, 13, 14, 15],
  maglev: [12],
  market: [0, 14],
  bounty: [1, 13],
  hotel: [5],
  ramen: [6, 11],
  monument: [8, 9],
  hazard: [10],
  highway: [16, 30],
  harbor: [17],
  tunnel: [18],
  portal: [19],
  refinery: [20],
  superweapon: [21],
  power: [22],
  hq: [23, 24, 25, 26, 27, 28],
  hq_0: [23],
  hq_1: [24],
  hq_2: [25],
  hq_3: [26],
  hq_4: [27],
  hq_5: [28],
  fuel: [29],
  toll: [30],
  news: [31],
  bazaar: [11, 29],
};

/**
 * Return the dedicated atlas slot index (23..28) for multiplayer team `teamId`'s HQ marquee.
 */
export function getHqSlotIndex(teamId: number): number {
  const idx = clamp(Math.floor(Number(teamId) || 0), 0, 5);
  return 23 + idx;
}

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

function getLocalizedSignageBrand(faction: string): FactionSignageBrand {
  const key = faction in FACTION_SIGNAGE_BRANDS ? faction : 'ironbloom';
  const base = FACTION_SIGNAGE_BRANDS[key];
  return {
    name: t(`signage.brand.${key}.name`, undefined, base.name),
    slogan: t(`signage.brand.${key}.slogan`, undefined, base.slogan),
    primary: base.primary,
    accent: base.accent,
  };
}

export const SIGNAGE_CJK_FONT_FALLBACK =
  "'PingFang SC', 'Hiragino Sans', 'Apple SD Gothic Neo', 'Noto Sans CJK SC', 'Noto Sans KR', 'Noto Sans JP', 'Segoe UI', sans-serif";
export const SIGNAGE_CYBER_FONT_STACK = `'Rajdhani', 'Orbitron', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace, ${SIGNAGE_CJK_FONT_FALLBACK}`;
export const SIGNAGE_SOLARPUNK_FONT_STACK = `Georgia, 'Times New Roman', serif, ${SIGNAGE_CJK_FONT_FALLBACK}`;

const ATLAS_STYLE_ID = 'world-signage-atlas-styles';
const SVG_NS = 'http://www.w3.org/2000/svg';
const SUPERWEAPON_COOLDOWN_SEC = 90;

/**
 * Strictly sanitize user-supplied multiplayer callsigns before rendering onto 3D signage.
 * Strips HTML tags, control/zero-width/bidi chars, preserves Unicode letters/numbers plus ` _.-`,
 * collapses whitespace, uppercases Latin letters, clamps to 16 code units, and falls back to `'CMDR'`.
 * Callers must ALWAYS assign the result via `.textContent` — never `.innerHTML`.
 */
export function sanitizeCallsignForSignage(raw: unknown): string {
  if (raw == null) return 'CMDR';
  const scrubbed = String(raw)
    // Strip complete or partial HTML tags and angle brackets
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, ' ')
    // Strip ASCII control characters and DEL
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, '')
    // Strip Unicode zero-width / directional formatting characters
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    // Keep Unicode letters/numbers (Latin, Cyrillic, CJK, Hangul, Kana) and safe punctuation
    .replace(/[^\p{L}\p{N} _.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 16)
    .trim();
  return scrubbed || 'CMDR';
}

function sanitizeSignageLine(raw: unknown, maxLen = 72, fallback = ''): string {
  if (raw == null) return fallback;
  const cleaned = String(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  if (cleaned.length > maxLen) {
    return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
  }
  return cleaned;
}

const SIGNAGE_SLOT_UVS: ReadonlyArray<[number, number, number, number]> = SIGNAGE_SLOTS.map((slot) => {
  const padX = 2 / SIGNAGE_ATLAS_WIDTH;
  const padY = 2 / SIGNAGE_ATLAS_HEIGHT;
  return [
    slot.x / SIGNAGE_ATLAS_WIDTH + padX,
    slot.y / SIGNAGE_ATLAS_HEIGHT + padY,
    (slot.x + slot.w) / SIGNAGE_ATLAS_WIDTH - padX,
    (slot.y + slot.h) / SIGNAGE_ATLAS_HEIGHT - padY,
  ];
});

/**
 * Return normalized `[u0, v0, u1, v1]` texture coordinates for atlas slot `slotIndex`.
 * `v0` corresponds to top of tile (`y`), `v1` to bottom (`y + h`) under WebGL2 default UNPACK_FLIP_Y=false.
 */
export function getAtlasSlotUv(slotIndex: number): [number, number, number, number] {
  return SIGNAGE_SLOT_UVS[slotIndex] || SIGNAGE_SLOT_UVS[0];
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

function normalizeCallsignRecord(raw?: Record<number, string> | null): Record<number, string> {
  const out: Record<number, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const idx = Number(k);
    if (!Number.isInteger(idx) || idx < 0 || idx > 15) continue;
    if (typeof v === 'string' && v.trim()) {
      out[idx] = sanitizeCallsignForSignage(v);
    }
  }
  return out;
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
  timeSec = 0,
  playerCallsigns?: Record<number, string>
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

  const home = sim?.map?.campaign?.spec;
  const homeTitle = home?.homeVisitId ? sanitizeSignageLine(home.title, 44) : undefined;
  const cleanCallsigns = normalizeCallsignRecord(playerCallsigns);
  const buildings = Array.isArray(sim?.buildings) ? sim.buildings : [];
  const yardByTeam: Array<Record<string, unknown> | null> = [];
  const hasSwByTeam: boolean[] = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.dead || (b.hp !== undefined && b.hp <= 0)) continue;
    const bTeam = Number(b.team ?? 0);
    if (b.type === 'yard' && !yardByTeam[bTeam]) {
      yardByTeam[bTeam] = b;
    }
    if (b.type === 'superweapon' && (b.buildProgress ?? 1) >= 1) {
      hasSwByTeam[bTeam] = true;
    }
  }

  // This roster is public lobby data only. Never repurpose an HQ tile
  // (it includes live structure HP, tier and edicts) on a public screen.
  const humanSlots: number[] = [];
  const teamSummaries: SignageTeamSummary[] = [];
  const maxTeams = Math.min(6, Math.max(teams.length, Object.keys(cleanCallsigns).length > 0 ? 2 : 0));
  for (let tid = 0; tid < maxTeams; tid++) {
    const t = teams[tid] || {};
    const faction = String(t.faction || (tid === 1 ? 'glassbone' : 'ironbloom'));
    const rawName =
      cleanCallsigns[tid] || t.callsign || t.name || (t.isHuman === false ? `AI-${tid + 1}` : `P${tid + 1}`);
    const callsign = sanitizeCallsignForSignage(rawName);
    if (!cleanCallsigns[tid]) cleanCallsigns[tid] = callsign;
    if (t.isHuman === true && (playerCallsigns?.[tid] || t.callsign || t.name)) humanSlots.push(tid);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const yard: any = yardByTeam[tid] || null;

    const yardTier = clamp(Math.round(Number(yard?.yardTier ?? 1)), 1, 4);
    const yardMaxHp = Math.max(1, Number(yard?.maxHp ?? 1800));
    const yardHpRatio = yard ? clamp(Number(yard.hp ?? yardMaxHp) / yardMaxHp, 0, 1) : 0;

    const hasSw = Boolean(hasSwByTeam[tid]);
    const swCd = Math.max(0, Number(t.powerCooldowns?.catalyst_strike ?? 0));
    const swCharge = hasSw ? clamp(1 - swCd / SUPERWEAPON_COOLDOWN_SEC, 0, 1) : 0;
    const swReady = hasSw && swCd <= 0.05 && !t.lowPower;

    const dirBonuses = sim?.strategy?.getDirectiveBonuses?.(tid) || sim?.strategy?.directives?.[tid] || null;
    const activeEdict =
      dirBonuses?.activeId && Number(dirBonuses.activeTimer ?? 0) > 0.05 ? String(dirBonuses.activeId) : null;

    teamSummaries.push({
      teamId: tid,
      faction,
      callsign,
      yardTier,
      yardHpRatio,
      superweaponCharge: swCharge,
      superweaponReady: swReady,
      powerProduced: Math.round(Number(t.powerProduced ?? 0)),
      powerConsumed: Math.round(Number(t.powerConsumed ?? 0)),
      lowPower: Boolean(t.lowPower),
      activeEdict,
      credits: Math.round(Number(t.credits ?? 0)),
      alloy: Math.round(Number(t.alloy ?? 0)),
    });
  }

  const localSummary = teamSummaries[localTeam] || teamSummaries[0] || null;
  const localTeamObj = teams[localTeam] || teams[0] || null;

  const wmBridges = Array.isArray(sim?.worldMechanics?.bridges) ? sim.worldMechanics.bridges : [];
  let bridgesDestroyed = 0;
  let bridgesHolo = 0;
  for (let i = 0; i < wmBridges.length; i++) {
    const br = wmBridges[i];
    if (!br) continue;
    if (br.state === 'destroyed') bridgesDestroyed++;
    else if (br.state === 'holo') bridgesHolo++;
  }

  const geoVents = Array.isArray(sim?.hazards?.geoVents) ? sim.hazards.geoVents : [];
  let nextGeoEruptionSec: number | null = null;
  for (let i = 0; i < geoVents.length; i++) {
    const gv = geoVents[i];
    if (!gv || gv.suppressed || (typeof gv.tappedByTeam === 'number' && gv.tappedByTeam >= 0)) continue;
    if (typeof gv.eruptionTimer === 'number' && Number.isFinite(gv.eruptionTimer) && gv.eruptionTimer >= 0) {
      if (nextGeoEruptionSec === null || gv.eruptionTimer < nextGeoEruptionSec) {
        nextGeoEruptionSec = gv.eruptionTimer;
      }
    }
  }
  const cryoLeaks = Array.isArray(sim?.hazards?.cryoLeaks) ? sim.hazards.cryoLeaks : [];
  let cryoBreachCount = 0;
  for (let i = 0; i < cryoLeaks.length; i++) {
    if (cryoLeaks[i] && !cryoLeaks[i].suppressed && !cryoLeaks[i].sealed) cryoBreachCount++;
  }

  const clock = Number.isFinite(timeSec) ? timeSec : (sim?.time ?? 0);
  // Every third rotation restores the local advertiser, including their poster.
  const turn = Math.floor(Math.max(0, clock) / 9);
  const guest =
    humanSlots.length >= 2 && turn % 3 !== 2
      ? humanSlots[(turn - Math.floor(turn / 3)) % humanSlots.length]
      : undefined;
  return {
    streetGuest: guest === undefined ? undefined : { name: cleanCallsigns[guest], slot: guest },
    time: clock,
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
    homeTitle,
    playerCallsigns: cleanCallsigns,
    teamSummaries,
    localCredits: localSummary?.credits ?? Math.round(Number(localTeamObj?.credits ?? 0)),
    localAlloy: localSummary?.alloy ?? Math.round(Number(localTeamObj?.alloy ?? 0)),
    localPowerProduced: localSummary?.powerProduced ?? Math.round(Number(localTeamObj?.powerProduced ?? 40)),
    localPowerConsumed: localSummary?.powerConsumed ?? Math.round(Number(localTeamObj?.powerConsumed ?? 0)),
    localLowPower: localSummary?.lowPower ?? Boolean(localTeamObj?.lowPower),
    localSuperweaponCharge: localSummary?.superweaponCharge ?? 0,
    localSuperweaponReady: localSummary?.superweaponReady ?? false,
    hasSuperweaponBuilding: Boolean(localSummary && hasSwByTeam[localTeam]),
    activeEdict: localSummary?.activeEdict ?? null,
    bridgesDestroyed,
    bridgesHolo,
    nextGeoEruptionSec,
    cryoBreachCount,
    // Fog-gated by the signage pass and applied in HtmlSignageAtlas.update() (#96). The local team's
    // own brownout is the LOW PWR state, read from its power summary above.
    disasterWarningSec: null,
    zonePowerLost: false,
    solarpunk: isSolarpunkMap(sim?.map),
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
      font-family: ${SIGNAGE_CYBER_FONT_STACK};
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
    }
    #world-signage-atlas .sg-tile.is-hero-pulse {
      box-shadow: inset 0 0 32px rgba(46, 238, 255, 0.34);
      filter: brightness(1.07);
    }
    #world-signage-atlas .sg-tile.sg-guest {
      background: linear-gradient(105deg,#0b1630 68%,#11293e 68%,#11293e 77%,#0c1c30 77%);
      border-width: 6px;
    }
    #world-signage-atlas .sg-tile.sg-guest .sg-title {
      white-space: nowrap;
      font-size: var(--guest-size);
      letter-spacing: 0;
      color: #f2fbff;
    }
    #world-signage-atlas .sg-tile.sg-hq {
      border-width: 5px;
      background: linear-gradient(135deg, rgba(16, 28, 54, 0.97) 0%, #070a13 88%);
    }
    #world-signage-atlas .sg-tile.sg-banner .sg-title {
      font-size: 40px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #world-signage-atlas .sg-tile > .sg-poster {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      opacity: 0.34;
      pointer-events: none;
      z-index: 0;
      display: none;
    }
    #world-signage-atlas .sg-tile.has-poster::before {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 1;
      background: linear-gradient(135deg, rgba(6, 10, 20, 0.72), rgba(6, 10, 20, 0.44));
    }
    #world-signage-atlas .sg-tile > .sg-kicker,
    #world-signage-atlas .sg-tile > .sg-title,
    #world-signage-atlas .sg-tile > .sg-sub {
      position: relative;
      z-index: 2;
    }
    #world-signage-atlas .sg-tile::after {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 2;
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
    #world-signage-atlas .sg-square .sg-sub,
    #world-signage-atlas .sg-telemetry .sg-sub {
      padding-right: 146px;
    }
    #world-signage-atlas .sg-svg-wrap {
      position: absolute;
      right: 18px;
      bottom: 16px;
      pointer-events: none;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    #world-signage-atlas .sg-eq {
      position: absolute;
      right: 20px;
      bottom: 18px;
      height: 34px;
      pointer-events: none;
      z-index: 2;
      display: flex;
      align-items: flex-end;
      gap: 4px;
    }
    #world-signage-atlas .sg-eq-bar {
      width: 10px;
      height: 100%;
      transform-origin: bottom center;
      background: var(--sg-border, #2eeeff);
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
    }
    #world-signage-atlas .sg-tile.sg-solarpunk {
      border: 4px solid var(--sg-border, #c99c4a);
      box-shadow: inset 0 0 0 3px rgba(201, 156, 74, 0.35);
      background: linear-gradient(155deg, #f7eed9 0%, #efe0be 100%);
      color: #173a3a;
      font-family: ${SIGNAGE_SOLARPUNK_FONT_STACK};
    }
    #world-signage-atlas .sg-tile.sg-solarpunk.sg-enamel-teal {
      background: linear-gradient(155deg, #1d4a49 0%, #133131 100%);
      color: #f4e8ce;
    }
    #world-signage-atlas .sg-tile.sg-solarpunk::after {
      display: none;
    }
    #world-signage-atlas .sg-tile.sg-solarpunk > .sg-poster {
      opacity: 0.48;
    }
    #world-signage-atlas .sg-tile.sg-solarpunk.has-poster::before {
      background: linear-gradient(135deg, rgba(244, 232, 206, 0.72), rgba(244, 232, 206, 0.42));
    }
    #world-signage-atlas .sg-tile.sg-solarpunk.sg-enamel-teal.has-poster::before {
      background: linear-gradient(135deg, rgba(23, 58, 58, 0.74), rgba(23, 58, 58, 0.42));
    }
    #world-signage-atlas .sg-tile.sg-solarpunk .sg-title {
      text-shadow: none;
      letter-spacing: 0.04em;
    }
    #world-signage-atlas .sg-tile.sg-solarpunk .sg-kicker {
      color: var(--sg-accent, #8c6d46);
    }
    #world-signage-atlas .sg-tile.sg-solarpunk.sg-enamel-teal .sg-kicker {
      color: var(--sg-accent, #efc56a);
    }
    #world-signage-atlas .sg-tile.sg-solarpunk .sg-sub {
      color: #2f5954;
    }
    #world-signage-atlas .sg-tile.sg-solarpunk.sg-enamel-teal .sg-sub {
      color: #d6cbb0;
    }
    #world-signage-atlas .sg-tile.sg-solarpunk.is-alert {
      border-color: #c96444;
      background: linear-gradient(155deg, #54231c 0%, #311410 100%);
      color: #f8ecd2;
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

function computeSeriesBounds(pts: readonly number[]): { min: number; max: number; span: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of pts) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max, span: Math.max(0.01, max - min) };
}

function buildSparklinePoints(values: number[], w: number, h: number): { line: string; area: string } {
  const pts = values.length >= 2 ? values : [0.42, 0.48, 0.44, 0.55, 0.51, 0.62];
  const { min, span } = computeSeriesBounds(pts);
  const coords: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    const x = (i / Math.max(1, pts.length - 1)) * (w - 8) + 4;
    const norm = clamp((pts[i] - min) / span, 0, 1);
    const y = h - 6 - norm * (h - 14);
    coords.push([x, y]);
  }
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${coords[0][0].toFixed(1)},${(h - 4).toFixed(1)} ${line} ${coords[coords.length - 1][0].toFixed(1)},${(h - 4).toFixed(1)}`;
  return { line, area };
}

/**
 * Manages the 2048x2048 mipmapped WebGL2 cyberpunk signage atlas texture, supporting both
 * HTML-in-Canvas (`gl.texElementSubImage2D`) and procedural Canvas2D fallback (`gl.texSubImage2D`).
 */
function computeTelemetryMetrics(st: SignageState, fallbackEconomyHistory: number[], defaultEdict: string) {
  const ecoHist = st.economyHistory && st.economyHistory.length >= 2 ? st.economyHistory : fallbackEconomyHistory;
  const prod = Math.max(0, st.localPowerProduced ?? 40);
  const cons = Math.max(0, st.localPowerConsumed ?? 0);
  const pwrRatio = cons > 0 ? clamp(prod / Math.max(1, cons * 1.4), 0, 1) : 1.0;
  const lowPwr = Boolean(st.localLowPower || cons > prod);
  const swRatio = clamp(st.localSuperweaponCharge ?? 0, 0, 1);
  const swPct = Math.round(swRatio * 100);
  const swReady = Boolean(st.localSuperweaponReady || swRatio >= 0.995);
  const edictLabel = st.activeEdict ? st.activeEdict.replace(/_/g, ' ').toUpperCase() : defaultEdict;
  return { ecoHist, prod, cons, pwrRatio, lowPwr, swRatio, swPct, swReady, edictLabel };
}

function personalizeStreetDisplay(tiles: SignageTileDescriptor[], st: SignageState) {
  // During a home visit the public office owns the civic screen. Keep the
  // existing atlas tile and both rendering backends in sync, including the
  // enamel version on Aurelia's salt quay.
  if (st.homeTitle) {
    const brand = getLocalizedSignageBrand(st.dominantFaction);
    const civic = tiles[2];
    civic.kicker = t(`campaign.command.${st.dominantFaction}.home`, undefined, st.homeTitle).toUpperCase();
    civic.title = t(`lore.faction.${st.dominantFaction}.short`, undefined, st.dominantFaction.toUpperCase());
    civic.sub = brand.slogan;
    if (st.dominantFaction === 'rustborn') civic.posterUrl = './assets/posters/poster_salvage_depot.png';
    if (st.dominantFaction === 'aurelia') civic.posterUrl = './assets/posters/solarpunk/poster_sp_solar_grid.png';
    return tiles;
  }
  if (st.streetGuest && !tiles[2].alert && !st.disasterReentry && !st.ionStorm) {
    const { slot, name } = st.streetGuest;
    tiles[2] = {
      kicker: t('signage.guest.live', undefined, 'ON AIR  //  SECTOR RADIO'),
      title: sanitizeCallsignForSignage(name),
      sub: t('signage.guest.player', { num: slot + 1 }, 'GUEST  ·  P{num}'),
      border: st.solarpunk ? '#e7bc65' : '#73f9ee',
      accent: st.solarpunk ? '#ffe4a8' : '#ff92c7',
      streetGuest: true,
      alert: false,
      ion: false,
      solarpunk: st.solarpunk,
      enamelTone: 'teal',
    };
  }
  return tiles;
}

function guestSize(title: string): number {
  const ems = Array.from(title).reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 1.04 : 0.73), 0);
  return Math.min(82, Math.floor(454 / Math.max(1, ems)));
}

function buildHqDescriptors(
  st: SignageState,
  persistedCallsigns: Record<number, string>,
  reentry: boolean,
  ion: boolean,
  solarpunkStyle?: { brass: string; warmGold: string }
): SignageTileDescriptor[] {
  const teamSummaries = st.teamSummaries || [];
  const callsigns = st.playerCallsigns || persistedCallsigns || {};
  const hqDescriptors: SignageTileDescriptor[] = [];
  for (let tid = 0; tid < 6; tid++) {
    const ts = teamSummaries[tid];
    const tFaction = ts?.faction || (tid === 1 ? 'glassbone' : tid === 2 ? 'chitin' : 'ironbloom');
    const tBrand = getLocalizedSignageBrand(tFaction);
    const callsign = sanitizeCallsignForSignage(ts?.callsign || callsigns[tid] || `P${tid + 1}`);
    const tier = ts?.yardTier ?? 1;
    const hpPct = ts ? Math.round(ts.yardHpRatio * 100) : 100;
    const edictSub = ts?.activeEdict ? ` · ${ts.activeEdict.replace(/_/g, ' ').toUpperCase()}` : '';
    const num = tid + 1;
    if (solarpunkStyle) {
      hqDescriptors.push({
        kicker: t('signage.hq.solar.kicker', { num, brand: tBrand.name, tier }, 'WARD {num} · {brand} · T{tier}'),
        title: callsign,
        sub: t('signage.hq.solar.sub', { hpPct, edictSub }, 'HALL INTEGRITY {hpPct}%{edictSub}'),
        border: hpPct < 40 ? '#c96444' : solarpunkStyle.brass,
        accent: solarpunkStyle.warmGold,
        alert: hpPct < 35 || reentry,
        ion,
        solarpunk: true,
        enamelTone: 'teal',
      });
    } else {
      hqDescriptors.push({
        kicker: t('signage.hq.cyber.kicker', { num, brand: tBrand.name, tier }, 'P{num} // {brand} · T{tier}'),
        title: callsign,
        sub: t('signage.hq.cyber.sub', { hpPct, edictSub }, 'HQ INTEGRITY {hpPct}%{edictSub}'),
        border: hpPct < 40 ? '#ff3850' : tBrand.primary,
        accent: tBrand.accent,
        alert: hpPct < 35 || reentry,
        ion,
      });
    }
  }
  return hqDescriptors;
}

export class HtmlSignageAtlas {
  gl: WebGL2RenderingContext;
  canvas: DrawableCanvasLike | null;
  width: number;
  height: number;
  enabled: boolean;
  useHtmlInCanvas: boolean;
  updateIntervalMs: number;
  texture: WebGLTexture | null;
  slotSignatures: string[];
  lastUploadedSlots: number[];
  lastAnimatedSlotCount: number;
  private _texWidth: number;
  private _texHeight: number;
  private _perfLevel: number;
  private _visibleSlots: Set<number> | null;
  private _lastHeroBucket: number;
  private _reactiveSignals: Pick<SignageState, 'zonePowerLost' | 'disasterWarningSec'>;
  private _persistedAdSlogan: string;
  private _persistedShopName: string;
  private _state: SignageState;
  private _persistedCallsigns: Record<number, string>;
  private _persistedHeadline: string;
  private _economyHistory: number[];
  private _lastHistorySampleTime: number;
  private _lastUploadMs: number;
  private _dirty: boolean;
  private _paintPending: boolean;
  private _atlasEl: HTMLDivElement | null;
  private _tileEls: SignageTileRefs[];
  private _elToSlotIdx: Map<unknown, number>;
  private _pendingDirtySlots: Set<number>;
  private _boundOnPaint: ((ev?: Event & { changedElements?: unknown[] }) => void) | null;
  private _fallbackCanvas: HTMLCanvasElement | OffscreenCanvas | null;
  private _fallbackCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  private _scratchCanvas: HTMLCanvasElement | OffscreenCanvas | null;
  private _scratchCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  private _posterImages: Map<string, HTMLImageElement | null>;
  private _slotPosterUrls: string[];

  constructor(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement | null = null) {
    this.gl = gl;
    this.canvas = canvas;
    this.width = SIGNAGE_ATLAS_WIDTH;
    this.height = SIGNAGE_ATLAS_HEIGHT;
    this.enabled = true;
    this.useHtmlInCanvas = false;
    this.updateIntervalMs = SIGNAGE_UPDATE_INTERVAL_MS;

    this.texture = createMipmappedAtlasTexture(gl, this.width, this.height);
    generateTextureMipmapsSafe(this.gl, this.texture);
    this._texWidth = this.width;
    this._texHeight = this.height;
    this._perfLevel = 0;
    this._visibleSlots = null;
    this._lastHeroBucket = -1;
    this._reactiveSignals = { zonePowerLost: false, disasterWarningSec: null };
    this._persistedAdSlogan = '';
    this._persistedShopName = '';
    this.lastUploadedSlots = [];
    this.lastAnimatedSlotCount = 0;

    this._persistedCallsigns = {};
    this._persistedHeadline = '';
    this._economyHistory = [1.0, 1.02, 1.05, 1.04, 1.08, 1.12];
    this._lastHistorySampleTime = -Infinity;
    this._state = extractSignageStateFromSim(null, null, 0);
    this._lastUploadMs = -Infinity;
    this._dirty = true;
    this._paintPending = false;

    this._atlasEl = null;
    this._tileEls = [];
    this._elToSlotIdx = new Map();
    this.slotSignatures = new Array<string>(SIGNAGE_SLOTS.length).fill('');
    this._pendingDirtySlots = new Set<number>();
    this._boundOnPaint = null;

    this._fallbackCanvas = null;
    this._fallbackCtx = null;
    this._scratchCanvas = null;
    this._scratchCtx = null;
    this._posterImages = new Map();
    this._slotPosterUrls = new Array<string>(SIGNAGE_SLOTS.length).fill('');

    this._initBackend();
  }

  _fitsMaxTexForHtmlInCanvas(): boolean {
    return fitsMaxTexForHtmlInCanvas(this.gl, this.width);
  }

  private _ensureTextureSize(useDpr: boolean): boolean {
    const gl = this.gl;
    if (!gl || !this.texture || gl.isContextLost?.()) return false;
    const scale = useDpr ? getEffectiveAtlasDpr(this.gl, this.width) : 1;
    const targetW = Math.max(1, Math.ceil(this.width * scale));
    const targetH = Math.max(1, Math.ceil(this.height * scale));
    if (this._texWidth === targetW && this._texHeight === targetH) return false;
    this._texWidth = targetW;
    this._texHeight = targetH;
    allocateAtlasTextureStorage(gl, this.texture, targetW, targetH);
    this.slotSignatures.fill('');
    this._pendingDirtySlots.clear();
    return true;
  }

  private _createSlotSvg(
    svgKind: SignageSvgKind
  ): { wrap: HTMLDivElement; primary: SVGElement | null; secondary: SVGElement | null; bars: SVGElement[] } | null {
    if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') return null;
    try {
      const wrap = document.createElement('div');
      wrap.className = 'sg-svg-wrap';
      const svg = document.createElementNS(SVG_NS, 'svg');
      const bars: SVGElement[] = [];

      if (svgKind === 'sparkline') {
        svg.setAttribute('viewBox', '0 0 132 48');
        svg.setAttribute('width', '132');
        svg.setAttribute('height', '48');
        const area = document.createElementNS(SVG_NS, 'polygon');
        area.setAttribute('fill', 'rgba(46, 238, 255, 0.18)');
        const line = document.createElementNS(SVG_NS, 'polyline');
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke', '#2eeeff');
        line.setAttribute('stroke-width', '2.5');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(area);
        svg.appendChild(line);
        wrap.appendChild(svg);
        return { wrap, primary: line, secondary: area, bars };
      }

      if (svgKind === 'ring') {
        svg.setAttribute('viewBox', '0 0 64 64');
        svg.setAttribute('width', '64');
        svg.setAttribute('height', '64');
        const track = document.createElementNS(SVG_NS, 'circle');
        track.setAttribute('cx', '32');
        track.setAttribute('cy', '32');
        track.setAttribute('r', '24');
        track.setAttribute('fill', 'none');
        track.setAttribute('stroke', 'rgba(255,255,255,0.16)');
        track.setAttribute('stroke-width', '6');

        const arc = document.createElementNS(SVG_NS, 'circle');
        arc.setAttribute('cx', '32');
        arc.setAttribute('cy', '32');
        arc.setAttribute('r', '24');
        arc.setAttribute('fill', 'none');
        arc.setAttribute('stroke', '#ff47a3');
        arc.setAttribute('stroke-width', '6');
        arc.setAttribute('stroke-linecap', 'round');
        const circ = (2 * Math.PI * 24).toFixed(2);
        arc.setAttribute('stroke-dasharray', circ);
        arc.setAttribute('stroke-dashoffset', circ);
        arc.setAttribute('transform', 'rotate(-90 32 32)');

        svg.appendChild(track);
        svg.appendChild(arc);
        wrap.appendChild(svg);
        return { wrap, primary: arc, secondary: null, bars };
      }

      // powerbar
      svg.setAttribute('viewBox', '0 0 136 28');
      svg.setAttribute('width', '136');
      svg.setAttribute('height', '28');
      for (let i = 0; i < 10; i++) {
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', String(i * 13 + 2));
        rect.setAttribute('y', '4');
        rect.setAttribute('width', '9');
        rect.setAttribute('height', '20');
        rect.setAttribute('rx', '1');
        rect.setAttribute('fill', 'rgba(255,255,255,0.14)');
        svg.appendChild(rect);
        bars.push(rect);
      }
      wrap.appendChild(svg);
      return { wrap, primary: svg, secondary: null, bars };
    } catch {
      return null;
    }
  }

  private _initBackend(): void {
    const canvas = this.canvas;
    if (canvas && isHtmlInCanvasSupported(this.gl, canvas) && fitsMaxTexForHtmlInCanvas(this.gl, this.width)) {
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
          el.setAttribute('drawable', '');
          el.dataset.slot = slot.id;
          el.style.left = `${slot.x}px`;
          el.style.top = `${slot.y}px`;
          el.style.width = `${slot.w}px`;
          el.style.height = `${slot.h}px`;
          this._elToSlotIdx.set(el, slotIdx);

          const posterImg = document.createElement('img');
          posterImg.className = 'sg-poster';
          posterImg.alt = '';
          posterImg.decoding = 'async';
          posterImg.addEventListener('load', () => {
            this.slotSignatures[slotIdx] = '';
            this._pendingDirtySlots.add(slotIdx);
            this._dirty = true;
            if (!this._paintPending && typeof this.canvas?.requestPaint === 'function') {
              this._paintPending = true;
              try {
                this.canvas.requestPaint();
              } catch {
                this._paintPending = false;
              }
            }
          });

          const kicker = document.createElement('div');
          kicker.className = 'sg-kicker';
          const title = document.createElement('div');
          title.className = 'sg-title';
          const sub = document.createElement('div');
          sub.className = 'sg-sub';

          el.appendChild(posterImg);
          el.appendChild(kicker);
          el.appendChild(title);
          el.appendChild(sub);

          let svgWrap: HTMLDivElement | null = null;
          let svgPrimary: SVGElement | null = null;
          let svgSecondary: SVGElement | null = null;
          let svgBars: SVGElement[] = [];

          if (slot.svgKind) {
            const created = this._createSlotSvg(slot.svgKind);
            if (created) {
              svgWrap = created.wrap;
              svgPrimary = created.primary;
              svgSecondary = created.secondary;
              svgBars = created.bars;
              el.appendChild(svgWrap);
            }
          } else if (slot.kind === 'wide' || slot.kind === 'square') {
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
          return { el, posterImg, kicker, title, sub, svgWrap, svgPrimary, svgSecondary, svgBars };
        });

        canvas.appendChild(root);
        this._atlasEl = root;
        this.useHtmlInCanvas = true;
        this._ensureTextureSize(true);

        this._boundOnPaint = (ev?: Event & { changedElements?: unknown[] }) => {
          this._paintPending = false;
          if (!this.texture || !this._atlasEl || this.gl.isContextLost?.()) return;
          try {
            const resized = this._ensureTextureSize(true);
            const drawableGl = this.gl as DrawableWebGL2Context;
            this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);

            const changedTileIds: number[] = [];
            const rawChanged =
              ev && 'changedElements' in ev && Array.isArray(ev.changedElements) ? ev.changedElements : null;
            if (rawChanged) {
              for (let c = 0; c < rawChanged.length; c++) {
                const idx = this._elToSlotIdx.get(rawChanged[c]);
                if (idx !== undefined) changedTileIds.push(idx);
              }
            }

            // A nested drawable is a separate paint surface in Chrome.
            // Copying the parent alone uploads a blank background on the
            // first frame, leaving static signs empty until their text changes.
            const full = resized || this._pendingDirtySlots.size === SIGNAGE_SLOTS.length;
            const dirtyIds = full
              ? SIGNAGE_SLOTS.map((_, i) => i)
              : changedTileIds.length > 0
                ? changedTileIds
                : Array.from(this._pendingDirtySlots);
            this._pendingDirtySlots.clear();
            if (!dirtyIds.length) {
              this.gl.bindTexture(this.gl.TEXTURE_2D, null);
              return;
            }
            const scaleX = this._texWidth / Math.max(1, this.width);
            const scaleY = this._texHeight / Math.max(1, this.height);
            this.lastUploadedSlots = [];
            for (const idx of dirtyIds) {
              const slot = SIGNAGE_SLOTS[idx],
                tile = this._tileEls[idx];
              if (!slot || !tile?.el) continue;
              const dstX = Math.min(
                Math.floor(slot.x * scaleX),
                Math.max(0, this._texWidth - Math.ceil(slot.w * scaleX))
              );
              const dstY = Math.min(
                Math.floor(slot.y * scaleY),
                Math.max(0, this._texHeight - Math.ceil(slot.h * scaleY))
              );
              drawableGl.texElementSubImage2D?.(this.gl.TEXTURE_2D, 0, dstX, dstY, tile.el);
              this.lastUploadedSlots.push(idx);
            }
            if (typeof this.gl.generateMipmap === 'function') {
              this.gl.generateMipmap(this.gl.TEXTURE_2D);
            }
            this.gl.bindTexture(this.gl.TEXTURE_2D, null);
          } catch {
            // Gracefully downgrade to Canvas2D fallback if runtime texElementSubImage2D rejects
            this._teardownDomBackend();
            this._initFallbackCanvas();
            this.slotSignatures.fill('');
            const descriptors = this._buildTileDescriptors(this._state);
            this._paintAndUploadDirtyFallback(descriptors, this._state.time || 0);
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
    this._fallbackCanvas = createAtlasCanvas(this.width, this.height);
    this._fallbackCtx = this._fallbackCanvas ? this._fallbackCanvas.getContext('2d') : null;
    this._scratchCanvas = createAtlasCanvas(this.width, 256);
    this._scratchCtx = this._scratchCanvas ? this._scratchCanvas.getContext('2d') : null;
  }

  private _teardownDomBackend(): void {
    detachAtlasDomBackend(this.canvas, this._boundOnPaint, this._atlasEl);
    this._boundOnPaint = null;
    this._atlasEl = null;
    this._tileEls = [];
    this._elToSlotIdx.clear();
    this.useHtmlInCanvas = false;
  }

  setVisibleSlots(slots: ReadonlySet<number> | null): void {
    this._visibleSlots = slots ? new Set<number>(slots) : null;
  }

  setPerfLevel(level: number): void {
    this._perfLevel = Math.max(0, Math.floor(Number(level) || 0));
  }

  isHeroAnimAllowed(): boolean {
    return this.useHtmlInCanvas && this._perfLevel < 2 && this.updateIntervalMs < 300;
  }

  getActiveHeroSlots(): number[] {
    if (!this.isHeroAnimAllowed()) return [];
    const active: number[] = [];
    for (let i = 0; i < HERO_ANIM_SLOT_INDICES.length && active.length < MAX_HERO_ANIM_TILES; i++) {
      const idx = HERO_ANIM_SLOT_INDICES[i];
      if (this._visibleSlots === null || this._visibleSlots.has(idx)) {
        active.push(idx);
      }
    }
    return active;
  }

  private _stateChanged(next: SignageState): boolean {
    const prev = this._state;
    if (
      prev.streetGuest?.slot !== next.streetGuest?.slot ||
      prev.streetGuest?.name !== next.streetGuest?.name ||
      prev.disasterReentry !== next.disasterReentry ||
      prev.ionStorm !== next.ionStorm ||
      prev.acidSurge !== next.acidSurge ||
      prev.weatherNight !== next.weatherNight ||
      prev.weatherWetness !== next.weatherWetness ||
      prev.marketRate !== next.marketRate ||
      prev.marketTrend !== next.marketTrend ||
      prev.trainStatus !== next.trainStatus ||
      prev.trainEtaSec !== next.trainEtaSec ||
      prev.dominantFaction !== next.dominantFaction ||
      prev.homeTitle !== next.homeTitle ||
      prev.newsHeadline !== next.newsHeadline ||
      prev.localCredits !== next.localCredits ||
      prev.localAlloy !== next.localAlloy ||
      prev.localPowerProduced !== next.localPowerProduced ||
      prev.localPowerConsumed !== next.localPowerConsumed ||
      prev.localLowPower !== next.localLowPower ||
      prev.localSuperweaponCharge !== next.localSuperweaponCharge ||
      prev.localSuperweaponReady !== next.localSuperweaponReady ||
      prev.activeEdict !== next.activeEdict ||
      prev.bridgesDestroyed !== next.bridgesDestroyed ||
      prev.bridgesHolo !== next.bridgesHolo ||
      prev.cryoBreachCount !== next.cryoBreachCount ||
      Math.ceil(prev.nextGeoEruptionSec ?? -1) !== Math.ceil(next.nextGeoEruptionSec ?? -1) ||
      Math.ceil(prev.disasterWarningSec ?? -1) !== Math.ceil(next.disasterWarningSec ?? -1) ||
      Boolean(prev.zonePowerLost) !== Boolean(next.zonePowerLost) ||
      (prev.adSlogan ?? '') !== (next.adSlogan ?? '') ||
      (prev.shopName ?? '') !== (next.shopName ?? '') ||
      Boolean(prev.solarpunk) !== Boolean(next.solarpunk)
    ) {
      return true;
    }
    const prevB = prev.bounty;
    const nextB = next.bounty;
    if (Boolean(prevB) !== Boolean(nextB)) return true;
    if (prevB && nextB && (prevB.targetFaction !== nextB.targetFaction || prevB.reward !== nextB.reward)) {
      return true;
    }
    const prevTeams = prev.teamSummaries || [];
    const nextTeams = next.teamSummaries || [];
    if (prevTeams.length !== nextTeams.length) return true;
    for (let i = 0; i < nextTeams.length; i++) {
      const a = prevTeams[i];
      const b = nextTeams[i];
      if (
        a.callsign !== b.callsign ||
        a.faction !== b.faction ||
        a.yardTier !== b.yardTier ||
        Math.round(a.yardHpRatio * 20) !== Math.round(b.yardHpRatio * 20) ||
        Math.round(a.superweaponCharge * 20) !== Math.round(b.superweaponCharge * 20) ||
        a.activeEdict !== b.activeEdict
      ) {
        return true;
      }
    }
    return false;
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (next) {
      this._dirty = true;
    }
    this.enabled = next;
  }

  /**
   * Switch live signage skin between `'cyberpunk'` (default) and `'solarpunk'` (Art Nouveau enamel).
   */
  setTheme(theme: 'cyberpunk' | 'solarpunk'): void {
    const isSp = theme === 'solarpunk';
    if (Boolean(this._state.solarpunk) !== isSp) {
      this._state = { ...this._state, solarpunk: isSp };
      this.slotSignatures.fill('');
      this._dirty = true;
    }
  }

  /**
   * Fog-gated zone power and disaster countdown from the signage pass (#96). Stored here and applied
   * by update(), which stays the only writer of the painted state.
   */
  setReactiveSignals(signals: Pick<SignageState, 'zonePowerLost' | 'disasterWarningSec'>): void {
    this._reactiveSignals = {
      zonePowerLost: Boolean(signals.zonePowerLost),
      disasterWarningSec: signals.disasterWarningSec ?? null,
    };
  }

  updateState(partialState: Partial<SignageState> = {}): void {
    if (partialState.playerCallsigns) {
      this._persistedCallsigns = {
        ...this._persistedCallsigns,
        ...normalizeCallsignRecord(partialState.playerCallsigns),
      };
    }
    if (typeof partialState.newsHeadline === 'string') {
      this._persistedHeadline = sanitizeSignageLine(partialState.newsHeadline, 84);
    }
    if (typeof partialState.adSlogan === 'string') {
      this._persistedAdSlogan = sanitizeSignageLine(partialState.adSlogan, 44);
    }
    if (typeof partialState.shopName === 'string') {
      this._persistedShopName = sanitizeSignageLine(partialState.shopName, 26);
    }
    const nextState: SignageState = {
      ...this._state,
      ...partialState,
      playerCallsigns: {
        ...this._persistedCallsigns,
        ...(partialState.playerCallsigns ? normalizeCallsignRecord(partialState.playerCallsigns) : {}),
      },
      newsHeadline: partialState.newsHeadline !== undefined ? this._persistedHeadline : this._state.newsHeadline,
      economyHistory: partialState.economyHistory || this._economyHistory,
    };
    // The gated flags have one source, setReactiveSignals(); a full state pushed here cannot reset them.
    nextState.zonePowerLost = this._reactiveSignals.zonePowerLost;
    nextState.disasterWarningSec = this._reactiveSignals.disasterWarningSec;
    nextState.adSlogan = this._persistedAdSlogan;
    nextState.shopName = this._persistedShopName;
    if (this._stateChanged(nextState) || this._lastUploadMs < 0) {
      this._dirty = true;
    }
    this._state = nextState;
  }

  private _recordEconomySample(state: SignageState, timeSec: number): void {
    const t = Number.isFinite(state.time) ? state.time : timeSec;
    if (t < this._lastHistorySampleTime - 1) {
      this._economyHistory = [state.marketRate || 1.0];
      this._lastHistorySampleTime = t;
      return;
    }
    if (t - this._lastHistorySampleTime >= 1.5 || this._economyHistory.length < 2) {
      this._lastHistorySampleTime = t;
      const sample =
        (state.localCredits ?? 0) > 0
          ? (state.localCredits ?? 0) * 0.001 + (state.localAlloy ?? 0) * 0.002
          : state.marketRate || 1.0;
      this._economyHistory.push(Number(sample.toFixed(3)));
      if (this._economyHistory.length > 14) {
        this._economyHistory.shift();
      }
    }
  }

  /**
   * Update signage state from sim & throttle GPU atlas repaint/upload to ~12.5 Hz.
   * Only uploads dirty slots via `gl.texSubImage2D` and regenerates mipmaps when >=1 slot uploaded.
   */
  update(
    sim: unknown,
    envUniforms: unknown = null,
    timeSec = 0,
    nowMs: number = performance?.now?.() ?? Date.now()
  ): void {
    if (!this.enabled) return;

    const activeHero = this.getActiveHeroSlots();
    this.lastAnimatedSlotCount = activeHero.length;
    const minInterval =
      activeHero.length > 0 ? Math.min(this.updateIntervalMs, HERO_ANIM_INTERVAL_MS) : this.updateIntervalMs;

    if (Number.isFinite(this._lastUploadMs) && nowMs - this._lastUploadMs < minInterval) {
      return;
    }

    if (sim || envUniforms) {
      const nextState = extractSignageStateFromSim(sim, envUniforms, timeSec, this._persistedCallsigns);
      if (this._persistedHeadline && !nextState.newsHeadline) {
        nextState.newsHeadline = this._persistedHeadline;
      }
      nextState.zonePowerLost = this._reactiveSignals.zonePowerLost;
      nextState.disasterWarningSec = this._reactiveSignals.disasterWarningSec;
      nextState.adSlogan = this._persistedAdSlogan;
      nextState.shopName = this._persistedShopName;
      this._recordEconomySample(nextState, timeSec);
      nextState.economyHistory = this._economyHistory;
      if (this._stateChanged(nextState)) {
        this._dirty = true;
      }
      this._state = nextState;
    } else {
      this._recordEconomySample(this._state, timeSec);
      if (Number.isFinite(timeSec) && timeSec !== this._state.time) {
        this._state = { ...this._state, time: timeSec };
      }
    }

    const heroBucket = activeHero.length > 0 ? Math.floor((Math.max(0, timeSec) * 1000) / HERO_ANIM_INTERVAL_MS) : -1;
    if (heroBucket >= 0 && heroBucket !== this._lastHeroBucket) {
      this._lastHeroBucket = heroBucket;
      this._dirty = true;
    } else if (heroBucket < 0 && this._lastHeroBucket >= 0) {
      this._lastHeroBucket = -1;
    }

    if (!this._dirty && Number.isFinite(this._lastUploadMs)) {
      return;
    }

    this._lastUploadMs = nowMs;
    this._dirty = false;

    const descriptors = this._buildTileDescriptors(this._state);
    if (this.useHtmlInCanvas && this._atlasEl) {
      const dirtyCount = this._syncDomTiles(descriptors);
      if (dirtyCount > 0 && !this._paintPending && typeof this.canvas?.requestPaint === 'function') {
        this._paintPending = true;
        try {
          this.canvas.requestPaint();
        } catch {
          this._paintPending = false;
        }
      }
    } else if (this._fallbackCtx) {
      this._paintAndUploadDirtyFallback(descriptors, this._state.time || timeSec);
    }
  }

  private _getOrLoadPosterImage(url: string, slotIdx: number): HTMLImageElement | null {
    this._slotPosterUrls[slotIdx] = url;
    if (this._posterImages.has(url)) {
      return this._posterImages.get(url) ?? null;
    }
    if (typeof Image === 'undefined') {
      this._posterImages.set(url, null);
      return null;
    }
    try {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        for (let i = 0; i < this._slotPosterUrls.length; i++) {
          if (this._slotPosterUrls[i] === url) {
            this.slotSignatures[i] = '';
          }
        }
        this._dirty = true;
        announceAtlasChange(this.canvas);
      };
      img.onerror = () => {
        this._posterImages.set(url, null);
      };
      img.src = resolveAssetUrl(url);
      this._posterImages.set(url, img);
      return img;
    } catch {
      this._posterImages.set(url, null);
      return null;
    }
  }

  private _computeSlotSignature(slotIdx: number, d: SignageTileDescriptor): string {
    const svgPart = d.svgKind
      ? `|${d.svgKind}:${Math.round((d.svgRatio ?? 0) * 100)}:${(d.svgValues || []).slice(-6).join(',')}:${d.svgAlert ? 1 : 0}`
      : '';
    const posterImg = d.posterUrl ? this._posterImages.get(d.posterUrl) : null;
    const posterReady = posterImg && posterImg.complete && posterImg.naturalWidth > 0 ? 1 : 0;
    const posterPart = d.posterUrl ? `|p:${d.posterUrl}:${posterReady}` : '';
    const animPart = d.animBucket !== undefined ? `|a:${d.animBucket}` : '';
    const spPart = d.solarpunk ? `|sp:${d.enamelTone ?? 'parchment'}` : '';
    return `${slotIdx}|${d.kicker}|${d.title}|${d.sub}|${d.border}|${d.accent}|${d.alert ? 1 : 0}|${d.ion ? 1 : 0}${svgPart}${posterPart}${animPart}${spPart}`;
  }

  private _buildSolarpunkTileDescriptors(st: SignageState): SignageTileDescriptor[] {
    const reentry = (st.disasterReentry || 0) > 0.15;
    const ion = (st.ionStorm || 0) > 0.15;
    const brand = getLocalizedSignageBrand(st.dominantFaction);
    const rateStr = (st.marketRate ?? 1.0).toFixed(2);
    const trendArrow = (st.marketTrend ?? 0) >= 0 ? '▲' : '▼';
    const { ecoHist, prod, cons, pwrRatio, lowPwr, swRatio, swPct, swReady, edictLabel } = computeTelemetryMetrics(
      st,
      this._economyHistory,
      t('signage.solar.defaultEdict', undefined, 'SOLAR HARMONY')
    );

    const brass = '#c99c4a';
    const warmGold = '#efc56a';
    const aqua = '#48bfb4';
    const deepTeal = '#173a3a';
    const terracotta = '#b87654';

    const pHarvest = './assets/posters/solarpunk/poster_sp_harvest_coop.png';
    const pSolar = './assets/posters/solarpunk/poster_sp_solar_grid.png';
    const pWater = './assets/posters/solarpunk/poster_sp_water_commons.png';
    const pTransit = './assets/posters/solarpunk/poster_sp_transit_ring.png';

    const newsLine = sanitizeSignageLine(
      st.newsHeadline ||
        t(
          'signage.solar.defaultNews',
          { rate: rateStr },
          'HELIOS CHRONICLE · SOLAR OUTPUT NOMINAL · EXCHANGE {rate} VTX/ALY'
        ),
      78
    );

    const hqDescriptors = buildHqDescriptors(st, this._persistedCallsigns, reentry, ion, { brass, warmGold });

    const descriptors: SignageTileDescriptor[] = [
      // 0..3: Wide
      {
        kicker: t('signage.solar.wide_market.kicker', undefined, 'HELIOS SOLAR GRID · LIVE'),
        title: reentry
          ? t('signage.solar.wide_market.titleAlert', undefined, 'SHELTER ADVISORY')
          : t('signage.solar.wide_market.title', undefined, 'HELIOS SOLAR GRID'),
        sub: reentry
          ? t('signage.solar.wide_market.subAlert', undefined, 'SEEK CONSERVATORY COVER')
          : t('signage.solar.wide_market.sub', { rate: rateStr, arrow: trendArrow }, 'COMMONS EXCHANGE {rate} {arrow}'),
        border: brass,
        accent: deepTeal,
        alert: reentry,
        ion,
        svgKind: 'sparkline',
        svgValues: ecoHist,
        posterUrl: pSolar,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.wide_bounty.kicker', undefined, 'SUNWELL COOPERATIVE'),
        title: st.bounty
          ? t('signage.solar.wide_bounty.titleBounty', { reward: st.bounty.reward }, 'REWARD {reward} VTX')
          : t('signage.solar.wide_bounty.title', undefined, 'SUNWELL HARVEST CO-OP'),
        sub: st.bounty
          ? t(
              'signage.solar.wide_bounty.subBounty',
              { target: String(st.bounty.targetFaction).toUpperCase() },
              'BOUNTY · {target}'
            )
          : t('signage.solar.wide_bounty.sub', undefined, 'SEASONAL PRODUCE & SEED SHARE'),
        border: brass,
        accent: warmGold,
        alert: reentry,
        ion,
        posterUrl: pHarvest,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.wide_faction.kicker', undefined, 'BOTANICAL COMMONS'),
        title: t('signage.solar.wide_faction.title', undefined, 'SUNWELL HARVEST CO-OP'),
        sub: t('signage.solar.wide_faction.sub', { brand: brand.name }, '{brand} · TERRACED ORCHARDS'),
        border: brass,
        accent: terracotta,
        alert: false,
        ion,
        posterUrl: pHarvest,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.wide_synth.kicker', undefined, 'HYDROLOGY GUILD'),
        title: t('signage.solar.wide_synth.title', undefined, 'AQUEDUCT FLOW OPTIMAL'),
        sub: t('signage.solar.wide_synth.sub', undefined, 'CRYSTAL CANALS & BIOSWALE WEIRS'),
        border: brass,
        accent: aqua,
        alert: false,
        ion,
        posterUrl: pWater,
        solarpunk: true,
        enamelTone: 'teal',
      },

      // 4..7: Tall
      {
        kicker: t('signage.solar.tall_kanji.kicker', undefined, 'HELIOS'),
        title: t('signage.solar.tall_kanji.title', undefined, 'SUNWELL'),
        sub: t('signage.solar.tall_kanji.sub', undefined, 'GARDEN WARD'),
        border: brass,
        accent: deepTeal,
        alert: reentry,
        ion,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.tall_hotel.kicker', undefined, 'TERRACE'),
        title: t('signage.solar.tall_hotel.title', undefined, 'CANOPY'),
        sub: t('signage.solar.tall_hotel.sub', undefined, 'OPEN COMMONS'),
        border: brass,
        accent: warmGold,
        alert: reentry,
        ion,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.tall_ramen.kicker', undefined, 'MARKET'),
        title: t('signage.solar.tall_ramen.title', undefined, 'ORCHARD'),
        sub: t('signage.solar.tall_ramen.sub', undefined, 'HARVEST HALL'),
        border: brass,
        accent: terracotta,
        alert: false,
        ion,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.tall_corp.kicker', undefined, 'SOLAR'),
        title: t('signage.solar.tall_corp.title', undefined, 'COMMONS'),
        sub: t('signage.solar.tall_corp.sub', undefined, 'CIVIC ARCH'),
        border: brass,
        accent: aqua,
        alert: reentry,
        ion,
        solarpunk: true,
        enamelTone: 'teal',
      },

      // 8..11: Square
      {
        kicker: t('signage.solar.sq_monument.kicker', undefined, 'SOLAR ARCHIVE'),
        title: t('signage.solar.sq_monument.title', undefined, 'HELIOS'),
        sub: t('signage.solar.sq_monument.sub', undefined, 'CONSERVATORY'),
        border: brass,
        accent: warmGold,
        alert: false,
        ion,
        posterUrl: pSolar,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.sq_telemetry.kicker', undefined, 'MICRO-GRID'),
        title: st.zonePowerLost
          ? t('signage.solar.sq_telemetry.titleLost', undefined, 'GRID OFFLINE')
          : lowPwr
            ? t('signage.solar.sq_telemetry.titleLow', undefined, 'LOW RESERVE')
            : t('signage.solar.sq_telemetry.titleOk', undefined, 'SOLAR OPTIMAL'),
        sub: st.zonePowerLost
          ? t('signage.solar.sq_telemetry.subLost', undefined, 'CHECK RELAY PYLON')
          : t('signage.solar.sq_telemetry.subOk', { prod, cons }, 'GRID {prod}/{cons} MW'),
        border: st.zonePowerLost ? '#c96444' : brass,
        accent: aqua,
        alert: Boolean(st.zonePowerLost),
        ion,
        svgKind: 'powerbar',
        svgRatio: st.zonePowerLost ? 0.1 : pwrRatio,
        svgAlert: Boolean(st.zonePowerLost || lowPwr),
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.sq_hazard.kicker', undefined, 'CANAL WEIR'),
        title: t('signage.solar.sq_hazard.title', undefined, 'FLOW CLEAR'),
        sub: t('signage.solar.sq_hazard.sub', undefined, 'AQUEDUCT GUILD'),
        border: brass,
        accent: deepTeal,
        alert: false,
        ion,
        posterUrl: pWater,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.sq_bazaar.kicker', undefined, 'CO-OP MARKET'),
        title: t('signage.solar.sq_bazaar.title', undefined, 'HARVEST'),
        sub: t('signage.solar.sq_bazaar.sub', undefined, 'ARTISAN PAVILION'),
        border: brass,
        accent: terracotta,
        alert: false,
        ion,
        posterUrl: pHarvest,
        solarpunk: true,
        enamelTone: 'parchment',
      },

      // 12..15: Marquee
      {
        kicker: t('signage.solar.marq_maglev.kicker', undefined, 'CIVIC TRANSIT'),
        title: t('signage.solar.marq_maglev.title', { eta: st.trainEtaSec }, 'GARDEN RINGLINE · NEXT TRAM {eta}s'),
        sub: t('signage.solar.marq_maglev.sub', undefined, 'SOLAR SHUTTLE LOOP'),
        border: brass,
        accent: deepTeal,
        alert: false,
        ion,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.marq_ticker.kicker', undefined, 'COOPERATIVE LEDGER'),
        title: t(
          'signage.solar.marq_ticker.title',
          { rate: rateStr, arrow: trendArrow },
          'SUNWELL HARVEST CO-OP · VTX {rate} {arrow}'
        ),
        sub: t('signage.solar.marq_ticker.sub', undefined, 'MATERIAL CYCLE'),
        border: brass,
        accent: warmGold,
        alert: reentry,
        ion,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.marq_mall.kicker', undefined, 'CONSERVATORY PLAZA'),
        title: t('signage.solar.marq_mall.title', undefined, 'HELIOS SOLAR GRID · ALL TERRACES OPEN'),
        sub: t('signage.solar.marq_mall.sub', undefined, 'SUNWELL SANCTUARY'),
        border: brass,
        accent: deepTeal,
        alert: false,
        ion,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.marq_alert.kicker', undefined, 'AQUEDUCT TELEMETRY'),
        title: st.zonePowerLost
          ? t('signage.solar.marq_alert.titleLost', undefined, 'MICRO-GRID RELAY INTERVENTION')
          : t('signage.solar.marq_alert.titleOk', undefined, 'AQUEDUCT FLOW OPTIMAL · PROMENADES CLEAR'),
        sub: t('signage.solar.marq_alert.sub', undefined, 'COMMONS DISPATCH'),
        border: brass,
        accent: aqua,
        alert: Boolean(st.zonePowerLost),
        ion,
        solarpunk: true,
        enamelTone: 'teal',
      },

      // 16..19: Infrastructure
      {
        kicker: t('signage.solar.wide_highway.kicker', undefined, 'GARDEN RINGLINE'),
        title:
          (st.bridgesDestroyed ?? 0) > 0
            ? t('signage.solar.wide_highway.titleOut', undefined, 'BRIDGE REPAIR NEEDED')
            : t('signage.solar.wide_highway.titleOk', undefined, 'GARDEN RINGLINE · CLEAR'),
        sub: t('signage.solar.wide_highway.sub', undefined, 'LIMESTONE PROMENADE CORRIDOR'),
        border: brass,
        accent: deepTeal,
        alert: (st.bridgesDestroyed ?? 0) > 0,
        ion,
        posterUrl: pTransit,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.wide_harbor.kicker', undefined, 'AQUEDUCT WATER GUILD'),
        title: t('signage.solar.wide_harbor.title', undefined, 'AQUEDUCT FLOW OPTIMAL'),
        sub: t('signage.solar.wide_harbor.sub', undefined, 'FRESHWATER CANAL LOCKS OPEN'),
        border: brass,
        accent: aqua,
        alert: false,
        ion,
        posterUrl: pWater,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.wide_tunnel.kicker', undefined, 'TERRACE PASSAGE'),
        title: t('signage.solar.wide_tunnel.title', undefined, 'SHADED PERGOLA WALK'),
        sub: t('signage.solar.wide_tunnel.sub', undefined, 'PEDESTRIAN & CONVOY CLEARANCE'),
        border: brass,
        accent: deepTeal,
        alert: false,
        ion,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.wide_portal.kicker', undefined, 'VALLEY GATEWAY'),
        title: t('signage.solar.wide_portal.title', undefined, 'HELIOS COMMONS PORTAL'),
        sub: t('signage.solar.wide_portal.sub', undefined, 'WELCOME TO THE SUNWELL BASIN'),
        border: brass,
        accent: warmGold,
        alert: reentry,
        ion,
        posterUrl: pTransit,
        solarpunk: true,
        enamelTone: 'teal',
      },

      // 20..22: Player Structure Telemetry
      {
        kicker: t('signage.solar.bldg_refinery.kicker', undefined, 'HARVEST EXCHANGE'),
        title: t(
          'signage.solar.bldg_refinery.title',
          { credits: st.localCredits ?? 0, alloy: st.localAlloy ?? 0 },
          '{credits} VTX · {alloy} ALY'
        ),
        sub: t('signage.solar.bldg_refinery.sub', { rate: rateStr, arrow: trendArrow }, 'RATE {rate} {arrow}'),
        border: brass,
        accent: warmGold,
        alert: false,
        ion,
        svgKind: 'sparkline',
        svgValues: ecoHist,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.bldg_superweapon.kicker', undefined, 'SOLAR CATALYST ARRAY'),
        title: st.hasSuperweaponBuilding
          ? swReady
            ? t('signage.solar.bldg_superweapon.titleReady', undefined, 'ARRAY READY')
            : t('signage.solar.bldg_superweapon.titleCharging', { pct: swPct }, 'CHARGING {pct}%')
          : t('signage.solar.bldg_superweapon.titleStandby', undefined, 'ARRAY STANDBY'),
        sub: st.hasSuperweaponBuilding
          ? lowPwr
            ? t('signage.solar.bldg_superweapon.subLowPower', undefined, 'LOW RESERVE HOLD')
            : t('signage.solar.bldg_superweapon.subAlign', undefined, 'SOLAR ALIGNMENT')
          : t('signage.solar.bldg_superweapon.subFocus', undefined, 'HELIOS FOCUS'),
        border: brass,
        accent: warmGold,
        alert: swReady,
        ion,
        svgKind: 'ring',
        svgRatio: st.hasSuperweaponBuilding ? swRatio : 0.15,
        svgAlert: swReady,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.bldg_power.kicker', { edict: edictLabel }, 'HELIOS SOLAR GRID · {edict}'),
        title: st.zonePowerLost
          ? t('signage.solar.bldg_power.titleLost', undefined, 'GRID OFFLINE')
          : lowPwr
            ? t('signage.solar.bldg_power.titleLow', { prod, cons }, 'RESERVE LOW {prod}/{cons} MW')
            : t('signage.solar.bldg_power.titleOk', { prod, cons }, 'SOLAR SURPLUS {prod}/{cons} MW'),
        sub: st.zonePowerLost
          ? t('signage.solar.bldg_power.subLost', undefined, 'CHECK RELAY SUBGRID')
          : t('signage.solar.bldg_power.subOk', undefined, 'CLEAN COMMUNITY MICRO-GRID'),
        border: st.zonePowerLost || lowPwr ? '#c96444' : brass,
        accent: aqua,
        alert: Boolean(st.zonePowerLost || lowPwr),
        ion,
        svgKind: 'powerbar',
        svgRatio: st.zonePowerLost ? 0.1 : pwrRatio,
        svgAlert: Boolean(st.zonePowerLost || lowPwr),
        solarpunk: true,
        enamelTone: 'teal',
      },

      // 23..28: Multiplayer HQ Callsign Marquees
      ...hqDescriptors,

      // 29..31: Commons Kiosk, Ringline & Chronicle
      {
        kicker: t('signage.solar.wide_fuel.kicker', undefined, 'SEED & TOOL LIBRARY'),
        title: t('signage.solar.wide_fuel.title', undefined, 'SUNWELL HARVEST CO-OP'),
        sub: t('signage.solar.wide_fuel.sub', undefined, 'OPEN COMMUNITY WORKSHOP'),
        border: brass,
        accent: deepTeal,
        alert: false,
        ion,
        posterUrl: pHarvest,
        solarpunk: true,
        enamelTone: 'parchment',
      },
      {
        kicker: t('signage.solar.wide_toll.kicker', undefined, 'GARDEN RINGLINE'),
        title: t('signage.solar.wide_toll.title', undefined, 'HELIOS SOLAR GRID · WAYPOINT'),
        sub: t('signage.solar.wide_toll.sub', undefined, 'SOLAR SHUTTLE & CARGO TRIKE BAY'),
        border: brass,
        accent: warmGold,
        alert: reentry,
        ion,
        posterUrl: pTransit,
        solarpunk: true,
        enamelTone: 'teal',
      },
      {
        kicker: t('signage.solar.wide_news.kicker', undefined, 'HELIOS CHRONICLE'),
        title: newsLine,
        sub: t('signage.solar.wide_news.sub', undefined, 'CIVIC BULLETIN BOARD'),
        border: brass,
        accent: deepTeal,
        alert: reentry,
        ion,
        solarpunk: true,
        enamelTone: 'parchment',
      },
    ];

    return personalizeStreetDisplay(descriptors, st);
  }

  _buildTileDescriptors(st: SignageState): SignageTileDescriptor[] {
    if (st.solarpunk) {
      return this._buildSolarpunkTileDescriptors(st);
    }
    const reentry = (st.disasterReentry || 0) > 0.15;
    const ion = (st.ionStorm || 0) > 0.15;
    const acid = (st.acidSurge || 0) > 0.15;
    const brand = getLocalizedSignageBrand(st.dominantFaction);

    const rateStr = (st.marketRate ?? 1.0).toFixed(2);
    const trendArrow = (st.marketTrend ?? 0) >= 0 ? '▲' : '▼';
    const bountyText = st.bounty
      ? t(
          'signage.cyber.bountyWanted',
          { target: String(st.bounty.targetFaction).toUpperCase(), reward: st.bounty.reward },
          'WANTED: {target} // {reward} VTX'
        )
      : t('signage.cyber.bountyDefault', undefined, 'SECTOR BOUNTY BOARD // ACTIVE');

    const trainText =
      st.trainStatus === 'DERAILED'
        ? t('signage.cyber.trainDerailed', undefined, 'MAGLEV // DERAILED - TRACK HAZARD')
        : st.trainStatus === 'BOARDING'
          ? t('signage.cyber.trainBoarding', { eta: st.trainEtaSec }, 'MAGLEV // BOARDING ({eta}s)')
          : t('signage.cyber.trainExpress', { eta: st.trainEtaSec }, 'MAGLEV EXPRESS // ETA {eta}s');

    const emergencyKicker = reentry
      ? t('signage.cyber.emergencyReentry', undefined, '!! ORBITAL RE-ENTRY ALERT !!')
      : ion
        ? t('signage.cyber.emergencyIon', undefined, '!! ION STORM INTERFERENCE !!')
        : acid
          ? t('signage.cyber.emergencyAcid', undefined, '!! ACID SURGE WARNING !!')
          : null;

    const { ecoHist, prod, cons, pwrRatio, lowPwr, swRatio, swPct, swReady, edictLabel } = computeTelemetryMetrics(
      st,
      this._economyHistory,
      t('signage.cyber.defaultEdict', undefined, 'GRID NOMINAL')
    );
    const newsLine = sanitizeSignageLine(
      st.newsHeadline ||
        (reentry
          ? t('signage.cyber.newsReentry', undefined, 'ORBITAL ALERT: HIGH-ENERGY RE-ENTRY CORRIDOR ACTIVE')
          : t(
              'signage.cyber.newsDefault',
              { brand: brand.name, rate: rateStr },
              '{brand} SEISMOLOGY: VITRIX EXCHANGE AT {rate} VTX/ALY'
            )),
      78
    );

    const hqDescriptors = buildHqDescriptors(st, this._persistedCallsigns, reentry, ion);

    const descriptors: SignageTileDescriptor[] = [
      // 0..3: Wide
      {
        kicker: emergencyKicker || t('signage.cyber.wide_market.kicker', undefined, 'VITRIX COMMODITIES // LIVE'),
        title: reentry
          ? t('signage.cyber.wide_market.titleAlert', undefined, 'EVACUATE DROP ZONE')
          : t('signage.cyber.wide_market.title', { rate: rateStr, arrow: trendArrow }, 'VTX/ALY {rate} {arrow}'),
        sub: reentry
          ? t('signage.cyber.wide_market.subAlert', undefined, 'THERMAL IMPACT IMMINENT')
          : t('signage.cyber.wide_market.sub', undefined, 'NEON EXCHANGE · SECTOR 04'),
        border: reentry ? '#ff3850' : '#2eeeff',
        accent: '#ffd666',
        alert: reentry,
        ion,
        svgKind: 'sparkline',
        svgValues: ecoHist,
      },
      {
        kicker: ion
          ? t('signage.cyber.wide_bounty.kickerIon', undefined, 'COMMS DISRUPTED')
          : t('signage.cyber.wide_bounty.kicker', undefined, 'SYNDICATE CONTRACT'),
        title: ion
          ? t('signage.cyber.wide_bounty.titleIon', undefined, 'ION INTERFERENCE')
          : st.bounty
            ? t('signage.cyber.wide_bounty.titleReward', { reward: st.bounty.reward }, '{reward} VTX')
            : t('signage.cyber.wide_bounty.titleActive', undefined, 'BOUNTY ACTIVE'),
        sub: ion ? t('signage.cyber.wide_bounty.subIon', undefined, 'SHIELD CAPACITORS OVERLOADED') : bountyText,
        border: ion ? '#a970ff' : '#ff4d8d',
        accent: '#ffdf66',
        alert: reentry,
        ion,
      },
      {
        kicker: t('signage.cyber.wide_faction.kicker', { brand: brand.name }, '{brand} CONTROL'),
        title: brand.name,
        sub: brand.slogan,
        border: brand.primary,
        accent: brand.accent,
        alert: false,
        ion,
        posterUrl:
          st.dominantFaction === 'glassbone'
            ? './assets/posters/poster_glassbone_grid.png'
            : st.dominantFaction === 'chitin'
              ? './assets/posters/poster_chitin_covenant.png'
              : './assets/posters/poster_ironbloom_corp.png',
      },
      {
        kicker: t('signage.cyber.wide_synth.kicker', undefined, 'SYNTH BROADCAST // 88.4'),
        title: acid
          ? t('signage.cyber.wide_synth.titleAcid', undefined, 'ACID RAIN ADVISORY')
          : t('signage.cyber.wide_synth.title', undefined, 'NEO-SECTOR LIVE'),
        sub: acid
          ? t('signage.cyber.wide_synth.subAcid', undefined, 'CORROSIVE TIDE RISING')
          : st.adSlogan || t('signage.cyber.wide_synth.sub', undefined, 'VITRIX GRID NOMINAL // 24H'),
        border: acid ? '#62ff5e' : '#ff47a3',
        accent: '#3ce8ff',
        alert: acid && !ion,
        ion,
        posterUrl: './assets/posters/poster_chitin_covenant.png',
      },

      // 4..7: Tall
      {
        kicker: t('signage.cyber.tall_kanji.kicker', undefined, '新東京'),
        title: t('signage.cyber.tall_kanji.title', undefined, '電脳都市'),
        sub: t('signage.cyber.tall_kanji.sub', undefined, 'CYBER CORE'),
        border: '#2eeeff',
        accent: '#ff47a3',
        alert: reentry,
        ion,
      },
      {
        kicker: t('signage.cyber.tall_hotel.kicker', undefined, 'PODS 24H'),
        title: reentry
          ? t('signage.cyber.tall_hotel.titleAlert', undefined, 'LOCKDOWN')
          : t('signage.cyber.tall_hotel.title', undefined, 'CAPSULE'),
        sub: reentry
          ? t('signage.cyber.tall_hotel.subAlert', undefined, 'SHELTER NOW')
          : t('signage.cyber.tall_hotel.sub', undefined, 'VACANCY'),
        border: '#ff47a3',
        accent: '#2eeeff',
        alert: reentry,
        ion,
      },
      {
        kicker: t('signage.cyber.tall_ramen.kicker', undefined, '夜食 // 24H'),
        title: t('signage.cyber.tall_ramen.title', undefined, '合成麺処'),
        sub: st.shopName || t('signage.cyber.tall_ramen.sub', undefined, 'CYBER RAMEN'),
        border: '#ff9438',
        accent: '#ffe066',
        alert: false,
        ion,
      },
      {
        kicker: brand.name,
        title: t('signage.cyber.tall_corp.title', undefined, 'VITRIX'),
        sub: t('signage.cyber.tall_corp.sub', undefined, 'CORP TOWER'),
        border: brand.primary,
        accent: brand.accent,
        alert: reentry,
        ion,
      },

      // 8..11: Square
      {
        kicker: t('signage.cyber.sq_monument.kicker', undefined, 'MONUMENT'),
        title: brand.name.slice(0, 6),
        sub: t('signage.cyber.sq_monument.sub', undefined, 'SECTOR ARCHIVE'),
        border: brand.accent,
        accent: brand.primary,
        alert: false,
        ion,
        posterUrl: './assets/posters/poster_glassbone_grid.png',
      },
      {
        kicker: t('signage.cyber.sq_telemetry.kicker', undefined, 'DATA NODE'),
        title: st.zonePowerLost
          ? t('signage.cyber.sq_telemetry.titleLost', undefined, 'POWER LOST')
          : ion
            ? t('signage.cyber.sq_telemetry.titleIon', undefined, 'ERR//99')
            : lowPwr
              ? t('signage.cyber.sq_telemetry.titleLow', undefined, 'LOW PWR')
              : t('signage.cyber.sq_telemetry.titleOk', undefined, 'SYNC OK'),
        sub: st.zonePowerLost
          ? t('signage.cyber.sq_telemetry.subLost', undefined, 'SUBSTATION OFFLINE')
          : t('signage.cyber.sq_telemetry.subOk', { prod, cons }, 'GRID {prod}/{cons} MW'),
        border: st.zonePowerLost ? '#ff3850' : lowPwr ? '#ffaa38' : '#3ce8ff',
        accent: st.zonePowerLost ? '#ffd666' : '#62ff9c',
        alert: Boolean(st.zonePowerLost),
        ion,
        svgKind: 'powerbar',
        svgRatio: st.zonePowerLost ? 0.1 : pwrRatio,
        svgAlert: Boolean(st.zonePowerLost || lowPwr),
      },
      {
        kicker:
          st.disasterWarningSec != null && st.disasterWarningSec > 0
            ? t('signage.cyber.sq_hazard.kickerDisaster', undefined, 'DISASTER WARNING')
            : st.nextGeoEruptionSec != null && st.nextGeoEruptionSec <= 25
              ? t('signage.cyber.sq_hazard.kickerGeo', undefined, 'GEOTHERMAL VENT')
              : (st.cryoBreachCount ?? 0) > 0
                ? t('signage.cyber.sq_hazard.kickerCryo', undefined, 'CRYO PIPELINE')
                : t('signage.cyber.sq_hazard.kicker', undefined, 'REACTOR'),
        title:
          st.disasterWarningSec != null && st.disasterWarningSec > 0
            ? t(
                'signage.cyber.sq_hazard.titleDisaster',
                { sec: Math.max(1, Math.ceil(st.disasterWarningSec)) },
                'IMPACT IN {sec}S'
              )
            : st.nextGeoEruptionSec != null && st.nextGeoEruptionSec <= 25
              ? t(
                  'signage.cyber.sq_hazard.titleGeo',
                  { sec: Math.max(1, Math.ceil(st.nextGeoEruptionSec)) },
                  'ERUPTION {sec}S'
                )
              : (st.cryoBreachCount ?? 0) > 0
                ? t('signage.cyber.sq_hazard.titleCryo', undefined, '-184°C BREACH')
                : acid
                  ? t('signage.cyber.sq_hazard.titleAcid', undefined, 'HAZARD')
                  : t('signage.cyber.sq_hazard.title', undefined, 'HIGH V'),
        sub:
          st.disasterWarningSec != null && st.disasterWarningSec > 0
            ? t('signage.cyber.sq_hazard.subDisaster', undefined, 'EVACUATE IMPACT ZONE')
            : st.nextGeoEruptionSec != null && st.nextGeoEruptionSec <= 25
              ? t('signage.cyber.sq_hazard.subGeo', undefined, 'SEISMIC PRESSURE HIGH')
              : (st.cryoBreachCount ?? 0) > 0
                ? t('signage.cyber.sq_hazard.subCryo', undefined, 'CRYOGENIC SLIP ZONE')
                : t('signage.cyber.sq_hazard.sub', undefined, 'FUEL & POWER'),
        border:
          (st.disasterWarningSec != null && st.disasterWarningSec > 0) ||
          (st.nextGeoEruptionSec != null && st.nextGeoEruptionSec <= 10)
            ? '#ff3850'
            : (st.cryoBreachCount ?? 0) > 0
              ? '#3ce8ff'
              : '#ffaa38',
        accent: '#ff4444',
        alert:
          (st.disasterWarningSec != null && st.disasterWarningSec > 0) ||
          reentry ||
          acid ||
          (st.nextGeoEruptionSec != null && st.nextGeoEruptionSec <= 10),
        ion,
        posterUrl: './assets/posters/poster_vitrix_hazard.png',
      },
      {
        kicker: t('signage.cyber.sq_bazaar.kicker', undefined, 'BAZAAR'),
        title: t('signage.cyber.sq_bazaar.title', undefined, 'OPEN'),
        sub: t('signage.cyber.sq_bazaar.sub', undefined, 'NIGHT MARKET'),
        border: '#ff52b2',
        accent: '#ffdf66',
        alert: false,
        ion,
        posterUrl: './assets/posters/poster_noodle_bazaar.png',
      },

      // 12..15: Marquee
      {
        kicker: t('signage.cyber.marq_maglev.kicker', undefined, 'TRANSIT AUTHORITY'),
        title: trainText,
        sub: t('signage.cyber.marq_maglev.sub', undefined, 'MAGLEV LINE A'),
        border: st.trainStatus === 'DERAILED' ? '#ff3850' : '#2eeeff',
        accent: '#ffd666',
        alert: st.trainStatus === 'DERAILED',
        ion,
      },
      {
        kicker: t('signage.cyber.marq_ticker.kicker', undefined, 'MARKET FEED'),
        title: t(
          'signage.cyber.marq_ticker.title',
          { bountyText, rate: rateStr, arrow: trendArrow },
          '{bountyText} · VTX {rate} {arrow}'
        ),
        sub: t('signage.cyber.marq_ticker.sub', undefined, 'LIVE FEED'),
        border: '#ff47a3',
        accent: '#3ce8ff',
        alert: reentry,
        ion,
      },
      {
        kicker: t('signage.cyber.marq_mall.kicker', undefined, 'MEGA PLAZA'),
        title: t('signage.cyber.marq_mall.title', { brand: brand.name }, '{brand} COMMERCIAL DISTRICT // OPEN 24H'),
        sub: t('signage.cyber.marq_mall.sub', undefined, 'LEVELS 1-8'),
        border: brand.primary,
        accent: brand.accent,
        alert: false,
        ion,
      },
      {
        kicker: t('signage.cyber.marq_alert.kicker', undefined, 'SECTOR DISPATCH'),
        title:
          st.disasterWarningSec != null && st.disasterWarningSec > 0
            ? t(
                'signage.cyber.marq_alert.titleCountdown',
                { sec: Math.max(1, Math.ceil(st.disasterWarningSec)) },
                'DISASTER COUNTDOWN // T-{sec}S'
              )
            : st.zonePowerLost
              ? t('signage.cyber.marq_alert.titlePowerLost', undefined, 'POWER LOST // SUBSTATION ALERT')
              : emergencyKicker || t('signage.cyber.marq_alert.titleClear', undefined, 'ALL TRANSIT CORRIDORS CLEAR'),
        sub: t('signage.cyber.marq_alert.sub', undefined, 'GRID TELEMETRY'),
        border: st.disasterWarningSec || st.zonePowerLost || emergencyKicker ? '#ff3850' : '#62ff9c',
        accent: '#ffd666',
        alert: Boolean(st.disasterWarningSec || st.zonePowerLost || emergencyKicker),
        ion,
      },

      // 16..19: Wave 6 Infrastructure
      {
        kicker: t('signage.cyber.wide_highway.kicker', undefined, 'EXPRESSWAY // RT-04'),
        title: reentry
          ? t('signage.cyber.wide_highway.titleLockdown', undefined, 'LOCKDOWN ACTIVE')
          : (st.bridgesDestroyed ?? 0) > 0
            ? t('signage.cyber.wide_highway.titleOut', undefined, '✕ BRIDGE OUT // REROUTE')
            : (st.bridgesHolo ?? 0) > 0
              ? t('signage.cyber.wide_highway.titleHolo', undefined, '◈ HOLO-SPAN ACTIVE')
              : t('signage.cyber.wide_highway.title', undefined, 'HEAVY FREIGHT LANE ▼ ▼'),
        sub:
          (st.bridgesDestroyed ?? 0) > 0
            ? t('signage.cyber.wide_highway.subOut', undefined, 'ENGINEER REPAIR NEEDED')
            : t('signage.cyber.wide_highway.sub', undefined, 'ARTERIAL TRANSIT CORRIDOR'),
        border:
          reentry || (st.bridgesDestroyed ?? 0) > 0 ? '#ff3850' : (st.bridgesHolo ?? 0) > 0 ? '#c842ff' : '#2eeeff',
        accent: '#ffd666',
        alert: reentry || (st.bridgesDestroyed ?? 0) > 0,
        ion,
        posterUrl: './assets/posters/poster_maglev_ringline.png',
      },
      {
        kicker: t('signage.cyber.wide_harbor.kicker', undefined, 'HARBOR CONTROL // SEAPORT'),
        title: acid
          ? t('signage.cyber.wide_harbor.titleAcid', undefined, 'ACID SURGE ALERT')
          : t('signage.cyber.wide_harbor.title', undefined, 'BERTH 01-06 CLEAR'),
        sub: t('signage.cyber.wide_harbor.sub', undefined, 'COASTAL BEACON ONLINE'),
        border: acid ? '#62ff5e' : '#3ce8ff',
        accent: '#ffd666',
        alert: acid,
        ion,
      },
      {
        kicker: t('signage.cyber.wide_tunnel.kicker', undefined, 'SUBTERRANEAN BORE'),
        title: t('signage.cyber.wide_tunnel.title', undefined, 'TUNNEL VENTILATION'),
        sub: t('signage.cyber.wide_tunnel.sub', undefined, 'CLEARANCE 8.4M // KEEP MOVING'),
        border: '#ffaa38',
        accent: '#2eeeff',
        alert: false,
        ion,
      },
      {
        kicker: t('signage.cyber.wide_portal.kicker', undefined, 'SECTOR PERIMETER GATE'),
        title: t('signage.cyber.wide_portal.title', undefined, 'BLAST PORTAL // ARMED'),
        sub: t('signage.cyber.wide_portal.sub', undefined, 'OFF-MAP CONVOY ACCESS'),
        border: '#c842ff',
        accent: '#3ce8ff',
        alert: reentry,
        ion,
        posterUrl: './assets/posters/poster_blackout_sector.png',
      },

      // 20..22: Player Structure Telemetry w/ SVG Vector Gauges
      {
        kicker: t('signage.cyber.bldg_refinery.kicker', undefined, 'REFINERY TELEMETRY'),
        title: t(
          'signage.cyber.bldg_refinery.title',
          { credits: st.localCredits ?? 0, alloy: st.localAlloy ?? 0 },
          '{credits} VTX // {alloy} ALY'
        ),
        sub: t('signage.cyber.bldg_refinery.sub', { rate: rateStr, arrow: trendArrow }, 'EXCHANGE {rate} {arrow}'),
        border: '#2eeeff',
        accent: '#ffd666',
        alert: false,
        ion,
        svgKind: 'sparkline',
        svgValues: ecoHist,
      },
      {
        kicker: t('signage.cyber.bldg_superweapon.kicker', undefined, 'ORBITAL CATALYST SILO'),
        title: st.hasSuperweaponBuilding
          ? swReady
            ? t('signage.cyber.bldg_superweapon.titleReady', undefined, 'STRIKE READY')
            : t('signage.cyber.bldg_superweapon.titleCharging', { pct: swPct }, 'CHARGING {pct}%')
          : t('signage.cyber.bldg_superweapon.titleStandby', undefined, 'SILO STANDBY'),
        sub: st.hasSuperweaponBuilding
          ? lowPwr
            ? t('signage.cyber.bldg_superweapon.subLowPower', undefined, 'LOW POWER HOLD')
            : t('signage.cyber.bldg_superweapon.subUplink', undefined, 'TARGETING UPLINK')
          : t('signage.cyber.bldg_superweapon.subArray', undefined, 'CATALYST ARRAY'),
        border: swReady ? '#ff47a3' : '#c842ff',
        accent: swReady ? '#ffe066' : '#2eeeff',
        alert: swReady,
        ion,
        svgKind: 'ring',
        svgRatio: st.hasSuperweaponBuilding ? swRatio : 0.15,
        svgAlert: swReady,
      },
      {
        kicker: t('signage.cyber.bldg_power.kicker', { edict: edictLabel }, 'TECH GRID // {edict}'),
        title: st.zonePowerLost
          ? t('signage.cyber.bldg_power.titleLost', undefined, 'POWER LOST')
          : lowPwr
            ? t('signage.cyber.bldg_power.titleLow', { prod, cons }, 'BROWNOUT {prod}/{cons} MW')
            : t('signage.cyber.bldg_power.titleOk', { prod, cons }, 'POWER SURPLUS {prod}/{cons} MW'),
        sub: st.zonePowerLost
          ? t('signage.cyber.bldg_power.subLost', undefined, 'ZONE SUBSTATION COMPROMISED')
          : t('signage.cyber.bldg_power.subOk', { brand: brand.name }, '{brand} RESONANCE NETWORK'),
        border: st.zonePowerLost || lowPwr ? '#ff3850' : '#62ff9c',
        accent: '#ffd666',
        alert: Boolean(st.zonePowerLost || lowPwr),
        ion,
        svgKind: 'powerbar',
        svgRatio: st.zonePowerLost ? 0.1 : pwrRatio,
        svgAlert: Boolean(st.zonePowerLost || lowPwr),
      },

      // 23..28: Multiplayer HQ Callsign Marquees (Teams 0..5)
      ...hqDescriptors,

      // 29..31: Wave 6 Fuel Canopy, Toll Plaza & AI Sector News Ticker
      {
        kicker: t('signage.cyber.wide_fuel.kicker', undefined, 'SYNTH-DIESEL & VENDING'),
        title: t('signage.cyber.wide_fuel.title', undefined, 'REFUEL BAY // 24H'),
        sub: t('signage.cyber.wide_fuel.sub', undefined, 'AUTO-DISPENSER ONLINE'),
        border: '#ff9438',
        accent: '#2eeeff',
        alert: false,
        ion,
        posterUrl: './assets/posters/poster_salvage_depot.png',
      },
      {
        kicker: t('signage.cyber.wide_toll.kicker', undefined, 'HIGHWAY TOLL GANTRY'),
        title: t('signage.cyber.wide_toll.title', { brand: brand.name }, '{brand} CHECKPOINT'),
        sub: t('signage.cyber.wide_toll.sub', undefined, 'CARGO SCAN ACTIVE'),
        border: brand.primary,
        accent: brand.accent,
        alert: reentry,
        ion,
      },
      {
        kicker: t('signage.cyber.wide_news.kicker', undefined, 'ORBITAL NEWS NETWORK // ONN'),
        title: newsLine,
        sub: t('signage.cyber.wide_news.sub', undefined, 'SECTOR BROADCAST TICKER'),
        border: '#2eeeff',
        accent: '#ff47a3',
        alert: reentry,
        ion,
      },
    ];

    // #97: Attach animBucket (~10 Hz) on <=4 visible hero tiles ONLY when HTML-in-Canvas is active
    // and PerfGovernor < 2; offscreen tiles & Canvas2D fallback stay static (undefined animBucket).
    const activeHero = typeof this?.getActiveHeroSlots === 'function' ? this.getActiveHeroSlots() : [];
    if (activeHero.length > 0) {
      const heroBucket = Math.floor((Math.max(0, st.time || 0) * 1000) / HERO_ANIM_INTERVAL_MS);
      for (let i = 0; i < activeHero.length; i++) {
        const idx = activeHero[i];
        if (descriptors[idx]) {
          descriptors[idx].animBucket = heroBucket;
        }
      }
    }
    return personalizeStreetDisplay(descriptors, st);
  }

  private _syncDomTiles(descriptors: readonly SignageTileDescriptor[]): number {
    let dirtyCount = 0;
    for (let i = 0; i < this._tileEls.length; i++) {
      const slot = SIGNAGE_SLOTS[i];
      const d = descriptors[i];
      const refs = this._tileEls[i];
      if (!d || !refs) continue;
      const sig = this._computeSlotSignature(i, d);
      if (this.slotSignatures[i] === sig) continue;
      this.slotSignatures[i] = sig;
      this._pendingDirtySlots.add(i);
      dirtyCount++;

      const isHeroPulse = !d.solarpunk && d.animBucket !== undefined && d.animBucket % 2 === 1;
      const hasPoster = Boolean(d.posterUrl);
      const spClass = d.solarpunk ? ` sg-solarpunk${d.enamelTone === 'teal' ? ' sg-enamel-teal' : ''}` : '';
      refs.el.className = `sg-tile sg-${slot.kind}${spClass}${hasPoster ? ' has-poster' : ''}${d.alert ? ' is-alert' : ''}${d.ion ? ' is-ion' : ''}${isHeroPulse ? ' is-hero-pulse' : ''}`;
      if (refs.posterImg) {
        if (d.posterUrl) {
          if (refs.posterImg.dataset.posterSrc !== d.posterUrl) {
            refs.posterImg.dataset.posterSrc = d.posterUrl;
            refs.posterImg.src = resolveAssetUrl(d.posterUrl);
          }
          refs.posterImg.style.display = 'block';
        } else {
          if (refs.posterImg.dataset.posterSrc) {
            delete refs.posterImg.dataset.posterSrc;
            refs.posterImg.removeAttribute('src');
          }
          refs.posterImg.style.display = 'none';
        }
      }
      refs.el.style.setProperty('--sg-border', d.border);
      refs.el.style.setProperty('--sg-accent', d.accent);
      if (d.animBucket !== undefined) {
        refs.el.style.setProperty('--sg-anim-bucket', String(d.animBucket));
      }
      // Always write plain text, never innerHTML
      if (d.streetGuest) {
        refs.el.className += ' sg-guest';
        refs.el.style.setProperty('--guest-size', guestSize(d.title) + 'px');
      }
      writeText(refs.kicker, d.kicker);
      writeText(refs.title, d.title);
      writeText(refs.sub, d.sub);

      if (d.svgKind === 'sparkline' && refs.svgPrimary && refs.svgSecondary) {
        const { line, area } = buildSparklinePoints(d.svgValues || [], 132, 48);
        refs.svgPrimary.setAttribute('points', line);
        refs.svgPrimary.setAttribute('stroke', d.border);
        refs.svgSecondary.setAttribute('points', area);
      } else if (d.svgKind === 'ring' && refs.svgPrimary) {
        const circ = 2 * Math.PI * 24;
        const offset = circ * (1 - clamp(d.svgRatio ?? 0, 0, 1));
        refs.svgPrimary.setAttribute('stroke-dashoffset', offset.toFixed(2));
        refs.svgPrimary.setAttribute('stroke', d.svgAlert ? '#ffe066' : d.border);
      } else if (d.svgKind === 'powerbar' && refs.svgBars && refs.svgBars.length > 0) {
        const filled = Math.round(clamp(d.svgRatio ?? 0, 0, 1) * refs.svgBars.length);
        for (let b = 0; b < refs.svgBars.length; b++) {
          const active = b < filled;
          const col = !active ? 'rgba(255,255,255,0.14)' : d.svgAlert ? '#ff4757' : b >= 8 ? '#62ff9c' : d.border;
          refs.svgBars[b].setAttribute('fill', col);
        }
      }
    }
    return dirtyCount;
  }

  private _paintFallbackSlot(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    s: SignageSlotDef,
    d: SignageTileDescriptor,
    slotIdx: number,
    timeSec: number
  ): void {
    const isSp = Boolean(d.solarpunk);
    const isSpTeal = isSp && d.enamelTone === 'teal';
    const fontFamily = isSp ? SIGNAGE_SOLARPUNK_FONT_STACK : SIGNAGE_CYBER_FONT_STACK;

    // Clear slot rect cleanly before redrawing
    ctx.fillStyle = isSp ? (isSpTeal ? '#133131' : '#f4e8ce') : '#060911';
    ctx.fillRect(s.x, s.y, s.w, s.h);

    // Background
    if (isSp) {
      ctx.fillStyle = d.alert ? '#4a211b' : isSpTeal ? '#173a3a' : '#f4e8ce';
    } else {
      ctx.fillStyle = d.alert ? '#26080f' : d.ion ? '#170b2b' : '#091224';
    }
    ctx.fillRect(s.x + 2, s.y + 2, s.w - 4, s.h - 4);

    // #98: Optional Nano Banana 256x256 poster artwork behind text with contrast scrim
    if (d.posterUrl) {
      const posterImg = this._getOrLoadPosterImage(d.posterUrl, slotIdx);
      if (posterImg && posterImg.complete && posterImg.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(s.x + 2, s.y + 2, s.w - 4, s.h - 4);
        ctx.clip();
        const dstW = s.w - 4;
        const dstH = s.h - 4;
        const imgAspect = posterImg.naturalWidth / Math.max(1, posterImg.naturalHeight);
        const dstAspect = dstW / Math.max(1, dstH);
        const drawW = imgAspect > dstAspect ? dstH * imgAspect : dstW;
        const drawH = imgAspect > dstAspect ? dstH : dstW / Math.max(0.01, imgAspect);
        const drawX = s.x + 2 + (dstW - drawW) * 0.5;
        const drawY = s.y + 2 + (dstH - drawH) * 0.5;
        ctx.globalAlpha = isSp ? 0.46 : 0.34;
        ctx.drawImage(posterImg, drawX, drawY, drawW, drawH);
        ctx.globalAlpha = 1;
        ctx.fillStyle = isSp
          ? isSpTeal
            ? 'rgba(23, 58, 58, 0.56)'
            : 'rgba(244, 232, 206, 0.56)'
          : 'rgba(6, 10, 20, 0.54)';
        ctx.fillRect(s.x + 2, s.y + 2, dstW, dstH);
        ctx.restore();
      }
    }

    // Border (thin double brass frame on Solarpunk enamel boards, neon border on cyberpunk)
    ctx.strokeStyle = d.border;
    ctx.lineWidth = isSp ? 3 : s.kind === 'hq' ? 5 : 4;
    ctx.strokeRect(s.x + 4, s.y + 4, s.w - 8, s.h - 8);
    if (isSp) {
      ctx.strokeStyle = 'rgba(201, 156, 74, 0.52)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(s.x + 10, s.y + 10, s.w - 20, s.h - 20);
    } else {
      // Subtle scanline accent bars (cyberpunk only)
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      for (let y = s.y + 12; y < s.y + s.h - 8; y += 12) {
        ctx.fillRect(s.x + 8, y, s.w - 16, 2);
      }
    }

    const titleColor = isSp ? (d.alert || isSpTeal ? '#f4e8ce' : '#173a3a') : '#f2fbff';
    const subColor = isSp ? (d.alert || isSpTeal ? '#d6cbb0' : '#2f5954') : '#b9d6f0';

    if (s.kind === 'tall') {
      ctx.fillStyle = d.accent;
      ctx.font = `bold 20px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(d.kicker, s.x + s.w * 0.5, s.y + 18, s.w - 24);

      ctx.fillStyle = titleColor;
      ctx.font = `900 34px ${fontFamily}`;
      const chars = Array.from(d.title).slice(0, 8);
      const stepY = Math.min(44, (s.h - 130) / Math.max(1, chars.length));
      const startY = s.y + (s.h - chars.length * stepY) * 0.5;
      for (let c = 0; c < chars.length; c++) {
        ctx.fillText(chars[c], s.x + s.w * 0.5, startY + c * stepY);
      }

      ctx.fillStyle = d.border;
      ctx.font = `bold 18px ${fontFamily}`;
      ctx.fillText(d.sub, s.x + s.w * 0.5, s.y + s.h - 40, s.w - 24);
      return;
    }

    if (s.kind === 'marquee') {
      ctx.fillStyle = d.accent;
      ctx.font = `bold 16px ${fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(d.kicker, s.x + 18, s.y + 14, s.w - 36);

      const isStaticHero = isSp || HERO_ANIM_SLOT_SET.has(slotIdx) || d.animBucket === undefined;
      const scrollOffset = isStaticHero ? 0 : ((timeSec * 48 + slotIdx * 70) % 120) - 60;
      ctx.save();
      ctx.beginPath();
      ctx.rect(s.x + 12, s.y + 38, s.w - 24, s.h - 52);
      ctx.clip();
      ctx.fillStyle = titleColor;
      ctx.font = `900 30px ${fontFamily}`;
      ctx.fillText(d.title, s.x + 22 - scrollOffset * 0.4, s.y + 50, s.w - 44);
      ctx.restore();
      return;
    }

    ctx.fillStyle = d.accent;
    ctx.font = `bold 18px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(d.kicker, s.x + 18, s.y + 18, s.w - 36);

    ctx.fillStyle = titleColor;
    ctx.font = d.streetGuest
      ? '900 ' + guestSize(d.title) + 'px ' + fontFamily
      : s.kind === 'square'
        ? `900 32px ${fontFamily}`
        : s.kind === 'hq'
          ? `900 44px ${fontFamily}`
          : `900 38px ${fontFamily}`;
    ctx.fillText(d.title, s.x + 18, s.y + s.h * 0.42, s.w - 36);

    // Vector micro-chart / gauge overlays matching DOM SVG widgets
    if (d.svgKind === 'sparkline') {
      const gx = s.x + s.w - 150;
      const gy = s.y + s.h - 68;
      const gw = 132;
      const gh = 48;
      const pts = d.svgValues && d.svgValues.length >= 2 ? d.svgValues : [1, 1.05, 1.02, 1.1];
      const { min, span } = computeSeriesBounds(pts);
      ctx.strokeStyle = isSp ? '#48bfb4' : d.border;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let p = 0; p < pts.length; p++) {
        const px = gx + (p / Math.max(1, pts.length - 1)) * (gw - 8) + 4;
        const norm = clamp((pts[p] - min) / span, 0, 1);
        const py = gy + gh - 6 - norm * (gh - 14);
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else if (d.svgKind === 'ring') {
      const rCx = s.x + s.w - 50;
      const rCy = s.y + s.h - 48;
      const rad = 22;
      ctx.strokeStyle = isSp ? 'rgba(201,156,74,0.28)' : 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(rCx, rCy, rad, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = d.svgAlert ? '#efc56a' : isSp ? '#48bfb4' : d.border;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(rCx, rCy, rad, -Math.PI * 0.5, -Math.PI * 0.5 + clamp(d.svgRatio ?? 0, 0, 1) * Math.PI * 2);
      ctx.stroke();
    } else if (d.svgKind === 'powerbar') {
      const bx = s.x + s.w - 150;
      const by = s.y + s.h - 42;
      const filled = Math.round(clamp(d.svgRatio ?? 0, 0, 1) * 10);
      for (let b = 0; b < 10; b++) {
        ctx.fillStyle =
          b < filled
            ? d.svgAlert
              ? isSp
                ? '#e88c68'
                : '#ff4757'
              : b >= 8
                ? isSp
                  ? '#5e8a5c'
                  : '#62ff9c'
                : isSp
                  ? '#48bfb4'
                  : d.border
            : isSp
              ? 'rgba(201,156,74,0.22)'
              : 'rgba(255,255,255,0.14)';
        ctx.fillRect(bx + b * 13, by, 9, 20);
      }
    } else if (!isSp && (s.kind === 'wide' || s.kind === 'square')) {
      const barCount = 8;
      const barW = 10;
      for (let b = 0; b < barCount; b++) {
        const bh = HERO_ANIM_SLOT_SET.has(slotIdx)
          ? 12 + ((b * 5 + slotIdx) % 4) * 6
          : 8 + Math.abs(Math.sin(timeSec * 3.8 + slotIdx * 1.7 + b * 0.8)) * 26;
        ctx.fillStyle = b % 2 === 0 ? d.border : d.accent;
        ctx.fillRect(s.x + s.w - 22 - (barCount - b) * (barW + 4), s.y + s.h - 18 - bh, barW, bh);
      }
    }

    ctx.fillStyle = subColor;
    ctx.font = `bold 17px ${fontFamily}`;
    ctx.fillText(d.sub, s.x + 18, s.y + s.h - 40, s.w - 164);
  }

  private _paintAndUploadDirtyFallback(descriptors: readonly SignageTileDescriptor[], timeSec: number): void {
    const ctx = this._fallbackCtx;
    const gl = this.gl;
    if (!ctx || !gl || !this.texture || !this._fallbackCanvas || gl.isContextLost?.()) return;

    const dirtyIndices: number[] = [];
    for (let i = 0; i < SIGNAGE_SLOTS.length; i++) {
      const d = descriptors[i];
      if (!d) continue;
      const sig = this._computeSlotSignature(i, d);
      if (this.slotSignatures[i] === sig) continue;
      this.slotSignatures[i] = sig;
      dirtyIndices.push(i);
      this._paintFallbackSlot(ctx, SIGNAGE_SLOTS[i], d, i, timeSec);
    }

    if (dirtyIndices.length === 0) return;

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const canSubRectUpload =
      typeof gl.pixelStorei === 'function' &&
      gl.UNPACK_ROW_LENGTH !== undefined &&
      gl.UNPACK_SKIP_PIXELS !== undefined &&
      gl.UNPACK_SKIP_ROWS !== undefined;
    if (dirtyIndices.length === SIGNAGE_SLOTS.length) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this._fallbackCanvas);
    } else if (canSubRectUpload && dirtyIndices.length <= 2) {
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.width);
      for (let dIdx = 0; dIdx < dirtyIndices.length; dIdx++) {
        const s = SIGNAGE_SLOTS[dirtyIndices[dIdx]];
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, s.x);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, s.y);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, s.x, s.y, s.w, s.h, gl.RGBA, gl.UNSIGNED_BYTE, this._fallbackCanvas);
      }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    } else if (dirtyIndices.length <= 2 && this._scratchCanvas && this._scratchCtx) {
      for (const idx of dirtyIndices) {
        const s = SIGNAGE_SLOTS[idx];
        if (this._scratchCanvas.width !== s.w) this._scratchCanvas.width = s.w;
        if (this._scratchCanvas.height !== s.h) this._scratchCanvas.height = s.h;
        this._scratchCtx.drawImage(this._fallbackCanvas, s.x, s.y, s.w, s.h, 0, 0, s.w, s.h);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, s.x, s.y, gl.RGBA, gl.UNSIGNED_BYTE, this._scratchCanvas);
      }
    } else if (canSubRectUpload || (this._scratchCanvas && this._scratchCtx)) {
      // Batch contiguous dirty horizontal row spans
      const intervals = dirtyIndices
        .map((idx) => ({ y0: SIGNAGE_SLOTS[idx].y, y1: SIGNAGE_SLOTS[idx].y + SIGNAGE_SLOTS[idx].h }))
        .sort((a, b) => a.y0 - b.y0);
      const merged: Array<{ y0: number; y1: number }> = [];
      for (const iv of intervals) {
        const prev = merged[merged.length - 1];
        if (prev && iv.y0 <= prev.y1) {
          prev.y1 = Math.max(prev.y1, iv.y1);
        } else {
          merged.push({ ...iv });
        }
      }
      for (const band of merged) {
        const bandH = band.y1 - band.y0;
        if (band.y0 === 0 && bandH === this.height) {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this._fallbackCanvas);
        } else if (canSubRectUpload) {
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.width);
          gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
          gl.pixelStorei(gl.UNPACK_SKIP_ROWS, band.y0);
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            band.y0,
            this.width,
            bandH,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            this._fallbackCanvas
          );
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
          gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
          gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        } else if (this._scratchCanvas && this._scratchCtx) {
          if (this._scratchCanvas.width !== this.width) this._scratchCanvas.width = this.width;
          if (this._scratchCanvas.height !== bandH) this._scratchCanvas.height = bandH;
          this._scratchCtx.drawImage(this._fallbackCanvas, 0, band.y0, this.width, bandH, 0, 0, this.width, bandH);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, band.y0, gl.RGBA, gl.UNSIGNED_BYTE, this._scratchCanvas);
        }
      }
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this._fallbackCanvas);
    }

    if (typeof gl.generateMipmap === 'function') {
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  dispose(freeGpu = true): void {
    this._teardownDomBackend();
    deleteAtlasTexture(this.gl, this.texture, freeGpu);
    this.texture = null;
    this._fallbackCanvas = null;
    this._fallbackCtx = null;
    this._scratchCanvas = null;
    this._scratchCtx = null;
  }
}
