/**
 * Non-Blocking First-Match "Teach by Doing" FTUE Coach (`src/ui/ftueCoach.ts`).
 *
 * Strictly read-only on `sim`: never mutates simulation state, never calls `Math.random()`
 * in simulation steps, and degrades gracefully when `localStorage` / DOM are unavailable.
 * Persists completion and dismissal flags under `malfuture.ftue.v1`.
 */

import { TILE_SIZE } from '../engine/math.js';
import { BUILDINGS, UNITS, getDefName, getYardTierName } from '../game/config.js';
import { getRememberedSalvageNode } from '../game/fogMemory.js';
import { DEFAULT_KEYBINDS, formatKeyCodeLabel, normalizeKeybindMap, type KeybindMap } from '../game/input.js';
import type { FactionId } from '../game/types.js';
import { t } from '../i18n/format.js';
import { createMemoryStorage, resolveLocalStorage } from './domUtils.js';

export const FTUE_STORAGE_KEY = 'malfuture.ftue.v1';

export type FtueMilestoneId =
  | 'build_power'
  | 'build_refinery'
  | 'build_producer_train'
  | 'attack_move_or_contest'
  | 'upgrade_yard';

export interface FtueStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface FtuePersistenceState {
  version: 1;
  completed: boolean;
  dismissed: boolean;
  completedAt: number | null;
}

export interface ShouldActivateFtueOptions {
  state?: Pick<FtuePersistenceState, 'completed' | 'dismissed'> | null;
  force?: boolean;
  gameMode?: string;
  isObserver?: boolean;
  isReplay?: boolean;
  isMultiplayer?: boolean;
  isLoadedSave?: boolean;
  startPaused?: boolean;
}

export interface FtueSimBuildingLike {
  id: number;
  team: number;
  type: string;
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  hp?: number;
  dead?: boolean;
  buildProgress?: number;
  yardTier?: number;
  /** Sim field: 0..1 progress of the running Construction Yard upgrade. */
  upgradeProgress?: number;
  /** Sim field: the tier a running Construction Yard upgrade targets (0 when idle). */
  upgradingTier?: number;
}

export interface FtueSimUnitLike {
  id: number;
  team: number;
  type: string;
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  hp?: number;
  dead?: boolean;
  state?: string;
  attackMove?: boolean;
  waypoints?: ReadonlyArray<{ attackMove?: boolean }>;
}

export interface FtueSalvageNodeLike {
  id?: number;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  owner?: number;
  captureTeam?: number;
}

export interface FtueCoverFieldLike {
  id?: string;
  label?: string;
  x: number;
  z: number;
  radius?: number;
}

export interface FtueSimLike {
  tick?: number;
  localTeam?: number;
  playerTeam?: number;
  gameOver?: boolean;
  teams?: ReadonlyArray<{ faction?: string } | null | undefined>;
  buildings?: ReadonlyArray<FtueSimBuildingLike | null | undefined>;
  units?: ReadonlyArray<FtueSimUnitLike | null | undefined>;
  salvageNodes?: ReadonlyArray<FtueSalvageNodeLike | null | undefined>;
  map?: {
    spawns?: ReadonlyArray<{ tx: number; tz: number } | null | undefined>;
    coverFields?: ReadonlyArray<FtueCoverFieldLike | null | undefined>;
  } | null;
  /** The local team's fog: a FogOfWar (`grid` + `size`) or a bare square grid. Absent means no fog. */
  fog?: unknown;
}

export interface FtueBaseline {
  buildingIds: Set<number>;
  unitIds: Set<number>;
  ownedRelayIds: Set<number>;
}

export interface FtueEvaluationContext {
  baseline?: FtueBaseline | null;
  completedIds?: ReadonlySet<FtueMilestoneId> | null;
  attackMoveIssued?: boolean;
  factionId?: string | null;
  keybinds?: Partial<KeybindMap> | null;
}

export interface FtueObjectiveTarget {
  kind: 'salvage_relay' | 'cover_field';
  x: number;
  z: number;
  label: string;
  distanceTiles: number;
  attackMoveKey: string;
}

export interface FtueStepResult {
  id: FtueMilestoneId;
  index: number;
  title: string;
  hint: string;
  keyCap: string | null;
  done: boolean;
  inProgress: boolean;
}

export interface FtueEvaluationResult {
  steps: FtueStepResult[];
  completedCount: number;
  totalCount: number;
  allComplete: boolean;
  activeIndex: number;
  activeStep: FtueStepResult | null;
  target: FtueObjectiveTarget | null;
}

export interface FtueCoachSnapshot {
  active: boolean;
  visible: boolean;
  awaitingHandover: boolean;
  completed: boolean;
  dismissed: boolean;
  celebrating: boolean;
  completedCount: number;
  totalCount: number;
  activeStepId: FtueMilestoneId | null;
  target: FtueObjectiveTarget | null;
}

export interface FtueCoachControllerOptions {
  rootEl?: HTMLElement | null;
  storage?: FtueStorageLike | null;
  keybinds?: Partial<KeybindMap> | null;
  reducedMotion?: boolean;
  onFocusWorld?: ((wx: number, wz: number) => void) | null;
  onStatusChange?: ((snapshot: FtueCoachSnapshot) => void) | null;
}

export const FTUE_MILESTONE_IDS: readonly FtueMilestoneId[] = Object.freeze([
  'build_power',
  'build_refinery',
  'build_producer_train',
  'attack_move_or_contest',
  'upgrade_yard',
]);

const NON_COMBAT_UNIT_TYPES = new Set(['harvester', 'salvager', 'mcv', 'engineer', 'towrig', 'dropship']);
const PRODUCER_BUILDING_TYPES = new Set(['droidbay', 'factory', 'helipad']);
const RELAY_CAPTURE_RADIUS_WORLD = 7.5;
const DEFAULT_COVER_RADIUS_WORLD = 6.5;
const COMPLETION_AUTO_HIDE_SEC = 5.0;

const ftueMemory = createMemoryStorage();

export function clearFtueMemoryFallback(): void {
  ftueMemory.clear();
}

export function createDefaultFtueState(): FtuePersistenceState {
  return {
    version: 1,
    completed: false,
    dismissed: false,
    completedAt: null,
  };
}

function resolveStorage(explicitStorage?: FtueStorageLike | null): FtueStorageLike {
  return resolveLocalStorage(explicitStorage, ftueMemory.storage);
}

export function loadFtueState(storage?: FtueStorageLike | null): FtuePersistenceState {
  const store = resolveStorage(storage);
  try {
    const raw = store.getItem(FTUE_STORAGE_KEY);
    if (!raw) return createDefaultFtueState();
    const parsed = JSON.parse(raw) as Partial<FtuePersistenceState> | null;
    if (!parsed || typeof parsed !== 'object') return createDefaultFtueState();
    const completedAtRaw = Number(parsed.completedAt);
    return {
      version: 1,
      completed: Boolean(parsed.completed),
      dismissed: Boolean(parsed.dismissed),
      completedAt: Number.isFinite(completedAtRaw) && completedAtRaw > 0 ? completedAtRaw : null,
    };
  } catch {
    return createDefaultFtueState();
  }
}

export function saveFtueState(
  patch: Partial<FtuePersistenceState>,
  storage?: FtueStorageLike | null
): FtuePersistenceState {
  const store = resolveStorage(storage);
  const current = loadFtueState(store);
  const next: FtuePersistenceState = {
    version: 1,
    completed: patch.completed !== undefined ? Boolean(patch.completed) : current.completed,
    dismissed: patch.dismissed !== undefined ? Boolean(patch.dismissed) : current.dismissed,
    completedAt:
      patch.completedAt !== undefined
        ? patch.completedAt
        : patch.completed === true && current.completedAt == null
          ? Date.now()
          : current.completedAt,
  };
  const serialized = JSON.stringify(next);
  try {
    store.setItem(FTUE_STORAGE_KEY, serialized);
  } catch {
    try {
      ftueMemory.storage.setItem(FTUE_STORAGE_KEY, serialized);
    } catch {
      // No-op
    }
  }
  return next;
}

export function resetFtueState(storage?: FtueStorageLike | null): FtuePersistenceState {
  return saveFtueState(createDefaultFtueState(), storage);
}

export function isFirstTimeFtuePlayer(storage?: FtueStorageLike | null): boolean {
  const st = loadFtueState(storage);
  return !st.completed && !st.dismissed;
}

export function shouldActivateFtue(opts: ShouldActivateFtueOptions = {}): boolean {
  if (
    opts.gameMode === 'tactical_gauntlet' ||
    opts.isObserver ||
    opts.isReplay ||
    opts.isMultiplayer ||
    opts.isLoadedSave ||
    opts.startPaused
  ) {
    return false;
  }
  if (opts.force) return true;
  const st = opts.state ?? loadFtueState();
  return !st.completed && !st.dismissed;
}

function isEntityAlive(e: { dead?: boolean; hp?: number } | null | undefined): boolean {
  return Boolean(e && !e.dead && (e.hp === undefined || e.hp > 0));
}

function isBuildingComplete(b: FtueSimBuildingLike | null | undefined): boolean {
  return Boolean(b && isEntityAlive(b) && (b.buildProgress === undefined || b.buildProgress >= 1));
}

export function isFtueProducerBuilding(type: string | null | undefined): boolean {
  if (!type) return false;
  if (PRODUCER_BUILDING_TYPES.has(type)) return true;
  const def = BUILDINGS[type];
  return Boolean(def && (def.uiCategory === 'production' || def.trains));
}

export function isFtueCombatUnit(type: string | null | undefined): boolean {
  if (!type || NON_COMBAT_UNIT_TYPES.has(type)) return false;
  const def = UNITS[type];
  return Boolean(def && def.weapon);
}

function entityX(e: { x?: number; wx?: number; tx?: number }): number {
  if (typeof e.wx === 'number' && Number.isFinite(e.wx)) return e.wx;
  if (typeof e.x === 'number' && Number.isFinite(e.x)) return e.x;
  if (typeof e.tx === 'number' && Number.isFinite(e.tx)) return (e.tx + 0.5) * TILE_SIZE;
  return 0;
}

function entityZ(e: { z?: number; wz?: number; tz?: number }): number {
  if (typeof e.wz === 'number' && Number.isFinite(e.wz)) return e.wz;
  if (typeof e.z === 'number' && Number.isFinite(e.z)) return e.z;
  if (typeof e.tz === 'number' && Number.isFinite(e.tz)) return (e.tz + 0.5) * TILE_SIZE;
  return 0;
}

export function captureFtueBaseline(sim: FtueSimLike | null | undefined, localTeam = 0): FtueBaseline {
  const buildingIds = new Set<number>();
  const unitIds = new Set<number>();
  const ownedRelayIds = new Set<number>();

  if (sim) {
    for (const b of sim.buildings || []) {
      if (b && isEntityAlive(b) && b.team === localTeam && typeof b.id === 'number') {
        buildingIds.add(b.id);
      }
    }
    for (const u of sim.units || []) {
      if (u && isEntityAlive(u) && u.team === localTeam && typeof u.id === 'number') {
        unitIds.add(u.id);
      }
    }
    for (const node of sim.salvageNodes || []) {
      if (node && node.owner === localTeam && typeof node.id === 'number') {
        ownedRelayIds.add(node.id);
      }
    }
  }

  return { buildingIds, unitIds, ownedRelayIds };
}

function getTeamOrigin(sim: FtueSimLike, localTeam: number): { x: number; z: number } {
  for (const b of sim.buildings || []) {
    if (b && isEntityAlive(b) && b.team === localTeam && b.type === 'yard') {
      return { x: entityX(b), z: entityZ(b) };
    }
  }
  for (const b of sim.buildings || []) {
    if (b && isEntityAlive(b) && b.team === localTeam) {
      return { x: entityX(b), z: entityZ(b) };
    }
  }
  const sp = sim.map?.spawns?.[localTeam] || sim.map?.spawns?.[0];
  if (sp) {
    return { x: (sp.tx + 0.5) * TILE_SIZE, z: (sp.tz + 0.5) * TILE_SIZE };
  }
  for (const u of sim.units || []) {
    if (u && isEntityAlive(u) && u.team === localTeam) {
      return { x: entityX(u), z: entityZ(u) };
    }
  }
  return { x: 0, z: 0 };
}

/** Resolves the sim's fog to a square grid, or null when the sim carries no fog. */
function resolveFtueFogGrid(sim: FtueSimLike): { data: ArrayLike<number>; size: number } | null {
  const fog = sim.fog as { grid?: ArrayLike<number>; size?: number } | ArrayLike<number> | null | undefined;
  if (!fog || typeof fog !== 'object') return null;
  const withGrid = fog as { grid?: ArrayLike<number>; size?: number };
  if (withGrid.grid && typeof withGrid.grid.length === 'number' && withGrid.grid.length > 0) {
    const size =
      typeof withGrid.size === 'number' && withGrid.size > 0
        ? withGrid.size
        : Math.round(Math.sqrt(withGrid.grid.length));
    return { data: withGrid.grid, size };
  }
  const flat = fog as ArrayLike<number>;
  if (typeof flat.length === 'number' && flat.length > 0) {
    return { data: flat, size: Math.round(Math.sqrt(flat.length)) };
  }
  return null;
}

/** True when the local team has explored the tile under a world point (always true without fog). */
export function isFtueWorldExplored(sim: FtueSimLike | null | undefined, wx: number, wz: number): boolean {
  if (!sim) return false;
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  const grid = resolveFtueFogGrid(sim);
  if (!grid || grid.size <= 0) return true;
  const tx = Math.min(grid.size - 1, Math.max(0, Math.floor(wx / TILE_SIZE)));
  const tz = Math.min(grid.size - 1, Math.max(0, Math.floor(wz / TILE_SIZE)));
  return (grid.data[tz * grid.size + tx] ?? 0) >= 1;
}

/**
 * Nearest Step 4 objective the local team can know about: only relays and cover fields on explored
 * tiles count, and a relay's owner is the fog-remembered one. Null when nothing explored qualifies.
 */
export function findNearestFtueObjective(
  sim: FtueSimLike | null | undefined,
  localTeam = 0,
  keybinds?: Partial<KeybindMap> | null
): FtueObjectiveTarget | null {
  if (!sim) return null;
  const origin = getTeamOrigin(sim, localTeam);
  const kb = normalizeKeybindMap(keybinds);
  const attackMoveKey = formatKeyCodeLabel(kb.attackMove || DEFAULT_KEYBINDS.attackMove);

  let bestRelay: { x: number; z: number; dist: number } | null = null;
  for (const node of sim.salvageNodes || []) {
    if (!node) continue;
    const x = entityX(node);
    const z = entityZ(node);
    if (!isFtueWorldExplored(sim, x, z)) continue;
    const remembered = getRememberedSalvageNode(sim, { ...node, x, z }, localTeam);
    if (remembered.owner === localTeam) continue;
    const dist = Math.hypot(x - origin.x, z - origin.z);
    if (!bestRelay || dist < bestRelay.dist) {
      bestRelay = { x, z, dist };
    }
  }

  let bestCover: { x: number; z: number; dist: number; label: string } | null = null;
  for (const cf of sim.map?.coverFields || []) {
    if (!cf || !isFtueWorldExplored(sim, cf.x, cf.z)) continue;
    const dist = Math.hypot(cf.x - origin.x, cf.z - origin.z);
    if (!bestCover || dist < bestCover.dist) {
      bestCover = {
        x: cf.x,
        z: cf.z,
        dist,
        label: cf.label ? cf.label.toUpperCase() : t('uiHud.ftue.coverField', undefined, 'COVER FIELD'),
      };
    }
  }

  // Prefer a nearby neutral Salvage Relay (feeds Alloy for Yard upgrade) unless Cover Field is much closer
  if (bestRelay && (!bestCover || bestRelay.dist <= bestCover.dist * 1.35)) {
    return {
      kind: 'salvage_relay',
      x: bestRelay.x,
      z: bestRelay.z,
      label: t('uiHud.ftue.salvageRelay', undefined, 'SALVAGE RELAY'),
      distanceTiles: Math.max(1, Math.round(bestRelay.dist / TILE_SIZE)),
      attackMoveKey,
    };
  }
  if (bestCover) {
    return {
      kind: 'cover_field',
      x: bestCover.x,
      z: bestCover.z,
      label: bestCover.label,
      distanceTiles: Math.max(1, Math.round(bestCover.dist / TILE_SIZE)),
      attackMoveKey,
    };
  }
  return null;
}

export function evaluateFtueMilestones(
  sim: FtueSimLike | null | undefined,
  localTeam = 0,
  context: FtueEvaluationContext = {}
): FtueEvaluationResult {
  const factionId = (context.factionId || sim?.teams?.[localTeam]?.faction || 'ironbloom') as FactionId;
  const kb = normalizeKeybindMap(context.keybinds);
  const attackMoveKey = formatKeyCodeLabel(kb.attackMove || DEFAULT_KEYBINDS.attackMove);
  const homeKey = formatKeyCodeLabel(kb.homeYard || DEFAULT_KEYBINDS.homeYard);

  const powerName = getDefName(BUILDINGS.power, factionId);
  const refineryName = getDefName(BUILDINGS.refinery, factionId);
  const harvesterName = getDefName(UNITS.harvester, factionId);
  const droidBayName = getDefName(BUILDINGS.droidbay, factionId);
  const factoryName = getDefName(BUILDINGS.factory, factionId);
  const droidUnitName = getDefName(UNITS.droid, factionId);
  const tier2YardName = getYardTierName(2, factionId);

  const buildings = (sim?.buildings || []).filter((b): b is FtueSimBuildingLike =>
    Boolean(b && isEntityAlive(b) && b.team === localTeam)
  );
  const units = (sim?.units || []).filter((u): u is FtueSimUnitLike =>
    Boolean(u && isEntityAlive(u) && u.team === localTeam)
  );

  const baseline = context.baseline ?? null;
  const stickyDone = context.completedIds ?? null;

  // 1. Build Power
  const powerComplete =
    Boolean(stickyDone?.has('build_power')) ||
    buildings.some((b) => isBuildingComplete(b) && (b.type === 'power' || b.type === 'geotap'));
  const powerBuilding =
    !powerComplete && buildings.some((b) => (b.type === 'power' || b.type === 'geotap') && (b.buildProgress ?? 1) < 1);

  // 2. Build Refinery / Deploy Harvester
  const hasNewRefinery = buildings.some(
    (b) => isBuildingComplete(b) && b.type === 'refinery' && (!baseline || !baseline.buildingIds.has(b.id))
  );
  const hasNewHarvester = units.some((u) => u.type === 'harvester' && (!baseline || !baseline.unitIds.has(u.id)));
  const refineryComplete = Boolean(stickyDone?.has('build_refinery')) || hasNewRefinery || hasNewHarvester;
  const refineryConstructing =
    !refineryComplete &&
    buildings.some(
      (b) => b.type === 'refinery' && (b.buildProgress ?? 1) < 1 && (!baseline || !baseline.buildingIds.has(b.id))
    );

  // 3. Build a producer & train combat units
  const hasCompletedProducer = buildings.some((b) => isBuildingComplete(b) && isFtueProducerBuilding(b.type));
  const producerConstructing =
    !hasCompletedProducer && buildings.some((b) => isFtueProducerBuilding(b.type) && (b.buildProgress ?? 1) < 1);
  const hasTrainedCombatUnit = units.some(
    (u) => isFtueCombatUnit(u.type) && (!baseline || !baseline.unitIds.has(u.id))
  );
  const producerTrainComplete =
    Boolean(stickyDone?.has('build_producer_train')) || (hasCompletedProducer && hasTrainedCombatUnit);

  // 4. Issue Attack-Move or contest Salvage Relay / Cover Field
  const unitHasAttackMove = units.some(
    (u) =>
      u.state === 'ATTACK_MOVE' ||
      u.attackMove === true ||
      (Array.isArray(u.waypoints) && u.waypoints.some((w) => Boolean(w?.attackMove)))
  );
  // Only armed combat units count: the sim lets any unit (a harvester, scout or engineer) start a
  // relay capture, so captureTeam and a fresh owner alone would complete the step by accident.
  const combatUnits = units.filter((u) => isFtueCombatUnit(u.type));
  const salvageNodes = sim?.salvageNodes || [];
  const relayContested = salvageNodes.some((node) => {
    if (!node) return false;
    const nx = entityX(node);
    const nz = entityZ(node);
    return combatUnits.some((u) => Math.hypot(entityX(u) - nx, entityZ(u) - nz) <= RELAY_CAPTURE_RADIUS_WORLD);
  });
  const coverFields = sim?.map?.coverFields || [];
  const coverContested = coverFields.some((cf) => {
    if (!cf) return false;
    const r = cf.radius || DEFAULT_COVER_RADIUS_WORLD;
    return combatUnits.some((u) => Math.hypot(entityX(u) - cf.x, entityZ(u) - cf.z) <= r);
  });
  const attackMoveOrContestComplete =
    Boolean(stickyDone?.has('attack_move_or_contest')) ||
    Boolean(context.attackMoveIssued) ||
    unitHasAttackMove ||
    relayContested ||
    coverContested;

  // 5. Upgrade Construction Yard (yardTier >= 2)
  const yardComplete =
    Boolean(stickyDone?.has('upgrade_yard')) || buildings.some((b) => b.type === 'yard' && (b.yardTier ?? 1) >= 2);
  const yardUpgrading =
    !yardComplete &&
    buildings.some((b) => b.type === 'yard' && ((b.upgradeProgress ?? 0) > 0 || (b.upgradingTier ?? 0) >= 2));

  const target = !attackMoveOrContestComplete ? findNearestFtueObjective(sim, localTeam, context.keybinds) : null;

  // Status lines, never instructions: a verb and a name, and empty when it would only repeat the title.
  // The key cap and the highlighted build card or yard do the showing; nothing here tells the player
  // which panel to open or which key to press.
  const steps: FtueStepResult[] = [
    {
      id: 'build_power',
      index: 0,
      title: t('uiHud.ftue.step.buildPower', { name: powerName }, `Build ${powerName}`),
      hint: powerBuilding ? t('uiHud.ftue.hint.building', { name: powerName }, `BUILDING · ${powerName}`) : '',
      keyCap: null,
      done: powerComplete,
      inProgress: Boolean(powerBuilding),
    },
    {
      id: 'build_refinery',
      index: 1,
      title: t('uiHud.ftue.step.expandRefinery', { name: refineryName }, `Expand ${refineryName}`),
      hint: refineryConstructing
        ? t('uiHud.ftue.hint.building', { name: refineryName }, `BUILDING · ${refineryName}`)
        : t(
            'uiHud.ftue.hint.buildPair',
            { first: refineryName, second: harvesterName },
            `BUILD · ${refineryName} / ${harvesterName}`
          ),
      keyCap: null,
      done: refineryComplete,
      inProgress: Boolean(refineryConstructing),
    },
    {
      id: 'build_producer_train',
      index: 2,
      title: t('uiHud.ftue.step.raiseCombat', undefined, 'Raise Combat Forces'),
      hint: hasCompletedProducer
        ? t('uiHud.ftue.hint.train', { name: droidUnitName }, `TRAIN · ${droidUnitName}`)
        : producerConstructing
          ? t(
              'uiHud.ftue.hint.buildingPair',
              { first: droidBayName, second: factoryName },
              `BUILDING · ${droidBayName} / ${factoryName}`
            )
          : t(
              'uiHud.ftue.hint.buildPair',
              { first: droidBayName, second: factoryName },
              `BUILD · ${droidBayName} / ${factoryName}`
            ),
      keyCap: null,
      done: producerTrainComplete,
      inProgress: Boolean(hasCompletedProducer || producerConstructing),
    },
    {
      id: 'attack_move_or_contest',
      index: 3,
      title: target
        ? t('uiHud.ftue.step.attackMoveTarget', { target: target.label }, `Attack-Move or Contest ${target.label}`)
        : t('uiHud.ftue.step.attackMoveSector', undefined, 'Attack-Move or Contest Sector'),
      hint: '',
      keyCap: attackMoveKey,
      done: attackMoveOrContestComplete,
      inProgress: false,
    },
    {
      id: 'upgrade_yard',
      index: 4,
      title: t('uiHud.ftue.step.upgradeYard', { name: tier2YardName }, `Upgrade to ${tier2YardName}`),
      hint: yardUpgrading
        ? t('uiHud.ftue.hint.upgrading', { name: tier2YardName }, `UPGRADING · ${tier2YardName}`)
        : '',
      keyCap: homeKey,
      done: yardComplete,
      inProgress: Boolean(yardUpgrading),
    },
  ];

  let completedCount = 0;
  let activeIndex = -1;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].done) {
      completedCount++;
    } else if (activeIndex === -1) {
      activeIndex = i;
    }
  }
  const allComplete = completedCount === steps.length;
  const activeStep = activeIndex >= 0 ? steps[activeIndex] : null;

  return {
    steps,
    completedCount,
    totalCount: steps.length,
    allComplete,
    activeIndex,
    activeStep,
    target: activeStep?.id === 'attack_move_or_contest' ? target : null,
  };
}

export class FtueCoachController {
  private _storage: FtueStorageLike | null;
  private _keybinds: KeybindMap;
  private _reducedMotion: boolean;
  private _onFocusWorld: ((wx: number, wz: number) => void) | null;
  private _onStatusChange: ((snapshot: FtueCoachSnapshot) => void) | null;

  private _rootEl: HTMLElement | null = null;
  private _ownsRootEl = false;
  private _stepBadgeEl: HTMLElement | null = null;
  private _titleEl: HTMLElement | null = null;
  private _hintEl: HTMLElement | null = null;
  private _keyCapEl: HTMLElement | null = null;
  private _focusBtnEl: HTMLButtonElement | null = null;
  private _skipBtnEl: HTMLButtonElement | null = null;
  private _pipsEl: HTMLElement | null = null;

  private _active = false;
  private _visible = false;
  private _awaitingHandover = false;
  private _celebrating = false;
  private _celebrateTimerSec = 0;
  private _attackMoveObserved = false;
  private _baseline: FtueBaseline | null = null;
  private _completedIds = new Set<FtueMilestoneId>();
  private _lastEvaluation: FtueEvaluationResult | null = null;
  private _lastEvalTick = -1;
  private _lastRenderSig = '';
  private _lastVisShow: boolean | null = null;
  private _lastVisReduced: boolean | null = null;
  private _localTeam = 0;
  private _factionId: string = 'ironbloom';

  constructor(opts: FtueCoachControllerOptions = {}) {
    this._storage = opts.storage ?? null;
    this._keybinds = normalizeKeybindMap(opts.keybinds);
    this._reducedMotion = Boolean(opts.reducedMotion);
    this._onFocusWorld = opts.onFocusWorld ?? null;
    this._onStatusChange = opts.onStatusChange ?? null;
    if (opts.rootEl) {
      this._mountInto(opts.rootEl);
    }
  }

  private _ensureDom(): void {
    if (this._rootEl || typeof document === 'undefined') return;
    const existing = document.getElementById('ftue-coach-panel');
    if (existing) {
      this._mountInto(existing);
      return;
    }
    const appEl = document.getElementById('app') || document.body;
    if (!appEl) return;
    const panel = document.createElement('aside');
    panel.id = 'ftue-coach-panel';
    panel.className = 'pl ftue-coach-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', t('uiHud.ftue.ariaPanel', undefined, 'First-Match Tactical Coach'));
    panel.setAttribute('aria-live', 'polite');
    appEl.appendChild(panel);
    this._ownsRootEl = true;
    this._mountInto(panel);
  }

  private _mountInto(el: HTMLElement): void {
    this._rootEl = el;
    el.replaceChildren();

    const head = el.ownerDocument.createElement('div');
    head.className = 'ftue-head';

    const kickerWrap = el.ownerDocument.createElement('div');
    kickerWrap.className = 'ftue-kicker-wrap';

    const kicker = el.ownerDocument.createElement('span');
    kicker.className = 'lb ftue-kicker';
    kicker.textContent = t('uiHud.ftue.kicker', undefined, 'TACTICAL COACH');

    const badge = el.ownerDocument.createElement('span');
    badge.className = 'nm ftue-step-badge';
    badge.textContent = '1 / 5';
    this._stepBadgeEl = badge;

    kickerWrap.append(kicker, badge);

    const skipBtn = el.ownerDocument.createElement('button');
    skipBtn.type = 'button';
    skipBtn.id = 'btn-ftue-skip';
    skipBtn.className = 'bt ftue-skip-btn';
    skipBtn.textContent = t('uiHud.ftue.skip', undefined, 'SKIP COACH');
    skipBtn.addEventListener('click', () => {
      if (this._celebrating) {
        this.dismissCompletion();
      } else {
        this.skip();
      }
    });
    this._skipBtnEl = skipBtn;

    head.append(kickerWrap, skipBtn);

    const body = el.ownerDocument.createElement('div');
    body.className = 'ftue-body';

    const titleRow = el.ownerDocument.createElement('div');
    titleRow.className = 'ftue-title-row';

    const titleEl = el.ownerDocument.createElement('strong');
    titleEl.className = 'ftue-title';
    this._titleEl = titleEl;

    const keyCapEl = el.ownerDocument.createElement('span');
    keyCapEl.className = 'k ftue-keycap';
    keyCapEl.hidden = true;
    this._keyCapEl = keyCapEl;

    titleRow.append(titleEl, keyCapEl);

    const hintEl = el.ownerDocument.createElement('p');
    hintEl.className = 'ftue-hint';
    this._hintEl = hintEl;

    const focusBtn = el.ownerDocument.createElement('button');
    focusBtn.type = 'button';
    focusBtn.id = 'btn-ftue-focus-target';
    focusBtn.className = 'bt ftue-focus-btn';
    focusBtn.hidden = true;
    focusBtn.addEventListener('click', () => {
      const target = this.getActiveObjectiveTarget();
      if (target) {
        this._onFocusWorld?.(target.x, target.z);
      }
    });
    this._focusBtnEl = focusBtn;

    body.append(titleRow, hintEl, focusBtn);

    const pips = el.ownerDocument.createElement('div');
    pips.className = 'ftue-pips';
    pips.setAttribute('aria-label', t('uiHud.ftue.ariaProgress', undefined, 'Onboarding Milestone Progress'));
    for (let i = 0; i < FTUE_MILESTONE_IDS.length; i++) {
      const pip = el.ownerDocument.createElement('span');
      pip.className = 'ftue-pip';
      pip.dataset.step = String(i + 1);
      pips.appendChild(pip);
    }
    this._pipsEl = pips;

    el.append(head, body, pips);
    this._syncVisibility();
  }

  startMatch(
    sim: FtueSimLike | null | undefined,
    opts: {
      force?: boolean;
      gameMode?: string;
      isObserver?: boolean;
      isReplay?: boolean;
      isMultiplayer?: boolean;
      isLoadedSave?: boolean;
      startPaused?: boolean;
      awaitHandover?: boolean;
      localTeam?: number;
      factionId?: string;
    } = {}
  ): boolean {
    this.resetMatch();

    const state = loadFtueState(this._storage);
    const simMode = opts.gameMode ?? (sim as { gameMode?: string } | null | undefined)?.gameMode;
    const shouldRun = shouldActivateFtue({
      state,
      force: opts.force,
      gameMode: simMode,
      isObserver: opts.isObserver,
      isReplay: opts.isReplay,
      isMultiplayer: opts.isMultiplayer,
      isLoadedSave: opts.isLoadedSave,
      startPaused: opts.startPaused,
    });
    if (!shouldRun) {
      this._emitStatus();
      return false;
    }

    this._localTeam = opts.localTeam ?? sim?.localTeam ?? sim?.playerTeam ?? 0;
    this._factionId = opts.factionId || sim?.teams?.[this._localTeam]?.faction || 'ironbloom';
    this._baseline = captureFtueBaseline(sim, this._localTeam);
    this._active = true;
    this._awaitingHandover = Boolean(opts.awaitHandover);
    this._visible = !this._awaitingHandover;
    this._ensureDom();
    this._lastEvalTick =
      typeof (sim as { tick?: number } | null)?.tick === 'number' ? (sim as { tick: number }).tick : -1;
    this._evaluateAndRender(sim);
    this._syncVisibility();
    this._emitStatus();
    return true;
  }

  forceRestart(sim: FtueSimLike | null | undefined, opts: { localTeam?: number; factionId?: string } = {}): boolean {
    resetFtueState(this._storage);
    return this.startMatch(sim, {
      force: true,
      awaitHandover: false,
      localTeam: opts.localTeam,
      factionId: opts.factionId,
    });
  }

  onIntroHandover(): void {
    if (!this._active || !this._awaitingHandover) return;
    this._awaitingHandover = false;
    this._visible = true;
    this._syncVisibility();
    this._emitStatus();
  }

  notifyAttackMove(): void {
    if (!this._active) return;
    this._attackMoveObserved = true;
    this._lastEvalTick = -1;
  }

  setKeybinds(keybinds: Partial<KeybindMap> | null | undefined): void {
    this._keybinds = normalizeKeybindMap(keybinds);
    this._lastRenderSig = '';
    this._lastEvalTick = -1;
  }

  setReducedMotion(enabled: boolean): void {
    this._reducedMotion = Boolean(enabled);
    if (this._rootEl) {
      this._rootEl.classList.toggle('is-reduced-motion', this._reducedMotion);
    }
  }

  skip(): FtuePersistenceState {
    const next = saveFtueState({ dismissed: true }, this._storage);
    this._active = false;
    this._visible = false;
    this._awaitingHandover = false;
    this._celebrating = false;
    this._lastEvaluation = null;
    this._syncVisibility();
    this._emitStatus();
    return next;
  }

  dismissCompletion(): void {
    this._active = false;
    this._visible = false;
    this._celebrating = false;
    this._syncVisibility();
    this._emitStatus();
  }

  resetMatch(): void {
    this._active = false;
    this._visible = false;
    this._awaitingHandover = false;
    this._celebrating = false;
    this._celebrateTimerSec = 0;
    this._attackMoveObserved = false;
    this._baseline = null;
    this._completedIds.clear();
    this._lastEvaluation = null;
    this._lastEvalTick = -1;
    this._lastRenderSig = '';
    this._lastVisShow = null;
    this._lastVisReduced = null;
    this._syncVisibility();
  }

  update(
    sim: FtueSimLike | null | undefined,
    opts: { paused?: boolean; modalOpen?: boolean; introHeld?: boolean; dt?: number } = {}
  ): void {
    if (!this._active) return;

    if (opts.introHeld) {
      this._awaitingHandover = true;
      this._syncVisibility(Boolean(opts.modalOpen));
      return;
    }

    if (this._awaitingHandover) {
      this._awaitingHandover = false;
      this._visible = true;
    }

    if (!sim || sim.gameOver) {
      this._syncVisibility(true);
      return;
    }

    if (this._celebrating) {
      const dt = typeof opts.dt === 'number' && Number.isFinite(opts.dt) ? Math.max(0, opts.dt) : 0;
      if (!opts.paused && !opts.modalOpen) {
        this._celebrateTimerSec += dt;
        if (this._celebrateTimerSec >= COMPLETION_AUTO_HIDE_SEC) {
          this.dismissCompletion();
          return;
        }
      }
      this._syncVisibility(Boolean(opts.modalOpen));
      return;
    }

    const simTick = typeof (sim as { tick?: number }).tick === 'number' ? (sim as { tick: number }).tick : null;
    if (simTick === null || simTick !== this._lastEvalTick || this._lastEvaluation === null) {
      if (simTick !== null) this._lastEvalTick = simTick;
      this._evaluateAndRender(sim);
    }
    this._syncVisibility(Boolean(opts.modalOpen));
  }

  private _evaluateAndRender(sim: FtueSimLike | null | undefined): void {
    if (!sim) return;
    if (!this._baseline) {
      this._baseline = captureFtueBaseline(sim, this._localTeam);
    }
    const prevCompletedCount = this._completedIds.size;
    const prevStepId = this._lastEvaluation?.activeStep?.id ?? null;

    const evalRes = evaluateFtueMilestones(sim, this._localTeam, {
      baseline: this._baseline,
      completedIds: this._completedIds,
      attackMoveIssued: this._attackMoveObserved,
      factionId: this._factionId,
      keybinds: this._keybinds,
    });

    for (const step of evalRes.steps) {
      if (step.done) this._completedIds.add(step.id);
    }
    this._lastEvaluation = evalRes;

    if (evalRes.allComplete && !this._celebrating) {
      this._celebrating = true;
      this._celebrateTimerSec = 0;
      saveFtueState({ completed: true, completedAt: Date.now() }, this._storage);
      this._renderCompletion();
      this._emitStatus();
      return;
    }

    this._renderActiveStep(evalRes);
    if (this._completedIds.size !== prevCompletedCount || evalRes.activeStep?.id !== prevStepId) {
      this._emitStatus();
    }
  }

  private _renderActiveStep(evalRes: FtueEvaluationResult): void {
    if (!this._rootEl) return;
    const step = evalRes.activeStep;
    const stepNum = step ? step.index + 1 : evalRes.totalCount;
    const badgeText = `${stepNum} / ${evalRes.totalCount}`;
    const titleText = step ? step.title : t('uiHud.ftue.fieldBriefingComplete', undefined, 'FIELD BRIEFING COMPLETE');
    const hintText = step ? step.hint : '';
    const keyCapText = step?.keyCap || '';
    const targetText = evalRes.target
      ? t(
          'uiHud.ftue.pingTarget',
          { target: evalRes.target.label, dist: evalRes.target.distanceTiles },
          `PING ${evalRes.target.label} · ${evalRes.target.distanceTiles}T`
        )
      : '';
    const pipsSig = evalRes.steps.map((s) => (s.done ? '2' : s.index === evalRes.activeIndex ? '1' : '0')).join('');
    const sig = `active|${badgeText}|${titleText}|${hintText}|${keyCapText}|${targetText}|${pipsSig}`;
    if (sig === this._lastRenderSig) return;
    this._lastRenderSig = sig;

    this._rootEl.classList.remove('is-complete');
    if (this._stepBadgeEl) this._stepBadgeEl.textContent = badgeText;
    if (this._titleEl) this._titleEl.textContent = titleText;
    if (this._hintEl) this._hintEl.textContent = hintText;
    if (this._keyCapEl) {
      this._keyCapEl.hidden = !keyCapText;
      this._keyCapEl.textContent = keyCapText;
    }
    if (this._focusBtnEl) {
      this._focusBtnEl.hidden = !evalRes.target;
      this._focusBtnEl.textContent = targetText;
    }
    if (this._skipBtnEl) {
      this._skipBtnEl.textContent = t('uiHud.ftue.skip', undefined, 'SKIP COACH');
    }
    if (this._pipsEl) {
      const pipNodes = this._pipsEl.children;
      for (let i = 0; i < evalRes.steps.length && i < pipNodes.length; i++) {
        const pip = pipNodes[i] as HTMLElement;
        const s = evalRes.steps[i];
        pip.classList.toggle('is-done', s.done);
        pip.classList.toggle('is-current', !s.done && s.index === evalRes.activeIndex);
      }
    }
  }

  private _renderCompletion(): void {
    if (!this._rootEl) return;
    const sig = 'complete';
    if (sig === this._lastRenderSig) return;
    this._lastRenderSig = sig;

    this._rootEl.classList.add('is-complete');
    if (this._stepBadgeEl) this._stepBadgeEl.textContent = '5 / 5';
    if (this._titleEl) {
      this._titleEl.textContent = t('uiHud.ftue.briefingComplete', undefined, 'FIRST-MATCH BRIEFING COMPLETE');
    }
    if (this._hintEl) {
      this._hintEl.textContent = '';
    }
    if (this._keyCapEl) this._keyCapEl.hidden = true;
    if (this._focusBtnEl) this._focusBtnEl.hidden = true;
    if (this._skipBtnEl) this._skipBtnEl.textContent = t('uiHud.ftue.dismiss', undefined, 'DISMISS');
    if (this._pipsEl) {
      for (let i = 0; i < this._pipsEl.children.length; i++) {
        const pip = this._pipsEl.children[i] as HTMLElement;
        pip.classList.add('is-done');
        pip.classList.remove('is-current');
      }
    }
  }

  private _syncVisibility(modalOpen = false): void {
    if (!this._rootEl) return;
    const show = this._active && this._visible && !this._awaitingHandover && !modalOpen;
    if (this._lastVisShow !== show) {
      this._lastVisShow = show;
      this._rootEl.hidden = !show;
      this._rootEl.classList.toggle('is-active', show);
    }
    if (this._lastVisReduced !== this._reducedMotion) {
      this._lastVisReduced = this._reducedMotion;
      this._rootEl.classList.toggle('is-reduced-motion', this._reducedMotion);
    }
  }

  getActiveObjectiveTarget(): FtueObjectiveTarget | null {
    if (!this._active || !this._visible || this._awaitingHandover || this._celebrating) return null;
    return this._lastEvaluation?.target ?? null;
  }

  getSnapshot(): FtueCoachSnapshot {
    const persisted = loadFtueState(this._storage);
    return {
      active: this._active,
      visible: this._active && this._visible && !this._awaitingHandover,
      awaitingHandover: this._awaitingHandover,
      completed: persisted.completed,
      dismissed: persisted.dismissed,
      celebrating: this._celebrating,
      completedCount: this._completedIds.size,
      totalCount: FTUE_MILESTONE_IDS.length,
      activeStepId: this._lastEvaluation?.activeStep?.id ?? null,
      target: this.getActiveObjectiveTarget(),
    };
  }

  private _emitStatus(): void {
    this._onStatusChange?.(this.getSnapshot());
  }

  dispose(): void {
    if (this._ownsRootEl && this._rootEl?.parentNode) {
      this._rootEl.parentNode.removeChild(this._rootEl);
    }
    this._rootEl = null;
    this._ownsRootEl = false;
  }
}
