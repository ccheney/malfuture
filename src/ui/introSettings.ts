/**
 * Match Intro Settings, Reduced-Motion & Replay/Reconnect/Save Guards (`src/ui/introSettings.ts`).
 *
 * UI-layer module (not pure): it reads `localStorage`, `matchMedia` and the wall clock, so it lives under
 * `src/ui/` and nothing on the simulation path may import it. It stays Node-safe for tests. It manages:
 *   1. `matchIntroMode`: `'always' | 'first_visit' | 'never'` (default `'always'`), tracking visited map IDs
 *   2. `resetCameraAtStart`: boolean (default `false`; preserves saved camera zoom when off)
 *   3. `savedCameraHeight`: optional persisted camera zoom height
 *   4. `prefersReducedMotion`, `shouldPlayMatchIntro`, `resolveMatchCameraPose`, and `MatchIntroSession`
 */

import { createMemoryStorage, resolveLocalStorage } from './domUtils.js';

export type MatchIntroMode = 'always' | 'first_visit' | 'never';

export const MATCH_INTRO_MODES: readonly MatchIntroMode[] = Object.freeze(['always', 'first_visit', 'never'] as const);
export const DEFAULT_MATCH_INTRO_MODE: MatchIntroMode = 'always';
export const DEFAULT_RESET_CAMERA_AT_START = false;
export const INTRO_SETTINGS_STORAGE_KEY = 'malfuture.introSettings.v1';

export interface IntroStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface IntroSettingsState {
  matchIntroMode: MatchIntroMode;
  resetCameraAtStart: boolean;
  visitedMapIds: string[];
  savedCameraHeight: number | null;
}

export interface IntroCameraPose {
  x: number;
  z: number;
  height: number;
  yaw: number;
}

export type IntroDecisionReason =
  | 'play'
  | 'replay'
  | 'observer'
  | 'reconnect'
  | 'loaded_save'
  | 'start_paused'
  | 'reduced_motion'
  | 'setting_never'
  | 'already_visited';

export interface IntroDecision {
  play: boolean;
  reason: IntroDecisionReason;
}

export interface ShouldPlayMatchIntroOptions {
  mapId?: string | null;
  settings?: Pick<IntroSettingsState, 'matchIntroMode' | 'visitedMapIds'> | null;
  isReplay?: boolean;
  /** The local player has no team (spectating host, unassigned guest): there is no base to fly to. */
  isObserver?: boolean;
  isReconnect?: boolean;
  isLoadedSave?: boolean;
  startPaused?: boolean;
  reducedMotion?: boolean;
}

export interface MatchIntroSessionStartOptions {
  playIntro: boolean;
  isMultiplayer?: boolean;
  isReplay?: boolean;
  isReconnect?: boolean;
  isLoadedSave?: boolean;
  nowMs?: number;
}

export interface MatchIntroSkipResult {
  skipped: boolean;
  elapsedMs: number;
  cameraUnlocked: boolean;
  hudUnlocked: boolean;
  shouldNotifyReady: boolean;
}

const introMemory = createMemoryStorage();

export function clearIntroSettingsMemoryFallback(): void {
  introMemory.clear();
}

export function normalizeMatchIntroMode(raw: unknown): MatchIntroMode {
  if (raw === 'always' || raw === 'first_visit' || raw === 'never') {
    return raw;
  }
  return DEFAULT_MATCH_INTRO_MODE;
}

function normalizeVisitedMapIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const id = typeof raw[i] === 'string' ? raw[i].trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function normalizeSavedHeight(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function createDefaultIntroSettings(): IntroSettingsState {
  return {
    matchIntroMode: DEFAULT_MATCH_INTRO_MODE,
    resetCameraAtStart: DEFAULT_RESET_CAMERA_AT_START,
    visitedMapIds: [],
    savedCameraHeight: null,
  };
}

function resolveStorage(explicitStorage?: IntroStorageLike | null): IntroStorageLike {
  return resolveLocalStorage(explicitStorage, introMemory.storage);
}

export function loadIntroSettings(storage?: IntroStorageLike | null): IntroSettingsState {
  const store = resolveStorage(storage);
  try {
    const raw = store.getItem(INTRO_SETTINGS_STORAGE_KEY);
    if (!raw) return createDefaultIntroSettings();
    const parsed = JSON.parse(raw) as (Partial<IntroSettingsState> & { introDefaultV2?: boolean }) | null;
    if (!parsed || typeof parsed !== 'object') return createDefaultIntroSettings();
    const rawMode = normalizeMatchIntroMode(parsed.matchIntroMode);
    const matchIntroMode = !parsed.introDefaultV2 && rawMode === 'first_visit' ? DEFAULT_MATCH_INTRO_MODE : rawMode;
    return {
      matchIntroMode,
      resetCameraAtStart: Boolean(parsed.resetCameraAtStart),
      visitedMapIds: normalizeVisitedMapIds(parsed.visitedMapIds),
      savedCameraHeight: normalizeSavedHeight(parsed.savedCameraHeight),
    };
  } catch {
    return createDefaultIntroSettings();
  }
}

export function saveIntroSettings(
  patch: Partial<IntroSettingsState>,
  storage?: IntroStorageLike | null
): IntroSettingsState {
  const store = resolveStorage(storage);
  const current = loadIntroSettings(store);
  const next: IntroSettingsState = {
    matchIntroMode:
      patch.matchIntroMode !== undefined ? normalizeMatchIntroMode(patch.matchIntroMode) : current.matchIntroMode,
    resetCameraAtStart:
      patch.resetCameraAtStart !== undefined ? Boolean(patch.resetCameraAtStart) : current.resetCameraAtStart,
    visitedMapIds:
      patch.visitedMapIds !== undefined ? normalizeVisitedMapIds(patch.visitedMapIds) : current.visitedMapIds,
    savedCameraHeight:
      patch.savedCameraHeight !== undefined ? normalizeSavedHeight(patch.savedCameraHeight) : current.savedCameraHeight,
  };
  const serialized = JSON.stringify({ ...next, introDefaultV2: true });
  try {
    store.setItem(INTRO_SETTINGS_STORAGE_KEY, serialized);
  } catch {
    // Fallback to in-memory store if storage quota / private mode rejects writes
    try {
      introMemory.storage.setItem(INTRO_SETTINGS_STORAGE_KEY, serialized);
    } catch {
      // No-op
    }
  }
  return next;
}

export function hasVisitedMap(
  mapId: string | null | undefined,
  state?: Pick<IntroSettingsState, 'visitedMapIds'> | null
): boolean {
  const id = typeof mapId === 'string' ? mapId.trim() : '';
  if (!id || !state || !Array.isArray(state.visitedMapIds)) return false;
  return state.visitedMapIds.includes(id);
}

export function markMapVisited(
  mapId: string | null | undefined,
  storage?: IntroStorageLike | null
): IntroSettingsState {
  const id = typeof mapId === 'string' ? mapId.trim() : '';
  const current = loadIntroSettings(storage);
  if (!id || current.visitedMapIds.includes(id)) {
    return current;
  }
  return saveIntroSettings({ visitedMapIds: [...current.visitedMapIds, id] }, storage);
}

export function prefersReducedMotion(
  win?: { matchMedia?: (query: string) => { matches?: boolean } | null } | null
): boolean {
  try {
    const target =
      win !== undefined
        ? win
        : typeof window !== 'undefined'
          ? window
          : (globalThis as { matchMedia?: (query: string) => { matches?: boolean } | null });
    if (!target || typeof target.matchMedia !== 'function') return false;
    return Boolean(target.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

export function shouldPlayMatchIntro(opts: ShouldPlayMatchIntroOptions = {}): IntroDecision {
  if (opts.isReplay) return { play: false, reason: 'replay' };
  if (opts.isReconnect) return { play: false, reason: 'reconnect' };
  if (opts.isLoadedSave) return { play: false, reason: 'loaded_save' };
  if (opts.startPaused) return { play: false, reason: 'start_paused' };
  if (opts.isObserver) return { play: false, reason: 'observer' };

  // The mode decides whether an intro is due at all; reduced motion only changes how a due intro is shown.
  const mode = normalizeMatchIntroMode(opts.settings?.matchIntroMode);
  if (mode === 'never') return { play: false, reason: 'setting_never' };

  if (mode === 'first_visit' && hasVisitedMap(opts.mapId, opts.settings)) {
    return { play: false, reason: 'already_visited' };
  }

  const reduced = opts.reducedMotion !== undefined ? Boolean(opts.reducedMotion) : prefersReducedMotion();
  if (reduced) return { play: false, reason: 'reduced_motion' };

  return { play: true, reason: 'play' };
}

/** Every fresh match has music, including when this viewer has opted out of the camera sequence. */
export function matchStingerTiming({ reason }: IntroDecision): 'title' | 'start' | 'none' {
  switch (reason) {
    case 'play':
      return 'title';
    case 'observer':
    case 'setting_never':
    case 'already_visited':
    case 'reduced_motion':
      return 'start';
    default:
      return 'none';
  }
}

/**
 * When no intro plays at a match start, the locked opening glide carries the camera from the map onto
 * the base instead. It runs when the mode skipped the intro (`never`, or `first_visit` on a seen map),
 * and for a live spectator, as before the intro existed. Reduced motion, replays, loaded saves,
 * rejoins and paused starts place the camera with no move.
 */
export function shouldPlayOpeningGlide(
  decision: IntroDecision,
  opts: { reducedMotion?: boolean; startPaused?: boolean } = {}
): boolean {
  if (decision.play || opts.reducedMotion || opts.startPaused) return false;
  return decision.reason === 'setting_never' || decision.reason === 'already_visited' || decision.reason === 'observer';
}

export function resolveMatchCameraPose(
  defaultPose: IntroCameraPose,
  savedZoomHeight: number | null | undefined,
  resetCameraAtStart: boolean,
  minHeight = 20,
  maxHeight = 102
): IntroCameraPose {
  const clampHeight = (h: number): number => Math.max(minHeight, Math.min(maxHeight, h));
  if (resetCameraAtStart) {
    return {
      x: defaultPose.x,
      z: defaultPose.z,
      height: clampHeight(defaultPose.height),
      yaw: defaultPose.yaw,
    };
  }
  const resolvedHeight =
    typeof savedZoomHeight === 'number' && Number.isFinite(savedZoomHeight)
      ? clampHeight(savedZoomHeight)
      : clampHeight(defaultPose.height);
  return {
    x: defaultPose.x,
    z: defaultPose.z,
    height: resolvedHeight,
    yaw: defaultPose.yaw,
  };
}

/**
 * Zoom tracker step: a saved zoom only follows a change the player made after the baseline was taken.
 * `baseline === null` means a scripted move (intro, tour) just ended, so this frame only re-baselines.
 * Returns the height to save, or null when nothing should be saved.
 */
export function nextTrackedZoomHeight(baseline: number | null, goalHeight: number, epsilon = 0.25): number | null {
  if (!Number.isFinite(goalHeight)) return null;
  if (baseline === null || !Number.isFinite(baseline)) return null;
  return Math.abs(goalHeight - baseline) > epsilon ? goalHeight : null;
}

function getNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/**
 * Tracks active match-intro playback, instant skip, camera/HUD unlock, and simulation clock hold.
 * Works cleanly in both browser and headless Node tests.
 */
export class MatchIntroSession {
  introPlaying = false;
  cameraLocked = false;
  hudLocked = false;
  simClockHeld = false;
  isMultiplayer = false;
  localReady = false;
  agreedStartTick: number | null = null;
  startedAtMs = 0;
  unlockedAtMs: number | null = null;

  start(opts: MatchIntroSessionStartOptions): void {
    const now = opts.nowMs ?? getNowMs();
    this.startedAtMs = now;
    this.unlockedAtMs = null;
    this.agreedStartTick = null;
    this.isMultiplayer = Boolean(opts.isMultiplayer);

    const bypassHold = Boolean(opts.isReplay || opts.isReconnect || opts.isLoadedSave);
    if (opts.playIntro && !bypassHold) {
      this.introPlaying = true;
      this.cameraLocked = true;
      this.hudLocked = true;
      this.simClockHeld = true;
      this.localReady = false;
      return;
    }

    this.introPlaying = false;
    this.cameraLocked = false;
    this.hudLocked = false;
    this.localReady = true;
    this.unlockedAtMs = now;
    // In fresh MP matches where intro is skipped/disabled locally, still wait for host `intro_start`
    // while keeping local camera and HUD immediately unlocked.
    this.simClockHeld = this.isMultiplayer && !bypassHold;
  }

  skip(nowMs?: number): MatchIntroSkipResult {
    const now = nowMs ?? getNowMs();
    if (!this.introPlaying) {
      return {
        skipped: false,
        elapsedMs: 0,
        cameraUnlocked: !this.cameraLocked,
        hudUnlocked: !this.hudLocked,
        shouldNotifyReady: false,
      };
    }

    this.introPlaying = false;
    this.cameraLocked = false;
    this.hudLocked = false;
    this.unlockedAtMs = now;
    const shouldNotifyReady = this.isMultiplayer && !this.localReady;
    this.localReady = true;

    if (!this.isMultiplayer) {
      // Single-player: release tick-0 hold immediately on hand-over
      this.simClockHeld = false;
    }

    return {
      skipped: true,
      elapsedMs: Math.max(0, now - this.startedAtMs),
      cameraUnlocked: true,
      hudUnlocked: true,
      shouldNotifyReady,
    };
  }

  finish(nowMs?: number): MatchIntroSkipResult {
    return this.skip(nowMs);
  }

  applyNetIntroStart(startTick: number, nowMs?: number): void {
    const now = nowMs ?? getNowMs();
    const tick = Math.max(0, Math.floor(Number(startTick) || 0));
    this.agreedStartTick = tick;
    this.simClockHeld = false;
    if (this.introPlaying) {
      this.introPlaying = false;
      this.cameraLocked = false;
      this.hudLocked = false;
      this.unlockedAtMs = now;
    }
    this.localReady = true;
  }

  reset(): void {
    this.introPlaying = false;
    this.cameraLocked = false;
    this.hudLocked = false;
    this.simClockHeld = false;
    this.isMultiplayer = false;
    this.localReady = false;
    this.agreedStartTick = null;
    this.startedAtMs = 0;
    this.unlockedAtMs = null;
  }
}

export interface AdvanceHeldSimulationResult {
  steppedTicks: number;
  accumulator: number;
}

/**
 * The one predicate the frame loop uses to hold the simulation clock (single-player intro, multiplayer
 * agreed-start hold). While it is true no simulation step runs, for host, guest and offline alike.
 */
export function isSimClockHeld(introSession: Pick<MatchIntroSession, 'simClockHeld'> | null | undefined): boolean {
  return Boolean(introSession?.simClockHeld);
}

/**
 * Advances simulation at fixed `simDt` unless `introSession.simClockHeld` is active,
 * holding single-player tick 0 until intro completion/skip so AI gets zero head start.
 */
export function advanceHeldSimulation(
  introSession: Pick<MatchIntroSession, 'simClockHeld'>,
  sim: { step: (dt: number) => void },
  accumulator: number,
  rawDt: number,
  simDt: number,
  simSpeed = 1,
  onTickStepped?: () => void,
  maxSubSteps = simSpeed >= 2 ? 6 : 4
): AdvanceHeldSimulationResult {
  if (isSimClockHeld(introSession)) {
    return { steppedTicks: 0, accumulator: 0 };
  }
  if (!(simDt > 0) || !Number.isFinite(simDt)) return { steppedTicks: 0, accumulator: 0 };
  const limit = Number.isFinite(maxSubSteps) ? Math.max(1, Math.floor(maxSubSteps)) : 4;
  let nextAcc = Math.max(0, accumulator + rawDt * simSpeed) || 0;
  let steppedTicks = 0;
  while (nextAcc >= simDt && steppedTicks < limit) {
    sim.step(simDt);
    onTickStepped?.();
    nextAcc -= simDt;
    steppedTicks++;
  }
  return { steppedTicks, accumulator: Math.min(nextAcc, simDt) };
}
