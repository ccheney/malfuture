/**
 * Settings storage (`src/ui/settingsStore.ts`).
 *
 * The player's settings live under `malfuture.settings.v1`. Keybinds are also mirrored to
 * `malfuture.keybinds.v1` (read by the input controller) and the intro fields to
 * `malfuture.introSettings.v1` (read by the match intro). The settings key wins at load time; the
 * other two keys only fill a field the settings key does not hold (first boot, older saves).
 *
 * UI-layer module: nothing on the simulation path imports it. It is Node-safe for tests.
 */
import { UI_USER_SCALE_MIN, UI_USER_SCALE_MAX } from './uiScale.js';
import { clamp } from '../engine/math.js';
import { normalizeColorblindMode, type ColorblindMode } from '../assets/palette.js';
import {
  DEFAULT_KEYBINDS,
  loadKeybindMap,
  normalizeKeybindMap,
  type KeybindMap,
  type KeybindStorageLike,
} from '../game/input.js';
import {
  DEFAULT_MATCH_INTRO_MODE,
  DEFAULT_RESET_CAMERA_AT_START,
  loadIntroSettings,
  normalizeMatchIntroMode,
  saveIntroSettings,
  type IntroStorageLike,
  type MatchIntroMode,
} from './introSettings.js';
import { normalizeReducedMotionMode, type DialogsSettingsState, type ReducedMotionMode } from './dialogs.js';

export const SETTINGS_STORAGE_KEY = 'malfuture.settings.v1';

export interface MainSettings extends DialogsSettingsState {
  masterVol: number;
  sfxVol: number;
  musicVol: number;
  sfxMuted: boolean;
  musicMuted: boolean;
  voicesDisabled: boolean;
  panSpeed: number;
  edgeScroll: boolean;
  simSpeed: 1 | 2;
  showDebug: boolean;
  quality: 'low' | 'medium' | 'high';
  outlines: boolean;
  shadows: boolean;
  bloom: boolean;
  rayTracing: boolean;
  cursorLight: boolean;
  hdrEnabled: boolean;
  liveSignageEnabled: boolean;
  perfGovernorEnabled: boolean;
  wakeLockEnabled: boolean;
  nativeRtsControls: boolean;
  rtsDefaultsV2?: boolean;
  voiceCmdEnabled: boolean;
  webmcpEnabled: boolean;
  localAiEnabled: boolean;
  dayNightEnabled: boolean;
  weatherEnabled: boolean;
  matchIntroMode: MatchIntroMode;
  introDefaultV2?: boolean;
  resetCameraAtStart: boolean;
  colorblindMode: ColorblindMode;
  captionsEnabled: boolean;
  soundCaptionsEnabled: boolean;
  reducedMotionMode: ReducedMotionMode;
  hudScale: number;
  keybinds: KeybindMap;
}

export type SettingsStorageLike = IntroStorageLike & KeybindStorageLike;

export const DEFAULT_SETTINGS: Readonly<MainSettings> = Object.freeze({
  masterVol: 0.85,
  sfxVol: 0.8,
  musicVol: 0.5,
  sfxMuted: false,
  musicMuted: false,
  voicesDisabled: false,
  panSpeed: 1.0,
  edgeScroll: true,
  simSpeed: 1,
  showDebug: false,
  quality: 'high',
  outlines: true,
  shadows: true,
  bloom: true,
  rayTracing: true,
  cursorLight: true,
  hdrEnabled: true,
  liveSignageEnabled: true,
  perfGovernorEnabled: true,
  wakeLockEnabled: true,
  nativeRtsControls: true,
  rtsDefaultsV2: true,
  voiceCmdEnabled: false,
  webmcpEnabled: true,
  localAiEnabled: true,
  dayNightEnabled: true,
  weatherEnabled: true,
  matchIntroMode: DEFAULT_MATCH_INTRO_MODE,
  introDefaultV2: true,
  resetCameraAtStart: DEFAULT_RESET_CAMERA_AT_START,
  colorblindMode: 'normal',
  captionsEnabled: true,
  soundCaptionsEnabled: false,
  reducedMotionMode: 'auto',
  hudScale: 1,
  keybinds: Object.freeze({ ...DEFAULT_KEYBINDS }) as KeybindMap,
} as MainSettings);

/** A fresh, mutable copy of the defaults. */
export function createDefaultSettings(): MainSettings {
  return { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } };
}

/** A stored number in range, or the default when it is missing or not a finite number. */
function rangeOr(raw: unknown, fallback: number, lo: number, hi: number): number {
  const n = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
  return clamp(Number.isFinite(n) && raw !== '' ? n : fallback, lo, hi);
}

function boolOr(raw: unknown, fallback: boolean): boolean {
  return raw !== undefined ? Boolean(raw) : fallback;
}

/**
 * Turns the parsed `malfuture.settings.v1` object into settings. `fallback` supplies the intro
 * fields and keybinds when the stored object does not hold them.
 */
export function normalizeStoredSettings(
  parsed: Partial<MainSettings>,
  fallback: Pick<MainSettings, 'matchIntroMode' | 'resetCameraAtStart' | 'keybinds'>
): MainSettings {
  const d = DEFAULT_SETTINGS;
  const migratedRts = Boolean(parsed.rtsDefaultsV2);
  const migratedIntro = Boolean(parsed.introDefaultV2);
  const parsedIntroMode = parsed.matchIntroMode !== undefined ? normalizeMatchIntroMode(parsed.matchIntroMode) : null;
  return {
    masterVol: rangeOr(parsed.masterVol, d.masterVol, 0, 1),
    sfxVol: rangeOr(parsed.sfxVol, d.sfxVol, 0, 1),
    musicVol: rangeOr(parsed.musicVol, d.musicVol, 0, 1),
    sfxMuted: Boolean(parsed.sfxMuted),
    musicMuted: Boolean(parsed.musicMuted),
    voicesDisabled: parsed.voicesDisabled === true,
    panSpeed: rangeOr(parsed.panSpeed, d.panSpeed, 0.5, 2.0),
    edgeScroll: migratedRts ? boolOr(parsed.edgeScroll, true) : true,
    simSpeed: parsed.simSpeed === 2 ? 2 : 1,
    showDebug: Boolean(parsed.showDebug),
    quality:
      parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high' ? parsed.quality : 'high',
    outlines: boolOr(parsed.outlines, true),
    shadows: boolOr(parsed.shadows, true),
    bloom: boolOr(parsed.bloom, true),
    rayTracing: boolOr(parsed.rayTracing, true),
    cursorLight: boolOr(parsed.cursorLight, true),
    hdrEnabled: boolOr(parsed.hdrEnabled, true),
    liveSignageEnabled: boolOr(parsed.liveSignageEnabled, true),
    perfGovernorEnabled: boolOr(parsed.perfGovernorEnabled, true),
    wakeLockEnabled: boolOr(parsed.wakeLockEnabled, true),
    nativeRtsControls: migratedRts ? boolOr(parsed.nativeRtsControls, true) : true,
    rtsDefaultsV2: true,
    voiceCmdEnabled: Boolean(parsed.voiceCmdEnabled),
    webmcpEnabled: boolOr(parsed.webmcpEnabled, true),
    localAiEnabled: boolOr(parsed.localAiEnabled, true),
    dayNightEnabled: boolOr(parsed.dayNightEnabled, true),
    weatherEnabled: boolOr(parsed.weatherEnabled, true),
    matchIntroMode:
      parsedIntroMode !== null
        ? !migratedIntro && parsedIntroMode === 'first_visit'
          ? d.matchIntroMode
          : parsedIntroMode
        : fallback.matchIntroMode,
    introDefaultV2: true,
    resetCameraAtStart:
      parsed.resetCameraAtStart !== undefined ? Boolean(parsed.resetCameraAtStart) : fallback.resetCameraAtStart,
    colorblindMode: normalizeColorblindMode(parsed.colorblindMode),
    captionsEnabled: boolOr(parsed.captionsEnabled, true),
    soundCaptionsEnabled: Boolean(parsed.soundCaptionsEnabled),
    reducedMotionMode: normalizeReducedMotionMode(parsed.reducedMotionMode),
    hudScale: rangeOr(parsed.hudScale, d.hudScale, UI_USER_SCALE_MIN, UI_USER_SCALE_MAX),
    keybinds:
      parsed.keybinds && typeof parsed.keybinds === 'object'
        ? normalizeKeybindMap(parsed.keybinds)
        : { ...fallback.keybinds },
  };
}

function resolveStorage(storage?: SettingsStorageLike | null): SettingsStorageLike | null {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Accessing localStorage can throw in restricted frames
  }
  return null;
}

/** Reads the settings the player saved (all three keys), falling back to the defaults. */
export function loadStoredSettings(storage?: SettingsStorageLike | null): MainSettings {
  const store = resolveStorage(storage);
  const introSettings = loadIntroSettings(store);
  const fallback = {
    matchIntroMode: introSettings.matchIntroMode,
    resetCameraAtStart: introSettings.resetCameraAtStart,
    keybinds: loadKeybindMap(store),
  };
  const defaults = { ...createDefaultSettings(), ...fallback };
  try {
    const raw = store?.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    return normalizeStoredSettings(parsed as Partial<MainSettings>, fallback);
  } catch {
    return defaults;
  }
}

/** Writes the settings and their mirrors in the keybind and intro keys. */
export function saveStoredSettings(
  settings: MainSettings,
  savedCameraHeight: number | null,
  storage?: SettingsStorageLike | null
): void {
  const store = resolveStorage(storage);
  try {
    store?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private mode failures
  }
  saveIntroSettings(
    {
      matchIntroMode: settings.matchIntroMode,
      resetCameraAtStart: settings.resetCameraAtStart,
      savedCameraHeight,
    },
    store
  );
}
