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

import { MAP_SIZE, TILE_SIZE, SeededRNG, clamp } from '../engine/math.js';
import { BUILDINGS, NOMADIC_PROTOCOL_CONFIG, UNITS, getNomadicReserveScale, normalizeNomadicConfig } from './config.js';
import { CrystalSim, CRYSTAL_STARFIRE, type CrystalSimLike } from './crystalSim.js';
import type { CacheVaultSystem } from './cacheVaultSystem.js';
import type { DisasterSystem } from './disasterSystem.js';
import { BIOME, getSpawnZoneBounds } from './mapGen.js';
import type { Simulation } from './simulation.js';
import type {
  CommandFailure,
  NomadicConfig,
  NomadicDirectorState,
  NomadicOasisEntry,
  NomadicState,
  NomadicTeamStats,
} from './types.js';

export const NOMADIC_OASIS_FIRST_DELAY_SEC = 145.0;
export const NOMADIC_OASIS_REPEAT_MIN_SEC = 95.0;
export const NOMADIC_OASIS_REPEAT_MAX_SEC = 120.0;
export const NOMADIC_OASIS_DROUGHT_THRESHOLD = 3200;
export const NOMADIC_OASIS_MAX_ACTIVE = 8;
export const NOMADIC_STAGNANT_CAMP_MIN_SEC = 90.0;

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
  activeOases: NomadicOasisEntry[];
  nextOasisId: number;
  nextOasisBloomTimer: number;
  oasisBloomsTriggered: number;
  dropPodsTriggered: number;
  cataclysmsTriggered: number;
  lastBloomAtSec: number | null;
  lastDropPodAtSec: number | null;
  lastCataclysmAtSec: number | null;
  lastCataclysmType: string | null;
  creepingCataclysmEnabled: boolean;
  private _yardCampAnchors: Record<number, { tx: number; tz: number; x: number; z: number; campSec: number }>;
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
    this.activeOases = [];
    this.nextOasisId = 1;
    this.nextOasisBloomTimer = NOMADIC_OASIS_FIRST_DELAY_SEC;
    this.oasisBloomsTriggered = 0;
    this.dropPodsTriggered = 0;
    this.cataclysmsTriggered = 0;
    this.lastBloomAtSec = null;
    this.lastDropPodAtSec = null;
    this.lastCataclysmAtSec = null;
    this.lastCataclysmType = null;
    this.creepingCataclysmEnabled = this._resolveCreepingCataclysmEnabled();
    this._yardCampAnchors = {};
    this._netVer = 1;
    this._lastNetTimeStep = -1;
    this._lastNetSignature = '';

    if (this.active && !options.skipInit) {
      this.bootstrapNomadicMatch();
    }
  }

  private _resolveCreepingCataclysmEnabled(): boolean {
    const dis = this.sim?.mutators?.disasters;
    return dis !== false && dis !== 'off';
  }

  isCreepingCataclysmEnabled(): boolean {
    if (!this.active) return false;
    return this.creepingCataclysmEnabled && this._resolveCreepingCataclysmEnabled();
  }

  setCreepingCataclysmEnabled(enabled: boolean): void {
    this.creepingCataclysmEnabled = Boolean(enabled);
    this.markNetDirty();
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

  private _rollNextOasisDelay(): number {
    return (
      NOMADIC_OASIS_REPEAT_MIN_SEC + this.rng.next() * (NOMADIC_OASIS_REPEAT_MAX_SEC - NOMADIC_OASIS_REPEAT_MIN_SEC)
    );
  }

  private _computeRemainingResourceBudget(): number {
    let total = 0;
    const cs = this.sim.crystalSim as unknown as CrystalSim | null | undefined;
    if (cs && typeof cs.getTotalCrystalAmount === 'function') {
      total += cs.getTotalCrystalAmount();
    }
    const scrapFields = this.sim.scrapFields || [];
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (sf && sf.amount > 0) total += sf.amount;
    }
    return total;
  }

  private _updateYardCampTimers(dt: number): void {
    const buildings = this.sim.buildings || [];
    const seenTeams = new Set<number>();
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.type !== 'yard') continue;
      if (seenTeams.has(b.team)) continue;
      seenTeams.add(b.team);
      const prev = this._yardCampAnchors[b.team];
      const tx = Number.isFinite(b.tx) ? b.tx : Math.floor(b.x / TILE_SIZE);
      const tz = Number.isFinite(b.tz) ? b.tz : Math.floor(b.z / TILE_SIZE);
      if (!prev || Math.hypot(b.x - prev.x, b.z - prev.z) > 16.0) {
        this._yardCampAnchors[b.team] = { tx, tz, x: b.x, z: b.z, campSec: dt };
      } else {
        prev.campSec += dt;
      }
    }
    for (const key of Object.keys(this._yardCampAnchors)) {
      const t = Number(key);
      if (!seenTeams.has(t)) {
        delete this._yardCampAnchors[t];
      }
    }
  }

  getStagnantCampSpot(
    minCampSec = NOMADIC_STAGNANT_CAMP_MIN_SEC
  ): { team: number; tx: number; tz: number; x: number; z: number; campSec: number } | null {
    if (!this.active) return null;
    let best: { team: number; tx: number; tz: number; x: number; z: number; campSec: number } | null = null;
    for (const key of Object.keys(this._yardCampAnchors)) {
      const t = Number(key);
      if (this.sim.teams?.[t]?.defeated) continue;
      const entry = this._yardCampAnchors[t];
      if (!entry || entry.campSec < minCampSec) continue;
      if (!best || entry.campSec > best.campSec) {
        best = { team: t, ...entry };
      }
    }
    return best;
  }

  private _pickUncontestedOasisSpot(): { tx: number; tz: number } | null {
    const map = this.sim.map;
    if (!map) return null;
    const biomes = map.biomes;
    const walkGrid = map.walkGrid;
    const cs = this.sim.crystalSim;
    const buildingGrid = this.sim.pathfinder?.buildingGrid || null;
    const obstructGrid = this.sim.crystalObstructGrid || this.sim.pathfinder?.propGrid || null;
    const spawnBounds = (map.spawns || []).map((s) => getSpawnZoneBounds(s));
    const buildings = this.sim.buildings || [];
    const units = this.sim.units || [];

    const evalCandidates = (minBuildingTiles: number, minUnitTiles: number, minSpawnTiles: number) => {
      const candidates: Array<{ tx: number; tz: number; score: number }> = [];
      const seen = new Set<number>();

      const consider = (tx: number, tz: number, basinBonus: number): void => {
        if (tx < 12 || tx >= MAP_SIZE - 12 || tz < 12 || tz >= MAP_SIZE - 12) return;
        const idx = tz * MAP_SIZE + tx;
        if (seen.has(idx)) return;
        seen.add(idx);
        if (walkGrid[idx] !== 1) return;
        const b = biomes[idx];
        if (
          b === BIOME.WATER ||
          b === BIOME.SEEP ||
          b === BIOME.CLIFF ||
          b === BIOME.MARSH ||
          b === BIOME.ASPHALT ||
          b === BIOME.CONCRETE ||
          b === BIOME.FORD ||
          b === BIOME.RAMP
        ) {
          return;
        }
        for (let i = 0; i < spawnBounds.length; i++) {
          const sb = spawnBounds[i];
          if (tx >= sb.minX - 2 && tx <= sb.maxX + 2 && tz >= sb.minZ - 2 && tz <= sb.maxZ + 2) return;
          const s = map.spawns[i];
          if (s && Math.hypot(tx - s.tx, tz - s.tz) < minSpawnTiles) return;
        }
        for (let i = 0; i < this.activeOases.length; i++) {
          const ao = this.activeOases[i];
          if (ao && Math.hypot(tx - ao.tx, tz - ao.tz) < 20) return;
        }

        const wx = (tx + 0.5) * TILE_SIZE;
        const wz = (tz + 0.5) * TILE_SIZE;
        let minBuildingDist = Infinity;
        for (let i = 0; i < buildings.length; i++) {
          const bld = buildings[i];
          if (!bld || bld.hp <= 0) continue;
          const d = Math.hypot(wx - bld.x, wz - bld.z) / TILE_SIZE;
          if (d < minBuildingTiles) return;
          if (d < minBuildingDist) minBuildingDist = d;
        }
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u || u.hp <= 0) continue;
          const d = Math.hypot(wx - u.x, wz - u.z) / TILE_SIZE;
          if (d < minUnitTiles) return;
        }

        let growable = 0;
        let existingAmt = 0;
        for (let dz = -4; dz <= 4; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            const dist = Math.hypot(dx, dz);
            if (dist < 1.4 || dist > 4.6) continue;
            const nx = tx + dx;
            const nz = tz + dz;
            if (!map.inBounds(nx, nz)) continue;
            if (cs && !cs.canTileGrowCrystal(nx, nz, buildingGrid, obstructGrid, true)) continue;
            growable++;
            if (cs) existingAmt += cs.amount[nz * MAP_SIZE + nx] || 0;
          }
        }
        if (growable < 10) return;

        const avgExisting = existingAmt / Math.max(1, growable);
        const yardScore = Number.isFinite(minBuildingDist) ? Math.min(minBuildingDist, 56) * 0.45 : 22;
        const depletionBonus = Math.max(0, 30 - avgExisting * 0.6);
        const score = basinBonus + yardScore + depletionBonus + growable * 0.25 + this.rng.next() * 6.0;
        candidates.push({ tx, tz, score });
      };

      const oasisBasins = (map as { oasisBasins?: Array<{ tx: number; tz: number }> }).oasisBasins || [];
      for (let i = 0; i < oasisBasins.length; i++) {
        consider(Math.round(oasisBasins[i].tx), Math.round(oasisBasins[i].tz), 22);
      }
      const seepNodes = map.seepNodes || [];
      for (let i = 0; i < seepNodes.length; i++) {
        if (!seepNodes[i].starter) {
          consider(Math.round(seepNodes[i].tx), Math.round(seepNodes[i].tz), 10);
        }
      }
      for (let tz = 16; tz <= MAP_SIZE - 17; tz += 6) {
        for (let tx = 16; tx <= MAP_SIZE - 17; tx += 6) {
          consider(tx, tz, 0);
        }
      }
      return candidates;
    };

    let candidates = evalCandidates(28, 14, 24);
    if (candidates.length === 0) {
      candidates = evalCandidates(18, 8, 18);
    }
    if (candidates.length === 0) {
      candidates = evalCandidates(8, 0, 14);
    }
    if (candidates.length === 0) return null;

    candidates.sort((a, b) => b.score - a.score);
    const pool = Math.min(3, candidates.length);
    const picked = candidates[Math.floor(this.rng.next() * pool)];
    return { tx: picked.tx, tz: picked.tz };
  }

  private _spawnOasisScrapDrop(cxTx: number, czTx: number): number | null {
    const map = this.sim.map;
    if (!map) return null;
    const buildings = this.sim.buildings || [];
    const existingScrap = this.sim.scrapFields || [];
    const offsets: Array<[number, number]> = [
      [4, 0],
      [-4, 0],
      [0, 4],
      [0, -4],
      [4, 4],
      [-4, 4],
      [4, -4],
      [-4, -4],
      [6, 0],
      [-6, 0],
      [0, 6],
      [0, -6],
    ];
    let dropTx = clamp(cxTx + 4, 4, MAP_SIZE - 5);
    let dropTz = clamp(czTx, 4, MAP_SIZE - 5);
    let found = false;
    for (let i = 0; i < offsets.length; i++) {
      const tx = cxTx + offsets[i][0];
      const tz = czTx + offsets[i][1];
      if (tx < 6 || tx >= MAP_SIZE - 6 || tz < 6 || tz >= MAP_SIZE - 6) continue;
      const idx = tz * MAP_SIZE + tx;
      if (map.walkGrid[idx] !== 1) continue;
      const b = map.biomes[idx];
      if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || b === BIOME.ASPHALT) continue;
      if (this.sim.pathfinder?.buildingGrid?.[idx]) continue;
      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      if (buildings.some((bld) => bld && bld.hp > 0 && Math.hypot(bld.x - wx, bld.z - wz) < 8)) continue;
      if (existingScrap.some((sf) => sf && sf.amount > 0 && Math.hypot(sf.x - wx, sf.z - wz) < 8)) continue;
      dropTx = tx;
      dropTz = tz;
      found = true;
      break;
    }
    if (!found && map.walkGrid[dropTz * MAP_SIZE + dropTx] !== 1) {
      return null;
    }

    const w = map.tileToWorld
      ? map.tileToWorld(dropTx, dropTz)
      : { x: (dropTx + 0.5) * TILE_SIZE, z: (dropTz + 0.5) * TILE_SIZE };
    const wy = map.getHeightAtWorld ? map.getHeightAtWorld(w.x, w.z) : 0;
    const baseAmt = 1200 + Math.round(this.rng.next() * 400);
    const id = (this.sim._nextScrapFieldId = (this.sim._nextScrapFieldId || 1) + 1) - 1;
    const field = {
      id,
      tx: dropTx,
      tz: dropTz,
      x: w.x,
      y: wy,
      z: w.z,
      amount: baseAmt,
      maxAmount: baseAmt,
      isStarter: false,
      isWreckagePile: false,
    };
    this.sim.scrapFields.push(field);
    this.sim.scrapFieldById?.set(field.id, field);
    return field.id;
  }

  /**
   * Triggers a high-yield Starfire Oasis Bloom + fresh Scrap Drop in an uncontested basin,
   * emitting a global radar ping so rival caravans converge on the corridor.
   */
  triggerOasisBloom(
    opts: {
      tx?: number;
      tz?: number;
      wx?: number;
      wz?: number;
      radiusTiles?: number;
      seedScrap?: boolean;
      emitPing?: boolean;
    } = {}
  ): NomadicOasisEntry | null {
    const cs = this.sim.crystalSim as unknown as CrystalSim | null | undefined;
    if (!this.active || !this.sim.map || !cs) return null;
    const map = this.sim.map;

    let target: { tx: number; tz: number } | null = null;
    if (
      typeof opts.tx === 'number' &&
      Number.isFinite(opts.tx) &&
      typeof opts.tz === 'number' &&
      Number.isFinite(opts.tz)
    ) {
      target = {
        tx: clamp(Math.round(opts.tx), 4, MAP_SIZE - 5),
        tz: clamp(Math.round(opts.tz), 4, MAP_SIZE - 5),
      };
    } else if (
      typeof opts.wx === 'number' &&
      Number.isFinite(opts.wx) &&
      typeof opts.wz === 'number' &&
      Number.isFinite(opts.wz)
    ) {
      const tile = map.worldToTile
        ? map.worldToTile(opts.wx, opts.wz)
        : {
            tx: clamp(Math.floor(opts.wx / TILE_SIZE), 4, MAP_SIZE - 5),
            tz: clamp(Math.floor(opts.wz / TILE_SIZE), 4, MAP_SIZE - 5),
          };
      target = tile;
    } else {
      target = this._pickUncontestedOasisSpot();
    }
    if (!target) return null;

    const radiusTiles = opts.radiusTiles ?? 4.6;
    const crystalTiles = cs.seedStarfireOasisBloom(target.tx, target.tz, {
      radiusTiles,
      clearInnerTiles: 1.4,
      minAmount: 78,
      maxAmount: 100,
      sim: this.sim as unknown as CrystalSimLike,
    });
    const scrapFieldId = opts.seedScrap !== false ? this._spawnOasisScrapDrop(target.tx, target.tz) : null;

    const w = map.tileToWorld
      ? map.tileToWorld(target.tx, target.tz)
      : { x: (target.tx + 0.5) * TILE_SIZE, z: (target.tz + 0.5) * TILE_SIZE };
    const wy = map.getHeightAtWorld ? map.getHeightAtWorld(w.x, w.z) : 0;

    const entry: NomadicOasisEntry = {
      id: this.nextOasisId++,
      tx: target.tx,
      tz: target.tz,
      x: w.x,
      z: w.z,
      radiusTiles,
      spawnedAtSec: Math.round(this.elapsedSec * 100) / 100,
      crystalTiles,
      scrapFieldId,
      exposed: true,
      pinged: true,
    };
    this.activeOases.push(entry);
    while (this.activeOases.length > NOMADIC_OASIS_MAX_ACTIVE) {
      this.activeOases.shift();
    }

    this.oasisBloomsTriggered++;
    this.lastBloomAtSec = Math.round(this.elapsedSec * 100) / 100;

    if (opts.emitPing !== false) {
      this.sim.pushAlert?.(
        'oasis',
        'STARFIRE OASIS BLOOM: Rich Starfire & Scrap detected!',
        w.x,
        w.z,
        this.sim.localTeam ?? 0
      );
      this.sim.pushAlertPing?.('oasis', w.x, w.z, 'STARFIRE OASIS BLOOM', 'oasis_bloom', 12.0, { bypassDedup: true });
    }
    this.sim.pushEffect?.({
      type: 'spore_pulse',
      x: w.x,
      y: wy + 0.5,
      z: w.z,
      variant: CRYSTAL_STARFIRE,
      radius: 10.0,
      life: 1.8,
      maxLife: 1.8,
    });
    this.sim.pushEffect?.({
      type: 'recon_ring',
      x: w.x,
      y: wy + 0.5,
      z: w.z,
      radius: 14.0,
      life: 1.5,
      maxLife: 1.5,
    });
    this.sim.pushAudioEvent?.('crystal_bloom', { x: w.x, z: w.z });
    this.markNetDirty();
    return entry;
  }

  /**
   * Dispatches an Orbital Supply Drop-Pod along a transit highway via CacheVaultSystem.
   */
  triggerHighwayDropPod(opts: { wx?: number; wz?: number; kind?: string } = {}) {
    const caches = this.sim.caches as unknown as CacheVaultSystem | null | undefined;
    if (!this.active || !caches || typeof caches.spawnOrbitalDropPod !== 'function') return null;
    return caches.spawnOrbitalDropPod(opts.wx ?? null, opts.wz ?? null, {
      kind: opts.kind,
      emitPing: true,
    });
  }

  /**
   * Triggers a Creeping Cataclysm event (Orbital Derelict Crash or Acid Surge) nudging stagnant camps.
   */
  triggerCreepingCataclysm(type?: 'orbital_crash' | 'acid_surge', opts: Record<string, unknown> = {}) {
    const disasters = this.sim.disasters as unknown as DisasterSystem | null | undefined;
    if (!this.active || !disasters || typeof disasters.triggerDisaster !== 'function') return null;
    const chosen = type || (this.rng.next() < 0.65 ? 'orbital_crash' : 'acid_surge');
    return disasters.triggerDisaster(chosen, opts);
  }

  recordDropPodSpawned(_cache: { id: number; kind: string; x: number; z: number }): void {
    if (!this.active) return;
    this.dropPodsTriggered++;
    this.lastDropPodAtSec = Math.round(this.elapsedSec * 100) / 100;
    this.markNetDirty();
  }

  recordCataclysm(type: string, tx: number, tz: number, wx: number, wz: number): void {
    if (!this.active) return;
    this.cataclysmsTriggered++;
    this.lastCataclysmAtSec = Math.round(this.elapsedSec * 100) / 100;
    this.lastCataclysmType = type;

    if (type === 'orbital_crash') {
      const entry: NomadicOasisEntry = {
        id: this.nextOasisId++,
        tx,
        tz,
        x: wx,
        z: wz,
        radiusTiles: 9,
        spawnedAtSec: Math.round(this.elapsedSec * 100) / 100,
        crystalTiles: 16,
        scrapFieldId: null,
        exposed: true,
        pinged: true,
      };
      this.activeOases.push(entry);
      while (this.activeOases.length > NOMADIC_OASIS_MAX_ACTIVE) {
        this.activeOases.shift();
      }
      this.sim.pushAlertPing?.('oasis', wx, wz, 'STARFIRE CRATER OASIS', 'oasis_bloom', 12.0, { bypassDedup: true });
    }
    this.markNetDirty();
  }

  update(dt: number): void {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsedSec += dt;
    this._updateYardCampTimers(dt);

    // Migration Director: accelerate Oasis Bloom countdown under late-game drought (after initial 130s grace window)
    const drought =
      this.elapsedSec >= 130.0 && this._computeRemainingResourceBudget() < NOMADIC_OASIS_DROUGHT_THRESHOLD;
    this.nextOasisBloomTimer -= drought ? dt * 2.0 : dt;
    if (this.nextOasisBloomTimer <= 0) {
      this.triggerOasisBloom();
      this.nextOasisBloomTimer = this._rollNextOasisDelay();
    }

    const timeStep = Math.round(this.elapsedSec * 10);
    const stats = this._buildTeamStats();
    let sig = `${this.totalRelocations}|${this.oasisBloomsTriggered}|${this.dropPodsTriggered}|${this.cataclysmsTriggered}|${this.activeOases.length}|${this.isCreepingCataclysmEnabled() ? 1 : 0}`;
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

  private _buildDirectorState(): NomadicDirectorState {
    return {
      nextOasisBloomIn: Math.round(Math.max(0, this.nextOasisBloomTimer) * 100) / 100,
      oasisBloomsTriggered: this.oasisBloomsTriggered,
      dropPodsTriggered: this.dropPodsTriggered,
      cataclysmsTriggered: this.cataclysmsTriggered,
      lastBloomAtSec: this.lastBloomAtSec,
      lastDropPodAtSec: this.lastDropPodAtSec,
      lastCataclysmAtSec: this.lastCataclysmAtSec,
      lastCataclysmType: this.lastCataclysmType,
      creepingCataclysmEnabled: this.isCreepingCataclysmEnabled(),
    };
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
      activeOases: this.activeOases.map((o) => ({ ...o })),
      director: this._buildDirectorState(),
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
      activeOases: this.activeOases.map((o) => ({ ...o })),
      nextOasisId: this.nextOasisId,
      nextOasisBloomTimer: this.nextOasisBloomTimer,
      oasisBloomsTriggered: this.oasisBloomsTriggered,
      dropPodsTriggered: this.dropPodsTriggered,
      cataclysmsTriggered: this.cataclysmsTriggered,
      lastBloomAtSec: this.lastBloomAtSec,
      lastDropPodAtSec: this.lastDropPodAtSec,
      lastCataclysmAtSec: this.lastCataclysmAtSec,
      lastCataclysmType: this.lastCataclysmType,
      creepingCataclysmEnabled: this.creepingCataclysmEnabled,
      yardCampAnchors: Object.fromEntries(Object.entries(this._yardCampAnchors).map(([k, v]) => [k, { ...v }])),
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
    this.activeOases = Array.isArray(data.activeOases)
      ? data.activeOases.map((o) => ({ ...(o as NomadicOasisEntry) }))
      : [];
    this.nextOasisId =
      typeof data.nextOasisId === 'number' && Number.isFinite(data.nextOasisId)
        ? Math.max(1, Math.round(data.nextOasisId))
        : this.activeOases.reduce((m, o) => Math.max(m, (o.id || 0) + 1), 1);
    this.nextOasisBloomTimer =
      typeof data.nextOasisBloomTimer === 'number' && Number.isFinite(data.nextOasisBloomTimer)
        ? Math.max(0, data.nextOasisBloomTimer)
        : NOMADIC_OASIS_FIRST_DELAY_SEC;
    this.oasisBloomsTriggered =
      typeof data.oasisBloomsTriggered === 'number' && Number.isFinite(data.oasisBloomsTriggered)
        ? Math.max(0, Math.round(data.oasisBloomsTriggered))
        : 0;
    this.dropPodsTriggered =
      typeof data.dropPodsTriggered === 'number' && Number.isFinite(data.dropPodsTriggered)
        ? Math.max(0, Math.round(data.dropPodsTriggered))
        : 0;
    this.cataclysmsTriggered =
      typeof data.cataclysmsTriggered === 'number' && Number.isFinite(data.cataclysmsTriggered)
        ? Math.max(0, Math.round(data.cataclysmsTriggered))
        : 0;
    this.lastBloomAtSec =
      typeof data.lastBloomAtSec === 'number' && Number.isFinite(data.lastBloomAtSec) ? data.lastBloomAtSec : null;
    this.lastDropPodAtSec =
      typeof data.lastDropPodAtSec === 'number' && Number.isFinite(data.lastDropPodAtSec)
        ? data.lastDropPodAtSec
        : null;
    this.lastCataclysmAtSec =
      typeof data.lastCataclysmAtSec === 'number' && Number.isFinite(data.lastCataclysmAtSec)
        ? data.lastCataclysmAtSec
        : null;
    this.lastCataclysmType = typeof data.lastCataclysmType === 'string' ? data.lastCataclysmType : null;
    this.creepingCataclysmEnabled =
      data.creepingCataclysmEnabled !== undefined
        ? Boolean(data.creepingCataclysmEnabled)
        : this._resolveCreepingCataclysmEnabled();
    this._yardCampAnchors = {};
    if (data.yardCampAnchors && typeof data.yardCampAnchors === 'object') {
      for (const [k, v] of Object.entries(data.yardCampAnchors as Record<string, Record<string, number>>)) {
        const t = Number(k);
        if (!Number.isFinite(t) || !v) continue;
        this._yardCampAnchors[t] = {
          tx: Number(v.tx) || 0,
          tz: Number(v.tz) || 0,
          x: Number(v.x) || 0,
          z: Number(v.z) || 0,
          campSec: Number(v.campSec) || 0,
        };
      }
    }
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
      activeOases: this.activeOases.map((o) => ({
        ...o,
        x: r2(o.x),
        z: r2(o.z),
        spawnedAtSec: r2(o.spawnedAtSec),
      })),
      nextOasisBloomTimer: r2(this.nextOasisBloomTimer),
      oasisBloomsTriggered: this.oasisBloomsTriggered,
      dropPodsTriggered: this.dropPodsTriggered,
      cataclysmsTriggered: this.cataclysmsTriggered,
      lastBloomAtSec: this.lastBloomAtSec,
      lastDropPodAtSec: this.lastDropPodAtSec,
      lastCataclysmAtSec: this.lastCataclysmAtSec,
      lastCataclysmType: this.lastCataclysmType,
      creepingCataclysmEnabled: this.isCreepingCataclysmEnabled(),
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
    const emitNewOases = Boolean(this.bootstrapped && this.sim?._simInitialized);
    const prevOasisIds = emitNewOases ? new Set(this.activeOases.map((o) => o.id)) : null;
    if (Array.isArray(data.activeOases)) {
      this.activeOases = data.activeOases.map((o) => ({ ...(o as NomadicOasisEntry) }));
      this.nextOasisId = Math.max(
        this.nextOasisId,
        this.activeOases.reduce((m, o) => Math.max(m, (o.id || 0) + 1), 1)
      );
      if (emitNewOases && prevOasisIds) {
        for (let i = 0; i < this.activeOases.length; i++) {
          const o = this.activeOases[i];
          if (!o || prevOasisIds.has(o.id)) continue;
          const wy = typeof this.sim.map?.getHeightAtWorld === 'function' ? this.sim.map.getHeightAtWorld(o.x, o.z) : 0;
          this.sim.pushAlert?.(
            'oasis',
            'STARFIRE OASIS BLOOM: Rich Starfire & Scrap detected!',
            o.x,
            o.z,
            this.sim.localTeam ?? 0
          );
          this.sim.pushAlertPing?.('oasis', o.x, o.z, 'STARFIRE OASIS BLOOM', 'oasis_bloom', 12.0, {
            bypassDedup: true,
          });
          this.sim.pushEffect?.({
            type: 'spore_pulse',
            x: o.x,
            y: wy + 0.5,
            z: o.z,
            variant: CRYSTAL_STARFIRE,
            radius: 10.0,
            life: 1.8,
            maxLife: 1.8,
          });
          this.sim.pushEffect?.({
            type: 'recon_ring',
            x: o.x,
            y: wy + 0.5,
            z: o.z,
            radius: 14.0,
            life: 1.5,
            maxLife: 1.5,
          });
          this.sim.pushAudioEvent?.('crystal_bloom', { x: o.x, z: o.z });
        }
      }
    }
    if (typeof data.nextOasisBloomTimer === 'number' && Number.isFinite(data.nextOasisBloomTimer)) {
      this.nextOasisBloomTimer = Math.max(0, data.nextOasisBloomTimer);
    }
    if (typeof data.oasisBloomsTriggered === 'number' && Number.isFinite(data.oasisBloomsTriggered)) {
      this.oasisBloomsTriggered = Math.max(0, Math.round(data.oasisBloomsTriggered));
    }
    if (typeof data.dropPodsTriggered === 'number' && Number.isFinite(data.dropPodsTriggered)) {
      this.dropPodsTriggered = Math.max(0, Math.round(data.dropPodsTriggered));
    }
    if (typeof data.cataclysmsTriggered === 'number' && Number.isFinite(data.cataclysmsTriggered)) {
      this.cataclysmsTriggered = Math.max(0, Math.round(data.cataclysmsTriggered));
    }
    if (data.lastBloomAtSec !== undefined) {
      this.lastBloomAtSec =
        typeof data.lastBloomAtSec === 'number' && Number.isFinite(data.lastBloomAtSec) ? data.lastBloomAtSec : null;
    }
    if (data.lastDropPodAtSec !== undefined) {
      this.lastDropPodAtSec =
        typeof data.lastDropPodAtSec === 'number' && Number.isFinite(data.lastDropPodAtSec)
          ? data.lastDropPodAtSec
          : null;
    }
    if (data.lastCataclysmAtSec !== undefined) {
      this.lastCataclysmAtSec =
        typeof data.lastCataclysmAtSec === 'number' && Number.isFinite(data.lastCataclysmAtSec)
          ? data.lastCataclysmAtSec
          : null;
    }
    if (data.lastCataclysmType !== undefined) {
      this.lastCataclysmType = typeof data.lastCataclysmType === 'string' ? data.lastCataclysmType : null;
    }
    if (data.creepingCataclysmEnabled !== undefined) {
      this.creepingCataclysmEnabled = Boolean(data.creepingCataclysmEnabled);
    }
    this.bootstrapped = true;
    this._lastNetTimeStep = Math.round(this.elapsedSec * 10);
    this._lastNetSignature = '';
    this._netVer++;
    return true;
  }
}
