/**
 * Input Controller for MALFUTURE:
 * - Left-click selection, double-click visible type select, Shift-click toggle, marquee drag
 * - Context-sensitive right-click smart orders (Attack, Harvest, Return Cargo, Move, Set Rally)
 * - Building placement snapping & validation
 * - Camera pan (WASD / Arrows / Middle-mouse drag / confined edge-scroll), wheel zoom, Q/E/R yaw
 * - Control groups 1..9 (Ctrl assign, Shift add, Alt steal, double-tap center), F1..F4 bookmarks, ./, idle cycling
 * - Fullscreen Keyboard Lock + confined Pointer Lock virtual cursor (toggleable via nativeRtsControls)
 */
import {
  TILE_SIZE,
  MAP_SIZE,
  WORLD_SIZE,
  clamp,
  unprojectRay,
  rayIntersectsPlane,
  projectToScreen,
  type Mat4Like,
} from '../engine/math.js';
import { CAMERA_DEFAULTS } from '../engine/camera.js';
import { BUILDINGS, UNITS, getDefName } from './config.js';
import { canBoardDropship, DROPSHIP_RANGE, inDropshipRange } from './sim/airliftRules.js';
import { canAttackLayer } from './sim/airCombat.js';
import { isSupportVehicle } from './sim/supportOrders.js';
import type { SimRepairDrone } from './simulation.js';
import {
  buildingFootprintVisible,
  getRememberedBridge,
  getRememberedEnemyBuildings,
  getRememberedGarrison,
  getRememberedScrapField,
  getRememberedTechLandmark,
} from './fogMemory.js';
import { isGauntletCombatOrSpecialistUnit } from './tacticalGauntletSystem.js';
import { isCampaignDetachmentSelectionMode } from './campaign/runtime/liveMissionBuilder.js';
import { pickMapObjectAtScreen } from './mapObjects.js';
import { isTauriRuntime } from '../net/tauriRuntime.js';
import type { BuildingDef, BuildingState, SimulationLike, UnitDef, UnitState } from './types.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from './visibilityHelpers.js';
import { t } from '../i18n/format.js';

/**
 * HUD controls a pointer-locked left click is forwarded to. Anything clickable on the HUD must match it,
 * most simply by being a real control or carrying role="button" and tabindex.
 */
export const LOCKED_CLICK_FORWARD_SELECTOR =
  'button, a, input, select, label, [role="button"], [tabindex], .build-card, .group-hdr, .hudv2-card, .hudv2-toast, .minimap-wrap';

export type CursorMode =
  | 'normal'
  | 'select'
  | 'move'
  | 'attack'
  | 'attackMove'
  | 'patrol'
  | 'place'
  | 'harvest'
  | 'rally'
  | 'repair'
  | string;

/** Two clicks this close in time, and in pixels on open ground, are a double-click. */
const DOUBLE_CLICK_MS = 360;
const DOUBLE_CLICK_PX = 8;
/** How often the pointer looks again at what is under it. Units move while the mouse rests. */
const HOVER_ORDER_MS = 80;
/** Targeting modes that share a pointer with a basic order. */
const TARGETING_CURSORS: Record<string, CursorMode> = {
  harpoon: 'attack',
  airlift: 'rally',
  dropBunker: 'rally',
  skyDrop: 'rally',
};

export interface VirtualCursorState {
  active: boolean;
  x: number;
  y: number;
  mode: CursorMode;
}

export interface CameraBookmark {
  x: number;
  z: number;
  yaw: number | undefined;
  height: number | undefined;
}

export interface WallLineTile {
  tx: number;
  tz: number;
  valid: boolean;
  willBulldoze?: boolean;
}

export interface HoveredMapObject {
  kind: string;
  id: number | string;
}

export interface OrderMarker {
  wx: number;
  wy: number;
  wz: number;
  kind: string;
  bornAt: number;
}

export interface InputCameraLike {
  viewProj?: Mat4Like | null;
  invViewProj?: Mat4Like | null;
  steadyInvViewProj?: Mat4Like | null;
  fovRad?: number;
  pitch?: number;
  height?: number;
  goalHeight?: number;
  minHeight?: number;
  maxHeight?: number;
  distance?: number;
  yaw?: number;
  goalYaw?: number;
  targetX?: number;
  targetZ?: number;
  goalTargetX?: number;
  goalTargetZ?: number;
  setAspect?: (w: number, h: number) => void;
  jumpTo?: (wx: number, wz: number) => void;
  focusOn?: (wx: number, wz: number) => void;
  panBy?: (dx: number, dz: number, smooth?: boolean) => void;
  panScreen?: (dx: number, dz: number) => void;
  pan?: (dx: number, dz: number) => void;
  zoomBy?: (delta: number) => void;
  zoom?: (delta: number) => void;
  adjustHeight?: (delta: number) => void;
  nudgeYaw?: (delta: number) => void;
  resetYaw?: () => void;
  screenToWorld?: (
    sx: number,
    sy: number,
    w: number,
    h: number
  ) => { x?: number; y?: number; z?: number; [idx: number]: number } | null;
  [key: string]: unknown;
}

function panCameraScreen(camera: InputCameraLike, sx: number, sz: number): void {
  if (typeof camera.panBy === 'function') {
    camera.panBy(sx, sz, false);
  } else if (typeof camera.panScreen === 'function') {
    camera.panScreen(sx, sz);
  } else if (typeof camera.pan === 'function') {
    const yaw = camera.yaw ?? Math.PI * 0.25;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    camera.pan(sx * cos - sz * sin, sx * sin + sz * cos);
  }
}

export interface InputUiStateLike {
  mode: string;
  selectedIds: number[];
  selectedMapObject?: HoveredMapObject | null;
  hoveredMapObject?: HoveredMapObject | null;
  hoverPropId?: number | string | null;
  showDebug?: boolean;
  virtualCursor?: VirtualCursorState;
  unitToGroup?: Map<number, number>;
  orderMarkers: OrderMarker[];
  marquee: {
    active: boolean;
    x0: number | null;
    y0: number | null;
    x1: number | null;
    y1: number | null;
  };
  placement: {
    active: boolean;
    type: string | null;
    tx: number;
    tz: number;
    valid: boolean;
    willBulldoze?: boolean;
    lineTiles?: WallLineTile[] | null;
    lineCount?: number;
    lineCost?: number;
    lineAlloy?: number;
  };
  [key: string]: unknown;
}

export interface InputAudioLike {
  unlock?: () => void;
  playClick?: () => void;
  playExpansionSfx?: (kind: string, data?: Record<string, unknown>) => void;
  [key: string]: unknown;
}

export interface InputUnitLike extends UnitState {
  dead?: boolean;
  wx?: number;
  wy?: number;
  wz?: number;
  targetCrystal?: unknown;
  path?: unknown[];
  targetScrapId?: unknown;
  attackTargetId?: unknown;
  attackPropId?: number | null;
  waypoints?: unknown[];
}

export interface InputBuildingLike extends BuildingState {
  dead?: boolean;
  wx?: number;
  wz?: number;
  _paidCredits?: number;
  _isFogGhost?: boolean;
}

export interface InputSimLike extends Omit<
  SimulationLike,
  'units' | 'buildings' | 'fog' | 'getTeamFog' | 'relics' | 'caches' | 'worldMechanics' | 'scrapFields'
> {
  units?: InputUnitLike[];
  repairDrones?: SimRepairDrone[];
  buildings?: InputBuildingLike[];
  fog?: {
    grid?: ArrayLike<number>;
    isFootprintExplored?: (tx: number, tz: number, w: number, h: number) => boolean;
    isWorldExplored?: (wx: number, wz: number) => boolean;
    isExplored?: (tx: number, tz: number) => boolean;
  } | null;
  getTeamFog?: (teamId?: number) => InputSimLike['fog'];
  relics?: {
    relics?: Array<{
      id: number;
      x: number;
      y?: number;
      z: number;
      exposed?: boolean;
      socketBuildingId?: number | null;
      carrierId?: number | null;
      cooldown: number;
      [key: string]: unknown;
    }>;
    triggerDropBunker?: (team: number, wx: number, wz: number) => boolean;
    [key: string]: unknown;
  } | null;
  caches?: {
    neutralEntities?: Array<Record<string, unknown>>;
    getNearestNeutralTarget?: (wx: number, wz: number, radius: number) => { id: number; x: number; z: number } | null;
    [key: string]: unknown;
  } | null;
  worldMechanics?: {
    garrisons?: Array<{ id: number; x: number; z: number; radius?: number; owner: number; destroyed?: boolean }>;
    bridges?: Array<{ id: number; state: string; x: number; z: number; kioskX?: number; kioskZ?: number }>;
    techLandmarks?: Array<{ id: number; x: number; z: number; owner: number }>;
    triggerDropPod?: (team: number, wx: number, wz: number) => boolean;
    [key: string]: unknown;
  } | null;
  scrapFields?: Array<{
    hulkPieceId?: number;
    id: number;
    x: number;
    z: number;
    amount?: number;
    radius?: number;
    [key: string]: unknown;
  }>;
  disasters?: {
    crashedHulks?: Array<{ id: number; x: number; z: number; scrapped?: boolean; [key: string]: unknown }>;
    [key: string]: unknown;
  } | null;
  wreckage?: Array<{ id: number; x: number; z: number; [key: string]: unknown }>;
  crystalSim?: { amount?: ArrayLike<number>; [key: string]: unknown };
  crystals?: { amount?: ArrayLike<number>; [key: string]: unknown };
  crystalAmount?: ArrayLike<number>;
  getLatestAlertPing?: () => { wx?: number; wz?: number; x?: number; z?: number } | null;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  willBulldozeProps?: (tx: number, tz: number, w: number, h: number) => boolean;
  getEffectiveCost?: (team: number, baseCost: number, kind?: 'unit' | 'building' | 'other') => number;
  getWallReplacementTarget?: (team: number, type: string, tx: number, tz: number) => { _paidCredits?: number } | null;
  placeBuilding?: (team: number, type: string, tx: number, tz: number) => unknown;
  pickDestructibleProp?: (
    wx: number,
    wz: number,
    radius: number
  ) => { propId: number | string; x?: number; z?: number } | null;
  issueAttackProp?: (unitIds: number[], propId: number | string) => void;
  issueMove?: (unitIds: number[], wx: number, wz: number, opts?: Record<string, unknown>) => void;
  issuePatrol?: (
    unitIds: number[],
    wx: number,
    wz: number,
    x2?: unknown,
    z2?: unknown,
    opts?: Record<string, unknown>
  ) => void;
  issueAttack?: (unitIds: number[], targetId: number | string, opts?: { queue?: boolean }) => void;
  issueEngineerAction?: (unitIds: number[], targetId: number, opts?: { queue?: boolean }) => boolean;
  issueReturnCargo?: (unitIds: number[], refineryId: number | null, opts?: { queue?: boolean }) => void;
  issueHarvest?: (unitIds: number[], tx: number, tz: number, opts?: Record<string, unknown>) => void;
  issueSalvage?: (unitIds: number[], scrapFieldId: number, extra?: unknown, opts?: Record<string, unknown>) => void;
  issueStop?: (unitIds: number[]) => void;
  setRallyPoint?: (buildingId: number, wx: number, wz: number) => void;
  repairBuilding?: (team: number, buildingId: number) => void;
  toggleRepair?: (buildingId: number) => void;
  sellBuilding?: (team: number, buildingId: number) => void;
  castPower?: (team: number, powerId: string, wx: number, wz: number) => boolean;
}

export interface InputControllerOptions {
  camera: InputCameraLike;
  getSim: () => InputSimLike | null | undefined;
  uiState: InputUiStateLike;
  audio?: InputAudioLike | null;
  isModalOpen?: () => boolean;
  isInputLocked?: () => boolean;
  onTogglePause?: () => void;
  onToggleMute?: () => void;
  onToggleMusic?: () => void;
  /** Esc with nothing left to cancel opens the command menu (#143). */
  onOpenMenu?: () => void;
  onOpenHelp?: () => void;
  onOpenTechTree?: () => void;
  onOpenSettings?: () => void;
  onJumpToAlert?: () => void;
  onJumpToHarvester?: () => void;
  onJumpToSalvager?: () => void;
  onSelectAllArmy?: () => void;
  onActivatePower?: (powerId: string) => void;
  onModeChange?: () => void;
  dispatchCommand?: ((cmd: string, payload?: Record<string, unknown>) => boolean) | null;
  onToggleChat?: (() => void) | null;
  onPackOrDeploy?: (() => void) | null;
  onTriggerInspectorAction?: ((actionId: string) => boolean) | null;
  onUiNotify?: ((msg: string) => void) | null;
  onCursorChange?: ((cursor: VirtualCursorState) => void) | null;
  onLockChange?: (() => void) | null;
  nativeRtsControls?: boolean;
  edgeScrollEnabled?: boolean;
  keybinds?: Partial<KeybindMap> | null;
}

export type KeybindActionId =
  | 'yawLeft'
  | 'yawRight'
  | 'yawReset'
  | 'attackMove'
  | 'stop'
  | 'chat'
  | 'homeYard'
  | 'harvester'
  | 'idleWorker'
  | 'idleCombat'
  | 'selectAllArmy'
  | 'powerEmp'
  | 'powerRecon'
  | 'powerCatalyst'
  | 'techTree'
  | 'packDeploy'
  | 'settings'
  | 'pause'
  | 'pauseAlt'
  | 'jumpAlert'
  | 'toggleDebug'
  | 'muteSfx'
  | 'muteMusic'
  | 'springSleeper'
  | 'compoundLockdown'
  | 'advanceWonder'
  | 'sabotageFactory'
  | 'voicePtt'
  | 'morph'
  | 'siegeAnchor'
  | 'packFacility'
  | 'panUp'
  | 'panLeft'
  | 'panDown'
  | 'panRight';

export type KeybindMap = Record<KeybindActionId, string>;

export interface KeybindActionMeta {
  id: KeybindActionId;
  label: string;
  category: 'ORDERS' | 'CAMERA' | 'GROUPS' | 'SYSTEM';
  defaultCode: string;
}

export const KEYBINDS_STORAGE_KEY = 'malfuture.keybinds.v1';

function defineKeybindMeta(
  id: KeybindActionId,
  defaultLabel: string,
  category: KeybindActionMeta['category'],
  defaultCode: string
): KeybindActionMeta {
  return Object.freeze({
    id,
    get label(): string {
      return t(`uiHud.keybind.${id}`, undefined, defaultLabel);
    },
    category,
    defaultCode,
  });
}

export const KEYBIND_ACTION_META: readonly KeybindActionMeta[] = Object.freeze([
  defineKeybindMeta('attackMove', 'Attack-Move', 'ORDERS', 'KeyG'),
  defineKeybindMeta('stop', 'Stop Units', 'ORDERS', 'KeyZ'),
  defineKeybindMeta('packDeploy', 'Pack / Deploy MCV', 'ORDERS', 'KeyU'),
  defineKeybindMeta('powerEmp', 'EMP Shockwave', 'ORDERS', 'KeyX'),
  defineKeybindMeta('powerRecon', 'Orbital Sat-Scan', 'ORDERS', 'KeyV'),
  defineKeybindMeta('powerCatalyst', 'Catalyst Strike', 'ORDERS', 'KeyC'),
  defineKeybindMeta('springSleeper', 'Spring Sleeper', 'ORDERS', 'KeyJ'),
  defineKeybindMeta('compoundLockdown', 'Compound Lockdown', 'ORDERS', 'KeyL'),
  defineKeybindMeta('advanceWonder', 'Advance Wonder', 'ORDERS', 'KeyY'),
  defineKeybindMeta('sabotageFactory', 'Sabotage Facility', 'ORDERS', 'KeyK'),
  defineKeybindMeta('yawLeft', 'Rotate Camera Left', 'CAMERA', 'KeyQ'),
  defineKeybindMeta('yawRight', 'Rotate Camera Right', 'CAMERA', 'KeyE'),
  defineKeybindMeta('yawReset', 'Reset Camera Yaw', 'CAMERA', 'KeyR'),
  defineKeybindMeta('idleWorker', 'Cycle Idle Worker', 'GROUPS', 'Period'),
  defineKeybindMeta('idleCombat', 'Cycle Idle Combat', 'GROUPS', 'Comma'),
  defineKeybindMeta('selectAllArmy', 'Select All Army', 'GROUPS', 'KeyF'),
  defineKeybindMeta('homeYard', 'Jump to Home Yard', 'SYSTEM', 'KeyH'),
  defineKeybindMeta('harvester', 'Cycle Harvesters', 'SYSTEM', 'KeyI'),
  defineKeybindMeta('techTree', 'Tech Tree', 'SYSTEM', 'KeyT'),
  defineKeybindMeta('jumpAlert', 'Jump to Alert', 'SYSTEM', 'KeyB'),
  defineKeybindMeta('pauseAlt', 'Pause (Alt)', 'SYSTEM', 'Space'),
  defineKeybindMeta('pause', 'Pause / Resume', 'SYSTEM', 'KeyP'),
  defineKeybindMeta('muteSfx', 'Mute SFX', 'SYSTEM', 'KeyM'),
  defineKeybindMeta('muteMusic', 'Mute Music', 'SYSTEM', 'KeyN'),
  defineKeybindMeta('settings', 'System Settings', 'SYSTEM', 'KeyO'),
  defineKeybindMeta('toggleDebug', 'Telemetry Overlay', 'SYSTEM', 'Semicolon'),
  defineKeybindMeta('chat', 'Toggle Chat', 'SYSTEM', 'Enter'),
  defineKeybindMeta('voicePtt', 'Voice Push-to-Talk', 'SYSTEM', 'Backquote'),
  defineKeybindMeta('morph', 'Morph', 'ORDERS', 'Minus'),
  defineKeybindMeta('siegeAnchor', 'Siege Anchor', 'ORDERS', 'Equal'),
  defineKeybindMeta('packFacility', 'Pack / Deploy Facility', 'ORDERS', 'Backslash'),
  defineKeybindMeta('panUp', 'Pan Up', 'CAMERA', 'KeyW'),
  defineKeybindMeta('panLeft', 'Pan Left', 'CAMERA', 'KeyA'),
  defineKeybindMeta('panDown', 'Pan Down', 'CAMERA', 'KeyS'),
  defineKeybindMeta('panRight', 'Pan Right', 'CAMERA', 'KeyD'),
] as const);

export const DEFAULT_KEYBINDS: Readonly<KeybindMap> = Object.freeze(
  Object.fromEntries(KEYBIND_ACTION_META.map((m) => [m.id, m.defaultCode])) as KeybindMap
);

const RESERVED_KEY_CODES = new Set([
  'Escape',
  'Tab',
  'CapsLock',
  'ContextMenu',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
  // F1-F4 are camera bookmarks; F5 reloads, F11 is fullscreen, F12 opens dev tools, and the rest have
  // browser or OS defaults that a game binding would not stop.
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
]);

export function isValidBindableKeyCode(code: unknown): code is string {
  if (typeof code !== 'string') return false;
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 24) return false;
  if (RESERVED_KEY_CODES.has(trimmed)) return false;
  return /^[A-Za-z0-9]+$/.test(trimmed);
}

/** Keys the observer view reads while observing (caster panel, replay seek). */
export const OBSERVER_KEY_CODES: readonly string[] = Object.freeze(['KeyH', 'BracketLeft', 'BracketRight']);

/**
 * Why a key cannot be bound right now, as a short status line, or null when it can. Beyond the fixed reserved
 * keys, V is push-to-talk while voice commands are on (that handler runs first and stops the key), and the
 * observer keys are read by the observer view while observing.
 */
export function getKeybindRefusal(
  code: string,
  context: { voiceCommandsOn?: boolean; observing?: boolean } = {}
): string | null {
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return t(
      'uiHud.keybind.refusal.functionKey',
      undefined,
      'Function keys are reserved. Press another key (Esc to cancel).'
    );
  }
  if (!isValidBindableKeyCode(code)) {
    return t(
      'uiHud.keybind.refusal.reserved',
      undefined,
      'Key reserved or unsupported. Press another key (Esc to cancel).'
    );
  }
  if (code === 'KeyV' && context.voiceCommandsOn) {
    return t(
      'uiHud.keybind.refusal.voicePtt',
      undefined,
      'V is push-to-talk while voice commands are on. Press another key (Esc to cancel).'
    );
  }
  if (context.observing && OBSERVER_KEY_CODES.includes(code)) {
    return t(
      'uiHud.keybind.refusal.observer',
      undefined,
      'H, [ and ] control the observer view. Press another key (Esc to cancel).'
    );
  }
  return null;
}

const KEY_LABEL_MAP: Readonly<Record<string, string>> = Object.freeze({
  Space: 'SPACE',
  Enter: 'ENTER',
  Period: '.',
  Comma: ',',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Backspace: 'BKSP',
});

export function formatKeyCodeLabel(code: string): string {
  if (!code) return '?';
  if (code === 'Space') return t('uiHud.keybind.key.space', undefined, 'SPACE');
  if (code === 'Enter') return t('uiHud.keybind.key.enter', undefined, 'ENTER');
  if (code === 'Backspace') return t('uiHud.keybind.key.backspace', undefined, 'BKSP');
  if (KEY_LABEL_MAP[code]) return KEY_LABEL_MAP[code];
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) {
    return t('uiHud.keybind.key.numpad', { key: code.slice(6).toUpperCase() }, `NUM ${code.slice(6).toUpperCase()}`);
  }
  return code.toUpperCase();
}

/** The `aria-keyshortcuts` value for a key code: the key the browser reports ("B", "Space", "Enter", "."). */
export function keyCodeToAriaShortcut(code: string): string {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code === 'Space' || code === 'Enter' || code === 'Backspace' || /^F\d+$/.test(code)) return code;
  const label = KEY_LABEL_MAP[code];
  return label && label.length === 1 ? label : code;
}

export function normalizeKeybindMap(raw: unknown): KeybindMap {
  const result = { ...DEFAULT_KEYBINDS } as KeybindMap;
  if (!raw || typeof raw !== 'object') return result;
  const src = raw as Record<string, unknown>;
  const usedCodes = new Set<string>();
  const pendingFallback: KeybindActionId[] = [];

  for (const meta of KEYBIND_ACTION_META) {
    const candidate = src[meta.id];
    const code = isValidBindableKeyCode(candidate) ? candidate : meta.defaultCode;
    if (!usedCodes.has(code)) {
      result[meta.id] = code;
      usedCodes.add(code);
    } else {
      pendingFallback.push(meta.id);
    }
  }

  for (const actionId of pendingFallback) {
    const defCode = DEFAULT_KEYBINDS[actionId];
    if (!usedCodes.has(defCode)) {
      result[actionId] = defCode;
      usedCodes.add(defCode);
      continue;
    }
    const free = KEYBIND_ACTION_META.find((m) => !usedCodes.has(m.defaultCode))?.defaultCode;
    if (free) {
      result[actionId] = free;
      usedCodes.add(free);
    }
  }

  return result;
}

export interface KeybindReceiver {
  setKeybinds?: (keybinds: KeybindMap, ...rest: never[]) => unknown;
}

/**
 * Hands the keybind map to the HUD, dialogs, input and coach only when it changed, or to a receiver that has
 * not had the current map yet. Settings are applied on every mute, music, speed or volume change; pushing an
 * unchanged map rebuilt the build grid and keybind rows each time, dropping hover, focus and highlights.
 * `onChange` runs once per new map (for example to persist it).
 */
export function createKeybindSync(
  onChange?: (map: KeybindMap) => void
): (
  map: KeybindMap,
  receivers: ReadonlyArray<KeybindReceiver | null | undefined>,
  push: (receiver: KeybindReceiver, map: KeybindMap) => void
) => number {
  let lastKey = '';
  let served = new WeakSet<object>();
  return (map, receivers, push) => {
    const key = JSON.stringify(map);
    if (key !== lastKey) {
      lastKey = key;
      served = new WeakSet();
      onChange?.(map);
    }
    let pushed = 0;
    for (const r of receivers) {
      if (!r || served.has(r)) continue;
      served.add(r);
      push(r, map);
      pushed++;
    }
    return pushed;
  };
}

export function resolveKeybindCollision(
  map: KeybindMap,
  action: KeybindActionId,
  nextCode: string
): { map: KeybindMap; swappedWith: KeybindActionId | null } {
  const next = normalizeKeybindMap(map);
  if (!isValidBindableKeyCode(nextCode)) {
    return { map: next, swappedWith: null };
  }
  const prevCode = next[action];
  if (prevCode === nextCode) {
    return { map: next, swappedWith: null };
  }
  let swappedWith: KeybindActionId | null = null;
  for (const meta of KEYBIND_ACTION_META) {
    if (meta.id !== action && next[meta.id] === nextCode) {
      next[meta.id] = prevCode;
      swappedWith = meta.id;
      break;
    }
  }
  next[action] = nextCode;
  return { map: next, swappedWith };
}

export interface KeybindStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function resolveKeybindStorage(explicit?: KeybindStorageLike | null): KeybindStorageLike | null {
  if (explicit) return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Restricted storage access
  }
  try {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (desc && 'value' in desc && desc.value) return desc.value as KeybindStorageLike;
  } catch {
    // No-op
  }
  return null;
}

export function loadKeybindMap(storage?: KeybindStorageLike | null): KeybindMap {
  const store = resolveKeybindStorage(storage);
  if (!store) return { ...DEFAULT_KEYBINDS };
  try {
    const raw = store.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KEYBINDS };
    return normalizeKeybindMap(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_KEYBINDS };
  }
}

export function saveKeybindMap(map: Partial<KeybindMap>, storage?: KeybindStorageLike | null): KeybindMap {
  const normalized = normalizeKeybindMap(map);
  const store = resolveKeybindStorage(storage);
  if (store) {
    try {
      store.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

const META_CODES = new Set(['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);
const ALT_CODES = new Set(['AltLeft', 'AltRight']);
const CTRL_CODES = new Set(['ControlLeft', 'ControlRight']);
const PAN_KEY_TO_CODE: Readonly<Record<string, string>> = Object.freeze({
  w: 'KeyW',
  a: 'KeyA',
  s: 'KeyS',
  d: 'KeyD',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
});
export const NATIVE_RTS_LOCK_KEYS = Object.freeze(['Escape', 'KeyW', 'KeyR', 'Tab', 'KeyT', 'KeyN']);
const CAMERA_BOOKMARK_CODES = Object.freeze(['F1', 'F2', 'F3', 'F4']);

function isComposingOrDeadKey(e: Pick<KeyboardEvent, 'isComposing' | 'key'> & { keyCode?: number }): boolean {
  return Boolean(
    e.isComposing || e.keyCode === 229 || e.key === 'Dead' || e.key === 'Process' || e.key === 'Unidentified'
  );
}

function isTextInputElement(el: unknown): boolean {
  if (!el || typeof el !== 'object') return false;
  const node = el as { id?: string; tagName?: string; type?: string; isContentEditable?: boolean };
  if (node.id === 'hud-chat-input') return true;
  if (node.isContentEditable) return true;
  const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const t = typeof node.type === 'string' ? node.type.toLowerCase() : 'text';
    return !['button', 'checkbox', 'radio', 'range', 'file', 'submit', 'reset', 'image'].includes(t);
  }
  return false;
}

/** Moves a range input to the value under `clientX` and fires `input` and `change`, as a real press would. */
export function setRangeFromClientX(el: HTMLInputElement, clientX: number): void {
  const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
  if (!rect || !(rect.width > 0)) return;
  const min = Number(el.min) || 0;
  const max = el.max === '' || el.max == null ? 100 : Number(el.max);
  const step = Number(el.step) > 0 ? Number(el.step) : 1;
  const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const raw = min + u * (max - min);
  const next = Math.max(min, Math.min(max, min + Math.round((raw - min) / step) * step));
  if (String(next) === el.value) return;
  el.value = String(next);
  if (typeof Event === 'function' && typeof el.dispatchEvent === 'function') {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function isWorkerUnit(u: InputUnitLike | null | undefined): boolean {
  if (!u) return false;
  const def = (UNITS as Record<string, UnitDef>)[u.type];
  return (
    u.type === 'harvester' ||
    u.type === 'salvager' ||
    Boolean(u.isSalvager) ||
    u.type === 'towrig' ||
    Boolean(u.isTowRig) ||
    Boolean(def?.isTowRig) ||
    u.type === 'engineer' ||
    Boolean(u.isEngineer) ||
    Boolean(def?.isEngineer) ||
    Boolean(def?.isSalvager)
  );
}

export class InputController {
  canvas: HTMLCanvasElement;
  camera: InputCameraLike;
  getSim: () => InputSimLike | null | undefined;
  uiState: InputUiStateLike;
  audio: InputAudioLike | null | undefined;
  isModalOpen: () => boolean;
  isInputLocked: () => boolean;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onOpenMenu: () => void;
  onOpenHelp: () => void;
  onOpenTechTree: () => void;
  onOpenSettings: () => void;
  _hasCustomJumpToAlert: boolean;
  onJumpToAlert: () => void;
  onJumpToHarvester: () => void;
  onJumpToSalvager: () => void;
  onSelectAllArmy: () => void;
  onActivatePower: (powerId: string) => void;
  onModeChange: () => void;
  dispatchCommand: ((cmd: string, payload?: Record<string, unknown>) => boolean) | null;
  onToggleChat: (() => void) | null;
  onPackOrDeploy: (() => void) | null;
  onTriggerInspectorAction: ((actionId: string) => boolean) | null;
  onUiNotify: ((msg: string) => void) | null;
  onCursorChange: ((cursor: VirtualCursorState) => void) | null;
  nativeRtsControls: boolean;
  keybinds: KeybindMap;
  private readonly _panCodes = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  private _codeToAction: Map<string, KeybindActionId>;
  keysDown: Set<string>;
  private _edgeScrollEnabled: boolean;
  panSpeedMult: number;
  pointerClientX: number;
  pointerClientY: number;
  pointerInside: boolean;
  _wallPainting: boolean;
  _wallDragStartTx: number | undefined;
  _wallDragStartTz: number | undefined;
  _lastWallTileKey: string;
  _lastHoverPickAt = 0;
  private _mapHoverQueued = false;
  private _mapHoverCamera = new Float32Array(16);
  private _mapHoverActive = false;
  private _mapHoverPov: unknown;
  _cachedCanvasRect: { left: number; top: number; width: number; height: number } | null = null;
  _canvasResizeObserver: ResizeObserver | null = null;
  _pointerOverHud = false;
  _lastLockedHudCheckAt = 0;
  _lastLockedHudResult = false;
  _lockedHoverEl: HTMLElement | null = null;
  _lockedHoverChain: HTMLElement[] = [];
  _lockedMinimapEl: HTMLElement | null = null;
  _lockedMinimapDragging = false;
  _lockAfterHudClickPending = false;
  _lastCursorMode: CursorMode = 'normal';
  _lastCursorModeAt = 0;
  _lastPlacementActive = false;
  _lastUnlockedClientX = Number.NaN;
  _lastUnlockedClientY = Number.NaN;
  _lastCalibEvent: Event | null = null;
  _calibratedDpr = 0;
  _movementScale = 1.0;
  _movementScaleVotesPhysical = 0;
  _movementScaleVotesCss = 0;
  _moveHoverDirty = false;
  _lockedHoverDirty = false;
  _lastPointerWorkAt = 0;
  _screenWorldCacheKey = '';
  _screenWorldCacheVal: { wx: number; wy: number; wz: number } | null = null;
  _leftDown: boolean;
  _leftStartX: number;
  _leftStartY: number;
  /** The spot on the ground where the selection box began, and the view it was seen in. */
  _boxAnchor: { wx: number; wy: number; wz: number; view: Float32Array } | null;
  _lastGroundClick: { at: number; x: number; y: number } | null;
  _hoverOrder: CursorMode;
  _hoverOrderAt: number;
  _midDragging: boolean;
  _midLastX: number;
  _midLastY: number;
  _lastClickTime: number;
  _lastClickEntityId: number | null;
  _queuedModeOrderIssued: boolean = false;
  _ctrlShortcutSawPan: boolean = false;
  _edgeScrollSuppressedByKeys: boolean = false;
  _edgeSuppressX: number = Number.NaN;
  _edgeSuppressY: number = Number.NaN;
  _panKeyRepeated: Set<string> = new Set();
  _panKeySoloSinceDown: Set<string> = new Set();
  _lastPanKeyEventAt: Map<string, number> = new Map();
  _framesSincePanKeyEvent: Map<string, number> = new Map();
  _lastGroupTapTime: number;
  _lastGroupTapNum: number;
  groups: Map<number, Set<number>>;
  cameraBookmarks: Map<number, CameraBookmark>;
  _idleWorkerCycleIdx: number;
  _idleCombatCycleIdx: number;
  _keyboardLocked: boolean;
  _pointerLocked: boolean;
  readOnly: boolean = false;
  _abortController: AbortController | null;
  onLockChange: (() => void) | null;
  virtualCursor: VirtualCursorState;

  constructor(
    canvas: HTMLCanvasElement,
    {
      camera,
      getSim,
      uiState,
      audio,
      isModalOpen,
      isInputLocked,
      onTogglePause,
      onToggleMute,
      onToggleMusic,
      onOpenMenu,
      onOpenHelp,
      onOpenTechTree,
      onOpenSettings,
      onJumpToAlert,
      onJumpToHarvester,
      onJumpToSalvager,
      onSelectAllArmy,
      onActivatePower,
      onModeChange,
      dispatchCommand,
      onToggleChat,
      onPackOrDeploy,
      onTriggerInspectorAction,
      onUiNotify,
      onCursorChange,
      onLockChange,
      nativeRtsControls = true,
      edgeScrollEnabled = true,
      keybinds,
    }: InputControllerOptions
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.getSim = getSim;
    this.uiState = uiState;
    this.audio = audio;
    this.isModalOpen = isModalOpen || (() => false);
    this.isInputLocked = isInputLocked || (() => false);
    this.onTogglePause = onTogglePause || (() => {});
    this.onToggleMute = onToggleMute || (() => {});
    this.onToggleMusic = onToggleMusic || (() => {});
    this.onOpenMenu = onOpenMenu || (() => {});
    this.onOpenHelp = onOpenHelp || (() => {});
    this.onOpenTechTree = onOpenTechTree || (() => {});
    this.onOpenSettings = onOpenSettings || (() => {});
    this._hasCustomJumpToAlert = typeof onJumpToAlert === 'function';
    this.onJumpToAlert = onJumpToAlert || (() => {});
    this.onJumpToHarvester = onJumpToHarvester || (() => {});
    this.onJumpToSalvager = onJumpToSalvager || (() => {});
    this.onSelectAllArmy = onSelectAllArmy || (() => {});
    this.onActivatePower = onActivatePower || (() => {});
    this.onModeChange = onModeChange || (() => {});
    this.dispatchCommand = typeof dispatchCommand === 'function' ? dispatchCommand : null;
    this.onToggleChat = typeof onToggleChat === 'function' ? onToggleChat : null;
    this.onPackOrDeploy = typeof onPackOrDeploy === 'function' ? onPackOrDeploy : null;
    this.onTriggerInspectorAction = typeof onTriggerInspectorAction === 'function' ? onTriggerInspectorAction : null;
    this.onUiNotify = typeof onUiNotify === 'function' ? onUiNotify : null;
    this.onCursorChange = typeof onCursorChange === 'function' ? onCursorChange : null;
    this.onLockChange = typeof onLockChange === 'function' ? onLockChange : null;

    this.keybinds = keybinds ? normalizeKeybindMap(keybinds) : loadKeybindMap();
    this.keysDown = new Set();
    this._codeToAction = new Map();
    this._rebuildKeybindLookup();
    this.nativeRtsControls = nativeRtsControls !== undefined ? Boolean(nativeRtsControls) : true;
    this._edgeScrollEnabled = edgeScrollEnabled !== undefined ? Boolean(edgeScrollEnabled) : true;
    this.panSpeedMult = 1.0;
    this.pointerClientX = 0;
    this.pointerClientY = 0;
    this.pointerInside = false;
    this._wallPainting = false;
    this._lastWallTileKey = '';

    this._leftDown = false;
    this._leftStartX = 0;
    this._leftStartY = 0;
    this._boxAnchor = null;
    this._lastGroundClick = null;
    this._hoverOrder = 'normal';
    this._hoverOrderAt = 0;
    this._midDragging = false;
    this._midLastX = 0;
    this._midLastY = 0;

    this._lastClickTime = 0;
    this._lastClickEntityId = null;
    this._lastGroupTapTime = 0;
    this._lastGroupTapNum = 0;

    this.groups = new Map(); // groupNum (1..9) -> Set<entityId>
    this.cameraBookmarks = new Map(); // slot (1..4) -> { x, z, yaw, height }
    this._idleWorkerCycleIdx = 0;
    this._idleCombatCycleIdx = 0;

    this._keyboardLocked = false;
    this._pointerLocked = false;
    this._abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.virtualCursor = { active: false, x: 0, y: 0, mode: 'normal' };
    this._syncVirtualCursorState();

    this._bindEvents();
  }

  _getLocalTeam(sim: InputSimLike | null | undefined): number {
    // Read-only (observer) input owns no team, so no selection counts as friendly and every
    // order path below finds nothing to command.
    if (this.readOnly) return -1;
    return sim?.localTeam ?? sim?.playerTeam ?? 0;
  }

  _getLocalFaction(sim: InputSimLike | null | undefined): string {
    const localTeam = this._getLocalTeam(sim);
    return sim?.getFaction?.(localTeam)?.id || sim?.teams?.[localTeam]?.faction || 'ironbloom';
  }

  _playAudioOrClick(method: string, ...args: unknown[]): void {
    const fn = this.audio?.[method];
    if (typeof fn === 'function') {
      fn.apply(this.audio, args);
    } else {
      this.audio?.playClick?.();
    }
  }

  _jumpToAlertOrHome(sim: InputSimLike | null | undefined): void {
    if (this._hasCustomJumpToAlert) {
      this.onJumpToAlert();
      return;
    }
    const ping = sim?.getLatestAlertPing?.();
    const px = ping?.wx ?? ping?.x;
    const pz = ping?.wz ?? ping?.z;
    if (ping && px !== undefined && pz !== undefined && Number.isFinite(px) && Number.isFinite(pz)) {
      if (typeof this.camera.jumpTo === 'function') this.camera.jumpTo(px, pz);
      else if (typeof this.camera.focusOn === 'function') this.camera.focusOn(px, pz);
      this.audio?.playClick?.();
      return;
    }
    this._centerOnHomeYard(sim);
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = Boolean(readOnly);
  }

  _dispatch(cmd: string, payload?: Record<string, unknown>): boolean {
    // `true` means "handled": callers then skip their local sim call, which is what an observer needs.
    if (this.readOnly) return true;
    return typeof this.dispatchCommand === 'function' ? Boolean(this.dispatchCommand(cmd, payload)) : false;
  }

  get edgeScrollEnabled(): boolean {
    return this._edgeScrollEnabled;
  }

  set edgeScrollEnabled(enabled: boolean) {
    const next = Boolean(enabled);
    this._edgeScrollEnabled = next;
    if (!next && this.isPointerLocked()) {
      this.releasePointerLock();
    }
  }

  setEdgeScrollEnabled(enabled: boolean): void {
    this.edgeScrollEnabled = enabled;
  }

  _invalidateCanvasRect(): void {
    this._cachedCanvasRect = null;
  }

  _getCanvasRect(): { left: number; top: number; width: number; height: number } {
    const cached = this._cachedCanvasRect;
    if (cached && cached.width > 1 && cached.height > 1) {
      return cached;
    }
    const rect = typeof this.canvas?.getBoundingClientRect === 'function' ? this.canvas.getBoundingClientRect() : null;
    const cw = this.canvas?.clientWidth || 0;
    const ch = this.canvas?.clientHeight || 0;
    const resolved = {
      left: rect && Number.isFinite(rect.left) ? rect.left : 0,
      top: rect && Number.isFinite(rect.top) ? rect.top : 0,
      width: rect && Number.isFinite(rect.width) && rect.width > 0 ? rect.width : cw || 1,
      height: rect && Number.isFinite(rect.height) && rect.height > 0 ? rect.height : ch || 1,
    };
    this._cachedCanvasRect = resolved;
    return resolved;
  }

  _checkLockedHudThrottled(): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rect = this._getCanvasRect();
    const inHudZone =
      this.pointerClientY < 64 || this.pointerClientY > rect.height - 220 || this.pointerClientX > rect.width - 280;
    const interval = inHudZone ? 16 : 45;
    if (now - this._lastLockedHudCheckAt < interval) {
      return this._lastLockedHudResult;
    }
    this._lastLockedHudCheckAt = now;
    this._lastLockedHudResult = this._isHudOrModalAtVirtualCursor();
    return this._lastLockedHudResult;
  }

  isPointerOverHud(): boolean {
    if (this.isPointerLocked()) {
      return this._checkLockedHudThrottled();
    }
    return this._pointerOverHud;
  }

  private _isBlocked(): boolean {
    return this.isModalOpen() || this.isInputLocked();
  }

  private _isFullscreenActive(): boolean {
    if (isTauriRuntime()) return true;
    return typeof document !== 'undefined' && Boolean(document.fullscreenElement);
  }

  private _isFullscreenRtsCursorActive(): boolean {
    // In Tauri Desktop (macOS WKWebView, Windows WebView2, Linux WebKitGTK), unlocked fullscreen
    // uses the OS hardware-composited RTS reticle cursor rather than hiding the OS pointer with
    // `cursor: none` + a JS DOM reticle (which breaks on macOS Spaces swipes and lags on 120Hz displays).
    if (isTauriRuntime()) return false;
    return Boolean(
      this.nativeRtsControls &&
      !this._isBlocked() &&
      !this._isTextInputFocused() &&
      typeof document !== 'undefined' &&
      !document.hidden &&
      this._isFullscreenActive()
    );
  }

  _getHudElementAtVirtualCursor(): { el: HTMLElement | null; vx: number; vy: number } {
    const rect = this._getCanvasRect();
    const vx = rect.left + this.pointerClientX;
    const vy = rect.top + this.pointerClientY;
    if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') {
      return { el: null, vx, vy };
    }
    const el = document.elementFromPoint(vx, vy) as HTMLElement | null;
    if (
      !el ||
      el === (this.canvas as unknown as HTMLElement) ||
      el.id === 'ui-overlay' ||
      el.id === 'virtual-cursor-overlay'
    ) {
      return { el: null, vx, vy };
    }
    if (typeof el.closest === 'function' && el.closest('#virtual-cursor-overlay')) {
      return { el: null, vx, vy };
    }
    return { el, vx, vy };
  }

  _clearLockedHudHover(vx?: number, vy?: number): void {
    if (this._lockedHoverChain.length > 0) {
      const cx = vx ?? this._getCanvasRect().left + this.pointerClientX;
      const cy = vy ?? this._getCanvasRect().top + this.pointerClientY;
      for (let i = 0; i < this._lockedHoverChain.length; i++) {
        const node = this._lockedHoverChain[i];
        node.classList?.remove?.('rts-virtual-hover');
        if (typeof node.dispatchEvent === 'function') {
          if (typeof PointerEvent === 'function') {
            node.dispatchEvent(
              new PointerEvent('pointerleave', { bubbles: false, clientX: cx, clientY: cy, pointerType: 'mouse' })
            );
          }
          if (typeof MouseEvent === 'function') {
            node.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, clientX: cx, clientY: cy }));
          }
        }
      }
      this._lockedHoverChain = [];
    }
    this._lockedHoverEl = null;
    this._lastLockedHudResult = false;
    this._lastLockedHudCheckAt = 0;
  }

  _syncLockedHudHover(vx: number, vy: number): boolean {
    const { el } = this._getHudElementAtVirtualCursor();
    if (!el) {
      this._clearLockedHudHover(vx, vy);
      return false;
    }
    if (el === this._lockedHoverEl) {
      return true;
    }
    const nextChain: HTMLElement[] = [];
    let cur: HTMLElement | null = el;
    while (cur && cur.tagName !== 'BODY' && cur.tagName !== 'HTML') {
      nextChain.push(cur);
      cur = cur.parentElement;
    }
    const prevSet = new Set(this._lockedHoverChain);
    const nextSet = new Set(nextChain);
    for (let i = 0; i < this._lockedHoverChain.length; i++) {
      const node = this._lockedHoverChain[i];
      if (!nextSet.has(node)) {
        node.classList?.remove?.('rts-virtual-hover');
        if (typeof node.dispatchEvent === 'function') {
          if (typeof PointerEvent === 'function') {
            node.dispatchEvent(
              new PointerEvent('pointerleave', { bubbles: false, clientX: vx, clientY: vy, pointerType: 'mouse' })
            );
          }
          if (typeof MouseEvent === 'function') {
            node.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false, clientX: vx, clientY: vy }));
          }
        }
      }
    }
    for (let i = nextChain.length - 1; i >= 0; i--) {
      const node = nextChain[i];
      if (!prevSet.has(node)) {
        node.classList?.add?.('rts-virtual-hover');
        if (typeof node.dispatchEvent === 'function') {
          if (typeof PointerEvent === 'function') {
            node.dispatchEvent(
              new PointerEvent('pointerenter', { bubbles: false, clientX: vx, clientY: vy, pointerType: 'mouse' })
            );
          }
          if (typeof MouseEvent === 'function') {
            node.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, clientX: vx, clientY: vy }));
          }
        }
      }
    }
    this._lockedHoverEl = el;
    this._lockedHoverChain = nextChain;
    return true;
  }

  _isHudOrModalAtVirtualCursor(): boolean {
    return this._getHudElementAtVirtualCursor().el !== null;
  }

  _isHoveringHarvestTarget(): boolean {
    const sim = this.getSim();
    if (!sim) return false;
    const selected = this._getSelectedFriendlyUnits(sim);
    if (selected.length === 0) return false;

    const hasHarvester = selected.some((u) => u.type === 'harvester');
    const hasSalvager = selected.some(
      (u) =>
        u.type === 'salvager' ||
        Boolean(u.isSalvager) ||
        Boolean((UNITS as Record<string, UnitDef>)[u.type]?.isSalvager)
    );
    if (!hasHarvester && !hasSalvager) return false;

    const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
    if (hasHarvester && world && this._findCrystalNearWorld(sim, world.wx, world.wz)) {
      return true;
    }
    if (hasSalvager) {
      if (this.uiState?.hoveredMapObject?.kind === 'scrap_field') {
        return true;
      }
      if (world && this._findScrapFieldNearWorld(sim, world.wx, world.wz, sim.localTeam ?? sim.playerTeam ?? 0)) {
        return true;
      }
    }
    return false;
  }

  _getCursorMode(): CursorMode {
    if (this.uiState?.placement?.active) return 'place';
    const mode = this.uiState?.mode || 'normal';
    if (this.uiState?.hoverPropId != null) return 'attack';
    if (mode !== 'normal') return TARGETING_CURSORS[mode] ?? mode;
    if (this.uiState?.marquee?.active) return 'select';
    if (this._isHoveringHarvestTarget()) return 'harvest';
    const now = performance.now();
    if (now - this._hoverOrderAt >= HOVER_ORDER_MS) {
      this._hoverOrderAt = now;
      this._hoverOrder = this._pointerOrder();
    }
    return this._hoverOrder;
  }

  /**
   * What a click here would do. With units selected it names the order a right-click gives, in the order
   * `_handleRightClick` tries them. Otherwise it tells whether there is something to select.
   */
  _pointerOrder(): CursorMode {
    const sim = this.getSim();
    if (!sim || !this.camera?.viewProj || this._pointerOverHud) return 'normal';
    const x = this.pointerClientX;
    const y = this.pointerClientY;
    const team = this._getLocalTeam(sim);
    const units = this.readOnly || team < 0 ? [] : this._getSelectedFriendlyUnits(sim);
    const unit = this._pickUnitAtScreen(sim, x, y);
    const building = unit ? null : this._pickBuildingAtScreen(sim, x, y);
    const hit = unit ?? building;
    if (!units.length) return hit || this.uiState.hoveredMapObject ? 'select' : 'normal';
    const site = this.uiState.hoveredMapObject;
    if (!hit) {
      const canUse =
        site?.kind === 'garrison'
          ? units.some((u) => u.type === 'droid' || u.type === 'rocket')
          : site?.kind === 'tech_landmark' && units.some((u) => u.type === 'engineer');
      return canUse ? 'rally' : 'move';
    }
    if (typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(team, hit.team) : hit.team !== team) {
      const canHit = units.some((u) => {
        const weapon = u.weapon ?? UNITS[u.type]?.weapon;
        return weapon && canAttackLayer(weapon, unit?.flying);
      });
      const canCapture = building && units.some((u) => u.type === 'engineer' || UNITS[u.type]?.isEngineer);
      return canHit ? 'attack' : canCapture ? 'rally' : 'select';
    }
    if (hit.team !== team) return 'select';
    if (unit) return unit.type === 'dropship' && units.some((u) => canBoardDropship(u, unit)) ? 'rally' : 'select';
    if (building!.type === 'refinery' && units.some((u) => u.type === 'harvester')) return 'harvest';
    const damaged = building!.hp < (building!.maxHp || BUILDINGS[building!.type]?.hp || building!.hp);
    return damaged && units.some((u) => u.type === 'engineer' || UNITS[u.type]?.isEngineer) ? 'repair' : 'select';
  }

  _syncVirtualCursorState(forceMode = true): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const placementActive = Boolean(this.uiState?.placement?.active);
    let mode = this._lastCursorMode;
    if (forceMode || placementActive !== this._lastPlacementActive || now - this._lastCursorModeAt >= 40) {
      mode = this._getCursorMode();
      this._lastCursorMode = mode;
      this._lastCursorModeAt = now;
      this._lastPlacementActive = placementActive;
    }
    const active = Boolean(
      (this._pointerLocked || this._isFullscreenRtsCursorActive()) &&
      this.nativeRtsControls &&
      !this._isBlocked() &&
      !this._isTextInputFocused()
    );
    const rect = this._getCanvasRect();
    const vx = rect.left + this.pointerClientX;
    const vy = rect.top + this.pointerClientY;
    this.virtualCursor.active = active;
    this.virtualCursor.x = vx;
    this.virtualCursor.y = vy;
    this.virtualCursor.mode = mode;
    if (this.uiState) {
      if (!this.uiState.virtualCursor) {
        this.uiState.virtualCursor = { active, x: vx, y: vy, mode };
      } else {
        this.uiState.virtualCursor.active = active;
        this.uiState.virtualCursor.x = vx;
        this.uiState.virtualCursor.y = vy;
        this.uiState.virtualCursor.mode = mode;
      }
    }
    this.onCursorChange?.(this.virtualCursor);
  }

  getVirtualCursor(): VirtualCursorState {
    return { ...this.virtualCursor };
  }

  isKeyboardLocked(): boolean {
    return Boolean(this._keyboardLocked);
  }

  isPointerLocked(): boolean {
    const lockEl = typeof document !== 'undefined' ? document.pointerLockElement : null;
    return Boolean(this._pointerLocked || (lockEl && lockEl === this.canvas));
  }

  setNativeRtsControls(enabled: boolean): void {
    this.nativeRtsControls = Boolean(enabled);
    if (!this.nativeRtsControls) {
      this.releaseLocks();
    } else {
      void this.syncPlatformLocks();
    }
    this._syncVirtualCursorState();
  }

  _isTextInputFocused(): boolean {
    return typeof document !== 'undefined' && isTextInputElement(document.activeElement);
  }

  async acquireKeyboardLock(): Promise<boolean> {
    if (!this.nativeRtsControls || this._isBlocked() || this._isTextInputFocused()) return false;
    if ((typeof document !== 'undefined' && document.hidden) || !this._isFullscreenActive()) return false;
    const kb = typeof navigator !== 'undefined' ? navigator.keyboard : null;
    if (!kb || typeof kb.lock !== 'function') return false;

    if (typeof navigator?.permissions?.query === 'function') {
      try {
        const perm = await navigator.permissions.query({ name: 'keyboard-lock' as PermissionName });
        if (perm && perm.state === 'denied') return false;
      } catch {
        // Browsers that don't expose 'keyboard-lock' in permissions.query still support kb.lock()
      }
    }

    try {
      await Promise.resolve(kb.lock([...NATIVE_RTS_LOCK_KEYS]));
      if (
        !this.nativeRtsControls ||
        this._isBlocked() ||
        this._isTextInputFocused() ||
        (typeof document !== 'undefined' && document.hidden) ||
        !this._isFullscreenActive()
      ) {
        this.releaseKeyboardLock();
        return false;
      }
      this._keyboardLocked = true;
      this.onLockChange?.();
      return true;
    } catch {
      this._keyboardLocked = false;
      this.onLockChange?.();
      return false;
    }
  }

  releaseKeyboardLock(): void {
    const kb = typeof navigator !== 'undefined' ? navigator.keyboard : null;
    if (kb && typeof kb.unlock === 'function') {
      try {
        kb.unlock();
      } catch {
        // Ignore unlock errors outside secure/fullscreen contexts
      }
    }
    this._keyboardLocked = false;
    this.onLockChange?.();
  }

  async requestConfinedPointer(): Promise<boolean> {
    if (!this.nativeRtsControls || !this._edgeScrollEnabled || this._isBlocked() || this._isTextInputFocused()) {
      return false;
    }
    if ((typeof document !== 'undefined' && document.hidden) || !this._isFullscreenActive()) return false;
    if (!this.canvas || typeof this.canvas.requestPointerLock !== 'function') return false;
    if (this.isPointerLocked()) return true;

    try {
      const result = this.canvas.requestPointerLock();
      if (result && typeof (result as Promise<void>).then === 'function') {
        await result;
      }
      return true;
    } catch {
      this._pointerLocked = false;
      this._syncVirtualCursorState();
      return false;
    }
  }

  /** Requests pointer lock after the current HUD press ends and its click has been dispatched. */
  _lockAfterHudClick(): void {
    if (this._lockAfterHudClickPending || typeof window === 'undefined') return;
    this._lockAfterHudClickPending = true;
    const signal = this._abortController?.signal;
    const done = () => {
      window.removeEventListener('pointerup', done, true);
      window.removeEventListener('pointercancel', done, true);
      // pointerup runs before the click; a zero timeout runs after it. The press still counts as user
      // activation, so the lock request is allowed.
      setTimeout(() => {
        this._lockAfterHudClickPending = false;
        if (signal?.aborted) return;
        void this.requestConfinedPointer();
      }, 0);
    };
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
  }

  releasePointerLock() {
    const lockEl = typeof document !== 'undefined' ? document.pointerLockElement : null;
    if (lockEl === this.canvas && typeof document.exitPointerLock === 'function') {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore exitPointerLock failures
      }
    }
    this._pointerLocked = false;
    this._lockedMinimapDragging = false;
    this._lockedMinimapEl = null;
    this._clearLockedHudHover();
    this._syncVirtualCursorState();
  }

  releaseLocks() {
    this.releaseKeyboardLock();
    this.releasePointerLock();
  }

  async syncPlatformLocks() {
    if (
      !this.nativeRtsControls ||
      this._isBlocked() ||
      this._isTextInputFocused() ||
      (typeof document !== 'undefined' && document.hidden) ||
      !this._isFullscreenActive()
    ) {
      this.releaseLocks();
      return false;
    }
    if (!this._edgeScrollEnabled && this.isPointerLocked()) {
      this.releasePointerLock();
    }
    this._syncVirtualCursorState();
    return this.acquireKeyboardLock();
  }

  onModalClose(): Promise<boolean> {
    return this.syncPlatformLocks();
  }

  _abortWallPainting(): void {
    this._wallPainting = false;
    this._lastWallTileKey = '';
    if (this.uiState?.placement) {
      this.uiState.placement.lineTiles = null;
      this.uiState.placement.lineCount = 0;
      this.uiState.placement.lineCost = 0;
      this.uiState.placement.lineAlloy = 0;
    }
  }

  private _mapViewer(sim: InputSimLike): number {
    const pov = this.uiState.observerPovTeam;
    return this.readOnly && typeof pov === 'number' ? pov : this._getLocalTeam(sim);
  }

  private _leaveMap(): void {
    this._mapHoverActive = false;
    this._mapHoverQueued = false;
    this.uiState.hoveredMapObject = null;
  }

  // Preserve the last sample of a burst of pointer moves, and repick if
  // the map pans under a stationary cursor. Unit and building hits retain
  // precedence over neutral structures, as they do for a click.
  private _refreshMapHover(now: number): void {
    if (this._lastHoverPickAt && now - this._lastHoverPickAt < 60) return;
    const vp = this.camera.viewProj;
    if (!vp || this._pointerOverHud || this.uiState.marquee.active || this.uiState.mode !== 'normal') {
      this.uiState.hoveredMapObject = null;
      return;
    }
    if (!this._mapHoverQueued && this._mapHoverPov === this.uiState.observerPovTeam) {
      let changed = false;
      for (let i = 0; i < 16; i++)
        if (this._mapHoverCamera[i] !== vp[i]) {
          changed = true;
          break;
        }
      if (!changed) return;
    }
    this._lastHoverPickAt = now;
    this._mapHoverQueued = false;
    this._mapHoverCamera.set(vp);
    this._mapHoverPov = this.uiState.observerPovTeam;
    const sim = this.getSim(),
      x = this.pointerClientX,
      y = this.pointerClientY;
    if (!sim || this._pickUnitAtScreen(sim, x, y) || this._pickBuildingAtScreen(sim, x, y)) {
      this.uiState.hoveredMapObject = null;
      return;
    }
    const rect = this._getCanvasRect();
    const hit = pickMapObjectAtScreen(
      sim as SimulationLike,
      this._mapViewer(sim),
      x,
      y,
      vp,
      rect.width || 1,
      rect.height || 1,
      this.screenToWorld(x, y)
    );
    this.uiState.hoveredMapObject = hit ? { kind: hit.kind, id: hit.id } : null;
  }

  private _clearHeldPanKeys(): void {
    for (const code of this._panCodes) {
      this.keysDown.delete(code);
    }
    this._panKeyRepeated.clear();
    this._panKeySoloSinceDown.clear();
    this._lastPanKeyEventAt.clear();
    this._framesSincePanKeyEvent.clear();
    this._ctrlShortcutSawPan = false;
  }

  resetInputState() {
    this._leaveMap();
    this.keysDown.clear();
    this._clearHeldPanKeys();
    this._edgeScrollSuppressedByKeys = false;
    this._edgeSuppressX = Number.NaN;
    this._edgeSuppressY = Number.NaN;
    if (!this.isPointerLocked()) {
      this.pointerInside = false;
    }
    this._leftDown = false;
    this._midDragging = false;
    this._queuedModeOrderIssued = false;
    this._abortWallPainting();
    this._lastUnlockedClientX = Number.NaN;
    this._lastUnlockedClientY = Number.NaN;
    this._pointerOverHud = false;
    this._lockedMinimapDragging = false;
    this._lockedMinimapEl = null;
    this._clearLockedHudHover();
    if (this.uiState?.marquee) {
      this.uiState.marquee.active = false;
    }
    this._clearPropHover();
  }

  destroy() {
    this.releaseLocks();
    this.resetInputState();
    this._canvasResizeObserver?.disconnect();
    this._canvasResizeObserver = null;
    this._abortController?.abort();
  }

  _bindEvents() {
    const signal = this._abortController?.signal;
    const opts = signal ? { signal } : undefined;
    const captureOpts = signal ? { capture: true, signal } : true;
    const nonPassiveOpts = signal ? { passive: false, signal } : { passive: false };

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opts);

    this.canvas.addEventListener(
      'pointerenter',
      (e) => {
        if (Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY)) {
          this._updatePointerPos(e);
        }
        this.pointerInside = !this._isBlocked();
      },
      opts
    );
    this.canvas.addEventListener(
      'pointerleave',
      () => {
        this._leaveMap();
        this._clearPropHover();
      },
      opts
    );
    if (typeof document !== 'undefined') {
      const clearUnlockedPointerInside = () => {
        this._lastUnlockedClientX = Number.NaN;
        this._lastUnlockedClientY = Number.NaN;
        if (!this.isPointerLocked()) {
          this.pointerInside = false;
        }
        this._clearPropHover();
      };
      document.documentElement?.addEventListener('mouseleave', clearUnlockedPointerInside, opts);
      document.addEventListener?.('pointerleave', clearUnlockedPointerInside, opts);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'mouseout',
        (e: MouseEvent) => {
          const toEl = e.relatedTarget ?? (e as MouseEvent & { toElement?: unknown }).toElement;
          if (!toEl && !this.isPointerLocked()) {
            this._lastUnlockedClientX = Number.NaN;
            this._lastUnlockedClientY = Number.NaN;
            this.pointerInside = false;
            this._clearPropHover();
          }
        },
        opts
      );
      window.addEventListener(
        'pointermove',
        (e) => {
          if (this._isBlocked()) {
            this.pointerInside = false;
            if (this._pointerLocked || this.virtualCursor.active) {
              this.releaseLocks();
            }
            return;
          }
          if ((e.metaKey || e.altKey || e.ctrlKey) && this.keysDown.size > 0) {
            this._clearHeldPanKeys();
          }
          if (!this.isPointerLocked()) {
            const winW = window.innerWidth || 0;
            const winH = window.innerHeight || 0;
            if (
              Number.isFinite(e.clientX) &&
              Number.isFinite(e.clientY) &&
              (e.clientX < 0 || e.clientY < 0 || (winW > 0 && e.clientX >= winW) || (winH > 0 && e.clientY >= winH))
            ) {
              this.pointerInside = false;
              this._clearPropHover();
              return;
            }
            if (
              this._edgeScrollSuppressedByKeys &&
              Number.isFinite(e.clientX) &&
              Number.isFinite(e.clientY) &&
              (!Number.isFinite(this._edgeSuppressX) ||
                Math.hypot(e.clientX - this._edgeSuppressX, e.clientY - this._edgeSuppressY) >= 3)
            ) {
              this._edgeScrollSuppressedByKeys = false;
            }
            this._sampleUnlockedMovementScale(e);
            this._pointerOverHud = Boolean(e.target && e.target !== this.canvas && e.target !== window);
            this._updatePointerPos(e);
            if (this._isFullscreenRtsCursorActive() || isTauriRuntime()) {
              this._syncVirtualCursorState(false);
            }
          }
          this.pointerInside = true;
        },
        opts
      );
      window.addEventListener('resize', () => this._invalidateCanvasRect(), opts);
      window.addEventListener('scroll', () => this._invalidateCanvasRect(), { passive: true, ...(opts || {}) });
      if (typeof ResizeObserver !== 'undefined' && this.canvas) {
        try {
          this._canvasResizeObserver = new ResizeObserver(() => this._invalidateCanvasRect());
          this._canvasResizeObserver.observe(this.canvas);
        } catch {
          // Minimal test mock canvases are not DOM Elements
        }
      }
      window.addEventListener(
        'pointerleave',
        () => {
          this._lastUnlockedClientX = Number.NaN;
          this._lastUnlockedClientY = Number.NaN;
          if (!this.isPointerLocked()) {
            this.pointerInside = false;
          }
          this._clearPropHover();
        },
        opts
      );
    }
    this._bindPointerStart(opts);
    this._bindPointerMove(opts);

    const endPointer = (e: PointerEvent) => {
      const isCancel = e.type === 'pointercancel';
      if (this._lockedMinimapDragging) {
        const target = this._lockedMinimapEl;
        this._lockedMinimapDragging = false;
        this._lockedMinimapEl = null;
        if (!isCancel && target && typeof PointerEvent === 'function' && typeof target.dispatchEvent === 'function') {
          const rect = this._getCanvasRect();
          target.dispatchEvent(
            new PointerEvent('pointerup', {
              bubbles: true,
              cancelable: true,
              button: e.button,
              buttons: 0,
              clientX: rect.left + this.pointerClientX,
              clientY: rect.top + this.pointerClientY,
              pointerId: e.pointerId,
              pointerType: 'mouse',
            })
          );
        }
        return;
      }

      if (this._midDragging && (isCancel || e.button === 1 || e.button === 0)) {
        this._midDragging = false;
        if (this.canvas.hasPointerCapture?.(e.pointerId)) {
          this.canvas.releasePointerCapture(e.pointerId);
        }
        if (!isCancel) return;
      }

      if (this._wallPainting && (isCancel || e.button === 0)) {
        if (isCancel) {
          this._abortWallPainting();
        } else {
          this._wallPainting = false;
          this._lastWallTileKey = '';
          this._commitWallDragLine();
        }
        if (this.canvas.hasPointerCapture?.(e.pointerId)) {
          this.canvas.releasePointerCapture(e.pointerId);
        }
        if (!isCancel) return;
      }

      if (this._leftDown && (isCancel || e.button === 0)) {
        this._leftDown = false;
        if (this.canvas.hasPointerCapture?.(e.pointerId)) {
          this.canvas.releasePointerCapture(e.pointerId);
        }
        if (isCancel) {
          this.uiState.marquee.active = false;
          return;
        }
        if (this.uiState.marquee.active) {
          this._finishMarqueeSelection(e.shiftKey);
        } else {
          this._finishLeftClick(e);
        }
      }
    };

    this.canvas.addEventListener('pointerup', endPointer, opts);
    this.canvas.addEventListener('pointercancel', endPointer, opts);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.isInputLocked()) {
          e.preventDefault();
          return;
        }
        if (this.isModalOpen()) return;
        if ((e.metaKey || e.altKey || e.ctrlKey) && this.keysDown.size > 0) {
          this._clearHeldPanKeys();
        }
        if (this.isPointerLocked()) {
          let cur: HTMLElement | null = this._getHudElementAtVirtualCursor().el;
          while (cur && cur.tagName !== 'BODY' && cur.tagName !== 'HTML') {
            if (cur.scrollHeight > cur.clientHeight + 1) {
              const oy =
                typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
                  ? window.getComputedStyle(cur).overflowY
                  : '';
              if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
                cur.scrollTop += e.deltaY;
                e.preventDefault();
                return;
              }
            }
            cur = cur.parentElement;
          }
        }
        e.preventDefault();
        const rawWheelDelta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY;
        const wheelDelta = clamp(rawWheelDelta, -240, 240);
        if (typeof this.camera.zoomBy === 'function') {
          this.camera.zoomBy(wheelDelta * 0.03);
        } else if (typeof this.camera.zoom === 'function') {
          this.camera.zoom(wheelDelta);
        } else if (typeof this.camera.adjustHeight === 'function') {
          const curH = this.camera.goalHeight ?? this.camera.height ?? CAMERA_DEFAULTS.defaultHeight;
          this.camera.adjustHeight(wheelDelta * 0.03 * (curH / CAMERA_DEFAULTS.defaultHeight));
        }
      },
      nonPassiveOpts
    );
    this._bindKeyboard(nonPassiveOpts, captureOpts, opts);
    this._bindFocus(opts);
  }

  private _bindFocus(opts: AddEventListenerOptions | undefined): void {
    if (typeof document !== 'undefined') {
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.hidden) {
            this.resetInputState();
            this.releaseLocks();
          } else {
            void this.syncPlatformLocks();
          }
        },
        opts
      );

      document.addEventListener(
        'fullscreenchange',
        () => {
          this._invalidateCanvasRect();
          this.keysDown.clear();
          this._ctrlShortcutSawPan = false;
          if (this._isFullscreenActive() && this.nativeRtsControls && !this._isBlocked() && !document.hidden) {
            void this.acquireKeyboardLock();
            if (this.edgeScrollEnabled && !this.isPointerLocked()) {
              void this.requestConfinedPointer();
            }
            this._syncVirtualCursorState();
          } else {
            this.releaseLocks();
          }
          this.onLockChange?.();
        },
        opts
      );

      document.addEventListener(
        'pointerlockchange',
        () => {
          this._invalidateCanvasRect();
          this.keysDown.clear();
          this._ctrlShortcutSawPan = false;
          this._lastUnlockedClientX = Number.NaN;
          this._lastUnlockedClientY = Number.NaN;
          if (document.pointerLockElement === this.canvas) {
            if (!this.nativeRtsControls || !this.edgeScrollEnabled || this._isBlocked() || document.hidden) {
              this.releasePointerLock();
              return;
            }
            const lockRect = this._getCanvasRect();
            const w = lockRect.width || 1;
            const h = lockRect.height || 1;
            this._pointerLocked = true;
            this.pointerInside = true;
            if (!Number.isFinite(this.pointerClientX) || this.pointerClientX <= 0) {
              this.pointerClientX = w * 0.5;
            } else {
              this.pointerClientX = clamp(this.pointerClientX, 0, Math.max(0, w - 1));
            }
            if (!Number.isFinite(this.pointerClientY) || this.pointerClientY <= 0) {
              this.pointerClientY = h * 0.5;
            } else {
              this.pointerClientY = clamp(this.pointerClientY, 0, Math.max(0, h - 1));
            }
            this._syncVirtualCursorState();
          } else {
            this._pointerLocked = false;
            this._lockedMinimapDragging = false;
            this._lockedMinimapEl = null;
            this._clearLockedHudHover();
            this._syncVirtualCursorState();
          }
        },
        opts
      );

      document.addEventListener(
        'pointerlockerror',
        () => {
          this._pointerLocked = false;
          this._syncVirtualCursorState();
        },
        opts
      );

      document.addEventListener(
        'focusin',
        (e) => {
          const target = e.target ?? document.activeElement;
          if (isTextInputElement(target)) {
            this.keysDown.clear();
            this.releaseLocks();
          }
        },
        opts
      );

      document.addEventListener(
        'focusout',
        (e) => {
          const nextTarget = (e as FocusEvent).relatedTarget;
          if (!isTextInputElement(nextTarget) && !this._isBlocked()) {
            void this.syncPlatformLocks();
          }
        },
        opts
      );
    }
  }

  private _bindKeyboard(
    nonPassiveOpts: AddEventListenerOptions,
    captureOpts: AddEventListenerOptions | true,
    opts: AddEventListenerOptions | undefined
  ): void {
    if (typeof window !== 'undefined') {
      // Ironclad guard against Chrome/macOS two-finger horizontal swipe Back/Forward navigation
      window.addEventListener(
        'wheel',
        (e) => {
          if (this.isInputLocked()) {
            e.preventDefault();
            return;
          }
          if (Math.abs(e.deltaX) <= 0) return;
          if (e.target && typeof (e.target as Element).closest === 'function') {
            if ((e.target as Element).closest('.tech-tree-viewport, .lobby-tablist')) return;
          }
          e.preventDefault();
        },
        nonPassiveOpts
      );

      window.addEventListener(
        'pointerdown',
        (e: PointerEvent) => {
          if (
            this._isBlocked() ||
            this.isPointerLocked() ||
            !this._isFullscreenRtsCursorActive() ||
            !this.edgeScrollEnabled
          ) {
            return;
          }
          const t = e.target as HTMLElement | null;
          if (t && (isTextInputElement(t) || t.tagName === 'SELECT')) return;
          void this.acquireKeyboardLock();
          if (t && t !== (this.canvas as unknown as HTMLElement)) {
            // Locking now would send this press's pointerup to the canvas, and the browser would drop
            // the click on the HUD control under the cursor. Lock once the click has landed.
            this._lockAfterHudClick();
            return;
          }
          void this.requestConfinedPointer();
        },
        captureOpts
      );

      // Capture-phase guard for bare camera pan keys so focused HUD buttons or macOS Press-and-Hold
      // accent popups never intercept W/A/S/D/Arrows or swallow their subsequent keyup.
      window.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          if (!this._panCodes.has(e.code)) return;
          if (e.metaKey || e.ctrlKey || e.altKey || isComposingOrDeadKey(e)) return;
          if (this._isBlocked() || isTextInputElement(e.target) || this._isTextInputFocused()) return;
          if (typeof document !== 'undefined' && document.activeElement?.tagName === 'BUTTON') {
            (document.activeElement as HTMLElement).blur?.();
          }
          e.preventDefault?.();
        },
        captureOpts
      );
      window.addEventListener('keydown', (e) => this._onKeyDown(e), opts);
      const clearPanOnComposition = () => this._clearHeldPanKeys();
      window.addEventListener('compositionstart', clearPanOnComposition, captureOpts);
      window.addEventListener('compositionupdate', clearPanOnComposition, captureOpts);
      window.addEventListener('compositionend', clearPanOnComposition, captureOpts);
      // Capture-phase keyup so stopPropagation() anywhere can never swallow a key release
      window.addEventListener(
        'keyup',
        (e) => {
          if (
            META_CODES.has(e.code) ||
            e.metaKey ||
            ALT_CODES.has(e.code) ||
            e.altKey ||
            isComposingOrDeadKey(e) ||
            !e.code
          ) {
            // Note: preserve e.key fallback test when !e.code && PAN_KEY_TO_CODE matches, else clear all
            const keyFallback = !e.code && typeof e.key === 'string' ? PAN_KEY_TO_CODE[e.key.toLowerCase()] : undefined;
            if (keyFallback && !e.metaKey && !e.altKey && !isComposingOrDeadKey(e)) {
              this._deletePanCode(keyFallback);
            } else {
              this.keysDown.clear();
              this._clearHeldPanKeys();
            }
          } else if (CTRL_CODES.has(e.code) || e.ctrlKey) {
            this._deletePanCode(e.code);
            this._clearHeldPanKeys();
          } else {
            this._deletePanCode(e.code);
            const keyFallback = typeof e.key === 'string' ? PAN_KEY_TO_CODE[e.key.toLowerCase()] : undefined;
            if (keyFallback) {
              this._deletePanCode(keyFallback);
            }
          }
          if (
            (e.code === 'ShiftLeft' || e.code === 'ShiftRight') &&
            this._queuedModeOrderIssued &&
            (this.uiState.mode === 'attackMove' || this.uiState.mode === 'patrol')
          ) {
            this._queuedModeOrderIssued = false;
            this._clearPropHover();
            this.uiState.mode = 'normal';
            this.onModeChange();
            this._syncVirtualCursorState();
          }
        },
        captureOpts
      );

      const handleBlurOrHide = () => {
        this.resetInputState();
        this.releaseLocks();
      };
      window.addEventListener('blur', handleBlurOrHide, opts);
      window.addEventListener('pagehide', handleBlurOrHide, opts);
      window.addEventListener(
        'focus',
        () => {
          this.keysDown.clear();
          this._ctrlShortcutSawPan = false;
          void this.syncPlatformLocks();
        },
        opts
      );
      window.addEventListener(
        'contextmenu',
        (e) => {
          if (!e.defaultPrevented) {
            const target = e.target as Element | null;
            const inGameApp =
              !this._isBlocked() &&
              !isTextInputElement(target) &&
              Boolean(target && typeof target.closest === 'function' && target.closest('#app'));
            if (inGameApp) {
              e.preventDefault();
              return;
            }
            this.resetInputState();
          }
        },
        opts
      );
    }
  }

  private _bindPointerMove(opts: AddEventListenerOptions | undefined): void {
    this.canvas.addEventListener(
      'pointermove',
      (e) => {
        if (this._isBlocked()) {
          this.pointerInside = false;
          this.releaseLocks();
          return;
        }

        if (this._midDragging) {
          const locked = this.isPointerLocked();
          if (!locked) {
            this._sampleUnlockedMovementScale(e);
            this._updatePointerPos(e);
          }
          const scale = locked ? this._getLockedMovementScale(e) : 1.0;
          const rawDx = Number.isFinite(e.movementX) && locked ? e.movementX * scale : e.clientX - this._midLastX;
          const rawDy = Number.isFinite(e.movementY) && locked ? e.movementY * scale : e.clientY - this._midLastY;
          const dx = locked && e.isTrusted && Math.abs(rawDx) > 500 ? 0 : rawDx;
          const dy = locked && e.isTrusted && Math.abs(rawDy) > 500 ? 0 : rawDy;
          this._midLastX = e.clientX;
          this._midLastY = e.clientY;
          this._panByScreenDelta(dx, dy);
          return;
        }

        const locked = this.isPointerLocked();
        if (!locked) {
          this._sampleUnlockedMovementScale(e);
          this._pointerOverHud = false;
        }
        this._updatePointerPos(e);
        this.pointerInside = true;
        if (locked) {
          if (!this.edgeScrollEnabled) {
            this.releasePointerLock();
          } else {
            this._syncVirtualCursorState(false);
            const rect = this._getCanvasRect();
            const vx = rect.left + this.pointerClientX;
            const vy = rect.top + this.pointerClientY;
            if (this._lockedMinimapDragging && this._lockedMinimapEl) {
              if (typeof PointerEvent === 'function' && typeof this._lockedMinimapEl.dispatchEvent === 'function') {
                this._lockedMinimapEl.dispatchEvent(
                  new PointerEvent('pointermove', {
                    bubbles: true,
                    cancelable: true,
                    buttons: 1,
                    clientX: vx,
                    clientY: vy,
                    pointerType: 'mouse',
                  })
                );
              }
              return;
            }
            if (!this._leftDown && !this._wallPainting) {
              const nowLockedMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
              if (!e.isTrusted || !this._lastLockedHudCheckAt || nowLockedMs - this._lastLockedHudCheckAt >= 16) {
                this._lockedHoverDirty = false;
                const overHud = this._syncLockedHudHover(vx, vy);
                this._pointerOverHud = overHud;
                this._lastLockedHudResult = overHud;
                this._lastLockedHudCheckAt = nowLockedMs;
              } else {
                this._lockedHoverDirty = true;
              }
              if (this._pointerOverHud) {
                this.uiState.hoveredMapObject = null;
                if (this.uiState.hoverPropId != null) {
                  this._clearPropHover();
                }
                return;
              }
            }
          }
        } else if (this._isFullscreenRtsCursorActive()) {
          this._syncVirtualCursorState(false);
        }

        if (this._leftDown && !this.uiState.placement.active && this.uiState.mode === 'normal') {
          this._pinBoxToGround();
          const dist = Math.hypot(this.pointerClientX - this._leftStartX, this.pointerClientY - this._leftStartY);
          if (dist > 10) {
            this.uiState.marquee.active = true;
            this.uiState.marquee.x1 = this.pointerClientX;
            this.uiState.marquee.y1 = this.pointerClientY;
          }
        }

        const nowHoverMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (this.uiState.placement.active) {
          if (!e.isTrusted || !this._lastPointerWorkAt || nowHoverMs - this._lastPointerWorkAt >= 16) {
            this._lastPointerWorkAt = nowHoverMs;
            this._moveHoverDirty = false;
            this._updatePlacementPreview();
          } else {
            this._moveHoverDirty = true;
          }
          if (this._wallPainting) {
            this._updateWallDragLine();
          }
          this.uiState.hoveredMapObject = null;
        } else if (this.uiState.mode === 'attackMove') {
          if (!e.isTrusted || !this._lastPointerWorkAt || nowHoverMs - this._lastPointerWorkAt >= 16) {
            this._lastPointerWorkAt = nowHoverMs;
            this._moveHoverDirty = false;
            this._updateAttackMoveHover();
          } else {
            this._moveHoverDirty = true;
          }
          this.uiState.hoveredMapObject = null;
        } else {
          if (this.uiState.hoverPropId != null) {
            this._clearPropHover();
          }
          this._mapHoverActive = true;
          this._mapHoverQueued = true;
          this._refreshMapHover(nowHoverMs);
        }
      },
      opts
    );
  }

  private _bindPointerStart(opts: AddEventListenerOptions | undefined): void {
    this.canvas.addEventListener(
      'pointerdown',
      (e) => {
        if ((e.metaKey || e.altKey || e.ctrlKey) && this.keysDown.size > 0) {
          this._clearHeldPanKeys();
        }
        if (this._isBlocked()) {
          this.releaseLocks();
          return;
        }
        if (typeof document !== 'undefined' && document.activeElement && document.activeElement.tagName === 'BUTTON') {
          (document.activeElement as HTMLElement).blur?.();
        }
        this.audio?.unlock?.();
        this.pointerInside = true;
        this._updatePointerPos(e, true);

        if (this.nativeRtsControls && this._isFullscreenActive()) {
          if (!this._keyboardLocked) {
            void this.acquireKeyboardLock();
          }
          if (this.edgeScrollEnabled && !this.isPointerLocked()) {
            void this.requestConfinedPointer();
          }
        }

        // Route pointer-locked virtual cursor clicks cleanly onto HUD & minimap without dropping pointer lock
        if (this.isPointerLocked() && !this._midDragging && !this._leftDown && !this._wallPainting) {
          const { el: domTarget, vx, vy } = this._getHudElementAtVirtualCursor();
          if (domTarget) {
            if (isTextInputElement(domTarget) || domTarget.tagName === 'SELECT') {
              this.releaseLocks();
              domTarget.focus?.();
              return;
            }
            const minimapCanvas =
              domTarget.id === 'minimap-canvas'
                ? domTarget
                : (domTarget.closest?.('#minimap-canvas') as HTMLElement | null);
            if (minimapCanvas && (e.button === 0 || e.button === 2)) {
              if (e.button === 0) {
                this._lockedMinimapDragging = true;
                this._lockedMinimapEl = minimapCanvas;
              }
              if (typeof PointerEvent === 'function' && typeof minimapCanvas.dispatchEvent === 'function') {
                minimapCanvas.dispatchEvent(
                  new PointerEvent('pointerdown', {
                    bubbles: true,
                    cancelable: true,
                    button: e.button,
                    buttons: e.button === 0 ? 1 : 2,
                    clientX: vx,
                    clientY: vy,
                    shiftKey: e.shiftKey,
                    ctrlKey: e.ctrlKey,
                    altKey: e.altKey,
                    pointerId: e.pointerId,
                    pointerType: 'mouse',
                  })
                );
              }
              return;
            }
            if (e.button === 2) {
              const ctxTarget =
                (domTarget.closest?.(
                  'button, [role="button"], .build-card, .hudv2-build-card'
                ) as HTMLElement | null) || domTarget;
              if (typeof MouseEvent === 'function' && typeof ctxTarget.dispatchEvent === 'function') {
                ctxTarget.dispatchEvent(
                  new MouseEvent('contextmenu', {
                    bubbles: true,
                    cancelable: true,
                    button: 2,
                    clientX: vx,
                    clientY: vy,
                    shiftKey: e.shiftKey,
                  })
                );
              }
              return;
            }
            if (e.button === 0) {
              const interactive = domTarget.closest?.(LOCKED_CLICK_FORWARD_SELECTOR) as HTMLElement | null;
              if (interactive) {
                if (interactive.tagName === 'INPUT' && (interactive as HTMLInputElement).type === 'range') {
                  // A synthetic click does not move a slider: set it from the virtual cursor instead.
                  setRangeFromClientX(interactive as HTMLInputElement, vx);
                  return;
                }
                if (isTextInputElement(interactive) || interactive.tagName === 'SELECT') {
                  this.releaseLocks();
                  interactive.focus?.();
                  return;
                }
                if (interactive.tagName === 'INPUT' || interactive.tagName === 'LABEL') {
                  interactive.click?.();
                } else if (typeof MouseEvent === 'function' && typeof interactive.dispatchEvent === 'function') {
                  interactive.dispatchEvent(
                    new MouseEvent('click', {
                      bubbles: true,
                      cancelable: true,
                      button: 0,
                      clientX: vx,
                      clientY: vy,
                      shiftKey: e.shiftKey,
                      ctrlKey: e.ctrlKey,
                      altKey: e.altKey,
                    })
                  );
                } else {
                  interactive.click?.();
                }
              }
            }
            return;
          }
        }

        if (e.button === 1 || (e.button === 0 && e.altKey)) {
          this._midDragging = true;
          this._midLastX = e.clientX;
          this._midLastY = e.clientY;
          this.canvas.setPointerCapture?.(e.pointerId);
          return;
        }

        if (e.button === 0 && e.ctrlKey && !e.altKey && !e.metaKey) {
          this._handleRightClick({ shiftKey: e.shiftKey, ctrlKey: false });
        } else if (e.button === 0) {
          this._handleLeftDown(e);
        } else if (e.button === 2) {
          this._handleRightClick(e);
        }
      },
      opts
    );
  }

  _sampleUnlockedMovementScale(e: {
    clientX?: number;
    clientY?: number;
    movementX?: number;
    movementY?: number;
    isTrusted?: boolean;
  }): void {
    const evtRef = e as unknown as Event;
    if (!e.isTrusted || evtRef === this._lastCalibEvent) return;
    this._lastCalibEvent = evtRef;
    if (
      typeof e.clientX !== 'number' ||
      !Number.isFinite(e.clientX) ||
      typeof e.clientY !== 'number' ||
      !Number.isFinite(e.clientY)
    ) {
      return;
    }
    const dpr =
      typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
        ? window.devicePixelRatio
        : 1;
    if (Math.abs(dpr - this._calibratedDpr) > 0.01) {
      this._calibratedDpr = dpr;
      this._movementScale = 1.0;
      this._movementScaleVotesPhysical = 0;
      this._movementScaleVotesCss = 0;
    }
    if (dpr <= 1.05) {
      this._movementScale = 1.0;
      this._lastUnlockedClientX = e.clientX;
      this._lastUnlockedClientY = e.clientY;
      return;
    }
    if (
      Number.isFinite(this._lastUnlockedClientX) &&
      Number.isFinite(this._lastUnlockedClientY) &&
      e.movementX !== undefined &&
      Number.isFinite(e.movementX) &&
      e.movementY !== undefined &&
      Number.isFinite(e.movementY)
    ) {
      const clientDist = Math.hypot(e.clientX - this._lastUnlockedClientX, e.clientY - this._lastUnlockedClientY);
      const moveDist = Math.hypot(e.movementX, e.movementY);
      if (clientDist >= 4 && clientDist <= 400 && moveDist > 0.5) {
        const ratio = moveDist / clientDist;
        const mid = (1 + dpr) * 0.5;
        if (ratio >= mid && ratio <= dpr * 1.35) {
          this._movementScaleVotesPhysical++;
        } else if (ratio >= 0.65 && ratio < mid) {
          this._movementScaleVotesCss++;
        }
        this._movementScale = this._movementScaleVotesPhysical > this._movementScaleVotesCss ? 1 / dpr : 1.0;
      }
    }
    this._lastUnlockedClientX = e.clientX;
    this._lastUnlockedClientY = e.clientY;
  }

  _getLockedMovementScale(e: { isTrusted?: boolean }): number {
    if (!e.isTrusted) return 1.0;
    const dpr =
      typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
        ? window.devicePixelRatio
        : 1;
    if (dpr <= 1.05) return 1.0;
    if (this._movementScaleVotesPhysical + this._movementScaleVotesCss > 0) {
      return this._movementScale;
    }
    return typeof window !== 'undefined' && 'onpointerrawupdate' in window ? 1 / dpr : 1.0;
  }

  _updatePointerPos(
    e:
      | PointerEvent
      | MouseEvent
      | { clientX: number; clientY: number; movementX?: number; movementY?: number; isTrusted?: boolean },
    skipLockedDelta = false
  ): void {
    const rect = this._getCanvasRect();
    const w = rect.width || 1;
    const h = rect.height || 1;
    if (this.isPointerLocked()) {
      if (skipLockedDelta) return;
      const scale = this._getLockedMovementScale(e);
      let dx = e.movementX !== undefined && Number.isFinite(e.movementX) ? e.movementX * scale : 0;
      let dy = e.movementY !== undefined && Number.isFinite(e.movementY) ? e.movementY * scale : 0;
      if (e.isTrusted) {
        const maxJumpX = Math.max(500, w * 0.75);
        const maxJumpY = Math.max(500, h * 0.75);
        if (Math.abs(dx) > maxJumpX) dx = 0;
        if (Math.abs(dy) > maxJumpY) dy = 0;
      }
      this.pointerClientX = clamp(this.pointerClientX + dx, 0, Math.max(0, w - 1));
      this.pointerClientY = clamp(this.pointerClientY + dy, 0, Math.max(0, h - 1));
      return;
    }
    this.pointerClientX = e.clientX - rect.left;
    this.pointerClientY = e.clientY - rect.top;
  }

  _panByScreenDelta(dx: number, dy: number): void {
    const camHeight = this.camera.height || this.camera.distance || CAMERA_DEFAULTS.defaultHeight;
    const fovRad =
      typeof this.camera.fovRad === 'number' && Number.isFinite(this.camera.fovRad)
        ? this.camera.fovRad
        : (CAMERA_DEFAULTS.fovDeg * Math.PI) / 180;
    const pitch =
      typeof this.camera.pitch === 'number' && Number.isFinite(this.camera.pitch)
        ? this.camera.pitch
        : (CAMERA_DEFAULTS.pitchDeg * Math.PI) / 180;
    const sinPitch = Math.max(0.25, Math.sin(pitch));
    const rect = typeof this._getCanvasRect === 'function' ? this._getCanvasRect() : null;
    const viewportH = Math.max(1, (rect ? rect.height : this.canvas?.clientHeight) || 720);
    const scaleX = (2 * camHeight * Math.tan(fovRad * 0.5)) / (viewportH * sinPitch);
    const scaleZ = scaleX / sinPitch;
    panCameraScreen(this.camera, -dx * scaleX, -dy * scaleZ);
  }

  _panCameraScreen(sx: number, sz: number): void {
    panCameraScreen(this.camera, sx, sz);
  }

  screenToWorld(sx: number, sy: number): { wx: number; wy: number; wz: number } | null {
    const rect = this._getCanvasRect();
    const w = rect.width || 1;
    const h = rect.height || 1;
    const sim = this.getSim();
    const cam = this.camera;
    const camKey = `${sx}|${sy}|${w}|${h}|${cam.targetX ?? 0}|${cam.targetZ ?? 0}|${cam.height ?? 0}|${cam.yaw ?? 0}|${sim?.tick ?? -1}`;
    if (this._screenWorldCacheKey === camKey) {
      return this._screenWorldCacheVal;
    }
    const getHeight = sim?.map?.getHeightAtWorld;

    const invViewProj = cam.steadyInvViewProj || cam.invViewProj;
    if (invViewProj) {
      const ndcX = (sx / w) * 2 - 1;
      const ndcY = 1 - (sy / h) * 2;
      const ray = unprojectRay(ndcX, ndcY, invViewProj);

      // 5-step ray-height refinement (y = 1.0 initial + 4 terrain height samples)
      const initialY = typeof getHeight === 'function' ? 1.0 : 0;
      let hit = rayIntersectsPlane(ray, initialY);
      if (!hit) {
        this._screenWorldCacheKey = camKey;
        this._screenWorldCacheVal = null;
        return null;
      }

      if (typeof getHeight === 'function') {
        for (let step = 0; step < 4; step++) {
          const terrainY = getHeight(hit[0], hit[2]);
          const refined = rayIntersectsPlane(ray, terrainY);
          if (!refined) break;
          hit = refined;
        }
      }
      const res = { wx: hit[0], wy: hit[1], wz: hit[2] };
      this._screenWorldCacheKey = camKey;
      this._screenWorldCacheVal = res;
      return res;
    }

    if (typeof cam.screenToWorld === 'function') {
      const raw = cam.screenToWorld(sx, sy, w, h);
      const res = raw ? { wx: raw.x ?? raw[0], wy: raw.y ?? raw[1] ?? 0, wz: raw.z ?? raw[2] } : null;
      this._screenWorldCacheKey = camKey;
      this._screenWorldCacheVal = res;
      return res;
    }
    this._screenWorldCacheKey = camKey;
    this._screenWorldCacheVal = null;
    return null;
  }

  _getPlacementFootprintTile(
    type: string | null | undefined,
    wx: number,
    wz: number
  ): { bw: number; bh: number; tx: number; tz: number } {
    const def = type ? (BUILDINGS as Record<string, BuildingDef>)[type] : undefined;
    const bw = def?.w || 2;
    const bh = def?.h || 2;
    return {
      bw,
      bh,
      tx: clamp(Math.floor(wx / TILE_SIZE - (bw - 1) * 0.5), 0, MAP_SIZE - bw),
      tz: clamp(Math.floor(wz / TILE_SIZE - (bh - 1) * 0.5), 0, MAP_SIZE - bh),
    };
  }

  refreshPlacement(): void {
    const sim = this.getSim();
    const p = this.uiState.placement;
    if (!sim || !p.active) return;

    if (this.pointerInside) {
      this._updatePlacementPreview();
      return;
    }

    const {
      bw,
      bh,
      tx: camTx,
      tz: camTz,
    } = this._getPlacementFootprintTile(p.type, this.camera.targetX ?? 0, this.camera.targetZ ?? 0);
    const playerTeam = this._getLocalTeam(sim);
    const canPlace = (tx: number, tz: number): boolean =>
      typeof sim.canPlaceBuilding === 'function'
        ? Boolean(sim.canPlaceBuilding(playerTeam, p.type as string, tx, tz))
        : true;

    if (canPlace(camTx, camTz)) {
      p.tx = camTx;
      p.tz = camTz;
      p.valid = true;
      return;
    }

    const myBuildings = (sim.buildings || []).filter((b) => b && !b.dead && b.hp > 0 && b.team === playerTeam);
    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const baseTx = anchor ? (anchor.tx ?? Math.floor((anchor.x ?? 0) / TILE_SIZE)) : camTx;
    const baseTz = anchor ? (anchor.tz ?? Math.floor((anchor.z ?? 0) / TILE_SIZE)) : camTz;

    for (let r = 2; r <= 14; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const tx = clamp(baseTx + dx, 0, MAP_SIZE - bw);
          const tz = clamp(baseTz + dz, 0, MAP_SIZE - bh);
          if (canPlace(tx, tz)) {
            p.tx = tx;
            p.tz = tz;
            p.valid = true;
            return;
          }
        }
      }
    }

    p.tx = camTx;
    p.tz = camTz;
    p.valid = false;
  }

  _updatePlacementPreview(): void {
    const sim = this.getSim();
    const p = this.uiState.placement;
    if (!sim || !p.active) return;

    const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
    if (!world) {
      p.valid = false;
      return;
    }
    const { bw, bh, tx, tz } = this._getPlacementFootprintTile(p.type, world.wx, world.wz);
    p.tx = tx;
    p.tz = tz;
    const localTeam = this._getLocalTeam(sim);
    p.valid =
      typeof sim.canPlaceBuilding === 'function'
        ? Boolean(sim.canPlaceBuilding(localTeam, p.type as string, tx, tz))
        : true;
    p.willBulldoze =
      typeof sim.willBulldozeProps === 'function' ? Boolean(sim.willBulldozeProps(tx, tz, bw, bh)) : false;
  }

  _updateWallDragLine(): void {
    const sim = this.getSim();
    const p = this.uiState.placement;
    if (!sim || !p.active || !this._wallPainting) return;
    const sx = this._wallDragStartTx ?? p.tx;
    const sz = this._wallDragStartTz ?? p.tz;
    const ex = p.tx;
    const ez = p.tz;
    const dxTotal = ex - sx;
    const dzTotal = ez - sz;
    const horizFirst = Math.abs(dxTotal) >= Math.abs(dzTotal);

    const coords: Array<[number, number]> = [];
    const seen = new Set<string>();
    const pushTile = (tx: number, tz: number): void => {
      const k = `${tx},${tz}`;
      if (seen.has(k)) return;
      seen.add(k);
      coords.push([tx, tz]);
    };

    const stepAlong = (x0: number, z0: number, x1: number, z1: number): void => {
      let cx = x0;
      let cz = z0;
      pushTile(cx, cz);
      while (cx !== x1) {
        cx += Math.sign(x1 - cx);
        pushTile(cx, cz);
      }
      while (cz !== z1) {
        cz += Math.sign(z1 - cz);
        pushTile(cx, cz);
      }
    };

    if (horizFirst) {
      stepAlong(sx, sz, ex, sz);
      stepAlong(ex, sz, ex, ez);
    } else {
      stepAlong(sx, sz, sx, ez);
      stepAlong(sx, ez, ex, ez);
    }

    const playerTeam = this._getLocalTeam(sim);
    const def = p.type ? (BUILDINGS as Record<string, BuildingDef>)[p.type] : undefined;
    const unitCost =
      typeof sim.getEffectiveCost === 'function'
        ? sim.getEffectiveCost(playerTeam, def?.cost || 0, 'building')
        : def?.cost || 0;
    const unitAlloy =
      typeof sim.getEffectiveCost === 'function'
        ? sim.getEffectiveCost(playerTeam, def?.alloyCost || 0, 'building')
        : def?.alloyCost || 0;
    const ts = sim.teams?.[playerTeam];
    let remCredits = ts?.credits ?? 0;
    let remAlloy = ts?.alloy ?? 0;

    const lineTiles: WallLineTile[] = [];
    let validCount = 0;
    let totalCost = 0;
    let totalAlloy = 0;

    for (let i = 0; i < coords.length; i++) {
      const [tx, tz] = coords[i];
      const canPlace =
        typeof sim.canPlaceBuilding === 'function'
          ? Boolean(sim.canPlaceBuilding(playerTeam, p.type as string, tx, tz))
          : true;
      const upgradeWall =
        typeof sim.getWallReplacementTarget === 'function'
          ? sim.getWallReplacementTarget(playerTeam, p.type as string, tx, tz)
          : null;
      const refund = upgradeWall ? Math.max(0, upgradeWall._paidCredits || 0) : 0;
      const netCost = Math.max(0, unitCost - refund);
      const canAfford = remCredits >= netCost && remAlloy >= unitAlloy;
      const valid = canPlace && canAfford;
      if (valid) {
        validCount++;
        totalCost += netCost;
        totalAlloy += unitAlloy;
        remCredits -= netCost;
        remAlloy -= unitAlloy;
      }
      const willBulldoze =
        typeof sim.willBulldozeProps === 'function' ? Boolean(sim.willBulldozeProps(tx, tz, 1, 1)) : false;
      lineTiles.push({ tx, tz, valid, willBulldoze });
    }

    p.lineTiles = lineTiles;
    p.lineCount = validCount;
    p.lineCost = totalCost;
    p.lineAlloy = totalAlloy;
  }

  _recordPendingPlacementGhost(type: string | null | undefined, tx: number, tz: number): void {
    const sim = this.getSim() as (InputSimLike & { isNetClient?: boolean }) | null | undefined;
    if (!sim?.isNetClient || !type || !Number.isFinite(tx) || !Number.isFinite(tz)) return;
    if (this._getLocalTeam(sim) < 0) return;
    const nowMs = Date.now();
    const ui = this.uiState as InputUiStateLike & {
      pendingPlacements?: Array<{ type: string; tx: number; tz: number; createdAtMs: number }>;
    };
    if (!Array.isArray(ui.pendingPlacements)) {
      ui.pendingPlacements = [];
    }
    for (let i = ui.pendingPlacements.length - 1; i >= 0; i--) {
      const g = ui.pendingPlacements[i];
      if (!g || nowMs - g.createdAtMs >= 2000 || (g.tx === tx && g.tz === tz)) {
        ui.pendingPlacements.splice(i, 1);
      }
    }
    ui.pendingPlacements.push({ type, tx, tz, createdAtMs: nowMs });
    if (ui.pendingPlacements.length > 64) {
      ui.pendingPlacements.splice(0, ui.pendingPlacements.length - 64);
    }
  }

  _commitWallDragLine(): boolean {
    if (this.readOnly) return false;
    const sim = this.getSim();
    const p = this.uiState.placement;
    if (!sim || !p.active) return false;
    const tiles =
      Array.isArray(p.lineTiles) && p.lineTiles.length > 0 ? p.lineTiles : [{ tx: p.tx, tz: p.tz, valid: p.valid }];
    const playerTeam = this._getLocalTeam(sim);
    let anyPlaced = false;

    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (!tile.valid) continue;
      let ok = false;
      if (this._dispatch('placeBuilding', { type: p.type, tx: tile.tx, tz: tile.tz })) {
        this._recordPendingPlacementGhost(p.type, tile.tx, tile.tz);
        ok = true;
      } else if (typeof sim.placeBuilding === 'function') {
        ok = sim.placeBuilding(playerTeam, p.type as string, tile.tx, tile.tz) !== null;
      }
      if (ok) anyPlaced = true;
    }

    p.lineTiles = null;
    p.lineCount = 0;
    p.lineCost = 0;
    p.lineAlloy = 0;

    if (anyPlaced) {
      this._playAudioOrClick('playBuildComplete');
      this._updatePlacementPreview();
      this.onModeChange();
    } else {
      this.audio?.playClick?.();
    }
    return anyPlaced;
  }

  _tryPlaceContinuousWall(): boolean {
    if (this.readOnly) return false;
    const sim = this.getSim();
    const p = this.uiState.placement;
    if (!sim || !p.active) return false;
    const key = `${p.tx},${p.tz}`;
    if (key === this._lastWallTileKey) return false;
    this._lastWallTileKey = key;
    if (!p.valid) return false;

    const playerTeam = this._getLocalTeam(sim);
    let placed = false;
    if (this._dispatch('placeBuilding', { type: p.type, tx: p.tx, tz: p.tz })) {
      placed = true;
    } else if (typeof sim.placeBuilding === 'function') {
      placed = sim.placeBuilding(playerTeam, p.type as string, p.tx, p.tz) !== null;
    }
    if (placed) {
      this._playAudioOrClick('playBuildComplete');
      this._updatePlacementPreview();
      this.onModeChange();
      return true;
    }
    return false;
  }

  _confirmPlacement(): void {
    if (this.readOnly) return;
    const sim = this.getSim();
    const p = this.uiState.placement;
    if (!sim || !p.active) return;
    const playerTeam = this._getLocalTeam(sim);
    this._updatePlacementPreview();
    if (p.valid) {
      if (this._dispatch('placeBuilding', { type: p.type, tx: p.tx, tz: p.tz })) {
        this._recordPendingPlacementGhost(p.type, p.tx, p.tz);
        this._playAudioOrClick('playBuildComplete');
        p.active = false;
        p.type = null;
        this.onModeChange();
        return;
      }
      if (typeof sim.placeBuilding === 'function') {
        const placed = sim.placeBuilding(playerTeam, p.type as string, p.tx, p.tz);
        if (placed !== false) {
          this._playAudioOrClick('playBuildComplete');
          p.active = false;
          p.type = null;
          this.onModeChange();
          return;
        }
      }
    }
    this.audio?.playClick?.();
  }

  _clearPropHover() {
    const hadHover = this.uiState.hoverPropId != null;
    this.uiState.hoverPropId = null;
    if (this.canvas.style.cursor) {
      this.canvas.style.cursor = '';
    }
    if (hadHover) {
      this._syncVirtualCursorState(true);
    }
  }

  _updateAttackMoveHover() {
    const sim = this.getSim();
    if (!sim || typeof sim.pickDestructibleProp !== 'function') {
      this._clearPropHover();
      return;
    }
    const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
    const rawProp = world ? sim.pickDestructibleProp(world.wx, world.wz, 2.6) : null;
    const prop =
      rawProp && world && this._isWorldExplored(sim, rawProp.x ?? world.wx, rawProp.z ?? world.wz) ? rawProp : null;
    if (prop) {
      const changed = this.uiState.hoverPropId !== prop.propId;
      this.uiState.hoverPropId = prop.propId;
      if (this.canvas.style.cursor) {
        this.canvas.style.cursor = '';
      }
      if (changed) {
        this._syncVirtualCursorState(true);
      }
    } else {
      this._clearPropHover();
    }
  }

  _getSelectedCombatUnitIds(sim: InputSimLike): number[] {
    return this._getSelectedFriendlyUnits(sim)
      .filter((u) => {
        const def = (UNITS as Record<string, UnitDef>)[u.type];
        return def ? Boolean(def.weapon && !def.weapon.airOnly) : u.type !== 'harvester' && u.type !== 'engineer';
      })
      .map((u) => u.id);
  }

  _tryIssueAttackPropAtWorld(sim: InputSimLike, combatIds: number[], wx: number, wz: number): boolean {
    if (combatIds.length === 0 || typeof sim.pickDestructibleProp !== 'function') return false;
    const rawProp = sim.pickDestructibleProp(wx, wz, 2.6);
    const prop = rawProp && this._isWorldExplored(sim, rawProp.x ?? wx, rawProp.z ?? wz) ? rawProp : null;
    if (!prop) return false;
    if (!this._dispatch('attackProp', { unitIds: combatIds, propId: prop.propId })) {
      sim.issueAttackProp?.(combatIds, prop.propId);
    }
    this._pushMarker(prop.x ?? wx, prop.z ?? wz, 'attack');
    this._playAudioOrClick('playOrder', 'attack', this._getLocalFaction(sim));
    return true;
  }

  _runSelectedUnitPointerOrder(
    e: { shiftKey?: boolean } | null,
    clearPropHover: boolean,
    action: (sim: InputSimLike, world: { wx: number; wz: number }, unitIds: number[], queue: boolean) => void
  ): void {
    if (this.readOnly) return;
    const sim = this.getSim();
    const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
    const queue = Boolean(e?.shiftKey);
    if (sim && world) {
      const unitIds = this._getSelectedFriendlyUnitIds(sim);
      if (unitIds.length > 0) {
        action(sim, world, unitIds, queue);
        if (queue && (this.uiState.mode === 'attackMove' || this.uiState.mode === 'patrol')) {
          this._queuedModeOrderIssued = true;
          this._syncVirtualCursorState();
          return;
        }
      }
    }
    this._queuedModeOrderIssued = false;
    if (clearPropHover) this._clearPropHover();
    this.uiState.mode = 'normal';
    this.onModeChange();
    this._syncVirtualCursorState();
  }

  _issueAttackMoveAtPointer(e: { shiftKey?: boolean } | null = null): void {
    this._runSelectedUnitPointerOrder(e, true, (sim, world, unitIds, queue) => {
      const combatIds = this._getSelectedCombatUnitIds(sim);
      if (!this._tryIssueAttackPropAtWorld(sim, combatIds, world.wx, world.wz)) {
        if (!this._dispatch('move', { unitIds, wx: world.wx, wz: world.wz, attackMove: true, queue })) {
          sim.issueMove?.(unitIds, world.wx, world.wz, { attackMove: true, queue });
        }
        this._pushMarker(world.wx, world.wz, 'attack');
        this._playAudioOrClick('playOrder', 'attack', this._getLocalFaction(sim));
      }
    });
  }

  _issuePatrolAtPointer(e: { shiftKey?: boolean } | null = null): void {
    this._runSelectedUnitPointerOrder(e, false, (sim, world, unitIds, queue) => {
      if (!this._dispatch('move', { unitIds, wx: world.wx, wz: world.wz, patrol: true, queue })) {
        if (typeof sim.issuePatrol === 'function') {
          sim.issuePatrol(unitIds, world.wx, world.wz, undefined, undefined, { queue });
        } else {
          sim.issueMove?.(unitIds, world.wx, world.wz, { patrol: true, queue });
        }
      }
      this._pushMarker(world.wx, world.wz, 'patrol');
      this.audio?.playClick?.();
    });
  }

  _castAbilityAtPointer(
    markerKind: string,
    invoke: (sim: InputSimLike, playerTeam: number, wx: number, wz: number) => boolean | undefined
  ): void {
    if (this.readOnly) return;
    const sim = this.getSim();
    const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
    if (sim && world) {
      const playerTeam = this._getLocalTeam(sim);
      if (invoke(sim, playerTeam, world.wx, world.wz) !== false) {
        this._pushMarker(world.wx, world.wz, markerKind);
        this.audio?.playClick?.();
      }
    }
    this.uiState.mode = 'normal';
    this.onModeChange();
  }

  _castCalldownAtPointer(cmdName: string, markerKind = 'recon'): void {
    this._castAbilityAtPointer(markerKind, (sim, playerTeam, wx, wz) => {
      if (this._dispatch(cmdName, { wx, wz })) return true;
      if (cmdName === 'triggerDropBunker') {
        return sim.relics?.triggerDropBunker?.(playerTeam, wx, wz);
      }
      if (cmdName === 'triggerDropPod') {
        return sim.worldMechanics?.triggerDropPod?.(playerTeam, wx, wz);
      }
      return true;
    });
  }

  _castPowerAtPointer(powerId: string): void {
    const marker = powerId === 'recon_sweep' ? 'sat_scan' : powerId === 'catalyst_strike' ? 'catalyst' : 'recon';
    this._castAbilityAtPointer(marker, (sim, playerTeam, wx, wz) => {
      if (this._dispatch('usePower', { powerId, wx, wz })) return true;
      return sim.castPower?.(playerTeam, powerId, wx, wz);
    });
  }

  _issueRallyAtPointer() {
    if (this.readOnly) return;
    const sim = this.getSim();
    const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
    if (sim && world) {
      const bIds = this._getSelectedFriendlyBuildingIds(sim);
      if (bIds.length > 0) {
        this._setRally(sim, bIds, world.wx, world.wz);
        this._pushMarker(world.wx, world.wz, 'rally');
        this.audio?.playClick?.();
      }
    }
    this.uiState.mode = 'normal';
    this.onModeChange();
  }

  _pickFriendlyBuildingAtPointer(): {
    sim: InputSimLike;
    playerTeam: number;
    hitB: InputBuildingLike;
  } | null {
    if (this.readOnly) return null;
    const sim = this.getSim();
    if (!sim) return null;
    const playerTeam = this._getLocalTeam(sim);
    const hitB = this._pickBuildingAtScreen(sim, this.pointerClientX, this.pointerClientY, playerTeam);
    return hitB ? { sim, playerTeam, hitB } : null;
  }

  _repairAtPointer() {
    const picked = this._pickFriendlyBuildingAtPointer();
    if (!picked) return;
    const { sim, playerTeam, hitB } = picked;
    if (!this._dispatch('repairBuilding', { buildingId: hitB.id })) {
      if (typeof sim.repairBuilding === 'function') sim.repairBuilding(playerTeam, hitB.id);
      else if (typeof sim.toggleRepair === 'function') sim.toggleRepair(hitB.id);
      else hitB.repairing = !hitB.repairing;
    }
    this.audio?.playClick?.();
  }

  _sellAtPointer() {
    const picked = this._pickFriendlyBuildingAtPointer();
    if (!picked) return;
    const { sim, playerTeam, hitB } = picked;
    if (hitB.type === 'yard') {
      const fac = this._getLocalFaction(sim);
      this.onUiNotify?.(
        t(
          'uiHud.input.yardCannotSell',
          {
            yard: getDefName(BUILDINGS.yard, fac),
            key: formatKeyCodeLabel(this.keybinds.packDeploy),
            mcv: getDefName(UNITS.mcv, fac),
          },
          '{yard} cannot be sold — press [{key}] to pack into {mcv}'
        )
      );
      this._playAudioOrClick('playError');
      return;
    }
    if (!this._dispatch('sellBuilding', { buildingId: hitB.id })) {
      if (typeof sim.sellBuilding === 'function') sim.sellBuilding(playerTeam, hitB.id);
    }
    this._playAudioOrClick('playUnload');
  }

  _handleLeftDown(e: PointerEvent): void {
    if (this.uiState.placement.active) {
      const def = this.uiState.placement.type
        ? (BUILDINGS as Record<string, BuildingDef>)[this.uiState.placement.type]
        : undefined;
      if (def?.continuousPlace) {
        this._wallPainting = true;
        this._wallDragStartTx = this.uiState.placement.tx;
        this._wallDragStartTz = this.uiState.placement.tz;
        this._lastWallTileKey = '';
        this.canvas.setPointerCapture?.(e.pointerId);
        this._updatePlacementPreview();
        this._wallDragStartTx = this.uiState.placement.tx;
        this._wallDragStartTz = this.uiState.placement.tz;
        this._updateWallDragLine();
        return;
      }
      this._confirmPlacement();
      return;
    }
    if (this.uiState.mode === 'attackMove') {
      this._issueAttackMoveAtPointer(e);
      return;
    }
    if (this.uiState.mode === 'patrol') {
      this._issuePatrolAtPointer(e);
      return;
    }
    if (this.uiState.mode === 'harpoon') {
      this._issueHarpoonAtPointer();
      return;
    }
    if (this.uiState.mode === 'emp_shockwave') {
      this._castPowerAtPointer('emp_shockwave');
      return;
    }
    if (this.uiState.mode === 'recon') {
      this._castPowerAtPointer('recon_sweep');
      return;
    }
    if (this.uiState.mode === 'catalyst') {
      this._castPowerAtPointer('catalyst_strike');
      return;
    }
    if (this.uiState.mode === 'dropBunker') {
      this._castCalldownAtPointer('triggerDropBunker', 'catalyst');
      return;
    }
    if (this.uiState.mode === 'skyDrop') {
      this._castCalldownAtPointer('triggerDropPod', 'recon');
      return;
    }
    if (this.uiState.mode === 'airlift') {
      this._runSelectedUnitPointerOrder(null, true, (sim, world) => {
        const ships = this._getSelectedFriendlyUnits(sim).filter((u) => u.type === 'dropship' && u.passengerCount);
        if (!ships.length) return;
        if (ships.some((u) => !inDropshipRange(u, world.wx, world.wz))) {
          this._flightRangeError();
          return;
        }
        for (const ship of ships) {
          const order = { dropshipId: ship.id, x: world.wx, z: world.wz };
          if (!this._dispatch('unloadDropship', order)) sim.executeNetCommand?.(ship.team, 'unloadDropship', order);
        }
        this._pushMarker(world.wx, world.wz, 'rally');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
      });
      return;
    }
    if (this.uiState.mode === 'rally') {
      this._issueRallyAtPointer();
      return;
    }
    if (this.uiState.mode === 'repair') {
      this._repairAtPointer();
      return;
    }
    if (this.uiState.mode === 'sell') {
      this._sellAtPointer();
      return;
    }

    this._leftDown = true;
    this._leftStartX = this.pointerClientX;
    this._leftStartY = this.pointerClientY;
    const ground = this.camera.viewProj ? this.screenToWorld(this.pointerClientX, this.pointerClientY) : null;
    this._boxAnchor = ground ? { ...ground, view: Float32Array.from(this.camera.viewProj!) } : null;
    this.uiState.marquee.active = false;
    this.uiState.marquee.x0 = this.pointerClientX;
    this.uiState.marquee.y0 = this.pointerClientY;
    this.uiState.marquee.x1 = this.pointerClientX;
    this.uiState.marquee.y1 = this.pointerClientY;
    this.canvas.setPointerCapture?.(e.pointerId);
  }

  /** Keeps the first corner of the selection box on the ground where it began while the map scrolls. */
  _pinBoxToGround(): void {
    const anchor = this._boxAnchor;
    const view = this.camera.viewProj;
    if (!anchor || !view || anchor.view.every((v, i) => v === view[i])) return;
    const rect = this._getCanvasRect();
    const corner = projectToScreen(anchor.wx, anchor.wy, anchor.wz, view, rect.width || 1, rect.height || 1);
    if (!corner) return;
    this.uiState.marquee.x0 = corner.x;
    this.uiState.marquee.y0 = corner.y;
  }

  /** Your units stay selected when a click or a box hits nothing, so looking around never costs you an army. */
  _keepsUnitsSelected(): boolean {
    const sim = this.getSim();
    return Boolean(sim && !this.readOnly && this._getSelectedFriendlyUnits(sim).length > 0);
  }

  /** True for the second of two quick clicks on the same spot of open ground. */
  _isGroundDoubleClick(now: number): boolean {
    const last = this._lastGroundClick;
    const again =
      !!last &&
      now - last.at < DOUBLE_CLICK_MS &&
      Math.hypot(this.pointerClientX - last.x, this.pointerClientY - last.y) < DOUBLE_CLICK_PX;
    this._lastGroundClick = again ? null : { at: now, x: this.pointerClientX, y: this.pointerClientY };
    return again;
  }

  _finishLeftClick(e: { shiftKey?: boolean }): void {
    const sim = this.getSim();
    if (!sim) return;
    const playerTeam = this._getLocalTeam(sim);

    // Normal selection (unit first, then building)
    const hitUnit = this._pickUnitAtScreen(sim, this.pointerClientX, this.pointerClientY);
    const hitBuilding = hitUnit ? null : this._pickBuildingAtScreen(sim, this.pointerClientX, this.pointerClientY);
    const hit = hitUnit || hitBuilding;

    const now = performance.now();
    if (
      hit &&
      hit.team === playerTeam &&
      hitUnit &&
      now - this._lastClickTime < DOUBLE_CLICK_MS &&
      this._lastClickEntityId === hit.id
    ) {
      // Double-click: select all visible friendly units of same type
      this._selectAllVisibleOfType(sim, hit.type);
      this._lastClickTime = 0;
      this._lastClickEntityId = null;
      this._playAudioOrClick('playSelect', this._getLocalFaction(sim));
      return;
    }

    this._lastClickTime = now;
    this._lastClickEntityId = hit ? hit.id : null;

    if (!hit) {
      const again = this._isGroundDoubleClick(now);
      if (!e.shiftKey && (again || !this._keepsUnitsSelected())) {
        const clickRect = this._getCanvasRect();
        const mapObj = pickMapObjectAtScreen(
          sim as SimulationLike,
          this._mapViewer(sim),
          this.pointerClientX,
          this.pointerClientY,
          this.camera.viewProj,
          clickRect.width || 1,
          clickRect.height || 1,
          this.screenToWorld(this.pointerClientX, this.pointerClientY)
        );
        this.uiState.selectedIds = [];
        if (mapObj) {
          this.uiState.selectedMapObject = { kind: mapObj.kind, id: mapObj.id };
          this.audio?.playClick?.();
        } else {
          this.uiState.selectedMapObject = null;
        }
      }
      return;
    }

    this._lastGroundClick = null;
    this.uiState.selectedMapObject = null;

    if (e.shiftKey) {
      const idx = this.uiState.selectedIds.indexOf(hit.id);
      if (idx >= 0) {
        this.uiState.selectedIds.splice(idx, 1);
      } else {
        this.uiState.selectedIds.push(hit.id);
      }
    } else {
      this.uiState.selectedIds = [hit.id];
    }
    this._playAudioOrClick('playSelect', this._getLocalFaction(sim));
  }

  _finishMarqueeSelection(shiftKey: boolean): void {
    const sim = this.getSim();
    const m = this.uiState.marquee;
    m.active = false;
    if (!sim || !this.camera.viewProj) return;
    this._pinBoxToGround();

    const minX = Math.min(m.x0 ?? 0, m.x1 ?? 0);
    const maxX = Math.max(m.x0 ?? 0, m.x1 ?? 0);
    const minY = Math.min(m.y0 ?? 0, m.y1 ?? 0);
    const maxY = Math.max(m.y0 ?? 0, m.y1 ?? 0);
    const marqueeRect = this._getCanvasRect();
    const w = marqueeRect.width || 1;
    const h = marqueeRect.height || 1;
    const playerTeam = this._getLocalTeam(sim);

    const picked: InputUnitLike[] = [];
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam) continue;
      const scr = this._projectUnitToScreen(u, w, h);
      if (!scr || !scr.visible) continue;
      // A box that touches the vehicle picks it up, not only one that reaches its centre.
      const pad = Math.max(6, (UNITS[u.type]?.radius ?? 0.45) * 14 * this._pickZoomScale());
      if (scr.x >= minX - pad && scr.x <= maxX + pad && scr.y >= minY - pad && scr.y <= maxY + pad) {
        picked.push(u);
      }
    }

    // Prioritize combat units over workers (harvesters, salvagers, engineers) when mixed,
    // except during detachment-only campaign chapters where escorted buses & specialists move with the squad.
    if (picked.length > 0) {
      const combat = isCampaignDetachmentSelectionMode(sim) ? picked : picked.filter((u) => !isWorkerUnit(u));
      const finalUnits = combat.length > 0 ? combat : picked;
      const ids = finalUnits.map((u) => u.id);
      this.uiState.selectedMapObject = null;
      if (shiftKey) {
        const set = new Set(this.uiState.selectedIds);
        for (const id of ids) set.add(id);
        this.uiState.selectedIds = [...set];
      } else {
        this.uiState.selectedIds = ids;
      }
      this._playAudioOrClick('playSelect', this._getLocalFaction(sim));
    } else if (maxX - minX <= 24 && maxY - minY <= 24) {
      // Treat tiny accidental click-jitter drags as a normal click so units/buildings stay easy to pick
      this._finishLeftClick({ shiftKey });
    } else if (!shiftKey && !this._keepsUnitsSelected()) {
      this.uiState.selectedIds = [];
    }
  }

  /** Units are larger on screen, and easier to hit, when the camera is low. */
  _pickZoomScale(): number {
    const camH = this.camera.height || this.camera.distance || CAMERA_DEFAULTS.defaultHeight;
    return clamp(CAMERA_DEFAULTS.defaultHeight / Math.max(12, camH), 0.72, 2.0);
  }

  _projectUnitToScreen(u: InputUnitLike, w: number, h: number) {
    // Aircraft positions already include the hover altitude.
    const yOff = UNITS[u.type]?.flying ? 0.4 : 0.6;
    return projectToScreen(u.x ?? u.wx ?? 0, (u.y ?? u.wy ?? 0) + yOff, u.z ?? u.wz ?? 0, this.camera.viewProj!, w, h);
  }

  _selectAllVisibleOfType(sim: InputSimLike, unitType: string): void {
    if (!this.camera.viewProj) return;
    const visRect = this._getCanvasRect();
    const w = visRect.width || 1;
    const h = visRect.height || 1;
    const playerTeam = this._getLocalTeam(sim);
    const ids: number[] = [];
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam || u.type !== unitType) continue;
      const scr = this._projectUnitToScreen(u, w, h);
      if (scr && scr.visible && scr.x >= 0 && scr.x <= w && scr.y >= 0 && scr.y <= h) {
        ids.push(u.id);
      }
    }
    if (ids.length > 0) {
      this.uiState.selectedIds = ids;
    }
  }

  private _flightRangeError(): void {
    this.onUiNotify?.(t('uiHud.airlift.range', { range: DROPSHIP_RANGE }, 'Outside the {range}u flight radius'));
    this._playAudioOrClick('playError');
  }

  _handleRightClick(e: { shiftKey?: boolean; ctrlKey?: boolean }): void {
    const sim = this.getSim();
    if (!sim) return;
    const playerTeam = this._getLocalTeam(sim);

    // Cancel placement or special cursor mode on right-click
    if (this.uiState.placement.active) {
      this._abortWallPainting();
      this.uiState.placement.active = false;
      this.uiState.placement.type = null;
      this.onModeChange();
      this.audio?.playClick?.();
      return;
    }
    if (this.uiState.mode !== 'normal') {
      this._queuedModeOrderIssued = false;
      this._clearPropHover();
      this.uiState.mode = 'normal';
      this.onModeChange();
      this.audio?.playClick?.();
      return;
    }
    if (this.readOnly || playerTeam < 0) return;

    const selectedUnits = this._getSelectedFriendlyUnits(sim);
    const selectedBuildings = this._getSelectedFriendlyBuildings(sim);

    if (selectedUnits.length === 0) {
      if (selectedBuildings.length > 0) {
        const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
        if (world) {
          const bIds = selectedBuildings.map((b) => b.id);
          this._setRally(sim, bIds, world.wx, world.wz);
          this._pushMarker(world.wx, world.wz, 'rally');
          this.audio?.playClick?.();
        }
      }
      return;
    }

    const engIds = selectedUnits
      .filter((u) => u.type === 'engineer' || (UNITS as Record<string, UnitDef>)[u.type]?.isEngineer)
      .map((u) => u.id);
    const towIds = selectedUnits
      .filter((u) => u.type === 'towrig' || (UNITS as Record<string, UnitDef>)[u.type]?.isTowRig)
      .map((u) => u.id);
    const isEnemy = (t: number): boolean =>
      typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(playerTeam, t) : t !== playerTeam;

    // 0b. Salvage Tow-Rig towing stunned enemy vehicles / wrecks / crashed hulks,
    //     or Rustborn active Magnetic Harpoon on live enemy ground/hover vehicles
    if (towIds.length > 0 && sim.strategy) {
      const localFac = this._getLocalFaction(sim);
      const stunnedEnemy = this._pickUnitAtScreen(
        sim,
        this.pointerClientX,
        this.pointerClientY,
        (u) => isEnemy(u.team) && (u.empTimer || 0) > 0 && !u.flying
      );
      if (stunnedEnemy) {
        const towPayload = { unitIds: towIds, targetId: stunnedEnemy.id, targetKind: 'unit' };
        if (!this._dispatch('towTarget', towPayload)) {
          sim.executeNetCommand?.(playerTeam, 'towTarget', towPayload);
        }
        this._pushMarker(stunnedEnemy.x ?? 0, stunnedEnemy.z ?? 0, 'harvest');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
        return;
      }
      if (localFac === 'rustborn' && this._tryHarpoonEnemyVehicleAtPointer(sim, playerTeam, towIds)) {
        return;
      }
      const clickWorld = this.screenToWorld(this.pointerClientX, this.pointerClientY);
      if (clickWorld) {
        const nearWreck = (sim.wreckage || []).find(
          (w) => w && this._isWorldVisible(sim, w.x, w.z) && Math.hypot(w.x - clickWorld.wx, w.z - clickWorld.wz) <= 2.4
        );
        const section = nearWreck
          ? null
          : sim.scrapFields?.find(
              (sf) =>
                sf.hulkPieceId != null &&
                this._isWorldVisible(sim, sf.x, sf.z) &&
                (sf.amount ?? 0) > 0 &&
                Math.hypot(sf.x - clickWorld.wx, sf.z - clickWorld.wz) <= 5.5
            );
        const towObj =
          nearWreck ||
          (section && section.hulkPieceId != null ? { id: section.hulkPieceId, x: section.x, z: section.z } : null);
        if (towObj) {
          const tx = (towObj.x ?? (towObj as { wx?: number }).wx ?? 0) as number;
          const tz = (towObj.z ?? (towObj as { wz?: number }).wz ?? 0) as number;
          const towPayload = { unitIds: towIds, targetId: towObj.id, targetKind: nearWreck ? 'wreck' : 'hulk' };
          if (!this._dispatch('towTarget', towPayload)) {
            sim.executeNetCommand?.(playerTeam, 'towTarget', towPayload);
          }
          this._pushMarker(tx, tz, 'harvest');
          this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
          return;
        }
      }
    }

    const queue = Boolean(e.shiftKey);

    // 1. Check enemy unit or enemy building under cursor -> Attack (or Engineer Capture)
    const enemyDrone = selectedUnits.some((u) => u.weapon?.canHitAir) ? this._pickHostileDrone(sim, isEnemy) : null;
    const enemyUnit =
      enemyDrone ?? this._pickUnitAtScreen(sim, this.pointerClientX, this.pointerClientY, (u) => isEnemy(u.team));
    const enemyBuilding = enemyUnit
      ? null
      : this._pickBuildingAtScreen(sim, this.pointerClientX, this.pointerClientY, (b) => isEnemy(b.team));
    const enemy = enemyUnit || enemyBuilding;
    if (this._orderTarget(enemy, enemyBuilding, selectedUnits, queue, sim, engIds, enemyUnit, playerTeam)) return;

    // 2. Check friendly Refinery if Harvester is selected -> Return Cargo
    const harvIds = selectedUnits.filter((u) => u.type === 'harvester').map((u) => u.id);
    if (harvIds.length > 0) {
      const friendlyRef = this._pickBuildingAtScreen(
        sim,
        this.pointerClientX,
        this.pointerClientY,
        (b) => b.team === playerTeam && b.type === 'refinery'
      );
      if (friendlyRef) {
        if (
          !this._dispatch('harvest', {
            unitIds: harvIds,
            returnCargo: true,
            refineryId: friendlyRef.id,
            queue,
          })
        ) {
          if (typeof sim.issueReturnCargo === 'function') {
            sim.issueReturnCargo(harvIds, friendlyRef.id, { queue });
          } else {
            sim.issueMove?.(harvIds, friendlyRef.x, friendlyRef.z, {
              returnCargo: true,
              targetId: friendlyRef.id,
              queue,
            });
          }
        }
        this._pushMarker(friendlyRef.x ?? 0, friendlyRef.z ?? 0, 'harvest');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
        return;
      }
    }

    // 2a. Friendly Core Vault structure (Yard or Tech Lab) when Singularity Core carriers are selected -> Dock outside edge
    const relicCarriers = selectedUnits.filter((u) => u.hasRelicId != null && u.type !== 'leviathan');
    if (relicCarriers.length > 0) {
      const friendlyVault = this._pickBuildingAtScreen(
        sim,
        this.pointerClientX,
        this.pointerClientY,
        (b) =>
          b.team === playerTeam &&
          (b.type === 'yard' || b.type === 'tech') &&
          (b.buildProgress === undefined || b.buildProgress >= 1)
      );
      if (friendlyVault) {
        const vx = friendlyVault.x ?? 0;
        const vz = friendlyVault.z ?? 0;
        const bDef = (BUILDINGS as Record<string, BuildingDef>)[friendlyVault.type];
        const halfW = (friendlyVault.w ?? bDef?.w ?? 4) * TILE_SIZE * 0.5;
        const halfH = (friendlyVault.h ?? bDef?.h ?? 4) * TILE_SIZE * 0.5;
        let cx = 0;
        let cz = 0;
        for (const c of relicCarriers) {
          cx += c.x ?? vx;
          cz += c.z ?? vz + halfH + 2;
        }
        cx /= relicCarriers.length;
        cz /= relicCarriers.length;
        const dx = cx - vx;
        const dz = cz - vz;
        let dockX = vx;
        let dockZ = vz + halfH + 1.8;
        if (Math.abs(dx) / Math.max(1, halfW) > Math.abs(dz) / Math.max(1, halfH)) {
          dockX = vx + (dx >= 0 ? halfW + 1.8 : -(halfW + 1.8));
          dockZ = clamp(cz, vz - halfH, vz + halfH);
        } else {
          dockX = clamp(cx, vx - halfW, vx + halfW);
          dockZ = vz + (dz >= 0 ? halfH + 1.8 : -(halfH + 1.8));
        }
        dockX = clamp(dockX, 2.0, WORLD_SIZE - 2.0);
        dockZ = clamp(dockZ, 2.0, WORLD_SIZE - 2.0);
        const moveIds = selectedUnits.map((u) => u.id);
        if (!this._dispatch('move', { unitIds: moveIds, wx: dockX, wz: dockZ, attackMove: false, queue })) {
          sim.issueMove?.(moveIds, dockX, dockZ, { attackMove: false, queue });
        }
        this._pushMarker(dockX, dockZ, 'rally');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
        return;
      }
    }

    const world = this.screenToWorld(this.pointerClientX, this.pointerClientY);
    if (!world) return;
    this._orderGround(sim, world, selectedUnits, playerTeam, isEnemy, queue, engIds, harvIds, e);
  }

  private _orderGround(
    sim: InputSimLike,
    world: { wx: number; wy: number; wz: number },
    selectedUnits: InputUnitLike[],
    playerTeam: number,
    isEnemy: (t: number) => boolean,
    queue: boolean,
    engIds: number[],
    harvIds: number[],
    e: { shiftKey?: boolean; ctrlKey?: boolean }
  ): void {
    // 2b. Wave 1 expansion right-click interactions: Singularity Core, Garrisons, Destroyed Bridges, Landmarks, Vault Guards
    if (sim.relics?.relics) {
      const groundRelic = sim.relics.relics.find(
        (r) =>
          r &&
          r.carrierId === null &&
          r.socketBuildingId === null &&
          r.cooldown <= 0 &&
          (r.exposed || this._isWorldExplored(sim, r.x, r.z)) &&
          Math.hypot(r.x - world.wx, r.z - world.wz) <= 2.8
      );
      if (groundRelic) {
        const eligibleIds = selectedUnits
          .filter(
            (u) =>
              u.type !== 'harvester' &&
              u.type !== 'mcv' &&
              !isSupportVehicle(u.type) &&
              !u.flying &&
              u.hasRelicId == null
          )
          .map((u) => u.id);
        if (eligibleIds.length > 0) {
          if (!this._dispatch('pickupRelic', { unitIds: eligibleIds, relicId: groundRelic.id })) {
            sim.executeNetCommand?.(playerTeam, 'pickupRelic', { unitIds: eligibleIds, relicId: groundRelic.id });
          }
          this._pushMarker(groundRelic.x, groundRelic.z, 'rally');
          this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
          return;
        }
      }
    }

    if (sim.worldMechanics) {
      const garr = sim.worldMechanics.garrisons?.find(
        (g) =>
          g &&
          this._isWorldExplored(sim, g.x, g.z) &&
          !getRememberedGarrison(sim, g, playerTeam, false).destroyed &&
          Math.hypot(g.x - world.wx, g.z - world.wz) <= (g.radius || 2.4) + 0.8
      );
      if (garr) {
        const memG = getRememberedGarrison(sim, garr, playerTeam, false);
        if (memG.owner >= 0 && isEnemy(memG.owner)) {
          const combatIds = this._getSelectedCombatUnitIds(sim);
          if (combatIds.length > 0) {
            if (!this._dispatch('attackTarget', { unitIds: combatIds, targetId: `garrison:${garr.id}`, queue })) {
              sim.issueAttack?.(combatIds, `garrison:${garr.id}`, { queue });
            }
            this._pushMarker(garr.x, garr.z, 'attack');
            this._playAudioOrClick('playOrder', 'attack', this._getLocalFaction(sim));
            return;
          }
        } else {
          const garrisonIds = selectedUnits.filter((u) => u.type === 'droid' || u.type === 'rocket').map((u) => u.id);
          if (garrisonIds.length > 0) {
            if (!this._dispatch('garrison', { unitIds: garrisonIds, strongpointId: garr.id })) {
              sim.executeNetCommand?.(playerTeam, 'garrison', { unitIds: garrisonIds, strongpointId: garr.id });
            }
            this._pushMarker(garr.x, garr.z, 'rally');
            this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
            return;
          }
        }
      }

      if (engIds.length > 0) {
        const brokenBridge = sim.worldMechanics.bridges?.find(
          (b) =>
            b &&
            this._isWorldExplored(sim, b.x, b.z) &&
            getRememberedBridge(sim, b, playerTeam, false).state === 'destroyed' &&
            (Math.hypot((b.kioskX ?? b.x) - world.wx, (b.kioskZ ?? b.z) - world.wz) <= 3.2 ||
              Math.hypot(b.x - world.wx, b.z - world.wz) <= 3.2)
        );
        if (brokenBridge) {
          if (!this._dispatch('hackBridge', { unitIds: engIds, bridgeId: brokenBridge.id })) {
            sim.executeNetCommand?.(playerTeam, 'hackBridge', { unitIds: engIds, bridgeId: brokenBridge.id });
          }
          this._pushMarker(brokenBridge.kioskX ?? brokenBridge.x, brokenBridge.kioskZ ?? brokenBridge.z, 'rally');
          this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
          return;
        }
        const landmark = sim.worldMechanics.techLandmarks?.find(
          (lm) =>
            lm &&
            this._isWorldExplored(sim, lm.x, lm.z) &&
            getRememberedTechLandmark(sim, lm, playerTeam, false).owner !== playerTeam &&
            Math.hypot(lm.x - world.wx, lm.z - world.wz) <= 3.4
        );
        if (landmark) {
          if (!this._dispatch('captureLandmark', { unitIds: engIds, landmarkId: landmark.id })) {
            sim.executeNetCommand?.(playerTeam, 'captureLandmark', { unitIds: engIds, landmarkId: landmark.id });
          }
          this._pushMarker(landmark.x, landmark.z, 'rally');
          this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
          return;
        }
      }
    }

    if (sim.caches?.neutralEntities) {
      const nt = sim.caches.getNearestNeutralTarget?.(world.wx, world.wz, 2.8);
      if (nt && this._isWorldVisible(sim, nt.x, nt.z)) {
        const combatIds = this._getSelectedCombatUnitIds(sim);
        if (combatIds.length > 0) {
          if (!this._dispatch('attackTarget', { unitIds: combatIds, targetId: `neutral:${nt.id}`, queue })) {
            sim.issueAttack?.(combatIds, `neutral:${nt.id}`, { queue });
          }
          this._pushMarker(nt.x, nt.z, 'attack');
          this._playAudioOrClick('playOrder', 'attack', this._getLocalFaction(sim));
          return;
        }
      }
    }

    // 3. Check Vitrix crystal tile if Harvester is selected -> Harvest (Shift queues gather)
    if (harvIds.length > 0) {
      const crystalTile = this._findCrystalNearWorld(sim, world.wx, world.wz);
      if (crystalTile) {
        if (!this._dispatch('harvest', { unitIds: harvIds, tx: crystalTile.tx, tz: crystalTile.tz, queue })) {
          if (typeof sim.issueHarvest === 'function') {
            sim.issueHarvest(harvIds, crystalTile.tx, crystalTile.tz, { queue });
          } else {
            sim.issueMove?.(harvIds, (crystalTile.tx + 0.5) * TILE_SIZE, (crystalTile.tz + 0.5) * TILE_SIZE, { queue });
          }
        }
        const nonHarvIds = selectedUnits.filter((u) => u.type !== 'harvester').map((u) => u.id);
        if (nonHarvIds.length > 0) {
          if (!this._dispatch('move', { unitIds: nonHarvIds, wx: world.wx, wz: world.wz, attackMove: false, queue })) {
            sim.issueMove?.(nonHarvIds, world.wx, world.wz, { attackMove: false, queue });
          }
        }
        this._pushMarker((crystalTile.tx + 0.5) * TILE_SIZE, (crystalTile.tz + 0.5) * TILE_SIZE, 'harvest');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
        return;
      }
    }

    // 3a. Check Scrap Field if Salvager is selected -> Salvage (Shift queues gather)
    const salvagerIds = selectedUnits
      .filter((u) => u.type === 'salvager' || u.isSalvager || (UNITS as Record<string, UnitDef>)[u.type]?.isSalvager)
      .map((u) => u.id);
    if (salvagerIds.length > 0) {
      const scrapField = this._findScrapFieldNearWorld(sim, world.wx, world.wz, playerTeam);
      if (scrapField) {
        if (
          !this._dispatch('salvage', {
            unitIds: salvagerIds,
            scrapFieldId: scrapField.id,
            x: scrapField.x,
            z: scrapField.z,
            queue,
          })
        ) {
          if (typeof sim.issueSalvage === 'function') {
            sim.issueSalvage(salvagerIds, scrapField.id, null, { queue });
          } else {
            sim.issueMove?.(salvagerIds, scrapField.x, scrapField.z, { queue });
          }
        }
        const otherIds = selectedUnits
          .filter(
            (u) => u.type !== 'salvager' && !u.isSalvager && !(UNITS as Record<string, UnitDef>)[u.type]?.isSalvager
          )
          .map((u) => u.id);
        if (otherIds.length > 0) {
          if (!this._dispatch('move', { unitIds: otherIds, wx: world.wx, wz: world.wz, attackMove: false, queue })) {
            sim.issueMove?.(otherIds, world.wx, world.wz, { attackMove: false, queue });
          }
        }
        this._pushMarker(scrapField.x, scrapField.z, 'harvest');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
        return;
      }
    }

    // 3b. Force-fire demolish intact destructible city building (skip when Shift-queuing ground waypoints unless Ctrl is held)
    if (!queue || e.ctrlKey) {
      const combatIds = this._getSelectedCombatUnitIds(sim);
      if (this._tryIssueAttackPropAtWorld(sim, combatIds, world.wx, world.wz)) {
        return;
      }
    }

    // 4. Default ground move (Shift+Right-Click queues waypoints)
    if (selectedUnits.every((u) => u.type === 'dropship' && !inDropshipRange(u, world.wx, world.wz))) {
      this._flightRangeError();
      return;
    }
    const hasMovableUnit = selectedUnits.some(
      (u) => !(u.anchored || (u as { anchorTarget?: boolean }).anchorTarget === true)
    );
    if (!hasMovableUnit) {
      this.audio?.playClick?.();
      return;
    }
    const unitIds = selectedUnits.map((u) => u.id);
    const attackMove = Boolean(e.ctrlKey);
    if (!this._dispatch('move', { unitIds, wx: world.wx, wz: world.wz, attackMove, queue })) {
      sim.issueMove?.(unitIds, world.wx, world.wz, { attackMove, queue });
    }
    this._pushMarker(world.wx, world.wz, attackMove ? 'attack' : queue ? 'patrol' : 'move');
    this._playAudioOrClick('playOrder', attackMove ? 'attack' : 'move', this._getLocalFaction(sim));
  }

  private _orderTarget(
    enemy: InputUnitLike | InputBuildingLike | SimRepairDrone | null,
    enemyBuilding: InputBuildingLike | null,
    selectedUnits: InputUnitLike[],
    queue: boolean,
    sim: InputSimLike,
    engIds: number[],
    enemyUnit: InputUnitLike | SimRepairDrone | null,
    playerTeam: number
  ): boolean {
    if (enemy) {
      if (enemyBuilding?._isFogGhost) {
        const gx = enemyBuilding.x ?? enemyBuilding.wx ?? 0;
        const gz = enemyBuilding.z ?? enemyBuilding.wz ?? 0;
        const combatIds = selectedUnits
          .filter((u) => {
            const weapon = u.weapon ?? UNITS[u.type]?.weapon;
            return weapon && canAttackLayer(weapon, false);
          })
          .map((u) => u.id);
        if (combatIds.length > 0) {
          if (!this._dispatch('move', { unitIds: combatIds, wx: gx, wz: gz, attackMove: true, queue })) {
            sim.issueMove?.(combatIds, gx, gz, { attackMove: true, queue });
          }
        }
        if (engIds.length > 0) {
          const engMoveIds = engIds.filter((id) => !combatIds.includes(id));
          if (engMoveIds.length > 0) {
            if (!this._dispatch('move', { unitIds: engMoveIds, wx: gx, wz: gz, attackMove: false, queue })) {
              sim.issueMove?.(engMoveIds, gx, gz, { attackMove: false, queue });
            }
          }
        }
        if (combatIds.length === 0 && engIds.length === 0) {
          this._playAudioOrClick('playError');
          return true;
        }
        this._pushMarker(gx, gz, 'attack');
        this._playAudioOrClick('playOrder', 'attack', this._getLocalFaction(sim));
        return true;
      }
      if (enemyBuilding && engIds.length > 0) {
        if (
          !this._dispatch('attackTarget', {
            unitIds: engIds,
            targetId: enemyBuilding.id,
            engineerAction: 'capture',
            queue,
          })
        ) {
          if (typeof sim.issueEngineerAction === 'function') {
            sim.issueEngineerAction(engIds, enemyBuilding.id, { queue });
          } else {
            sim.issueMove?.(engIds, enemyBuilding.x, enemyBuilding.z, {
              targetId: enemyBuilding.id,
              engineerAction: 'capture',
              queue,
            });
          }
        }
      }
      const combatIds = selectedUnits
        .filter((u) => {
          const weapon = u.weapon ?? UNITS[u.type]?.weapon;
          return weapon && canAttackLayer(weapon, enemyUnit?.flying);
        })
        .map((u) => u.id);
      if (combatIds.length > 0) {
        if (!this._dispatch('attackTarget', { unitIds: combatIds, targetId: enemy.id, queue })) {
          sim.issueAttack?.(combatIds, enemy.id, { queue });
        }
      } else if (!enemyBuilding || engIds.length === 0) {
        this._playAudioOrClick('playError');
        return true;
      }
      this._pushMarker(enemy.x, enemy.z, 'attack');
      this._playAudioOrClick('playOrder', 'attack', this._getLocalFaction(sim));
      return true;
    }

    // Right-clicking an own carrier transfers control to it as the squad boards.
    if (selectedUnits.some((u) => u.category === 'droid')) {
      const ship = this._pickUnitAtScreen(
        sim,
        this.pointerClientX,
        this.pointerClientY,
        (u) => u.team === playerTeam && u.type === 'dropship'
      );
      if (ship) {
        const unitIds = selectedUnits.filter((u) => canBoardDropship(u, ship)).map((u) => u.id);
        const order = { unitIds, dropshipId: ship.id };
        if (
          !unitIds.length ||
          !(this._dispatch('loadDropship', order) || sim.executeNetCommand?.(playerTeam, 'loadDropship', order))
        ) {
          this._playAudioOrClick('playError');
          return true;
        }
        this.uiState.selectedIds = [ship.id];
        this._pushMarker(ship.x, ship.z, 'rally');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
        return true;
      }
    }

    // 1b. Check friendly damaged building if Sapper Droid (engineer) is selected -> Engineer Repair
    if (engIds.length > 0) {
      const damagedAllyB = this._pickBuildingAtScreen(
        sim,
        this.pointerClientX,
        this.pointerClientY,
        (b) =>
          b.team === playerTeam && b.hp < (b.maxHp || (BUILDINGS as Record<string, BuildingDef>)[b.type]?.hp || b.hp)
      );
      if (damagedAllyB) {
        if (
          !this._dispatch('attackTarget', {
            unitIds: engIds,
            targetId: damagedAllyB.id,
            engineerAction: 'repair',
            queue,
          })
        ) {
          if (typeof sim.issueEngineerAction === 'function') {
            sim.issueEngineerAction(engIds, damagedAllyB.id, { queue });
          } else {
            sim.issueMove?.(engIds, damagedAllyB.x, damagedAllyB.z, {
              targetId: damagedAllyB.id,
              engineerAction: 'repair',
              queue,
            });
          }
        }
        this._pushMarker(damagedAllyB.x ?? 0, damagedAllyB.z ?? 0, 'harvest');
        this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
        return true;
      }
    }
    return false;
  }

  _findScrapFieldNearWorld(sim: InputSimLike, wx: number, wz: number, team: number) {
    if (!Array.isArray(sim.scrapFields)) return null;
    return (
      sim.scrapFields.find((sf) => {
        if (!sf || !this._isWorldExplored(sim, sf.x, sf.z)) return false;
        const mem = getRememberedScrapField(sim, sf, team, false);
        return (
          !mem.depleted &&
          mem.amount > 0 &&
          Math.hypot(sf.x - wx, sf.z - wz) <= (sf.hulkPieceId != null ? 4 : sf.radius || 2.8) + 1.5
        );
      }) ?? null
    );
  }

  _resolveFogTileAtWorld(sim: InputSimLike, wx: number, wz: number) {
    const localTeam = this._getLocalTeam(sim);
    if (localTeam < 0) return null;
    const fog = sim.getTeamFog?.(localTeam) ?? sim.fog;
    if (!fog) return null;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    return { fog, tx, tz };
  }

  _isWorldExplored(sim: InputSimLike, wx: number, wz: number): boolean {
    const res = this._resolveFogTileAtWorld(sim, wx, wz);
    if (!res) return true;
    const { fog, tx, tz } = res;
    if (typeof fog.isWorldExplored === 'function') return fog.isWorldExplored(wx, wz);
    if (typeof fog.isExplored === 'function') return fog.isExplored(tx, tz);
    if (fog.grid) return (fog.grid[tz * MAP_SIZE + tx] ?? 0) >= 1;
    return true;
  }

  _isWorldVisible(sim: InputSimLike, wx: number, wz: number): boolean {
    const res = this._resolveFogTileAtWorld(sim, wx, wz);
    if (!res) return true;
    const { fog, tx, tz } = res;
    if (fog.grid) return (fog.grid[tz * MAP_SIZE + tx] ?? 0) >= 2;
    return this._isWorldExplored(sim, wx, wz);
  }

  _findCrystalNearWorld(sim: InputSimLike, wx: number, wz: number): { tx: number; tz: number } | null {
    const amt = sim.crystalSim?.amount || sim.crystals?.amount || sim.crystalAmount;
    if (!amt) return null;
    const baseTx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const baseTz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    let best: { tx: number; tz: number } | null = null;
    let bestD = Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) continue;
        if (!this._isWorldExplored(sim, (tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE)) continue;
        if (amt[tz * MAP_SIZE + tx] > 0) {
          const d = Math.hypot((tx + 0.5) * TILE_SIZE - wx, (tz + 0.5) * TILE_SIZE - wz);
          if (d < bestD) {
            bestD = d;
            best = { tx, tz };
          }
        }
      }
    }
    return best;
  }

  /** Hit-test the actual flyer, never its shadow or the end of the repair beam. */
  _pickHostileDrone(sim: InputSimLike, isEnemy: (team: number) => boolean): SimRepairDrone | null {
    if (!sim.repairDrones?.length || !this.camera?.viewProj) return null;
    const { width, height } = this._getCanvasRect();
    let closest: SimRepairDrone | null = null;
    let radius = clamp(
      (15 * CAMERA_DEFAULTS.defaultHeight) /
        Math.max(12, this.camera.height || this.camera.distance || CAMERA_DEFAULTS.defaultHeight),
      9,
      28
    );
    for (const d of sim.repairDrones) {
      if (d.ownerUnitId == null || d.hp <= 0 || !isEnemy(d.team) || !this._isWorldVisible(sim, d.x, d.z)) continue;
      const p = projectToScreen(d.x, d.y, d.z, this.camera.viewProj, width, height);
      if (!p?.visible) continue;
      const dist = Math.hypot(p.x - this.pointerClientX, p.y - this.pointerClientY);
      if (dist < radius) {
        radius = dist;
        closest = d;
      }
    }
    return closest;
  }

  _pickUnitAtScreen(
    sim: InputSimLike,
    sx: number,
    sy: number,
    filterFn: ((u: InputUnitLike) => boolean) | null = null
  ): InputUnitLike | null {
    if (!this.camera.viewProj) return null;
    const pickRect = this._getCanvasRect();
    const w = pickRect.width || 1;
    const h = pickRect.height || 1;
    let best: InputUnitLike | null = null;
    let bestScore = Infinity;

    const localTeam = this._getLocalTeam(sim);
    const visSim = sim as unknown as VisibilitySimLike;
    const world = this.screenToWorld(sx, sy);
    const zoomScale = this._pickZoomScale();
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0) continue;
      if (filterFn && !filterFn(u)) continue;
      const isHostile =
        localTeam >= 0 &&
        (typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(localTeam, u.team) : u.team !== localTeam);
      const ux = u.x ?? u.wx ?? 0;
      const uz = u.z ?? u.wz ?? 0;
      if (isHostile) {
        if (!this._isWorldVisible(sim, ux, uz)) continue;
        if (isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, false)) continue;
      }
      const def = (UNITS as Record<string, UnitDef | undefined>)[u.type];
      const isFlying = Boolean(def?.flying);
      const uRad =
        def?.radius ??
        (u.type === 'harvester' || u.type === 'siege' || u.type === 'tank' || u.type === 'gunship' ? 0.92 : 0.45);
      const hitR = clamp(Math.round((16 + uRad * 14) * zoomScale), 22, 46);
      const uy = u.y ?? u.wy ?? 0;
      const scrLo = projectToScreen(ux, uy + (isFlying ? 0.27 : 0.55), uz, this.camera.viewProj, w, h);
      const scrHi = projectToScreen(ux, uy + (isFlying ? 0.54 : 1.35), uz, this.camera.viewProj, w, h);
      let dist = Infinity;
      if (scrLo && scrLo.visible) dist = Math.min(dist, Math.hypot(scrLo.x - sx, scrLo.y - sy));
      if (scrHi && scrHi.visible) dist = Math.min(dist, Math.hypot(scrHi.x - sx, scrHi.y - sy));
      let matched = dist <= hitR;
      if (!matched && !isFlying && world) {
        const wd = Math.hypot(world.wx - ux, world.wz - uz);
        const worldHitR = Math.max(uRad * 1.45, 1.05);
        if (wd <= worldHitR) {
          matched = true;
          dist = Math.min(dist, wd * 10);
        }
      }
      if (matched && dist < bestScore) {
        bestScore = dist;
        best = u;
      }
    }
    return best;
  }

  _pickBuildingAtScreen(
    sim: InputSimLike,
    sx: number,
    sy: number,
    teamOrFilter: number | ((b: InputBuildingLike) => boolean) | null = null
  ): InputBuildingLike | null {
    const filterFn =
      typeof teamOrFilter === 'function'
        ? teamOrFilter
        : typeof teamOrFilter === 'number'
          ? (b: InputBuildingLike) => b.team === teamOrFilter
          : null;

    const world = this.screenToWorld(sx, sy);
    const bPickRect = this._getCanvasRect();
    const w = bPickRect.width || 1;
    const h = bPickRect.height || 1;

    let best: InputBuildingLike | null = null;
    let bestDist = Infinity;

    const testCandidate = (b: InputBuildingLike): void => {
      const bw = (b.w ?? 2) * TILE_SIZE * 0.52;
      const bh = (b.h ?? 2) * TILE_SIZE * 0.52;
      const bx = b.x ?? b.wx ?? 0;
      const bz = b.z ?? b.wz ?? 0;
      const baseY = b.y ?? 0;

      const footprintHit = Boolean(world && Math.abs(world.wx - bx) <= bw && Math.abs(world.wz - bz) <= bh);
      if (this.camera.viewProj) {
        const approxH = Math.max(2.2, Math.min(5.2, Math.max(b.w ?? 2, b.h ?? 2) * 1.15));
        let minSX = Infinity;
        let maxSX = -Infinity;
        let minSY = Infinity;
        let maxSY = -Infinity;
        let anyVis = false;
        for (let yi = 0; yi < 2; yi++) {
          const cy = yi === 0 ? baseY : baseY + approxH;
          for (let xi = -1; xi <= 1; xi += 2) {
            for (let zi = -1; zi <= 1; zi += 2) {
              const c = projectToScreen(bx + xi * bw, cy, bz + zi * bh, this.camera.viewProj, w, h);
              if (c && c.visible) {
                anyVis = true;
                if (c.x < minSX) minSX = c.x;
                if (c.x > maxSX) maxSX = c.x;
                if (c.y < minSY) minSY = c.y;
                if (c.y > maxSY) maxSY = c.y;
              }
            }
          }
        }
        const centerScr = projectToScreen(bx, baseY + approxH * 0.45, bz, this.camera.viewProj, w, h);
        const centerDist = centerScr && centerScr.visible ? Math.hypot(centerScr.x - sx, centerScr.y - sy) : Infinity;
        const boxPad = 6;
        const boxHit =
          anyVis && sx >= minSX - boxPad && sx <= maxSX + boxPad && sy >= minSY - boxPad && sy <= maxSY + boxPad;
        const hitR = Math.max(26, (b.w ?? 2) * 15);
        if (footprintHit || boxHit || centerDist <= hitR) {
          const score = (footprintHit ? 0 : 12) + (Number.isFinite(centerDist) ? centerDist : 0);
          if (score < bestDist) {
            bestDist = score;
            best = b;
          }
        }
      } else if (footprintHit) {
        const wd = Math.hypot(world!.wx - bx, world!.wz - bz);
        if (wd < bestDist) {
          bestDist = wd;
          best = b;
        }
      }
    };

    const localTeam = this._getLocalTeam(sim);
    const ignoreFog = Boolean(this.uiState?.ignoreFog) || localTeam < 0;
    const fogObj = !ignoreFog && localTeam >= 0 ? (sim.getTeamFog?.(localTeam) ?? sim.fog) : null;
    const visSim = sim as unknown as VisibilitySimLike;
    let liveHostileIds: Set<number> | null = null;
    for (const b of sim.buildings || []) {
      if (!b || b.dead || b.hp <= 0) continue;
      if (filterFn && !filterFn(b)) continue;
      const isHostile =
        localTeam >= 0 &&
        (typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(localTeam, b.team) : b.team !== localTeam);
      if (isHostile && !ignoreFog) {
        if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, false)) {
          continue;
        }
        if (fogObj && !buildingFootprintVisible(fogObj, b)) {
          continue;
        }
        if (typeof b.id === 'number') (liveHostileIds ??= new Set()).add(b.id);
      }
      testCandidate(b);
    }

    if (!ignoreFog && localTeam >= 0 && fogObj) {
      const ghosts = getRememberedEnemyBuildings(sim, localTeam, fogObj);
      for (let i = 0; i < ghosts.length; i++) {
        const g = ghosts[i];
        if (liveHostileIds?.has(g.id)) continue;
        const ghostCandidate = {
          id: g.id,
          kind: 'building',
          team: g.team,
          type: g.type,
          tx: g.tx,
          tz: g.tz,
          w: g.w,
          h: g.h,
          x: g.x,
          y: g.y,
          z: g.z,
          hp: 1,
          maxHp: 1,
          buildProgress: g.buildProgress,
          yardTier: g.yardTier,
          wallTier: g.wallTier,
          wallMask: g.wallMask,
          gateOpen: g.gateOpen,
          wonderStage: g.wonderStage,
          _isFogGhost: true,
        } as InputBuildingLike;
        if (filterFn && !filterFn(ghostCandidate)) continue;
        testCandidate(ghostCandidate);
      }
    }
    return best;
  }

  hasCombatSelection(sim: InputSimLike | null | undefined = this.getSim()): boolean {
    if (!sim) return false;
    return this._getSelectedFriendlyUnits(sim).some((u) => {
      const def = (UNITS as Record<string, UnitDef>)[u.type];
      return def ? Boolean(def.weapon) : u.type !== 'harvester';
    });
  }

  _getSelectedFriendlyUnits(sim: InputSimLike): InputUnitLike[] {
    const playerTeam = this._getLocalTeam(sim);
    const set = new Set(this.uiState.selectedIds);
    return (sim.units || []).filter((u) => u && !u.dead && u.hp > 0 && u.team === playerTeam && set.has(u.id));
  }

  _getSelectedFriendlyUnitIds(sim: InputSimLike): number[] {
    return this._getSelectedFriendlyUnits(sim).map((u) => u.id);
  }

  _getSelectedFriendlyBuildings(sim: InputSimLike): InputBuildingLike[] {
    const playerTeam = this._getLocalTeam(sim);
    const set = new Set(this.uiState.selectedIds);
    return (sim.buildings || []).filter((b) => b && !b.dead && b.hp > 0 && b.team === playerTeam && set.has(b.id));
  }

  _getSelectedFriendlyBuildingIds(sim: InputSimLike): number[] {
    return this._getSelectedFriendlyBuildings(sim).map((b) => b.id);
  }

  _applyLocalRallyPoints(sim: InputSimLike, buildingIds: number[], wx: number, wz: number): void {
    const idSet = new Set(buildingIds);
    for (const b of sim.buildings || []) {
      if (b && idSet.has(b.id) && (BUILDINGS as Record<string, BuildingDef>)[b.type]?.trains) {
        b.rallyPoint = { x: wx, z: wz };
      }
    }
  }

  _setRally(sim: InputSimLike, buildingIds: number[], wx: number, wz: number): void {
    if (this.readOnly) return;
    if (this._dispatch('setRally', { buildingIds, wx, wz })) {
      this._applyLocalRallyPoints(sim, buildingIds, wx, wz);
      return;
    }
    if (typeof sim.setRallyPoint === 'function') {
      for (const bId of buildingIds) {
        sim.setRallyPoint(bId, wx, wz);
      }
      return;
    }
    this._applyLocalRallyPoints(sim, buildingIds, wx, wz);
  }

  _pushMarker(wx: number, wz: number, kind: string): void {
    const sim = this.getSim();
    const wy = sim?.map?.getHeightAtWorld?.(wx, wz) ?? 0.2;
    this.uiState.orderMarkers.push({
      wx,
      wy: wy + 0.15,
      wz,
      kind,
      bornAt: performance.now() * 0.001,
    });
  }

  private _deletePanCode(code: string): void {
    this.keysDown.delete(code);
    this._panKeyRepeated.delete(code);
    this._panKeySoloSinceDown.delete(code);
    this._lastPanKeyEventAt.delete(code);
    this._framesSincePanKeyEvent.delete(code);
  }

  _onKeyDown(e: KeyboardEvent): void {
    // macOS swallows letter keyup events while Meta/Cmd or Alt/Option (dead keys) is held
    if (META_CODES.has(e.code) || e.metaKey || ALT_CODES.has(e.code) || e.altKey || isComposingOrDeadKey(e)) {
      this.keysDown.clear();
      this._clearHeldPanKeys();
      if (META_CODES.has(e.code)) return;
    }
    if (this._isBlocked()) {
      this.keysDown.clear();
      this._clearHeldPanKeys();
      this.releaseLocks();
      return;
    }
    if (isTextInputElement(e.target) || this._isTextInputFocused()) {
      this.keysDown.clear();
      this._clearHeldPanKeys();
      this.releaseLocks();
      return;
    }

    // Pressing Ctrl while WASD is already held (e.g. Ctrl+1..9 squad bind or macOS Ctrl+Click)
    // swallows subsequent letter keyups in Chromium/WebKit — clear held pan keys immediately.
    if (CTRL_CODES.has(e.code) || e.ctrlKey) {
      this._clearHeldPanKeys();
    }

    const hasModifier = Boolean(e.metaKey || e.ctrlKey || e.altKey);
    if (this.nativeRtsControls) {
      const inFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenElement);
      if (
        e.code === 'Escape' ||
        (inFullscreen &&
          (e.code === 'Tab' ||
            e.code === 'KeyT' ||
            e.code === 'KeyN' ||
            ((e.ctrlKey || e.metaKey) && (e.code === 'KeyW' || e.code === 'KeyR'))))
      ) {
        e.preventDefault?.();
      }
    }

    if (!hasModifier) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      // Any new non-repeat key press interrupts OS key-repeat on previously held pan keys
      for (const heldPan of [...this._panKeySoloSinceDown]) {
        if (heldPan !== e.code) {
          this._panKeySoloSinceDown.delete(heldPan);
        }
      }
      if (this._panCodes.has(e.code)) {
        e.preventDefault?.();
        if (!this.isPointerLocked()) {
          this._edgeScrollSuppressedByKeys = true;
          const rect = this._getCanvasRect();
          this._edgeSuppressX = rect.left + this.pointerClientX;
          this._edgeSuppressY = rect.top + this.pointerClientY;
        }
        const wasDown = this.keysDown.has(e.code);
        if (!wasDown) {
          this._panKeySoloSinceDown.add(e.code);
          this._panKeyRepeated.delete(e.code);
        } else if (e.repeat) {
          this._panKeyRepeated.add(e.code);
        }
        this._lastPanKeyEventAt.set(e.code, now);
        this._framesSincePanKeyEvent.set(e.code, 0);
      }
      this.keysDown.add(e.code);
    }

    const sim = this.getSim();
    if (!sim) return;

    // Control groups 1..9 (Ctrl assign, Shift add, Alt steal/exclusive, bare select/double-tap center)
    if (e.code >= 'Digit1' && e.code <= 'Digit9') {
      const num = Number(e.code.slice(-1));
      if (e.altKey) {
        e.preventDefault?.();
        this._stealGroup(sim, num);
      } else if (e.ctrlKey || e.metaKey) {
        e.preventDefault?.();
        this._assignGroup(sim, num);
      } else if (e.shiftKey) {
        e.preventDefault?.();
        this._addToGroup(sim, num);
      } else {
        this._recallGroup(sim, num);
      }
      return;
    }

    // F1..F4 camera bookmarks (Ctrl+F1..F4 save, F1..F4 jump; unset F1/F2 fall back to Help/Army)
    const bmIdx = (CAMERA_BOOKMARK_CODES as readonly string[]).indexOf(e.code);
    if (bmIdx >= 0) {
      const slot = bmIdx + 1;
      if (this.nativeRtsControls && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault?.();
        this.saveCameraBookmark(slot);
        return;
      }
      if (!hasModifier && !e.shiftKey) {
        e.preventDefault?.();
        if (this.nativeRtsControls && this.cameraBookmarks.has(slot)) {
          this.jumpToCameraBookmark(slot);
          return;
        }
        if (slot === 1) {
          this.releaseLocks();
          this.onOpenHelp();
        } else if (slot === 2) {
          this.onSelectAllArmy();
        }
        return;
      }
    }

    // Do not trigger single-key combat/camera hotkeys during browser shortcuts (Cmd/Ctrl/Alt + key)
    if (hasModifier) return;

    if (e.code === 'Escape') {
      if (this.uiState.placement.active) {
        this._abortWallPainting();
        this.uiState.placement.active = false;
        this.uiState.placement.type = null;
        this.onModeChange();
      } else if (this.uiState.mode !== 'normal') {
        this._queuedModeOrderIssued = false;
        this._clearPropHover();
        this.uiState.mode = 'normal';
        this.onModeChange();
      } else if ((this.uiState.selectedIds?.length || 0) > 0 || this.uiState.selectedMapObject) {
        this.uiState.selectedIds = [];
        this.uiState.selectedMapObject = null;
      } else {
        this.onOpenMenu();
      }
      this._syncVirtualCursorState();
      return;
    }

    // '?' (Shift+/) opens Field Manual on laptops without standard F1
    if (e.code === 'Slash' && e.shiftKey && !hasModifier) {
      e.preventDefault?.();
      this.releaseLocks();
      this.onOpenHelp();
      return;
    }

    const action = this._codeToAction.get(e.code);
    switch (action) {
      case 'yawLeft':
        this.camera.nudgeYaw?.(-Math.PI / 9);
        break;
      case 'yawRight':
        this.camera.nudgeYaw?.(Math.PI / 9);
        break;
      case 'yawReset':
        this.camera.resetYaw?.();
        break;
      case 'siegeAnchor':
        this._tryToggleIronbloomAnchor(sim);
        break;
      case 'attackMove':
        if (this.hasCombatSelection(sim)) {
          this.uiState.mode = this.uiState.mode === 'attackMove' ? 'normal' : 'attackMove';
          if (this.uiState.mode === 'attackMove') this._updateAttackMoveHover();
          else this._clearPropHover();
          this.onModeChange();
          this._syncVirtualCursorState();
        }
        break;
      case 'stop': {
        const ids = this._getSelectedFriendlyUnitIds(sim);
        if (ids.length > 0) {
          if (!this._dispatch('stop', { unitIds: ids })) {
            sim.issueStop?.(ids);
          }
          this.audio?.playClick?.();
        }
        break;
      }
      case 'chat':
        if (this.onToggleChat) {
          e.preventDefault?.();
          this.releaseLocks();
          this.onToggleChat();
        }
        break;
      case 'homeYard':
        this.goHome(sim);
        break;
      case 'harvester':
        if (e.shiftKey) this.onJumpToSalvager();
        else this.onJumpToHarvester();
        break;
      case 'idleWorker':
        if (this.nativeRtsControls && !e.shiftKey) {
          this.cycleIdleWorker(sim);
        }
        break;
      case 'idleCombat':
        if (this.nativeRtsControls && !e.shiftKey) {
          this.cycleIdleCombatUnit(sim);
        }
        break;
      case 'selectAllArmy':
        this.onSelectAllArmy();
        break;
      case 'powerEmp':
        this.onActivatePower('emp_shockwave');
        break;
      case 'powerRecon':
        this.onActivatePower('recon_sweep');
        break;
      case 'powerCatalyst':
        this.onActivatePower('catalyst_strike');
        break;
      case 'techTree':
        this.releaseLocks();
        this.onOpenTechTree();
        break;
      case 'packFacility':
        this._tryRustbornPackOrDeploy(sim);
        break;
      case 'packDeploy':
        this.onPackOrDeploy?.();
        break;
      case 'settings':
        this.releaseLocks();
        this.onOpenSettings();
        break;
      case 'pauseAlt':
        e.preventDefault?.();
        this.onTogglePause?.();
        break;
      case 'jumpAlert':
        this._jumpToAlertOrHome(sim);
        break;
      case 'toggleDebug':
        this.uiState.showDebug = !this.uiState.showDebug;
        break;
      case 'pause':
        this.onTogglePause();
        break;
      case 'morph':
        this._tryChitinMorphHotkey(sim);
        break;
      case 'muteSfx':
        this.onToggleMute();
        break;
      case 'muteMusic':
        this.onToggleMusic();
        break;
      case 'springSleeper':
        this.onTriggerInspectorAction?.('sleeper-spring');
        break;
      case 'compoundLockdown':
        this.onTriggerInspectorAction?.('compound-lockdown');
        break;
      case 'advanceWonder':
        this.onTriggerInspectorAction?.('advance-wonder');
        break;
      case 'sabotageFactory':
        this.onTriggerInspectorAction?.('sabotage-factory');
        break;
      default:
        break;
    }
  }

  private _getSelectedOwnUnitsForFaction(
    sim: InputSimLike,
    factionId: string
  ): { playerTeam: number; units: UnitState[] } | null {
    if (this.readOnly || this._getLocalFaction(sim) !== factionId) return null;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const idSet = new Set(this.uiState.selectedIds || []);
    if (idSet.size === 0) return null;
    const units = (sim.units || []).filter((u) => u && u.hp > 0 && u.team === playerTeam && idSet.has(u.id));
    return units.length > 0 ? { playerTeam, units } : null;
  }

  private _tryHarpoonEnemyVehicleAtPointer(sim: InputSimLike, playerTeam: number, towIds: number[]): boolean {
    if (towIds.length === 0) return false;
    const isEnemy = (t: number): boolean =>
      typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(playerTeam, t) : t !== playerTeam;
    const target = this._pickUnitAtScreen(
      sim,
      this.pointerClientX,
      this.pointerClientY,
      (u) =>
        isEnemy(u.team) &&
        !u.flying &&
        (u.category === 'vehicle' || (UNITS as Record<string, UnitDef>)[u.type]?.category === 'vehicle')
    );
    if (!target) return false;
    const payload = { unitIds: towIds, targetId: target.id };
    if (!this._dispatch('harpoonTarget', payload)) {
      sim.executeNetCommand?.(playerTeam, 'harpoonTarget', payload);
    }
    this._pushMarker(target.x ?? 0, target.z ?? 0, 'attack');
    this._playAudioOrClick('playOrder', 'move', this._getLocalFaction(sim));
    return true;
  }

  private _tryToggleIronbloomAnchor(sim: InputSimLike): boolean {
    const sel = this._getSelectedOwnUnitsForFaction(sim, 'ironbloom');
    if (!sel) return false;
    const siegeUnits = sel.units.filter((u) => u.type === 'siege');
    if (siegeUnits.length === 0) return false;
    const payload = { unitIds: siegeUnits.map((u) => u.id) };
    if (!this._dispatch('toggleAnchor', payload)) {
      sim.executeNetCommand?.(sel.playerTeam, 'toggleAnchor', payload);
    }
    this.audio?.playClick?.();
    return true;
  }

  private _tryChitinMorphHotkey(sim: InputSimLike): boolean {
    const sel = this._getSelectedOwnUnitsForFaction(sim, 'chitin');
    if (!sel) return false;
    const { playerTeam, units: ownUnits } = sel;
    const morphDroids = ownUnits.filter(
      (u) => u.type === 'droid' && !((u as { morphProgress?: number }).morphProgress! > 0)
    );
    const morphTanks = ownUnits.filter(
      (u) => u.type === 'tank' && !((u as { morphProgress?: number }).morphProgress! > 0)
    );
    let morphType: 'purge' | 'siege' | 'railgun' | null = null;
    let morphIds: number[] = [];
    if (morphDroids.length > 0 && morphDroids.length === ownUnits.length) {
      morphType = 'purge';
      morphIds = morphDroids.map((u) => u.id);
    } else if (morphTanks.length > 0 && morphTanks.length === ownUnits.length) {
      const hasTech = Boolean(
        (sim.buildings || []).some(
          (b) =>
            b &&
            b.team === playerTeam &&
            b.type === 'tech' &&
            b.hp > 0 &&
            (b.buildProgress === undefined || b.buildProgress >= 1)
        )
      );
      morphType = hasTech ? 'railgun' : 'siege';
      morphIds = morphTanks.map((u) => u.id);
    }
    if (!morphType || morphIds.length === 0) return false;
    const payload = { unitIds: morphIds, morphType };
    if (!this._dispatch('morphUnit', payload)) {
      sim.executeNetCommand?.(playerTeam, 'morphUnit', payload);
    }
    this.audio?.playClick?.();
    return true;
  }

  private _tryRustbornPackOrDeploy(sim: InputSimLike): boolean {
    if (this.readOnly || this._getLocalFaction(sim) !== 'rustborn') return false;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const idSet = new Set(this.uiState.selectedIds || []);
    if (idSet.size === 0) return false;

    const packableBld = (sim.buildings || []).find(
      (b) =>
        b &&
        b.hp > 0 &&
        b.team === playerTeam &&
        idSet.has(b.id) &&
        (b.type === 'factory' || b.type === 'droidbay') &&
        (b.buildProgress === undefined || b.buildProgress >= 1) &&
        !(b as { packing?: boolean }).packing
    );
    if (packableBld) {
      const payload = { buildingId: packableBld.id };
      if (!this._dispatch('packFacility', payload)) {
        sim.executeNetCommand?.(playerTeam, 'packFacility', payload);
      }
      this.audio?.playClick?.();
      return true;
    }

    const packedTrailer = (sim.units || []).find((u) => {
      if (!u || u.hp <= 0 || u.team !== playerTeam || !idSet.has(u.id)) return false;
      const pType = (u as { packedBuildingType?: string | null }).packedBuildingType;
      return pType === 'factory' || pType === 'droidbay';
    });
    if (packedTrailer) {
      const payload = { unitId: packedTrailer.id, unitIds: [packedTrailer.id] };
      if (!this._dispatch('deployTrailer', payload)) {
        sim.executeNetCommand?.(playerTeam, 'deployTrailer', payload);
      }
      this.audio?.playClick?.();
      return true;
    }

    return false;
  }

  private _issueHarpoonAtPointer(): void {
    const sim = this.getSim();
    if (!sim || this.readOnly) {
      this.uiState.mode = 'normal';
      this.onModeChange();
      return;
    }
    const sel = this._getSelectedOwnUnitsForFaction(sim, 'rustborn');
    if (sel) {
      const towIds = sel.units.filter((u) => u.type === 'towrig').map((u) => u.id);
      this._tryHarpoonEnemyVehicleAtPointer(sim, sel.playerTeam, towIds);
    }
    this.uiState.mode = 'normal';
    this.onModeChange();
    this._syncVirtualCursorState();
  }

  private _rebuildKeybindLookup(): void {
    this._clearHeldPanKeys();
    this._panCodes.clear();
    for (const dir of ['Left', 'Right', 'Up', 'Down'] as const) {
      this._panCodes.add('Arrow' + dir);
      this._panCodes.add(this.keybinds[`pan${dir}`]);
    }
    this._codeToAction.clear();
    for (const meta of KEYBIND_ACTION_META) {
      const code = this.keybinds[meta.id];
      if (code) {
        this._codeToAction.set(code, meta.id);
      }
    }
  }

  getKeybinds(): KeybindMap {
    return { ...this.keybinds };
  }

  setKeybinds(next: Partial<KeybindMap>, persist = true): KeybindMap {
    this.keybinds = persist
      ? saveKeybindMap({ ...this.keybinds, ...next })
      : normalizeKeybindMap({ ...this.keybinds, ...next });
    this._rebuildKeybindLookup();
    return this.getKeybinds();
  }

  setKeybind(
    action: KeybindActionId,
    code: string,
    persist = true
  ): { map: KeybindMap; swappedWith: KeybindActionId | null } {
    const res = resolveKeybindCollision(this.keybinds, action, code);
    this.keybinds = persist ? saveKeybindMap(res.map) : res.map;
    this._rebuildKeybindLookup();
    return { map: this.getKeybinds(), swappedWith: res.swappedWith };
  }

  resetKeybinds(persist = true): KeybindMap {
    this.keybinds = persist ? saveKeybindMap(DEFAULT_KEYBINDS) : { ...DEFAULT_KEYBINDS };
    this._rebuildKeybindLookup();
    return this.getKeybinds();
  }

  _assignGroup(sim: InputSimLike, num: number): void {
    const ids = this._getSelectedFriendlyUnitIds(sim);
    if (ids.length === 0) return;
    this.groups.set(num, new Set(ids));
    this._syncGroupLookup();
    this.audio?.playClick?.();
  }

  _addToGroup(sim: InputSimLike, num: number): void {
    const ids = this._getSelectedFriendlyUnitIds(sim);
    if (ids.length === 0) return;
    const set = this.groups.get(num) || new Set<number>();
    for (let i = 0; i < ids.length; i++) {
      set.add(ids[i]);
    }
    this.groups.set(num, set);
    this._syncGroupLookup();
    this.audio?.playClick?.();
  }

  _stealGroup(sim: InputSimLike, num: number): void {
    const ids = this._getSelectedFriendlyUnitIds(sim);
    if (ids.length === 0) return;
    for (const [otherNum, set] of this.groups.entries()) {
      if (otherNum === num) continue;
      for (let i = 0; i < ids.length; i++) {
        set.delete(ids[i]);
      }
      if (set.size === 0) {
        this.groups.delete(otherNum);
      }
    }
    this.groups.set(num, new Set(ids));
    this._syncGroupLookup();
    this.audio?.playClick?.();
  }

  _recallGroup(sim: InputSimLike, num: number): void {
    const set = this.groups.get(num);
    if (!set || set.size === 0) return;
    const aliveIds: number[] = [];
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    const playerTeam = this._getLocalTeam(sim);

    for (const u of sim.units || []) {
      if (u && !u.dead && u.hp > 0 && u.team === playerTeam && set.has(u.id)) {
        aliveIds.push(u.id);
        sumX += u.x ?? u.wx ?? 0;
        sumZ += u.z ?? u.wz ?? 0;
        count++;
      }
    }

    if (aliveIds.length === 0) {
      this.groups.delete(num);
      this._syncGroupLookup();
      return;
    }

    this.uiState.selectedIds = aliveIds;
    this.uiState.selectedMapObject = null;
    this.audio?.playClick?.();

    const now = performance.now();
    if (this._lastGroupTapNum === num && now - this._lastGroupTapTime < 350 && count > 0) {
      if (this.camera.jumpTo) {
        this.camera.jumpTo(sumX / count, sumZ / count);
      } else {
        this.camera.focusOn?.(sumX / count, sumZ / count);
      }
      this._lastGroupTapTime = 0;
    } else {
      this._lastGroupTapNum = num;
      this._lastGroupTapTime = now;
    }
  }

  _syncGroupLookup(): void {
    const map = new Map<number, number>();
    for (const [num, set] of this.groups.entries()) {
      for (const id of set) map.set(id, num);
    }
    this.uiState.unitToGroup = map;
  }

  saveCameraBookmark(slot: number | string): CameraBookmark | null {
    const num = Number(slot);
    if (!Number.isInteger(num) || num < 1 || num > 4 || !this.camera) return null;
    const bookmark: CameraBookmark = {
      x:
        this.camera.goalTargetX !== undefined && Number.isFinite(this.camera.goalTargetX)
          ? this.camera.goalTargetX
          : (this.camera.targetX ?? 0),
      z:
        this.camera.goalTargetZ !== undefined && Number.isFinite(this.camera.goalTargetZ)
          ? this.camera.goalTargetZ
          : (this.camera.targetZ ?? 0),
      yaw: this.camera.yaw,
      height: this.camera.height,
    };
    this.cameraBookmarks.set(num, bookmark);
    this.audio?.playClick?.();
    this.onUiNotify?.(t('uiHud.input.bookmarkSaved', { num }, 'Camera bookmark F{num} saved'));
    return { ...bookmark };
  }

  jumpToCameraBookmark(slot: number | string): boolean {
    const num = Number(slot);
    const bm = this.cameraBookmarks.get(num);
    if (!bm || !this.camera) return false;
    if (typeof this.camera.jumpTo === 'function') {
      this.camera.jumpTo(bm.x, bm.z);
    } else if (typeof this.camera.focusOn === 'function') {
      this.camera.focusOn(bm.x, bm.z);
    }
    if (typeof bm.yaw === 'number' && Number.isFinite(bm.yaw)) {
      this.camera.goalYaw = bm.yaw;
    }
    if (typeof bm.height === 'number' && Number.isFinite(bm.height)) {
      const minH = typeof this.camera.minHeight === 'number' ? this.camera.minHeight : 14;
      const maxH = typeof this.camera.maxHeight === 'number' ? this.camera.maxHeight : 80;
      this.camera.goalHeight = clamp(bm.height, minH, maxH);
    }
    this.audio?.playClick?.();
    return true;
  }

  getCameraBookmarks(): Record<number, CameraBookmark> {
    const out: Record<number, CameraBookmark> = {};
    for (const [slot, bm] of this.cameraBookmarks.entries()) {
      out[slot] = { ...bm };
    }
    return out;
  }

  clearCameraBookmarks(): void {
    this.cameraBookmarks.clear();
  }

  _isUnitIdleWorker(u: InputUnitLike | null | undefined): boolean {
    if (!u || u.dead || u.hp <= 0 || !isWorkerUnit(u)) return false;
    if (u.state === 'IDLE') return true;
    const isHarv = u.type === 'harvester';
    const isSalv =
      u.type === 'salvager' || Boolean(u.isSalvager) || Boolean((UNITS as Record<string, UnitDef>)[u.type]?.isSalvager);
    if (isHarv && u.state === 'SEEK_CRYSTAL' && !u.targetCrystal && (!u.path || u.path.length === 0)) {
      return true;
    }
    if (isSalv && u.state === 'SEEK_SCRAP' && !u.targetScrapId && (!u.path || u.path.length === 0)) {
      return true;
    }
    return false;
  }

  _isUnitIdleCombat(u: InputUnitLike | null | undefined): boolean {
    if (!u || u.dead || u.hp <= 0 || isWorkerUnit(u)) return false;
    const def = (UNITS as Record<string, UnitDef>)[u.type];
    if (u.type === 'mcv' || def?.isMcv) return false;
    const hasWeapon = def ? Boolean(def.weapon) : Boolean(u.weapon);
    if (!hasWeapon) return false;
    return u.state === 'IDLE' && !u.attackTargetId && !u.attackPropId && (!u.waypoints || u.waypoints.length === 0);
  }

  _cycleIdleUnit(
    sim: InputSimLike | null | undefined,
    predicate: (u: InputUnitLike) => boolean,
    emptyMessage: string,
    indexKey: '_idleWorkerCycleIdx' | '_idleCombatCycleIdx'
  ): InputUnitLike | null {
    if (!sim) return null;
    const playerTeam = this._getLocalTeam(sim);
    const idleUnits = (sim.units || [])
      .filter((u) => u && u.team === playerTeam && predicate(u))
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    if (idleUnits.length === 0) {
      this.onUiNotify?.(emptyMessage);
      return null;
    }
    const unit = idleUnits[this[indexKey] % idleUnits.length];
    this[indexKey] = (this[indexKey] + 1) % idleUnits.length;
    this.uiState.selectedIds = [unit.id];
    this.uiState.selectedMapObject = null;
    const wx = unit.x ?? unit.wx ?? 0;
    const wz = unit.z ?? unit.wz ?? 0;
    if (typeof this.camera.jumpTo === 'function') this.camera.jumpTo(wx, wz);
    else this.camera.focusOn?.(wx, wz);
    this.audio?.playClick?.();
    return unit;
  }

  cycleIdleWorker(sim: InputSimLike | null | undefined = this.getSim()): InputUnitLike | null {
    return this._cycleIdleUnit(
      sim,
      (u) => this._isUnitIdleWorker(u),
      t('uiHud.input.noIdleWorkers', undefined, 'No idle workers'),
      '_idleWorkerCycleIdx'
    );
  }

  cycleIdleCombatUnit(sim: InputSimLike | null | undefined = this.getSim()): InputUnitLike | null {
    return this._cycleIdleUnit(
      sim,
      (u) => this._isUnitIdleCombat(u),
      t('uiHud.input.noIdleCombat', undefined, 'No idle combat units'),
      '_idleCombatCycleIdx'
    );
  }

  /** Going home to look keeps your units selected. Going again selects the yard. */
  goHome(sim: InputSimLike | null | undefined): void {
    const { goalTargetX: fromX = NaN, goalTargetZ: fromZ = NaN } = this.camera;
    const home = this._centerOnHomeYard(sim);
    if (!home) return;
    const { goalTargetX = NaN, goalTargetZ = NaN } = this.camera;
    const wasThere = Math.hypot(goalTargetX - fromX, goalTargetZ - fromZ) < TILE_SIZE;
    if (wasThere || !this._keepsUnitsSelected()) this.uiState.selectedIds = [home.id];
  }

  _centerOnHomeYard(sim: InputSimLike | null | undefined): { id: number } | null {
    if (!sim) return null;
    const playerTeam = this._getLocalTeam(sim);
    const myBuildings = (sim.buildings || []).filter((b) => b && !b.dead && b.hp > 0 && b.team === playerTeam);
    const yard = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const mcv =
      !yard && sim.units
        ? sim.units.find(
            (u) => u && !u.dead && u.hp > 0 && u.team === playerTeam && (u.type === 'mcv' || UNITS[u.type]?.isMcv)
          )
        : null;
    const simMeta = sim as { gameMode?: string; map?: { spawns?: Array<{ tx: number; tz: number }> } };
    const gauntletLead =
      !yard && !mcv && simMeta.gameMode === 'tactical_gauntlet' && sim.units
        ? sim.units.find(
            (u) => u && !u.dead && u.hp > 0 && u.team === playerTeam && isGauntletCombatOrSpecialistUnit(u)
          )
        : null;
    const fallbackSpawn =
      simMeta.gameMode === 'tactical_gauntlet'
        ? simMeta.map?.spawns?.[0]
        : simMeta.map?.spawns?.[playerTeam] || simMeta.map?.spawns?.[0];
    const focusTarget = yard || mcv || gauntletLead;
    if (!focusTarget && !fallbackSpawn) return null;
    const wx = focusTarget
      ? (focusTarget.x ?? focusTarget.wx ?? WORLD_SIZE * 0.5)
      : (fallbackSpawn!.tx + 0.5) * TILE_SIZE;
    const wz = focusTarget
      ? (focusTarget.z ?? focusTarget.wz ?? WORLD_SIZE * 0.5)
      : (fallbackSpawn!.tz + 0.5) * TILE_SIZE;
    if (typeof this.camera.jumpTo === 'function') this.camera.jumpTo(wx, wz);
    else if (typeof this.camera.focusOn === 'function') this.camera.focusOn(wx, wz);
    return focusTarget || null;
  }

  update(dt: number): void {
    const unfocused =
      typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus();
    if (
      this._isBlocked() ||
      this._isTextInputFocused() ||
      (typeof document !== 'undefined' && document.hidden) ||
      unfocused
    ) {
      if (this._keyboardLocked || this.isPointerLocked()) {
        this.releaseLocks();
      }
      if (this.keysDown.size > 0 || this.pointerInside || this._leftDown || this._midDragging) {
        this.resetInputState();
      }
      return;
    }
    if (!this.edgeScrollEnabled && this.isPointerLocked()) {
      this.releasePointerLock();
    }

    // Self-heal any solo repeating pan key whose OS auto-repeat stream died without a keyup
    if (this._panKeyRepeated.size > 0) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      for (const code of [...this._panKeyRepeated]) {
        if (!this.keysDown.has(code)) {
          this._deletePanCode(code);
          continue;
        }
        if (!this._panKeySoloSinceDown.has(code)) continue;
        const frames = (this._framesSincePanKeyEvent.get(code) ?? 0) + 1;
        this._framesSincePanKeyEvent.set(code, frames);
        const lastAt = this._lastPanKeyEventAt.get(code) ?? now;
        if (frames >= 5 && now - lastAt > 550) {
          this._deletePanCode(code);
        }
      }
    }

    let forward = 0;
    let right = 0;
    if (this.keysDown.has(this.keybinds.panUp) || this.keysDown.has('ArrowUp')) forward += 1;
    if (this.keysDown.has(this.keybinds.panDown) || this.keysDown.has('ArrowDown')) forward -= 1;
    if (this.keysDown.has(this.keybinds.panRight) || this.keysDown.has('ArrowRight')) right += 1;
    if (this.keysDown.has(this.keybinds.panLeft) || this.keysDown.has('ArrowLeft')) right -= 1;

    const activeTag = typeof document !== 'undefined' ? document.activeElement?.tagName : '';
    const typingInField = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
    const allowEdgeScroll =
      this.edgeScrollEnabled &&
      this.pointerInside &&
      !this._leftDown &&
      !this._midDragging &&
      !typingInField &&
      (this.isPointerLocked() || !this._edgeScrollSuppressedByKeys);
    if (allowEdgeScroll) {
      const margin = 20;
      const winW = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 0;
      const winH = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 0;
      const edgeRect = this._getCanvasRect();
      const w = Math.max(winW, edgeRect.width || 1);
      const h = Math.max(winH, edgeRect.height || 1);
      if (this.pointerClientX < margin) right -= 1;
      else if (this.pointerClientX > w - margin) right += 1;
      if (this.pointerClientY < margin) forward += 1;
      else if (this.pointerClientY > h - margin) forward -= 1;
    }

    if (forward !== 0 || right !== 0) {
      const len = Math.hypot(forward, right) || 1;
      const camHeight = this.camera.height || this.camera.distance || CAMERA_DEFAULTS.defaultHeight;
      const heightScale = camHeight / CAMERA_DEFAULTS.defaultHeight;
      const panSpeed = 34 * heightScale * (this.panSpeedMult || 1.0) * dt;
      const fx = right / len;
      const fz = -forward / len;
      this._panCameraScreen(fx * panSpeed, fz * panSpeed);
    }

    if (this._leftDown) this._pinBoxToGround();

    if (this._lockedHoverDirty && this.isPointerLocked() && !this._leftDown && !this._wallPainting) {
      this._lockedHoverDirty = false;
      const rect = this._getCanvasRect();
      const overHud = this._syncLockedHudHover(rect.left + this.pointerClientX, rect.top + this.pointerClientY);
      this._pointerOverHud = overHud;
      this._lastLockedHudResult = overHud;
      this._lastLockedHudCheckAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
    if (this.uiState.placement.active) {
      this._moveHoverDirty = false;
      this._updatePlacementPreview();
    } else if (this._moveHoverDirty && this.uiState.mode === 'attackMove') {
      this._moveHoverDirty = false;
      this._updateAttackMoveHover();
    } else if (this._mapHoverActive && this.pointerInside && !this._midDragging) {
      this._refreshMapHover(performance.now());
    }
    this._syncVirtualCursorState();
  }
}
