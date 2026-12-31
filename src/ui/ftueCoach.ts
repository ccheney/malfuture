/**
 * Non-Blocking First-Match "Teach by Doing" FTUE Coach (`src/ui/ftueCoach.ts`).
 *
 * Strictly read-only on `sim`: never mutates simulation state, never calls `Math.random()`
 * in simulation steps, and degrades gracefully when `localStorage` / DOM are unavailable.
 * Persists completion and dismissal flags under `malfuture.ftue.v1`.
 */

import { TILE_SIZE } from '../engine/math.js';
import {
  BUILDINGS,
  UNITS,
  getDefName,
  getYardTierName,
  getUiTabLabel,
  getUiCategoryLabel,
  normalizeFactionId,
  YARD_TIERS,
} from '../game/config.js';
import { getRememberedSalvageNode } from '../game/fogMemory.js';
import { DEFAULT_KEYBINDS, formatKeyCodeLabel, normalizeKeybindMap, type KeybindMap } from '../game/input.js';
import type { FactionId } from '../game/types.js';
import { t } from '../i18n/format.js';
import { economyTactic, fieldTactic, openingTactic } from './tutorialAdvice.js';
import { reserveButtonLabels, createMemoryStorage, resolveLocalStorage } from './domUtils.js';

export const FTUE_STORAGE_KEY = 'malfuture.ftue.v1';

export const FTUE_MILESTONE_IDS = [
  'build_power',
  'attack_move_or_contest',
  'build_barracks',
  'train_combat',
  'build_smelter',
  'defend_base',
  'build_factory',
  'expand_harvest',
  'train_armor',
  'upgrade_yard',
] as const;
export type FtueMilestoneId = (typeof FTUE_MILESTONE_IDS)[number];

export interface FtueCard {
  kind: 'building' | 'unit';
  type: string;
  tab: 'structures' | 'droids' | 'vehicles';
}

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
  gameMode?: string;
  mutators?: { sceneRules?: boolean };
  teams?: ReadonlyArray<
    | {
        faction?: string;
        credits?: number;
        alloy?: number;
        lowPower?: boolean;
        queues?: Partial<Record<'droid' | 'vehicle', ReadonlyArray<{ type: string }>>>;
      }
    | null
    | undefined
  >;
  getEffectiveCost?(team: number, cost: number, kind: 'building' | 'unit'): number;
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
  unitIds: Set<number>;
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
  advice: string;
  focusLabel?: string;
  card?: FtueCard;
  home?: boolean;
  army?: string;
  cost?: string;
  saving?: boolean;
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
  onShowCard?: (card: FtueCard) => void;
  onHome?: () => void;
  onArmy?: () => void;
  onFocusWorld?: ((wx: number, wz: number) => void) | null;
  onStatusChange?: ((snapshot: FtueCoachSnapshot) => void) | null;
}

const NON_COMBAT_UNIT_TYPES = new Set(['harvester', 'salvager', 'mcv', 'engineer', 'towrig', 'dropship']);
const RELAY_CAPTURE_RADIUS_WORLD = 7.5;
const DEFAULT_COVER_RADIUS_WORLD = 6.5;
const COMPLETION_AUTO_HIDE_SEC = 10;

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
  const unitIds = new Set<number>();
  for (const unit of sim?.units || []) {
    if (unit && unit.team === localTeam && isEntityAlive(unit)) unitIds.add(unit.id);
  }
  return { unitIds };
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
 * Nearest field objective the local team can know about: only relays and cover fields on explored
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
  for (const cf of sim.mutators?.sceneRules === false ? [] : sim.map?.coverFields || []) {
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

  // A relay funds the opening even before the smelter comes online.
  if (bestRelay) {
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

function factionAdvice(faction: FactionId, armor: boolean): string {
  switch (faction) {
    case 'ironbloom':
      return armor
        ? t(
            'uiHud.ftue.advice.ironbloomArmor',
            undefined,
            'Lead with your toughest tanks and put hounds on either side to keep light units off their flanks.'
          )
        : t(
            'uiHud.ftue.advice.ironbloom',
            undefined,
            'A pair of Ironbloom hounds can stop an early raid on your haul route without costing you much.'
          );
    case 'glassbone':
      return armor
        ? t(
            'uiHud.ftue.advice.glassboneArmor',
            undefined,
            'Prism shots split between nearby targets, so try catching a tight column from the flank.'
          )
        : t(
            'uiHud.ftue.advice.glassbone',
            undefined,
            'Glassbone skimmers have light armor. Use their speed to cross the water, hit exposed workers and get out.'
          );
    case 'chitin':
      return armor
        ? t(
            'uiHud.ftue.advice.chitinArmor',
            undefined,
            'Let your heavy armor draw fire while the swarm attacks from both sides. Keep a route back to Vitrix for the wounded.'
          )
        : t(
            'uiHud.ftue.advice.chitin',
            undefined,
            'Rotate wounded Chitin fighters back onto Vitrix to heal while fresh troops hold the line.'
          );
    case 'aurelia':
      return armor
        ? t(
            'uiHud.ftue.advice.aureliaArmor',
            undefined,
            'Hover tanks can fire as they cross a river, so you can swing around a flank or cover your retreat without slowing down.'
          )
        : t(
            'uiHud.ftue.advice.aurelia',
            undefined,
            'Aurelia troops are expensive to replace. Fight close to shielded buildings so wounded units have somewhere to fall back.'
          );
    case 'rustborn':
      return armor
        ? t(
            'uiHud.ftue.advice.rustbornArmor',
            undefined,
            'Rustborn crews get more from every wreck. Hold the ground after a fight and the salvage can pay for your next convoy.'
          )
        : t(
            'uiHud.ftue.advice.rustborn',
            undefined,
            'Rustborn crews cost little enough to guard two routes at once. Send an escort with salvagers working far from home.'
          );
  }
}

export function evaluateFtueMilestones(
  sim: FtueSimLike | null | undefined,
  localTeam = 0,
  context: FtueEvaluationContext = {}
): FtueEvaluationResult {
  const team = sim?.teams?.[localTeam];
  const faction = normalizeFactionId(context.factionId || team?.faction);
  const kb = normalizeKeybindMap(context.keybinds);
  const buildingName = (type: string) => getDefName(BUILDINGS[type], faction);
  const unitName = (type: string) => getDefName(UNITS[type], faction);
  const buildings = (sim?.buildings || []).filter((b): b is FtueSimBuildingLike =>
    Boolean(b && isEntityAlive(b) && b.team === localTeam)
  );
  const units = (sim?.units || []).filter((u): u is FtueSimUnitLike =>
    Boolean(u && isEntityAlive(u) && u.team === localTeam)
  );
  const built = (type: string) => buildings.some((b) => b.type === type && isBuildingComplete(b));
  const newUnit = (u: FtueSimUnitLike) => !context.baseline?.unitIds.has(u.id);
  const fighters = units.filter((u) => isFtueCombatUnit(u.type));
  const near = (x: number, z: number, radius: number) =>
    isFtueWorldExplored(sim, x, z) && fighters.some((u) => Math.hypot(entityX(u) - x, entityZ(u) - z) <= radius);
  // Automatic patrols and factory rallies also set ATTACK_MOVE. Only player orders
  // from the command dispatcher or actual presence at an explored objective count.
  const moved =
    context.attackMoveIssued ||
    sim?.salvageNodes?.some((n) => n && near(entityX(n), entityZ(n), RELAY_CAPTURE_RADIUS_WORLD)) ||
    (sim?.mutators?.sceneRules !== false &&
      sim?.map?.coverFields?.some((c) => c && near(c.x, c.z, c.radius || DEFAULT_COVER_RADIUS_WORLD)));
  const yard = buildings.find((b) => b.type === 'yard' && isBuildingComplete(b));
  const upgraded = buildings.some((b) => b.type === 'yard' && (b.yardTier ?? 1) >= 2);
  const harvesterCount = units.filter((u) => u.type === 'harvester').length;
  const steps: FtueStepResult[] = [];

  function add(id: FtueMilestoneId, done: boolean, details: Omit<FtueStepResult, 'id' | 'index' | 'done'>) {
    steps.push({ id, index: steps.length, done: done || Boolean(context.completedIds?.has(id)), ...details });
  }

  function price(credits: number, alloy: number) {
    const saving = (team?.credits ?? Infinity) < credits || (team?.alloy ?? Infinity) < alloy;
    const cost = alloy
      ? t('uiHud.launchpad.costVtxAlloy', { vtx: credits, alloy }, '$' + credits + ' · ' + alloy + ' ALY')
      : '$' + credits;
    return { saving, cost: saving ? t('uiHud.ftue.saving', { cost }, 'Saving · {cost}') : cost };
  }

  function production(kind: FtueCard['kind'], type: string, advice: string, progressAdvice?: string) {
    const structure = kind === 'building';
    const def = structure ? BUILDINGS[type] : UNITS[type];
    const name = getDefName(def, faction);
    const category = UNITS[type]?.category === 'droid' ? 'droid' : 'vehicle';
    const tab = structure ? 'structures' : category === 'droid' ? 'droids' : 'vehicles';
    const card: FtueCard = { kind, type, tab };
    const inProgress = structure
      ? buildings.some((b) => b.type === type && !isBuildingComplete(b))
      : Boolean(team?.queues?.[category]?.some((q) => q.type === type));
    const cost = (amount: number) => sim?.getEffectiveCost?.(localTeam, amount, kind) ?? amount;
    return {
      title: structure
        ? t('uiHud.ftue.step.buildPower', { name }, 'Build {name}')
        : t('uiHud.ftue.step.train', { name }, 'Train {name}'),
      hint: !inProgress
        ? ''
        : structure
          ? t('uiHud.ftue.hint.building', { name }, 'BUILDING · {name}')
          : t('uiHud.ftue.hint.queued', { name }, 'QUEUED · {name}'),
      keyCap: null,
      advice: inProgress && progressAdvice ? progressAdvice : advice,
      inProgress,
      ...(!inProgress && {
        card,
        focusLabel: getUiTabLabel(tab, faction) + ' › ' + getUiCategoryLabel(tab, def.uiCategory || 'other', faction),
        ...price(cost(def.cost), cost(def.alloyCost || 0)),
      }),
    };
  }

  const refinery = () =>
    production(
      'building',
      'refinery',
      t(
        'uiHud.ftue.advice.refinery',
        { worker: unitName('harvester') },
        'Build close to the crystals so your free {worker} can make more trips and earn credits faster.'
      )
    );
  const power = () =>
    production(
      'building',
      'power',
      team?.lowPower
        ? t(
            'uiHud.ftue.advice.lowPower',
            undefined,
            'The grid is short on power, so production has slowed. Another generator will help bring it back up to speed.'
          )
        : openingTactic(faction),
      t(
        'uiHud.ftue.advice.power',
        { worker: unitName('harvester'), refinery: buildingName('refinery') },
        'Your {worker} delivers Vitrix to the {refinery} for credits. Keep the grid supplied so production runs at full speed.'
      )
    );
  const barracks = () =>
    production(
      'building',
      'droidbay',
      t(
        'uiHud.ftue.advice.barracks',
        { unit: unitName('droid') },
        'Leave a clear path to the front so the first {unit} you train here can go straight into battle.'
      )
    );
  const factory = () =>
    production(
      'building',
      'factory',
      t(
        'uiHud.ftue.advice.factory',
        { worker: unitName('harvester'), tank: unitName('tank') },
        'The refinery gives you one free harvester. Build more vehicles here, including the {worker} and the {tank}.'
      ),
      economyTactic(faction)
    );
  const home = { home: true, focusLabel: t('uiHud.dock.home.name', undefined, 'Jump to Headquarters') };
  const tier = YARD_TIERS[2];
  const name = getYardTierName(2, faction);
  const upgrading = buildings.some(
    (b) => b.type === 'yard' && ((b.upgradingTier ?? 0) >= 2 || (b.upgradeProgress ?? 0) > 0)
  );
  const upgrade = {
    title: t('uiHud.ftue.step.upgradeYard', { name }, 'Upgrade to {name}'),
    advice: t(
      'uiHud.ftue.advice.yard',
      { yard: buildingName('yard'), cap: tier.popCap, power: tier.powerBonus },
      'Secure your base before upgrading your {yard} for +{power} power and a population cap of {cap}.'
    ),
    hint: upgrading ? t('uiHud.ftue.hint.upgrading', { name }, 'UPGRADING · {name}') : '',
    keyCap: formatKeyCodeLabel(kb.homeYard),
    inProgress: upgrading,
    ...(!upgrading && { ...home, ...price(tier.cost, tier.alloyCost) }),
  };

  add('build_power', built('power'), power());
  const target =
    !moved && !context.completedIds?.has('attack_move_or_contest')
      ? findNearestFtueObjective(sim, localTeam, kb)
      : null;
  add('attack_move_or_contest', Boolean(moved), {
    title: target
      ? t('uiHud.ftue.step.attackMoveTarget', { target: target.label }, 'Attack-Move or Contest {target}')
      : t('uiHud.ftue.step.attackMoveSector', undefined, 'Attack-Move or Contest Sector'),
    hint: '',
    army: t('uiHud.dock.army.name', undefined, 'Select Combat Army') + ' · ' + formatKeyCodeLabel(kb.selectAllArmy),
    keyCap: formatKeyCodeLabel(kb.attackMove) + ' → ' + t('uiHud.ftue.click', undefined, 'Left click'),
    advice:
      target?.kind === 'salvage_relay'
        ? t(
            'uiHud.ftue.advice.relay',
            undefined,
            'Let your escorts clear the ring. Hold it uncontested for 3.5 seconds to earn steady credits, scrap and Alloy.'
          )
        : target
          ? t(
              'uiHud.ftue.advice.cover',
              undefined,
              'Attack-move into cover so your infantry can shoot on the way in and take less damage once they arrive.'
            )
          : t(
              'uiHud.ftue.advice.scout',
              undefined,
              'Attack-move toward a relay to scout for enemies and fight anyone in your way. Holding the relay brings in steady income.'
            ),
    inProgress: false,
  });
  add('build_barracks', built('droidbay'), barracks());
  add('train_combat', fighters.some(newUnit), production('unit', 'droid', factionAdvice(faction, false)));
  add(
    'build_smelter',
    built('extractor'),
    production(
      'building',
      'extractor',
      t(
        'uiHud.ftue.advice.scrap',
        { worker: unitName('salvager') },
        'Your free {worker} hauls scrap from wrecks and scrapyards to the smelter, where it becomes Alloy for armor and upgrades.'
      )
    )
  );
  add(
    'defend_base',
    built('turret'),
    production(
      'building',
      'turret',
      t(
        'uiHud.ftue.advice.defend',
        undefined,
        'A turret on the refinery road can fend off raiders on the ground and in the air while your army is away.'
      ),
      fieldTactic(faction)
    )
  );
  add('build_factory', built('factory'), factory());
  add(
    'expand_harvest',
    harvesterCount >= 2,
    production(
      'unit',
      'harvester',
      t(
        'uiHud.ftue.advice.harvest',
        { factory: buildingName('factory') },
        'Build another harvester at the {factory} so one can make a delivery while the other is out gathering Vitrix.'
      )
    )
  );
  add(
    'train_armor',
    units.some((u) => u.type === 'tank'),
    production('unit', 'tank', factionAdvice(faction, true))
  );
  add('upgrade_yard', upgraded, upgrade);

  const activeIndex = steps.findIndex((step) => !step.done);
  const activeStep = steps[activeIndex] ?? null;
  // A prerequisite lost to a raid (or missing on a caravan start) temporarily replaces
  // the current task. Completed milestones remain earned and the task resumes automatically.
  if (activeStep && !(activeStep.id === 'upgrade_yard' && upgrading)) {
    let repair;
    if (!yard && units.some((u) => u.type === 'mcv')) {
      repair = {
        ...home,
        title: t('uiHud.cmd.deployTarget', { target: buildingName('yard') }, 'DEPLOY {target}'),
        advice: t(
          'uiHud.ftue.advice.deploy',
          { mcv: unitName('mcv') },
          'Deploy your {mcv} on clear ground near Vitrix so you can build your base beside the crystals.'
        ),
        keyCap: formatKeyCodeLabel(kb.packDeploy),
        hint: '',
        inProgress: false,
      };
    } else if (!built('refinery')) repair = refinery();
    else if (activeStep.id !== 'build_power' && (team?.lowPower || !built('power'))) repair = power();
    else if (activeStep.id === 'attack_move_or_contest' && !fighters.length) {
      repair = built('droidbay') ? production('unit', 'droid', factionAdvice(faction, false)) : barracks();
    } else if ((activeStep.id === 'train_combat' || activeStep.id === 'defend_base') && !built('droidbay'))
      repair = barracks();
    else if ((activeStep.id === 'expand_harvest' || activeStep.id === 'train_armor') && !built('factory'))
      repair = factory();
    if (repair) steps[activeIndex] = { ...repair, id: activeStep.id, index: activeIndex, done: false };
  }

  return {
    steps,
    activeIndex,
    activeStep: steps[activeIndex] ?? null,
    completedCount: steps.filter((s) => s.done).length,
    totalCount: steps.length,
    allComplete: activeIndex < 0,
    target: steps[activeIndex]?.army ? target : null,
  };
}

export class FtueCoachController {
  private _storage: FtueStorageLike | null;
  private _keybinds: KeybindMap;
  private _reducedMotion: boolean;
  private _onShowCard?: FtueCoachControllerOptions['onShowCard'];
  private _onArmy?: FtueCoachControllerOptions['onArmy'];
  private _onHome?: FtueCoachControllerOptions['onHome'];
  private _onFocusWorld: ((wx: number, wz: number) => void) | null;
  private _onStatusChange: ((snapshot: FtueCoachSnapshot) => void) | null;

  private _rootEl: HTMLElement | null = null;
  private _ownsRootEl = false;
  private _stepBadgeEl: HTMLElement | null = null;
  private _titleEl: HTMLElement | null = null;
  private _adviceEl: HTMLElement | null = null;
  private _costEl: HTMLElement | null = null;
  private _keyCapEl: HTMLElement | null = null;
  private _armyBtnEl: HTMLButtonElement | null = null;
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
    this._onShowCard = opts.onShowCard;
    this._onHome = opts.onHome;
    this._onArmy = opts.onArmy;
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
    badge.textContent = `1 / ${FTUE_MILESTONE_IDS.length}`;
    this._stepBadgeEl = badge;

    kickerWrap.append(kicker, badge);

    const skipBtn = el.ownerDocument.createElement('button');
    skipBtn.type = 'button';
    skipBtn.id = 'btn-ftue-skip';
    skipBtn.className = 'bt ftue-skip-btn';
    skipBtn.textContent = t('uiHud.ftue.skip', undefined, 'SKIP COACH');
    reserveButtonLabels(skipBtn, skipBtn.textContent, t('uiHud.ftue.dismiss', undefined, 'DISMISS'));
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

    const advice = el.ownerDocument.createElement('p');
    advice.className = 'ftue-advice';
    this._adviceEl = advice;

    const actions = el.ownerDocument.createElement('div');
    actions.className = 'ftue-actions';
    const cost = el.ownerDocument.createElement('span');
    cost.className = 'nm ftue-cost';
    this._costEl = cost;

    const focusBtn = el.ownerDocument.createElement('button');
    focusBtn.type = 'button';
    focusBtn.id = 'btn-ftue-focus-target';
    focusBtn.className = 'bt ftue-focus-btn';
    focusBtn.hidden = true;
    focusBtn.addEventListener('click', () => {
      const step = this._lastEvaluation?.activeStep;
      if (step?.card) return this._onShowCard?.(step.card);
      if (step?.home) return this._onHome?.();
      const target = this.getActiveObjectiveTarget();
      if (target) {
        this._onFocusWorld?.(target.x, target.z);
      }
    });
    this._focusBtnEl = focusBtn;

    const army = el.ownerDocument.createElement('button');
    army.type = 'button';
    army.className = 'bt ftue-focus-btn';
    army.hidden = true;
    army.addEventListener('click', () => this._onArmy?.());
    this._armyBtnEl = army;
    actions.append(army, focusBtn, cost);
    body.append(titleRow, advice, actions);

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

  notifyAttackMove(sim: FtueSimLike, ids: readonly number[]): void {
    if (
      !this._active ||
      !sim.units?.some(
        (u) => u && u.team === this._localTeam && isEntityAlive(u) && isFtueCombatUnit(u.type) && ids.includes(u.id)
      )
    )
      return;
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
      this._renderCompletion(sim.gameMode);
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
    const titleText = step
      ? step.hint || step.title
      : t('uiHud.ftue.fieldBriefingComplete', undefined, 'FIELD BRIEFING COMPLETE');
    const keyCapText = step?.keyCap || '';
    const targetText = evalRes.target
      ? t(
          'uiHud.ftue.pingTarget',
          { target: evalRes.target.label, dist: evalRes.target.distanceTiles },
          `PING ${evalRes.target.label} · ${evalRes.target.distanceTiles}T`
        )
      : step?.focusLabel || '';
    const pipsSig = evalRes.steps.map((s) => (s.done ? '2' : s.index === evalRes.activeIndex ? '1' : '0')).join('');
    const sig = `active|${badgeText}|${titleText}|${keyCapText}|${targetText}|${step?.army}|${step?.advice}|${step?.cost}|${step?.saving}|${pipsSig}`;
    if (sig === this._lastRenderSig) return;
    this._lastRenderSig = sig;

    this._rootEl.classList.remove('is-complete');
    if (this._stepBadgeEl) this._stepBadgeEl.textContent = badgeText;
    if (this._titleEl) this._titleEl.textContent = titleText;
    if (this._armyBtnEl) {
      this._armyBtnEl.hidden = !step?.army;
      this._armyBtnEl.textContent = step?.army || '';
    }
    if (this._adviceEl) this._adviceEl.textContent = step?.advice || '';
    if (this._costEl) {
      this._costEl.textContent = step?.cost || '';
      this._costEl.classList.toggle('is-saving', Boolean(step?.saving));
    }
    if (this._keyCapEl) {
      this._keyCapEl.hidden = !keyCapText;
      this._keyCapEl.textContent = keyCapText;
    }
    if (this._focusBtnEl) {
      this._focusBtnEl.hidden = !targetText;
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

  private _renderCompletion(mode?: string): void {
    if (!this._rootEl) return;
    const sig = 'complete';
    if (sig === this._lastRenderSig) return;
    this._lastRenderSig = sig;

    this._rootEl.classList.add('is-complete');
    if (this._stepBadgeEl)
      this._stepBadgeEl.textContent = `${FTUE_MILESTONE_IDS.length} / ${FTUE_MILESTONE_IDS.length}`;
    if (this._titleEl) {
      this._titleEl.textContent = t('uiHud.ftue.briefingComplete', undefined, 'FIRST-MATCH BRIEFING COMPLETE');
    }
    if (this._armyBtnEl) this._armyBtnEl.hidden = true;
    if (this._costEl) this._costEl.textContent = '';
    if (this._adviceEl) {
      const finish = t(
        'uiHud.ftue.advice.finish',
        undefined,
        'Keep sending reinforcements and raid enemy harvesters so your opponent can’t replace losses as fast as you can.'
      );
      this._adviceEl.textContent = mode && mode !== 'skirmish' ? t(`modes.${mode}.desc`, undefined, finish) : finish;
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
