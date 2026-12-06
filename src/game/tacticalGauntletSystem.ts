/**
 * Tactical Gauntlet — Zero-DOM No-Base Commando RTT Mode System
 *
 * Manages:
 *  - Deterministic SeededRNG state
 *  - Zero-base enforcement helpers (suppresses Yard/building/training while allowing Sapper capture & Skydrop calldowns)
 *  - 3 Strike Loadouts (1P Solo & 2P Co-op split accounting)
 *  - Pending `skydrop_pad` reinforcement pod queue
 *  - Deterministic primary/secondary objective evaluation (`destroy`, `capture`, `reach`, `blackout`) & checkpoints
 *  - Victory (all primary objectives complete) & Defeat (all player combat/specialist units lost and no pending skydrops)
 *  - Deterministic Gold / Silver / Bronze medal scoring
 *  - Save/Restore, Replay v2 keyframes & Host-Authoritative NetSync (`_netVer`)
 */

import { SeededRNG, TILE_SIZE, clamp } from '../engine/math.js';
import {
  TACTICAL_GAUNTLET_CONFIG,
  UNITS,
  getGauntletLoadoutSpec,
  normalizeGauntletCheckpoint,
  normalizeGauntletConfig,
  normalizeGauntletObjective,
} from './config.js';
import type { Simulation } from './simulation.js';
import type {
  GauntletCheckpoint,
  GauntletConfig,
  GauntletLoadoutId,
  GauntletMedal,
  GauntletMedalBreakdown,
  GauntletMedalThresholds,
  GauntletObjective,
  GauntletState,
} from './types.js';

export interface PendingSkydropEntry {
  id: number;
  team: number;
  x: number;
  z: number;
  remainingSec: number;
  squad: string[];
}

interface ObjectiveTargetMemo {
  buildings: number[];
  units: number[];
  landmarks: Array<number | string>;
  salvage: number[];
  transformers: Array<number | string>;
}

const r2 = (n: number): number => Math.round((n || 0) * 100) / 100;

export function isGauntletCombatOrSpecialistUnit(
  unit: { type?: string; hp?: number; isSalvager?: boolean } | null | undefined
): boolean {
  if (!unit || (unit.hp ?? 0) <= 0) return false;
  const t = unit.type || '';
  if (t === 'harvester' || t === 'salvager' || unit.isSalvager) return false;
  if (t === 'mcv' || UNITS[t]?.isMcv) return false;
  return true;
}

export function evaluateGauntletMedal(params: {
  completionTimeSec: number;
  squadAlive: number;
  squadInitial: number;
  secondaryCompleted: number;
  secondaryTotal: number;
  thresholds?: Partial<GauntletMedalThresholds> | null;
}): GauntletMedalBreakdown {
  const def = TACTICAL_GAUNTLET_CONFIG.defaults.medalThresholds;
  const raw = params.thresholds;
  const goldMaxTimeSec =
    typeof raw?.goldMaxTimeSec === 'number' && Number.isFinite(raw.goldMaxTimeSec) && raw.goldMaxTimeSec > 0
      ? raw.goldMaxTimeSec
      : def.goldMaxTimeSec;
  const silverMaxTimeSec =
    typeof raw?.silverMaxTimeSec === 'number' &&
    Number.isFinite(raw.silverMaxTimeSec) &&
    raw.silverMaxTimeSec >= goldMaxTimeSec
      ? raw.silverMaxTimeSec
      : Math.max(goldMaxTimeSec, def.silverMaxTimeSec);
  const goldMinPreservationPct =
    typeof raw?.goldMinPreservationPct === 'number' && Number.isFinite(raw.goldMinPreservationPct)
      ? clamp(raw.goldMinPreservationPct, 0, 100)
      : def.goldMinPreservationPct;
  const silverMinPreservationPct =
    typeof raw?.silverMinPreservationPct === 'number' && Number.isFinite(raw.silverMinPreservationPct)
      ? clamp(raw.silverMinPreservationPct, 0, goldMinPreservationPct)
      : Math.min(goldMinPreservationPct, def.silverMinPreservationPct);
  const goldMinSecondaryPct =
    typeof raw?.goldMinSecondaryPct === 'number' && Number.isFinite(raw.goldMinSecondaryPct)
      ? clamp(raw.goldMinSecondaryPct, 0, 100)
      : def.goldMinSecondaryPct;
  const silverMinSecondaryPct =
    typeof raw?.silverMinSecondaryPct === 'number' && Number.isFinite(raw.silverMinSecondaryPct)
      ? clamp(raw.silverMinSecondaryPct, 0, goldMinSecondaryPct)
      : Math.min(goldMinSecondaryPct, def.silverMinSecondaryPct);

  const completionTimeSec = Math.max(0, r2(params.completionTimeSec));
  const squadInitial = Math.max(1, Math.round(params.squadInitial));
  const squadAlive = Math.max(0, Math.round(params.squadAlive));
  const squadPreservationPct = clamp(Math.round((squadAlive / squadInitial) * 100), 0, 100);
  const secondaryTotal = Math.max(0, Math.round(params.secondaryTotal));
  const secondaryCompleted = clamp(Math.round(params.secondaryCompleted), 0, secondaryTotal);
  const secondaryPct = secondaryTotal > 0 ? Math.round((secondaryCompleted / secondaryTotal) * 100) : 100;

  let medal: GauntletMedal = 'bronze';
  if (
    completionTimeSec <= goldMaxTimeSec &&
    squadPreservationPct >= goldMinPreservationPct &&
    secondaryPct >= goldMinSecondaryPct
  ) {
    medal = 'gold';
  } else if (
    completionTimeSec <= silverMaxTimeSec &&
    squadPreservationPct >= silverMinPreservationPct &&
    secondaryPct >= silverMinSecondaryPct
  ) {
    medal = 'silver';
  }

  const timeBonus = Math.max(0, silverMaxTimeSec - completionTimeSec);
  const score = Math.max(0, Math.round(squadPreservationPct * 10 + secondaryCompleted * 250 + timeBonus));

  return {
    medal,
    completionTimeSec,
    squadAlive,
    squadInitial,
    squadPreservationPct,
    secondaryCompleted,
    secondaryTotal,
    secondaryPct,
    score,
  };
}

export class TacticalGauntletSystem {
  sim: Simulation;
  rng: SeededRNG;
  active: boolean;
  config: GauntletConfig;
  elapsedSec: number;
  playerTeams: number[];
  hostileTeams: number[];
  initialSquadCount: number;
  nextSkydropId: number;
  pendingSkydrops: PendingSkydropEntry[];
  objectives: GauntletObjective[];
  checkpoints: GauntletCheckpoint[];
  seenTargets: Record<string, ObjectiveTargetMemo>;
  outcome: 'ongoing' | 'victory' | 'defeat';
  finalMedalBreakdown: GauntletMedalBreakdown | null;
  bootstrapped: boolean;
  _netVer: number;
  private _lastNetTimeStep: number;
  private _lastNetSignature: string;

  constructor(sim: Simulation, options: { skipInit?: boolean } = {}) {
    this.sim = sim;
    this.rng = new SeededRNG(((sim.seed || 1337) ^ 0x7a6c1943) >>> 0);
    this.active = sim.gameMode === 'tactical_gauntlet';
    this.config = normalizeGauntletConfig(sim.gauntletConfig);
    this.elapsedSec = 0;
    this.playerTeams = [];
    this.hostileTeams = [];
    this.initialSquadCount = getGauntletLoadoutSpec(this.config.loadout).totalUnits;
    this.nextSkydropId = 1;
    this.pendingSkydrops = [];
    this.objectives = this.config.objectives.map((o) => ({ ...o }));
    this.checkpoints = this.config.checkpoints.map((c) => ({ ...c }));
    this.seenTargets = {};
    this.outcome = 'ongoing';
    this.finalMedalBreakdown = null;
    this.bootstrapped = false;
    this._netVer = 1;
    this._lastNetTimeStep = -1;
    this._lastNetSignature = '';

    this._syncTeamLists();
    if (this.active && !options.skipInit) {
      this.bootstrapGauntlet();
    }
  }

  markNetDirty(): void {
    this._netVer++;
  }

  private _syncTeamLists(): void {
    const players: number[] = [];
    const hostiles: number[] = [];
    const teams = this.sim.teams || [];
    for (let t = 0; t < teams.length; t++) {
      const ts = teams[t];
      if (!ts || ts.isWaveDirector) continue;
      if (ts.isHuman) players.push(t);
    }
    if (players.length === 0 && teams.length > 0) {
      const p0 = teams[0];
      if (p0 && !p0.isWaveDirector) {
        players.push(0);
        for (let t = 1; t < teams.length; t++) {
          const ts = teams[t];
          if (ts && !ts.isWaveDirector && ts.allianceTeam === p0.allianceTeam) {
            players.push(t);
          }
        }
      }
    }
    for (let t = 0; t < teams.length; t++) {
      const ts = teams[t];
      if (!ts || ts.isWaveDirector) continue;
      if (!players.includes(t)) hostiles.push(t);
    }
    this.playerTeams = players;
    this.hostileTeams = hostiles;
  }

  isPlayerTeam(team: number): boolean {
    return this.playerTeams.includes(team);
  }

  isHostileTeam(team: number): boolean {
    return this.hostileTeams.includes(team);
  }

  bootstrapGauntlet(): void {
    if (!this.active || this.bootstrapped) return;
    this.bootstrapped = true;
    this._syncTeamLists();

    // Zero-base mode: no passive Alloy yard tether trickle
    for (let t = 0; t < this.sim.teams.length; t++) {
      const ts = this.sim.teams[t];
      if (ts) ts.alloyIncome = 0;
    }

    const alive = this.countAlivePlayerSquadUnits();
    if (alive > 0) {
      this.initialSquadCount = alive;
    } else {
      this.initialSquadCount = getGauntletLoadoutSpec(this.config.loadout).totalUnits;
    }
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
  }

  setObjectives(objectives: Array<Partial<GauntletObjective>>): void {
    const normalized: GauntletObjective[] = [];
    for (let i = 0; i < objectives.length; i++) {
      const obj = normalizeGauntletObjective(objectives[i], i);
      if (obj) normalized.push(obj);
    }
    this.objectives = normalized;
    this.config.objectives = normalized.map((o) => ({ ...o }));
    this.seenTargets = {};
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
  }

  addObjective(raw: Partial<GauntletObjective>): GauntletObjective | null {
    const obj = normalizeGauntletObjective(raw, this.objectives.length);
    if (!obj) return null;
    this.objectives.push(obj);
    this.config.objectives.push({ ...obj });
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
    return obj;
  }

  setCheckpoints(checkpoints: Array<Partial<GauntletCheckpoint>>): void {
    const normalized: GauntletCheckpoint[] = [];
    for (let i = 0; i < checkpoints.length; i++) {
      const cp = normalizeGauntletCheckpoint(checkpoints[i], i);
      if (cp) normalized.push(cp);
    }
    this.checkpoints = normalized;
    this.config.checkpoints = normalized.map((c) => ({ ...c }));
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
  }

  countAlivePlayerSquadUnits(): number {
    let count = 0;
    const units = this.sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || !this.isPlayerTeam(u.team)) continue;
      if (isGauntletCombatOrSpecialistUnit(u)) count++;
    }
    const garrisons = this.sim.worldMechanics?.garrisons || [];
    for (let i = 0; i < garrisons.length; i++) {
      const g = garrisons[i];
      if (!g || g.destroyed || !Array.isArray(g.occupants)) continue;
      for (let j = 0; j < g.occupants.length; j++) {
        const occ = g.occupants[j] as { team?: number; type?: string; hp?: number; isSalvager?: boolean } | null;
        if (!occ || typeof occ.team !== 'number' || !this.isPlayerTeam(occ.team)) continue;
        if (isGauntletCombatOrSpecialistUnit({ type: occ.type, hp: occ.hp ?? 1, isSalvager: occ.isSalvager })) {
          count++;
        }
      }
    }
    return count;
  }

  getPreservationPct(): number {
    const alive = this.countAlivePlayerSquadUnits();
    return clamp(Math.round((alive / Math.max(1, this.initialSquadCount)) * 100), 0, 100);
  }

  queueSkydrop(
    team: number,
    x: number,
    z: number,
    delaySec = 2.0,
    squad: readonly string[] = ['droid', 'droid', 'droid', 'rocket']
  ): PendingSkydropEntry | null {
    if (!this.active || !this.config.allowSkydrop) return null;
    if (!this.isPlayerTeam(team)) return null;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const cleanSquad = squad.filter((t) => typeof t === 'string' && Boolean(UNITS[t]));
    if (cleanSquad.length === 0) return null;
    const entry: PendingSkydropEntry = {
      id: this.nextSkydropId++,
      team,
      x,
      z,
      remainingSec: Math.max(0.05, Number.isFinite(delaySec) ? delaySec : 2.0),
      squad: cleanSquad,
    };
    this.pendingSkydrops.push(entry);
    this.markNetDirty();
    return entry;
  }

  getPendingSkydropCount(team?: number): number {
    let count = 0;
    for (let i = 0; i < this.pendingSkydrops.length; i++) {
      const p = this.pendingSkydrops[i];
      if (!p || p.remainingSec <= 0) continue;
      if (team !== undefined ? p.team === team : this.isPlayerTeam(p.team)) {
        count++;
      }
    }
    return count;
  }

  private _deliverPendingSkydrops(dt: number): void {
    if (this.pendingSkydrops.length === 0) return;
    const offsets: ReadonlyArray<readonly [number, number]> = [
      [-1.2, -1.0],
      [1.2, -1.0],
      [-1.2, 1.0],
      [1.2, 1.0],
      [0, -2.0],
      [0, 2.0],
    ];
    for (let i = this.pendingSkydrops.length - 1; i >= 0; i--) {
      const drop = this.pendingSkydrops[i];
      if (!drop) {
        this.pendingSkydrops.splice(i, 1);
        continue;
      }
      drop.remainingSec -= dt;
      if (drop.remainingSec > 0) continue;
      this.pendingSkydrops.splice(i, 1);
      for (let s = 0; s < drop.squad.length; s++) {
        const off = offsets[s % offsets.length];
        this.sim.spawnUnit(drop.team, drop.squad[s], drop.x + off[0], drop.z + off[1], 0);
      }
      this.sim.pushEffect?.({
        type: 'explosion',
        blastProfile: 'kinetic',
        x: drop.x,
        y: (this.sim.map?.getHeightAtWorld?.(drop.x, drop.z) ?? 0) + 0.5,
        z: drop.z,
        radius: 4.0,
        big: true,
        shake: 0.32,
        life: 0.55,
        maxLife: 0.55,
      });
      if (drop.team === (this.sim.localTeam ?? 0)) {
        this.sim.popups?.push({
          text: 'SKYDROP SQUAD!',
          x: drop.x,
          y: (this.sim.map?.getHeightAtWorld?.(drop.x, drop.z) ?? 0) + 3.2,
          z: drop.z,
          team: drop.team,
          color: '#3ef7ff',
          life: 1.6,
          maxLife: 1.6,
        });
      }
      this.markNetDirty();
    }
  }

  private _getOrCreateMemo(objId: string): ObjectiveTargetMemo {
    let memo = this.seenTargets[objId];
    if (!memo) {
      memo = { buildings: [], units: [], landmarks: [], salvage: [], transformers: [] };
      this.seenTargets[objId] = memo;
    }
    return memo;
  }

  private _matchesCoord(x: number, z: number, obj: GauntletObjective, defaultRadius = 14): boolean {
    if (typeof obj.x !== 'number' || typeof obj.z !== 'number') return true;
    const rad = typeof obj.radius === 'number' && obj.radius > 0 ? obj.radius : defaultRadius;
    return Math.hypot(x - obj.x, z - obj.z) <= rad;
  }

  private _evaluateSingleObjective(obj: GauntletObjective): void {
    if (obj.completed) {
      const t = Math.max(1, obj.target ?? 1);
      obj.target = t;
      obj.current = t;
      obj.progress = 1;
      return;
    }

    const memo = this._getOrCreateMemo(obj.id);
    const units = this.sim.units || [];
    const buildings = this.sim.buildings || [];

    if (obj.kind === 'reach') {
      const ox = typeof obj.x === 'number' ? obj.x : typeof obj.tx === 'number' ? (obj.tx + 0.5) * TILE_SIZE : 0;
      const oz = typeof obj.z === 'number' ? obj.z : typeof obj.tz === 'number' ? (obj.tz + 0.5) * TILE_SIZE : 0;
      const radius = typeof obj.radius === 'number' && obj.radius > 0 ? obj.radius : 8;
      const typeFilter =
        Array.isArray(obj.targetUnitTypes) && obj.targetUnitTypes.length > 0 ? new Set(obj.targetUnitTypes) : null;

      let eligible = 0;
      let inside = 0;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || !this.isPlayerTeam(u.team) || !isGauntletCombatOrSpecialistUnit(u)) continue;
        if (typeFilter && !typeFilter.has(u.type)) continue;
        eligible++;
        if (Math.hypot(u.x - ox, u.z - oz) <= radius) inside++;
      }

      if (obj.requireAll) {
        const target = Math.max(1, eligible);
        obj.target = target;
        obj.current = inside;
        obj.progress = clamp(inside / target, 0, 1);
        if (eligible > 0 && inside >= eligible) {
          obj.completed = true;
          obj.completedAtSec = r2(this.elapsedSec);
          obj.progress = 1;
        }
      } else {
        obj.target = 1;
        obj.current = inside > 0 ? 1 : 0;
        obj.progress = inside > 0 ? 1 : 0;
        if (inside > 0) {
          obj.completed = true;
          obj.completedAtSec = r2(this.elapsedSec);
        }
      }
      return;
    }

    if (obj.kind === 'destroy') {
      const hasExplicitBlds = Array.isArray(obj.targetBuildingIds) && obj.targetBuildingIds.length > 0;
      const hasExplicitUnits = Array.isArray(obj.targetUnitIds) && obj.targetUnitIds.length > 0;
      const bldTypeSet = new Set<string>();
      if (obj.targetBuildingType) bldTypeSet.add(obj.targetBuildingType);
      if (Array.isArray(obj.targetBuildingTypes)) {
        for (const bt of obj.targetBuildingTypes) bldTypeSet.add(bt);
      }
      const unitTypeSet =
        Array.isArray(obj.targetUnitTypes) && obj.targetUnitTypes.length > 0 ? new Set(obj.targetUnitTypes) : null;

      if (hasExplicitBlds) {
        for (const id of obj.targetBuildingIds!) {
          if (!memo.buildings.includes(id)) memo.buildings.push(id);
        }
      }
      if (hasExplicitUnits) {
        for (const id of obj.targetUnitIds!) {
          if (!memo.units.includes(id)) memo.units.push(id);
        }
      }
      if (!hasExplicitBlds && !hasExplicitUnits) {
        const matchAllByArea =
          bldTypeSet.size === 0 && !unitTypeSet && typeof obj.x === 'number' && typeof obj.z === 'number';
        if (bldTypeSet.size > 0 || matchAllByArea) {
          for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (!b || b.hp <= 0 || this.isPlayerTeam(b.team)) continue;
            if (bldTypeSet.size > 0 && !bldTypeSet.has(b.type)) continue;
            if (!this._matchesCoord(b.x, b.z, obj)) continue;
            if (!memo.buildings.includes(b.id)) memo.buildings.push(b.id);
          }
        }
        if (unitTypeSet || matchAllByArea) {
          for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (!u || u.hp <= 0 || this.isPlayerTeam(u.team)) continue;
            if (unitTypeSet && !unitTypeSet.has(u.type)) continue;
            if (!this._matchesCoord(u.x, u.z, obj)) continue;
            if (!memo.units.includes(u.id)) memo.units.push(u.id);
          }
        }
      }

      const total = memo.buildings.length + memo.units.length;
      if (total === 0) {
        obj.current = 0;
        obj.target = obj.targetCount ?? 1;
        obj.progress = 0;
        return;
      }

      let destroyed = 0;
      for (let i = 0; i < memo.buildings.length; i++) {
        const b =
          this.sim.buildingById?.get(memo.buildings[i]) ?? buildings.find((item) => item.id === memo.buildings[i]);
        if (!b || b.hp <= 0) destroyed++;
      }
      for (let i = 0; i < memo.units.length; i++) {
        const u = this.sim.unitById?.get(memo.units[i]) ?? units.find((item) => item.id === memo.units[i]);
        if (!u || u.hp <= 0) destroyed++;
      }

      const req = obj.targetCount ? Math.min(obj.targetCount, total) : obj.requireAll === false ? 1 : total;
      obj.current = Math.min(req, destroyed);
      obj.target = req;
      obj.progress = clamp(destroyed / req, 0, 1);
      if (destroyed >= req) {
        obj.completed = true;
        obj.completedAtSec = r2(this.elapsedSec);
        obj.progress = 1;
      }
      return;
    }

    if (obj.kind === 'capture') {
      const landmarks = this.sim.worldMechanics?.techLandmarks || [];
      const salvageNodes = this.sim.salvageNodes || [];
      const hasExplicitLm = Array.isArray(obj.targetLandmarkIds) && obj.targetLandmarkIds.length > 0;
      const hasExplicitSalvage = Array.isArray(obj.targetSalvageIds) && obj.targetSalvageIds.length > 0;
      const hasExplicitBlds = Array.isArray(obj.targetBuildingIds) && obj.targetBuildingIds.length > 0;
      const bldTypeSet = new Set<string>();
      if (obj.targetBuildingType) bldTypeSet.add(obj.targetBuildingType);
      if (Array.isArray(obj.targetBuildingTypes)) {
        for (const bt of obj.targetBuildingTypes) bldTypeSet.add(bt);
      }

      if (hasExplicitLm) {
        for (const id of obj.targetLandmarkIds!) {
          if (!memo.landmarks.includes(id)) memo.landmarks.push(id);
        }
      } else if (obj.targetLandmarkType) {
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (!lm || lm.type !== obj.targetLandmarkType) continue;
          if (!this._matchesCoord(lm.x, lm.z, obj)) continue;
          if (!memo.landmarks.includes(lm.id)) memo.landmarks.push(lm.id);
        }
      }

      if (hasExplicitSalvage) {
        for (const id of obj.targetSalvageIds!) {
          if (!memo.salvage.includes(id)) memo.salvage.push(id);
        }
      }

      if (hasExplicitBlds) {
        for (const id of obj.targetBuildingIds!) {
          if (!memo.buildings.includes(id)) memo.buildings.push(id);
        }
      } else if (bldTypeSet.size > 0) {
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (!b || b.hp <= 0) continue;
          if (!bldTypeSet.has(b.type)) continue;
          if (!this._matchesCoord(b.x, b.z, obj)) continue;
          if (!memo.buildings.includes(b.id)) memo.buildings.push(b.id);
        }
      }

      if (
        !hasExplicitLm &&
        !obj.targetLandmarkType &&
        !hasExplicitSalvage &&
        !hasExplicitBlds &&
        bldTypeSet.size === 0 &&
        typeof obj.x === 'number' &&
        typeof obj.z === 'number'
      ) {
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (lm && this._matchesCoord(lm.x, lm.z, obj) && !memo.landmarks.includes(lm.id)) {
            memo.landmarks.push(lm.id);
          }
        }
        for (let i = 0; i < salvageNodes.length; i++) {
          const sn = salvageNodes[i];
          if (sn && this._matchesCoord(sn.x, sn.z, obj) && !memo.salvage.includes(sn.id)) {
            memo.salvage.push(sn.id);
          }
        }
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b && b.hp > 0 && this._matchesCoord(b.x, b.z, obj) && !memo.buildings.includes(b.id)) {
            memo.buildings.push(b.id);
          }
        }
      }

      const total = memo.landmarks.length + memo.salvage.length + memo.buildings.length;
      if (total === 0) {
        obj.current = 0;
        obj.target = obj.targetCount ?? 1;
        obj.progress = 0;
        return;
      }

      let captured = 0;
      for (let i = 0; i < memo.landmarks.length; i++) {
        const lm = landmarks.find((item) => item && item.id === memo.landmarks[i]);
        if (lm && lm.owner >= 0 && this.isPlayerTeam(lm.owner)) captured++;
      }
      for (let i = 0; i < memo.salvage.length; i++) {
        const sn = salvageNodes.find((item) => item && item.id === memo.salvage[i]);
        if (sn && sn.owner >= 0 && this.isPlayerTeam(sn.owner)) captured++;
      }
      for (let i = 0; i < memo.buildings.length; i++) {
        const b =
          this.sim.buildingById?.get(memo.buildings[i]) ?? buildings.find((item) => item.id === memo.buildings[i]);
        if (b && b.hp > 0 && this.isPlayerTeam(b.team)) captured++;
      }

      const req = obj.targetCount ? Math.min(obj.targetCount, total) : obj.requireAll === false ? 1 : total;
      obj.current = Math.min(req, captured);
      obj.target = req;
      obj.progress = clamp(captured / req, 0, 1);
      if (captured >= req) {
        obj.completed = true;
        obj.completedAtSec = r2(this.elapsedSec);
        obj.progress = 1;
      }
      return;
    }

    if (obj.kind === 'blackout') {
      const transformers = this.sim.hazards?.streetTransformers || [];
      const hasExplicitTf = Array.isArray(obj.targetTransformerIds) && obj.targetTransformerIds.length > 0;
      const hasExplicitBlds = Array.isArray(obj.targetBuildingIds) && obj.targetBuildingIds.length > 0;
      const bldTypeSet = new Set<string>();
      if (obj.targetBuildingType) bldTypeSet.add(obj.targetBuildingType);
      if (Array.isArray(obj.targetBuildingTypes)) {
        for (const bt of obj.targetBuildingTypes) bldTypeSet.add(bt);
      }

      if (hasExplicitTf) {
        for (const id of obj.targetTransformerIds!) {
          if (!memo.transformers.includes(id)) memo.transformers.push(id);
        }
      }
      if (hasExplicitBlds) {
        for (const id of obj.targetBuildingIds!) {
          if (!memo.buildings.includes(id)) memo.buildings.push(id);
        }
      }
      if (!hasExplicitTf && !hasExplicitBlds) {
        if (bldTypeSet.size > 0) {
          for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (!b || b.hp <= 0 || this.isPlayerTeam(b.team)) continue;
            if (!bldTypeSet.has(b.type)) continue;
            if (!this._matchesCoord(b.x, b.z, obj)) continue;
            if (!memo.buildings.includes(b.id)) memo.buildings.push(b.id);
          }
        } else {
          // Match hostile power/geotap structures and/or streetTransformers in scope
          for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (!b || b.hp <= 0 || this.isPlayerTeam(b.team)) continue;
            if (b.type !== 'power' && b.type !== 'geotap') continue;
            if (!this._matchesCoord(b.x, b.z, obj)) continue;
            if (!memo.buildings.includes(b.id)) memo.buildings.push(b.id);
          }
          const hasCoordFilter = typeof obj.x === 'number' && typeof obj.z === 'number';
          if (hasCoordFilter || memo.buildings.length === 0) {
            for (let i = 0; i < transformers.length; i++) {
              const tf = transformers[i];
              if (!tf || !this._matchesCoord(tf.x, tf.z, obj)) continue;
              if (!memo.transformers.includes(tf.id)) memo.transformers.push(tf.id);
            }
          }
        }
      }

      const total = memo.transformers.length + memo.buildings.length;
      if (total === 0) {
        obj.current = 0;
        obj.target = obj.targetCount ?? 1;
        obj.progress = 0;
        return;
      }

      let disabled = 0;
      for (let i = 0; i < memo.transformers.length; i++) {
        const tf = transformers.find((item) => item && item.id === memo.transformers[i]);
        if (!tf || tf.destroyed || tf.hp <= 0) disabled++;
      }
      for (let i = 0; i < memo.buildings.length; i++) {
        const b =
          this.sim.buildingById?.get(memo.buildings[i]) ?? buildings.find((item) => item.id === memo.buildings[i]);
        const isOffline =
          !b ||
          b.hp <= 0 ||
          b.poweredOff ||
          (b.empTimer || 0) > 0 ||
          Boolean(this.sim.strategy?.isBuildingSabotaged?.(b)) ||
          this.isPlayerTeam(b.team);
        if (isOffline) disabled++;
      }

      const req = obj.targetCount ? Math.min(obj.targetCount, total) : obj.requireAll === false ? 1 : total;
      obj.current = Math.min(req, disabled);
      obj.target = req;
      obj.progress = clamp(disabled / req, 0, 1);
      if (disabled >= req) {
        obj.completed = true;
        obj.completedAtSec = r2(this.elapsedSec);
        obj.progress = 1;
      }
    }
  }

  evaluateObjectivesAndCheckpoints(): void {
    if (!this.active) return;

    for (let i = 0; i < this.objectives.length; i++) {
      this._evaluateSingleObjective(this.objectives[i]);
    }

    const units = this.sim.units || [];
    for (let i = 0; i < this.checkpoints.length; i++) {
      const cp = this.checkpoints[i];
      if (!cp || cp.reached) continue;
      for (let ui = 0; ui < units.length; ui++) {
        const u = units[ui];
        if (!u || !this.isPlayerTeam(u.team) || !isGauntletCombatOrSpecialistUnit(u)) continue;
        if (Math.hypot(u.x - cp.x, u.z - cp.z) <= cp.radius) {
          cp.reached = true;
          cp.reachedAtSec = r2(this.elapsedSec);
          cp.reachedByTeam = u.team;
          if (u.team === (this.sim.localTeam ?? 0)) {
            this.sim.popups?.push({
              text: cp.label ? `CHECKPOINT: ${cp.label.toUpperCase()}` : 'CHECKPOINT REACHED',
              x: cp.x,
              y: (this.sim.map?.getHeightAtWorld?.(cp.x, cp.z) ?? 0) + 3.0,
              z: cp.z,
              team: u.team,
              color: '#3ef7ff',
              life: 1.5,
              maxLife: 1.5,
            });
          }
          this.markNetDirty();
          break;
        }
      }
    }
  }

  getObjectiveSummary(): {
    primaryCompleted: number;
    primaryTotal: number;
    secondaryCompleted: number;
    secondaryTotal: number;
    allPrimaryComplete: boolean;
  } {
    let primaryCompleted = 0;
    let primaryTotal = 0;
    let secondaryCompleted = 0;
    let secondaryTotal = 0;
    for (let i = 0; i < this.objectives.length; i++) {
      const o = this.objectives[i];
      if (!o) continue;
      if (o.priority === 'secondary') {
        secondaryTotal++;
        if (o.completed) secondaryCompleted++;
      } else {
        primaryTotal++;
        if (o.completed) primaryCompleted++;
      }
    }
    return {
      primaryCompleted,
      primaryTotal,
      secondaryCompleted,
      secondaryTotal,
      allPrimaryComplete: primaryTotal > 0 && primaryCompleted >= primaryTotal,
    };
  }

  getMedalBreakdown(): GauntletMedalBreakdown {
    if (this.finalMedalBreakdown) {
      return { ...this.finalMedalBreakdown };
    }
    const summary = this.getObjectiveSummary();
    return evaluateGauntletMedal({
      completionTimeSec: this.elapsedSec,
      squadAlive: this.countAlivePlayerSquadUnits(),
      squadInitial: this.initialSquadCount,
      secondaryCompleted: summary.secondaryCompleted,
      secondaryTotal: summary.secondaryTotal,
      thresholds: this.config.medalThresholds,
    });
  }

  lockVictoryOutcome(): GauntletMedalBreakdown {
    this.outcome = 'victory';
    this.finalMedalBreakdown = this.getMedalBreakdown();
    this.markNetDirty();
    return { ...this.finalMedalBreakdown };
  }

  lockDefeatOutcome(): void {
    this.outcome = 'defeat';
    this.finalMedalBreakdown = null;
    this.markNetDirty();
  }

  update(dt: number): void {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsedSec += dt;

    this._deliverPendingSkydrops(dt);
    this.evaluateObjectivesAndCheckpoints();

    const timeStep = Math.round(this.elapsedSec * 10);
    const sig = this._buildNetSignature();
    if (timeStep !== this._lastNetTimeStep || sig !== this._lastNetSignature) {
      this._lastNetTimeStep = timeStep;
      this._lastNetSignature = sig;
      this._netVer++;
    }
  }

  private _buildNetSignature(): string {
    const objSig = this.objectives
      .map((o) => `${o.id}:${o.completed ? 1 : 0}:${o.current ?? 0}/${o.target ?? 1}`)
      .join(',');
    const cpSig = this.checkpoints.map((c) => `${c.id}:${c.reached ? 1 : 0}`).join(',');
    return `${this.outcome}|${this.countAlivePlayerSquadUnits()}|${this.pendingSkydrops.length}|${objSig}|${cpSig}`;
  }

  getState(): GauntletState {
    const summary = this.getObjectiveSummary();
    const aliveSquadCount = this.countAlivePlayerSquadUnits();
    const preservationPct = clamp(Math.round((aliveSquadCount / Math.max(1, this.initialSquadCount)) * 100), 0, 100);
    const medalBreakdown = this.outcome === 'victory' ? this.getMedalBreakdown() : null;
    return {
      active: this.active,
      config: {
        ...this.config,
        objectives: this.objectives.map((o) => ({ ...o })),
        checkpoints: this.checkpoints.map((c) => ({ ...c })),
        medalThresholds: { ...this.config.medalThresholds },
      },
      loadout: this.config.loadout as GauntletLoadoutId,
      elapsedSec: r2(this.elapsedSec),
      playerTeams: [...this.playerTeams],
      hostileTeams: [...this.hostileTeams],
      initialSquadCount: this.initialSquadCount,
      aliveSquadCount,
      preservationPct,
      pendingSkydropCount: this.getPendingSkydropCount(),
      objectives: this.objectives.map((o) => ({ ...o })),
      checkpoints: this.checkpoints.map((c) => ({ ...c })),
      primaryCompleted: summary.primaryCompleted,
      primaryTotal: summary.primaryTotal,
      secondaryCompleted: summary.secondaryCompleted,
      secondaryTotal: summary.secondaryTotal,
      allPrimaryComplete: summary.allPrimaryComplete,
      medal: medalBreakdown ? medalBreakdown.medal : null,
      medalBreakdown,
      outcome: this.outcome,
    };
  }

  serialize(): Record<string, unknown> {
    return {
      active: this.active,
      rngState: this.rng.state,
      config: normalizeGauntletConfig(this.config),
      elapsedSec: this.elapsedSec,
      playerTeams: [...this.playerTeams],
      hostileTeams: [...this.hostileTeams],
      initialSquadCount: this.initialSquadCount,
      nextSkydropId: this.nextSkydropId,
      pendingSkydrops: this.pendingSkydrops.map((p) => ({ ...p, squad: [...p.squad] })),
      objectives: this.objectives.map((o) => ({ ...o })),
      checkpoints: this.checkpoints.map((c) => ({ ...c })),
      seenTargets: JSON.parse(JSON.stringify(this.seenTargets)),
      outcome: this.outcome,
      finalMedalBreakdown: this.finalMedalBreakdown ? { ...this.finalMedalBreakdown } : null,
      bootstrapped: this.bootstrapped,
    };
  }

  restore(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.active = data.active !== undefined ? Boolean(data.active) : this.sim.gameMode === 'tactical_gauntlet';
    if (typeof data.rngState === 'number' && Number.isFinite(data.rngState)) {
      this.rng.state = data.rngState >>> 0;
    }
    this.config = normalizeGauntletConfig((data.config as Partial<GauntletConfig>) || this.sim.gauntletConfig);
    this.elapsedSec =
      typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec) ? Math.max(0, data.elapsedSec) : 0;
    if (Array.isArray(data.playerTeams)) {
      this.playerTeams = data.playerTeams.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
    } else {
      this._syncTeamLists();
    }
    if (Array.isArray(data.hostileTeams)) {
      this.hostileTeams = data.hostileTeams.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
    }
    this.initialSquadCount =
      typeof data.initialSquadCount === 'number' && Number.isFinite(data.initialSquadCount)
        ? Math.max(1, Math.round(data.initialSquadCount))
        : getGauntletLoadoutSpec(this.config.loadout).totalUnits;
    this.nextSkydropId =
      typeof data.nextSkydropId === 'number' && Number.isFinite(data.nextSkydropId)
        ? Math.max(1, Math.round(data.nextSkydropId))
        : 1;
    this.pendingSkydrops = Array.isArray(data.pendingSkydrops)
      ? data.pendingSkydrops
          .filter((p): p is PendingSkydropEntry => Boolean(p && typeof p === 'object'))
          .map((p) => ({
            id: Number(p.id) || 1,
            team: Number(p.team) || 0,
            x: Number(p.x) || 0,
            z: Number(p.z) || 0,
            remainingSec: Math.max(0, Number(p.remainingSec) || 0),
            squad: Array.isArray(p.squad) ? p.squad.map(String) : [],
          }))
      : [];
    this.objectives = Array.isArray(data.objectives)
      ? data.objectives
          .map((o, i) => normalizeGauntletObjective(o as Partial<GauntletObjective>, i))
          .filter((o): o is GauntletObjective => o !== null)
      : this.config.objectives.map((o) => ({ ...o }));
    this.checkpoints = Array.isArray(data.checkpoints)
      ? data.checkpoints
          .map((c, i) => normalizeGauntletCheckpoint(c as Partial<GauntletCheckpoint>, i))
          .filter((c): c is GauntletCheckpoint => c !== null)
      : this.config.checkpoints.map((c) => ({ ...c }));
    this.seenTargets =
      data.seenTargets && typeof data.seenTargets === 'object'
        ? (JSON.parse(JSON.stringify(data.seenTargets)) as Record<string, ObjectiveTargetMemo>)
        : {};
    this.outcome = data.outcome === 'victory' || data.outcome === 'defeat' ? data.outcome : 'ongoing';
    this.finalMedalBreakdown =
      data.finalMedalBreakdown && typeof data.finalMedalBreakdown === 'object'
        ? { ...(data.finalMedalBreakdown as GauntletMedalBreakdown) }
        : null;
    this.bootstrapped = data.bootstrapped !== undefined ? Boolean(data.bootstrapped) : true;
    this._lastNetTimeStep = Math.round(this.elapsedSec * 10);
    this._lastNetSignature = '';
    this._netVer++;
    return true;
  }

  packNet(): Record<string, unknown> | null {
    if (!this.active) return null;
    return {
      active: this.active,
      config: normalizeGauntletConfig(this.config),
      elapsedSec: r2(this.elapsedSec),
      playerTeams: [...this.playerTeams],
      hostileTeams: [...this.hostileTeams],
      initialSquadCount: this.initialSquadCount,
      pendingSkydrops: this.pendingSkydrops.map((p) => ({
        id: p.id,
        team: p.team,
        x: r2(p.x),
        z: r2(p.z),
        remainingSec: r2(p.remainingSec),
        squad: [...p.squad],
      })),
      objectives: this.objectives.map((o) => ({ ...o })),
      checkpoints: this.checkpoints.map((c) => ({ ...c })),
      outcome: this.outcome,
      finalMedalBreakdown: this.finalMedalBreakdown ? { ...this.finalMedalBreakdown } : null,
    };
  }

  applyNet(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.active = data.active !== undefined ? Boolean(data.active) : this.sim.gameMode === 'tactical_gauntlet';
    if (data.config && typeof data.config === 'object') {
      this.config = normalizeGauntletConfig(data.config as Partial<GauntletConfig>);
    }
    if (typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec)) {
      this.elapsedSec = Math.max(0, data.elapsedSec);
    }
    if (Array.isArray(data.playerTeams)) {
      this.playerTeams = data.playerTeams.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
    }
    if (Array.isArray(data.hostileTeams)) {
      this.hostileTeams = data.hostileTeams.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
    }
    if (typeof data.initialSquadCount === 'number' && Number.isFinite(data.initialSquadCount)) {
      this.initialSquadCount = Math.max(1, Math.round(data.initialSquadCount));
    }
    if (Array.isArray(data.pendingSkydrops)) {
      this.pendingSkydrops = data.pendingSkydrops
        .filter((p): p is PendingSkydropEntry => Boolean(p && typeof p === 'object'))
        .map((p) => ({
          id: Number(p.id) || 1,
          team: Number(p.team) || 0,
          x: Number(p.x) || 0,
          z: Number(p.z) || 0,
          remainingSec: Math.max(0, Number(p.remainingSec) || 0),
          squad: Array.isArray(p.squad) ? p.squad.map(String) : [],
        }));
    }
    if (Array.isArray(data.objectives)) {
      this.objectives = data.objectives
        .map((o, i) => normalizeGauntletObjective(o as Partial<GauntletObjective>, i))
        .filter((o): o is GauntletObjective => o !== null);
    }
    if (Array.isArray(data.checkpoints)) {
      this.checkpoints = data.checkpoints
        .map((c, i) => normalizeGauntletCheckpoint(c as Partial<GauntletCheckpoint>, i))
        .filter((c): c is GauntletCheckpoint => c !== null);
    }
    if (data.outcome === 'victory' || data.outcome === 'defeat' || data.outcome === 'ongoing') {
      this.outcome = data.outcome;
    }
    if (data.finalMedalBreakdown !== undefined) {
      this.finalMedalBreakdown =
        data.finalMedalBreakdown && typeof data.finalMedalBreakdown === 'object'
          ? { ...(data.finalMedalBreakdown as GauntletMedalBreakdown) }
          : null;
    }
    this.bootstrapped = true;
    this._lastNetTimeStep = Math.round(this.elapsedSec * 10);
    this._lastNetSignature = '';
    this._netVer++;
    return true;
  }
}
