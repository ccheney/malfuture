/**
 * UGV auto-patrol for active human and AI teams, every faction.
 *
 * Every armed droid-class unit (the Union's K-9 Striker, Tread-Mule Salvo and Slag-Burner UGV, and
 * their counterparts in the other factions) patrols by default. Base patrol can be disabled per
 * unit. Free guards attack-move to friendly hits inside the same base. The base is the
 * area of influence joined to one of the team's yards; a team with two separate bases patrols each
 * with the units that are in it, and a team with no yard has no base to patrol. Each unit picks its
 * own random points across its base, drives there by attack-move, waits a moment and moves on, so a
 * pack spreads out instead of travelling as one group. It fights the usual way and is called back
 * with a plain move once a chase takes it well outside the base. A commander order takes a unit over
 * until it has sat idle inside a base for a while; Hold stance turns the automation off for that
 * unit. A unit that first turns up outside every base, such as one sent to a rally point beyond the
 * walls, stays under the commander's control. Net clients and Tactical Gauntlet runs are left alone.
 *
 * Waypoints come from a hash of the unit id and a saved per-unit counter, not the sim RNG, so the
 * pass never shifts other systems' random draws and a restored save plays on the same way.
 */

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../engine/math.js';
import { UNITS } from './config.js';
import type { TowAutoSim } from './towRigAutomation.js';

/** The automation runs one pass every this many sim ticks. */
export const UGV_PATROL_PASS_TICKS = 10;
/** Tick offset of the pass, so it does not share a tick with the tow rig pass. */
export const UGV_PATROL_PASS_OFFSET = 5;
/** Seconds a unit must sit idle inside a base after a player order before it patrols again. */
export const UGV_PATROL_MANUAL_RESUME_S = 10;
/** World units outside the base at which a unit is called back. */
export const UGV_PATROL_LEASH_PAD = 12;
/** How deep inside the base a called-back unit is sent, in world units. */
export const UGV_PATROL_RETURN_DEPTH = 14;
/** Seconds a unit rests after it is called back, before it patrols again. */
export const UGV_PATROL_RETURN_REST_S = 4;
/** Shortest and longest wait at a patrol point, in seconds. */
export const UGV_PATROL_DWELL_MIN_S = 1.5;
export const UGV_PATROL_DWELL_MAX_S = 6;
/** Seconds a unit may spend driving to one patrol point before it picks another. */
export const UGV_PATROL_TRAVEL_TIMEOUT_S = 45;
/** Patrol points keep this far inside the edge of the base, in world units. */
const PATROL_EDGE_MARGIN = 4;
/** A new patrol point is at least this far from the unit, in world units. */
const MIN_HOP = 10;
/** Two influence circles this close (beyond touching) belong to the same base, as for repair depots. */
const JOIN_GAP = 2.0;
const PICK_TRIES = 12;
const RETRY_S = 3;
const GOAL_MATCH = 0.75;

export type UgvPatrolMode = 'idle' | 'dwell' | 'travel' | 'return' | 'off' | 'defend';

export interface UgvPatrolEntry {
  unitId: number;
  mode: UgvPatrolMode;
  /** A player order is in charge of the unit; the automation waits. */
  manual: boolean;
  /** Seconds the unit has sat idle inside a base while under a player order. */
  idleFor: number;
  goalX: number;
  goalZ: number;
  /** Sim time the wait ends ('dwell') or the drive gives up ('travel', 'return'). */
  until: number;
  /** Draw counter for the unit's waypoint hash. */
  seq: number;
}

/**
 * [unit id, mode code, manual flag]. Guests never run the patrol, so only what a unit is doing and
 * who directs it is sent; timers and draw counters stay on the host.
 */
export type UgvPatrolNetRow = [number, number, number];

interface UgvUnit {
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  state?: string;
  stance?: string;
  empTimer?: number;
  garrisonedIn?: unknown;
  hasRelicId?: unknown;
  movementClass?: string;
  maglev?: boolean;
  attackTargetId?: unknown;
  moveGoal?: { x: number; z: number } | null;
  waypoints?: unknown[];
  patrolPoints?: unknown[];
  pathBlocked?: boolean;
  passengers?: { id: number }[];
  [key: string]: unknown;
}

interface UgvInfluenceSource {
  x: number;
  z: number;
  radiusWorld: number;
}

export interface UgvPatrolSim extends Pick<
  TowAutoSim,
  'tick' | 'time' | 'isNetClient' | 'teams' | 'tacticalGauntlet' | 'issueMove' | 'issueStop'
> {
  aiControllers?: ReadonlyArray<{ team: number }>;
  units?: UgvUnit[];
  buildings?: Array<{ type: string; team: number; hp: number; x: number; z: number; buildProgress?: number }>;
  unitById?: Map<number, UgvUnit>;
  pathfinder?: {
    isTileWalkable?: (
      tx: number,
      tz: number,
      opts?: { teamAlliance?: number; teamId?: number; movementClass?: string }
    ) => boolean;
  } | null;
  getInfluenceSources?: (team: number) => ReadonlyArray<UgvInfluenceSource>;
  _getAlliance?: (team: number) => number;
  _ensureExitApronGrid?: () => Uint8Array;
  [key: string]: unknown;
}

export interface UgvPatrolHost {
  readonly sim: UgvPatrolSim | null | undefined;
  markNetDirty(): void;
}

/** The team's bases for one pass: each a group of joined influence circles holding a yard. */
interface PatrolArea {
  bases: UgvInfluenceSource[][];
  alliance: number;
  aprons: Uint8Array | null;
}

const MODE_CODES: UgvPatrolMode[] = ['idle', 'dwell', 'travel', 'return', 'off', 'defend'];

/** Armed droid-class units patrol; the unarmed engineer does not. */
export function isPatrolUgvType(type: string | undefined): boolean {
  if (!type) return false;
  const def = UNITS[type] as { category?: string; weapon?: unknown; isEngineer?: boolean } | undefined;
  return Boolean(def && def.category === 'droid' && def.weapon && !def.isEngineer && type !== 'engineer');
}

/** A disabled opponent or a scripted wave director has no commander to patrol for. */
function isPatrolTeam(sim: UgvPatrolSim | null | undefined, team: number): boolean {
  if (sim == null || sim.isNetClient === true || sim.tacticalGauntlet?.active === true) return false;
  const seat = sim.teams?.[team];
  if (!seat || seat.defeated || seat.isWaveDirector) return false;
  return seat.isHuman === true || !!sim.aiControllers?.some((commander) => commander.team === team);
}

function num(n: unknown, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function blankEntry(unitId: number): UgvPatrolEntry {
  return { unitId, mode: 'idle', manual: false, idleFor: 0, goalX: 0, goalZ: 0, until: 0, seq: 0 };
}

/** Rebuilds an entry from a saved or sent object, or null when it names no unit. */
function entryFrom(r: Partial<UgvPatrolEntry> | null | undefined): UgvPatrolEntry | null {
  if (r == null || typeof r.unitId !== 'number' || !Number.isFinite(r.unitId)) return null;
  return {
    unitId: r.unitId,
    mode: MODE_CODES.includes(r.mode as UgvPatrolMode) ? (r.mode as UgvPatrolMode) : 'idle',
    manual: r.manual === true,
    idleFor: num(r.idleFor, 0),
    goalX: num(r.goalX, 0),
    goalZ: num(r.goalZ, 0),
    until: num(r.until, 0),
    seq: Math.max(0, Math.floor(num(r.seq, 0))),
  };
}

/** A number in [0, 1) from the unit id and a draw counter (murmur3 finaliser). */
export function ugvPatrolHash(unitId: number, seq: number): number {
  let h = (Math.imul(unitId | 0, 0x9e3779b1) ^ Math.imul((seq | 0) + 0x632be5ab, 0x85ebca77)) | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hasQueuedOrders(u: UgvUnit): boolean {
  return (
    (Array.isArray(u.waypoints) && u.waypoints.length > 0) ||
    (Array.isArray(u.patrolPoints) && u.patrolPoints.length > 0)
  );
}

function isUnitIdle(u: UgvUnit): boolean {
  return u.state === 'IDLE' && u.attackTargetId == null && !hasQueuedOrders(u);
}

function isUnitAvailable(u: UgvUnit): boolean {
  return u.hp > 0 && !((u.empTimer || 0) > 0) && u.garrisonedIn == null && u.hasRelicId == null;
}

/** How far inside a group of circles a point is: positive inside, negative outside. */
function depthIn(sources: readonly UgvInfluenceSource[], x: number, z: number): number {
  let best = -Infinity;
  for (let i = 0; i < sources.length; i++) {
    const d = sources[i].radiusWorld - Math.hypot(x - sources[i].x, z - sources[i].z);
    if (d > best) best = d;
  }
  return best;
}

/** The base a point is in, or the nearest one to it, with how deep inside it the point is. */
function nearestBase(area: PatrolArea, x: number, z: number): { base: UgvInfluenceSource[]; depth: number } {
  let base = area.bases[0];
  let depth = -Infinity;
  for (let i = 0; i < area.bases.length; i++) {
    const d = depthIn(area.bases[i], x, z);
    if (d > depth) {
      depth = d;
      base = area.bases[i];
    }
  }
  return { base, depth };
}

/** Labels each circle with the group it is joined to; returns the label per circle. */
function labelJoined(all: ReadonlyArray<UgvInfluenceSource>): Int32Array {
  const label = new Int32Array(all.length).fill(-1);
  const stack: number[] = [];
  let next = 0;
  for (let seed = 0; seed < all.length; seed++) {
    if (label[seed] >= 0) continue;
    label[seed] = next;
    stack.push(seed);
    while (stack.length > 0) {
      const a = all[stack.pop()!];
      for (let j = 0; j < all.length; j++) {
        if (label[j] >= 0) continue;
        const b = all[j];
        if (Math.hypot(a.x - b.x, a.z - b.z) <= a.radiusWorld + b.radiusWorld + JOIN_GAP) {
          label[j] = next;
          stack.push(j);
        }
      }
    }
    next++;
  }
  return label;
}

export class UgvPatrolAutomation {
  private readonly host: UgvPatrolHost;
  entries = new Map<number, UgvPatrolEntry>();
  /** Set while the automation gives an order, so the order is not taken for the player's. */
  private ordering = false;

  constructor(host: UgvPatrolHost) {
    this.host = host;
  }

  /** True when this team's UGVs patrol on their own. */
  isTeamAutomated(team: number): boolean {
    return isPatrolTeam(this.host.sim, team);
  }

  isEnabled(id: number): boolean {
    return this.entries.get(id)?.mode !== 'off';
  }

  // 'off' survives ordinary orders and the idle timer. A change of duty
  // only cancels an automatic drive, never an order from the commander.
  setEnabled(team: number, ids: number[], enabled: boolean): boolean {
    const sim = this.host.sim;
    if (!sim || !isPatrolTeam(sim, team)) return false;
    let accepted = false;
    for (const id of ids) {
      const u = sim.unitById?.get(id);
      if (!u || u.hp <= 0 || u.team !== team || !isPatrolUgvType(u.type)) continue;
      accepted = true;
      if (enabled === this.isEnabled(id)) continue;
      const entry = this.ensure(id);
      if (!enabled && !entry.manual && entry.mode !== 'idle' && u.state !== 'IDLE' && this.followsOwnMove(u, entry))
        this.stop(u);
      entry.mode = enabled ? 'idle' : 'off';
      entry.manual = enabled && (!isUnitIdle(u) || !this.insideBase(u));
      entry.idleFor = 0;
      this.host.markNetDirty();
    }
    return accepted;
  }

  private insideBase(u: UgvUnit) {
    const area = this.buildArea(u.team);
    return !!area && nearestBase(area, u.x, u.z).depth >= 0;
  }

  // Respond to the location of a friendly hit. Attack-move acquires contacts
  // normally, even if the attacker was never sighted by the patrol.
  alert(team: number, x: number, z: number): void {
    const sim = this.host.sim;
    if (!sim || !isPatrolTeam(sim, team)) return;
    let base: UgvInfluenceSource[] | undefined;
    for (const entry of this.entries.values()) {
      if (entry.mode !== 'travel' && entry.mode !== 'dwell') continue;
      const u = sim.unitById?.get(entry.unitId);
      if (!u || u.team !== team || u._engagedTargetId || !this.isOnPatrol(u.id)) continue;
      if (Math.hypot(u.x - x, u.z - z) < 7) continue;
      if (!base) {
        const area = this.buildArea(team);
        if (!area) return;
        const incident = nearestBase(area, x, z);
        if (incident.depth < 0) return;
        base = incident.base;
      }
      if (depthIn(base, u.x, u.z) < 0) continue;
      if (this.moveTo(u, entry, x, z, true)) {
        this.stop(u);
        this.startDwell(entry, this.now(), RETRY_S, RETRY_S);
      } else {
        entry.mode = 'defend';
        entry.goalX = u.moveGoal?.x ?? x;
        entry.goalZ = u.moveGoal?.z ?? z;
        entry.until = this.now() + UGV_PATROL_TRAVEL_TIMEOUT_S;
      }
      this.host.markNetDirty();
    }
  }

  /** A commander can interrupt routine duty without diverting a queued or explicit order. */
  isOnPatrol(unitId: number): boolean {
    const entry = this.entries.get(unitId);
    if (!entry || entry.manual || entry.mode === 'idle' || entry.mode === 'off') return false;
    const u = this.host.sim?.unitById?.get(unitId);
    return !!u && u.stance !== 'hold' && isUnitAvailable(u) && this.followsOwnMove(u, entry);
  }

  /** A player order reached these units: any UGV among them follows it and stops patrolling for now. */
  noteManualOrder(unitIds: number | readonly number[]): void {
    const sim = this.host.sim;
    if (this.ordering || !sim || sim.isNetClient) return;
    let changed = false;
    for (const id of Array.isArray(unitIds) ? unitIds : [unitIds as number]) {
      const u = sim.unitById?.get(id);
      if (!u || u.hp <= 0 || !isPatrolUgvType(u.type) || !isPatrolTeam(sim, u.team)) continue;
      const entry = this.ensure(u.id);
      if (entry.mode === 'off') continue;
      // Drop the patrol hop first so a queued order runs at once instead of waiting behind it.
      if (
        (entry.mode === 'travel' || entry.mode === 'return' || entry.mode === 'defend') &&
        this.followsOwnMove(u, entry)
      )
        this.stop(u);
      changed ||= !entry.manual || entry.mode !== 'idle';
      entry.manual = true;
      entry.idleFor = 0;
      entry.mode = 'idle';
    }
    if (changed) this.host.markNetDirty();
  }

  /**
   * A new unit left its factory for the rally point. A rally point inside a base keeps the unit on
   * patrol duty: it drives there and starts patrolling. One outside leaves the unit to the player.
   */
  noteRallyOrder(unitId: number): void {
    const sim = this.host.sim;
    if (!sim || sim.isNetClient) return;
    const u = sim.unitById?.get(unitId);
    if (!u || u.hp <= 0 || !isPatrolUgvType(u.type) || !isPatrolTeam(sim, u.team)) return;
    const goal = u.moveGoal;
    if (!this.isEnabled(unitId) || !goal || u.state !== 'ATTACK_MOVE') return;
    const area = this.buildArea(u.team);
    if (!area || nearestBase(area, goal.x, goal.z).depth < 0) return;
    const entry = this.ensure(u.id);
    entry.manual = false;
    entry.idleFor = 0;
    entry.mode = 'travel';
    entry.goalX = goal.x;
    entry.goalZ = goal.z;
    entry.until = this.now() + UGV_PATROL_TRAVEL_TIMEOUT_S;
    this.host.markNetDirty();
  }

  update(dt: number): void {
    const sim = this.host.sim;
    if (!sim || sim.isNetClient) return;
    if ((sim.tick ?? 0) % UGV_PATROL_PASS_TICKS !== UGV_PATROL_PASS_OFFSET) return;
    const passDt = dt * UGV_PATROL_PASS_TICKS;

    const byTeam = new Map<number, UgvUnit[]>();
    const live = new Set<number>();
    for (const u of sim.units || []) {
      if (u?.hp > 0 && u.passengers) for (const p of u.passengers) if (!this.isEnabled(p.id)) live.add(p.id);
      if (!u || u.hp <= 0 || !isPatrolUgvType(u.type) || !isPatrolTeam(sim, u.team)) continue;
      live.add(u.id);
      if (!this.isEnabled(u.id)) continue;
      const list = byTeam.get(u.team);
      if (list) list.push(u);
      else byTeam.set(u.team, [u]);
    }
    let changed = false;
    for (const id of Array.from(this.entries.keys())) {
      if (!live.has(id)) {
        this.entries.delete(id);
        changed = true;
      }
    }
    const now = this.now();
    for (const [team, list] of byTeam) {
      const area = this.buildArea(team);
      for (const u of list) {
        if (this.runUnit(u, area, passDt, now)) changed = true;
      }
    }
    if (changed) this.host.markNetDirty();
  }

  serialize(): UgvPatrolEntry[] {
    return Array.from(this.entries.values(), (e) => ({ ...e }));
  }

  restore(raw: unknown): void {
    this.entries = new Map();
    for (const item of Array.isArray(raw) ? raw : []) {
      const e = entryFrom(item as Partial<UgvPatrolEntry> | null);
      if (e) this.entries.set(e.unitId, e);
    }
  }

  packNet(): UgvPatrolNetRow[] {
    return Array.from(this.entries.values(), (e): UgvPatrolNetRow => [
      e.unitId,
      MODE_CODES.indexOf(e.mode),
      e.manual ? 1 : 0,
    ]);
  }

  applyNet(rows: unknown): void {
    if (!Array.isArray(rows)) return;
    const next = new Map<number, UgvPatrolEntry>();
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const known = typeof row[0] === 'number' ? this.entries.get(row[0]) : undefined;
      const e = entryFrom({
        ...known,
        unitId: row[0] as number,
        mode: MODE_CODES[Number(row[1])],
        manual: row[2] === 1,
      });
      if (e) next.set(e.unitId, e);
    }
    this.entries = next;
  }

  private now(): number {
    return this.host.sim?.time ?? 0;
  }

  private ensure(unitId: number): UgvPatrolEntry {
    let e = this.entries.get(unitId);
    if (!e) {
      e = blankEntry(unitId);
      this.entries.set(unitId, e);
    }
    return e;
  }

  private rand(entry: UgvPatrolEntry): number {
    return ugvPatrolHash(entry.unitId, entry.seq++);
  }

  /** The team's bases: the groups of joined influence circles that hold one of its finished yards. */
  private buildArea(team: number): PatrolArea | null {
    const sim = this.host.sim;
    const all = sim?.getInfluenceSources?.(team);
    if (!sim || !all || all.length === 0) return null;
    const yards = (sim.buildings || []).filter(
      (b) => b && b.hp > 0 && b.team === team && b.type === 'yard' && (b.buildProgress ?? 1) >= 1
    );
    if (yards.length === 0) return null;
    const label = labelJoined(all);
    const kept = new Map<number, UgvInfluenceSource[]>();
    for (const y of yards) {
      for (let i = 0; i < all.length; i++) {
        if (!kept.has(label[i]) && Math.hypot(all[i].x - y.x, all[i].z - y.z) <= all[i].radiusWorld) {
          kept.set(label[i], []);
        }
      }
    }
    if (kept.size === 0) return null;
    for (let i = 0; i < all.length; i++) kept.get(label[i])?.push(all[i]);
    return {
      bases: Array.from(kept.keys())
        .sort((a, b) => a - b)
        .map((k) => kept.get(k)!),
      alliance: sim._getAlliance ? sim._getAlliance(team) : team,
      aprons: sim._ensureExitApronGrid ? sim._ensureExitApronGrid() : null,
    };
  }

  /** True when `tx, tz` and its four neighbours are open ground for the team and off every exit apron. */
  private isOpenTile(area: PatrolArea, team: number, movementClass: string, tx: number, tz: number): boolean {
    const walkable = this.host.sim?.pathfinder?.isTileWalkable;
    const opts = { teamAlliance: area.alliance, teamId: team, movementClass };
    const offsets = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1];
    for (let k = 0; k < offsets.length; k += 2) {
      const x = tx + offsets[k];
      const z = tz + offsets[k + 1];
      if (x < 1 || z < 1 || x >= MAP_SIZE - 1 || z >= MAP_SIZE - 1) return false;
      if (area.aprons?.[z * MAP_SIZE + x]) return false;
      if (walkable && !walkable.call(this.host.sim!.pathfinder, x, z, opts)) return false;
    }
    return true;
  }

  /** A random open point at least `minDepth` inside `base`, or null after a few tries. */
  private pickPoint(
    u: UgvUnit,
    entry: UgvPatrolEntry,
    area: PatrolArea,
    base: UgvInfluenceSource[],
    minDepth: number,
    minHop: number
  ): { x: number; z: number } | null {
    const movementClass = u.movementClass || (u.maglev ? 'hover' : 'ground');
    for (let attempt = 0; attempt < PICK_TRIES; attempt++) {
      const src = base[Math.min(base.length - 1, Math.floor(this.rand(entry) * base.length))];
      const ang = this.rand(entry) * Math.PI * 2;
      const reach = Math.max(0, src.radiusWorld - minDepth) * Math.sqrt(this.rand(entry));
      const x = Math.min(WORLD_SIZE - 2, Math.max(2, src.x + Math.cos(ang) * reach));
      const z = Math.min(WORLD_SIZE - 2, Math.max(2, src.z + Math.sin(ang) * reach));
      if (depthIn(base, x, z) < minDepth || Math.hypot(x - u.x, z - u.z) < minHop) continue;
      const tx = Math.floor(x / TILE_SIZE);
      const tz = Math.floor(z / TILE_SIZE);
      if (!this.isOpenTile(area, u.team, movementClass, tx, tz)) continue;
      // The pathfinder preserves exact destinations on open ground. Keep
      // each unit's sampled point so different draws in one tile stay distinct.
      return { x, z };
    }
    return null;
  }

  /** Gives an automation order: it does not count as the player's. */
  private order(fn: () => void): void {
    this.ordering = true;
    try {
      fn();
    } finally {
      this.ordering = false;
    }
  }

  /** Moves the unit; true when the move found no ground route. */
  private moveTo(u: UgvUnit, entry: UgvPatrolEntry, x: number, z: number, attackMove: boolean): boolean {
    const issueMove = this.host.sim?.issueMove;
    if (!issueMove) return true;
    this.order(() => issueMove.call(this.host.sim, [u.id], x, z, { attackMove }));
    entry.goalX = x;
    entry.goalZ = z;
    return u.pathBlocked === true && Math.hypot(x - u.x, z - u.z) > 1.5;
  }

  private stop(u: UgvUnit): void {
    const issueStop = this.host.sim?.issueStop;
    if (issueStop) this.order(() => issueStop.call(this.host.sim, [u.id]));
  }

  /** True while the unit still follows the move the automation gave it. */
  private followsOwnMove(u: UgvUnit, entry: UgvPatrolEntry): boolean {
    if (u.attackTargetId != null || hasQueuedOrders(u)) return false;
    if (u.state === 'IDLE') return true;
    const expected = entry.mode === 'return' ? 'MOVING' : 'ATTACK_MOVE';
    const g = u.moveGoal;
    return u.state === expected && !!g && Math.hypot(g.x - entry.goalX, g.z - entry.goalZ) <= GOAL_MATCH;
  }

  private startDwell(entry: UgvPatrolEntry, now: number, min: number, max: number): void {
    entry.mode = 'dwell';
    entry.until = now + min + this.rand(entry) * (max - min);
  }

  /** One pass for one unit; true when its mode or owner changed. */
  private runUnit(u: UgvUnit, area: PatrolArea | null, passDt: number, now: number): boolean {
    if (!isUnitAvailable(u)) return false;
    let entry = this.entries.get(u.id);
    if (!entry) {
      // A unit that turns up outside every base (a far rally point, a drop) is the player's to direct.
      entry = this.ensure(u.id);
      entry.manual = area != null && nearestBase(area, u.x, u.z).depth < 0;
      if (!entry.manual) this.startDwell(entry, now, 0.5, 2.5);
      return true;
    }
    const mode = entry.mode;
    const manual = entry.manual;
    this.step(u, entry, area, passDt, now);
    return entry.mode !== mode || entry.manual !== manual;
  }

  private step(u: UgvUnit, entry: UgvPatrolEntry, area: PatrolArea | null, passDt: number, now: number): void {
    const ownMove = entry.mode === 'travel' || entry.mode === 'return' || entry.mode === 'defend';
    if (u.stance === 'hold') {
      if (ownMove && !entry.manual && u.state !== 'IDLE' && this.followsOwnMove(u, entry)) this.stop(u);
      entry.mode = 'idle';
      entry.idleFor = 0;
      return;
    }

    if (entry.manual) {
      if (area && isUnitIdle(u) && nearestBase(area, u.x, u.z).depth >= 0) {
        entry.idleFor += passDt;
        if (entry.idleFor >= UGV_PATROL_MANUAL_RESUME_S) {
          entry.manual = false;
          entry.idleFor = 0;
          this.startDwell(entry, now, 0.5, 2.5);
        }
      } else {
        entry.idleFor = 0;
      }
      return;
    }

    // An order that bypassed the player-order hook still hands the unit to the player.
    if (ownMove ? !this.followsOwnMove(u, entry) : !isUnitIdle(u)) {
      entry.manual = true;
      entry.idleFor = 0;
      entry.mode = 'idle';
      return;
    }
    if (!area) {
      // No base to patrol: a unit finishes the drive it is on, then waits.
      if (u.state === 'IDLE') entry.mode = 'idle';
      return;
    }

    const { base, depth } = nearestBase(area, u.x, u.z);
    if (entry.mode !== 'return' && depth < -UGV_PATROL_LEASH_PAD) {
      const back = this.pickPoint(u, entry, area, base, UGV_PATROL_RETURN_DEPTH, 0);
      if (back && !this.moveTo(u, entry, back.x, back.z, false)) {
        entry.mode = 'return';
        entry.until = now + UGV_PATROL_TRAVEL_TIMEOUT_S;
      } else {
        this.stop(u);
        this.startDwell(entry, now, RETRY_S, RETRY_S);
      }
      return;
    }

    if (ownMove) {
      if (u.state === 'IDLE') {
        if (entry.mode === 'return') this.startDwell(entry, now, UGV_PATROL_RETURN_REST_S, UGV_PATROL_RETURN_REST_S);
        else this.startDwell(entry, now, UGV_PATROL_DWELL_MIN_S, UGV_PATROL_DWELL_MAX_S);
        return;
      }
      if (now < entry.until) return;
    } else if (entry.mode === 'dwell' && now < entry.until) {
      return;
    }

    const next = this.pickPoint(u, entry, area, base, PATROL_EDGE_MARGIN, MIN_HOP);
    if (next && !this.moveTo(u, entry, next.x, next.z, true)) {
      entry.mode = 'travel';
      entry.until = now + UGV_PATROL_TRAVEL_TIMEOUT_S;
      return;
    }
    if (next) this.stop(u);
    this.startDwell(entry, now, RETRY_S, RETRY_S);
  }
}
