/**
 * Layer 3 — Utility AI Strategic Brain & Personality Archetypes
 *
 * Non-cheating strategic decision layer for MALFUTURE Cognitive AI 2.0:
 *  - Evaluates normalized (0..1+) utility scores every 1.5s from strict FoW
 *    perception, 36x36 spatial influence maps, and own team economy state.
 *  - Modulates strategic priorities by personality archetype & faction affinity.
 *  - Enforces coordinated wave readiness (NO 1-3 unit trickle attacks).
 *  - Executes high-level strategy commands via `sim.executeNetCommand`:
 *    Branching Doctrines, Directives, Black Market trades and Wonder advancement.
 *    The AI never changes a diplomatic stance or posts a bounty: diplomacy is between humans only.
 */

import { FACTIONS, resolveUnitDef } from '../config.js';
import { isNewSceneRuleItem } from '../expansionConfig.js';
import { DOCTRINES, DIRECTIVES } from '../strategySystem.js';
import type { AIInfluenceMap } from './influenceMap.js';
import {
  getMonolithSiegeContext,
  type AIBuildingState,
  type AIDifficultyConfig,
  type AIPerceptionSnapshot,
  type AISimulationLike,
  type AIUnitState,
  type KnownEnemyUnit,
} from './perception.js';

export type AIPersonalityId = 'turtle' | 'harass' | 'boom' | 'relic_hunter' | 'siege';

export type AIOpenerId = 'balanced' | 'fast_expand' | 'raider_tempo' | 'air_striker' | 'fortress' | 'tech_boom';

export interface AIGoalScores {
  defendHome: number;
  expandEconomy: number;
  techUp: number;
  captureObjectives: number;
  launchAttack: number;
  harassHarvesters: number;
  advanceWonder: number;
  buildSuperweapon: number;
}

export interface AIPersonalitySpec {
  readonly id: AIPersonalityId;
  readonly label: string;
  readonly preferDefensiveDoctrine: boolean;
  readonly waveSizeDelta: number;
  readonly defenseRatio: number;
  readonly economyTargetMult: number;
  readonly weights: Readonly<AIGoalScores>;
}

export interface AIBrainState {
  topGoal: keyof AIGoalScores | string;
  scores: AIGoalScores;
  personality: AIPersonalityId;
  opener?: AIOpenerId;
  shouldAttackWave: boolean;
  shouldDefend: boolean;
  shouldExpand: boolean;
  shouldTech: boolean;
  allInPush?: boolean;
  contestKind?: 'sacred' | 'wonder' | 'relic' | null;
  shouldRelocate?: boolean;
  mcvEmergency?: boolean;
  relocationUrgency?: number;
  relocationTarget?: { x: number; z: number } | null;
  migrationPhase?: string;
  needsBasinRecon?: boolean;
  targetWaveSize: number;
  readyCombatCount: number;
  harvRaidTarget: KnownEnemyUnit | null;
}

export interface StrategicDecisionActions {
  doctrineId?: string;
  edictId?: string;
  marketTrade?: { action: string; amount: number };
  advancedWonder?: number;
}

export const AI_PERSONALITIES: Readonly<Record<AIPersonalityId, AIPersonalitySpec>> = Object.freeze({
  turtle: Object.freeze({
    id: 'turtle',
    label: 'Fortress Turtle',
    preferDefensiveDoctrine: true,
    waveSizeDelta: 2,
    defenseRatio: 1.35,
    economyTargetMult: 1.05,
    weights: Object.freeze({
      defendHome: 1.35,
      expandEconomy: 1.05,
      techUp: 1.15,
      captureObjectives: 0.78,
      launchAttack: 0.8,
      harassHarvesters: 0.55,
      advanceWonder: 1.3,
      buildSuperweapon: 1.25,
    }),
  }),
  harass: Object.freeze({
    id: 'harass',
    label: 'Raider Harass',
    preferDefensiveDoctrine: false,
    waveSizeDelta: -1,
    defenseRatio: 0.8,
    economyTargetMult: 0.95,
    weights: Object.freeze({
      defendHome: 0.95,
      expandEconomy: 0.95,
      techUp: 0.9,
      captureObjectives: 1.1,
      launchAttack: 1.2,
      harassHarvesters: 1.45,
      advanceWonder: 0.8,
      buildSuperweapon: 0.85,
    }),
  }),
  boom: Object.freeze({
    id: 'boom',
    label: 'Industrial Boom',
    preferDefensiveDoctrine: false,
    waveSizeDelta: 1,
    defenseRatio: 1.0,
    economyTargetMult: 1.3,
    weights: Object.freeze({
      defendHome: 1.0,
      expandEconomy: 1.38,
      techUp: 1.25,
      captureObjectives: 0.95,
      launchAttack: 0.95,
      harassHarvesters: 0.85,
      advanceWonder: 1.15,
      buildSuperweapon: 1.1,
    }),
  }),
  relic_hunter: Object.freeze({
    id: 'relic_hunter',
    label: 'Relic Hunter',
    preferDefensiveDoctrine: false,
    waveSizeDelta: 0,
    defenseRatio: 0.9,
    economyTargetMult: 1.0,
    weights: Object.freeze({
      defendHome: 0.95,
      expandEconomy: 1.0,
      techUp: 1.0,
      captureObjectives: 1.45,
      launchAttack: 1.05,
      harassHarvesters: 1.1,
      advanceWonder: 0.95,
      buildSuperweapon: 0.9,
    }),
  }),
  siege: Object.freeze({
    id: 'siege',
    label: 'Heavy Siege',
    preferDefensiveDoctrine: false,
    waveSizeDelta: 2,
    defenseRatio: 1.15,
    economyTargetMult: 1.1,
    weights: Object.freeze({
      defendHome: 1.05,
      expandEconomy: 1.1,
      techUp: 1.2,
      captureObjectives: 0.95,
      launchAttack: 1.15,
      harassHarvesters: 0.75,
      advanceWonder: 1.05,
      buildSuperweapon: 1.2,
    }),
  }),
});

const PERSONALITY_KEYS: readonly AIPersonalityId[] = Object.freeze([
  'turtle',
  'harass',
  'boom',
  'relic_hunter',
  'siege',
]);

const FACTION_AFFINITY_WEIGHTS: Readonly<Record<string, Record<AIPersonalityId, number>>> = Object.freeze({
  aurelia: { harass: 0.34, boom: 0.32, relic_hunter: 0.16, siege: 0.1, turtle: 0.08 },
  rustborn: { siege: 0.36, boom: 0.3, harass: 0.16, turtle: 0.1, relic_hunter: 0.08 },
  ironbloom: { turtle: 0.36, siege: 0.32, boom: 0.16, relic_hunter: 0.08, harass: 0.08 },
  glassbone: { harass: 0.34, relic_hunter: 0.34, boom: 0.16, siege: 0.08, turtle: 0.08 },
  chitin: { boom: 0.36, harass: 0.32, relic_hunter: 0.16, siege: 0.1, turtle: 0.06 },
});

const CANONICAL_DOCTRINES: Readonly<Record<string, { readonly defense: string; readonly offense: string }>> =
  Object.freeze({
    ironbloom: Object.freeze({ defense: 'ironbloom_bastion', offense: 'ironbloom_armored_spearhead' }),
    glassbone: Object.freeze({ defense: 'glassbone_prism_grid', offense: 'glassbone_phantom_raiders' }),
    chitin: Object.freeze({ defense: 'chitin_symbiosis', offense: 'chitin_brood_swarm' }),
    aurelia: Object.freeze({ defense: 'aurelia_orbital_aegis', offense: 'aurelia_precision_strike' }),
    rustborn: Object.freeze({ defense: 'rustborn_scrap_fortress', offense: 'rustborn_diesel_convoy' }),
  });

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hashSeed(teamId: number, factionId: string, difficulty: string, seed: number): number {
  let h = (Number(seed) || 1337) ^ ((Number(teamId) + 1) * 0x9e3779b1);
  const s = `${factionId || ''}:${difficulty || ''}`;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministically select a personality archetype modulated by faction affinity and difficulty.
 */
export function selectPersonality(
  teamId = 1,
  factionId = 'ironbloom',
  difficulty: string | AIDifficultyConfig = 'normal',
  seed = 1337,
  siegeRole: string | null = null
): AIPersonalityId {
  const baseWeights = FACTION_AFFINITY_WEIGHTS[factionId] || FACTION_AFFINITY_WEIGHTS.ironbloom;
  const diffId = typeof difficulty === 'string' ? difficulty : difficulty?.id || 'normal';
  const weights: Record<string, number> = {};
  let total = 0;

  for (let i = 0; i < PERSONALITY_KEYS.length; i++) {
    const k = PERSONALITY_KEYS[i];
    if (siegeRole === 'attacker' && k === 'turtle') {
      weights[k] = 0;
      continue;
    }
    if (siegeRole === 'defender' && k === 'harass') {
      weights[k] = 0;
      continue;
    }
    let w = baseWeights[k] ?? 0.15;
    if (diffId === 'easy') {
      if (k === 'harass') w *= 0.45;
      if (k === 'turtle' || k === 'boom') w *= 1.35;
    } else if (diffId === 'brutal' || diffId === 'unfair') {
      if (k === 'boom' || k === 'harass' || k === 'siege' || k === 'relic_hunter') w *= 1.1;
    }
    weights[k] = w;
    total += w;
  }

  let roll = hashSeed(teamId, factionId, diffId, seed) * total;
  for (let i = 0; i < PERSONALITY_KEYS.length; i++) {
    const k = PERSONALITY_KEYS[i];
    if ((weights[k] || 0) <= 0) continue;
    roll -= weights[k];
    if (roll <= 0) return k;
  }
  return siegeRole === 'attacker' ? 'siege' : siegeRole === 'defender' ? 'turtle' : PERSONALITY_KEYS[0];
}

const OPENER_KEYS: readonly AIOpenerId[] = Object.freeze([
  'balanced',
  'fast_expand',
  'raider_tempo',
  'air_striker',
  'fortress',
  'tech_boom',
]);

const FACTION_OPENER_WEIGHTS: Readonly<Record<string, Record<AIOpenerId, number>>> = Object.freeze({
  ironbloom: {
    fortress: 0.34,
    balanced: 0.24,
    fast_expand: 0.18,
    tech_boom: 0.12,
    raider_tempo: 0.06,
    air_striker: 0.06,
  },
  glassbone: {
    air_striker: 0.28,
    tech_boom: 0.26,
    raider_tempo: 0.2,
    fortress: 0.12,
    balanced: 0.08,
    fast_expand: 0.06,
  },
  chitin: { fast_expand: 0.34, raider_tempo: 0.28, balanced: 0.18, air_striker: 0.08, tech_boom: 0.06, fortress: 0.06 },
  aurelia: { air_striker: 0.32, tech_boom: 0.28, fortress: 0.18, fast_expand: 0.1, balanced: 0.08, raider_tempo: 0.04 },
  rustborn: {
    raider_tempo: 0.36,
    fast_expand: 0.26,
    balanced: 0.18,
    air_striker: 0.08,
    fortress: 0.06,
    tech_boom: 0.06,
  },
});

const OPENER_MODIFIERS: Readonly<
  Record<
    AIOpenerId,
    {
      waveDelta: number;
      defend: number;
      expand: number;
      tech: number;
      attack: number;
      harass: number;
      preferDefensiveDoctrine?: boolean;
    }
  >
> = Object.freeze({
  balanced: { waveDelta: 0, defend: 1.0, expand: 1.0, tech: 1.0, attack: 1.0, harass: 1.0 },
  fast_expand: { waveDelta: 0, defend: 0.96, expand: 1.18, tech: 1.06, attack: 0.96, harass: 1.04 },
  raider_tempo: {
    waveDelta: -1,
    defend: 0.92,
    expand: 0.98,
    tech: 0.92,
    attack: 1.14,
    harass: 1.24,
    preferDefensiveDoctrine: false,
  },
  air_striker: {
    waveDelta: 0,
    defend: 0.95,
    expand: 1.0,
    tech: 1.12,
    attack: 1.1,
    harass: 1.2,
    preferDefensiveDoctrine: false,
  },
  fortress: {
    waveDelta: 1,
    defend: 1.18,
    expand: 1.04,
    tech: 1.1,
    attack: 0.92,
    harass: 0.82,
    preferDefensiveDoctrine: true,
  },
  tech_boom: {
    waveDelta: 1,
    defend: 1.02,
    expand: 1.12,
    tech: 1.22,
    attack: 0.94,
    harass: 0.9,
    preferDefensiveDoctrine: true,
  },
});

export function selectOpener(
  teamId = 1,
  factionId = 'ironbloom',
  difficulty: string | AIDifficultyConfig = 'normal',
  seed = 1337,
  personalityId: AIPersonalityId = 'boom',
  siegeRole: string | null = null
): AIOpenerId {
  const baseWeights = FACTION_OPENER_WEIGHTS[factionId] || FACTION_OPENER_WEIGHTS.ironbloom;
  const diffId = typeof difficulty === 'string' ? difficulty : difficulty?.id || 'normal';
  const weights: Record<string, number> = {};
  let total = 0;

  for (let i = 0; i < OPENER_KEYS.length; i++) {
    const k = OPENER_KEYS[i];
    if (siegeRole === 'attacker' && k === 'fortress') {
      weights[k] = 0;
      continue;
    }
    if (siegeRole === 'defender' && (k === 'raider_tempo' || k === 'fast_expand')) {
      weights[k] = 0;
      continue;
    }
    let w = baseWeights[k] ?? 0.12;
    if (personalityId === 'turtle' && (k === 'fortress' || k === 'tech_boom')) w *= 1.35;
    if (personalityId === 'harass' && (k === 'raider_tempo' || k === 'air_striker')) w *= 1.35;
    if (personalityId === 'boom' && (k === 'fast_expand' || k === 'tech_boom')) w *= 1.3;
    if (personalityId === 'siege' && (k === 'fortress' || k === 'balanced' || k === 'tech_boom')) w *= 1.2;
    if (diffId === 'easy' && (k === 'raider_tempo' || k === 'air_striker')) w *= 0.4;
    weights[k] = w;
    total += w;
  }

  let roll = hashSeed(teamId + 17, `${factionId}:opener:${personalityId}`, diffId, seed ^ 0x51a7b3) * total;
  for (let i = 0; i < OPENER_KEYS.length; i++) {
    const k = OPENER_KEYS[i];
    if ((weights[k] || 0) <= 0) continue;
    roll -= weights[k];
    if (roll <= 0) return k;
  }
  return siegeRole === 'defender' ? 'fortress' : 'balanced';
}

export class AIUtilityBrain {
  team: number;
  teamId: number;
  factionId: string;
  diffConfig: AIDifficultyConfig;
  difficulty: string;
  seed: number;
  personalityId: AIPersonalityId;
  personality: AIPersonalitySpec;
  openerId: AIOpenerId;
  evalInterval: number;
  _evalTimer: number;
  _hasEvaluated: boolean;
  _marketCooldown: number;
  _wonderCooldown: number;
  lastGoal: AIBrainState;

  constructor(
    teamId = 1,
    factionId = 'ironbloom',
    diffConfig: AIDifficultyConfig = {},
    seed = 1337,
    siegeRole: string | null = null
  ) {
    this.team = teamId;
    this.teamId = teamId;
    this.factionId = factionId || 'ironbloom';
    this.diffConfig = diffConfig && typeof diffConfig === 'object' ? diffConfig : {};
    this.difficulty = this.diffConfig.id || 'normal';
    this.seed = seed;

    this.personalityId = selectPersonality(this.teamId, this.factionId, this.difficulty, seed, siegeRole);
    this.personality = AI_PERSONALITIES[this.personalityId] || AI_PERSONALITIES.boom;
    this.openerId = selectOpener(this.teamId, this.factionId, this.difficulty, seed, this.personalityId, siegeRole);

    this.evalInterval = 1.5;
    this._evalTimer = this.evalInterval; // Evaluate immediately on first call
    this._hasEvaluated = false;

    this._marketCooldown = 0;
    this._wonderCooldown = 0;

    this.lastGoal = {
      topGoal: 'expandEconomy',
      scores: {
        defendHome: 0.2,
        expandEconomy: 0.85,
        techUp: 0.1,
        captureObjectives: 0.15,
        launchAttack: 0.0,
        harassHarvesters: 0.0,
        advanceWonder: 0.0,
        buildSuperweapon: 0.0,
      },
      personality: this.personalityId,
      opener: this.openerId,
      shouldAttackWave: false,
      shouldDefend: false,
      shouldExpand: true,
      shouldTech: false,
      allInPush: false,
      contestKind: null,
      targetWaveSize: Math.max(6, this.diffConfig.minWaveSize ?? 8),
      readyCombatCount: 0,
      harvRaidTarget: null,
    };
  }

  _isEnemyTeam(sim: AISimulationLike | null | undefined, otherTeam: number | null | undefined): boolean {
    if (otherTeam === undefined || otherTeam === null || otherTeam < 0 || otherTeam === this.teamId) return false;
    if (typeof sim?.isEnemyTeam === 'function') return sim.isEnemyTeam(this.teamId, otherTeam);
    const myA = sim?.teams?.[this.teamId]?.allianceTeam;
    const otA = sim?.teams?.[otherTeam]?.allianceTeam;
    if (myA !== undefined && otA !== undefined) return myA !== otA;
    return otherTeam !== this.teamId;
  }

  _isAllyTeam(sim: AISimulationLike | null | undefined, otherTeam: number | null | undefined): boolean {
    if (otherTeam === undefined || otherTeam === null || otherTeam < 0) return false;
    if (otherTeam === this.teamId) return true;
    if (typeof sim?.isAllyTeam === 'function') return sim.isAllyTeam(this.teamId, otherTeam);
    const myA = sim?.teams?.[this.teamId]?.allianceTeam;
    const otA = sim?.teams?.[otherTeam]?.allianceTeam;
    if (myA !== undefined && otA !== undefined) return myA === otA;
    return otherTeam === this.teamId;
  }

  _getOwnBuildings(
    sim: AISimulationLike | null | undefined,
    snap: Partial<AIPerceptionSnapshot> | null | undefined
  ): AIBuildingState[] {
    if (Array.isArray(snap?.myBuildings)) return snap.myBuildings;
    return (sim?.buildings || []).filter((b) => b && b.team === this.teamId && b.hp > 0);
  }

  _getOwnUnits(
    sim: AISimulationLike | null | undefined,
    snap: Partial<AIPerceptionSnapshot> | null | undefined
  ): AIUnitState[] {
    if (Array.isArray(snap?.myUnits)) return snap.myUnits;
    return (sim?.units || []).filter((u) => u && u.team === this.teamId && u.hp > 0);
  }

  _sampleBaseVulnerability(myBuildings: AIBuildingState[], influenceMap: AIInfluenceMap | null): number {
    if (!influenceMap || typeof influenceMap.sample !== 'function' || myBuildings.length === 0) return 0;
    let maxVuln = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0) continue;
      const v = influenceMap.sample('vulnerability', b.x, b.z) || 0;
      if (v > maxVuln) maxVuln = v;
    }
    return clamp(maxVuln / 45, 0, 1.5);
  }

  _estimateArmyPower(units: AIUnitState[]): number {
    let power = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.isDecoy || u.type === 'harvester' || u.type === 'mcv') continue;
      const def = resolveUnitDef(u.type, this.factionId);
      const effMaxHp = Math.max(1, u.maxHp || def?.hp || 100);
      const hpRatio = clamp(u.hp / effMaxHp, 0.2, 1.0);
      const shieldBonus = u.shieldHp && u.shieldHp > 0 ? 1 + 0.25 * clamp(u.shieldHp / effMaxHp, 0, 0.5) : 1.0;
      const scrapBonus = u.scrapTier && u.scrapTier > 0 ? 1 + Math.min(2, u.scrapTier) * 0.12 : 1.0;
      const tierWeight =
        u.type === 'leviathan'
          ? 5.5
          : u.type === 'railgun' || u.type === 'siege' || u.type === 'gunship'
            ? 2.4
            : u.type === 'tank' || u.type === 'skimmer' || u.type === 'swarmer' || u.type === 'empwalker'
              ? 1.6
              : u.type === 'scout'
                ? (def?.hp || 265) >= 300
                  ? 0.9
                  : 0.75
                : 1.0;
      power += tierWeight * hpRatio * shieldBonus * scrapBonus;
    }
    return power;
  }

  _estimateObservedThreatPower(snap: Partial<AIPerceptionSnapshot> | null | undefined): number {
    let threat = 0;
    const enemyUnits = snap?.knownEnemyUnits;
    if (enemyUnits && typeof enemyUnits.values === 'function') {
      for (const u of enemyUnits.values()) {
        if (!u) continue;
        const val = u.threatValue ?? 1.25;
        threat += u.isDecoy ? Math.min(val, 0.35) : val;
      }
    }
    const enemyBlds = snap?.knownEnemyBuildings;
    if (enemyBlds && typeof enemyBlds.values === 'function') {
      for (const b of enemyBlds.values()) {
        if (!b) continue;
        if (
          b.isDefense ||
          b.type === 'turret' ||
          b.type === 'obelisk' ||
          b.type === 'artillery' ||
          b.type === 'sam' ||
          b.type === 'hive' ||
          b.type === 'emptower' ||
          b.type === 'wallturret'
        ) {
          threat += b.type === 'artillery' || b.type === 'obelisk' ? 2.2 : 1.6;
        }
      }
    }
    return threat;
  }

  evaluate(
    sim: AISimulationLike | null | undefined,
    perceptionSnap: Partial<AIPerceptionSnapshot> = {},
    influenceMap: AIInfluenceMap | null = null,
    dt = 1.5
  ): AIBrainState {
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this._marketCooldown = Math.max(0, this._marketCooldown - stepDt);
    this._wonderCooldown = Math.max(0, this._wonderCooldown - stepDt);

    this._evalTimer += stepDt;
    if (this._hasEvaluated && this._evalTimer < this.evalInterval && stepDt < this.evalInterval) {
      return this.lastGoal;
    }
    this._evalTimer = 0;
    this._hasEvaluated = true;

    const snap: Partial<AIPerceptionSnapshot> = perceptionSnap || {};
    const teamState = sim?.teams?.[this.teamId] || {};
    const time = sim?.time || 0;
    this.factionId = teamState.faction || teamState.factionId || this.factionId;

    const siegeCtx = snap.siegeContext ?? getMonolithSiegeContext(sim, this.teamId);
    const siegeRole = siegeCtx?.role ?? null;
    if (siegeRole === 'attacker' && this.personalityId === 'turtle') {
      this.personalityId = 'siege';
      this.personality = AI_PERSONALITIES.siege;
    } else if (siegeRole === 'defender' && this.personalityId === 'harass') {
      this.personalityId = 'turtle';
      this.personality = AI_PERSONALITIES.turtle;
    }

    const myBuildings = this._getOwnBuildings(sim, snap);
    const myUnits = this._getOwnUnits(sim, snap);

    let refCount = 0;
    let hasFactory = false;
    let hasRadar = false;
    let hasLaunchpad = false;
    let hasTech = false;
    let superweaponCount = 0;
    let wonder: AIBuildingState | null = null;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0) continue;
      if (b.type === 'refinery') refCount++;
      else if (b.type === 'factory') hasFactory = true;
      else if (b.type === 'radar') hasRadar = true;
      else if (b.type === 'launchpad') hasLaunchpad = true;
      else if (b.type === 'tech') hasTech = true;
      else if (b.type === 'superweapon') superweaponCount++;
      else if (b.type === 'wonder') wonder = b;
    }
    const hasSuperweapon = superweaponCount > 0;
    const dd = snap.doomsdayIntel;
    const doomsdayActive = Boolean(dd?.active || sim?.gameMode === 'superweapon_race');

    let harvCount = 0;
    const combatUnits: AIUnitState[] = [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || u.hp <= 0 || u.isDecoy) continue;
      if (u.type === 'harvester') harvCount++;
      else if (u.type !== 'mcv') combatUnits.push(u);
    }

    const readyCombatCount = combatUnits.filter((u) => !u.hasRelicId).length;
    const credits = teamState.credits || 0;
    const alloy = teamState.alloy || 0;
    const alloyRateMin = (teamState.alloyIncome || 0) * 60;
    const vtxRateMin =
      (teamState.vtxRelayIncome || 0) * 60 + harvCount * 360 * (FACTIONS[this.factionId]?.harvestMult ?? 1.0);

    const targetHarvs = Math.round(
      ((this.diffConfig.targetHarvesters ?? 2) + (siegeRole === 'attacker' ? 1 : 0)) *
        (this.personality.economyTargetMult ?? 1.0)
    );
    const targetVtxMin = 500 + (time > 240 ? 450 : 0);
    const targetAlloyMin = 140 + (time > 240 ? 150 : 0);

    const w = this.personality.weights;
    const baseVuln = this._sampleBaseVulnerability(myBuildings, influenceMap);
    const nom = snap.nomadicIntel;
    const mcvEmergency = Boolean(nom?.active && nom.suddenDeathMcv && nom.ownMcvThreatened);
    const shouldRelocate = Boolean(nom?.active && nom.localReserves?.depleted);
    const relocationUrgency =
      shouldRelocate && nom?.localReserves ? clamp(1 - nom.localReserves.combinedPct / 0.15, 0.25, 1.0) : 0;
    const underAttack = Boolean(snap.underAttack || snap.baseThreatPos || mcvEmergency);

    // 1. Defend Home
    let defendRaw =
      (underAttack ? 0.85 : 0.08) + baseVuln * 0.65 + (teamState.lowPower ? 0.1 : 0) + (mcvEmergency ? 0.65 : 0);
    if (underAttack && readyCombatCount < 6) defendRaw += 0.2;
    if (siegeRole === 'defender' && siegeCtx && siegeCtx.breachPhase !== 'intact') {
      defendRaw += siegeCtx.breachPhase === 'inner_keep' ? 0.35 : 0.2;
    }
    const defendHome = clamp(defendRaw * w.defendHome, 0, 1.5);

    // 2. Expand Economy
    const harvDeficit = targetHarvs > 0 ? clamp((targetHarvs - harvCount) / targetHarvs, 0, 1) : 0;
    const vtxLag = clamp((targetVtxMin - vtxRateMin) / targetVtxMin, 0, 1);
    const alloyLag = clamp((targetAlloyMin - alloyRateMin) / targetAlloyMin, 0, 1);
    let expandRaw = 0.25 + harvDeficit * 0.42 + (refCount < 2 ? 0.28 : 0) + (vtxLag * 0.25 + alloyLag * 0.25);
    if (shouldRelocate) expandRaw += 0.35 * relocationUrgency;
    if (time < 150) expandRaw += 0.2;
    if (siegeRole === 'attacker' && time < 210) expandRaw += 0.18;
    const expandEconomy = clamp(expandRaw * w.expandEconomy, 0, 1.45);

    // 3. Tech Up
    const allowTech = this.diffConfig.allowTech !== false;
    let techRaw = 0;
    if (allowTech) {
      const surplus = clamp((credits - 900) / 1800, 0, 0.5) + clamp((alloy - 250) / 700, 0, 0.4);
      const midgameCurve = clamp((time - 90) / 240, 0, 0.45);
      const missingTier = (!hasFactory ? 0.25 : 0) + (!hasRadar ? 0.2 : 0) + (!hasTech ? 0.3 : 0);
      techRaw = 0.1 + surplus * 0.55 + midgameCurve * 0.45 + missingTier * 0.45;
      if (doomsdayActive) {
        const coldWarMissing = (!hasRadar ? 0.28 : 0) + (!hasLaunchpad ? 0.22 : 0) + (!hasTech ? 0.3 : 0);
        techRaw += coldWarMissing * 0.6 + (dd?.enemyHasUnrevealedSuperweapon ? 0.15 : 0);
      }
      if (siegeRole === 'attacker' && (!hasRadar || !hasTech)) techRaw += 0.2;
      if (hasTech && credits < 1000 && !doomsdayActive) techRaw *= 0.45;
    }
    const techUp = clamp(techRaw * w.techUp, 0, 1.35);

    // 4. Capture Objectives (Salvage Relays, Sacred Sites, Waystations, Relics, Caches, Tech Landmarks, Ruins, Crossings/Leaks)
    const sceneRulesOn = sim?.mutators?.sceneRules !== false;
    const bridgesOn = sim?.mutators?.bridges !== false;
    const sacredV = sim?.worldMechanics?.sacredVictory;
    const enemyKothCountdown =
      !siegeCtx &&
      Boolean(
        sim?.mutators?.sacredVictory !== false &&
        sacredV?.active &&
        sacredV.team !== undefined &&
        this._isEnemyTeam(sim, sacredV.team)
      );
    const wonderV = sim?.strategy?.wonderVictory;
    const enemyWonderCountdown = Boolean(wonderV?.active && this._isEnemyTeam(sim, wonderV.team));
    const relicV = sim?.relics?.ascendance;
    const enemyRelicCountdown =
      !siegeCtx &&
      Boolean(
        sim?.mutators?.relicVictory !== false &&
        relicV?.active &&
        relicV.team !== undefined &&
        this._isEnemyTeam(sim, relicV.team)
      );
    const attackerClockAllIn = Boolean(siegeRole === 'attacker' && siegeCtx && siegeCtx.clockRemainingSec <= 150);
    const allInPush = enemyKothCountdown || enemyWonderCountdown || enemyRelicCountdown || attackerClockAllIn;
    const contestKind: 'sacred' | 'wonder' | 'relic' | null = enemyWonderCountdown
      ? 'wonder'
      : enemyKothCountdown
        ? 'sacred'
        : enemyRelicCountdown
          ? 'relic'
          : null;

    const neutralRelays = (snap.knownRelays || []).filter((n) => n && !this._isAllyTeam(sim, n.owner)).length;
    const unownedSacredSites = (snap.knownSacredSites || []).filter((s) => s && !this._isAllyTeam(sim, s.owner)).length;
    const unownedWaystations = (snap.knownWaystations || []).filter(
      (ws) => ws && !this._isAllyTeam(sim, ws.owner)
    ).length;
    const exposedRelics = (snap.exposedRelics || []).filter(
      (r) => r && r.carrierId == null && r.socketBuildingId == null
    ).length;
    const knownCaches = Array.isArray(snap.knownCaches) ? snap.knownCaches.length : 0;
    const knownCargoDrops = Array.isArray(snap.knownCargoDrops) ? snap.knownCargoDrops.length : 0;
    const knownUnownedLandmarks = (Array.isArray(snap.knownLandmarks) ? snap.knownLandmarks : []).filter(
      (l) => l && !this._isAllyTeam(sim, l.owner) && (sceneRulesOn || !isNewSceneRuleItem('techLandmark', l))
    );
    const powerProduced = teamState.powerProduced ?? 0;
    const powerConsumed = teamState.powerConsumed ?? 0;
    const powerShortage =
      Boolean(teamState.lowPower) ||
      powerProduced < powerConsumed + 35 ||
      powerProduced / Math.max(1, powerConsumed) < 1.15;
    const needsRecon =
      (snap.inferredEnemySpawns?.length || 0) > 0 ||
      ((snap.knownEnemyBuildings?.size || 0) === 0 && (snap.knownEnemyUnits?.size || 0) === 0);

    let landmarkPressure = 0;
    let powerLandmarkCount = 0;
    for (let i = 0; i < knownUnownedLandmarks.length; i++) {
      const lm = knownUnownedLandmarks[i];
      if (lm.type === 'substation' || lm.type === 'geo_reactor') {
        powerLandmarkCount++;
        landmarkPressure += powerShortage ? (lm.type === 'substation' ? 0.28 : 0.3) : 0.09;
      } else if (lm.type === 'watch_post' || lm.type === 'overwatch_spire') {
        landmarkPressure += needsRecon || siegeRole === 'attacker' ? 0.22 : 0.08;
      } else {
        landmarkPressure += 0.08;
      }
    }

    const openRuins = sceneRulesOn
      ? (snap.knownGarrisons || []).filter(
          (g) =>
            g &&
            !g.destroyed &&
            g.type === 'fortified_ruin' &&
            (g.owner < 0 || g.owner === this.teamId) &&
            g.occupantCount < g.maxOccupants
        ).length
      : 0;
    const unsealedLeaks = sceneRulesOn ? (snap.knownCryoLeaks || []).filter((c) => c && !c.sealed).length : 0;
    const contestedCrossings =
      (bridgesOn ? (snap.knownBridges || []).filter((br) => br && br.state === 'destroyed').length : 0) +
      (snap.knownChokes || []).filter(
        (ch) => ch && ch.state === 'collapsed' && (sceneRulesOn || !isNewSceneRuleItem('choke', ch))
      ).length;

    const unsearchedOasis = nom?.active ? nom.knownOasisPings.filter((p) => !p.explored).length : 0;
    const spottedEnemyMcvCount = nom?.active ? nom.spottedEnemyMcvs.length : 0;

    const objPressure =
      Math.min(0.42, neutralRelays * 0.14) +
      Math.min(0.55, unownedSacredSites * 0.22) +
      Math.min(0.32, unownedWaystations * 0.12) +
      Math.min(0.45, exposedRelics * 0.25) +
      Math.min(0.24, (knownCaches + knownCargoDrops) * 0.1) +
      Math.min(0.48, landmarkPressure) +
      Math.min(0.16, openRuins * 0.08) +
      Math.min(0.14, unsealedLeaks * 0.07) +
      Math.min(0.16, contestedCrossings * 0.08) +
      Math.min(0.28, unsearchedOasis * 0.18) +
      Math.min(0.35, spottedEnemyMcvCount * 0.35) +
      (enemyKothCountdown || enemyRelicCountdown ? 0.55 : 0);
    const hasEngineer = myUnits.some((u) => (u.isEngineer || u.type === 'engineer') && u.hp > 0);
    const objReadiness =
      readyCombatCount >= 4 || enemyKothCountdown
        ? 1.0
        : (powerShortage && powerLandmarkCount > 0) || hasEngineer
          ? 0.8
          : 0.45;
    const captureObjectives = clamp((0.12 + objPressure) * objReadiness * w.captureObjectives, 0, 1.45);

    const openerMod = OPENER_MODIFIERS[this.openerId] || OPENER_MODIFIERS.balanced;
    // 5. Launch Attack (STRICT anti-trickle: requires full wave readiness & grace elapsed, unless enemy victory countdown or Siege Clock emergency triggers allInPush)
    const baseMinWave = Math.max(6, this.diffConfig.minWaveSize ?? 8);
    // Keep early/mid probing brisk when minWaveSize is scaled up for grand late-game armies (12..22),
    // then ramp cleanly to full grand-battle wave size once the match matures or the army swells.
    const waveRampFrac = readyCombatCount >= baseMinWave * 1.15 ? 1.0 : time < 210 ? 0.65 : time < 360 ? 0.82 : 1.0;
    const rampedBaseWave = baseMinWave > 10 ? Math.max(8, Math.round(baseMinWave * waveRampFrac)) : baseMinWave;
    let targetWaveSize = Math.max(
      6,
      Math.round(rampedBaseWave + (this.personality.waveSizeDelta || 0) + (openerMod.waveDelta || 0))
    );
    if (siegeRole === 'attacker' && siegeCtx && siegeCtx.clockRemainingSec <= 240) {
      targetWaveSize = Math.max(6, Math.min(targetWaveSize, rampedBaseWave) - 2);
    }
    const baseAttackGrace =
      this.diffConfig.attackGraceSec ??
      (this.difficulty === 'easy' ? 240 : this.difficulty === 'normal' ? 160 : this.difficulty === 'hard' ? 110 : 85);
    const attackGraceSec =
      siegeRole === 'attacker'
        ? Math.min(
            baseAttackGrace,
            this.difficulty === 'easy' ? 140 : this.difficulty === 'normal' ? 105 : this.difficulty === 'hard' ? 80 : 65
          )
        : baseAttackGrace;
    const myPower = this._estimateArmyPower(combatUnits);
    const enemyPower = Math.max(4, this._estimateObservedThreatPower(snap));
    const powerRatio = myPower / enemyPower;

    let launchRaw = 0.04;
    if (siegeRole === 'defender') {
      launchRaw = 0.02;
    } else if (allInPush) {
      launchRaw = readyCombatCount >= 4 ? 1.28 : 0.78;
    } else if (readyCombatCount >= targetWaveSize && time >= attackGraceSec) {
      const sizeBonus = clamp((readyCombatCount - targetWaveSize) / Math.max(4, targetWaveSize), 0, 0.4);
      const ratioScore = clamp((powerRatio - 0.55) * 0.65, 0.12, 0.72);
      const clockUrgencyBoost = siegeRole === 'attacker' && siegeCtx ? 0.16 + siegeCtx.urgency * 0.36 : 0;
      launchRaw = 0.36 + ratioScore + sizeBonus + clockUrgencyBoost - (underAttack ? 0.25 : 0);
    } else if (readyCombatCount < 4 || time < attackGraceSec) {
      launchRaw = 0.02;
    } else {
      launchRaw = 0.12 * clamp(readyCombatCount / targetWaveSize, 0, 1);
    }
    const launchAttack =
      siegeRole === 'defender'
        ? 0.02
        : clamp(launchRaw * (allInPush ? Math.max(1.0, w.launchAttack) : w.launchAttack * openerMod.attack), 0, 1.5);

    // 6. Harass Harvesters (ONLY when difficulty allows AND a scouted enemy harvester exists; disabled for Monolith Defender)
    const harvRaidChance = siegeRole === 'defender' ? 0 : (this.diffConfig.harvRaidChance ?? 0);
    let harvRaidTarget: KnownEnemyUnit | null = null;
    if (harvRaidChance > 0 && snap.knownEnemyUnits && typeof snap.knownEnemyUnits.values === 'function') {
      for (const eu of snap.knownEnemyUnits.values()) {
        if (eu && eu.type === 'harvester' && this._isEnemyTeam(sim, eu.team)) {
          harvRaidTarget = eu;
          break;
        }
      }
    }
    let harassRaw = 0;
    if (harvRaidChance > 0 && harvRaidTarget && readyCombatCount >= 4 && time >= Math.min(attackGraceSec, 75)) {
      harassRaw = 0.35 + harvRaidChance * 0.85 + (underAttack ? -0.25 : 0.1);
    }
    const harassHarvesters = clamp(harassRaw * w.harassHarvesters * openerMod.harass, 0, 1.3);

    // 7. Late-game finishers: Advance Wonder & Build Superweapon
    let wonderRaw = 0;
    if (!siegeCtx && allowTech && hasTech) {
      const wonderStage = wonder ? (sim?.strategy?.wonderStages?.[wonder.id] ?? wonder.wonderStage ?? 1) : 0;
      if (wonder && wonderStage < 3 && (wonder.buildProgress ?? 1) >= 1) {
        const canStage = credits >= 2200 && alloy >= 750;
        wonderRaw = canStage ? (doomsdayActive ? 1.05 : 0.92) : doomsdayActive ? 0.52 : 0.42;
      } else if (!wonder && doomsdayActive && time >= 140 && (hasSuperweapon || (credits >= 3200 && alloy >= 1000))) {
        wonderRaw = 0.68;
      } else if (!wonder && time >= 380 && credits >= 3400 && alloy >= 1050) {
        wonderRaw = 0.65;
      }
    }
    const advanceWonder = clamp(wonderRaw * w.advanceWonder, 0, 1.35);

    let superRaw = 0;
    const superTimeGate = doomsdayActive ? 50 : siegeRole === 'attacker' ? 220 : 360;
    const swCap = doomsdayActive ? (dd?.catalystCapLimit === null ? 3 : (dd?.catalystCapLimit ?? 2)) : 1;
    const wantAnotherSuperweapon = doomsdayActive ? superweaponCount < swCap : !hasSuperweapon;
    if (allowTech && hasTech && wantAnotherSuperweapon && time >= superTimeGate) {
      const richFactor = clamp((credits - 2800) / 3000, 0, 0.5) + clamp((alloy - 900) / 1100, 0, 0.5);
      if (doomsdayActive) {
        const armsRaceBias = superweaponCount === 0 ? 0.58 : 0.42;
        const saturationNeed = (dd?.knownEnemyShieldDomes?.length || 0) > 0 && superweaponCount < 2 ? 0.25 : 0;
        superRaw = armsRaceBias + saturationNeed + richFactor * 0.5;
      } else if (siegeRole === 'defender') {
        superRaw = credits >= 5200 && alloy >= 1900 ? 0.45 : 0.05;
      } else {
        superRaw = (siegeRole === 'attacker' ? 0.34 : 0.15) + richFactor * 0.72;
      }
    }
    const buildSuperweapon = clamp(superRaw * w.buildSuperweapon, 0, 1.25);

    const scores = {
      defendHome: clamp(defendHome * openerMod.defend, 0, 1.5),
      expandEconomy: clamp(expandEconomy * openerMod.expand, 0, 1.45),
      techUp: clamp(techUp * openerMod.tech, 0, 1.35),
      captureObjectives,
      launchAttack,
      harassHarvesters,
      advanceWonder,
      buildSuperweapon,
    };

    let topGoal = 'expandEconomy';
    let bestScore = -1;
    for (const [key, val] of Object.entries(scores)) {
      if (val > bestScore) {
        bestScore = val;
        topGoal = key;
      }
    }

    const shouldDefend = underAttack || defendHome >= 0.7;
    const shouldExpand = expandEconomy >= 0.52;
    const shouldTech = allowTech && techUp >= 0.52;
    const shouldAttackWave =
      siegeRole === 'defender' || mcvEmergency || (nom?.active && !nom.hasYard)
        ? false
        : allInPush
          ? readyCombatCount >= Math.min(4, targetWaveSize)
          : readyCombatCount >= targetWaveSize && time >= attackGraceSec && !shouldDefend && launchAttack >= 0.45;

    this.lastGoal = {
      topGoal,
      scores,
      personality: this.personalityId,
      opener: this.openerId,
      shouldAttackWave,
      shouldDefend,
      shouldExpand,
      shouldTech,
      allInPush,
      contestKind,
      shouldRelocate,
      mcvEmergency,
      relocationUrgency,
      targetWaveSize,
      readyCombatCount,
      harvRaidTarget,
    };
    return this.lastGoal;
  }

  _pickDoctrineForTeam(
    sim: AISimulationLike | null | undefined,
    snap: Partial<AIPerceptionSnapshot> | null | undefined
  ): string {
    const pair = CANONICAL_DOCTRINES[this.factionId] || CANONICAL_DOCTRINES.ironbloom;
    const siegeRole = (snap?.siegeContext ?? getMonolithSiegeContext(sim, this.teamId))?.role ?? null;
    const openerMod = OPENER_MODIFIERS[this.openerId] || OPENER_MODIFIERS.balanced;
    const preferDefense =
      siegeRole === 'defender'
        ? true
        : siegeRole === 'attacker'
          ? Boolean(snap?.underAttack) && (this.lastGoal?.readyCombatCount ?? 0) < 4
          : this.personality.preferDefensiveDoctrine ||
            openerMod.preferDefensiveDoctrine === true ||
            Boolean(snap?.underAttack) ||
            this.lastGoal?.topGoal === 'defendHome' ||
            this.lastGoal?.topGoal === 'advanceWonder';
    const candidate = preferDefense ? pair.defense : pair.offense;
    if ((DOCTRINES as Record<string, unknown>)[candidate]) return candidate;
    return pair.defense || pair.offense;
  }

  executeStrategicDecisions(
    sim: AISimulationLike | null | undefined,
    perceptionSnap: Partial<AIPerceptionSnapshot> = {},
    goalState: AIBrainState | null = null
  ): StrategicDecisionActions {
    if (!sim || typeof sim.executeNetCommand !== 'function') return {};
    const teamState = sim.teams?.[this.teamId];
    if (!teamState || teamState.defeated) return {};

    this.factionId = teamState.faction || teamState.factionId || this.factionId;
    const goal = goalState || this.lastGoal;
    const snap: Partial<AIPerceptionSnapshot> = perceptionSnap || {};
    const myBuildings = this._getOwnBuildings(sim, snap);
    const siegeCtx = snap.siegeContext ?? getMonolithSiegeContext(sim, this.teamId);
    const siegeRole = siegeCtx?.role ?? null;
    const actions: StrategicDecisionActions = {};

    // 1. Choose branching Doctrine once Tech Lab (Resonance Lab) is completed
    const completedTech = myBuildings.some((b) => b.type === 'tech' && (b.buildProgress ?? 1.0) >= 1.0);
    if (completedTech && !sim.strategy?.doctrines?.[this.teamId]) {
      const doctrineId = this._pickDoctrineForTeam(sim, snap);
      if (doctrineId && sim.executeNetCommand(this.teamId, 'chooseDoctrine', { doctrineId })) {
        actions.doctrineId = doctrineId;
      }
    }

    // 2. Activate Directives (martial_overdrive, silent_grid, scorched_earth — only if researched/unlocked)
    const dirState = sim.strategy?.directives?.[this.teamId];
    const directiveReady = !dirState || (dirState.activeTimer <= 0 && dirState.cooldownTimer <= 0);
    if (directiveReady) {
      let chosenEdict: string | null = null;
      const obsWalls = snap?.observedThreats?.walls || 0;
      const obsSiege = snap?.observedThreats?.siege || 0;
      const directiveMap = DIRECTIVES as Record<string, unknown>;
      const isUnlocked = (id: string): boolean => Boolean(sim.strategy?.isDirectiveUnlocked?.(this.teamId, id));
      const rustbornOrSiegePush =
        (this.factionId === 'rustborn' || this.personalityId === 'siege') &&
        (goal.shouldAttackWave || (goal.readyCombatCount || 0) >= (goal.targetWaveSize || 10));
      if (
        ((siegeRole === 'attacker' &&
          (goal.shouldAttackWave || ((obsWalls >= 1 || obsSiege >= 1) && (goal.readyCombatCount || 0) >= 6))) ||
          (goal.shouldAttackWave && (obsWalls >= 1 || obsSiege >= 1)) ||
          rustbornOrSiegePush) &&
        directiveMap.scorched_earth &&
        isUnlocked('scorched_earth')
      ) {
        chosenEdict = 'scorched_earth';
      } else if (
        (goal.shouldAttackWave ||
          goal.allInPush ||
          (goal.shouldDefend && (goal.readyCombatCount || 0) >= 4) ||
          (siegeRole === 'defender' && siegeCtx && siegeCtx.breachPhase !== 'intact')) &&
        directiveMap.martial_overdrive &&
        isUnlocked('martial_overdrive')
      ) {
        chosenEdict = 'martial_overdrive';
      } else if (
        (goal.topGoal === 'techUp' ||
          goal.shouldTech ||
          this.openerId === 'tech_boom' ||
          this.openerId === 'air_striker' ||
          this.factionId === 'glassbone' ||
          this.factionId === 'aurelia') &&
        !goal.shouldDefend &&
        !snap?.underAttack &&
        (sim.time || 0) >= 75 &&
        directiveMap.silent_grid &&
        isUnlocked('silent_grid')
      ) {
        chosenEdict = 'silent_grid';
      }
      if (chosenEdict && sim.executeNetCommand(this.teamId, 'setDirective', { edictId: chosenEdict })) {
        actions.edictId = chosenEdict;
      }
    }

    // 3. Black Market rebalancing
    if (this._marketCooldown <= 0) {
      const nom = snap.nomadicIntel;
      const ddActive = Boolean(snap.doomsdayIntel?.active || sim.gameMode === 'superweapon_race');
      const hasTech = myBuildings.some((b) => b && b.hp > 0 && b.type === 'tech');
      const credits = teamState.credits || 0;
      const alloy = teamState.alloy || 0;
      const creditCap = teamState.storageCap || 2000;
      const alloyCap = teamState.alloyStorageCap || 1000;
      const hasRefinery = myBuildings.some((b) => b && b.hp > 0 && b.type === 'refinery');
      const alloyBuyFloor = ddActive
        ? hasTech
          ? 950
          : 550
        : siegeRole === 'attacker'
          ? 320
          : siegeRole === 'defender'
            ? 240
            : 120;
      const creditBuyFloor = ddActive ? 1600 : siegeRole ? 1150 : 1400;
      const alloySellFloor = ddActive ? 1600 : siegeRole === 'defender' ? 1100 : 800;
      const emergencyRefSell = Boolean(nom?.active && nom.hasYard && !hasRefinery && credits < 2000 && alloy >= 300);
      if (emergencyRefSell) {
        const sellAlloy = Math.min(350, Math.max(120, Math.round((alloy - 120) * 0.6)));
        if (sim.executeNetCommand(this.teamId, 'tradeMarket', { action: 'sell_alloy', amount: sellAlloy })) {
          actions.marketTrade = { action: 'sell_alloy', amount: sellAlloy };
          this._marketCooldown = 6.0;
        }
      } else if (
        !(nom?.active && (goal.shouldRelocate || !hasRefinery)) &&
        credits > creditBuyFloor &&
        alloy < alloyBuyFloor &&
        alloy < alloyCap - 40
      ) {
        const spendCap = ddActive ? 800 : 500;
        const spendVtx = Math.min(spendCap, Math.max(200, Math.round((credits - 900) * 0.5)));
        if (sim.executeNetCommand(this.teamId, 'tradeMarket', { action: 'buy_alloy', amount: spendVtx })) {
          actions.marketTrade = { action: 'buy_alloy', amount: spendVtx };
          this._marketCooldown = 8.0;
        }
      } else if (alloy > alloySellFloor && credits < (ddActive ? 1100 : 300) && credits < creditCap - 150) {
        const sellAlloy = Math.min(350, Math.max(150, Math.round((alloy - 450) * 0.5)));
        if (sim.executeNetCommand(this.teamId, 'tradeMarket', { action: 'sell_alloy', amount: sellAlloy })) {
          actions.marketTrade = { action: 'sell_alloy', amount: sellAlloy };
          this._marketCooldown = 8.0;
        }
      }
    }

    // 4. Advance owned Wonder when rich
    if (this._wonderCooldown <= 0) {
      const wonder = myBuildings.find((b) => b.type === 'wonder' && (b.buildProgress ?? 1.0) >= 1.0);
      if (wonder) {
        const stage = sim.strategy?.wonderStages?.[wonder.id] ?? wonder.wonderStage ?? 1;
        if (stage < 3 && (teamState.credits || 0) >= 2200 && (teamState.alloy || 0) >= 750) {
          if (sim.executeNetCommand(this.teamId, 'advanceWonder', { buildingId: wonder.id })) {
            actions.advancedWonder = wonder.id;
            this._wonderCooldown = 12.0;
          }
        }
      }
    }

    // AI commanders never take part in diplomacy or bounties: every stance that involves an AI team
    // stays as the lobby set it, and the sim rejects such commands (see canUseDiplomacy).

    return actions;
  }
}
