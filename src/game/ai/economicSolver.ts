/**
 * Layer 4 — Rate-Aware Economic Solver, Adjacency Base Architect & Counter Composition
 *
 * Non-cheating economic, construction, research, and production solver:
 *  - Computes net VTX/min & Alloy/min needs and avoids storage stalls (`silo`/`alloysilo`).
 *  - Adjacency-Aware Base Architect:
 *    - Places `power` <= 2 tiles gap from `factory`, `droidbay`, `tech`, `refinery`, `helipad` (+15 Power & +15% prod speed).
 *    - Places `turret`/`sam`/`obelisk`/`hive`/`emptower` <= 2 tiles gap from walls for Wall Bastion bonus.
 *    - Builds crisp 1-tile perimeter walls/wallgates/wallturrets facing threat direction (zero 2x2 blobs).
 *    - Places `geotap` strictly on untapped `geoVent` tiles; expands via `relay_pylon` and `mcv`.
 *  - Research Queue respecting `diffConfig.allowTech`.
 *  - Counter-Unit Composition Matrix driven by `perceptionSnap.observedThreats` & water/hover topography.
 *  - Strictly respects `1.0x` economy & `sim.getEffectiveCost` (zero free money or queue skips).
 */

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import {
  BUILDINGS,
  UNITS,
  FACTIONS,
  FACILITY_TIERS,
  SILO_TIER2_UPGRADE,
  YARD_TIERS,
  BUILD_RADIUS_TILES,
  SALVAGE_INFLUENCE_RADIUS,
  LAUNCHPAD_CONFIG,
  REPAIR_CONFIG,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveUnitDef,
} from '../config.js';
import { commandCoreOffer } from '../sim/commandCore.js';
import { desiredRepairRigs } from './supportColumns.js';
import { GEOTAP_SUPPRESS_RADIUS } from '../hazardSystem.js';
import { isNewSceneRuleItem } from '../expansionConfig.js';
import { BIOME } from '../mapGen.js';
import { AEGIS_SHIELD_RADIUS, FURNACE_OVERPRESSURE_MAX_GAP_TILES } from '../strategySystem.js';
import type { BuildingDef, UnitDef } from '../types.js';
import type { AIInfluenceMap } from './influenceMap.js';
import { countsTowardCombatLimit, openingCombatLimit } from './aiHelpers.js';
import {
  findRefineryBasin,
  hasClearScrapApproach,
  planWorkforce,
  RAW_SATURATION,
  vitrixRecovery,
} from './workforce.js';
import { planResearch } from './research.js';
import {
  assessCounters,
  canSupportHeist,
  counterBuilding,
  reinforcementWindow,
  type CounterPlan,
} from './counterProduction.js';
import { isCoreCombatUnit, nextCombatPurchase } from './combatProduction.js';
import { canPrepareSapper, noteSapperOrder, wonderAssault } from './wonderCapture.js';
import { needsWonderSapper } from './objectiveDefense.js';
import {
  canFundSoon,
  capacityPlan,
  payForUpgrade,
  planSkirmishWonder,
  planYardUpgrade,
  storageTurnover,
  type UpgradeCandidate,
  type UpgradeSaving,
} from './buildingUpgrades.js';
import {
  getMonolithSiegeContext,
  type AIBuildingState,
  type AIDifficultyConfig,
  type AIPerceptionSnapshot,
  type AISimulationLike,
  type AITeamState,
  type AIUnitState,
} from './perception.js';
import type { AIBrainState } from './utilityBrain.js';
import {
  getDoomsdayNonShieldAdjustments,
  getSiegeProtocolDirective,
  pickNomadicBuildingToSellForCap,
} from './modeAdapters.js';

type MacroDifficultyConfig = AIDifficultyConfig & {
  maxFactories?: number;
  maxDroidBays?: number;
  maxHelipads?: number;
  earlyHarassSec?: number;
};

type ExtendedSimCommands = AISimulationLike & {
  toggleBuildingPower?: (team: number, buildingId: number) => boolean;
  setRallyPoint?: (buildingId: number, wx: number, wz: number) => boolean;
  cancelConstruction?: (team: number, buildingId: number) => boolean;
};

export interface EconomyRates {
  vtxPerMin: number;
  alloyPerMin: number;
  targetVtxPerMin: number;
  targetAlloyPerMin: number;
  powerMargin: number;
  lowPower: boolean;
  pendingPower: number;
  harvCount: number;
  salvCount: number;
  vtxStoragePct: number;
  alloyStoragePct: number;
  rawVtxPct: number;
  rawScrapPct: number;
  vtxProcessCapPerMin: number;
  scrapProcessCapPerMin: number;
}

export interface SavingTarget {
  type?: string;
  id?: string;
  tier?: number;
  response?: boolean;
  credits: number;
  alloy: number;
}

export interface InfluenceAnchor {
  tx: number;
  tz: number;
  radiusTiles: number;
  isYard: boolean;
  isSalvage: boolean;
  isPylon: boolean;
}

export interface ActiveScrapSpot {
  x: number;
  z: number;
  tx: number;
  tz: number;
  amount: number;
}

export interface KnownVentSpot {
  id: number | string;
  x: number;
  z: number;
  suppressed?: boolean;
  tappedByTeam?: number;
}

export interface BuildingPlan {
  type: string;
  response?: boolean;
  reason: string;
  spot: { tx: number; tz: number } | null;
}

export interface EconomicUpdateResult {
  rates: EconomyRates;
  savingForBuilding: SavingTarget | null;
  savingForResearch: SavingTarget | null;
}

const POWER_ADJACENCY_TARGETS = new Set(['tech', 'refinery', 'factory', 'droidbay', 'helipad']);
const IRONBLOOM_OVERPRESSURE_CORE = new Set(['factory', 'extractor', 'turret']);
const IRONBLOOM_OVERPRESSURE_EXTRA = new Set([
  'droidbay',
  'helipad',
  'sam',
  'obelisk',
  'artillery',
  'hive',
  'emptower',
]);
const GLASSBONE_PHOTONIC_NODES = new Set(['yard', 'power', 'relay_pylon', 'obelisk']);
const DEFENSE_BASTION_TYPES = new Set(['turret', 'sam', 'obelisk', 'artillery', 'hive', 'emptower']);
const WALL_TYPES = new Set(['wall', 'wallgate', 'wallturret']);
const EXPANSION_SCRAP_MIN = FACILITY_TIERS.extractor[1].rawCap / 2;
const MACRO_SAVING_TYPES = new Set([
  'power',
  'droidbay',
  'extractor',
  'refinery',
  'silo',
  'alloysilo',
  'geotap',
  'factory',
  'radar',
  'repairbay',
  'tech',
  'launchpad',
  'helipad',
  'hive',
  'emptower',
  'artillery',
  'obelisk',
  'aegis_dome',
  'wonder',
  'superweapon',
]);

// Adjacent anchors repeatedly score the same offsets. Keep the original
// double-precision hypot values because the last bit can break a score tie.
const DISTANCE_SIDE = 32;
const tileDistances = new Float64Array(DISTANCE_SIDE * DISTANCE_SIDE);

function placementDistance(dx: number, dz: number): number {
  const x = Math.abs(dx);
  const z = Math.abs(dz);
  if (x >= DISTANCE_SIDE || z >= DISTANCE_SIDE || !Number.isInteger(x) || !Number.isInteger(z)) {
    return Math.hypot(dx, dz);
  }
  const index = x * DISTANCE_SIDE + z;
  return tileDistances[index] || (tileDistances[index] = Math.hypot(dx, dz));
}

function getBuildingGapTiles(
  ax: number,
  az: number,
  aw: number,
  ah: number,
  bx: number,
  bz: number,
  bw: number,
  bh: number
): number {
  const dx = Math.max(0, Math.max(ax - (bx + bw), bx - (ax + aw)));
  const dz = Math.max(0, Math.max(az - (bz + bh), bz - (az + ah)));
  return Math.hypot(dx, dz);
}

function canDivertForExpansion(counters: CounterPlan, underAttack?: boolean): boolean {
  return (
    !underAttack && !counters.hold && !counters.raids && counters.defense.air < 2 && (counters.defense.siege ?? 0) < 3
  );
}

export class AIEconomicSolver {
  sim: AISimulationLike;
  team: number;
  diffConfig: AIDifficultyConfig;
  difficulty: string;
  _scanStamp: Uint32Array;
  _scanId: number;
  private readonly _siteCosts = new Float64Array(MAP_SIZE * MAP_SIZE);
  private readonly _rankedSites: number[] = [];
  private _probesLeft = Infinity;
  private readonly _nextProbe = new Map<string, number>();
  _savingForBuilding: SavingTarget | null;
  _savingForResearch: SavingTarget | null;
  _savingForYard: SavingTarget | null;
  _plannedSpot: { type: string; tx: number; tz: number } | null;
  _unitProdTimer: number;
  _preFactoryDroidsQueued: number;
  _lastEarnedSample: { time: number; earned: number; vtxPerMin: number };
  _waterFraction: number | null;
  targetHarvesters: number;
  maxRefineries: number;
  maxExtractors: number;
  maxFactories: number;
  maxDroidBays: number;
  maxHelipads: number;
  maxWalls: number;
  maxWallTurrets: number;
  maxTurrets: number;
  allowTech: boolean;
  allowFactoryAfterSec: number;
  usesCounters: boolean;
  waveScale: number;
  maxCombatUnits: number;
  minEarlyDefenders: number;
  unitProdCooldown: number;
  maxSam: number;
  maxObelisks: number;
  maxArtillery: number;
  maxHives: number;
  _brownoutShedIds: Set<number>;
  _rallyTimer: number;

  constructor(sim: AISimulationLike, teamId = 1, diffConfig: AIDifficultyConfig = {}) {
    this.sim = sim;
    this.team = teamId;
    this.diffConfig = diffConfig && typeof diffConfig === 'object' ? diffConfig : {};
    this.difficulty = this.diffConfig.id || 'normal';

    this._scanStamp = new Uint32Array(MAP_SIZE * MAP_SIZE);
    this._scanId = 0;

    this._savingForBuilding = null;
    this._savingForResearch = null;
    this._savingForYard = null;
    this._plannedSpot = null;
    this._unitProdTimer = 0;
    this._preFactoryDroidsQueued = 0;
    this._lastEarnedSample = { time: 0, earned: 0, vtxPerMin: 0 };
    this._waterFraction = null;
    this._brownoutShedIds = new Set();
    this._rallyTimer = 0;

    const extDiff = this.diffConfig as MacroDifficultyConfig;
    const isHighDiff = this.difficulty === 'brutal' || this.difficulty === 'unfair';
    this.targetHarvesters =
      this.diffConfig.targetHarvesters ?? (this.difficulty === 'easy' ? 2 : this.difficulty === 'normal' ? 2 : 3);
    this.maxRefineries =
      this.diffConfig.maxRefineries ?? (this.difficulty === 'easy' ? 2 : this.difficulty === 'brutal' ? 3 : 2);
    this.maxExtractors = this.diffConfig.maxExtractors ?? (this.difficulty === 'easy' ? 1 : 2);
    this.maxFactories = extDiff.maxFactories ?? (isHighDiff ? 3 : this.difficulty === 'hard' ? 2 : 1);
    this.maxDroidBays = extDiff.maxDroidBays ?? (isHighDiff || this.difficulty === 'hard' ? 2 : 1);
    this.maxHelipads = extDiff.maxHelipads ?? (isHighDiff ? 2 : 1);
    this.maxWalls = this.diffConfig.maxWalls ?? 16;
    this.maxWallTurrets = this.diffConfig.maxWallTurrets ?? 5;
    this.maxTurrets = this.diffConfig.maxTurrets ?? 4;
    this.allowTech = this.diffConfig.allowTech !== false;
    this.allowFactoryAfterSec = this.diffConfig.allowFactoryAfterSec ?? 0;
    this.usesCounters = Boolean(this.diffConfig.usesCounters);
    this.waveScale = this.diffConfig.waveScale ?? 1.0;
    this.maxCombatUnits = this.diffConfig.maxCombatUnits ?? 34;
    this.minEarlyDefenders = this.diffConfig.minEarlyDefenders ?? 4;
    this.unitProdCooldown = this.diffConfig.unitProdCooldown ?? 0;

    this.maxSam = !this.allowTech ? 0 : isHighDiff ? 3 : this.difficulty === 'hard' ? 2 : 1;
    this.maxObelisks = !this.allowTech ? 0 : isHighDiff ? 3 : this.difficulty === 'hard' ? 2 : 1;
    this.maxArtillery = !this.allowTech ? 0 : isHighDiff ? 3 : this.difficulty === 'hard' ? 2 : 1;
    this.maxHives = !this.allowTech ? 0 : isHighDiff ? 3 : this.difficulty === 'hard' ? 2 : 1;
  }

  _getFactionId(teamState?: AITeamState | null): string {
    const ts = teamState || this.sim?.teams?.[this.team];
    return ts?.faction || ts?.factionId || 'ironbloom';
  }

  _isBuildingAllowed(type: string, factionId: string): boolean {
    return isAllowedForFaction(BUILDINGS[type], factionId);
  }

  _isUnitAllowed(type: string, factionId: string): boolean {
    return isAllowedForFaction(UNITS[type], factionId);
  }

  _getEffectiveCost(def: Pick<BuildingDef | UnitDef, 'cost' | 'alloyCost'> | null | undefined): {
    credits: number;
    alloy: number;
  } {
    if (!def) return { credits: 0, alloy: 0 };
    const kind: 'unit' | 'building' = 'w' in def ? 'building' : 'unit';
    const credits =
      typeof this.sim?.getEffectiveCost === 'function'
        ? this.sim.getEffectiveCost(this.team, def.cost || 0, kind)
        : def.cost || 0;
    const alloy =
      typeof this.sim?.getEffectiveCost === 'function'
        ? this.sim.getEffectiveCost(this.team, def.alloyCost || 0, kind)
        : def.alloyCost || 0;
    return { credits, alloy };
  }

  _getWaterFraction(): number {
    if (this._waterFraction !== null) return this._waterFraction;
    const biomes = this.sim?.map?.biomes;
    if (!biomes || biomes.length === 0) {
      this._waterFraction = 0;
      return 0;
    }
    let waterTiles = 0;
    for (let i = 0; i < biomes.length; i++) {
      const b = biomes[i];
      if (b === BIOME.WATER || b === BIOME.FORD || b === BIOME.SEEP) waterTiles++;
    }
    this._waterFraction = waterTiles / biomes.length;
    return this._waterFraction;
  }

  _getOwnBuildings(perceptionSnap?: Partial<AIPerceptionSnapshot> | null): AIBuildingState[] {
    if (Array.isArray(perceptionSnap?.myBuildings)) return perceptionSnap.myBuildings;
    return (this.sim?.buildings || []).filter((b) => b && b.team === this.team && b.hp > 0);
  }

  _getOwnUnits(perceptionSnap?: Partial<AIPerceptionSnapshot> | null): AIUnitState[] {
    // A cached perception can carry the current clock but still predate a
    // rollout. Pair the live queue with the team's live roster to count once.
    return this.sim.units?.filter((u) => u && u.team === this.team && u.hp > 0) ?? perceptionSnap?.myUnits ?? [];
  }

  _countBuildings(myBuildings: AIBuildingState[], type: string): number {
    let c = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      if (myBuildings[i].type === type) c++;
    }
    return c;
  }

  _hasBuilding(myBuildings: AIBuildingState[], type: string, requireComplete = false): boolean {
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (b.type === type && (!requireComplete || (b.buildProgress ?? 1.0) >= 1.0)) return true;
    }
    return false;
  }

  _getPowerAndWorkerCounts(
    ts: AITeamState,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[]
  ): { harvCount: number; salvCount: number; pendingPower: number; powerMargin: number } {
    let harvCount = 0;
    let salvCount = 0;
    for (let i = 0; i < myUnits.length; i++) {
      const t = myUnits[i].type;
      if (t === 'harvester') harvCount++;
      else if (t === 'salvager' || UNITS[t]?.isSalvager) salvCount++;
    }
    const facPowMult = FACTIONS[this._getFactionId(ts)]?.powerOutputMult ?? 1.0;
    let pendingPower = 0;
    let pendingDraw = 0;
    for (const b of myBuildings) {
      if ((b.type === 'power' || b.type === 'geotap') && (b.buildProgress ?? 1) < 1) {
        pendingPower += Math.round((BUILDINGS[b.type]?.power || 100) * facPowMult);
      } else if ((b.type === 'refinery' || b.type === 'extractor') && b.upgradingTier && !b.poweredOff) {
        // The grid does not include this cost until the upgrade finishes.
        pendingDraw -= FACILITY_TIERS[b.type][b.upgradingTier]?.powerDelta ?? 0;
      }
    }
    const powerMargin = (ts.powerProduced || 0) + pendingPower - (ts.powerConsumed || 0) - pendingDraw;
    return { harvCount, salvCount, pendingPower, powerMargin };
  }

  computeEconomyRates(
    teamState: AITeamState | null | undefined,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[]
  ): EconomyRates {
    const ts = teamState || this.sim?.teams?.[this.team] || {};
    const time = this.sim?.time || 0;
    const factionId = ts.faction || ts.factionId || 'ironbloom';
    const faction = FACTIONS[factionId] || FACTIONS.ironbloom;

    const { harvCount, salvCount, pendingPower, powerMargin } = this._getPowerAndWorkerCounts(ts, myBuildings, myUnits);

    const alloyPerSec = Math.max(ts.alloyIncome || 0, ts.scrapProcessRate || 0);
    const alloyPerMin = Math.round(alloyPerSec * 60 * 10) / 10;
    const estHarvVtxMin = harvCount * 360 * (faction.harvestMult ?? 1.0);
    const relayVtxMin = (ts.vtxRelayIncome || 0) * 60;
    const vtxProcessCapPerMin = Math.round((ts.vtxProcessCap || 0) * 60);
    const scrapProcessCapPerMin = Math.round((ts.scrapProcessCap || 0) * 60 * 10) / 10;
    const liveProcessVtxMin = (ts.vtxProcessRate || 0) * 60;
    const cappedHarvVtxMin = vtxProcessCapPerMin > 0 ? Math.min(estHarvVtxMin, vtxProcessCapPerMin) : estHarvVtxMin;
    const structuralVtxMin = Math.max(cappedHarvVtxMin, liveProcessVtxMin) + relayVtxMin;

    // Observed earned rate smoothed with live facility processing & structural estimate
    const totalEarned = this.sim?.stats?.[this.team]?.earned || 0;
    const dtEarned = time - this._lastEarnedSample.time;
    if (dtEarned >= 6.0) {
      const rate = Math.max(0, (totalEarned - this._lastEarnedSample.earned) / dtEarned) * 60;
      this._lastEarnedSample = { time, earned: totalEarned, vtxPerMin: rate };
    }
    const vtxPerMin =
      this._lastEarnedSample.time > 0
        ? Math.round(this._lastEarnedSample.vtxPerMin * 0.6 + structuralVtxMin * 0.4)
        : Math.round(structuralVtxMin);

    const ecoScale =
      this.difficulty === 'easy' || this.difficulty === 'normal'
        ? 1.0
        : Math.max(1.0, Math.min(1.65, this.maxCombatUnits / 64));
    const targetVtxPerMin = Math.round((time < 180 ? 600 : time < 360 ? 950 : 1250) * ecoScale);
    const targetAlloyPerMin = Math.round((time < 180 ? 150 : time < 360 ? 240 : 320) * ecoScale);
    const vtxStoragePct = (ts.credits || 0) / Math.max(1, ts.storageCap || 2000);
    const alloyStoragePct = (ts.alloy || 0) / Math.max(1, ts.alloyStorageCap || 1000);
    const rawVtxCap = ts.rawVtxCap || 0;
    const rawScrapCap = ts.rawScrapCap || 0;
    const rawVtxPct = rawVtxCap > 0 ? Math.min(1, (ts.rawVtx || 0) / rawVtxCap) : 0;
    const rawScrapPct = rawScrapCap > 0 ? Math.min(1, (ts.rawScrap || 0) / rawScrapCap) : 0;

    return {
      vtxPerMin,
      alloyPerMin,
      targetVtxPerMin,
      targetAlloyPerMin,
      powerMargin,
      lowPower: Boolean(ts.lowPower),
      pendingPower,
      harvCount,
      salvCount,
      vtxStoragePct,
      alloyStoragePct,
      rawVtxPct,
      rawScrapPct,
      vtxProcessCapPerMin,
      scrapProcessCapPerMin,
    };
  }

  _getActiveScrapFields(perceptionSnap?: Partial<AIPerceptionSnapshot> | null): ActiveScrapSpot[] {
    if (Array.isArray(perceptionSnap?.knownScrapFields)) {
      const known = perceptionSnap.knownScrapFields;
      // Perception already prunes exhausted fields. Reuse its snapshot throughout the think cycle.
      return known.some((sf) => !sf || sf.amount <= 0) ? known.filter((sf) => sf && sf.amount > 0) : known;
    }

    const fog = perceptionSnap?.fog || this.sim?.teamFogs?.[this.team] || this.sim?.fog || null;
    const fields = this.sim?.scrapFields || [];
    const active: ActiveScrapSpot[] = [];
    for (let i = 0; i < fields.length; i++) {
      const sf = fields[i];
      if (!sf || (sf.amount ?? 0) <= 0) continue;
      const sx = sf.x ?? ((sf.tx ?? 0) + 0.5) * TILE_SIZE;
      const sz = sf.z ?? ((sf.tz ?? 0) + 0.5) * TILE_SIZE;
      if (fog && typeof fog.isWorldExplored === 'function' && !fog.isWorldExplored(sx, sz)) continue;
      if (
        !fog &&
        !this.sim?.isInBuildInfluence?.(this.team, Math.floor(sx / TILE_SIZE), Math.floor(sz / TILE_SIZE), 1, 1)
      ) {
        continue;
      }
      active.push({
        x: sx,
        z: sz,
        tx: sf.tx ?? Math.floor(sx / TILE_SIZE),
        tz: sf.tz ?? Math.floor(sz / TILE_SIZE),
        amount: sf.amount ?? 0,
      });
    }
    return active;
  }

  _getUncoveredScrapFields(myBuildings: AIBuildingState[], active: ActiveScrapSpot[]): ActiveScrapSpot[] {
    if (active.length === 0) return [];
    const extractors = myBuildings.filter((b) => b && b.hp > 0 && b.type === 'extractor');
    const coverDist = 16 * TILE_SIZE;
    // A stray wreck is worth collecting, but not a new smelter and its power.
    return active.filter(
      (sf) =>
        sf.amount >= EXPANSION_SCRAP_MIN && !extractors.some((ex) => Math.hypot(ex.x - sf.x, ex.z - sf.z) <= coverDist)
    );
  }

  // -------------------------------------------------------------------------
  // Base Architect & Spatial Placement
  // -------------------------------------------------------------------------

  private _startPlacementScan(w: number, h: number, fields: ActiveScrapSpot[]): number {
    this._scanId = (this._scanId + 1) >>> 0;
    if (this._scanId === 0) {
      this._scanStamp.fill(0);
      this._scanId = 1;
    }
    // Crawlers must see the pile tile to gather. Pre-mark every footprint origin
    // that would cover it or its one-tile approach, including later walls.
    for (const { tx, tz } of fields) {
      const x0 = Math.max(0, tx - w);
      const x1 = Math.min(MAP_SIZE, tx + 2);
      const z1 = Math.min(MAP_SIZE, tz + 2);
      for (let z = Math.max(0, tz - h); z < z1; z++) {
        const row = z * MAP_SIZE;
        this._scanStamp.fill(this._scanId, row + x0, row + x1);
      }
    }
    return this._scanId;
  }

  _getInfluenceAnchors(myBuildings: AIBuildingState[]): InfluenceAnchor[] {
    const anchors: InfluenceAnchor[] = [];
    const salvageNodes = this.sim?.salvageNodes || [];
    if (typeof this.sim?.getInfluenceSources === 'function') {
      const sources = this.sim.getInfluenceSources(this.team);
      if (Array.isArray(sources) && sources.length > 0) {
        const yard = myBuildings.find((b) => b.type === 'yard');
        const yardTx = yard ? yard.tx + Math.floor((yard.w || 3) / 2) : -1;
        const yardTz = yard ? yard.tz + Math.floor((yard.h || 3) / 2) : -1;
        for (let i = 0; i < sources.length; i++) {
          const s = sources[i];
          const tx = Math.round(s.tx);
          const tz = Math.round(s.tz);
          anchors.push({
            tx,
            tz,
            radiusTiles: s.radiusTiles || BUILD_RADIUS_TILES,
            isYard: Boolean(yard && Math.abs(tx - yardTx) <= 1 && Math.abs(tz - yardTz) <= 1),
            isSalvage:
              s.kind === 'salvage' ||
              salvageNodes.some(
                (n) =>
                  n.owner === this.team &&
                  Math.abs((n.tx ?? Math.round((n.x ?? 0) / TILE_SIZE)) - tx) <= 1 &&
                  Math.abs((n.tz ?? Math.round((n.z ?? 0) / TILE_SIZE)) - tz) <= 1
              ),
            isPylon: s.sourceType === 'relay_pylon',
          });
        }
        return anchors;
      }
    }

    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      const def = BUILDINGS[b.type];
      anchors.push({
        tx: b.tx + Math.floor((b.w || 1) / 2),
        tz: b.tz + Math.floor((b.h || 1) / 2),
        radiusTiles: def?.influenceRadius || BUILD_RADIUS_TILES,
        isYard: b.type === 'yard',
        isSalvage: false,
        isPylon: b.type === 'relay_pylon',
      });
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      const n = salvageNodes[i];
      if (!n || n.owner !== this.team) continue;
      const ntx = n.tx ?? Math.round((n.x ?? 0) / TILE_SIZE);
      const ntz = n.tz ?? Math.round((n.z ?? 0) / TILE_SIZE);
      anchors.push({
        tx: ntx,
        tz: ntz,
        radiusTiles: SALVAGE_INFLUENCE_RADIUS,
        isYard: false,
        isSalvage: true,
        isPylon: false,
      });
    }
    return anchors;
  }

  _footprintHasCrystals(tx: number, tz: number, w: number, h: number): boolean {
    const amt = this.sim?.crystalSim?.amount;
    if (!amt) return false;
    for (let dz = 0; dz < h; dz++) {
      const rowOff = (tz + dz) * MAP_SIZE;
      for (let dx = 0; dx < w; dx++) {
        if (amt[rowOff + tx + dx] > 0) return true;
      }
    }
    return false;
  }

  hasOneTileMargin(tx: number, tz: number, w: number, h: number): boolean {
    const grid = this.sim?.pathfinder?.buildingGrid;
    if (!grid) return true;
    const left = tx - 1;
    const right = tx + w;
    const top = tz - 1;
    const bottom = tz + h;
    // Check corners with the horizontal edges. A clipped edge must not
    // wrap into the previous or next row of the map.
    const start = Math.max(0, left);
    const end = Math.min(MAP_SIZE - 1, right);
    if (top >= 0) {
      for (let x = start; x <= end; x++) if (grid[top * MAP_SIZE + x]) return false;
    }
    if (bottom < MAP_SIZE) {
      for (let x = start; x <= end; x++) if (grid[bottom * MAP_SIZE + x]) return false;
    }
    for (let z = Math.max(0, tz); z < Math.min(MAP_SIZE, bottom); z++) {
      const row = z * MAP_SIZE;
      if ((left >= 0 && grid[row + left]) || (right < MAP_SIZE && grid[row + right])) return false;
    }
    return true;
  }

  _buildWallSet(myBuildings: AIBuildingState[]): Set<number> {
    const wallSet = new Set<number>();
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (b && BUILDINGS[b.type]?.isWall) {
        wallSet.add(b.tz * MAP_SIZE + b.tx);
      }
    }
    return wallSet;
  }

  wouldCreateWall2x2(wallSet: Set<number>, tx: number, tz: number): boolean {
    const has = (x: number, z: number): boolean =>
      x >= 0 && x < MAP_SIZE && z >= 0 && z < MAP_SIZE && wallSet.has(z * MAP_SIZE + x);
    if (has(tx - 1, tz) && has(tx, tz - 1) && has(tx - 1, tz - 1)) return true;
    if (has(tx + 1, tz) && has(tx, tz - 1) && has(tx + 1, tz - 1)) return true;
    if (has(tx - 1, tz) && has(tx, tz + 1) && has(tx - 1, tz + 1)) return true;
    if (has(tx + 1, tz) && has(tx, tz + 1) && has(tx + 1, tz + 1)) return true;
    return false;
  }

  _getThreatDirection(
    homeCx: number,
    homeCz: number,
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): { dirX: number; dirZ: number } {
    let targetX = MAP_SIZE * 0.5;
    let targetZ = MAP_SIZE * 0.5;
    const snap: Partial<AIPerceptionSnapshot> = perceptionSnap || {};

    if (snap.baseThreatPos) {
      targetX = snap.baseThreatPos.x / TILE_SIZE;
      targetZ = snap.baseThreatPos.z / TILE_SIZE;
    } else if (
      snap.knownEnemyBuildings &&
      typeof snap.knownEnemyBuildings.values === 'function' &&
      snap.knownEnemyBuildings.size > 0
    ) {
      let bestD = Infinity;
      for (const eb of snap.knownEnemyBuildings.values()) {
        const bx = eb.x / TILE_SIZE;
        const bz = eb.z / TILE_SIZE;
        const d = Math.hypot(bx - homeCx, bz - homeCz);
        if (d < bestD) {
          bestD = d;
          targetX = bx;
          targetZ = bz;
        }
      }
    } else if (Array.isArray(snap.inferredEnemyBases) && snap.inferredEnemyBases.length > 0) {
      const inf = snap.inferredEnemyBases[0];
      targetX = inf.tx ?? inf.x / TILE_SIZE;
      targetZ = inf.tz ?? inf.z / TILE_SIZE;
    } else {
      const spawns = this.sim?.map?.spawns || [];
      let bestD = Infinity;
      for (let i = 0; i < spawns.length; i++) {
        const s = spawns[i];
        const sx = s.tx ?? (s.x ?? 0) / TILE_SIZE;
        const sz = s.tz ?? (s.z ?? 0) / TILE_SIZE;
        const d = Math.hypot(sx - homeCx, sz - homeCz);
        if (d > 10 && d < bestD) {
          bestD = d;
          targetX = sx;
          targetZ = sz;
        }
      }
    }

    const dx = targetX - homeCx;
    const dz = targetZ - homeCz;
    const len = Math.hypot(dx, dz) || 1;
    return { dirX: dx / len, dirZ: dz / len };
  }

  _getKnownGeoVents(
    myBuildings: AIBuildingState[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): KnownVentSpot[] {
    const vents: KnownVentSpot[] = [];
    const seen = new Set<string | number>();
    const snapVents = perceptionSnap?.knownGeoVents;
    if (Array.isArray(snapVents)) {
      for (let i = 0; i < snapVents.length; i++) {
        const v = snapVents[i];
        if (!v) continue;
        const key = v.id ?? `${Math.round(v.x)}:${Math.round(v.z)}`;
        if (!seen.has(key)) {
          seen.add(key);
          vents.push({
            id: key,
            x: v.x,
            z: v.z,
            suppressed: v.suppressed,
            tappedByTeam: v.tappedByTeam,
          });
        }
      }
    }
    // Also include vents inside own sight/fog (strictly FoW-gated)
    const fog = perceptionSnap?.fog || this.sim?.teamFogs?.[this.team] || this.sim?.fog || null;
    const geoDef = BUILDINGS.geotap;
    const gw = geoDef?.w || 3;
    const gh = geoDef?.h || 3;
    const allVents = this.sim?.hazards?.geoVents || [];
    for (let i = 0; i < allVents.length; i++) {
      const v = allVents[i];
      if (!v || v.x === undefined || v.z === undefined) continue;
      const vx = v.x;
      const vz = v.z;
      const key = v.id ?? `${Math.round(vx)}:${Math.round(vz)}`;
      if (seen.has(key)) continue;
      const vtx = Math.floor(vx / TILE_SIZE);
      const vtz = Math.floor(vz / TILE_SIZE);
      const inOwnSight = fog
        ? Boolean(fog.isWorldVisible?.(vx, vz) || fog.isWorldExplored?.(vx, vz))
        : myBuildings.some((b) => Math.hypot(b.x - vx, b.z - vz) <= (BUILDINGS[b.type]?.sight || 10) * TILE_SIZE) ||
          Boolean(this.sim?.isInBuildInfluence?.(this.team, vtx - 1, vtz - 1, gw, gh));
      if (inOwnSight) {
        seen.add(key);
        const isVis = !fog || Boolean(fog.isWorldVisible?.(vx, vz));
        vents.push({
          id: key,
          x: vx,
          z: vz,
          suppressed: isVis ? v.suppressed : false,
          tappedByTeam: isVis ? v.tappedByTeam : v.tappedByTeam === this.team ? this.team : -1,
        });
      }
    }
    return vents;
  }

  _isVentTapped(
    vent: KnownVentSpot,
    myBuildings?: AIBuildingState[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): boolean {
    if (vent.suppressed || (vent.tappedByTeam ?? -1) >= 0) return true;
    const own = myBuildings || this._getOwnBuildings(perceptionSnap);
    for (let i = 0; i < own.length; i++) {
      const b = own[i];
      if (!b || b.hp <= 0 || b.type !== 'geotap') continue;
      if (Math.hypot(b.x - vent.x, b.z - vent.z) <= 6.0) return true;
    }
    const knownEnemy = perceptionSnap?.knownEnemyBuildings;
    if (knownEnemy && typeof knownEnemy.values === 'function') {
      for (const b of knownEnemy.values()) {
        if (!b || b.type !== 'geotap') continue;
        if (Math.hypot(b.x - vent.x, b.z - vent.z) <= 6.0) return true;
      }
    }
    return false;
  }

  _findUntappedGeoVentSpot(
    myBuildings: AIBuildingState[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): { tx: number; tz: number } | null {
    const vents = this._getKnownGeoVents(myBuildings, perceptionSnap);
    if (vents.length === 0) return null;

    const geoDef = BUILDINGS.geotap;
    const gw = geoDef?.w || 3;
    const gh = geoDef?.h || 3;
    const halfW = gw * TILE_SIZE * 0.5;
    const halfH = gh * TILE_SIZE * 0.5;
    const sources = this.sim.getInfluenceSources?.(this.team);
    const footprint = resolveBuildingDef('geotap', this._getFactionId()) || geoDef;
    let bestSpot: { tx: number; tz: number } | null = null;
    let bestDist = Infinity;
    let stamp = 0;

    for (let i = 0; i < vents.length; i++) {
      const v = vents[i];
      if (this._isVentTapped(v, myBuildings, perceptionSnap)) continue;
      const centerTx = Math.floor(v.x / TILE_SIZE);
      const centerTz = Math.floor(v.z / TILE_SIZE);

      // Reject the whole search only when every possible placement center
      // misses all influence disks. With no sources placement is unrestricted.
      if (sources?.length) {
        const minX = centerTx - gw + footprint.w * 0.5;
        const minZ = centerTz - gh + footprint.h * 0.5;
        const maxX = centerTx + 1 + footprint.w * 0.5;
        const maxZ = centerTz + 1 + footprint.h * 0.5;
        let reachable = false;
        for (let k = 0; k < sources.length; k++) {
          const { tx, tz, radiusTiles } = sources[k];
          const dx = Math.max(0, minX - tx, tx - maxX);
          const dz = Math.max(0, minZ - tz, tz - maxZ);
          if (radiusTiles == null || dx * dx + dz * dz <= radiusTiles * radiusTiles) {
            reachable = true;
            break;
          }
        }
        if (!reachable) continue;
      }

      stamp ||= this._startPlacementScan(footprint.w, footprint.h, this._getActiveScrapFields(perceptionSnap));
      for (let dz = -gh; dz <= 1; dz++) {
        for (let dx = -gw; dx <= 1; dx++) {
          const tx = centerTx + dx;
          const tz = centerTz + dz;
          if (this._scanStamp[tz * MAP_SIZE + tx] === stamp) continue;
          if (!this.sim.canPlaceBuilding?.(this.team, 'geotap', tx, tz)) continue;
          const bwx = (tx + gw * 0.5) * TILE_SIZE;
          const bwz = (tz + gh * 0.5) * TILE_SIZE;
          const centerDist = Math.hypot(bwx - v.x, bwz - v.z);
          const edgeDist = Math.hypot(
            Math.max(0, Math.abs(bwx - v.x) - halfW),
            Math.max(0, Math.abs(bwz - v.z) - halfH)
          );
          if ((centerDist <= GEOTAP_SUPPRESS_RADIUS || edgeDist <= GEOTAP_SUPPRESS_RADIUS) && centerDist < bestDist) {
            bestDist = centerDist;
            bestSpot = { tx, tz };
          }
        }
      }
    }
    return bestSpot;
  }

  _findOutOfReachGeoVent(
    myBuildings: AIBuildingState[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): KnownVentSpot | null {
    const vents = this._getKnownGeoVents(myBuildings, perceptionSnap);
    if (vents.length === 0) return null;
    const anchors = this._getInfluenceAnchors(myBuildings);
    if (anchors.length === 0) return null;
    const geoDef = BUILDINGS.geotap;
    const gw = geoDef?.w || 3;
    const gh = geoDef?.h || 3;

    let best: KnownVentSpot | null = null;
    let bestD = Infinity;
    for (let i = 0; i < vents.length; i++) {
      const v = vents[i];
      if (this._isVentTapped(v, myBuildings, perceptionSnap)) continue;
      const vtx = v.x / TILE_SIZE;
      const vtz = v.z / TILE_SIZE;
      if (this.sim?.isInBuildInfluence?.(this.team, Math.floor(vtx) - 1, Math.floor(vtz) - 1, gw, gh)) continue;
      for (let a = 0; a < anchors.length; a++) {
        const d = Math.hypot(vtx - anchors[a].tx, vtz - anchors[a].tz);
        if (d <= (anchors[a].radiusTiles || BUILD_RADIUS_TILES) + 15 && d < bestD) {
          bestD = d;
          best = v;
        }
      }
    }
    return best;
  }

  _countAdjacentBuildings(
    tx: number,
    tz: number,
    w: number,
    h: number,
    myBuildings: AIBuildingState[],
    matches: (other: AIBuildingState) => boolean,
    defaultSize: number,
    cap: number
  ): number {
    let count = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const other = myBuildings[i];
      if (!other || other.hp <= 0 || !matches(other)) continue;
      const gap = getBuildingGapTiles(tx, tz, w, h, other.tx, other.tz, other.w || defaultSize, other.h || defaultSize);
      if (gap <= 2.05) count++;
    }
    return Math.min(cap, count);
  }

  _countPowerAdjacencyNeighbors(tx: number, tz: number, w: number, h: number, myBuildings: AIBuildingState[]): number {
    return this._countAdjacentBuildings(
      tx,
      tz,
      w,
      h,
      myBuildings,
      (other) => POWER_ADJACENCY_TARGETS.has(other.type),
      2,
      3
    );
  }

  _countAdjacentPowerPlants(tx: number, tz: number, w: number, h: number, myBuildings: AIBuildingState[]): number {
    return this._countAdjacentBuildings(tx, tz, w, h, myBuildings, (other) => other.type === 'power', 2, 3);
  }

  _countAdjacentWalls(tx: number, tz: number, w: number, h: number, myBuildings: AIBuildingState[]): number {
    return this._countAdjacentBuildings(tx, tz, w, h, myBuildings, (other) => WALL_TYPES.has(other.type), 1, 2);
  }

  _countIronbloomFurnacesWithin3Tiles(
    tx: number,
    tz: number,
    w: number,
    h: number,
    myBuildings: AIBuildingState[]
  ): number {
    let count = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const other = myBuildings[i];
      if (!other || other.hp <= 0 || other.type !== 'power') continue;
      const gap = getBuildingGapTiles(tx, tz, w, h, other.tx, other.tz, other.w || 3, other.h || 2);
      if (gap <= FURNACE_OVERPRESSURE_MAX_GAP_TILES + 0.05) count++;
    }
    return Math.min(2, count);
  }

  _scoreIronbloomFurnacePlacement(
    tx: number,
    tz: number,
    w: number,
    h: number,
    myBuildings: AIBuildingState[]
  ): number {
    let bonus = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const other = myBuildings[i];
      if (!other || other.hp <= 0) continue;
      const isCore = IRONBLOOM_OVERPRESSURE_CORE.has(other.type);
      const isExtra = !isCore && IRONBLOOM_OVERPRESSURE_EXTRA.has(other.type);
      if (!isCore && !isExtra) continue;
      const gap = getBuildingGapTiles(tx, tz, w, h, other.tx, other.tz, other.w || 2, other.h || 2);
      if (gap > FURNACE_OVERPRESSURE_MAX_GAP_TILES + 0.05) continue;
      const existingStacks = this._countIronbloomFurnacesWithin3Tiles(
        other.tx,
        other.tz,
        other.w || 2,
        other.h || 2,
        myBuildings
      );
      if (existingStacks >= 2) continue;
      const stackNeedMult = existingStacks === 1 ? 1.15 : 1.0;
      bonus += (isCore ? 22.0 : 12.0) * stackNeedMult;
    }
    return bonus;
  }

  _scoreGlassboneHarmonicSpot(tx: number, tz: number, w: number, h: number, myBuildings: AIBuildingState[]): number {
    const cx = tx + w * 0.5;
    const cz = tz + h * 0.5;
    let idealLinks = 0;
    let tooClosePenalty = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const other = myBuildings[i];
      if (!other || other.hp <= 0 || !GLASSBONE_PHOTONIC_NODES.has(other.type)) continue;
      const ocx = other.tx + (other.w || 2) * 0.5;
      const ocz = other.tz + (other.h || 2) * 0.5;
      const d = Math.hypot(cx - ocx, cz - ocz);
      if (d >= 10 && d <= 14) {
        idealLinks += 1.0 - Math.abs(d - 12.0) * 0.1;
      } else if (d > 14 && d <= 16) {
        idealLinks += 0.45;
      } else if (d < 7.0) {
        tooClosePenalty += 12.0;
      }
    }
    return -idealLinks * 16.0 + tooClosePenalty;
  }

  _scoreGlassbonePrismFeederBonus(
    tx: number,
    tz: number,
    w: number,
    h: number,
    myBuildings: AIBuildingState[]
  ): number {
    const cx = tx + w * 0.5;
    const cz = tz + h * 0.5;
    let feeders = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const other = myBuildings[i];
      if (!other || other.hp <= 0 || (other.type !== 'obelisk' && other.type !== 'relay_pylon')) continue;
      const ocx = other.tx + (other.w || 2) * 0.5;
      const ocz = other.tz + (other.h || 2) * 0.5;
      const d = Math.hypot(cx - ocx, cz - ocz);
      if (d > 2.0 && d <= 11.0) {
        feeders++;
      }
    }
    return -Math.min(2, feeders) * 10.0;
  }

  _hasRustbornScrapFortress(): boolean {
    const strat = this.sim?.strategy as
      | {
          doctrines?: Record<number, unknown>;
          getDoctrineBonuses?: (team: number) => { spawnScrapTier1?: boolean } | null;
        }
      | null
      | undefined;
    return Boolean(
      strat?.doctrines?.[this.team] === 'rustborn_scrap_fortress' ||
      strat?.getDoctrineBonuses?.(this.team)?.spawnScrapTier1
    );
  }

  _findContestedVitrixBasin(
    homeCx: number,
    homeCz: number,
    dirX: number,
    dirZ: number,
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): { tx: number; tz: number } | null {
    const cSim = this.sim?.crystalSim;
    const amt = cSim?.amount;
    if (!amt) return null;
    const fog = perceptionSnap?.fog || this.sim?.teamFogs?.[this.team] || this.sim?.fog || null;
    const activeTiles = cSim?.activeCrystalTiles;
    const activeCount = cSim?.activeCrystalCount ?? 0;

    let best: { tx: number; tz: number } | null = null;
    let bestScore = -Infinity;

    const considerTile = (idx: number): void => {
      const a = amt[idx] || 0;
      if (a < 25) return;
      const tz = Math.floor(idx / MAP_SIZE);
      const tx = idx - tz * MAP_SIZE;
      const distHome = Math.hypot(tx - homeCx, tz - homeCz);
      if (distHome < 10 || distHome > 44) return;
      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      if (fog && typeof fog.isWorldExplored === 'function' && !fog.isWorldExplored(wx, wz)) return;
      const fwd = (tx - homeCx) * dirX + (tz - homeCz) * dirZ;
      const score = a * 0.35 + fwd * 1.4 - Math.abs(distHome - 20) * 0.9;
      if (score > bestScore) {
        bestScore = score;
        best = { tx, tz };
      }
    };

    if (activeTiles && activeCount > 0) {
      const step = Math.max(1, Math.floor(activeCount / 160));
      for (let i = 0; i < activeCount; i += step) {
        considerTile(activeTiles[i]);
      }
    } else {
      for (let tz = 2; tz < MAP_SIZE - 2; tz += 3) {
        for (let tx = 2; tx < MAP_SIZE - 2; tx += 3) {
          considerTile(tz * MAP_SIZE + tx);
        }
      }
    }
    return best;
  }

  _findRustbornBootlegTarget(
    homeCx: number,
    homeCz: number,
    myBuildings: AIBuildingState[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): { x: number; z: number } | null {
    const anchors = this._getInfluenceAnchors(myBuildings);
    if (anchors.length === 0) return null;
    const candidates: Array<{ x: number; z: number }> = [];

    const landmarks = perceptionSnap?.knownLandmarks || [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm) continue;
      const isSub = !lm.type || /substation|power|relay|transformer/i.test(lm.type);
      if (isSub && lm.owner !== this.team) {
        candidates.push({ x: lm.x, z: lm.z });
      }
    }
    const transformers = perceptionSnap?.knownTransformers || [];
    for (let i = 0; i < transformers.length; i++) {
      const st = transformers[i];
      if (st && !st.destroyed && st.hp > 0) candidates.push({ x: st.x, z: st.z });
    }
    const relays = perceptionSnap?.knownRelays || [];
    for (let i = 0; i < relays.length; i++) {
      const r = relays[i];
      if (r && (r.owner === undefined || r.owner < 0)) candidates.push({ x: r.x, z: r.z });
    }

    const existingPylons = myBuildings.filter((b) => b && b.hp > 0 && b.type === 'relay_pylon');
    let best: { x: number; z: number } | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (existingPylons.some((p) => Math.hypot(p.x - c.x, p.z - c.z) <= 5.5 * TILE_SIZE)) continue;
      const ctx = c.x / TILE_SIZE;
      const ctz = c.z / TILE_SIZE;
      const reachable = anchors.some(
        (a) => Math.hypot(ctx - a.tx, ctz - a.tz) <= (a.radiusTiles || BUILD_RADIUS_TILES) + 6
      );
      if (!reachable) continue;
      const dHome = Math.hypot(ctx - homeCx, ctz - homeCz);
      if (dHome < bestDist) {
        bestDist = dHome;
        best = c;
      }
    }
    return best;
  }

  _findWallUpgradeSpot(
    targetType: 'wallgate' | 'wallturret',
    myBuildings: AIBuildingState[],
    wallSet: Set<number>,
    scoreCandidate: (
      b: AIBuildingState,
      neighbors: { hasN: boolean; hasS: boolean; hasW: boolean; hasE: boolean }
    ) => number | null
  ): { tx: number; tz: number } | null {
    let bestSpot: { tx: number; tz: number } | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.type !== 'wall') continue;
      if (!this.sim.canPlaceBuilding?.(this.team, targetType, b.tx, b.tz)) continue;
      const neighbors = {
        hasN: b.tz > 0 && wallSet.has((b.tz - 1) * MAP_SIZE + b.tx),
        hasS: b.tz + 1 < MAP_SIZE && wallSet.has((b.tz + 1) * MAP_SIZE + b.tx),
        hasW: b.tx > 0 && wallSet.has(b.tz * MAP_SIZE + b.tx - 1),
        hasE: b.tx + 1 < MAP_SIZE && wallSet.has(b.tz * MAP_SIZE + b.tx + 1),
      };
      const score = scoreCandidate(b, neighbors);
      if (score !== null && score < bestScore) {
        bestScore = score;
        bestSpot = { tx: b.tx, tz: b.tz };
      }
    }
    return bestSpot;
  }

  _scoreAegisDomeSpot(
    tx: number,
    tz: number,
    w: number,
    h: number,
    myBuildings: AIBuildingState[],
    distHome: number,
    forwardDotHome: number
  ): number {
    const domeWx = (tx + w * 0.5) * TILE_SIZE;
    const domeWz = (tz + h * 0.5) * TILE_SIZE;
    const existingDomes = myBuildings.filter((b) => b && b.hp > 0 && b.type === 'aegis_dome');
    const coverRadius = AEGIS_SHIELD_RADIUS - 0.5;

    let coverageBonus = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0) continue;
      const val =
        b.type === 'superweapon' || b.type === 'wonder'
          ? 52
          : b.type === 'power' || b.type === 'geotap'
            ? 28
            : b.type === 'yard'
              ? 24
              : b.type === 'tech'
                ? 20
                : b.type === 'launchpad'
                  ? 14
                  : 0;
      if (val <= 0) continue;
      if (Math.hypot(domeWx - b.x, domeWz - b.z) > coverRadius) continue;

      let existingCover = 0;
      for (let di = 0; di < existingDomes.length; di++) {
        const d = existingDomes[di];
        if (Math.hypot(b.x - d.x, b.z - d.z) <= AEGIS_SHIELD_RADIUS) {
          existingCover++;
        }
      }
      if (existingCover === 0) coverageBonus += val * 1.35;
      else if (existingCover === 1) coverageBonus += val * 0.55;
      else coverageBonus += val * 0.15;
    }

    let spacingPenalty = 0;
    let overlapRingBonus = 0;
    for (let di = 0; di < existingDomes.length; di++) {
      const d = existingDomes[di];
      const dist = Math.hypot(domeWx - d.x, domeWz - d.z);
      // Avoid clustering two domes inside a single Catalyst Strike splash (7.5u)
      if (dist < 7.5) spacingPenalty += 48;
      else if (dist <= 18.0) overlapRingBonus += 10;
    }

    return Math.abs(distHome - 5.5) - forwardDotHome * 0.15 - coverageBonus - overlapRingBonus + spacingPenalty;
  }

  findBuildSpot(
    type: string,
    myBuildings: AIBuildingState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    firstLegal = false,
    protect?: { x: number; z: number }
  ): { tx: number; tz: number } | null {
    const siteInputs = this._siteInputs(type, myBuildings, perceptionSnap, influenceMap, firstLegal, protect);

    if (!siteInputs) return null;

    if ('tx' in siteInputs) return siteInputs;

    return this._searchBase(siteInputs);
  }

  private _siteInputs(
    type: string,
    myBuildings: AIBuildingState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    firstLegal = false,
    protect?: { x: number; z: number }
  ) {
    const factionId = this._getFactionId();
    const def = resolveBuildingDef(type, factionId) || BUILDINGS[type];
    if (!def || !this.sim || !isAllowedForFaction(def, factionId)) return null;
    const yard = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    if (!yard) return null;

    // 1. Geothermal Tap MUST be placed strictly on an untapped geoVent
    if (def.requiresGeovent || type === 'geotap') {
      return this._findUntappedGeoVentSpot(myBuildings, perceptionSnap);
    }

    const homeCx = yard.tx + Math.floor((yard.w || 3) / 2);
    const homeCz = yard.tz + Math.floor((yard.h || 3) / 2);
    const { dirX, dirZ } = this._getThreatDirection(homeCx, homeCz, perceptionSnap);

    const isWall = Boolean(def.isWall);
    const isDefense = DEFENSE_BASTION_TYPES.has(type);
    // Siege Protocol's perimeter should cover the yard and the same public
    // breach approach as the defending squad, even after claiming a relay.
    const perimeter =
      type === 'turret' && this.sim.gameMode === 'siege_protocol'
        ? getSiegeProtocolDirective(this.sim, this.team, perceptionSnap).defenseAnchors
        : [];
    const approach = perimeter.length ? perimeter[this._countBuildings(myBuildings, type) % perimeter.length] : null;
    const wallSet = isWall ? this._buildWallSet(myBuildings) : null;
    const sameBattery = protect ? myBuildings.filter((b) => b.type === type) : [];
    const coverRange = type === 'aegis_dome' ? AEGIS_SHIELD_RADIUS : (def.weapon?.range ?? 0);

    // 2. Convert existing plain 1-tile perimeter walls into gates or bastion wall-turrets in-place
    if (type === 'wallgate' && wallSet) {
      const biomes = this.sim.map?.biomes;
      return this._findWallUpgradeSpot('wallgate', myBuildings, wallSet, (b, { hasN, hasS, hasW, hasE }) => {
        for (let j = 0; j < myBuildings.length; j++) {
          const g = myBuildings[j];
          if (g && g.type === 'wallgate' && Math.abs(g.tx - b.tx) + Math.abs(g.tz - b.tz) <= 2) {
            return null;
          }
        }
        const isStraight = (hasW && hasE) || (hasN && hasS);
        const onRoad = biomes && biomes[b.tz * MAP_SIZE + b.tx] === BIOME.ASPHALT;
        const forwardDot = (b.tx - homeCx) * dirX + (b.tz - homeCz) * dirZ;
        return (isStraight ? -20 : 0) + (onRoad ? -12 : 0) - forwardDot * 0.65;
      });
    }

    if (type === 'wallturret' && wallSet) {
      return this._findWallUpgradeSpot('wallturret', myBuildings, wallSet, (b, { hasN, hasS, hasW, hasE }) => {
        for (let j = 0; j < myBuildings.length; j++) {
          const o = myBuildings[j];
          if (o && (o.type === 'wallturret' || o.type === 'wallgate') && Math.hypot(b.tx - o.tx, b.tz - o.tz) < 2.5) {
            return null;
          }
        }
        const isCorner = (hasW || hasE) && (hasN || hasS);
        const forwardDot = (b.tx - homeCx) * dirX + (b.tz - homeCz) * dirZ;
        return -forwardDot * 0.85 - (isCorner ? 4.0 : 0);
      });
    }

    // 3. Influence-bounded grid scan with adjacency & threat scoring
    const anchors = this._getInfluenceAnchors(myBuildings);
    if (anchors.length === 0) return null;

    const isExpansionRefinery = type === 'refinery' && this._countBuildings(myBuildings, 'refinery') >= 1;
    const basin =
      isExpansionRefinery && !firstLegal && this.maxFactories >= 2 && this.sim.gameMode === 'skirmish'
        ? findRefineryBasin(
            this.sim.crystalSim,
            perceptionSnap?.fog ?? this.sim.teamFogs?.[this.team],
            myBuildings,
            homeCx,
            homeCz
          )
        : null;
    const isExtractor = type === 'extractor';
    const isExpansionExtractor = isExtractor && this._countBuildings(myBuildings, 'extractor') >= 1;
    const fields = this._getActiveScrapFields(perceptionSnap);
    const uncoveredScrap = isExtractor ? this._getUncoveredScrapFields(myBuildings, fields) : [];
    const activeScrap = uncoveredScrap.length ? uncoveredScrap : fields;
    const isPylon = type === 'relay_pylon';
    const outVent = isPylon ? this._findOutOfReachGeoVent(myBuildings, perceptionSnap) : null;
    const chitinBasin =
      factionId === 'chitin' && (isPylon || type === 'sleeper')
        ? this._findContestedVitrixBasin(homeCx, homeCz, dirX, dirZ, perceptionSnap)
        : null;
    const rustbornBootleg =
      factionId === 'rustborn' && isPylon
        ? this._findRustbornBootlegTarget(homeCx, homeCz, myBuildings, perceptionSnap)
        : null;
    const expSpot =
      isPylon && !outVent && !chitinBasin && !rustbornBootleg && influenceMap?.findBestExpansionSpot
        ? influenceMap.findBestExpansionSpot(homeCx * TILE_SIZE, homeCz * TILE_SIZE)
        : null;

    anchors.sort((a, b) => {
      if (isDefense || isExpansionRefinery || isExpansionExtractor) {
        if (a.isSalvage !== b.isSalvage) return a.isSalvage ? -1 : 1;
        return (b.radiusTiles || 0) - (a.radiusTiles || 0);
      }
      if (a.isYard !== b.isYard) return a.isYard ? -1 : 1;
      return Math.hypot(a.tx - homeCx, a.tz - homeCz) - Math.hypot(b.tx - homeCx, b.tz - homeCz);
    });

    const stamp = this._startPlacementScan(def.w, def.h, fields);

    const pf = this.sim.pathfinder as
      | (typeof this.sim.pathfinder & { gateTeamGrid?: Int8Array | Uint8Array })
      | undefined;
    const bGrid = pf?.buildingGrid;
    const gGrid = pf?.gateTeamGrid;
    const biomes = this.sim.map?.biomes;
    const wallUpgrade = type === 'wallturret' || type === 'wallgate';
    const isMonolithDefender = isWall && getMonolithSiegeContext(this.sim, this.team)?.role === 'defender';
    const maxWallRing = isMonolithDefender ? 15 : 13;
    const scrapFortress = isExtractor && factionId === 'rustborn' && this._hasRustbornScrapFortress();
    const doomsdayOn = Boolean(this.sim.gameMode === 'superweapon_race' || perceptionSnap?.doomsdayIntel?.active);
    const nonShieldDoom = getDoomsdayNonShieldAdjustments(factionId, doomsdayOn);

    // The scan scores thousands of tiles. Pick out the buildings each score
    // looks at once, in the same order, instead of passing the whole base.
    const plants = myBuildings.filter((b) => b?.type === 'power');
    const powerUsers = myBuildings.filter((b) => b && POWER_ADJACENCY_TARGETS.has(b.type));
    const walls = myBuildings.filter((b) => b && WALL_TYPES.has(b.type));
    const photonicNodes = myBuildings.filter((b) => b && GLASSBONE_PHOTONIC_NODES.has(b.type));
    const commandSites = myBuildings.filter((b) => b?.type === 'yard' || b?.type === 'tech');
    const furnaceSites = myBuildings.filter(
      (b) =>
        b && (b.type === 'power' || IRONBLOOM_OVERPRESSURE_CORE.has(b.type) || IRONBLOOM_OVERPRESSURE_EXTRA.has(b.type))
    );

    return {
      type,
      myBuildings,
      perceptionSnap,
      influenceMap,
      firstLegal,
      protect,
      factionId,
      def,
      yard,
      homeCx,
      homeCz,
      dirX,
      dirZ,
      isWall,
      isDefense,
      approach,
      wallSet,
      sameBattery,
      coverRange,
      anchors,
      isExpansionRefinery,
      basin,
      isExtractor,
      isExpansionExtractor,
      activeScrap,
      isPylon,
      outVent,
      chitinBasin,
      rustbornBootleg,
      expSpot,
      stamp,
      bGrid,
      gGrid,
      biomes,
      wallUpgrade,
      maxWallRing,
      scrapFortress,
      doomsdayOn,
      nonShieldDoom,
      plants,
      powerUsers,
      walls,
      photonicNodes,
      commandSites,
      furnaceSites,
    };
  }

  private _scoreDefenseSite(
    input: Extract<ReturnType<AIEconomicSolver['_siteInputs']>, { anchors: unknown }>,
    anchor: (typeof input.anchors)[number],
    tx: number,
    tz: number,
    distHome: number,
    distAnchor: number,
    forwardDotHome: number,
    forwardDotLocal: number,
    score: number
  ) {
    const {
      type,
      myBuildings,
      influenceMap,
      factionId,
      def,
      yard,
      approach,
      activeScrap,
      plants,
      walls,
      photonicNodes,
    } = input;
    const dWx = (tx + def.w * 0.5) * TILE_SIZE;
    const dWz = (tz + def.h * 0.5) * TILE_SIZE;
    const highGroundBonus = (influenceMap?.sample?.('highGround', dWx, dWz) || 0) * 16.0;
    const adjWalls = this._countAdjacentWalls(tx, tz, def.w, def.h, walls);
    const ironbloomFurnaces =
      factionId === 'ironbloom' && type === 'turret'
        ? this._countIronbloomFurnacesWithin3Tiles(tx, tz, def.w, def.h, plants) * 14.0
        : 0;
    const glassboneLattice =
      factionId === 'glassbone' && type === 'obelisk'
        ? this._scoreGlassboneHarmonicSpot(tx, tz, def.w, def.h, photonicNodes) +
          this._scoreGlassbonePrismFeederBonus(tx, tz, def.w, def.h, photonicNodes)
        : 0;
    let rustbornScrapBonus = 0;
    if (factionId === 'rustborn' && type === 'turret' && activeScrap.length > 0) {
      let minScrapD = Infinity;
      for (let si = 0; si < activeScrap.length; si++) {
        const dS = Math.hypot(tx + def.w * 0.5 - activeScrap[si].tx, tz + def.h * 0.5 - activeScrap[si].tz);
        if (dS < minScrapD) minScrapD = dS;
      }
      if (minScrapD <= 12) rustbornScrapBonus = (12 - minScrapD) * 1.8;
    }
    if (approach) {
      const range = def.weapon?.range ?? 16;
      const homeDistance = Math.hypot(dWx - yard.x, dWz - yard.z);
      const approachDistance = Math.hypot(dWx - approach.x, dWz - approach.z);
      score = approachDistance + 3 * Math.max(0, homeDistance - range * 0.8) + (score - distHome);
    } else if (type === 'artillery') {
      // Counter-Battery Artillery has a 6.0-tile minimum range blind spot:
      // tuck behind the front wall line (~distHome 6.5, inner perimeter) and spread batteries apart.
      let nearArtilleryPen = 0;
      for (let bi = 0; bi < myBuildings.length; bi++) {
        const ob = myBuildings[bi];
        if (ob && ob.type === 'artillery' && ob.hp > 0) {
          const dArt = Math.hypot(tx - ob.tx, tz - ob.tz);
          if (dArt < 5.5) nearArtilleryPen += (5.5 - dArt) * 3.5;
        }
      }
      const exposedFrontPen = distHome > 9.0 ? (distHome - 9.0) * 4.5 : 0;
      const tooCloseYardPen = distHome < 3.5 ? (3.5 - distHome) * 4.0 : 0;
      const idealForwardBias = Math.abs(forwardDotHome - 3.0) * 0.55;
      const ironbloomArtFurnace =
        factionId === 'ironbloom' ? this._countIronbloomFurnacesWithin3Tiles(tx, tz, def.w, def.h, plants) * 8.0 : 0;
      score =
        Math.abs(distHome - 6.5) * 1.45 +
        idealForwardBias +
        exposedFrontPen +
        tooCloseYardPen +
        nearArtilleryPen -
        adjWalls * 6.0 -
        ironbloomArtFurnace -
        highGroundBonus +
        (score - distHome);
    } else if (anchor.isSalvage) {
      score =
        Math.abs(distAnchor - 5.0) -
        forwardDotLocal * 0.5 -
        4.0 -
        adjWalls * 12.0 -
        ironbloomFurnaces -
        rustbornScrapBonus -
        highGroundBonus +
        glassboneLattice +
        (score - distHome);
    } else {
      score =
        Math.abs(distHome - 9.5) -
        forwardDotHome * 0.65 -
        adjWalls * 16.0 -
        ironbloomFurnaces -
        rustbornScrapBonus -
        highGroundBonus +
        glassboneLattice +
        (score - distHome);
    }
    return score;
  }

  private _scoreResourceSite(
    input: Extract<ReturnType<AIEconomicSolver['_siteInputs']>, { anchors: unknown }>,
    anchor: (typeof input.anchors)[number],
    tx: number,
    tz: number,
    bestScore: number,
    distHome: number,
    distAnchor: number,
    forwardDotHome: number,
    forwardDotLocal: number,
    score: number
  ) {
    const {
      type,
      myBuildings,
      perceptionSnap,
      firstLegal,
      factionId,
      def,
      isExtractor,
      isExpansionExtractor,
      activeScrap,
      isPylon,
      outVent,
      chitinBasin,
      rustbornBootleg,
      expSpot,
      scrapFortress,
      plants,
      photonicNodes,
    } = input;
    if (type === 'sleeper') {
      if (chitinBasin) {
        const dBasin = Math.hypot(tx - chitinBasin.tx, tz - chitinBasin.tz);
        score = dBasin * 1.3 - forwardDotHome * 0.6 + (score - distHome);
      } else {
        score = Math.abs(distHome - 13.0) - forwardDotHome * 0.9 + (score - distHome);
      }
    } else if (isPylon) {
      if (outVent) {
        const distVent = Math.hypot((tx + 0.5) * TILE_SIZE - outVent.x, (tz + 0.5) * TILE_SIZE - outVent.z);
        score = distVent * 0.7 - distAnchor * 0.2;
      } else if (rustbornBootleg) {
        const dBoot =
          Math.hypot((tx + 0.5) * TILE_SIZE - rustbornBootleg.x, (tz + 0.5) * TILE_SIZE - rustbornBootleg.z) /
          TILE_SIZE;
        score = (dBoot <= 5.0 ? -24.0 + dBoot : dBoot * 1.6) - forwardDotHome * 0.25;
      } else if (chitinBasin) {
        const dBasin = Math.hypot(tx - chitinBasin.tx, tz - chitinBasin.tz);
        score = dBasin * 1.2 - forwardDotHome * 0.45;
      } else if (factionId === 'glassbone') {
        score =
          this._scoreGlassboneHarmonicSpot(tx, tz, def.w, def.h, photonicNodes) +
          this._scoreGlassbonePrismFeederBonus(tx, tz, def.w, def.h, photonicNodes) -
          forwardDotLocal * 0.35 +
          Math.abs(distAnchor - 12.0) * 0.4;
      } else if (expSpot) {
        const distExp = Math.hypot((tx + 0.5) * TILE_SIZE - expSpot.x, (tz + 0.5) * TILE_SIZE - expSpot.z);
        score = distExp * 0.7 - distAnchor * 0.2;
      } else {
        score = Math.abs(distAnchor - 12.0) - forwardDotLocal * 0.45;
      }
    } else if (isExtractor) {
      let bestScrapTileDist = Infinity;
      let nearestPile: ActiveScrapSpot | null = null;
      for (let si = 0; si < activeScrap.length; si++) {
        const sf = activeScrap[si];
        const dS = Math.hypot(tx + def.w * 0.5 - (sf.tx + 0.5), tz + def.h * 0.5 - (sf.tz + 0.5));
        if (dS < bestScrapTileDist) {
          bestScrapTileDist = dS;
          nearestPile = sf;
        }
      }
      if (isExpansionExtractor && (activeScrap.length === 0 || bestScrapTileDist > 18)) return Infinity;
      const ironbloomFurnaces =
        factionId === 'ironbloom' ? this._countIronbloomFurnacesWithin3Tiles(tx, tz, def.w, def.h, plants) * 14.0 : 0;
      let rustbornScrapFortressBonus = 0;
      if (scrapFortress) {
        const exCx = tx + def.w * 0.5;
        const exCz = tz + def.h * 0.5;
        for (let bi = 0; bi < myBuildings.length; bi++) {
          const ob = myBuildings[bi];
          if (!ob || ob.hp <= 0 || ob.type !== 'factory') continue;
          const fCx = ob.tx + (ob.w || 3) * 0.5;
          const fCz = ob.tz + (ob.h || 3) * 0.5;
          if (Math.hypot(exCx - fCx, exCz - fCz) <= 8.0) {
            rustbornScrapFortressBonus = 18.0;
            break;
          }
        }
      }
      score = isExpansionExtractor
        ? bestScrapTileDist * 2.5 +
          distAnchor * 0.4 -
          ironbloomFurnaces -
          rustbornScrapFortressBonus +
          (score - distHome)
        : distHome * 0.6 +
          (Number.isFinite(bestScrapTileDist) ? bestScrapTileDist * 0.9 : 0) -
          ironbloomFurnaces -
          rustbornScrapFortressBonus +
          (score - distHome);
      if (!firstLegal && nearestPile && bestScrapTileDist <= 8 && score - 12 < bestScore) {
        const fog = perceptionSnap?.fog ?? this.sim.teamFogs?.[this.team];
        if (hasClearScrapApproach(this.sim, this.team, fog, tx, tz + def.h, nearestPile)) {
          score -= 12 - Math.hypot(tx - nearestPile.tx, tz + def.h - nearestPile.tz);
        }
      }
    } else if (type === 'aegis_dome') {
      score =
        this._scoreAegisDomeSpot(tx, tz, def.w, def.h, myBuildings, distHome, forwardDotHome) + (score - distHome);
    } else if (type === 'superweapon' || type === 'wonder') {
      const bWx = (tx + def.w * 0.5) * TILE_SIZE;
      const bWz = (tz + def.h * 0.5) * TILE_SIZE;
      let shieldCoverBonus = 0;
      let swSpreadPenalty = 0;
      for (let bi = 0; bi < myBuildings.length; bi++) {
        const ob = myBuildings[bi];
        if (!ob || ob.hp <= 0) continue;
        const d = Math.hypot(bWx - ob.x, bWz - ob.z);
        if (ob.type === 'aegis_dome' && d <= AEGIS_SHIELD_RADIUS - 1.0) {
          shieldCoverBonus += 24;
        } else if (type === 'superweapon' && ob.type === 'superweapon' && d < 9.0) {
          swSpreadPenalty += 55;
        }
      }
      score = Math.abs(distHome - 6.5) - Math.min(36, shieldCoverBonus) + swSpreadPenalty + (score - distHome);
    } else if (anchor.isSalvage) {
      score = distHome + 8.0 + (score - distHome);
    }
    return score;
  }

  private _scoreSite(
    input: Extract<ReturnType<AIEconomicSolver['_siteInputs']>, { anchors: unknown }>,
    anchor: (typeof input.anchors)[number],
    tx: number,
    tz: number,
    dx: number,
    dz: number,
    ringDist: number,
    bestScore: number
  ) {
    const {
      type,
      myBuildings,
      firstLegal,
      protect,
      factionId,
      def,
      homeCx,
      homeCz,
      dirX,
      dirZ,
      isWall,
      isDefense,
      wallSet,
      sameBattery,
      coverRange,
      isExpansionRefinery,
      basin,
      isPylon,
      doomsdayOn,
      nonShieldDoom,
      plants,
      powerUsers,
      photonicNodes,
      commandSites,
      furnaceSites,
    } = input;
    const distHome = isWall ? 0 : placementDistance(tx - homeCx, tz - homeCz);
    const distAnchor = isWall ? 0 : placementDistance(dx, dz);
    const forwardDotHome = (tx - homeCx) * dirX + (tz - homeCz) * dirZ;
    const forwardDotLocal = dx * dirX + dz * dirZ;

    let score = distHome;
    if (!isWall && !isPylon) {
      if (!this.hasOneTileMargin(tx, tz, def.w, def.h)) score += 4.5;
      if (this._footprintHasCrystals(tx, tz, def.w, def.h)) score += 11.0;
    }

    if (wallSet) {
      const hasN = tz > 0 && wallSet.has((tz - 1) * MAP_SIZE + tx);
      const hasS = tz + 1 < MAP_SIZE && wallSet.has((tz + 1) * MAP_SIZE + tx);
      const hasW = tx > 0 && wallSet.has(tz * MAP_SIZE + tx - 1);
      const hasE = tx + 1 < MAP_SIZE && wallSet.has(tz * MAP_SIZE + tx + 1);
      const adj = (hasN ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0) + (hasE ? 1 : 0);
      if (adj >= 3) return Infinity;
      if (adj === 2) {
        const isStraight = (hasW && hasE) || (hasN && hasS);
        // Only perpendicular neighbors can complete a 2x2 block.
        if (!isStraight && (ringDist !== 11 || this.wouldCreateWall2x2(wallSet, tx, tz))) return Infinity;
      }
      const onThreatArc = forwardDotHome > -1.5;
      const adjBonus = adj === 1 ? -7.5 : adj === 2 ? -5.0 : 0.0;
      score =
        Math.abs(ringDist - 11) * 18.0 -
        (onThreatArc ? 7.0 : 0.0) -
        forwardDotHome * 0.55 +
        adjBonus +
        (this._footprintHasCrystals(tx, tz, 1, 1) ? 4.0 : 0.0);
    } else if (type === 'power') {
      const adjHubs = this._countPowerAdjacencyNeighbors(tx, tz, def.w, def.h, powerUsers);
      const ironbloomFurnaceBonus =
        factionId === 'ironbloom' ? this._scoreIronbloomFurnacePlacement(tx, tz, def.w, def.h, furnaceSites) : 0;
      const glassbonePowerLattice =
        factionId === 'glassbone' ? this._scoreGlassboneHarmonicSpot(tx, tz, def.w, def.h, photonicNodes) : 0;
      const pWx = (tx + def.w * 0.5) * TILE_SIZE;
      const pWz = (tz + def.h * 0.5) * TILE_SIZE;
      let slagBreachPenalty = 0;
      if (factionId === 'ironbloom') {
        for (const ob of commandSites) {
          if (ob.hp <= 0) continue;
          const halfW = (ob.w || 3) * TILE_SIZE * 0.5;
          const halfH = (ob.h || 3) * TILE_SIZE * 0.5;
          const edgeDist = Math.hypot(
            Math.max(0, Math.abs(pWx - ob.x) - halfW),
            Math.max(0, Math.abs(pWz - ob.z) - halfH)
          );
          if (edgeDist <= 4.5) slagBreachPenalty += 28.0;
        }
      }
      let shieldBonus = 0;
      let clusterPenalty = 0;
      if (doomsdayOn) {
        let nearPowerCount = 0;
        for (let bi = 0; bi < myBuildings.length; bi++) {
          const ob = myBuildings[bi];
          if (!ob || ob.hp <= 0) continue;
          const d = Math.hypot(pWx - ob.x, pWz - ob.z);
          if (ob.type === 'aegis_dome' && d <= AEGIS_SHIELD_RADIUS - 1.0) {
            shieldBonus = 14.0;
          } else if (
            ob.type === 'power' &&
            d <= (nonShieldDoom.isNonShieldFaction ? nonShieldDoom.minStructureSpread : 7.5)
          ) {
            nearPowerCount++;
          } else if (
            nonShieldDoom.isNonShieldFaction &&
            (ob.type === 'yard' || ob.type === 'tech' || ob.type === 'superweapon') &&
            d <= nonShieldDoom.minStructureSpread
          ) {
            clusterPenalty += 12.0;
          }
        }
        if (nearPowerCount >= (nonShieldDoom.isNonShieldFaction ? 1 : 2)) clusterPenalty += 18.0;
      }
      score =
        distHome -
        adjHubs * 18.0 -
        ironbloomFurnaceBonus +
        glassbonePowerLattice +
        slagBreachPenalty -
        shieldBonus +
        clusterPenalty +
        (score - distHome);
    } else if (POWER_ADJACENCY_TARGETS.has(type)) {
      const adjPowers =
        factionId === 'ironbloom'
          ? this._countIronbloomFurnacesWithin3Tiles(tx, tz, def.w, def.h, plants)
          : this._countAdjacentPowerPlants(tx, tz, def.w, def.h, plants);
      const powerMult = factionId === 'ironbloom' && type === 'factory' ? 18.0 : 14.0;
      if (basin) {
        // Shorter round trips beat a small unload bonus on the far side of the yard.
        const dBasin = Math.hypot(tx + (def.w - 1) * 0.5 - basin.tx, tz + (def.h - 1) * 0.5 - basin.tz);
        score = Math.abs(dBasin - 4) * 2.5 + distHome * 0.35 - adjPowers * 2 + (score - distHome);
      } else if (type === 'refinery' && anchor.isSalvage && isExpansionRefinery) {
        score = Math.abs(distAnchor - 5.0) - 4.0 - adjPowers * 10.0 + (score - distHome);
      } else if (type === 'refinery') {
        score = Math.abs(distHome - 6.0) - forwardDotHome * 0.25 - adjPowers * 12.0 + (score - distHome);
      } else {
        score = distHome - adjPowers * powerMult + (score - distHome);
      }
    } else if (isDefense) {
      score = this._scoreDefenseSite(
        input,
        anchor,
        tx,
        tz,
        distHome,
        distAnchor,
        forwardDotHome,
        forwardDotLocal,
        score
      );
    } else
      score = this._scoreResourceSite(
        input,
        anchor,
        tx,
        tz,
        bestScore,
        distHome,
        distAnchor,
        forwardDotHome,
        forwardDotLocal,
        score
      );

    if (protect && !firstLegal) {
      const x = (tx + def.w * 0.5) * TILE_SIZE;
      const z = (tz + def.h * 0.5) * TILE_SIZE;
      const distance = Math.hypot(x - protect.x, z - protect.z);
      // Cover the threatened asset, even when a distant captured relay
      // has better general placement bonuses. Spread neighboring guns.
      score = Math.abs(distance - coverRange * 0.55) + score * 0.05;
      for (const other of sameBattery) score += Math.max(0, 12 - Math.hypot(x - other.x, z - other.z));
    }
    return score;
  }

  private _searchBase(input: Extract<ReturnType<AIEconomicSolver['_siteInputs']>, { anchors: unknown }>) {
    const {
      type,
      firstLegal,
      protect,
      def,
      homeCx,
      homeCz,
      isWall,
      coverRange,
      anchors,
      isExpansionExtractor,
      stamp,
      bGrid,
      gGrid,
      biomes,
      wallUpgrade,
      maxWallRing,
    } = input;
    if (!this._probesLeft) return null;
    const ranked = this._rankedSites;
    ranked.length = 0;
    const costs = this._siteCosts;
    for (let ai = 0; ai < anchors.length; ai++) {
      const anchor = anchors[ai];
      const acx = anchor.tx;
      const acz = anchor.tz;
      const rad = Math.ceil(anchor.radiusTiles || BUILD_RADIUS_TILES);
      const radSq = (rad + 0.5) * (rad + 0.5);

      let minDz = Math.max(-rad, -acz);
      let maxDz = Math.min(rad, MAP_SIZE - def.h - acz);
      let minDx = Math.max(-rad, -acx);
      let maxDx = Math.min(rad, MAP_SIZE - def.w - acx);
      // A wall must lie inside the yard's outer square even when its
      // influence comes from another building or a distant salvage node.
      if (
        isWall &&
        Number.isInteger(acx) &&
        Number.isInteger(acz) &&
        Number.isInteger(homeCx) &&
        Number.isInteger(homeCz)
      ) {
        minDz = Math.max(minDz, homeCz - maxWallRing - acz);
        maxDz = Math.min(maxDz, homeCz + maxWallRing - acz);
        minDx = Math.max(minDx, homeCx - maxWallRing - acx);
        maxDx = Math.min(maxDx, homeCx + maxWallRing - acx);
      }
      const integerOffsets = Number.isInteger(minDx) && Number.isInteger(minDz);

      for (let dz = minDz; dz <= maxDz; dz++) {
        const tz = acz + dz;
        const rowOff = tz * MAP_SIZE;
        const dzSq = dz * dz;
        // Keep the same left-to-right tie order while skipping both corners.
        const extent = integerOffsets ? Math.floor(Math.sqrt(radSq - dzSq)) : rad;
        const endDx = Math.min(maxDx, extent);
        for (let dx = Math.max(minDx, -extent); dx <= endDx; dx++) {
          if (!integerOffsets && dx * dx + dzSq > radSq) continue;
          const tx = acx + dx;
          const idx = rowOff + tx;
          if (this._scanStamp[idx] === stamp) continue;
          this._scanStamp[idx] = stamp;

          if (!wallUpgrade) {
            if (bGrid && bGrid[idx] !== 0) continue;
            if (gGrid && gGrid[idx] >= 0) continue;
            if (biomes && (biomes[idx] === BIOME.SEEP || biomes[idx] === BIOME.WATER)) continue;
          }

          const ringDist = isWall ? Math.max(Math.abs(tx - homeCx), Math.abs(tz - homeCz)) : 0;
          if (isWall && (ringDist < 9 || ringDist > maxWallRing)) continue;
          if (protect) {
            const x = (tx + def.w * 0.5) * TILE_SIZE - protect.x;
            const z = (tz + def.h * 0.5) * TILE_SIZE - protect.z;
            if (x * x + z * z > coverRange * coverRange) continue;
          }

          // Rank before probing full footprint legality. Stable sort keeps
          // the original anchor/row tie order. Saving only needs a legal site.
          const cost =
            firstLegal && !isWall && !isExpansionExtractor
              ? 0
              : this._scoreSite(input, anchor, tx, tz, dx, dz, ringDist, Infinity);
          if (!Number.isFinite(cost)) continue;
          costs[idx] = cost;
          ranked.push(idx);
        }
      }
    }
    // Small disks fit in one pass. Avoid the sort and keep the same strict
    // improvement rule in that case (also used by one-off planning tools).
    const ordered = !firstLegal && ranked.length > this._probesLeft;
    if (ordered) ranked.sort((a, b) => costs[a] - costs[b]);
    // Resume blocked bases next think. Occupancy, influence and live
    // threats may have changed, so never reuse a previous legality result.
    const key = firstLegal ? type + '?' : type;
    let start = this._nextProbe.get(key) ?? 0;
    if (start >= ranked.length) start = 0;
    this._nextProbe.delete(key);
    let best: { tx: number; tz: number } | null = null;
    let bestCost = Infinity;
    for (let i = start; i < ranked.length; i++) {
      const idx = ranked[i];
      if (costs[idx] >= bestCost) continue;
      if (this._probesLeft === 0) {
        this._nextProbe.set(key, i);
        break;
      }
      this._probesLeft--;
      const tx = idx % MAP_SIZE,
        tz = Math.floor(idx / MAP_SIZE);
      if (this.sim.canPlaceBuilding?.(this.team, type, tx, tz)) {
        best = { tx, tz };
        if (ordered || firstLegal) return best;
        bestCost = costs[idx];
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Rate-Aware Building Queue Selection
  // -------------------------------------------------------------------------

  chooseNextBuilding(
    teamState: AITeamState | null | undefined,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    brainState: AIBrainState | null = null,
    forQueue = false,
    productionReserve: SavingTarget | null = null,
    counters = assessCounters(this.sim, this.team, perceptionSnap, brainState, this.usesCounters, myBuildings)
  ): BuildingPlan | null {
    const buildingInventory = this._buildingInventory(
      teamState,
      myBuildings,
      myUnits,
      perceptionSnap,
      influenceMap,
      brainState,
      forQueue,
      productionReserve,
      counters
    );

    if (!buildingInventory) return null;

    const defenseLimits = this._defenseLimits(buildingInventory);

    const expansionNeeds = this._expansionNeeds(defenseLimits);

    const productionGoals = this._productionGoals(expansionNeeds);

    // A category may reserve the budget (null) or yield to the next one
    // (undefined). Evaluate lazily so lower priorities never probe build sites
    // or spend resources after a higher priority has made its decision.
    const candidates = [
      this._emergencySite,
      this._restoreEconomy,
      this._establishIndustry,
      this._doomsdayConstruction,
      this._expandProduction,
      this._fortifyPerimeter,
      this._unlockTechnology,
      this._finishBase,
    ];
    for (const candidate of candidates) {
      const choice = candidate.call(this, productionGoals);
      if (choice === undefined) continue;
      if (!choice || !choice.desired) return null;
      const { desired, reason } = choice;
      const {
        myBuildings,
        perceptionSnap,
        influenceMap,
        forQueue,
        productionReserve,
        ts,
        factionId,
        hasDroidBay,
        refCount,
        extractorCount,
        nomadicCap,
        atNomadicBuildingCap,
        response,
      } = productionGoals;
      if (!desired || !this._isBuildingAllowed(desired, factionId)) return null;
      if (productionReserve && productionReserve.type !== 'refinery') {
        const essential =
          (response && productionReserve.type !== 'harvester' && productionReserve.type !== 'salvager') ||
          desired === 'power' ||
          reason === 'urgent_defense' ||
          (desired === 'droidbay' && !hasDroidBay) ||
          (desired === 'refinery' && refCount === 0) ||
          (desired === 'extractor' && !extractorCount) ||
          (productionReserve.type === 'tank' &&
            (desired === 'refinery' || desired === 'factory' || desired === 'radar'));
        if (!essential) {
          const price = this._getEffectiveCost(resolveBuildingDef(desired, factionId) || BUILDINGS[desired]);
          if (
            (ts.credits || 0) < price.credits + productionReserve.credits ||
            (desired !== 'silo' && desired !== 'alloysilo' && (ts.alloy || 0) < price.alloy + productionReserve.alloy)
          )
            return null;
        }
      }
      if (atNomadicBuildingCap && !BUILDINGS[desired]?.isWall) {
        const sacrifice = pickNomadicBuildingToSellForCap(myBuildings, desired, nomadicCap);
        if (sacrifice != null) {
          if (!this.sim?.executeNetCommand?.(this.team, 'sellBuilding', { buildingId: sacrifice.id })) {
            this.sim?.sellBuilding?.(this.team, sacrifice.id);
          }
        }
        return null;
      }
      // When saving up, the update loop needs only proof of a legal site.
      // Re-score all candidates when production is actually possible.
      const saving = forQueue && !this.sim.canQueueProduction?.(this.team, 'building', desired);
      const spot = this.findBuildSpot(desired, myBuildings, perceptionSnap, influenceMap, saving, response?.site);
      if (!spot) return null;
      return { type: desired, reason, spot: saving ? null : spot, ...(response ? { response: true } : {}) };
    }
    return null;
  }

  private _buildingInventory(
    teamState: AITeamState | null | undefined,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    brainState: AIBrainState | null = null,
    forQueue = false,
    productionReserve: SavingTarget | null = null,
    counters = assessCounters(this.sim, this.team, perceptionSnap, brainState, this.usesCounters, myBuildings)
  ) {
    if (!this._hasBuilding(myBuildings, 'yard')) return null;

    const ts = teamState || this.sim?.teams?.[this.team];
    if (!ts) return null;

    const rates = this.computeEconomyRates(ts, myBuildings, myUnits);
    const factionId = ts.faction || ts.factionId || 'ironbloom';
    const chitin = factionId === 'chitin';
    const easy = this.difficulty === 'easy';
    const time = this.sim?.time || 0;
    const obs = counters.pressure;

    const droidBayCount = this._countBuildings(myBuildings, 'droidbay');
    const factoryCount = this._countBuildings(myBuildings, 'factory');
    const helipadCount = this._countBuildings(myBuildings, 'helipad');
    const hasDroidBay = droidBayCount > 0;
    const hasFactory = factoryCount > 0;
    const hasRadar = this._hasBuilding(myBuildings, 'radar');
    const hasRadarComplete = this._hasBuilding(myBuildings, 'radar', true);
    const hasRepairBay = this._hasBuilding(myBuildings, 'repairbay');
    const hasTech = this._hasBuilding(myBuildings, 'tech');
    const hasTechComplete = this._hasBuilding(myBuildings, 'tech', true);
    const hasLaunchpad = this._hasBuilding(myBuildings, 'launchpad');
    const hasHelipad = helipadCount > 0;
    const hasSuperweapon = this._hasBuilding(myBuildings, 'superweapon');
    const hasAegis = this._hasBuilding(myBuildings, 'aegis_dome');
    const hasWonder = this._hasBuilding(myBuildings, 'wonder');
    const dd = perceptionSnap?.doomsdayIntel;
    const doomsdayActive = Boolean(dd?.active || this.sim?.gameMode === 'superweapon_race');
    const superweaponCount = this._countBuildings(myBuildings, 'superweapon');
    const swCap = doomsdayActive ? (dd?.catalystCapLimit === null ? 3 : (dd?.catalystCapLimit ?? 2)) : 1;
    const canBuildMoreSuperweapon =
      superweaponCount < swCap &&
      Boolean(this.sim?.canQueueProduction?.(this.team, 'building', 'superweapon') || hasTech);

    const refCount = this._countBuildings(myBuildings, 'refinery');
    const extractorCount = this._countBuildings(myBuildings, 'extractor');
    const siloCount = this._countBuildings(myBuildings, 'silo');
    const alloySiloCount = this._countBuildings(myBuildings, 'alloysilo');
    const pylonCount = this._countBuildings(myBuildings, 'relay_pylon');
    const wallCount = this._countBuildings(myBuildings, 'wall');
    const wallGateCount = this._countBuildings(myBuildings, 'wallgate');
    const wallTurretCount = this._countBuildings(myBuildings, 'wallturret');
    const totalWalls = wallCount + wallGateCount + wallTurretCount;
    const turretCount = this._countBuildings(myBuildings, 'turret');
    const samCount = this._countBuildings(myBuildings, 'sam');
    const hiveCount = this._countBuildings(myBuildings, 'hive');
    const empCount = this._countBuildings(myBuildings, 'emptower');
    const obeliskCount = this._countBuildings(myBuildings, 'obelisk');
    const artilleryCount = this._countBuildings(myBuildings, 'artillery');
    const aegisCount = this._countBuildings(myBuildings, 'aegis_dome');
    const sleeperCount = this._countBuildings(myBuildings, 'sleeper');

    const siegeCtx = perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team);
    const siegeRole = siegeCtx?.role ?? null;
    const isAtk = siegeRole === 'attacker';
    const isDef = siegeRole === 'defender';
    const nom = perceptionSnap?.nomadicIntel;
    const nomadicActive = Boolean(nom?.active || this.sim?.gameMode === 'nomadic_mcv');
    if (
      nomadicActive &&
      (brainState?.migrationPhase === 'preparing' ||
        brainState?.migrationPhase === 'packing' ||
        brainState?.migrationPhase === 'transit')
    ) {
      return null;
    }

    const nomadicCap = nom?.buildingCap ?? this.sim?.nomadic?.config?.buildingCap ?? 14;
    const nonWallCount = myBuildings.reduce((acc, b) => acc + (BUILDINGS[b.type]?.isWall ? 0 : 1), 0);
    const atNomadicBuildingCap = nomadicActive && nonWallCount >= nomadicCap;

    return {
      myBuildings,
      myUnits,
      perceptionSnap,
      influenceMap,
      brainState,
      forQueue,
      productionReserve,
      counters,
      ts,
      rates,
      factionId,
      chitin,
      easy,
      time,
      obs,
      droidBayCount,
      factoryCount,
      helipadCount,
      hasDroidBay,
      hasFactory,
      hasRadar,
      hasRadarComplete,
      hasRepairBay,
      hasTech,
      hasTechComplete,
      hasLaunchpad,
      hasHelipad,
      hasSuperweapon,
      hasAegis,
      hasWonder,
      dd,
      doomsdayActive,
      superweaponCount,
      swCap,
      canBuildMoreSuperweapon,
      refCount,
      extractorCount,
      siloCount,
      alloySiloCount,
      pylonCount,
      wallCount,
      wallGateCount,
      wallTurretCount,
      totalWalls,
      turretCount,
      samCount,
      hiveCount,
      empCount,
      obeliskCount,
      artilleryCount,
      aegisCount,
      sleeperCount,
      siegeCtx,
      siegeRole,
      isAtk,
      isDef,
      nom,
      nomadicActive,
      nomadicCap,
      atNomadicBuildingCap,
    };
  }

  private _defenseLimits(input: Extract<ReturnType<AIEconomicSolver['_buildingInventory']>, object>) {
    const {
      brainState,
      counters,
      ts,
      chitin,
      easy,
      time,
      hasFactory,
      hasWonder,
      siegeRole,
      isAtk,
      isDef,
      nomadicActive,
      nomadicCap,
    } = input;
    // Cover the yard and threatened approaches first. Expanding a full
    // battery at every outpost leaves little alloy for the field army.
    const mobile =
      this.sim.gameMode === 'skirmish' &&
      !easy &&
      !counters.hold &&
      !hasWonder &&
      !siegeRole &&
      !nomadicActive &&
      brainState?.personality !== 'turtle' &&
      brainState?.opener !== 'fortress';
    const armorRaid = counters.defense.heavy >= 4 || (counters.defense.siege ?? 0) >= 2;
    const screenRaid = counters.raids || counters.defense.swarm >= 2 || counters.defense.infantry >= 3;
    const baseDesiredRef = chitin ? Math.min(3, this.maxRefineries + 1) : this.maxRefineries;
    const desiredRefineries = nomadicActive
      ? Math.min(baseDesiredRef, nomadicCap <= 10 ? 1 : 2)
      : isAtk
        ? Math.min(4, Math.max(baseDesiredRef + 1, easy ? 2 : 3))
        : isDef
          ? Math.min(2, baseDesiredRef)
          : baseDesiredRef;
    const desiredHives =
      mobile && !screenRaid && !chitin
        ? 1
        : isAtk
          ? 0
          : isDef
            ? Math.max(this.maxHives + 1, chitin ? Math.max(2, Math.round(2 * this.waveScale)) : 2)
            : chitin
              ? Math.max(2, Math.round(2 * this.waveScale))
              : this.maxHives;
    const effMaxWalls = nomadicActive
      ? nomadicCap <= 10
        ? 0
        : Math.min(this.maxWalls, 6)
      : isAtk
        ? 0
        : isDef
          ? this.maxWalls + 12
          : this.maxWalls;
    const effMaxWallTurrets =
      mobile && !screenRaid
        ? Math.min(2, this.maxWallTurrets)
        : nomadicActive
          ? Math.min(this.maxWallTurrets, 1)
          : isAtk
            ? 0
            : isDef
              ? this.maxWallTurrets + (easy ? 1 : 3)
              : this.maxWallTurrets;
    const effMaxTurrets = mobile
      ? Math.min(this.maxTurrets, screenRaid ? 5 : 3)
      : nomadicActive
        ? Math.min(this.maxTurrets, 2)
        : isAtk
          ? brainState?.shouldDefend
            ? 2
            : easy
              ? 0
              : 1
          : isDef
            ? this.maxTurrets + (easy ? 1 : 3)
            : this.maxTurrets;
    const effMaxSam = !this.allowTech
      ? 0
      : nomadicActive
        ? Math.min(this.maxSam, 1)
        : isAtk
          ? counters.air > 0
            ? Math.min(2, this.maxSam)
            : 0
          : isDef
            ? this.maxSam + 2
            : this.maxSam;
    const effMaxObelisks =
      mobile && !armorRaid
        ? Math.min(this.maxObelisks, 1)
        : !this.allowTech
          ? 0
          : nomadicActive
            ? Math.min(this.maxObelisks, 1)
            : isAtk
              ? 0
              : isDef
                ? this.maxObelisks + 1
                : this.maxObelisks;
    const effMaxArtillery =
      mobile && !armorRaid
        ? Math.min(this.maxArtillery, 1)
        : !this.allowTech || easy || !BUILDINGS.artillery
          ? 0
          : nomadicActive
            ? Math.min(this.maxArtillery, 1)
            : isAtk
              ? 0
              : isDef
                ? this.maxArtillery + 1
                : this.maxArtillery;
    const effMaxSleepers = nomadicActive
      ? 1
      : isAtk
        ? 0
        : isDef
          ? easy
            ? 0
            : 3
          : brainState?.personality === 'turtle'
            ? 3
            : 2;
    const personality = brainState?.personality || 'boom';
    const defenseBias = personality === 'turtle' ? 1.35 : personality === 'harass' ? 0.75 : 1.0;

    const factoryAlloyNeed = this._getEffectiveCost(BUILDINGS.factory).alloy;
    const waitingFactoryAlloy = !hasFactory && time >= this.allowFactoryAfterSec && (ts.alloy ?? 0) < factoryAlloyNeed;

    return {
      ...input,
      mobile,
      desiredRefineries,
      desiredHives,
      effMaxWalls,
      effMaxWallTurrets,
      effMaxTurrets,
      effMaxSam,
      effMaxObelisks,
      effMaxArtillery,
      effMaxSleepers,
      personality,
      defenseBias,
      factoryAlloyNeed,
      waitingFactoryAlloy,
    };
  }

  private _expansionNeeds(input: Extract<ReturnType<AIEconomicSolver['_defenseLimits']>, object>) {
    const {
      myBuildings,
      perceptionSnap,
      influenceMap,
      brainState,
      counters,
      rates,
      easy,
      time,
      hasFactory,
      refCount,
      extractorCount,
      pylonCount,
      wallCount,
      isAtk,
      nomadicActive,
      nomadicCap,
    } = input;
    const canWallGate = () =>
      wallCount >= 2 && Boolean(this.findBuildSpot('wallgate', myBuildings, perceptionSnap, influenceMap));
    const canWallTurret = () =>
      wallCount >= 2 && Boolean(this.findBuildSpot('wallturret', myBuildings, perceptionSnap, influenceMap));
    const hasUpgradableFacility = (type: 'refinery' | 'extractor'): boolean => {
      const maxTier = this.allowTech && !easy ? 3 : 2;
      for (let i = 0; i < myBuildings.length; i++) {
        const b = myBuildings[i];
        if (!b || b.type !== type || (b.buildProgress ?? 1.0) < 1.0 || b.packing || b.poweredOff) continue;
        const curTier = b.yardTier || 1;
        if (curTier >= maxTier || (b.upgradingTier ?? 0) > 0) continue;
        const spec = FACILITY_TIERS[type][curTier + 1];
        if (spec && this.sim?.hasPrereqs?.(this.team, spec.prereq)) return true;
      }
      return false;
    };
    const preferUpgradeRefinery = refCount >= 2 && hasUpgradableFacility('refinery');
    const preferUpgradeExtractor = extractorCount >= 2 && hasUpgradableFacility('extractor');
    // A brief attack shouldn't divert refinery savings to radar when the
    // hopper is close to capacity. Urgent defenses still go first.
    const keepRefineryPlan = this._savingForBuilding?.type === 'refinery' && rates.rawVtxPct > RAW_SATURATION;
    const activeScrap = this._getActiveScrapFields(perceptionSnap);
    const uncoveredScrap = this._getUncoveredScrapFields(myBuildings, activeScrap);
    const baseMaxExtractors =
      this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair'
        ? Math.max(this.maxExtractors, uncoveredScrap.length > 0 ? 3 : this.maxExtractors)
        : Math.max(1, this.maxExtractors);
    const maxTotalExtractors = nomadicActive
      ? Math.min(baseMaxExtractors, nomadicCap <= 10 ? 1 : 2)
      : baseMaxExtractors;
    const effMaxFactories = nomadicActive ? Math.min(this.maxFactories, nomadicCap <= 10 ? 1 : 2) : this.maxFactories;
    const effMaxDroidBays = nomadicActive ? 1 : this.maxDroidBays;
    const effMaxHelipads = nomadicActive ? 1 : this.maxHelipads;
    const crisisStage = brainState?.crisisStage ?? 'none';
    const crisisMobilizing =
      !easy &&
      (crisisStage === 'mobilize' ||
        crisisStage === 'desperation' ||
        counters.assaultSeconds > 0 ||
        Boolean(brainState?.allInPush));
    const crisisAlert = !easy && crisisStage === 'alert';
    const canBuildExpansionSmelter = () =>
      extractorCount >= 1 &&
      extractorCount < maxTotalExtractors &&
      !preferUpgradeExtractor &&
      hasFactory &&
      (isAtk ? time >= 60 : time >= 120) &&
      uncoveredScrap.length > 0 &&
      Boolean(this.sim?.hasPrereqs?.(this.team, BUILDINGS.extractor.prereq)) &&
      Boolean(this.findBuildSpot('extractor', myBuildings, perceptionSnap, influenceMap, true));
    const geoSpot =
      !easy && this.sim?.hasPrereqs?.(this.team, BUILDINGS.geotap.prereq)
        ? this._findUntappedGeoVentSpot(myBuildings, perceptionSnap)
        : null;
    const outGeoVent =
      !easy && !geoSpot && pylonCount < 3 && this.sim?.hasPrereqs?.(this.team, BUILDINGS.relay_pylon.prereq)
        ? this._findOutOfReachGeoVent(myBuildings, perceptionSnap)
        : null;

    return {
      ...input,
      canWallGate,
      canWallTurret,
      preferUpgradeRefinery,
      keepRefineryPlan,
      activeScrap,
      uncoveredScrap,
      effMaxFactories,
      effMaxDroidBays,
      effMaxHelipads,
      crisisMobilizing,
      crisisAlert,
      canBuildExpansionSmelter,
      geoSpot,
      outGeoVent,
    };
  }

  private _productionGoals(input: Extract<ReturnType<AIEconomicSolver['_expansionNeeds']>, object>) {
    const {
      myBuildings,
      myUnits,
      perceptionSnap,
      brainState,
      productionReserve,
      counters,
      ts,
      rates,
      factionId,
      chitin,
      easy,
      time,
      obs,
      droidBayCount,
      factoryCount,
      helipadCount,
      hasFactory,
      hasRadar,
      hasRadarComplete,
      hasTech,
      hasTechComplete,
      hasSuperweapon,
      hasWonder,
      doomsdayActive,
      refCount,
      extractorCount,
      pylonCount,
      isAtk,
      nom,
      nomadicActive,
      mobile,
      activeScrap,
      effMaxFactories,
      effMaxDroidBays,
      effMaxHelipads,
      crisisMobilizing,
      crisisAlert,
    } = input;
    // 1. Power & Storage Stall Prevention (in Nomadic mode, build initial Refinery first while Yard +40 power covers -35)
    const netPowerBeforeRef = (ts.powerProduced || 0) + rates.pendingPower - (ts.powerConsumed || 0);
    const nomadicNeedsFirstRef = nomadicActive && refCount < 1 && !rates.lowPower && netPowerBeforeRef >= 35;
    const maxSilos = nomadicActive ? 1 : 4;
    const maxPylons = nomadicActive ? 1 : factionId === 'glassbone' || factionId === 'chitin' ? 4 : 3;
    const localDepleted = Boolean(nomadicActive && nom?.localReserves?.depleted);
    const canBuildAegis = this._isBuildingAllowed('aegis_dome', factionId);
    const canBuildSleeper = this._isBuildingAllowed('sleeper', factionId);
    const canBuildHelipad =
      Boolean(BUILDINGS.helipad) &&
      this._isBuildingAllowed('helipad', factionId) &&
      Boolean(this.sim?.hasPrereqs?.(this.team, BUILDINGS.helipad.prereq));
    const canBuildArtillery =
      Boolean(BUILDINGS.artillery) &&
      this._isBuildingAllowed('artillery', factionId) &&
      Boolean(this.sim?.hasPrereqs?.(this.team, BUILDINGS.artillery.prereq));
    // A store under construction or upgrading will add capacity shortly.
    // Give that investment time to finish before buying another building.
    const expandingStorage = (type: 'silo' | 'alloysilo'): boolean =>
      myBuildings.some(
        (b) =>
          b.type === type &&
          !b.packing &&
          !b.poweredOff &&
          ((b.buildProgress ?? 1) < 1 ||
            b.upgradingTier ||
            ((b.yardTier || 1) < 2 && typeof this.sim.upgradeSilo === 'function'))
      );
    const opener = brainState?.opener || 'balanced';
    const leanEarlyWalls =
      opener === 'raider_tempo' ||
      opener === 'fast_expand' ||
      opener === 'air_striker' ||
      factionId === 'rustborn' ||
      factionId === 'chitin';
    const earlyWallTarget = opener === 'fortress' ? 8 : leanEarlyWalls ? 4 : 6;
    const earlyAirAffinity =
      this._getWaterFraction() >= 0.04 ||
      factionId === 'aurelia' ||
      factionId === 'glassbone' ||
      opener === 'air_striker' ||
      (obs.siege || 0) > 0;
    const yardAnchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const hasRustbornBootleg =
      factionId === 'rustborn' &&
      !easy &&
      pylonCount < 2 &&
      yardAnchor &&
      Boolean(this.sim?.hasPrereqs?.(this.team, BUILDINGS.relay_pylon.prereq)) &&
      Boolean(
        this._findRustbornBootlegTarget(
          yardAnchor.tx + Math.floor((yardAnchor.w || 3) / 2),
          yardAnchor.tz + Math.floor((yardAnchor.h || 3) / 2),
          myBuildings,
          perceptionSnap
        )
      );

    const fastEconomy = this.maxFactories >= 2 && this.sim.gameMode === 'skirmish';
    const matureEconomy = fastEconomy && hasRadarComplete && refCount >= 2 && hasFactory;
    const expandStorage = matureEconomy && !(brainState?.shouldDefend && brainState.readyCombatCount < 3);
    const contestWithWonder =
      matureEconomy &&
      this.allowTech &&
      hasTechComplete &&
      !hasWonder &&
      !productionReserve &&
      !this._savingForYard &&
      !crisisMobilizing &&
      planSkirmishWonder(this.sim, this.team, ts, myBuildings, myUnits, brainState);

    const wantSecondFactory =
      factoryCount === 1 &&
      effMaxFactories >= 2 &&
      hasFactory &&
      (isAtk || effMaxFactories >= 3
        ? refCount >= 2 && ((ts.credits ?? 0) >= 1150 || time >= 180)
        : factionId === 'rustborn'
          ? refCount >= 2 && ((ts.credits ?? 0) >= 1100 || time >= 180)
          : refCount >= 2 && ((ts.credits ?? 0) >= 1300 || time >= 220));
    const wantThirdFactory =
      factoryCount === 2 &&
      effMaxFactories >= 3 &&
      hasFactory &&
      hasRadar &&
      ((refCount >= 3 && ((ts.credits ?? 0) >= 1800 || time >= 360)) || (refCount >= 2 && (ts.credits ?? 0) >= 2200));
    const wantExtraFactory =
      wantSecondFactory ||
      wantThirdFactory ||
      (crisisAlert && factoryCount < effMaxFactories && hasFactory && refCount >= 2 && (ts.credits ?? 0) >= 1100);
    const wantSecondDroidBay =
      droidBayCount >= 1 &&
      droidBayCount < effMaxDroidBays &&
      hasFactory &&
      (chitin
        ? (ts.credits ?? 0) >= 850 || time >= 160
        : hasRadar && refCount >= 2 && ((ts.credits ?? 0) >= 1400 || time >= 260));
    const wantSecondHelipad =
      helipadCount >= 1 &&
      helipadCount < effMaxHelipads &&
      canBuildHelipad &&
      hasFactory &&
      hasRadar &&
      !easy &&
      refCount >= 2 &&
      ((ts.credits ?? 0) >= 1500 || time >= (earlyAirAffinity ? 220 : 280));

    const cannonPrice = this._getEffectiveCost(BUILDINGS.superweapon);
    const prepareSiege =
      mobile &&
      this.allowTech &&
      hasTechComplete &&
      !hasSuperweapon &&
      factoryCount >= 2 &&
      !productionReserve &&
      !crisisMobilizing &&
      !counters.hold &&
      counters.fortifications >= 3 &&
      myUnits.filter((u) => isCoreCombatUnit(u.type) && !u.isDecoy && u.hp > 0).length >= 6 &&
      (ts.credits ?? 0) >= cannonPrice.credits &&
      (ts.alloy ?? 0) >= cannonPrice.alloy;

    // Aurelia targets +50 surplus Grid Power after War Foundry (+150 after Tier-3 Tech) for Helios Surplus Dividends & shield recharge
    const aureliaPowerTarget = factionId === 'aurelia' && hasFactory ? (hasTech ? 155 : 55) : 45;
    const minPowerMargin = Math.max(
      doomsdayActive && hasTech ? 95 : 45,
      aureliaPowerTarget,
      contestWithWonder ? 10 - (BUILDINGS.wonder.power ?? 0) : 0,
      prepareSiege ? 10 - (BUILDINGS.superweapon.power ?? 0) : 0
    );
    const response =
      !easy &&
      this.usesCounters &&
      productionReserve?.type !== 'refinery' &&
      rates.harvCount > 0 &&
      (extractorCount > 0 || !activeScrap.length || crisisMobilizing)
        ? counterBuilding(
            this.sim,
            this.team,
            ts,
            myBuildings,
            myUnits,
            perceptionSnap,
            counters,
            this.difficulty !== 'normal',
            rates.powerMargin,
            (def) => this._getEffectiveCost(def)
          )
        : null;
    return {
      ...input,
      nomadicNeedsFirstRef,
      maxSilos,
      maxPylons,
      localDepleted,
      canBuildAegis,
      canBuildSleeper,
      canBuildHelipad,
      canBuildArtillery,
      expandingStorage,
      opener,
      earlyWallTarget,
      earlyAirAffinity,
      hasRustbornBootleg,
      fastEconomy,
      matureEconomy,
      expandStorage,
      contestWithWonder,
      wantSecondFactory,
      wantExtraFactory,
      wantSecondDroidBay,
      wantSecondHelipad,
      prepareSiege,
      minPowerMargin,
      response,
    };
  }

  private _emergencySite(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      brainState,
      productionReserve,
      counters,
      ts,
      rates,
      time,
      factoryCount,
      hasDroidBay,
      hasFactory,
      hasRadar,
      effMaxFactories,
      crisisMobilizing,
      response,
    } = input;
    let desired: string | null = null;
    let reason = 'macro';
    if (productionReserve?.type === 'refinery') {
      return { desired: 'refinery', reason: 'restore_harvesting' };
    }
    if (productionReserve?.type === 'harvester' && rates.harvCount === 0) {
      return null;
    }
    if (response) {
      return { desired: response.type, reason: response.reason };
    }
    if (crisisMobilizing) {
      // Crisis military override: during mobilize/desperation, skip walls/silos/wonders/passive structures
      if (rates.powerMargin < 20 || (rates.lowPower && rates.pendingPower === 0)) {
        desired = 'power';
        reason = 'crisis_power';
      } else if (counters.assaultSeconds && counters.assaultSeconds < 45) {
        return null;
      } else if (!hasDroidBay) {
        desired = 'droidbay';
        reason = 'crisis_droidbay';
      } else if (!hasFactory && time >= this.allowFactoryAfterSec) {
        desired = 'factory';
        reason = 'crisis_factory';
      } else if (!hasRadar && brainState?.contestKind === 'relic') {
        desired = 'radar';
        reason = 'crisis_sapper_radar';
      } else if (
        factoryCount < effMaxFactories &&
        (ts.credits ?? 0) >= 1200 &&
        (!counters.assaultSeconds ||
          (counters.assaultSeconds > 95 &&
            (ts.queues?.vehicle.length ?? 0) >= 2 &&
            (ts.credits ?? 0) >= BUILDINGS.factory.cost + UNITS.siege.cost &&
            (ts.alloy ?? 0) >= (BUILDINGS.factory.alloyCost || 0) + (UNITS.siege.alloyCost || 0)))
      ) {
        desired = 'factory';
        reason = 'crisis_scale_factory';
      }
      return { desired, reason };
    }
  }

  private _restoreEconomy(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      brainState,
      ts,
      rates,
      hasDroidBay,
      hasFactory,
      hasTechComplete,
      refCount,
      extractorCount,
      siloCount,
      alloySiloCount,
      factoryAlloyNeed,
      activeScrap,
      geoSpot,
      nomadicNeedsFirstRef,
      maxSilos,
      localDepleted,
      expandingStorage,
      fastEconomy,
      expandStorage,
      minPowerMargin,
    } = input;
    let desired: string | null = null;
    let reason = 'macro';
    if (nomadicNeedsFirstRef) {
      return { desired: 'refinery', reason: 'nomadic_initial_refinery' };
    }
    if (rates.powerMargin < minPowerMargin || (rates.lowPower && rates.pendingPower === 0)) {
      if (geoSpot && (ts.credits ?? 0) >= 1000 && (ts.alloy ?? 0) >= 220) {
        desired = 'geotap';
        reason = 'geovent_power';
      } else {
        desired = 'power';
        reason = 'power_margin';
      }

      return { desired, reason };
    }
    if (
      (rates.vtxStoragePct >= 0.8 ||
        (expandStorage &&
          siloCount === 0 &&
          ((rates.vtxStoragePct >= 0.45 && rates.vtxPerMin >= rates.targetVtxPerMin) ||
            (hasTechComplete && storageTurnover(this.sim, this.team, 'silo'))))) &&
      !expandingStorage('silo') &&
      siloCount < maxSilos &&
      this.sim?.hasPrereqs?.(this.team, BUILDINGS.silo.prereq)
    ) {
      return { desired: 'silo', reason: 'prevent_vtx_cap' };
    }
    if (
      hasFactory &&
      (rates.alloyStoragePct >= 0.8 ||
        (expandStorage &&
          alloySiloCount === 0 &&
          ((rates.alloyStoragePct >= 0.55 && rates.alloyPerMin >= rates.targetAlloyPerMin) ||
            (hasTechComplete && storageTurnover(this.sim, this.team, 'alloysilo'))))) &&
      !expandingStorage('alloysilo') &&
      alloySiloCount < maxSilos &&
      this.sim?.hasPrereqs?.(this.team, BUILDINGS.alloysilo.prereq)
    ) {
      return { desired: 'alloysilo', reason: 'prevent_alloy_cap' };
    }
    if (
      fastEconomy &&
      refCount > 0 &&
      extractorCount === 0 &&
      activeScrap.length &&
      (!brainState?.shouldDefend || brainState.readyCombatCount >= 1)
    ) {
      return { desired: 'extractor', reason: 'starter_scrap' };
    }
    if (!hasDroidBay) {
      return { desired: 'droidbay', reason: 'early_production' };
    }
    if (refCount < 1) {
      return { desired: 'refinery', reason: 'initial_refinery' };
    }
    if (
      geoSpot &&
      (!fastEconomy || hasFactory) &&
      (rates.alloyPerMin < rates.targetAlloyPerMin || rates.powerMargin < 90)
    ) {
      return { desired: 'geotap', reason: 'tap_geovent' };
    }
    if (extractorCount < 1 && ((ts.alloy ?? 0) < factoryAlloyNeed || activeScrap.length > 0)) {
      return { desired: 'extractor', reason: 'alloy_deficit' };
    }
    if (localDepleted) {
      // Hold off non-essential structures while local basin is depleted and awaiting relocation
      desired = null;
      return { desired, reason };
    }
  }

  private _establishIndustry(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      perceptionSnap,
      brainState,
      ts,
      easy,
      time,
      factoryCount,
      hasDroidBay,
      hasFactory,
      hasRadar,
      hasRepairBay,
      refCount,
      turretCount,
      isDef,
      desiredRefineries,
      effMaxTurrets,
      defenseBias,
      waitingFactoryAlloy,
      effMaxFactories,
    } = input;
    let desired: string | null = null;
    let reason = 'macro';
    if (waitingFactoryAlloy) {
      if (
        refCount < Math.min(2, desiredRefineries) &&
        (ts.credits ?? 0) >= this._getEffectiveCost(BUILDINGS.refinery).credits
      ) {
        desired = 'refinery';
        reason = 'expand_vtx';
      } else {
        desired = 'factory';
        reason = 'save_factory';
      }

      return { desired, reason };
    }
    if (
      this.sim?.gameMode === 'siege_protocol' &&
      !easy &&
      hasDroidBay &&
      turretCount < Math.min(2, effMaxTurrets) &&
      (time >= 95 || hasFactory)
    ) {
      return { desired: 'turret', reason: 'siege_protocol_perimeter_turret' };
    }
    if (!hasFactory && time >= this.allowFactoryAfterSec) {
      return { desired: 'factory', reason: 'vehicle_production' };
    }
    if (isDef && !hasRepairBay && hasFactory) {
      return { desired: 'repairbay', reason: 'citadel_repair_sustain' };
    }
    if (
      brainState?.shouldDefend &&
      turretCount <
        Math.min(
          !easy && this.sim?.gameMode !== 'siege_protocol' && !perceptionSnap?.underAttack && hasFactory && refCount < 2
            ? 1
            : !easy &&
                this.sim?.gameMode !== 'siege_protocol' &&
                !perceptionSnap?.underAttack &&
                effMaxFactories >= 2 &&
                factoryCount < 2
              ? 2
              : hasRadar
                ? 3
                : 2,
          Math.round(effMaxTurrets * defenseBias)
        )
    ) {
      return { desired: 'turret', reason: 'urgent_defense' };
    }
  }

  private _doomsdayConstruction(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      brainState,
      ts,
      rates,
      easy,
      time,
      hasFactory,
      hasRadar,
      hasRadarComplete,
      hasRepairBay,
      hasTech,
      hasTechComplete,
      hasLaunchpad,
      hasHelipad,
      hasWonder,
      dd,
      doomsdayActive,
      superweaponCount,
      swCap,
      canBuildMoreSuperweapon,
      refCount,
      extractorCount,
      turretCount,
      samCount,
      empCount,
      obeliskCount,
      artilleryCount,
      aegisCount,
      desiredRefineries,
      effMaxTurrets,
      effMaxSam,
      effMaxObelisks,
      effMaxArtillery,
      preferUpgradeRefinery,
      canBuildExpansionSmelter,
      canBuildAegis,
      canBuildHelipad,
      canBuildArtillery,
      wantExtraFactory,
    } = input;
    let desired: string | null = null;
    let reason = 'macro';
    if (doomsdayActive && this.allowTech && !easy) {
      const desiredAegis =
        superweaponCount >= 2 || hasWonder
          ? this.difficulty === 'normal'
            ? 2
            : 3
          : superweaponCount >= 1 || (dd?.enemies?.some((e) => e.cannonCount > 0) ?? false)
            ? 2
            : 1;
      const desiredCannons = Math.min(swCap, this.difficulty === 'normal' ? 2 : swCap);
      const wantWonderFirst =
        brainState?.topGoal === 'advanceWonder' && (ts.credits ?? 0) >= 3400 && (ts.alloy ?? 0) >= 1100;

      if (!hasRadar) {
        desired = 'radar';
        reason = 'doomsday_radar_uplink';
      } else if (!hasLaunchpad && hasRadarComplete && this.sim?.hasPrereqs?.(this.team, BUILDINGS.launchpad.prereq)) {
        desired = 'launchpad';
        reason = 'doomsday_starshield_launchpad';
      } else if (refCount < Math.min(2, desiredRefineries) && rates.vtxPerMin < rates.targetVtxPerMin) {
        desired = 'refinery';
        reason = 'rate_vtx_expand';
      } else if (
        extractorCount < 1 &&
        rates.alloyPerMin < rates.targetAlloyPerMin &&
        this.sim?.hasPrereqs?.(this.team, BUILDINGS.extractor.prereq)
      ) {
        desired = 'extractor';
        reason = 'rate_alloy_initial';
      } else if (!hasTech && hasFactory && hasRadarComplete) {
        desired = 'tech';
        reason = 'doomsday_tier3_tech';
      } else if (!hasRepairBay && hasFactory && (ts.credits ?? 0) >= 1800 && (ts.alloy ?? 0) >= 400 && hasTech) {
        desired = 'repairbay';
        reason = 'repair_sustain';
      } else if (canBuildAegis && hasTechComplete && aegisCount < 1) {
        desired = 'aegis_dome';
        reason = 'doomsday_primary_aegis';
      } else if (hasTechComplete && wantWonderFirst && !hasWonder && this.sim.mutators?.wonders !== false) {
        desired = 'wonder';
        reason = 'doomsday_wonder';
      } else if (hasTechComplete && superweaponCount < 1 && canBuildMoreSuperweapon) {
        desired = 'superweapon';
        reason = 'doomsday_primary_catalyst';
      } else if (canBuildAegis && hasTechComplete && aegisCount < desiredAegis) {
        desired = 'aegis_dome';
        reason = 'doomsday_overlapping_aegis';
      } else if (hasTechComplete && superweaponCount < desiredCannons && canBuildMoreSuperweapon) {
        desired = 'superweapon';
        reason = 'doomsday_saturation_catalyst';
      } else if (
        hasTechComplete &&
        !hasWonder &&
        this.sim.mutators?.wonders !== false &&
        (superweaponCount >= 1 || brainState?.topGoal === 'advanceWonder' || time > 180)
      ) {
        desired = 'wonder';
        reason = 'doomsday_wonder';
      } else if (hasFactory && hasRadarComplete && !hasHelipad && canBuildHelipad) {
        desired = 'helipad';
        reason = 'doomsday_gunship_pad';
      } else if (wantExtraFactory) {
        desired = 'factory';
        reason = 'doomsday_scale_factory';
      } else if (hasRadarComplete && samCount < Math.max(1, effMaxSam)) {
        desired = 'sam';
        reason = 'counter_air';
      } else if (hasFactory && hasRadarComplete && canBuildArtillery && artilleryCount < Math.min(2, effMaxArtillery)) {
        desired = 'artillery';
        reason = 'counter_battery_artillery';
      } else if (hasRadarComplete && empCount < 1) {
        desired = 'emptower';
        reason = 'counter_swarm_emp';
      } else if (turretCount < Math.min(2, effMaxTurrets)) {
        desired = 'turret';
        reason = 'base_defense';
      } else if (canBuildExpansionSmelter()) {
        desired = 'extractor';
        reason = 'rate_alloy_expand';
      } else if (refCount < desiredRefineries && !preferUpgradeRefinery) {
        desired = 'refinery';
        reason = 'economy_scale';
      } else if (hasTechComplete && obeliskCount < effMaxObelisks) {
        desired = 'obelisk';
        reason = 'heavy_defense';
      }
      return { desired, reason };
    }
  }

  private _expandProduction(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      myBuildings,
      perceptionSnap,
      brainState,
      ts,
      rates,
      factionId,
      chitin,
      easy,
      time,
      factoryCount,
      hasFactory,
      hasRadar,
      hasTech,
      hasLaunchpad,
      hasHelipad,
      refCount,
      extractorCount,
      pylonCount,
      totalWalls,
      turretCount,
      isAtk,
      isDef,
      desiredRefineries,
      effMaxWalls,
      effMaxTurrets,
      preferUpgradeRefinery,
      keepRefineryPlan,
      uncoveredScrap,
      canBuildExpansionSmelter,
      outGeoVent,
      canBuildHelipad,
      opener,
      earlyWallTarget,
      hasRustbornBootleg,
      fastEconomy,
      matureEconomy,
      wantSecondFactory,
      wantExtraFactory,
    } = input;
    let desired: string | null = null;
    let reason = 'macro';
    if (
      !easy &&
      (keepRefineryPlan || (!brainState?.shouldDefend && !perceptionSnap?.underAttack)) &&
      this.sim?.gameMode !== 'siege_protocol' &&
      hasFactory &&
      refCount < Math.min(2, desiredRefineries) &&
      !preferUpgradeRefinery &&
      (this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair')
    ) {
      return { desired: 'refinery', reason: 'early_second_refinery' };
    }
    if (fastEconomy && !hasRadar && wantSecondFactory && this._hasBuilding(myBuildings, 'factory', true)) {
      return { desired: 'factory', reason: 'scale_second_factory' };
    }
    if (
      !isDef &&
      effMaxWalls > 0 &&
      totalWalls < Math.min(earlyWallTarget, effMaxWalls) &&
      (ts.credits ?? 0) >= this._getEffectiveCost(BUILDINGS.wall).credits
    ) {
      return { desired: 'wall', reason: 'early_perimeter_wall' };
    }
    if (turretCount < Math.min(1, effMaxTurrets) && !easy) {
      return { desired: 'turret', reason: 'early_base_defense' };
    }
    if (!hasRadar && (!easy || time > 210)) {
      return { desired: 'radar', reason: 'unlock_t2' };
    }
    if (
      !easy &&
      this.allowTech &&
      hasFactory &&
      hasRadar &&
      !hasLaunchpad &&
      (factionId === 'aurelia' || opener === 'tech_boom') &&
      this.sim?.hasPrereqs?.(this.team, BUILDINGS.launchpad.prereq)
    ) {
      return {
        desired: 'launchpad',
        reason: factionId === 'aurelia' ? 'aurelia_orbital_dominance' : 'tech_boom_launchpad',
      };
    }
    if (
      !easy &&
      !isDef &&
      refCount < Math.min(isAtk || opener === 'fast_expand' || chitin ? 3 : 2, desiredRefineries) &&
      !preferUpgradeRefinery &&
      (rates.vtxPerMin < rates.targetVtxPerMin || brainState?.shouldExpand || isAtk || opener === 'fast_expand')
    ) {
      return { desired: 'refinery', reason: 'rate_vtx_expand' };
    }
    if (wantSecondFactory) {
      return { desired: 'factory', reason: 'scale_second_factory' };
    }
    if (matureEconomy && this.allowTech && !hasTech && time >= 240) {
      return { desired: 'tech', reason: 'unlock_heavy_vehicles' };
    }
    if (matureEconomy && hasTech && !hasHelipad && canBuildHelipad) {
      return { desired: 'helipad', reason: 'air_production' };
    }
    if (turretCount < Math.min(2, effMaxTurrets) && !easy) {
      return { desired: 'turret', reason: 'early_base_defense' };
    }
    if ((outGeoVent || hasRustbornBootleg) && pylonCount < 2 && (ts.credits ?? 0) >= 360 && (ts.alloy ?? 0) >= 60) {
      return { desired: 'relay_pylon', reason: outGeoVent ? 'reach_geovent' : 'rustborn_bootleg_siphon' };
    }
    if (
      !easy &&
      !isAtk &&
      hasRadar &&
      (factionId === 'glassbone' || factionId === 'chitin' || opener === 'fast_expand') &&
      pylonCount < (factionId === 'glassbone' ? 3 : 2) &&
      time >= 95 &&
      this.sim?.hasPrereqs?.(this.team, BUILDINGS.relay_pylon.prereq)
    ) {
      desired = 'relay_pylon';
      reason =
        factionId === 'glassbone'
          ? 'harmonic_lattice_node'
          : factionId === 'chitin'
            ? 'mycelial_basin_spire'
            : 'fast_expand_pylon';

      return { desired, reason };
    }
    if (
      (extractorCount < 1 &&
        rates.alloyPerMin < rates.targetAlloyPerMin &&
        this.sim?.hasPrereqs?.(this.team, BUILDINGS.extractor.prereq)) ||
      ((rates.alloyPerMin < rates.targetAlloyPerMin ||
        brainState?.shouldExpand ||
        uncoveredScrap.length >= 2 ||
        isAtk) &&
        canBuildExpansionSmelter())
    ) {
      return { desired: 'extractor', reason: extractorCount < 1 ? 'rate_alloy_initial' : 'rate_alloy_expand' };
    }
    if (wantExtraFactory) {
      return { desired: 'factory', reason: factoryCount === 1 ? 'scale_second_factory' : 'scale_third_factory' };
    }
  }

  private _fortifyPerimeter(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      brainState,
      counters,
      ts,
      factionId,
      chitin,
      easy,
      time,
      obs,
      hasFactory,
      hasRadar,
      hasRepairBay,
      hasTech,
      hasHelipad,
      refCount,
      wallCount,
      wallGateCount,
      wallTurretCount,
      totalWalls,
      turretCount,
      samCount,
      hiveCount,
      empCount,
      artilleryCount,
      siegeCtx,
      isAtk,
      isDef,
      desiredRefineries,
      desiredHives,
      effMaxWalls,
      effMaxWallTurrets,
      effMaxTurrets,
      effMaxSam,
      effMaxArtillery,
      canWallGate,
      canWallTurret,
      preferUpgradeRefinery,
      crisisAlert,
      canBuildHelipad,
      canBuildArtillery,
      opener,
      earlyAirAffinity,
      wantSecondDroidBay,
    } = input;

    if (chitin && wantSecondDroidBay) {
      return { desired: 'droidbay', reason: 'chitin_scale_droidbay' };
    }
    if (
      this.allowTech &&
      hasFactory &&
      hasRadar &&
      !hasTech &&
      (brainState?.shouldTech || opener === 'tech_boom' || opener === 'air_striker')
    ) {
      return { desired: 'tech', reason: 'brain_priority_tech' };
    }
    if (
      !crisisAlert &&
      effMaxWalls > 0 &&
      (isDef
        ? wallCount < 16 || (siegeCtx?.breachPhase !== 'intact' && wallCount < 22)
        : totalWalls < Math.min(12, effMaxWalls)) &&
      totalWalls < effMaxWalls &&
      (ts.credits ?? 0) >= this._getEffectiveCost(BUILDINGS.wall).credits
    ) {
      return { desired: 'wall', reason: 'perimeter_wall' };
    }
    if (!crisisAlert && effMaxWalls > 0 && wallCount >= 4 && wallGateCount < (isDef ? 2 : 1) && canWallGate()) {
      return { desired: 'wallgate', reason: 'perimeter_gate' };
    }
    if (
      !crisisAlert &&
      effMaxWallTurrets > 0 &&
      wallCount >= 2 &&
      wallTurretCount < Math.min(isDef ? 5 : 3, effMaxWallTurrets) &&
      canWallTurret()
    ) {
      return { desired: 'wallturret', reason: 'wall_bastion' };
    }
    if (turretCount < Math.min(2, effMaxTurrets)) {
      return { desired: 'turret', reason: 'base_defense' };
    }
    if (refCount < desiredRefineries && !preferUpgradeRefinery) {
      return { desired: 'refinery', reason: 'economy_scale' };
    }
    if (
      hasFactory &&
      hasRadar &&
      !hasHelipad &&
      !easy &&
      canBuildHelipad &&
      (earlyAirAffinity || isAtk || isDef || time > 130)
    ) {
      return { desired: 'helipad', reason: 'air_production' };
    }
    if (hasFactory && hasRadar && !easy && chitin && hiveCount < Math.min(2, desiredHives)) {
      return { desired: 'hive', reason: 'chitin_hive_defense' };
    }
    if (
      hasFactory &&
      hasRadar &&
      !easy &&
      canBuildArtillery &&
      artilleryCount < Math.min(2, effMaxArtillery) &&
      ((obs.siege || 0) > 0 ||
        (obs.heavy || 0) >= 3 ||
        isDef ||
        opener === 'fortress' ||
        factionId === 'ironbloom' ||
        factionId === 'rustborn' ||
        time > 175)
    ) {
      return { desired: 'artillery', reason: 'counter_battery_artillery' };
    }
    if (hasRadar && (counters.air > 0 || (isDef && !easy && time > 160)) && samCount < effMaxSam) {
      return { desired: 'sam', reason: 'counter_air' };
    }
    if (
      hasRadar &&
      empCount < (isDef && !easy ? 2 : 1) &&
      !easy &&
      !isAtk &&
      ((obs.swarm || 0) > 0 || counters.air >= 2 || time > 220 || isDef)
    ) {
      return { desired: 'emptower', reason: 'counter_swarm_emp' };
    }
    if (!hasRepairBay && hasFactory && (easy ? time > 420 : true)) {
      return { desired: 'repairbay', reason: 'repair_sustain' };
    }
  }

  private _unlockTechnology(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      brainState,
      ts,
      factionId,
      easy,
      time,
      obs,
      hasFactory,
      hasRadar,
      hasTech,
      hasHelipad,
      hasAegis,
      wallCount,
      wallGateCount,
      wallTurretCount,
      totalWalls,
      hiveCount,
      artilleryCount,
      aegisCount,
      sleeperCount,
      isAtk,
      isDef,
      desiredHives,
      effMaxWalls,
      effMaxWallTurrets,
      effMaxArtillery,
      effMaxSleepers,
      personality,
      canWallGate,
      canWallTurret,
      crisisAlert,
      canBuildAegis,
      canBuildSleeper,
      canBuildHelipad,
      canBuildArtillery,
      opener,
      wantSecondDroidBay,
      wantSecondHelipad,
      prepareSiege,
    } = input;

    if (this.allowTech && hasFactory && hasRadar && !hasTech) {
      return { desired: 'tech', reason: 'tier3_tech' };
    }
    if (
      canBuildAegis &&
      (isDef || factionId === 'aurelia' || factionId === 'glassbone' || opener === 'fortress') &&
      this.allowTech &&
      hasTech &&
      (!hasAegis || (aegisCount < 2 && time > 360 && (ts.credits ?? 0) >= 3200 && (ts.alloy ?? 0) >= 950)) &&
      !easy
    ) {
      return { desired: 'aegis_dome', reason: 'shield_dome' };
    }
    if (hasFactory && hasRadar && !hasHelipad && !easy && canBuildHelipad) {
      return { desired: 'helipad', reason: 'air_production' };
    }
    if (wantSecondDroidBay) {
      return { desired: 'droidbay', reason: 'scale_second_droidbay' };
    }
    if (wantSecondHelipad) {
      return { desired: 'helipad', reason: 'scale_second_helipad' };
    }
    if (prepareSiege) {
      return { desired: 'superweapon', reason: 'counter_fortress' };
    }
    if (
      canBuildSleeper &&
      hasRadar &&
      !easy &&
      effMaxSleepers > 0 &&
      sleeperCount < effMaxSleepers &&
      this.sim?.hasPrereqs?.(this.team, BUILDINGS.sleeper.prereq)
    ) {
      return { desired: 'sleeper', reason: 'ambush_defense' };
    }
    if (
      !crisisAlert &&
      effMaxWalls > 0 &&
      !isDef &&
      totalWalls < effMaxWalls &&
      (ts.credits ?? 0) >= this._getEffectiveCost(BUILDINGS.wall).credits
    ) {
      return { desired: 'wall', reason: 'perimeter_wall_ext' };
    }
    if (!crisisAlert && effMaxWalls > 0 && wallCount >= 12 && wallGateCount < 2 && canWallGate()) {
      return { desired: 'wallgate', reason: 'perimeter_gate_ext' };
    }
    if (
      !crisisAlert &&
      effMaxWallTurrets > 0 &&
      wallCount >= 2 &&
      wallTurretCount < effMaxWallTurrets &&
      canWallTurret()
    ) {
      return { desired: 'wallturret', reason: 'wall_bastion_ext' };
    }
    if (hasFactory && hasRadar && hiveCount < Math.min(2, desiredHives) && !easy) {
      return { desired: 'hive', reason: 'hive_defense' };
    }
    if (
      canBuildAegis &&
      !isAtk &&
      this.allowTech &&
      hasTech &&
      !hasAegis &&
      !easy &&
      (personality === 'turtle' || brainState?.shouldDefend || factionId === 'aurelia' || time > 340)
    ) {
      return { desired: 'aegis_dome', reason: 'shield_dome' };
    }
    if (
      hasFactory &&
      hasRadar &&
      !easy &&
      canBuildArtillery &&
      artilleryCount < effMaxArtillery &&
      ((obs.siege || 0) >= 2 || (obs.heavy || 0) >= 5 || isDef || time > 260)
    ) {
      return { desired: 'artillery', reason: 'counter_battery_artillery_ext' };
    }
  }

  private _finishBase(input: Extract<ReturnType<AIEconomicSolver['_productionGoals']>, object>) {
    const {
      brainState,
      ts,
      easy,
      time,
      hasFactory,
      hasRadar,
      hasTech,
      hasLaunchpad,
      hasSuperweapon,
      hasWonder,
      pylonCount,
      turretCount,
      samCount,
      obeliskCount,
      siegeRole,
      isAtk,
      effMaxTurrets,
      effMaxSam,
      effMaxObelisks,
      personality,
      crisisAlert,
      maxPylons,
      opener,
      contestWithWonder,
    } = input;

    if (this.allowTech && hasTech && obeliskCount < effMaxObelisks) {
      return { desired: 'obelisk', reason: 'heavy_defense' };
    }
    if (
      this.allowTech &&
      hasRadar &&
      hasFactory &&
      !hasLaunchpad &&
      !easy &&
      (hasTech || time > 220) &&
      this.sim?.hasPrereqs?.(this.team, BUILDINGS.launchpad.prereq)
    ) {
      return { desired: 'launchpad', reason: 'orbital_launchpad' };
    }
    if (turretCount < effMaxTurrets) {
      return { desired: 'turret', reason: 'extra_turret' };
    }
    if (hasRadar && samCount < effMaxSam) {
      return { desired: 'sam', reason: 'extra_sam' };
    }
    if (
      contestWithWonder ||
      (!brainState?.deferWonder &&
        !siegeRole &&
        !crisisAlert &&
        this.allowTech &&
        hasTech &&
        !hasWonder &&
        this.sim.mutators?.wonders !== false &&
        !easy &&
        (brainState?.topGoal === 'advanceWonder' ||
          ((personality === 'turtle' || personality === 'boom' || opener === 'fortress' || opener === 'tech_boom') &&
            time > 380 &&
            (ts.credits ?? 0) >= 3400 &&
            (ts.alloy ?? 0) >= 1050)))
    ) {
      return { desired: 'wonder', reason: 'wonder_finisher' };
    }
    if (
      this.allowTech &&
      hasTech &&
      !hasSuperweapon &&
      !easy &&
      (isAtk ? time >= 220 : brainState?.topGoal === 'buildSuperweapon' || time > 340)
    ) {
      return { desired: 'superweapon', reason: 'superweapon_finisher' };
    }
    if (
      !easy &&
      pylonCount < maxPylons &&
      time > 240 &&
      this.sim?.hasPrereqs?.(this.team, BUILDINGS.relay_pylon.prereq)
    ) {
      return { desired: 'relay_pylon', reason: 'territory_expand' };
    }
  }

  // -------------------------------------------------------------------------
  // Research Queue Solver
  // -------------------------------------------------------------------------

  chooseNextResearch(
    teamState: AITeamState | null | undefined,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    brainState: AIBrainState | null = null,
    counters?: CounterPlan
  ): string | null {
    this._savingForResearch = null;
    const ts = teamState || this.sim?.teams?.[this.team];
    if (!ts || !ts.queues?.research || ts.queues.research.length > 0) return null;
    if (!this.allowTech && this.difficulty === 'easy' && (this.sim?.time || 0) < 180) return null;
    const choice = planResearch(
      this.sim,
      this.team,
      ts,
      myBuildings,
      myUnits,
      brainState,
      this.allowTech,
      this._savingForYard || this._savingForBuilding,
      counters
    );
    if (!choice) return null;
    if (choice.ready) return choice.id;
    this._savingForResearch = { id: choice.id, credits: choice.credits, alloy: choice.alloy };
    return null;
  }

  // -------------------------------------------------------------------------
  // Counter-Unit Composition Matrix
  // -------------------------------------------------------------------------

  chooseNextUnit(
    category: 'vehicle' | 'helipad' | 'droid' | string,
    teamState: AITeamState | null | undefined,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    brainState: AIBrainState | null = null,
    counters = assessCounters(this.sim, this.team, perceptionSnap, brainState, this.usesCounters, myBuildings)
  ): string | null {
    const unitRoster = this._unitRoster(
      category,
      teamState,
      myBuildings,
      myUnits,
      perceptionSnap,
      brainState,
      counters
    );

    if (!unitRoster) return null;

    const trainingBudget = this._trainingBudget(unitRoster);

    if (typeof trainingBudget === 'string') return trainingBudget;

    const frontlineDemand = this._frontlineDemand(trainingBudget);

    const trainingPriorities = this._trainingPriorities(frontlineDemand);

    if (!trainingPriorities) return null;

    if (typeof trainingPriorities === 'string') return trainingPriorities;

    const lanes = { helipad: this._aircraft, vehicle: this._vehicle, droid: this._infantry };
    if (category !== 'helipad' && category !== 'vehicle' && category !== 'droid') return null;
    return lanes[category].call(this, trainingPriorities);
  }

  private _unitRoster(
    category: 'vehicle' | 'helipad' | 'droid' | string,
    teamState: AITeamState | null | undefined,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    brainState: AIBrainState | null = null,
    counters = assessCounters(this.sim, this.team, perceptionSnap, brainState, this.usesCounters, myBuildings)
  ) {
    const ts = teamState || this.sim?.teams?.[this.team];
    if (!ts) return null;
    const factionId = ts.faction || ts.factionId || 'ironbloom';
    const glassbone = factionId === 'glassbone';
    const chitin = factionId === 'chitin';
    const aurelia = factionId === 'aurelia';
    const rustborn = factionId === 'rustborn';
    const easy = this.difficulty === 'easy';
    const time = this.sim?.time || 0;
    const scale = this.waveScale;
    const waterFrac = this._getWaterFraction();
    const hoverMap = waterFrac >= 0.04;

    const counts: Record<string, number> = {};
    let combatCount = 0;
    let armedVehicles = 0;
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      const t = u.type;
      const def = UNITS[t];
      if (
        u.hp > 0 &&
        !u.isDecoy &&
        !u.garrisonedIn &&
        u.hasRelicId == null &&
        def?.category === 'vehicle' &&
        !def.flying &&
        !def.isTowRig &&
        def.weapon &&
        !def.weapon.airOnly
      )
        armedVehicles++;
      counts[t] = (counts[t] || 0) + 1;
      if (countsTowardCombatLimit(t)) combatCount++;
    }
    const harvCount = counts.harvester || 0;
    let queuedCombatCount = 0;
    for (const qLane of [ts.queues?.vehicle, ts.queues?.droid]) {
      if (!Array.isArray(qLane)) continue;
      for (let qi = 0; qi < qLane.length; qi++) {
        const q = qLane[qi];
        if (!q || !q.type) continue;
        counts[q.type] = (counts[q.type] || 0) + 1;
        if (countsTowardCombatLimit(q.type)) queuedCombatCount++;
      }
    }

    const trainerOnline = (type: string) =>
      myBuildings.some(
        (b) => b.type === type && b.hp > 0 && !b.poweredOff && !b.packing && (b.buildProgress ?? 1) >= 1
      );
    const hasFactory = trainerOnline('factory');
    const hasDroidBay = trainerOnline('droidbay');
    const hasRadar = this._hasBuilding(myBuildings, 'radar', true);
    const hasHelipad = trainerOnline('helipad');
    const rigGoal = hasRadar && hasFactory ? desiredRepairRigs(myUnits) : 0;
    const needsRig = (counts.logistics ?? 0) < rigGoal;
    const hasTech = this._hasBuilding(myBuildings, 'tech', true);
    const hasRepairBay = this._hasBuilding(myBuildings, 'repairbay', true);

    const siegeCtx = perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team);
    const siegeRole = siegeCtx?.role ?? null;
    const isAtk = siegeRole === 'attacker';
    const isDef = siegeRole === 'defender';
    const dd = perceptionSnap?.doomsdayIntel;
    const doomsdayActive = Boolean(dd?.active || this.sim?.gameMode === 'superweapon_race');
    const doomsdayStalemate = Boolean(
      doomsdayActive &&
      ((dd?.knownEnemyShieldDomes?.length || 0) > 0 ||
        (dd?.knownEnemySuperweapons?.length || 0) > 0 ||
        (dd?.knownEnemyWonders?.length || 0) > 0 ||
        dd?.enemies?.some((e) => e.cannonCount > 0 || e.wonderStage > 0))
    );

    const advanced = this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair';
    const workforce = planWorkforce(
      ts,
      myBuildings,
      counts.harvester || 0,
      counts.salvager || 0,
      this._getActiveScrapFields(perceptionSnap).length,
      this.difficulty,
      this.targetHarvesters,
      siegeRole
    );
    const defendingEmptyBase = Boolean(brainState?.shouldDefend && combatCount < 3);
    const needHarvUrgent = hasFactory && workforce.next === 'harvester' && workforce.replace && !defendingEmptyBase;
    const yards = capacityPlan(this.sim, myBuildings, myUnits, ts);
    const effectiveMaxCombat = Math.min(
      yards.mature ? Infinity : this.maxCombatUnits,
      openingCombatLimit(this.difficulty, time)
    );
    const atCombatLimit = combatCount + queuedCombatCount >= effectiveMaxCombat;

    const popUsage = typeof this.sim?.getPopUsage === 'function' ? this.sim.getPopUsage(this.team) : null;
    const popUsedTotal = popUsage ? (popUsage.used || 0) + (popUsage.queued || 0) : 0;
    const fallbackPopCap = YARD_TIERS?.[4]?.popCap ?? 280;
    const popCap = popUsage ? (popUsage.cap ?? fallbackPopCap) : fallbackPopCap;
    const isPopCapped = Boolean(popUsage && popUsedTotal >= popCap);

    const nom = perceptionSnap?.nomadicIntel;
    const nomadicActive = Boolean(nom?.active || this.sim?.gameMode === 'nomadic_mcv');
    if (nomadicActive && (brainState?.migrationPhase === 'preparing' || brainState?.migrationPhase === 'packing')) {
      return null;
    }

    const { homeWonder } = counters;
    const hireSapper =
      !isPopCapped &&
      !workforce.replace &&
      !counters.finalVault &&
      !counters.assaultSeconds &&
      needsWonderSapper(this.team, homeWonder, myUnits, myBuildings, ts.queues?.droid);
    if (
      atCombatLimit &&
      (category !== 'vehicle' || !hasFactory || (!workforce.next && !needsRig && armedVehicles < 12)) &&
      !(category === 'droid' && hireSapper)
    )
      return null;
    return {
      category,
      myBuildings,
      myUnits,
      perceptionSnap,
      brainState,
      counters,
      ts,
      factionId,
      glassbone,
      chitin,
      aurelia,
      rustborn,
      easy,
      time,
      scale,
      hoverMap,
      counts,
      combatCount,
      armedVehicles,
      harvCount,
      queuedCombatCount,
      hasFactory,
      hasDroidBay,
      hasRadar,
      hasHelipad,
      rigGoal,
      needsRig,
      hasTech,
      hasRepairBay,
      siegeCtx,
      siegeRole,
      isAtk,
      isDef,
      doomsdayActive,
      doomsdayStalemate,
      advanced,
      workforce,
      defendingEmptyBase,
      needHarvUrgent,
      yards,
      atCombatLimit,
      popUsage,
      popUsedTotal,
      popCap,
      isPopCapped,
      nom,
      nomadicActive,
      homeWonder,
      hireSapper,
    };
  }

  private _trainingBudget(input: Extract<ReturnType<AIEconomicSolver['_unitRoster']>, object>) {
    const {
      category,
      myBuildings,
      myUnits,
      perceptionSnap,
      brainState,
      counters,
      ts,
      easy,
      counts,
      combatCount,
      harvCount,
      queuedCombatCount,
      hasFactory,
      hasRepairBay,
      siegeCtx,
      isDef,
      doomsdayActive,
      advanced,
      workforce,
      defendingEmptyBase,
      yards,
      homeWonder,
      hireSapper,
    } = input;
    const activeSaving = this._savingForYard || this._savingForBuilding || this._savingForResearch;
    const savingWorker = Boolean(
      workforce.next && activeSaving?.type === workforce.next && (workforce.replace || !defendingEmptyBase)
    );
    const refCountForSave = this._countBuildings(myBuildings, 'refinery');
    const savingRefinery =
      activeSaving?.type === 'refinery' &&
      (refCountForSave === 0 ||
        harvCount === 0 ||
        (!easy &&
          refCountForSave < 2 &&
          (combatCount >= 3 || (advanced && !perceptionSnap?.underAttack && !brainState?.shouldDefend))));
    const savingUpgrade = Boolean(activeSaving?.tier);
    const response = activeSaving?.response;
    const firstSmelter =
      advanced &&
      activeSaving?.type === 'extractor' &&
      !this._hasBuilding(myBuildings, 'extractor') &&
      (combatCount + queuedCombatCount >= 2 || !brainState?.shouldDefend);
    const savingFactory = activeSaving?.type === 'factory';
    const nearBuildingGoal =
      this._savingForBuilding && (ts.credits || 0) >= (this._savingForBuilding.credits || 0) * 0.5 && combatCount >= 2;
    const minSaveDefenders = this.minEarlyDefenders;
    const baseTakingHeavyDamage = myBuildings.some(
      (b) => (b.buildProgress ?? 1) >= 1 && !BUILDINGS[b.type]?.isWall && b.hp < b.maxHp * 0.75
    );
    const savingDoomsdayTech =
      doomsdayActive &&
      !easy &&
      !baseTakingHeavyDamage &&
      (activeSaving?.type === 'radar' ||
        activeSaving?.type === 'launchpad' ||
        activeSaving?.type === 'tech' ||
        activeSaving?.type === 'aegis_dome') &&
      combatCount >= Math.max(4, minSaveDefenders);
    const savingRadar = activeSaving?.type === 'radar' && hasFactory && !baseTakingHeavyDamage && combatCount >= 3;
    const savingProduction =
      advanced &&
      this.sim.gameMode === 'skirmish' &&
      !defendingEmptyBase &&
      combatCount >= 2 &&
      (activeSaving?.type === 'radar' || activeSaving?.type === 'tech' || activeSaving?.type === 'helipad');
    const isSavingTarget =
      activeSaving &&
      (savingUpgrade ||
        response ||
        firstSmelter ||
        savingWorker ||
        savingProduction ||
        savingRefinery ||
        savingDoomsdayTech ||
        savingRadar ||
        (savingFactory &&
          (combatCount >= 2 ||
            this._preFactoryDroidsQueued >= 4 ||
            (!baseTakingHeavyDamage && combatCount >= 1 && (ts.credits || 0) >= (activeSaving.credits || 0) * 0.65))) ||
        nearBuildingGoal ||
        (!brainState?.shouldDefend && combatCount >= minSaveDefenders));

    const easyReserve = easy ? 400 : 0;
    const hasDamagedCitadel = isDef && myBuildings.some((b) => b && b.hp < b.maxHp * 0.9);
    const defenderAlloyReserve =
      isDef &&
      !easy &&
      hasRepairBay &&
      (hasDamagedCitadel || Boolean(perceptionSnap?.underAttack) || siegeCtx?.breachPhase !== 'intact')
        ? 140
        : 0;
    const crisisStage = brainState?.crisisStage ?? 'none';
    const crisisMobilizing =
      !easy &&
      (crisisStage === 'mobilize' ||
        crisisStage === 'desperation' ||
        counters.assaultSeconds > 0 ||
        Boolean(brainState?.allInPush));
    const crisisDesperation = !easy && crisisStage === 'desperation';
    const crisisAlert = !easy && crisisStage === 'alert';
    // Reserve room across all three production lanes, including simultaneous
    // droid and aircraft orders. Recovery and imminent attacks take precedence.
    const canExpand =
      !isDef &&
      !crisisMobilizing &&
      hasFactory &&
      !workforce.replace &&
      !defendingEmptyBase &&
      canDivertForExpansion(counters, perceptionSnap?.underAttack) &&
      !vitrixRecovery(this.sim, this.team, myBuildings, myUnits);
    const expand = yards.expand && canExpand;
    const populationReserve = expand ? UNITS.mcv.popCost : 0;
    if (expand && category === 'vehicle' && this.sim.canQueueProduction?.(this.team, 'vehicle', 'mcv')) return 'mcv';
    const suppressAlloyReserve =
      !response && Boolean((brainState?.shouldDefend && !savingProduction && !savingUpgrade) || crisisMobilizing);
    const creditReserve =
      isSavingTarget && activeSaving && (!crisisMobilizing || activeSaving.type === 'power' || response)
        ? activeSaving.credits || 0
        : 0;
    // Keep enough metal for a short stretch of welding between deliveries.
    // Never delay an emergency tower, a replacement worker or the Sapper itself.
    const repairStock =
      homeWonder && !hireSapper && counts.engineer && (homeWonder.buildProgress ?? 1) >= 1
        ? Math.max(0, Math.min(homeWonder.maxHp - homeWonder.hp, REPAIR_CONFIG.wonderSapperRate * 15)) *
          REPAIR_CONFIG.wonderAlloyPerHp
        : 0;
    const alloyReserve = Math.max(activeSaving && !suppressAlloyReserve ? activeSaving.alloy || 0 : 0, repairStock);
    const availCredits = Math.max(0, (ts.credits || 0) - Math.max(easyReserve, creditReserve));
    const availAlloy = Math.max(0, (ts.alloy || 0) - Math.max(alloyReserve, defenderAlloyReserve));

    return {
      ...input,
      activeSaving,
      savingWorker,
      baseTakingHeavyDamage,
      defenderAlloyReserve,
      crisisMobilizing,
      crisisDesperation,
      crisisAlert,
      canExpand,
      populationReserve,
      creditReserve,
      alloyReserve,
      availCredits,
      availAlloy,
    };
  }

  private _frontlineDemand(input: Extract<ReturnType<AIEconomicSolver['_trainingBudget']>, object>) {
    const {
      category,
      myBuildings,
      myUnits,
      perceptionSnap,
      brainState,
      counters,
      ts,
      factionId,
      glassbone,
      aurelia,
      easy,
      scale,
      hoverMap,
      counts,
      combatCount,
      harvCount,
      queuedCombatCount,
      hasFactory,
      hasDroidBay,
      hasRadar,
      hasHelipad,
      hasTech,
      siegeRole,
      isAtk,
      isDef,
      doomsdayStalemate,
      advanced,
      workforce,
      popUsedTotal,
      popCap,
      hireSapper,
      activeSaving,
      crisisMobilizing,
      creditReserve,
      alloyReserve,
      availCredits,
    } = input;
    const obs = counters.pressure;
    let knownCitadelWalls = 0;
    let knownCitadelDefenses = 0;
    if (isAtk && perceptionSnap?.knownEnemyBuildings) {
      for (const eb of perceptionSnap.knownEnemyBuildings.values()) {
        if (!eb) continue;
        if (eb.type === 'wall' || eb.type === 'wallgate' || eb.type === 'wallturret') knownCitadelWalls++;
        if (
          eb.isDefense ||
          eb.type === 'obelisk' ||
          eb.type === 'artillery' ||
          eb.type === 'aegis_dome' ||
          eb.type === 'emptower' ||
          eb.type === 'turret' ||
          eb.type === 'wallturret' ||
          eb.type === 'sam' ||
          eb.type === 'hive'
        ) {
          knownCitadelDefenses++;
        }
      }
    }
    const queueCategory = category === 'helipad' ? 'vehicle' : category;
    const armyScale = Math.max(1.0, this.maxCombatUnits / 36);
    const capScale = Math.max(scale, armyScale);
    const siegePressure = obs.siege || 0;
    const opener = brainState?.opener || 'balanced';
    const airAffinity =
      isAtk || isDef || doomsdayStalemate || aurelia || glassbone || hoverMap || opener === 'air_striker';
    const rawAirCap = easy
      ? 2
      : Math.max(3, Math.round((airAffinity ? 5.5 : 4.5) * Math.max(scale, armyScale * 0.85))) +
        (siegePressure > 0 ? Math.min(3, Math.ceil(siegePressure * 0.75)) : 0);
    const airCap = Math.min(rawAirCap, Math.max(3, Math.floor(this.maxCombatUnits * 0.25)));
    const fighters = counts.interceptor ?? 0;
    const canArrive = reinforcementWindow(counters, ts, myBuildings, this.sim.strategy);
    const lastFlight = canArrive && canArrive(UNITS.tank) < 0 && canArrive(UNITS.gunship) >= 0;
    const contestedAirspace =
      !lastFlight && counters.antiAir >= 3 && (counters.assaultSeconds > 0 || siegePressure >= 2);
    const canAddGunship = hasHelipad && !contestedAirspace && (counts.gunship ?? 0) + fighters < airCap;
    const patrolSize = hasHelipad
      ? Math.min(advanced ? 10 : 4, Math.ceil(counters.air * (counters.defense.air >= 3 ? 0.75 : 0.5)))
      : 0;
    const armySize = combatCount + queuedCombatCount;
    const reinforceClock = counters.assaultSeconds > 0;
    const localEmergency = counters.defense.air >= 1 || counters.raids;
    const crewCost = hireSapper && this._getEffectiveCost(resolveUnitDef('engineer', factionId));
    const fundCrew = crewCost && canFundSoon(ts, crewCost.credits, crewCost.alloy);
    const buildArmy =
      !fundCrew &&
      (advanced || (this.difficulty === 'normal' && (hasRadar || localEmergency || reinforceClock))) &&
      hasFactory &&
      !siegeRole &&
      this.sim.gameMode !== 'siege_protocol' &&
      ((!crisisMobilizing && !((brainState?.shouldDefend || perceptionSnap?.underAttack) && armySize < 3)) ||
        reinforceClock ||
        localEmergency ||
        !!counters.hold);
    const lastWave = reinforceClock && counters.assaultSeconds <= 60;
    // A dry economy cannot justify holding a countdown wave for an expensive
    // order. Count current output and the next likely worker delivery.
    const income = Math.max(ts.vtxProcessRate || 0, harvCount * 6) + (ts.vtxRelayIncome || 0);
    const fundedCredits = reinforceClock
      ? availCredits + (lastWave ? 0 : 20 * income)
      : income
        ? Infinity
        : availCredits;
    const armyOrder = buildArmy
      ? nextCombatPurchase({
          counts,
          size: (armySize + 1) * (advanced ? 1 : 0.75),
          faction: factionId,
          counters,
          canArrive,
          droidBay: hasDroidBay,
          recoverCore:
            advanced &&
            !crisisMobilizing &&
            !workforce.priority &&
            !activeSaving &&
            canSupportHeist(counters, brainState, ts, myBuildings, myUnits),
          radar: hasRadar,
          tech: hasTech && this.allowTech,
          canAddGunship,
          patrolSize,
          population: popCap - popUsedTotal,
          credits: Math.max(availCredits, Math.min(fundedCredits, (ts.storageCap ?? Infinity) - creditReserve)),
          alloy:
            Math.min(
              ts.alloyStorageCap ?? Infinity,
              (ts.alloy || 0) + (ts.alloyIncome || 0) * (lastWave ? 0 : reinforceClock ? 10 : 20)
            ) - alloyReserve,
          cost: (def) => this._getEffectiveCost(def),
        })
      : null;
    return {
      ...input,
      obs,
      knownCitadelWalls,
      knownCitadelDefenses,
      queueCategory,
      armyScale,
      capScale,
      siegePressure,
      opener,
      fighters,
      canArrive,
      canAddGunship,
      patrolSize,
      armySize,
      reinforceClock,
      localEmergency,
      crewCost,
      fundCrew,
      buildArmy,
      armyOrder,
    };
  }

  private _trainingPriorities(input: Extract<ReturnType<AIEconomicSolver['_frontlineDemand']>, object>) {
    const {
      category,
      perceptionSnap,
      brainState,
      counters,
      ts,
      factionId,
      counts,
      combatCount,
      armedVehicles,
      hasFactory,
      hasDroidBay,
      rigGoal,
      needsRig,
      hasTech,
      workforce,
      defendingEmptyBase,
      atCombatLimit,
      popUsage,
      popUsedTotal,
      popCap,
      isPopCapped,
      savingWorker,
      baseTakingHeavyDamage,
      defenderAlloyReserve,
      crisisMobilizing,
      populationReserve,
      creditReserve,
      alloyReserve,
      availCredits,
      availAlloy,
      queueCategory,
      canArrive,
      localEmergency,
      crewCost,
      fundCrew,
      armyOrder,
    } = input;
    // Keep repairing an established column even if old damage remains on a
    // structure. A first air defense, a rescue or a countdown still comes first.
    const hasAirCover = counts.rocket || counts.interceptor || counts.empwalker || counts.swarmer;
    const fieldRepairs = needsRig && rigGoal >= 4 && (!localEmergency || (hasAirCover && !counters.raids));
    const canSupport =
      hasFactory &&
      (needsRig || armedVehicles >= 12) &&
      !fundCrew &&
      !workforce.replace &&
      !crisisMobilizing &&
      !counters.hold &&
      !counters.finalVault &&
      (fieldRepairs || (!localEmergency && !baseTakingHeavyDamage));
    // The flagship costs roughly fourteen tanks. Small columns benefit more
    // from extra armor while there is still population room to field it.
    const roomForArmor = popCap - popUsedTotal >= 14 * (UNITS.tank.popCost ?? 3);
    const command =
      canSupport &&
      !localEmergency &&
      !baseTakingHeavyDamage &&
      hasTech &&
      this.allowTech &&
      armedVehicles >= 12 &&
      (combatCount >= 36 || atCombatLimit || !roomForArmor) &&
      !counts.leviathan &&
      !brainState?.shouldDefend &&
      !perceptionSnap?.underAttack
        ? commandCoreOffer(this.sim, this.team)
        : null;
    const supportPurchase = () => {
      if (!canSupport) return null;
      const population = popCap - popUsedTotal;
      if (
        command &&
        command.coreId != null &&
        !command.ascendance &&
        (!command.popCost || population >= command.popCost)
      ) {
        const price = this._getEffectiveCost(command);
        if (
          canFundSoon(ts, price.credits + creditReserve, price.alloy + Math.max(alloyReserve, defenderAlloyReserve))
        ) {
          return { type: 'leviathan', lane: 'vehicle', population: command.popCost, ...price };
        }
      }
      if (needsRig && population >= (UNITS.logistics.popCost ?? 1)) {
        const price = this._getEffectiveCost(UNITS.logistics);
        // Leave enough Alloy to use the drones after the unit leaves the factory.
        if (
          canFundSoon(
            ts,
            price.credits + creditReserve,
            price.alloy + Math.max(alloyReserve, defenderAlloyReserve) + 30
          )
        )
          return { type: 'logistics', lane: 'vehicle', population: UNITS.logistics.popCost ?? 1, ...price };
      }
      return null;
    };
    // Buy the missing counter before adding another repair link. Once that
    // order is paid, the following Factory slot can go back to logistics.
    const missingCounter =
      armyOrder &&
      !counts[armyOrder.type] &&
      ((armyOrder.type === 'railgun' && counters.pressure.heavy >= 6) ||
        (armyOrder.type === 'siege' && counters.pressure.walls >= 4) ||
        (armyOrder.type === 'skimmer' && (counters.pressure.siege ?? 0) >= 3) ||
        ((armyOrder.type === 'interceptor' || armyOrder.type === 'rocket') && counters.air >= 2));
    const combatPriority =
      fundCrew && crewCost
        ? { type: 'engineer', lane: 'droid', population: UNITS.engineer.popCost ?? 1, ...crewCost }
        : missingCounter
          ? armyOrder
          : (supportPurchase() ?? armyOrder);
    // Cover a first air raid immediately, even if the only other money is
    // reserved for radar or a future SAM. Count paid orders to avoid a rush of rockets.
    if (
      category === 'droid' &&
      !atCombatLimit &&
      hasDroidBay &&
      counters.defense.air >= 2 &&
      !workforce.replace &&
      !hasAirCover &&
      this.sim.canQueueProduction?.(this.team, 'droid', 'rocket')
    )
      return 'rocket';
    const savingForCombat =
      combatPriority && (availCredits < combatPriority.credits || availAlloy < combatPriority.alloy);
    if (savingForCombat && category !== 'vehicle' && (category !== 'droid' || availCredits < combatPriority.credits)) {
      return null;
    }
    const canAffordType = (uType: string, ignoreDefenderBuffer = false): boolean => {
      const uDef = resolveUnitDef(uType, factionId) || UNITS[uType];
      if (!uDef || !isAllowedForFaction(uDef, factionId)) return false;
      const isEconWorker = uType === 'harvester' || uType === 'salvager' || Boolean(uDef.isSalvager);
      if (canArrive && uDef.weapon && canArrive(uDef) < 0 && !localEmergency && !defendingEmptyBase) return false;
      const popCost = uType === 'leviathan' && command ? command.popCost : (uDef.popCost ?? 1);
      if (popCost > 0 && populationReserve && uType !== 'mcv' && popCap - popUsedTotal - popCost < populationReserve)
        return false;
      // Same rule as the sim: without a yard, one MCV may be queued past the cap (it rebuilds the cap).
      const mcvPopExempt = Boolean(this.sim?.isMcvPopCapExempt?.(this.team, uType));
      if (popCost > 0 && !mcvPopExempt && popUsage && popUsedTotal + popCost > popCap) return false;
      if (popCost > 0 && !mcvPopExempt && !isEconWorker && isPopCapped) return false;
      const urgentWorker = uType === workforce.next && (workforce.priority || savingWorker);
      const eff = this._getEffectiveCost(uType === 'leviathan' && command ? command : uDef);
      const effAvailAlloy = ignoreDefenderBuffer ? Math.max(0, (ts.alloy || 0) - alloyReserve) : availAlloy;
      if (uType === 'logistics' && effAvailAlloy < eff.alloy + 30) return false;
      if (!urgentWorker && (availCredits < eff.credits || effAvailAlloy < eff.alloy)) return false;
      if (
        combatPriority &&
        combatPriority.type !== uType &&
        (!isEconWorker || (fundCrew && !urgentWorker)) &&
        !mcvPopExempt
      ) {
        if (
          availCredits - eff.credits < combatPriority.credits ||
          (eff.alloy > 0 && effAvailAlloy - eff.alloy < combatPriority.alloy) ||
          popCap - popUsedTotal - popCost < combatPriority.population
        )
          return false;
      }
      return Boolean(this.sim?.canQueueProduction?.(this.team, queueCategory, uType));
    };

    const enemyGarrisonedCount = (perceptionSnap?.knownGarrisons || []).reduce(
      (sum, g) => sum + (g && !g.destroyed && g.owner >= 0 && g.owner !== this.team && g.occupantCount > 0 ? 1 : 0),
      0
    );

    return { ...input, combatPriority, savingForCombat, canAffordType, enemyGarrisonedCount };
  }

  private _aircraft(input: Extract<ReturnType<AIEconomicSolver['_trainingPriorities']>, object>) {
    const {
      brainState,
      easy,
      counts,
      combatCount,
      hasHelipad,
      hasTech,
      isDef,
      needHarvUrgent,
      crisisMobilizing,
      availCredits,
      availAlloy,
      siegePressure,
      fighters,
      canAddGunship,
      patrolSize,
      combatPriority,
      canAffordType,
    } = input;
    if (!hasHelipad || needHarvUrgent) return null;
    if (combatPriority?.lane === 'helipad' && canAffordType(combatPriority.type, true)) return combatPriority.type;
    if (fighters < patrolSize && canAffordType('interceptor', true)) return 'interceptor';
    // A single late-game shuttle for reinforcing an assault. Keep a credit and alloy reserve for escorts.
    if (
      !easy &&
      !isDef &&
      hasTech &&
      !counts.dropship &&
      (counts.gunship ?? 0) > 0 &&
      !crisisMobilizing &&
      !brainState?.shouldDefend &&
      combatCount >= 12 &&
      (counts.droid ?? 0) + (counts.rocket ?? 0) + (counts.purge ?? 0) >= 6 &&
      availCredits >= 3600 &&
      availAlloy >= 950 &&
      canAffordType('dropship')
    )
      return 'dropship';
    if (canAddGunship && canAffordType('gunship', isDef || siegePressure > 0)) {
      return 'gunship';
    }
    return null;
  }

  private _vehicle(input: Extract<ReturnType<AIEconomicSolver['_trainingPriorities']>, object>) {
    const {
      myBuildings,
      brainState,
      counters,
      chitin,
      easy,
      time,
      counts,
      combatCount,
      hasFactory,
      hasHelipad,
      isDef,
      workforce,
      yards,
      atCombatLimit,
      nom,
      nomadicActive,
      crisisMobilizing,
      canExpand,
      opener,
      combatPriority,
      savingForCombat,
      canAffordType,
    } = input;
    if (!hasFactory) {
      if (hasHelipad && canAffordType('gunship', isDef)) return 'gunship';
      return null;
    }

    if (
      workforce.next &&
      (workforce.priority || combatCount >= 2) &&
      (!crisisMobilizing || workforce.replace || (counters.assaultSeconds > 120 && workforce.priority)) &&
      canAffordType(workforce.next, true)
    ) {
      return workforce.next;
    }
    if (savingForCombat) return null;
    if (
      (combatPriority?.type === 'leviathan' || combatPriority?.type === 'logistics') &&
      canAffordType(combatPriority.type)
    )
      return combatPriority.type;
    if (atCombatLimit) return null;

    // Expansion MCV when rich & economy goal active (respect Nomadic maxYardCount cap)
    const yardCount = nom?.yardCount ?? this._countBuildings(myBuildings, 'yard');
    const maxYardCap = nom?.maxYardCount ?? this.sim?.nomadic?.config?.maxYardCount ?? 99;
    const canExpandMcv =
      yardCount + (counts.mcv || 0) < (nomadicActive ? Math.min(yards.target, maxYardCap) : yards.target);
    const mcvTimeGate = opener === 'fast_expand' || brainState?.personality === 'boom' || chitin ? 240 : 280;
    if (
      !easy &&
      canExpand &&
      canExpandMcv &&
      (counts.mcv || 0) === 0 &&
      this._countBuildings(myBuildings, 'refinery') >= 2 &&
      time >= mcvTimeGate &&
      (brainState?.shouldExpand || brainState?.topGoal === 'expandEconomy' || opener === 'fast_expand') &&
      combatCount >= 8 &&
      canAffordType('mcv')
    ) {
      return 'mcv';
    }

    if (combatPriority?.lane === 'vehicle' && canAffordType(combatPriority.type)) return combatPriority.type;

    return this._scoreVehicles(input);
  }

  private _scoreVehicles(input: Extract<ReturnType<AIEconomicSolver['_trainingPriorities']>, object>) {
    const {
      perceptionSnap,
      brainState,
      counters,
      factionId,
      glassbone,
      chitin,
      aurelia,
      rustborn,
      easy,
      hoverMap,
      counts,
      hasFactory,
      isAtk,
      isDef,
      doomsdayActive,
      doomsdayStalemate,
      nomadicActive,
      crisisMobilizing,
      crisisDesperation,
      crisisAlert,
      obs,
      knownCitadelWalls,
      knownCitadelDefenses,
      armyScale,
      capScale,
      siegePressure,
      opener,
      canAffordType,
      enemyGarrisonedCount,
    } = input;
    type TacticalRole = 'frontline' | 'flanker' | 'support' | 'siege_td';
    const siegeProto = getSiegeProtocolDirective(this.sim, this.team, perceptionSnap);
    const rawCandidates: Array<{ type: string; baseWeight: number; cap: number; role: TacticalRole }> = [];
    const addCand = (
      type: string,
      baseWeight: number,
      cap: number,
      role: TacticalRole,
      bypassDefBuffer = false
    ): void => {
      if ((counts[type] || 0) >= cap) return;
      if (!canAffordType(type, bypassDefBuffer)) return;
      const modeMult = siegeProto.active ? (siegeProto.counterUnitWeights[type] ?? 1.0) : 1.0;
      rawCandidates.push({ type, baseWeight: baseWeight * modeMult, cap: Math.max(1, cap), role });
    };

    // Fast Flankers: Scout & Skimmer (counter enemy Siege Striders, Railguns, and Artillery)
    const scoutCap = easy
      ? 1
      : Math.max(
          2,
          Math.round(
            (rustborn ||
            isAtk ||
            opener === 'raider_tempo' ||
            brainState?.personality === 'relic_hunter' ||
            brainState?.personality === 'harass'
              ? 2.5
              : 1.5) * Math.min(2.5, armyScale)
          )
        );
    addCand(
      'scout',
      ((counts.scout || 0) === 0 && (obs.swarm || 0) < 3
        ? 95
        : rustborn
          ? 46
          : opener === 'raider_tempo'
            ? 38
            : isAtk
              ? 34
              : 28) + (siegePressure > 0 ? Math.min(20, siegePressure * 6) : 0),
      scoutCap,
      'flanker',
      isDef
    );

    // Tow-Rig when Rustborn (2-5 cap), Ironbloom armored recovery/Defender/Nomadic, known wrecks exist, or heavy vehicles observed
    const wreckCount =
      (perceptionSnap?.knownWreckage?.length || 0) +
      (perceptionSnap?.knownCrashedHulks?.filter((h) => h && !h.scrapped).length || 0);
    const towCap = rustborn
      ? easy
        ? 2
        : Math.max(3, Math.round(2.5 * Math.min(2.5, armyScale)))
      : (isDef || factionId === 'ironbloom') && !easy
        ? 2
        : Math.min(3, Math.max(1, Math.round(armyScale * 0.8)));
    const nomadicTowBonus = nomadicActive && !easy && (counts.towrig || 0) === 0 ? 32 : 0;
    const towWeight =
      (rustborn ? 58 : isDef ? 44 : factionId === 'ironbloom' ? 32 : 24) +
      nomadicTowBonus +
      (wreckCount > 0 ? 24 : 0) +
      ((obs.heavy || 0) > 0 ? 15 : 0);
    addCand('towrig', towWeight, towCap, 'support', isDef);

    // Counter: EMP Walker vs swarm / air / hover / Citadel defenses / Doomsday Aegis Domes / Crisis breach
    const empWeight =
      24 +
      (obs.swarm || 0) * 28 +
      counters.air * 14 +
      (obs.hover || 0) * 12 +
      (doomsdayStalemate ? 34 : doomsdayActive ? 16 : 0) +
      (crisisMobilizing ? 32 : crisisAlert ? 16 : 0) +
      (isAtk ? 28 + Math.min(32, knownCitadelDefenses * 8) : 0);
    addCand(
      'empwalker',
      empWeight,
      easy ? 1 : Math.max(2, Math.round((isAtk || doomsdayStalemate || crisisMobilizing ? 3.0 : 2.0) * capScale)),
      'support',
      isDef
    );

    // Hover Skimmer vs heavy / siege / water / Aurelia / Glassbone / harass / flanking / Crisis fast DPS
    const skimmerWeight =
      28 +
      (hoverMap ? (aurelia ? 18 : 16) : 0) +
      (aurelia ? 14 : glassbone ? 14 : 0) +
      (obs.heavy || 0) * 12 +
      siegePressure * 10 +
      (crisisDesperation ? 22 : crisisMobilizing ? 14 : 0) +
      (isAtk ? 16 : isDef ? 14 : 0) +
      (brainState?.topGoal === 'harassHarvesters' ? 16 : 0);
    addCand(
      'skimmer',
      skimmerWeight,
      easy ? 2 : Math.max(3, Math.round((hoverMap || aurelia || glassbone || isAtk ? 4.5 : 3.0) * capScale)),
      'flanker',
      isDef
    );

    // Railgun vs heavy armor (glass-cannon tank destroyer; Glassbone prism-split & Aurelia hover railgun)
    const railWeight =
      30 +
      (obs.heavy || 0) * 22 +
      (aurelia ? (hoverMap ? 14 : 10) : glassbone ? 14 : 0) +
      (crisisMobilizing ? 22 : crisisAlert ? 10 : 0) +
      (isAtk ? 14 : isDef ? 16 : 0);
    addCand(
      'railgun',
      railWeight,
      easy ? 2 : Math.max(3, Math.round((glassbone || aurelia ? 4.2 : 3.5) * capScale)),
      'siege_td',
      isDef
    );

    // Siege Strider vs walls / artillery / fortified bases / Citadel breach / Crisis vault breaking
    const siegeWeight =
      26 +
      (obs.walls || 0) * 24 +
      siegePressure * 12 +
      (obs.heavy || 0) * 10 +
      (factionId === 'ironbloom' ? 12 : 0) +
      (brainState?.personality === 'siege' || opener === 'fortress' ? 20 : 0) +
      (crisisMobilizing ? 42 : crisisAlert ? 20 : 0) +
      (isAtk ? 40 + Math.min(30, knownCitadelWalls * 3 + knownCitadelDefenses * 6) : 0);
    addCand(
      'siege',
      siegeWeight,
      easy
        ? 1
        : Math.max(2, Math.round((isAtk || crisisMobilizing ? 4.5 : 3.0) * capScale) + ((obs.walls || 0) >= 2 ? 2 : 0)),
      'siege_td'
    );

    // Swarmer (support / anti-air / anti-infantry)
    const swarmerWeight = 24 + (chitin ? 26 : 0) + counters.air * 12 + (obs.infantry || 0) * 12;
    addCand(
      'swarmer',
      swarmerWeight,
      easy ? 2 : chitin ? Math.max(4, Math.round(4.5 * capScale)) : Math.max(2, Math.round(2.5 * capScale)),
      'support'
    );

    // Flamer vs infantry / swarm / sleepers / garrisons (+ Rustborn rapid flamer raids & Chitin corrosive flamers)
    const flamerWeight =
      22 +
      (rustborn ? 18 : chitin ? 14 : 0) +
      (opener === 'raider_tempo' ? 10 : 0) +
      enemyGarrisonedCount * 14 +
      (obs.infantry || 0) * 20 +
      (obs.swarm || 0) * 18 +
      (obs.sleepers || 0) * 12;
    addCand(
      'flamer',
      flamerWeight,
      easy ? 2 : Math.max(2, Math.round((rustborn || chitin ? 3.5 : 2.5) * capScale)),
      'frontline'
    );

    // Core Tank backbone (Obsidian Wraith for Glassbone, Hover Tank for Aurelia, heavy/cheap tanks for Ironbloom/Rustborn)
    const tankWeight =
      34 +
      (rustborn || factionId === 'ironbloom' ? 14 : 0) +
      (glassbone ? 16 : 0) +
      (aurelia ? (hoverMap ? 20 : 10) : 0) +
      (crisisDesperation ? 16 : 0);
    addCand('tank', tankWeight, easy ? 3 : Math.max(6, Math.round(7.0 * capScale)), 'frontline', isDef);

    if (rawCandidates.length === 0) {
      if (hasFactory && canAffordType('tank')) return 'tank';
      return null;
    }

    // Ratio-deficit scoring across tactical roles: underrepresented unit types & roles receive strong deficit bonus,
    // while types nearing their target cap taper off so armies form true combined-arms compositions.
    const roleCounts: Record<TacticalRole, number> = { frontline: 0, flanker: 0, support: 0, siege_td: 0 };
    const roleCaps: Record<TacticalRole, number> = { frontline: 0, flanker: 0, support: 0, siege_td: 0 };
    for (let i = 0; i < rawCandidates.length; i++) {
      const c = rawCandidates[i];
      roleCounts[c.role] += counts[c.type] || 0;
      roleCaps[c.role] += c.cap;
    }

    const scoredCandidates = rawCandidates.map((c) => {
      const unitFill = Math.min(1, (counts[c.type] || 0) / Math.max(1, c.cap));
      const unitDeficitBonus = 32 * (1 - unitFill);
      const nearCapTaper = unitFill > 0.75 ? -16 * ((unitFill - 0.75) / 0.25) : 0;
      const roleFill = Math.min(1, roleCounts[c.role] / Math.max(1, roleCaps[c.role]));
      const roleDeficitBonus = 18 * (1 - roleFill);
      const fillDamp = 1 - 0.55 * unitFill;
      return {
        type: c.type,
        weight: c.baseWeight * fillDamp + unitDeficitBonus + nearCapTaper + roleDeficitBonus,
      };
    });

    scoredCandidates.sort((a, b) => b.weight - a.weight);
    return scoredCandidates[0].type;
  }

  private _infantry(input: Extract<ReturnType<AIEconomicSolver['_trainingPriorities']>, object>) {
    const {
      myBuildings,
      myUnits,
      perceptionSnap,
      brainState,
      counters,
      ts,
      factionId,
      chitin,
      rustborn,
      easy,
      counts,
      combatCount,
      hasFactory,
      hasDroidBay,
      hasRadar,
      hasTech,
      isAtk,
      isDef,
      doomsdayStalemate,
      advanced,
      needHarvUrgent,
      atCombatLimit,
      homeWonder,
      hireSapper,
      crisisMobilizing,
      crisisAlert,
      availCredits,
      availAlloy,
      obs,
      capScale,
      canArrive,
      armySize,
      reinforceClock,
      buildArmy,
      combatPriority,
      canAffordType,
      enemyGarrisonedCount,
    } = input;
    if (!hasDroidBay || needHarvUrgent) return null;
    if (atCombatLimit) return hireSapper && canAffordType('engineer') ? 'engineer' : null;
    if (combatPriority?.lane === 'droid' && canAffordType(combatPriority.type)) return combatPriority.type;

    const openStrongpointSlots = isDef
      ? (perceptionSnap?.knownGarrisons || []).reduce((sum, g) => {
          if (!g || g.destroyed || g.owner !== this.team) return sum;
          return sum + Math.max(0, g.maxOccupants - g.occupantCount);
        }, 0)
      : 0;
    const droidCap =
      (easy ? 5 : chitin ? Math.max(8, Math.round(10 * capScale)) : Math.max(6, Math.round(7 * capScale))) +
      Math.min(4, Math.ceil(openStrongpointSlots * 0.5));
    const rocketCap =
      (easy ? 3 : (counters.air > 0 ? 4 : 0) + Math.max(4, Math.round(5.5 * capScale))) +
      Math.min(4, Math.ceil(openStrongpointSlots * 0.5));
    const purgeCap = easy ? 0 : Math.max(4, Math.round((isAtk ? 6.5 : 5.5) * capScale));
    const sceneRulesOn = this.sim?.mutators?.sceneRules !== false;
    const bridgesOn = this.sim?.mutators?.bridges !== false;
    const knownLandmarks = (perceptionSnap?.knownLandmarks || []).filter(
      (l) => l && l.owner !== this.team && (sceneRulesOn || !isNewSceneRuleItem('techLandmark', l))
    );
    const unownedLandmarks = knownLandmarks.length;
    const hasKnownPowerLandmark = knownLandmarks.some((l) => l.type === 'substation' || l.type === 'geo_reactor');
    const unsealedLeaks = sceneRulesOn
      ? (perceptionSnap?.knownCryoLeaks || []).filter((c) => c && !c.sealed).length
      : 0;
    const brokenBridges = bridgesOn
      ? (perceptionSnap?.knownBridges || []).filter((br) => br && br.state === 'destroyed').length
      : 0;
    const { pendingPower } = this._getPowerAndWorkerCounts(ts, myBuildings, myUnits);
    const lowPowerUrgency =
      Boolean(ts.lowPower) || (ts.powerProduced ?? 0) + pendingPower - (ts.powerConsumed ?? 0) < 35;
    const plannedHeist = advanced && counters.finalVault;
    const needRelicHeistSapper = Boolean(
      !easy &&
      hasRadar &&
      !plannedHeist &&
      brainState?.contestKind === 'relic' &&
      (crisisMobilizing || crisisAlert) &&
      (counts.engineer || 0) < 2
    );
    if (needRelicHeistSapper && canAffordType('engineer', true)) {
      return 'engineer';
    }
    const wonderClock =
      advanced && reinforceClock && (brainState?.contestKind ?? brainState?.crisisState?.kind) === 'wonder';
    if (wonderClock && hasRadar && !counts.engineer && canArrive && canAffordType('engineer')) {
      const assault = wonderAssault(this.sim, this.team, brainState?.crisisState);
      const engineer = resolveUnitDef('engineer', factionId) ?? UNITS.engineer;
      if (
        assault &&
        canArrive(engineer) >= 5 + Math.max(0, counters.assaultSeconds - assault.timeLeft) &&
        canPrepareSapper(ts, this.team, assault, myUnits, myBuildings)
      ) {
        // Keep the first siege vehicle funded even if the other lane
        // happens to be buying a screen this tick.
        const sapper = this._getEffectiveCost(engineer);
        const siege = this._getEffectiveCost(resolveUnitDef('siege', factionId));
        if (
          counts.siege ||
          (availCredits >= sapper.credits + siege.credits && availAlloy >= sapper.alloy + siege.alloy)
        )
          return 'engineer';
      }
    }
    const engCap =
      easy || plannedHeist || wonderClock || homeWonder
        ? 0
        : isAtk
          ? 3
          : isDef
            ? 2
            : doomsdayStalemate
              ? 2
              : unownedLandmarks > 0 ||
                  unsealedLeaks > 0 ||
                  brokenBridges > 0 ||
                  brainState?.personality === 'relic_hunter'
                ? 2
                : 1;

    if (
      !easy &&
      !wonderClock &&
      !homeWonder &&
      hasRadar &&
      lowPowerUrgency &&
      hasKnownPowerLandmark &&
      (counts.engineer || 0) < 1 &&
      canAffordType('engineer', true)
    ) {
      return 'engineer';
    }
    if (
      !easy &&
      hasRadar &&
      (isAtk || isDef || doomsdayStalemate) &&
      combatCount >= 3 &&
      (counts.engineer || 0) < (isAtk ? 2 : 1) &&
      canAffordType('engineer', true)
    ) {
      return 'engineer';
    }
    // Droids are an opening screen and escorts. Keep some room for rockets
    // against an observed air wing, then grow the screen with the vehicles.
    if (buildArmy) {
      const infantry = (counts.droid || 0) + (counts.rocket || 0) + (counts.purge || 0);
      const vehicles = armySize - infantry - (counts.engineer || 0);
      const screen = Math.max(
        advanced ? this.minEarlyDefenders : 5,
        Math.ceil(vehicles * (chitin || !advanced ? 0.6 : 0.4))
      );
      if (infantry >= screen) {
        const needRockets = (counts.rocket || 0) < Math.min(4, counters.air + (obs.heavy || 0));
        if (needRockets && canAffordType('rocket')) return 'rocket';
        // With spare credits but little alloy, finish one wave while the
        // smelter catches up. Do not turn the whole army into cheap droids.
        const wave = (this.diffConfig.minWaveSize ?? 8) + (this.diffConfig.garrisonReserve ?? 0);
        if (armySize < wave) {
          const tank = this._getEffectiveCost(resolveUnitDef('tank', factionId));
          if (availCredits >= 2 * tank.credits && availAlloy < tank.alloy && canAffordType('droid')) return 'droid';
        }
        return null;
      }
    }
    if (
      ((rustborn && hasFactory) || counters.air > 0 || (obs.heavy || 0) > 0 || (obs.hover || 0) > 0) &&
      (counts.rocket || 0) < Math.max(2, Math.ceil(rocketCap * (counters.air > 0 ? 0.65 : 0.45))) &&
      canAffordType('rocket', isDef)
    ) {
      return 'rocket';
    }
    if (!easy && hasRadar && (counts.engineer || 0) < engCap && canAffordType('engineer', true)) {
      return 'engineer';
    }
    if (!hasFactory && (counts.droid || 0) < Math.min(4, droidCap) && canAffordType('droid', isDef)) {
      return 'droid';
    }

    // Ratio-deficit balancing across infantry roles so Droid Bay trains mixed Strikers, Rockets, and Purge Troopers
    const droidCands: Array<{ type: string; score: number }> = [];
    const addDroidCand = (type: string, base: number, cap: number, bypassDef = false): void => {
      if (cap <= 0 || (counts[type] || 0) >= cap) return;
      if (!canAffordType(type, bypassDef)) return;
      const fill = Math.min(1, (counts[type] || 0) / Math.max(1, cap));
      droidCands.push({ type, score: base + 25 * (1 - fill) });
    };
    if (hasTech) {
      addDroidCand(
        'purge',
        36 +
          (isAtk ? 10 : 0) +
          (chitin ? 10 : 0) +
          (crisisMobilizing ? 20 : 0) +
          enemyGarrisonedCount * 18 +
          ((obs.swarm || 0) > 0 ? 14 : 0) +
          ((obs.infantry || 0) >= 3 ? 10 : 0),
        purgeCap,
        false
      );
    }
    addDroidCand(
      'rocket',
      30 +
        (crisisMobilizing ? 12 : 0) +
        counters.air * 10 +
        (obs.heavy || 0) * 6 +
        (obs.hover || 0) * 6 +
        (rustborn && hasFactory ? 10 : 0),
      rocketCap,
      isDef
    );
    addDroidCand('droid', 28 + (chitin ? 8 : 0) + (!hasFactory ? 12 : 0), droidCap, isDef);

    if (droidCands.length > 0) {
      droidCands.sort((a, b) => b.score - a.score);
      return droidCands[0].type;
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Main Update Tick
  // -------------------------------------------------------------------------

  _placeReadyBuilding(
    ts: AITeamState,
    myBuildings: AIBuildingState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null,
    influenceMap: AIInfluenceMap | null
  ): boolean {
    const sim = this.sim;
    if (!ts.readyBuilding) {
      this._plannedSpot = null;
      return false;
    }
    let spot: { tx: number; tz: number } | null = null;
    if (
      this._plannedSpot &&
      this._plannedSpot.type === ts.readyBuilding &&
      (!sim.canPlaceBuilding ||
        sim.canPlaceBuilding(this.team, ts.readyBuilding, this._plannedSpot.tx, this._plannedSpot.tz))
    ) {
      spot = { tx: this._plannedSpot.tx, tz: this._plannedSpot.tz };
    } else {
      spot = this.findBuildSpot(ts.readyBuilding, myBuildings, perceptionSnap, influenceMap);
    }
    let placed: AIBuildingState | null | false = null;
    if (spot && sim.placeBuilding) {
      placed = sim.placeBuilding(this.team, ts.readyBuilding, spot.tx, spot.tz);
      if (placed && typeof placed === 'object') myBuildings.push(placed);
    }
    if (!placed) {
      if (typeof sim.cancelProduction === 'function') {
        sim.cancelProduction(this.team, 'building', 0);
      }
      if (ts.readyBuilding) {
        ts.readyBuilding = null;
      }
    }
    this._plannedSpot = null;
    return Boolean(placed);
  }

  _togglePower(buildingId: number): boolean {
    const sim = this.sim as ExtendedSimCommands;
    if (typeof sim.executeNetCommand === 'function') {
      return Boolean(sim.executeNetCommand(this.team, 'repairBuilding', { buildingId, togglePower: true }));
    }
    if (typeof sim.toggleBuildingPower === 'function') {
      sim.toggleBuildingPower(this.team, buildingId);
      return true;
    }
    return false;
  }

  _managePowerTriage(ts: AITeamState, myBuildings: AIBuildingState[]): void {
    if (this.difficulty === 'easy') return;
    const byId = new Map<number, AIBuildingState>();
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (b && b.hp > 0) byId.set(b.id, b);
    }
    // Prune dead or manually-restored building IDs
    for (const id of this._brownoutShedIds) {
      const b = byId.get(id);
      if (!b || !b.poweredOff) this._brownoutShedIds.delete(id);
    }

    const curSurplus = () => (ts.powerProduced || 0) - (ts.powerConsumed || 0);
    if (ts.lowPower || curSurplus() < 0) {
      const shedOrder = ['alloysilo', 'silo', 'radar', 'superweapon'];
      const catCooldown = (ts.powerCooldowns as Record<string, number> | undefined)?.catalyst_strike ?? 1;
      for (let oi = 0; oi < shedOrder.length; oi++) {
        if (!ts.lowPower && curSurplus() >= 0) break;
        const targetType = shedOrder[oi];
        for (let i = 0; i < myBuildings.length; i++) {
          if (!ts.lowPower && curSurplus() >= 0) break;
          const b = myBuildings[i];
          if (!b || b.hp <= 0 || b.type !== targetType || b.poweredOff || (b.buildProgress ?? 1.0) < 1.0) continue;
          if (targetType === 'superweapon' && catCooldown <= 0) continue;
          if (this._togglePower(b.id)) {
            this._brownoutShedIds.add(b.id);
          }
        }
      }
      return;
    }

    if (this._brownoutShedIds.size === 0) return;
    const restoreOrder = ['radar', 'superweapon', 'silo', 'alloysilo'];
    for (let oi = 0; oi < restoreOrder.length; oi++) {
      const targetType = restoreOrder[oi];
      const needPower = Math.abs(BUILDINGS[targetType]?.power || 10);
      for (const id of Array.from(this._brownoutShedIds)) {
        const b = byId.get(id);
        if (!b || b.type !== targetType || !b.poweredOff) continue;
        if (curSurplus() < needPower + 10) break;
        if (this._togglePower(b.id)) {
          this._brownoutShedIds.delete(id);
        }
      }
    }
  }

  _manageRallyPoints(
    myBuildings: AIBuildingState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null,
    dt: number,
    isDefenderRole: boolean
  ): void {
    this._rallyTimer += dt || 0;
    if (this.difficulty === 'easy' || this._rallyTimer < 6.0 || isDefenderRole) return;
    this._rallyTimer = 0;

    const yard = myBuildings.find((b) => b && b.hp > 0 && b.type === 'yard');
    if (!yard) return;
    const trainers = myBuildings.filter(
      (b) =>
        b &&
        b.hp > 0 &&
        (b.buildProgress ?? 1.0) >= 1.0 &&
        (b.type === 'factory' || b.type === 'droidbay' || b.type === 'helipad')
    );
    if (trainers.length === 0) return;

    const homeCx = yard.tx + Math.floor((yard.w || 3) / 2);
    const homeCz = yard.tz + Math.floor((yard.h || 3) / 2);
    const { dirX, dirZ } = this._getThreatDirection(homeCx, homeCz, perceptionSnap);

    let rx = clamp((homeCx + dirX * 10) * TILE_SIZE, 6, WORLD_SIZE - 6);
    let rz = clamp((homeCz + dirZ * 10) * TILE_SIZE, 6, WORLD_SIZE - 6);
    const pf = this.sim?.pathfinder;
    if (pf && typeof pf.isWorldWalkable === 'function') {
      const offsets = [10, 7.5, 5.5];
      for (let i = 0; i < offsets.length; i++) {
        const cx = clamp((homeCx + dirX * offsets[i]) * TILE_SIZE, 6, WORLD_SIZE - 6);
        const cz = clamp((homeCz + dirZ * offsets[i]) * TILE_SIZE, 6, WORLD_SIZE - 6);
        if (pf.isWorldWalkable(cx, cz)) {
          rx = cx;
          rz = cz;
          break;
        }
      }
    }

    const sim = this.sim as ExtendedSimCommands;
    for (let i = 0; i < trainers.length; i++) {
      const b = trainers[i];
      const cur = (b as AIBuildingState & { rallyPoint?: { x: number; z: number } | null }).rallyPoint;
      if (cur && Math.hypot(cur.x - rx, cur.z - rz) <= 4.0) continue;
      if (typeof sim.executeNetCommand === 'function') {
        sim.executeNetCommand(this.team, 'setRally', { buildingId: b.id, x: rx, z: rz });
      } else if (typeof sim.setRallyPoint === 'function') {
        sim.setRallyPoint(b.id, rx, rz);
      }
    }
  }

  _manageEmergencySalvage(myBuildings: AIBuildingState[], perceptionSnap: Partial<AIPerceptionSnapshot> | null): void {
    if (this.difficulty === 'easy') return;
    const sim = this.sim as ExtendedSimCommands;
    const enemyUnits = perceptionSnap?.knownEnemyUnits;
    const hasNearbyEnemy = (bx: number, bz: number): boolean => {
      if (!enemyUnits || typeof enemyUnits.values !== 'function') return false;
      for (const eu of enemyUnits.values()) {
        if (eu && Math.hypot(eu.x - bx, eu.z - bz) <= 14.0) return true;
      }
      return false;
    };

    for (let i = myBuildings.length - 1; i >= 0; i--) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0 || b.type === 'yard' || b.type === 'wonder' || BUILDINGS[b.type]?.isWall) continue;
      const hpRatio = b.hp / Math.max(1, b.maxHp || 1);
      if (hpRatio >= 0.15) continue;
      const underFire = (b.hitFlash ?? 0) > 0 || hasNearbyEnemy(b.x, b.z);
      if (!underFire) continue;

      let removed = false;
      if ((b.buildProgress ?? 1.0) < 1.0) {
        if (typeof sim.executeNetCommand === 'function') {
          removed = Boolean(sim.executeNetCommand(this.team, 'cancelConstruction', { buildingId: b.id }));
        } else if (typeof sim.cancelConstruction === 'function') {
          removed = Boolean(sim.cancelConstruction(this.team, b.id));
        }
      } else {
        if (typeof sim.executeNetCommand === 'function') {
          removed = Boolean(sim.executeNetCommand(this.team, 'sellBuilding', { buildingId: b.id }));
        } else if (typeof sim.sellBuilding === 'function') {
          removed = Boolean(sim.sellBuilding(this.team, b.id));
        }
      }
      if (removed) {
        myBuildings.splice(i, 1);
      }
    }
  }

  update(
    dt: number,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    brainState: AIBrainState | null = null
  ): EconomicUpdateResult | null {
    this._probesLeft = 64;
    try {
      return this._runEconomy(dt, perceptionSnap, influenceMap, brainState);
    } finally {
      this._probesLeft = Infinity;
    }
  }

  private _runEconomy(
    dt: number,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null,
    influenceMap: AIInfluenceMap | null,
    brainState: AIBrainState | null
  ): EconomicUpdateResult | null {
    const prepareProduction = this._prepareProduction(dt, perceptionSnap, influenceMap, brainState);

    if (!prepareProduction) return null;

    if (prepareProduction.stopped) {
      const { rates, savingForBuilding, savingForResearch } = prepareProduction;
      return { rates, savingForBuilding, savingForResearch };
    }

    const planUpgrades = this._planUpgrades(prepareProduction);

    this._fundConstruction(planUpgrades);

    const {
      sim,
      ts,
      myBuildings,
      myUnits,
      counters,
      easy,
      crisisMobilizing,
      migratingHold,
      isDefenderRole,
      hasFactory,
      refCountNow,
      workforce,
      urgentDefense,
      recovery,
      productionReserve,
      savingUpgrade,
    } = planUpgrades;
    // 3. Queue next research (skip during crisis mobilization, right before selling/packing, or while saving for Factory/Radar/Refinery)
    const deferResearchForCore = Boolean(
      !easy &&
      this._savingForBuilding &&
      (this._savingForBuilding.response ||
        this._savingForBuilding.type === 'factory' ||
        this._savingForBuilding.type === 'radar' ||
        (this._savingForBuilding.type === 'refinery' && refCountNow < 2))
    );
    if (!migratingHold && !crisisMobilizing && !deferResearchForCore && !productionReserve && !urgentDefense) {
      const nextTech = this.chooseNextResearch(ts, myBuildings, myUnits, brainState, counters);
      if (nextTech && sim.canQueueResearch?.(this.team, nextTech)) {
        this._savingForResearch = null;
        sim.queueResearch?.(this.team, nextTech);
      }
    } else {
      this._savingForResearch = null;
    }

    // 4. Train units per lane (zero-drag 2-item queue buffer when effectiveProdCooldown <= 0)
    const replaceWorker = hasFactory && workforce.replace && !urgentDefense;
    const effectiveProdCooldown = crisisMobilizing ? 0 : this.unitProdCooldown;
    const queueDepth = effectiveProdCooldown <= 0 ? 2 : 1;
    if (
      !migratingHold &&
      (effectiveProdCooldown <= 0 ||
        this._unitProdTimer >= effectiveProdCooldown ||
        replaceWorker ||
        brainState?.shouldDefend)
    ) {
      let queued = false;
      const factionId = this._getFactionId(ts);
      const hasHelipad = this._hasBuilding(myBuildings, 'helipad', true);
      const hasDroidBay = this._hasBuilding(myBuildings, 'droidbay', true);
      const vehQueue = ts.queues?.vehicle || [];
      let factoryQueuedCount = 0;
      let helipadQueuedCount = 0;
      for (let qi = 0; qi < vehQueue.length; qi++) {
        const q = vehQueue[qi];
        if (!q) continue;
        const qDef = resolveUnitDef(q.type, factionId) || UNITS[q.type];
        if (qDef?.trainedAt === 'helipad' || q.type === 'gunship') {
          helipadQueuedCount++;
        } else {
          factoryQueuedCount++;
        }
      }
      let droidQueuedCount = ts.queues?.droid?.length ?? 0;

      while (hasFactory && factoryQueuedCount < queueDepth) {
        const veh = this.chooseNextUnit('vehicle', ts, myBuildings, myUnits, perceptionSnap, brainState, counters);
        if (!veh || !sim.canQueueProduction?.(this.team, 'vehicle', veh)) break;
        if (!sim.queueProduction?.(this.team, 'vehicle', veh)) break;
        queued = true;
        factoryQueuedCount++;
        if (easy) break;
      }
      while (hasHelipad && helipadQueuedCount < queueDepth && !(easy && queued)) {
        const air = this.chooseNextUnit('helipad', ts, myBuildings, myUnits, perceptionSnap, brainState, counters);
        if (!air || !sim.canQueueProduction?.(this.team, 'vehicle', air)) break;
        if (!sim.queueProduction?.(this.team, 'vehicle', air)) break;
        queued = true;
        helipadQueuedCount++;
        if (easy) break;
      }
      while (hasDroidBay && droidQueuedCount < queueDepth && !(easy && queued)) {
        const drd = this.chooseNextUnit('droid', ts, myBuildings, myUnits, perceptionSnap, brainState, counters);
        if (!drd || !sim.canQueueProduction?.(this.team, 'droid', drd)) break;
        if (!sim.queueProduction?.(this.team, 'droid', drd)) break;
        if (drd === 'engineer') {
          const assault = wonderAssault(sim, this.team, brainState?.crisisState);
          if (assault) noteSapperOrder(ts, assault.targetBuildingId);
        }
        queued = true;
        droidQueuedCount++;
        if (!hasFactory) this._preFactoryDroidsQueued++;
        if (easy) break;
      }
      if (queued) this._unitProdTimer = 0;
    }

    // 5. Operate Orbital Launchpads (build_rocket -> build_sat -> launch)
    if (!recovery && !savingUpgrade)
      this._manageLaunchpads(ts, myBuildings, perceptionSnap, Boolean(counters.target || counters.hold));

    // 6. Keep production rally points pointed toward a safe forward staging zone facing the enemy
    this._manageRallyPoints(myBuildings, perceptionSnap, dt, isDefenderRole);

    return {
      rates: this.computeEconomyRates(ts, myBuildings, myUnits),
      savingForBuilding: this._savingForBuilding,
      savingForResearch: this._savingForResearch,
    };
  }

  private _prepareProduction(
    dt: number,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    brainState: AIBrainState | null = null
  ) {
    const sim = this.sim;
    const ts = sim?.teams?.[this.team];
    if (!sim || !ts || ts.defeated) return null;

    // A Core can finish the winning set after a command hull was ordered.
    // Return the reservation before it can break our own alliance's clock.
    if (sim.relics?.ascendance?.active && commandCoreOffer(sim, this.team).ascendance) {
      const queue = ts.queues?.vehicle ?? [];
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].type === 'leviathan' && queue[i].commandCoreId) sim.cancelProduction?.(this.team, 'vehicle', i);
      }
    }
    this._unitProdTimer += dt || 0;
    const myBuildings = this._getOwnBuildings(perceptionSnap);
    const myUnits = this._getOwnUnits(perceptionSnap);
    const counters = assessCounters(sim, this.team, perceptionSnap, brainState, this.usesCounters, myBuildings);
    const easy = this.difficulty === 'easy';
    const crisisStage = brainState?.crisisStage ?? 'none';
    const crisisMobilizing =
      !easy &&
      (crisisStage === 'mobilize' ||
        crisisStage === 'desperation' ||
        counters.assaultSeconds > 0 ||
        Boolean(brainState?.allInPush));
    const nom = perceptionSnap?.nomadicIntel;
    const nomadicActive = Boolean(nom?.active || sim.gameMode === 'nomadic_mcv');
    const migratingHold =
      nomadicActive &&
      (brainState?.migrationPhase === 'preparing' ||
        brainState?.migrationPhase === 'packing' ||
        brainState?.migrationPhase === 'transit');
    const siegeRole = (perceptionSnap?.siegeContext ?? getMonolithSiegeContext(sim, this.team))?.role ?? null;
    const isDefenderRole = siegeRole === 'defender';

    // 00. Brownout power triage & emergency salvage of fatally exposed non-Yard structures
    if (!migratingHold) {
      this._managePowerTriage(ts, myBuildings);
      this._manageEmergencySalvage(myBuildings, perceptionSnap);

      // Losing the last yard holds the entire foundry queue at zero population.
      // The sim lets one recovery MCV train ahead of those orders, even when
      // both of the AI's normal queue slots are occupied.
      if (
        !this._hasBuilding(myBuildings, 'yard') &&
        this._hasBuilding(myBuildings, 'factory', true) &&
        sim.isMcvPopCapExempt?.(this.team, 'mcv')
      ) {
        if (sim.canQueueProduction?.(this.team, 'vehicle', 'mcv')) sim.queueProduction?.(this.team, 'vehicle', 'mcv');
        this._savingForYard = this._savingForBuilding = this._savingForResearch = null;
        return {
          stopped: true as const,
          rates: this.computeEconomyRates(ts, myBuildings, myUnits),
          savingForBuilding: null,
          savingForResearch: null,
        };
      }
    }

    const hasFactory = this._hasBuilding(myBuildings, 'factory', true);
    const refCountNow = this._countBuildings(myBuildings, 'refinery');
    let harvesters = 0;
    let salvagers = 0;
    let combatCount = 0;
    let coreCount = 0;
    for (const { type } of myUnits) {
      if (type === 'harvester') harvesters++;
      else if (type === 'salvager') salvagers++;
      else if (countsTowardCombatLimit(type)) {
        combatCount++;
        if (isCoreCombatUnit(type)) coreCount++;
      }
    }
    for (const { type } of ts.queues?.vehicle || []) {
      if (type === 'harvester') harvesters++;
      else if (type === 'salvager') salvagers++;
      else if (isCoreCombatUnit(type)) coreCount++;
    }
    const workforce = planWorkforce(
      ts,
      myBuildings,
      harvesters,
      salvagers,
      this._getActiveScrapFields(perceptionSnap).length,
      this.difficulty,
      this.targetHarvesters,
      siegeRole
    );
    const urgentDefense = Boolean(brainState?.shouldDefend && combatCount < 3);
    const repelRaid = counters.defense.air >= 2 || counters.raids || (counters.defense.siege ?? 0) >= 3;
    const reserveWorker =
      hasFactory &&
      !isDefenderRole &&
      (!crisisMobilizing || counters.assaultSeconds > 120) &&
      !urgentDefense &&
      workforce.priority
        ? workforce.next
        : null;
    const hasTech = this._hasBuilding(myBuildings, 'tech', true);
    // Even a base replacing processors and researching continuously needs
    // reinforcements. After a quiet production window, budget for one more
    // vehicle unless the current column is already well supplied.
    const stalledFactory = hasTech && this._unitProdTimer >= 40 && !ts.queues?.vehicle?.length;
    const reinforce =
      this.maxFactories >= 2 &&
      sim.gameMode === 'skirmish' &&
      hasFactory &&
      harvesters >= 2 &&
      !crisisMobilizing &&
      !urgentDefense &&
      coreCount < (stalledFactory ? 8 : hasTech ? 4 : 2);
    const recoverCore =
      hasFactory &&
      this.maxFactories >= 2 &&
      !reserveWorker &&
      !crisisMobilizing &&
      canSupportHeist(counters, brainState, ts, myBuildings, myUnits);
    const crewPop = counters.homeWonder && sim.getPopUsage?.(this.team);
    const hireSapper =
      recoverCore ||
      (!reserveWorker &&
        !crisisMobilizing &&
        !counters.finalVault &&
        (!crewPop || (crewPop.used ?? 0) + (crewPop.queued ?? 0) < (crewPop.cap ?? Infinity)) &&
        needsWonderSapper(this.team, counters.homeWonder, myUnits, myBuildings, ts.queues?.droid));
    const rigGoal = desiredRepairRigs(myUnits);
    const reserveRig =
      hasFactory &&
      !crisisMobilizing &&
      !urgentDefense &&
      !repelRaid &&
      !workforce.replace &&
      counters.defense.air < 1 &&
      !counters.hold &&
      !counters.finalVault &&
      (rigGoal >= 4 ||
        !myBuildings.some((b) => (b.buildProgress ?? 1) >= 1 && !BUILDINGS[b.type]?.isWall && b.hp < b.maxHp * 0.75)) &&
      this._hasBuilding(myBuildings, 'radar', true) &&
      myUnits.filter((u) => u.type === 'logistics' && !u.isDecoy && u.hp > 0).length +
        (ts.queues?.vehicle ?? []).filter((q) => q.type === 'logistics').length <
        rigGoal;
    const reserveType =
      reserveWorker ||
      (hireSapper ? 'engineer' : reserveRig ? 'logistics' : reinforce ? (hasTech ? 'railgun' : 'tank') : null);
    const recovery =
      !crisisMobilizing || counters.assaultSeconds > 90 ? vitrixRecovery(sim, this.team, myBuildings, myUnits) : null;
    const orderCost = reserveType && this._getEffectiveCost(resolveUnitDef(reserveType, this._getFactionId(ts)));
    const productionReserve =
      recovery ??
      (reserveType &&
      orderCost &&
      ((reserveType !== 'engineer' && reserveType !== 'logistics') ||
        canFundSoon(ts, orderCost.credits, orderCost.alloy))
        ? { type: reserveType, ...orderCost }
        : null);

    return {
      dt,
      perceptionSnap,
      influenceMap,
      brainState,
      sim,
      ts,
      myBuildings,
      myUnits,
      counters,
      easy,
      crisisMobilizing,
      migratingHold,
      isDefenderRole,
      hasFactory,
      refCountNow,
      harvesters,
      combatCount,
      coreCount,
      workforce,
      urgentDefense,
      repelRaid,
      reserveWorker,
      hasTech,
      hireSapper,
      reserveRig,
      recovery,
      productionReserve,
    };
  }

  private _planUpgrades(input: Extract<ReturnType<AIEconomicSolver['_prepareProduction']>, { sim: object }>) {
    const {
      perceptionSnap,
      brainState,
      sim,
      ts,
      myBuildings,
      myUnits,
      counters,
      easy,
      crisisMobilizing,
      migratingHold,
      isDefenderRole,
      hasFactory,
      refCountNow,
      harvesters,
      combatCount,
      coreCount,
      workforce,
      urgentDefense,
      repelRaid,
      reserveWorker,
      hasTech,
      hireSapper,
      reserveRig,
      recovery,
      productionReserve,
    } = input;
    // 0. Buy capacity before production spends the next delivery. A mature
    // skirmish base can briefly save for one upgrade, but must release the
    // funds immediately when its workers or defenders need replacing.
    let savingUpgrade: SavingTarget | null = null;
    this._savingForYard = null;
    if (crisisMobilizing || migratingHold) {
      this._savingForResearch = null;
      // A full population cap can leave a long countdown stuck at infantry.
      // Lift it only with cash in hand and enough time to train another wave.
      if (!migratingHold && !recovery && counters.assaultSeconds > 100) {
        const pop = sim.getPopUsage?.(this.team);
        if (pop?.cap && pop.cap - (pop.used ?? 0) - (pop.queued ?? 0) < 3) {
          const yard = planYardUpgrade(sim, this.team, myBuildings, false, false);
          if (yard && (ts.credits ?? 0) >= yard.price.cost && (ts.alloy ?? 0) >= yard.price.alloyCost) {
            sim.upgradeYard?.(this.team, yard.b.id);
          }
        }
      }
    } else {
      const established =
        this._countBuildings(myBuildings, 'factory') >= 2 &&
        harvesters >= 2 &&
        refCountNow >= 2 &&
        !reserveWorker &&
        coreCount > 0;
      const canInvest =
        established &&
        this.maxFactories >= 2 &&
        sim.gameMode === 'skirmish' &&
        !urgentDefense &&
        !ts.lowPower &&
        !recovery &&
        !myBuildings.some((b) => b.upgradingTier);
      const developing = canInvest && hasTech && coreCount >= 2;
      const atForceLimit = hasFactory && !urgentDefense && !reserveWorker && combatCount >= this.maxCombatUnits;
      const yard = planYardUpgrade(sim, this.team, myBuildings, developing, !!recovery, atForceLimit);
      const yardResult =
        yard &&
        payForUpgrade(ts, [yard], 'yard_upgrade', yard.nearPopCap ? null : productionReserve, (id) =>
          sim.upgradeYard!(this.team, id)
        );
      if (yardResult && typeof yardResult === 'object') this._savingForYard = yardResult;
      if (
        !yard &&
        hasFactory &&
        !isDefenderRole &&
        !urgentDefense &&
        canDivertForExpansion(counters, perceptionSnap?.underAttack) &&
        !workforce.replace &&
        !recovery &&
        capacityPlan(sim, myBuildings, myUnits, ts).expand
      ) {
        const price = this._getEffectiveCost(UNITS.mcv);
        const population = sim.getPopUsage?.(this.team);
        if (
          population &&
          (population.cap ?? 0) - (population.used ?? 0) - (population.queued ?? 0) >= UNITS.mcv.popCost &&
          canFundSoon(ts, price.credits, price.alloy)
        ) {
          this._savingForYard = { type: 'mcv', ...price };
        }
      }

      const savingCoreMacro = Boolean(
        !easy &&
        this._savingForBuilding &&
        (this._savingForBuilding.type === 'factory' ||
          this._savingForBuilding.type === 'refinery' ||
          this._savingForBuilding.type === 'radar' ||
          this._savingForBuilding.type === 'power' ||
          this._savingForBuilding.type === 'extractor')
      );
      if (!recovery && !this._savingForYard && !urgentDefense && !repelRaid && (!savingCoreMacro || established)) {
        const result = this._tryUpgradeFacilities(
          ts,
          myBuildings,
          myUnits,
          coreCount === 0 || reserveWorker || hireSapper || reserveRig ? productionReserve : null,
          canInvest && !yardResult && !productionReserve
        );
        if (typeof result === 'object') savingUpgrade = result;
      }

      if (!recovery && !this._savingForYard && !savingUpgrade && !urgentDefense && !repelRaid && !savingCoreMacro) {
        const result = this._tryUpgradeSilos(ts, myBuildings, myUnits, productionReserve, developing && !yardResult);
        if (typeof result === 'object') savingUpgrade = result;
      }
      // Stage purchases go through the strategic command pass. Keep one
      // payment available until it runs, rechecking the army and economy.
      if (
        developing &&
        !savingUpgrade &&
        !this._savingForYard &&
        !productionReserve &&
        this._hasBuilding(myBuildings, 'wonder', true)
      ) {
        savingUpgrade = planSkirmishWonder(sim, this.team, ts, myBuildings, myUnits, brainState);
      }
    }

    return { ...input, savingUpgrade };
  }

  private _fundConstruction(input: Extract<ReturnType<AIEconomicSolver['_planUpgrades']>, object>) {
    const {
      perceptionSnap,
      influenceMap,
      brainState,
      sim,
      ts,
      myBuildings,
      myUnits,
      counters,
      easy,
      crisisMobilizing,
      migratingHold,
      refCountNow,
      combatCount,
      urgentDefense,
      reserveWorker,
      recovery,
      productionReserve,
      savingUpgrade,
    } = input;
    // 1. Place any pre-existing ready building cleanly (reusing planned spot when valid; refund via cancelProduction if unplaceable)
    const placedExistingThisTick = ts.readyBuilding
      ? this._placeReadyBuilding(ts, myBuildings, perceptionSnap, influenceMap)
      : ((this._plannedSpot = null), false);

    // 2. Queue next structure if building queue is empty, and immediately place in the SAME tick on Normal+ (zero placement drag)
    if (savingUpgrade) {
      this._savingForBuilding = savingUpgrade;
    } else if (!migratingHold && !ts.readyBuilding && ts.queues?.building?.length === 0) {
      const plan = this.chooseNextBuilding(
        ts,
        myBuildings,
        myUnits,
        perceptionSnap,
        influenceMap,
        brainState,
        true,
        productionReserve,
        counters
      );
      if (plan?.type) {
        const allowDuringYardSave =
          plan.type === 'power' ||
          plan.type === 'geotap' ||
          (urgentDefense && (plan.reason === 'urgent_defense' || plan.response)) ||
          plan.type === 'silo' ||
          plan.type === 'alloysilo' ||
          (plan.type === 'extractor' && !this._hasBuilding(myBuildings, 'extractor')) ||
          (plan.type === 'refinery' && refCountNow === 0);
        const blockedByYardSave = Boolean(this._savingForYard) && !allowDuringYardSave;

        if (!blockedByYardSave && sim.canQueueProduction?.(this.team, 'building', plan.type)) {
          this._savingForBuilding = null;
          if (sim.queueProduction?.(this.team, 'building', plan.type)) {
            if (plan.spot) {
              this._plannedSpot = { type: plan.type, tx: plan.spot.tx, tz: plan.spot.tz };
            }
            if (!easy && ts.readyBuilding && !placedExistingThisTick) {
              this._placeReadyBuilding(ts, myBuildings, perceptionSnap, influenceMap);
            }
          }
        } else if (reserveWorker || recovery) {
          this._savingForBuilding = productionReserve;
        } else if (
          !blockedByYardSave &&
          (!crisisMobilizing || plan.type === 'power' || plan.response) &&
          (plan.response ||
            MACRO_SAVING_TYPES.has(plan.type) ||
            (plan.type === 'turret' && this._countBuildings(myBuildings, 'turret') < 2))
        ) {
          const factionId = this._getFactionId(ts);
          const def = resolveBuildingDef(plan.type, factionId) || BUILDINGS[plan.type];
          const coreEarly =
            plan.type === 'power' ||
            plan.type === 'refinery' ||
            plan.type === 'droidbay' ||
            plan.type === 'extractor' ||
            plan.type === 'factory' ||
            plan.type === 'geotap' ||
            (Boolean(this.sim?.doomsday?.active) &&
              (plan.type === 'radar' || plan.type === 'launchpad' || plan.type === 'tech'));
          if (
            def &&
            isAllowedForFaction(def, factionId) &&
            sim.hasPrereqs?.(this.team, def.prereq) &&
            (plan.response || coreEarly || combatCount >= Math.min(3, this.minEarlyDefenders))
          ) {
            const eff = this._getEffectiveCost(def);
            this._savingForBuilding = {
              type: plan.type,
              credits: eff.credits,
              alloy: eff.alloy,
              ...(plan.response ? { response: true } : {}),
            };
          } else {
            this._savingForBuilding = null;
          }
        } else {
          this._savingForBuilding = null;
        }
      } else {
        this._savingForBuilding = reserveWorker || recovery ? productionReserve : null;
      }
    } else if (crisisMobilizing && this._savingForBuilding?.type !== 'power') {
      this._savingForBuilding = null;
    }
  }

  _tryUpgradeFacilities(
    ts: AITeamState,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    reserve: SavingTarget | null = null,
    canInvest = false
  ): boolean | UpgradeSaving {
    const sim = this.sim;
    if (!sim || typeof sim.upgradeFacility !== 'function' || ts.lowPower) return false;
    const time = sim.time || 0;
    const easy = this.difficulty === 'easy';
    const maxTier = this.allowTech && !easy ? 3 : 2;
    const { harvCount, salvCount, powerMargin } = this._getPowerAndWorkerCounts(ts, myBuildings, myUnits);
    const noPowerModel = (ts.powerProduced || 0) === 0 && (ts.powerConsumed || 0) === 0;
    const refCount = this._countBuildings(myBuildings, 'refinery');
    const extCount = this._countBuildings(myBuildings, 'extractor');
    const factoryCount = this._countBuildings(myBuildings, 'factory');
    const hasFactory = this._hasBuilding(myBuildings, 'factory', true);
    const hasRadar = this._hasBuilding(myBuildings, 'radar');
    const hasHighTech = this._hasBuilding(myBuildings, 'launchpad') || this._hasBuilding(myBuildings, 'tech');
    const harvInQueue = (ts.queues?.vehicle || []).filter((q) => q && q.type === 'harvester').length;
    const needHarv2First = hasFactory && this.targetHarvesters >= 2 && harvCount + harvInQueue < 2;
    const deferExtractorUpgradeForMacro =
      !easy && hasFactory && (refCount < 2 || (this.maxFactories >= 2 && factoryCount < 2)) && (ts.alloy || 0) >= 350;
    const doomsdayNeedsHighTech = Boolean(sim.doomsday?.active) && (!hasRadar || !hasHighTech);
    const rawVtxCap = ts.rawVtxCap || 0;
    const rawScrapCap = ts.rawScrapCap || 0;
    const rawVtxPct = rawVtxCap > 0 ? (ts.rawVtx || 0) / rawVtxCap : 0;
    const rawScrapPct = rawScrapCap > 0 ? (ts.rawScrap || 0) / rawScrapCap : 0;
    const scrapCapRate = ts.scrapProcessCap || 0;
    const rawScrapBacklogSec = scrapCapRate > 0 ? (ts.rawScrap || 0) / scrapCapRate : 0;

    const candidates: UpgradeCandidate[] = [];
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || (b.type !== 'refinery' && b.type !== 'extractor')) continue;
      if ((b.buildProgress ?? 1.0) < 1.0 || b.packing || b.poweredOff) continue;
      const curTier = b.yardTier || 1;
      if (curTier >= maxTier || (b.upgradingTier ?? 0) > 0) continue;
      const nextTier = curTier + 1;
      const spec = FACILITY_TIERS[b.type][nextTier];
      if (!spec || !sim.hasPrereqs?.(this.team, spec.prereq)) continue;
      if (!noPowerModel && powerMargin < Math.abs(spec.powerDelta)) continue;

      const isRef = b.type === 'refinery';
      const backlogTriggered = isRef ? rawVtxPct > 0.45 : rawScrapPct > 0.45 || rawScrapBacklogSec >= 30;
      const workerTriggered =
        !needHarv2First &&
        !doomsdayNeedsHighTech &&
        (isRef
          ? nextTier === 2
            ? harvCount >= 3 || (harvCount >= 2 && refCount === 1 && time >= 120)
            : harvCount >= 4 || (harvCount >= 3 && time >= 240)
          : !deferExtractorUpgradeForMacro &&
            (nextTier === 2
              ? salvCount >= 2 || (salvCount >= 1 && extCount === 1 && time >= 150 && (ts.alloy || 0) < 700)
              : salvCount >= 3 || (salvCount >= 2 && time >= 260)));
      if (!backlogTriggered && !workerTriggered) continue;
      const pct = isRef ? rawVtxPct : rawScrapPct;
      // Prefer highest-tier facility first (DR slot 0 gets 100% weight) and more heavily backlogged resource.
      const priority = (backlogTriggered ? 100 + pct * 50 : 20) + curTier * 15;
      candidates.push({ b, priority, price: spec, canSave: canInvest && backlogTriggered });
    }
    return payForUpgrade(ts, candidates, 'facility_upgrade', reserve, (id) => sim.upgradeFacility!(this.team, id));
  }

  _tryUpgradeSilos(
    ts: AITeamState,
    myBuildings: AIBuildingState[],
    _myUnits: AIUnitState[],
    reserve: SavingTarget | null = null,
    developing = false
  ): boolean | UpgradeSaving {
    const sim = this.sim;
    if (!sim || typeof sim.upgradeSilo !== 'function' || ts.lowPower) return false;
    const credits = ts.credits || 0;
    const alloy = ts.alloy || 0;
    const vtxPct = credits / Math.max(1, ts.storageCap || 2000);
    const alloyPct = alloy / Math.max(1, ts.alloyStorageCap || 1000);

    if (!developing && vtxPct < 0.72 && alloyPct < 0.72) return false;
    const candidates: UpgradeCandidate[] = [];
    for (const b of myBuildings) {
      if (!b || (b.type !== 'silo' && b.type !== 'alloysilo')) continue;
      if ((b.buildProgress ?? 1.0) < 1.0 || b.packing || b.poweredOff) continue;
      if ((b.yardTier || 1) >= 2 || (b.upgradingTier ?? 0) > 0) continue;

      const pct = b.type === 'silo' ? vtxPct : alloyPct;
      if (pct < 0.72) {
        if (!developing || !storageTurnover(sim, this.team, b.type)) continue;
        if (myBuildings.some((s) => s.type === b.type && (s.yardTier || 1) >= 2)) continue;
      }
      const price = SILO_TIER2_UPGRADE[b.type];
      candidates.push({ b, priority: pct * 100 + (b.type === 'silo' ? 5 : 0), price, canSave: developing });
    }
    return payForUpgrade(ts, candidates, 'storage_upgrade', reserve, (id) => sim.upgradeSilo!(this.team, id));
  }

  _manageLaunchpads(
    ts: AITeamState,
    myBuildings: AIBuildingState[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null,
    fundReinforcements = false
  ): void {
    if (!this.allowTech || this.difficulty === 'easy') return;
    const sim = this.sim;
    if (!sim) return;

    const triggerAction = (buildingId: number, action: 'build_rocket' | 'build_sat' | 'launch'): boolean => {
      if (typeof sim.executeNetCommand === 'function') {
        return Boolean(sim.executeNetCommand(this.team, 'launchpadAction', { buildingId, action }));
      }
      if (typeof sim.launchpadAction === 'function') {
        return Boolean(sim.launchpadAction(this.team, buildingId, action));
      }
      return false;
    };

    const rocketVtx =
      typeof sim.getEffectiveCost === 'function'
        ? sim.getEffectiveCost(this.team, LAUNCHPAD_CONFIG.rocketCost)
        : LAUNCHPAD_CONFIG.rocketCost;
    const satVtx =
      typeof sim.getEffectiveCost === 'function'
        ? sim.getEffectiveCost(this.team, LAUNCHPAD_CONFIG.satCost)
        : LAUNCHPAD_CONFIG.satCost;
    const holdFunds = Boolean(fundReinforcements || this._savingForYard || ts.lowPower);
    const doomsdayActive = Boolean(perceptionSnap?.doomsdayIntel?.active || sim.gameMode === 'superweapon_race');
    const factionId = this._getFactionId(ts);
    const teamSat = sim.orbitalSats?.[this.team];
    const riding = (teamSat?.launchingRockets || []).filter((r) => !r.satsDeployed).length;
    const orbitEmpty = (teamSat?.passesRemaining || 0) === 0 && riding === 0;
    const allowWhileSaving =
      (doomsdayActive || factionId === 'aurelia') &&
      orbitEmpty &&
      (this._savingForBuilding?.type === 'superweapon' ||
        this._savingForBuilding?.type === 'wonder' ||
        this._savingForBuilding?.type === 'aegis_dome');

    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.type !== 'launchpad' || (b.buildProgress ?? 1.0) < 1.0 || b.poweredOff || (b.empTimer || 0) > 0) {
        continue;
      }
      const stage = b.rocketStage || 'empty';
      if (stage === 'ready_to_launch') {
        const committed = (teamSat?.passesRemaining || 0) + riding * LAUNCHPAD_CONFIG.maxPasses;
        if (committed + LAUNCHPAD_CONFIG.maxPasses <= LAUNCHPAD_CONFIG.maxOrbitPasses) {
          triggerAction(b.id, 'launch');
        }
      } else if (stage === 'rocket_ready' && !holdFunds) {
        if ((ts.credits || 0) >= satVtx && (ts.alloy || 0) >= LAUNCHPAD_CONFIG.satAlloy) {
          triggerAction(b.id, 'build_sat');
        }
      } else if (stage === 'empty' && !holdFunds && (!this._savingForBuilding || allowWhileSaving)) {
        if ((ts.credits || 0) >= rocketVtx && (ts.alloy || 0) >= LAUNCHPAD_CONFIG.rocketAlloy) {
          triggerAction(b.id, 'build_rocket');
        }
      }
    }
  }
}
