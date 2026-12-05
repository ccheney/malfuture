/**
 * Shared read-only Fog of War, concealment, and strategy audio visibility gates.
 * Pure game-layer module (zero DOM) consumed by renderer, minimap, input, sim commands, and WebMCP.
 */

export interface VisibilityUnitLike {
  id?: number | string;
  team?: number;
  x?: number;
  z?: number;
  inStealthPark?: boolean;
  inSteamCloud?: boolean;
  stealthed?: boolean;
  cloaked?: boolean;
  concealed?: boolean;
  firingRevealTimer?: number;
  exposedTimer?: number;
}

export interface VisibilityBuildingLike {
  id?: number | string;
  team?: number;
  type?: string;
  stealthed?: boolean;
  sleeperState?: string;
  state?: string;
}

export interface VisibilitySimLike {
  localTeam?: number;
  playerTeam?: number;
  ionStormActive?: boolean;
  isAllyTeam?: (a: number, b: number) => boolean;
  hazards?: {
    isUnitConcealed?(u: VisibilityUnitLike, viewerTeam: number): boolean;
  };
  sleepers?: {
    isVisibleToTeam?(sleeperOrId: VisibilityBuildingLike | number | string, viewerTeam: number): boolean;
  };
  disasters?: {
    ionStormActive?: boolean;
    activeDisaster?: { type?: string | null } | null;
  };
}

function isFriendlyViewer(
  sim: VisibilitySimLike | null | undefined,
  viewerTeam: number,
  entityTeam: number | undefined
): boolean {
  const eTeam = entityTeam ?? -1;
  if (viewerTeam < 0) return true;
  if (sim && typeof sim.isAllyTeam === 'function') {
    return Boolean(sim.isAllyTeam(viewerTeam, eTeam));
  }
  return eTeam === viewerTeam;
}

/** Returns true if an enemy unit is concealed from `viewerTeam` (via stealth park, steam cloud, or stealth state). */
export function isEnemyUnitConcealedToViewer(
  unit: VisibilityUnitLike | null | undefined,
  sim: VisibilitySimLike | null | undefined,
  viewerTeam: number,
  ignoreFog = false
): boolean {
  if (ignoreFog || !unit || viewerTeam < 0) return false;
  if (isFriendlyViewer(sim, viewerTeam, unit.team)) return false;
  if (typeof sim?.hazards?.isUnitConcealed === 'function' && sim.hazards.isUnitConcealed(unit, viewerTeam)) {
    return true;
  }
  if ((unit.firingRevealTimer ?? 0) > 0 || (unit.exposedTimer ?? 0) > 0) return false;
  if (unit.cloaked || unit.stealthed || unit.concealed) return true;
  return typeof sim?.hazards?.isUnitConcealed !== 'function' && Boolean(unit.inStealthPark || unit.inSteamCloud);
}

/** Returns true if an armed enemy Sleeper pod is hidden from `viewerTeam`. */
export function isEnemySleeperHiddenToViewer(
  building: VisibilityBuildingLike | null | undefined,
  sim: VisibilitySimLike | null | undefined,
  viewerTeam: number,
  ignoreFog = false
): boolean {
  if (ignoreFog || !building || building.type !== 'sleeper' || viewerTeam < 0) return false;
  if (isFriendlyViewer(sim, viewerTeam, building.team)) return false;
  if (typeof sim?.sleepers?.isVisibleToTeam === 'function') {
    return !sim.sleepers.isVisibleToTeam(building, viewerTeam);
  }
  return Boolean(building.stealthed || building.sleeperState === 'armed' || building.state === 'armed');
}

/** Checks whether an Ion Storm is currently reducing recon/sensor radii. */
export function isIonStormActive(sim: VisibilitySimLike | null | undefined): boolean {
  return Boolean(
    sim?.disasters?.ionStormActive || sim?.disasters?.activeDisaster?.type === 'ion_storm' || sim?.ionStormActive
  );
}

/**
 * Host/solo HUD actions emit deterministic sim audio events drained by `dispatchAudioCues`,
 * so direct HUD playback is only used for net clients whose local command may precede the host stream.
 */
export function shouldPlayHudStrategySfx(isNetClient: boolean): boolean {
  return Boolean(isNetClient);
}

export interface StrategyAudioContext {
  evTeam: number | null | undefined;
  victimTeam?: number | null | undefined;
  localTeam: number;
  ignoreFog: boolean;
  wx?: number;
  wz?: number;
  isPosVisible: (wx: number | undefined, wz: number | undefined) => boolean;
  isAllyTeam?: (a: number, b: number) => boolean;
}

const TEAM_PRIVATE_STRATEGY_AUDIO = new Set([
  'market_trade',
  'edict_activate',
  'directive_activated',
  'doctrine_chosen',
]);

const SPATIAL_STRATEGY_AUDIO = new Set([
  'sleeper_spring',
  'sleeper_sprung',
  'aegis_shield',
  'building_lockdown',
  'wonder_stage',
  'tow_hook',
  'factory_sabotaged',
]);

/** Fog-gates strategy expansion audio cues emitted through `drainAudioEvents`. */
export function shouldPlaySimStrategyAudio(kind: string, ctx: StrategyAudioContext): boolean {
  if (ctx.ignoreFog || ctx.localTeam < 0) return true;
  const isAlly = (team: number | null | undefined): boolean => {
    if (team == null) return false;
    return ctx.isAllyTeam ? Boolean(ctx.isAllyTeam(ctx.localTeam, team)) : team === ctx.localTeam;
  };
  if (TEAM_PRIVATE_STRATEGY_AUDIO.has(kind)) {
    return ctx.evTeam == null || isAlly(ctx.evTeam);
  }
  if (SPATIAL_STRATEGY_AUDIO.has(kind)) {
    if (kind === 'factory_sabotaged') {
      if (isAlly(ctx.evTeam) || isAlly(ctx.victimTeam)) return true;
      return ctx.wx != null && ctx.wz != null && ctx.isPosVisible(ctx.wx, ctx.wz);
    }
    if (ctx.evTeam == null || isAlly(ctx.evTeam)) return true;
    return ctx.isPosVisible(ctx.wx, ctx.wz);
  }
  return true;
}
