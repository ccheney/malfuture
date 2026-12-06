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

import { MAP_SIZE, TILE_SIZE, clamp } from '../engine/math.js';
import { AI_DIFFICULTIES, BUILDINGS } from './config.js';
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
import { AIInfluenceMap } from './ai/influenceMap.js';
import { AIUtilityBrain, type AIBrainState, type AIPersonalityId } from './ai/utilityBrain.js';
import { AIEconomicSolver } from './ai/economicSolver.js';
import { AISquadCommander } from './ai/squadCommander.js';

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
    this._elapsed = 0;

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

    // Layer 1 (0.5s): Strict Fog-of-War & decaying belief snapshot (cached between 0.5s updates)
    const refreshed = this.perception.update(dt);
    const snap = refreshed || this.perception.getSnapshot();
    this.observedThreats = snap.observedThreats;

    // Layer 2 (1.0s): 36x36 spatial influence fields
    this.influenceMap.update(this.sim, this.team, snap);

    // Layer 3 (1.5s): Utility goal evaluation & high-level strategic powers (no diplomacy: humans only)
    const brainState = this.brain.evaluate(this.sim, snap, this.influenceMap, dt);
    this.personalityId = this.brain.personalityId;
    this.lastGoal = brainState;

    this._strategicTimer += dt;
    if (this._elapsed >= this.openingDelaySec && this._strategicTimer >= this.brain.evalInterval) {
      this._strategicTimer = 0;
      this.brain.executeStrategicDecisions(this.sim, snap, brainState);
    }

    if (this._elapsed < this.openingDelaySec) return;

    // Layers 4 & 5: Throttled macro/economy & tactical squad execution
    this.thinkTimer += dt;
    if (this.thinkTimer < this.thinkInterval) return;
    const stepDt = this.thinkTimer;
    this.thinkTimer = 0;

    this.economy.update(stepDt, snap, this.influenceMap, brainState);
    this._handleMcvDeploy(snap);
    this._repairDamagedBuildings(snap);
    this.squads.update(stepDt, snap, this.influenceMap, brainState);
  }

  _findLocalDeploySpot(
    u: { id: number; x: number; z: number },
    fog: AIFogLike | null | undefined,
    attemptOffset: number
  ): { x: number; z: number } | null {
    const sim = this.sim;
    if (typeof sim.canDeployMcvAt !== 'function') return null;
    const yardDef = BUILDINGS.yard || { w: 4, h: 4 };
    const yw = yardDef.w || 4;
    const yh = yardDef.h || 4;
    const baseTx = Math.round(u.x / TILE_SIZE - yw * 0.5);
    const baseTz = Math.round(u.z / TILE_SIZE - yh * 0.5);
    const minRadius = attemptOffset > 1 ? 5 : 4;
    const maxRadius = 18;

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
      const nearYard = yards.some((y) => Math.hypot(u.x - y.x, u.z - y.z) < 22);
      const shouldTryDeploy = yards.length === 0 || (!nearYard && u.state === 'IDLE' && siegeCtx?.role !== 'defender');
      if (shouldTryDeploy) {
        if (sim.deployMcv?.(this.team, u.id)) {
          this._mcvFailCounts.delete(u.id);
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

        if (siegeCtx?.role === 'defender' && yards.length > 0) continue;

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

  /** Toggles structure auto-repair on damaged key buildings when credits allow. */
  _repairDamagedBuildings(snap: Partial<AIPerceptionSnapshot> | null | undefined): void {
    if (this.difficulty === 'easy') return;
    const ts = this.sim?.teams?.[this.team];
    if (!ts || (ts.credits || 0) < 180) return;
    const siegeCtx = getMonolithSiegeContext(this.sim, this.team);
    const preserveDefenderCredits = siegeCtx?.role === 'defender' && (ts.credits || 0) < 450;
    const myBuildings = snap?.myBuildings || [];
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      const isWall = Boolean((BUILDINGS as Record<string, { isWall?: boolean } | undefined>)[b.type]?.isWall);
      if (preserveDefenderCredits && isWall) {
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
