/**
 * Faction-Aware Asymmetric Commander Power Targeting (15 variants = 3 Powers x 5 Factions).
 *
 * Strictly Fog-of-War pure and side-effect free: reads only live-visible entities,
 * FoW-gated `AIPerceptionSnapshot` beliefs, exposed global relic intel, and own units/buildings.
 * Never mutates simulation state.
 */

import { TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS, POWERS, UNITS } from '../config.js';
import { FACTION_MECHANICS_CONSTANTS } from '../sim/factionMechanics.js';
import { AEGIS_SHIELD_MAX_HP, AEGIS_SHIELD_RADIUS } from '../strategySystem.js';
import type { WeaponDef } from '../types.js';
import type {
  AIBuildingState,
  AIFogLike,
  AIPerceptionSnapshot,
  AITeamState,
  AIUnitState,
  DoomsdayPerceptionIntel,
  KnownEnemyBuilding,
} from './perception.js';

export interface FactionVisibleEnemy {
  id: number;
  type: string;
  x: number;
  z: number;
  team?: number;
  faction?: string;
  flying?: boolean;
  isAir?: boolean;
  category?: string;
  inCover?: boolean;
  hp?: number;
  maxHp?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  radius?: number;
  speed?: number;
  w?: number;
  h?: number;
  hasRelicId?: number | null;
  weapon?: WeaponDef | null;
  isDecoy?: boolean;
  harpoonedTimer?: number;
}

export interface FactionPowerTarget {
  x: number;
  z: number;
  reason: string;
  score?: number;
}

export interface FactionReconContext {
  factionId: string;
  team: number;
  myUnits: readonly AIUnitState[];
  myBuildings: readonly AIBuildingState[];
  visibleUnits: readonly FactionVisibleEnemy[];
  visibleBuildings: readonly FactionVisibleEnemy[];
  knownEnemyBuildings?: readonly KnownEnemyBuilding[];
  perceptionSnap?: Partial<AIPerceptionSnapshot> | null;
  fog?: AIFogLike | null;
  home: { x: number; z: number };
  crisisTarget?: { x: number; z: number } | null;
  attackWaveTarget?: { x: number; z: number } | null;
  isAttacking?: boolean;
  fallbackReconFn?: () => { x: number; z: number } | null;
}

export interface FactionEmpContext {
  factionId: string;
  team: number;
  myUnits: readonly AIUnitState[];
  myBuildings?: readonly AIBuildingState[];
  visibleUnits: readonly FactionVisibleEnemy[];
  visibleBuildings: readonly FactionVisibleEnemy[];
  perceptionSnap?: Partial<AIPerceptionSnapshot> | null;
  fog?: AIFogLike | null;
  home?: { x: number; z: number };
}

export type FactionCatalystKind =
  | 'exposed_power'
  | 'exposed_target'
  | 'weakened_shield'
  | 'saturation_strike'
  | 'core_vault'
  | 'vector_beam'
  | 'slag_breach'
  | 'spore_terraform'
  | 'orbital_lances'
  | 'cluster_barrage';

export interface FactionCatalystPlan {
  x: number;
  z: number;
  salvoCount: number;
  kind: FactionCatalystKind;
  score: number;
  strikesNeeded: number;
  shielded: boolean;
  targetTypes: string[];
  reason: string;
}

export interface FactionCatalystContext {
  factionId: string;
  team: number;
  knownEnemyBuildings: readonly KnownEnemyBuilding[];
  visibleUnits?: readonly FactionVisibleEnemy[];
  myUnits?: readonly AIUnitState[];
  readyCannons?: number;
  doomsdayIntel?: DoomsdayPerceptionIntel | null;
  perceptionSnap?: Partial<AIPerceptionSnapshot> | null;
  home: { x: number; z: number };
  isAllyFn?: (teamA: number, teamB: number) => boolean;
  pendingStrikes?: ReadonlyArray<{ team: number; x: number; z: number }>;
  siegeRole?: string | null;
}

const NON_COMBAT_UNIT_TYPES = new Set(['harvester', 'salvager', 'mcv', 'towrig', 'engineer', 'logistics', 'leviathan']);
const FORTIFICATION_TYPES = new Set([
  'wall',
  'wallturret',
  'wallgate',
  'turret',
  'obelisk',
  'artillery',
  'sam',
  'emptower',
  'hive',
  'sleeper',
]);
const INFANTRY_TYPES = new Set(['droid', 'rocket', 'purge', 'engineer']);
const AURELIA_EMP_BUILDINGS = new Set([
  'aegis_dome',
  'superweapon',
  'wonder',
  'tech',
  'factory',
  'obelisk',
  'artillery',
  'emptower',
  'launchpad',
  'yard',
]);
const SHIELDED_FACTIONS = new Set(['aurelia', 'glassbone']);
const AOE_COMBO_UNITS = new Set(['flamer', 'siege', 'artillery']);
const HIGH_VALUE_FIELD_UNITS = new Set([
  'leviathan',
  'logistics',
  'siege',
  'railgun',
  'swarmer',
  'gunship',
  'tank',
  'skimmer',
]);
const PRODUCTION_WEIGHTS: Readonly<Record<string, number>> = {
  factory: 3.2,
  droidbay: 2.6,
  yard: 2.5,
  helipad: 2.0,
  superweapon: 1.4,
  tech: 1.2,
};

function hypot2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function isLiveVisible(fog: AIFogLike | null | undefined, x: number, z: number): boolean {
  if (!fog) return true;
  if (typeof fog.isWorldVisible === 'function') return fog.isWorldVisible(x, z);
  return true;
}

function isCombatAlly(u: AIUnitState): boolean {
  return u.hp > 0 && !u.garrisonedIn && !u.isDecoy && !u.isEngineer && !u.isMcv && !NON_COMBAT_UNIT_TYPES.has(u.type);
}

function isBuildingOnline(b: AIBuildingState): boolean {
  return b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && !b.poweredOff && (b.empTimer ?? 0) <= 0;
}

function getReconWorldRadius(): number {
  return (POWERS.recon_sweep?.radiusTiles ?? 13) * TILE_SIZE;
}

function getEmpWorldRadius(): number {
  return (POWERS.emp_shockwave?.radiusTiles ?? 5.25) * TILE_SIZE;
}

function filterVisibleEnemies(
  list: readonly FactionVisibleEnemy[] | undefined,
  fog: AIFogLike | null | undefined
): FactionVisibleEnemy[] {
  if (!list || list.length === 0) return [];
  const out: FactionVisibleEnemy[] = [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.isDecoy) continue;
    if (e.hp !== undefined && e.hp <= 0) continue;
    if (!isLiveVisible(fog, e.x, e.z)) continue;
    out.push(e);
  }
  return out;
}

function collectEngagedAllies(
  myUnits: readonly AIUnitState[],
  visibleEnemies: readonly FactionVisibleEnemy[],
  engageRange = 16.5
): AIUnitState[] {
  const engaged: AIUnitState[] = [];
  for (let i = 0; i < myUnits.length; i++) {
    const u = myUnits[i];
    if (!isCombatAlly(u)) continue;
    if (u.attackTargetId != null || u.state === 'ATTACK') {
      engaged.push(u);
      continue;
    }
    for (let j = 0; j < visibleEnemies.length; j++) {
      if (hypot2D(u.x, u.z, visibleEnemies[j].x, visibleEnemies[j].z) <= engageRange) {
        engaged.push(u);
        break;
      }
    }
  }
  return engaged;
}

function pickFallbackRecon(ctx: FactionReconContext): FactionPowerTarget | null {
  const fb = ctx.fallbackReconFn?.();
  if (!fb) return null;
  return { x: fb.x, z: fb.z, reason: 'fog_recon_fallback' };
}

function isNearAny(x: number, z: number, entities: ReadonlyArray<{ x: number; z: number }>, maxDist: number): boolean {
  for (let i = 0; i < entities.length; i++) {
    if (hypot2D(x, z, entities[i].x, entities[i].z) <= maxDist) return true;
  }
  return false;
}

function pickBestWeightedCenter<T extends { x: number; z: number }>(
  candidates: readonly T[],
  scoreFn: (cand: T) => number,
  minScore: number
): { item: T; score: number } | null {
  let best: T | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const s = scoreFn(cand);
    if (s > bestScore) {
      bestScore = s;
      best = cand;
    }
  }
  if (!best || bestScore < minScore) return null;
  return { item: best, score: bestScore };
}

function defaultIsAlly(teamA: number, teamB: number): boolean {
  return teamA === teamB;
}

// ============================================================================
// 1. EMP Cast Eligibility (Fixes Aurelia Radar-Only Global EMP Bug)
// ============================================================================

/**
 * Checks whether a faction can cast `emp_shockwave` right now.
 * Mirrors `src/game/sim/buildingsAndPowers.ts:781-809`:
 * - Aurelia can cast globally in live FoW with just an online `radar` (no `emptower` needed).
 * - All other factions require an online completed `emptower`.
 */
export function canCastFactionEmp(
  factionId: string,
  hasCompletedFn: (buildingType: string) => boolean,
  teamState?: AITeamState | null
): boolean {
  if ((teamState?.powerCooldowns?.emp_shockwave ?? 0) > 0) return false;
  if (teamState?.lowPower) return false;
  if (hasCompletedFn('emptower')) return true;
  if (factionId === 'aurelia' && hasCompletedFn('radar')) return true;
  return false;
}

// ============================================================================
// 2. Asymmetric Recon Sweep Targeting (5 Factions)
// ============================================================================

function pickIronbloomRecon(
  ctx: FactionReconContext,
  visEnemies: readonly FactionVisibleEnemy[],
  engagedAllies: readonly AIUnitState[],
  reconR: number
): FactionPowerTarget | null {
  if (engagedAllies.length < 4) return pickFallbackRecon(ctx);

  const candidates: Array<{ x: number; z: number; isCrisis?: boolean }> = [];
  for (let i = 0; i < visEnemies.length; i++) {
    if (isNearAny(visEnemies[i].x, visEnemies[i].z, engagedAllies, 20.0)) {
      candidates.push({ x: visEnemies[i].x, z: visEnemies[i].z });
    }
  }
  if (ctx.crisisTarget && isNearAny(ctx.crisisTarget.x, ctx.crisisTarget.z, engagedAllies, reconR)) {
    candidates.push({ x: ctx.crisisTarget.x, z: ctx.crisisTarget.z, isCrisis: true });
  }
  if (candidates.length === 0) return pickFallbackRecon(ctx);

  const pick = pickBestWeightedCenter(
    candidates,
    (c) => {
      let score = c.isCrisis ? 5.0 : 0;
      for (let j = 0; j < visEnemies.length; j++) {
        const e = visEnemies[j];
        if (hypot2D(c.x, c.z, e.x, e.z) <= reconR) {
          score += HIGH_VALUE_FIELD_UNITS.has(e.type) || e.type === 'yard' || e.type === 'tech' ? 2.2 : 1.1;
        }
      }
      return score;
    },
    2.0
  );
  if (!pick) return pickFallbackRecon(ctx);
  return { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'ironbloom_thermal_mark' };
}

function pickGlassboneRecon(
  ctx: FactionReconContext,
  visEnemies: readonly FactionVisibleEnemy[],
  engagedAllies: readonly AIUnitState[],
  reconR: number
): FactionPowerTarget | null {
  const activeObelisks = ctx.myBuildings.filter(
    (b) =>
      b.type === 'obelisk' &&
      isBuildingOnline(b) &&
      ((typeof b.cooldown === 'number' && b.cooldown > 0) || isNearAny(b.x, b.z, visEnemies, 22.0))
  );
  if (engagedAllies.length === 0 && activeObelisks.length === 0) {
    return pickFallbackRecon(ctx);
  }

  const tightR = Math.min(reconR, 20.0);
  const centers: Array<{ x: number; z: number }> = [
    ...engagedAllies.map((u) => ({ x: u.x, z: u.z })),
    ...activeObelisks.map((b) => ({ x: b.x, z: b.z })),
  ];
  const pick = pickBestWeightedCenter(
    centers,
    (c) => {
      let score = 0;
      for (let i = 0; i < engagedAllies.length; i++) {
        const u = engagedAllies[i];
        if (hypot2D(c.x, c.z, u.x, u.z) <= tightR) {
          score += HIGH_VALUE_FIELD_UNITS.has(u.type) ? 2.4 : 1.3;
        }
      }
      for (let i = 0; i < activeObelisks.length; i++) {
        if (hypot2D(c.x, c.z, activeObelisks[i].x, activeObelisks[i].z) <= tightR) {
          score += 3.2;
        }
      }
      return score;
    },
    2.2
  );
  if (!pick) return pickFallbackRecon(ctx);
  return { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'glassbone_orbital_mirror' };
}

function pickChitinRecon(
  ctx: FactionReconContext,
  visUnits: readonly FactionVisibleEnemy[],
  engagedAllies: readonly AIUnitState[],
  reconR: number
): FactionPowerTarget | null {
  const exposedRelics = ctx.perceptionSnap?.exposedRelics ?? [];
  for (let i = 0; i < exposedRelics.length; i++) {
    const r = exposedRelics[i];
    if (r.carrierId != null && r.carrierTeam !== ctx.team) {
      return { x: r.x, z: r.z, score: 10.0, reason: 'chitin_prey_scent_carrier' };
    }
  }

  const marchingCount = ctx.myUnits.filter(
    (u) => isCombatAlly(u) && (u.state === 'ATTACK_MOVE' || u.state === 'ATTACK' || u.attackTargetId != null)
  ).length;
  const waveActive = Boolean(ctx.isAttacking || engagedAllies.length >= 3 || marchingCount >= 4);
  if (!waveActive) return pickFallbackRecon(ctx);

  if (visUnits.length > 0) {
    const pick = pickBestWeightedCenter(
      visUnits,
      (c) => {
        let score = 0;
        for (let j = 0; j < visUnits.length; j++) {
          if (hypot2D(c.x, c.z, visUnits[j].x, visUnits[j].z) <= reconR) score += 1.5;
        }
        return score;
      },
      1.5
    );
    if (pick) {
      return { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'chitin_prey_scent_wave' };
    }
  }
  const waveTarget = ctx.crisisTarget ?? ctx.attackWaveTarget;
  if (waveTarget) {
    return { x: waveTarget.x, z: waveTarget.z, score: 4.0, reason: 'chitin_prey_scent_wave' };
  }
  return pickFallbackRecon(ctx);
}

function pickAureliaRecon(
  ctx: FactionReconContext,
  visBuildings: readonly FactionVisibleEnemy[],
  reconR: number
): FactionPowerTarget | null {
  const prodById = new Map<number, { x: number; z: number; weight: number }>();
  const known = ctx.knownEnemyBuildings ?? Array.from(ctx.perceptionSnap?.knownEnemyBuildings?.values() ?? []);
  for (let i = 0; i < known.length; i++) {
    const b = known[i];
    const w = PRODUCTION_WEIGHTS[b.type];
    if (w) prodById.set(b.id, { x: b.x, z: b.z, weight: w });
  }
  for (let i = 0; i < visBuildings.length; i++) {
    const b = visBuildings[i];
    const w = PRODUCTION_WEIGHTS[b.type];
    if (w) prodById.set(b.id, { x: b.x, z: b.z, weight: w });
  }

  const prods = Array.from(prodById.values());
  if (prods.length === 0) return pickFallbackRecon(ctx);

  const pick = pickBestWeightedCenter(
    prods,
    (c) => {
      let score = 0;
      for (let j = 0; j < prods.length; j++) {
        if (hypot2D(c.x, c.z, prods[j].x, prods[j].z) <= reconR) score += prods[j].weight;
      }
      return score;
    },
    2.0
  );
  if (!pick) return pickFallbackRecon(ctx);
  return { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'aurelia_regulatory_freeze' };
}

function pickRustbornRecon(
  ctx: FactionReconContext,
  visUnits: readonly FactionVisibleEnemy[],
  visBuildings: readonly FactionVisibleEnemy[],
  reconR: number
): FactionPowerTarget | null {
  const combatAllies = ctx.myUnits.filter(isCombatAlly);
  if (combatAllies.length === 0) return pickFallbackRecon(ctx);

  const allVis: Array<FactionVisibleEnemy & { isBld: boolean }> = [
    ...visUnits.map((u) => ({ ...u, isBld: false })),
    ...visBuildings.map((b) => ({ ...b, isBld: true })),
  ];
  const imminent = allVis.filter((e) => {
    const nearAlly = isNearAny(e.x, e.z, combatAllies, 18.0);
    if (!nearAlly) return false;
    const hpRatio = e.hp !== undefined && e.maxHp ? e.hp / Math.max(1, e.maxHp) : 1.0;
    const isHarv = e.type === 'harvester' || e.type === 'salvager';
    const nearCrisis = ctx.crisisTarget ? hypot2D(e.x, e.z, ctx.crisisTarget.x, ctx.crisisTarget.z) <= 14.0 : false;
    return !e.isBld || hpRatio < 0.7 || isHarv || nearCrisis;
  });
  if (imminent.length === 0) return pickFallbackRecon(ctx);

  const pick = pickBestWeightedCenter(
    imminent,
    (c) => {
      let score = 0;
      for (let j = 0; j < imminent.length; j++) {
        const e = imminent[j];
        if (hypot2D(c.x, c.z, e.x, e.z) > reconR) continue;
        const hpRatio = e.hp !== undefined && e.maxHp ? e.hp / Math.max(1, e.maxHp) : 1.0;
        if (e.type === 'harvester' || e.type === 'salvager') {
          score += 3.2;
        } else if (hpRatio < 0.7) {
          score += 2.6;
        } else {
          score += e.isBld ? 1.8 : 1.6;
        }
      }
      return score;
    },
    2.2
  );
  if (!pick) return pickFallbackRecon(ctx);
  return { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'rustborn_bounty_mark' };
}

/**
 * Selects a faction-optimized `recon_sweep` coordinate respecting strict FoW.
 */
export function pickFactionReconTarget(ctx: FactionReconContext): FactionPowerTarget | null {
  const reconR = getReconWorldRadius();
  const visUnits = filterVisibleEnemies(ctx.visibleUnits, ctx.fog);
  const visBuildings = filterVisibleEnemies(ctx.visibleBuildings, ctx.fog);
  const visEnemies = [...visUnits, ...visBuildings];
  const engagedAllies = collectEngagedAllies(ctx.myUnits, visEnemies);

  if (ctx.factionId === 'ironbloom') return pickIronbloomRecon(ctx, visEnemies, engagedAllies, reconR);
  if (ctx.factionId === 'glassbone') return pickGlassboneRecon(ctx, visEnemies, engagedAllies, reconR);
  if (ctx.factionId === 'chitin') return pickChitinRecon(ctx, visUnits, engagedAllies, reconR);
  if (ctx.factionId === 'aurelia') return pickAureliaRecon(ctx, visBuildings, reconR);
  if (ctx.factionId === 'rustborn') return pickRustbornRecon(ctx, visUnits, visBuildings, reconR);
  return pickFallbackRecon(ctx);
}

// ============================================================================
// 3. Asymmetric EMP Shockwave Targeting (5 Factions)
// ============================================================================

function getEnemyCarrierIds(snap: Partial<AIPerceptionSnapshot> | null | undefined, team: number): Set<number> {
  const ids = new Set<number>();
  const relics = snap?.exposedRelics ?? [];
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (r.carrierId != null && r.carrierTeam !== team) ids.add(r.carrierId);
  }
  return ids;
}

function isShieldedEnemy(e: FactionVisibleEnemy): boolean {
  if ((e.shieldHp ?? 0) > 0 || (e.maxShieldHp ?? 0) > 0) return true;
  if (e.type === 'aegis_dome') return true;
  if (e.faction && SHIELDED_FACTIONS.has(e.faction)) return true;
  return false;
}

/**
 * Selects a faction-optimized `emp_shockwave` coordinate in live FoW.
 */
export function pickFactionEmpTarget(ctx: FactionEmpContext): FactionPowerTarget | null {
  const empR = getEmpWorldRadius();
  const visUnits = filterVisibleEnemies(ctx.visibleUnits, ctx.fog);
  const visBuildings = filterVisibleEnemies(ctx.visibleBuildings, ctx.fog);

  if (ctx.factionId === 'ironbloom') {
    if (visUnits.length === 0) return null;
    const carrierIds = getEnemyCarrierIds(ctx.perceptionSnap, ctx.team);
    const pick = pickBestWeightedCenter(
      visUnits,
      (c) => {
        let score = 0;
        for (let i = 0; i < visUnits.length; i++) {
          const u = visUnits[i];
          if (hypot2D(c.x, c.z, u.x, u.z) > empR) continue;
          if (carrierIds.has(u.id) || u.hasRelicId != null) {
            score += 5.5;
          } else if (u.type === 'skimmer' || u.type === 'railgun') {
            score += 3.2;
          } else if (u.type === 'leviathan' || u.type === 'logistics') {
            score += u.type === 'leviathan' ? 4.8 : 3.8;
          } else if (u.type === 'tank' || u.flying || u.type === 'siege') {
            score += 2.3;
          } else {
            score += 1.0;
          }
        }
        return score;
      },
      2.0
    );
    return pick ? { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'ironbloom_magnetic_slow' } : null;
  }

  if (ctx.factionId === 'glassbone') {
    const enemyTargets = [
      ...visUnits,
      ...visBuildings.filter((b) => b.type === 'aegis_dome' || b.type === 'obelisk' || b.type === 'artillery'),
    ];
    const offPick = pickBestWeightedCenter(
      enemyTargets,
      (c) => {
        let score = 0;
        for (let i = 0; i < enemyTargets.length; i++) {
          const e = enemyTargets[i];
          if (hypot2D(c.x, c.z, e.x, e.z) > empR) continue;
          score += e.flying || HIGH_VALUE_FIELD_UNITS.has(e.type) || e.type === 'aegis_dome' ? 2.1 : 1.0;
        }
        return score;
      },
      2.0
    );

    const visAll = [...visUnits, ...visBuildings];
    const threatenedAllies = ctx.myUnits.filter((u) => {
      if (!isCombatAlly(u) || u.hasRelicId != null || u.stealthed) return false;
      const takingFire = u.hp < u.maxHp * 0.88 || (u.hitFlash ?? 0) > 0;
      return takingFire || isNearAny(u.x, u.z, visAll, 16.0);
    });
    const cloakPick = pickBestWeightedCenter(
      threatenedAllies,
      (c) => {
        let score = 0;
        for (let i = 0; i < threatenedAllies.length; i++) {
          const u = threatenedAllies[i];
          if (hypot2D(c.x, c.z, u.x, u.z) > empR) continue;
          const takingFire = u.hp < u.maxHp * 0.85 || (u.hitFlash ?? 0) > 0;
          score += takingFire ? 2.4 : 1.5;
        }
        for (let i = 0; i < visAll.length; i++) {
          if (hypot2D(c.x, c.z, visAll[i].x, visAll[i].z) <= empR)
            score += visAll[i].type === 'leviathan' || visAll[i].type === 'logistics' ? 3.5 : 1.2;
        }
        return score;
      },
      2.2
    );

    if (cloakPick && (!offPick || cloakPick.score >= offPick.score)) {
      return {
        x: cloakPick.item.x,
        z: cloakPick.item.z,
        score: cloakPick.score,
        reason: 'glassbone_instant_cloak',
      };
    }
    if (offPick) {
      return { x: offPick.item.x, z: offPick.item.z, score: offPick.score, reason: 'glassbone_optical_jam' };
    }
    return null;
  }

  if (ctx.factionId === 'chitin') {
    const healPerUnit = FACTION_MECHANICS_CONSTANTS.chitin.empBioHealAmount;
    const damagedAllies = ctx.myUnits.filter((u) => u.hp > 0 && !u.garrisonedIn && !u.isDecoy && u.maxHp - u.hp > 10);
    const combatAllies = ctx.myUnits.filter(isCombatAlly);
    const engagedAllies = collectEngagedAllies(combatAllies, [...visUnits, ...visBuildings], 14.0);
    const centers: Array<{ x: number; z: number }> = [
      ...visUnits.map((u) => ({ x: u.x, z: u.z })),
      ...damagedAllies.map((u) => ({ x: u.x, z: u.z })),
      ...engagedAllies.map((u) => ({ x: u.x, z: u.z })),
    ];
    if (centers.length === 0) return null;

    const pick = pickBestWeightedCenter(
      centers,
      (c) => {
        let healScore = 0;
        let healedCount = 0;
        for (let i = 0; i < damagedAllies.length; i++) {
          const u = damagedAllies[i];
          if (hypot2D(c.x, c.z, u.x, u.z) <= empR) {
            healScore += Math.min(u.maxHp - u.hp, healPerUnit) / 25.0;
            healedCount++;
          }
        }
        let enemyScore = 0;
        let enemyHits = 0;
        for (let i = 0; i < visUnits.length; i++) {
          const e = visUnits[i];
          if (hypot2D(c.x, c.z, e.x, e.z) <= empR) {
            enemyScore += e.flying || HIGH_VALUE_FIELD_UNITS.has(e.type) ? 2.4 : 1.5;
            enemyHits++;
          }
        }
        for (let i = 0; i < visBuildings.length; i++) {
          const b = visBuildings[i];
          if (hypot2D(c.x, c.z, b.x, b.z) <= empR && FORTIFICATION_TYPES.has(b.type)) {
            enemyScore += 1.2;
            enemyHits++;
          }
        }
        const brawlBonus = healedCount > 0 && enemyHits > 0 ? 1.8 : 0;
        return healScore + enemyScore + brawlBonus;
      },
      2.2
    );
    return pick ? { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'chitin_biostatic_pulse' } : null;
  }

  if (ctx.factionId === 'aurelia') {
    const targets = [...visUnits, ...visBuildings.filter((b) => AURELIA_EMP_BUILDINGS.has(b.type))];
    if (targets.length === 0) return null;

    const pick = pickBestWeightedCenter(
      targets,
      (c) => {
        let score = 0;
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          if (hypot2D(c.x, c.z, t.x, t.z) > empR) continue;
          if (t.type === 'aegis_dome') score += 4.6;
          else if (t.type === 'superweapon' || t.type === 'wonder') score += 4.2;
          else if (t.type === 'tech') score += 3.2;
          else if (t.type === 'leviathan') score += 3.5;
          else if (t.flying || HIGH_VALUE_FIELD_UNITS.has(t.type) || AURELIA_EMP_BUILDINGS.has(t.type)) score += 2.3;
          else score += 1.0;
          if ((t.shieldHp ?? 0) > 0) score += 1.4;
        }
        return score;
      },
      2.0
    );
    return pick ? { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'aurelia_ion_lockout' } : null;
  }

  if (ctx.factionId === 'rustborn') {
    const targets = [...visUnits, ...visBuildings.filter((b) => b.type === 'aegis_dome')];
    if (targets.length === 0) return null;

    const aoeUnits = ctx.myUnits.filter((u) => isCombatAlly(u) && AOE_COMBO_UNITS.has(u.type));
    const aoeArtillery = (ctx.myBuildings ?? []).filter((b) => b.type === 'artillery' && isBuildingOnline(b));

    const pick = pickBestWeightedCenter(
      targets,
      (c) => {
        const hasAoeSupport = isNearAny(c.x, c.z, aoeUnits, 18.0) || isNearAny(c.x, c.z, aoeArtillery, 28.0);
        let score = 0;
        for (let i = 0; i < targets.length; i++) {
          const t = targets[i];
          if (hypot2D(c.x, c.z, t.x, t.z) > empR) continue;
          score += t.type === 'aegis_dome' ? 3.2 : HIGH_VALUE_FIELD_UNITS.has(t.type) || t.flying ? 2.1 : 1.0;
          if (isShieldedEnemy(t)) score += t.type === 'aegis_dome' ? 2.4 : 1.9;
          if (hasAoeSupport && !t.flying && t.type !== 'aegis_dome') score += 1.3;
        }
        return score;
      },
      2.0
    );
    return pick ? { x: pick.item.x, z: pick.item.z, score: pick.score, reason: 'rustborn_magnetic_vortex' } : null;
  }

  return null;
}

// ============================================================================
// 4. Unified Asymmetric Catalyst Strike Targeting (Skirmish + Doomsday)
// ============================================================================

interface BuildingTargetEntry {
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  w: number;
  h: number;
  hpEst: number;
  maxHp: number;
  shieldHpEst?: number;
  maxShieldHp?: number;
  poweredOff?: boolean;
  empDisabled?: boolean;
  wonderStage?: number;
  holdsCore: boolean;
}

function buildUnifiedBuildingList(
  ctx: FactionCatalystContext,
  isAlly: (a: number, b: number) => boolean
): BuildingTargetEntry[] {
  const coreHolderIds = new Set<number>();
  const synthCoreHolders: BuildingTargetEntry[] = [];
  const relics = [
    ...(ctx.perceptionSnap?.exposedRelics ?? []),
    ...(ctx.perceptionSnap?.knownRelics ?? []).filter((r) => r.exposed || r.socketBuildingId != null),
  ];
  const seenRelicBlds = new Set<number>();
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (r.socketBuildingId == null || isAlly(ctx.team, r.socketTeam)) continue;
    coreHolderIds.add(r.socketBuildingId);
    if (!seenRelicBlds.has(r.socketBuildingId)) {
      seenRelicBlds.add(r.socketBuildingId);
      synthCoreHolders.push({
        id: r.socketBuildingId,
        type: 'yard',
        team: r.socketTeam,
        x: r.x,
        z: r.z,
        w: 3,
        h: 3,
        hpEst: 2400,
        maxHp: 2400,
        holdsCore: true,
      });
    }
  }

  const knownIds = new Set<number>();
  const out: BuildingTargetEntry[] = [];
  for (let i = 0; i < ctx.knownEnemyBuildings.length; i++) {
    const b = ctx.knownEnemyBuildings[i];
    if (!b) continue;
    knownIds.add(b.id);
    out.push({
      id: b.id,
      type: b.type,
      team: b.team,
      x: b.x,
      z: b.z,
      w: b.w || 2,
      h: b.h || 2,
      hpEst: b.hpEst,
      maxHp: b.maxHp,
      shieldHpEst: b.shieldHpEst,
      maxShieldHp: b.maxShieldHp,
      poweredOff: b.poweredOff,
      empDisabled: b.empDisabled,
      wonderStage: b.wonderStage,
      holdsCore: coreHolderIds.has(b.id),
    });
  }
  for (let i = 0; i < synthCoreHolders.length; i++) {
    if (!knownIds.has(synthCoreHolders[i].id)) {
      out.push(synthCoreHolders[i]);
    }
  }
  return out;
}

function baseBuildingStrikeValue(b: BuildingTargetEntry, enemyHasShieldsOrSilo: boolean): number {
  let val = 12;
  if (b.type === 'wonder') {
    const stage = b.wonderStage ?? 1;
    val = 68 + (stage >= 3 ? 35 : stage >= 2 ? 12 : 0);
  } else if (b.type === 'superweapon') {
    val = 60;
  } else if (b.type === 'power' || b.type === 'geotap') {
    val = enemyHasShieldsOrSilo ? 54 : 24;
  } else if (b.type === 'tech') {
    val = 38;
  } else if (b.type === 'launchpad') {
    val = 34;
  } else if (b.type === 'aegis_dome') {
    val = 32;
  } else if (b.type === 'yard') {
    val = 30;
  } else if (b.type === 'factory' || b.type === 'helipad' || b.type === 'repairbay') {
    val = 26;
  } else if (b.type === 'artillery') {
    val = 22;
  } else if (b.type === 'obelisk' || b.type === 'emptower' || b.type === 'sam' || b.type === 'hive') {
    val = 18;
  }
  if (b.holdsCore) val += 120;
  return val;
}

function findCoveringDome(
  b: { id: number; team: number; x: number; z: number },
  activeDomes: readonly BuildingTargetEntry[],
  isAlly: (a: number, b: number) => boolean
): BuildingTargetEntry | null {
  const domeR2 = AEGIS_SHIELD_RADIUS * AEGIS_SHIELD_RADIUS;
  let bestDome: BuildingTargetEntry | null = null;
  let bestPool = 0;
  for (let i = 0; i < activeDomes.length; i++) {
    const dome = activeDomes[i];
    if (!isAlly(dome.team, b.team)) continue;
    const dx = b.x - dome.x;
    const dz = b.z - dome.z;
    const dSq = b.id === dome.id ? 0 : dx * dx + dz * dz;
    if (dSq > domeR2) continue;
    const pool = dome.shieldHpEst ?? dome.maxShieldHp ?? AEGIS_SHIELD_MAX_HP;
    if (pool > bestPool) {
      bestPool = pool;
      bestDome = dome;
    }
  }
  return bestDome;
}

function isInboundAlready(
  pending: ReadonlyArray<{ team: number; x: number; z: number }>,
  team: number,
  x: number,
  z: number,
  radius: number
): boolean {
  for (let i = 0; i < pending.length; i++) {
    const p = pending[i];
    if (p && p.team === team && hypot2D(p.x, p.z, x, z) <= radius) return true;
  }
  return false;
}

interface CatalystEvalEnv {
  ctx: FactionCatalystContext;
  buildings: readonly BuildingTargetEntry[];
  visUnits: readonly FactionVisibleEnemy[];
  activeDomes: readonly BuildingTargetEntry[];
  enemyHasShieldsOrSilo: ReadonlySet<number>;
  readyCannons: number;
  isAlly: (a: number, b: number) => boolean;
  pending: ReadonlyArray<{ team: number; x: number; z: number }>;
}

function isPointNearSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  maxDist: number
): boolean {
  const segX = bx - ax;
  const segZ = bz - az;
  const segLenSq = segX * segX + segZ * segZ;
  if (segLenSq < 1e-8) return hypot2D(px, pz, ax, az) <= maxDist;
  const proj = ((px - ax) * segX + (pz - az) * segZ) / segLenSq;
  if (proj < 0 || proj > 1) return false;
  return hypot2D(px, pz, ax + proj * segX, az + proj * segZ) <= maxDist;
}

function buildShieldBreakPlan(
  env: CatalystEvalEnv,
  cx: number,
  cz: number,
  domeDrain: ReadonlyMap<number, number>,
  shieldedVal: number,
  distPen: number,
  targetTypes: string[],
  reason: string,
  scoreFactor = 0.92
): FactionCatalystPlan | null {
  if (shieldedVal <= 0 || domeDrain.size === 0) return null;
  let reqStrikes = 1;
  domeDrain.forEach((drainPerHit, domeId) => {
    const matching = env.activeDomes.find((d) => d.id === domeId);
    const shieldPool = matching?.shieldHpEst ?? matching?.maxShieldHp ?? AEGIS_SHIELD_MAX_HP;
    reqStrikes = Math.max(reqStrikes, Math.ceil((shieldPool + 40) / Math.max(1, drainPerHit)));
  });
  if (reqStrikes > env.readyCannons) return null;
  const kind: FactionCatalystKind = reqStrikes > 1 ? 'saturation_strike' : 'weakened_shield';
  const mult = reqStrikes > 1 ? scoreFactor : Math.min(0.96, scoreFactor + 0.04);
  return {
    x: cx,
    z: cz,
    salvoCount: reqStrikes,
    kind,
    score: shieldedVal * mult - (reqStrikes - 1) * 4 - distPen,
    strikesNeeded: reqStrikes,
    shielded: true,
    targetTypes,
    reason,
  };
}

function keepBetterPlan(
  current: FactionCatalystPlan | null,
  candidate: FactionCatalystPlan | null
): FactionCatalystPlan | null {
  if (!candidate) return current;
  if (!current || candidate.score > current.score) return candidate;
  return current;
}

function generateCatalystCandidates(env: CatalystEvalEnv, includeUnits: boolean): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = [];
  const { buildings, visUnits, isAlly } = env;
  for (let i = 0; i < buildings.length; i++) {
    const a = buildings[i];
    out.push({ x: a.x, z: a.z });
    for (let j = i + 1; j < buildings.length; j++) {
      const b = buildings[j];
      if (!isAlly(a.team, b.team)) continue;
      if (hypot2D(a.x, a.z, b.x, b.z) <= 16.0) {
        out.push({ x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 });
      }
    }
  }
  if (includeUnits) {
    for (let i = 0; i < visUnits.length; i++) {
      out.push({ x: visUnits[i].x, z: visUnits[i].z });
    }
  }
  return out;
}

function pickBestCatalystCandidate(
  env: CatalystEvalEnv,
  candidates: ReadonlyArray<{ x: number; z: number }>,
  inboundRadius: number,
  evalPoint: (cx: number, cz: number) => FactionCatalystPlan | null
): FactionCatalystPlan | null {
  let best: FactionCatalystPlan | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const { x, z } = candidates[i];
    if (isInboundAlready(env.pending, env.ctx.team, x, z, inboundRadius)) continue;
    best = keepBetterPlan(best, evalPoint(x, z));
  }
  return best;
}

function evaluateGlassboneVectorCatalyst(env: CatalystEvalEnv): FactionCatalystPlan | null {
  const { ctx, buildings, visUnits, activeDomes, enemyHasShieldsOrSilo, isAlly } = env;
  const C = FACTION_MECHANICS_CONSTANTS.glassbone;
  const halfLen = C.catalystVectorTiles * TILE_SIZE * 0.5;
  const halfWidth = C.catalystVectorHalfWidth;
  const baseDmg = POWERS.catalyst_strike?.damage ?? 800;

  return pickBestCatalystCandidate(env, generateCatalystCandidates(env, true), 7.5, (cx, cz) => {
    const vx = cx - ctx.home.x;
    const vz = cz - ctx.home.z;
    const vLen = Math.hypot(vx, vz);
    const dirX = vLen > 0.5 ? vx / vLen : 1;
    const dirZ = vLen > 0.5 ? vz / vLen : 0;
    const ax = clamp(cx - dirX * halfLen, 1, WORLD_SIZE - 1);
    const az = clamp(cz - dirZ * halfLen, 1, WORLD_SIZE - 1);
    const bx = clamp(cx + dirX * halfLen, 1, WORLD_SIZE - 1);
    const bz = clamp(cz + dirZ * halfLen, 1, WORLD_SIZE - 1);

    let unshieldedVal = 0;
    let shieldedVal = 0;
    let hitsCore = false;
    const domeDrain = new Map<number, number>();
    const targetTypes: string[] = [];

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isPointNearSegment(b.x, b.z, ax, az, bx, bz, halfWidth + Math.max(b.w, b.h) * 0.6)) continue;
      targetTypes.push(b.type);
      if (b.holdsCore) hitsCore = true;
      const val = baseBuildingStrikeValue(b, enemyHasShieldsOrSilo.has(b.team));
      const dome = findCoveringDome(b, activeDomes, isAlly);
      if (dome) {
        domeDrain.set(dome.id, (domeDrain.get(dome.id) ?? 0) + baseDmg);
        shieldedVal += val;
      } else {
        unshieldedVal += val;
      }
    }
    for (let i = 0; i < visUnits.length; i++) {
      const u = visUnits[i];
      if (!isPointNearSegment(u.x, u.z, ax, az, bx, bz, halfWidth + (u.radius ?? 0.5))) continue;
      targetTypes.push(u.type);
      unshieldedVal += HIGH_VALUE_FIELD_UNITS.has(u.type) ? 20 : 9;
    }

    if (targetTypes.length === 0) return null;
    const distPen = hypot2D(cx, cz, ctx.home.x, ctx.home.z) * 0.03;

    if (unshieldedVal >= 18) {
      return {
        x: cx,
        z: cz,
        salvoCount: 1,
        kind: hitsCore ? 'core_vault' : 'vector_beam',
        score: unshieldedVal - distPen,
        strikesNeeded: 1,
        shielded: false,
        targetTypes,
        reason: hitsCore ? 'glassbone_vector_core_vault' : 'glassbone_vector_corridor',
      };
    }
    return buildShieldBreakPlan(
      env,
      cx,
      cz,
      domeDrain,
      shieldedVal,
      distPen,
      targetTypes,
      'glassbone_vector_shield_break'
    );
  });
}

function evaluateAureliaLanceCatalyst(env: CatalystEvalEnv): FactionCatalystPlan | null {
  const { ctx, buildings, visUnits, activeDomes, enemyHasShieldsOrSilo, isAlly } = env;
  const C = FACTION_MECHANICS_CONSTANTS.aurelia;
  const scanR = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE * 2.4;

  return pickBestCatalystCandidate(env, generateCatalystCandidates(env, true), 7.5, (cx, cz) => {
    const pool: Array<{
      id: number;
      type: string;
      team: number;
      x: number;
      z: number;
      isBld: boolean;
      rawValue: number;
      tacScore: number;
      holdsCore: boolean;
    }> = [];

    for (let i = 0; i < visUnits.length; i++) {
      const u = visUnits[i];
      if (hypot2D(cx, cz, u.x, u.z) > scanR) continue;
      const uDef = UNITS[u.type];
      const rawValue = (uDef?.cost ?? 200) + (uDef?.alloyCost ?? 0) * 2 + (u.hp ?? uDef?.hp ?? 400) * 0.25;
      let tacScore =
        u.type === 'leviathan'
          ? 65
          : u.type === 'siege' || u.type === 'railgun'
            ? 38
            : HIGH_VALUE_FIELD_UNITS.has(u.type)
              ? 24
              : 10;
      if (isShieldedEnemy(u)) tacScore *= 1.3;
      pool.push({
        id: u.id,
        type: u.type,
        team: u.team ?? -1,
        x: u.x,
        z: u.z,
        isBld: false,
        rawValue,
        tacScore,
        holdsCore: false,
      });
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (hypot2D(cx, cz, b.x, b.z) > scanR) continue;
      const bDef = BUILDINGS[b.type];
      const rawValue = (bDef?.cost ?? 400) + (bDef?.alloyCost ?? 0) * 2 + (b.hpEst || b.maxHp) * 0.2;
      const tacScore = baseBuildingStrikeValue(b, enemyHasShieldsOrSilo.has(b.team));
      pool.push({
        id: b.id,
        type: b.type,
        team: b.team,
        x: b.x,
        z: b.z,
        isBld: true,
        rawValue,
        tacScore,
        holdsCore: b.holdsCore,
      });
    }
    if (pool.length === 0) return null;

    pool.sort((a, b) => b.rawValue - a.rawValue || a.id - b.id);
    const lanceDmg = C.catalystLanceDamage * C.catalystLanceShieldMult;
    const domeDrain = new Map<number, number>();
    let unshieldedVal = 0;
    let shieldedVal = 0;
    let hitsCore = false;
    const targetTypes: string[] = [];

    for (let s = 0; s < C.catalystLanceCount; s++) {
      const pick = pool[s] ?? pool[0];
      targetTypes.push(pick.type);
      if (pick.holdsCore) hitsCore = true;
      const dome = pick.isBld ? findCoveringDome(pick, activeDomes, isAlly) : null;
      if (dome) {
        domeDrain.set(dome.id, (domeDrain.get(dome.id) ?? 0) + lanceDmg);
        shieldedVal += pick.tacScore;
      } else {
        unshieldedVal += pick.tacScore;
      }
    }

    const distPen = hypot2D(cx, cz, ctx.home.x, ctx.home.z) * 0.025;
    if (unshieldedVal >= 22) {
      return {
        x: cx,
        z: cz,
        salvoCount: 1,
        kind: hitsCore ? 'core_vault' : 'orbital_lances',
        score: unshieldedVal - distPen,
        strikesNeeded: 1,
        shielded: false,
        targetTypes,
        reason: hitsCore ? 'aurelia_lances_core_vault' : 'aurelia_pinpoint_lances',
      };
    }
    return buildShieldBreakPlan(
      env,
      cx,
      cz,
      domeDrain,
      shieldedVal,
      distPen,
      targetTypes,
      'aurelia_lances_shield_break',
      0.94
    );
  });
}

function evaluateChitinSporeCatalyst(env: CatalystEvalEnv): FactionCatalystPlan | null {
  const { ctx, buildings, visUnits } = env;
  const sporeR = 8.0;
  const combatAllies = (ctx.myUnits ?? []).filter(isCombatAlly);
  const contestedAnchors: Array<{ x: number; z: number }> = [
    ...(ctx.perceptionSnap?.knownChokes ?? []).map((c) => ({ x: c.x, z: c.z })),
    ...(ctx.perceptionSnap?.knownRelays ?? []).filter((r) => r.owner !== ctx.team).map((r) => ({ x: r.x, z: r.z })),
    ...(ctx.perceptionSnap?.knownSacredSites ?? [])
      .filter((s) => s.owner !== ctx.team)
      .map((s) => ({ x: s.x, z: s.z })),
  ];
  const candidates = [...generateCatalystCandidates(env, true), ...contestedAnchors];

  return pickBestCatalystCandidate(env, candidates, sporeR, (cx, cz) => {
    let score = 0;
    let hitsCore = false;
    const targetTypes: string[] = [];

    for (let i = 0; i < visUnits.length; i++) {
      const u = visUnits[i];
      if (u.flying || hypot2D(cx, cz, u.x, u.z) > sporeR) continue;
      targetTypes.push(u.type);
      score += INFANTRY_TYPES.has(u.type) ? 24 : 14;
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (hypot2D(cx, cz, b.x, b.z) > sporeR + Math.max(b.w, b.h) * 0.6) continue;
      targetTypes.push(b.type);
      if (b.holdsCore) {
        hitsCore = true;
        score += 120;
      } else if (FORTIFICATION_TYPES.has(b.type)) {
        score += 20;
      } else {
        score += 8;
      }
    }
    if (targetTypes.length === 0) return null;

    if (isNearAny(cx, cz, contestedAnchors, 10.0)) score += 22;
    if (isNearAny(cx, cz, combatAllies, 26.0)) score += 16;

    const finalScore = score - hypot2D(cx, cz, ctx.home.x, ctx.home.z) * 0.02;
    if (finalScore < 24) return null;
    return {
      x: cx,
      z: cz,
      salvoCount: 1,
      kind: hitsCore ? 'core_vault' : 'spore_terraform',
      score: finalScore,
      strikesNeeded: 1,
      shielded: false,
      targetTypes,
      reason: hitsCore ? 'chitin_spore_core_vault' : 'chitin_spore_terraform',
    };
  });
}

/**
 * Unified Catalyst Strike planner across Skirmish and Doomsday (no `doomsdayActive` gate).
 * Models Aegis Dome shield HP avoidance/saturation, pairwise splash clustering, core-holding
 * vaults (+120 even via exposed relic coords under FoW), and all 5 faction Catalyst mechanics.
 */
export function pickFactionCatalystTarget(ctx: FactionCatalystContext): FactionCatalystPlan | null {
  const readyCannons = ctx.readyCannons ?? 1;
  if (readyCannons <= 0) return null;

  const isAlly = ctx.isAllyFn ?? defaultIsAlly;
  const buildings = buildUnifiedBuildingList(ctx, isAlly);
  const visUnits = filterVisibleEnemies(ctx.visibleUnits, null);
  if (buildings.length === 0 && visUnits.length === 0) return null;

  const enemyLowPowerByTeam = new Map<number, boolean>();
  const ddEnemies = ctx.doomsdayIntel?.globalTelemetry ? ctx.doomsdayIntel.enemies : undefined;
  if (Array.isArray(ddEnemies)) {
    for (let i = 0; i < ddEnemies.length; i++) {
      enemyLowPowerByTeam.set(ddEnemies[i].team, Boolean(ddEnemies[i].lowPower));
    }
  }

  const activeDomes: BuildingTargetEntry[] = [];
  const enemyHasShieldsOrSilo = new Set<number>();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.type === 'aegis_dome' || b.type === 'superweapon' || b.type === 'wonder') {
      enemyHasShieldsOrSilo.add(b.team);
    }
    if (b.type !== 'aegis_dome' || b.poweredOff || b.empDisabled || enemyLowPowerByTeam.get(b.team)) continue;
    const pool = b.shieldHpEst ?? b.maxShieldHp ?? AEGIS_SHIELD_MAX_HP;
    if (pool > 0) activeDomes.push(b);
  }

  const env: CatalystEvalEnv = {
    ctx,
    buildings,
    visUnits,
    activeDomes,
    enemyHasShieldsOrSilo,
    readyCannons,
    isAlly,
    pending: ctx.pendingStrikes ?? [],
  };

  if (ctx.factionId === 'glassbone') return evaluateGlassboneVectorCatalyst(env);
  if (ctx.factionId === 'aurelia') return evaluateAureliaLanceCatalyst(env);
  if (ctx.factionId === 'chitin') return evaluateChitinSporeCatalyst(env);

  // Ironbloom (Slag-Hammer) & Rustborn (Cluster Barrage + Crater Mines) + generic fallback
  const strikeR = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE;
  const baseDmg =
    ctx.factionId === 'ironbloom'
      ? FACTION_MECHANICS_CONSTANTS.ironbloom.catalystDamage
      : (POWERS.catalyst_strike?.damage ?? 800);
  const combatAllies = (ctx.myUnits ?? []).filter(isCombatAlly);
  const chokes = [
    ...(ctx.perceptionSnap?.knownChokes ?? []).map((c) => ({ x: c.x, z: c.z })),
    ...(ctx.perceptionSnap?.knownBridges ?? []).map((b) => ({ x: b.x, z: b.z })),
  ];
  const candidates = generateCatalystCandidates(env, false);
  let best: FactionCatalystPlan | null = null;

  for (let ci = 0; ci < candidates.length; ci++) {
    const { x: cx, z: cz } = candidates[ci];
    if (isInboundAlready(env.pending, ctx.team, cx, cz, strikeR)) continue;

    const domeDrain = new Map<number, number>();
    let unshieldedVal = 0;
    let shieldedVal = 0;
    let hasExposedPower = false;
    let maxExposedPowerHp = 0;
    let hitsCore = false;
    let factionBonus = 0;
    let fortCount = 0;
    let chokeClusterBonus = 0;
    const targetTypes: string[] = [];

    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      const lim = strikeR + Math.max(b.w, b.h) * 0.8;
      const d = hypot2D(b.x, b.z, cx, cz);
      if (d > lim) continue;

      targetTypes.push(b.type);
      if (b.holdsCore) hitsCore = true;
      const falloff = 1.0 - 0.35 * clamp(d / lim, 0, 1);
      const dmg = baseDmg * falloff;
      let val = baseBuildingStrikeValue(b, enemyHasShieldsOrSilo.has(b.team));

      if (ctx.factionId === 'ironbloom' && FORTIFICATION_TYPES.has(b.type)) {
        fortCount++;
        val += 10;
      }
      if (ctx.factionId === 'rustborn') {
        if (b.type === 'repairbay') chokeClusterBonus += 28;
        else if (b.type === 'factory' || b.type === 'droidbay' || b.type === 'helipad') chokeClusterBonus += 18;
        else if (b.type === 'wallgate') chokeClusterBonus += 22;
      }

      const dome = findCoveringDome(b, activeDomes, isAlly);
      if (dome) {
        domeDrain.set(dome.id, (domeDrain.get(dome.id) ?? 0) + dmg);
        shieldedVal += val * falloff;
      } else {
        unshieldedVal += val * falloff;
        if (b.type === 'power' || b.type === 'geotap') {
          hasExposedPower = true;
          if (b.hpEst > maxExposedPowerHp) maxExposedPowerHp = b.hpEst;
        }
      }
    }

    if (targetTypes.length === 0) continue;

    let unitHits = 0;
    for (let ui = 0; ui < visUnits.length; ui++) {
      const u = visUnits[ui];
      if (hypot2D(cx, cz, u.x, u.z) <= strikeR) {
        unitHits++;
        unshieldedVal += ctx.factionId === 'rustborn' && !u.flying ? 10 : 6;
      }
    }

    if (ctx.factionId === 'ironbloom' && (fortCount > 0 || hitsCore)) {
      const waveNear = combatAllies.filter((u) => hypot2D(u.x, u.z, cx, cz) <= 32.0).length;
      factionBonus += waveNear >= 3 ? fortCount * 14 + 20 : fortCount * 6;
    }
    if (ctx.factionId === 'rustborn') {
      factionBonus += chokeClusterBonus + (isNearAny(cx, cz, chokes, 12.0) ? 24 : 0) + (unitHits >= 2 ? 12 : 0);
    }

    const distPen = hypot2D(cx, cz, ctx.home.x, ctx.home.z) * 0.03;

    if (unshieldedVal >= 18) {
      const isPowerSnipe =
        hasExposedPower &&
        buildings.some((b) => (b.type === 'power' || b.type === 'geotap') && enemyHasShieldsOrSilo.has(b.team));
      const salvoCount =
        isPowerSnipe && readyCannons >= 2 && maxExposedPowerHp > baseDmg * 0.95 && maxExposedPowerHp <= baseDmg * 2.15
          ? 2
          : 1;
      const kind: FactionCatalystKind = hitsCore
        ? 'core_vault'
        : isPowerSnipe
          ? 'exposed_power'
          : ctx.factionId === 'ironbloom' && fortCount >= 2
            ? 'slag_breach'
            : ctx.factionId === 'rustborn' && chokeClusterBonus > 0
              ? 'cluster_barrage'
              : 'exposed_target';
      best = keepBetterPlan(best, {
        x: cx,
        z: cz,
        salvoCount,
        kind,
        score: unshieldedVal + factionBonus + (isPowerSnipe ? 20 : 0) - distPen,
        strikesNeeded: salvoCount,
        shielded: false,
        targetTypes,
        reason: `${ctx.factionId}_${kind}`,
      });
    } else {
      best = keepBetterPlan(
        best,
        buildShieldBreakPlan(
          env,
          cx,
          cz,
          domeDrain,
          shieldedVal + factionBonus * 0.5,
          distPen,
          targetTypes,
          `${ctx.factionId}_shield_break`
        )
      );
    }
  }

  return best;
}
