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

export interface VisibilityFogLike {
  isWorldVisible?: (wx: number, wz: number) => boolean;
  isWorldExplored?: (wx: number, wz: number) => boolean;
}

export interface VisibilityPhotonicLinkLike {
  team?: number;
  x0?: number;
  z0?: number;
  x1?: number;
  z1?: number;
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
  fromX?: number;
  fromZ?: number;
  toX?: number;
  toZ?: number;
}

export interface VisibilityScrapCrateLike {
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
}

/** Returns true if an enemy unit is concealed from `viewerTeam` (via stealth park, steam cloud, or optical cloak). */
export function isEnemyUnitConcealedToViewer(
  unit: VisibilityUnitLike | null | undefined,
  sim: VisibilitySimLike | null | undefined,
  viewerTeam: number,
  ignoreFog = false
): boolean {
  if (ignoreFog || !unit || viewerTeam < 0) return false;
  if (isFriendlyViewer(sim, viewerTeam, unit.team)) return false;
  if ((unit.firingRevealTimer ?? 0) > 0 || (unit.exposedTimer ?? 0) > 0) return false;
  if (unit.cloaked || unit.stealthed || unit.concealed) return true;
  if (typeof sim?.hazards?.isUnitConcealed === 'function' && sim.hazards.isUnitConcealed(unit, viewerTeam)) {
    return true;
  }
  return typeof sim?.hazards?.isUnitConcealed !== 'function' && Boolean(unit.inStealthPark || unit.inSteamCloud);
}

/**
 * Returns true if a Glassbone Photonic Lattice link is visible to `viewerTeam`:
 * own/allied links always show; enemy links require BOTH endpoints in live fog vision so
 * a conduit never leaks a fogged enemy pylon's position.
 */
export function isPhotonicLinkVisibleToViewer(
  link: VisibilityPhotonicLinkLike | null | undefined,
  sim: VisibilitySimLike | null | undefined,
  viewerTeam: number,
  fog: VisibilityFogLike | null | undefined,
  ignoreFog = false
): boolean {
  if (!link) return false;
  if (ignoreFog || viewerTeam < 0) return true;
  if (isFriendlyViewer(sim, viewerTeam, link.team)) return true;
  const x0 = link.x0 ?? link.ax ?? link.fromX;
  const z0 = link.z0 ?? link.az ?? link.fromZ;
  const x1 = link.x1 ?? link.bx ?? link.toX;
  const z1 = link.z1 ?? link.bz ?? link.toZ;
  if (
    typeof x0 !== 'number' ||
    !Number.isFinite(x0) ||
    typeof z0 !== 'number' ||
    !Number.isFinite(z0) ||
    typeof x1 !== 'number' ||
    !Number.isFinite(x1) ||
    typeof z1 !== 'number' ||
    !Number.isFinite(z1)
  ) {
    return false;
  }
  if (typeof fog?.isWorldVisible === 'function') {
    return Boolean(fog.isWorldVisible(x0, z0) && fog.isWorldVisible(x1, z1));
  }
  if (typeof fog?.isWorldExplored === 'function') {
    return Boolean(fog.isWorldExplored(x0, z0) && fog.isWorldExplored(x1, z1));
  }
  return false;
}

/**
 * Returns true if a Rustborn Scrap Crate is visible to `viewerTeam`:
 * strictly hidden in unexplored/unseen fog so enemy vehicle deaths never leak through FoW.
 */
export function isScrapCrateVisibleToViewer(
  crate: VisibilityScrapCrateLike | null | undefined,
  fog: VisibilityFogLike | null | undefined,
  ignoreFog = false
): boolean {
  if (!crate) return false;
  if (ignoreFog) return true;
  const x = crate.x ?? crate.wx;
  const z = crate.z ?? crate.wz;
  if (typeof x !== 'number' || !Number.isFinite(x) || typeof z !== 'number' || !Number.isFinite(z)) {
    return false;
  }
  if (typeof fog?.isWorldVisible === 'function') {
    return Boolean(fog.isWorldVisible(x, z));
  }
  if (typeof fog?.isWorldExplored === 'function') {
    return Boolean(fog.isWorldExplored(x, z));
  }
  return false;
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
  'tow_harpoon',
  'factory_sabotaged',
  'facility_upgrade_complete',
  'launchpad_payload_lock',
  'factory_bay_rollout',
  'refinery_cracker_pulse',
  'smelter_arc_pour',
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

/** Who is looking: the local team (or replay POV team), its allies, and whether fog is lifted (observers). */
export interface ViewerTeamContext {
  localTeam: number;
  ignoreFog: boolean;
  isAllyTeam?: (a: number, b: number) => boolean;
}

function isTeamId(team: unknown): team is number {
  return typeof team === 'number' && Number.isInteger(team) && team >= 0;
}

/** True when `team` is the viewer's team or one of its allies. */
export function isViewerTeam(team: number | null | undefined, ctx: ViewerTeamContext): boolean {
  if (!isTeamId(team) || ctx.localTeam < 0) return false;
  if (team === ctx.localTeam) return true;
  return Boolean(ctx.isAllyTeam?.(ctx.localTeam, team));
}

/** The teams a combat cue names: the team that fired or owned what blew up, and the team that was hit. */
export interface CombatCueTeams {
  team?: number | null;
  victimTeam?: number | null;
  wx?: number;
  wz?: number;
}

export interface CombatMusicContext extends ViewerTeamContext {
  isPosVisible: (wx: number | undefined, wz: number | undefined) => boolean;
}

/**
 * Whether a combat cue may raise the battle music. Observers with full vision hear every fight. A cue that
 * names a shooter or a victim counts only when one of them is the viewer's team or an ally, wherever it
 * happens: a fight between other teams never counts, seen or not. A cue that names neither (a disaster or
 * another map event) counts when the viewer can see where it happens.
 */
export function shouldCombatCueHeatMusic(cue: CombatCueTeams, ctx: CombatMusicContext): boolean {
  if (ctx.ignoreFog || ctx.localTeam < 0) return true;
  if (isTeamId(cue.team) || isTeamId(cue.victimTeam)) {
    return isViewerTeam(cue.team, ctx) || isViewerTeam(cue.victimTeam, ctx);
  }
  return ctx.isPosVisible(cue.wx, cue.wz);
}

/** Alerts every player hears about, whichever team raised them: victory countdowns and bounties. */
const GAME_WIDE_ALERT_TYPES: ReadonlySet<string> = new Set(['sacred', 'wonder', 'relic_ascendance', 'bounty']);

/**
 * Whether a `sim.alerts` entry is for this viewer: one raised for the viewer's team or an ally, one that
 * names no team, or a game-wide countdown. Another team's alerts (its relic pickups, captures, edicts) stay
 * off the viewer's minimap, alert sound and alert jump. Observers with full vision see them all.
 */
export function isAlertForViewer(
  alert: { readonly type?: string; readonly team?: number | null } | null | undefined,
  ctx: ViewerTeamContext
): boolean {
  if (!alert) return false;
  if (ctx.ignoreFog || ctx.localTeam < 0) return true;
  if (!isTeamId(alert.team)) return true;
  return isViewerTeam(alert.team, ctx) || GAME_WIDE_ALERT_TYPES.has(alert.type ?? '');
}

/** A `sim.alerts` entry as the alert sound reads it. */
export interface TimedAlertLike {
  readonly type?: string;
  readonly kind?: string;
  readonly team?: number | null;
  readonly time: number;
}

/**
 * The alerts raised since `sinceTime`: `alert` is the newest one for this viewer (null when every new alert
 * belongs to another team), and `newestTime` is the newest alert time of any team, so the caller can mark all
 * of them heard and none beeps twice. Another team's alert raised after the viewer's own does not hide it.
 */
export function newestViewerAlertSince<T extends TimedAlertLike>(
  alerts: readonly (T | null | undefined)[] | null | undefined,
  sinceTime: number,
  ctx: ViewerTeamContext
): { alert: T | null; newestTime: number } {
  let newestTime = sinceTime;
  let alert: T | null = null;
  if (!alerts) return { alert, newestTime };
  for (let i = alerts.length - 1; i >= 0; i--) {
    const a = alerts[i];
    if (!a) continue;
    if (!(a.time > sinceTime)) break;
    if (a.time > newestTime) newestTime = a.time;
    if (!alert && isAlertForViewer(a, ctx)) alert = a;
  }
  return { alert, newestTime };
}
