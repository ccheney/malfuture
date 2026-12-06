/**
 * Nomadic Protocol — Zero-DOM Sudden-Death Mobile MCV Mode System
 *
 * Manages:
 *  - Deterministic SeededRNG state (extensible for Migration Director in #201)
 *  - Finite basin reserve scaling (crystalSim initial crystals + seepReserves & map scrapFields down to 35-45%)
 *  - Caravan Start boosted economy reserves & Alloy trickle suppression
 *  - Lean Yard count (maxYardCount) & non-wall building cap (buildingCap) enforcement
 *  - Fast packYard duration (~4s) & boosted salvage sell-refund multiplier (85%)
 *  - Sudden Death MCV elimination telemetry & relocation tracking
 *  - Save/Restore & Host-Authoritative NetSync (_netVer)
 */

import { SeededRNG } from '../engine/math.js';
import { BUILDINGS, NOMADIC_PROTOCOL_CONFIG, UNITS, getNomadicReserveScale, normalizeNomadicConfig } from './config.js';
import type { Simulation } from './simulation.js';
import type { CommandFailure, NomadicConfig, NomadicState, NomadicTeamStats } from './types.js';

export class NomadicSystem {
  sim: Simulation;
  rng: SeededRNG;
  active: boolean;
  config: NomadicConfig;
  reserveScale: number;
  elapsedSec: number;
  totalRelocations: number;
  teamRelocations: number[];
  teamSuddenDeathEliminated: boolean[];
  bootstrapped: boolean;
  _netVer: number;
  private _lastNetTimeStep: number;
  private _lastNetSignature: string;

  constructor(sim: Simulation, options: { skipInit?: boolean } = {}) {
    this.sim = sim;
    this.rng = new SeededRNG(((sim.seed || 1337) ^ 0x4e0d41c7) >>> 0);
    this.active = sim.gameMode === 'nomadic_mcv';
    this.config = normalizeNomadicConfig(sim.nomadicConfig);
    this.reserveScale = getNomadicReserveScale(this.config.depletionRate);
    this.elapsedSec = 0;
    this.totalRelocations = 0;
    const teamCount = sim.teams?.length || 0;
    this.teamRelocations = new Array(teamCount).fill(0);
    this.teamSuddenDeathEliminated = new Array(teamCount).fill(false);
    this.bootstrapped = false;
    this._netVer = 1;
    this._lastNetTimeStep = -1;
    this._lastNetSignature = '';

    if (this.active && !options.skipInit) {
      this.bootstrapNomadicMatch();
    }
  }

  markNetDirty(): void {
    this._netVer++;
  }

  getPackDurationSec(): number {
    return this.config.packDurationSec;
  }

  getDeployDurationSec(): number {
    return NOMADIC_PROTOCOL_CONFIG.caravanStart.deployDurationSec;
  }

  getSalvageRefundMult(): number {
    return this.config.salvageRefundMult;
  }

  isSuddenDeathMcvEnabled(): boolean {
    return this.active && Boolean(this.config.suddenDeathMcv);
  }

  suppressCrystalRegrowth(): boolean {
    return this.active;
  }

  suppressAlloyTrickle(): boolean {
    return this.active;
  }

  getTeamYardCount(team: number): number {
    let count = 0;
    const buildings = this.sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b && b.team === team && b.hp > 0 && b.type === 'yard') {
        count++;
      }
    }
    return count;
  }

  getTeamBuildingCount(team: number): number {
    let count = 0;
    const buildings = this.sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.team !== team || b.hp <= 0) continue;
      if (BUILDINGS[b.type]?.isWall) continue;
      count++;
    }
    return count;
  }

  canDeployMcv(team: number): boolean {
    if (!this.active) return true;
    return this.getTeamYardCount(team) < this.config.maxYardCount;
  }

  getBuildingCapFailure(
    team: number,
    type: string,
    options: { isWallUpgrade?: boolean; free?: boolean } = {}
  ): CommandFailure | null {
    if (!this.active) return null;
    const def = BUILDINGS[type];
    if (!def || def.isWall || options.isWallUpgrade) return null;
    if (type === 'yard') {
      const haveYards = this.getTeamYardCount(team);
      if (haveYards >= this.config.maxYardCount) {
        return { code: 'YARD_CAP', have: haveYards, need: this.config.maxYardCount };
      }
      return null;
    }
    if (options.free) return null;
    const haveBuildings = this.getTeamBuildingCount(team);
    if (haveBuildings >= this.config.buildingCap) {
      return { code: 'BUILDING_CAP', have: haveBuildings, need: this.config.buildingCap };
    }
    return null;
  }

  canPlaceBuildingType(team: number, type: string, options: { isWallUpgrade?: boolean; free?: boolean } = {}): boolean {
    return this.getBuildingCapFailure(team, type, options) === null;
  }

  recordRelocation(team: number): void {
    if (!this.active || team < 0) return;
    while (this.teamRelocations.length <= team) this.teamRelocations.push(0);
    this.teamRelocations[team] = (this.teamRelocations[team] || 0) + 1;
    this.totalRelocations++;
    this.markNetDirty();
  }

  markTeamSuddenDeathEliminated(team: number): void {
    if (!this.active || team < 0) return;
    while (this.teamSuddenDeathEliminated.length <= team) this.teamSuddenDeathEliminated.push(false);
    if (!this.teamSuddenDeathEliminated[team]) {
      this.teamSuddenDeathEliminated[team] = true;
      this.markNetDirty();
    }
  }

  /**
   * Applies tick-0 Caravan Start economy boosts and scales crystal/seep/scrap reserves down to 35-45%.
   */
  bootstrapNomadicMatch(): void {
    if (!this.active || this.bootstrapped) return;
    this.bootstrapped = true;

    const caravan = NOMADIC_PROTOCOL_CONFIG.caravanStart;
    const teams = this.sim.teams || [];
    for (let t = 0; t < teams.length; t++) {
      const ts = teams[t];
      if (!ts || ts.isWaveDirector) continue;
      ts.credits = Math.max(ts.credits, caravan.startingCredits);
      ts.baseStorage = Math.max(ts.baseStorage, caravan.baseStorage, ts.credits);
      ts.storageCap = Math.max(ts.storageCap || 0, ts.baseStorage);
      ts.alloy = Math.max(ts.alloy ?? 0, caravan.startingAlloy);
      ts.baseAlloyStorage = Math.max(ts.baseAlloyStorage || 0, caravan.baseAlloyStorage, ts.alloy);
      ts.alloyStorageCap = Math.max(ts.alloyStorageCap || 0, ts.baseAlloyStorage);
      ts.alloyIncome = 0;
    }

    const scale = this.reserveScale;
    const cs = this.sim.crystalSim;
    if (cs?.amount) {
      let changed = false;
      for (let idx = 0; idx < cs.amount.length; idx++) {
        const amt = cs.amount[idx];
        if (amt > 0) {
          const scaled = Math.max(1, Math.round(amt * scale));
          if (scaled !== amt) {
            cs.amount[idx] = scaled;
            changed = true;
          }
        }
      }
      const seepNodes = this.sim.map?.seepNodes || [];
      if (!cs.seepReserves) cs.seepReserves = [];
      for (let ni = 0; ni < seepNodes.length; ni++) {
        const node = seepNodes[ni];
        if (!node) continue;
        const baseRes = node.reserve ?? (node.starter ? 0 : 850);
        if (baseRes > 0) {
          const baseMax = node.maxReserve ?? baseRes;
          const scaledMax = Math.max(1, Math.round(baseMax * scale));
          const scaledRes = Math.min(scaledMax, Math.max(1, Math.round(baseRes * scale)));
          node.maxReserve = scaledMax;
          node.reserve = scaledRes;
          cs.seepReserves[ni] = scaledRes;
          changed = true;
        } else {
          node.reserve = 0;
          cs.seepReserves[ni] = 0;
        }
      }
      if (changed) {
        cs._dirty = true;
        cs.rebuildRenderData();
      }
    }

    const scrapFields = this.sim.scrapFields || [];
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (!sf) continue;
      const baseMax = sf.maxAmount || sf.amount || (sf.isStarter ? 1400 : 3200);
      const baseAmt = sf.amount ?? baseMax;
      const scaledMax = Math.max(100, Math.round(baseMax * scale));
      const scaledAmt = Math.min(scaledMax, Math.max(100, Math.round(baseAmt * scale)));
      sf.maxAmount = scaledMax;
      sf.amount = scaledAmt;
    }

    this.markNetDirty();
  }

  private _buildTeamStats(): Record<number, NomadicTeamStats> {
    const out: Record<number, NomadicTeamStats> = {};
    const teams = this.sim.teams || [];
    for (let t = 0; t < teams.length; t++) {
      if (!teams[t] || teams[t].isWaveDirector) continue;
      out[t] = {
        yards: 0,
        mcvs: 0,
        buildings: 0,
        nonWallBuildings: 0,
        relocations: this.teamRelocations[t] || 0,
        suddenDeathEliminated: Boolean(this.teamSuddenDeathEliminated[t]),
      };
    }
    const buildings = this.sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || !out[b.team]) continue;
      const st = out[b.team];
      st.buildings++;
      if (!BUILDINGS[b.type]?.isWall) st.nonWallBuildings++;
      if (b.type === 'yard') st.yards++;
    }
    const units = this.sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || !out[u.team]) continue;
      if (u.type === 'mcv' || UNITS[u.type]?.isMcv) {
        out[u.team].mcvs++;
      }
    }
    return out;
  }

  update(dt: number): void {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsedSec += dt;

    const timeStep = Math.round(this.elapsedSec * 10);
    const stats = this._buildTeamStats();
    let sig = `${this.totalRelocations}`;
    const keys = Object.keys(stats);
    for (let i = 0; i < keys.length; i++) {
      const s = stats[Number(keys[i])];
      sig += `|${keys[i]}:${s.yards},${s.mcvs},${s.nonWallBuildings},${s.relocations},${s.suddenDeathEliminated ? 1 : 0}`;
    }
    if (timeStep !== this._lastNetTimeStep || sig !== this._lastNetSignature) {
      this._lastNetTimeStep = timeStep;
      this._lastNetSignature = sig;
      this._netVer++;
    }
  }

  getState(): NomadicState {
    return {
      active: this.active,
      config: { ...this.config },
      depletionRate: this.config.depletionRate,
      suddenDeathMcv: this.config.suddenDeathMcv,
      maxYardCount: this.config.maxYardCount,
      buildingCap: this.config.buildingCap,
      packDurationSec: this.config.packDurationSec,
      salvageRefundMult: this.config.salvageRefundMult,
      reserveScale: this.reserveScale,
      elapsedSec: Math.round(this.elapsedSec * 100) / 100,
      totalRelocations: this.totalRelocations,
      teamStats: this._buildTeamStats(),
    };
  }

  serialize(): Record<string, unknown> {
    return {
      active: this.active,
      rngState: this.rng.state,
      config: { ...this.config },
      reserveScale: this.reserveScale,
      elapsedSec: this.elapsedSec,
      totalRelocations: this.totalRelocations,
      teamRelocations: [...this.teamRelocations],
      teamSuddenDeathEliminated: [...this.teamSuddenDeathEliminated],
      bootstrapped: this.bootstrapped,
    };
  }

  restore(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.active = data.active !== undefined ? Boolean(data.active) : this.sim.gameMode === 'nomadic_mcv';
    if (typeof data.rngState === 'number' && Number.isFinite(data.rngState)) {
      this.rng.state = data.rngState >>> 0;
    }
    this.config = normalizeNomadicConfig((data.config as Partial<NomadicConfig>) || this.sim.nomadicConfig);
    this.reserveScale =
      typeof data.reserveScale === 'number' && Number.isFinite(data.reserveScale)
        ? data.reserveScale
        : getNomadicReserveScale(this.config.depletionRate);
    this.elapsedSec =
      typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec) ? Math.max(0, data.elapsedSec) : 0;
    this.totalRelocations =
      typeof data.totalRelocations === 'number' && Number.isFinite(data.totalRelocations)
        ? Math.max(0, Math.round(data.totalRelocations))
        : 0;
    const teamLen = this.sim.teams?.length || 0;
    this.teamRelocations = Array.isArray(data.teamRelocations)
      ? data.teamRelocations.map((n) => Math.max(0, Number(n) || 0))
      : new Array(teamLen).fill(0);
    while (this.teamRelocations.length < teamLen) this.teamRelocations.push(0);
    this.teamSuddenDeathEliminated = Array.isArray(data.teamSuddenDeathEliminated)
      ? data.teamSuddenDeathEliminated.map((v) => Boolean(v))
      : new Array(teamLen).fill(false);
    while (this.teamSuddenDeathEliminated.length < teamLen) this.teamSuddenDeathEliminated.push(false);
    this.bootstrapped = data.bootstrapped !== undefined ? Boolean(data.bootstrapped) : true;
    this._lastNetTimeStep = Math.round(this.elapsedSec * 10);
    this._lastNetSignature = '';
    this._netVer++;
    return true;
  }

  packNet(): Record<string, unknown> | null {
    if (!this.active) return null;
    const r2 = (n: number): number => Math.round((n || 0) * 100) / 100;
    return {
      active: this.active,
      config: { ...this.config },
      reserveScale: this.reserveScale,
      elapsedSec: r2(this.elapsedSec),
      totalRelocations: this.totalRelocations,
      teamRelocations: [...this.teamRelocations],
      teamSuddenDeathEliminated: [...this.teamSuddenDeathEliminated],
    };
  }

  applyNet(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.active = data.active !== undefined ? Boolean(data.active) : this.sim.gameMode === 'nomadic_mcv';
    if (data.config && typeof data.config === 'object') {
      this.config = normalizeNomadicConfig(data.config as Partial<NomadicConfig>);
      this.reserveScale = getNomadicReserveScale(this.config.depletionRate);
    }
    if (typeof data.reserveScale === 'number' && Number.isFinite(data.reserveScale)) {
      this.reserveScale = data.reserveScale;
    }
    if (typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec)) {
      this.elapsedSec = Math.max(0, data.elapsedSec);
    }
    if (typeof data.totalRelocations === 'number' && Number.isFinite(data.totalRelocations)) {
      this.totalRelocations = Math.max(0, Math.round(data.totalRelocations));
    }
    if (Array.isArray(data.teamRelocations)) {
      this.teamRelocations = data.teamRelocations.map((n) => Math.max(0, Number(n) || 0));
    }
    if (Array.isArray(data.teamSuddenDeathEliminated)) {
      this.teamSuddenDeathEliminated = data.teamSuddenDeathEliminated.map((v) => Boolean(v));
    }
    this.bootstrapped = true;
    this._lastNetTimeStep = Math.round(this.elapsedSec * 10);
    this._lastNetSignature = '';
    this._netVer++;
    return true;
  }
}
