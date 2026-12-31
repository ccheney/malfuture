import { type Mat4Like } from '../../engine/math.js';
import { UNITS } from '../config.js';
import { type SimRepairDrone } from '../simulation.js';
import { type BuildingState, type SimulationLike, type UnitDef, type UnitState } from '../types.js';
import { t } from '../../i18n/format.js';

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
export const DOUBLE_CLICK_MS = 360;

export const DOUBLE_CLICK_PX = 8;

/** How often the pointer looks again at what is under it. Units move while the mouse rests. */
export const HOVER_ORDER_MS = 80;

/** Targeting modes that share a pointer with a basic order. */
export const TARGETING_CURSORS: Record<string, CursorMode> = {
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

export function panCameraScreen(camera: InputCameraLike, sx: number, sz: number): void {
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
  targetScrapId?: unknown;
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
      'Function keys are reserved. Choose another key or press Esc to cancel.'
    );
  }
  if (!isValidBindableKeyCode(code)) {
    return t(
      'uiHud.keybind.refusal.reserved',
      undefined,
      'This key is reserved or unsupported. Choose another key or press Esc to cancel.'
    );
  }
  if (code === 'KeyV' && context.voiceCommandsOn) {
    return t(
      'uiHud.keybind.refusal.voicePtt',
      undefined,
      'V is reserved for push-to-talk while voice commands are on. Choose another key or press Esc to cancel.'
    );
  }
  if (context.observing && OBSERVER_KEY_CODES.includes(code)) {
    return t(
      'uiHud.keybind.refusal.observer',
      undefined,
      'H, [ and ] control the observer view. Choose another key or press Esc to cancel.'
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

export const META_CODES = new Set(['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);

export const ALT_CODES = new Set(['AltLeft', 'AltRight']);

export const CTRL_CODES = new Set(['ControlLeft', 'ControlRight']);

export const PAN_KEY_TO_CODE: Readonly<Record<string, string>> = Object.freeze({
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

export const CAMERA_BOOKMARK_CODES = Object.freeze(['F1', 'F2', 'F3', 'F4']);

export function isComposingOrDeadKey(e: Pick<KeyboardEvent, 'isComposing' | 'key'> & { keyCode?: number }): boolean {
  return Boolean(
    e.isComposing || e.keyCode === 229 || e.key === 'Dead' || e.key === 'Process' || e.key === 'Unidentified'
  );
}

export function isTextInputElement(el: unknown): boolean {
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

export function isWorkerUnit(u: InputUnitLike | null | undefined): boolean {
  if (!u) return false;
  const def = (UNITS as Record<string, UnitDef>)[u.type];
  return (
    u.type === 'harvester' ||
    u.type === 'salvager' ||
    Boolean(u.isSalvager) ||
    u.type === 'towrig' ||
    Boolean(def?.isTowRig) ||
    u.type === 'engineer' ||
    Boolean(u.isEngineer) ||
    Boolean(def?.isEngineer) ||
    Boolean(def?.isSalvager)
  );
}
