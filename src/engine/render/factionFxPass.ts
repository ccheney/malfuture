/**
 * Pure, read-only, Fog-of-War-safe WebGL2 FX overlay pass for MALFUTURE's 5-faction
 * mechanical asymmetry overhaul:
 *
 *  1. Ironbloom Syndicate  — Blast-Stack thermal rings, Furnace Overpressure (1/2 stacks),
 *                            Molten Slag ground pools with heat shimmer, Siege Anchor lock brackets.
 *  2. Glassbone Collective — Photonic Lattice cyan-gold conduit beams, 10-tile friendly Optical Veil
 *                            ring around Relay Pylons, refractive cloak shimmer helper (`getFactionUnitAlpha`).
 *  3. Chitin Covenant      — Mycelial orchid/acid-green aura rings on Relay Pylons, Sleepers & Leviathans,
 *                            bubbling Corrosive Bile rings, glowing violet cocoon morph auras.
 *  4. Aurelia Directorate  — Translucent cyan-gold hexagonal/rim personal Aegis shield envelopes
 *                            scaled by shieldHp / maxShieldHp with bright impact flashes.
 *  5. Rustborn Nomads      — Glowing amber-orange Scrap Crates with pulsing beacon rings,
 *                            overhead Scrap Tier 1/2 chevrons, taut orange-cyan Magnetic Harpoon
 *                            tether beams, and overhead tactical marks (Bounty, Thermal, Prey).
 *
 * STRICT INVARIANTS:
 *  - Read-only: NEVER mutates simulation state (`sim`, `units`, `buildings`, `photonicLinks`,
 *    `slagPools`, `scrapCrates`, etc.).
 *  - FoW-safe: every enemy link, furnace badge, shield bubble, slag pool, scrap crate, or tether
 *    checks visibility via `observerGate` / `visibilityHelpers` before emitting draw calls.
 *  - Zero per-frame heap allocations in hot render loops (module-level scratch maps & tuples).
 */

import { TILE_SIZE, clamp, lerp } from '../math.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { isPositionalCueVisible } from '../../game/observerGate.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  isViewerTeam,
  type ViewerTeamContext,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { isRenderReducedMotion } from './postProcess.js';
import {
  getUnitVisualScale,
  type CameraLike,
  type CullBounds,
  type RenderEntityData,
  type RenderFogLike,
  type RenderSimulationLike,
  type RendererContext,
  type RgbTuple,
} from './programsAndBuffers.js';
import { isLiveEntity, numVal, optNum, strVal } from './subRendererCommon.js';

export const FACTION_FX_CONSTANTS = Object.freeze({
  CLOAK_FRIENDLY_ALPHA: 0.42,
  CLOAK_HIDDEN_ENEMY_ALPHA: 0.0,
  DECOY_FRIENDLY_ALPHA: 0.68,
  OPTICAL_VEIL_TILES: 10,
  OPTICAL_VEIL_RADIUS_WORLD: 10 * TILE_SIZE,
  SCRAP_CRATE_BASE_RADIUS: 1.05,
  SLAG_POOL_DEFAULT_RADIUS: 2.4,
});

export interface PhotonicLinkLike {
  id?: number | string;
  team?: number;
  fromId?: number;
  toId?: number;
  aId?: number;
  bId?: number;
  x0?: number;
  y0?: number;
  z0?: number;
  x1?: number;
  y1?: number;
  z1?: number;
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
  fromX?: number;
  fromZ?: number;
  toX?: number;
  toZ?: number;
  tier?: number;
  harmonicTier?: number;
}

export interface SlagPoolLike {
  id?: number | string;
  x: number;
  y?: number;
  z: number;
  radius?: number;
  life?: number;
  maxLife?: number;
  timer?: number;
  maxTimer?: number;
  duration?: number;
  team?: number;
}

export interface ScrapCrateLike {
  id?: number | string;
  x?: number;
  wx?: number;
  y?: number;
  z?: number;
  wz?: number;
  amount?: number;
  value?: number;
  life?: number;
  maxLife?: number;
  collected?: boolean;
  consumed?: boolean;
}

export interface FactionFxFogLike extends RenderFogLike {
  isVisibleWorld?: (wx: number, wz: number) => boolean;
}

export interface FactionFxUnitLike extends RenderEntityData {
  shieldHp?: number;
  maxShieldHp?: number;
  shieldRegenDelay?: number;
  shieldHitFlash?: number;
  scrapTier?: number;
  corrosionStacks?: number;
  corrosionTimer?: number;
  anchored?: boolean;
  anchorProgress?: number;
  cloaked?: boolean;
  concealed?: boolean;
  inStealthPark?: boolean;
  inSteamCloud?: boolean;
  firingRevealTimer?: number;
  exposedTimer?: number;
  harpoonedTimer?: number;
  harpoonedById?: number | null;
  bountyTimer?: number;
  thermalMarkTimer?: number;
  preyMarkTimer?: number;
  morphTargetType?: string | null;
  morphProgress?: number;
  isDecoy?: boolean;
  isTowRig?: boolean;
}

export interface FactionFxBuildingLike extends RenderEntityData {
  furnaceStacks?: number;
  harmonicTier?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  shieldRegenDelay?: number;
  shieldHitFlash?: number;
  sleeperState?: string;
  bountyTimer?: number;
  thermalMarkTimer?: number;
  preyMarkTimer?: number;
}

export interface FactionFxTeamLike {
  faction?: string;
  allianceTeam?: number;
  [key: string]: unknown;
}

export interface FactionFxSimLike {
  time?: number;
  localTeam?: number;
  playerTeam?: number;
  teams?: readonly (FactionFxTeamLike | null | undefined)[] | null;
  units?: readonly (FactionFxUnitLike | RenderEntityData | null | undefined)[] | null;
  buildings?: readonly (FactionFxBuildingLike | RenderEntityData | null | undefined)[] | null;
  map?: {
    getHeightAt?: (wx: number, wz: number) => number;
    getHeightAtWorld?: (wx: number, wz: number) => number;
  } | null;
  fog?: FactionFxFogLike | ArrayLike<number> | null;
  isAllyTeam?: (a: number, b: number) => boolean;
  isEnemyTeam?: (a: number, b: number) => boolean;
  getFaction?: (team: number) => { id?: string } | null | undefined;
  hazards?: {
    isUnitConcealed?: (u: VisibilityUnitLike, viewerTeam: number) => boolean;
    [key: string]: unknown;
  } | null;
  photonicLinks?: readonly (PhotonicLinkLike | null | undefined)[] | null;
  slagPools?: readonly (SlagPoolLike | null | undefined)[] | null;
  scrapCrates?: readonly (ScrapCrateLike | null | undefined)[] | null;
  sleepers?: {
    isVisibleToTeam?: (sleeperOrId: VisibilityBuildingLike | number | string, viewerTeam: number) => boolean;
  } | null;
}

export interface FactionFxRendererLike extends Pick<
  RendererContext,
  '_pushFxQuadRaw' | '_pushGroundLine' | '_pushTaperedBeam' | '_pushBillboardQuad'
> {
  ignoreFog?: boolean;
  _ambientCullBounds?: CullBounds | null;
  sampleTerrainHeight?: (wx: number, wz: number) => number;
  _isWorldVisible?: (sim: RenderSimulationLike | null | undefined, wx: number, wz: number) => boolean;
  _isFriendlyTeam?: (sim: RenderSimulationLike | null | undefined, teamId: number) => boolean;
  _pushVerticalColumn?: RendererContext['_pushVerticalColumn'];
}

export interface FactionFxViewContext {
  camera: CameraLike;
  time?: number;
  alpha?: number;
  fxBounds?: CullBounds | null;
  viewerTeam?: number;
  ignoreFog?: boolean;
  reducedMotion?: boolean;
}

// ---- Frozen palette tuples (zero per-frame allocations) ----

const COL_IRON_THERMAL: RgbTuple = [1.0, 0.58, 0.14];
const COL_IRON_REDLINE: RgbTuple = [1.0, 0.28, 0.06];
const COL_IRON_CORE: RgbTuple = [1.0, 0.84, 0.32];
const COL_SLAG_MAGMA: RgbTuple = [1.0, 0.34, 0.06];
const COL_SLAG_CRUST: RgbTuple = [1.0, 0.68, 0.16];
const COL_SLAG_SHIMMER: RgbTuple = [1.0, 0.82, 0.34];
const COL_ANCHOR_LOCK: RgbTuple = [1.0, 0.62, 0.14];
const COL_ANCHOR_BRACE: RgbTuple = [0.96, 0.78, 0.36];

const COL_PHOTONIC_CYAN: RgbTuple = [0.18, 0.92, 1.0];
const COL_PHOTONIC_GOLD_CORE: RgbTuple = [0.96, 0.96, 0.62];
const COL_PHOTONIC_PULSE: RgbTuple = [1.0, 0.9, 0.48];
const COL_OPTICAL_VEIL: RgbTuple = [0.24, 0.88, 1.0];
const COL_CLOAK_SHIMMER: RgbTuple = [0.36, 0.94, 1.0];

const COL_CHITIN_ACID: RgbTuple = [0.54, 1.0, 0.22];
const COL_CHITIN_ORCHID: RgbTuple = [0.84, 0.28, 1.0];
const COL_BILE_RING: RgbTuple = [0.46, 0.98, 0.18];
const COL_BILE_POOL: RgbTuple = [0.32, 0.86, 0.14];
const COL_BILE_BUBBLE: RgbTuple = [0.72, 1.0, 0.36];
const COL_COCOON_GLOW: RgbTuple = [0.76, 0.24, 1.0];
const COL_COCOON_RIM: RgbTuple = [0.9, 0.42, 1.0];

const COL_AEGIS_CYAN: RgbTuple = [0.28, 0.92, 1.0];
const COL_AEGIS_GOLD_BRIGHT: RgbTuple = [1.0, 0.94, 0.68];
const COL_AEGIS_FLASH: RgbTuple = [1.0, 0.98, 0.86];

const COL_SCRAP_AMBER: RgbTuple = [1.0, 0.56, 0.12];
const COL_SCRAP_GOLD: RgbTuple = [1.0, 0.82, 0.22];
const COL_SCRAP_MOLTEN: RgbTuple = [1.0, 0.44, 0.08];
const COL_HARPOON_ORANGE: RgbTuple = [1.0, 0.54, 0.12];
const COL_HARPOON_CYAN: RgbTuple = [0.24, 0.96, 1.0];

const COL_MARK_BOUNTY: RgbTuple = [1.0, 0.84, 0.18];
const COL_MARK_THERMAL: RgbTuple = [1.0, 0.32, 0.08];
const COL_MARK_PREY: RgbTuple = [0.88, 0.28, 1.0];

// ---- Module-level reusable scratch storage (zero per-frame heap allocations) ----

const _unitByIdScratch = new Map<number, FactionFxUnitLike>();
const _buildingByIdScratch = new Map<number, FactionFxBuildingLike>();
const _ironPowerScratch: FactionFxBuildingLike[] = [];
const _ironStokedScratch: FactionFxBuildingLike[] = [];
const _rgbScratch: [number, number, number] = [0, 0, 0];
const _viewerCtxScratch: ViewerTeamContext = {
  localTeam: 0,
  ignoreFog: false,
  isAllyTeam: undefined,
};

let _activeSimForAllyCheck: FactionFxSimLike | null = null;
let _activeRendererForAllyCheck: FactionFxRendererLike | null = null;

function resolveAllyTeamCheck(a: number, b: number): boolean {
  const sim = _activeSimForAllyCheck;
  if (!sim) return a === b;
  if (typeof sim.isAllyTeam === 'function') {
    return Boolean(sim.isAllyTeam(a, b));
  }
  if (typeof sim.isEnemyTeam === 'function') {
    return !sim.isEnemyTeam(a, b);
  }
  const pAll = sim.teams?.[a]?.allianceTeam as number | undefined;
  const oAll = sim.teams?.[b]?.allianceTeam as number | undefined;
  if (pAll !== undefined && oAll !== undefined) {
    return pAll === oAll;
  }
  const renderer = _activeRendererForAllyCheck;
  if (renderer && typeof renderer._isFriendlyTeam === 'function' && a === (sim.localTeam ?? sim.playerTeam ?? 0)) {
    return Boolean(renderer._isFriendlyTeam(sim as unknown as RenderSimulationLike, b));
  }
  return a === b;
}

function isFriendlyTeamToViewer(
  sim: FactionFxSimLike | null | undefined,
  renderer: FactionFxRendererLike | null | undefined,
  viewerTeam: number,
  entityTeam: number | undefined
): boolean {
  if (viewerTeam < 0) return true;
  if (entityTeam === undefined || entityTeam < 0) return false;
  if (entityTeam === viewerTeam) return true;
  _activeSimForAllyCheck = sim ?? null;
  _activeRendererForAllyCheck = renderer ?? null;
  _viewerCtxScratch.localTeam = viewerTeam;
  _viewerCtxScratch.ignoreFog = false;
  _viewerCtxScratch.isAllyTeam = resolveAllyTeamCheck;
  const result = isViewerTeam(entityTeam, _viewerCtxScratch);
  _activeSimForAllyCheck = null;
  _activeRendererForAllyCheck = null;
  return result;
}

function isPointVisibleToViewer(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike | null | undefined,
  wx: number,
  wz: number,
  ignoreFog: boolean
): boolean {
  if (ignoreFog) return true;
  const rawFog = sim?.fog;
  if (rawFog && !Array.isArray(rawFog) && !ArrayBuffer.isView(rawFog)) {
    const fog = rawFog as FactionFxFogLike;
    if (typeof fog.isWorldVisible === 'function') {
      return isPositionalCueVisible(sim, false, wx, wz);
    }
    if (typeof fog.isVisibleWorld === 'function') {
      return Boolean(fog.isVisibleWorld(wx, wz));
    }
  }
  if (typeof renderer._isWorldVisible === 'function') {
    return Boolean(renderer._isWorldVisible(sim as unknown as RenderSimulationLike, wx, wz));
  }
  return true;
}

function isUnitVisibleToViewer(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  u: FactionFxUnitLike,
  ux: number,
  uz: number,
  viewerTeam: number,
  ignoreFog: boolean
): boolean {
  if (!isLiveEntity(u)) return false;
  if (ignoreFog || viewerTeam < 0) return true;
  const uTeam = numVal(u.team, -1);
  if (isFriendlyTeamToViewer(sim, renderer, viewerTeam, uTeam)) return true;
  if (!isPointVisibleToViewer(renderer, sim, ux, uz, false)) return false;
  if (
    isEnemyUnitConcealedToViewer(
      u as unknown as VisibilityUnitLike,
      sim as unknown as VisibilitySimLike,
      viewerTeam,
      false
    )
  ) {
    return false;
  }
  return getFactionUnitAlpha(u, viewerTeam, sim, false) > 0;
}

function isBuildingVisibleToViewer(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  b: FactionFxBuildingLike,
  bx: number,
  bz: number,
  viewerTeam: number,
  ignoreFog: boolean
): boolean {
  if (!isLiveEntity(b)) return false;
  if (ignoreFog || viewerTeam < 0) return true;
  const bTeam = numVal(b.team, -1);
  if (isFriendlyTeamToViewer(sim, renderer, viewerTeam, bTeam)) return true;
  if (
    isEnemySleeperHiddenToViewer(
      b as unknown as VisibilityBuildingLike,
      sim as unknown as VisibilitySimLike,
      viewerTeam,
      false
    )
  ) {
    return false;
  }
  return isPointVisibleToViewer(renderer, sim, bx, bz, false);
}

function getEntityFaction(
  sim: FactionFxSimLike | null | undefined,
  entity: { faction?: string; team?: number }
): string {
  if (typeof entity.faction === 'string' && entity.faction.length > 0) {
    return entity.faction;
  }
  const teamId = entity.team;
  if (typeof teamId === 'number' && teamId >= 0) {
    const teamFaction = sim?.teams?.[teamId]?.faction;
    if (typeof teamFaction === 'string' && teamFaction.length > 0) {
      return teamFaction;
    }
    if (typeof sim?.getFaction === 'function') {
      const f = sim.getFaction(teamId);
      if (f && typeof f.id === 'string') return f.id;
    }
  }
  return '';
}

function sampleHeight(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike | null | undefined,
  wx: number,
  wz: number
): number {
  if (typeof renderer.sampleTerrainHeight === 'function') {
    return renderer.sampleTerrainHeight(wx, wz);
  }
  if (typeof sim?.map?.getHeightAtWorld === 'function') {
    return sim.map.getHeightAtWorld(wx, wz);
  }
  if (typeof sim?.map?.getHeightAt === 'function') {
    return sim.map.getHeightAt(wx, wz);
  }
  return 0;
}

function inCullBounds(bounds: CullBounds | null, wx: number, wz: number, pad: number): boolean {
  if (!bounds) return true;
  return wx + pad >= bounds.minX && wx - pad <= bounds.maxX && wz + pad >= bounds.minZ && wz - pad <= bounds.maxZ;
}

function emitGroundRect(
  renderer: FactionFxRendererLike,
  cx: number,
  y: number,
  cz: number,
  halfW: number,
  halfD: number,
  col: RgbTuple,
  emissive: number,
  alpha: number,
  mode: number,
  paramY = 1,
  paramZ = 0
): void {
  const minX = cx - halfW;
  const maxX = cx + halfW;
  const minZ = cz - halfD;
  const maxZ = cz + halfD;
  renderer._pushFxQuadRaw(
    minX,
    y,
    minZ,
    maxX,
    y,
    minZ,
    maxX,
    y,
    maxZ,
    minX,
    y,
    maxZ,
    col[0],
    col[1],
    col[2],
    emissive,
    alpha,
    mode,
    0,
    paramY,
    paramZ
  );
}

function emitGroundDisc(
  renderer: FactionFxRendererLike,
  cx: number,
  y: number,
  cz: number,
  radius: number,
  col: RgbTuple,
  emissive: number,
  alpha: number,
  mode: number,
  paramY = 1,
  paramZ = 0
): void {
  emitGroundRect(renderer, cx, y, cz, radius, radius, col, emissive, alpha, mode, paramY, paramZ);
}

function blendColorIntoScratch(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  const k = clamp(t, 0, 1);
  _rgbScratch[0] = lerp(a[0], b[0], k);
  _rgbScratch[1] = lerp(a[1], b[1], k);
  _rgbScratch[2] = lerp(a[2], b[2], k);
  return _rgbScratch;
}

function getBuildingCenterX(b: FactionFxBuildingLike): number {
  if (typeof b.x === 'number' && Number.isFinite(b.x)) return b.x;
  const def = BUILDINGS[strVal(b.type)];
  const wTiles = b.w ?? def?.w ?? 2;
  return ((b.tx ?? 0) + wTiles * 0.5) * TILE_SIZE;
}

function getBuildingCenterZ(b: FactionFxBuildingLike): number {
  if (typeof b.z === 'number' && Number.isFinite(b.z)) return b.z;
  const def = BUILDINGS[strVal(b.type)];
  const hTiles = b.h ?? def?.h ?? 2;
  return ((b.tz ?? 0) + hTiles * 0.5) * TILE_SIZE;
}

function getBuildingHalfW(b: FactionFxBuildingLike): number {
  const def = BUILDINGS[strVal(b.type)];
  return (b.w ?? def?.w ?? 2) * TILE_SIZE * 0.5;
}

function getBuildingHalfD(b: FactionFxBuildingLike): number {
  const def = BUILDINGS[strVal(b.type)];
  return (b.h ?? def?.h ?? 2) * TILE_SIZE * 0.5;
}

function getBuildingHalfRadius(b: FactionFxBuildingLike): number {
  return Math.max(getBuildingHalfW(b), getBuildingHalfD(b));
}

function getUnitRadius(u: FactionFxUnitLike): number {
  const uType = strVal(u.type);
  const unitDef = UNITS[uType];
  const rawRad = u.radius ?? unitDef?.radius ?? 0.65;
  return rawRad * getUnitVisualScale(uType) + 0.2;
}

/**
 * Pure, read-only refractive cloak shimmer alpha helper for units.
 *
 * - Returns `0.42` for friendly (or observer-viewed) stealthed/cloaked units.
 * - Returns `0.0` for unrevealed enemy cloaked/concealed units.
 * - Returns `1.0` for normal visible units (or revealed/firing cloaked units).
 */
export function getFactionUnitAlpha(
  unit: FactionFxUnitLike | null | undefined,
  viewerTeam: number,
  sim: FactionFxSimLike | null | undefined,
  ignoreFog = false
): number {
  if (!unit || !isLiveEntity(unit)) return 0.0;
  const visSim = sim as unknown as VisibilitySimLike | null | undefined;
  const visUnit = unit as unknown as VisibilityUnitLike;
  const isObserver = ignoreFog || viewerTeam < 0;
  const isFriendly = !isObserver && isFriendlyTeamToViewer(sim, null, viewerTeam, unit.team);

  const revealed = numVal(unit.firingRevealTimer, 0) > 0 || numVal(unit.exposedTimer, 0) > 0;
  const rawStealthed =
    !revealed && Boolean(unit.stealthed || unit.cloaked || unit.concealed || unit.inStealthPark || unit.inSteamCloud);

  if (isObserver || isFriendly) {
    if (rawStealthed) return FACTION_FX_CONSTANTS.CLOAK_FRIENDLY_ALPHA;
    if (unit.isDecoy) return FACTION_FX_CONSTANTS.DECOY_FRIENDLY_ALPHA;
    return 1.0;
  }

  // Non-allied viewer: strictly hide any concealed or unrevealed cloaked enemy unit.
  if (rawStealthed || isEnemyUnitConcealedToViewer(visUnit, visSim, viewerTeam, false)) {
    return FACTION_FX_CONSTANTS.CLOAK_HIDDEN_ENEMY_ALPHA;
  }

  return 1.0;
}

function interpCoord(prev: unknown, cur: unknown, alpha: number): number {
  const c = numVal(cur, 0);
  return lerp(numVal(prev, c), c, alpha);
}

function emitPersonalAegisShield(
  renderer: FactionFxRendererLike,
  camera: CameraLike,
  cx: number,
  groundY: number,
  cz: number,
  envRadius: number,
  centerOffsetY: number,
  shieldHp: number,
  maxShieldHp: number,
  impactFlash: number
): void {
  const denom = Math.max(maxShieldHp, shieldHp, 1);
  const ratio = clamp(shieldHp / denom, 0.05, 1.0);
  const flash = clamp(impactFlash, 0, 1);
  const recharging = ratio < 0.98;

  // Keep idle full-shield units & buildings visually clean (no yellow vertical hoops or loud ground hexes).
  // Real 3D geodesic hex domes render in wave2Renderer._drawAegisHexDomes during impact & recharge.
  if (flash <= 0.04 && !recharging) return;

  const alpha = clamp(0.1 + 0.16 * ratio + flash * 0.24, 0.08, 0.48);
  const emissive = 1.0 + ratio * 0.35 + flash * 1.15;
  const shimmerCol = blendColorIntoScratch(COL_AEGIS_CYAN, COL_AEGIS_FLASH, flash * 0.72);

  // Subtle grounded translucent cyan-gold under-shimmer during recharge or impact (Mode 1 soft glow)
  emitGroundDisc(renderer, cx, groundY + 0.06, cz, envRadius * 0.96, shimmerCol, emissive, alpha, 1.0);

  // Brief soft impact flash glow on shield hit (never a permanent billboarded ring)
  if (flash > 0.05) {
    const impactCol = flash > 0.5 ? COL_AEGIS_FLASH : COL_AEGIS_GOLD_BRIGHT;
    renderer._pushBillboardQuad(
      cx,
      groundY + centerOffsetY,
      cz,
      envRadius * 0.84,
      envRadius * 0.84,
      camera,
      impactCol,
      emissive + 0.75,
      flash * 0.42,
      1.0,
      0
    );
  }
}

function emitOverheadTacticalMarks(
  renderer: FactionFxRendererLike,
  camera: CameraLike,
  cx: number,
  topY: number,
  groundY: number,
  cz: number,
  rad: number,
  entity: { bountyTimer?: number; thermalMarkTimer?: number; preyMarkTimer?: number },
  time: number,
  reducedMotion: boolean,
  camRx: number,
  camRy: number,
  camRz: number,
  camUx: number,
  camUy: number,
  camUz: number
): void {
  const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 7.0);
  let yCursor = topY;

  // Rustborn Bounty Mark — gold crosshair
  if (numVal(entity.bountyTimer, 0) > 0) {
    const arm = 0.28 + 0.04 * pulse;
    const w = 0.042;
    renderer._pushTaperedBeam(
      cx - camRx * arm,
      yCursor - camRy * arm,
      cz - camRz * arm,
      cx + camRx * arm,
      yCursor + camRy * arm,
      cz + camRz * arm,
      w,
      w,
      camera,
      COL_MARK_BOUNTY,
      2.1,
      0.94,
      0.0,
      1
    );
    renderer._pushTaperedBeam(
      cx - camUx * arm,
      yCursor - camUy * arm,
      cz - camUz * arm,
      cx + camUx * arm,
      yCursor + camUy * arm,
      cz + camUz * arm,
      w,
      w,
      camera,
      COL_MARK_BOUNTY,
      2.1,
      0.94,
      0.0,
      1
    );
    renderer._pushBillboardQuad(
      cx,
      yCursor,
      cz,
      0.26 + 0.03 * pulse,
      0.26 + 0.03 * pulse,
      camera,
      COL_MARK_BOUNTY,
      1.95,
      0.86,
      9.0,
      1
    );
    yCursor += 0.42;
  }

  // Ironbloom Thermal Vulnerability — red-orange lock
  if (numVal(entity.thermalMarkTimer, 0) > 0) {
    const sz = 0.34 + 0.04 * pulse;
    renderer._pushBillboardQuad(cx, yCursor, cz, sz, sz, camera, COL_MARK_THERMAL, 2.2, 0.92, 8.0, 1);
    renderer._pushBillboardQuad(cx, yCursor, cz, sz * 0.58, sz * 0.58, camera, COL_IRON_CORE, 2.1, 0.85, 9.0, 1);
    yCursor += 0.42;
  }

  // Chitin Prey Scent — ethereal swirling pheromone mist, floating spore crest & rising spectral wisps
  if (numVal(entity.preyMarkTimer, 0) > 0) {
    const preySeed = (cx * 0.37 + cz * 0.53) % 6.283185;
    const mistR = rad * (1.58 + 0.14 * pulse);
    emitGroundDisc(renderer, cx, groundY + 0.11, cz, mistR, COL_MARK_PREY, 1.55, 0.72, 36.0, 0.0, preySeed);

    const crestSz = 0.4 + 0.05 * pulse;
    const crestY = yCursor + (reducedMotion ? 0 : Math.sin(time * 3.1 + preySeed) * 0.07);
    renderer._pushBillboardQuad(cx, crestY, cz, crestSz, crestSz, camera, COL_MARK_PREY, 1.85, 0.88, 37.0, 1);

    if (!reducedMotion) {
      for (let w = 0; w < 3; w++) {
        const cyc = (time * 0.62 + preySeed * 0.19 + w * 0.333) % 1.0;
        const swirlAng = preySeed + w * 2.0944 + time * 1.45 + cyc * 1.9;
        const orbitR = rad * (0.45 + 0.42 * (1.0 - cyc * 0.55));
        const wx = cx + Math.cos(swirlAng) * orbitR;
        const wz = cz + Math.sin(swirlAng) * orbitR;
        const wy = groundY + 0.25 + cyc * (topY - groundY + 0.55);
        const fade = Math.sin(cyc * Math.PI);
        const wSz = (0.12 + 0.09 * fade) * (w === 1 ? 0.85 : 1.0);
        const wCol = w === 2 ? COL_CHITIN_ACID : COL_MARK_PREY;
        renderer._pushBillboardQuad(wx, wy, wz, wSz, wSz, camera, wCol, 1.8, 0.56 * fade, 1.0, 0);
      }
    }
  }
}

function emitBuildingMechanicsFx(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  camera: CameraLike,
  time: number,
  viewerTeam: number,
  ignoreFog: boolean,
  reducedMotion: boolean,
  bounds: CullBounds | null,
  camRx: number,
  camRy: number,
  camRz: number,
  camUx: number,
  camUy: number,
  camUz: number
): void {
  const buildings = sim.buildings;
  if (!buildings || buildings.length === 0) return;

  _ironPowerScratch.length = 0;
  _ironStokedScratch.length = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i] as FactionFxBuildingLike | undefined;
    if (!b || !isLiveEntity(b)) continue;

    const bx = getBuildingCenterX(b);
    const bz = getBuildingCenterZ(b);
    const halfR = getBuildingHalfRadius(b);
    const bType = strVal(b.type);
    const bTeam = numVal(b.team, -1);
    const faction = getEntityFaction(sim, b);
    const extraPad =
      bType === 'relay_pylon' && faction === 'glassbone' ? FACTION_FX_CONSTANTS.OPTICAL_VEIL_RADIUS_WORLD : halfR + 3.0;

    if (!inCullBounds(bounds, bx, bz, extraPad)) continue;
    if (!isBuildingVisibleToViewer(renderer, sim, b, bx, bz, viewerTeam, ignoreFog)) continue;

    const groundY = optNum(b.y) ?? sampleHeight(renderer, sim, bx, bz);
    const isBuilt = (b.buildProgress ?? 1) >= 0.99;
    const isOnline = isBuilt && !b.poweredOff;
    const seed = numVal(b.id, i + 1) * 0.73;
    const slowPulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 2.8 + seed);
    const fastPulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 6.2 + seed);

    // 1. Ironbloom: Blast-Stack ambient thermal apron + Furnace Overpressure forged perimeter frames (1/2+ stacks)
    const furnaceStacks = Math.floor(numVal(b.furnaceStacks, 0));
    const halfW = getBuildingHalfW(b);
    const halfD = getBuildingHalfD(b);
    if (bType === 'power' && faction === 'ironbloom' && isOnline) {
      const pad = 0.42 + 0.05 * slowPulse;
      emitGroundRect(
        renderer,
        bx,
        groundY + 0.07,
        bz,
        halfW + pad,
        halfD + pad,
        COL_IRON_THERMAL,
        1.2,
        0.34 + 0.08 * slowPulse,
        14.0,
        1.65,
        seed
      );
      _ironPowerScratch.push(b);
    }
    if (furnaceStacks >= 1) {
      if (furnaceStacks === 1) {
        // Stoked (1 stack): crisp forged rectangular thermal rail + corner clamps + travelling heat surge
        emitGroundRect(
          renderer,
          bx,
          groundY + 0.09,
          bz,
          halfW + 0.56,
          halfD + 0.56,
          COL_IRON_THERMAL,
          1.5,
          0.56 + 0.1 * slowPulse,
          14.0,
          2.0,
          seed
        );
      } else {
        // Redline Overpressure (2+ stacks): under-slab ember bleed + double-rail thermal casing + outer vent brackets
        emitGroundRect(
          renderer,
          bx,
          groundY + 0.07,
          bz,
          halfW + 0.42,
          halfD + 0.42,
          COL_IRON_REDLINE,
          1.45,
          0.36 + 0.1 * fastPulse,
          14.0,
          1.65,
          seed
        );
        emitGroundRect(
          renderer,
          bx,
          groundY + 0.09,
          bz,
          halfW + 0.58,
          halfD + 0.58,
          COL_IRON_THERMAL,
          1.85,
          0.74 + 0.12 * fastPulse,
          14.0,
          3.0,
          seed
        );
        const outerPad = 0.86 + 0.16 * fastPulse;
        emitGroundRect(
          renderer,
          bx,
          groundY + 0.11,
          bz,
          halfW + outerPad,
          halfD + outerPad,
          COL_IRON_REDLINE,
          2.05,
          0.52 * (0.68 + 0.32 * (1.0 - fastPulse)),
          14.0,
          3.2,
          seed
        );
      }
      _ironStokedScratch.push(b);
    }

    // 2. Glassbone: 10-tile Optical Veil ring around friendly (or observer-viewed) Relay Pylons
    if (bType === 'relay_pylon' && faction === 'glassbone' && isOnline) {
      const canSeeVeil = ignoreFog || viewerTeam < 0 || isFriendlyTeamToViewer(sim, renderer, viewerTeam, bTeam);
      if (canSeeVeil) {
        const veilR = FACTION_FX_CONSTANTS.OPTICAL_VEIL_RADIUS_WORLD;
        emitGroundDisc(renderer, bx, groundY + 0.08, bz, veilR, COL_OPTICAL_VEIL, 1.0, 0.14 + 0.04 * slowPulse, 3.0);
        if (numVal(b.harmonicTier, 0) >= 1) {
          const baseR = halfR + 0.55;
          emitGroundDisc(
            renderer,
            bx,
            groundY + 0.11,
            bz,
            baseR,
            COL_PHOTONIC_GOLD_CORE,
            1.6,
            0.42 + 0.1 * slowPulse,
            9.0,
            0.0,
            seed
          );
        }
      }
    }

    // 3. Chitin: ethereal swirling mycelial pheromone mist around relay_pylon and sleeper
    if (faction === 'chitin' && (bType === 'relay_pylon' || bType === 'sleeper') && isBuilt) {
      const outerR = halfR + 1.25 + 0.18 * slowPulse;
      emitGroundDisc(
        renderer,
        bx,
        groundY + 0.08,
        bz,
        outerR,
        COL_CHITIN_ACID,
        1.25,
        0.44 + 0.1 * slowPulse,
        36.0,
        2.0,
        seed
      );
    }

    // 4. Aurelia (or any shielded completed non-dome structure): personal Aegis shield impact/recharge cue
    const bShield = numVal(b.shieldHp, 0);
    if (isBuilt && bType !== 'aegis_dome' && bShield > 0) {
      const impactFlash = Math.max(numVal(b.hitFlash, 0), numVal(b.shieldHitFlash, 0));
      emitPersonalAegisShield(
        renderer,
        camera,
        bx,
        groundY,
        bz,
        halfR + 0.45,
        Math.max(1.2, halfR * 0.65),
        bShield,
        numVal(b.maxShieldHp, bShield),
        impactFlash
      );
    }

    // 5. Overhead tactical marks on marked structures
    if (numVal(b.bountyTimer, 0) > 0 || numVal(b.thermalMarkTimer, 0) > 0 || numVal(b.preyMarkTimer, 0) > 0) {
      emitOverheadTacticalMarks(
        renderer,
        camera,
        bx,
        groundY + Math.max(2.6, halfR + 1.1),
        groundY,
        bz,
        halfR + 0.4,
        b,
        time,
        reducedMotion,
        camRx,
        camRy,
        camRz,
        camUx,
        camUy,
        camUz
      );
    }
  }

  emitIronbloomThermalConduits(renderer, sim, camera, time, reducedMotion);
  _ironPowerScratch.length = 0;
  _ironStokedScratch.length = 0;
}

function emitIronbloomThermalConduits(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  camera: CameraLike,
  time: number,
  reducedMotion: boolean
): void {
  if (_ironPowerScratch.length === 0 || _ironStokedScratch.length === 0) return;

  for (let pi = 0; pi < _ironPowerScratch.length; pi++) {
    const p = _ironPowerScratch[pi];
    const pTeam = numVal(p.team, -1);
    const px = getBuildingCenterX(p);
    const pz = getBuildingCenterZ(p);
    const pHalfW = getBuildingHalfW(p);
    const pHalfD = getBuildingHalfD(p);
    const py = (optNum(p.y) ?? sampleHeight(renderer, sim, px, pz)) + 0.1;

    for (let si = 0; si < _ironStokedScratch.length; si++) {
      const s = _ironStokedScratch[si];
      if (s === p || numVal(s.team, -2) !== pTeam) continue;
      const sx = getBuildingCenterX(s);
      const sz = getBuildingCenterZ(s);
      const sHalfW = getBuildingHalfW(s);
      const sHalfD = getBuildingHalfD(s);

      const gapX = Math.max(0, Math.abs(sx - px) - pHalfW - sHalfW) / TILE_SIZE;
      const gapZ = Math.max(0, Math.abs(sz - pz) - pHalfD - sHalfD) / TILE_SIZE;
      if (Math.hypot(gapX, gapZ) > 3.05) continue;

      const dx = sx - px;
      const dz = sz - pz;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.25) continue;

      // Clamp conduit endpoints cleanly onto each structure's concrete apron perimeter
      const tP = 1.0 / Math.max(Math.abs(dx) / Math.max(0.5, pHalfW + 0.2), Math.abs(dz) / Math.max(0.5, pHalfD + 0.2));
      const tS = 1.0 / Math.max(Math.abs(dx) / Math.max(0.5, sHalfW + 0.2), Math.abs(dz) / Math.max(0.5, sHalfD + 0.2));
      const x0 = px + dx * Math.min(0.48, tP);
      const z0 = pz + dz * Math.min(0.48, tP);
      const x1 = sx - dx * Math.min(0.48, tS);
      const z1 = sz - dz * Math.min(0.48, tS);
      const sy = (optNum(s.y) ?? sampleHeight(renderer, sim, sx, sz)) + 0.1;
      const redline = Math.floor(numVal(s.furnaceStacks, 0)) >= 2;

      renderer._pushGroundLine(
        x0,
        py,
        z0,
        x1,
        sy,
        z1,
        redline ? 0.34 : 0.26,
        COL_IRON_REDLINE,
        redline ? 1.5 : 1.25,
        redline ? 0.48 : 0.36,
        0
      );
      renderer._pushGroundLine(
        x0,
        py + 0.02,
        z0,
        x1,
        sy + 0.02,
        z1,
        redline ? 0.12 : 0.09,
        COL_IRON_CORE,
        redline ? 2.1 : 1.75,
        redline ? 0.78 : 0.64,
        0
      );

      if (!reducedMotion && Math.hypot(x1 - x0, z1 - z0) > 0.35) {
        const phase = (time * (redline ? 0.95 : 0.65) + pi * 0.37 + si * 0.23) % 1.0;
        const mx = lerp(x0, x1, phase);
        const my = lerp(py, sy, phase) + 0.14;
        const mz = lerp(z0, z1, phase);
        renderer._pushBillboardQuad(
          mx,
          my,
          mz,
          redline ? 0.32 : 0.24,
          redline ? 0.32 : 0.24,
          camera,
          COL_IRON_CORE,
          2.15,
          0.84,
          1.0,
          0
        );
      }
    }
  }
}

function emitPhotonicLinksFx(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  camera: CameraLike,
  time: number,
  viewerTeam: number,
  ignoreFog: boolean,
  reducedMotion: boolean,
  bounds: CullBounds | null
): void {
  const links = sim.photonicLinks;
  if (!links || links.length === 0) return;

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (!link) continue;

    const fromId = link.fromId ?? link.aId;
    const toId = link.toId ?? link.bId;
    const fromB = fromId !== undefined ? _buildingByIdScratch.get(fromId) : undefined;
    const toB = toId !== undefined ? _buildingByIdScratch.get(toId) : undefined;

    const ax = link.x0 ?? link.ax ?? link.fromX ?? (fromB ? getBuildingCenterX(fromB) : undefined);
    const az = link.z0 ?? link.az ?? link.fromZ ?? (fromB ? getBuildingCenterZ(fromB) : undefined);
    const bx = link.x1 ?? link.bx ?? link.toX ?? (toB ? getBuildingCenterX(toB) : undefined);
    const bz = link.z1 ?? link.bz ?? link.toZ ?? (toB ? getBuildingCenterZ(toB) : undefined);
    if (ax === undefined || az === undefined || bx === undefined || bz === undefined) continue;

    if (bounds) {
      const segMinX = Math.min(ax, bx) - 1.5;
      const segMaxX = Math.max(ax, bx) + 1.5;
      const segMinZ = Math.min(az, bz) - 1.5;
      const segMaxZ = Math.max(az, bz) + 1.5;
      if (segMaxX < bounds.minX || segMinX > bounds.maxX || segMaxZ < bounds.minZ || segMinZ > bounds.maxZ) {
        continue;
      }
    }

    const linkTeam = link.team ?? fromB?.team ?? toB?.team ?? -1;
    if (!ignoreFog && viewerTeam >= 0) {
      const friendly = linkTeam >= 0 && isFriendlyTeamToViewer(sim, renderer, viewerTeam, linkTeam);
      if (!friendly) {
        // Strict FoW gate: never leak enemy conduit position unless both endpoints are in live vision
        if (
          !isPointVisibleToViewer(renderer, sim, ax, az, false) ||
          !isPointVisibleToViewer(renderer, sim, bx, bz, false)
        ) {
          continue;
        }
      }
    }

    const ay = (link.y0 ?? (fromB ? optNum(fromB.y) : undefined) ?? sampleHeight(renderer, sim, ax, az)) + 1.5;
    const by = (link.y1 ?? (toB ? optNum(toB.y) : undefined) ?? sampleHeight(renderer, sim, bx, bz)) + 1.5;
    const tierBoost = clamp(numVal(link.harmonicTier ?? link.tier, 1), 0, 3) / 3;
    const shimmer = reducedMotion ? 1.0 : 0.88 + 0.12 * Math.sin(time * 5.2 + i * 1.3);

    // Outer cyan harmonic sheath
    renderer._pushTaperedBeam(
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      0.11,
      0.11,
      camera,
      COL_PHOTONIC_CYAN,
      1.75,
      (0.42 + 0.16 * tierBoost) * shimmer,
      17.0,
      0,
      i * 0.37
    );
    // Crisp cyan-gold laser core
    renderer._pushTaperedBeam(
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      0.044,
      0.044,
      camera,
      COL_PHOTONIC_GOLD_CORE,
      2.3,
      0.86 * shimmer,
      0.0,
      0,
      i * 0.37
    );

    // Travelling golden photonic pulse mote
    if (!reducedMotion) {
      const t = (time * 0.72 + i * 0.29) % 1.0;
      const mx = lerp(ax, bx, t);
      const my = lerp(ay, by, t);
      const mz = lerp(az, bz, t);
      renderer._pushBillboardQuad(mx, my, mz, 0.26, 0.26, camera, COL_PHOTONIC_PULSE, 2.2, 0.82, 1.0, 0);
    }
  }
}

function emitSlagPoolsFx(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  camera: CameraLike,
  time: number,
  ignoreFog: boolean,
  reducedMotion: boolean,
  bounds: CullBounds | null
): void {
  const pools = sim.slagPools;
  if (!pools || pools.length === 0) return;

  for (let i = 0; i < pools.length; i++) {
    const pool = pools[i];
    if (!pool) continue;
    const life = pool.life ?? pool.timer;
    if (life !== undefined && life <= 0) continue;

    const px = numVal(pool.x, 0);
    const pz = numVal(pool.z, 0);
    const rad = Math.max(0.6, numVal(pool.radius, FACTION_FX_CONSTANTS.SLAG_POOL_DEFAULT_RADIUS));
    if (!inCullBounds(bounds, px, pz, rad + 1.5)) continue;
    if (!isPointVisibleToViewer(renderer, sim, px, pz, ignoreFog)) continue;

    const maxLife = Math.max(0.5, pool.maxLife ?? pool.maxTimer ?? pool.duration ?? 6.0);
    const fade = life !== undefined ? clamp(life / Math.min(1.0, maxLife), 0.12, 1.0) : 1.0;
    const groundY = optNum(pool.y) ?? sampleHeight(renderer, sim, px, pz);
    const seed = i * 1.71 + px * 0.13;
    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4.5 + seed);

    // Glowing molten pool core
    emitGroundDisc(
      renderer,
      px,
      groundY + 0.08,
      pz,
      rad * (0.94 + 0.05 * pulse),
      COL_SLAG_MAGMA,
      1.95,
      (0.52 + 0.14 * pulse) * fade,
      1.0
    );
    // Hot amber crust ring
    emitGroundDisc(
      renderer,
      px,
      groundY + 0.1,
      pz,
      rad,
      COL_SLAG_CRUST,
      2.1,
      (0.66 + 0.12 * (1.0 - pulse)) * fade,
      3.0
    );

    // Rising heat shimmer wisps
    if (!reducedMotion) {
      for (let w = 0; w < 2; w++) {
        const cyc = (time * 0.85 + seed * 0.37 + w * 0.5) % 1.0;
        const ang = seed + w * 3.14159 + time * 0.6;
        const dist = rad * (0.28 + 0.36 * ((w + 0.5) * 0.5));
        const wx = px + Math.cos(ang) * dist;
        const wz = pz + Math.sin(ang) * dist;
        const wy = groundY + 0.25 + cyc * 1.15;
        const env = Math.sin(cyc * Math.PI);
        renderer._pushBillboardQuad(
          wx,
          wy,
          wz,
          0.32 * (0.7 + 0.4 * cyc),
          0.42 * (0.7 + 0.4 * cyc),
          camera,
          COL_SLAG_SHIMMER,
          1.9,
          0.46 * env * fade,
          1.0,
          0
        );
      }
    }
  }
}

function emitScrapCratesFx(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  camera: CameraLike,
  time: number,
  ignoreFog: boolean,
  reducedMotion: boolean,
  bounds: CullBounds | null
): void {
  const crates = sim.scrapCrates;
  if (!crates || crates.length === 0) return;

  for (let i = 0; i < crates.length; i++) {
    const crate = crates[i];
    if (!crate || crate.collected || crate.consumed) continue;
    if (crate.amount !== undefined && crate.amount <= 0) continue;
    if (crate.life !== undefined && crate.life <= 0) continue;

    const cx = crate.x ?? crate.wx;
    const cz = crate.z ?? crate.wz;
    if (cx === undefined || cz === undefined) continue;
    if (!inCullBounds(bounds, cx, cz, 3.0)) continue;
    if (!isPointVisibleToViewer(renderer, sim, cx, cz, ignoreFog)) continue;

    const groundY = optNum(crate.y) ?? sampleHeight(renderer, sim, cx, cz);
    const seed = numVal(crate.id, i + 1) * 1.17;
    const pulse = reducedMotion ? 0.5 : (time * 0.95 + seed * 0.23) % 1.0;
    const bob = reducedMotion ? 0 : Math.sin(time * 4.2 + seed) * 0.1;
    const beaconR = FACTION_FX_CONSTANTS.SCRAP_CRATE_BASE_RADIUS + pulse * 0.65;

    // Pulsing amber-orange beacon ring
    emitGroundDisc(renderer, cx, groundY + 0.09, cz, beaconR, COL_SCRAP_AMBER, 2.0, 0.78 * (1.0 - pulse * 0.65), 3.0);
    // Drop-zone inward chevron frame (Mode 10)
    emitGroundDisc(renderer, cx, groundY + 0.11, cz, 0.95, COL_SCRAP_GOLD, 1.85, 0.86, 10.0, 0.0, seed);
    // Glowing amber-orange crate core flare
    renderer._pushBillboardQuad(cx, groundY + 0.48 + bob, cz, 0.46, 0.46, camera, COL_SCRAP_AMBER, 2.25, 0.92, 1.0, 0);
    // Subtle vertical beacon shaft so Rustborn players spot crates immediately
    if (typeof renderer._pushVerticalColumn === 'function') {
      renderer._pushVerticalColumn(cx, groundY + 0.18, cz, 2.2, 0.14, camera, COL_SCRAP_GOLD, 1.7, 0.34);
    } else {
      renderer._pushTaperedBeam(
        cx,
        groundY + 0.18,
        cz,
        cx,
        groundY + 2.38,
        cz,
        0.11,
        0.03,
        camera,
        COL_SCRAP_GOLD,
        1.7,
        0.34,
        1.0,
        0
      );
    }
  }
}

function emitUnitMechanicsFx(
  renderer: FactionFxRendererLike,
  sim: FactionFxSimLike,
  camera: CameraLike,
  time: number,
  alpha: number,
  viewerTeam: number,
  ignoreFog: boolean,
  reducedMotion: boolean,
  bounds: CullBounds | null,
  camRx: number,
  camRy: number,
  camRz: number,
  camUx: number,
  camUy: number,
  camUz: number
): void {
  const units = sim.units;
  if (!units || units.length === 0) return;

  for (let i = 0; i < units.length; i++) {
    const u = units[i] as FactionFxUnitLike | undefined;
    if (!u || !isLiveEntity(u)) continue;

    const ux = interpCoord(u.prevX, u.x, alpha);
    const uz = interpCoord(u.prevZ, u.z, alpha);
    const rad = getUnitRadius(u);
    const uType = strVal(u.type);
    const faction = getEntityFaction(sim, u);
    const extraPad = uType === 'leviathan' || u.isLeviathan ? rad * 2.6 : rad + 2.0;

    // Harpoon tether may stretch outside unit's own small radius, so check tether before culling
    const harpoonedById = u.harpoonedById;
    const hasActiveHarpoon =
      harpoonedById !== undefined && harpoonedById !== null && (u.harpoonedTimer === undefined || u.harpoonedTimer > 0);

    const visibleUnit = isUnitVisibleToViewer(renderer, sim, u, ux, uz, viewerTeam, ignoreFog);
    if (!visibleUnit) continue;

    const groundY = sampleHeight(renderer, sim, ux, uz);
    const unitDef = UNITS[uType];
    const isFlying = Boolean(u.flying || unitDef?.flying);
    const uy = isFlying ? groundY + numVal(u.hoverHeight, 1.4) : (optNum(u.y) ?? groundY);
    const seed = numVal(u.id, i + 1) * 0.89;
    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4.4 + seed);

    // 5b. Rustborn Magnetic Harpoon tether beam between towrig and live harpooned enemy target
    if (hasActiveHarpoon) {
      const rig = _unitByIdScratch.get(harpoonedById);
      if (rig && isLiveEntity(rig)) {
        const rx = interpCoord(rig.prevX, rig.x, alpha);
        const rz = interpCoord(rig.prevZ, rig.z, alpha);
        if (isUnitVisibleToViewer(renderer, sim, rig, rx, rz, viewerTeam, ignoreFog)) {
          const segInBounds =
            !bounds ||
            !(
              Math.max(rx, ux) + 1.5 < bounds.minX ||
              Math.min(rx, ux) - 1.5 > bounds.maxX ||
              Math.max(rz, uz) + 1.5 < bounds.minZ ||
              Math.min(rz, uz) - 1.5 > bounds.maxZ
            );
          if (segInBounds) {
            const ry = (optNum(rig.y) ?? sampleHeight(renderer, sim, rx, rz)) + 0.72;
            const ty = uy + 0.58;
            // Taut orange-cyan Magnetic Harpoon tether
            renderer._pushTaperedBeam(
              rx,
              ry,
              rz,
              ux,
              ty,
              uz,
              0.13,
              0.1,
              camera,
              COL_HARPOON_ORANGE,
              1.9,
              0.82,
              17.0,
              0,
              seed
            );
            renderer._pushTaperedBeam(
              rx,
              ry,
              rz,
              ux,
              ty,
              uz,
              0.055,
              0.048,
              camera,
              COL_HARPOON_CYAN,
              2.3,
              0.95,
              0.0,
              0,
              seed
            );
            emitGroundDisc(renderer, ux, groundY + 0.1, uz, rad * 1.18, COL_HARPOON_ORANGE, 1.85, 0.8, 3.0);
            if (!reducedMotion) {
              const midT = 0.5 + 0.25 * Math.sin(time * 9.0 + seed);
              renderer._pushBillboardQuad(
                lerp(rx, ux, midT),
                lerp(ry, ty, midT),
                lerp(rz, uz, midT),
                0.28,
                0.28,
                camera,
                COL_HARPOON_CYAN,
                2.2,
                0.88,
                1.0,
                0
              );
            }
          }
        }
      }
    }

    if (!inCullBounds(bounds, ux, uz, extraPad)) continue;

    // 1. Ironbloom: Deployed Siege Anchor ground lock bracket
    const anchorProg = numVal(u.anchorProgress, 0);
    if (u.anchored || (uType === 'siege' && anchorProg > 0.05)) {
      const lockT = u.anchored ? 1.0 : clamp(anchorProg, 0, 1);
      emitGroundDisc(
        renderer,
        ux,
        groundY + 0.09,
        uz,
        rad * 1.48,
        COL_ANCHOR_LOCK,
        1.7,
        0.45 + 0.45 * lockT,
        8.0,
        lockT,
        u.anchored ? 1.0 : 0.0
      );
      if (u.anchored) {
        emitGroundDisc(renderer, ux, groundY + 0.11, uz, rad * 1.12, COL_ANCHOR_BRACE, 1.45, 0.5 + 0.1 * pulse, 3.0);
      }
    }

    // 2. Glassbone: whisper-subtle grounded refractive under-shimmer on friendly/observer cloaked units
    // (unit mesh itself carries the crisp holographic stealth rim & scanlines via uStealthFade)
    const unitAlpha = getFactionUnitAlpha(u, viewerTeam, sim, ignoreFog);
    if (unitAlpha > 0 && unitAlpha <= FACTION_FX_CONSTANTS.CLOAK_FRIENDLY_ALPHA + 0.01) {
      emitGroundDisc(
        renderer,
        ux,
        groundY + 0.04,
        uz,
        rad * (0.86 + 0.04 * pulse),
        COL_CLOAK_SHIMMER,
        0.85,
        0.14 + 0.05 * pulse,
        1.0
      );
    }

    // 3a. Chitin: ethereal swirling orchid/acid-green mycelial mist around Leviathan
    if (faction === 'chitin' && (uType === 'leviathan' || u.isLeviathan)) {
      emitGroundDisc(
        renderer,
        ux,
        groundY + 0.09,
        uz,
        rad * (2.45 + 0.18 * pulse),
        COL_CHITIN_ACID,
        1.45,
        0.54 + 0.14 * pulse,
        36.0,
        2.0,
        seed
      );
      emitGroundDisc(
        renderer,
        ux,
        groundY + 0.11,
        uz,
        rad * (1.72 + 0.12 * (1.0 - pulse)),
        COL_CHITIN_ORCHID,
        1.65,
        0.52 + 0.14 * (1.0 - pulse),
        36.0,
        0.0,
        seed + 2.1
      );
    }

    // 3b. Chitin: ethereal bubbling green Corrosive Bile mist under units with corrosionStacks > 0
    const corrosionStacks = Math.floor(numVal(u.corrosionStacks, 0));
    if (corrosionStacks > 0) {
      const stacks = clamp(corrosionStacks, 1, 3);
      const bileR = rad * (1.32 + 0.12 * stacks);
      emitGroundDisc(
        renderer,
        ux,
        groundY + 0.09,
        uz,
        bileR,
        COL_BILE_RING,
        1.55 + 0.18 * stacks,
        0.58 + 0.12 * stacks,
        36.0,
        2.0,
        seed
      );
      emitGroundDisc(renderer, ux, groundY + 0.07, uz, bileR * 0.84, COL_BILE_POOL, 1.25, 0.22 + 0.06 * stacks, 1.0);
      if (!reducedMotion) {
        for (let bIdx = 0; bIdx < stacks; bIdx++) {
          const cyc = (time * 1.45 + seed * 0.31 + bIdx * 0.333) % 1.0;
          const ang = seed + bIdx * 2.0944 + time * 1.1;
          const bx = ux + Math.cos(ang) * (rad * 0.68);
          const bz = uz + Math.sin(ang) * (rad * 0.68);
          const by = groundY + 0.16 + cyc * 0.68;
          const bSz = 0.14 + 0.08 * Math.sin(cyc * Math.PI);
          renderer._pushBillboardQuad(
            bx,
            by,
            bz,
            bSz,
            bSz,
            camera,
            COL_BILE_BUBBLE,
            1.75,
            0.78 * (1.0 - cyc * 0.7),
            2.0,
            0
          );
        }
      }
    }

    // 3c. Chitin: glowing violet cocoon aura on morphing units (morphProgress > 0)
    const morphProg = numVal(u.morphProgress, 0);
    if (morphProg > 0) {
      const mp = clamp(morphProg, 0, 1);
      const cocoonSz = rad * (1.2 + 0.22 * pulse);
      renderer._pushBillboardQuad(
        ux,
        uy + 0.68,
        uz,
        cocoonSz,
        cocoonSz * 1.15,
        camera,
        COL_COCOON_GLOW,
        2.0,
        0.46 + 0.28 * mp,
        1.0,
        0
      );
      emitGroundDisc(renderer, ux, groundY + 0.11, uz, rad * 1.34, COL_COCOON_RIM, 1.85, 0.74, 9.0, mp, seed);
    }

    // 4. Aurelia (or any shielded unit): personal Aegis shield impact/recharge cue
    const uShield = numVal(u.shieldHp, 0);
    if (uShield > 0) {
      const impactFlash = Math.max(numVal(u.hitFlash, 0), numVal(u.shieldHitFlash, 0));
      emitPersonalAegisShield(
        renderer,
        camera,
        ux,
        isFlying ? uy - 0.55 : groundY,
        uz,
        rad * 1.15,
        isFlying ? 0.55 : 0.72,
        uShield,
        numVal(u.maxShieldHp, uShield),
        impactFlash
      );
    }

    // 5a. Rustborn: overhead Scrap Tier chevron badge (1 = single gold, 2 = double molten)
    const scrapTier = Math.floor(numVal(u.scrapTier, 0));
    let overheadY = uy + (isFlying ? 2.45 : 1.65);
    if (scrapTier >= 1) {
      const count = scrapTier >= 2 ? 2 : 1;
      const chevCol = scrapTier >= 2 ? COL_SCRAP_MOLTEN : COL_SCRAP_GOLD;
      const halfSpan = 0.22;
      const rise = 0.14;
      const stroke = 0.048;
      if (scrapTier >= 2) {
        renderer._pushBillboardQuad(
          ux,
          overheadY + 0.12,
          uz,
          0.32,
          0.32,
          camera,
          COL_SCRAP_AMBER,
          1.95,
          0.42 + 0.12 * pulse,
          1.0,
          1
        );
      }
      for (let c = 0; c < count; c++) {
        const cy = overheadY + c * 0.22;
        const leftX = ux - camRx * halfSpan;
        const leftY = cy - camRy * halfSpan - rise * 0.5;
        const leftZ = uz - camRz * halfSpan;
        const apexY = cy + rise * 0.5;
        const rightX = ux + camRx * halfSpan;
        const rightY = cy + camRy * halfSpan - rise * 0.5;
        const rightZ = uz + camRz * halfSpan;
        const segCol = scrapTier >= 2 && c === 1 ? COL_SCRAP_GOLD : chevCol;
        renderer._pushTaperedBeam(
          leftX,
          leftY,
          leftZ,
          ux,
          apexY,
          uz,
          stroke,
          stroke,
          camera,
          segCol,
          2.1,
          0.95,
          0.0,
          1
        );
        renderer._pushTaperedBeam(
          ux,
          apexY,
          uz,
          rightX,
          rightY,
          rightZ,
          stroke,
          stroke,
          camera,
          segCol,
          2.1,
          0.95,
          0.0,
          1
        );
      }
      overheadY += count * 0.24 + 0.22;
    }

    // 5c. Overhead tactical marks (Bounty gold crosshair, Thermal red-orange lock, Prey orchid hunt ring)
    if (numVal(u.bountyTimer, 0) > 0 || numVal(u.thermalMarkTimer, 0) > 0 || numVal(u.preyMarkTimer, 0) > 0) {
      emitOverheadTacticalMarks(
        renderer,
        camera,
        ux,
        overheadY,
        groundY,
        uz,
        rad,
        u,
        time,
        reducedMotion,
        camRx,
        camRy,
        camRz,
        camUx,
        camUy,
        camUz
      );
    }
  }
}

/**
 * Emits all 5-faction mechanical asymmetry FX primitives into `renderer`'s active FX batch.
 * Strictly read-only on `sim` and strictly Fog-of-War gated against `viewCtx`.
 */
export function renderFactionMechanicsFx(
  renderer: FactionFxRendererLike | null | undefined,
  sim: FactionFxSimLike | null | undefined,
  viewCtx: FactionFxViewContext
): void {
  if (!renderer || !sim || !viewCtx?.camera) return;

  const camera = viewCtx.camera;
  const time = viewCtx.time ?? sim.time ?? 0;
  const alpha = viewCtx.alpha ?? 1;
  const viewerTeam = viewCtx.viewerTeam ?? sim.localTeam ?? sim.playerTeam ?? 0;
  const ignoreFog = viewCtx.ignoreFog ?? (Boolean(renderer.ignoreFog) || viewerTeam < 0);
  const reducedMotion = viewCtx.reducedMotion ?? isRenderReducedMotion(renderer);
  const bounds = viewCtx.fxBounds !== undefined ? viewCtx.fxBounds : (renderer._ambientCullBounds ?? null);

  // Camera right & up basis vectors for crisp screen-aligned overhead badges & crosshairs
  const view = camera.view;
  const camRx = view && view.length >= 10 ? view[0] : 1;
  const camRy = view && view.length >= 10 ? view[4] : 0;
  const camRz = view && view.length >= 10 ? view[8] : 0;
  const camUx = view && view.length >= 10 ? view[1] : 0;
  const camUy = view && view.length >= 10 ? view[5] : 1;
  const camUz = view && view.length >= 10 ? view[9] : 0;

  // Populate reusable scratch ID maps for O(1) link & harpoon lookups (zero allocations)
  _unitByIdScratch.clear();
  _buildingByIdScratch.clear();
  const units = sim.units;
  if (units) {
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as FactionFxUnitLike | undefined;
      if (u && typeof u.id === 'number' && isLiveEntity(u)) {
        _unitByIdScratch.set(u.id, u);
      }
    }
  }
  const buildings = sim.buildings;
  if (buildings) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as FactionFxBuildingLike | undefined;
      if (b && typeof b.id === 'number' && isLiveEntity(b)) {
        _buildingByIdScratch.set(b.id, b);
      }
    }
  }

  try {
    emitSlagPoolsFx(renderer, sim, camera, time, ignoreFog, reducedMotion, bounds);
    emitScrapCratesFx(renderer, sim, camera, time, ignoreFog, reducedMotion, bounds);
    emitPhotonicLinksFx(renderer, sim, camera, time, viewerTeam, ignoreFog, reducedMotion, bounds);
    emitBuildingMechanicsFx(
      renderer,
      sim,
      camera,
      time,
      viewerTeam,
      ignoreFog,
      reducedMotion,
      bounds,
      camRx,
      camRy,
      camRz,
      camUx,
      camUy,
      camUz
    );
    emitUnitMechanicsFx(
      renderer,
      sim,
      camera,
      time,
      alpha,
      viewerTeam,
      ignoreFog,
      reducedMotion,
      bounds,
      camRx,
      camRy,
      camRz,
      camUx,
      camUy,
      camUz
    );
  } finally {
    // Release entity references immediately so dead simulations can be garbage-collected
    _unitByIdScratch.clear();
    _buildingByIdScratch.clear();
  }
}
