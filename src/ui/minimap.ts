/**
 * Tactical Minimap Controller.
 * Renders terrain biomes, Vitrix crystal blooms, Fog of War shroud, team units/buildings,
 * alert ping rings, and live white camera frustum trapezoid.
 */
import { vortex, meteor, METEORS, fieldProgress } from '../game/sim/fieldDisasters.js';
import { influenceFieldRevision } from '../game/sim/textureChanges.js';
import type { GauntletCheckpoint, GauntletObjective, SimulationLike, WaveSurvivalSnapshot } from '../game/types.js';
import { traceOrderTicks } from './unitGlints.js';
import { satScanField } from '../engine/render/satScan.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp, unprojectRay, rayIntersectsPlane } from '../engine/math.js';
import { CRYSTAL_CONFIG, POWERS, UNITS } from '../game/config.js';
import { extractEntityWorldPos, resolveTacticalGauntletContext } from '../net/modeTelemetry.js';
import { getVisibleDoomsdayStrikes, type HudSimLike } from './hud.js';
import {
  PALETTE,
  getActiveColorblindMode,
  getSemanticPalette,
  getTeamColor,
  isSolarpunkMap,
  normalizeColorblindMode,
  type ColorblindMode,
} from '../assets/palette.js';
import { buildFilletedMaglevPath } from '../game/worldMechanics.js';
import { isNewSceneRuleItem } from '../game/expansionConfig.js';
import {
  buildingFootprintVisible,
  getRememberedBridge,
  getRememberedCache,
  getRememberedChoke,
  getRememberedCryoLeak,
  getRememberedEnemyBuildings,
  getRememberedGarrison,
  getRememberedGeoVent,
  getRememberedSacredSite,
  getRememberedSalvageNode,
  getRememberedTechLandmark,
  getRememberedTransformer,
  getRememberedVault,
  getRememberedWaystation,
} from '../game/fogMemory.js';
import { getStarshieldPositions } from '../game/sim/buildingsAndPowers.js';
import { regionStylesForMap, resolveRegionDistrictStyle } from '../game/map/mapThemes.js';
import { collectCampaignWorldMarkers } from '../game/campaign/runtime/fieldView.js';
import type { CampaignScenarioEngine } from '../game/campaign/runtime/scenarioEngine.js';
import type { CampaignGameMap } from '../game/map/campaign/types.js';
import {
  isEnemySleeperHiddenToViewer,
  isAlertForViewer,
  isEnemyUnitConcealedToViewer,
  isIonStormActive,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../game/visibilityHelpers.js';
import {
  formatBreachPortalTooltip,
  getSiegePortalList,
  isBreachPortalActive,
  isReducedMotionPreferred,
  renderMinimapLensOverlay,
  type ResolvedSiegePortal,
} from './hudV2.js';
import {
  formatGauntletCheckpointLabel,
  formatGauntletObjectiveLabel,
  formatGauntletSectorLabel,
} from '../i18n/simFormat.js';

export const DISTRICT_STYLE_HEX: readonly string[] = [
  '#ff2e9e', // 0: Neo-Tokyo Magenta
  '#ff7a2e', // 1: Brutalist Terracotta (kept out of the heat hue band, #80)
  '#33f58f', // 2: Bio-Corp Ceramic
  '#ff3847', // 3: Syndicate Crimson
  '#3899ff', // 4: Arcology Cobalt
  '#c2ff38', // 5: Acid Ochre Yard
  '#d452ff', // 6: Ultraviolet Market (kept out of the EMP hue band, #80)
  '#ffd147', // 7: Chalk Solar-Tech
  '#3ee0c2', // 8: Verdigris Foundry
  '#8c9ab0', // 9: Stealth Blacknet
  '#5c6166', // 10: Dead / Abandoned (DEAD_COLOR_STYLE)
  '#efc56a', // 11: Solarpunk Terracotta & Brass Ward (outside hazard hue bands, #80)
  '#5cc9b8', // 12: Solarpunk Travertine & Sage Ward (outside hazard hue bands, #80)
  '#e88c68', // 13: Solarpunk Cedar & Copper Ward (outside hazard hue bands, #80)
  '#52a8c8', // 14: Solarpunk Chalk & Ochre Ward (outside hazard hue bands, #80)
];

export const DISTRICT_STYLE_PRESETS: Readonly<Record<ColorblindMode, readonly string[]>> = Object.freeze({
  normal: DISTRICT_STYLE_HEX,
  deuteranopia: [
    '#56b4e9', // 0: Sky
    '#e69f00', // 1: Amber
    '#0072b2', // 2: Cobalt
    '#d55e00', // 3: Vermilion
    '#f0e442', // 4: Yellow
    '#cc79a7', // 5: Orchid
    '#ffffff', // 6: Chalk
    '#7ec8f2', // 7: Pale Sky
    '#b892ff', // 8: Lavender
    '#9eb3c7', // 9: Steel
    '#5c6166', // 10: Dead
    '#e69f00', // 11: Solarpunk Amber
    '#56b4e9', // 12: Solarpunk Sky
    '#cc79a7', // 13: Solarpunk Rose
    '#f0e442', // 14: Solarpunk Sun
  ],
  protanopia: [
    '#56b4e9',
    '#e69f00',
    '#0072b2',
    '#d55e00',
    '#f0e442',
    '#cc79a7',
    '#ffffff',
    '#7ec8f2',
    '#b892ff',
    '#9eb3c7',
    '#5c6166',
    '#e69f00',
    '#56b4e9',
    '#cc79a7',
    '#f0e442',
  ],
  tritanopia: [
    '#009e73', // 0: Bio-Teal
    '#d55e00', // 1: Crimson
    '#56b4e9', // 2: Glacier
    '#cc79a7', // 3: Rose
    '#f0e442', // 4: Solar
    '#0072b2', // 5: Cobalt
    '#ffffff', // 6: Chalk
    '#6be8c4', // 7: Mint
    '#ff9170', // 8: Coral
    '#9eb3c7', // 9: Steel
    '#5c6166', // 10: Dead
    '#f0e442', // 11: Solarpunk Gold
    '#009e73', // 12: Solarpunk Jade
    '#ff9170', // 13: Solarpunk Coral
    '#56b4e9', // 14: Solarpunk Cerulean
  ],
  high_contrast: [
    '#00f6ff',
    '#ffe600',
    '#ff4df0',
    '#a8ff4a',
    '#ff7b00',
    '#ffffff',
    '#70b8ff',
    '#ffd147',
    '#70ffe0',
    '#c8d4e3',
    '#5c6166',
    '#ffd147',
    '#70ffe0',
    '#ff9170',
    '#70b8ff',
  ],
});

export function getDistrictStyleHex(mode?: ColorblindMode): readonly string[] {
  const resolved = mode ? normalizeColorblindMode(mode) : getActiveColorblindMode();
  return DISTRICT_STYLE_PRESETS[resolved] || DISTRICT_STYLE_HEX;
}

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x04030201]).buffer)[0] === 0x01;
const packRgba32 = (r: number, g: number, b: number, a: number): number => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

const PACKED_CRYSTAL_STARFIRE_HIGH = packRgba32(248, 224, 148, 225);
const PACKED_CRYSTAL_STARFIRE_LOW = packRgba32(235, 122, 198, 225);
const PACKED_CRYSTAL_VOLTAIC_HIGH = packRgba32(160, 246, 255, 225);
const PACKED_CRYSTAL_VOLTAIC_LOW = packRgba32(48, 216, 232, 225);
const PACKED_CRYSTAL_VIRIDIAN_HIGH = packRgba32(144, 232, 88, 225);
const PACKED_CRYSTAL_VIRIDIAN_LOW = packRgba32(64, 196, 104, 225);

const PACKED_FOG_UNEXPLORED = packRgba32(7, 11, 18, 232);
const PACKED_FOG_EXPLORED = packRgba32(7, 11, 18, 72);
const PACKED_FOG_VISIBLE = packRgba32(7, 11, 18, 0);

function parseHexRgb(hex: unknown): readonly [number, number, number] | null {
  if (typeof hex !== 'string') return null;
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return null;
  const n = Number.parseInt(clean, 16);
  if (!Number.isFinite(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const BIOME_RGB: Record<string | number, readonly [number, number, number]> = {
  0: [64, 52, 46], // BIOME.DIRT
  dirt: [64, 52, 46],
  1: [56, 65, 76], // BIOME.CONCRETE
  concrete: [56, 65, 76],
  2: [34, 41, 52], // BIOME.ASPHALT
  asphalt: [34, 41, 52],
  3: [28, 52, 46], // BIOME.MARSH
  marsh: [28, 52, 46],
  4: [38, 72, 50], // BIOME.SEEP
  seep: [38, 72, 50],
  5: [46, 38, 36], // BIOME.CLIFF
  cliff: [46, 38, 36],
  rock: [46, 38, 36],
  6: [16, 48, 66], // BIOME.WATER
  water: [16, 48, 66],
  7: [28, 70, 84], // BIOME.FORD
  ford: [28, 70, 84],
  8: [68, 64, 58], // BIOME.RAMP
  ramp: [68, 64, 58],
};

const SOLARPUNK_BIOME_RGB: Record<string | number, readonly [number, number, number]> = {
  0: [92, 106, 74], // BIOME.DIRT (desaturated sage meadow)
  dirt: [92, 106, 74],
  1: [148, 140, 122], // BIOME.CONCRETE (sunlit travertine)
  concrete: [148, 140, 122],
  2: [128, 120, 102], // BIOME.ASPHALT (pale sandstone promenade)
  asphalt: [128, 120, 102],
  3: [62, 98, 72], // BIOME.MARSH (rain-garden moss)
  marsh: [62, 98, 72],
  4: [34, 124, 134], // BIOME.SEEP (freshwater fallback)
  seep: [34, 124, 134],
  5: [116, 100, 78], // BIOME.CLIFF (golden limestone)
  cliff: [116, 100, 78],
  rock: [116, 100, 78],
  6: [30, 124, 138], // BIOME.WATER (turquoise canal)
  water: [30, 124, 138],
  7: [66, 146, 138], // BIOME.FORD (sunlit turquoise-mint ford)
  ford: [66, 146, 138],
  8: [134, 126, 108], // BIOME.RAMP
  ramp: [134, 126, 108],
};

export interface MinimapCallbacks {
  onPanCamera?: (wx: number, wz: number) => void;
  onIssueMove?: (wx: number, wz: number, queue?: boolean, attackMove?: boolean) => void;
  /** True when the player is in Attack-Move cursor mode (`G`), so left-click on the minimap issues attack-move instead of panning. */
  isAttackMoveMode?: () => boolean;
}

export interface MinimapCameraLike {
  invViewProj?: Float32Array;
  steadyInvViewProj?: Float32Array;
  getFrustumGroundQuad?: () => number[][];
  getGroundFrustumCorners?: () => number[][];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

export interface MinimapSimLike extends Omit<
  SimulationLike,
  'map' | 'fog' | 'disasters' | 'caches' | 'relics' | 'worldMechanics' | 'salvageNodes' | 'scrapFields'
> {
  map?: AnyRecord;
  fog?: AnyRecord | Uint8Array | number[] | null;
  fogOfWar?: AnyRecord | Uint8Array | number[] | null;
  terrain?: AnyRecord;
  players?: AnyRecord[];
  crystalSim?: AnyRecord | null;
  crystals?: AnyRecord | null;
  crystalAmount?: ArrayLike<number>;
  crystalVariant?: ArrayLike<number | string>;
  crystalType?: ArrayLike<number | string>;
  influenceField?: ArrayLike<number>;
  _influenceVersion?: number;
  influenceDirty?: boolean;
  _minimapDirty?: boolean;
  scrapFields?: AnyRecord[];
  salvageNodes?: AnyRecord[];
  reconZones?: AnyRecord[];
  orbitalSat?: AnyRecord | null;
  alertPings?: AnyRecord[];
  alerts?: AnyRecord[];
  disasters?: AnyRecord | null;
  disasterSystem?: AnyRecord | null;
  ionStormActive?: boolean;
  world?: AnyRecord | null;
  worldMechanics?: AnyRecord | null;
  caches?: AnyRecord | null;
  cacheVaults?: AnyRecord | null;
  cacheVaultSystem?: AnyRecord | null;
  relics?: AnyRecord | null;
  relicSystem?: AnyRecord | null;
  mutators?: AnyRecord;
  maglevRoute?: AnyRecord;
  bridges?: AnyRecord[];
  maglevTrain?: AnyRecord | null;
  getTileBiome?: (tx: number, tz: number) => string | number;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  [key: string]: any;
}

function checkFogThreshold(
  fog: Uint8Array | number[] | null | undefined,
  tx: number,
  tz: number,
  threshold: number
): boolean {
  if (!fog) return true;
  const gridSize = fog.length === MAP_SIZE * MAP_SIZE ? MAP_SIZE : Math.max(1, Math.round(Math.sqrt(fog.length || 0)));
  const cx = clamp(Math.floor(tx), 0, gridSize - 1);
  const cz = clamp(Math.floor(tz), 0, gridSize - 1);
  return (fog[cz * gridSize + cx] ?? 0) >= threshold;
}

function isTileExploredInFog(fog: Uint8Array | number[] | null | undefined, tx: number, tz: number): boolean {
  return checkFogThreshold(fog, tx, tz, 1);
}

function isTileVisibleInFog(fog: Uint8Array | number[] | null | undefined, tx: number, tz: number): boolean {
  return checkFogThreshold(fog, tx, tz, 2);
}

function traceDiamondPath(ctx: CanvasRenderingContext2D, px: number, py: number, radius: number): void {
  ctx.beginPath();
  ctx.moveTo(px, py - radius);
  ctx.lineTo(px + radius, py);
  ctx.lineTo(px, py + radius);
  ctx.lineTo(px - radius, py);
  ctx.closePath();
}

function traceFourPointStarPath(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  rOut: number,
  rIn: number
): void {
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 - Math.PI / 2;
    const rad = k % 2 === 0 ? rOut : rIn;
    const sx = px + Math.cos(a) * rad;
    const sy = py + Math.sin(a) * rad;
    if (k === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
}

function drawTunnelChevron(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  innerStroke: string,
  innerLineWidth: number
): void {
  ctx.save();
  ctx.translate(px, py);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(8, 12, 18, 0.9)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-2.6, 1.5);
  ctx.lineTo(0, -1.8);
  ctx.lineTo(2.6, 1.5);
  ctx.stroke();

  ctx.strokeStyle = innerStroke;
  ctx.lineWidth = innerLineWidth;
  ctx.beginPath();
  ctx.moveTo(-2.6, 1.5);
  ctx.lineTo(0, -1.8);
  ctx.lineTo(2.6, 1.5);
  ctx.stroke();
  ctx.restore();
}

function drawSquareMapBlip(ctx: CanvasRenderingContext2D, px: number, py: number, fillHex: string): void {
  ctx.fillStyle = '#080c12';
  ctx.fillRect(px - 2.4, py - 2.4, 4.8, 4.8);
  ctx.fillStyle = fillHex;
  ctx.fillRect(px - 1.8, py - 1.8, 3.6, 3.6);
}

function drawDashedReticleWithTicks(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  pr: number,
  ringCol: string,
  ringWidth: number,
  tickOut: number,
  innerFrac: number,
  tickWidth: number
): void {
  ctx.strokeStyle = ringCol;
  ctx.lineWidth = ringWidth;
  ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const tick = pr + tickOut;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = tickWidth;
  ctx.beginPath();
  ctx.moveTo(px - tick, py);
  ctx.lineTo(px - pr * innerFrac, py);
  ctx.moveTo(px + pr * innerFrac, py);
  ctx.lineTo(px + tick, py);
  ctx.moveTo(px, py - tick);
  ctx.lineTo(px, py - pr * innerFrac);
  ctx.moveTo(px, py + pr * innerFrac);
  ctx.lineTo(px, py + tick);
  ctx.stroke();
}

export interface MinimapRenderOptions {
  ignoreFog?: boolean;
  povTeam?: number;
}

/**
 * Minimap render options for the frame. Only an observer passes a POV team (-1 is the all-map view);
 * a player's minimap always reads the local team's fog.
 */
export function minimapViewOptions(observing: boolean, povTeam: number, ignoreFog: boolean): MinimapRenderOptions {
  return observing ? { ignoreFog, povTeam } : { ignoreFog };
}

/** The team whose fog the minimap reads, and whether it skips fog (a negative team is the all-map view). */
export function resolveMinimapFogView(
  sim: { localTeam?: number | null; playerTeam?: number | null },
  options?: MinimapRenderOptions
): { ignoreFog: boolean; playerTeam: number } {
  const rawTeam = options?.povTeam !== undefined ? options.povTeam : (sim.localTeam ?? sim.playerTeam ?? 0);
  return { ignoreFog: Boolean(options?.ignoreFog) || rawTeam < 0, playerTeam: rawTeam >= 0 ? rawTeam : -1 };
}

/** Finds the closest Siege Protocol Breach Portal within `maxDistWorld` of `(wx, wz)`. */
export function hitTestBreachPortal(
  sim: MinimapSimLike | null | undefined,
  wx: number,
  wz: number,
  maxDistWorld = 18
): ResolvedSiegePortal | null {
  const portals = getSiegePortalList(sim);
  let best: ResolvedSiegePortal | null = null;
  let bestD = maxDistWorld;
  for (let i = 0; i < portals.length; i++) {
    const p = portals[i];
    const d = Math.hypot(p.wx - wx, p.wz - wz);
    if (d <= bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export interface VisibleOasisBeacon {
  id: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  radiusTiles: number;
  spawnedAtSec: number;
}

export interface VisibleHostileMcvTransit {
  id: number;
  team: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  yardTier: number;
}

export interface VisibleCitadelPerimeterMarker {
  id: number;
  ring: 'outer' | 'inner';
  type: string;
  x: number;
  z: number;
  tx: number;
  tz: number;
  hpPct: number;
}

export interface VisibleCitadelPerimeterState {
  visible: boolean;
  phase: 'intact' | 'outer_bailey' | 'inner_keep' | 'collapsed';
  center: { x: number; z: number; tx: number; tz: number } | null;
  outerRadiusWorld: number;
  innerRadiusWorld: number;
  markers: VisibleCitadelPerimeterMarker[];
}

function resolveFallbackFogGrid(sim: MinimapSimLike, playerTeam: number): Uint8Array | number[] | null {
  const fogObj = sim.fog as AnyRecord | Uint8Array | number[] | null | undefined;
  const fowObj = sim.fogOfWar as AnyRecord | Uint8Array | number[] | null | undefined;
  if (fogObj && !(fogObj instanceof Uint8Array) && !Array.isArray(fogObj) && fogObj.grid instanceof Uint8Array) {
    return fogObj.grid;
  }
  if (fowObj && !(fowObj instanceof Uint8Array) && !Array.isArray(fowObj) && fowObj.grid instanceof Uint8Array) {
    return fowObj.grid;
  }
  if (fogObj instanceof Uint8Array || Array.isArray(fogObj)) return fogObj;
  if (fowObj instanceof Uint8Array || Array.isArray(fowObj)) return fowObj;
  const teamObj = (sim.teams?.[playerTeam] || sim.players?.[playerTeam]) as AnyRecord | undefined;
  if (teamObj?.fog?.grid instanceof Uint8Array) return teamObj.fog.grid;
  if (teamObj?.fog instanceof Uint8Array || Array.isArray(teamObj?.fog)) return teamObj.fog;
  return null;
}

function resolveSimFogGridForTeam(sim: MinimapSimLike, playerTeam: number): Uint8Array | number[] | null {
  if (playerTeam >= 0 && Array.isArray(sim.teamFogs) && sim.teamFogs[playerTeam]?.grid instanceof Uint8Array) {
    return sim.teamFogs[playerTeam].grid;
  }
  return resolveFallbackFogGrid(sim, playerTeam);
}

function isTeamAllyMinimap(sim: MinimapSimLike, teamA: number, teamB: number): boolean {
  if (teamA < 0) return false;
  if (teamA === teamB) return true;
  if (typeof sim.isEnemyTeam === 'function') return !sim.isEnemyTeam(teamA, teamB);
  const aAll = sim.teams?.[teamA]?.allianceTeam;
  const bAll = sim.teams?.[teamB]?.allianceTeam;
  if (aAll !== undefined && bAll !== undefined) return aAll === bAll;
  return false;
}

/**
 * Returns active Starfire Oasis Bloom beacons for Nomadic Protocol minimap rendering (#203).
 */
export function getVisibleOasisBeacons(
  sim: MinimapSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false
): VisibleOasisBeacon[] {
  if (!sim || (sim.gameMode !== 'nomadic_mcv' && !sim.nomadic?.active)) return [];
  const rawOases = Array.isArray(sim.nomadic?.activeOases)
    ? sim.nomadic.activeOases
    : Array.isArray(sim.nomadic?.getState?.()?.activeOases)
      ? sim.nomadic.getState().activeOases
      : [];
  const fog = ignoreFog || playerTeam < 0 ? null : resolveSimFogGridForTeam(sim, playerTeam);
  const out: VisibleOasisBeacon[] = [];
  for (let i = 0; i < rawOases.length; i++) {
    const o = rawOases[i];
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) continue;
    const tx = Number.isFinite(o.tx) ? o.tx : Math.floor(o.x / TILE_SIZE);
    const tz = Number.isFinite(o.tz) ? o.tz : Math.floor(o.z / TILE_SIZE);
    if (!ignoreFog && playerTeam >= 0 && o.exposed === false && !isTileExploredInFog(fog, tx, tz)) {
      continue;
    }
    out.push({
      id: Number(o.id) || i + 1,
      x: o.x,
      z: o.z,
      tx,
      tz,
      radiusTiles: Number(o.radiusTiles) || 4.6,
      spawnedAtSec: Number(o.spawnedAtSec) || 0,
    });
  }
  return out;
}

/**
 * Returns hostile MCVs currently in transit that are strictly visible under Fog of War (#203).
 * Never leaks enemy MCV positions through unexplored fog, explored-only shroud, or stealth concealment.
 */
export function getVisibleHostileMcvTransits(
  sim: MinimapSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false
): VisibleHostileMcvTransit[] {
  if (!sim || (sim.gameMode !== 'nomadic_mcv' && !sim.nomadic?.active)) return [];
  const units = sim.units || [];
  const fog = ignoreFog || playerTeam < 0 ? null : resolveSimFogGridForTeam(sim, playerTeam);
  const visSim = sim as unknown as VisibilitySimLike;
  const out: VisibleHostileMcvTransit[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.dead || !(u.hp > 0)) continue;
    if (u.type !== 'mcv' && !UNITS[u.type]?.isMcv) continue;
    const team = Number(u.team);
    if (!ignoreFog && playerTeam >= 0 && isTeamAllyMinimap(sim, playerTeam, team)) continue;
    const wx = Number(u.wx ?? u.x ?? 0);
    const wz = Number(u.wz ?? u.z ?? 0);
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) continue;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    if (!ignoreFog && playerTeam >= 0) {
      if (fog) {
        const gridSize =
          fog.length === MAP_SIZE * MAP_SIZE ? MAP_SIZE : Math.max(1, Math.round(Math.sqrt(fog.length || 0)));
        const gx = clamp(tx, 0, gridSize - 1);
        const gz = clamp(tz, 0, gridSize - 1);
        if ((fog[gz * gridSize + gx] ?? 0) < 2) continue;
      }
      if (isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, playerTeam, false)) continue;
    }
    out.push({
      id: Number(u.id) || i,
      team,
      x: wx,
      z: wz,
      tx,
      tz,
      yardTier: Math.max(1, Math.min(4, Number(u.yardTier) || 1)),
    });
  }
  return out;
}

/**
 * Returns visible Citadel perimeter markers & ring bounds for Monolith Siege minimap rendering (#198).
 * Strictly FoW-gated: Attackers only see Citadel center/structures once their tiles are explored.
 */
export function getVisibleCitadelPerimeterMarkers(
  sim: MinimapSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false
): VisibleCitadelPerimeterState {
  const empty: VisibleCitadelPerimeterState = {
    visible: false,
    phase: 'intact',
    center: null,
    outerRadiusWorld: 44,
    innerRadiusWorld: 22,
    markers: [],
  };
  const simAny = sim as Record<string, any> | null | undefined;
  const ms = simAny?.monolithSiege as
    | {
        active?: boolean;
        getState?: () => {
          citadelCenter?: { tx: number; tz: number; x: number; z: number } | null;
          outerBaileyBuildingIds?: number[];
          innerKeepBuildingIds?: number[];
          integrity?: { phase?: 'intact' | 'outer_bailey' | 'inner_keep' | 'collapsed' };
        };
        citadelCenter?: { tx: number; tz: number; x: number; z: number } | null;
      }
    | null
    | undefined;
  if (!sim || (sim.gameMode !== 'monolith_siege' && !ms?.active)) return empty;

  const msState = typeof ms?.getState === 'function' ? ms.getState() : null;
  const cc = msState?.citadelCenter ?? ms?.citadelCenter ?? null;
  const phase = msState?.integrity?.phase ?? 'intact';

  const isObserver = playerTeam < 0;
  const teamRole = !isObserver ? (sim.teams?.[playerTeam] as { siegeRole?: string } | undefined)?.siegeRole : undefined;
  const fullIntel = Boolean(ignoreFog || isObserver || teamRole === 'defender');
  const fog = fullIntel ? null : resolveSimFogGridForTeam(sim, playerTeam);

  const outerIds = new Set<number>(
    Array.isArray(msState?.outerBaileyBuildingIds) ? msState.outerBaileyBuildingIds : []
  );
  const innerIds = new Set<number>(Array.isArray(msState?.innerKeepBuildingIds) ? msState.innerKeepBuildingIds : []);

  const markers: VisibleCitadelPerimeterMarker[] = [];
  const buildings = (sim.buildings || []) as Array<Record<string, any>>;
  let maxOuterDist = 0;
  let maxInnerDist = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.dead || !(b.hp > 0)) continue;
    const isOuter = outerIds.has(b.id);
    const isInner = innerIds.has(b.id);
    if (!isOuter && !isInner) continue;
    const wx = Number.isFinite(b.x) ? b.x : (Number(b.tx || 0) + Number(b.w || 1) * 0.5) * TILE_SIZE;
    const wz = Number.isFinite(b.z) ? b.z : (Number(b.tz || 0) + Number(b.h || 1) * 0.5) * TILE_SIZE;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    if (!fullIntel && !isTileExploredInFog(fog, tx, tz)) continue;
    if (cc) {
      const dist = Math.hypot(wx - cc.x, wz - cc.z);
      if (isOuter && dist > maxOuterDist) maxOuterDist = dist;
      if (isInner && dist > maxInnerDist) maxInnerDist = dist;
    }
    const maxHp = Math.max(1, Number(b.maxHp) || 1);
    markers.push({
      id: Number(b.id),
      ring: isInner ? 'inner' : 'outer',
      type: String(b.type || 'wall'),
      x: wx,
      z: wz,
      tx,
      tz,
      hpPct: clamp(Number(b.hp) / maxHp, 0, 1),
    });
  }

  const centerExplored = Boolean(cc && (fullIntel || isTileExploredInFog(fog, cc.tx, cc.tz) || markers.length > 0));
  if (!centerExplored && markers.length === 0) {
    return empty;
  }

  return {
    visible: true,
    phase,
    center: centerExplored && cc ? { ...cc } : null,
    outerRadiusWorld: maxOuterDist > 0 ? clamp(maxOuterDist, 24, 120) : 44,
    innerRadiusWorld: maxInnerDist > 0 ? clamp(maxInnerDist, 14, 72) : 22,
    markers,
  };
}

export interface VisibleGauntletObjectiveMarker {
  id: string;
  label: string;
  priority: 'primary' | 'secondary';
  completed: boolean;
  x: number;
  z: number;
  tx: number;
  tz: number;
}

export interface VisibleGauntletCheckpointMarker {
  id: string;
  label: string;
  reached: boolean;
  x: number;
  z: number;
  tx: number;
  tz: number;
}

export interface VisibleGauntletSkydropMarker {
  id: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  remainingSec: number;
}

export interface VisibleGauntletSectorAlarmMarker {
  id: string;
  label: string;
  alarmState: 'alerting' | 'alarmed';
  x: number;
  z: number;
  tx: number;
  tz: number;
  radius: number;
}

export interface VisibleGauntletMarkers {
  visible: boolean;
  objectives: VisibleGauntletObjectiveMarker[];
  checkpoints: VisibleGauntletCheckpointMarker[];
  skydrops: VisibleGauntletSkydropMarker[];
  sectorAlarms: VisibleGauntletSectorAlarmMarker[];
}

/**
 * Returns Tactical Gauntlet minimap markers (#213):
 * objective beacons, explored/claimed checkpoints, inbound skydrops, and strictly FoW-gated sector alarms.
 */
export function getVisibleGauntletMarkers(
  sim: MinimapSimLike | null | undefined,
  playerTeam = 0,
  ignoreFog = false
): VisibleGauntletMarkers {
  const empty: VisibleGauntletMarkers = {
    visible: false,
    objectives: [],
    checkpoints: [],
    skydrops: [],
    sectorAlarms: [],
  };
  const resolved = resolveTacticalGauntletContext(sim);
  if (!sim || !resolved) {
    return empty;
  }
  const { tg, tgState } = resolved;
  const isObserver = playerTeam < 0;
  const fullIntel = Boolean(ignoreFog || isObserver);
  const fog = fullIntel ? null : resolveSimFogGridForTeam(sim, playerTeam);

  const objectives: VisibleGauntletObjectiveMarker[] = [];
  for (const o of (tgState.objectives || []) as GauntletObjective[]) {
    const ox = Number.isFinite(o?.x) ? Number(o.x) : Number.isFinite(o?.tx) ? (Number(o.tx) + 0.5) * TILE_SIZE : NaN;
    const oz = Number.isFinite(o?.z) ? Number(o.z) : Number.isFinite(o?.tz) ? (Number(o.tz) + 0.5) * TILE_SIZE : NaN;
    if (!Number.isFinite(ox) || !Number.isFinite(oz)) continue;
    objectives.push({
      id: o.id,
      label: formatGauntletObjectiveLabel(o),
      priority: o.priority === 'secondary' ? 'secondary' : 'primary',
      completed: Boolean(o.completed),
      x: ox,
      z: oz,
      tx: clamp(Math.floor(ox / TILE_SIZE), 0, MAP_SIZE - 1),
      tz: clamp(Math.floor(oz / TILE_SIZE), 0, MAP_SIZE - 1),
    });
  }

  const checkpoints: VisibleGauntletCheckpointMarker[] = [];
  for (const c of (tgState.checkpoints || []) as GauntletCheckpoint[]) {
    const cx = Number.isFinite(c?.x) ? Number(c.x) : Number.isFinite(c?.tx) ? (Number(c.tx) + 0.5) * TILE_SIZE : NaN;
    const cz = Number.isFinite(c?.z) ? Number(c.z) : Number.isFinite(c?.tz) ? (Number(c.tz) + 0.5) * TILE_SIZE : NaN;
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;
    const tx = clamp(Math.floor(cx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(cz / TILE_SIZE), 0, MAP_SIZE - 1);
    if (!c.reached && !fullIntel && !isTileExploredInFog(fog, tx, tz)) continue;
    checkpoints.push({
      id: c.id,
      label: formatGauntletCheckpointLabel({ id: c.id, label: c.label || c.id.toUpperCase() }),
      reached: Boolean(c.reached),
      x: cx,
      z: cz,
      tx,
      tz,
    });
  }

  const skydrops: VisibleGauntletSkydropMarker[] = [];
  if (Array.isArray(tg?.pendingSkydrops)) {
    for (const drop of tg.pendingSkydrops) {
      if (!drop || !Number.isFinite(drop.x) || !Number.isFinite(drop.z)) continue;
      const tx = clamp(Math.floor(drop.x / TILE_SIZE), 0, MAP_SIZE - 1);
      const tz = clamp(Math.floor(drop.z / TILE_SIZE), 0, MAP_SIZE - 1);
      if (!fullIntel && drop.team !== playerTeam && !isTileExploredInFog(fog, tx, tz)) continue;
      skydrops.push({
        id: drop.id,
        x: drop.x,
        z: drop.z,
        tx,
        tz,
        remainingSec: Math.max(0, Number(drop.remainingSec) || 0),
      });
    }
  }

  const sectorAlarms: VisibleGauntletSectorAlarmMarker[] = [];
  const sectors = typeof tg?.getAllSectors === 'function' ? tg.getAllSectors() : [];
  for (const sec of sectors) {
    if (!sec || (sec.alarmState !== 'alerting' && sec.alarmState !== 'alarmed')) continue;
    if (!Number.isFinite(sec.anchorX) || !Number.isFinite(sec.anchorZ)) continue;
    const tx = clamp(Math.floor(sec.anchorX / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(sec.anchorZ / TILE_SIZE), 0, MAP_SIZE - 1);
    if (!fullIntel && !isTileVisibleInFog(fog, tx, tz)) continue;
    sectorAlarms.push({
      id: sec.id,
      label: formatGauntletSectorLabel(sec),
      alarmState: sec.alarmState,
      x: sec.anchorX,
      z: sec.anchorZ,
      tx,
      tz,
      radius: Number(sec.radius) || 24,
    });
  }

  return {
    visible: true,
    objectives,
    checkpoints,
    skydrops,
    sectorAlarms,
  };
}

export class MinimapController {
  private readonly lifetime = new AbortController();
  dispose() {
    this.lifetime.abort();
  }

  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  onPanCamera: (wx: number, wz: number) => void;
  onIssueMove: (wx: number, wz: number, queue?: boolean, attackMove?: boolean) => void;
  isAttackMoveMode: () => boolean;
  activeLens: string;
  size: number;
  private _dpr: number;
  private _terrainCanvas: HTMLCanvasElement;
  private _terrainCtx: CanvasRenderingContext2D;
  private _terrainMapId: string | null;
  private _crystalCanvas: HTMLCanvasElement;
  private _crystalCtx: CanvasRenderingContext2D;
  private _crystalImage: ImageData;
  private _crystalImage32: Uint32Array | null;
  private _lastCrystalSim: MinimapSimLike | null;
  private _lastCrystalVer: unknown;
  private _lastCrystalFogVer: unknown;
  private _lastCrystalGrid: Uint8Array | number[] | null = null;
  private _fogCanvas: HTMLCanvasElement;
  private _fogCtx: CanvasRenderingContext2D;
  private _fogImage: ImageData;
  private _fogImage32: Uint32Array | null;
  private _lastFogSim: MinimapSimLike | null;
  private _lastFogVer: unknown;
  private _lastFogGrid: Uint8Array | number[] | null = null;
  private _influenceCanvas: HTMLCanvasElement;
  private _influenceCtx: CanvasRenderingContext2D;
  private _influenceImage: ImageData;
  private _influenceImage32: Uint32Array | null;
  private _lastInfSim: MinimapSimLike | null;
  private _lastInfVer: number;
  private _lastInfColor = '';
  private _bezelCanvas: HTMLCanvasElement;
  private _bezelCtx: CanvasRenderingContext2D;
  private _bezelSizeKey: string;
  private _cachedMaglevRaw: unknown;
  private _cachedMaglevLen: number;
  private _cachedMaglevPts: Array<{ x: number; z: number }>;
  private _unitDotBuckets: Map<string, number[]>;
  private _unitColorPool: number[][];
  private _appEl: HTMLElement | null;
  private _draggingLeft: boolean;
  private _lastRenderSim: MinimapSimLike | null = null;
  private _lastRenderTeam = 0;
  private _lastRenderIgnoreFog = false;
  private _lastPortalTitle = '';

  constructor(canvas: HTMLCanvasElement, { onPanCamera, onIssueMove, isAttackMoveMode }: MinimapCallbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPanCamera = onPanCamera || (() => {});
    this.onIssueMove = onIssueMove || (() => {});
    this.isAttackMoveMode = isAttackMoveMode || (() => false);
    this.activeLens = 'standard';

    this.size = 228;
    this._dpr = 2;
    this.canvas.width = this.size * this._dpr;
    this.canvas.height = this.size * this._dpr;
    this._terrainCanvas = document.createElement('canvas');
    this._terrainCanvas.width = MAP_SIZE;
    this._terrainCanvas.height = MAP_SIZE;
    this._terrainCtx = this._terrainCanvas.getContext('2d')!;
    this._terrainMapId = null;

    this._crystalCanvas = document.createElement('canvas');
    this._crystalCanvas.width = MAP_SIZE;
    this._crystalCanvas.height = MAP_SIZE;
    this._crystalCtx = this._crystalCanvas.getContext('2d')!;
    this._crystalImage = this._crystalCtx.createImageData(MAP_SIZE, MAP_SIZE);
    this._crystalImage32 =
      IS_LITTLE_ENDIAN && this._crystalImage.data?.buffer instanceof ArrayBuffer
        ? new Uint32Array(this._crystalImage.data.buffer)
        : null;
    this._lastCrystalSim = null;
    this._lastCrystalVer = null;
    this._lastCrystalFogVer = null;

    this._fogCanvas = document.createElement('canvas');
    this._fogCanvas.width = MAP_SIZE;
    this._fogCanvas.height = MAP_SIZE;
    this._fogCtx = this._fogCanvas.getContext('2d')!;
    this._fogImage = this._fogCtx.createImageData(MAP_SIZE, MAP_SIZE);
    this._fogImage32 =
      IS_LITTLE_ENDIAN && this._fogImage.data?.buffer instanceof ArrayBuffer
        ? new Uint32Array(this._fogImage.data.buffer)
        : null;
    this._lastFogSim = null;
    this._lastFogVer = null;

    this._influenceCanvas = document.createElement('canvas');
    this._influenceCanvas.width = MAP_SIZE;
    this._influenceCanvas.height = MAP_SIZE;
    this._influenceCtx = this._influenceCanvas.getContext('2d')!;
    this._influenceImage = this._influenceCtx.createImageData(MAP_SIZE, MAP_SIZE);
    this._influenceImage32 =
      IS_LITTLE_ENDIAN && this._influenceImage.data?.buffer instanceof ArrayBuffer
        ? new Uint32Array(this._influenceImage.data.buffer)
        : null;
    this._lastInfSim = null;
    this._lastInfVer = -1;
    this._bezelCanvas = document.createElement('canvas');
    this._bezelCtx = this._bezelCanvas.getContext('2d')!;
    this._bezelSizeKey = '';
    this._cachedMaglevRaw = null;
    this._cachedMaglevLen = -1;
    this._cachedMaglevPts = [];
    this._unitDotBuckets = new Map();
    this._unitColorPool = [];
    this._appEl = typeof document !== 'undefined' ? document.getElementById('app') : null;

    this._draggingLeft = false;
    this._bindEvents();
  }

  _bindEvents(): void {
    const { signal } = this.lifetime;
    this.canvas.addEventListener('contextmenu', (e: MouseEvent) => e.preventDefault(), { signal });

    this.canvas.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (e.button === 0) {
          const { wx, wz } = this._eventToWorld(e);
          if (this.isAttackMoveMode()) {
            this.onIssueMove(wx, wz, Boolean(e.shiftKey), true);
            return;
          }
          this._draggingLeft = true;
          try {
            this.canvas.setPointerCapture?.(e.pointerId);
          } catch {
            // Synthetic pointer-locked clicks may not have an active browser pointerId
          }
          this.onPanCamera(wx, wz);
        } else if (e.button === 2) {
          const { wx, wz } = this._eventToWorld(e);
          const attackMove = Boolean(e.ctrlKey) || this.isAttackMoveMode();
          this.onIssueMove(wx, wz, Boolean(e.shiftKey), attackMove);
        }
      },
      { signal }
    );

    this.canvas.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        const { wx, wz } = this._eventToWorld(e);
        if (this._draggingLeft) {
          this.onPanCamera(wx, wz);
          return;
        }
        if (this._lastRenderSim?.gameMode === 'siege_protocol') {
          const hit = hitTestBreachPortal(this._lastRenderSim, wx, wz);
          const nextTitle = hit
            ? formatBreachPortalTooltip(this._lastRenderSim, hit, this._lastRenderTeam, this._lastRenderIgnoreFog)
            : '';
          if (nextTitle !== this._lastPortalTitle) {
            this._lastPortalTitle = nextTitle;
            this.canvas.title = nextTitle;
          }
        } else if (this._lastPortalTitle) {
          this._lastPortalTitle = '';
          this.canvas.title = '';
        }
      },
      { signal }
    );

    this.canvas.addEventListener(
      'pointerleave',
      () => {
        if (this._lastPortalTitle) {
          this._lastPortalTitle = '';
          this.canvas.title = '';
        }
      },
      { signal }
    );

    const endDrag = (e: PointerEvent) => {
      if (this._draggingLeft) {
        this._draggingLeft = false;
        try {
          if (this.canvas.hasPointerCapture?.(e.pointerId)) {
            this.canvas.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Synthetic pointer-locked release does not own native pointer capture
        }
      }
    };
    this.canvas.addEventListener('pointerup', endDrag, { signal });
    this.canvas.addEventListener('pointercancel', endDrag, { signal });
  }

  _eventToWorld(e: { clientX: number; clientY: number }): { wx: number; wz: number } {
    const rect = this.canvas.getBoundingClientRect();
    const u = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const v = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    return {
      wx: u * WORLD_SIZE,
      wz: v * WORLD_SIZE,
    };
  }

  invalidateTerrain(): void {
    this._terrainMapId = null;
    this._lastCrystalSim = null;
    this._lastCrystalGrid = null;
    this._lastFogGrid = null;
    this._lastCrystalVer = null;
    this._lastCrystalFogVer = null;
    this._lastFogSim = null;
    this._lastFogVer = null;
    this._lastInfSim = null;
    this._lastInfVer = -1;
  }

  _bakeTerrain(sim: MinimapSimLike): void {
    const mapKey = `${sim.map?.id || sim.mapId || sim.mapName || 'default'}:${sim.map?.seed ?? sim.seed ?? 0}`;
    if (this._terrainMapId === mapKey && sim._minimapDirty !== true) return;
    this._terrainMapId = mapKey;
    sim._minimapDirty = false;

    const img = this._terrainCtx.createImageData(MAP_SIZE, MAP_SIZE);
    const data = img.data;
    const data32 = IS_LITTLE_ENDIAN && data?.buffer instanceof ArrayBuffer ? new Uint32Array(data.buffer) : null;
    const terrain = sim.terrain || sim.map || sim;
    const biomes = terrain.biomes || terrain.biome || terrain.tiles;
    const heights = terrain.heights || terrain.height;
    const groundPrimary = parseHexRgb(sim.map?.mapTheme?.ground?.[0]);
    const groundSecondary = parseHexRgb(sim.map?.mapTheme?.ground?.[1]);
    const isSolarpunk = isSolarpunkMap(sim.map);
    const biomePalette = isSolarpunk ? SOLARPUNK_BIOME_RGB : BIOME_RGB;

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        let b: string | number = 'dirt';
        if (biomes) {
          const cell = biomes[idx];
          b = typeof cell === 'object' && cell !== null ? (cell.biome ?? cell.type ?? 'dirt') : cell;
        } else if (typeof sim.getTileBiome === 'function') {
          b = sim.getTileBiome(tx, tz);
        }
        const baseRgb = biomePalette[b] || biomePalette.dirt;
        let rgbR = baseRgb[0];
        let rgbG = baseRgb[1];
        let rgbB = baseRgb[2];
        if (!isSolarpunk) {
          if ((b === 0 || b === 'dirt') && groundPrimary) {
            rgbR = rgbR * 0.62 + groundPrimary[0] * 0.38;
            rgbG = rgbG * 0.62 + groundPrimary[1] * 0.38;
            rgbB = rgbB * 0.62 + groundPrimary[2] * 0.38;
          } else if ((b === 1 || b === 'concrete' || b === 5 || b === 'cliff' || b === 'rock') && groundSecondary) {
            rgbR = rgbR * 0.72 + groundSecondary[0] * 0.28;
            rgbG = rgbG * 0.72 + groundSecondary[1] * 0.28;
            rgbB = rgbB * 0.72 + groundSecondary[2] * 0.28;
          }
        }
        const h = heights ? heights[idx] || 0 : 0;
        const hL = heights && tx > 0 ? heights[idx - 1] || h : h;
        const hR = heights && tx < MAP_SIZE - 1 ? heights[idx + 1] || h : h;
        const hU = heights && tz > 0 ? heights[idx - MAP_SIZE] || h : h;
        const hD = heights && tz < MAP_SIZE - 1 ? heights[idx + MAP_SIZE] || h : h;
        const dx = hR - hL;
        const dz = hD - hU;
        const shade = clamp(0.92 + h * 0.055 - dx * 0.14 - dz * 0.12, 0.58, 1.32);
        const cr = clamp(Math.round(rgbR * shade), 0, 255);
        const cg = clamp(Math.round(rgbG * shade), 0, 255);
        const cb = clamp(Math.round(rgbB * shade), 0, 255);
        if (data32) {
          data32[idx] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;
        } else {
          const p = idx * 4;
          data[p] = cr;
          data[p + 1] = cg;
          data[p + 2] = cb;
          data[p + 3] = 255;
        }
      }
    }
    this._terrainCtx.putImageData(img, 0, 0);
  }

  _getFogArray(sim: MinimapSimLike, playerTeam: number): Uint8Array | number[] | null {
    return resolveFallbackFogGrid(sim, playerTeam);
  }

  render(
    sim: MinimapSimLike | null | undefined,
    camera: MinimapCameraLike | null | undefined,
    timeSec = 0,
    options?: MinimapRenderOptions
  ): void {
    if (!sim || !this.ctx) return;
    const ctx = this.ctx;
    const W = this.size;
    const H = this.size;
    const { ignoreFog, playerTeam } = resolveMinimapFogView(sim, options);
    this._lastRenderSim = sim;
    this._lastRenderTeam = playerTeam;
    this._lastRenderIgnoreFog = ignoreFog;

    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);

    this._bakeTerrain(sim);

    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._terrainCanvas, 0, 0, W, H);

    const fog = ignoreFog ? null : this._getFogArray(sim, playerTeam);
    const fogObj =
      !ignoreFog && sim.fog && !(sim.fog instanceof Uint8Array) && !Array.isArray(sim.fog) ? sim.fog : null;
    const fowObj =
      !ignoreFog && sim.fogOfWar && !(sim.fogOfWar instanceof Uint8Array) && !Array.isArray(sim.fogOfWar)
        ? sim.fogOfWar
        : null;
    const sourceFog = fogObj ?? fowObj;
    const revision = sourceFog?.grid === fog ? sourceFog?.textureVersion : undefined;
    const fogVer = ignoreFog ? 'all' : `${playerTeam}:${revision ?? fogObj?.version ?? fowObj?.version ?? 'none'}`;

    // Terrain infrastructure (Maglev Rail & Bridges) drawn BEFORE Fog so unexplored zones stay calm & dark
    this._drawExpansionInfrastructure(ctx, sim, fog, W, H, timeSec);

    // Vitrix crystal concentrations (cached offscreen by crystalSim.version & fog.exploredVersion)
    const crystals = sim.crystalSim || sim.crystals;
    const crystalAmount = crystals?.amount || sim.crystalAmount;
    const crystalVariant = crystals?.variant || crystals?.type || sim.crystalVariant || sim.crystalType;
    this._drawTerrainLayers(
      crystalAmount,
      crystals,
      fogObj,
      fowObj,
      ignoreFog,
      playerTeam,
      fog,
      sim,
      crystalVariant,
      ctx,
      W,
      H,
      fogVer
    );
    if (this._bezelCtx) {
      ctx.drawImage(this._bezelCanvas, 0, 0, W, H);
    }

    // Unified Base Influence Frontier contour (subtle unless actively placing a structure; hidden in ALL MAP observer view)
    const infField = !ignoreFog && playerTeam >= 0 ? sim.influenceField : null;
    const { visSim } = this._drawWorldMarkers(infField, sim, playerTeam, ctx, W, H, fog, timeSec, ignoreFog);
    this._drawUnitDots(sim, fog, ignoreFog, visSim, playerTeam, W, H, ctx, timeSec);

    // Orbiting LEO Starshield Constellation Ground-Track, Phased-Array SAR Swath & Re-entry Streaks
    const isWorldVis = (wx: number, wz: number): boolean =>
      isTileVisibleInFog(fog, Math.floor(wx / TILE_SIZE), Math.floor(wz / TILE_SIZE));
    const sats = sim.orbitalSats || (sim.orbitalSat ? [sim.orbitalSat] : []);
    this._drawSatellites(sats, playerTeam, ignoreFog, sim, W, H, ctx, timeSec, isWorldVis);

    // A compact locator remains on the map after the in-world glimmer fades.
    const alertPings = sim.alertPings || [];
    for (let i = 0; i < alertPings.length; i++) {
      const p = alertPings[i];
      if (!p) continue;
      const life = p.life ?? (p.duration != null && p.createdAt != null ? p.duration - (timeSec - p.createdAt) : 1);
      if (life <= 0) continue;
      const duration = Math.max(0.5, p.duration ?? p.maxLife ?? 5.5);
      const age = Math.max(0, duration - life);
      const fade = clamp(life < 1.0 ? life : 1.0, 0, 1);
      const px = ((p.x ?? p.wx ?? 0) / WORLD_SIZE) * W;
      const py = ((p.z ?? p.wz ?? 0) / WORLD_SIZE) * H;
      const kind = p.kind || 'enemy';
      const semPing = getSemanticPalette();
      // Standard mode keeps the original ping colours.
      const stdPing = getActiveColorblindMode() === 'normal';
      const primaryCol =
        kind === 'attack' || kind === 'enemy' || kind === 'mcv_transit'
          ? stdPing
            ? '#ff3b5c'
            : semPing.enemyHex
          : kind === 'unit_attack' || kind === 'blocked'
            ? stdPing
              ? '#ffae2b'
              : semPing.warningHex
            : kind === 'superweapon'
              ? '#c842ff'
              : kind === 'oasis' || kind === 'oasis_bloom'
                ? '#ff74d8'
                : stdPing
                  ? '#2cf6ff'
                  : semPing.allyHex;

      ctx.save();
      const pulse = isReducedMotionPreferred() ? 0.5 : 0.5 + 0.5 * Math.cos(age * 3.8);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#080c12';
      ctx.globalAlpha = (0.72 + 0.22 * pulse) * fade;
      traceDiamondPath(ctx, px, py, 3.2 + 0.72 * pulse);
      ctx.stroke();
      ctx.fillStyle = primaryCol;
      ctx.fill();
      ctx.fillStyle = '#ecfbff';
      ctx.fillRect(px - 0.7, py - 0.7, 1.4, 1.4);
      ctx.restore();
    }

    // Legacy alerts remain restricted to the viewer.
    const alerts = sim.alerts || [];
    const alertView = {
      localTeam: playerTeam,
      ignoreFog,
      isAllyTeam: (_a: number, b: number) => this._isFriendlyTeam(sim, b),
    };
    for (const a of alerts) {
      if (!isAlertForViewer(a, alertView)) continue;
      const age = timeSec - (a.time ?? 0);
      if (age < 0 || age > 6.0) continue;
      const px = ((a.x ?? a.wx ?? 0) / WORLD_SIZE) * W;
      const py = ((a.z ?? a.wz ?? 0) / WORLD_SIZE) * H;
      const semAlert = getSemanticPalette();
      ctx.save();
      ctx.strokeStyle = a.type === 'attack' || a.kind === 'attack' ? semAlert.enemyHex : semAlert.warningHex;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.62 * clamp(6 - age, 0, 1);
      ctx.beginPath();
      traceOrderTicks(ctx, px, py, 3.4, true);
      ctx.stroke();
      ctx.restore();
    }

    // Singularity Relics (critical objectives rendered crisp atop fog)
    this._drawExpansionRelics(ctx, sim, fog, playerTeam, W, H, timeSec);

    // Siege Protocol Breach Portals & Directional Ingress Telegraphs (#188)
    this._drawBreachPortals(ctx, sim, W, H, timeSec);

    // Orbital Impact Ballistic Corridor & Target Reticle
    this._drawOrbitalWarning(ctx, sim, W, H, timeSec);

    // Doomsday Protocol Catalyst Strike 2.5s Windup Reticles (#206, strictly FoW-gated)
    this._drawDoomsdayStrikeReticles(ctx, sim, playerTeam, ignoreFog, W, H, timeSec);

    // Nomadic Protocol Oasis Bloom Beacons & Strictly FoW-Gated Hostile MCV Transit Pings (#203)
    this._drawNomadicBeacons(ctx, sim, playerTeam, ignoreFog, W, H, timeSec);

    // Monolith Siege Citadel Perimeter Markers & Breach Ring (#198, strictly FoW-gated)
    this._drawCitadelPerimeter(ctx, sim, playerTeam, ignoreFog, W, H, timeSec);

    // Tactical Gauntlet Objectives, Checkpoints, Skydrops & FoW-Gated Sector Alarms (#213)
    this._drawGauntletMarkers(ctx, sim, playerTeam, ignoreFog, W, H, timeSec);
    this._drawCampaignMarkers(ctx, sim, W, H, timeSec);

    // Electromagnetic Scanline / Static Interference during Ion Storm
    if (sim.disasters?.ionStormActive || sim.disasterSystem?.ionStormActive || sim.ionStormActive) {
      this._drawIonStormStatic(ctx, W, H, timeSec);
    }

    if (this.activeLens && this.activeLens !== 'standard') {
      renderMinimapLensOverlay(ctx, sim, this.activeLens, W, H, timeSec, ignoreFog);
    }

    // Camera view trapezoid
    this._drawCameraFrustum(ctx, camera, W, H);
  }

  private _drawSatellites(
    sats: any,
    playerTeam: number,
    ignoreFog: boolean,
    sim: MinimapSimLike,
    W: number,
    H: number,
    ctx: CanvasRenderingContext2D,
    timeSec: number,
    isWorldVis: (wx: number, wz: number) => boolean
  ): void {
    for (let sIdx = 0; sIdx < sats.length; sIdx++) {
      const sat = sats[sIdx];
      if (!sat) continue;
      const satTeam = sat.team ?? playerTeam;
      if (sat.active && (ignoreFog || this._isFriendlyTeam(sim, satTeam))) {
        const x0 = (sat.startX / WORLD_SIZE) * W;
        const y0 = (sat.startZ / WORLD_SIZE) * H;
        const x1 = (sat.endX / WORLD_SIZE) * W;
        const y1 = (sat.endZ / WORLD_SIZE) * H;
        const sx = (sat.x / WORLD_SIZE) * W;
        const sy = (sat.z / WORLD_SIZE) * H;
        const worldR =
          ((sim.teams?.[satTeam]?.research?.has('upg_sat_optics') ? 30 : sat.radiusTiles) || 22) * TILE_SIZE;
        const pr = Math.max(10, (worldR / WORLD_SIZE) * W);
        const dLen = Math.hypot(
          (sat.endX ?? sat.x) - (sat.startX ?? sat.x),
          (sat.endZ ?? sat.z) - (sat.startZ ?? sat.z)
        );
        const dirX = dLen > 0.01 ? ((sat.endX ?? sat.x) - (sat.startX ?? sat.x)) / dLen : Math.SQRT1_2;
        const dirZ = dLen > 0.01 ? ((sat.endZ ?? sat.z) - (sat.startZ ?? sat.z)) / dLen : -Math.SQRT1_2;
        const prog = sat.progress ?? 0.5;
        const isFinalPass = (sat.passesRemaining || 1) <= 1;
        const nodeFade = isFinalPass
          ? clamp(prog / 0.05, 0.25, 1.0)
          : clamp(Math.min(prog / 0.05, (1.0 - prog) / 0.05), 0.15, 1.0);
        const swathFade = nodeFade * (isFinalPass && prog > 0.68 ? clamp((0.75 - prog) / 0.07, 0.12, 1.0) : 1.0);

        ctx.save();
        ctx.strokeStyle = 'rgba(44, 246, 255, 0.22)';
        ctx.lineWidth = 0.9;
        ctx.setLineDash([2.5, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.setLineDash([]);

        this._drawOrbitalSwath(ctx, sx, sy, dirX, dirZ, pr, timeSec, 0.88 * swathFade);

        // 5-node Starshield staggered train blips + optical link line (full brightness until 75% deorbit)
        const nodes = getStarshieldPositions({ ...sat, progress: prog });
        if (nodes.length > 0) {
          ctx.strokeStyle = `rgba(140, 252, 255, ${(0.55 * nodeFade).toFixed(2)})`;
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          for (let k = 0; k < nodes.length; k++) {
            const nx = (nodes[k].x / WORLD_SIZE) * W;
            const ny = (nodes[k].z / WORLD_SIZE) * H;
            if (k === 0) ctx.moveTo(nx, ny);
            else ctx.lineTo(nx, ny);
          }
          ctx.stroke();
          ctx.fillStyle = `rgba(210, 255, 255, ${(0.95 * nodeFade).toFixed(2)})`;
          for (let k = 0; k < nodes.length; k++) {
            const nx = (nodes[k].x / WORLD_SIZE) * W;
            const ny = (nodes[k].z / WORLD_SIZE) * H;
            ctx.beginPath();
            ctx.arc(nx, ny, k === 0 ? 2.2 : 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // Active rocket liftoff beacons & atmospheric re-entry burn-up streaks on minimap
      const rawRockets = sat.launchingRockets || [];
      if (rawRockets.length > 0) {
        ctx.save();
        for (let i = 0; i < rawRockets.length; i++) {
          const r = rawRockets[i];
          if (!r) continue;
          if (!ignoreFog && !this._isFriendlyTeam(sim, r.team ?? satTeam) && !isWorldVis(r.x, r.z)) continue;
          const px = ((r.padX ?? r.x) / WORLD_SIZE) * W;
          const py = ((r.padZ ?? r.z) / WORLD_SIZE) * H;
          const bStage = r.booster;
          const sStage = r.ship;
          if (bStage && bStage.visible !== false && !bStage.crashed) {
            const bx = (bStage.x / WORLD_SIZE) * W;
            const by = (bStage.z / WORLD_SIZE) * H;
            ctx.strokeStyle = 'rgba(255, 190, 64, 0.55)';
            ctx.lineWidth = 1.0;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(px, py);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#ffbe2e';
            ctx.beginPath();
            ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          if (sStage && sStage.visible !== false && !sStage.crashed) {
            const sx = (sStage.x / WORLD_SIZE) * W;
            const sy = (sStage.z / WORLD_SIZE) * H;
            const pulse = 3.2 + ((timeSec * 3.0) % 1) * 4.5;
            ctx.strokeStyle = 'rgba(62, 247, 255, 0.72)';
            ctx.lineWidth = 1.1;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(px, py);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(sx, sy, pulse, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#e8ffff';
            ctx.beginPath();
            ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
            ctx.fill();
          }
          if (!bStage && !sStage) {
            const rx = (r.x / WORLD_SIZE) * W;
            const ry = (r.z / WORLD_SIZE) * H;
            const pulse = 3.5 + ((timeSec * 3.0) % 1) * 5.0;
            ctx.strokeStyle = 'rgba(255, 190, 64, 0.85)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(rx, ry, pulse, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#fff1b8';
            ctx.beginPath();
            ctx.arc(rx, ry, 2.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
      const rawBurnups = sat.burnupSats || [];
      if (rawBurnups.length > 0) {
        ctx.save();
        for (let i = 0; i < rawBurnups.length; i++) {
          const bs = rawBurnups[i];
          if (!bs) continue;
          if (!ignoreFog && !this._isFriendlyTeam(sim, bs.team ?? satTeam) && !isWorldVis(bs.x, bs.z)) continue;
          const dur = Math.max(0.5, bs.duration || 4.5);
          const fade = clamp(1 - (bs.age || 0) / dur, 0.1, 1);
          const bx = (bs.x / WORLD_SIZE) * W;
          const by = (bs.z / WORLD_SIZE) * H;
          const tx = ((bs.x - (bs.vx || -6) * 0.45) / WORLD_SIZE) * W;
          const ty = ((bs.z - (bs.vz || 5) * 0.45) / WORLD_SIZE) * H;
          ctx.strokeStyle = `rgba(255, 138, 42, ${(0.9 * fade).toFixed(2)})`;
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.fillStyle = `rgba(255, 240, 175, ${fade.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(bx, by, 2.0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  private _drawUnitDots(
    sim: MinimapSimLike,
    fog: number[] | Uint8Array<ArrayBufferLike> | null,
    ignoreFog: boolean,
    visSim: VisibilitySimLike,
    playerTeam: number,
    W: number,
    H: number,
    ctx: CanvasRenderingContext2D,
    timeSec: number
  ): void {
    // Tier 1: Units (clean anti-aliased dots batched by color, gold diamonds for Harvesters/Salvagers, chevrons for Gunships)
    const units = sim.units || [];
    for (const bucket of this._unitDotBuckets.values()) {
      bucket.length = 0;
    }
    let hasStandardDots = false;
    for (const u of units) {
      if (!u || u.hp <= 0 || u.dead) continue;
      const wx = Number(u.wx ?? u.x ?? 0);
      const wz = Number(u.wz ?? u.z ?? 0);
      const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
      const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
      if (!this._isFriendlyTeam(sim, u.team) && fog && fog[tz * MAP_SIZE + tx] < 2) continue;
      if (!ignoreFog && isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, playerTeam, false)) {
        continue;
      }

      const px = (wx / WORLD_SIZE) * W;
      const py = (wz / WORLD_SIZE) * H;
      const legend = sim.legends?.owner(Number(u.id));
      if (legend) {
        ctx.save();
        traceDiamondPath(ctx, px, py, 5);
        ctx.fillStyle = legend.core ? '#ffcb57' : '#ecfaff';
        ctx.fill();
        ctx.strokeStyle = '#071318';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
      if (UNITS[u.type]?.flying) {
        ctx.save();
        traceDiamondPath(ctx, px, py, 3.4);
        ctx.strokeStyle = '#080c12';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = u.team === playerTeam ? this._ownUnitHex('#2cf6ff') : this._teamColorHex(sim, u.team);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(px - 0.65, py - 0.65, 1.3, 1.3);
        ctx.restore();
        continue;
      }

      if (u.type === 'harvester' || u.type === 'salvager') {
        ctx.save();
        traceDiamondPath(ctx, px, py, 2.3);
        ctx.strokeStyle = '#080c12';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle =
          u.team === playerTeam
            ? this._ownUnitHex(u.type === 'salvager' ? '#ff9f43' : '#f5c438')
            : this._teamColorHex(sim, u.team);
        ctx.fill();
        ctx.restore();
        continue;
      }

      const col = this._teamColorHex(sim, u.team);
      let bucket = this._unitDotBuckets.get(col);
      if (!bucket) {
        bucket = [];
        this._unitDotBuckets.set(col, bucket);
      }
      bucket.push(px, py);
      hasStandardDots = true;
    }

    if (hasStandardDots) {
      ctx.beginPath();
      for (const bucket of this._unitDotBuckets.values()) {
        for (let i = 0; i < bucket.length; i += 2) {
          const px = bucket[i];
          const py = bucket[i + 1];
          ctx.moveTo(px + 2.35, py);
          ctx.arc(px, py, 2.35, 0, Math.PI * 2);
        }
      }
      ctx.fillStyle = '#080c12';
      ctx.fill();

      for (const [col, bucket] of this._unitDotBuckets.entries()) {
        if (bucket.length === 0) continue;
        ctx.beginPath();
        for (let i = 0; i < bucket.length; i += 2) {
          const px = bucket[i];
          const py = bucket[i + 1];
          ctx.moveTo(px + 1.75, py);
          ctx.arc(px, py, 1.75, 0, Math.PI * 2);
        }
        ctx.fillStyle = col;
        ctx.fill();
      }
    }

    // Active Recon Sweep Tactical Phosphor Radar Discs
    const stormActive = isIonStormActive(visSim);
    const reconZones = sim.reconZones || [];
    for (let i = 0; i < reconZones.length; i++) {
      const z = reconZones[i];
      if (!z || (z.life != null && z.life <= 0)) continue;
      if (z.team != null && !ignoreFog && !this._isFriendlyTeam(sim, z.team)) continue;
      const field = satScanField(z, timeSec, stormActive, isReducedMotionPreferred());
      this._drawRadarSweep(
        ctx,
        (field.x * W) / WORLD_SIZE,
        (field.z * H) / WORLD_SIZE,
        (field.radius * W) / WORLD_SIZE,
        field.angle,
        0.9 * field.fade
      );
    }
  }

  private _drawWorldMarkers(
    infField: ArrayLike<number> | null | undefined,
    sim: MinimapSimLike,
    playerTeam: number,
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    fog: number[] | Uint8Array<ArrayBufferLike> | null,
    timeSec: number,
    ignoreFog: boolean
  ) {
    if (infField && infField.length >= MAP_SIZE * MAP_SIZE) {
      const revision = influenceFieldRevision(infField);
      const infVer = revision ?? sim._influenceVersion ?? (sim.buildings?.length || 0);
      const teamHex = this._teamColorHex(sim, playerTeam);
      const needsInfRebuild =
        this._lastInfSim !== sim ||
        this._lastInfVer !== infVer ||
        this._lastInfColor !== teamHex ||
        (revision === undefined && Boolean(sim.influenceDirty));

      if (needsInfRebuild) {
        const iData32 = this._influenceImage32;
        const iData = this._influenceImage.data;
        const hr = parseInt(teamHex.slice(1, 3), 16) || 44;
        const hg = parseInt(teamHex.slice(3, 5), 16) || 246;
        const hb = parseInt(teamHex.slice(5, 7), 16) || 255;
        const rCol = Math.round(hr * 0.55 + 44 * 0.45);
        const gCol = Math.round(hg * 0.55 + 246 * 0.45);
        const bCol = Math.round(hb * 0.55 + 255 * 0.45);
        const packedEdge = packRgba32(rCol, gCol, bCol, 240);
        const packedInner = packRgba32(rCol, gCol, bCol, 10);

        for (let z = 0; z < MAP_SIZE; z++) {
          const row = z * MAP_SIZE;
          for (let x = 0; x < MAP_SIZE; x++) {
            const idx = row + x;
            const v = infField[idx];
            if (v >= 128) {
              const isEdge =
                (x > 0 && infField[idx - 1] < 128) ||
                (x < MAP_SIZE - 1 && infField[idx + 1] < 128) ||
                (z > 0 && infField[idx - MAP_SIZE] < 128) ||
                (z < MAP_SIZE - 1 && infField[idx + MAP_SIZE] < 128);
              if (iData32) {
                iData32[idx] = isEdge ? packedEdge : packedInner;
              } else {
                const p = idx * 4;
                iData[p] = rCol;
                iData[p + 1] = gCol;
                iData[p + 2] = bCol;
                iData[p + 3] = isEdge ? 240 : 10;
              }
            } else if (iData32) {
              iData32[idx] = 0;
            } else {
              iData[idx * 4 + 3] = 0;
            }
          }
        }
        this._influenceCtx.putImageData(this._influenceImage, 0, 0);
        this._lastInfSim = sim;
        this._lastInfVer = infVer;
        this._lastInfColor = teamHex;
      }

      const isPlacing = this._appEl?.dataset?.cursor === 'place';
      ctx.save();
      ctx.globalAlpha = isPlacing ? 0.78 : 0.2;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._influenceCanvas, 0, 0, W, H);
      ctx.restore();
    }

    // Tier 3 Ambient Map Markers (Scrap Fields, Garrisons, Waystations, Caches) & Tier 2 Objectives
    // Drawn before buildings/units so combat forces sit cleanly on top
    const scrapFields = sim.scrapFields || [];
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (!sf || (sf.amount ?? 0) <= 0) continue;
      const pos = this._entityWorldPos(sf);
      if (!pos) continue;
      const tx = sf.tx ?? Math.floor(pos.wx / TILE_SIZE);
      const tz = sf.tz ?? Math.floor(pos.wz / TILE_SIZE);
      if (!this._isTileExplored(fog, tx, tz)) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      ctx.fillStyle = '#080c12';
      ctx.fillRect(px - 1.8, py - 1.8, 3.6, 3.6);
      ctx.fillStyle = '#c8783a';
      ctx.fillRect(px - 1.1, py - 1.1, 2.2, 2.2);
    }

    this._drawExpansionFeatures(ctx, sim, fog, playerTeam, W, H, timeSec);

    // Map Salvage Relays (Tier 2 — crisp hollow diamond/bracket icon)
    const salvageNodes = sim.salvageNodes || [];
    for (const sn of salvageNodes) {
      if (!sn) continue;
      if (fog && fog[clamp(sn.tz, 0, MAP_SIZE - 1) * MAP_SIZE + clamp(sn.tx, 0, MAP_SIZE - 1)] < 1) continue;
      const sx = (sn.x / WORLD_SIZE) * W;
      const sy = (sn.z / WORLD_SIZE) * H;
      const r = 3.3;
      const sem = getSemanticPalette();
      const memSn = getRememberedSalvageNode(sim, sn, playerTeam, !fog, fog);
      const col =
        memSn.owner >= 0
          ? memSn.owner === playerTeam
            ? this._ownUnitHex('#a8ff4a')
            : this._teamColorHex(sim, memSn.owner)
          : sem.neutralHex;
      ctx.save();
      ctx.fillStyle = 'rgba(8, 12, 18, 0.88)';
      ctx.fillRect(sx - r - 0.8, sy - r - 0.8, (r + 0.8) * 2, (r + 0.8) * 2);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
      ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
      ctx.fillStyle = col;
      ctx.fillRect(sx - 0.9, sy - 0.9, 1.8, 1.8);
      ctx.restore();
    }

    // Tier 1: Buildings (friendly/allied always live; enemy buildings live only in FOG_VISIBLE,
    // plus remembered fog ghosts at reduced alpha under FOG_EXPLORED)
    const visSim = sim as unknown as VisibilitySimLike;
    const buildings = sim.buildings || [];
    const checkFogEnemy = !ignoreFog && Boolean(fog) && playerTeam >= 0;
    const drawBldgBlip = (tx: number, tz: number, w: number, h: number, team: number): void => {
      const px = (tx / MAP_SIZE) * W;
      const py = (tz / MAP_SIZE) * H;
      const pw = Math.max(3.5, (w / MAP_SIZE) * W);
      const ph = Math.max(3.5, (h / MAP_SIZE) * H);
      ctx.fillStyle = '#080c12';
      ctx.fillRect(px - 0.9, py - 0.9, pw + 1.8, ph + 1.8);
      ctx.fillStyle = this._teamColorHex(sim, team);
      ctx.fillRect(px, py, pw, ph);
    };
    let liveEnemyBuildingIds: Set<number> | null = null;
    for (const b of buildings) {
      if (!b || b.hp <= 0 || b.dead) continue;
      if (
        !ignoreFog &&
        isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, playerTeam, false)
      ) {
        continue;
      }
      const btx = b.tx ?? Math.floor(Number(b.wx ?? b.x ?? 0) / TILE_SIZE);
      const btz = b.tz ?? Math.floor(Number(b.wz ?? b.z ?? 0) / TILE_SIZE);
      const bw = b.w ?? 2;
      const bh = b.h ?? 2;
      if (checkFogEnemy && !this._isFriendlyTeam(sim, b.team)) {
        if (!buildingFootprintVisible(fog, { type: b.type, tx: btx, tz: btz, w: bw, h: bh, x: b.x, z: b.z })) {
          continue;
        }
        if (typeof b.id === 'number') (liveEnemyBuildingIds ??= new Set()).add(b.id);
      }
      drawBldgBlip(btx, btz, bw, bh, b.team);
    }

    if (checkFogEnemy) {
      const ghosts = getRememberedEnemyBuildings(sim, playerTeam, fog);
      if (ghosts.length > 0) {
        ctx.save();
        ctx.globalAlpha = 0.65;
        for (let i = 0; i < ghosts.length; i++) {
          const g = ghosts[i];
          if (liveEnemyBuildingIds?.has(g.id)) continue;
          drawBldgBlip(g.tx, g.tz, g.w, g.h, g.team);
        }
        ctx.restore();
      }
    }
    return { visSim };
  }

  private _drawTerrainLayers(
    crystalAmount: any,
    crystals: AnyRecord | null | undefined,
    fogObj: AnyRecord | null,
    fowObj: AnyRecord | null,
    ignoreFog: boolean,
    playerTeam: number,
    fog: number[] | Uint8Array<ArrayBufferLike> | null,
    sim: MinimapSimLike,
    crystalVariant: any,
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    fogVer: string
  ): void {
    if (crystalAmount) {
      const crystalVer = crystals?.version;
      const crystalFogObj = fogObj ?? fowObj;
      const crystalFogVer = ignoreFog
        ? 'all'
        : `${playerTeam}:${crystalFogObj?.exploredVersion ?? crystalFogObj?.version ?? 'none'}`;
      const canSkipCrystals =
        crystalVer !== undefined &&
        (fog ? crystalFogObj?.exploredVersion !== undefined || crystalFogObj?.version !== undefined : true) &&
        this._lastCrystalSim === sim &&
        this._lastCrystalGrid === fog &&
        this._lastCrystalVer === crystalVer &&
        this._lastCrystalFogVer === crystalFogVer;

      if (!canSkipCrystals) {
        const cData32 = this._crystalImage32;
        if (cData32) {
          // A dirty crystal grid can be ahead of its packed render list.
          // Use the list only after publication, and always mask by the current POV.
          const active =
            crystals &&
            !crystals._dirty &&
            crystals.activeCrystalTiles instanceof Int32Array &&
            typeof crystals.activeCrystalCount === 'number'
              ? crystals.activeCrystalTiles
              : null;
          const count = active ? crystals?.activeCrystalCount : MAP_SIZE * MAP_SIZE;
          cData32.fill(0);
          for (let k = 0; k < count; k++) {
            const i = active ? active[k] : k;
            const amt = crystalAmount[i];
            if (amt <= 0 || (fog && fog[i] === 0)) continue;
            const v = crystalVariant ? crystalVariant[i] : 1;
            const isStarfire = v === 3 || v === 'starfire';
            const isVoltaic = v === 2 || v === 'voltaic';
            if (isStarfire) {
              cData32[i] = amt > 60 ? PACKED_CRYSTAL_STARFIRE_HIGH : PACKED_CRYSTAL_STARFIRE_LOW;
            } else if (isVoltaic) {
              cData32[i] = amt > 60 ? PACKED_CRYSTAL_VOLTAIC_HIGH : PACKED_CRYSTAL_VOLTAIC_LOW;
            } else {
              cData32[i] =
                amt > CRYSTAL_CONFIG.viridianMaxAmount * 0.6
                  ? PACKED_CRYSTAL_VIRIDIAN_HIGH
                  : PACKED_CRYSTAL_VIRIDIAN_LOW;
            }
          }
        } else {
          const cData = this._crystalImage.data;
          for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
            const p = i * 4;
            const amt = crystalAmount[i];
            if (amt <= 0 || (fog && fog[i] === 0)) {
              cData[p + 3] = 0;
              continue;
            }
            const v = crystalVariant ? crystalVariant[i] : 1;
            const isStarfire = v === 3 || v === 'starfire';
            const isVoltaic = v === 2 || v === 'voltaic';
            if (isStarfire) {
              if (amt > 60) {
                cData[p] = 248;
                cData[p + 1] = 224;
                cData[p + 2] = 148;
              } else {
                cData[p] = 235;
                cData[p + 1] = 122;
                cData[p + 2] = 198;
              }
            } else if (isVoltaic) {
              if (amt > 60) {
                cData[p] = 160;
                cData[p + 1] = 246;
                cData[p + 2] = 255;
              } else {
                cData[p] = 48;
                cData[p + 1] = 216;
                cData[p + 2] = 232;
              }
            } else if (amt > CRYSTAL_CONFIG.viridianMaxAmount * 0.6) {
              cData[p] = 144;
              cData[p + 1] = 232;
              cData[p + 2] = 88;
            } else {
              cData[p] = 64;
              cData[p + 1] = 196;
              cData[p + 2] = 104;
            }
            cData[p + 3] = 225;
          }
        }
        this._crystalCtx.putImageData(this._crystalImage, 0, 0);
        this._lastCrystalSim = sim;
        this._lastCrystalGrid = fog;
        this._lastCrystalVer = crystalVer;
        this._lastCrystalFogVer = crystalFogVer;
      }

      ctx.save();
      ctx.globalAlpha = 0.82;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._crystalCanvas, 0, 0, W, H);
      ctx.restore();
    }

    // Fog of War overlay (cached offscreen by fog.version)
    if (fog) {
      const canSkipFog =
        fogVer !== undefined && this._lastFogSim === sim && this._lastFogGrid === fog && this._lastFogVer === fogVer;

      if (!canSkipFog) {
        const fData32 = this._fogImage32;
        if (fData32) {
          for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
            const vis = fog[i];
            fData32[i] = vis === 0 ? PACKED_FOG_UNEXPLORED : vis === 1 ? PACKED_FOG_EXPLORED : PACKED_FOG_VISIBLE;
          }
        } else {
          const fData = this._fogImage.data;
          for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
            const vis = fog[i];
            const p = i * 4;
            fData[p] = 7;
            fData[p + 1] = 11;
            fData[p + 2] = 18;
            fData[p + 3] = vis === 0 ? 232 : vis === 1 ? 72 : 0;
          }
        }
        this._fogCtx.putImageData(this._fogImage, 0, 0);
        this._lastFogSim = sim;
        this._lastFogGrid = fog;
        this._lastFogVer = fogVer;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._fogCanvas, 0, 0, W, H);
    }

    // Subtle 4x4 tactical grid + soft inner radar bezel vignette (cached offscreen)
    const bezelKey = `${W}x${H}:${this._dpr}`;
    if (this._bezelSizeKey !== bezelKey && this._bezelCtx) {
      this._bezelSizeKey = bezelKey;
      this._bezelCanvas.width = Math.max(1, Math.round(W * this._dpr));
      this._bezelCanvas.height = Math.max(1, Math.round(H * this._dpr));
      const bctx = this._bezelCtx;
      bctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
      bctx.clearRect(0, 0, W, H);
      bctx.strokeStyle = 'rgba(44, 246, 255, 0.055)';
      bctx.lineWidth = 0.7;
      bctx.beginPath();
      for (let q = 1; q < 4; q++) {
        const pos = (q / 4) * W;
        bctx.moveTo(pos, 0);
        bctx.lineTo(pos, H);
        bctx.moveTo(0, pos);
        bctx.lineTo(W, pos);
      }
      bctx.stroke();

      const vig = bctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.36, W * 0.5, H * 0.5, W * 0.72);
      vig.addColorStop(0, 'rgba(5, 8, 14, 0)');
      vig.addColorStop(1, 'rgba(5, 8, 14, 0.42)');
      bctx.fillStyle = vig;
      bctx.fillRect(0, 0, W, H);
    }
  }

  setLens(lens: string): void {
    this.activeLens = lens || 'standard';
  }

  _isTileExplored(fog: Uint8Array | number[] | null, tx: number, tz: number): boolean {
    return isTileExploredInFog(fog, tx, tz);
  }

  _isTileVisible(fog: Uint8Array | number[] | null, tx: number, tz: number): boolean {
    return isTileVisibleInFog(fog, tx, tz);
  }

  _resolveExploredPoint(
    obj: AnyRecord | number[] | null | undefined,
    fog: Uint8Array | number[] | null,
    W: number,
    H: number
  ): { wx: number; wz: number; px: number; py: number } | null {
    const pos = this._entityWorldPos(obj);
    if (!pos) return null;
    if (!this._isTileExplored(fog, Math.floor(pos.wx / TILE_SIZE), Math.floor(pos.wz / TILE_SIZE))) return null;
    return { wx: pos.wx, wz: pos.wz, px: (pos.wx / WORLD_SIZE) * W, py: (pos.wz / WORLD_SIZE) * H };
  }

  _entityWorldPos(obj: AnyRecord | number[] | null | undefined): { wx: number; wz: number } | null {
    return extractEntityWorldPos(obj);
  }

  _drawExpansionInfrastructure(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    fog: Uint8Array | number[] | null,
    W: number,
    H: number,
    timeSec: number
  ): void {
    const worldSys = sim.world || sim.worldMechanics || null;

    // Maglev Freight Rail Loop (smooth filleted path gated by Fog of War exploration)
    const rawRoute = worldSys?.maglevRoute || worldSys?.maglev?.waypoints || sim.maglevRoute || sim.map?.maglevRoute;
    const rawRoutePts = Array.isArray(rawRoute) ? rawRoute : rawRoute?.points || rawRoute?.waypoints || null;
    if (Array.isArray(rawRoutePts) && rawRoutePts.length >= 2) {
      if (this._cachedMaglevRaw !== rawRoutePts || this._cachedMaglevLen !== rawRoutePts.length) {
        this._cachedMaglevRaw = rawRoutePts;
        this._cachedMaglevLen = rawRoutePts.length;
        const worldPts: Array<{ x: number; z: number }> = [];
        for (let pi = 0; pi < rawRoutePts.length; pi++) {
          const p = this._entityWorldPos(rawRoutePts[pi]);
          if (p) worldPts.push({ x: p.wx, z: p.wz });
        }
        const splinePts = buildFilletedMaglevPath(worldPts, 8.0, 6).points;
        this._cachedMaglevPts = splinePts.length >= 2 ? splinePts : worldPts;
      }
      const drawPts = this._cachedMaglevPts;
      const closed = rawRoute?.closed !== false;
      const segLimit = closed ? drawPts.length : drawPts.length - 1;
      let started = false;
      for (let idx = 0; idx < segLimit; idx++) {
        const p0 = drawPts[idx];
        const p1 = drawPts[(idx + 1) % drawPts.length];
        const mx = (p0.x + p1.x) * 0.5;
        const mz = (p0.z + p1.z) * 0.5;
        const explored =
          this._isTileExplored(fog, p0.x / TILE_SIZE, p0.z / TILE_SIZE) ||
          this._isTileExplored(fog, mx / TILE_SIZE, mz / TILE_SIZE) ||
          this._isTileExplored(fog, p1.x / TILE_SIZE, p1.z / TILE_SIZE);
        if (!explored) continue;
        if (!started) {
          ctx.save();
          ctx.strokeStyle = 'rgba(84, 217, 255, 0.32)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          started = true;
        }
        ctx.moveTo((p0.x / WORLD_SIZE) * W, (p0.z / WORLD_SIZE) * H);
        ctx.lineTo((p1.x / WORLD_SIZE) * W, (p1.z / WORLD_SIZE) * H);
      }
      if (started) {
        ctx.stroke();
        ctx.restore();
      }
    }

    // Destructible & Repairable Bridges (sleek slate-steel vs destroyed dashed red vs holo cyan/owner)
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    if (sim.mutators?.bridges !== false) {
      const bridges = worldSys?.bridges ||
        sim.bridges || [
          ...(Array.isArray(sim.map?.bridges) ? sim.map.bridges : []),
          ...(Array.isArray(sim.map?.viaducts) ? sim.map.viaducts : []),
        ];
      for (const br of bridges) {
        if (!br) continue;
        let x0;
        let y0;
        let x1;
        let y1;
        let tx0: number;
        let tz0: number;
        let tx1: number;
        let tz1: number;
        if (Array.isArray(br.tiles) && br.tiles.length > 0) {
          let minTx = Infinity;
          let minTz = Infinity;
          let maxTx = -Infinity;
          let maxTz = -Infinity;
          for (const t of br.tiles) {
            const tx = Array.isArray(t) ? t[0] : t.tx;
            const tz = Array.isArray(t) ? t[1] : t.tz;
            if (tx < minTx) minTx = tx;
            if (tz < minTz) minTz = tz;
            if (tx > maxTx) maxTx = tx;
            if (tz > maxTz) maxTz = tz;
          }
          tx0 = minTx;
          tz0 = minTz;
          tx1 = maxTx;
          tz1 = maxTz;
          x0 = ((minTx + 0.5) / MAP_SIZE) * W;
          y0 = ((minTz + 0.5) / MAP_SIZE) * H;
          x1 = ((maxTx + 0.5) / MAP_SIZE) * W;
          y1 = ((maxTz + 0.5) / MAP_SIZE) * H;
        } else {
          const tx = br.tx ?? Math.floor((br.wx ?? br.x ?? 0) / TILE_SIZE);
          const tz = br.tz ?? Math.floor((br.wz ?? br.z ?? 0) / TILE_SIZE);
          const len = Math.max(2, br.length ?? 6);
          const vertical = br.axis === 'z' || br.axis === 'vertical';
          tx0 = tx;
          tz0 = tz;
          tx1 = vertical ? tx : tx + len - 1;
          tz1 = vertical ? tz + len - 1 : tz;
          x0 = ((tx + 0.5) / MAP_SIZE) * W;
          y0 = ((tz + 0.5) / MAP_SIZE) * H;
          x1 = (((vertical ? tx : tx + len - 1) + 0.5) / MAP_SIZE) * W;
          y1 = (((vertical ? tz + len - 1 : tz) + 0.5) / MAP_SIZE) * H;
        }

        const bridgeExplored =
          this._isTileExplored(fog, tx0, tz0) ||
          this._isTileExplored(fog, (tx0 + tx1) * 0.5, (tz0 + tz1) * 0.5) ||
          this._isTileExplored(fog, tx1, tz1);
        if (!bridgeExplored) continue;

        const memBr = getRememberedBridge(sim, br, playerTeam, !fog, fog);
        const state = memBr.state || (br.destroyed ? 'destroyed' : br.holo ? 'holo' : 'intact');
        const semBr = getSemanticPalette();
        ctx.save();
        ctx.lineCap = 'butt';
        if (state === 'destroyed') {
          ctx.strokeStyle = getActiveColorblindMode() === 'normal' ? 'rgba(255, 71, 87, 0.85)' : semBr.invalidHex;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([2.5, 2]);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        } else if (state === 'holo') {
          const pulse = 0.7 + 0.3 * Math.sin(timeSec * 5.0);
          ctx.strokeStyle = `rgba(44, 246, 255, ${(0.28 * pulse).toFixed(2)})`;
          ctx.lineWidth = 4.2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          ctx.strokeStyle = memBr.holoTeam >= 0 ? this._teamColorHex(sim, memBr.holoTeam) : '#2cf6ff';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(8, 12, 18, 0.85)';
          ctx.lineWidth = 3.6;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          ctx.strokeStyle = '#6f869c';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          // Subtle cyan transit center bar for intact highway bridges
          ctx.strokeStyle = 'rgba(44, 246, 255, 0.88)';
          ctx.lineWidth = 1.05;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Sub-Arterial Tunnels (only when no collapsible choke already handles them & sceneRules is enabled)
    const chokes = worldSys?.collapsibleChokes || sim.map?.collapsibleChokes || [];
    const tunnels = sim.mutators?.sceneRules === false ? [] : Array.isArray(sim.map?.tunnels) ? sim.map.tunnels : [];
    for (const tn of tunnels) {
      if (!tn) continue;
      const pos = this._entityWorldPos(tn.x != null || tn.wx != null || tn.tx != null ? tn : { x: tn.x1, z: tn.z1 });
      if (!pos) continue;
      const coveredByChoke = chokes.some((ch: AnyRecord) => {
        if (!ch || ch.kind !== 'tunnel') return false;
        const cp = this._entityWorldPos(ch);
        return cp ? Math.hypot(cp.wx - pos.wx, cp.wz - pos.wz) <= 6.0 : false;
      });
      if (coveredByChoke) continue;
      if (!this._isTileExplored(fog, Math.floor(pos.wx / TILE_SIZE), Math.floor(pos.wz / TILE_SIZE))) continue;
      drawTunnelChevron(ctx, (pos.wx / WORLD_SIZE) * W, (pos.wz / WORLD_SIZE) * H, '#f5b93b', 1.35);
    }

    // Sector Edge Blast Portals (violet diamonds)
    const edgePortals = Array.isArray(sim.map?.edgePortals) ? sim.map.edgePortals : [];
    for (const ep of edgePortals) {
      if (!ep) continue;
      const pt = this._resolveExploredPoint(ep, fog, W, H);
      if (!pt) continue;
      const { px, py } = pt;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px, py - 3.3);
      ctx.lineTo(px + 3.1, py);
      ctx.lineTo(px, py + 3.3);
      ctx.lineTo(px - 3.1, py);
      ctx.closePath();
      ctx.fillStyle = '#c842ff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(8, 12, 18, 0.92)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
      ctx.restore();
    }

    // Region colours (#78): each quadrant's district style as a bracket in its outer corner, so a region
    // with no district still shows its colour. Map layout only, no live state.
    const districtStyleHex = getDistrictStyleHex();
    if (sim.map?.mapTheme?.districtStyles?.length) {
      const regionStyles = regionStylesForMap(sim.map);
      const arm = Math.min(W, H) * 0.18;
      ctx.save();
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.8;
      const nStyles = Math.max(1, districtStyleHex.length);
      for (let q = 0; q < regionStyles.length; q++) {
        const x0 = q & 1 ? W - 1 : 1;
        const y0 = q & 2 ? H - 1 : 1;
        const sx = q & 1 ? -1 : 1;
        const sy = q & 2 ? -1 : 1;
        const st = regionStyles[q];
        ctx.strokeStyle = districtStyleHex[((st % nStyles) + nStyles) % nStyles] || '#3899ff';
        ctx.beginPath();
        ctx.moveTo(x0, y0 + sy * arm);
        ctx.lineTo(x0, y0);
        ctx.lineTo(x0 + sx * arm, y0);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Explored-only District Style Markers (reflecting theme.districtStyles palette per region)
    const districts = Array.isArray(sim.map?.urbanDistricts) ? sim.map.urbanDistricts : [];
    const nDistrictStyles = Math.max(1, districtStyleHex.length);
    for (let di = 0; di < districts.length; di++) {
      const d = districts[di];
      if (!d || !this._isTileExplored(fog, Math.round(d.cx), Math.round(d.cz))) continue;
      const styleIdx = resolveRegionDistrictStyle(sim.map ?? {}, di, d.cx, d.cz, MAP_SIZE);
      const styleHex =
        districtStyleHex[((styleIdx % nDistrictStyles) + nDistrictStyles) % nDistrictStyles] || '#3899ff';
      const px = ((d.cx * TILE_SIZE + TILE_SIZE * 0.5) / WORLD_SIZE) * W;
      const py = ((d.cz * TILE_SIZE + TILE_SIZE * 0.5) / WORLD_SIZE) * H;
      const rad = clamp(((d.radius || 8) * TILE_SIZE * W) / WORLD_SIZE, 4, 18);
      ctx.save();
      ctx.strokeStyle = styleHex;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = styleHex;
      ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
      ctx.restore();
    }
  }

  _drawExpansionFeatures(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    fog: Uint8Array | number[] | null,
    playerTeam: number,
    W: number,
    H: number,
    _timeSec: number
  ): void {
    const worldSys = sim.world || sim.worldMechanics || null;
    const cacheSys = sim.caches || sim.cacheVaults || sim.cacheVaultSystem || null;
    const hideNewSceneRules = sim.mutators?.sceneRules === false;

    // Tier 3: Garrison Strongpoints (understated muted steel until occupied)
    const garrisons = worldSys?.garrisons || sim.map?.garrisons || [];
    for (const g of garrisons) {
      if (hideNewSceneRules && isNewSceneRuleItem('garrison', g)) continue;
      const pt = this._resolveExploredPoint(g, fog, W, H);
      if (!pt) continue;
      const memG = getRememberedGarrison(sim, g, playerTeam, !fog, fog, pt.wx, pt.wz);
      if (memG.destroyed) continue;
      const owner = memG.owner;
      drawSquareMapBlip(
        ctx,
        pt.px,
        pt.py,
        memG.occupantsCount > 0 && owner >= 0 ? this._teamColorHex(sim, owner) : '#5c6e82'
      );
    }

    // Tier 3: Waystations
    const waystations = worldSys?.waystations || worldSys?.maglev?.waystations || sim.map?.waystations || [];
    for (const ws of waystations) {
      const pt = this._resolveExploredPoint(ws, fog, W, H);
      if (!pt) continue;
      const owner = getRememberedWaystation(sim, ws, playerTeam, !fog, fog, pt.wx, pt.wz).owner;
      drawSquareMapBlip(ctx, pt.px, pt.py, owner >= 0 ? this._teamColorHex(sim, owner) : '#5c6e82');
    }

    // Tier 3: Supply Caches & Drop Pods (compact dot, no bulky boxes)
    const caches = cacheSys?.caches || cacheSys?.items || [];
    for (const c of caches) {
      if (!c) continue;
      const pos = this._entityWorldPos(c);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      if (!c.exposed && !this._isTileExplored(fog, tx, tz)) continue;
      const memC = getRememberedCache(sim, c, playerTeam, !fog, fog, pos.wx, pos.wz);
      if (memC.collected || c.pickedUp) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const isDecoy = c.type === 'voltaic_decoy' || c.armed;
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = isDecoy ? '#ff4757' : '#a8ff4a';
      ctx.fill();
      ctx.strokeStyle = '#080c12';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Tier 2: Guarded Corporate Vaults (compact 6-sided hexagon; omitted once cracked/looted)
    const vaults = cacheSys?.vaults || sim.map?.vaultSpawns || [];
    for (const v of vaults) {
      if (!v) continue;
      const pos = this._entityWorldPos(v);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      if (!v.exposed && !this._isTileExplored(fog, tx, tz)) continue;
      const memV = getRememberedVault(sim, v, playerTeam, !fog, fog, pos.wx, pos.wz);
      if (memV.cracked || memV.opened || v.looted || v.collected) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const locked = (v.guardCount ?? v.guardsAlive ?? v.remainingGuards ?? (memV.unlocked ? 0 : 1)) > 0;
      const r = 3.6;
      ctx.save();
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 - Math.PI / 6;
        const hx = px + Math.cos(a) * r;
        const hy = py + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fillStyle = '#080c12';
      ctx.fill();
      ctx.strokeStyle = locked ? '#ff4757' : '#ffbe4f';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.fillStyle = locked ? '#ff4757' : '#ffbe4f';
      ctx.beginPath();
      ctx.arc(px, py, 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Tier 2: Neutral Tech Landmarks (crisp upward equilateral triangle glyph, strictly explored-gated)
    const landmarks = worldSys?.techLandmarks || sim.map?.techLandmarks || [];
    for (const l of landmarks) {
      if (hideNewSceneRules && isNewSceneRuleItem('techLandmark', l)) continue;
      const pt = this._resolveExploredPoint(l, fog, W, H);
      if (!pt) continue;
      const owner = getRememberedTechLandmark(sim, l, playerTeam, !fog, fog, pt.wx, pt.wz).owner;
      const { px, py } = pt;
      const col = owner >= 0 ? this._teamColorHex(sim, owner) : '#2cf6ff';
      const r = 3.6;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r * 0.88, py + r * 0.65);
      ctx.lineTo(px - r * 0.88, py + r * 0.65);
      ctx.closePath();
      ctx.strokeStyle = '#080c12';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();
    }

    // Tier 2: Sacred Resonators (crisp 4-point star glyph, gated by Fog of War exploration)
    const sacredSites = worldSys?.sacredSites || sim.map?.sacredSites || [];
    for (let i = 0; i < sacredSites.length; i++) {
      const s = sacredSites[i];
      const pt = this._resolveExploredPoint(s, fog, W, H);
      if (!pt) continue;
      const owner = getRememberedSacredSite(sim, s, playerTeam, !fog, fog, pt.wx, pt.wz).owner;
      const col = owner >= 0 ? this._teamColorHex(sim, owner) : '#e2f7ff';
      ctx.save();
      traceFourPointStarPath(ctx, pt.px, pt.py, 4.2, 1.45);
      ctx.strokeStyle = '#080c12';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();
    }

    // Live Moving Maglev Train Blip (visible only within active Fog of War vision)
    const train = worldSys?.maglevTrain || worldSys?.maglev?.train || worldSys?.train || sim.maglevTrain || null;
    if (train && worldSys?.maglev?.active !== false) {
      const pos = this._entityWorldPos(train);
      if (pos && this._isTileVisible(fog, Math.floor(pos.wx / TILE_SIZE), Math.floor(pos.wz / TILE_SIZE))) {
        const px = (pos.wx / WORLD_SIZE) * W;
        const py = (pos.wz / WORLD_SIZE) * H;
        const ang =
          train.angle ??
          train.heading ??
          (typeof train.yaw === 'number' ? Math.PI * 0.5 - train.yaw : Math.atan2(train.vz || 0, train.vx || 1));
        const derailed = Boolean(train.derailed || train.stalled || train.state === 'derailed');
        const docked = train.state === 'docked';
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.fillStyle = '#080c12';
        ctx.fillRect(-5.5, -2.4, 11, 4.8);
        ctx.fillStyle = derailed ? '#ff4757' : docked ? '#3ce86e' : '#f5b93b';
        ctx.fillRect(-4.6, -1.5, 9.2, 3.0);
        ctx.fillStyle = derailed ? '#ffd2d6' : '#2cf6ff';
        ctx.fillRect(2.0, -1.1, 2.4, 2.2);
        ctx.restore();
      }
    }

    // Stealth Parks (Bio-Conservatory concealment glades)
    const stealthParks = sim.hazards?.stealthParks || sim.map?.stealthParks || [];
    for (const sp of stealthParks) {
      const pt = this._resolveExploredPoint(sp, fog, W, H);
      if (!pt) continue;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 65, 48, 0.72)';
      ctx.fill();
      ctx.strokeStyle = '#3ee88b';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }

    // Collapsible Street Chokes / Tunnel Portals / Overhead Gantries
    const chokes = worldSys?.collapsibleChokes || sim.map?.collapsibleChokes || [];
    for (const ch of chokes) {
      if (!ch) continue;
      if (hideNewSceneRules && isNewSceneRuleItem('choke', ch)) continue;
      const pt = this._resolveExploredPoint(ch, fog, W, H);
      if (!pt) continue;
      const memCh = getRememberedChoke(sim, ch, playerTeam, !fog, fog, pt.wx, pt.wz);
      if (memCh.state === 'cleared') continue;
      const { px, py } = pt;
      if (ch.kind === 'tunnel') {
        drawTunnelChevron(ctx, px, py, memCh.state === 'collapsed' ? '#ff4757' : '#f5b93b', 1.45);
      } else {
        ctx.fillStyle = '#080c12';
        ctx.fillRect(px - 2.6, py - 2.0, 5.2, 4.0);
        ctx.fillStyle = memCh.state === 'collapsed' ? '#ff4757' : '#ffaa33';
        ctx.fillRect(px - 2.0, py - 1.4, 4.0, 2.8);
      }
    }

    // Sealable Cryo Relief Pump Stations (strictly FoW-gated & sceneRules-gated)
    const cryoLeaks = hideNewSceneRules ? [] : sim.hazards?.cryoLeaks || sim.map?.cryoLeaks || [];
    for (const cl of cryoLeaks) {
      if (!cl) continue;
      const pxWorld = cl.pumpX ?? cl.x ?? (cl.tx != null ? (cl.tx + 0.5) * TILE_SIZE : null);
      const pzWorld = cl.pumpZ ?? cl.z ?? (cl.tz != null ? (cl.tz + 0.5) * TILE_SIZE : null);
      if (pxWorld == null || pzWorld == null) continue;
      const ptx = Math.floor(pxWorld / TILE_SIZE);
      const ptz = Math.floor(pzWorld / TILE_SIZE);
      const ltx = cl.x != null ? Math.floor(cl.x / TILE_SIZE) : ptx;
      const ltz = cl.z != null ? Math.floor(cl.z / TILE_SIZE) : ptz;
      if (!this._isTileExplored(fog, ptx, ptz) && !this._isTileExplored(fog, ltx, ltz)) continue;
      const memCl = getRememberedCryoLeak(sim, cl, playerTeam, !fog, fog);
      const px = (pxWorld / WORLD_SIZE) * W;
      const py = (pzWorld / WORLD_SIZE) * H;
      const col = memCl.sealed ? '#8bff54' : '#aaf4ff';
      ctx.save();
      traceDiamondPath(ctx, px, py, 3.1);
      ctx.fillStyle = '#080c12';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillRect(px - 0.9, py - 0.9, 1.8, 1.8);
      ctx.restore();
    }

    // Geothermal Vents (strictly explored-gated amber warning triangle, muted green when geo-tapped,
    // as last seen)
    const geoVents = sim.hazards?.geoVents || sim.map?.geoVents || [];
    for (const gv of geoVents) {
      if (!gv) continue;
      const pt = this._resolveExploredPoint(gv, fog, W, H);
      if (!pt) continue;
      const { px, py } = pt;
      const { suppressed } = getRememberedGeoVent(sim, gv, playerTeam, !fog, fog, pt.wx, pt.wz);
      const col = suppressed ? '#70c890' : '#ff9914';
      const r = 3.0;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r * 0.9, py + r * 0.72);
      ctx.lineTo(px - r * 0.9, py + r * 0.72);
      ctx.closePath();
      ctx.fillStyle = '#080c12';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py + 0.5, 1.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Street Transformers (strictly explored-gated violet EMP mark, hidden once seen destroyed)
    const transformers = sim.hazards?.streetTransformers || sim.map?.streetTransformers || [];
    for (const st of transformers) {
      if (!st) continue;
      const pos = this._entityWorldPos(st);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      if (!this._isTileExplored(fog, tx, tz)) continue;
      if (getRememberedTransformer(sim, st, playerTeam, !fog, fog, pos.wx, pos.wz).destroyed) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      ctx.save();
      ctx.fillStyle = '#080c12';
      ctx.fillRect(px - 2.6, py - 2.6, 5.2, 5.2);
      ctx.strokeStyle = '#b34dff';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(px - 2.1, py - 2.1, 4.2, 4.2);
      ctx.fillStyle = '#b34dff';
      ctx.fillRect(px - 0.9, py - 0.9, 1.8, 1.8);
      ctx.restore();
    }
  }

  _drawExpansionRelics(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    fog: Uint8Array | number[] | null,
    playerTeam: number,
    W: number,
    H: number,
    timeSec: number
  ): void {
    const relicSys = sim.relics || sim.relicSystem || null;
    const relics = relicSys?.relics || relicSys?.cores || [];
    if (!Array.isArray(relics) || relics.length === 0) return;

    const unitMap = sim.unitById instanceof Map ? sim.unitById : null;
    const bldgMap = sim.buildingById instanceof Map ? sim.buildingById : null;
    const getUnitById = (id: number): AnyRecord | undefined => {
      if (unitMap) {
        const u = unitMap.get(id);
        return u && !u.dead ? u : undefined;
      }
      for (const u of sim.units || []) {
        if (u && !u.dead && u.id === id) return u;
      }
      return undefined;
    };
    const getBldgById = (id: number): AnyRecord | undefined => {
      if (bldgMap) {
        const b = bldgMap.get(id);
        return b && !b.dead ? b : undefined;
      }
      for (const b of sim.buildings || []) {
        if (b && !b.dead && b.id === id) return b;
      }
      return undefined;
    };

    for (let i = 0; i < relics.length; i++) {
      const r = relics[i];
      if (!r) continue;
      let pos: { wx: number; wz: number } | null = null;
      const isCarried = r.carrierId != null;
      if (isCarried && sim.legends?.bound(r.carrierId)) continue;
      const isSocketed = r.socketBuildingId != null;

      if (isCarried) {
        pos = this._entityWorldPos(getUnitById(r.carrierId)) || this._entityWorldPos(r);
      } else if (isSocketed) {
        pos = this._entityWorldPos(getBldgById(r.socketBuildingId)) || this._entityWorldPos(r);
      } else {
        pos = this._entityWorldPos(r);
      }
      if (!pos) continue;

      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      const globalReveal = isCarried || Boolean(r.exposed) || (r.revealAt != null && (sim.time || 0) >= r.revealAt);
      const friendlySocket = isSocketed && r.socketTeam >= 0 && this._isFriendlyTeam(sim, r.socketTeam);
      if (!globalReveal && !friendlySocket && !this._isTileExplored(fog, tx, tz)) continue;

      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2 + i * 1.1);

      ctx.save();
      if (isCarried) {
        // Expanding carrier beacon visible through Fog of War ONLY while actively carried
        const ringPhase = (timeSec * 1.15 + i * 0.25) % 1;
        const cTeam = r.carrierTeam ?? getUnitById(r.carrierId)?.team ?? -1;
        const ringCol = cTeam >= 0 ? this._teamColorHex(sim, cTeam) : '#2cf6ff';
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = (1 - ringPhase) * 0.88;
        ctx.beginPath();
        ctx.arc(px, py, 4.2 + ringPhase * 9.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crisp 4-point glowing gold Singularity Relic star (no static outer rings)
      const rOut = isCarried ? 4.8 : 4.4 + pulse * 0.4;
      ctx.globalAlpha = 1;
      traceFourPointStarPath(ctx, px, py, rOut, rOut * 0.38);
      ctx.strokeStyle = '#080c12';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = isCarried ? '#ffffff' : '#ffe066';
      ctx.fill();
      ctx.strokeStyle = isCarried ? '#2cf6ff' : '#f5b93b';
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawBreachPortals(ctx: CanvasRenderingContext2D, sim: MinimapSimLike, W: number, H: number, timeSec: number): void {
    if (sim.gameMode !== 'siege_protocol') return;
    const portals = getSiegePortalList(sim);
    if (portals.length === 0) return;

    const wsSnap: WaveSurvivalSnapshot | null =
      typeof sim.waveSurvival?.getSnapshot === 'function' ? sim.waveSurvival.getSnapshot() : null;
    const sem = getSemanticPalette();
    const reducedMotion = isReducedMotionPreferred();
    const isTelegraph = wsSnap?.phase === 'telegraph';
    const isSpawning = wsSnap?.phase === 'spawning';
    const cx = W * 0.5;
    const cy = H * 0.5;

    for (let i = 0; i < portals.length; i++) {
      const portal = portals[i];
      const px = (portal.wx / WORLD_SIZE) * W;
      const py = (portal.wz / WORLD_SIZE) * H;
      const active = (isTelegraph || isSpawning) && isBreachPortalActive(portal, wsSnap);
      const col = active ? (wsSnap?.isBossWave ? sem.enemyHex : sem.warningHex) : '#c842ff';

      ctx.save();
      if (active) {
        const ringPhase = reducedMotion ? 0.42 : (timeSec * 1.35 + i * 0.25) % 1;
        const ringRadius = 5.0 + ringPhase * 10.5;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.7;
        ctx.globalAlpha = reducedMotion ? 0.85 : (1 - ringPhase) * 0.9;
        ctx.beginPath();
        ctx.arc(px, py, ringRadius, 0, Math.PI * 2);
        ctx.stroke();

        // Directional ingress arrow pointing inward from portal toward the Citadel
        const dx = cx - px;
        const dy = cy - py;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / dist;
        const uy = dy / dist;
        const pulseShift = reducedMotion ? 0 : Math.sin(timeSec * 6.0 + i) * 2.0;
        const tailDist = 6.5 + pulseShift;
        const tipDist = 17.5 + pulseShift;
        const tx0 = px + ux * tailDist;
        const ty0 = py + uy * tailDist;
        const tx1 = px + ux * tipDist;
        const ty1 = py + uy * tipDist;
        const perpX = -uy;
        const perpY = ux;

        ctx.globalAlpha = isTelegraph ? 0.94 : 0.72;
        ctx.strokeStyle = '#080c12';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(tx0, ty0);
        ctx.lineTo(tx1, ty1);
        ctx.stroke();

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(tx0, ty0);
        ctx.lineTo(tx1, ty1);
        ctx.stroke();

        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(tx1 + ux * 3.2, ty1 + uy * 3.2);
        ctx.lineTo(tx1 - ux * 2.2 + perpX * 2.8, ty1 - uy * 2.2 + perpY * 2.8);
        ctx.lineTo(tx1 - ux * 2.2 - perpX * 2.8, ty1 - uy * 2.2 - perpY * 2.8);
        ctx.closePath();
        ctx.fill();
      }

      // Persistent Breach Portal diamond glyph
      ctx.globalAlpha = 1;
      traceDiamondPath(ctx, px, py, active ? 4.4 : 3.6);
      ctx.fillStyle = '#080c12';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = active ? 1.6 : 1.25;
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, active ? 1.5 : 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawOrbitalWarning(ctx: CanvasRenderingContext2D, sim: MinimapSimLike, W: number, H: number, timeSec: number): void {
    const d = sim.disasters || sim.disasterSystem || null;
    if (!d) return;
    const summary = typeof d.getVisualState === 'function' ? d.getVisualState() : d;
    const vis = summary.activeDisaster ?? summary;
    if (vis.type === 'meteor_shower' || vis.type === 'gravity_vortex') {
      const progress = fieldProgress(vis);
      ctx.save();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = vis.type === 'meteor_shower' ? '#ffbc42' : '#82edff';
      if (vis.type === 'meteor_shower') {
        for (let i = 0; i < METEORS; i++) {
          const p = meteor(vis, i),
            left = (p.at - progress) * vis.duration;
          if (left < 0 || left > 3.3) continue;
          const x = (p.x * W) / WORLD_SIZE,
            y = (p.z * H) / WORLD_SIZE;
          ctx.beginPath();
          ctx.moveTo(x - 3, y - 3);
          ctx.lineTo(x + 3, y + 3);
          ctx.moveTo(x + 3, y - 3);
          ctx.lineTo(x - 3, y + 3);
          ctx.stroke();
        }
      } else {
        const head = vortex(vis);
        ctx.beginPath();
        for (let i = 0; i <= 12; i++) {
          const p = vortex(vis, progress + ((1 - progress) * i) / 12);
          ctx.lineTo((p.x * W) / WORLD_SIZE, (p.z * H) / WORLD_SIZE);
        }
        ctx.stroke();
        ctx.fillStyle = '#ae89ff';
        ctx.fillRect((head.x * W) / WORLD_SIZE - 2.5, (head.z * H) / WORLD_SIZE - 2.5, 5, 5);
        // The ring grows with the reach of the hole.
        ctx.strokeStyle = '#ae89ff';
        ctx.beginPath();
        ctx.arc((head.x * W) / WORLD_SIZE, (head.z * H) / WORLD_SIZE, (vis.radius * W) / WORLD_SIZE, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    const phase = vis.phase || d.phase || 'idle';
    const type = vis.activeType || vis.type || vis.kind || d.activeType || '';
    const isOrbital =
      phase === 'warning' ||
      (phase === 'impact' && (type === 'orbital' || type === 'orbital_crash' || type === '' || vis.impactTarget)) ||
      Boolean(vis.reentryWarning);
    if (!isOrbital) return;

    const target = vis.impactTarget || d.impactTarget || (vis.wx != null ? vis : null);
    const pos = this._entityWorldPos(target);
    if (!pos) return;

    const px = (pos.wx / WORLD_SIZE) * W;
    const py = (pos.wz / WORLD_SIZE) * H;
    const worldRadius = Math.max(4, Number(vis.radius ?? target?.radius ?? 11.5) * TILE_SIZE * 0.5);
    const pr = Math.max(7, (worldRadius / WORLD_SIZE) * W);

    // Ballistic entry corridor
    const startPos = this._entityWorldPos(vis.corridorStart || vis.freighterStart) || {
      wx: pos.wx - 70,
      wz: pos.wz - 52,
    };
    const sx = (startPos.wx / WORLD_SIZE) * W;
    const sy = (startPos.wz / WORLD_SIZE) * H;
    const dx = px - sx;
    const dy = py - sy;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const halfW = pr * 0.75;

    ctx.save();
    // Corridor cone fill
    ctx.fillStyle = 'rgba(232, 76, 61, 0.16)';
    ctx.beginPath();
    ctx.moveTo(sx + nx * halfW * 1.4, sy + ny * halfW * 1.4);
    ctx.lineTo(px + nx * halfW, py + ny * halfW);
    ctx.lineTo(px - nx * halfW, py - ny * halfW);
    ctx.lineTo(sx - nx * halfW * 1.4, sy - ny * halfW * 1.4);
    ctx.closePath();
    ctx.fill();

    // Animated ballistic centerline
    ctx.strokeStyle = '#ffae2b';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.lineDashOffset = -(timeSec * 28);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.setLineDash([]);

    // Pulsing blast radius reticle
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 8.0);
    ctx.fillStyle = `rgba(255, 71, 87, ${(0.14 + 0.14 * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();

    drawDashedReticleWithTicks(ctx, px, py, pr, pulse > 0.5 ? '#ff4757' : '#f5b93b', 1.8, 4, 0.35, 1.2);
    ctx.restore();
  }

  /**
   * Renders pulsing red/amber target reticles on the minimap during the 2.5s Catalyst Strike
   * windup (#206). Strictly Fog-of-War gated via `getVisibleDoomsdayStrikes`.
   */
  _drawDoomsdayStrikeReticles(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    playerTeam: number,
    ignoreFog: boolean,
    W: number,
    H: number,
    timeSec: number
  ): void {
    const strikes = getVisibleDoomsdayStrikes(sim as unknown as HudSimLike, playerTeam, ignoreFog);
    if (strikes.length === 0) return;

    const sem = getSemanticPalette();
    const stdColors = getActiveColorblindMode() === 'normal';
    const redHex = stdColors ? '#ff4757' : sem.enemyHex;
    const amberHex = stdColors ? '#f5b93b' : sem.warningHex;
    const reducedMotion = isReducedMotionPreferred();
    const blastWorldRadius = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE;
    const pr = Math.max(6, (blastWorldRadius / WORLD_SIZE) * W);

    for (let i = 0; i < strikes.length; i++) {
      const s = strikes[i];
      const px = ((s.x as number) / WORLD_SIZE) * W;
      const py = ((s.z as number) / WORLD_SIZE) * H;
      const totalDelay = Math.max(0.1, s.totalDelay || 2.5);
      const frac = clamp(1 - s.delayRemaining / totalDelay, 0, 1);
      const pulse = reducedMotion ? 0.75 : 0.5 + 0.5 * Math.sin(timeSec * 14 + i * 1.1);
      const col = pulse > 0.5 ? redHex : amberHex;

      ctx.save();
      ctx.fillStyle = `rgba(255, 71, 87, ${(0.14 + 0.16 * pulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();

      // Contracting convergence ring
      const convR = pr * (1.9 - frac * 0.9);
      ctx.strokeStyle = amberHex;
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(px, py, convR, 0, Math.PI * 2);
      ctx.stroke();

      // Dashed red/amber blast ring + crosshair ticks + impact center dot
      ctx.globalAlpha = 1;
      drawDashedReticleWithTicks(ctx, px, py, pr, col, 1.75, 3.5, 0.3, 1.15);

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Renders Starfire Oasis Bloom beacons and strictly FoW-gated hostile MCV transit pings (#203).
   */
  _drawNomadicBeacons(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    playerTeam: number,
    ignoreFog: boolean,
    W: number,
    H: number,
    timeSec: number
  ): void {
    const oases = getVisibleOasisBeacons(sim, playerTeam, ignoreFog);
    const hostileMcvs = getVisibleHostileMcvTransits(sim, playerTeam, ignoreFog);
    if (oases.length === 0 && hostileMcvs.length === 0) return;

    const sem = getSemanticPalette();
    const stdColors = getActiveColorblindMode() === 'normal';
    const reducedMotion = isReducedMotionPreferred();

    for (let i = 0; i < oases.length; i++) {
      const o = oases[i];
      const px = (o.x / WORLD_SIZE) * W;
      const py = (o.z / WORLD_SIZE) * H;
      const pulse = reducedMotion ? 0.35 : (timeSec * 0.85 + i * 0.27) % 1;
      const ringR = 4.2 + pulse * 6.5;

      ctx.save();
      ctx.strokeStyle = '#ff74d8';
      ctx.globalAlpha = (1 - pulse) * 0.75;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(px, py, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#ff74d8';
      ctx.strokeStyle = '#fff1b8';
      ctx.lineWidth = 1.1;
      traceDiamondPath(ctx, px, py, 3.4);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const mcvCol = stdColors ? '#ff4757' : sem.enemyHex;
    const mcvRingCol = stdColors ? '#f5b93b' : sem.warningHex;
    for (let i = 0; i < hostileMcvs.length; i++) {
      const m = hostileMcvs[i];
      const px = (m.x / WORLD_SIZE) * W;
      const py = (m.z / WORLD_SIZE) * H;
      const pulse = reducedMotion ? 0.45 : (timeSec * 1.65 + i * 0.31) % 1;
      const ringR = 4.0 + pulse * 8.0;

      ctx.save();
      ctx.strokeStyle = mcvRingCol;
      ctx.globalAlpha = (1 - pulse) * 0.88;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = mcvCol;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      traceDiamondPath(ctx, px, py, 3.8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * Renders Monolith Siege Citadel perimeter rings & key outer/inner markers (#198, strictly FoW-gated).
   */
  _drawCitadelPerimeter(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    playerTeam: number,
    ignoreFog: boolean,
    W: number,
    H: number,
    timeSec: number
  ): void {
    const state = getVisibleCitadelPerimeterMarkers(sim, playerTeam, ignoreFog);
    if (!state.visible) return;

    const reducedMotion = isReducedMotionPreferred();
    const ringCol =
      state.phase === 'collapsed'
        ? '#ff4757'
        : state.phase === 'inner_keep'
          ? '#ff6b4a'
          : state.phase === 'outer_bailey'
            ? '#f5b93b'
            : '#2cf6ff';

    if (state.center) {
      const cx = (state.center.x / WORLD_SIZE) * W;
      const cy = (state.center.z / WORLD_SIZE) * H;
      const outerR = Math.max(8, (state.outerRadiusWorld / WORLD_SIZE) * W);
      const innerR = Math.max(4, (state.innerRadiusWorld / WORLD_SIZE) * W);
      const pulse = reducedMotion ? 0.65 : 0.55 + 0.35 * Math.sin(timeSec * 3.2);

      ctx.save();
      ctx.strokeStyle = ringCol;
      ctx.globalAlpha = state.phase === 'intact' ? 0.65 : 0.45 + pulse * 0.45;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 2.5]);
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < state.markers.length; i++) {
      const m = state.markers[i];
      if (m.type === 'wall' && i % 2 === 1) continue;
      const px = (m.x / WORLD_SIZE) * W;
      const py = (m.z / WORLD_SIZE) * H;
      const isStrong =
        m.type === 'wallgate' ||
        m.type === 'gate' ||
        m.type === 'wallturret' ||
        m.type === 'turret' ||
        m.type === 'yard';
      ctx.save();
      ctx.fillStyle = m.ring === 'inner' ? '#2cf6ff' : ringCol;
      ctx.globalAlpha = isStrong ? 0.92 : 0.62;
      const sz = isStrong ? 2.6 : 1.6;
      ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
      ctx.restore();
    }
  }

  /**
   * Renders Tactical Gauntlet objective diamonds, checkpoint beacons, skydrops, and FoW-gated alarms (#213).
   */
  _drawGauntletMarkers(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    playerTeam: number,
    ignoreFog: boolean,
    W: number,
    H: number,
    timeSec: number
  ): void {
    const state = getVisibleGauntletMarkers(sim, playerTeam, ignoreFog);
    if (!state.visible) return;
    const reducedMotion = isReducedMotionPreferred();
    const pulse = reducedMotion ? 0.7 : 0.55 + 0.45 * Math.abs(Math.sin(timeSec * 3.4));

    // Strictly FoW-gated sector alarm rings
    for (const sec of state.sectorAlarms) {
      const px = (sec.x / WORLD_SIZE) * W;
      const py = (sec.z / WORLD_SIZE) * H;
      const r = Math.max(6, Math.min(20, (sec.radius / WORLD_SIZE) * W));
      ctx.save();
      ctx.strokeStyle = sec.alarmState === 'alarmed' ? '#ff4757' : '#ffaa3b';
      ctx.globalAlpha = 0.5 + pulse * 0.4;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Checkpoints (hex/circle beacons)
    for (const cp of state.checkpoints) {
      const px = (cp.x / WORLD_SIZE) * W;
      const py = (cp.z / WORLD_SIZE) * H;
      ctx.save();
      ctx.fillStyle = cp.reached ? '#6df28a' : '#2cf6ff';
      ctx.strokeStyle = '#090d12';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Inbound Skydrop reinforcement beacons
    for (const drop of state.skydrops) {
      const px = (drop.x / WORLD_SIZE) * W;
      const py = (drop.z / WORLD_SIZE) * H;
      ctx.save();
      ctx.strokeStyle = '#6df28a';
      ctx.globalAlpha = 0.6 + pulse * 0.35;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 4.5 + pulse * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Primary & secondary objective diamonds
    for (const obj of state.objectives) {
      if (obj.completed) continue;
      const px = (obj.x / WORLD_SIZE) * W;
      const py = (obj.z / WORLD_SIZE) * H;
      const sz = obj.priority === 'primary' ? 4.2 : 3.2;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = obj.priority === 'primary' ? '#2cf6ff' : '#f5b93b';
      ctx.strokeStyle = '#080c12';
      ctx.lineWidth = 1;
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.restore();
    }
  }

  _drawCampaignMarkers(
    ctx: CanvasRenderingContext2D,
    sim: MinimapSimLike,
    W: number,
    H: number,
    timeSec: number
  ): void {
    const rawSim = sim as unknown as {
      campaignRuntime?: CampaignScenarioEngine | null;
      map?: (CampaignGameMap & { isCampaignMap?: boolean }) | null;
    };
    const engine = rawSim.campaignRuntime;
    const cmap = rawSim.map;
    if (!engine || !cmap?.isCampaignMap) return;
    const markers = collectCampaignWorldMarkers(
      engine,
      cmap,
      (sim as { fog?: { isWorldVisible?: (x: number, z: number) => boolean } }).fog
    );
    if (markers.length === 0) return;
    const reducedMotion = isReducedMotionPreferred();
    const pulse = reducedMotion ? 0.75 : 0.55 + 0.45 * Math.abs(Math.sin(timeSec * 3.6));

    for (const m of markers) {
      const px = (m.x / WORLD_SIZE) * W;
      const py = (m.z / WORLD_SIZE) * H;
      const isPrimary = m.tone === 'primary' || m.tone === 'extract';
      const fillHex = m.tone === 'extract' ? '#9eff38' : m.tone === 'primary' ? '#2cf6ff' : '#f5b93b';

      if (isPrimary) {
        ctx.save();
        ctx.strokeStyle = fillHex;
        ctx.globalAlpha = 0.45 + pulse * 0.45;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 5.2 + pulse * 3.0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const sz = isPrimary ? 5.0 : 3.8;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = fillHex;
      ctx.strokeStyle = '#06121a';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.restore();

      ctx.save();
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillStyle = '#06121a';
      ctx.fillText(m.coord, px + 6, py + 4);
      ctx.fillStyle = fillHex;
      ctx.fillText(m.coord, px + 5, py + 3);
      ctx.restore();
    }
  }

  _drawIonStormStatic(ctx: CanvasRenderingContext2D, W: number, H: number, timeSec: number): void {
    ctx.save();
    // Subtle violet-cyan electromagnetic scanline tint
    ctx.fillStyle = 'rgba(130, 52, 220, 0.12)';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(44, 246, 255, 0.08)';
    for (let y = 0; y < H; y += 3) {
      if ((y + Math.floor(timeSec * 36)) % 6 < 2) {
        ctx.fillRect(0, y, W, 1);
      }
    }

    // Travelling EM interference glitch bars
    const seedBase = Math.floor(timeSec * 18);
    for (let i = 0; i < 6; i++) {
      const h = ((seedBase * 37 + i * 73) % 997) / 997;
      const y = h * H;
      const bandH = 1.5 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(200, 66, 255, 0.24)' : 'rgba(44, 246, 255, 0.24)';
      ctx.fillRect(0, y, W, bandH);
    }

    // Crisp sparse EM noise speckles
    ctx.fillStyle = 'rgba(220, 248, 255, 0.28)';
    for (let i = 0; i < 24; i++) {
      const rx = ((seedBase * 131 + i * 193) % 991) / 991;
      const ry = ((seedBase * 257 + i * 97) % 983) / 983;
      ctx.fillRect(rx * W, ry * H, 2, 1);
    }
    ctx.restore();
  }

  _isFriendlyTeam(sim: MinimapSimLike, teamId: number): boolean {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    if (playerTeam < 0) return false;
    if (teamId === playerTeam) return true;
    if (typeof sim.isEnemyTeam === 'function') return !sim.isEnemyTeam(playerTeam, teamId);
    const pAll = sim.teams?.[playerTeam]?.allianceTeam;
    const oAll = sim.teams?.[teamId]?.allianceTeam;
    if (pAll !== undefined && oAll !== undefined) return pAll === oAll;
    return false;
  }

  /** Own-unit marker colour: the Standard-mode tint, or the colour-vision mode's friendly colour. */
  _ownUnitHex(standardHex: string): string {
    return getActiveColorblindMode() === 'normal' ? standardHex : getSemanticPalette().friendlyHex;
  }

  _teamColorHex(sim: MinimapSimLike | null | undefined, team: number): string {
    const teams = Array.isArray(sim?.teams) ? sim.teams : [];
    const teamObj = teams[team] || sim?.players?.[team] || null;
    const defaultFaction = team === 1 ? 'glassbone' : team === 2 ? 'chitin' : 'ironbloom';
    const faction = teamObj?.faction || defaultFaction;
    const isTwoPlayerDistinct =
      teams.length <= 2 &&
      (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));
    if (getActiveColorblindMode() === 'normal' && isTwoPlayerDistinct && team <= 1) {
      return PALETTE.factions[faction]?.primaryHex || (team === 0 ? '#e25236' : '#2b9bf0');
    }
    return getTeamColor(teamObj?.colorIndex ?? team).primaryHex;
  }

  _drawRadarSweep(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    pr: number,
    sweepAngle: number,
    alpha = 1.0
  ): void {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    // A short translucent tail follows the same sweep as the battlefield.
    ctx.fillStyle = '#41f5ed';
    for (let s = 0; s < 6; s++) {
      ctx.globalAlpha = alpha * 0.24 * (1 - s / 6);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, pr, sweepAngle - (s + 1) * 0.13, sweepAngle - s * 0.13);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = alpha;

    // Outer perimeter ring
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.68)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, pr, 0, Math.PI * 2);
    ctx.stroke();

    // Single-radius leading scan beam (center -> perimeter)
    ctx.strokeStyle = 'rgba(214, 255, 255, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAngle) * pr, cy + Math.sin(sweepAngle) * pr);
    ctx.stroke();

    ctx.fillStyle = '#79fff1';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(sweepAngle) * pr, cy + Math.sin(sweepAngle) * pr, 1.35, 0, Math.PI * 2);
    ctx.fill();
    // Center lock dot
    ctx.fillStyle = '#d6ffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawOrbitalSwath(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    dirX: number,
    dirZ: number,
    pr: number,
    timeSec: number,
    alpha = 1.0
  ): void {
    const hw = pr * 1.05;
    const hl = pr * 0.78;
    const ang = Math.atan2(dirZ, dirX);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.globalAlpha = clamp(alpha, 0, 1);

    // Subtle translucent SAR swath fill (along +X = travel direction, +/-Y = cross-track)
    const grad = ctx.createLinearGradient(-hl, 0, hl, 0);
    grad.addColorStop(0, 'rgba(44, 246, 255, 0.02)');
    grad.addColorStop(0.75, 'rgba(44, 246, 255, 0.11)');
    grad.addColorStop(0.92, 'rgba(180, 252, 255, 0.24)');
    grad.addColorStop(1, 'rgba(44, 246, 255, 0.04)');
    ctx.fillStyle = grad;
    ctx.fillRect(-hl, -hw, hl * 2, hw * 2);

    // Sub-sweep pulse bar
    const subX = -hl + ((timeSec * 0.52) % 1.0) * (hl * 2);
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.45)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(subX, -hw * 0.92);
    ctx.lineTo(subX, hw * 0.92);
    ctx.stroke();

    // Primary leading SAR laser bar
    const leadX = hl * 0.76;
    ctx.strokeStyle = 'rgba(218, 255, 255, 0.92)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(leadX, -hw * 0.95);
    ctx.lineTo(leadX, hw * 0.95);
    ctx.stroke();

    // 4 Aerospace corner L-brackets
    const bLen = Math.max(3, Math.min(hw, hl) * 0.32);
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.78)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(-hl, -hw + bLen);
    ctx.lineTo(-hl, -hw);
    ctx.lineTo(-hl + bLen, -hw);
    ctx.moveTo(hl - bLen, -hw);
    ctx.lineTo(hl, -hw);
    ctx.lineTo(hl, -hw + bLen);
    ctx.moveTo(hl, hw - bLen);
    ctx.lineTo(hl, hw);
    ctx.lineTo(hl - bLen, hw);
    ctx.moveTo(-hl + bLen, hw);
    ctx.lineTo(-hl, hw);
    ctx.lineTo(-hl, hw - bLen);
    ctx.stroke();

    // 3 tiny Starshield constellation pips along ground track
    ctx.fillStyle = '#e4ffff';
    for (const px of [-hl * 0.35, hl * 0.25, hl * 0.85]) {
      ctx.beginPath();
      ctx.arc(px, 0, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawCameraFrustum(
    ctx: CanvasRenderingContext2D,
    camera: MinimapCameraLike | null | undefined,
    W: number,
    H: number
  ): void {
    if (!camera) return;
    let corners: number[][] | null = null;
    if (typeof camera.getFrustumGroundQuad === 'function') {
      corners = camera.getFrustumGroundQuad();
    } else if (typeof camera.getGroundFrustumCorners === 'function') {
      corners = camera.getGroundFrustumCorners();
    } else if (camera.steadyInvViewProj || camera.invViewProj) {
      const m = camera.steadyInvViewProj || camera.invViewProj!;
      const ndcCorners = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ];
      corners = [];
      for (const [nx, ny] of ndcCorners) {
        const ray = unprojectRay(nx, ny, m);
        const hit = rayIntersectsPlane(ray, 0);
        if (hit) {
          corners.push([clamp(hit[0], -20, WORLD_SIZE + 20), clamp(hit[2], -20, WORLD_SIZE + 20)]);
        }
      }
    }

    if (!corners || corners.length < 3) return;

    ctx.save();
    ctx.beginPath();
    corners.forEach(([wx, wz], i) => {
      const px = (wx / WORLD_SIZE) * W;
      const py = (wz / WORLD_SIZE) * H;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();

    ctx.strokeStyle = 'rgba(6, 10, 16, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.strokeStyle = '#eef8ff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }
}
