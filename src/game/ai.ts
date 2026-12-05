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

import { AI_DIFFICULTIES } from './config.js';
import {
  AIPerception,
  type AIDifficultyConfig,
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
    this.brain = new AIUtilityBrain(teamId, factionId, this.diffConfig, seed);
    this.economy = new AIEconomicSolver(sim, teamId, this.diffConfig);
    this.squads = new AISquadCommander(sim, teamId, this.diffConfig);

    // Exposed live references for diagnostics, HUD & tests
    this.personalityId = this.brain.personalityId;
    this.knownEnemyBuildings = this.perception.knownEnemyBuildings;
    this.knownEnemyUnits = this.perception.knownEnemyUnits;
    this.observedThreats = this.perception.observedThreats;
    this.lastGoal = this.brain.lastGoal;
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

    // Layer 1 (0.5s): Strict Fog-of-War & decaying belief snapshot
    this.perception.update(dt);
    const snap = this.perception.getSnapshot();
    this.observedThreats = snap.observedThreats;

    // Layer 2 (1.0s): 36x36 spatial influence fields
    this.influenceMap.update(this.sim, this.team, snap);

    // Layer 3 (1.5s): Utility goal evaluation & high-level strategic powers (no diplomacy: humans only)
    const brainState = this.brain.evaluate(this.sim, snap, this.influenceMap, dt);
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

  /** Auto-deploys idle AI MCVs at safe expansion locations when no Yard is close by. */
  _handleMcvDeploy(snap: Partial<AIPerceptionSnapshot> | null | undefined): void {
    const sim = this.sim;
    const myUnits = snap?.myUnits || [];
    const myBuildings = snap?.myBuildings || [];
    if (myUnits.length === 0) return;

    const yards = myBuildings.filter((b) => b && b.hp > 0 && b.type === 'yard');
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || u.hp <= 0 || u.type !== 'mcv') continue;

      const nearYard = yards.some((y) => Math.hypot(u.x - y.x, u.z - y.z) < 22);
      if (yards.length === 0 || (!nearYard && u.state === 'IDLE')) {
        if (sim.deployMcv?.(this.team, u.id)) continue;
      }

      if (u.state === 'IDLE' && (nearYard || yards.length === 0)) {
        const home = yards[0] || myBuildings[0] || u;
        const spot = this.influenceMap.findBestExpansionSpot?.(home.x, home.z);
        if (spot && Math.hypot(spot.x - u.x, spot.z - u.z) > 6) {
          sim.issueMove?.([u.id], spot.x, spot.z, { attackMove: false });
        }
      }
    }
  }

  /** Toggles structure auto-repair on damaged key buildings when credits allow. */
  _repairDamagedBuildings(snap: Partial<AIPerceptionSnapshot> | null | undefined): void {
    if (this.difficulty === 'easy') return;
    const ts = this.sim?.teams?.[this.team];
    if (!ts || (ts.credits || 0) < 180) return;
    const myBuildings = snap?.myBuildings || [];
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (b.hp < b.maxHp * 0.72 && !b.repairing) {
        this.sim.repairBuilding?.(this.team, b.id);
      } else if (b.hp >= b.maxHp * 0.99 && b.repairing) {
        this.sim.repairBuilding?.(this.team, b.id);
      }
    }
  }
}

export const AIController = AICommander;
