/**
 * Bridge-side FoW-safe tactical delta tracker, event ring buffer, and last-seen enemy ghost cache
 * (`src/net/webmcp/deltaTracker.ts`).
 *
 * Purely observational: never mutates simulation state or RNG, resets cleanly on new simulations,
 * and computes every event, diff, ghost, and loss strictly from Fog-of-War-filtered views.
 */

import type { EntityLossRecord } from '../../game/types.js';
import type {
  VisibleBuildingSummary,
  VisibleEnemyBuildingSummary,
  VisibleEnemyUnitSummary,
  VisibleSnapshot,
  VisibleUnitSummary,
  WebMcpSimLike,
} from '../webmcp.js';

export const DELTA_EVENT_RING_LIMIT = 250;
export const ENEMY_GHOST_TTL_SEC = 60;
export const ENEMY_GHOST_CAP = 16;
export const BASE_THREAT_RADIUS = 24;

export type DeltaEventType =
  | 'match_started'
  | 'match_ended'
  | 'base_under_attack'
  | 'unit_lost'
  | 'building_lost'
  | 'production_complete'
  | 'research_complete'
  | 'harvester_idle'
  | 'low_power'
  | 'power_restored'
  | 'enemy_spotted'
  | 'enemy_lost_sight';

export interface WebMcpDeltaEvent {
  seq: number;
  tick: number;
  timeSec: number;
  type: DeltaEventType;
  data: Record<string, unknown>;
}

export interface EnemyGhostEntry {
  id: number;
  kind: 'unit' | 'building';
  type: string;
  team: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  lastSeenTick: number;
  lastSeenTimeSec: number;
  ageSec: number;
}

export interface RecentLossSummary {
  kind: 'unit' | 'building';
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  killerTeam: number | null;
  tick: number;
}

interface TrackedOwnUnit {
  passengerCount?: number;
  id: number;
  type: string;
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  state: string;
  movementState?: string;
  engagedTargetId?: number | null;
}

interface TrackedOwnBuilding {
  id: number;
  type: string;
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  constructing: boolean;
  poweredOff: boolean;
  queueLength?: number;
}

interface TrackedEnemy {
  id: number;
  kind: 'unit' | 'building';
  type: string;
  team: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
}

interface TrackedEconomy {
  credits: number;
  alloy: number;
  powerProduced: number;
  powerConsumed: number;
  lowPower: boolean;
  queueBuilding: number;
  queueDroid: number;
  queueVehicle: number;
  queueResearch: number;
  phase: string;
  canCommand: boolean;
}

interface SnapshotBaseline {
  airbornePassengers?: Set<number>;
  tick: number;
  timeSec: number;
  ownUnits: Map<number, TrackedOwnUnit>;
  ownBuildings: Map<number, TrackedOwnBuilding>;
  visibleEnemies: Map<string, TrackedEnemy>;
  economy: TrackedEconomy;
  alertKeys: Set<string>;
}

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function enemyKey(kind: 'unit' | 'building', id: number): string {
  return kind === 'unit' ? `u${id}` : `b${id}`;
}

export type DeltaEventListener = (event: WebMcpDeltaEvent) => void;

export class WebMcpDeltaTracker {
  private _simRef: unknown = null;
  private _localTeam = -1;
  private _eventSeq = 0;
  private _events: WebMcpDeltaEvent[] = [];
  private _knownResearch = new Set<string>();
  private _knownLossKeys = new Set<string>();
  private _ghosts = new Map<string, Omit<EnemyGhostEntry, 'ageSec'>>();
  private _lastBaseline: SnapshotBaseline | null = null;
  private _baselinesByTick: SnapshotBaseline[] = [];
  private _matchStartedEmitted = false;
  private _matchEndedEmitted = false;
  private _listeners = new Set<DeltaEventListener>();

  subscribe(listener: DeltaEventListener): () => void {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  reset(sim: unknown = null, localTeam = -1): void {
    this._simRef = sim;
    this._localTeam = localTeam;
    this._eventSeq = 0;
    this._events = [];
    this._knownResearch.clear();
    this._knownLossKeys.clear();
    this._ghosts.clear();
    this._lastBaseline = null;
    this._baselinesByTick = [];
    this._matchStartedEmitted = false;
    this._matchEndedEmitted = false;
  }

  private _emit(tick: number, timeSec: number, type: DeltaEventType, data: Record<string, unknown>): WebMcpDeltaEvent {
    const ev: WebMcpDeltaEvent = {
      seq: ++this._eventSeq,
      tick,
      timeSec: round1(timeSec),
      type,
      data,
    };
    this._events.push(ev);
    if (this._events.length > DELTA_EVENT_RING_LIMIT) {
      this._events.shift();
    }
    if (this._listeners.size > 0) {
      for (const fn of this._listeners) {
        try {
          fn(ev);
        } catch {}
      }
    }
    return ev;
  }

  /**
   * Reads FoW-safe recent losses from `sim._recentLosses` (own/allied always; enemy only if visible).
   */
  collectRecentLosses(
    sim: WebMcpSimLike,
    localTeam: number,
    isPosVisible: (wx: number, wz: number) => boolean,
    sinceTick = -1
  ): RecentLossSummary[] {
    const raw = (sim as { _recentLosses?: EntityLossRecord[] })._recentLosses;
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const out: RecentLossSummary[] = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (!r) continue;
      if (sinceTick >= 0 && r.tick <= sinceTick) continue;
      const isOwnOrAlly =
        r.team === localTeam || (typeof sim.isAllyTeam === 'function' && Boolean(sim.isAllyTeam(localTeam, r.team)));
      if (!isOwnOrAlly && !isPosVisible(r.x, r.z)) continue;
      out.push({
        kind: r.kind,
        id: r.id,
        type: r.type,
        team: r.team,
        x: round1(r.x),
        z: round1(r.z),
        killerTeam: r.killerTeam,
        tick: r.tick,
      });
    }
    return out;
  }

  /**
   * Advances tracker state against the latest FoW-safe snapshot and returns the current baseline.
   */
  observe(params: {
    sim: WebMcpSimLike;
    localTeam: number;
    snap: VisibleSnapshot;
    economy: TrackedEconomy;
    underAttack: {
      active: boolean;
      buildings?: Array<{
        id: number;
        type: string;
        hp: number;
        maxHp: number;
        x: number;
        z: number;
        recentDamage?: number;
        attackerIds?: number[];
      }>;
      units?: Array<{
        id: number;
        type: string;
        hp: number;
        maxHp: number;
        x: number;
        z: number;
        recentDamage?: number;
        attackerIds?: number[];
      }>;
    };
    alerts: Array<{ type: string; text: string; x: number; z: number; source: string }>;
    isPosVisible: (wx: number, wz: number) => boolean;
  }): SnapshotBaseline {
    const { sim, localTeam, snap, economy, underAttack, alerts, isPosVisible } = params;
    if (this._simRef !== sim || this._localTeam !== localTeam) {
      this.reset(sim, localTeam);
    }

    const tick = snap.tick ?? 0;
    const timeSec = snap.time ?? 0;
    const prev = this._lastBaseline;

    // 1. Build current maps
    const ownUnits = new Map<number, TrackedOwnUnit>();
    let airbornePassengers: Set<number> | undefined;
    for (const u of snap.ownUnits) {
      if (!u.isOwn) continue;
      for (const passenger of u.airlift?.passengers ?? []) (airbornePassengers ??= new Set()).add(passenger.id);
      const uRec = u as VisibleUnitSummary & { movementState?: string; engagedTargetId?: number | null };
      ownUnits.set(u.id, {
        id: u.id,
        type: u.type,
        hp: u.hp,
        maxHp: u.maxHp,
        x: u.x,
        z: u.z,
        state: u.state,
        movementState: uRec.movementState,
        engagedTargetId: uRec.engagedTargetId ?? null,
        ...(u.airlift && { passengerCount: u.airlift.passengers.length }),
      });
    }

    const ownBuildings = new Map<number, TrackedOwnBuilding>();
    for (const b of snap.ownBuildings) {
      if (!b.isOwn) continue;
      const bRec = b as VisibleBuildingSummary & { queueLength?: number };
      ownBuildings.set(b.id, {
        id: b.id,
        type: b.type,
        hp: b.hp,
        maxHp: b.maxHp,
        x: b.x,
        z: b.z,
        constructing: b.constructing,
        poweredOff: b.poweredOff,
        queueLength: bRec.queueLength,
      });
    }

    const visibleEnemies = new Map<string, TrackedEnemy>();
    for (const eu of snap.visibleEnemies.units) {
      visibleEnemies.set(enemyKey('unit', eu.id), {
        id: eu.id,
        kind: 'unit',
        type: eu.type,
        team: eu.team,
        x: eu.x,
        z: eu.z,
        hp: eu.hp,
        maxHp: eu.maxHp,
      });
    }
    for (const eb of snap.visibleEnemies.buildings) {
      visibleEnemies.set(enemyKey('building', eb.id), {
        id: eb.id,
        kind: 'building',
        type: eb.type,
        team: eb.team,
        x: eb.x,
        z: eb.z,
        hp: eb.hp,
        maxHp: eb.maxHp,
      });
    }

    const alertKeys = new Set<string>(alerts.map((a) => `${a.source}|${a.type}|${a.text}|${a.x}|${a.z}`));

    // Match lifecycle events
    if (!this._matchStartedEmitted) {
      this._matchStartedEmitted = true;
      this._emit(tick, timeSec, 'match_started', { mapId: snap.mapId, localTeam });
    }
    if (snap.gameOver && !this._matchEndedEmitted) {
      this._matchEndedEmitted = true;
      this._emit(tick, timeSec, 'match_ended', {
        winner: snap.winner,
        victoryReason: snap.victoryReason,
      });
    }

    // 2. Authoritative sim loss records -> unit_lost / building_lost
    const simLosses = this.collectRecentLosses(sim, localTeam, isPosVisible);
    const simLossOwnIds = new Set<string>();
    for (const loss of simLosses) {
      const lKey = `${loss.kind}:${loss.id}:${loss.tick}`;
      if (loss.team === localTeam) simLossOwnIds.add(`${loss.kind}:${loss.id}`);
      if (this._knownLossKeys.has(lKey)) continue;
      this._knownLossKeys.add(lKey);
      if (loss.team === localTeam) {
        this._emit(loss.tick, timeSec, loss.kind === 'building' ? 'building_lost' : 'unit_lost', {
          id: loss.id,
          type: loss.type,
          x: loss.x,
          z: loss.z,
          killerTeam: loss.killerTeam,
          ...(loss.kind === 'unit' && loss.type === 'harvester' ? { isHarvester: true } : {}),
        });
      } else {
        // Confirmed enemy kill clears any ghost for that enemy
        this._ghosts.delete(enemyKey(loss.kind, loss.id));
      }
    }

    // 3. Diff against previous observation
    if (prev) {
      // Production complete (new own units) & harvester_idle
      for (const [id, u] of ownUnits) {
        const pu = prev.ownUnits.get(id);
        if (!pu && !prev.airbornePassengers?.has(id)) {
          this._emit(tick, timeSec, 'production_complete', { kind: 'unit', id, type: u.type, x: u.x, z: u.z });
        } else if (
          (u.type === 'harvester' || u.type === 'salvager') &&
          u.state.toUpperCase() === 'IDLE' &&
          pu?.state.toUpperCase() !== 'IDLE'
        ) {
          this._emit(tick, timeSec, 'harvester_idle', { id, type: u.type, x: u.x, z: u.z });
        }
      }
      // Fallback vanished own units (when sim._recentLosses wasn't populated, e.g. mock tests)
      for (const [id, pu] of prev.ownUnits) {
        if (!ownUnits.has(id) && !airbornePassengers?.has(id) && !simLossOwnIds.has(`unit:${id}`)) {
          const fallbackKey = `unit:${id}:vanished`;
          if (!this._knownLossKeys.has(fallbackKey)) {
            this._knownLossKeys.add(fallbackKey);
            this._emit(tick, timeSec, 'unit_lost', {
              id: pu.id,
              type: pu.type,
              x: pu.x,
              z: pu.z,
              killerTeam: null,
              ...(pu.type === 'harvester' ? { isHarvester: true } : {}),
            });
          }
        }
      }

      // Building construction completions & vanished building fallback
      for (const [id, b] of ownBuildings) {
        const pb = prev.ownBuildings.get(id);
        if (pb && pb.constructing && !b.constructing) {
          this._emit(tick, timeSec, 'production_complete', { kind: 'building', id, type: b.type, x: b.x, z: b.z });
        }
      }
      for (const [id, pb] of prev.ownBuildings) {
        if (!ownBuildings.has(id) && !simLossOwnIds.has(`building:${id}`)) {
          const fallbackKey = `building:${id}:vanished`;
          if (!this._knownLossKeys.has(fallbackKey)) {
            this._knownLossKeys.add(fallbackKey);
            this._emit(tick, timeSec, 'building_lost', {
              id: pb.id,
              type: pb.type,
              x: pb.x,
              z: pb.z,
              killerTeam: null,
            });
          }
        }
      }

      // Base under attack newly damaged buildings
      for (const db of underAttack.buildings || []) {
        const pb = prev.ownBuildings.get(db.id);
        if (!pb || db.hp < pb.hp) {
          this._emit(tick, timeSec, 'base_under_attack', {
            buildingId: db.id,
            type: db.type,
            hp: db.hp,
            maxHp: db.maxHp,
            x: db.x,
            z: db.z,
            recentDamage: db.recentDamage ?? (pb ? Math.max(0, pb.hp - db.hp) : 0),
            attackerIds: db.attackerIds || [],
          });
        }
      }

      // Low power transitions
      if (economy.lowPower && !prev.economy.lowPower) {
        this._emit(tick, timeSec, 'low_power', {
          powerProduced: economy.powerProduced,
          powerConsumed: economy.powerConsumed,
        });
      } else if (!economy.lowPower && prev.economy.lowPower) {
        this._emit(tick, timeSec, 'power_restored', {
          powerProduced: economy.powerProduced,
          powerConsumed: economy.powerConsumed,
        });
      }

      // Enemy entered / left vision + ghost updates
      const ownAnchors = Array.from(ownBuildings.values());
      const distToOwnBase = (x: number, z: number): number => {
        let best = Infinity;
        for (let i = 0; i < ownAnchors.length; i++) {
          const d = Math.hypot(ownAnchors[i].x - x, ownAnchors[i].z - z);
          if (d < best) best = d;
        }
        return best;
      };

      for (const [key, e] of visibleEnemies) {
        this._ghosts.delete(key);
        if (!prev.visibleEnemies.has(key)) {
          const dist = distToOwnBase(e.x, e.z);
          this._emit(tick, timeSec, 'enemy_spotted', {
            id: e.id,
            kind: e.kind,
            type: e.type,
            team: e.team,
            x: e.x,
            z: e.z,
            nearBase: dist <= BASE_THREAT_RADIUS,
            ...(Number.isFinite(dist) ? { distFromBase: round1(dist) } : {}),
          });
        }
      }
      for (const [key, pe] of prev.visibleEnemies) {
        if (!visibleEnemies.has(key)) {
          const killedNow = simLosses.some((l) => enemyKey(l.kind, l.id) === key);
          if (!killedNow && !isPosVisible(pe.x, pe.z)) {
            this._ghosts.set(key, {
              id: pe.id,
              kind: pe.kind,
              type: pe.type,
              team: pe.team,
              x: pe.x,
              z: pe.z,
              hp: pe.hp,
              maxHp: pe.maxHp,
              lastSeenTick: prev.tick,
              lastSeenTimeSec: round1(prev.timeSec),
            });
          }
          this._emit(tick, timeSec, 'enemy_lost_sight', {
            id: pe.id,
            kind: pe.kind,
            type: pe.type,
            team: pe.team,
            x: pe.x,
            z: pe.z,
            killed: killedNow,
          });
        }
      }
    }

    // Prune expired or now-visible-empty ghosts
    for (const [key, g] of this._ghosts) {
      if (visibleEnemies.has(key) || timeSec - g.lastSeenTimeSec > ENEMY_GHOST_TTL_SEC || isPosVisible(g.x, g.z)) {
        this._ghosts.delete(key);
      }
    }
    if (this._ghosts.size > ENEMY_GHOST_CAP * 2) {
      const sorted = Array.from(this._ghosts.entries()).sort((a, b) => b[1].lastSeenTick - a[1].lastSeenTick);
      this._ghosts = new Map(sorted.slice(0, ENEMY_GHOST_CAP));
    }

    // 4. Research completions
    const ts = sim.teams?.[localTeam];
    const currentResearch = ts?.research ? Array.from(ts.research) : [];
    if (!prev) {
      for (const rId of currentResearch) this._knownResearch.add(rId);
    } else {
      for (const rId of currentResearch) {
        if (!this._knownResearch.has(rId)) {
          this._knownResearch.add(rId);
          this._emit(tick, timeSec, 'research_complete', { id: rId });
        }
      }
    }

    const baseline: SnapshotBaseline = {
      airbornePassengers,
      tick,
      timeSec,
      ownUnits,
      ownBuildings,
      visibleEnemies,
      economy,
      alertKeys,
    };
    this._lastBaseline = baseline;
    // Retain up to 24 historical baselines so callers querying a recent `sinceTick` get exact diffs
    if (this._baselinesByTick.length === 0 || this._baselinesByTick[this._baselinesByTick.length - 1].tick !== tick) {
      this._baselinesByTick.push(baseline);
      if (this._baselinesByTick.length > 24) {
        this._baselinesByTick.shift();
      }
    } else {
      this._baselinesByTick[this._baselinesByTick.length - 1] = baseline;
    }

    return baseline;
  }

  getEnemyGhosts(currentTimeSec: number): EnemyGhostEntry[] {
    const out: EnemyGhostEntry[] = [];
    for (const g of this._ghosts.values()) {
      out.push({
        ...g,
        ageSec: round1(Math.max(0, currentTimeSec - g.lastSeenTimeSec)),
      });
    }
    out.sort((a, b) => b.lastSeenTick - a.lastSeenTick);
    return out.slice(0, ENEMY_GHOST_CAP);
  }

  /**
   * Builds a compact delta relative to `sinceTick` or `sinceEventSeq` (defaults to previous read).
   */
  buildDelta(params: {
    sim: WebMcpSimLike;
    localTeam: number;
    snap: VisibleSnapshot;
    economy: TrackedEconomy;
    underAttack: {
      active: boolean;
      windowSec?: number;
      unitCount?: number;
      buildingCount?: number;
      buildings?: Array<Record<string, unknown>>;
      units?: Array<Record<string, unknown>>;
    };
    alerts: Array<{ type: string; text: string; x: number; z: number; source: string }>;
    isPosVisible: (wx: number, wz: number) => boolean;
    sinceTick?: number;
    sinceEventSeq?: number;
    limit?: number;
  }) {
    const prevBaseline = this._lastBaseline;
    const current = this.observe({
      sim: params.sim,
      localTeam: params.localTeam,
      snap: params.snap,
      economy: params.economy,
      underAttack: params.underAttack as Parameters<WebMcpDeltaTracker['observe']>[0]['underAttack'],
      alerts: params.alerts,
      isPosVisible: params.isPosVisible,
    });

    const limit = Math.max(1, Math.min(100, Number(params.limit) || 40));
    let ref: SnapshotBaseline | null = null;
    let cursorReset = false;

    if (typeof params.sinceTick === 'number' && Number.isFinite(params.sinceTick)) {
      // Find newest retained baseline at or before `sinceTick`
      for (let i = this._baselinesByTick.length - 1; i >= 0; i--) {
        if (this._baselinesByTick[i].tick <= params.sinceTick) {
          ref = this._baselinesByTick[i];
          break;
        }
      }
      if (!ref && this._baselinesByTick.length > 0 && params.sinceTick < this._baselinesByTick[0].tick) {
        cursorReset = true;
      }
    } else {
      ref = prevBaseline;
    }

    const fromTick =
      typeof params.sinceTick === 'number' && Number.isFinite(params.sinceTick)
        ? params.sinceTick
        : ref
          ? ref.tick
          : Math.max(0, current.tick - 1);

    // Filter events by sinceEventSeq or sinceTick
    const oldestEventSeq = this._events[0]?.seq ?? this._eventSeq + 1;
    let matchingEvents: WebMcpDeltaEvent[];
    if (typeof params.sinceEventSeq === 'number' && Number.isFinite(params.sinceEventSeq)) {
      if (params.sinceEventSeq < oldestEventSeq - 1 && this._eventSeq > 0) cursorReset = true;
      matchingEvents = this._events.filter((e) => e.seq > params.sinceEventSeq!);
    } else if (typeof params.sinceTick === 'number' && Number.isFinite(params.sinceTick)) {
      if (this._events.length === DELTA_EVENT_RING_LIMIT && params.sinceTick < this._events[0].tick) {
        cursorReset = true;
      }
      matchingEvents = this._events.filter((e) => e.tick > params.sinceTick!);
    } else {
      matchingEvents = this._events.filter((e) => e.tick > fromTick);
    }
    const truncatedEvents = matchingEvents.length > limit;
    const events = matchingEvents.slice(-limit);

    // Diff own units & buildings
    const changedOwnUnits: Array<Record<string, unknown>> = [];
    const changedOwnBuildings: Array<Record<string, unknown>> = [];
    const enteredEnemies: TrackedEnemy[] = [];
    const leftEnemies: TrackedEnemy[] = [];
    const economyChanges: Record<string, unknown> = {};

    if (ref) {
      for (const [id, u] of current.ownUnits) {
        const pu = ref.ownUnits.get(id);
        if (
          !pu ||
          pu.passengerCount !== u.passengerCount ||
          pu.hp !== u.hp ||
          pu.state !== u.state ||
          pu.movementState !== u.movementState ||
          pu.engagedTargetId !== u.engagedTargetId
        ) {
          changedOwnUnits.push({
            id: u.id,
            type: u.type,
            hp: u.hp,
            maxHp: u.maxHp,
            x: u.x,
            z: u.z,
            state: u.state,
            ...(u.passengerCount != null && { passengerCount: u.passengerCount }),
            ...(u.movementState ? { movementState: u.movementState } : {}),
            ...(u.engagedTargetId != null ? { engagedTargetId: u.engagedTargetId } : {}),
            ...(pu && pu.hp !== u.hp ? { hpDelta: u.hp - pu.hp } : {}),
          });
        }
      }
      for (const [id, b] of current.ownBuildings) {
        const pb = ref.ownBuildings.get(id);
        if (
          !pb ||
          pb.hp !== b.hp ||
          pb.constructing !== b.constructing ||
          pb.poweredOff !== b.poweredOff ||
          pb.queueLength !== b.queueLength
        ) {
          changedOwnBuildings.push({
            id: b.id,
            type: b.type,
            hp: b.hp,
            maxHp: b.maxHp,
            x: b.x,
            z: b.z,
            ...(b.constructing ? { constructing: true } : {}),
            ...(b.poweredOff ? { poweredOff: true } : {}),
            ...(b.queueLength ? { queueLength: b.queueLength } : {}),
            ...(pb && pb.hp !== b.hp ? { hpDelta: b.hp - pb.hp } : {}),
          });
        }
      }
      for (const [key, e] of current.visibleEnemies) {
        if (!ref.visibleEnemies.has(key)) enteredEnemies.push(e);
      }
      for (const [key, pe] of ref.visibleEnemies) {
        if (!current.visibleEnemies.has(key)) leftEnemies.push(pe);
      }
      const ecoKeys = Object.keys(current.economy) as Array<keyof TrackedEconomy>;
      for (const k of ecoKeys) {
        if (current.economy[k] !== ref.economy[k]) {
          economyChanges[k] = current.economy[k];
        }
      }
    } else {
      // First read or reset cursor: report current visible enemies as entered and full compact economy summary
      for (const e of current.visibleEnemies.values()) enteredEnemies.push(e);
      Object.assign(economyChanges, current.economy);
    }

    const newAlerts = ref
      ? params.alerts.filter((a) => !ref!.alertKeys.has(`${a.source}|${a.type}|${a.text}|${a.x}|${a.z}`))
      : params.alerts;

    const recentLosses = this.collectRecentLosses(
      params.sim,
      params.localTeam,
      params.isPosVisible,
      typeof params.sinceTick === 'number' ? params.sinceTick : fromTick
    );

    const truncated =
      truncatedEvents || changedOwnUnits.length > 30 || changedOwnBuildings.length > 20 || enteredEnemies.length > 25;

    return {
      ok: true,
      tick: current.tick,
      timeSec: round1(current.timeSec),
      fromTick,
      eventSeq: this._eventSeq,
      truncated,
      cursorReset,
      phase: current.economy.phase,
      canCommand: current.economy.canCommand,
      economyChanges,
      underAttack: params.underAttack,
      recentLosses: recentLosses.slice(-20),
      events,
      changedOwnUnits: changedOwnUnits.slice(0, 30),
      changedOwnBuildings: changedOwnBuildings.slice(0, 20),
      enemyChanges: {
        entered: enteredEnemies.slice(0, 25),
        left: leftEnemies.slice(0, 25),
      },
      alerts: newAlerts.slice(-10),
    };
  }
}

/**
 * Computes a compact per-base visible threat summary (strictly FoW-safe).
 */
export function buildThreatSummary(
  ownBuildings: readonly VisibleBuildingSummary[],
  visibleEnemyUnits: readonly VisibleEnemyUnitSummary[],
  visibleEnemyBuildings: readonly VisibleEnemyBuildingSummary[]
): {
  totalVisibleEnemies: number;
  basesUnderThreat: number;
  bases: Array<{
    buildingId: number;
    type: string;
    x: number;
    z: number;
    enemyUnitCount: number;
    enemyBuildingCount: number;
    enemyHpTotal: number;
    nearestEnemyDist: number | null;
  }>;
} {
  const anchors = ownBuildings.filter((b) => b.isOwn && (b.type === 'yard' || b.type === 'refinery'));
  const bases = (anchors.length > 0 ? anchors : ownBuildings.filter((b) => b.isOwn).slice(0, 2)).map((b) => {
    let enemyUnitCount = 0;
    let enemyBuildingCount = 0;
    let enemyHpTotal = 0;
    let nearest: number | null = null;
    for (const eu of visibleEnemyUnits) {
      const d = Math.hypot(eu.x - b.x, eu.z - b.z);
      if (d <= BASE_THREAT_RADIUS) {
        enemyUnitCount++;
        enemyHpTotal += eu.hp;
        if (nearest === null || d < nearest) nearest = d;
      }
    }
    for (const eb of visibleEnemyBuildings) {
      const d = Math.hypot(eb.x - b.x, eb.z - b.z);
      if (d <= BASE_THREAT_RADIUS) {
        enemyBuildingCount++;
        enemyHpTotal += eb.hp;
        if (nearest === null || d < nearest) nearest = d;
      }
    }
    return {
      buildingId: b.id,
      type: b.type,
      x: b.x,
      z: b.z,
      enemyUnitCount,
      enemyBuildingCount,
      enemyHpTotal,
      nearestEnemyDist: nearest !== null ? round1(nearest) : null,
    };
  });
  return {
    totalVisibleEnemies: visibleEnemyUnits.length + visibleEnemyBuildings.length,
    basesUnderThreat: bases.filter((b) => b.enemyUnitCount > 0 || b.enemyBuildingCount > 0).length,
    bases,
  };
}
