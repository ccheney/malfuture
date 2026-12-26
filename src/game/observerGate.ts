/**
 * Observer read-only gate and fog-of-war point-of-view (POV) view for replays and spectator hosts.
 *
 * While a replay plays back (paused or not) or the local client is a spectator host, the local
 * user observes: no local input may reach the simulation. Every local command entry point
 * (keyboard, mouse, minimap, production, research, powers, voice and WebMCP) asks this gate first.
 * Commands that arrive from guests on a spectator host, and the recorded commands a replay feeds
 * to `executeNetCommand`, do not pass through it and still run.
 *
 * The POV ("show this team's fog") is a render choice only. It never writes `localTeam`,
 * `playerTeam` or `fog` on the simulation; the renderer, minimap and HUD get a read-through view
 * that reports the POV team instead, and its fog texture is a copy of that team's fog grid.
 * Nothing here runs during a simulation step.
 */

import { FogOfWar } from './fogOfWar.js';
import { syncFogMemory } from './fogMemory.js';
import {
  isEnemyUnitConcealedToViewer,
  isEnemySleeperHiddenToViewer,
  type VisibilityBuildingLike,
  isPhotonicLinkVisibleToViewer,
  isScrapCrateVisibleToViewer,
  type VisibilityPhotonicLinkLike,
  type VisibilityScrapCrateLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from './visibilityHelpers.js';
import {
  createCampaignKnowledgeViewer,
  getCampaignEntityInspectorView,
  isCampaignSensoryCueVisible,
  projectCampaignAudioObservation,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  type CampaignAudioObservation,
  type CampaignCaptionObservation,
  type CampaignEntityInspectorView,
  type CampaignHudObservation,
  type CampaignInspectableEntity,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
  type CampaignSensoryCue,
} from './campaign/knowledgeGate.js';

export { isPhotonicLinkVisibleToViewer, isScrapCrateVisibleToViewer };

export interface ObserverGateState {
  /** A replay is loaded, whether it is playing, paused, seeking or ended. */
  playbackActive: boolean;
  /** The local client hosts the match as a spectator and holds no slot. */
  spectatorHost: boolean;
  /** The simulation's local team; negative when the client controls no team. */
  localTeam: number;
  /** The local player's side was eliminated mid-match and the client switched into live observer mode. */
  defeatedObserver?: boolean;
  /** The local player's own team is already defeated (even if an allied teammate still fights). */
  localTeamDefeated?: boolean;
}

export interface DefeatedObserverSimLike {
  localTeam?: number | null;
  playerTeam?: number | null;
  gameOver?: boolean;
  teams?: ArrayLike<
    | {
        id?: number;
        defeated?: boolean;
        allianceTeam?: number;
        isWaveDirector?: boolean;
      }
    | null
    | undefined
  > | null;
  isAllyTeam?: (a: number, b: number) => boolean;
}

/**
 * True when the local player's team and every allied team have been eliminated while the match is
 * still running, so the client should unlock Fog of War and switch into live observer mode.
 * Stays false while any allied team is still alive (preventing enemy FoW leaks to a surviving
 * teammate) and false once `gameOver` is set on the same tick.
 */
export function shouldEnterDefeatedObserver(sim: DefeatedObserverSimLike | null | undefined): boolean {
  if (!sim || sim.gameOver) return false;
  const lt = sim.localTeam ?? sim.playerTeam ?? -1;
  if (!Number.isInteger(lt) || lt < 0) return false;
  const teams = sim.teams;
  if (!teams || lt >= teams.length) return false;
  const local = teams[lt];
  if (!local || !local.defeated || local.isWaveDirector) return false;
  for (let i = 0; i < teams.length; i++) {
    const t = teams[i];
    if (!t || t.defeated || t.isWaveDirector) continue;
    const tid = Number.isInteger(t.id) ? (t.id as number) : i;
    if (tid === lt) continue;
    const allied =
      typeof sim.isAllyTeam === 'function'
        ? Boolean(sim.isAllyTeam(lt, tid))
        : local.allianceTeam !== undefined && t.allianceTeam !== undefined && local.allianceTeam === t.allianceTeam;
    if (allied) return false;
  }
  return true;
}

export function isObservingState(state: ObserverGateState): boolean {
  if (state.playbackActive || state.spectatorHost || state.defeatedObserver) return true;
  return !(Number.isInteger(state.localTeam) && state.localTeam >= 0);
}

export class ObserverGate {
  readState: () => ObserverGateState;

  constructor(readState: () => ObserverGateState) {
    this.readState = readState;
  }

  /** True when local input must not reach the simulation. */
  isObserving(): boolean {
    return isObservingState(this.readState());
  }

  /** True when the local user may issue orders to its own team. */
  canCommand(): boolean {
    return !this.isObserving();
  }

  /**
   * True when the local user may surrender: a player with a living team in a match that has not ended.
   * Replay viewers, spectating hosts, and defeated players hold no active team to give up.
   */
  canSurrender(gameOver: boolean): boolean {
    if (gameOver) return false;
    const state = this.readState();
    return !state.localTeamDefeated && !isObservingState(state);
  }
}

/**
 * What can end the phone "spectate" bypass. A share link lets a phone past the mobile gate to
 * watch that replay only; anything that leads from it into the full game ends the bypass.
 */
export type SpectatorBypassEvent =
  /** The lobby dialog opened, as the pause menu or as the match setup. */
  | { kind: 'lobby-open'; isPauseMenu: boolean; playbackActive: boolean; playbackEnded: boolean }
  /** A saved match (autosave or slot) is being restored. */
  | { kind: 'restore-save' }
  /** A match starts: a replay keeps the bypass, any other match ends it. */
  | { kind: 'start-match'; isReplay: boolean };

/**
 * True when `event` ends the bypass. The pause menu over a replay that is still playing keeps it,
 * so the viewer can go back to watching; a lobby with no replay running, the setup lobby (the
 * endgame's CHANGE SETUP included), a restored save and any match other than a replay end it.
 */
export function spectatorBypassEnds(event: SpectatorBypassEvent): boolean {
  switch (event.kind) {
    case 'restore-save':
      return true;
    case 'start-match':
      return !event.isReplay;
    case 'lobby-open':
      return !event.isPauseMenu || !event.playbackActive || event.playbackEnded;
    default:
      return true;
  }
}

/**
 * The phone spectate bypass. `onChange` redraws the mobile gate; `notice` is shown on the gate
 * when the bypass ends with a reason (a share link that failed to load).
 */
export class SpectatorBypass {
  active = false;
  notice = '';
  onChange: (bypass: SpectatorBypass) => void = () => {};

  start(): void {
    this.active = true;
    this.notice = '';
    this.onChange(this);
  }

  /** End the bypass. Returns false when it was not active; the notice is then left as it is. */
  end(reason = ''): boolean {
    if (!this.active) return false;
    this.active = false;
    if (reason) this.notice = reason;
    this.onChange(this);
    return true;
  }

  /** End the bypass when `event` calls for it. */
  handle(event: SpectatorBypassEvent): boolean {
    return spectatorBypassEnds(event) ? this.end() : false;
  }
}

/**
 * Voice actions that only move the camera, change selection, pause or touch audio. Every other
 * voice action issues an order and is refused while observing.
 */
export const VOICE_OBSERVER_SAFE_ACTIONS: ReadonlySet<string> = new Set([
  'selectAllArmy',
  'findIdleHarvester',
  'findIdleCombat',
  'selectGroup',
  'cameraHome',
  'cameraAlert',
  'cameraBookmark',
  'pause',
  'resume',
  'toggleMute',
  'toggleMusic',
  'nextTrack',
]);

export function isVoiceActionAllowedWhileObserving(action: unknown): boolean {
  return typeof action === 'string' && VOICE_OBSERVER_SAFE_ACTIONS.has(action);
}

interface PovFogLike {
  size?: number;
  grid?: ArrayLike<number> | null;
  version?: number;
}

export interface PovSimSource {
  tick?: number;
  teams?: ArrayLike<unknown> | null;
  teamFogs?: ArrayLike<PovFogLike | null | undefined> | null;
  map?: { size?: number } | null;
}

export interface PovSimView<T extends object> {
  /** Read-through view of the simulation that reports `team` as the local team. */
  view: T;
  team: number;
  /** Copy the POV team's fog into the view's texture when it changed. Call once per frame. */
  refresh(): void;
}

/**
 * Build a view of `sim` whose `localTeam`/`playerTeam` read as `team` and whose `fog` is a
 * render copy of `sim.teamFogs[team]`. Writes to any other property go to the simulation, so
 * render-side dirty flags keep working. Fog memory for the POV is kept under the view object,
 * apart from the simulation's own memory.
 */
export function createPovSimView<T extends object>(sim: T, team: number): PovSimView<T> {
  const src = sim as unknown as PovSimSource;
  const sourceFog = (): PovFogLike | null => src.teamFogs?.[team] || null;
  const size = sourceFog()?.size || src.map?.size || undefined;
  const renderFog = new FogOfWar(size, { trackTexture: true });
  let syncedVersion = Number.NaN;
  let syncedExploredVersion = Number.NaN;
  let syncedSource: PovFogLike | null = null;

  const visSim = sim as unknown as VisibilitySimLike;
  const isUnitVisibleInPov = (u: unknown): boolean =>
    !isEnemyUnitConcealedToViewer(u as VisibilityUnitLike | null | undefined, visSim, team, false);

  // A cloak, ownership change or keyframe can replace a visible item
  // without advancing the clock. Revalidate membership before reusing it.
  const roster = (visible: (entity: unknown) => boolean) => {
    let priorTick: number | undefined;
    let prior: readonly unknown[] | undefined;
    return (raw: unknown[]) => {
      if (prior && priorTick === src.tick) {
        let at = 0;
        let same = true;
        for (let i = 0; i < raw.length; i++)
          if (visible(raw[i]) && prior[at++] !== raw[i]) {
            same = false;
            break;
          }
        if (same && at === prior.length) return prior;
      }
      priorTick = src.tick;
      prior = Object.freeze(raw.filter(visible));
      return prior;
    };
  };
  const unitsForView = roster(isUnitVisibleInPov);
  const buildingsForView = roster(
    (b) => !isEnemySleeperHiddenToViewer(b as VisibilityBuildingLike, visSim, team, false)
  );

  let wrappedUnitMapSource: Map<unknown, unknown> | null = null;
  let wrappedUnitMapProxy: Map<unknown, unknown> | null = null;
  const getFilteredUnitById = (rawMap: Map<unknown, unknown>): Map<unknown, unknown> => {
    if (rawMap === wrappedUnitMapSource && wrappedUnitMapProxy) return wrappedUnitMapProxy;
    wrappedUnitMapSource = rawMap;
    wrappedUnitMapProxy = new Proxy(rawMap, {
      get(mTarget, mProp) {
        if (mProp === 'get') {
          return (key: unknown) => {
            const val = mTarget.get(key);
            return val && isUnitVisibleInPov(val) ? val : undefined;
          };
        }
        if (mProp === 'has') {
          return (key: unknown) => {
            const val = mTarget.get(key);
            return Boolean(val && isUnitVisibleInPov(val));
          };
        }
        if (mProp === 'values') {
          return function* () {
            for (const v of mTarget.values()) {
              if (isUnitVisibleInPov(v)) yield v;
            }
          };
        }
        if (mProp === 'entries' || mProp === Symbol.iterator) {
          return function* () {
            for (const [k, v] of mTarget.entries()) {
              if (isUnitVisibleInPov(v)) yield [k, v];
            }
          };
        }
        if (mProp === 'forEach') {
          return (cb: (val: unknown, key: unknown, map: Map<unknown, unknown>) => void, thisArg?: unknown) => {
            mTarget.forEach((v, k) => {
              if (isUnitVisibleInPov(v)) cb.call(thisArg, v, k, wrappedUnitMapProxy!);
            });
          };
        }
        if (mProp === 'size') {
          let count = 0;
          for (const v of mTarget.values()) {
            if (isUnitVisibleInPov(v)) count++;
          }
          return count;
        }
        const val = Reflect.get(mTarget, mProp, mTarget);
        return typeof val === 'function' ? val.bind(mTarget) : val;
      },
    });
    return wrappedUnitMapProxy;
  };

  const view = new Proxy(sim, {
    get(target, prop, receiver) {
      if (prop === 'localTeam' || prop === 'playerTeam') return team;
      if (prop === 'fog') return renderFog;
      if (prop === 'units' || prop === 'buildings') {
        const raw = Reflect.get(target, prop, receiver);
        if (!Array.isArray(raw)) return raw;
        return prop === 'units' ? unitsForView(raw) : buildingsForView(raw);
      }
      if (prop === 'unitById') {
        const raw = Reflect.get(target, prop, receiver);
        return raw instanceof Map ? getFilteredUnitById(raw) : raw;
      }
      if (prop === 'photonicLinks') {
        const raw = Reflect.get(target, prop, receiver);
        if (!Array.isArray(raw)) return raw;
        return raw.filter((link) =>
          isPhotonicLinkVisibleToViewer(link as VisibilityPhotonicLinkLike, visSim, team, renderFog, false)
        );
      }
      if (prop === 'scrapCrates') {
        const raw = Reflect.get(target, prop, receiver);
        if (!Array.isArray(raw)) return raw;
        return raw.filter((crate) => isScrapCrateVisibleToViewer(crate as VisibilityScrapCrateLike, renderFog, false));
      }
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value) {
      if (
        prop === 'localTeam' ||
        prop === 'playerTeam' ||
        prop === 'fog' ||
        prop === 'units' ||
        prop === 'buildings' ||
        prop === 'photonicLinks' ||
        prop === 'scrapCrates'
      ) {
        return true;
      }
      return Reflect.set(target, prop, value);
    },
  });

  const refresh = () => {
    const fog = sourceFog();
    if (!fog?.grid) return;
    const version = Number(fog.version ?? 0);
    const srcExplored = (fog as { exploredVersion?: number }).exploredVersion;
    const hasSrcExplored = typeof srcExplored === 'number' && Number.isFinite(srcExplored);
    if (
      fog === syncedSource &&
      version === syncedVersion &&
      (!hasSrcExplored || srcExplored === syncedExploredVersion)
    ) {
      return;
    }
    const hadSource = syncedSource !== null;
    syncedSource = fog;
    syncedVersion = version;
    let exploredChanged = !hadSource;
    if (fog.grid.length === renderFog.grid.length) {
      if (!hasSrcExplored && hadSource) {
        const dst = renderFog.grid;
        const srcGrid = fog.grid;
        for (let i = 0; i < srcGrid.length; i++) {
          if ((dst[i] === 0) !== (srcGrid[i] === 0)) {
            exploredChanged = true;
            break;
          }
        }
      }
      renderFog.grid.set(fog.grid);
    } else {
      const n = Math.min(fog.grid.length, renderFog.grid.length);
      for (let i = 0; i < n; i++) {
        if (!hasSrcExplored && hadSource && (renderFog.grid[i] === 0) !== (fog.grid[i] === 0)) {
          exploredChanged = true;
        }
        renderFog.grid[i] = fog.grid[i];
      }
    }
    renderFog.syncTexData();
    renderFog.version++;
    if (hasSrcExplored) {
      if (srcExplored !== syncedExploredVersion) {
        syncedExploredVersion = srcExplored;
        renderFog.exploredVersion++;
      }
    } else if (exploredChanged) {
      renderFog.exploredVersion++;
    }
    syncFogMemory(view, team, renderFog);
  };
  refresh();
  return { view, team, refresh };
}

/**
 * Build a read-through all-map observer view of `sim` whose `localTeam`/`playerTeam` read as -1
 * while leaving the real simulation untouched (so endgame stats, replay recording, and multiplayer
 * sync keep the defeated player's own team index).
 */
export function createObserverSimView<T extends object>(sim: T): PovSimView<T> {
  const view = new Proxy(sim, {
    get(target, prop, receiver) {
      if (prop === 'localTeam' || prop === 'playerTeam') return -1;
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value) {
      if (prop === 'localTeam' || prop === 'playerTeam') return true;
      return Reflect.set(target, prop, value);
    },
  });
  return { view, team: -1, refresh: () => {} };
}

/**
 * Caches one POV view per simulation and team (including `-1` for an all-map observer view), so
 * switching POV back and forth keeps the view's fog memory and the renderer's per-sim caches.
 */
export class PovViewCache<T extends object> {
  _sim: T | null = null;
  _views = new Map<number, PovSimView<T>>();

  get(sim: T, team: number): PovSimView<T> {
    if (sim !== this._sim) {
      this._sim = sim;
      this._views.clear();
    }
    const key = team < 0 ? -1 : team;
    let v = this._views.get(key);
    if (!v) {
      v = key < 0 ? createObserverSimView(sim) : createPovSimView(sim, key);
      this._views.set(key, v);
    }
    return v;
  }

  clear(): void {
    this._sim = null;
    this._views.clear();
  }
}

/**
 * Whether a positional cue (a weapon sound, an impact) at a world point may reach the viewer: always for
 * observers with full vision (`ignoreFog`), otherwise only when the point is visible in the fog of the view
 * the renderer draws (the local team, or the POV team in a replay). Cues without a position always pass.
 * Read-only; never called during a simulation step.
 */
export function isPositionalCueVisible(
  view: { fog?: unknown } | null | undefined,
  ignoreFog: boolean,
  wx: number | undefined,
  wz: number | undefined
): boolean {
  if (ignoreFog) return true;
  if (typeof wx !== 'number' || typeof wz !== 'number' || !Number.isFinite(wx) || !Number.isFinite(wz)) return true;
  const fog = view?.fog as { isWorldVisible?: (x: number, z: number) => boolean } | null | undefined;
  if (!fog || typeof fog.isWorldVisible !== 'function') return true;
  return Boolean(fog.isWorldVisible(wx, wz));
}

/** If only the end of a beam is visible, place the sound there without revealing its origin. */
export function visibleBeamImpact(
  cue: { tx?: unknown; tz?: unknown },
  visible: (x: number, z: number) => boolean
): { x: number; z: number } | null {
  const { tx, tz } = cue;
  return typeof tx === 'number' &&
    typeof tz === 'number' &&
    Number.isFinite(tx) &&
    Number.isFinite(tz) &&
    visible(tx, tz)
    ? { x: tx, z: tz }
    : null;
}

/**
 * Observer context for campaign knowledge projections: distinguishes an active fog-bound player,
 * an observer locked to a team POV (`povTeam >= 0` without `ignoreFog`), and a full omniscient
 * spectator/replay observer. Pure and read-only; never mutates simulation or ledger state.
 */
export interface CampaignObserverContext extends ObserverGateState {
  /** Locked team POV while observing; null/negative leaves full omniscient spectator vision. */
  povTeam?: number | null;
  /** Explicit fog bypass for omniscient observers; always ignored for active players. */
  ignoreFog?: boolean;
  isAllyTeam?: (teamA: number, teamB: number) => boolean;
}

export interface CampaignObserverProjection {
  readonly observing: boolean;
  readonly canCommand: boolean;
  readonly viewer: CampaignKnowledgeViewer;
  readonly hud: CampaignHudObservation;
  readonly audio: CampaignAudioObservation;
  readonly captions: CampaignCaptionObservation;
}

/** Resolves the strict campaign knowledge viewer boundary from an observer gate context. */
export function resolveCampaignObserverViewer(ctx: CampaignObserverContext): CampaignKnowledgeViewer {
  const observing = isObservingState(ctx);
  if (!observing) {
    return createCampaignKnowledgeViewer({
      mode: 'player',
      viewerTeam: ctx.localTeam,
      ignoreFog: false,
      isAllyTeam: ctx.isAllyTeam,
    });
  }
  const hasPovLock =
    !ctx.ignoreFog && typeof ctx.povTeam === 'number' && Number.isInteger(ctx.povTeam) && ctx.povTeam >= 0;
  if (hasPovLock) {
    return createCampaignKnowledgeViewer({
      mode: 'observer_pov',
      viewerTeam: ctx.povTeam as number,
      ignoreFog: false,
      isAllyTeam: ctx.isAllyTeam,
    });
  }
  return createCampaignKnowledgeViewer({
    mode: 'observer_all',
    viewerTeam: -1,
    ignoreFog: true,
    isAllyTeam: ctx.isAllyTeam,
  });
}

/** Pure, zero-mutation campaign HUD/audio/caption projection honoring player fog vs observer POV vs omniscient mode. */
export function projectCampaignObserverObservation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  ctx: CampaignObserverContext
): CampaignObserverProjection {
  const observing = isObservingState(ctx);
  const viewer = resolveCampaignObserverViewer(ctx);
  return {
    observing,
    canCommand: !observing,
    viewer,
    hud: projectCampaignHudObservation(sim, world, viewer),
    audio: projectCampaignAudioObservation(sim, world, viewer),
    captions: projectCampaignCaptionObservation(sim, world, viewer),
  };
}

/** Pure, zero-mutation observer-aware campaign entity inspection. */
export function inspectCampaignEntityForObserver(
  sim: CampaignKnowledgeSimLike | null | undefined,
  entity: CampaignInspectableEntity | null | undefined,
  world: CampaignKnowledgeWorld | null | undefined,
  ctx: CampaignObserverContext
): CampaignEntityInspectorView {
  return getCampaignEntityInspectorView(sim, entity, world, resolveCampaignObserverViewer(ctx));
}

/** Pure campaign sensory cue visibility check aligned with `ObserverGate` POV and fog boundaries. */
export function isCampaignCueVisibleToObserver(
  cue: CampaignSensoryCue,
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  ctx: CampaignObserverContext
): boolean {
  return isCampaignSensoryCueVisible(cue, sim, world, resolveCampaignObserverViewer(ctx));
}
