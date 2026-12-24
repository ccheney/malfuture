/**
 * HUD 2.0 & Tactical UI Controller.
 * Manages:
 *  1. Economy /min Rates (+VTX/min, +ALLOY/min) + Live Black-Market Ticker
 *  2. 4 Minimap Tactical Lenses (STD, ECO, THR, PWR) + canvas overlay renderer
 *  3. Directives / Edicts & Branching Doctrines Bar
 *  4. Clickable Squad Tabs ([1]..[5]) with live unit counts
 *  5. 3P-6P Live Diplomacy & Public Bounty Drawer
 *  6. Strategy Inspector Extras (SLEEPER: SPRING, COMPOUND LOCKDOWN, ADVANCE WONDER, SABOTAGE)
 *  7. The one alert stack (pushToast): notices and alerts merge by family and place (alertStack.ts)
 */
import type {
  HudCallbacks,
  SiegePortalDef,
  SimulationLike,
  WaveCompositionPreviewItem,
  WaveSurvivalSnapshot,
} from '../game/types.js';
import { buildInspectorExtras, type InspectorExtras } from './expansionHud.js';
import { AlertStackModel, splitJumpSuffix, type AlertToastOptions } from './alertStack.js';
import { extractEntityWorldPos, hasSiegeWaveIntelCore, isFriendlyTeamRelation } from '../net/modeTelemetry.js';
import { CachedDomController } from './domUtils.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { PALETTE, getActiveColorblindMode, getSemanticPalette, getTeamColor } from '../assets/palette.js';
import { DEFAULT_KEYBINDS, formatKeyCodeLabel, normalizeKeybindMap, type KeybindMap } from '../game/input.js';
import { DIRECTIVES, DOCTRINES, getWonderStageCost, isDiplomacyAvailable } from '../game/strategySystem.js';
import { BUILDINGS, SIEGE_PROTOCOL_CONFIG, UNITS, getDefName, getDefShort, getDirectiveText } from '../game/config.js';
import {
  canonicalizeCampaignDoctrineId,
  getCampaignHudRosterView,
  type CampaignRosterSimLike,
} from '../game/campaign/chapterRoster.js';
import {
  getRememberedCache,
  getRememberedSalvageNode,
  getRememberedVault,
  getRememberedWaystation,
} from '../game/fogMemory.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../game/visibilityHelpers.js';
import { getLocalizedFactionShort } from '../i18n/catalogFormat.js';
import { formatCredits, formatInteger, formatList, t } from '../i18n/format.js';
import { formatPlaceName } from '../i18n/simFormat.js';
import {
  attachFallbackTooltip,
  closePopover,
  installAnchoredContainerQueries,
  installSafariHintGuard,
  isPopoverOpen,
  openPopover,
  positionAnchoredFallback,
  refreshActiveTooltip,
  supportsAnchorPositioning,
  supportsNativePopover,
  wirePopoverAria,
} from './popoverHelpers.js';

export type Hud2Lens = 'standard' | 'economy' | 'threat' | 'power' | 'transit';

export const HUD2_LENSES: readonly Hud2Lens[] = Object.freeze([
  'standard',
  'economy',
  'threat',
  'power',
  'transit',
] as const);

export interface HudV2Callbacks extends Omit<HudCallbacks, 'onSpringSleeper' | 'onTriggerLockdown'> {
  onSpringSleeper?: (ids: number | number[], allIds?: number[]) => void;
  onTriggerLockdown?: (buildingId: number, allIds?: number[]) => void;
}

export interface HudV2MountContainers {
  app?: HTMLElement | null;
  economyContainer?: HTMLElement | null;
  lensContainer?: HTMLElement | null;
  directivesContainer?: HTMLElement | null;
  squadContainer?: HTMLElement | null;
  diplomacyContainer?: HTMLElement | null;
  toastContainer?: HTMLElement | null;
}

export interface ToastEntry {
  id: number;
  title: string;
  detail: string;
  tone: string;
  createdAt: number;
}

interface ToastCardRefs {
  card: HTMLElement;
  titleEl: HTMLElement;
  countEl: HTMLElement;
  keyEl: HTMLElement;
  drainEl: HTMLElement;
  timer: ReturnType<typeof setTimeout> | null;
  leaving: boolean;
}

/** Wall-clock milliseconds for chip lifetimes (UI only, never the sim). */
const toastNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export interface SectorIntroInfo {
  sectorName?: string;
  districtCount?: number;
  bridgeCount?: number;
  tunnelCount?: number;
  edgePortalCount?: number;
  hazardSummary?: string | null;
  callsign?: string | null;
}

interface DoctrineChoiceMeta {
  id: string;
  short: string;
  tip: string;
  name?: string;
  desc?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

const LENS_META: ReadonlyArray<{ id: Hud2Lens; shortKey: string; short: string; labelKey: string; label: string }> =
  Object.freeze([
    {
      id: 'standard',
      shortKey: 'uiHud.lens.standard.short',
      short: 'STD',
      labelKey: 'uiHud.lens.standard.label',
      label: 'Standard Tactical Minimap',
    },
    {
      id: 'economy',
      shortKey: 'uiHud.lens.economy.short',
      short: 'ECO',
      labelKey: 'uiHud.lens.economy.label',
      label: 'Economy Lens — Vitrix Reefs, Relays, Caches & Harvesters',
    },
    {
      id: 'threat',
      shortKey: 'uiHud.lens.threat.short',
      short: 'THR',
      labelKey: 'uiHud.lens.threat.label',
      label: 'Threat Lens — Enemy Heat, Towers, Sleepers & Alerts',
    },
    {
      id: 'power',
      shortKey: 'uiHud.lens.power.short',
      short: 'PWR',
      labelKey: 'uiHud.lens.power.label',
      label: 'Power & Adjacency Lens — Power Grid, Geo-Vents & Brownouts',
    },
    {
      id: 'transit',
      shortKey: 'uiHud.lens.transit.short',
      short: 'TRN',
      labelKey: 'uiHud.lens.transit.label',
      label: 'District & Transit Lens — Districts, Bridges, Tunnels & Edge Portals',
    },
  ]);

interface DirectiveMeta {
  id: string;
  requiredResearch: string;
  duration: number;
  cooldown: number;
  accent: 'amber' | 'cyan' | 'crimson';
  stats: ReadonlyArray<readonly [string, string, string, string | null, 'pos' | 'neg' | 'neutral']>;
  usageNoteKey: string;
  usageNote: string;
}

const DIRECTIVES_META: ReadonlyArray<DirectiveMeta> = Object.freeze([
  {
    id: 'martial_overdrive',
    requiredResearch: DIRECTIVES.martial_overdrive.requiredResearch,
    duration: DIRECTIVES.martial_overdrive.duration,
    cooldown: DIRECTIVES.martial_overdrive.cooldown,
    accent: 'amber',
    stats: [
      ['uiHud.edict.stat.unitSpeed', 'UNIT SPEED', '+20%', null, 'pos'],
      ['uiHud.edict.stat.fireRate', 'FIRE RATE', '+20%', null, 'pos'],
      ['uiHud.edict.stat.production', 'PRODUCTION', '+20%', null, 'pos'],
      ['uiHud.edict.stat.powerEff', 'POWER EFF', '-10%', null, 'neg'],
    ],
    usageNoteKey: 'uiHud.edict.martial_overdrive.note',
    usageNote: 'Ideal for decisive pushes or emergency base defense.',
  },
  {
    id: 'silent_grid',
    requiredResearch: DIRECTIVES.silent_grid.requiredResearch,
    duration: DIRECTIVES.silent_grid.duration,
    cooldown: DIRECTIVES.silent_grid.cooldown,
    accent: 'cyan',
    stats: [
      ['uiHud.edict.stat.enemyDetect', 'ENEMY DETECT', '-40%', null, 'pos'],
      ['uiHud.edict.stat.researchVtx', 'RESEARCH VTX', '-25%', null, 'pos'],
      ['uiHud.edict.stat.duration', 'DURATION', `${DIRECTIVES.silent_grid.duration}s`, null, 'neutral'],
      ['uiHud.edict.stat.cooldown', 'COOLDOWN', `${DIRECTIVES.silent_grid.cooldown}s`, null, 'neutral'],
    ],
    usageNoteKey: 'uiHud.edict.silent_grid.note',
    usageNote: 'Activate before queuing costly tech or staging stealth flanks.',
  },
  {
    id: 'scorched_earth',
    requiredResearch: DIRECTIVES.scorched_earth.requiredResearch,
    duration: DIRECTIVES.scorched_earth.duration,
    cooldown: DIRECTIVES.scorched_earth.cooldown,
    accent: 'crimson',
    stats: [
      ['uiHud.edict.stat.vsStructures', 'VS STRUCTURES', '+25%', null, 'pos'],
      ['uiHud.edict.stat.unitWrecks', 'UNIT WRECKS', 'VOLATILE', 'uiHud.edict.stat.volatile', 'pos'],
      ['uiHud.edict.stat.duration', 'DURATION', `${DIRECTIVES.scorched_earth.duration}s`, null, 'neutral'],
      ['uiHud.edict.stat.cooldown', 'COOLDOWN', `${DIRECTIVES.scorched_earth.cooldown}s`, null, 'neutral'],
    ],
    usageNoteKey: 'uiHud.edict.scorched_earth.note',
    usageNote: 'Devastating during fortified sieges and close-quarters armor brawls.',
  },
]);

const DOCTRINE_BRANCHES: Readonly<Record<string, readonly DoctrineChoiceMeta[]>> = Object.freeze({
  ironbloom: [
    {
      id: 'ironbloom_bastion',
      short: 'BASTION',
      tip: DOCTRINES.ironbloom_bastion.desc,
    },
    {
      id: 'ironbloom_armored_spearhead',
      short: 'SPEARHEAD',
      tip: DOCTRINES.ironbloom_armored_spearhead.desc,
    },
  ],
  glassbone: [
    {
      id: 'glassbone_prism_grid',
      short: 'PRISM GRID',
      tip: DOCTRINES.glassbone_prism_grid.desc,
    },
    {
      id: 'glassbone_phantom_raiders',
      short: 'PHANTOM',
      tip: DOCTRINES.glassbone_phantom_raiders.desc,
    },
  ],
  chitin: [
    {
      id: 'chitin_symbiosis',
      short: 'SYMBIOSIS',
      tip: DOCTRINES.chitin_symbiosis.desc,
    },
    {
      id: 'chitin_brood_swarm',
      short: 'BROOD SWARM',
      tip: DOCTRINES.chitin_brood_swarm.desc,
    },
  ],
  aurelia: [
    {
      id: 'aurelia_orbital_aegis',
      short: 'ORBITAL AEGIS',
      tip: DOCTRINES.aurelia_orbital_aegis.desc,
    },
    {
      id: 'aurelia_precision_strike',
      short: 'PRECISION',
      tip: DOCTRINES.aurelia_precision_strike.desc,
    },
  ],
  rustborn: [
    {
      id: 'rustborn_scrap_fortress',
      short: 'SCRAP FORTRESS',
      tip: DOCTRINES.rustborn_scrap_fortress.desc,
    },
    {
      id: 'rustborn_diesel_convoy',
      short: 'DIESEL CONVOY',
      tip: DOCTRINES.rustborn_diesel_convoy.desc,
    },
  ],
});

const TOWER_TYPES = new Set(['turret', 'sam', 'artillery', 'obelisk', 'emptower', 'superweapon', 'rogue_turret']);
const POWER_NODE_TYPES = new Set(['power', 'geotap', 'relay_pylon', 'yard', 'aegis_dome']);
const ADJ_CONSUMER_TYPES = new Set([
  'factory',
  'droidbay',
  'tech',
  'refinery',
  'helipad',
  'turret',
  'sam',
  'artillery',
  'obelisk',
  'emptower',
  'superweapon',
  'sleeper',
  'aegis_dome',
  'wonder',
]);
const SABOTAGE_TARGETS = new Set(['factory', 'droidbay', 'helipad', 'tech', 'refinery', 'wonder']);
const DEFENSE_RANGES: Record<string, number> = {
  turret: 18,
  sam: 22,
  artillery: 23.5,
  obelisk: 24,
  emptower: 20,
  superweapon: 32,
  rogue_turret: 17,
};

function _entityPos(obj: AnyRecord | number[] | null | undefined): { wx: number; wz: number } | null {
  return extractEntityWorldPos(obj);
}

function _getFogArray(sim: AnyRecord | null | undefined, playerTeam: number): Uint8Array | number[] | null {
  if (!sim) return null;
  if (sim.fog?.grid instanceof Uint8Array) return sim.fog.grid;
  if (sim.fogOfWar?.grid instanceof Uint8Array) return sim.fogOfWar.grid;
  if (sim.fog instanceof Uint8Array || Array.isArray(sim.fog)) return sim.fog;
  if (sim.fogOfWar instanceof Uint8Array || Array.isArray(sim.fogOfWar)) return sim.fogOfWar;
  const teamObj = sim.teams?.[playerTeam] || sim.players?.[playerTeam];
  if (teamObj?.fog?.grid instanceof Uint8Array) return teamObj.fog.grid;
  if (teamObj?.fog) return teamObj.fog;
  return null;
}

function _isTileExplored(fog: Uint8Array | number[] | null, wx: number, wz: number): boolean {
  if (!fog) return true;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
  return fog[tz * MAP_SIZE + tx] >= 1;
}

function _isTileVisible(fog: Uint8Array | number[] | null, wx: number, wz: number): boolean {
  if (!fog) return true;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
  return fog[tz * MAP_SIZE + tx] >= 2;
}

function _isFriendlyTeam(
  sim: AnyRecord | null | undefined,
  playerTeam: number,
  teamId: number | null | undefined
): boolean {
  return isFriendlyTeamRelation(sim, playerTeam, teamId);
}

function _teamColorHex(sim: AnyRecord | null | undefined, team: number): string {
  const teams = Array.isArray(sim?.teams) ? sim.teams : [];
  const teamObj = teams[team] || sim?.players?.[team] || null;
  if (teamObj?.colorHex) return teamObj.colorHex;
  const faction = teamObj?.faction || (team === 1 ? 'glassbone' : team === 2 ? 'chitin' : 'ironbloom');
  if (
    getActiveColorblindMode() === 'normal' &&
    teams.length <= 2 &&
    team <= 1 &&
    PALETTE?.factions?.[faction]?.primaryHex
  ) {
    return PALETTE.factions[faction].primaryHex;
  }
  return getTeamColor(teamObj?.colorIndex ?? team)?.primaryHex || '#2cf6ff';
}

function _formatClockSec(sec: unknown): string {
  const s = Math.max(0, Math.ceil(Number(sec) || 0));
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const r = String(s % 60).padStart(2, '0');
    return `${m}:${r}`;
  }
  return `${s}s`;
}

export interface ResolvedSiegePortal extends SiegePortalDef {
  wx: number;
  wz: number;
}

// The list follows the system setting by itself, and the minimap asks several times a frame.
let motionQuery: { matchMedia: typeof window.matchMedia; list: MediaQueryList } | undefined;

/** Checks whether reduced motion is active via document dataset or media query. */
export function isReducedMotionPreferred(): boolean {
  if (typeof document !== 'undefined') {
    const rm = document.documentElement?.dataset?.reducedMotion;
    if (rm === 'true') return true;
    if (rm === 'false') return false;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (motionQuery?.matchMedia !== window.matchMedia) {
      motionQuery = {
        matchMedia: window.matchMedia,
        list: window.matchMedia('(prefers-reduced-motion: reduce)'),
      };
    }
    return Boolean(motionQuery.list.matches);
  }
  return false;
}

/**
 * Strict FoW / Intel gate for Siege Protocol wave composition previews (#188).
 * Full wave composition is revealed only if the defender (or an allied defender) has an online
 * Radar, owns an Overwatch Spire tech landmark, has an active Starshield pass, or `ignoreFog` is set.
 */
export function hasSiegeWaveIntel(sim: AnyRecord | null | undefined, playerTeam = 0, ignoreFog = false): boolean {
  return hasSiegeWaveIntelCore(sim, playerTeam, ignoreFog);
}

/** Collects Breach Portals with resolved world coordinates for Siege Protocol. */
export function getSiegePortalList(sim: AnyRecord | null | undefined): ResolvedSiegePortal[] {
  if (!sim || sim.gameMode !== 'siege_protocol') return [];
  const ws = sim.waveSurvival || null;
  const raw: SiegePortalDef[] =
    (typeof ws?.getPortals === 'function' ? ws.getPortals() : null) ||
    (Array.isArray(ws?.portals) ? ws.portals : null) ||
    (Array.isArray(sim.map?.breachPortals) ? sim.map.breachPortals : null) ||
    [];
  const out: ResolvedSiegePortal[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (!p) continue;
    const wx = Number.isFinite(p.x) ? Number(p.x) : (Number(p.tx ?? 0) + 0.5) * TILE_SIZE;
    const wz = Number.isFinite(p.z) ? Number(p.z) : (Number(p.tz ?? 0) + 0.5) * TILE_SIZE;
    out.push({ ...p, wx, wz });
  }
  return out;
}

/** True when `portal` matches one of the active ingress portals in `wsSnap`. */
export function isBreachPortalActive(
  portal: { id?: string; tx?: number; tz?: number; x?: number; z?: number; wx?: number; wz?: number },
  wsSnap: Partial<WaveSurvivalSnapshot> | null | undefined
): boolean {
  const active = wsSnap?.activePortals;
  if (!Array.isArray(active) || active.length === 0) return false;
  const pWx = portal.wx ?? portal.x ?? (portal.tx != null ? (portal.tx + 0.5) * TILE_SIZE : NaN);
  const pWz = portal.wz ?? portal.z ?? (portal.tz != null ? (portal.tz + 0.5) * TILE_SIZE : NaN);
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    if (!a) continue;
    if (portal.id && a.id && portal.id === a.id) return true;
    const aWx = a.x ?? (a.tx != null ? (a.tx + 0.5) * TILE_SIZE : NaN);
    const aWz = a.z ?? (a.tz != null ? (a.tz + 0.5) * TILE_SIZE : NaN);
    if (Number.isFinite(pWx) && Number.isFinite(aWx) && Math.hypot(pWx - aWx, pWz - aWz) < 4) return true;
  }
  return false;
}

const THREAT_CLASS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  probe: 'PERIMETER PROBE',
  swarm: 'BIO-SWARM TIDE',
  armor: 'ARMOR COLUMN',
  air_emp: 'AIR & EMP STRIKE',
  siege: 'HEAVY SIEGE',
  boss: 'APEX LEVIATHAN',
  overdrive: 'ENDLESS OVERDRIVE',
  combined_arms: 'COMBINED ARMS',
});

/** Human-readable threat class label for Breach Portal banners & tooltips. */
export function formatThreatClassLabel(threatClass: string | null | undefined, isBossWave = false): string {
  if (isBossWave || threatClass === 'boss') {
    return t('uiHud.siege.threat.boss', undefined, THREAT_CLASS_LABELS.boss);
  }
  if (threatClass && threatClass in THREAT_CLASS_LABELS) {
    return t(`uiHud.siege.threat.${threatClass}`, undefined, THREAT_CLASS_LABELS[threatClass]);
  }
  return t('uiHud.siege.threat.default', undefined, 'HOSTILE WAVE');
}

/** Formats unit composition preview items using the incoming wave faction's localized short names. */
export function formatWaveCompositionPreview(
  compositionPreview: readonly WaveCompositionPreviewItem[] | null | undefined,
  waveFaction: string | null | undefined
): string {
  if (!Array.isArray(compositionPreview) || compositionPreview.length === 0) return '';
  const fac = waveFaction || 'ironbloom';
  return compositionPreview
    .map((item) => {
      const def = (UNITS as Record<string, AnyRecord>)[item.unitType];
      const name = def ? getDefShort(def, fac) : String(item.unitType || 'UNIT').toUpperCase();
      const vetTag = item.veterancy && item.veterancy > 0 ? ` V${item.veterancy}` : '';
      return `${item.count}× ${name}${vetTag}`;
    })
    .join(' · ');
}

/**
 * Formats a Breach Portal minimap tooltip string, strictly gating full unit composition behind
 * operational Radar, Overwatch Spire, or active Starshield pass.
 */
export function formatBreachPortalTooltip(
  sim: AnyRecord | null | undefined,
  portal: ResolvedSiegePortal,
  playerTeam = 0,
  ignoreFog = false
): string {
  const wsSnap: WaveSurvivalSnapshot | null =
    typeof sim?.waveSurvival?.getSnapshot === 'function' ? sim.waveSurvival.getSnapshot() : null;
  const header = `${portal.name || t('uiHud.siege.breachPortalFallback', undefined, 'Breach Portal')}${portal.sector ? ` (${portal.sector})` : ''}`;
  if (!wsSnap) return header;
  const active = isBreachPortalActive(portal, wsSnap);
  const inIngress = wsSnap.phase === 'telegraph' || wsSnap.phase === 'spawning' || wsSnap.phase === 'active';
  if (!active || !inIngress) {
    return t('uiHud.siege.portalDormant', { header }, `${header} · DORMANT`);
  }
  const fShort = wsSnap.waveFaction
    ? getLocalizedFactionShort(wsSnap.waveFaction)
    : (SIEGE_PROTOCOL_CONFIG.factions as Record<string, { shortName?: string }>)[wsSnap.waveFaction]?.shortName ||
      String(wsSnap.waveFaction || '').toUpperCase();
  const threat = formatThreatClassLabel(wsSnap.threatClass, wsSnap.isBossWave);
  const hasIntel = hasSiegeWaveIntel(sim, playerTeam, ignoreFog);
  if (hasIntel && Array.isArray(wsSnap.compositionPreview) && wsSnap.compositionPreview.length > 0) {
    const comp = formatWaveCompositionPreview(wsSnap.compositionPreview, wsSnap.waveFaction);
    return t(
      'uiHud.siege.portalIntelOpen',
      { header, wave: wsSnap.wave, faction: fShort, threat, comp },
      `${header} · WAVE ${wsSnap.wave} (${fShort}) · ${threat} · ${comp}`
    );
  }
  return t(
    'uiHud.siege.portalIntelLocked',
    { header, wave: wsSnap.wave, faction: fShort, threat },
    `${header} · WAVE ${wsSnap.wave} (${fShort}) · ${threat} · INTEL LOCKED (RADAR / OVERWATCH / STARSHIELD)`
  );
}

function _normalizeStance(raw: unknown): 'ally' | 'truce' | 'war' {
  const s = String(raw || 'war').toLowerCase();
  if (s === 'ally' || s === 'allied' || s === 'friendly') return 'ally';
  if (s === 'truce' || s === 'ceasefire' || s === 'neutral') return 'truce';
  return 'war';
}

export function formatRatePerMin(val: unknown): string {
  const n = Math.round(Number(val) || 0);
  return `${n >= 0 ? '+' : ''}${n}/m`;
}

function fitMinimapDistrictLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  maxWidthPx: number,
  maxGraphemes: number
): string {
  const graphemes =
    typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(label), (s) => s.segment)
      : Array.from(label);
  const canMeasure = typeof ctx.measureText === 'function' && (ctx.measureText(label)?.width ?? 0) > 0;
  if (graphemes.length <= maxGraphemes && (!canMeasure || ctx.measureText(label).width <= maxWidthPx)) {
    return label;
  }
  const ellipsis = '…';
  let limit = Math.min(graphemes.length, maxGraphemes);
  if (canMeasure) {
    while (limit > 1 && ctx.measureText(graphemes.slice(0, limit).join('') + ellipsis).width > maxWidthPx) {
      limit--;
    }
  } else {
    limit = Math.max(1, maxGraphemes - 1);
  }
  return graphemes.slice(0, limit).join('') + ellipsis;
}

/**
 * Draws the tactical minimap lens overlay (`economy`, `threat`, `power`) on top
 * of the base minimap canvas before the camera frustum.
 */
let _econLensCanvas: HTMLCanvasElement | null = null;
let _econLensCtx: CanvasRenderingContext2D | null = null;
let _econLensKey = '';

export function renderMinimapLensOverlay(
  ctx: CanvasRenderingContext2D | null | undefined,
  sim: AnyRecord | null | undefined,
  lens: string,
  W: number,
  H: number,
  timeSec = 0,
  ignoreFog = false
): void {
  if (!ctx || !sim || !lens || lens === 'standard') return;
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const effectiveIgnore = ignoreFog || playerTeam < 0;
  const fog = effectiveIgnore ? null : _getFogArray(sim, playerTeam);
  const visSim = sim as unknown as VisibilitySimLike;
  const scaleX = W / WORLD_SIZE;
  const scaleY = H / WORLD_SIZE;

  ctx.save();

  if (lens === 'economy') {
    ctx.fillStyle = 'rgba(6, 20, 14, 0.24)';
    ctx.fillRect(0, 0, W, H);

    // Coarse 4x4 Vitrix crystal heat clusters (cached offscreen by crystal & fog version)
    const crystals = sim.crystalSim || sim.crystals;
    const amounts = crystals?.amount || sim.crystalAmount;
    const variants = crystals?.variant || crystals?.type || sim.crystalVariant || sim.crystalType;
    if (amounts) {
      const crystalVer = crystals?.version ?? -1;
      const fogObj = sim.fog && !(sim.fog instanceof Uint8Array) && !Array.isArray(sim.fog) ? sim.fog : null;
      const fogVer = effectiveIgnore ? 'all' : (fogObj?.exploredVersion ?? fogObj?.version ?? -1);
      const dpr =
        typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
          ? Math.min(2, window.devicePixelRatio)
          : 1;
      const targetW = Math.max(1, Math.round(W * dpr));
      const targetH = Math.max(1, Math.round(H * dpr));
      const cacheKey = `${sim.map?.id || ''}:${sim.map?.seed ?? ''}:${crystalVer}:${fogVer}:${effectiveIgnore ? 1 : 0}:${W}x${H}:${dpr}:${playerTeam}`;
      const hasDoc = typeof document !== 'undefined';

      const drawClusters = (targetCtx: CanvasRenderingContext2D): void => {
        const stride = 4;
        for (let tz = 0; tz < MAP_SIZE; tz += stride) {
          for (let tx = 0; tx < MAP_SIZE; tx += stride) {
            let sum = 0;
            let hasStar = false;
            let hasVolt = false;
            let explored = !fog;
            for (let dz = 0; dz < stride && tz + dz < MAP_SIZE; dz++) {
              for (let dx = 0; dx < stride && tx + dx < MAP_SIZE; dx++) {
                const idx = (tz + dz) * MAP_SIZE + (tx + dx);
                if (fog && fog[idx] >= 1) explored = true;
                const a = amounts[idx];
                if (a > 0 && (!fog || fog[idx] >= 1)) {
                  sum += a;
                  const v = variants ? variants[idx] : 1;
                  if (v === 3 || v === 'starfire') hasStar = true;
                  else if (v === 2 || v === 'voltaic') hasVolt = true;
                }
              }
            }
            if (!explored || sum <= 15) continue;
            const px = ((tx + stride * 0.5) / MAP_SIZE) * W;
            const py = ((tz + stride * 0.5) / MAP_SIZE) * H;
            const rad = clamp(2.5 + Math.sqrt(sum) * 0.14, 3, 9);
            targetCtx.fillStyle = hasStar
              ? 'rgba(255, 224, 102, 0.34)'
              : hasVolt
                ? 'rgba(44, 246, 255, 0.30)'
                : 'rgba(158, 255, 56, 0.28)';
            targetCtx.beginPath();
            targetCtx.arc(px, py, rad, 0, Math.PI * 2);
            targetCtx.fill();
          }
        }
      };

      if (hasDoc && crystalVer >= 0) {
        if (!_econLensCanvas) {
          _econLensCanvas = document.createElement('canvas');
          _econLensCtx = _econLensCanvas.getContext('2d');
        }
        if (_econLensCanvas && _econLensCtx) {
          if (_econLensKey !== cacheKey || _econLensCanvas.width !== targetW || _econLensCanvas.height !== targetH) {
            _econLensKey = cacheKey;
            if (_econLensCanvas.width !== targetW) _econLensCanvas.width = targetW;
            if (_econLensCanvas.height !== targetH) _econLensCanvas.height = targetH;
            _econLensCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            _econLensCtx.clearRect(0, 0, W, H);
            drawClusters(_econLensCtx);
          }
          ctx.drawImage(_econLensCanvas, 0, 0, W, H);
        } else {
          drawClusters(ctx);
        }
      } else {
        drawClusters(ctx);
      }
    }

    // Salvage Relays & Waystations (without array spread allocation)
    const drawPulseRingNodes = (nodes: AnyRecord[], getOwner: (node: AnyRecord) => number) => {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const pos = _entityPos(node);
        if (!pos || !_isTileExplored(fog, pos.wx, pos.wz)) continue;
        const px = pos.wx * scaleX;
        const py = pos.wz * scaleY;
        const owner = getOwner(node);
        ctx.strokeStyle = owner === playerTeam ? '#9eff38' : '#f5b93b';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 5.5 + 1.2 * Math.sin(timeSec * 3.5), 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    drawPulseRingNodes(
      sim.salvageNodes || [],
      (node) => getRememberedSalvageNode(sim, node, playerTeam, effectiveIgnore, fog).owner
    );
    drawPulseRingNodes(
      sim.world?.waystations || sim.map?.waystations || [],
      (node) => getRememberedWaystation(sim, node, playerTeam, effectiveIgnore, fog).owner
    );

    // Supply Caches & Guarded Vaults
    const cacheSys = sim.caches || sim.cacheVaults || sim.cacheVaultSystem || null;
    for (const c of cacheSys?.caches || cacheSys?.items || []) {
      if (!c) continue;
      const pos = _entityPos(c);
      if (!pos || (!c.exposed && !_isTileExplored(fog, pos.wx, pos.wz))) continue;
      const memC = getRememberedCache(sim, c, playerTeam, effectiveIgnore || Boolean(c.exposed), fog);
      if (memC.collected) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      ctx.strokeStyle = '#a8ff4a';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(px - 3.5, py - 3.5, 7, 7);
    }
    for (const v of cacheSys?.vaults || sim.map?.vaultSpawns || []) {
      if (!v) continue;
      const pos = _entityPos(v);
      if (!pos || (!v.exposed && !_isTileExplored(fog, pos.wx, pos.wz))) continue;
      const memV = getRememberedVault(sim, v, playerTeam, effectiveIgnore || Boolean(v.exposed), fog);
      if (memV.cracked || memV.opened) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      ctx.strokeStyle = '#ff9f43';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px - 5, py - 5, 10, 10);
    }

    // Harvesters & Refineries / Extractors
    const ecoBuildings = [];
    for (const b of sim.buildings || []) {
      if (!b || b.dead || b.hp <= 0) continue;
      if (b.type !== 'refinery' && b.type !== 'extractor' && b.type !== 'silo') continue;
      const pos = _entityPos(b);
      if (!pos) continue;
      if (!_isFriendlyTeam(sim, playerTeam, b.team) && !_isTileExplored(fog, pos.wx, pos.wz)) continue;
      ecoBuildings.push(b);
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      ctx.strokeStyle = b.team === playerTeam ? '#9eff38' : _teamColorHex(sim, b.team);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px - 4.5, py - 4.5, 9, 9);
    }
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.type !== 'harvester') continue;
      const pos = _entityPos(u);
      if (!pos) continue;
      if (
        !_isFriendlyTeam(sim, playerTeam, u.team) &&
        (!_isTileVisible(fog, pos.wx, pos.wz) ||
          isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, playerTeam, effectiveIgnore))
      ) {
        continue;
      }
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      ctx.strokeStyle = '#f5c438';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      if (u.team === playerTeam && (u.cargo ?? 0) > 0 && ecoBuildings.length > 0) {
        let best = null;
        let bestD = Infinity;
        for (const b of ecoBuildings) {
          if (b.team !== playerTeam || b.type !== 'refinery') continue;
          const bp = _entityPos(b);
          if (!bp) continue;
          const d = Math.hypot(bp.wx - pos.wx, bp.wz - pos.wz);
          if (d < bestD) {
            bestD = d;
            best = bp;
          }
        }
        if (best) {
          ctx.strokeStyle = 'rgba(245, 196, 56, 0.55)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(best.wx * scaleX, best.wz * scaleY);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
  } else if (lens === 'threat') {
    ctx.fillStyle = 'rgba(26, 6, 10, 0.25)';
    ctx.fillRect(0, 0, W, H);

    // Enemy combat unit thermal heat blobs
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0) continue;
      if (_isFriendlyTeam(sim, playerTeam, u.team)) continue;
      const pos = _entityPos(u);
      if (
        !pos ||
        !_isTileVisible(fog, pos.wx, pos.wz) ||
        isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, playerTeam, effectiveIgnore)
      ) {
        continue;
      }
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      const isHeavy =
        u.type === 'tank' ||
        u.type === 'siege' ||
        u.type === 'railgun' ||
        u.type === 'leviathan' ||
        u.type === 'gunship';
      const heatR = isHeavy ? 8.5 : 5.5;
      ctx.fillStyle = isHeavy ? 'rgba(255, 59, 92, 0.34)' : 'rgba(255, 94, 58, 0.24)';
      ctx.beginPath();
      ctx.arc(px, py, heatR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Defense towers & weapon range rings
    for (const b of sim.buildings || []) {
      if (!b || b.dead || b.hp <= 0 || !TOWER_TYPES.has(b.type)) continue;
      const pos = _entityPos(b);
      if (!pos) continue;
      const friendly = _isFriendlyTeam(sim, playerTeam, b.team);
      if (!friendly && !_isTileExplored(fog, pos.wx, pos.wz)) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      const worldRange = DEFENSE_RANGES[b.type] || 18;
      const pr = Math.max(6, worldRange * scaleX);
      ctx.strokeStyle = friendly ? 'rgba(44, 246, 255, 0.45)' : 'rgba(255, 71, 87, 0.72)';
      ctx.fillStyle = friendly ? 'rgba(44, 246, 255, 0.06)' : 'rgba(255, 71, 87, 0.10)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Sleeper ambush pods & trigger radii
    const sleeperSys = sim.sleepers || sim.sleeperSystem || null;
    const rawSleepers = sleeperSys?.sleepers || sleeperSys?.pods || [];
    const seenIds = new Set();
    const sleeperList = [];
    for (const s of rawSleepers) {
      if (s && s.id != null) seenIds.add(s.id);
      if (s) sleeperList.push(s);
    }
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.type === 'sleeper' && !seenIds.has(b.id)) {
        sleeperList.push(b);
      }
    }
    for (const s of sleeperList) {
      if (s.dead || (s.hp != null && s.hp <= 0)) continue;
      const pos = _entityPos(s);
      if (!pos) continue;
      const sTeam = s.team ?? -1;
      const friendly = _isFriendlyTeam(sim, playerTeam, sTeam);
      const visible =
        effectiveIgnore ||
        friendly ||
        (_isTileVisible(fog, pos.wx, pos.wz) &&
          !isEnemySleeperHiddenToViewer(s as unknown as VisibilityBuildingLike, visSim, playerTeam, false));
      if (!visible) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      const trigR = Math.max(5, Number(s.triggerRadius ?? 7.5) * TILE_SIZE * scaleX * 0.5);
      const pulse = 0.55 + 0.45 * Math.sin(timeSec * 6.0);
      ctx.strokeStyle = friendly ? `rgba(200, 66, 255, ${(0.55 + 0.3 * pulse).toFixed(2)})` : '#ff3b5c';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.arc(px, py, trigR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = friendly ? '#c842ff' : '#ff3b5c';
      ctx.beginPath();
      ctx.moveTo(px, py - 3.5);
      ctx.lineTo(px + 3.5, py);
      ctx.lineTo(px, py + 3.5);
      ctx.lineTo(px - 3.5, py);
      ctx.closePath();
      ctx.fill();
    }

    // Amplified alert crosshairs
    for (const p of sim.alertPings || []) {
      if (!p) continue;
      const pos = _entityPos(p);
      if (!pos) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      const ring = 8 + ((timeSec * 14) % 10);
      ctx.strokeStyle = 'rgba(255, 71, 87, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(px, py, ring, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Siege Protocol Breach Portals & Threat Vectors on THR lens (#188)
    const portals = getSiegePortalList(sim);
    if (portals.length > 0) {
      const wsSnap: WaveSurvivalSnapshot | null =
        typeof sim.waveSurvival?.getSnapshot === 'function' ? sim.waveSurvival.getSnapshot() : null;
      const sem = getSemanticPalette();
      const reducedMotion = isReducedMotionPreferred();
      const inIngress = wsSnap?.phase === 'telegraph' || wsSnap?.phase === 'spawning' || wsSnap?.phase === 'active';
      const cx = W * 0.5;
      const cy = H * 0.5;
      for (let i = 0; i < portals.length; i++) {
        const portal = portals[i];
        const px = portal.wx * scaleX;
        const py = portal.wz * scaleY;
        const active = inIngress && isBreachPortalActive(portal, wsSnap);
        const col = active ? sem.enemyHex : sem.warningHex;
        const pulse = active && !reducedMotion ? 0.5 + 0.5 * Math.sin(timeSec * 6.5 + i) : 1.0;
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = active ? 1.8 : 1.1;
        ctx.globalAlpha = active ? 0.65 + 0.35 * pulse : 0.68;
        ctx.beginPath();
        ctx.arc(px, py, active ? 7.5 + pulse * 3.5 : 5.5, 0, Math.PI * 2);
        ctx.stroke();
        if (active) {
          const dx = cx - px;
          const dy = cy - py;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const ux = dx / dist;
          const uy = dy / dist;
          const tipX = px + ux * Math.min(24, dist * 0.45);
          const tipY = py + uy * Math.min(24, dist * 0.45);
          ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }
  } else if (lens === 'power') {
    ctx.fillStyle = 'rgba(8, 16, 28, 0.24)';
    ctx.fillRect(0, 0, W, H);

    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};
    const gridLowPower = Boolean(team.lowPower || (team.powerProduced ?? 0) < (team.powerConsumed ?? 0));

    const ownSources = [];
    const ownConsumers = [];
    const ownGeoTaps = [];
    for (const b of sim.buildings || []) {
      if (!b || b.dead || b.hp <= 0 || b.team !== playerTeam) continue;
      const pos = _entityPos(b);
      if (!pos) continue;
      const item = { b, pos, px: pos.wx * scaleX, py: pos.wz * scaleY };
      if (POWER_NODE_TYPES.has(b.type)) ownSources.push(item);
      if (ADJ_CONSUMER_TYPES.has(b.type)) ownConsumers.push(item);
      if (b.type === 'geotap') ownGeoTaps.push(item);
    }

    // Power / adjacency links & relay/aegis radii
    for (const src of ownSources) {
      if (src.b.type === 'relay_pylon') {
        const infR = Math.max(8, Number(src.b.influenceRadius ?? 18) * scaleX);
        ctx.strokeStyle = 'rgba(44, 246, 255, 0.58)';
        ctx.fillStyle = 'rgba(44, 246, 255, 0.08)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(src.px, src.py, infR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (src.b.type === 'aegis_dome') {
        const shieldR = Math.max(7, Number(src.b.shieldRadius ?? 14) * scaleX);
        ctx.strokeStyle = 'rgba(109, 242, 138, 0.72)';
        ctx.fillStyle = 'rgba(44, 246, 255, 0.12)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(src.px, src.py, shieldR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      for (const dst of ownConsumers) {
        if (dst.b.id === src.b.id) continue;
        const d = Math.hypot(dst.pos.wx - src.pos.wx, dst.pos.wz - src.pos.wz);
        if (d <= 14) {
          ctx.strokeStyle =
            src.b.type === 'power' || src.b.type === 'geotap' ? 'rgba(158, 255, 56, 0.70)' : 'rgba(44, 246, 255, 0.55)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(src.px, src.py);
          ctx.lineTo(dst.px, dst.py);
          ctx.stroke();
        }
      }
    }

    // Geo-vents (amber pulsing if untapped, bright emerald if geo-tapped)
    const geoVents = sim.hazards?.geoVents || sim.map?.geoVents || [];
    for (const gv of geoVents) {
      const pos = _entityPos(gv);
      if (!pos || !_isTileExplored(fog, pos.wx, pos.wz)) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      const tapped =
        Boolean(gv.tapped || gv.suppressed) ||
        ownGeoTaps.some((gt) => Math.hypot(gt.pos.wx - pos.wx, gt.pos.wz - pos.wz) <= 5.5);
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.5);
      ctx.strokeStyle = tapped ? '#6df28a' : '#ff7a38';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 4.5 + (tapped ? 0.5 : pulse * 2.5), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = tapped ? '#6df28a' : '#f5b93b';
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
    }

    // Street Transformers
    for (const st of sim.hazards?.streetTransformers || sim.map?.streetTransformers || []) {
      if (!st || st.destroyed || (st.hp != null && st.hp <= 0)) continue;
      const pos = _entityPos(st);
      if (!pos || !_isTileExplored(fog, pos.wx, pos.wz)) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      ctx.fillStyle = '#2cf6ff';
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
    }

    // Low-power warning triangles on affected friendly structures
    const flash = 0.45 + 0.55 * Math.abs(Math.sin(timeSec * 7.5));
    for (const item of ownConsumers) {
      const b = item.b;
      const bLow = Boolean(b.poweredOff || b.powerDisabled || b.lowPower || (gridLowPower && Number(b.power ?? 0) < 0));
      if (!bLow) continue;
      ctx.globalAlpha = flash;
      ctx.fillStyle = b.poweredOff || b.powerDisabled ? '#f5b93b' : '#ff4757';
      ctx.beginPath();
      ctx.moveTo(item.px, item.py - 5);
      ctx.lineTo(item.px + 4, item.py + 3);
      ctx.lineTo(item.px - 4, item.py + 3);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  } else if (lens === 'transit') {
    ctx.fillStyle = 'rgba(6, 12, 22, 0.26)';
    ctx.fillRect(0, 0, W, H);

    // Explored urban district boundaries + callouts
    const districts = Array.isArray(sim.map?.urbanDistricts) ? sim.map.urbanDistricts : [];
    ctx.save();
    ctx.font = '600 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      if (!d) continue;
      const wx = ((d.cx ?? 0) + 0.5) * TILE_SIZE;
      const wz = ((d.cz ?? 0) + 0.5) * TILE_SIZE;
      if (!_isTileExplored(fog, wx, wz)) continue;
      const px = wx * scaleX;
      const py = wz * scaleY;
      const radPx = Math.max(6, Number(d.radius ?? 14) * TILE_SIZE * scaleX);
      const isInd = d.kind === 'industrial_hub';
      const isBio = d.kind === 'bio_civic';
      ctx.fillStyle = isInd
        ? 'rgba(255, 168, 56, 0.10)'
        : isBio
          ? 'rgba(102, 242, 168, 0.10)'
          : 'rgba(44, 246, 255, 0.10)';
      ctx.strokeStyle = isInd
        ? 'rgba(255, 168, 56, 0.55)'
        : isBio
          ? 'rgba(102, 242, 168, 0.55)'
          : 'rgba(44, 246, 255, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(px, py, radPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const rawLabel = (
        d.nameParts
          ? formatPlaceName(d)
          : String(d.label || d.id || t('uiHud.transit.sectorFallback', { n: i + 1 }, `SEC-${i + 1}`))
      ).toUpperCase();
      const shortLabel = fitMinimapDistrictLabel(ctx, rawLabel, Math.max(46, radPx * 2.15), 16);
      ctx.fillStyle = 'rgba(230, 248, 255, 0.9)';
      ctx.fillText(shortLabel, px, py);
    }
    ctx.restore();

    // State-coded bridge bars (cyan intact, violet holo, red destroyed)
    const bridges = sim.worldMechanics?.bridges || sim.bridges || sim.map?.bridges || [];
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (!br) continue;
      const pos = _entityPos(br);
      if (!pos || !_isTileExplored(fog, pos.wx, pos.wz)) continue;
      const px = pos.wx * scaleX;
      const py = pos.wz * scaleY;
      ctx.strokeStyle = br.state === 'destroyed' ? '#ff3b5c' : br.state === 'holo' ? '#c842ff' : '#3ce8ff';
      ctx.lineWidth = 2.6;
      const yaw = Number.isFinite(br.yaw) ? Number(br.yaw) : br.axis === 'x' ? Math.PI * 0.5 : 0;
      const halfSpan = Math.max(4, Number(br.length ?? 6) * TILE_SIZE * scaleX * 0.48);
      const dx = Math.sin(yaw) * halfSpan;
      const dy = Math.cos(yaw) * halfSpan;
      ctx.beginPath();
      ctx.moveTo(px - dx, py - dy);
      ctx.lineTo(px + dx, py + dy);
      ctx.stroke();
    }

    // Tunnel & edge portal beacon rings
    const tunnels = Array.isArray(sim.map?.tunnels) ? sim.map.tunnels : [];
    for (let i = 0; i < tunnels.length; i++) {
      const tn = tunnels[i];
      const pos = _entityPos(tn);
      if (!pos || !_isTileExplored(fog, pos.wx, pos.wz)) continue;
      ctx.strokeStyle = '#f5b93b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(pos.wx * scaleX, pos.wz * scaleY, 4.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    const edgePortals = Array.isArray(sim.map?.edgePortals) ? sim.map.edgePortals : [];
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      const pos = _entityPos(ep);
      if (!pos || !_isTileExplored(fog, pos.wx, pos.wz)) continue;
      ctx.strokeStyle = '#c842ff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(pos.wx * scaleX, pos.wz * scaleY, 4.8, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Siege Protocol Breach Portals on TRN lens (#188)
    const breachPortals = getSiegePortalList(sim);
    if (breachPortals.length > 0) {
      const wsSnap: WaveSurvivalSnapshot | null =
        typeof sim.waveSurvival?.getSnapshot === 'function' ? sim.waveSurvival.getSnapshot() : null;
      const sem = getSemanticPalette();
      const cx = W * 0.5;
      const cy = H * 0.5;
      for (let i = 0; i < breachPortals.length; i++) {
        const portal = breachPortals[i];
        const px = portal.wx * scaleX;
        const py = portal.wz * scaleY;
        const active =
          (wsSnap?.phase === 'telegraph' || wsSnap?.phase === 'spawning' || wsSnap?.phase === 'active') &&
          isBreachPortalActive(portal, wsSnap);
        ctx.save();
        ctx.strokeStyle = active ? sem.enemyHex : '#d47bff';
        ctx.lineWidth = active ? 1.8 : 1.3;
        ctx.beginPath();
        ctx.arc(px, py, active ? 6.2 : 4.8, 0, Math.PI * 2);
        ctx.stroke();
        const dx = cx - px;
        const dy = cy - py;
        const dist = Math.max(1, Math.hypot(dx, dy));
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + (dx / dist) * 12, py + (dy / dist) * 12);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

export class HudV2 extends CachedDomController {
  root: HTMLElement | null;
  cb: HudV2Callbacks;
  activeLens: Hud2Lens;
  private _diplomacyOpen: boolean;
  private _vtxEvents: Array<{ t: number; amount: number }>;
  private _lastCredits: number | null;
  private _lastVtxTeam: number | null;
  private _vtxWindowStart: number;
  private _lastSimRef: AnyRecord | null;
  private _lastSimTime: number | null;
  private _lastMarketPrice: number | null;
  /** VTX the BUY button spends: the shown price of 100 Alloy, so a click buys 100 Alloy. */
  private _buyCost100: number | null;
  private _toasts: ToastEntry[];
  private _toastSeq: number;
  private _toastTimers: Set<ReturnType<typeof setTimeout>>;
  /** Merge rules for the alert stack; the DOM below mirrors its chips. */
  readonly alertModel = new AlertStackModel();
  private _toastCards = new Map<number, ToastCardRefs>();
  marketBarEl: HTMLElement | null;
  vtxRateEl: HTMLElement | null;
  /** Last VTX income estimate per minute, read by the ribbon. */
  lastVtxPerMin = 0;
  alloyRateEl: HTMLElement | null;
  marketPriceEl: HTMLElement | null;
  marketTrendEl: HTMLElement | null;
  vtxBalEl: HTMLElement | null;
  alloyBalEl: HTMLElement | null;
  buySubEl: HTMLElement | null;
  sellSubEl: HTMLElement | null;
  btnBuyAlloy: HTMLButtonElement | null;
  btnSellAlloy: HTMLButtonElement | null;
  private _marketOpen: boolean;
  lensStripEl: HTMLElement | null;
  lensButtons: HTMLButtonElement[];
  commandBarEl: HTMLElement | null;
  directivesRowEl: HTMLElement | null;
  edictStatusEl: HTMLElement | null;
  directiveButtons: Map<string, { btn: HTMLButtonElement; timerEl: HTMLElement | null; fillEl: HTMLElement | null }>;
  doctrineStripEl: HTMLElement | null;
  doctrineChoicesEl: HTMLElement | null;
  doctrineBadgeEl: HTMLElement | null;
  infoCardEl: HTMLElement | null;
  private _directiveTooltipCleanups: Array<() => void>;
  private _doctrineTooltipCleanups: Array<() => void>;
  private _badgeTooltipCleanup: (() => void) | null;
  private _lastDirState: { activeId: string | null; activeTimer: number; cooldownTimer: number };
  private _activeFaction: string = 'ironbloom';
  private _lastChosenDoctrineMeta: { id: string; label: string; tip: string } | null;
  squadTabsEl: HTMLElement | null;
  squadButtons: Array<{ num: number; btn: HTMLButtonElement; countEl: HTMLElement | null }>;
  diplomacyEl: HTMLElement | null;
  diploToggleBtn: HTMLButtonElement | null;
  diploCountEl: HTMLElement | null;
  diploBountyPillEl: HTMLElement | null;
  diploBodyEl: HTMLElement | null;
  diploBodyCountEl: HTMLElement | null;
  diploBountyHeadEl: HTMLElement | null;
  diploSelfNameEl: HTMLElement | null;
  diploListEl: HTMLElement | null;
  private _diploRowMap: Map<
    number,
    {
      row: HTMLElement;
      bountyBadge: HTMLElement | null;
      stanceBtns: HTMLButtonElement[];
      bountyBtn: HTMLButtonElement | null;
    }
  >;
  private _lastDiploTeamKey: string;
  private _keybinds: KeybindMap;
  toastStackEl: HTMLElement | null;

  constructor({ root = null, callbacks = {} }: { root?: HTMLElement | null; callbacks?: HudV2Callbacks } = {}) {
    super();
    this.root = root || (typeof document !== 'undefined' ? document.getElementById('app') : null);
    this.cb = callbacks || {};

    this.activeLens = 'standard';
    this._diplomacyOpen = false;

    // VTX/min rolling income estimator (handles harvester burst deposits smoothly)
    this._vtxEvents = [];
    this._lastCredits = null;
    this._lastVtxTeam = null;
    this._vtxWindowStart = 0;
    this._lastSimRef = null;
    this._lastSimTime = null;
    this._lastMarketPrice = null;
    this._buyCost100 = null;

    // Toast stack state (kept even headless for unit inspection)
    this._toasts = [];
    this._toastSeq = 0;
    this._toastTimers = new Set();

    // DOM elements
    this.marketBarEl = null;
    this.vtxRateEl = null;
    this.alloyRateEl = null;
    this.marketPriceEl = null;
    this.marketTrendEl = null;
    this.vtxBalEl = null;
    this.alloyBalEl = null;
    this.buySubEl = null;
    this.sellSubEl = null;
    this.btnBuyAlloy = null;
    this.btnSellAlloy = null;
    this._marketOpen = false;

    this.lensStripEl = null;
    this.lensButtons = [];

    this.commandBarEl = null;
    this.directivesRowEl = null;
    this.edictStatusEl = null;
    this.directiveButtons = new Map();
    this.doctrineStripEl = null;
    this.doctrineChoicesEl = null;
    this.doctrineBadgeEl = null;
    this.infoCardEl = null;
    this._directiveTooltipCleanups = [];
    this._doctrineTooltipCleanups = [];
    this._badgeTooltipCleanup = null;
    this._lastDirState = { activeId: null, activeTimer: 0, cooldownTimer: 0 };
    this._lastChosenDoctrineMeta = null;

    this.squadTabsEl = null;
    this.squadButtons = [];

    this.diplomacyEl = null;
    this.diploToggleBtn = null;
    this.diploCountEl = null;
    this.diploBountyPillEl = null;
    this.diploBodyEl = null;
    this.diploBodyCountEl = null;
    this.diploBountyHeadEl = null;
    this.diploSelfNameEl = null;
    this.diploListEl = null;
    this._diploRowMap = new Map();
    this._lastDiploTeamKey = '';
    this._keybinds = { ...DEFAULT_KEYBINDS };

    this.toastStackEl = null;
  }

  setKeybinds(keybinds: Partial<KeybindMap> | null | undefined): void {
    this._keybinds = normalizeKeybindMap(keybinds);
    const alertKey = formatKeyCodeLabel(this._keybinds.jumpAlert);
    for (const refs of this._toastCards.values()) {
      if (refs.keyEl) refs.keyEl.textContent = alertKey;
    }
  }

  static renderMinimapLensOverlay(
    ctx: CanvasRenderingContext2D | null | undefined,
    sim: AnyRecord | null | undefined,
    lens: string,
    W: number,
    H: number,
    timeSec = 0,
    ignoreFog = false
  ): void {
    return renderMinimapLensOverlay(ctx, sim, lens, W, H, timeSec, ignoreFog);
  }

  renderMinimapLensOverlay(
    ctx: CanvasRenderingContext2D | null | undefined,
    sim: AnyRecord | null | undefined,
    lens: string = this.activeLens,
    W = 228,
    H = 228,
    timeSec = 0,
    ignoreFog = false
  ): void {
    return renderMinimapLensOverlay(ctx, sim, lens, W, H, timeSec, ignoreFog);
  }

  _setStyleWidth(key: string, el: HTMLElement | null, val: string): void {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    if (el.style) el.style.width = val;
  }

  getLens(): Hud2Lens {
    return this.activeLens;
  }

  setLens(lens: string): Hud2Lens {
    const next: Hud2Lens = (HUD2_LENSES as readonly string[]).includes(lens) ? (lens as Hud2Lens) : 'standard';
    if (this.activeLens !== next) {
      this.activeLens = next;
      this._syncLensButtons();
      this.cb.onLensChange?.(next);
    } else {
      this._syncLensButtons();
    }
    return this.activeLens;
  }

  _syncLensButtons(): void {
    for (const btn of this.lensButtons) {
      const id = btn.dataset.lens || '';
      const active = id === this.activeLens;
      this._setClass(`lensCls_${id}`, btn, `hudv2-lens-btn${active ? ' is-active' : ''}`);
      this._setAttr(`lensPress_${id}`, btn, 'aria-pressed', active);
    }
  }

  /**
   * Mounts all HUD 2.0 widgets into explicit or auto-discovered containers.
   */
  mount(containers: HudV2MountContainers | HTMLElement = {}): this {
    if (typeof document === 'undefined') return this;
    const isEl = typeof HTMLElement !== 'undefined' && containers instanceof HTMLElement;
    const opts: HudV2MountContainers = isEl ? { app: containers } : (containers as HudV2MountContainers) || {};
    const appHost = opts.app || this.root || document.getElementById('app') || document.body;

    const marketHost = opts.economyContainer || document.getElementById('hud-overlay') || appHost;
    this._ensureMarketBar(marketHost, Boolean(opts.economyContainer));

    const minimapFrame = opts.lensContainer || document.querySelector<HTMLElement>('.minimap-frame');
    this._ensureLensStrip(minimapFrame, opts.lensContainer ? null : minimapFrame, appHost);

    this._ensureInfoCard(appHost);
    this._ensureCommandBar(opts.directivesContainer || appHost);

    const bottomStack = opts.squadContainer || document.getElementById('bottom-left-stack') || appHost;
    this._ensureSquadTabs(bottomStack, opts.squadContainer ? null : document.getElementById('tactical-dock'));

    // The drawer lives in #app, outside the ribbon: the ribbon plate's clip-path would hide it (#144).
    this._ensureDiplomacyDrawer(opts.diplomacyContainer || appHost);
    this._ensureToastStack(opts.toastContainer || appHost, Boolean(opts.toastContainer));

    this._syncLensButtons();
    return this;
  }

  _ensureMarketBar(host: HTMLElement | null, appendDirectly: boolean): void {
    const anchorBtn =
      typeof document !== 'undefined' ? (document.getElementById('btn-alloy-market') as HTMLElement | null) : null;
    if (!this.marketBarEl) {
      const existing = document.getElementById('hudv2-market-bar');
      if (existing) {
        this.marketBarEl = existing;
      } else {
        const el = document.createElement('div');
        el.id = 'hudv2-market-bar';
        el.className = 'pl hudv2-market-bar';
        el.setAttribute('popover', 'auto');
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', t('uiHud.market.ariaExchange', undefined, 'Black-Market Exchange'));
        el.innerHTML = `
          <div class="hudv2-mkt-top">
            <span class="ch hudv2-mkt-badge">${t('uiHud.market.badge', undefined, 'MKT')}</span>
            <span id="hudv2-mkt-val" class="nm hudv2-market-price">100A : 320V</span>
            <span id="hudv2-mkt-trend" class="nm hudv2-market-trend flat">—</span>
            <span class="lb hudv2-mkt-per">${t('uiHud.market.per100Alloy', undefined, 'PER 100 ALLOY')}</span>
          </div>
          <div class="hudv2-rates-row">
            <div id="hudv2-vtx-rate-card" class="hudv2-rate-pill vtx" title="${t('uiHud.market.vtxRateTip', undefined, 'Estimated Vitrix income per minute')}">
              <span class="lb hudv2-rate-tag">${t('uiHud.resource.vtx', undefined, 'VTX')}</span>
              <span id="hudv2-vtx-rate" class="nm hudv2-rate-delta">+0/m</span>
              <span id="hudv2-mkt-vtx-bal" class="nm hudv2-rate-bal">0</span>
            </div>
            <div id="hudv2-alloy-rate-card" class="hudv2-rate-pill alloy" title="${t('uiHud.market.alloyRateTip', undefined, 'Net Salvage Alloy income per minute')}">
              <span class="lb hudv2-rate-tag">${t('uiHud.resource.aly', undefined, 'ALY')}</span>
              <span id="hudv2-alloy-rate" class="nm hudv2-rate-delta">+0/m</span>
              <span id="hudv2-mkt-alloy-bal" class="nm hudv2-rate-bal">0</span>
            </div>
          </div>
          <div class="hudv2-market-actions">
            <button type="button" id="hudv2-buy-alloy" class="bt hudv2-mkt-btn buy" title="${t('uiHud.market.buy100TipDefault', undefined, 'Buy 100 Alloy with VTX')}">
              <span>${t('uiHud.market.buy100', undefined, 'BUY 100')}</span>
              <span id="hudv2-buy-sub" class="nm hudv2-mkt-sub">-320 VTX</span>
            </button>
            <button type="button" id="hudv2-sell-alloy" class="bt hudv2-mkt-btn sell" title="${t('uiHud.market.sell100TipDefault', undefined, 'Sell 100 Alloy for VTX')}">
              <span>${t('uiHud.market.sell100', undefined, 'SELL 100')}</span>
              <span id="hudv2-sell-sub" class="nm hudv2-mkt-sub">+320 VTX</span>
            </button>
          </div>
        `;
        this.marketBarEl = el;
      }

      this.vtxRateEl = this.marketBarEl.querySelector('#hudv2-vtx-rate');
      this.alloyRateEl = this.marketBarEl.querySelector('#hudv2-alloy-rate');
      this.marketPriceEl = this.marketBarEl.querySelector('#hudv2-mkt-val');
      this.marketTrendEl = this.marketBarEl.querySelector('#hudv2-mkt-trend');
      this.vtxBalEl = this.marketBarEl.querySelector('#hudv2-mkt-vtx-bal');
      this.alloyBalEl = this.marketBarEl.querySelector('#hudv2-mkt-alloy-bal');
      this.buySubEl = this.marketBarEl.querySelector('#hudv2-buy-sub');
      this.sellSubEl = this.marketBarEl.querySelector('#hudv2-sell-sub');
      this.btnBuyAlloy = this.marketBarEl.querySelector('#hudv2-buy-alloy');
      this.btnSellAlloy = this.marketBarEl.querySelector('#hudv2-sell-alloy');

      if (this.btnBuyAlloy && !this.btnBuyAlloy.dataset.bound) {
        this.btnBuyAlloy.dataset.bound = '1';
        this.btnBuyAlloy.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this._buyHundredAlloy();
        });
      }
      if (this.btnSellAlloy && !this.btnSellAlloy.dataset.bound) {
        this.btnSellAlloy.dataset.bound = '1';
        this.btnSellAlloy.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this.cb.onTradeMarket?.('sell_alloy', 100);
        });
      }

      const marketBar = this.marketBarEl;
      if (anchorBtn && !anchorBtn.dataset.mktBound) {
        anchorBtn.dataset.mktBound = '1';
        anchorBtn.setAttribute('popovertarget', 'hudv2-market-bar');
        wirePopoverAria(anchorBtn, marketBar, { kind: 'dialog' });
        anchorBtn.addEventListener('click', (e: MouseEvent) => {
          if (anchorBtn.hasAttribute('popovertarget') && supportsNativePopover(marketBar)) {
            return;
          }
          e.stopPropagation();
          this._marketOpen = !this._marketOpen;
          if (this._marketOpen) {
            openPopover(marketBar, anchorBtn);
            if (!supportsAnchorPositioning()) {
              positionAnchoredFallback(anchorBtn, marketBar, { placement: 'bottom-start', gap: 6 });
            }
          } else {
            closePopover(marketBar);
          }
          anchorBtn.setAttribute('aria-expanded', String(this._marketOpen));
        });
      }

      if (!marketBar.dataset.popoverBound) {
        marketBar.dataset.popoverBound = '1';
        marketBar.addEventListener(
          'beforetoggle',
          (e: Event) => {
            const te = e as ToggleEvent;
            if (te.newState === 'open' && !supportsAnchorPositioning() && anchorBtn) {
              positionAnchoredFallback(anchorBtn, marketBar, { placement: 'bottom-start', gap: 6 });
            }
          },
          { capture: true }
        );
        marketBar.addEventListener(
          'toggle',
          (e: Event) => {
            const te = e as ToggleEvent;
            this._marketOpen = te.newState ? te.newState === 'open' : isPopoverOpen(marketBar);
          },
          { capture: true }
        );
      }
    }

    if (host && this.marketBarEl.parentElement !== host) {
      if (appendDirectly) host.appendChild(this.marketBarEl);
      else host.appendChild(this.marketBarEl);
    }
  }

  _ensureLensStrip(
    explicitOrMinimap: HTMLElement | null,
    insertAfterEl: HTMLElement | null,
    fallbackHost: HTMLElement | null
  ): void {
    if (!this.lensStripEl) {
      const existing = document.getElementById('hudv2-lens-strip');
      if (existing) {
        this.lensStripEl = existing;
      } else {
        const el = document.createElement('div');
        el.id = 'hudv2-lens-strip';
        el.className = 'hudv2-lens-strip';
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', t('uiHud.lens.ariaGroup', undefined, 'Minimap Tactical Lenses'));
        el.innerHTML = LENS_META.map(
          (l) =>
            `<button type="button" class="hudv2-lens-btn${l.id === this.activeLens ? ' is-active' : ''}" data-lens="${l.id}" aria-pressed="${l.id === this.activeLens}" title="${t(l.labelKey, undefined, l.label)}">${t(l.shortKey, undefined, l.short)}</button>`
        ).join('');
        this.lensStripEl = el;
      }

      this.lensButtons = Array.from(this.lensStripEl.querySelectorAll<HTMLButtonElement>('.hudv2-lens-btn'));
      for (const btn of this.lensButtons) {
        if (btn.dataset.bound) continue;
        btn.dataset.bound = '1';
        btn.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this.setLens(btn.dataset.lens || 'standard');
        });
      }
    }

    if (insertAfterEl && insertAfterEl.parentElement) {
      if (this.lensStripEl.previousElementSibling !== insertAfterEl) {
        insertAfterEl.insertAdjacentElement('afterend', this.lensStripEl);
      }
    } else if (explicitOrMinimap && this.lensStripEl.parentElement !== explicitOrMinimap) {
      explicitOrMinimap.appendChild(this.lensStripEl);
    } else if (fallbackHost && !this.lensStripEl.parentElement) {
      fallbackHost.appendChild(this.lensStripEl);
    }
  }

  _ensureInfoCard(host: HTMLElement | null): void {
    if (typeof document === 'undefined') return;
    installSafariHintGuard(document);
    installAnchoredContainerQueries(document);
    if (!this.infoCardEl) {
      const existing = document.getElementById('hudv2-info-card');
      if (existing) {
        this.infoCardEl = existing;
      } else {
        const card = document.createElement('aside');
        card.id = 'hudv2-info-card';
        card.className = 'comic-panel build-info-card hudv2-info-card';
        card.setAttribute('popover', 'hint');
        card.setAttribute('role', 'tooltip');
        card.setAttribute('aria-hidden', 'true');
        this.infoCardEl = card;
      }
    }
    if (host && this.infoCardEl.parentElement !== host) {
      host.appendChild(this.infoCardEl);
    }
  }

  _renderDirectiveTooltip(edictId: string): void {
    const card = this.infoCardEl;
    const meta = DIRECTIVES_META.find((d) => d.id === edictId);
    if (!card || !meta) return;
    const fac = this._activeFaction || 'ironbloom';
    const dirLore = getDirectiveText(meta.id, fac);

    const { activeId, activeTimer, cooldownTimer } = this._lastDirState;
    const isRunning = activeId === meta.id && activeTimer > 0.05;
    const otherActive = Boolean(activeId && activeTimer > 0.05 && activeId !== meta.id);
    const onCooldown = !isRunning && !otherActive && cooldownTimer > 0.05;
    const otherMeta = otherActive ? DIRECTIVES_META.find((d) => d.id === activeId) : null;
    const otherDirLore = otherMeta ? getDirectiveText(otherMeta.id, fac) : null;

    const usageNote = t(meta.usageNoteKey, undefined, meta.usageNote);
    let badgeText = t('uiHud.edict.ready', undefined, 'READY');
    let badgeTone = 'is-ready';
    let footerClass = 'info-card-bonus';
    let footerText = t(
      'uiHud.edict.footerReady',
      { note: usageNote, cooldown: meta.cooldown },
      `${usageNote} Click to activate (shares ${meta.cooldown}s cooldown with other Edicts).`
    );
    let progressHtml = '';

    if (isRunning) {
      const pct = Math.round(clamp(activeTimer / Math.max(1, meta.duration), 0, 1) * 100);
      const remActive = _formatClockSec(activeTimer);
      const remCd = _formatClockSec(cooldownTimer);
      badgeText = t('uiHud.edict.badgeActive', { time: remActive }, `ACTIVE · ${remActive}`);
      badgeTone = 'is-active';
      footerClass = 'info-card-bonus is-active-note';
      footerText = t(
        'uiHud.edict.footerRunning',
        { active: remActive, cooldown: remCd },
        `RUNNING NOW — ${remActive} active time remaining (${remCd} total cooldown).`
      );
      progressHtml = `
        <div class="hudv2-tip-progress is-active">
          <div class="hudv2-tip-progress-head">
            <span>${t('uiHud.edict.activeDuration', undefined, 'ACTIVE DURATION')}</span>
            <span>${remActive} / ${meta.duration}s</span>
          </div>
          <div class="hudv2-tip-progress-track"><div class="hudv2-tip-progress-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    } else if (otherActive) {
      const pct = Math.round(clamp(1 - cooldownTimer / Math.max(1, meta.cooldown), 0, 1) * 100);
      const remActive = _formatClockSec(activeTimer);
      const remCd = _formatClockSec(cooldownTimer);
      const otherName = otherDirLore?.name || t('uiHud.edict.anotherEdict', undefined, 'Another Edict');
      const otherShort = otherDirLore?.short || t('uiHud.edict.edictFallback', undefined, 'EDICT');
      badgeText = t('uiHud.edict.badgeWait', { time: remCd }, `WAIT · ${remCd}`);
      badgeTone = 'is-busy';
      footerClass = 'info-card-req locked';
      footerText = t(
        'uiHud.edict.footerOtherActive',
        { name: otherName, active: remActive, cooldown: remCd },
        `${otherName} is currently running (${remActive} left). Ready in ${remCd}.`
      );
      progressHtml = `
        <div class="hudv2-tip-progress is-cooldown">
          <div class="hudv2-tip-progress-head">
            <span>${t('uiHud.edict.gridBusy', { short: otherShort }, `GRID BUSY · ${otherShort}`)}</span>
            <span>${t('uiHud.edict.cdShort', { time: remCd }, `CD ${remCd}`)}</span>
          </div>
          <div class="hudv2-tip-progress-track"><div class="hudv2-tip-progress-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    } else if (onCooldown) {
      const rechargeWindow = Math.max(1, meta.cooldown - meta.duration);
      const pct = Math.round(clamp(1 - cooldownTimer / rechargeWindow, 0, 1) * 100);
      const remCd = _formatClockSec(cooldownTimer);
      badgeText = t('uiHud.edict.badgeCd', { time: remCd }, `CD · ${remCd}`);
      badgeTone = 'is-cooldown';
      footerClass = 'info-card-req';
      footerText = t('uiHud.edict.footerCooldown', { cooldown: remCd }, `COOLDOWN — Edicts recharge in ${remCd}.`);
      progressHtml = `
        <div class="hudv2-tip-progress is-cooldown">
          <div class="hudv2-tip-progress-head">
            <span>${t('uiHud.edict.recharging', undefined, 'RECHARGING EDICTS')}</span>
            <span>${t('uiHud.edict.timeLeft', { time: remCd }, `${remCd} LEFT`)}</span>
          </div>
          <div class="hudv2-tip-progress-track"><div class="hudv2-tip-progress-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }

    const dirTipKey = `${meta.id}:${fac}:${badgeText}:${footerText}:${progressHtml}`;
    if (this._domCache.lastDirTipKey === dirTipKey) return;
    this._domCache.lastDirTipKey = dirTipKey;
    card.innerHTML = `
      <div class="info-card-head">
        <h3 class="info-card-title">${dirLore.name}</h3>
        <span class="info-card-tier hudv2-tip-badge ${badgeTone}">${badgeText}</span>
      </div>
      <div class="info-card-costs">
        <span class="info-cost-chip vtx">${t('uiHud.edict.chipCommander', undefined, 'COMMANDER EDICT')}</span>
        <span class="info-cost-chip time">${t('uiHud.edict.chipDuration', { sec: meta.duration }, `${meta.duration}s ACTIVE`)}</span>
        <span class="info-cost-chip alloy">${t('uiHud.edict.chipCooldown', { sec: meta.cooldown }, `${meta.cooldown}s COOLDOWN`)}</span>
      </div>
      ${progressHtml}
      <p class="info-card-desc">${dirLore.desc}</p>
      <div class="info-card-stats">
        ${meta.stats
          .map(
            ([kKey, kFallback, v, vKey, tone]) =>
              `<div class="info-stat"><span>${t(kKey, undefined, kFallback)}</span><span class="hudv2-stat-${tone}">${vKey ? t(vKey, undefined, v) : v}</span></div>`
          )
          .join('')}
      </div>
      <div class="${footerClass}">${footerText}</div>
    `;
  }

  _renderDoctrineTooltip(title: string, badge: string, desc: string, note: string): void {
    const card = this.infoCardEl;
    if (!card) return;
    const docTipKey = `${title}:${badge}:${desc}:${note}`;
    if (this._domCache.lastDocTipKey === docTipKey) return;
    this._domCache.lastDocTipKey = docTipKey;
    card.innerHTML = `
      <div class="info-card-head">
        <h3 class="info-card-title">${title}</h3>
        <span class="info-card-tier hudv2-tip-badge is-ready">${badge}</span>
      </div>
      <p class="info-card-desc">${desc}</p>
      <div class="info-card-bonus">${note}</div>
    `;
  }

  _ensureCommandBar(host: HTMLElement | null): void {
    this._ensureInfoCard(this.root || host);
    if (!this.commandBarEl) {
      const existing = document.getElementById('hudv2-command-bar');
      if (existing) {
        this.commandBarEl = existing;
      } else {
        const el = document.createElement('section');
        el.id = 'hudv2-command-bar';
        el.className = 'hudv2-command-bar';
        el.hidden = true;
        el.setAttribute('aria-label', t('uiHud.commandBar.aria', undefined, 'Directives and Doctrines'));
        el.innerHTML = `
          <div id="hudv2-doctrine-strip" class="hudv2-doctrine-strip" hidden>
            <span class="hudv2-doctrine-kicker">${t('uiHud.doctrine.defaultKicker', undefined, 'TECH LAB DOCTRINE')}</span>
            <div id="hudv2-doctrine-choices" class="hudv2-doctrine-choices" style="display:inline-flex;gap:4px;flex-wrap:wrap;"></div>
          </div>
          <div id="hudv2-doctrine-badge" class="hudv2-doctrine-badge" tabindex="0" hidden></div>
          <div id="hudv2-directives-row" class="hudv2-directives-row" role="group" aria-label="${t('uiHud.edict.ariaGroup', undefined, 'Commander Edicts')}" hidden>
            <div class="hudv2-directives-head">
              <span class="hudv2-bar-kicker">${t('uiHud.edict.kicker', undefined, 'EDICTS')}</span>
              <span id="hudv2-edict-status" class="hudv2-edict-status" hidden></span>
            </div>
            <div class="hudv2-directives-list">
              ${DIRECTIVES_META.map(
                (d) =>
                  `<button type="button" class="comic-btn hudv2-directive-btn is-ready" data-directive="${d.id}" data-accent="${d.accent}" hidden>
                    <span class="hudv2-directive-dot" aria-hidden="true"></span>
                    <span class="hudv2-directive-name">${getDirectiveText(d.id, this._activeFaction || 'ironbloom').short}</span>
                    <span class="hudv2-directive-timer">${t('uiHud.edict.ready', undefined, 'READY')}</span>
                    <span class="hudv2-directive-bar" aria-hidden="true"><span class="hudv2-directive-fill"></span></span>
                  </button>`
              ).join('')}
            </div>
          </div>
        `;
        this.commandBarEl = el;
      }

      this.doctrineStripEl = this.commandBarEl.querySelector('#hudv2-doctrine-strip');
      this.doctrineChoicesEl = this.commandBarEl.querySelector('#hudv2-doctrine-choices');
      this.doctrineBadgeEl = this.commandBarEl.querySelector('#hudv2-doctrine-badge');
      this.directivesRowEl = this.commandBarEl.querySelector('#hudv2-directives-row');
      this.edictStatusEl = this.commandBarEl.querySelector('#hudv2-edict-status');

      if (this.doctrineBadgeEl && this.infoCardEl && !this._badgeTooltipCleanup) {
        const badgeEl = this.doctrineBadgeEl;
        this._badgeTooltipCleanup = attachFallbackTooltip(
          badgeEl,
          this.infoCardEl,
          () => {
            const info = this._lastChosenDoctrineMeta;
            const techName = getDefName(BUILDINGS.tech, this._activeFaction);
            this._renderDoctrineTooltip(
              info
                ? t('uiHud.doctrine.tooltipTitle', { label: info.label }, `Doctrine: ${info.label}`)
                : t('uiHud.doctrine.activeFallback', undefined, 'Active Doctrine'),
              t('uiHud.doctrine.lockedIn', undefined, 'LOCKED IN'),
              info?.tip ||
                t(
                  'uiHud.doctrine.defaultDesc',
                  { tech: techName },
                  `Permanent faction specialization selected from ${techName}.`
                ),
              t(
                'uiHud.doctrine.lockedInNote',
                { tech: techName },
                `Mutually exclusive ${techName} doctrine active for the remainder of the match.`
              )
            );
          },
          { placement: 'left', gap: 10 }
        );
      }

      this.directiveButtons.clear();
      for (const cleanup of this._directiveTooltipCleanups) cleanup();
      this._directiveTooltipCleanups = [];

      for (const btn of this.commandBarEl.querySelectorAll<HTMLButtonElement>('.hudv2-directive-btn')) {
        const id = btn.dataset.directive || '';
        this.directiveButtons.set(id, {
          btn,
          timerEl: btn.querySelector('.hudv2-directive-timer'),
          fillEl: btn.querySelector('.hudv2-directive-fill'),
        });
        if (!btn.dataset.bound) {
          btn.dataset.bound = '1';
          btn.removeAttribute('title');
          btn.addEventListener('click', () => {
            if (btn.getAttribute('aria-disabled') === 'true') return;
            this.cb.onUiClick?.();
            this.cb.onActivateDirective?.(id);
          });
        }
        if (this.infoCardEl) {
          const cleanup = attachFallbackTooltip(
            btn,
            this.infoCardEl,
            () => {
              this._renderDirectiveTooltip(id);
            },
            { placement: 'left', gap: 10 }
          );
          this._directiveTooltipCleanups.push(cleanup);
        }
      }
    }

    if (host && this.commandBarEl.parentElement !== host) {
      host.appendChild(this.commandBarEl);
    }
  }

  _ensureSquadTabs(host: HTMLElement | null, insertBeforeEl: HTMLElement | null): void {
    if (!this.squadTabsEl) {
      const existing = document.getElementById('hudv2-squad-tabs');
      if (existing) {
        this.squadTabsEl = existing;
      } else {
        const el = document.createElement('div');
        el.id = 'hudv2-squad-tabs';
        el.className = 'hudv2-squad-tabs';
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', t('uiHud.squads.ariaGroup', undefined, 'Control Group Squad Tabs'));
        el.innerHTML =
          `<span class="hudv2-squad-label">${t('uiHud.squads.label', undefined, 'SQUADS')}</span>` +
          [1, 2, 3, 4, 5]
            .map(
              (n) =>
                `<button type="button" class="comic-btn hudv2-squad-tab is-empty" data-group="${n}" aria-label="${t('uiHud.squads.ariaItem', { n }, `Control Group ${n}`)}" aria-keyshortcuts="${n}">
                  <span class="hudv2-squad-key">[${n}]</span>
                  <span class="hudv2-squad-count">0</span>
                </button>`
            )
            .join('');
        this.squadTabsEl = el;
      }

      this.squadButtons = Array.from(this.squadTabsEl.querySelectorAll<HTMLButtonElement>('.hudv2-squad-tab')).map(
        (btn) => ({
          num: Number(btn.dataset.group),
          btn,
          countEl: btn.querySelector('.hudv2-squad-count'),
        })
      );

      for (const item of this.squadButtons) {
        if (item.btn.dataset.bound) continue;
        item.btn.dataset.bound = '1';
        item.btn.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this.cb.onSelectGroup?.(item.num);
        });
      }
    }

    if (host && !this.squadTabsEl.parentElement) {
      if (insertBeforeEl && insertBeforeEl.parentElement === host) {
        host.insertBefore(this.squadTabsEl, insertBeforeEl);
      } else {
        host.appendChild(this.squadTabsEl);
      }
    }
  }

  _ensureDiplomacyDrawer(host: HTMLElement | null): void {
    if (!this.diplomacyEl) {
      const existing = document.getElementById('hudv2-diplomacy-drawer');
      if (existing) {
        this.diplomacyEl = existing;
      } else {
        const el = document.createElement('aside');
        el.id = 'hudv2-diplomacy-drawer';
        el.className = 'hudv2-diplomacy-drawer';
        el.setAttribute('aria-label', t('uiHud.diplo.ariaDrawer', undefined, 'Diplomacy and Public Bounties'));
        el.hidden = true;
        const diploTitle = t('uiHud.diplo.title', undefined, 'DIPLOMACY');
        const zeroBounty = t('uiHud.diplo.bountyAmount', { amount: '$0' }, '$0 BOUNTY');
        el.innerHTML = `
          <button type="button" id="hudv2-diplo-toggle" class="bt hudv2-diplo-toggle" aria-expanded="false">
            <span>${diploTitle}</span>
            <span id="hudv2-diplo-count" class="ch">2P</span>
            <span id="hudv2-diplo-bounty-pill" class="ch hudv2-diplo-bounty-pill" hidden>${zeroBounty}</span>
          </button>
          <div id="hudv2-diplo-body" class="pl hudv2-diplo-body" hidden>
            <div class="hudv2-diplo-head">
              <span class="hudv2-diplo-title">${diploTitle}</span>
              <span id="hudv2-diplo-body-count" class="ch">3P</span>
              <span id="hudv2-diplo-bounty-head" class="ch hudv2-diplo-bounty-head">${zeroBounty}</span>
            </div>
            <span class="lb">${t('uiHud.diplo.standings', undefined, 'COMMANDER STANDINGS')}</span>
            <div class="hudv2-diplo-self">
              <i class="hudv2-diplo-self-dot" aria-hidden="true"></i>
              <span id="hudv2-diplo-self-name" class="hudv2-diplo-self-label">${t('uiHud.diplo.you', undefined, 'YOU')}</span>
              <span class="nm hudv2-diplo-self-status">${t('uiHud.diplo.active', undefined, 'ACTIVE')}</span>
            </div>
            <span class="lb">${t('uiHud.diplo.stanceAndBounties', undefined, 'STANCE & BOUNTIES')}</span>
            <div id="hudv2-diplo-list" class="hudv2-diplo-list"></div>
          </div>
        `;
        this.diplomacyEl = el;
      }

      this.diploToggleBtn = this.diplomacyEl.querySelector('#hudv2-diplo-toggle');
      this.diploCountEl = this.diplomacyEl.querySelector('#hudv2-diplo-count');
      this.diploBountyPillEl = this.diplomacyEl.querySelector('#hudv2-diplo-bounty-pill');
      this.diploBodyEl = this.diplomacyEl.querySelector('#hudv2-diplo-body');
      this.diploBodyCountEl = this.diplomacyEl.querySelector('#hudv2-diplo-body-count');
      this.diploBountyHeadEl = this.diplomacyEl.querySelector('#hudv2-diplo-bounty-head');
      this.diploSelfNameEl = this.diplomacyEl.querySelector('#hudv2-diplo-self-name');
      this.diploListEl = this.diplomacyEl.querySelector('#hudv2-diplo-list');

      if (this.diploToggleBtn && !this.diploToggleBtn.dataset.bound) {
        this.diploToggleBtn.dataset.bound = '1';
        this.diploToggleBtn.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this._diplomacyOpen = !this._diplomacyOpen;
          this._setAttr('diploExp', this.diploToggleBtn, 'aria-expanded', this._diplomacyOpen);
          this._setHidden('diploBodyHidden', this.diploBodyEl, !this._diplomacyOpen);
        });
      }
    }

    if (host && this.diplomacyEl.parentElement !== host) {
      host.appendChild(this.diplomacyEl);
    }
  }

  _ensureToastStack(host: HTMLElement | null, explicitHost = false): void {
    if (!this.toastStackEl) {
      const existing = document.getElementById('hudv2-toast-stack');
      if (existing) {
        // The page places the stack inside #alert-stack (bottom-left); leave it there.
        this.toastStackEl = existing;
        if (!explicitHost) return;
      } else {
        const el = document.createElement('div');
        el.id = 'hudv2-toast-stack';
        el.className = 'hudv2-toast-stack';
        el.setAttribute('aria-live', 'polite');
        el.setAttribute('aria-atomic', 'false');
        this.toastStackEl = el;
      }
    }

    if (host && this.toastStackEl.parentElement !== host && (explicitHost || !this.toastStackEl.isConnected)) {
      host.appendChild(this.toastStackEl);
    }
  }

  /**
   * Pushes a notice onto the one alert stack. A notice of the same family near a live chip (or,
   * with no place, the same text) refreshes that chip and counts it (×N) instead of adding one.
   * Safe to call in headless Node environments as well as browser DOM.
   */
  pushToast(title: string, detail = '', tone = 'info', durationMs = 4200, opts: AlertToastOptions = {}): number {
    const cleanTitle = String(title || t('uiHud.toast.defaultTitle', undefined, 'ALERT')).trim();
    const cleanDetail = String(detail || '').trim();
    const cleanTone = ['info', 'success', 'warning', 'amber', 'danger', 'alert', 'orchid', 'doctrine'].includes(tone)
      ? tone
      : 'info';
    const ttl = clamp(Number(durationMs) || 4200, 800, 15000);
    const { text, jump } = splitJumpSuffix(cleanTitle);
    const now = toastNow();
    const res = this.alertModel.push(
      {
        title: text,
        detail: cleanDetail,
        tone: cleanTone,
        ttlMs: ttl,
        family: opts.family ?? null,
        x: opts.x,
        z: opts.z,
        severity: opts.severity ?? 0,
        jump: Boolean(opts.jump || jump),
      },
      now
    );
    const chip = res.chip;
    this._toastSeq = Math.max(this._toastSeq, chip.id);

    if (!res.merged) {
      this._toasts.push({ id: chip.id, title: text, detail: cleanDetail, tone: cleanTone, createdAt: Date.now() });
      if (this._toasts.length > 8) this._toasts.shift();
    }
    for (const gone of res.evicted) this._dismissToast(gone.id, true);

    if (typeof document === 'undefined' || !this.toastStackEl) {
      return chip.id;
    }

    let refs = this._toastCards.get(chip.id);
    if (!refs) {
      const card = document.createElement('div');
      card.dataset.toastId = String(chip.id);
      card.setAttribute('role', 'status');

      const head = document.createElement('div');
      head.className = 'hudv2-toast-head';
      const titleEl = document.createElement('span');
      titleEl.className = 'hudv2-toast-title';
      const countEl = document.createElement('span');
      countEl.className = 'nm hudv2-toast-count';
      const keyEl = document.createElement('span');
      keyEl.className = 'k hudv2-toast-key';
      keyEl.textContent = formatKeyCodeLabel(this._keybinds.jumpAlert);
      head.append(titleEl, countEl, keyEl);
      card.appendChild(head);

      if (cleanDetail) {
        const detailEl = document.createElement('div');
        detailEl.className = 'hudv2-toast-detail';
        detailEl.textContent = cleanDetail;
        card.appendChild(detailEl);
      }

      const drainEl = document.createElement('i');
      drainEl.className = 'hudv2-toast-drain';
      drainEl.setAttribute('aria-hidden', 'true');
      card.appendChild(drainEl);

      refs = { card, titleEl, countEl, keyEl, drainEl, timer: null, leaving: false };
      this._toastCards.set(chip.id, refs);
      const id = chip.id;
      card.addEventListener('click', () => {
        // A placed chip jumps to its own place and stays while its alert lasts; others dismiss.
        const c = this.alertModel.chips.find((x) => x.id === id);
        if (c && c.x != null && c.z != null && this.cb.onJumpToAlertAt) {
          this.cb.onJumpToAlertAt(c.x, c.z);
          return;
        }
        this._dismissToast(id);
      });
      this.toastStackEl.appendChild(card);
    } else {
      this._restartToastDrain(refs);
    }

    refs.card.className = `pl hudv2-toast tone-${chip.tone}`;
    refs.titleEl.textContent = chip.title;
    refs.countEl.textContent = chip.count > 1 ? `×${chip.count}` : '';
    refs.countEl.hidden = chip.count <= 1;
    refs.keyEl.hidden = !chip.jump;
    this._scheduleToastExpiry(chip.id, chip.expiresAt - now);
    return chip.id;
  }

  /** Keeps a live chip of `family` near (x, z) on screen while its fight goes on (no new chip). */
  touchAlert(family: string, x: number, z: number): void {
    const now = toastNow();
    const chip = this.alertModel.touch(family, x, z, now);
    const refs = chip ? this._toastCards.get(chip.id) : undefined;
    if (!chip || !refs) return;
    this._restartToastDrain(refs);
    this._scheduleToastExpiry(chip.id, chip.expiresAt - now);
  }

  /** A fresh drain element replays its animation from full. */
  _restartToastDrain(refs: ToastCardRefs): void {
    const drainEl = refs.drainEl.cloneNode(false) as HTMLElement;
    refs.drainEl.replaceWith(drainEl);
    refs.drainEl = drainEl;
  }

  /** Removes every chip of one family, e.g. the low-power reminder once the LOW POWER banner shows. */
  dismissAlertFamily(family: string): void {
    for (const c of this.alertModel.chips.slice()) {
      if (c.family === family) this._dismissToast(c.id);
    }
  }

  /** Chips on screen and the time since the last notice, for the fallback alert button. */
  getAlertStackActivity(): { live: number; msSinceLastNotice: number } {
    const now = toastNow();
    return { live: this.alertModel.live(now).length, msSinceLastNotice: now - this.alertModel.lastNoticeAt };
  }

  /** Most recently refreshed live alert chip with jump coordinates (for `[B] JUMP`). */
  getLatestJumpableAlert(): { x: number; z: number; family: string | null } | null {
    const live = this.alertModel.live(toastNow());
    let best: { x: number; z: number; family: string | null; refreshedAt: number } | null = null;
    for (let i = 0; i < live.length; i++) {
      const c = live[i];
      if (!c.jump || c.x == null || c.z == null) continue;
      if (!best || c.refreshedAt >= best.refreshedAt) {
        best = { x: c.x, z: c.z, family: c.family, refreshedAt: c.refreshedAt };
      }
    }
    return best ? { x: best.x, z: best.z, family: best.family } : null;
  }

  _scheduleToastExpiry(id: number, delayMs: number): void {
    const refs = this._toastCards.get(id);
    if (!refs) return;
    if (refs.timer) {
      clearTimeout(refs.timer);
      this._toastTimers.delete(refs.timer);
    }
    const remaining = Math.max(0, delayMs);
    refs.drainEl.style.animationDuration = `${Math.round(remaining)}ms`;
    const timer = setTimeout(() => {
      this._toastTimers.delete(timer);
      refs.timer = null;
      this._dismissToast(id);
    }, remaining);
    refs.timer = timer;
    this._toastTimers.add(timer);
  }

  _dismissToast(id: number, immediate = false): void {
    this.alertModel.remove(id);
    const refs = this._toastCards.get(id);
    if (!refs || refs.leaving) return;
    refs.leaving = true;
    this._toastCards.delete(id);
    if (refs.timer) {
      clearTimeout(refs.timer);
      this._toastTimers.delete(refs.timer);
      refs.timer = null;
    }
    if (immediate) {
      refs.card.remove();
      return;
    }
    refs.card.classList.add('is-leaving');
    const rmTimer = setTimeout(() => {
      this._toastTimers.delete(rmTimer);
      refs.card.remove();
    }, 220);
    this._toastTimers.add(rmTimer);
  }

  getToasts(): ToastEntry[] {
    return this._toasts.slice();
  }

  /**
   * Displays an auto-dismissing tactical Sector Intro Toast on match launch with sector name,
   * urban district count, bridge/tunnel corridor telemetry, and active hazard summary.
   */
  showSectorIntroToast(info: SectorIntroInfo = {}, durationMs = 5400): number {
    const sector = String(info.sectorName || t('uiHud.sectorIntro.defaultSector', undefined, 'CONTESTED SECTOR'))
      .replace(/[<>&]/g, '')
      .trim()
      .toUpperCase();
    const districts = Math.max(0, Math.round(Number(info.districtCount ?? 0)));
    const bridges = Math.max(0, Math.round(Number(info.bridgeCount ?? 0)));
    const tunnels = Math.max(0, Math.round(Number(info.tunnelCount ?? 0)));
    const portals = Math.max(0, Math.round(Number(info.edgePortalCount ?? 0)));
    const hazards = String(info.hazardSummary || t('uiHud.sectorIntro.nominalGrid', undefined, 'NOMINAL GRID'))
      .replace(/[<>&]/g, '')
      .trim()
      .toUpperCase();
    const callsign = String(info.callsign || '')
      .replace(/[<>&]/g, '')
      .trim()
      .toUpperCase();

    const corridorParts: string[] = [];
    if (districts > 0) {
      corridorParts.push(
        districts === 1
          ? t('uiHud.sectorIntro.districtsOne', { count: districts }, `${districts} DISTRICT`)
          : t('uiHud.sectorIntro.districtsOther', { count: districts }, `${districts} DISTRICTS`)
      );
    }
    if (bridges > 0) {
      corridorParts.push(
        bridges === 1
          ? t('uiHud.sectorIntro.bridgesOne', { count: bridges }, `${bridges} BRIDGE`)
          : t('uiHud.sectorIntro.bridgesOther', { count: bridges }, `${bridges} BRIDGES`)
      );
    }
    if (tunnels > 0) {
      corridorParts.push(
        tunnels === 1
          ? t('uiHud.sectorIntro.tunnelsOne', { count: tunnels }, `${tunnels} TUNNEL`)
          : t('uiHud.sectorIntro.tunnelsOther', { count: tunnels }, `${tunnels} TUNNELS`)
      );
    }
    if (portals > 0) {
      corridorParts.push(
        portals === 1
          ? t('uiHud.sectorIntro.portalsOne', { count: portals }, `${portals} PORTAL`)
          : t('uiHud.sectorIntro.portalsOther', { count: portals }, `${portals} PORTALS`)
      );
    }
    const corridorLine =
      corridorParts.length > 0
        ? corridorParts.join(' · ')
        : t('uiHud.sectorIntro.openSector', undefined, 'OPEN COMBAT SECTOR');

    const title = callsign
      ? t('uiHud.sectorIntro.titleCallsign', { sector, callsign }, `SECTOR DEPLOYMENT // ${sector} (${callsign})`)
      : t('uiHud.sectorIntro.title', { sector }, `SECTOR DEPLOYMENT // ${sector}`);
    const detail = t(
      'uiHud.sectorIntro.detail',
      { corridor: corridorLine, hazards },
      `${corridorLine} — HAZARDS: ${hazards}`
    );
    return this.pushToast(title, detail, 'info', clamp(Number(durationMs) || 5400, 2200, 9000));
  }

  /**
   * Updates all HUD 2.0 widgets from the live simulation & UI state.
   */
  update(sim: (SimulationLike & AnyRecord) | null | undefined, uiState: AnyRecord = {}): void {
    if (!sim) return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};
    const strat = sim.strategy || sim.strategySystem || null;
    const summary = typeof strat?.getHudSummary === 'function' ? strat.getHudSummary(playerTeam) : null;

    if (uiState.minimapLens && HUD2_LENSES.includes(uiState.minimapLens) && uiState.minimapLens !== this.activeLens) {
      this.activeLens = uiState.minimapLens;
      this._syncLensButtons();
    }

    this._updateEconomyAndMarket(sim, team, strat, summary);
    this._updateDirectivesAndDoctrines(sim, playerTeam, team, strat, summary);
    this._updateSquadTabs(sim, playerTeam, uiState);
    this._updateDiplomacyDrawer(sim, playerTeam, team, strat, summary, uiState);
    if (this.infoCardEl && isPopoverOpen(this.infoCardEl)) {
      refreshActiveTooltip(this.infoCardEl);
    }
  }

  _estimateVtxPerMin(sim: AnyRecord, team: AnyRecord, summary: AnyRecord | null): number {
    if (summary?.vtxPerMin != null && Number.isFinite(Number(summary.vtxPerMin))) {
      return Number(summary.vtxPerMin);
    }
    if (team.vtxPerMin != null && Number.isFinite(Number(team.vtxPerMin))) {
      return Number(team.vtxPerMin);
    }

    const now = Number(sim.time ?? 0);
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const rawEarned = sim.stats?.[playerTeam]?.earned;
    const hasEarnedStat = typeof rawEarned === 'number' && Number.isFinite(rawEarned);
    const sample = hasEarnedStat ? rawEarned : Number(team.credits ?? 0);

    if (
      this._lastSimRef !== sim ||
      this._lastVtxTeam !== playerTeam ||
      this._lastSimTime == null ||
      now < this._lastSimTime - 1
    ) {
      this._lastSimRef = sim;
      this._lastVtxTeam = playerTeam;
      this._lastSimTime = now;
      this._vtxWindowStart = now;
      this._lastCredits = sample;
      this._vtxEvents.length = 0;
    } else if (now > this._lastSimTime && this._lastCredits != null) {
      const delta = sample - this._lastCredits;
      // stats.earned records exact gross VTX earned (unaffected by spending or overflow smelting);
      // fallback credits tracking uses a high spike guard so boosted/Voltaic/Starfire unloads count.
      if (delta > 0.01 && (hasEarnedStat || delta < 2500)) {
        this._vtxEvents.push({ t: now, amount: delta });
      }
      this._lastCredits = sample;
      this._lastSimTime = now;
    } else {
      this._lastCredits = sample;
    }

    const windowSec = 25;
    while (this._vtxEvents.length > 0 && now - this._vtxEvents[0].t > windowSec) {
      this._vtxEvents.shift();
    }

    const liveProcessPerMin = (Number(team.vtxProcessRate ?? 0) + Number(team.vtxRelayIncome ?? 0)) * 60;
    let windowSum = 0;
    for (const ev of this._vtxEvents) windowSum += ev.amount;
    const elapsed = now - this._vtxWindowStart;
    if (this._vtxEvents.length > 0 && now > 2 && (this._vtxEvents.length >= 2 || elapsed >= 15)) {
      const span = clamp(elapsed, 5, windowSec);
      const windowRate = (windowSum / span) * 60;
      if (liveProcessPerMin > 0.5) {
        return liveProcessPerMin * 0.65 + windowRate * 0.35;
      }
      return windowRate;
    }

    if (liveProcessPerMin > 0.5) {
      return liveProcessPerMin;
    }

    // Immediate baseline from relays + active friendly harvesters before first harvest cycle completes
    const relayPerMin = Number(team.vtxRelayIncome ?? 0) * 60;
    let harvCount = 0;
    for (const u of sim.units || []) {
      if (u && !u.dead && u.hp > 0 && u.team === playerTeam && u.type === 'harvester') harvCount++;
    }
    return relayPerMin + harvCount * 220;
  }

  /** BUY 100: `buy_alloy` takes the VTX to spend, so send the shown price of 100 Alloy. */
  _buyHundredAlloy(): void {
    if (this._buyCost100 != null) this.cb.onTradeMarket?.('buy_alloy', this._buyCost100);
  }

  _updateEconomyAndMarket(sim: AnyRecord, team: AnyRecord, strat: AnyRecord | null, summary: AnyRecord | null): void {
    if (!this.marketBarEl) return;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const rosterView = getCampaignHudRosterView(
      sim as unknown as CampaignRosterSimLike,
      playerTeam,
      team.faction || team.factionId
    );
    if (rosterView.restricted && !rosterView.showMarketBar) {
      this._setHidden('marketBarHide', this.marketBarEl, true);
      return;
    }
    if (this._domCache.marketBarHide === true) {
      this._setHidden('marketBarHide', this.marketBarEl, false);
    }

    const vtxPerMin = this._estimateVtxPerMin(sim, team, summary);
    const alloyNetPerSec =
      summary?.alloyPerMin != null
        ? Number(summary.alloyPerMin) / 60
        : Number(team.alloyIncome ?? 0) - Number(team.alloyDrain ?? 0);
    const alloyPerMin = alloyNetPerSec * 60;

    this._setText('vtxRate', this.vtxRateEl, formatRatePerMin(vtxPerMin));
    this._setText('alloyRate', this.alloyRateEl, formatRatePerMin(alloyPerMin));
    // The ribbon's #ribbon-vtx-rate has one writer, HUDController, which reads this figure (#131).
    this.lastVtxPerMin = vtxPerMin;
    const alloyCard = this.marketBarEl.querySelector<HTMLElement>('#hudv2-alloy-rate-card');
    this._setClass('alloyRateCls', alloyCard, `hudv2-rate-pill alloy${alloyPerMin < -0.5 ? ' is-negative' : ''}`);

    const credits = Math.floor(Number(team.credits ?? 0));
    const alloy = Math.floor(Number(team.alloy ?? 0));
    const alloyCap = Math.max(1, Math.floor(Number(team.alloyStorageCap ?? 600)));
    this._setText('mktVtxBal', this.vtxBalEl, formatInteger(credits));
    this._setText('mktAlloyBal', this.alloyBalEl, `${alloy}/${alloyCap}`);

    const rawPrice = Number(strat?.marketPrice ?? summary?.marketPrice ?? 320);
    const cost100 = rawPrice > 0 && rawPrice < 40 ? Math.round(rawPrice * 100) : Math.max(50, Math.round(rawPrice));
    // The exchange pays the same price per 100 Alloy that it charges.
    const sell100 = cost100;
    this._buyCost100 = cost100;

    this._setText('mktVal', this.marketPriceEl, `100A : ${cost100}V`);

    if (this.marketTrendEl) {
      let trend = 'flat';
      let glyph = '—';
      if (this._lastMarketPrice != null && Math.abs(cost100 - this._lastMarketPrice) >= 2) {
        trend = cost100 > this._lastMarketPrice ? 'up' : 'down';
        glyph = trend === 'up' ? `▲ +${cost100 - this._lastMarketPrice}` : `▼ ${cost100 - this._lastMarketPrice}`;
      }
      this._lastMarketPrice = cost100;
      this._setText('mktTrend', this.marketTrendEl, glyph);
      this._setClass('mktTrendCls', this.marketTrendEl, `nm hudv2-market-trend ${trend}`);
    }

    const buyDisabled = credits < cost100;
    const sellDisabled = alloy < 100;
    this._setDisabled('buyDis', this.btnBuyAlloy, buyDisabled);
    this._setDisabled('sellDis', this.btnSellAlloy, sellDisabled);
    this._setClass('buyBtnCls', this.btnBuyAlloy, `bt hudv2-mkt-btn buy${buyDisabled ? ' lk' : ''}`);
    this._setClass('sellBtnCls', this.btnSellAlloy, `bt hudv2-mkt-btn sell${sellDisabled ? ' lk' : ''}`);
    this._setText('buySubTxt', this.buySubEl, `-${cost100} VTX`);
    this._setText('sellSubTxt', this.sellSubEl, `+${sell100} VTX`);
    this._setTitle(
      'buyTip',
      this.btnBuyAlloy,
      t('uiHud.market.buy100Tip', { cost: cost100 }, `Buy 100 Alloy for ${cost100} VTX`)
    );
    this._setTitle(
      'sellTip',
      this.btnSellAlloy,
      t('uiHud.market.sell100Tip', { gain: sell100 }, `Sell 100 Alloy for ~${sell100} VTX`)
    );
  }

  _updateDirectivesAndDoctrines(
    sim: AnyRecord,
    playerTeam: number,
    team: AnyRecord,
    strat: AnyRecord | null,
    summary: AnyRecord | null
  ): void {
    if (!this.commandBarEl) return;
    if (playerTeam < 0) {
      this._setHidden('cmdBarHide', this.commandBarEl, true);
      if (this._domCache.hasCmdBar !== false) {
        this._domCache.hasCmdBar = false;
        if (typeof document !== 'undefined') {
          document.body?.classList?.toggle?.('has-command-bar', false);
        }
      }
      return;
    }

    const teamDir =
      summary?.directive ||
      (typeof strat?.getDirectiveBonuses === 'function' ? strat.getDirectiveBonuses(playerTeam) : null) ||
      strat?.directives?.[playerTeam] ||
      team.directives ||
      {};
    const activeId: string | null = teamDir?.activeId ?? null;
    const activeLeft = Math.max(0, Number(teamDir?.activeTimer ?? 0));
    const cdLeft = Math.max(0, Number(teamDir?.cooldownTimer ?? 0));
    this._lastDirState = { activeId, activeTimer: activeLeft, cooldownTimer: cdLeft };

    const faction = team.faction || team.factionId || 'ironbloom';
    const rosterView = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, faction);
    const rawUnlocked =
      (Array.isArray(summary?.unlockedDirectives) ? summary.unlockedDirectives : null) ??
      (typeof strat?.getUnlockedDirectives === 'function' ? strat.getUnlockedDirectives(playerTeam) : null);
    const unlockedSet = new Set<string>();
    if (Array.isArray(rawUnlocked)) {
      for (const id of rawUnlocked) unlockedSet.add(String(id));
    } else {
      const research = team.research;
      const hasResearch = (req: string): boolean => {
        if (!research) return false;
        if (research instanceof Set) return research.has(req);
        if (Array.isArray(research)) return research.includes(req);
        return Boolean(research[req]);
      };
      for (const meta of DIRECTIVES_META) {
        if (hasResearch(meta.requiredResearch)) unlockedSet.add(meta.id);
      }
    }
    if (rosterView.restricted) {
      for (const id of [...unlockedSet]) {
        if (!rosterView.allowedDirectives.includes(id)) unlockedSet.delete(id);
      }
    }

    const anyEdictUnlocked = unlockedSet.size > 0;
    this._setHidden('dirRowHide', this.directivesRowEl, !anyEdictUnlocked);

    const hasActiveEdict = Boolean(activeId && activeLeft > 0.05);
    const onGlobalCooldown = !hasActiveEdict && cdLeft > 0.05;

    if (this.edictStatusEl) {
      if (!anyEdictUnlocked || (!hasActiveEdict && !onGlobalCooldown)) {
        this._setHidden('dirStatHide', this.edictStatusEl, true);
      } else if (hasActiveEdict) {
        this._setHidden('dirStatHide', this.edictStatusEl, false);
        this._setClass('dirStatCls', this.edictStatusEl, 'hudv2-edict-status is-active');
        this._setText(
          'dirStatTxt',
          this.edictStatusEl,
          t(
            'uiHud.edict.statusRunning',
            { time: _formatClockSec(activeLeft) },
            `RUNNING · ${_formatClockSec(activeLeft)}`
          )
        );
      } else {
        this._setHidden('dirStatHide', this.edictStatusEl, false);
        this._setClass('dirStatCls', this.edictStatusEl, 'hudv2-edict-status is-cooldown');
        this._setText(
          'dirStatTxt',
          this.edictStatusEl,
          t('uiHud.edict.cdShort', { time: _formatClockSec(cdLeft) }, `CD ${_formatClockSec(cdLeft)}`)
        );
      }
    }

    this._activeFaction = team.faction || team.factionId || this._activeFaction || 'ironbloom';
    const fac = this._activeFaction;
    const techShort = getDefShort(BUILDINGS.tech, fac).toUpperCase();
    const docKickerEl = this.doctrineStripEl?.querySelector?.<HTMLElement>('.hudv2-doctrine-kicker');
    if (docKickerEl) {
      this._setText(
        'docKickerTxt',
        docKickerEl,
        t('uiHud.doctrine.kicker', { tech: techShort }, `${techShort} DOCTRINE`)
      );
    }

    for (const meta of DIRECTIVES_META) {
      const refs = this.directiveButtons.get(meta.id);
      if (!refs) continue;
      const unlocked = unlockedSet.has(meta.id);
      this._setHidden(`dirBtnHide_${meta.id}`, refs.btn, !unlocked);
      if (!unlocked) continue;
      const dirLore = getDirectiveText(meta.id, fac);
      const nameSpan = refs.btn?.querySelector?.<HTMLElement>('.hudv2-directive-name');
      if (nameSpan) {
        this._setText(`dirBtnName_${meta.id}`, nameSpan, dirLore.short);
      }

      const isThisActive = hasActiveEdict && activeId === meta.id;
      const isBusy = hasActiveEdict && activeId !== meta.id;
      const isCooldown = !hasActiveEdict && cdLeft > 0.05;

      let cls = 'comic-btn hudv2-directive-btn ';
      let timerTxt = t('uiHud.edict.ready', undefined, 'READY');
      let fillPct = '0%';
      if (isThisActive) {
        cls += 'is-active';
        timerTxt = t(
          'uiHud.edict.timerActive',
          { time: _formatClockSec(activeLeft) },
          `ACTIVE ${_formatClockSec(activeLeft)}`
        );
        fillPct = `${(clamp(activeLeft / Math.max(1, meta.duration), 0, 1) * 100).toFixed(1)}%`;
      } else if (isBusy) {
        cls += 'is-busy';
        timerTxt = t('uiHud.edict.cdShort', { time: _formatClockSec(cdLeft) }, `CD ${_formatClockSec(cdLeft)}`);
        fillPct = `${(clamp(1 - cdLeft / Math.max(1, meta.cooldown), 0, 1) * 100).toFixed(1)}%`;
      } else if (isCooldown) {
        cls += 'is-cooldown';
        timerTxt = t('uiHud.edict.cdShort', { time: _formatClockSec(cdLeft) }, `CD ${_formatClockSec(cdLeft)}`);
        const rechargeWindow = Math.max(1, meta.cooldown - meta.duration);
        fillPct = `${(clamp(1 - cdLeft / rechargeWindow, 0, 1) * 100).toFixed(1)}%`;
      } else {
        cls += 'is-ready';
      }

      this._setClass(`dirCls_${meta.id}`, refs.btn, cls);
      this._setText(`dirTxt_${meta.id}`, refs.timerEl, timerTxt);
      this._setStyleWidth(`dirFill_${meta.id}`, refs.fillEl, fillPct);
      // Never set native btn.disabled = true so hover/interestfor tooltips stay inspectable during active/cooldown.
      this._setAttr(`dirAriaDis_${meta.id}`, refs.btn, 'aria-disabled', isThisActive || isBusy || isCooldown);
    }

    // Branching Doctrines (unlocked once Tech Lab is online)
    const techOnline = Boolean(
      summary?.techLabOnline ??
      summary?.canChooseDoctrine ??
      (sim.buildings || []).some(
        (b: AnyRecord) =>
          b &&
          !b.dead &&
          b.hp > 0 &&
          b.team === playerTeam &&
          b.type === 'tech' &&
          (b.buildProgress === undefined || b.buildProgress >= 1)
      )
    );
    const sumDoc = summary?.doctrine;
    const chosenDoctrine =
      (typeof sumDoc === 'string' ? sumDoc : sumDoc?.doctrineId || sumDoc?.id || null) ??
      strat?.doctrines?.[playerTeam] ??
      team.doctrine ??
      null;
    const rawAvailable =
      summary?.availableDoctrines ||
      strat?.getAvailableDoctrines?.(playerTeam) ||
      DOCTRINE_BRANCHES[faction] ||
      DOCTRINE_BRANCHES.ironbloom;
    const available =
      rosterView.restricted && Array.isArray(rawAvailable)
        ? rawAvailable.filter((d: DoctrineChoiceMeta) =>
            rosterView.allowedDoctrines.includes(canonicalizeCampaignDoctrineId(d.id))
          )
        : rawAvailable;

    let showDoctrineStrip = false;
    let showDoctrineBadge = false;
    if (chosenDoctrine) {
      const chosenObj =
        (sumDoc && typeof sumDoc === 'object' && (sumDoc.doctrineId || sumDoc.id) ? sumDoc : null) ||
        (Array.isArray(available) ? available.find((d) => d.id === chosenDoctrine) : null) ||
        Object.values(DOCTRINE_BRANCHES)
          .flat()
          .find((d) => d.id === chosenDoctrine);
      const docIdStr = String(chosenDoctrine);
      const canonicalDoc = (DOCTRINES as Record<string, { name?: string; desc?: string } | undefined>)[docIdStr];
      const fallbackShort =
        chosenObj?.short || chosenObj?.name || canonicalDoc?.name || docIdStr.toUpperCase().replace(/_/g, ' ');
      const label = chosenObj?.short
        ? t(`uiHud.doctrine.short.${docIdStr}`, undefined, chosenObj.short)
        : t(`lore.doctrine.${docIdStr}.name`, undefined, fallbackShort);
      const fallbackTip =
        canonicalDoc?.desc ||
        chosenObj?.desc ||
        chosenObj?.tip ||
        t('uiHud.doctrine.activeBranchFallback', undefined, 'Active Branching Doctrine');
      const tip = t(`lore.doctrine.${docIdStr}.desc`, undefined, fallbackTip);
      this._lastChosenDoctrineMeta = { id: docIdStr, label, tip };
      showDoctrineBadge = true;
      this._setHidden('docStripHide', this.doctrineStripEl, true);
      this._setHidden('docBadgeHide', this.doctrineBadgeEl, false);
      this._setText('docBadgeTxt', this.doctrineBadgeEl, t('uiHud.doctrine.badge', { label }, `DOCTRINE: ${label}`));
    } else if (techOnline && Array.isArray(available) && available.length > 0) {
      showDoctrineStrip = true;
      this._setHidden('docBadgeHide', this.doctrineBadgeEl, true);
      this._setHidden('docStripHide', this.doctrineStripEl, false);
      const key = `${faction}:${available.map((d) => d.id).join('|')}`;
      if (this._domCache.docChoicesKey !== key && this.doctrineChoicesEl) {
        const choicesEl = this.doctrineChoicesEl;
        this._domCache.docChoicesKey = key;
        for (const cleanup of this._doctrineTooltipCleanups) cleanup();
        this._doctrineTooltipCleanups = [];
        choicesEl.replaceChildren();
        const techName = getDefName(BUILDINGS.tech, faction);
        available.forEach((doc: DoctrineChoiceMeta, idx: number) => {
          const canonicalDoc = (DOCTRINES as Record<string, { name?: string; desc?: string } | undefined>)[doc.id];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `comic-btn hudv2-doctrine-btn ${idx % 2 === 0 ? 'branch-a' : 'branch-b'}`;
          btn.dataset.doctrine = doc.id;
          const btnShort = doc.short
            ? t(`uiHud.doctrine.short.${doc.id}`, undefined, doc.short)
            : t(`lore.doctrine.${doc.id}.name`, undefined, doc.name || canonicalDoc?.name || doc.id.toUpperCase());
          btn.textContent = btnShort;
          const fallbackDocTip =
            canonicalDoc?.desc ||
            doc.desc ||
            doc.tip ||
            t('uiHud.doctrine.permSpec', { tech: techName }, `Permanent ${techName} specialization.`);
          const docTip = t(`lore.doctrine.${doc.id}.desc`, undefined, fallbackDocTip);
          const docFullName = t(
            `lore.doctrine.${doc.id}.name`,
            undefined,
            doc.name || canonicalDoc?.name || doc.short || doc.id.toUpperCase()
          );
          btn.title = docTip;
          btn.addEventListener('click', () => {
            this.cb.onUiClick?.();
            this.cb.onChooseDoctrine?.(doc.id);
          });
          if (this.infoCardEl) {
            const cleanup = attachFallbackTooltip(
              btn,
              this.infoCardEl,
              () => {
                this._renderDoctrineTooltip(
                  docFullName,
                  idx % 2 === 0
                    ? t('uiHud.doctrine.branchA', undefined, 'BRANCH A')
                    : t('uiHud.doctrine.branchB', undefined, 'BRANCH B'),
                  docTip,
                  t(
                    'uiHud.doctrine.clickToLock',
                    { tech: techName },
                    `Click to lock in this ${techName} doctrine (mutually exclusive for this match).`
                  )
                );
              },
              { placement: 'left', gap: 10 }
            );
            this._doctrineTooltipCleanups.push(cleanup);
          }
          choicesEl.appendChild(btn);
        });
      }
    } else {
      this._setHidden('docStripHide', this.doctrineStripEl, true);
      this._setHidden('docBadgeHide', this.doctrineBadgeEl, true);
    }

    const commandBarVisible = anyEdictUnlocked || showDoctrineStrip || showDoctrineBadge;
    this._setHidden('cmdBarHide', this.commandBarEl, !commandBarVisible);
    if (this._domCache.hasCmdBar !== commandBarVisible) {
      this._domCache.hasCmdBar = commandBarVisible;
      if (typeof document !== 'undefined') {
        document.body?.classList?.toggle?.('has-command-bar', commandBarVisible);
      }
    }
  }

  _updateSquadTabs(sim: AnyRecord, playerTeam: number, uiState: AnyRecord = {}): void {
    if (!this.squadTabsEl) return;

    const aliveIds = new Set<number>();
    for (const u of sim.units || []) {
      if (u && !u.dead && u.hp > 0 && u.team === playerTeam) aliveIds.add(u.id);
    }
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) aliveIds.add(b.id);
    }

    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const groupIds: Record<number, number[]> = { 1: [], 2: [], 3: [], 4: [], 5: [] };

    const rawGroups = uiState.controlGroups || uiState.groups || null;
    if (rawGroups) {
      for (const n of [1, 2, 3, 4, 5]) {
        const list = rawGroups instanceof Map ? rawGroups.get(n) : rawGroups[n] || rawGroups[String(n)];
        if (!list) continue;
        for (const id of list) {
          if (aliveIds.has(id)) {
            counts[n]++;
            groupIds[n].push(id);
          }
        }
      }
    } else if (uiState.unitToGroup instanceof Map) {
      for (const [id, num] of uiState.unitToGroup.entries()) {
        if (counts[num] !== undefined && aliveIds.has(id)) {
          counts[num]++;
          groupIds[num].push(id);
        }
      }
    }

    const selectedSet = new Set(Array.isArray(uiState.selectedIds) ? uiState.selectedIds : []);
    for (const item of this.squadButtons) {
      const cnt = counts[item.num] || 0;
      const isSelected = cnt > 0 && selectedSet.size > 0 && groupIds[item.num].some((id) => selectedSet.has(id));
      this._setText(`sqCnt_${item.num}`, item.countEl, String(cnt));
      this._setClass(
        `sqCls_${item.num}`,
        item.btn,
        `bt nm hudv2-squad-tab${cnt === 0 ? ' lk is-empty' : ''}${isSelected ? ' on is-active' : ''}`
      );
    }
  }

  _updateDiplomacyDrawer(
    sim: AnyRecord,
    playerTeam: number,
    team: AnyRecord,
    strat: AnyRecord | null,
    summary: AnyRecord | null,
    uiState: AnyRecord = {}
  ): void {
    if (!this.diplomacyEl) return;

    const teams: AnyRecord[] = Array.isArray(sim.teams) ? sim.teams : [];
    const isObserver =
      playerTeam < 0 || Boolean(uiState.isObserver || uiState.readOnly || uiState.observerPovTeam != null);
    // Diplomacy is between human players only: hidden for observers, and shown only when the
    // match rule is on, there are 3+ teams and at least two of them are human.
    const others = teams.filter((t, idx) => t && t.isHuman && (t.id ?? idx) !== playerTeam);
    const hideDrawer = isObserver || !team?.isHuman || !isDiplomacyAvailable(sim) || others.length === 0;
    this._setHidden('diploDrawerHide', this.diplomacyEl, hideDrawer);
    if (hideDrawer) return;

    const totalPlayers = others.length + 1;
    this._setText('diploCount', this.diploCountEl, `${totalPlayers}P`);
    this._setText('diploBodyCount', this.diploBodyCountEl, `${totalPlayers}P`);
    const selfFac = team.faction
      ? getLocalizedFactionShort(String(team.faction)).toUpperCase()
      : t('uiHud.diplo.commandFallback', undefined, 'COMMAND');
    this._setText(
      'diploSelfName',
      this.diploSelfNameEl,
      t('uiHud.diplo.selfLabel', { n: playerTeam + 1, faction: selfFac }, `P${playerTeam + 1} ${selfFac} · YOU`)
    );

    const bountiesMap = summary?.bounties || strat?.bounties || {};
    let totalBounty = 0;
    for (const tm of others) {
      const tid = tm.id ?? teams.indexOf(tm);
      totalBounty += Math.max(0, Number(bountiesMap?.[tid] ?? tm.bounty ?? 0));
    }
    this._setHidden('diploBountyHide', this.diploBountyPillEl, totalBounty <= 0);
    const totalBountyText = t(
      'uiHud.diplo.bountyAmount',
      { amount: `$${Math.round(totalBounty)}` },
      `$${Math.round(totalBounty)} BOUNTY`
    );
    if (totalBounty > 0) {
      this._setText('diploBountyTxt', this.diploBountyPillEl, totalBountyText);
    }
    this._setText('diploBountyHead', this.diploBountyHeadEl, totalBountyText);

    const teamKey = others.map((tm, idx) => `${tm.id ?? idx}:${tm.faction || ''}`).join('|');
    if (teamKey !== this._lastDiploTeamKey && this.diploListEl) {
      this._lastDiploTeamKey = teamKey;
      this._diploRowMap.clear();
      this.diploListEl.replaceChildren();

      for (const other of others) {
        const targetId = other.id ?? teams.indexOf(other);
        const row = document.createElement('div');
        row.className = 'hudv2-diplo-row';
        row.dataset.team = String(targetId);

        const factionLabel = other.faction
          ? getLocalizedFactionShort(String(other.faction)).toUpperCase()
          : t('uiHud.diplo.commandFallback', undefined, 'COMMAND');
        const roleLabel = other.isHuman
          ? t('uiHud.diplo.roleHuman', undefined, 'HUMAN')
          : t('uiHud.diplo.roleAi', undefined, 'AI');
        const swatchHex = _teamColorHex(sim, targetId);

        row.innerHTML = `
          <div class="hudv2-diplo-row-top">
            <span class="hudv2-diplo-cmdr">
              <span class="hudv2-diplo-swatch" style="background:${swatchHex};"></span>
              <span class="hudv2-diplo-name"></span>
            </span>
            <span class="hudv2-diplo-bounty-badge" hidden>$0</span>
          </div>
          <div class="hudv2-diplo-controls">
            <div class="seg-group hudv2-stance-pills" role="group" aria-label="${t('uiHud.diplo.stanceAria', { n: targetId + 1 }, `Stance vs P${targetId + 1}`)}">
              <button type="button" class="bt hudv2-stance-btn" data-stance="war">${t('uiHud.diplo.stanceWar', undefined, 'WAR')}</button>
              <button type="button" class="bt hudv2-stance-btn" data-stance="truce">${t('uiHud.diplo.stanceTruce', undefined, 'TRUCE')}</button>
              <button type="button" class="bt hudv2-stance-btn" data-stance="ally">${t('uiHud.diplo.stanceAlly', undefined, 'ALLY')}</button>
            </div>
            <button type="button" class="bt hudv2-bounty-btn">${t('uiHud.diplo.postBountyBtn', { amount: '$300' }, '+BOUNTY $300')}</button>
          </div>
        `;
        // Team faction strings can arrive from the network or a replay file: set them as text.
        const nameEl = row.querySelector<HTMLElement>('.hudv2-diplo-name');
        if (nameEl) nameEl.textContent = `P${Number(targetId) + 1} ${factionLabel} · ${roleLabel}`;

        const stanceBtns = Array.from(row.querySelectorAll<HTMLButtonElement>('.hudv2-stance-btn'));
        for (const sb of stanceBtns) {
          sb.addEventListener('click', () => {
            this.cb.onUiClick?.();
            this.cb.onSetDiplomacy?.(targetId, sb.dataset.stance || 'war');
          });
        }
        const bountyBtn = row.querySelector<HTMLButtonElement>('.hudv2-bounty-btn');
        bountyBtn?.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this.cb.onPostBounty?.(targetId, 300);
        });

        this._diploRowMap.set(targetId, {
          row,
          bountyBadge: row.querySelector('.hudv2-diplo-bounty-badge'),
          stanceBtns,
          bountyBtn,
        });
        this.diploListEl.appendChild(row);
      }
    }

    const playerCredits = Number(team.credits ?? 0);
    for (const other of others) {
      const targetId = other.id ?? teams.indexOf(other);
      const refs = this._diploRowMap.get(targetId);
      if (!refs) continue;
      const defeated = Boolean(other.defeated || other.surrendered);
      this._setClass(`diploRowCls_${targetId}`, refs.row, `hudv2-diplo-row${defeated ? ' is-defeated' : ''}`);

      // The stance map is keyed by team pair ("0:3"), so read it through getDiplomacy: a truce must
      // show as TRUCE, not fall through to the ally/enemy fallback below and show as ALLY.
      const pairKey = playerTeam < targetId ? `${playerTeam}:${targetId}` : `${targetId}:${playerTeam}`;
      const rawStance =
        strat?.getDiplomacy?.(playerTeam, targetId) ??
        summary?.diplomacy?.[pairKey]?.stance ??
        (typeof sim.isEnemyTeam === 'function'
          ? sim.isEnemyTeam(playerTeam, targetId)
            ? 'war'
            : 'ally'
          : team.allianceTeam != null && team.allianceTeam === other.allianceTeam
            ? 'ally'
            : 'war');
      const stance = _normalizeStance(rawStance);

      for (const sb of refs.stanceBtns) {
        const s = sb.dataset.stance;
        const active = s === stance;
        this._setClass(`diploStCls_${targetId}_${s}`, sb, `bt hudv2-stance-btn${active ? ' is-active on' : ''}`);
        this._setDisabled(`diploStDis_${targetId}_${s}`, sb, defeated);
      }

      const bounty = Math.max(0, Number(bountiesMap?.[targetId] ?? other.bounty ?? 0));
      this._setHidden(`diploBntHide_${targetId}`, refs.bountyBadge, bounty <= 0);
      if (bounty > 0) {
        this._setText(
          `diploBntTxt_${targetId}`,
          refs.bountyBadge,
          t('uiHud.diplo.bountyAmount', { amount: `$${Math.round(bounty)}` }, `$${Math.round(bounty)} BOUNTY`)
        );
      }
      this._setDisabled(`diploBntDis_${targetId}`, refs.bountyBtn, defeated || playerCredits < 300);
    }
  }

  /**
   * Computes Wave 2 Strategy / Sleeper contextual inspector badges and action buttons
   * (`SLEEPER: SPRING`, `COMPOUND LOCKDOWN`, `ADVANCE WONDER`, `SABOTAGE`)
   * in the same `{ badges, actions, hint }` format as `ExpansionHud.getInspectorExtras`.
   */
  getStrategyInspectorExtras(
    sim: (SimulationLike & AnyRecord) | null | undefined,
    uiState: AnyRecord = {}
  ): InspectorExtras {
    return buildInspectorExtras(
      sim,
      uiState,
      ({ sim, badges, actions, playerTeam, selectedUnits, selectedBuildings }) => {
        let hint: string | null = null;

        const strat = sim.strategy || sim.strategySystem || null;
        const sleeperSys = sim.sleepers || sim.sleeperSystem || null;

        const playerFaction = sim.teams?.[playerTeam]?.faction || this._activeFaction || 'ironbloom';
        const sleeperName = getDefName(BUILDINGS.sleeper, playerFaction);
        const sleeperShort = getDefShort(BUILDINGS.sleeper, playerFaction).toUpperCase();
        const wonderName = getDefName(BUILDINGS.wonder, playerFaction);
        const wonderShort = getDefShort(BUILDINGS.wonder, playerFaction).toUpperCase();

        // 1. SLEEPER: SPRING (owned sleeper building or ambush pod)
        const selectedSleepers = selectedBuildings.filter(
          (b) => b.team === playerTeam && (b.type === 'sleeper' || b.isSleeper)
        );
        if (selectedSleepers.length > 0) {
          const sleeperIds = selectedSleepers.map((b) => b.id);
          const primary = selectedSleepers[0];
          const sState = sleeperSys?.getSleeperState?.(primary.id) || primary;
          const rawState = String(
            sState.state || (sState.sprung ? 'sprung' : sState.stealthed ? 'armed' : 'charging')
          ).toLowerCase();
          const stateName = t(`uiHud.strategy.sleeperState.${rawState}`, undefined, rawState.toUpperCase());
          const battery = sState.battery != null ? ` ${Math.round(sState.battery)}%` : '';
          badges.push({
            id: 'sleeper-status',
            label: `${sleeperShort}: ${stateName}${battery}`,
            className: 'badge badge-sleeper',
            tone: 'orchid',
            title: t('uiHud.strategy.sleeperStateTip', { name: sleeperName }, `${sleeperName} stealth & battery state`),
          });
          if (rawState !== 'sprung') {
            actions.push({
              id: 'sleeper-spring',
              label: t('uiHud.strategy.sleeperSpring', { name: sleeperShort }, `${sleeperShort}: SPRING`),
              keyHint: formatKeyCodeLabel(this._keybinds.springSleeper),
              className: 'comic-btn cmd-btn hudv2-action hudv2-sleeper-spring',
              tone: 'orchid',
              title: t(
                'uiHud.strategy.sleeperSpringTip',
                { name: sleeperName },
                `Manually detonate ${sleeperName} to release micro-drones & EMP pulse`
              ),
              disabled: false,
              payload: { sleeperId: primary.id, sleeperIds },
              onClick: () => this.cb.onSpringSleeper?.(primary.id, sleeperIds),
            });
            hint = t(
              'uiHud.strategy.sleeperHint',
              undefined,
              'Armed stealth ambush: springs when an enemy comes close or on command.'
            );
          }
        }

        // 2. COMPOUND LOCKDOWN (owned finished buildings)
        const ownFinishedBuildings = selectedBuildings.filter(
          (b) => b.team === playerTeam && b.type !== 'wall' && (b.buildProgress === undefined || b.buildProgress >= 1)
        );
        if (ownFinishedBuildings.length > 0) {
          const primary = ownFinishedBuildings[0];
          const buildingIds = ownFinishedBuildings.map((b) => b.id);
          const lockTimer = Math.max(0, Number(primary.lockdownTimer ?? strat?.getLockdownTimer?.(primary.id) ?? 0));
          const lockCd = Math.max(0, Number(primary.lockdownCooldown ?? strat?.getLockdownCooldown?.(primary.id) ?? 0));
          const isLocked = Boolean(primary.lockedDown || lockTimer > 0.05);
          if (isLocked) {
            badges.push({
              id: 'compound-lockdown-active',
              label: t(
                'uiHud.strategy.lockdownBadge',
                { sec: Math.ceil(lockTimer) },
                `LOCKDOWN ${Math.ceil(lockTimer)}s`
              ),
              className: 'badge badge-lockdown',
              tone: 'amber',
              title: t(
                'uiHud.strategy.lockdownBadgeTip',
                undefined,
                '+60% Armor Damage Reduction active (production paused)'
              ),
            });
          }
          actions.push({
            id: 'compound-lockdown',
            label: isLocked
              ? t('uiHud.strategy.lockdownActive', undefined, 'LOCKDOWN ACTIVE')
              : t('uiHud.strategy.compoundLockdown', undefined, 'COMPOUND LOCKDOWN'),
            keyHint: formatKeyCodeLabel(this._keybinds.compoundLockdown),
            className: 'comic-btn cmd-btn hudv2-action hudv2-lockdown',
            tone: 'amber',
            title: t(
              'uiHud.strategy.compoundLockdownTip',
              undefined,
              'Fortify structure (+60% armor DR for 12s, pauses training)'
            ),
            disabled: isLocked || lockCd > 0.05,
            payload: { buildingId: primary.id, buildingIds },
            onClick: () => this.cb.onTriggerLockdown?.(primary.id, buildingIds),
          });
        }

        // 3. ADVANCE WONDER (owned finished wonder)
        const selectedWonder = ownFinishedBuildings.find((b) => b.type === 'wonder') || null;
        if (selectedWonder) {
          const stage = clamp(Number(selectedWonder.wonderStage ?? selectedWonder.stage ?? 1), 1, 3);
          badges.push({
            id: 'wonder-stage',
            label: t(
              'uiHud.strategy.wonderStageBadge',
              { name: wonderShort, stage },
              `${wonderShort} STAGE ${stage}/3`
            ),
            className: 'badge badge-wonder',
            tone: 'cyan',
            title:
              stage >= 3
                ? t(
                    'uiHud.strategy.wonderFinalTip',
                    { name: wonderName },
                    `${wonderName} Final Stage Online — Wonder Ascendance Active`
                  )
                : t(
                    'uiHud.strategy.wonderAdvanceStageTip',
                    { name: wonderName },
                    `Advance ${wonderName} toward Stage 3 Ascendance Victory`
                  ),
          });
          if (stage < 3) {
            const wonderId = selectedWonder.id;
            // Each stage is bought here: show the price, and say what is missing when it can't be paid.
            const cost = getWonderStageCost(sim as Parameters<typeof getWonderStageCost>[0], playerTeam);
            const vtx = Math.round(cost.vtx);
            const alloy = Math.round(cost.alloy);
            const team = sim.teams?.[playerTeam];
            const haveVtx = Math.floor(Number(team?.credits ?? 0));
            const haveAlloy = Math.floor(Number(team?.alloy ?? 0));
            const canAfford = haveVtx >= vtx && haveAlloy >= alloy;
            const price = t(
              'uiHud.strategy.wonderPrice',
              { vtx: formatCredits(vtx), alloy: formatInteger(alloy) },
              `${formatCredits(vtx)} + ${formatInteger(alloy)} Alloy`
            );
            const missing: string[] = [];
            if (haveVtx < vtx) missing.push(formatCredits(vtx - haveVtx));
            if (haveAlloy < alloy) {
              missing.push(
                t(
                  'uiHud.strategy.alloyAmount',
                  { alloy: formatInteger(alloy - haveAlloy) },
                  `${formatInteger(alloy - haveAlloy)} Alloy`
                )
              );
            }
            const missingText = formatList(missing, 'conjunction');
            actions.push({
              id: 'advance-wonder',
              label: t('uiHud.strategy.advanceWonder', { name: wonderShort }, `ADVANCE ${wonderShort}`),
              keyHint: formatKeyCodeLabel(this._keybinds.advanceWonder),
              className: 'comic-btn cmd-btn hudv2-action hudv2-wonder',
              tone: 'cyan',
              title: canAfford
                ? t(
                    'uiHud.strategy.advanceWonderCanAffordTip',
                    { price, name: wonderName, stage, nextStage: stage + 1 },
                    `Spend ${price} to raise ${wonderName} from Stage ${stage} to Stage ${stage + 1}`
                  )
                : t(
                    'uiHud.strategy.advanceWonderShortTip',
                    { nextStage: stage + 1, price, missing: missingText },
                    `Stage ${stage + 1} costs ${price}: ${missingText} short`
                  ),
              disabled: Boolean(selectedWonder.advancing) || !canAfford,
              payload: { buildingId: wonderId, stage, vtxCost: vtx, alloyCost: alloy },
              onClick: () => this.cb.onAdvanceWonder?.(wonderId),
            });
            hint = canAfford
              ? t(
                  'uiHud.strategy.wonderHintAfford',
                  { stage, nextStage: stage + 1, price },
                  `Stage ${stage} of 3. Stage ${stage + 1} costs ${price}. Stage 3 starts the victory countdown.`
                )
              : t(
                  'uiHud.strategy.wonderHintShort',
                  { stage, nextStage: stage + 1, price, missing: missingText },
                  `Stage ${stage} of 3. Stage ${stage + 1} costs ${price} (${missingText} short). Stage 3 starts the victory countdown.`
                );
          }
        }

        // 4. SABOTAGE (owned Sapper near enemy factory/tech/refinery/wonder)
        const ownSapper = selectedUnits.find((u) => u.team === playerTeam && (u.type === 'engineer' || u.isEngineer));
        if (ownSapper) {
          const sx = Number(ownSapper.wx ?? ownSapper.x ?? 0);
          const sz = Number(ownSapper.wz ?? ownSapper.z ?? 0);
          let targetFactory: AnyRecord | null = null;
          let bestDist = 18;
          for (const b of sim.buildings || []) {
            if (!b || b.dead || b.hp <= 0) continue;
            if (_isFriendlyTeam(sim, playerTeam, b.team)) continue;
            if (!SABOTAGE_TARGETS.has(b.type)) continue;
            if (uiState.selectedSabotageTargetId && b.id === uiState.selectedSabotageTargetId) {
              targetFactory = b;
              break;
            }
            const bx = Number(b.wx ?? b.x ?? 0);
            const bz = Number(b.wz ?? b.z ?? 0);
            const d = Math.hypot(bx - sx, bz - sz);
            if (d <= bestDist) {
              bestDist = d;
              targetFactory = b;
            }
          }
          if (targetFactory) {
            const sapperId = ownSapper.id;
            const buildingId = targetFactory.id;
            actions.push({
              id: 'sabotage-factory',
              label: t('uiHud.strategy.sabotage', undefined, 'SABOTAGE'),
              keyHint: formatKeyCodeLabel(this._keybinds.sabotageFactory),
              className: 'comic-btn cmd-btn hudv2-action hudv2-sabotage',
              tone: 'danger',
              title: t(
                'uiHud.strategy.sabotageTip',
                undefined,
                'Sabotage enemy production facility (stalls queues 15s & siphons credits)'
              ),
              disabled: false,
              payload: { sapperId, buildingId },
              onClick: () => this.cb.onSabotageFactory?.(sapperId, buildingId),
            });
          }
        }

        // 5. Helpful adjacency / shield badges on single building
        if (selectedBuildings.length === 1) {
          const b = selectedBuildings[0];
          const adj = strat?.getAdjacencyBonus?.(b);
          const speedBoost = Number(adj?.prodSpeedMult ?? b.adjProdMult ?? 1);
          if (speedBoost > 1.01) {
            const pct = Math.round((speedBoost - 1) * 100);
            badges.push({
              id: 'adjacency-bonus',
              label: t('uiHud.strategy.adjBadge', { pct }, `ADJ +${pct}%`),
              className: 'badge badge-adjacency',
              tone: 'viridian',
              title: t(
                'uiHud.strategy.adjBadgeTip',
                undefined,
                'Adjacency District Bonus from neighboring Power / Support structures'
              ),
            });
          }
          const maxShield = Number(b.maxShieldHp ?? 0);
          if (maxShield > 0) {
            const curShield = Math.max(0, Math.round(b.shieldHp ?? maxShield));
            const domeName = getDefName(
              BUILDINGS.aegis_dome,
              sim.teams?.[b.team ?? playerTeam]?.faction || playerFaction
            );
            badges.push({
              id: 'aegis-shield',
              label: t(
                'uiHud.strategy.shieldBadge',
                { cur: curShield, max: Math.round(maxShield) },
                `SHIELD ${curShield}/${Math.round(maxShield)}`
              ),
              className: 'badge badge-garrison',
              tone: 'cyan',
              title: t('uiHud.strategy.shieldBadgeTip', { name: domeName }, `${domeName} Shield Pool`),
            });
          }
        }

        return hint;
      }
    );
  }

  /** Resets transient HUD 2.0 toasts, drawers, and cached per-match state on match start/load. */
  resetForMatch(): void {
    for (const id of [...this._toastCards.keys()]) {
      this._dismissToast(id, true);
    }
    for (const timer of this._toastTimers) {
      clearTimeout(timer);
    }
    this._toastTimers.clear();
    this._toastCards.clear();
    this._toasts.length = 0;
    this.alertModel.clear();

    this._diplomacyOpen = false;
    this._setAttr('diploExp', this.diploToggleBtn, 'aria-expanded', false);
    this._setHidden('diploBodyHidden', this.diploBodyEl, true);
    this._setHidden('diploHide', this.diplomacyEl, true);
    this._diploRowMap.clear();
    this.diploListEl?.replaceChildren?.();

    this._lastDirState = { activeId: null, activeTimer: 0, cooldownTimer: 0 };
    this._lastChosenDoctrineMeta = null;
    this._marketOpen = false;
    this._domCache.docChoicesKey = null;
    this._domCache.hasCmdBar = false;
    _econLensKey = '';
    this._setHidden('cmdBarHide', this.commandBarEl, true);
    this._setHidden('dirRowHide', this.directivesRowEl, true);
    this._setHidden('docStripHide', this.doctrineStripEl, true);
    this._setHidden('docBadgeHide', this.doctrineBadgeEl, true);
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove?.('has-command-bar');
    }
    this._lastSimRef = null;
    this._lastSimTime = null;
    this._lastCredits = null;
    this._lastVtxTeam = null;
    this._vtxWindowStart = 0;
    this._lastMarketPrice = null;
    this._buyCost100 = null;
    this._vtxEvents.length = 0;
  }

  dispose(): void {
    for (const timer of this._toastTimers) {
      clearTimeout(timer);
    }
    this._toastTimers.clear();
    this._toastCards.clear();
    for (const cleanup of this._directiveTooltipCleanups) cleanup();
    this._directiveTooltipCleanups = [];
    for (const cleanup of this._doctrineTooltipCleanups) cleanup();
    this._doctrineTooltipCleanups = [];
    this._badgeTooltipCleanup?.();
    this._badgeTooltipCleanup = null;
  }
}
