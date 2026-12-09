/**
 * Tow rig auto-salvage for human teams, every faction.
 *
 * Each free rig claims its own wreck or crashed hulk that the team can see right now, tows it to the
 * nearest drop-off, and goes back to guarding the team's harvesters and salvagers between jobs. A
 * rig gives up a claimed wreck that drops out of the team's sight. A player order (move, attack,
 * patrol, stop) takes the rig over until it has sat idle for a few seconds; Hold stance turns the
 * automation off for that rig. A wreck a rig cannot reach, or that sits under enemy guns, is skipped
 * by every rig on the team for a while. AI teams keep the squad commander's own tow logic, net
 * clients never run this, and Tactical Gauntlet commando rigs are left alone.
 *
 * Rigs are light and keep out of fights. They only claim wrecks near the team's own buildings, and
 * not when the straight route there passes enemy guns the team can see or a spot where a rig was
 * recently hit. A rig that takes a hit drops its job, leaves a hot zone the whole team avoids for a
 * while, and drives home; a badly damaged rig waits at the base. A tow the player ordered still runs
 * under fire, as do the player's own orders.
 *
 * Sight is a plain team-sight test (any allied unit or building whose sight circle covers the
 * point), not the fog grid: only the local team's grid is fresh every tick, and this must decide
 * the same way on the host, in a replay and in a headless run.
 */

import { TILE_SIZE } from '../engine/math.js';
import { BUILDINGS, UNITS } from './config.js';
import { isEnemyUnitConcealedToViewer } from './visibilityHelpers.js';

/** The automation runs one pass every this many sim ticks. */
export const TOW_AUTO_PASS_TICKS = 10;
/** A rig latches when this close; the tow rig's own `towRange` is 6.5. */
export const TOW_AUTO_LATCH_DIST = 6.0;
/** Seconds a rig must sit idle after a player order before the automation takes it back. */
export const TOW_AUTO_MANUAL_RESUME_S = 8;
/** Seconds a claimed wreck may sit outside the team's sight before the rig turns back. */
export const TOW_AUTO_LOST_SIGHT_S = 1.5;
/** Seconds between two orders the automation gives the same rig. */
export const TOW_AUTO_REISSUE_S = 1.5;
/** Distance from its escort at which a guarding rig stops chasing and drives back. */
export const TOW_AUTO_GUARD_LEASH = 16;
const GUARD_RING = 4.0;
const GUARD_SLACK = 7.0;
const GUARD_GOAL_DRIFT = 5.0;
const FETCH_RETRIES = 3;
/** Seconds every rig on a team skips a wreck after one of them failed to reach or latch it. */
export const TOW_AUTO_FAIL_COOLDOWN_S = 30;
const DANGER_PAD = 3.0;
/** Seconds a rig that took a hit stays home before it takes another wreck. */
export const TOW_AUTO_RETREAT_S = 20;
/** A hit leaves a hot zone this wide that every rig on the team keeps out of... */
export const TOW_AUTO_HOT_ZONE_RADIUS = 16;
/** ...for this many seconds. */
export const TOW_AUTO_HOT_ZONE_S = 45;
/** Rigs only claim wrecks within this distance of one of their team's own buildings. */
export const TOW_AUTO_HOME_LEASH = 40;
/** Below this share of full health a rig takes no wrecks and waits at the base. */
export const TOW_AUTO_LOW_HP = 0.4;
/** Spacing of the danger checks along the straight route from a rig to a wreck. */
const ROUTE_STEP = 6;
/** A new hit this close to a team's hot zone refreshes that zone instead of adding one. */
const HOT_ZONE_MERGE = 6;
const MAX_HOT_ZONES_PER_TEAM = 24;
/**
 * Share of max hp a rig must lose between passes to count as hit. Gunfire clears it; the slow burn of
 * Vitrix radiation or an acid surge (at most about 7 hp a pass) does not, so a rig parked near a
 * crystal field does not mark its own base as a hot zone.
 */
const HIT_MIN_SHARE = 0.015;
const DROP_OFF_TYPES = new Set(['refinery', 'yard', 'extractor']);
const BASE_ANCHOR_TYPES = ['refinery', 'smelter', 'yard', 'extractor'];

export type TowAutoMode = 'fetch' | 'deliver' | 'guard' | 'retreat';
export type TowAutoTargetKind = 'wreck' | 'hulk' | 'unit';

export interface TowAutoEntry {
  rigId: number;
  mode: TowAutoMode;
  targetKind: TowAutoTargetKind | null;
  targetId: number | null;
  /** The player ordered this job: the rig keeps going when the target drops out of sight. */
  manualJob: boolean;
  /** A player order is in charge of the rig; the automation waits. */
  manual: boolean;
  idleFor: number;
  lostFor: number;
  goalX: number;
  goalZ: number;
  issuedAt: number;
  retries: number;
  /** The rig's hp at the last pass, or -1 before the first; a drop means it was hit. */
  lastHp: number;
  /** Sim time until which the rig stays home after a hit. */
  retreatUntil: number;
}

/** [rig id, mode code, kind code, target id, flags, retreat until, last hp]. */
export type TowAutoNetRow = [number, number, number, number, number, number, number];
/** A spot a team's rigs keep out of until sim time `until`: [team, x, z, until]. */
export type TowAutoHotRow = [number, number, number, number];
/** A target a team's rigs skip until sim time `until`: [team, kind code, target id, until]. */
export type TowAutoFailRow = [number, number, number, number];

type ConcealUnit = Parameters<typeof isEnemyUnitConcealedToViewer>[0];
type ConcealSim = Parameters<typeof isEnemyUnitConcealedToViewer>[1];

interface TowAutoUnit {
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  state?: string;
  stance?: string;
  sight?: number;
  empTimer?: number;
  garrisonedIn?: unknown;
  hasRelicId?: unknown;
  isSalvager?: boolean;
  towingTargetId?: number | null;
  flying?: boolean;
  category?: string;
  maxHp?: number;
  weapon?: { range?: number } | null;
  attackTargetId?: unknown;
  _engagedTargetId?: number | null;
  waypoints?: unknown[];
  patrolPoints?: unknown[];
  pathBlocked?: boolean;
  [key: string]: unknown;
}

interface TowAutoBuilding {
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  w?: number;
  h?: number;
  sight?: number;
  buildProgress?: number;
  weapon?: { range?: number } | null;
  [key: string]: unknown;
}

interface TowAutoHulk {
  id: number;
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  hp?: number;
  scrapped?: boolean;
  salvaged?: boolean;
  [key: string]: unknown;
}

export interface TowAutoSim {
  tick?: number;
  time?: number;
  isNetClient?: boolean;
  teams?: Array<
    { isHuman?: boolean; defeated?: boolean; isWaveDirector?: boolean; [key: string]: unknown } | null | undefined
  >;
  tacticalGauntlet?: { active?: boolean; [key: string]: unknown } | null;
  units?: TowAutoUnit[];
  buildings?: TowAutoBuilding[];
  wreckage?: Array<{ id: number; x: number; z: number; [key: string]: unknown }>;
  disasters?: { crashedHulks?: TowAutoHulk[]; [key: string]: unknown } | null;
  unitById?: Map<number, TowAutoUnit>;
  isAllyTeam?: (a: number, b: number) => boolean;
  isEnemyTeam?: (a: number, b: number) => boolean;
  issueMove?: (ids: number[], x: number, z: number, opts?: { attackMove?: boolean }) => void;
  issueStop?: (ids: number[]) => void;
  [key: string]: unknown;
}

export interface TowAutoHost {
  readonly sim: TowAutoSim | null | undefined;
  readonly activeTows: ReadonlyArray<{ rigId: number; targetKind: string; targetId: number }>;
  towTarget(rig: TowAutoUnit, target: { id: number; kind: TowAutoTargetKind }): unknown;
  markNetDirty(): void;
}

interface TowCandidate {
  kind: TowAutoTargetKind;
  id: number;
  key: string;
  x: number;
  z: number;
}

interface TeamView {
  team: number;
  sight: number[];
  /** The team's own buildings: wrecks near them are home ground. */
  home: TowAutoBuilding[];
  dropOffs: TowAutoBuilding[];
  /** Visible enemy guns and the team's hot zones, as x, z, radius² triples. */
  danger: number[];
  escorts: TowAutoUnit[];
  anchor: { x: number; z: number; ring: number } | null;
}

const MODE_CODES: TowAutoMode[] = ['guard', 'fetch', 'deliver', 'retreat'];
const KIND_CODES: Array<TowAutoTargetKind | null> = [null, 'wreck', 'hulk', 'unit'];

export function isTowRigUnit(u: { type?: string } | null | undefined): boolean {
  return Boolean(u && (u.type === 'towrig' || (UNITS[u.type ?? ''] as { isTowRig?: boolean } | undefined)?.isTowRig));
}

export function towTargetKey(kind: TowAutoTargetKind, id: number): string {
  return `${kind}:${id}`;
}

function normalizeKind(kind: unknown): TowAutoTargetKind | null {
  return kind === 'wreck' || kind === 'hulk' || kind === 'unit' ? kind : null;
}

function finiteOr(n: unknown, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function newEntry(rigId: number): TowAutoEntry {
  return {
    rigId,
    mode: 'guard',
    targetKind: null,
    targetId: null,
    manualJob: false,
    manual: false,
    idleFor: 0,
    lostFor: 0,
    goalX: 0,
    goalZ: 0,
    issuedAt: -1e9,
    retries: 0,
    lastHp: -1,
    retreatUntil: -1e9,
  };
}

function isRigIdle(rig: TowAutoUnit): boolean {
  return (
    rig.state === 'IDLE' &&
    rig.attackTargetId == null &&
    !(Array.isArray(rig.waypoints) && rig.waypoints.length > 0) &&
    !(Array.isArray(rig.patrolPoints) && rig.patrolPoints.length > 0)
  );
}

function isRigAvailable(rig: TowAutoUnit): boolean {
  return rig.hp > 0 && !((rig.empTimer || 0) > 0) && rig.garrisonedIn == null && rig.hasRelicId == null;
}

function buildingEdgeDist(x: number, z: number, b: TowAutoBuilding): number {
  const halfW = (b.w || 2) * TILE_SIZE * 0.5;
  const halfH = (b.h || 2) * TILE_SIZE * 0.5;
  return Math.hypot(Math.max(0, Math.abs(x - b.x) - halfW), Math.max(0, Math.abs(z - b.z) - halfH));
}

function hulkPos(h: TowAutoHulk): { x: number; z: number } {
  return { x: finiteOr(h.x, finiteOr(h.wx, 0)), z: finiteOr(h.z, finiteOr(h.wz, 0)) };
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

/** True when `row` is an array whose first `count` entries are all finite numbers. */
function isFiniteRow(row: unknown, count: number): row is number[] {
  if (!Array.isArray(row) || row.length < count) return false;
  for (let i = 0; i < count; i++) if (!isFiniteNumber(row[i])) return false;
  return true;
}

function isValidId(id: unknown): id is number {
  return isFiniteNumber(id);
}

function failMemoryKey(team: number, key: string): string {
  return `${team}|${key}`;
}

function entryStateKey(e: TowAutoEntry): string {
  return `${e.mode}|${e.targetKind}|${e.targetId}|${e.manual}|${e.manualJob}|${e.retreatUntil}`;
}

function maxHpOf(rig: TowAutoUnit): number {
  return typeof rig.maxHp === 'number' && rig.maxHp > 0 ? rig.maxHp : (UNITS[rig.type]?.hp ?? 0);
}

function isLowHealth(rig: TowAutoUnit): boolean {
  const max = maxHpOf(rig);
  return max > 0 && rig.hp < max * TOW_AUTO_LOW_HP;
}

interface HotZone {
  team: number;
  x: number;
  z: number;
  until: number;
}

export class TowRigAutomation {
  entries = new Map<number, TowAutoEntry>();
  /** `team|kind:id` -> sim time until which that team's rigs leave the target alone. */
  failed = new Map<string, number>();
  /** Spots where a team's rigs were hit, in the order they were first recorded. */
  hotZones: HotZone[] = [];
  /** Set when a pass adds or refreshes a hot zone, so the guests hear about it. Never saved. */
  private hotZonesChanged = false;
  private issuing = false;
  private readonly host: TowAutoHost;

  constructor(host: TowAutoHost) {
    this.host = host;
  }

  /** True when this team's tow rigs run on their own. */
  isTeamAutomated(team: number): boolean {
    const sim = this.host.sim;
    if (!sim || sim.isNetClient || sim.tacticalGauntlet?.active) return false;
    const t = sim.teams?.[team];
    return Boolean(t && t.isHuman && !t.defeated && !t.isWaveDirector);
  }

  /** True while this rig is actively retreating from ambush fire and must not auto-chase enemies. */
  isRetreating(rigId: number): boolean {
    return this.entries.get(rigId)?.mode === 'retreat';
  }

  /** A player order reached these units: any tow rig among them follows it and stops auto-salvage for now. */
  noteManualOrder(unitIds: number | readonly number[]): void {
    if (this.issuing) return;
    const sim = this.host.sim;
    if (!sim || sim.isNetClient) return;
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds as number];
    for (let i = 0; i < ids.length; i++) {
      const rig = sim.unitById?.get(ids[i]);
      if (!rig || rig.hp <= 0 || !isTowRigUnit(rig) || !this.isTeamAutomated(rig.team)) continue;
      const entry = this.ensure(rig.id);
      entry.manual = true;
      entry.idleFor = 0;
      this.release(entry);
    }
  }

  /**
   * The player sent a rig after a wreck, hulk or stunned enemy that is out of tow range: drive there
   * and latch. The team must see the target now; one it cannot see is refused the same way as an id
   * that names nothing. Crashed hulks need live sight too: the sim keeps no per-team memory of them
   * that is the same on the host, in a replay and in a headless run.
   */
  orderFetch(rig: TowAutoUnit, target: { id: number; kind?: unknown }): boolean {
    if (!rig || rig.hp <= 0 || !isTowRigUnit(rig) || !this.isTeamAutomated(rig.team)) return false;
    if (rig.towingTargetId != null || !target || !isValidId(target.id)) return false;
    const view = this.buildView(rig.team);
    const found = this.resolveTarget(rig.team, target.id, normalizeKind(target.kind), view);
    if (!found) return false;
    const sim = this.host.sim;
    const entry = this.ensure(rig.id);
    // A teammate's claim on the same target moves to this rig; other teams keep theirs.
    for (const other of this.entries.values()) {
      if (other === entry || other.mode !== 'fetch' || other.targetKind !== found.kind || other.targetId !== found.id) {
        continue;
      }
      if (sim?.unitById?.get(other.rigId)?.team === rig.team) this.release(other);
    }
    entry.manual = false;
    entry.idleFor = 0;
    entry.mode = 'fetch';
    entry.targetKind = found.kind;
    entry.targetId = found.id;
    entry.manualJob = true;
    entry.lostFor = 0;
    entry.retries = 0;
    this.sendFetch(rig, entry, found, this.now());
    this.host.markNetDirty();
    return true;
  }

  update(dt: number): void {
    const sim = this.host.sim;
    if (!sim || sim.isNetClient) return;
    if ((sim.tick ?? 0) % TOW_AUTO_PASS_TICKS !== 0) return;
    const passDt = dt * TOW_AUTO_PASS_TICKS;
    const units = sim.units || [];

    const rigsByTeam = new Map<number, TowAutoUnit[]>();
    const live = new Set<number>();
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || !isTowRigUnit(u) || !this.isTeamAutomated(u.team)) continue;
      live.add(u.id);
      const list = rigsByTeam.get(u.team);
      if (list) list.push(u);
      else rigsByTeam.set(u.team, [u]);
    }
    let dirty = this.pruneFailed(this.now());
    if (this.pruneHotZones(this.now())) dirty = true;
    this.hotZonesChanged = false;
    for (const id of Array.from(this.entries.keys())) {
      if (!live.has(id)) {
        this.entries.delete(id);
        dirty = true;
      }
    }
    for (const [team, rigs] of rigsByTeam) {
      if (this.runTeam(team, rigs, passDt)) dirty = true;
    }
    if (dirty || this.hotZonesChanged) this.host.markNetDirty();
  }

  serialize(): TowAutoEntry[] {
    return Array.from(this.entries.values()).map((e) => ({ ...e }));
  }

  restore(raw: unknown): void {
    this.entries.clear();
    if (!Array.isArray(raw)) return;
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i] as Partial<TowAutoEntry> | null | undefined;
      if (!r || typeof r.rigId !== 'number' || !Number.isFinite(r.rigId)) continue;
      const e = newEntry(r.rigId);
      e.mode = r.mode === 'fetch' || r.mode === 'deliver' || r.mode === 'retreat' ? r.mode : 'guard';
      e.targetKind = normalizeKind(r.targetKind);
      e.targetId = typeof r.targetId === 'number' && Number.isFinite(r.targetId) ? r.targetId : null;
      if (e.targetKind == null || e.targetId == null) {
        e.targetKind = null;
        e.targetId = null;
      }
      e.manualJob = Boolean(r.manualJob);
      e.manual = Boolean(r.manual);
      e.idleFor = finiteOr(r.idleFor, 0);
      e.lostFor = finiteOr(r.lostFor, 0);
      e.goalX = finiteOr(r.goalX, 0);
      e.goalZ = finiteOr(r.goalZ, 0);
      e.issuedAt = finiteOr(r.issuedAt, -1e9);
      e.retries = finiteOr(r.retries, 0);
      e.lastHp = finiteOr(r.lastHp, -1);
      e.retreatUntil = finiteOr(r.retreatUntil, -1e9);
      this.entries.set(e.rigId, e);
    }
  }

  /** Hot zones as rows in the order they were recorded, for saves and net snapshots alike. */
  serializeHotZones(): TowAutoHotRow[] {
    return this.hotZones.map((h) => [h.team, h.x, h.z, h.until]);
  }

  restoreHotZones(raw: unknown): void {
    this.hotZones = [];
    if (!Array.isArray(raw)) return;
    for (let i = 0; i < raw.length; i++) {
      const row: unknown = raw[i];
      if (!isFiniteRow(row, 4)) continue;
      this.hotZones.push({ team: row[0], x: row[1], z: row[2], until: row[3] });
    }
  }

  /** Failure memory as rows sorted by team, kind and id, for saves and net snapshots alike. */
  serializeFailed(): TowAutoFailRow[] {
    const rows: TowAutoFailRow[] = [];
    for (const [k, until] of this.failed) {
      const bar = k.indexOf('|');
      const colon = k.indexOf(':', bar);
      const kind = normalizeKind(k.slice(bar + 1, colon));
      if (!kind) continue;
      rows.push([Number(k.slice(0, bar)), KIND_CODES.indexOf(kind), Number(k.slice(colon + 1)), until]);
    }
    rows.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    return rows;
  }

  restoreFailed(raw: unknown): void {
    this.failed.clear();
    if (!Array.isArray(raw)) return;
    for (let i = 0; i < raw.length; i++) {
      const row = raw[i] as unknown[];
      if (!Array.isArray(row) || !isValidId(row[0]) || !isValidId(row[2]) || !isValidId(row[3])) continue;
      const kind = KIND_CODES[Number(row[1])];
      if (!kind) continue;
      this.failed.set(failMemoryKey(row[0], towTargetKey(kind, row[2])), row[3]);
    }
  }

  packNet(): TowAutoNetRow[] {
    const rows: TowAutoNetRow[] = [];
    for (const e of this.entries.values()) {
      rows.push([
        e.rigId,
        MODE_CODES.indexOf(e.mode),
        KIND_CODES.indexOf(e.targetKind),
        e.targetId ?? -1,
        (e.manual ? 1 : 0) | (e.manualJob ? 2 : 0),
        e.retreatUntil,
        e.lastHp,
      ]);
    }
    return rows;
  }

  applyNet(rows: unknown): void {
    if (!Array.isArray(rows)) return;
    const next = new Map<number, TowAutoEntry>();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as unknown[];
      if (!Array.isArray(row) || typeof row[0] !== 'number') continue;
      const e = this.entries.get(row[0]) ?? newEntry(row[0]);
      e.mode = MODE_CODES[Number(row[1])] ?? 'guard';
      e.targetKind = KIND_CODES[Number(row[2])] ?? null;
      e.targetId = e.targetKind && typeof row[3] === 'number' && row[3] >= 0 ? row[3] : null;
      const flags = Number(row[4]) || 0;
      e.manual = (flags & 1) !== 0;
      e.manualJob = (flags & 2) !== 0;
      e.retreatUntil = finiteOr(row[5], -1e9);
      e.lastHp = finiteOr(row[6], -1);
      next.set(e.rigId, e);
    }
    this.entries = next;
  }

  /** A player tow latched: the rig is the automation's again, so it hauls the load home. */
  noteLatched(rigId: number): void {
    const entry = this.entries.get(rigId);
    if (!entry) return;
    entry.manual = false;
    entry.idleFor = 0;
  }

  private hasRepairWork(rig: TowAutoUnit): boolean {
    const sim = this.host.sim;
    const def = UNITS[rig.type] as { repairRate?: number; towRange?: number } | undefined;
    if (!sim || !(def?.repairRate && def.repairRate > 0)) return false;
    const reach = def.towRange ?? 6.5;
    const units = sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const o = units[i];
      if (!o || o.id === rig.id || o.hp <= 0 || o.flying || o.category !== 'vehicle') continue;
      if (typeof o.maxHp !== 'number' || o.hp >= o.maxHp) continue;
      if (!(sim.isAllyTeam ? sim.isAllyTeam(rig.team, o.team) : o.team === rig.team)) continue;
      if (Math.hypot(o.x - rig.x, o.z - rig.z) <= reach) return true;
    }
    return false;
  }

  private now(): number {
    return this.host.sim?.time ?? 0;
  }

  private isFailed(team: number, key: string, now: number): boolean {
    const until = this.failed.get(failMemoryKey(team, key));
    return until !== undefined && now < until;
  }

  /** Every rig on `team` leaves this target alone for a while. */
  private fail(team: number, entry: TowAutoEntry, key: string, now: number): void {
    this.release(entry);
    this.failed.set(failMemoryKey(team, key), now + TOW_AUTO_FAIL_COOLDOWN_S);
    this.host.markNetDirty();
  }

  private pruneFailed(now: number): boolean {
    let pruned = false;
    for (const [k, until] of Array.from(this.failed)) {
      if (now >= until) {
        this.failed.delete(k);
        pruned = true;
      }
    }
    return pruned;
  }

  private pruneHotZones(now: number): boolean {
    const before = this.hotZones.length;
    this.hotZones = this.hotZones.filter((h) => now < h.until);
    return this.hotZones.length !== before;
  }

  /** A rig on `team` was hit at (x, z): its teammates keep out of there for a while. */
  private addHotZone(team: number, x: number, z: number, now: number): void {
    const until = now + TOW_AUTO_HOT_ZONE_S;
    this.hotZonesChanged = true;
    let count = 0;
    let oldest = -1;
    for (let i = 0; i < this.hotZones.length; i++) {
      const h = this.hotZones[i];
      if (h.team !== team) continue;
      if (Math.hypot(h.x - x, h.z - z) <= HOT_ZONE_MERGE) {
        h.until = until;
        return;
      }
      count++;
      if (oldest < 0 || h.until < this.hotZones[oldest].until) oldest = i;
    }
    if (count >= MAX_HOT_ZONES_PER_TEAM && oldest >= 0) this.hotZones.splice(oldest, 1);
    this.hotZones.push({ team, x, z, until });
  }

  /** Compares the rig's hp with the last pass; a drop is a hit, which marks a hot zone for the team. */
  private noteHits(rig: TowAutoUnit, entry: TowAutoEntry, now: number): boolean {
    const hit = entry.lastHp >= 0 && rig.hp < entry.lastHp - Math.max(0.5, maxHpOf(rig) * HIT_MIN_SHARE);
    entry.lastHp = rig.hp;
    if (hit) this.addHotZone(rig.team, rig.x, rig.z, now);
    return hit;
  }

  /** The rig drops what it was doing (a claimed wreck is skipped by the whole team) and heads home. */
  private startRetreat(rig: TowAutoUnit, entry: TowAutoEntry, view: TeamView, now: number, hit: boolean): void {
    if (entry.mode === 'fetch' && entry.targetKind && entry.targetId != null) {
      this.fail(rig.team, entry, towTargetKey(entry.targetKind, entry.targetId), now);
    } else {
      this.release(entry);
    }
    entry.mode = 'retreat';
    if (hit) entry.retreatUntil = Math.max(entry.retreatUntil, now + TOW_AUTO_RETREAT_S);
    entry.issuedAt = -1e9;
    this.goHome(rig, entry, view, now);
  }

  /** Where a rig waits when it is home: a spot on the ring round the base anchor, spread by rig id. */
  private homeSpot(
    rig: TowAutoUnit,
    view: TeamView
  ): { x: number; z: number; cx: number; cz: number; ring: number } | null {
    let cx: number;
    let cz: number;
    let ring: number;
    if (view.anchor) {
      cx = view.anchor.x;
      cz = view.anchor.z;
      ring = view.anchor.ring;
    } else {
      const drop = this.nearestDropOff(view, rig.x, rig.z);
      if (!drop) return null;
      cx = drop.x;
      cz = drop.z;
      ring = Math.max(drop.w || 2, drop.h || 2) * TILE_SIZE * 0.5 + GUARD_RING;
    }
    const angle = (rig.id % 12) * ((Math.PI * 2) / 12) + 0.6;
    return { x: cx + Math.cos(angle) * ring, z: cz + Math.sin(angle) * ring, cx, cz, ring };
  }

  /** A plain move home, so the rig does not stop to trade shots on the way. */
  private goHome(rig: TowAutoUnit, entry: TowAutoEntry, view: TeamView, now: number): void {
    const spot = this.homeSpot(rig, view);
    if (!spot) {
      // No base left to go to: stop rather than keep the last order, which may be the trip it was hit on.
      if (!isRigIdle(rig)) this.halt(rig);
      return;
    }
    if (now - entry.issuedAt < TOW_AUTO_REISSUE_S) return;
    const drift = Math.hypot(entry.goalX - spot.x, entry.goalZ - spot.z);
    if (Math.hypot(rig.x - spot.cx, rig.z - spot.cz) <= spot.ring + GUARD_SLACK) {
      // Already home: only cut short a trip back out, such as the job it was hit on.
      if (!isRigIdle(rig) && drift > GUARD_GOAL_DRIFT) this.issue(rig, entry, spot.x, spot.z, false, now);
      return;
    }
    if (isRigIdle(rig) || rig.state === 'ATTACKING' || rig._engagedTargetId != null || drift > GUARD_GOAL_DRIFT) {
      this.issue(rig, entry, spot.x, spot.z, false, now);
    }
  }

  /** True when the straight line from (x0, z0) to (x1, z1), ends included, crosses danger. */
  private routeInDanger(view: TeamView, x0: number, z0: number, x1: number, z1: number): boolean {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(len / ROUTE_STEP));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.inDanger(view, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return true;
    }
    return false;
  }

  /** True when (x, z) is within the home leash of one of the team's own buildings. */
  private nearHome(view: TeamView, x: number, z: number): boolean {
    for (let i = 0; i < view.home.length; i++) {
      if (buildingEdgeDist(x, z, view.home[i]) <= TOW_AUTO_HOME_LEASH) return true;
    }
    return false;
  }

  /** Halts a rig the automation had sent somewhere; the order does not count as the player's. */
  private halt(rig: TowAutoUnit): void {
    const sim = this.host.sim;
    if (sim?.issueStop) this.own(() => sim.issueStop!([rig.id]));
  }

  /**
   * Drives a rig at its claimed target. The path is worked out inside the move order, so a target
   * with no ground route is known at once: the team marks it as failed and the rig stops, or for a
   * player's tow order keeps the move as a plain player order.
   */
  private sendFetch(rig: TowAutoUnit, entry: TowAutoEntry, target: TowCandidate, now: number): boolean {
    const blocked = this.issue(rig, entry, target.x, target.z, false, now);
    if (!blocked) return true;
    const manualJob = entry.manualJob;
    this.fail(rig.team, entry, target.key, now);
    if (manualJob) {
      entry.manual = true;
      entry.idleFor = 0;
    } else {
      this.halt(rig);
    }
    return false;
  }

  private ensure(rigId: number): TowAutoEntry {
    let e = this.entries.get(rigId);
    if (!e) {
      e = newEntry(rigId);
      this.entries.set(rigId, e);
    }
    return e;
  }

  private release(entry: TowAutoEntry): void {
    entry.mode = 'guard';
    entry.targetKind = null;
    entry.targetId = null;
    entry.manualJob = false;
    entry.lostFor = 0;
    entry.retries = 0;
  }

  /** Runs a sim order without it counting as a player order. */
  private own(order: () => void): void {
    this.issuing = true;
    try {
      order();
    } finally {
      this.issuing = false;
    }
  }

  /** Moves the rig; true when the move found no ground route to the goal. */
  private issue(
    rig: TowAutoUnit,
    entry: TowAutoEntry,
    x: number,
    z: number,
    attackMove: boolean,
    now: number
  ): boolean {
    const sim = this.host.sim;
    if (!sim?.issueMove) return false;
    this.own(() => sim.issueMove!([rig.id], x, z, { attackMove }));
    entry.goalX = x;
    entry.goalZ = z;
    entry.issuedAt = now;
    // The flag is left over from an older move when the goal is within arm's reach.
    return rig.pathBlocked === true && Math.hypot(x - rig.x, z - rig.z) > 1.5;
  }

  private canSee(view: TeamView, x: number, z: number): boolean {
    const s = view.sight;
    for (let i = 0; i < s.length; i += 3) {
      const dx = x - s[i];
      const dz = z - s[i + 1];
      if (dx * dx + dz * dz <= s[i + 2]) return true;
    }
    return false;
  }

  private inDanger(view: TeamView, x: number, z: number): boolean {
    const d = view.danger;
    for (let i = 0; i < d.length; i += 3) {
      const dx = x - d[i];
      const dz = z - d[i + 1];
      if (dx * dx + dz * dz <= d[i + 2]) return true;
    }
    return false;
  }

  private buildView(team: number): TeamView {
    const sim = this.host.sim!;
    const ally = (t: number): boolean => (sim.isAllyTeam ? sim.isAllyTeam(team, t) : t === team);
    const enemy = (t: number): boolean => (sim.isEnemyTeam ? sim.isEnemyTeam(team, t) : t !== team);
    const view: TeamView = { team, sight: [], home: [], dropOffs: [], danger: [], escorts: [], anchor: null };
    const units = sim.units || [];
    const buildings = sim.buildings || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || !ally(u.team)) continue;
      const r = (u.sight || UNITS[u.type]?.sight || 8) * TILE_SIZE;
      view.sight.push(u.x, u.z, r * r);
      if (
        u.team === team &&
        u.garrisonedIn == null &&
        (u.type === 'harvester' || u.type === 'salvager' || u.isSalvager)
      ) {
        view.escorts.push(u);
      }
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || !ally(b.team)) continue;
      const r = (b.sight || BUILDINGS[b.type]?.sight || 8) * TILE_SIZE;
      view.sight.push(b.x, b.z, r * r);
      if (b.team === team) view.home.push(b);
      if (b.team === team && (b.buildProgress ?? 1) >= 1 && DROP_OFF_TYPES.has(b.type)) view.dropOffs.push(b);
    }
    for (let i = 0; i < this.hotZones.length; i++) {
      const h = this.hotZones[i];
      if (h.team === team) view.danger.push(h.x, h.z, TOW_AUTO_HOT_ZONE_RADIUS * TOW_AUTO_HOT_ZONE_RADIUS);
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.type === 'sleeper' || !enemy(b.team)) continue;
      const range = (b.weapon ?? BUILDINGS[b.type]?.weapon)?.range;
      if (!range || !this.canSee(view, b.x, b.z)) continue;
      const r = range + DANGER_PAD;
      view.danger.push(b.x, b.z, r * r);
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || !enemy(u.team)) continue;
      const range = (u.weapon ?? UNITS[u.type]?.weapon)?.range;
      if (!range || !this.canSee(view, u.x, u.z)) continue;
      if (isEnemyUnitConcealedToViewer(u as ConcealUnit, sim as ConcealSim, team)) continue;
      const r = range + DANGER_PAD;
      view.danger.push(u.x, u.z, r * r);
    }
    view.escorts.sort((a, b) => a.id - b.id);
    for (let ti = 0; ti < BASE_ANCHOR_TYPES.length && !view.anchor; ti++) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b || b.hp <= 0 || b.team !== team || b.type !== BASE_ANCHOR_TYPES[ti]) continue;
        view.anchor = { x: b.x, z: b.z, ring: Math.max(b.w || 2, b.h || 2) * TILE_SIZE * 0.5 + GUARD_RING };
        break;
      }
    }
    return view;
  }

  /**
   * The live target for a claim, or null when it is gone or no longer towable. With a `view`, a
   * target the team cannot see counts as gone.
   */
  private resolveTarget(
    team: number,
    id: number,
    kind: TowAutoTargetKind | null,
    view?: TeamView
  ): TowCandidate | null {
    const sim = this.host.sim;
    if (!sim || !isValidId(id)) return null;
    const seen = (x: number, z: number): boolean => !view || this.canSee(view, x, z);
    if (kind === 'unit' || kind == null) {
      const u = sim.unitById?.get(id);
      const enemy = u && (sim.isEnemyTeam ? sim.isEnemyTeam(team, u.team) : u.team !== team);
      if (
        u &&
        u.hp > 0 &&
        enemy &&
        (u.empTimer || 0) > 0 &&
        seen(u.x, u.z) &&
        !(view && isEnemyUnitConcealedToViewer(u as ConcealUnit, sim as ConcealSim, team))
      ) {
        return { kind: 'unit', id, key: towTargetKey('unit', id), x: u.x, z: u.z };
      }
      if (kind === 'unit') return null;
    }
    if (kind === 'wreck' || kind == null) {
      const w = (sim.wreckage || []).find((item) => item && item.id === id);
      if (w && seen(w.x, w.z)) return { kind: 'wreck', id, key: towTargetKey('wreck', id), x: w.x, z: w.z };
      if (kind === 'wreck') return null;
    }
    const h = (sim.disasters?.crashedHulks || []).find(
      (item) => item && item.id === id && !item.scrapped && !item.salvaged && (item.hp ?? 1) > 0
    );
    if (!h) return null;
    const p = hulkPos(h);
    if (!seen(p.x, p.z)) return null;
    return { kind: 'hulk', id, key: towTargetKey('hulk', id), x: p.x, z: p.z };
  }

  private nearestDropOff(view: TeamView, x: number, z: number): TowAutoBuilding | null {
    let best: TowAutoBuilding | null = null;
    let bestD = Infinity;
    for (let i = 0; i < view.dropOffs.length; i++) {
      const b = view.dropOffs[i];
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  private runTeam(team: number, rigs: TowAutoUnit[], passDt: number): boolean {
    const now = this.now();
    const view = this.buildView(team);
    let dirty = false;
    const towed = new Set<string>();
    for (let i = 0; i < this.host.activeTows.length; i++) {
      const t = this.host.activeTows[i];
      const kind = normalizeKind(t.targetKind);
      if (kind) towed.add(towTargetKey(kind, t.targetId));
    }

    const free: TowAutoUnit[] = [];
    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      const entry = this.ensure(rig.id);
      const before = entryStateKey(entry);
      if (this.runRig(rig, entry, view, towed, passDt, now)) free.push(rig);
      if (entryStateKey(entry) !== before) dirty = true;
    }

    const assigned = this.assign(free, view, towed, now);
    if (assigned.size > 0) dirty = true;
    const guards = free.filter((r) => !assigned.has(r.id));
    this.guard(guards, view, now);
    return dirty;
  }

  /** One rig's turn in a pass; true when it is free to take a wreck or guard. */
  private runRig(
    rig: TowAutoUnit,
    entry: TowAutoEntry,
    view: TeamView,
    towed: ReadonlySet<string>,
    passDt: number,
    now: number
  ): boolean {
    const hit = this.noteHits(rig, entry, now);
    if (!isRigAvailable(rig)) {
      // Stunned, garrisoned or carrying a relic: a teammate may take the wreck. No orders go to this rig.
      if (entry.mode === 'fetch') this.release(entry);
      return false;
    }
    // Hold stance: only a tow the player ordered still runs, up to the latch.
    if (rig.stance === 'hold' && !(entry.mode === 'fetch' && entry.manualJob)) {
      if (entry.mode !== 'guard') this.releaseAndHalt(rig, entry);
      return false;
    }
    // A player order is in charge below: it runs on even under fire.
    if (entry.manual) {
      // A rig parked by the player stays while it has friendly armor to weld.
      entry.idleFor = isRigIdle(rig) && !this.hasRepairWork(rig) ? entry.idleFor + passDt : 0;
      if (entry.idleFor < TOW_AUTO_MANUAL_RESUME_S) return false;
      entry.manual = false;
      entry.idleFor = 0;
      this.release(entry);
    }
    if (rig.towingTargetId != null) {
      if (rig.stance === 'hold') {
        this.releaseAndHalt(rig, entry);
        return false;
      }
      // Hauling is already the way home; a hit only keeps the rig there afterwards.
      if (hit) entry.retreatUntil = Math.max(entry.retreatUntil, now + TOW_AUTO_RETREAT_S);
      if (entry.mode !== 'deliver') {
        this.release(entry);
        entry.mode = 'deliver';
      }
      this.deliver(rig, entry, view, now);
      return false;
    }
    if (entry.mode === 'deliver') this.release(entry);
    const playerTow = entry.mode === 'fetch' && entry.manualJob;
    if (!playerTow && (hit || (entry.mode !== 'retreat' && (now < entry.retreatUntil || isLowHealth(rig))))) {
      this.startRetreat(rig, entry, view, now, hit);
      return false;
    }
    if (entry.mode === 'retreat') {
      if (now < entry.retreatUntil || isLowHealth(rig)) {
        this.goHome(rig, entry, view, now);
        return false;
      }
      this.release(entry);
    }
    if (entry.mode === 'fetch') this.fetch(rig, entry, view, towed, passDt, now);
    return entry.mode === 'guard';
  }

  /** Drops a fetch or haul the automation was running and stops the rig where it is. */
  private releaseAndHalt(rig: TowAutoUnit, entry: TowAutoEntry): void {
    const wasMoving = entry.mode === 'fetch' || entry.mode === 'deliver' || entry.mode === 'retreat';
    this.release(entry);
    if (wasMoving) this.halt(rig);
  }

  private fetch(
    rig: TowAutoUnit,
    entry: TowAutoEntry,
    view: TeamView,
    towed: ReadonlySet<string>,
    passDt: number,
    now: number
  ): void {
    const target = entry.targetId != null ? this.resolveTarget(rig.team, entry.targetId, entry.targetKind) : null;
    if (!target || towed.has(target.key)) {
      this.release(entry);
      return;
    }
    if (!entry.manualJob) {
      entry.lostFor = this.canSee(view, target.x, target.z) ? 0 : entry.lostFor + passDt;
      if (entry.lostFor >= TOW_AUTO_LOST_SIGHT_S) {
        this.release(entry);
        return;
      }
      if (this.routeInDanger(view, rig.x, rig.z, target.x, target.z)) {
        this.fail(rig.team, entry, target.key, now);
        return;
      }
    }
    const d = Math.hypot(target.x - rig.x, target.z - rig.z);
    if (d <= TOW_AUTO_LATCH_DIST) {
      if (this.host.towTarget(rig, { id: target.id, kind: target.kind })) {
        this.release(entry);
        if (rig.stance === 'hold') {
          // Hold: latch where it stands and wait for the player.
          this.halt(rig);
          return;
        }
        entry.mode = 'deliver';
        this.deliver(rig, entry, view, now);
      } else {
        this.fail(rig.team, entry, target.key, now);
      }
      return;
    }
    const goalDrift = Math.hypot(entry.goalX - target.x, entry.goalZ - target.z);
    const stalled = isRigIdle(rig);
    if ((stalled || goalDrift > 2.0) && now - entry.issuedAt >= TOW_AUTO_REISSUE_S) {
      if (stalled && goalDrift <= 2.0 && ++entry.retries > FETCH_RETRIES) {
        this.fail(rig.team, entry, target.key, now);
        return;
      }
      this.sendFetch(rig, entry, target, now);
    }
  }

  private deliver(rig: TowAutoUnit, entry: TowAutoEntry, view: TeamView, now: number): void {
    const drop = this.nearestDropOff(view, rig.x, rig.z);
    if (!drop || buildingEdgeDist(rig.x, rig.z, drop) <= 3.0) return;
    const goalDrift = Math.hypot(entry.goalX - drop.x, entry.goalZ - drop.z);
    if ((isRigIdle(rig) || goalDrift > 3.0) && now - entry.issuedAt >= TOW_AUTO_REISSUE_S) {
      this.issue(rig, entry, drop.x, drop.z, false, now);
    }
  }

  /** Pairs free rigs with unclaimed wrecks the team can see, nearest pair first. Returns the rigs it sent. */
  private assign(free: TowAutoUnit[], view: TeamView, towed: ReadonlySet<string>, now: number): Set<number> {
    const sent = new Set<number>();
    if (free.length === 0 || view.dropOffs.length === 0) return sent;
    const sim = this.host.sim!;
    const claimed = new Set<string>();
    const teamRigIds = new Set<number>();
    const units = sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u && u.team === view.team && isTowRigUnit(u)) teamRigIds.add(u.id);
    }
    for (const e of this.entries.values()) {
      if (e.mode === 'fetch' && e.targetKind && e.targetId != null && teamRigIds.has(e.rigId)) {
        claimed.add(towTargetKey(e.targetKind, e.targetId));
      }
    }

    const cands: TowCandidate[] = [];
    const consider = (c: TowCandidate): void => {
      if (claimed.has(c.key) || towed.has(c.key) || this.isFailed(view.team, c.key, now)) return;
      if (!this.canSee(view, c.x, c.z) || !this.nearHome(view, c.x, c.z) || this.inDanger(view, c.x, c.z)) return;
      cands.push(c);
    };
    const wrecks = sim.wreckage || [];
    for (let i = 0; i < wrecks.length; i++) {
      const w = wrecks[i];
      if (w) consider({ kind: 'wreck', id: w.id, key: towTargetKey('wreck', w.id), x: w.x, z: w.z });
    }
    const hulks = sim.disasters?.crashedHulks || [];
    for (let i = 0; i < hulks.length; i++) {
      const h = hulks[i];
      if (!h || h.scrapped || h.salvaged || (h.hp ?? 1) <= 0) continue;
      const p = hulkPos(h);
      consider({ kind: 'hulk', id: h.id, key: towTargetKey('hulk', h.id), x: p.x, z: p.z });
    }
    if (cands.length === 0) return sent;

    const pairs: Array<{ d: number; r: number; c: number }> = [];
    for (let r = 0; r < free.length; r++) {
      const rig = free[r];
      for (let c = 0; c < cands.length; c++) {
        const cand = cands[c];
        if (this.routeInDanger(view, rig.x, rig.z, cand.x, cand.z)) continue;
        pairs.push({ d: Math.hypot(cand.x - rig.x, cand.z - rig.z), r, c });
      }
    }
    pairs.sort((a, b) => a.d - b.d || free[a.r].id - free[b.r].id || cands[a.c].id - cands[b.c].id);
    const usedCand = new Set<number>();
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      const rig = free[p.r];
      if (sent.has(rig.id) || usedCand.has(p.c)) continue;
      const cand = cands[p.c];
      const entry = this.entries.get(rig.id)!;
      entry.mode = 'fetch';
      entry.targetKind = cand.kind;
      entry.targetId = cand.id;
      entry.manualJob = false;
      entry.lostFor = 0;
      entry.retries = 0;
      sent.add(rig.id);
      usedCand.add(p.c);
      if (p.d <= TOW_AUTO_LATCH_DIST) this.fetch(rig, entry, view, towed, 0, now);
      else this.sendFetch(rig, entry, cand, now);
    }
    return sent;
  }

  /** Spreads idle rigs over the team's harvesters and salvagers, or rings them round the base when there are none. */
  private guard(rigs: TowAutoUnit[], view: TeamView, now: number): void {
    if (rigs.length === 0) return;
    const sorted = rigs.slice().sort((a, b) => a.id - b.id);
    // Harvesters out where the team has been shot at, or under visible guns, are left to themselves.
    const escorts = view.escorts.filter((e) => !this.inDanger(view, e.x, e.z));
    for (let i = 0; i < sorted.length; i++) {
      const rig = sorted[i];
      const entry = this.entries.get(rig.id)!;
      let cx: number;
      let cz: number;
      let ring: number;
      if (escorts.length > 0) {
        const escort = escorts[i % escorts.length];
        cx = escort.x;
        cz = escort.z;
        ring = GUARD_RING;
      } else if (view.anchor) {
        cx = view.anchor.x;
        cz = view.anchor.z;
        ring = view.anchor.ring;
      } else {
        continue;
      }
      const angle = (i / sorted.length) * Math.PI * 2 + 0.6;
      const gx = cx + Math.cos(angle) * ring;
      const gz = cz + Math.sin(angle) * ring;
      if (now - entry.issuedAt < TOW_AUTO_REISSUE_S) continue;
      const fromCentre = Math.hypot(rig.x - cx, rig.z - cz);
      const fromGoal = Math.hypot(rig.x - gx, rig.z - gz);
      const engaged = rig._engagedTargetId != null || rig.state === 'ATTACKING';
      if (fromCentre > TOW_AUTO_GUARD_LEASH + ring) {
        // Too far out: a plain move ignores fights on the way back.
        if (rig.state !== 'MOVING' || Math.hypot(entry.goalX - gx, entry.goalZ - gz) > GUARD_GOAL_DRIFT) {
          this.issue(rig, entry, gx, gz, false, now);
        }
        continue;
      }
      if (engaged) continue;
      const drift = Math.hypot(entry.goalX - gx, entry.goalZ - gz);
      if (fromGoal > GUARD_SLACK && (isRigIdle(rig) || drift > GUARD_GOAL_DRIFT)) {
        this.issue(rig, entry, gx, gz, true, now);
      }
    }
  }
}
