/**
 * Layer 3 — Utility AI Strategic Brain & Personality Archetypes
 *
 * Non-cheating strategic decision layer for MALFUTURE Cognitive AI 2.0:
 *  - Evaluates normalized (0..1+) utility scores every 1.5s from strict FoW
 *    perception, 36x36 spatial influence maps, and own team economy state.
 *  - Modulates strategic priorities by personality archetype & faction affinity.
 *  - Enforces coordinated wave readiness (NO 1-3 unit trickle attacks).
 *  - Executes high-level strategy commands via `sim.executeNetCommand`:
 *    Branching Doctrines, Directives, Black Market trades, Wonder advancement,
 *    and 3P–6P FFA/alliance Diplomacy & Public Bounties (never betraying fixed allies).
 */

import { FACTIONS } from '../config.js';
import { isNewSceneRuleItem } from '../expansionConfig.js';
import { DOCTRINES, DIRECTIVES } from '../strategySystem.js';
import type { AIInfluenceMap } from './influenceMap.js';
import type {
  AIBuildingState,
  AIDifficultyConfig,
  AIPerceptionSnapshot,
  AISimulationLike,
  AIUnitState,
  KnownEnemyUnit,
} from './perception.js';

export type AIPersonalityId = 'turtle' | 'harass' | 'boom' | 'relic_hunter' | 'siege';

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
  shouldAttackWave: boolean;
  shouldDefend: boolean;
  shouldExpand: boolean;
  shouldTech: boolean;
  targetWaveSize: number;
  readyCombatCount: number;
  harvRaidTarget: KnownEnemyUnit | null;
}

export interface StrategicDecisionActions {
  doctrineId?: string;
  edictId?: string;
  marketTrade?: { action: string; amount: number };
  advancedWonder?: number;
  bountyTarget?: number;
  diplomacy?: { targetTeam: number; stance: string };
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
  seed = 1337
): AIPersonalityId {
  const baseWeights = FACTION_AFFINITY_WEIGHTS[factionId] || FACTION_AFFINITY_WEIGHTS.ironbloom;
  const diffId = typeof difficulty === 'string' ? difficulty : difficulty?.id || 'normal';
  const weights: Record<string, number> = {};
  let total = 0;

  for (let i = 0; i < PERSONALITY_KEYS.length; i++) {
    const k = PERSONALITY_KEYS[i];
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
    roll -= weights[k];
    if (roll <= 0) return k;
  }
  return PERSONALITY_KEYS[0];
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
  evalInterval: number;
  _evalTimer: number;
  _hasEvaluated: boolean;
  _marketCooldown: number;
  _diplomacyCooldown: number;
  _bountyCooldown: number;
  _wonderCooldown: number;
  _initialAllies: Set<number> | null;
  lastGoal: AIBrainState;

  constructor(teamId = 1, factionId = 'ironbloom', diffConfig: AIDifficultyConfig = {}, seed = 1337) {
    this.team = teamId;
    this.teamId = teamId;
    this.factionId = factionId || 'ironbloom';
    this.diffConfig = diffConfig && typeof diffConfig === 'object' ? diffConfig : {};
    this.difficulty = this.diffConfig.id || 'normal';
    this.seed = seed;

    this.personalityId = selectPersonality(this.teamId, this.factionId, this.difficulty, seed);
    this.personality = AI_PERSONALITIES[this.personalityId] || AI_PERSONALITIES.boom;

    this.evalInterval = 1.5;
    this._evalTimer = this.evalInterval; // Evaluate immediately on first call
    this._hasEvaluated = false;

    this._marketCooldown = 0;
    this._diplomacyCooldown = 0;
    this._bountyCooldown = 0;
    this._wonderCooldown = 0;
    this._initialAllies = null;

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
      shouldAttackWave: false,
      shouldDefend: false,
      shouldExpand: true,
      shouldTech: false,
      targetWaveSize: Math.max(6, this.diffConfig.minWaveSize ?? 8),
      readyCombatCount: 0,
      harvRaidTarget: null,
    };
  }

  _recordInitialAllies(sim: AISimulationLike | null | undefined): void {
    if (this._initialAllies || !sim?.teams) return;
    this._initialAllies = new Set<number>();
    for (let i = 0; i < sim.teams.length; i++) {
      if (i === this.teamId) continue;
      if (sim.isAllyTeam?.(this.teamId, i)) {
        this._initialAllies.add(i);
      } else {
        const myA = sim.teams[this.teamId]?.allianceTeam;
        const otA = sim.teams[i]?.allianceTeam;
        if (myA !== undefined && otA !== undefined && myA === otA) {
          this._initialAllies.add(i);
        }
      }
    }
  }

  _isEnemyTeam(sim: AISimulationLike | null | undefined, otherTeam: number | null | undefined): boolean {
    if (otherTeam === undefined || otherTeam === null || otherTeam < 0 || otherTeam === this.teamId) return false;
    if (typeof sim?.isEnemyTeam === 'function') return sim.isEnemyTeam(this.teamId, otherTeam);
    const myA = sim?.teams?.[this.teamId]?.allianceTeam;
    const otA = sim?.teams?.[otherTeam]?.allianceTeam;
    if (myA !== undefined && otA !== undefined) return myA !== otA;
    return otherTeam !== this.teamId;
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
      if (!u || u.hp <= 0 || u.type === 'harvester' || u.type === 'mcv') continue;
      const hpRatio = u.maxHp ? clamp(u.hp / u.maxHp, 0.2, 1.0) : 1.0;
      const tierWeight =
        u.type === 'leviathan'
          ? 5.5
          : u.type === 'railgun' || u.type === 'siege' || u.type === 'gunship'
            ? 2.4
            : u.type === 'tank' || u.type === 'skimmer' || u.type === 'swarmer' || u.type === 'empwalker'
              ? 1.6
              : u.type === 'scout'
                ? 0.75
                : 1.0;
      power += tierWeight * hpRatio;
    }
    return power;
  }

  _estimateObservedThreatPower(snap: Partial<AIPerceptionSnapshot> | null | undefined): number {
    let threat = 0;
    const enemyUnits = snap?.knownEnemyUnits;
    if (enemyUnits && typeof enemyUnits.values === 'function') {
      for (const u of enemyUnits.values()) {
        if (!u) continue;
        threat += u.threatValue ?? 1.25;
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
          b.type === 'sam' ||
          b.type === 'hive' ||
          b.type === 'emptower' ||
          b.type === 'wallturret'
        ) {
          threat += 1.6;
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
    this._diplomacyCooldown = Math.max(0, this._diplomacyCooldown - stepDt);
    this._bountyCooldown = Math.max(0, this._bountyCooldown - stepDt);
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
    this._recordInitialAllies(sim);

    const myBuildings = this._getOwnBuildings(sim, snap);
    const myUnits = this._getOwnUnits(sim, snap);

    let refCount = 0;
    let hasFactory = false;
    let hasRadar = false;
    let hasTech = false;
    let hasSuperweapon = false;
    let wonder: AIBuildingState | null = null;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0) continue;
      if (b.type === 'refinery') refCount++;
      else if (b.type === 'factory') hasFactory = true;
      else if (b.type === 'radar') hasRadar = true;
      else if (b.type === 'tech') hasTech = true;
      else if (b.type === 'superweapon') hasSuperweapon = true;
      else if (b.type === 'wonder') wonder = b;
    }

    let harvCount = 0;
    const combatUnits: AIUnitState[] = [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || u.hp <= 0) continue;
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
      (this.diffConfig.targetHarvesters ?? 2) * (this.personality.economyTargetMult ?? 1.0)
    );
    const targetVtxMin = 500 + (time > 240 ? 450 : 0);
    const targetAlloyMin = 140 + (time > 240 ? 150 : 0);

    const w = this.personality.weights;
    const baseVuln = this._sampleBaseVulnerability(myBuildings, influenceMap);
    const underAttack = Boolean(snap.underAttack || snap.baseThreatPos);

    // 1. Defend Home
    let defendRaw = (underAttack ? 0.85 : 0.08) + baseVuln * 0.65 + (teamState.lowPower ? 0.1 : 0);
    if (underAttack && readyCombatCount < 6) defendRaw += 0.2;
    const defendHome = clamp(defendRaw * w.defendHome, 0, 1.5);

    // 2. Expand Economy
    const harvDeficit = targetHarvs > 0 ? clamp((targetHarvs - harvCount) / targetHarvs, 0, 1) : 0;
    const vtxLag = clamp((targetVtxMin - vtxRateMin) / targetVtxMin, 0, 1);
    const alloyLag = clamp((targetAlloyMin - alloyRateMin) / targetAlloyMin, 0, 1);
    let expandRaw = 0.25 + harvDeficit * 0.42 + (refCount < 2 ? 0.28 : 0) + (vtxLag * 0.25 + alloyLag * 0.25);
    if (time < 150) expandRaw += 0.2;
    const expandEconomy = clamp(expandRaw * w.expandEconomy, 0, 1.45);

    // 3. Tech Up
    const allowTech = this.diffConfig.allowTech !== false;
    let techRaw = 0;
    if (allowTech) {
      const surplus = clamp((credits - 900) / 1800, 0, 0.5) + clamp((alloy - 250) / 700, 0, 0.4);
      const midgameCurve = clamp((time - 90) / 240, 0, 0.45);
      const missingTier = (!hasFactory ? 0.25 : 0) + (!hasRadar ? 0.2 : 0) + (!hasTech ? 0.3 : 0);
      techRaw = 0.1 + surplus * 0.55 + midgameCurve * 0.45 + missingTier * 0.45;
      if (hasTech && credits < 1000) techRaw *= 0.45;
    }
    const techUp = clamp(techRaw * w.techUp, 0, 1.35);

    // 4. Capture Objectives (Salvage Relays, Relics, Caches, Tech Landmarks, Ruins, Crossings/Leaks)
    const sceneRulesOn = sim?.mutators?.sceneRules !== false;
    const bridgesOn = sim?.mutators?.bridges !== false;
    const neutralRelays = (sim?.salvageNodes || []).filter((n) => n && n.owner !== this.teamId).length;
    const exposedRelics = Array.isArray(snap.exposedRelics)
      ? snap.exposedRelics.length
      : (sim?.relics?.relics || []).filter((r) => r && r.exposed && r.carrierId === null && r.socketBuildingId === null)
          .length;
    const knownCaches = Array.isArray(snap.knownCaches) ? snap.knownCaches.length : 0;
    const knownUnownedLandmarks = (Array.isArray(snap.knownLandmarks) ? snap.knownLandmarks : []).filter(
      (l) => l && l.owner !== this.teamId && (sceneRulesOn || !isNewSceneRuleItem('techLandmark', l))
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
        landmarkPressure += needsRecon ? 0.16 : 0.08;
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

    const objPressure =
      Math.min(0.42, neutralRelays * 0.14) +
      Math.min(0.45, exposedRelics * 0.25) +
      Math.min(0.24, knownCaches * 0.1) +
      Math.min(0.48, landmarkPressure) +
      Math.min(0.16, openRuins * 0.08) +
      Math.min(0.14, unsealedLeaks * 0.07) +
      Math.min(0.16, contestedCrossings * 0.08);
    const hasEngineer = myUnits.some((u) => (u.isEngineer || u.type === 'engineer') && u.hp > 0);
    const objReadiness =
      readyCombatCount >= 4 ? 1.0 : (powerShortage && powerLandmarkCount > 0) || hasEngineer ? 0.8 : 0.45;
    const captureObjectives = clamp((0.12 + objPressure) * objReadiness * w.captureObjectives, 0, 1.35);

    // 5. Launch Attack (STRICT anti-trickle: requires full wave readiness & grace elapsed)
    const baseMinWave = Math.max(6, this.diffConfig.minWaveSize ?? 8);
    const targetWaveSize = Math.max(baseMinWave, Math.round(baseMinWave + (this.personality.waveSizeDelta || 0)));
    const attackGraceSec =
      this.diffConfig.attackGraceSec ??
      (this.difficulty === 'easy' ? 240 : this.difficulty === 'normal' ? 160 : this.difficulty === 'hard' ? 110 : 85);
    const myPower = this._estimateArmyPower(combatUnits);
    const enemyPower = Math.max(4, this._estimateObservedThreatPower(snap));
    const powerRatio = myPower / enemyPower;

    let launchRaw = 0.04;
    if (readyCombatCount >= targetWaveSize && time >= attackGraceSec) {
      const sizeBonus = clamp((readyCombatCount - targetWaveSize) / Math.max(4, targetWaveSize), 0, 0.4);
      const ratioScore = clamp((powerRatio - 0.55) * 0.65, 0.12, 0.72);
      launchRaw = 0.36 + ratioScore + sizeBonus - (underAttack ? 0.25 : 0);
    } else if (readyCombatCount < 4 || time < attackGraceSec) {
      launchRaw = 0.02;
    } else {
      launchRaw = 0.12 * clamp(readyCombatCount / targetWaveSize, 0, 1);
    }
    const launchAttack = clamp(launchRaw * w.launchAttack, 0, 1.4);

    // 6. Harass Harvesters (ONLY when difficulty allows AND a scouted enemy harvester exists)
    const harvRaidChance = this.diffConfig.harvRaidChance ?? 0;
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
    const harassHarvesters = clamp(harassRaw * w.harassHarvesters, 0, 1.3);

    // 7. Late-game finishers: Advance Wonder & Build Superweapon
    let wonderRaw = 0;
    if (allowTech && hasTech) {
      const wonderStage = wonder ? (sim?.strategy?.wonderStages?.[wonder.id] ?? wonder.wonderStage ?? 1) : 0;
      if (wonder && wonderStage < 3 && (wonder.buildProgress ?? 1) >= 1) {
        const canStage = credits >= 2200 && alloy >= 750;
        wonderRaw = canStage ? 0.92 : 0.42;
      } else if (!wonder && time >= 420 && credits >= 3800 && alloy >= 1200) {
        wonderRaw = 0.62;
      }
    }
    const advanceWonder = clamp(wonderRaw * w.advanceWonder, 0, 1.35);

    let superRaw = 0;
    if (allowTech && hasTech && !hasSuperweapon && time >= 360) {
      const richFactor = clamp((credits - 2800) / 3000, 0, 0.5) + clamp((alloy - 900) / 1100, 0, 0.5);
      superRaw = 0.15 + richFactor * 0.72;
    }
    const buildSuperweapon = clamp(superRaw * w.buildSuperweapon, 0, 1.25);

    const scores = {
      defendHome,
      expandEconomy,
      techUp,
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
      readyCombatCount >= targetWaveSize && time >= attackGraceSec && !shouldDefend && launchAttack >= 0.45;

    this.lastGoal = {
      topGoal,
      scores,
      personality: this.personalityId,
      shouldAttackWave,
      shouldDefend,
      shouldExpand,
      shouldTech,
      targetWaveSize,
      readyCombatCount,
      harvRaidTarget,
    };
    return this.lastGoal;
  }

  _pickDoctrineForTeam(
    _sim: AISimulationLike | null | undefined,
    snap: Partial<AIPerceptionSnapshot> | null | undefined
  ): string {
    const pair = CANONICAL_DOCTRINES[this.factionId] || CANONICAL_DOCTRINES.ironbloom;
    const preferDefense =
      this.personality.preferDefensiveDoctrine ||
      Boolean(snap?.underAttack) ||
      this.lastGoal?.topGoal === 'defendHome' ||
      this.lastGoal?.topGoal === 'advanceWonder';
    const candidate = preferDefense ? pair.defense : pair.offense;
    if ((DOCTRINES as Record<string, unknown>)[candidate]) return candidate;
    return pair.defense || pair.offense;
  }

  _findRunawayLeader(sim: AISimulationLike | null | undefined): number {
    const teams = sim?.teams || [];
    if (teams.length < 3) return -1;
    let bestTeam = -1;
    let bestScore = 0;

    // 1. Active Wonder Ascendance or high-stage Wonder (public global threat)
    const wv = sim?.strategy?.wonderVictory;
    if (wv?.active && this._isEnemyTeam(sim, wv.team)) {
      return wv.team;
    }

    const relicSummary = sim?.relics?.getHudSummary?.();
    const relicCounts = relicSummary?.teamCounts || {};

    for (let t = 0; t < teams.length; t++) {
      if (!teams[t] || teams[t].defeated || !this._isEnemyTeam(sim, t)) continue;
      let score = 0;
      const rCount = relicCounts[t] || 0;
      if (rCount >= 2) score += rCount * 45;

      // Public Wonder structures (wonders announce globally)
      const buildings = sim?.buildings || [];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (b && b.team === t && b.hp > 0 && b.type === 'wonder') {
          const st = sim?.strategy?.wonderStages?.[b.id] ?? b.wonderStage ?? 1;
          score += 35 + st * 25;
        }
      }

      // Score from public stats (kills/buildings/earned) if leader is ahead
      const st = sim?.stats?.[t];
      if (st) {
        score += (st.kills || 0) * 1.5 + (st.buildingsBuilt || 0) * 2.0;
      }

      if (score > bestScore && score >= 45) {
        bestScore = score;
        bestTeam = t;
      }
    }
    return bestTeam;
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
    this._recordInitialAllies(sim);
    const goal = goalState || this.lastGoal;
    const snap: Partial<AIPerceptionSnapshot> = perceptionSnap || {};
    const myBuildings = this._getOwnBuildings(sim, snap);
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
      const directiveMap = DIRECTIVES as Record<string, unknown>;
      const isUnlocked = (id: string): boolean => Boolean(sim.strategy?.isDirectiveUnlocked?.(this.teamId, id));
      if (goal.shouldAttackWave && obsWalls >= 2 && directiveMap.scorched_earth && isUnlocked('scorched_earth')) {
        chosenEdict = 'scorched_earth';
      } else if (
        (goal.shouldAttackWave || (goal.shouldDefend && (goal.readyCombatCount || 0) >= 5)) &&
        directiveMap.martial_overdrive &&
        isUnlocked('martial_overdrive')
      ) {
        chosenEdict = 'martial_overdrive';
      } else if (
        (goal.topGoal === 'techUp' || goal.shouldTech) &&
        !goal.shouldDefend &&
        (sim.time || 0) >= 90 &&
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
      const credits = teamState.credits || 0;
      const alloy = teamState.alloy || 0;
      const creditCap = teamState.storageCap || 2000;
      const alloyCap = teamState.alloyStorageCap || 1000;
      if (credits > 1400 && alloy < 120 && alloy < alloyCap - 40) {
        const spendVtx = Math.min(450, Math.max(200, Math.round((credits - 1000) * 0.5)));
        if (sim.executeNetCommand(this.teamId, 'tradeMarket', { action: 'buy_alloy', amount: spendVtx })) {
          actions.marketTrade = { action: 'buy_alloy', amount: spendVtx };
          this._marketCooldown = 8.0;
        }
      } else if (alloy > 800 && credits < 300 && credits < creditCap - 150) {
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

    // 5. 3P–6P FFA / Alliance Diplomacy & Bounties on Hard/Brutal (NEVER betray fixed allies)
    const isHardPlus = this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair';
    if (isHardPlus && (sim.teams?.length || 0) >= 3) {
      const leaderTeam = this._findRunawayLeader(sim);
      if (leaderTeam >= 0 && this._bountyCooldown <= 0 && (teamState.credits || 0) >= 1800) {
        const existingContrib = sim.strategy?.bounties?.[leaderTeam]?.contributors?.[this.teamId] || 0;
        if (
          existingContrib === 0 &&
          sim.executeNetCommand(this.teamId, 'postBounty', { targetTeam: leaderTeam, amount: 300 })
        ) {
          actions.bountyTarget = leaderTeam;
          this._bountyCooldown = 35.0;
        }
      }

      if (this._diplomacyCooldown <= 0 && leaderTeam >= 0 && sim.strategy?.getDiplomacy && sim.teams) {
        const teams = sim.teams;
        for (let t = 0; t < teams.length; t++) {
          if (t === this.teamId || t === leaderTeam || teams[t]?.defeated) continue;
          if (this._initialAllies?.has(t)) continue; // Never alter fixed team alliances
          const curStance = sim.strategy.getDiplomacy(this.teamId, t);
          if (curStance === 'war') {
            if (sim.executeNetCommand(this.teamId, 'setDiplomacy', { targetTeam: t, stance: 'ceasefire' })) {
              actions.diplomacy = { targetTeam: t, stance: 'ceasefire' };
              this._diplomacyCooldown = 35.0;
              break;
            }
          }
        }
      }
    }

    return actions;
  }
}
