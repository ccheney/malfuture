/**
 * Deterministic 20 Hz Wave Director for Siege Protocol (`WaveSurvivalSystem`).
 * Pure simulation module with zero DOM/WebGL dependencies and a dedicated `SeededRNG` stream.
 */

import { MAP_SIZE, WORLD_SIZE, SeededRNG, clamp } from '../engine/math.js';
import {
  FACTIONS,
  SIEGE_PROTOCOL_CONFIG,
  UNITS,
  VETERANCY,
  getSiegeCoopMultiplier,
  getSiegeTargetWaves,
  normalizeSiegeConfig,
} from './config.js';
import { isNewSceneRuleItem } from './expansionConfig.js';
import type { SiegePhasePoolSpec } from './expansionConfig.js';
import { BIOME } from './map/constants.js';
import type {
  FactionId,
  SiegeConfig,
  SiegeDifficulty,
  SiegeEventType,
  SiegePortalDef,
  UnitState,
  WaveCompositionPreviewItem,
  WaveEventRecord,
  WavePhase,
  WavePlayerScoreEntry,
  WaveScoreLedger,
  WaveSurvivalSnapshot,
  WaveThreatClass,
  WorldGraph,
} from './types.js';

export interface WaveScoreLedgerFull extends WaveScoreLedger {
  unitsDestroyed: number;
  peakIncomePerMin: number;
}

export interface WaveUnitLike extends UnitState {
  path?: Array<{ x: number; z: number }>;
  waypoints?: Array<{ x: number; z: number; attackMove?: boolean }>;
  moveGoal?: { x: number; z: number } | null;
  stuckTimer?: number;
  attackTargetId?: number | string | null;
  engineerTargetId?: number | null;
  cooldown?: number;
}

export interface WaveBuildingLike {
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  w?: number;
  h?: number;
  hp: number;
  buildProgress?: number;
  poweredOff?: boolean;
  packing?: boolean;
  empTimer?: number;
  weapon?: unknown;
}

export interface WaveTeamLike {
  id: number;
  faction: string;
  isHuman?: boolean;
  isWaveDirector?: boolean;
  defeated?: boolean;
  lowPower?: boolean;
}

export interface WaveBridgeLike {
  id: number | string;
  x: number;
  z: number;
  kioskX?: number;
  kioskZ?: number;
  state?: string;
}

export interface WaveLandmarkLike {
  id: number | string;
  type: string;
  x: number;
  z: number;
  owner: number;
}

export interface WaveSimLike {
  seed: number;
  tick: number;
  time: number;
  gameMode?: string;
  localTeam?: number;
  gameOver?: boolean;
  siegeConfig?: SiegeConfig | null;
  mutators?: {
    disasters?: string | boolean;
    caches?: string | boolean;
    relics?: boolean;
    bridges?: boolean;
    sceneRules?: boolean;
    [key: string]: unknown;
  };
  teams: WaveTeamLike[];
  buildings: WaveBuildingLike[];
  units: WaveUnitLike[];
  unitById?: Map<number, WaveUnitLike>;
  buildingById?: Map<number, WaveBuildingLike>;
  stats?: Array<{ earned?: number; alloyEarned?: number }>;
  orbitalSats?: Array<{ active?: boolean }>;
  orbitalSat?: { active?: boolean } | null;
  disasters?: {
    activeDisaster?: { type?: string } | null;
    triggerDisaster?: (type: string, opts?: Record<string, unknown>) => unknown;
  } | null;
  caches?: {
    vaults?: Array<{ id: number; x: number; z: number; unlocked?: boolean; cracked?: boolean; rewardType?: string }>;
    spawnOrbitalDropPod?: (
      wx?: number | null,
      wz?: number | null,
      opts?: Record<string, unknown>
    ) => { id?: number; x?: number; z?: number } | null;
    spawnVault?: (wx: number, wz: number, rewardType?: string | null) => { id?: number; x?: number; z?: number } | null;
    refreshVault?: (vaultId: number, rewardType?: string | null) => { id?: number; x?: number; z?: number } | null;
  } | null;
  relics?: {
    relics?: Array<{ id: number }>;
  } | null;
  worldMechanics?: {
    bridges?: WaveBridgeLike[];
    techLandmarks?: WaveLandmarkLike[];
    hackBridge?: (unit: UnitState, bridgeId: number | string) => unknown;
    captureLandmark?: (unit: UnitState, landmarkId: number | string) => unknown;
  } | null;
  map: {
    size?: number;
    spawns?: Array<{ tx: number; tz: number }>;
    walkGrid?: Uint8Array;
    biomes?: Uint8Array;
    breachPortals?: SiegePortalDef[];
    worldGraph?: WorldGraph;
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
    worldToTile?: (wx: number, wz: number) => { tx: number; tz: number };
    getHeightAtWorld?: (wx: number, wz: number) => number;
  };
  pathfinder?: {
    isWorldWalkable?: (
      wx: number,
      wz: number,
      opts?: { teamAlliance?: number; teamId?: number; movementClass?: string }
    ) => boolean;
    findNearestWalkable?: (
      tx: number,
      tz: number,
      maxRadius?: number,
      avoidTx?: number,
      avoidTz?: number,
      opts?: number | { teamAlliance?: number; teamId?: number; movementClass?: string },
      movementClass?: string
    ) => { tx: number; tz: number } | null;
    findPathWorld?: (
      sx: number,
      sz: number,
      tx: number,
      tz: number,
      opts?: { teamAlliance?: number; teamId?: number; movementClass?: string; allowPartial?: boolean }
    ) => Array<{ x: number; z: number }>;
  } | null;
  spawnUnit?: (team: number, type: string, wx: number, wz: number, yaw?: number) => WaveUnitLike | null;
  _recalcUnitStats?: (unit: WaveUnitLike) => void;
  issueMove?: (
    unitIds: number | number[],
    wx: number,
    wz: number,
    options?: { attackMove?: boolean; queue?: boolean }
  ) => void;
  issueAttack?: (unitIds: number | number[], targetId: number | string, options?: { queue?: boolean }) => void;
  issueEngineerAction?: (
    unitIds: number | number[],
    targetBuildingId: number | string,
    options?: { queue?: boolean }
  ) => boolean;
  pushEffect?: (fx: Record<string, unknown>) => unknown;
  pushAlert?: (type: string, message: string, x?: number, z?: number, team?: number) => void;
  pushAlertPing?: (
    kind: string,
    x: number,
    z: number,
    label: string,
    cue?: string | null,
    duration?: number
  ) => unknown;
  _checkVictory?: () => void;
}

interface PlannedSubWaveItem {
  unitType: string;
  veterancy: number;
  portalIndex: number;
}

interface PlannedSubWave {
  delaySec: number;
  dispatched: boolean;
  items: PlannedSubWaveItem[];
}

interface UnitProgressEntry {
  x: number;
  z: number;
  stallSec: number;
  flankSide: number;
}

const TILE_WORLD = WORLD_SIZE / MAP_SIZE;
const ECONOMY_TYPES = new Set(['refinery', 'extractor', 'power', 'geotap', 'silo', 'alloysilo']);
const VANGUARD_UNITS = new Set(['scout', 'skimmer', 'droid', 'swarmer']);
const TAIL_UNITS = new Set(['siege', 'railgun', 'gunship', 'leviathan']);
const ROAD_LINK_CLASSES = new Set(['highway', 'arterial', 'track']);
const PRIMARY_TECH_LANDMARKS = new Set(['overwatch_spire', 'geo_reactor', 'nano_gantry', 'skydrop_pad']);
const DISASTER_EVENT_POOL: readonly SiegeEventType[] = ['ion_storm', 'acid_surge', 'orbital_crash'];
const LULL_SUPPLY_KINDS = ['alloy_pallet', 'combat_chip', 'nano_kit'] as const;

function sectorLabelFromTile(tx: number, tz: number): string {
  const cx = MAP_SIZE * 0.5;
  const cz = MAP_SIZE * 0.5;
  const dx = tx - cx;
  const dz = tz - cz;
  const angle = Math.atan2(dz, dx);
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const idx = ((Math.round((angle / (Math.PI * 2)) * 8) % 8) + 8) % 8;
  return dirs[idx];
}

function tileToWorldFallback(map: WaveSimLike['map'], tx: number, tz: number): { x: number; z: number } {
  if (typeof map.tileToWorld === 'function') {
    return map.tileToWorld(tx, tz);
  }
  return { x: (tx + 0.5) * TILE_WORLD, z: (tz + 0.5) * TILE_WORLD };
}

function getUnitBudgetCost(unitType: string, factionId: FactionId): number {
  const def = UNITS[unitType];
  if (!def) return 200;
  const base = (def.cost || 150) + (def.alloyCost || 0) * 0.5;
  const fac = FACTIONS[factionId];
  const mult = fac?.unitCostMult ?? fac?.costMult ?? 1.0;
  return Math.max(80, Math.round(base * mult));
}

function getUnitKillScore(unitType: string): number {
  const def = UNITS[unitType];
  if (!def) return 25;
  if (def.isLeviathan || unitType === 'leviathan') return 350;
  return Math.max(20, Math.round(((def.cost || 150) + (def.alloyCost || 0) * 0.5) * 0.08));
}

export class WaveSurvivalSystem {
  sim: WaveSimLike;
  rng: SeededRNG;
  _netVer: number;

  wave: number;
  wavesCleared: number;
  finalWaveCleared: boolean;
  phase: WavePhase;
  phaseTimeLeft: number;
  phaseDuration: number;
  threatClass: WaveThreatClass;
  waveFaction: FactionId;
  isBossWave: boolean;
  activeEvent: string | null;
  nextEventWave: number;
  lastEventWave: number;
  lastEventType: SiegeEventType | null;
  lastEventCategory: 'disaster' | 'lull_raid' | null;
  pendingLullEvent: SiegeEventType | null;
  eventHistory: WaveEventRecord[];

  portals: SiegePortalDef[];
  activePortals: SiegePortalDef[];
  plannedComposition: WaveCompositionPreviewItem[];
  subWaves: PlannedSubWave[];
  spawningElapsed: number;
  totalWaveHostiles: number;

  waveUnits: Map<number, number>;
  waveSpawnedDone: Set<number>;
  wavesClearedSet: Set<number>;
  unitProgress: Map<number, UnitProgressEntry>;
  directorTickAccum: number;
  incomeSampleTimer: number;
  lastSampledIncomeTotal: number;
  nextFlankSign: number;
  teamKillScores: Record<number, number>;

  ledger: WaveScoreLedgerFull;

  constructor(sim: WaveSimLike) {
    this.sim = sim;
    const derivedSeed = ((sim.seed || 1337) ^ 0x517cc1b7) >>> 0 || 1;
    this.rng = new SeededRNG(derivedSeed);
    this._netVer = 1;

    const cfg = normalizeSiegeConfig(sim.siegeConfig);
    const diff = SIEGE_PROTOCOL_CONFIG.difficulties[cfg.difficulty] || SIEGE_PROTOCOL_CONFIG.difficulties.standard;
    const graceSec =
      typeof cfg.graceSec === 'number' && Number.isFinite(cfg.graceSec) && cfg.graceSec >= 0
        ? cfg.graceSec
        : diff.graceSec;

    this.wave = 0;
    this.wavesCleared = 0;
    this.finalWaveCleared = false;
    this.phase = 'grace';
    this.phaseTimeLeft = graceSec;
    this.phaseDuration = graceSec;
    this.threatClass = 'probe';
    this.waveFaction = SIEGE_PROTOCOL_CONFIG.factionRotation[0];
    this.isBossWave = false;
    this.activeEvent = null;
    this.nextEventWave = this.rng.int(2, 3);
    this.lastEventWave = 0;
    this.lastEventType = null;
    this.lastEventCategory = null;
    this.pendingLullEvent = null;
    this.eventHistory = [];

    this.portals = this._resolvePortals();
    this.activePortals = [];
    this.plannedComposition = [];
    this.subWaves = [];
    this.spawningElapsed = 0;
    this.totalWaveHostiles = 0;

    this.waveUnits = new Map();
    this.waveSpawnedDone = new Set();
    this.wavesClearedSet = new Set();
    this.unitProgress = new Map();
    this.directorTickAccum = 0;
    this.incomeSampleTimer = 0;
    this.lastSampledIncomeTotal = 0;
    this.nextFlankSign = 1;
    this.teamKillScores = {};

    this.ledger = this._createEmptyLedger();
  }

  static computeWaveBudget(wave: number, difficulty: SiegeDifficulty, defenderCount: number): number {
    const w = Math.max(1, Math.floor(wave));
    const diff = SIEGE_PROTOCOL_CONFIG.difficulties[difficulty] || SIEGE_PROTOCOL_CONFIG.difficulties.standard;
    const coopMult = getSiegeCoopMultiplier(defenderCount);
    const raw = diff.baseBudget * (1 + diff.budgetGrowthLinear * w + diff.budgetGrowthQuad * w * w) * coopMult;
    return Math.round(raw);
  }

  static computeLullDuration(wave: number): number {
    const t = SIEGE_PROTOCOL_CONFIG.timing;
    return Math.max(t.lullMinSec, t.lullBaseSec - t.lullDecayPerWaveSec * Math.max(0, wave));
  }

  static getPhaseForWave(wave: number): SiegePhasePoolSpec {
    const w = Math.max(1, Math.floor(wave));
    const phases = SIEGE_PROTOCOL_CONFIG.phases;
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      if (w >= p.minWave && (p.maxWave === null || w <= p.maxWave)) {
        return p;
      }
    }
    return phases[phases.length - 1];
  }

  static isBossWaveNumber(wave: number): boolean {
    const { bossFirstWave, bossIntervalWaves } = SIEGE_PROTOCOL_CONFIG.timing;
    return wave >= bossFirstWave && (wave - bossFirstWave) % bossIntervalWaves === 0;
  }

  private _createEmptyLedger(): WaveScoreLedgerFull {
    const perTeam: Record<number, WavePlayerScoreEntry> = {};
    const teams = this.sim.teams || [];
    for (let i = 0; i < teams.length; i++) {
      const t = teams[i];
      if (!t || t.isWaveDirector) continue;
      perTeam[t.id] = {
        team: t.id,
        kills: 0,
        bossesKilled: 0,
        damageDealt: 0,
        wreckageReclaimed: 0,
        score: 0,
      };
    }
    return {
      totalScore: 0,
      wavesCleared: 0,
      kills: 0,
      unitsDestroyed: 0,
      bossesDestroyed: 0,
      earlyClearBonus: 0,
      wreckageReclaimed: 0,
      survivalTimeSec: 0,
      peakIncomePerMin: 0,
      perTeam,
    };
  }

  private _ensureTeamScoreEntry(team: number): WavePlayerScoreEntry | null {
    const ts = this.sim.teams?.[team];
    if (!ts || ts.isWaveDirector) return null;
    if (!this.ledger.perTeam[team]) {
      this.ledger.perTeam[team] = {
        team,
        kills: 0,
        bossesKilled: 0,
        damageDealt: 0,
        wreckageReclaimed: 0,
        score: 0,
      };
    }
    return this.ledger.perTeam[team];
  }

  private _recomputeTotalScore(): void {
    let teamScoreSum = 0;
    const entries = Object.values(this.ledger.perTeam);
    for (let i = 0; i < entries.length; i++) {
      teamScoreSum += entries[i].score || 0;
    }
    this.ledger.totalScore = Math.round(
      teamScoreSum +
        this.ledger.wavesCleared * 1000 +
        this.ledger.earlyClearBonus +
        Math.floor(this.ledger.survivalTimeSec)
    );
  }

  private _getDefenderCount(): number {
    let count = 0;
    const teams = this.sim.teams || [];
    for (let i = 0; i < teams.length; i++) {
      if (teams[i] && !teams[i].isWaveDirector) count++;
    }
    return Math.max(1, count);
  }

  private _getDirectorTeamIndex(): number {
    const teams = this.sim.teams || [];
    for (let i = 0; i < teams.length; i++) {
      if (teams[i]?.isWaveDirector) return i;
    }
    return -1;
  }

  private _getConfig(): SiegeConfig {
    return normalizeSiegeConfig(this.sim.siegeConfig);
  }

  getWaveBudget(wave: number): number {
    return WaveSurvivalSystem.computeWaveBudget(wave, this._getConfig().difficulty, this._getDefenderCount());
  }

  getLullDuration(wave: number): number {
    return WaveSurvivalSystem.computeLullDuration(wave);
  }

  getOverlapTimeout(wave: number): number {
    return Math.min(180, 100 + Math.max(1, wave) * 4);
  }

  getPortals(): SiegePortalDef[] {
    return this.portals.map((p) => ({ ...p }));
  }

  private _resolvePortals(): SiegePortalDef[] {
    const map = this.sim.map;
    if (Array.isArray(map?.breachPortals) && map.breachPortals.length > 0) {
      return map.breachPortals.map((p, idx) => {
        const w = tileToWorldFallback(map, p.tx, p.tz);
        const sector = p.sector || sectorLabelFromTile(p.tx, p.tz);
        return {
          id: p.id || `portal_${idx}`,
          name: p.name || `Breach Portal ${sector}`,
          tx: p.tx,
          tz: p.tz,
          x: p.x ?? w.x,
          z: p.z ?? w.z,
          sector,
          laneTag: p.laneTag,
        };
      });
    }

    // Fallback on standard skirmish maps: derive Breach Portals from unused map spawns.
    const spawns = map?.spawns || [];
    const defenderCount = this._getDefenderCount();
    const unusedSpawns = spawns.slice(defenderCount);
    if (unusedSpawns.length > 0) {
      return unusedSpawns.map((sp, idx) => {
        const w = tileToWorldFallback(map, sp.tx, sp.tz);
        const sector = sectorLabelFromTile(sp.tx, sp.tz);
        return {
          id: `spawn_portal_${idx}`,
          name: `Breach Sector ${sector}`,
          tx: sp.tx,
          tz: sp.tz,
          x: w.x,
          z: w.z,
          sector,
          laneTag: 'spawn_fallback',
        };
      });
    }

    // Secondary fallback if all spawns are occupied by co-op defenders: pick walkable rim sectors
    // maximally distant from defender spawns.
    const defenderSpawns = spawns.slice(0, defenderCount);
    const rimCandidates: Array<[number, number]> = [
      [10, 10],
      [MAP_SIZE - 11, 10],
      [10, MAP_SIZE - 11],
      [MAP_SIZE - 11, MAP_SIZE - 11],
      [Math.floor(MAP_SIZE * 0.5), 10],
      [Math.floor(MAP_SIZE * 0.5), MAP_SIZE - 11],
      [10, Math.floor(MAP_SIZE * 0.5)],
      [MAP_SIZE - 11, Math.floor(MAP_SIZE * 0.5)],
    ];
    const scored: Array<{ tx: number; tz: number; dist: number }> = [];
    for (let i = 0; i < rimCandidates.length; i++) {
      const [rx, rz] = rimCandidates[i];
      const safe = this.sim.pathfinder?.findNearestWalkable?.(rx, rz, 14) || { tx: rx, tz: rz };
      let minD = Infinity;
      for (let s = 0; s < defenderSpawns.length; s++) {
        const d = Math.hypot(safe.tx - defenderSpawns[s].tx, safe.tz - defenderSpawns[s].tz);
        if (d < minD) minD = d;
      }
      scored.push({ tx: safe.tx, tz: safe.tz, dist: minD });
    }
    scored.sort((a, b) => b.dist - a.dist);
    const chosen = scored.slice(0, 4);
    return chosen.map((c, idx) => {
      const w = tileToWorldFallback(map, c.tx, c.tz);
      const sector = sectorLabelFromTile(c.tx, c.tz);
      return {
        id: `rim_portal_${idx}`,
        name: `Outer Breach ${sector}`,
        tx: c.tx,
        tz: c.tz,
        x: w.x,
        z: w.z,
        sector,
        laneTag: 'rim_fallback',
      };
    });
  }

  hasCompositionPreview(): boolean {
    const teams = this.sim.teams || [];
    const buildings = this.sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.type !== 'radar') continue;
      if ((b.buildProgress ?? 1.0) < 1.0 || b.poweredOff || b.packing || (b.empTimer || 0) > 1.5) continue;
      const ts = teams[b.team];
      if (ts && !ts.isWaveDirector && !ts.defeated && !ts.lowPower) return true;
    }

    const landmarks = this.sim.worldMechanics?.techLandmarks || [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm || lm.type !== 'overwatch_spire' || lm.owner < 0) continue;
      const ts = teams[lm.owner];
      if (ts && !ts.isWaveDirector && !ts.defeated) return true;
    }

    const sats = this.sim.orbitalSats || [];
    for (let t = 0; t < sats.length; t++) {
      const ts = teams[t];
      if (ts && !ts.isWaveDirector && !ts.defeated && sats[t]?.active) return true;
    }
    if (this.sim.orbitalSat?.active) {
      const lt = this.sim.localTeam ?? 0;
      const ts = lt >= 0 ? teams[lt] : undefined;
      if (!ts || (!ts.isWaveDirector && !ts.defeated)) return true;
    }
    return false;
  }

  isWaveUnit(unitId: number): boolean {
    return this.waveUnits.has(unitId);
  }

  onDamageDealt(attackerTeam: number, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const entry = this._ensureTeamScoreEntry(attackerTeam);
    if (!entry) return;
    entry.damageDealt += amount;
    const prevScore = entry.score;
    entry.score = this._computeTeamScore(entry);
    if (entry.score !== prevScore) this._recomputeTotalScore();
    this._netVer++;
  }

  onHostileKilled(unit: UnitState, attacker: { team?: number; kind?: string } | null = null): void {
    const wasTracked = this.waveUnits.has(unit.id);
    const isDirectorUnit = Boolean(this.sim.teams?.[unit.team]?.isWaveDirector);
    if (!wasTracked && !isDirectorUnit) return;

    this.waveUnits.delete(unit.id);
    this.unitProgress.delete(unit.id);

    const isBoss = unit.type === 'leviathan' || Boolean(UNITS[unit.type]?.isLeviathan);
    this.ledger.kills++;
    this.ledger.unitsDestroyed = this.ledger.kills;
    if (isBoss) this.ledger.bossesDestroyed++;

    const attackerTeam = attacker?.team;
    const entry =
      typeof attackerTeam === 'number' && attackerTeam >= 0 ? this._ensureTeamScoreEntry(attackerTeam) : null;
    if (entry) {
      entry.kills++;
      if (isBoss) entry.bossesKilled++;
      const pts = getUnitKillScore(unit.type);
      this.teamKillScores[entry.team] = (this.teamKillScores[entry.team] || 0) + pts;
      entry.score = this._computeTeamScore(entry);
    } else {
      // Credit global total score when killed by hazards/crystals without a direct attacker
      const firstDef = this.sim.teams.find((t) => t && !t.isWaveDirector && !t.defeated);
      if (firstDef) {
        const fb = this._ensureTeamScoreEntry(firstDef.id);
        if (fb) {
          this.teamKillScores[fb.team] =
            (this.teamKillScores[fb.team] || 0) + Math.round(getUnitKillScore(unit.type) * 0.5);
          fb.score = this._computeTeamScore(fb);
        }
      }
    }

    this._recomputeTotalScore();
    this._checkWavesCleared();
    this._netVer++;
  }

  onWreckageReclaimed(team: number, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const amt = Math.round(amount);
    if (amt <= 0) return;
    this.ledger.wreckageReclaimed += amt;
    const entry = this._ensureTeamScoreEntry(team);
    if (entry) {
      entry.wreckageReclaimed += amt;
      entry.score = this._computeTeamScore(entry);
    }
    this._recomputeTotalScore();
    this._netVer++;
  }

  private _computeTeamScore(entry: WavePlayerScoreEntry): number {
    const killPoints = this.teamKillScores[entry.team] || 0;
    return Math.round(killPoints + entry.wreckageReclaimed * 2 + Math.floor(entry.damageDealt * 0.05));
  }

  private _pruneAndVerifyWaveUnits(): void {
    const byId = this.sim.unitById;
    for (const unitId of this.waveUnits.keys()) {
      const u = byId ? byId.get(unitId) : this.sim.units.find((x) => x && x.id === unitId);
      if (!u || u.hp <= 0) {
        this.waveUnits.delete(unitId);
        this.unitProgress.delete(unitId);
      }
    }
    this._checkWavesCleared();
  }

  private _checkWavesCleared(): void {
    for (const w of this.waveSpawnedDone) {
      if (this.wavesClearedSet.has(w)) continue;
      let anyAliveForWave = false;
      for (const unitWave of this.waveUnits.values()) {
        if (unitWave === w) {
          anyAliveForWave = true;
          break;
        }
      }
      if (!anyAliveForWave) {
        this.wavesClearedSet.add(w);
        this.wavesCleared = Math.max(this.wavesCleared, this.wavesClearedSet.size);
        this.ledger.wavesCleared = this.wavesCleared;
        this._recomputeTotalScore();
        const cfg = this._getConfig();
        const targetWaves = getSiegeTargetWaves(cfg.variant);
        if (targetWaves !== null && this.wavesCleared >= targetWaves && this.waveUnits.size === 0) {
          this.finalWaveCleared = true;
        }
      }
    }
  }

  private _samplePeakIncome(dt: number): void {
    this.incomeSampleTimer += dt;
    if (this.incomeSampleTimer < 5.0) return;
    const elapsed = this.incomeSampleTimer;
    this.incomeSampleTimer = 0;

    let total = 0;
    const stats = this.sim.stats || [];
    const teams = this.sim.teams || [];
    for (let t = 0; t < teams.length; t++) {
      if (!teams[t] || teams[t].isWaveDirector) continue;
      total += (stats[t]?.earned || 0) + (stats[t]?.alloyEarned || 0);
    }
    const delta = Math.max(0, total - this.lastSampledIncomeTotal);
    this.lastSampledIncomeTotal = total;
    const perMin = Math.round((delta / Math.max(0.1, elapsed)) * 60);
    if (perMin > this.ledger.peakIncomePerMin) {
      this.ledger.peakIncomePerMin = perMin;
    }
  }

  private _beginTelegraph(nextWave: number): void {
    if (this.activeEvent === 'orbital_supply_drop' || this.activeEvent === 'guarded_vault') {
      this.activeEvent = null;
    }
    this.wave = nextWave;
    this.phase = 'telegraph';
    this.phaseDuration = SIEGE_PROTOCOL_CONFIG.timing.telegraphSec;
    this.phaseTimeLeft = this.phaseDuration;
    this._rollWavePlan(nextWave);

    const firstPortal = this.activePortals[0];
    if (firstPortal) {
      const fShort = SIEGE_PROTOCOL_CONFIG.factions[this.waveFaction]?.shortName || this.waveFaction.toUpperCase();
      const label = this.isBossWave
        ? `BOSS WAVE ${nextWave} (${fShort}) INCOMING`
        : `WAVE ${nextWave} (${fShort}) INCOMING`;
      this.sim.pushAlert?.('wave', label, firstPortal.x ?? 0, firstPortal.z ?? 0, this.sim.localTeam ?? 0);
      this.sim.pushAlertPing?.('enemy', firstPortal.x ?? 0, firstPortal.z ?? 0, label, null, 6.0);
    }
  }

  private _rollWavePlan(waveNum: number): void {
    const cfg = this._getConfig();
    const diff = SIEGE_PROTOCOL_CONFIG.difficulties[cfg.difficulty] || SIEGE_PROTOCOL_CONFIG.difficulties.standard;
    const phaseSpec = WaveSurvivalSystem.getPhaseForWave(waveNum);
    const isBoss = WaveSurvivalSystem.isBossWaveNumber(waveNum);
    this.isBossWave = isBoss;

    const rotation = SIEGE_PROTOCOL_CONFIG.factionRotation;
    this.waveFaction = rotation[(waveNum - 1) % rotation.length];

    if (isBoss) {
      this.threatClass = 'boss';
    } else if (waveNum <= 3) {
      this.threatClass = this.waveFaction === 'chitin' && this.rng.next() < 0.5 ? 'swarm' : 'probe';
    } else if (waveNum <= 6) {
      this.threatClass = 'armor';
    } else if (waveNum <= 10) {
      this.threatClass = 'air_emp';
    } else if (waveNum <= 15) {
      this.threatClass = this.rng.next() < 0.35 ? 'combined_arms' : 'siege';
    } else {
      this.threatClass = this.rng.next() < 0.3 ? 'combined_arms' : 'overdrive';
    }

    // Choose 1-4 Breach Portals for this wave
    let vectorCount = phaseSpec.minVectors;
    if (phaseSpec.maxVectors > phaseSpec.minVectors) {
      if (this.rng.next() < diff.multiVectorProb) {
        vectorCount = Math.min(
          phaseSpec.maxVectors,
          phaseSpec.minVectors + 1 + (phaseSpec.maxVectors - phaseSpec.minVectors > 1 && waveNum >= 18 ? 1 : 0)
        );
      }
    }
    vectorCount = clamp(vectorCount, 1, Math.max(1, this.portals.length));

    const shuffledPortals = this.portals.slice();
    for (let i = shuffledPortals.length - 1; i > 0; i--) {
      const j = this.rng.int(0, i);
      const tmp = shuffledPortals[i];
      shuffledPortals[i] = shuffledPortals[j];
      shuffledPortals[j] = tmp;
    }
    this.activePortals = shuffledPortals.slice(0, vectorCount);

    // Budget & unit composition roll
    let remaining = this.getWaveBudget(waveNum);
    const rolled: Array<{ unitType: string; veterancy: number }> = [];

    const rollVet = (forceBossTier = false): number => {
      if (forceBossTier) {
        if (waveNum >= 20) return 2;
        if (waveNum >= 15) return 1;
        return 0;
      }
      const overdriveVet = waveNum >= 16 ? 0.22 + (waveNum - 16) * 0.025 : 0;
      const overdriveElite = waveNum >= 16 ? 0.1 + (waveNum - 16) * 0.02 : 0;
      const eChance = clamp(diff.eliteChance + overdriveElite, 0, 0.75);
      const vChance = clamp(diff.veterancyChance + Math.max(0, waveNum - 8) * 0.02 + overdriveVet, 0, 0.9);
      const r = this.rng.next();
      if (r < eChance) return 2;
      if (r < eChance + vChance) return 1;
      return 0;
    };

    if (isBoss) {
      const bossCount = waveNum >= 16 ? Math.min(3, 1 + Math.floor((waveNum - 15) / 5)) : 1;
      const bossCost = getUnitBudgetCost('leviathan', this.waveFaction);
      for (let b = 0; b < bossCount; b++) {
        if (b === 0 || remaining >= bossCost) {
          rolled.push({ unitType: 'leviathan', veterancy: rollVet(true) });
          remaining = Math.max(0, remaining - bossCost);
        }
      }
    }

    const poolSet = new Set<string>(phaseSpec.units);
    if (waveNum >= 4 && this._hasEngineerObjectives()) {
      poolSet.add('engineer');
    }
    const candidates = Array.from(poolSet).filter((uId) => Boolean(UNITS[uId]) && uId !== 'leviathan');
    const preferred = new Set<string>(SIEGE_PROTOCOL_CONFIG.factions[this.waveFaction]?.preferredUnits || []);

    let engineerCount = 0;
    const maxEngineers = Math.min(2, this.activePortals.length);
    const maxUnits = Math.min(80, 18 + waveNum * 3);

    const minCost = candidates.reduce((m, uId) => Math.min(m, getUnitBudgetCost(uId, this.waveFaction)), Infinity);
    while (remaining >= minCost && rolled.length < maxUnits) {
      const affordable: Array<{ id: string; cost: number; weight: number }> = [];
      let totalWeight = 0;
      for (let i = 0; i < candidates.length; i++) {
        const uId = candidates[i];
        if (uId === 'engineer' && engineerCount >= maxEngineers) continue;
        const cost = getUnitBudgetCost(uId, this.waveFaction);
        if (cost <= remaining) {
          const w = preferred.has(uId) ? 2.4 : 1.0;
          affordable.push({ id: uId, cost, weight: w });
          totalWeight += w;
        }
      }
      if (affordable.length === 0 || totalWeight <= 0) break;

      let pickRoll = this.rng.next() * totalWeight;
      let chosen = affordable[affordable.length - 1];
      for (let i = 0; i < affordable.length; i++) {
        pickRoll -= affordable[i].weight;
        if (pickRoll <= 0) {
          chosen = affordable[i];
          break;
        }
      }
      if (chosen.id === 'engineer') engineerCount++;
      rolled.push({ unitType: chosen.id, veterancy: rollVet(false) });
      remaining -= chosen.cost;
    }

    // Ensure non-empty fallback wave even if budget math is extreme
    if (rolled.length === 0) {
      rolled.push({ unitType: 'droid', veterancy: 0 }, { unitType: 'droid', veterancy: 0 });
    }

    // Build composition preview summary
    const compMap = new Map<string, WaveCompositionPreviewItem>();
    for (let i = 0; i < rolled.length; i++) {
      const item = rolled[i];
      const key = `${item.unitType}:${item.veterancy}`;
      const existing = compMap.get(key);
      if (existing) {
        existing.count++;
      } else {
        compMap.set(key, {
          unitType: item.unitType,
          count: 1,
          ...(item.veterancy > 0 ? { veterancy: item.veterancy } : {}),
        });
      }
    }
    this.plannedComposition = Array.from(compMap.values());
    this.totalWaveHostiles = rolled.length;

    // Partition into 2-3 staggered sub-waves: vanguard -> main body -> siege/air tail
    const subWaveCount = rolled.length <= 5 || waveNum <= 2 ? 2 : 3;
    const buckets: PlannedSubWaveItem[][] = Array.from({ length: subWaveCount }, () => []);
    for (let i = 0; i < rolled.length; i++) {
      const r = rolled[i];
      const portalIndex = i % this.activePortals.length;
      const item: PlannedSubWaveItem = {
        unitType: r.unitType,
        veterancy: r.veterancy,
        portalIndex,
      };
      if (subWaveCount === 2) {
        const bIdx = VANGUARD_UNITS.has(r.unitType) ? 0 : 1;
        buckets[bIdx].push(item);
      } else {
        const bIdx = VANGUARD_UNITS.has(r.unitType) ? 0 : TAIL_UNITS.has(r.unitType) ? 2 : 1;
        buckets[bIdx].push(item);
      }
    }

    // Rebalance if any sub-wave bucket ended up empty so every wave genuinely staggers 2-3 sub-waves
    for (let b = 0; b < buckets.length; b++) {
      if (buckets[b].length > 0) continue;
      let donorIdx = -1;
      let donorLen = 1;
      for (let d = 0; d < buckets.length; d++) {
        if (buckets[d].length > donorLen) {
          donorLen = buckets[d].length;
          donorIdx = d;
        }
      }
      if (donorIdx >= 0) {
        const takeCount = Math.max(1, Math.floor(buckets[donorIdx].length / 2));
        for (let k = 0; k < takeCount; k++) {
          const moved = buckets[donorIdx].pop();
          if (moved) buckets[b].push(moved);
        }
      }
    }

    const nonEmptyBuckets = buckets.filter((b) => b.length > 0);
    const { subWaveSpanMinSec, subWaveSpanMaxSec } = SIEGE_PROTOCOL_CONFIG.timing;
    const span = this.rng.range(subWaveSpanMinSec, subWaveSpanMaxSec);
    const actualCount = nonEmptyBuckets.length;
    this.subWaves = nonEmptyBuckets.map((items, idx) => {
      const frac = actualCount <= 1 ? 0 : idx / actualCount;
      return {
        delaySec: Math.round(span * frac * 100) / 100,
        dispatched: false,
        items,
      };
    });
    this._rolledSpawnSpan = span;
  }

  private _rolledSpawnSpan = 18;

  private _isMutatorDisastersEnabled(): boolean {
    const raw = this.sim.mutators?.disasters;
    return raw !== 'off' && raw !== false;
  }

  private _isMutatorCachesEnabled(): boolean {
    const raw = this.sim.mutators?.caches;
    return raw !== 'off' && raw !== false;
  }

  private _isMutatorRelicsEnabled(): boolean {
    return this.sim.mutators?.relics !== false;
  }

  private _getDefenderYardsAndSpawns(): Array<{ tx: number; tz: number }> {
    const pts: Array<{ tx: number; tz: number }> = [];
    const teams = this.sim.teams || [];
    const buildings = this.sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || b.type !== 'yard') continue;
      if (teams[b.team]?.isWaveDirector) continue;
      pts.push({
        tx: Math.floor(b.x / TILE_WORLD),
        tz: Math.floor(b.z / TILE_WORLD),
      });
    }
    const spawns = this.sim.map?.spawns || [];
    const defCount = this._getDefenderCount();
    for (let i = 0; i < Math.min(defCount, spawns.length); i++) {
      const s = spawns[i];
      if (s) pts.push({ tx: s.tx, tz: s.tz });
    }
    if (pts.length === 0) {
      pts.push({ tx: Math.floor(MAP_SIZE * 0.5), tz: Math.floor(MAP_SIZE * 0.5) });
    }
    return pts;
  }

  private _pickRingSpot(
    ring: 'mid' | 'outer' | 'mid_outer',
    minYardTiles = 20,
    extraAvoidPoints: Array<{ x: number; z: number; r: number }> = []
  ): { x: number; z: number } {
    const map = this.sim.map;
    const yardPts = this._getDefenderYardsAndSpawns();
    const defBlds = this._getDefenderBuildings();
    const half = MAP_SIZE * 0.5;

    interface RingCandidate {
      tx: number;
      tz: number;
      score: number;
      minYardDist: number;
    }
    const candidates: RingCandidate[] = [];
    const fallbacks: RingCandidate[] = [];

    for (let tz = 8; tz <= MAP_SIZE - 9; tz += 3) {
      for (let tx = 8; tx <= MAP_SIZE - 9; tx += 3) {
        const idx = tz * MAP_SIZE + tx;
        const walk = map?.walkGrid ? map.walkGrid[idx] : 1;
        if (walk !== 1) continue;
        const biome = map?.biomes ? map.biomes[idx] : BIOME.DIRT;
        if (biome === BIOME.CLIFF || biome === BIOME.WATER || biome === BIOME.SEEP) continue;

        let minYardDist = Infinity;
        for (let i = 0; i < yardPts.length; i++) {
          const d = Math.hypot(tx - yardPts[i].tx, tz - yardPts[i].tz);
          if (d < minYardDist) minYardDist = d;
        }

        const w = tileToWorldFallback(map, tx, tz);
        let tooCloseToDefBld = false;
        for (let i = 0; i < defBlds.length; i++) {
          if (Math.hypot(w.x - defBlds[i].x, w.z - defBlds[i].z) < 20) {
            tooCloseToDefBld = true;
            break;
          }
        }
        let nearPortal = false;
        for (let i = 0; i < this.portals.length; i++) {
          const p = this.portals[i];
          if (Math.hypot(tx - p.tx, tz - p.tz) < 6) {
            nearPortal = true;
            break;
          }
        }
        let nearAvoid = false;
        for (let i = 0; i < extraAvoidPoints.length; i++) {
          const av = extraAvoidPoints[i];
          if (Math.hypot(w.x - av.x, w.z - av.z) < av.r) {
            nearAvoid = true;
            break;
          }
        }

        const centerDist = Math.hypot(tx - half, tz - half);
        let score =
          ring === 'outer'
            ? centerDist * 0.65
            : ring === 'mid'
              ? 36 - Math.abs(centerDist - 30) * 0.75
              : 32 - Math.abs(centerDist - 34) * 0.45;
        if (biome === BIOME.MARSH) score -= 5;
        if (nearPortal) score -= 18;
        if (nearAvoid) score -= 24;
        if (tooCloseToDefBld) score -= 16;
        score += this.rng.range(-2, 2);

        const entry: RingCandidate = { tx, tz, score, minYardDist };
        if (minYardDist >= minYardTiles && !tooCloseToDefBld && !nearPortal && !nearAvoid) {
          candidates.push(entry);
        } else if (minYardDist >= minYardTiles) {
          fallbacks.push(entry);
        } else if (fallbacks.length < 32) {
          fallbacks.push(entry);
        }
      }
    }

    let picked: { tx: number; tz: number };
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      const poolSize = Math.min(8, candidates.length);
      picked = candidates[this.rng.int(0, poolSize - 1)];
    } else if (fallbacks.length > 0) {
      fallbacks.sort((a, b) => b.minYardDist - a.minYardDist || b.score - a.score);
      picked = fallbacks[0];
    } else {
      picked = { tx: Math.floor(half), tz: Math.floor(half) };
    }

    const world = tileToWorldFallback(map, picked.tx, picked.tz);
    return {
      x: clamp(world.x, TILE_WORLD * 2, WORLD_SIZE - TILE_WORLD * 2),
      z: clamp(world.z, TILE_WORLD * 2, WORLD_SIZE - TILE_WORLD * 2),
    };
  }

  private _pickFromPoolNoRepeat<T extends string>(pool: readonly T[], lastValue: string | null): T {
    if (pool.length <= 1) return pool[0];
    const filtered = lastValue ? pool.filter((item) => item !== lastValue) : pool;
    const choices = filtered.length > 0 ? filtered : pool;
    return choices[this.rng.int(0, choices.length - 1)];
  }

  private _scheduleWaveEventForWave(waveNum: number): void {
    // If a lull raid was pending from an overlapped wave without a lull, dispatch it before rolling next beat.
    if (this.pendingLullEvent) {
      const pending = this.pendingLullEvent;
      this.pendingLullEvent = null;
      this.triggerWaveEvent(pending);
      this.nextEventWave = waveNum + this.rng.int(2, 3);
      return;
    }

    if (waveNum < this.nextEventWave) return;

    const disastersOn = this._isMutatorDisastersEnabled();
    const cachesOn = this._isMutatorCachesEnabled();
    const targetWaves = getSiegeTargetWaves(this._getConfig().variant);
    const isFinalHoldout = targetWaves !== null && waveNum >= targetWaves;

    const canDisaster = disastersOn && Boolean(this.sim.disasters?.triggerDisaster);
    const canLullRaid = cachesOn && Boolean(this.sim.caches) && !isFinalHoldout;

    if (!canDisaster && !canLullRaid) {
      this.nextEventWave = waveNum + this.rng.int(2, 3);
      return;
    }

    let category: 'disaster' | 'lull_raid';
    if (canDisaster && canLullRaid) {
      if (this.lastEventCategory === 'disaster') {
        category = 'lull_raid';
      } else if (this.lastEventCategory === 'lull_raid') {
        category = 'disaster';
      } else {
        category = this.rng.next() < 0.5 ? 'disaster' : 'lull_raid';
      }
    } else {
      category = canDisaster ? 'disaster' : 'lull_raid';
    }

    if (category === 'disaster') {
      const chosen = this._pickFromPoolNoRepeat(DISASTER_EVENT_POOL, this.lastEventType);
      this.triggerWaveEvent(chosen);
      this.nextEventWave = waveNum + this.rng.int(2, 3);
    } else {
      const lullPool: readonly SiegeEventType[] =
        waveNum >= 4 ? ['orbital_supply_drop', 'guarded_vault'] : ['orbital_supply_drop'];
      this.pendingLullEvent = this._pickFromPoolNoRepeat(lullPool, this.lastEventType);
    }
  }

  triggerWaveEvent(
    eventType: SiegeEventType,
    opts: { wx?: number; wz?: number; kind?: string; force?: boolean } = {}
  ): boolean {
    const force = Boolean(opts.force);
    const isDisaster = eventType === 'ion_storm' || eventType === 'acid_surge' || eventType === 'orbital_crash';
    if (isDisaster && !force && !this._isMutatorDisastersEnabled()) return false;
    if (!isDisaster && !force && !this._isMutatorCachesEnabled()) return false;

    let firedX = WORLD_SIZE * 0.5;
    let firedZ = WORLD_SIZE * 0.5;
    let success = false;

    if (eventType === 'orbital_crash') {
      if (!this.sim.disasters?.triggerDisaster) return false;
      const spot =
        typeof opts.wx === 'number' &&
        Number.isFinite(opts.wx) &&
        typeof opts.wz === 'number' &&
        Number.isFinite(opts.wz)
          ? { x: opts.wx, z: opts.wz }
          : this._pickRingSpot('mid_outer', 22);
      const res = this.sim.disasters.triggerDisaster('orbital_crash', {
        wx: spot.x,
        wz: spot.z,
        minYardTiles: 22,
        ring: 'mid_outer',
        skipCinematic: true,
      });
      if (res) {
        firedX = spot.x;
        firedZ = spot.z;
        success = true;
      }
    } else if (eventType === 'ion_storm') {
      if (!this.sim.disasters?.triggerDisaster) return false;
      const portal = this.activePortals[0];
      const spot =
        typeof opts.wx === 'number' &&
        Number.isFinite(opts.wx) &&
        typeof opts.wz === 'number' &&
        Number.isFinite(opts.wz)
          ? { x: opts.wx, z: opts.wz }
          : portal && typeof portal.x === 'number' && typeof portal.z === 'number'
            ? { x: portal.x, z: portal.z }
            : this._pickRingSpot('mid', 18);
      const res = this.sim.disasters.triggerDisaster('ion_storm', {
        wx: spot.x,
        wz: spot.z,
        skipCinematic: true,
      });
      if (res) {
        firedX = spot.x;
        firedZ = spot.z;
        success = true;
      }
    } else if (eventType === 'acid_surge') {
      if (!this.sim.disasters?.triggerDisaster) return false;
      const spot =
        typeof opts.wx === 'number' &&
        Number.isFinite(opts.wx) &&
        typeof opts.wz === 'number' &&
        Number.isFinite(opts.wz)
          ? { x: opts.wx, z: opts.wz }
          : this._pickRingSpot('mid_outer', 18);
      const res = this.sim.disasters.triggerDisaster('acid_surge', {
        wx: spot.x,
        wz: spot.z,
        skipCinematic: true,
      });
      if (res) {
        firedX = spot.x;
        firedZ = spot.z;
        success = true;
      }
    } else if (eventType === 'orbital_supply_drop') {
      if (!this.sim.caches?.spawnOrbitalDropPod) return false;
      const kind = opts.kind || LULL_SUPPLY_KINDS[this.rng.int(0, LULL_SUPPLY_KINDS.length - 1)];
      const spot =
        typeof opts.wx === 'number' &&
        Number.isFinite(opts.wx) &&
        typeof opts.wz === 'number' &&
        Number.isFinite(opts.wz)
          ? { x: opts.wx, z: opts.wz }
          : this._pickRingSpot('mid_outer', 18);
      const ttlSec = Math.max(60, Math.round(this.phaseDuration || 75));
      const pod = this.sim.caches.spawnOrbitalDropPod(spot.x, spot.z, {
        kind,
        emitPing: true,
        ttlSec,
      });
      if (pod) {
        firedX = pod.x ?? spot.x;
        firedZ = pod.z ?? spot.z;
        success = true;
      }
    } else if (eventType === 'guarded_vault') {
      if (!this.sim.caches) return false;
      const vaults = this.sim.caches.vaults || [];
      const relicsCount = this.sim.relics?.relics?.length ?? 0;
      const rewardPool =
        this._isMutatorRelicsEnabled() && relicsCount < 5
          ? (['jackpot', 'tech', 'relic'] as const)
          : (['jackpot', 'tech'] as const);
      const rewardType = rewardPool[this.rng.int(0, rewardPool.length - 1)];

      const crackedOuter = vaults.filter((v) => v && v.cracked);
      if (crackedOuter.length > 0 && typeof this.sim.caches.refreshVault === 'function') {
        const picked = crackedOuter[this.rng.int(0, crackedOuter.length - 1)];
        const refreshed = this.sim.caches.refreshVault(picked.id, rewardType);
        if (refreshed) {
          firedX = refreshed.x ?? picked.x;
          firedZ = refreshed.z ?? picked.z;
          success = true;
        }
      } else if (typeof this.sim.caches.spawnVault === 'function') {
        const avoid = vaults.filter((v) => v && !v.cracked).map((v) => ({ x: v.x, z: v.z, r: 28 }));
        const spot =
          typeof opts.wx === 'number' &&
          Number.isFinite(opts.wx) &&
          typeof opts.wz === 'number' &&
          Number.isFinite(opts.wz)
            ? { x: opts.wx, z: opts.wz }
            : this._pickRingSpot('outer', 22, avoid);
        const created = this.sim.caches.spawnVault(spot.x, spot.z, rewardType);
        if (created) {
          firedX = created.x ?? spot.x;
          firedZ = created.z ?? spot.z;
          success = true;
        }
      }
      if (success) {
        this.sim.pushAlert?.('vault', 'GUARDED CORPORATE VAULT LOCATED!', firedX, firedZ, this.sim.localTeam ?? 0);
        this.sim.pushAlertPing?.('vault', firedX, firedZ, 'CORPORATE VAULT RAID OBJECTIVE', null, 7.5);
      }
    }

    if (!success) return false;

    this.activeEvent = eventType;
    this.lastEventWave = this.wave;
    this.lastEventType = eventType;
    this.lastEventCategory = isDisaster ? 'disaster' : 'lull_raid';
    this.eventHistory.push({
      wave: this.wave,
      type: eventType,
      phase: this.phase,
      x: Math.round(firedX * 10) / 10,
      z: Math.round(firedZ * 10) / 10,
      time: Math.round((this.sim.time || 0) * 10) / 10,
    });
    if (this.eventHistory.length > 24) {
      this.eventHistory.shift();
    }
    this._netVer++;
    return true;
  }

  private _enterLull(lullSec: number): void {
    this.phase = 'lull';
    this.phaseDuration = lullSec;
    this.phaseTimeLeft = lullSec;
    if (this.pendingLullEvent) {
      const ev = this.pendingLullEvent;
      this.pendingLullEvent = null;
      this.triggerWaveEvent(ev);
      this.nextEventWave = this.wave + this.rng.int(2, 3);
    }
  }

  private _getEligibleBrokenBridges(): WaveBridgeLike[] {
    if (this.sim.mutators?.bridges === false) return [];
    const wm = this.sim.worldMechanics;
    if (!wm || !Array.isArray(wm.bridges)) return [];
    return wm.bridges.filter((b) => b && b.state === 'destroyed');
  }

  private _getEligibleNeutralLandmarks(): WaveLandmarkLike[] {
    const wm = this.sim.worldMechanics;
    if (!wm || !Array.isArray(wm.techLandmarks)) return [];
    const sceneRulesOn = this.sim.mutators?.sceneRules !== false;
    return wm.techLandmarks.filter(
      (l) => l && l.owner === -1 && (sceneRulesOn || !isNewSceneRuleItem('techLandmark', l))
    );
  }

  private _hasEngineerObjectives(): boolean {
    if (this._getEligibleBrokenBridges().length > 0) return true;
    const landmarks = this._getEligibleNeutralLandmarks();
    if (landmarks.length === 0) return false;
    const defUnits = this._getDefenderFallbackUnits();
    const defBlds = this._getDefenderBuildings();
    return landmarks.some((lm) => {
      const hasGuard =
        defUnits.some((du) => Math.hypot(du.x - lm.x, du.z - lm.z) <= 14) ||
        defBlds.some((db) => db.weapon && Math.hypot(db.x - lm.x, db.z - lm.z) <= 16);
      return !hasGuard;
    });
  }

  private _beginSpawning(): void {
    this.phase = 'spawning';
    this.spawningElapsed = 0;
    const span = clamp(
      this._rolledSpawnSpan || SIEGE_PROTOCOL_CONFIG.timing.subWaveSpanMinSec,
      SIEGE_PROTOCOL_CONFIG.timing.subWaveSpanMinSec,
      SIEGE_PROTOCOL_CONFIG.timing.subWaveSpanMaxSec
    );
    this.phaseDuration = span;
    this.phaseTimeLeft = span;

    const dirTeam = this._getDirectorTeamIndex();
    if (dirTeam >= 0 && this.sim.teams[dirTeam]) {
      this.sim.teams[dirTeam].faction = this.waveFaction;
    }

    this._scheduleWaveEventForWave(this.wave);
    this._dispatchDueSubWaves();
  }

  private _dispatchDueSubWaves(): void {
    const dirTeam = this._getDirectorTeamIndex();
    if (dirTeam < 0) return;

    const cx = WORLD_SIZE * 0.5;
    const cz = WORLD_SIZE * 0.5;

    for (let s = 0; s < this.subWaves.length; s++) {
      const sw = this.subWaves[s];
      if (sw.dispatched || this.spawningElapsed + 1e-6 < sw.delaySec) continue;
      sw.dispatched = true;

      const portalCounts = new Map<number, number>();
      for (let i = 0; i < sw.items.length; i++) {
        const item = sw.items[i];
        const portal = this.activePortals[item.portalIndex % Math.max(1, this.activePortals.length)] || this.portals[0];
        if (!portal) continue;

        const px = portal.x ?? (portal.tx + 0.5) * TILE_WORLD;
        const pz = portal.z ?? (portal.tz + 0.5) * TILE_WORLD;
        const slotIdx = portalCounts.get(item.portalIndex) || 0;
        portalCounts.set(item.portalIndex, slotIdx + 1);

        const col = (slotIdx % 4) - 1.5;
        const row = Math.floor(slotIdx / 4) - 0.5;
        const sx = clamp(px + col * 1.7, 2.0, WORLD_SIZE - 2.0);
        const sz = clamp(pz + row * 1.7, 2.0, WORLD_SIZE - 2.0);
        const yaw = Math.atan2(cx - sx, cz - sz);

        const unit = this.sim.spawnUnit?.(dirTeam, item.unitType, sx, sz, yaw);
        if (!unit) continue;

        if (item.veterancy > 0) {
          unit.vetRank = item.veterancy;
          this.sim._recalcUnitStats?.(unit);
        }
        this.waveUnits.set(unit.id, this.wave);
        const flankSide = this.nextFlankSign;
        this.nextFlankSign = -this.nextFlankSign;
        this.unitProgress.set(unit.id, { x: unit.x, z: unit.z, stallSec: 0, flankSide });
        this._assignUnitDirective(unit, flankSide, true);
      }

      for (const pIdx of portalCounts.keys()) {
        const portal = this.activePortals[pIdx % Math.max(1, this.activePortals.length)];
        if (portal) {
          const px = portal.x ?? (portal.tx + 0.5) * TILE_WORLD;
          const pz = portal.z ?? (portal.tz + 0.5) * TILE_WORLD;
          this.sim.pushEffect?.({
            type: 'ring',
            x: px,
            y: (this.sim.map?.getHeightAtWorld?.(px, pz) ?? 0) + 0.6,
            z: pz,
            radius: 4.5,
            color: SIEGE_PROTOCOL_CONFIG.factions[this.waveFaction]?.color || '#e25236',
            life: 0.75,
            maxLife: 0.75,
          });
        }
      }
    }
  }

  private _getDefenderBuildings(): WaveBuildingLike[] {
    const out: WaveBuildingLike[] = [];
    const teams = this.sim.teams || [];
    const buildings = this.sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0) continue;
      const ts = teams[b.team];
      if (ts && !ts.isWaveDirector && !ts.defeated) out.push(b);
    }
    return out;
  }

  private _getDefenderFallbackUnits(): WaveUnitLike[] {
    const out: WaveUnitLike[] = [];
    const teams = this.sim.teams || [];
    const units = this.sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0) continue;
      const ts = teams[u.team];
      if (ts && !ts.isWaveDirector && !ts.defeated) out.push(u);
    }
    return out;
  }

  private _pickNearestTargetPoint(
    x: number,
    z: number,
    skipBuildingId: number | null = null
  ): { x: number; z: number; buildingId?: number } {
    const blds = this._getDefenderBuildings();
    let bestB: WaveBuildingLike | null = null;
    let bestD = Infinity;
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (skipBuildingId !== null && b.id === skipBuildingId && blds.length > 1) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bestD) {
        bestD = d;
        bestB = b;
      }
    }
    if (bestB) return { x: bestB.x, z: bestB.z, buildingId: bestB.id };

    const units = this._getDefenderFallbackUnits();
    let bestU: WaveUnitLike | null = null;
    bestD = Infinity;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const d = Math.hypot(u.x - x, u.z - z);
      if (d < bestD) {
        bestD = d;
        bestU = u;
      }
    }
    if (bestU) return { x: bestU.x, z: bestU.z };
    return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
  }

  private _pickExposedEconomyTarget(x: number, z: number): { x: number; z: number } {
    const blds = this._getDefenderBuildings();
    const econ = blds.filter((b) => ECONOMY_TYPES.has(b.type));
    const pool = econ.length > 0 ? econ : blds;
    if (pool.length > 0) {
      let best = pool[0];
      let bestScore = Infinity;
      for (let i = 0; i < pool.length; i++) {
        const b = pool[i];
        let defensePenalty = 0;
        for (let j = 0; j < blds.length; j++) {
          const dB = blds[j];
          if (dB.weapon && Math.hypot(dB.x - b.x, dB.z - b.z) <= 18) {
            defensePenalty += 45;
          }
        }
        const score = defensePenalty + Math.hypot(b.x - x, b.z - z) * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = b;
        }
      }
      return { x: best.x, z: best.z };
    }
    return this._pickNearestTargetPoint(x, z);
  }

  private _computeWorldGraphRoute(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number
  ): Array<{ x: number; z: number }> {
    const graph = this.sim.map?.worldGraph;
    if (!graph || !Array.isArray(graph.places) || graph.places.length === 0 || !Array.isArray(graph.links)) {
      return [{ x: goalX, z: goalZ }];
    }
    const startTileX = startX / TILE_WORLD;
    const startTileZ = startZ / TILE_WORLD;
    const goalTileX = goalX / TILE_WORLD;
    const goalTileZ = goalZ / TILE_WORLD;

    let startId = -1;
    let startD = 50;
    let goalId = -1;
    let goalD = 50;
    for (let i = 0; i < graph.places.length; i++) {
      const pl = graph.places[i];
      const ds = Math.hypot(pl.tx - startTileX, pl.tz - startTileZ);
      if (ds < startD) {
        startD = ds;
        startId = pl.id;
      }
      const dg = Math.hypot(pl.tx - goalTileX, pl.tz - goalTileZ);
      if (dg < goalD) {
        goalD = dg;
        goalId = pl.id;
      }
    }
    if (startId < 0 || goalId < 0 || startId === goalId) {
      return [{ x: goalX, z: goalZ }];
    }

    // Dijkstra over intact worldGraph road links
    const placeById = new Map<number, { tx: number; tz: number }>();
    const adj = new Map<number, Array<{ to: number; dist: number }>>();
    for (let i = 0; i < graph.places.length; i++) {
      const pl = graph.places[i];
      placeById.set(pl.id, pl);
      adj.set(pl.id, []);
    }
    for (let i = 0; i < graph.links.length; i++) {
      const l = graph.links[i];
      if (!l || l.state !== 'intact' || !ROAD_LINK_CLASSES.has(l.cls)) continue;
      const pA = placeById.get(l.from);
      const pB = placeById.get(l.to);
      if (!pA || !pB) continue;
      const d = Math.hypot(pB.tx - pA.tx, pB.tz - pA.tz);
      adj.get(l.from)?.push({ to: l.to, dist: d });
      adj.get(l.to)?.push({ to: l.from, dist: d });
    }

    const distMap = new Map<number, number>([[startId, 0]]);
    const prevMap = new Map<number, number>();
    const unvisited = new Set<number>(placeById.keys());

    while (unvisited.size > 0) {
      let cur = -1;
      let curD = Infinity;
      for (const id of unvisited) {
        const d = distMap.get(id) ?? Infinity;
        if (d < curD || (d === curD && id < cur)) {
          curD = d;
          cur = id;
        }
      }
      if (cur < 0 || !Number.isFinite(curD) || cur === goalId) break;
      unvisited.delete(cur);
      const neighbors = adj.get(cur) || [];
      for (let i = 0; i < neighbors.length; i++) {
        const nb = neighbors[i];
        if (!unvisited.has(nb.to)) continue;
        const alt = curD + nb.dist;
        if (alt < (distMap.get(nb.to) ?? Infinity)) {
          distMap.set(nb.to, alt);
          prevMap.set(nb.to, cur);
        }
      }
    }

    if (!prevMap.has(goalId)) {
      return [{ x: goalX, z: goalZ }];
    }

    const chain: number[] = [];
    let step: number | undefined = goalId;
    while (step !== undefined) {
      chain.push(step);
      if (step === startId) break;
      step = prevMap.get(step);
    }
    chain.reverse();

    const wps: Array<{ x: number; z: number }> = [];
    // Skip start node, pick up to 3 intermediate places along the road graph, then final target
    const interior = chain.slice(1, -1);
    const stride = interior.length > 3 ? Math.ceil(interior.length / 3) : 1;
    for (let i = 0; i < interior.length; i += stride) {
      const pl = placeById.get(interior[i]);
      if (pl) {
        const w = tileToWorldFallback(this.sim.map, pl.tx, pl.tz);
        wps.push({ x: clamp(w.x, 4, WORLD_SIZE - 4), z: clamp(w.z, 4, WORLD_SIZE - 4) });
      }
    }
    wps.push({ x: goalX, z: goalZ });
    return wps;
  }

  private _assignUnitDirective(u: WaveUnitLike, flankSide: number, isInitial: boolean): void {
    if (!this.sim.issueMove) return;

    if (u.type === 'engineer' || u.isEngineer) {
      const wm = this.sim.worldMechanics;
      const brokenBridges = this._getEligibleBrokenBridges();
      if (brokenBridges.length > 0) {
        brokenBridges.sort(
          (a, b) =>
            Math.hypot((a.kioskX ?? a.x) - u.x, (a.kioskZ ?? a.z) - u.z) -
            Math.hypot((b.kioskX ?? b.x) - u.x, (b.kioskZ ?? b.z) - u.z)
        );
        const br = brokenBridges[0];
        const bx = br.kioskX ?? br.x;
        const bz = br.kioskZ ?? br.z;
        if (Math.hypot(u.x - bx, u.z - bz) <= 4.5 && wm?.hackBridge) {
          wm.hackBridge(u, br.id);
        } else {
          this.sim.issueMove([u.id], bx, bz, { attackMove: false });
        }
        return;
      }

      const neutralLandmarks = this._getEligibleNeutralLandmarks();
      if (neutralLandmarks.length > 0) {
        const defUnits = this._getDefenderFallbackUnits();
        const defBlds = this._getDefenderBuildings();
        neutralLandmarks.sort((a, b) => {
          const guardA =
            defUnits.filter((du) => Math.hypot(du.x - a.x, du.z - a.z) <= 14).length +
            defBlds.filter((db) => db.weapon && Math.hypot(db.x - a.x, db.z - a.z) <= 16).length;
          const guardB =
            defUnits.filter((du) => Math.hypot(du.x - b.x, du.z - b.z) <= 14).length +
            defBlds.filter((db) => db.weapon && Math.hypot(db.x - b.x, db.z - b.z) <= 16).length;
          const prioA = PRIMARY_TECH_LANDMARKS.has(a.type) ? 0 : 1;
          const prioB = PRIMARY_TECH_LANDMARKS.has(b.type) ? 0 : 1;
          return (
            guardA - guardB || prioA - prioB || Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z)
          );
        });
        const lm = neutralLandmarks[0];
        if (Math.hypot(u.x - lm.x, u.z - lm.z) <= 4.2 && wm?.captureLandmark) {
          wm.captureLandmark(u, lm.id);
        } else {
          this.sim.issueMove([u.id], lm.x, lm.z, { attackMove: false });
        }
        return;
      }

      const target = this._pickNearestTargetPoint(u.x, u.z);
      if (target.buildingId !== undefined && this.sim.issueEngineerAction?.([u.id], target.buildingId)) {
        return;
      }
      this.sim.issueMove([u.id], target.x, target.z, { attackMove: false });
      return;
    }

    if (u.type === 'gunship' || u.type === 'skimmer') {
      const target = this._pickExposedEconomyTarget(u.x, u.z);
      if (isInitial) {
        const dx = target.x - u.x;
        const dz = target.z - u.z;
        const len = Math.hypot(dx, dz) || 1;
        const midX = (u.x + target.x) * 0.5;
        const midZ = (u.z + target.z) * 0.5;
        const flankMag = clamp(len * 0.32, 18, 48);
        let fx = clamp(midX + (-dz / len) * flankMag * flankSide, 8, WORLD_SIZE - 8);
        let fz = clamp(midZ + (dx / len) * flankMag * flankSide, 8, WORLD_SIZE - 8);
        if (!u.flying && this.sim.pathfinder?.findNearestWalkable) {
          const tx = Math.floor(fx / TILE_WORLD);
          const tz = Math.floor(fz / TILE_WORLD);
          const safe = this.sim.pathfinder.findNearestWalkable(tx, tz, 8, tx, tz, {
            movementClass: u.movementClass || 'hover',
            teamId: u.team,
          });
          if (safe) {
            const w = tileToWorldFallback(this.sim.map, safe.tx, safe.tz);
            fx = w.x;
            fz = w.z;
          }
        }
        this.sim.issueMove([u.id], fx, fz, { attackMove: true });
        this.sim.issueMove([u.id], target.x, target.z, { attackMove: true, queue: true });
      } else {
        this.sim.issueMove([u.id], target.x, target.z, { attackMove: true });
      }
      return;
    }

    // Standard ground squads: route along worldGraph lanes via attack-move
    const target = this._pickNearestTargetPoint(u.x, u.z);
    if (isInitial) {
      const route = this._computeWorldGraphRoute(u.x, u.z, target.x, target.z);
      for (let i = 0; i < route.length; i++) {
        this.sim.issueMove([u.id], route[i].x, route[i].z, { attackMove: true, queue: i > 0 });
      }
    } else {
      this.sim.issueMove([u.id], target.x, target.z, { attackMove: true });
    }
  }

  private _updateDirectorUnitAI(dt: number): void {
    this.directorTickAccum += dt;
    if (this.directorTickAccum < 1.0) return;
    const checkDt = this.directorTickAccum;
    this.directorTickAccum = 0;

    const byId = this.sim.unitById;
    const wm = this.sim.worldMechanics;

    for (const unitId of this.waveUnits.keys()) {
      const u = byId ? byId.get(unitId) : this.sim.units.find((x) => x && x.id === unitId);
      if (!u || u.hp <= 0) continue;

      let prog = this.unitProgress.get(u.id);
      if (!prog) {
        prog = { x: u.x, z: u.z, stallSec: 0, flankSide: 1 };
        this.unitProgress.set(u.id, prog);
      }

      if (u.type === 'engineer' || u.isEngineer) {
        const brokenBridges = this._getEligibleBrokenBridges();
        const neutralLms = this._getEligibleNeutralLandmarks();
        const hasBrokenBridge = brokenBridges.length > 0;
        const hasNeutralLm = neutralLms.length > 0;
        for (let bi = 0; bi < brokenBridges.length; bi++) {
          const br = brokenBridges[bi];
          if (Math.hypot(u.x - (br.kioskX ?? br.x), u.z - (br.kioskZ ?? br.z)) <= 4.2) {
            wm?.hackBridge?.(u, br.id);
          }
        }
        for (let li = 0; li < neutralLms.length; li++) {
          const lm = neutralLms[li];
          if (Math.hypot(u.x - lm.x, u.z - lm.z) <= 4.2) {
            wm?.captureLandmark?.(u, lm.id);
          }
        }
        if (
          u.state === 'IDLE' ||
          ((hasBrokenBridge || hasNeutralLm) && u.state === 'ENGINEER_ACTION' && u.engineerTargetId == null)
        ) {
          this._assignUnitDirective(u, prog.flankSide, false);
        }
      }

      const moved = Math.hypot(u.x - prog.x, u.z - prog.z);
      prog.x = u.x;
      prog.z = u.z;

      const activelyFighting = Boolean(u.attackTargetId != null || (u.cooldown || 0) > 0);
      if (activelyFighting) {
        prog.stallSec = 0;
        continue;
      }

      if (u.state === 'IDLE' || (u.stuckTimer || 0) >= 4.0 || moved < 0.5) {
        prog.stallSec += checkDt;
      } else {
        prog.stallSec = 0;
      }

      if (u.state === 'IDLE' || (u.stuckTimer || 0) >= 4.5 || prog.stallSec >= 5.0) {
        u.stuckTimer = 0;
        prog.stallSec = 0;

        // If wedged off walkable terrain, nudge deterministically to nearest walkable tile
        if (!u.flying && this.sim.pathfinder?.isWorldWalkable && this.sim.pathfinder?.findNearestWalkable) {
          const moveClass = u.movementClass || (u.maglev ? 'hover' : 'ground');
          if (!this.sim.pathfinder.isWorldWalkable(u.x, u.z, { movementClass: moveClass, teamId: u.team })) {
            const tx = Math.floor(u.x / TILE_WORLD);
            const tz = Math.floor(u.z / TILE_WORLD);
            const safe = this.sim.pathfinder.findNearestWalkable(tx, tz, 5, tx, tz, {
              movementClass: moveClass,
              teamId: u.team,
            });
            if (safe) {
              const w = tileToWorldFallback(this.sim.map, safe.tx, safe.tz);
              u.x = w.x;
              u.z = w.z;
            }
          }
        }

        this._assignUnitDirective(u, prog.flankSide, false);
      }
    }
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || this.sim.gameOver) return;

    this.ledger.survivalTimeSec += dt;
    this._samplePeakIncome(dt);
    this._pruneAndVerifyWaveUnits();
    this._recomputeTotalScore();

    const cfg = this._getConfig();
    const targetWaves = getSiegeTargetWaves(cfg.variant);

    if (this.phase === 'grace') {
      this.phaseTimeLeft = Math.max(0, this.phaseTimeLeft - dt);
      if (this.phaseTimeLeft <= 0) {
        this._beginTelegraph(1);
      }
    } else if (this.phase === 'lull') {
      this.phaseTimeLeft = Math.max(0, this.phaseTimeLeft - dt);
      if (this.phaseTimeLeft <= 0) {
        this._beginTelegraph(this.wave + 1);
      }
    } else if (this.phase === 'telegraph') {
      this.phaseTimeLeft = Math.max(0, this.phaseTimeLeft - dt);
      if (this.phaseTimeLeft <= 0) {
        this._beginSpawning();
      }
    } else if (this.phase === 'spawning') {
      this.spawningElapsed += dt;
      this.phaseTimeLeft = Math.max(0, this.phaseTimeLeft - dt);
      this._dispatchDueSubWaves();
      const allDispatched = this.subWaves.every((sw) => sw.dispatched);
      if (allDispatched && this.phaseTimeLeft <= 0) {
        this.waveSpawnedDone.add(this.wave);
        this.phase = 'active';
        const timeout = this.getOverlapTimeout(this.wave);
        this.phaseDuration = timeout;
        this.phaseTimeLeft = timeout;
        this._checkWavesCleared();
      }
    } else if (this.phase === 'active') {
      this.phaseTimeLeft = Math.max(0, this.phaseTimeLeft - dt);
      this._checkWavesCleared();

      if (this.waveUnits.size === 0) {
        if (this.phaseTimeLeft > 0) {
          const ratio = clamp(this.phaseTimeLeft / Math.max(1, this.phaseDuration), 0, 1);
          const bonus = Math.round((100 + this.wave * 35) * ratio);
          this.ledger.earlyClearBonus += bonus;
          this._recomputeTotalScore();
        }
        if (targetWaves !== null && this.wavesCleared >= targetWaves) {
          this.finalWaveCleared = true;
          this.phaseTimeLeft = 0;
        } else {
          const lullSec = this.getLullDuration(this.wave);
          this._enterLull(lullSec);
        }
      } else if (this.phaseTimeLeft <= 0) {
        // Overlap timeout expired: build snowball pressure by telegraphing the next wave
        // unless this is already the final Holdout wave.
        if (targetWaves === null || this.wave < targetWaves) {
          this._beginTelegraph(this.wave + 1);
        }
      }
    }

    if (
      (this.activeEvent === 'ion_storm' || this.activeEvent === 'acid_surge' || this.activeEvent === 'orbital_crash') &&
      !this.sim.disasters?.activeDisaster
    ) {
      this.activeEvent = null;
    }

    this._updateDirectorUnitAI(dt);
    this._netVer++;
  }

  getSnapshot(): WaveSurvivalSnapshot {
    const cfg = this._getConfig();
    const targetWaves = getSiegeTargetWaves(cfg.variant);
    const telegraphSec = SIEGE_PROTOCOL_CONFIG.timing.telegraphSec;
    let timeToNextWave = 0;
    if (this.phase === 'grace' || this.phase === 'lull') {
      timeToNextWave = Math.max(0, this.phaseTimeLeft + telegraphSec);
    } else if (this.phase === 'telegraph') {
      timeToNextWave = Math.max(0, this.phaseTimeLeft);
    }

    const canPreview =
      (this.phase === 'telegraph' || this.phase === 'spawning' || this.phase === 'active') &&
      this.hasCompositionPreview();

    const perTeamCopy: Record<number, WavePlayerScoreEntry> = {};
    for (const [k, v] of Object.entries(this.ledger.perTeam)) {
      perTeamCopy[Number(k)] = { ...v };
    }

    const lastEv = this.eventHistory.length > 0 ? this.eventHistory[this.eventHistory.length - 1] : null;
    return {
      wave: this.wave,
      targetWaves,
      phase: this.phase,
      phaseTimeLeft: Math.round(this.phaseTimeLeft * 100) / 100,
      phaseDuration: Math.round(this.phaseDuration * 100) / 100,
      timeToNextWave: Math.round(timeToNextWave * 100) / 100,
      remainingHostiles: this.waveUnits.size,
      totalWaveHostiles: this.totalWaveHostiles,
      threatClass: this.threatClass,
      waveFaction: this.waveFaction,
      isBossWave: this.isBossWave,
      activePortals: this.activePortals.map((p) => ({ ...p })),
      compositionPreview: canPreview ? this.plannedComposition.map((c) => ({ ...c })) : null,
      activeEvent: this.activeEvent,
      nextEventWave: this.nextEventWave,
      lastEvent: lastEv ? { ...lastEv } : null,
      score: this.ledger.totalScore,
      ledger: {
        ...this.ledger,
        perTeam: perTeamCopy,
      },
    };
  }

  markNetDirty(): void {
    this._netVer++;
  }

  /**
   * Transitions a completed Holdout match seamlessly into Endless escalation while preserving
   * current wave progress, score ledger, structures, and units.
   */
  continueEndless(): boolean {
    if (!this.sim || this.sim.gameMode !== 'siege_protocol') return false;
    const cfg = this._getConfig();
    this.sim.siegeConfig = {
      ...cfg,
      variant: 'endless',
    };
    this.finalWaveCleared = false;
    const simWritable = this.sim as WaveSimLike & {
      winner?: number | null;
      winningTeam?: number | null;
      winningAlliance?: number | null;
      victoryReason?: string | null;
    };
    simWritable.gameOver = false;
    simWritable.winner = null;
    simWritable.winningTeam = null;
    simWritable.winningAlliance = null;
    simWritable.victoryReason = null;

    if (this.phase === 'active' && this.waveUnits.size === 0) {
      const lullSec = this.getLullDuration(this.wave);
      this._enterLull(lullSec);
    }
    this._recomputeTotalScore();
    this._netVer++;
    return true;
  }

  serialize(): Record<string, unknown> {
    return {
      rngState: this.rng.state >>> 0,
      wave: this.wave,
      wavesCleared: this.wavesCleared,
      finalWaveCleared: this.finalWaveCleared,
      phase: this.phase,
      phaseTimeLeft: this.phaseTimeLeft,
      phaseDuration: this.phaseDuration,
      threatClass: this.threatClass,
      waveFaction: this.waveFaction,
      isBossWave: this.isBossWave,
      activeEvent: this.activeEvent,
      nextEventWave: this.nextEventWave,
      lastEventWave: this.lastEventWave,
      lastEventType: this.lastEventType,
      lastEventCategory: this.lastEventCategory,
      pendingLullEvent: this.pendingLullEvent,
      eventHistory: this.eventHistory.map((e) => ({ ...e })),
      activePortals: this.activePortals.map((p) => ({ ...p })),
      plannedComposition: this.plannedComposition.map((c) => ({ ...c })),
      subWaves: this.subWaves.map((sw) => ({
        delaySec: sw.delaySec,
        dispatched: sw.dispatched,
        items: sw.items.map((it) => ({ ...it })),
      })),
      rolledSpawnSpan: this._rolledSpawnSpan,
      spawningElapsed: this.spawningElapsed,
      totalWaveHostiles: this.totalWaveHostiles,
      waveUnits: Array.from(this.waveUnits.entries()),
      waveSpawnedDone: Array.from(this.waveSpawnedDone),
      wavesClearedSet: Array.from(this.wavesClearedSet),
      unitProgress: Array.from(this.unitProgress.entries()),
      directorTickAccum: this.directorTickAccum,
      incomeSampleTimer: this.incomeSampleTimer,
      lastSampledIncomeTotal: this.lastSampledIncomeTotal,
      nextFlankSign: this.nextFlankSign,
      teamKillScores: { ...this.teamKillScores },
      ledger: JSON.parse(JSON.stringify(this.ledger)) as WaveScoreLedgerFull,
    };
  }

  restore(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    const d = data as Record<string, unknown>;
    if (typeof d.rngState === 'number' && Number.isFinite(d.rngState)) {
      this.rng.state = d.rngState >>> 0;
    }
    this.wave = typeof d.wave === 'number' ? d.wave : 0;
    this.wavesCleared = typeof d.wavesCleared === 'number' ? d.wavesCleared : 0;
    this.finalWaveCleared = Boolean(d.finalWaveCleared);
    this.phase =
      d.phase === 'grace' ||
      d.phase === 'lull' ||
      d.phase === 'telegraph' ||
      d.phase === 'spawning' ||
      d.phase === 'active'
        ? d.phase
        : 'grace';
    this.phaseTimeLeft = typeof d.phaseTimeLeft === 'number' ? d.phaseTimeLeft : 0;
    this.phaseDuration = typeof d.phaseDuration === 'number' ? d.phaseDuration : 0;
    this.threatClass = (typeof d.threatClass === 'string' ? d.threatClass : 'probe') as WaveThreatClass;
    this.waveFaction = (typeof d.waveFaction === 'string' ? d.waveFaction : 'ironbloom') as FactionId;
    this.isBossWave = Boolean(d.isBossWave);
    this.activeEvent = typeof d.activeEvent === 'string' ? d.activeEvent : null;
    this.nextEventWave =
      typeof d.nextEventWave === 'number' && Number.isFinite(d.nextEventWave) ? d.nextEventWave : this.wave + 2;
    this.lastEventWave = typeof d.lastEventWave === 'number' && Number.isFinite(d.lastEventWave) ? d.lastEventWave : 0;
    this.lastEventType = typeof d.lastEventType === 'string' ? (d.lastEventType as SiegeEventType) : null;
    this.lastEventCategory =
      d.lastEventCategory === 'disaster' || d.lastEventCategory === 'lull_raid' ? d.lastEventCategory : null;
    this.pendingLullEvent = typeof d.pendingLullEvent === 'string' ? (d.pendingLullEvent as SiegeEventType) : null;
    this.eventHistory = Array.isArray(d.eventHistory)
      ? (d.eventHistory as WaveEventRecord[]).map((e) => ({ ...e }))
      : [];

    this.activePortals = Array.isArray(d.activePortals)
      ? (d.activePortals as SiegePortalDef[]).map((p) => ({ ...p }))
      : [];
    this.plannedComposition = Array.isArray(d.plannedComposition)
      ? (d.plannedComposition as WaveCompositionPreviewItem[]).map((c) => ({ ...c }))
      : [];
    this.subWaves = Array.isArray(d.subWaves)
      ? (d.subWaves as PlannedSubWave[]).map((sw) => ({
          delaySec: sw.delaySec,
          dispatched: Boolean(sw.dispatched),
          items: Array.isArray(sw.items) ? sw.items.map((it) => ({ ...it })) : [],
        }))
      : [];
    this._rolledSpawnSpan = typeof d.rolledSpawnSpan === 'number' ? d.rolledSpawnSpan : 18;
    this.spawningElapsed = typeof d.spawningElapsed === 'number' ? d.spawningElapsed : 0;
    this.totalWaveHostiles = typeof d.totalWaveHostiles === 'number' ? d.totalWaveHostiles : 0;

    this.waveUnits = new Map(Array.isArray(d.waveUnits) ? (d.waveUnits as Array<[number, number]>) : []);
    this.waveSpawnedDone = new Set(Array.isArray(d.waveSpawnedDone) ? (d.waveSpawnedDone as number[]) : []);
    this.wavesClearedSet = new Set(Array.isArray(d.wavesClearedSet) ? (d.wavesClearedSet as number[]) : []);
    this.unitProgress = new Map(
      Array.isArray(d.unitProgress)
        ? (d.unitProgress as Array<[number, UnitProgressEntry]>).map(([id, entry]) => [id, { ...entry }])
        : []
    );
    this.directorTickAccum = typeof d.directorTickAccum === 'number' ? d.directorTickAccum : 0;
    this.incomeSampleTimer = typeof d.incomeSampleTimer === 'number' ? d.incomeSampleTimer : 0;
    this.lastSampledIncomeTotal = typeof d.lastSampledIncomeTotal === 'number' ? d.lastSampledIncomeTotal : 0;
    this.nextFlankSign = typeof d.nextFlankSign === 'number' ? d.nextFlankSign : 1;
    this.teamKillScores = {};
    if (d.teamKillScores && typeof d.teamKillScores === 'object') {
      for (const [k, v] of Object.entries(d.teamKillScores as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          this.teamKillScores[Number(k)] = v;
        }
      }
    }

    if (d.ledger && typeof d.ledger === 'object') {
      const l = d.ledger as Partial<WaveScoreLedgerFull>;
      const perTeam: Record<number, WavePlayerScoreEntry> = {};
      if (l.perTeam && typeof l.perTeam === 'object') {
        for (const [k, v] of Object.entries(l.perTeam)) {
          if (v && typeof v === 'object') perTeam[Number(k)] = { ...(v as WavePlayerScoreEntry) };
        }
      }
      this.ledger = {
        totalScore: l.totalScore ?? 0,
        wavesCleared: l.wavesCleared ?? this.wavesCleared,
        kills: l.kills ?? 0,
        unitsDestroyed: l.unitsDestroyed ?? l.kills ?? 0,
        bossesDestroyed: l.bossesDestroyed ?? 0,
        earlyClearBonus: l.earlyClearBonus ?? 0,
        wreckageReclaimed: l.wreckageReclaimed ?? 0,
        survivalTimeSec: l.survivalTimeSec ?? 0,
        peakIncomePerMin: l.peakIncomePerMin ?? 0,
        perTeam,
      };
    }

    this._netVer++;
    return true;
  }

  packNet(): Record<string, unknown> {
    const r2 = (n: number): number => Math.round((n || 0) * 100) / 100;
    return {
      wave: this.wave,
      wavesCleared: this.wavesCleared,
      finalWaveCleared: this.finalWaveCleared,
      phase: this.phase,
      phaseTimeLeft: r2(this.phaseTimeLeft),
      phaseDuration: r2(this.phaseDuration),
      threatClass: this.threatClass,
      waveFaction: this.waveFaction,
      isBossWave: this.isBossWave,
      activeEvent: this.activeEvent,
      nextEventWave: this.nextEventWave,
      lastEventWave: this.lastEventWave,
      lastEventType: this.lastEventType,
      lastEventCategory: this.lastEventCategory,
      pendingLullEvent: this.pendingLullEvent,
      eventHistory: this.eventHistory.map((e) => ({ ...e })),
      activePortals: this.activePortals.map((p) => ({ ...p })),
      plannedComposition: this.plannedComposition.map((c) => ({ ...c })),
      totalWaveHostiles: this.totalWaveHostiles,
      remainingHostiles: this.waveUnits.size,
      waveUnits: Array.from(this.waveUnits.entries()),
      ledger: JSON.parse(JSON.stringify(this.ledger)) as WaveScoreLedgerFull,
    };
  }

  applyNet(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    const d = data as Record<string, unknown>;
    if (typeof d.wave === 'number') this.wave = d.wave;
    if (typeof d.wavesCleared === 'number') this.wavesCleared = d.wavesCleared;
    if (d.finalWaveCleared !== undefined) this.finalWaveCleared = Boolean(d.finalWaveCleared);
    if (
      d.phase === 'grace' ||
      d.phase === 'lull' ||
      d.phase === 'telegraph' ||
      d.phase === 'spawning' ||
      d.phase === 'active'
    ) {
      this.phase = d.phase;
    }
    if (typeof d.phaseTimeLeft === 'number') this.phaseTimeLeft = d.phaseTimeLeft;
    if (typeof d.phaseDuration === 'number') this.phaseDuration = d.phaseDuration;
    if (typeof d.threatClass === 'string') this.threatClass = d.threatClass as WaveThreatClass;
    if (typeof d.waveFaction === 'string') this.waveFaction = d.waveFaction as FactionId;
    if (d.isBossWave !== undefined) this.isBossWave = Boolean(d.isBossWave);
    if (d.activeEvent !== undefined) this.activeEvent = typeof d.activeEvent === 'string' ? d.activeEvent : null;
    if (typeof d.nextEventWave === 'number' && Number.isFinite(d.nextEventWave)) {
      this.nextEventWave = d.nextEventWave;
    }
    if (typeof d.lastEventWave === 'number' && Number.isFinite(d.lastEventWave)) {
      this.lastEventWave = d.lastEventWave;
    }
    if (d.lastEventType !== undefined) {
      this.lastEventType = typeof d.lastEventType === 'string' ? (d.lastEventType as SiegeEventType) : null;
    }
    if (d.lastEventCategory !== undefined) {
      this.lastEventCategory =
        d.lastEventCategory === 'disaster' || d.lastEventCategory === 'lull_raid' ? d.lastEventCategory : null;
    }
    if (d.pendingLullEvent !== undefined) {
      this.pendingLullEvent = typeof d.pendingLullEvent === 'string' ? (d.pendingLullEvent as SiegeEventType) : null;
    }
    if (Array.isArray(d.eventHistory)) {
      this.eventHistory = (d.eventHistory as WaveEventRecord[]).map((e) => ({ ...e }));
    }
    if (Array.isArray(d.activePortals)) {
      this.activePortals = (d.activePortals as SiegePortalDef[]).map((p) => ({ ...p }));
    }
    if (Array.isArray(d.plannedComposition)) {
      this.plannedComposition = (d.plannedComposition as WaveCompositionPreviewItem[]).map((c) => ({ ...c }));
    }
    if (typeof d.totalWaveHostiles === 'number') this.totalWaveHostiles = d.totalWaveHostiles;
    if (Array.isArray(d.waveUnits)) {
      this.waveUnits = new Map(d.waveUnits as Array<[number, number]>);
    }
    if (d.ledger && typeof d.ledger === 'object') {
      const l = d.ledger as Partial<WaveScoreLedgerFull>;
      const perTeam: Record<number, WavePlayerScoreEntry> = {};
      if (l.perTeam && typeof l.perTeam === 'object') {
        for (const [k, v] of Object.entries(l.perTeam)) {
          if (v && typeof v === 'object') perTeam[Number(k)] = { ...(v as WavePlayerScoreEntry) };
        }
      }
      this.ledger = {
        totalScore: l.totalScore ?? 0,
        wavesCleared: l.wavesCleared ?? this.wavesCleared,
        kills: l.kills ?? 0,
        unitsDestroyed: l.unitsDestroyed ?? l.kills ?? 0,
        bossesDestroyed: l.bossesDestroyed ?? 0,
        earlyClearBonus: l.earlyClearBonus ?? 0,
        wreckageReclaimed: l.wreckageReclaimed ?? 0,
        survivalTimeSec: l.survivalTimeSec ?? 0,
        peakIncomePerMin: l.peakIncomePerMin ?? 0,
        perTeam,
      };
    }
    this._netVer++;
    return true;
  }
}

export { VETERANCY };
