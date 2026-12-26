/**
 * Cognitive AI 2.0 Orchestrator (AICommander / AIController)
 *
 * Coordinates the decoupled 5-Layer Non-Cheating RTS AI architecture:
 *   Layer 1: AIPerception      (0.5s) - Strict FoW + decaying belief model
 *   Layer 2: AIInfluenceMap    (1.0s) - 36x36 Float32Array spatial fields
 *   Layer 3: AIUtilityBrain    (1.5s) - Utility scoring, personalities & strategy
 *   Layer 4: AIEconomicSolver  (think)- Rate-aware eco, adjacency/wall architect & counters
 *   Layer 5: AISquadCommander  (think)- Zero-trickle waves, micro, relics/vaults/powers
 *
 * Easy / Normal / Hard / Brutal operate strictly at 1.0x economy and 1.0x build speed
 * with zero credit stipends and strict Fog-of-War intel. Only the opt-in labeled
 * `unfair` ('Insane (Unfair 1.4x)') preset enables asymmetric bonuses in simulation.js.
 */

import { AUTO_REPAIR_ALLOY_FLOOR } from './ai/objectiveDefense.js';
import { MAP_SIZE, TILE_SIZE, clamp } from '../engine/math.js';
import { AI_DIFFICULTIES, BUILDINGS, SIM_DT } from './config.js';
import {
  AIPerception,
  getMonolithSiegeContext,
  type AIDifficultyConfig,
  type AIFogLike,
  type AIPerceptionSnapshot,
  type AISimulationLike,
  type KnownEnemyBuilding,
  type KnownEnemyUnit,
  type ObservedThreats,
} from './ai/perception.js';
import { capacityYardTarget } from './ai/buildingUpgrades.js';
import { chooseCapacitySite, YARD_SPACING } from './ai/yardDeployment.js';
import { getYardDeployBaseTile } from './sim/simHelpers.js';
import { AIInfluenceMap } from './ai/influenceMap.js';
import { AIUtilityBrain, type AIBrainState, type AIPersonalityId } from './ai/utilityBrain.js';
import { AIEconomicSolver } from './ai/economicSolver.js';
import { AISquadCommander } from './ai/squadCommander.js';
import { shouldNomadicRelocateProactively } from './ai/modeAdapters.js';
import { packRustbornFacilitiesForMigration } from './ai/factionTactics.js';

export type {
  AIDifficultyConfig,
  AIPerceptionSnapshot,
  AISimulationLike,
  KnownEnemyBuilding,
  KnownEnemyUnit,
  ObservedThreats,
  AIBrainState,
  AIPersonalityId,
};

export interface AICommanderOptions {
  difficulty?: string;
}

export interface AIControllerState {
  team: number;
  difficulty: string;
  personalityId: AIPersonalityId;
  incomeMult: number;
  buildRateMult: number;
  knownEnemyBuildings: Map<number, KnownEnemyBuilding>;
  knownEnemyUnits: Map<number, KnownEnemyUnit>;
  observedThreats: ObservedThreats;
  lastGoal: AIBrainState;
  _mcvFailCounts: Map<number, number>;
  update: (dt: number) => void;
}

const AI_DIFFICULTY_MAP: Record<string, AIDifficultyConfig> = AI_DIFFICULTIES;

export type NomadicMigrationPhase = 'settled' | 'preparing' | 'packing' | 'transit' | 'deploying';

export interface RelocationTarget {
  x: number;
  z: number;
  chosenAt: number;
}

export class AICommander implements AIControllerState {
  sim: AISimulationLike;
  team: number;
  difficulty: string;
  diffConfig: AIDifficultyConfig;
  incomeMult: number;
  buildRateMult: number;
  thinkInterval: number;
  openingDelaySec: number;
  thinkTimer: number;
  _strategicTimer: number;
  _elapsed: number;
  perception: AIPerception;
  influenceMap: AIInfluenceMap;
  brain: AIUtilityBrain;
  economy: AIEconomicSolver;
  squads: AISquadCommander;
  personalityId: AIPersonalityId;
  knownEnemyBuildings: Map<number, KnownEnemyBuilding>;
  knownEnemyUnits: Map<number, KnownEnemyUnit>;
  observedThreats: ObservedThreats;
  lastGoal: AIBrainState;
  _mcvFailCounts: Map<number, number>;
  migrationPhase: NomadicMigrationPhase;
  _relocationTarget: RelocationTarget | null;
  _packingYardId: number | null;
  _relocatingMcvId: number | null;
  _hasDeployedOnce: boolean;
  _lastDeployTime: number;
  _transitStartedAt: number;
  _lastTransitPos: { x: number; z: number; time: number } | null;
  _needsBasinRecon: boolean;

  constructor(sim: AISimulationLike, teamId = 1, options: AICommanderOptions = {}) {
    this.sim = sim;
    this.team = teamId;

    const requestedDiff = options.difficulty || sim?.teams?.[teamId]?.difficulty || 'normal';
    this.difficulty = AI_DIFFICULTY_MAP[requestedDiff] ? requestedDiff : 'normal';
    this.diffConfig = AI_DIFFICULTY_MAP[this.difficulty];

    // Fair presets remain strictly 1.0x; only explicit opt-in unfair preset scales > 1.0x
    const isUnfair = Boolean(this.diffConfig.unfair);
    this.incomeMult = isUnfair ? (this.diffConfig.incomeMult ?? 1.4) : 1.0;
    this.buildRateMult = isUnfair ? (this.diffConfig.buildRateMult ?? 1.4) : 1.0;

    this.thinkInterval = this.diffConfig.thinkInterval ?? 0.8;
    this.openingDelaySec = this.diffConfig.openingDelaySec ?? 0;
    this.thinkTimer = this.thinkInterval;
    this._strategicTimer = 1.5;
    // Otherwise every commander on a large map refreshes vision, scores sites and
    // orders paths on the same tick. Offset their clocks once, retaining each
    // layer's cadence. Rotate the first seat by seed and leave duels unchanged.
    const seats = sim.teams?.length ?? 0;
    const offset = seats > 2 ? (teamId + ((sim.seed ?? 0) >>> 0)) % seats : 0;
    this._elapsed = -offset * SIM_DT;

    const ts = sim?.teams?.[teamId];
    const factionId = ts?.faction || ts?.factionId || 'ironbloom';
    const seed = 1337 + teamId * 7919 + ((sim?.map?.seed ?? sim?.seed ?? 0) & 0xffff);

    // 5 Decoupled AI Layers
    this.perception = new AIPerception(sim, teamId, this.diffConfig);
    this.influenceMap = new AIInfluenceMap();
    this.brain = new AIUtilityBrain(teamId, factionId, this.diffConfig, seed, ts?.siegeRole ?? null);
    this.economy = new AIEconomicSolver(sim, teamId, this.diffConfig);
    this.squads = new AISquadCommander(sim, teamId, this.diffConfig);

    // Exposed live references for diagnostics, HUD & tests
    this.personalityId = this.brain.personalityId;
    this.knownEnemyBuildings = this.perception.knownEnemyBuildings;
    this.knownEnemyUnits = this.perception.knownEnemyUnits;
    this.observedThreats = this.perception.observedThreats;
    this.lastGoal = this.brain.lastGoal;
    this._mcvFailCounts = new Map();
    this.migrationPhase = 'settled';
    this._relocationTarget = null;
    this._packingYardId = null;
    this._relocatingMcvId = null;
    this._hasDeployedOnce = false;
    this._lastDeployTime = -Infinity;
    this._transitStartedAt = 0;
    this._lastTransitPos = null;
    this._needsBasinRecon = false;
  }

  /** Returns true when `otherTeam` is hostile to this AI team. */
  isEnemy(otherTeam: number | null | undefined): boolean {
    return this.perception.isEnemy(otherTeam);
  }

  /** Runs all 5 AI layers at their decoupled cadences. */
  update(dt: number): void {
    if (!this.sim || this.sim.gameOver || !Number.isFinite(dt) || dt <= 0) return;
    const ts = this.sim.teams?.[this.team];
    if (!ts || ts.defeated) return;

    this._elapsed += dt;
    if (this._elapsed <= 1e-9) return;

    // In large matches stagger expensive passes, not just seats. Preserve
    // tactical deadlines and let deferred layers accrue their clock debt.
    // A new seat samples, maps and scores before issuing its first orders.
    const stagger = (this.sim.teams?.length ?? 0) > 2;
    const tactical =
      stagger &&
      this.brain._hasEvaluated &&
      this._elapsed >= this.openingDelaySec &&
      this.thinkTimer + dt >= this.thinkInterval;
    if (tactical) this.perception.timer += dt;
    const refreshed = tactical ? null : this.perception.update(dt);
    const snap = refreshed || this.perception.getSnapshot();
    this.observedThreats = snap.observedThreats;

    const mapped = !tactical && (!stagger || !refreshed) && this.influenceMap.update(this.sim, this.team, snap);
    const deferBrain = stagger && (tactical || refreshed || mapped);
    if (deferBrain) this.brain.advanceClock(dt);
    const brainState = deferBrain ? this.brain.lastGoal : this.brain.evaluate(this.sim, snap, this.influenceMap, dt);
    this.personalityId = this.brain.personalityId;
    this.lastGoal = brainState;

    this._strategicTimer += dt;
    if (
      this.brain._hasEvaluated &&
      this._elapsed >= this.openingDelaySec &&
      this._strategicTimer >= this.brain.evalInterval
    ) {
      this._strategicTimer = 0;
      this.brain.executeStrategicDecisions(this.sim, snap, brainState);
    }

    if (this._elapsed < this.openingDelaySec) {
      // On Nomadic Caravan Start, deploy the starting MCV promptly instead of leaving it vulnerable
      if (
        snap.nomadicIntel?.active &&
        !this._hasDeployedOnce &&
        !snap.nomadicIntel.hasYard &&
        snap.nomadicIntel.hasMcv
      ) {
        this._handleMcvDeploy(snap);
      }
      return;
    }

    // Layers 4 & 5: Throttled macro/economy & tactical squad execution
    if (stagger && !tactical && this.thinkTimer >= this.thinkInterval) return;
    this.thinkTimer += dt;
    if (this.thinkTimer < this.thinkInterval) return;
    const stepDt = this.thinkTimer;
    this.thinkTimer = 0;

    this.squads.secureCarriers();
    this._updateNomadicMigration(snap, brainState);
    brainState.migrationPhase = this.migrationPhase;
    brainState.relocationTarget = this._relocationTarget
      ? { x: this._relocationTarget.x, z: this._relocationTarget.z }
      : null;
    brainState.needsBasinRecon = this._needsBasinRecon;

    this.economy.update(stepDt, snap, this.influenceMap, brainState);
    this._handleMcvDeploy(snap);
    this._repairDamagedBuildings(snap);
    this.squads.update(stepDt, snap, this.influenceMap, brainState);
  }

  _sellBuildingForMigration(buildingId: number): boolean {
    if (typeof this.sim.executeNetCommand === 'function') {
      return Boolean(this.sim.executeNetCommand(this.team, 'sellBuilding', { buildingId }));
    }
    if (typeof this.sim.sellBuilding === 'function') {
      return Boolean(this.sim.sellBuilding(this.team, buildingId));
    }
    return false;
  }

  _packYardForMigration(buildingId: number): boolean {
    if (typeof this.sim.executeNetCommand === 'function') {
      return Boolean(this.sim.executeNetCommand(this.team, 'packYard', { buildingId }));
    }
    if (typeof this.sim.startPackYard === 'function') {
      return Boolean(this.sim.startPackYard(this.team, buildingId));
    }
    return false;
  }

  _cancelQueuesBeforeSell(): void {
    const sim = this.sim;
    const ts = sim?.teams?.[this.team];
    if (!sim || !ts || typeof sim.cancelProduction !== 'function') return;
    if (ts.readyBuilding) {
      sim.cancelProduction(this.team, 'building', 0);
    }
    const cats: Array<'building' | 'vehicle' | 'droid'> = ['building', 'vehicle', 'droid'];
    for (let ci = 0; ci < cats.length; ci++) {
      const cat = cats[ci];
      const q = ts.queues?.[cat];
      if (!Array.isArray(q)) continue;
      for (let idx = q.length - 1; idx >= 0; idx--) {
        sim.cancelProduction(this.team, cat, idx);
      }
    }
  }

  _selectMcvRelocationTarget(
    mcv: { x: number; z: number },
    now: number
  ): { x: number; z: number; chosenAt: number } | null {
    const basin =
      this.influenceMap.findBestRelocationBasin?.(mcv.x, mcv.z, { minDist: 22 }) ||
      this.influenceMap.findBestExpansionSpot?.(mcv.x, mcv.z);
    if (!basin) return null;
    this._relocationTarget = { x: basin.x, z: basin.z, chosenAt: now };
    return this._relocationTarget;
  }

  _updateNomadicMigration(snap: Partial<AIPerceptionSnapshot>, brainState: AIBrainState): void {
    const nom = snap.nomadicIntel;
    if (!nom?.active) {
      this.migrationPhase = 'settled';
      this._relocationTarget = null;
      this._packingYardId = null;
      this._relocatingMcvId = null;
      this._needsBasinRecon = false;
      return;
    }

    const sim = this.sim;
    const now = sim?.time || 0;
    const myBuildings = snap.myBuildings || [];
    const myUnits = snap.myUnits || [];
    const yards = myBuildings.filter((b) => b && b.hp > 0 && b.type === 'yard');
    const mcvs = myUnits.filter((u) => u && u.hp > 0 && (u.type === 'mcv' || u.isMcv));

    if (yards.length > 0 && !this._hasDeployedOnce) {
      this._hasDeployedOnce = true;
      if (!Number.isFinite(this._lastDeployTime)) this._lastDeployTime = now;
    }

    if (this.migrationPhase === 'settled') {
      if (yards.length === 0 && mcvs.length > 0 && this._hasDeployedOnce) {
        const mcv = mcvs[0];
        if (this._selectMcvRelocationTarget(mcv, now)) {
          this._relocatingMcvId = mcv.id;
          this._transitStartedAt = now;
          this._lastTransitPos = { x: mcv.x, z: mcv.z, time: now };
          this.migrationPhase = 'transit';
        }
        return;
      }

      const primaryYard = yards.find((y) => (y.buildProgress ?? 1.0) >= 1.0 && !y.packing);
      // Scrap can keep the combined estimate high while the local Vitrix
      // field is running dry. Check both before waiting out a camp hazard.
      const reserves = nom.localReserves;
      const campSec = sim.nomadic?.isCreepingCataclysmEnabled?.() ? nom.stagnantCampSec : 0;
      const proactiveRelocate =
        now >= 120 &&
        reserves &&
        (reserves.combinedPct < 0.5 || (reserves.vitrixBaseline > 0 && reserves.vitrixPct < 0.5)) &&
        shouldNomadicRelocateProactively(nom, campSec).shouldRelocate;
      const localDepleted = (reserves?.depleted && brainState.shouldRelocate) || proactiveRelocate;
      if (primaryYard && localDepleted && now - this._lastDeployTime >= 4.0) {
        const basin = this.influenceMap.findBestRelocationBasin?.(primaryYard.x, primaryYard.z, { minDist: 48 });
        if (!basin) {
          this._needsBasinRecon = true;
          return;
        }
        this._needsBasinRecon = false;
        this._relocationTarget = { x: basin.x, z: basin.z, chosenAt: now };
        this._packingYardId = primaryYard.id;
        this.migrationPhase = 'preparing';
      } else {
        this._needsBasinRecon = false;
      }
    }

    if (this.migrationPhase === 'preparing') {
      const yard = (this._packingYardId != null ? yards.find((y) => y.id === this._packingYardId) : null) || yards[0];
      if (!yard) {
        if (mcvs.length > 0) {
          this._relocatingMcvId = mcvs[0].id;
          this._transitStartedAt = now;
          this._lastTransitPos = { x: mcvs[0].x, z: mcvs[0].z, time: now };
          this.migrationPhase = 'transit';
        } else {
          this.migrationPhase = 'settled';
          this._relocationTarget = null;
        }
        return;
      }

      this._cancelQueuesBeforeSell();

      // Rustborn Nomads pack mobile factories/droidbays instead of selling them during migration
      const factionId = sim?.teams?.[this.team]?.faction || sim?.teams?.[this.team]?.factionId || '';
      const packedFacilityIds = new Set<number>();
      if (factionId === 'rustborn') {
        const packed = packRustbornFacilitiesForMigration(sim, this.team, myBuildings);
        for (let pi = 0; pi < packed.length; pi++) packedFacilityIds.add(packed[pi]);
      }

      // Sell immobile / obsolete structures around the packing Yard for the 85% salvage refund
      const multiYard = yards.length > 1;
      for (let i = 0; i < myBuildings.length; i++) {
        const b = myBuildings[i];
        if (!b || b.hp <= 0 || b.type === 'yard' || b.id === yard.id) continue;
        if (
          packedFacilityIds.has(b.id) ||
          (factionId === 'rustborn' && (b.type === 'factory' || b.type === 'droidbay') && b.packing)
        ) {
          continue;
        }
        if (multiYard && Math.hypot(b.x - yard.x, b.z - yard.z) > 34) continue;
        this._sellBuildingForMigration(b.id);
      }

      if (!yard.packing) {
        this._packYardForMigration(yard.id);
      }
      if (yard.packing || !yards.includes(yard)) {
        this.migrationPhase = 'packing';
      }
      return;
    }

    if (this.migrationPhase === 'packing') {
      const yard =
        (this._packingYardId != null ? yards.find((y) => y.id === this._packingYardId) : null) ||
        yards.find((y) => y.packing);
      if (yard && yard.packing) {
        return;
      }
      if (mcvs.length > 0) {
        const mcv = mcvs[0];
        this._relocatingMcvId = mcv.id;
        this._packingYardId = null;
        this._transitStartedAt = now;
        this._lastTransitPos = { x: mcv.x, z: mcv.z, time: now };
        this.migrationPhase = 'transit';
        if (this._relocationTarget) {
          sim.issueMove?.([mcv.id], this._relocationTarget.x, this._relocationTarget.z, { attackMove: false });
        }
      } else {
        this.migrationPhase = 'settled';
        this._packingYardId = null;
        this._relocationTarget = null;
      }
      return;
    }

    if (this.migrationPhase === 'transit') {
      const mcv = (this._relocatingMcvId != null ? mcvs.find((m) => m.id === this._relocatingMcvId) : null) || mcvs[0];
      if (!mcv) {
        this.migrationPhase = 'settled';
        this._relocationTarget = null;
        this._relocatingMcvId = null;
        return;
      }

      if (!this._relocationTarget) {
        const nextTarget = this._selectMcvRelocationTarget(mcv, now);
        if (nextTarget) {
          this._relocationTarget = nextTarget;
        } else {
          this.migrationPhase = 'deploying';
          return;
        }
      }

      // Re-evaluate target if a heavy enemy threat appears right on top of our destination basin
      const curThreat = this.influenceMap.sample('threat', this._relocationTarget.x, this._relocationTarget.z);
      if (curThreat > 9.5) {
        const alt = this.influenceMap.findBestRelocationBasin?.(mcv.x, mcv.z, { minDist: 20, maxThreat: 6.5 });
        if (alt && alt.threat < curThreat - 2.0) {
          this._relocationTarget = { x: alt.x, z: alt.z, chosenAt: now };
          sim.issueMove?.([mcv.id], alt.x, alt.z, { attackMove: false });
        }
      }

      const tgt = this._relocationTarget;
      const dist = Math.hypot(mcv.x - tgt.x, mcv.z - tgt.z);
      if (dist <= 11.0) {
        this.migrationPhase = 'deploying';
        return;
      }

      // Detect transit stall/wedge and pick an alternate basin or deploy at nearest valid spot
      if (this._lastTransitPos) {
        const moved = Math.hypot(mcv.x - this._lastTransitPos.x, mcv.z - this._lastTransitPos.z);
        if (moved > 1.8) {
          this._lastTransitPos = { x: mcv.x, z: mcv.z, time: now };
        } else if (now - this._lastTransitPos.time > 14.0) {
          const alt = this.influenceMap.findBestRelocationBasin?.(mcv.x, mcv.z, { minDist: 18 });
          if (alt && Math.hypot(alt.x - tgt.x, alt.z - tgt.z) > 14) {
            this._relocationTarget = { x: alt.x, z: alt.z, chosenAt: now };
            this._lastTransitPos = { x: mcv.x, z: mcv.z, time: now };
            sim.issueMove?.([mcv.id], alt.x, alt.z, { attackMove: false });
            return;
          }
          if (now - this._transitStartedAt > 30.0) {
            this.migrationPhase = 'deploying';
            return;
          }
        }
      }

      const mcvGoal = mcv.moveGoal as { x?: number; z?: number } | null | undefined;
      const goalMismatch =
        !mcvGoal ||
        typeof mcvGoal.x !== 'number' ||
        typeof mcvGoal.z !== 'number' ||
        Math.hypot(mcvGoal.x - tgt.x, mcvGoal.z - tgt.z) > 10.0;
      if (mcv.state === 'IDLE' || goalMismatch) {
        sim.issueMove?.([mcv.id], tgt.x, tgt.z, { attackMove: false });
      }

      // Bring stranded Harvesters/Salvagers along with the caravan when no Yard/Refinery exists
      if (yards.length === 0) {
        const workerIds: number[] = [];
        for (let i = 0; i < myUnits.length; i++) {
          const u = myUnits[i];
          if (!u || u.hp <= 0 || (u.type !== 'harvester' && u.type !== 'salvager')) continue;
          if (u.state === 'HARVESTING' || u.state === 'GATHER_SCRAP' || u.state === 'MOVING') continue;
          if (Math.hypot(u.x - tgt.x, u.z - tgt.z) > 24) {
            workerIds.push(u.id);
          }
        }
        if (workerIds.length > 0) {
          sim.issueMove?.(workerIds, tgt.x, tgt.z, { attackMove: false });
        }
      }
    }
  }

  _findLocalDeploySpot(
    u: { id: number; x: number; z: number },
    fog: AIFogLike | null | undefined,
    attemptOffset: number
  ): { x: number; z: number } | null {
    const sim = this.sim;
    if (typeof sim.canDeployMcvAt !== 'function') return null;
    const { yw, yh, baseTx, baseTz } = getYardDeployBaseTile(u.x, u.z);
    const minRadius = attemptOffset > 1 ? 5 : 4;
    const maxRadius = attemptOffset > 5 ? 26 : 18;

    let best: { x: number; z: number; d2: number } | null = null;
    for (let dz = -maxRadius; dz <= maxRadius; dz++) {
      for (let dx = -maxRadius; dx <= maxRadius; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 < minRadius * minRadius || d2 > maxRadius * maxRadius) continue;
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        if (tx < 0 || tz < 0 || tx + yw > MAP_SIZE || tz + yh > MAP_SIZE) continue;
        const wx = (tx + yw * 0.5) * TILE_SIZE;
        const wz = (tz + yh * 0.5) * TILE_SIZE;
        if (fog && typeof fog.isWorldExplored === 'function' && !fog.isWorldExplored(wx, wz)) continue;
        if (!sim.canDeployMcvAt(this.team, tx, tz, u.id)) continue;
        if (!best || d2 < best.d2) {
          best = { x: wx, z: wz, d2 };
        }
      }
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  /** Auto-deploys idle AI MCVs at safe expansion locations, escaping unbuildable terrain instead of deadlocking. */
  _handleMcvDeploy(snap: Partial<AIPerceptionSnapshot> | null | undefined): void {
    const sim = this.sim;
    const myUnits = snap?.myUnits || [];
    const myBuildings = snap?.myBuildings || [];
    if (myUnits.length === 0) return;

    const yards = myBuildings.filter((b) => b && b.hp > 0 && b.type === 'yard');
    const liveMcvIds = new Set<number>();
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || u.hp <= 0 || u.type !== 'mcv') continue;
      liveMcvIds.add(u.id);

      const siegeCtx = getMonolithSiegeContext(sim, this.team);
      const isNomadic = Boolean(snap?.nomadicIntel?.active || sim.gameMode === 'nomadic_mcv');
      if (isNomadic && this.migrationPhase === 'transit' && this._relocationTarget) {
        const distTarget = Math.hypot(u.x - this._relocationTarget.x, u.z - this._relocationTarget.z);
        if (distTarget > 11.0) {
          if (u.state === 'IDLE') {
            sim.issueMove?.([u.id], this._relocationTarget.x, this._relocationTarget.z, { attackMove: false });
          }
          continue;
        }
        this.migrationPhase = 'deploying';
      }
      const yardTarget = capacityYardTarget(sim);
      if (isNomadic && yards.length >= yardTarget) continue;
      if (siegeCtx?.role === 'defender' && yards.length > 0) continue;
      if (
        (!isNomadic || this.migrationPhase === 'settled') &&
        yards.length < yardTarget &&
        yards.some((y) => (y.yardTier ?? 1) >= 4 && !y.packing && (y.buildProgress ?? 1) >= 1)
      ) {
        if (u.state !== 'IDLE') continue;
        const attempt = this._mcvFailCounts.get(u.id) ?? 0;
        const site = chooseCapacitySite(sim, this.influenceMap, u, yards, snap?.fog, attempt);
        if (site?.here) {
          const yard = sim.deployMcv?.(this.team, u.id);
          if (yard) {
            if (typeof yard === 'object') yards.push(yard);
            this._mcvFailCounts.delete(u.id);
            continue;
          }
        } else if (site) {
          sim.issueMove?.([u.id], site.x, site.z, { attackMove: false });
        }
        this._mcvFailCounts.set(u.id, attempt + 1);
        continue;
      }
      const nearYard = yards.some((y) => Math.hypot(u.x - y.x, u.z - y.z) < YARD_SPACING);
      const shouldTryDeploy = yards.length === 0 || (!nearYard && u.state === 'IDLE');
      if (shouldTryDeploy) {
        if (sim.deployMcv?.(this.team, u.id)) {
          this._mcvFailCounts.delete(u.id);
          if (isNomadic) {
            this.migrationPhase = 'settled';
            this._relocationTarget = null;
            this._relocatingMcvId = null;
            this._packingYardId = null;
            this._hasDeployedOnce = true;
            this._lastDeployTime = sim.time || 0;
          }
          continue;
        }
      }

      if (u.state === 'IDLE') {
        const home = yards[0] || myBuildings[0] || u;
        if (shouldTryDeploy) {
          const fails = (this._mcvFailCounts.get(u.id) || 0) + 1;
          this._mcvFailCounts.set(u.id, fails);
          const localSpot = this._findLocalDeploySpot(u, snap?.fog, fails);
          if (localSpot && Math.hypot(localSpot.x - u.x, localSpot.z - u.z) > 2) {
            sim.issueMove?.([u.id], localSpot.x, localSpot.z, { attackMove: false });
            continue;
          }
          const safe = this.influenceMap.findSafestTile?.(u.x, u.z, 8, 28);
          if (safe && Math.hypot(safe.x - u.x, safe.z - u.z) > 4) {
            sim.issueMove?.([u.id], safe.x, safe.z, { attackMove: false });
            continue;
          }
          const mapWorld = (sim.map?.size || MAP_SIZE) * TILE_SIZE;
          const ang = fails * 1.9;
          const nudgeX = clamp(u.x + Math.cos(ang) * 14, 8, mapWorld - 8);
          const nudgeZ = clamp(u.z + Math.sin(ang) * 14, 8, mapWorld - 8);
          sim.issueMove?.([u.id], nudgeX, nudgeZ, { attackMove: false });
          continue;
        }

        const spot = this.influenceMap.findBestExpansionSpot?.(home.x, home.z);
        if (spot && Math.hypot(spot.x - u.x, spot.z - u.z) > 6) {
          sim.issueMove?.([u.id], spot.x, spot.z, { attackMove: false });
        } else {
          const alt = this.influenceMap.findSafestTile?.(home.x, home.z, 24, 56);
          if (alt && Math.hypot(alt.x - u.x, alt.z - u.z) > 6) {
            sim.issueMove?.([u.id], alt.x, alt.z, { attackMove: false });
          }
        }
      }
    }

    for (const id of this._mcvFailCounts.keys()) {
      if (!liveMcvIds.has(id)) this._mcvFailCounts.delete(id);
    }
  }

  /** Toggles structure auto-repair on damaged key buildings when Alloy allows. */
  _repairDamagedBuildings(snap: Partial<AIPerceptionSnapshot> | null | undefined): void {
    if (this.difficulty === 'easy') return;
    const ts = this.sim?.teams?.[this.team];
    if (!ts) return;
    const siegeCtx = getMonolithSiegeContext(this.sim, this.team);
    const protectAlloy = (ts.alloy ?? 0) < AUTO_REPAIR_ALLOY_FLOOR;
    const preserveDefenderAlloy = siegeCtx?.role === 'defender' && (ts.alloy || 0) < 50;
    const myBuildings = snap?.myBuildings || [];
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.type === 'wonder' || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      const isWall = Boolean((BUILDINGS as Record<string, { isWall?: boolean } | undefined>)[b.type]?.isWall);
      if (protectAlloy || (preserveDefenderAlloy && isWall)) {
        if (b.repairing) this.sim.repairBuilding?.(this.team, b.id);
        continue;
      }
      if (b.hp < b.maxHp * 0.72 && !b.repairing) {
        this.sim.repairBuilding?.(this.team, b.id);
      } else if (b.hp >= b.maxHp * 0.99 && b.repairing) {
        this.sim.repairBuilding?.(this.team, b.id);
      }
    }
  }
}

export const AIController = AICommander;
