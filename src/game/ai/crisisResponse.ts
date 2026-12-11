/**
 * Cognitive AI 2.0 — Crisis Response & Countdown Mobilization Module.
 *
 * Replaces binary 4-unit `allInPush` trickles with a 3-stage, time-aware crisis
 * state machine (`alert` -> `mobilize` -> `desperation`) across Singularity Core
 * Ascendance, Stage-3 Wonder, Sacred Resonator KOTH, and Monolith Siege clocks.
 *
 * Strict FoW invariants:
 * - Never reads unscouted enemy unit or building coordinates from `sim`.
 * - Resolves targets exclusively via `AIPerceptionSnapshot` (`knownRelics`,
 *   `exposedRelics`, `knownEnemyBuildings`, `wonderPingTarget`, `knownSacredSites`,
 *   viewer-scoped `doomsdayIntel`, and `inferredEnemyBases` / `inferredEnemySpawns`).
 * - Pure read-only evaluation; never mutates simulation state.
 */

import { isEnemyTeamFor } from './aiHelpers.js';
import {
  getMonolithSiegeContext,
  type AIDifficultyConfig,
  type AIPerceptionSnapshot,
  type AISimulationLike,
  type KnownEnemyBuilding,
  type KnownRelic,
} from './perception.js';

export type AICrisisStage = 'none' | 'alert' | 'mobilize' | 'desperation';
export type AICrisisKind = 'relic' | 'wonder' | 'sacred' | 'siege_clock' | null;

export interface AICrisisState {
  stage: AICrisisStage;
  kind: AICrisisKind;
  timeLeft: number;
  enemyTeam: number;
  targetPos: { x: number; z: number } | null;
  targetBuildingId: number | null;
  enemyCoreCount: number;
  suppressRetreatMicro: boolean;
  forceMilitarySpend: boolean;
  maxDefenseFraction: number;
}

export interface AICrisisWavePolicy {
  active: boolean;
  stage: AICrisisStage;
  minWaveSize: number;
  waveCooldownSec: number;
  garrisonReserve: number | null;
  commitFraction: number;
  preserveStaging: boolean;
  launchImmediately: boolean;
}

export interface CoreHeistTarget {
  buildingId: number;
  x: number;
  z: number;
  coreCount: number;
  buildingType?: string;
  team?: number;
}

export interface CrisisTargetEntityLike {
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  wonderStage?: number;
}

const ALERT_THRESHOLD_SEC = 180;
const DESPERATION_THRESHOLD_SEC = 60;
const MOBILIZE_SUPPRESS_RETREAT_SEC = 90;
const SIEGE_CLOCK_CRISIS_SEC = 150;
const SACRED_DEFENDER_RADIUS = 16;
const CRISIS_TARGET_PRIORITY_BONUS = 110;
const STAGE2_WONDER_ALERT_BONUS = 65;

type EnemyCheckFn = (otherTeam: number | null | undefined) => boolean;

function normalizeDifficultyId(difficulty: string | AIDifficultyConfig | null | undefined): string {
  if (typeof difficulty === 'string') return difficulty.trim().toLowerCase();
  if (difficulty && typeof difficulty === 'object') {
    if (typeof difficulty.id === 'string' && difficulty.id.trim()) {
      return difficulty.id.trim().toLowerCase();
    }
    if (difficulty.unfair) return 'unfair';
  }
  return 'normal';
}

function collectSnapshotRelics(snap: Partial<AIPerceptionSnapshot> | null | undefined): KnownRelic[] {
  const byId = new Map<number, KnownRelic>();
  const known = snap?.knownRelics;
  if (Array.isArray(known)) {
    for (let i = 0; i < known.length; i++) {
      const r = known[i];
      if (r) byId.set(r.id, r);
    }
  }
  const exposed = snap?.exposedRelics;
  if (Array.isArray(exposed)) {
    for (let i = 0; i < exposed.length; i++) {
      const r = exposed[i];
      if (r && !byId.has(r.id)) byId.set(r.id, r);
    }
  }
  return Array.from(byId.values());
}

function getHomeAnchor(snap: Partial<AIPerceptionSnapshot> | null | undefined): { x: number; z: number } | null {
  const myBuildings = snap?.myBuildings;
  if (!Array.isArray(myBuildings) || myBuildings.length === 0) return null;
  const yard = myBuildings.find((b) => b && b.hp > 0 && b.type === 'yard') || myBuildings.find((b) => b && b.hp > 0);
  if (!yard || !Number.isFinite(yard.x) || !Number.isFinite(yard.z)) return null;
  return { x: yard.x, z: yard.z };
}

function findFallbackEnemyAnchor(
  snap: Partial<AIPerceptionSnapshot> | null | undefined,
  enemyTeam: number,
  isEnemy: EnemyCheckFn
): { targetPos: { x: number; z: number } | null; targetBuildingId: number | null } {
  const buildings = snap?.knownEnemyBuildings;
  if (buildings && buildings.size > 0) {
    let best: KnownEnemyBuilding | null = null;
    let bestRank = -1;
    for (const b of buildings.values()) {
      if (!b || !isEnemy(b.team)) continue;
      if (enemyTeam >= 0 && b.team !== enemyTeam) continue;
      const rank = b.type === 'yard' ? 4 : b.type === 'tech' ? 3 : b.isProduction ? 2 : 1;
      if (rank > bestRank) {
        bestRank = rank;
        best = b;
      }
    }
    if (best) {
      return { targetPos: { x: best.x, z: best.z }, targetBuildingId: best.id };
    }
  }

  const bases = snap?.inferredEnemyBases;
  const basePick =
    Array.isArray(bases) && bases.length > 0
      ? ((enemyTeam >= 0 ? bases.find((b) => b && b.team === enemyTeam) : undefined) ?? bases[0])
      : undefined;
  const pick = basePick ?? snap?.inferredEnemySpawns?.[0];
  if (pick && Number.isFinite(pick.x) && Number.isFinite(pick.z)) {
    return { targetPos: { x: pick.x, z: pick.z }, targetBuildingId: null };
  }

  return { targetPos: null, targetBuildingId: null };
}

function resolveEnemyCoreCounts(
  sim: AISimulationLike | null | undefined,
  snap: Partial<AIPerceptionSnapshot> | null | undefined,
  isEnemy: EnemyCheckFn
): { maxCount: number; leaderTeam: number; byTeam: Map<number, number> } {
  const byTeam = new Map<number, number>();

  const hudCounts = sim?.relics?.getHudSummary?.()?.teamCounts;
  if (hudCounts && typeof hudCounts === 'object') {
    for (const [teamKey, count] of Object.entries(hudCounts)) {
      const t = Number(teamKey);
      if (!Number.isFinite(t) || !isEnemy(t)) continue;
      const c = Number(count) || 0;
      if (c > (byTeam.get(t) ?? 0)) byTeam.set(t, c);
    }
  }

  const relics = collectSnapshotRelics(snap);
  const perTeamRelics = new Map<number, number>();
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (r.socketBuildingId != null && r.socketTeam >= 0 && isEnemy(r.socketTeam)) {
      perTeamRelics.set(r.socketTeam, (perTeamRelics.get(r.socketTeam) ?? 0) + 1);
    } else if (r.carrierId != null && r.carrierTeam >= 0 && isEnemy(r.carrierTeam)) {
      perTeamRelics.set(r.carrierTeam, (perTeamRelics.get(r.carrierTeam) ?? 0) + 1);
    }
  }
  for (const [t, c] of perTeamRelics.entries()) {
    if (c > (byTeam.get(t) ?? 0)) byTeam.set(t, c);
  }

  let maxCount = 0;
  let leaderTeam = -1;
  for (const [t, c] of byTeam.entries()) {
    if (c > maxCount) {
      maxCount = c;
      leaderTeam = t;
    }
  }
  return { maxCount, leaderTeam, byTeam };
}

function resolveCrisisTarget(
  kind: Exclude<AICrisisKind, null>,
  enemyTeam: number,
  snap: Partial<AIPerceptionSnapshot> | null | undefined,
  isEnemy: EnemyCheckFn
): { targetPos: { x: number; z: number } | null; targetBuildingId: number | null } {
  if (kind === 'relic') {
    const heist = findCoreHeistTarget(snap, (t) => isEnemy(t) && (enemyTeam < 0 || t === enemyTeam));
    if (heist) {
      return { targetPos: { x: heist.x, z: heist.z }, targetBuildingId: heist.buildingId };
    }
    const relics = collectSnapshotRelics(snap);
    const carried = relics.find(
      (r) =>
        r.carrierId != null &&
        r.carrierTeam >= 0 &&
        isEnemy(r.carrierTeam) &&
        (enemyTeam < 0 || r.carrierTeam === enemyTeam)
    );
    if (carried) {
      return { targetPos: { x: carried.x, z: carried.z }, targetBuildingId: null };
    }
    return findFallbackEnemyAnchor(snap, enemyTeam, isEnemy);
  }

  if (kind === 'wonder') {
    const buildings = snap?.knownEnemyBuildings;
    if (buildings && buildings.size > 0) {
      let bestWonder: KnownEnemyBuilding | null = null;
      let bestStage = -1;
      for (const b of buildings.values()) {
        if (!b || b.type !== 'wonder' || !isEnemy(b.team)) continue;
        if (enemyTeam >= 0 && b.team !== enemyTeam) continue;
        const stage = b.wonderStage ?? 1;
        if (stage > bestStage) {
          bestStage = stage;
          bestWonder = b;
        }
      }
      if (bestWonder) {
        return { targetPos: { x: bestWonder.x, z: bestWonder.z }, targetBuildingId: bestWonder.id };
      }
    }

    const ddEnemies = snap?.doomsdayIntel?.enemies;
    if (Array.isArray(ddEnemies)) {
      for (let i = 0; i < ddEnemies.length; i++) {
        const et = ddEnemies[i];
        if (!et || !isEnemy(et.team)) continue;
        if (enemyTeam >= 0 && et.team !== enemyTeam) continue;
        const rw = et.revealedWonders?.slice().sort((a, b) => b.stage - a.stage)[0];
        if (rw && Number.isFinite(rw.x) && Number.isFinite(rw.z)) {
          return { targetPos: { x: rw.x, z: rw.z }, targetBuildingId: rw.buildingId };
        }
      }
    }

    const ping = snap?.wonderPingTarget;
    if (
      ping &&
      Number.isFinite(ping.x) &&
      Number.isFinite(ping.z) &&
      (enemyTeam < 0 || ping.team < 0 || ping.team === enemyTeam)
    ) {
      return { targetPos: { x: ping.x, z: ping.z }, targetBuildingId: null };
    }

    return findFallbackEnemyAnchor(snap, enemyTeam, isEnemy);
  }

  if (kind === 'sacred') {
    const sites = snap?.knownSacredSites || [];
    const enemySites = sites.filter(
      (s) => s && s.owner >= 0 && isEnemy(s.owner) && (enemyTeam < 0 || s.owner === enemyTeam)
    );
    const pool = enemySites.length > 0 ? enemySites : sites.filter((s) => s && s.owner >= 0 && isEnemy(s.owner));
    if (pool.length > 0) {
      const home = getHomeAnchor(snap);
      let chosen = pool[0];
      if (home) {
        let bestDist = Infinity;
        for (let i = 0; i < pool.length; i++) {
          const s = pool[i];
          const d = Math.hypot(s.x - home.x, s.z - home.z);
          if (d < bestDist) {
            bestDist = d;
            chosen = s;
          }
        }
      }
      return { targetPos: { x: chosen.x, z: chosen.z }, targetBuildingId: null };
    }
    return findFallbackEnemyAnchor(snap, enemyTeam, isEnemy);
  }

  // siege_clock: push the Defender Citadel Yard or confirmed base / inferred spawn
  return findFallbackEnemyAnchor(snap, enemyTeam, isEnemy);
}

/** Creates an inactive ('none') crisis state baseline. */
export function createIdleCrisisState(enemyCoreCount = 0): AICrisisState {
  return {
    stage: 'none',
    kind: null,
    timeLeft: Infinity,
    enemyTeam: -1,
    targetPos: null,
    targetBuildingId: null,
    enemyCoreCount,
    suppressRetreatMicro: false,
    forceMilitarySpend: false,
    maxDefenseFraction: 1.0,
  };
}

/**
 * Evaluates the current 3-stage AI crisis state (`none` | `alert` | `mobilize` | `desperation`)
 * from public victory timers and strictly FoW-safe perception snapshots.
 */
export function evaluateCrisisState(
  sim: AISimulationLike | null | undefined,
  teamId: number,
  perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
  isEnemyFn?: EnemyCheckFn | null,
  difficulty?: string | AIDifficultyConfig | null
): AICrisisState {
  const diffId = normalizeDifficultyId(difficulty);
  if (diffId === 'easy') {
    return createIdleCrisisState(0);
  }

  const isEnemy: EnemyCheckFn =
    typeof isEnemyFn === 'function' ? isEnemyFn : (otherTeam) => isEnemyTeamFor(sim, teamId, otherTeam);

  const siegeCtx = perceptionSnap?.siegeContext ?? getMonolithSiegeContext(sim, teamId);
  const coreInfo = resolveEnemyCoreCounts(sim, perceptionSnap, isEnemy);

  interface CountdownCandidate {
    kind: Exclude<AICrisisKind, null>;
    timeLeft: number;
    enemyTeam: number;
  }

  const activeCountdowns: CountdownCandidate[] = [];

  // 1. Singularity Core Ascendance countdown
  const relicV = sim?.relics?.ascendance;
  if (
    !siegeCtx &&
    sim?.mutators?.relicVictory !== false &&
    relicV?.active &&
    relicV.team !== undefined &&
    isEnemy(relicV.team)
  ) {
    const timeLeft =
      typeof relicV.timeLeft === 'number' && Number.isFinite(relicV.timeLeft) ? Math.max(0, relicV.timeLeft) : 300;
    activeCountdowns.push({ kind: 'relic', timeLeft, enemyTeam: relicV.team });
  }

  // 2. Stage-3 Wonder Ascendance countdown
  const wonderV = sim?.strategy?.wonderVictory;
  if (sim?.mutators?.wonders !== false && wonderV?.active && wonderV.team !== undefined && isEnemy(wonderV.team)) {
    const timeLeft =
      typeof wonderV.timeLeft === 'number' && Number.isFinite(wonderV.timeLeft) ? Math.max(0, wonderV.timeLeft) : 240;
    activeCountdowns.push({ kind: 'wonder', timeLeft, enemyTeam: wonderV.team });
  }

  // 3. Sacred Resonator KOTH countdown
  const sacredV = sim?.worldMechanics?.sacredVictory;
  if (
    !siegeCtx &&
    sim?.mutators?.sacredVictory !== false &&
    sacredV?.active &&
    sacredV.team !== undefined &&
    isEnemy(sacredV.team)
  ) {
    const timeLeft =
      typeof sacredV.timeLeft === 'number' && Number.isFinite(sacredV.timeLeft) ? Math.max(0, sacredV.timeLeft) : 240;
    activeCountdowns.push({ kind: 'sacred', timeLeft, enemyTeam: sacredV.team });
  }

  // 4. Monolith Siege attacker clock crisis (<= 150s remaining)
  if (
    siegeCtx &&
    siegeCtx.active !== false &&
    siegeCtx.role === 'attacker' &&
    siegeCtx.clockRemainingSec <= SIEGE_CLOCK_CRISIS_SEC
  ) {
    let defenderTeam = -1;
    const teams = sim?.teams;
    if (Array.isArray(teams)) {
      for (let t = 0; t < teams.length; t++) {
        if (teams[t]?.siegeRole === 'defender' && isEnemy(t)) {
          defenderTeam = t;
          break;
        }
      }
    }
    activeCountdowns.push({
      kind: 'siege_clock',
      timeLeft: Math.max(0, siegeCtx.clockRemainingSec),
      enemyTeam: defenderTeam,
    });
  }

  let stage: AICrisisStage = 'none';
  let kind: AICrisisKind = null;
  let timeLeft = Infinity;
  let enemyTeam = -1;

  if (activeCountdowns.length > 0) {
    // Pick the active countdown with the shortest remaining timeLeft
    activeCountdowns.sort((a, b) => a.timeLeft - b.timeLeft);
    const urgent = activeCountdowns[0];
    kind = urgent.kind;
    timeLeft = urgent.timeLeft;
    enemyTeam = urgent.enemyTeam;
    if (timeLeft <= DESPERATION_THRESHOLD_SEC) {
      stage = 'desperation';
    } else if (timeLeft <= ALERT_THRESHOLD_SEC) {
      stage = 'mobilize';
    } else {
      stage = 'alert';
    }
  } else {
    // Pre-countdown 'alert' checks (strictly FoW-safe)
    const relicPreAlert = !siegeCtx && sim?.mutators?.relicVictory !== false && coreInfo.maxCount >= 2;

    let stage2WonderTeam = -1;
    if (sim?.mutators?.wonders !== false) {
      const knownBlds = perceptionSnap?.knownEnemyBuildings;
      if (knownBlds) {
        for (const b of knownBlds.values()) {
          if (b && b.type === 'wonder' && (b.wonderStage ?? 1) >= 2 && isEnemy(b.team)) {
            stage2WonderTeam = b.team;
            break;
          }
        }
      }
      if (stage2WonderTeam < 0 && Array.isArray(perceptionSnap?.doomsdayIntel?.enemies)) {
        const ddEnemy = perceptionSnap.doomsdayIntel.enemies.find(
          (e) => e && isEnemy(e.team) && (e.wonderStage ?? 0) >= 2
        );
        if (ddEnemy) stage2WonderTeam = ddEnemy.team;
      }
    }

    let sacredPreTeam = -1;
    if (!siegeCtx && sim?.mutators?.sacredVictory !== false) {
      const sites = perceptionSnap?.knownSacredSites || [];
      const counts = new Map<number, number>();
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        if (!s || s.owner < 0 || !isEnemy(s.owner)) continue;
        const next = (counts.get(s.owner) ?? 0) + 1;
        counts.set(s.owner, next);
        if (next >= 2) {
          sacredPreTeam = s.owner;
          break;
        }
      }
    }

    if (relicPreAlert) {
      stage = 'alert';
      kind = 'relic';
      enemyTeam = coreInfo.leaderTeam;
    } else if (stage2WonderTeam >= 0) {
      stage = 'alert';
      kind = 'wonder';
      enemyTeam = stage2WonderTeam;
    } else if (sacredPreTeam >= 0) {
      stage = 'alert';
      kind = 'sacred';
      enemyTeam = sacredPreTeam;
    }
  }

  if (stage === 'none' || !kind) {
    return createIdleCrisisState(coreInfo.maxCount);
  }

  const enemyCoreCount =
    kind === 'relic'
      ? Math.max(
          coreInfo.maxCount,
          enemyTeam >= 0 ? (coreInfo.byTeam.get(enemyTeam) ?? 0) : 0,
          Number.isFinite(timeLeft) ? 3 : 0
        )
      : coreInfo.maxCount;

  const { targetPos, targetBuildingId } = resolveCrisisTarget(kind, enemyTeam, perceptionSnap, isEnemy);
  const suppressRetreatMicro =
    stage === 'desperation' || (stage === 'mobilize' && timeLeft < MOBILIZE_SUPPRESS_RETREAT_SEC);
  const forceMilitarySpend = stage === 'mobilize' || stage === 'desperation';
  const maxDefenseFraction = stage === 'desperation' ? 0.0 : stage === 'mobilize' ? 0.3 : 1.0;

  return {
    stage,
    kind,
    timeLeft,
    enemyTeam,
    targetPos,
    targetBuildingId,
    enemyCoreCount,
    suppressRetreatMicro,
    forceMilitarySpend,
    maxDefenseFraction,
  };
}

/**
 * Computes crisis-scaled wave sizing, cooldown, and reserve policy.
 * Prevents 4-unit/8s trickles during `alert` and `mobilize`, while committing
 * 100% of available units immediately during `desperation` (<= 60s left).
 */
export function computeCrisisWavePolicy(
  crisis: AICrisisState | null | undefined,
  baseTargetWaveSize: number,
  readyCount: number,
  difficulty?: string | AIDifficultyConfig | null
): AICrisisWavePolicy {
  const diffId = normalizeDifficultyId(difficulty);
  const safeBase = Math.max(1, Math.round(Number.isFinite(baseTargetWaveSize) ? baseTargetWaveSize : 10));
  const safeReady = Math.max(0, Math.floor(Number.isFinite(readyCount) ? readyCount : 0));

  if (!crisis || crisis.stage === 'none') {
    return {
      active: false,
      stage: 'none',
      minWaveSize: safeBase,
      waveCooldownSec: diffId === 'brutal' || diffId === 'unfair' ? 42 : diffId === 'hard' ? 55 : 65,
      garrisonReserve: null,
      commitFraction: 0.8,
      preserveStaging: true,
      launchImmediately: false,
    };
  }

  if (crisis.stage === 'alert') {
    const floor = diffId === 'brutal' || diffId === 'unfair' ? 12 : diffId === 'hard' ? 10 : 8;
    return {
      active: true,
      stage: 'alert',
      minWaveSize: Math.max(floor, safeBase),
      waveCooldownSec: diffId === 'brutal' || diffId === 'unfair' ? 26 : 30,
      garrisonReserve: null,
      commitFraction: 0.8,
      preserveStaging: true,
      launchImmediately: false,
    };
  }

  if (crisis.stage === 'mobilize') {
    const minWaveSize = Math.min(Math.max(8, Math.round(safeBase * 0.85)), Math.max(8, Math.floor(safeReady * 0.85)));
    return {
      active: true,
      stage: 'mobilize',
      minWaveSize,
      waveCooldownSec: 20,
      garrisonReserve: 1,
      commitFraction: 0.85,
      preserveStaging: true,
      launchImmediately: safeReady >= 12,
    };
  }

  // desperation (<= 60s left): commit 100% of available combat forces immediately
  return {
    active: true,
    stage: 'desperation',
    minWaveSize: 3,
    waveCooldownSec: 8,
    garrisonReserve: 0,
    commitFraction: 1.0,
    preserveStaging: false,
    launchImmediately: safeReady >= 3,
  };
}

/**
 * Returns a focus-fire priority bonus (+110, elevating Yard/Tech/Wonder/Sacred
 * defenders to 140+) for the exact crisis objective entity.
 */
export function getCrisisTargetPriorityBonus(
  entity: CrisisTargetEntityLike | null | undefined,
  crisis: AICrisisState | null | undefined,
  perceptionSnap?: Partial<AIPerceptionSnapshot> | null
): number {
  if (!entity || !crisis || crisis.stage === 'none' || !crisis.kind) return 0;

  if (crisis.kind === 'relic') {
    if (crisis.targetBuildingId != null && entity.id === crisis.targetBuildingId) {
      return CRISIS_TARGET_PRIORITY_BONUS;
    }
    const relics = collectSnapshotRelics(perceptionSnap);
    for (let i = 0; i < relics.length; i++) {
      const r = relics[i];
      if (
        (entity.type === 'yard' || entity.type === 'tech') &&
        r.socketBuildingId === entity.id &&
        (crisis.enemyTeam < 0 || r.socketTeam === crisis.enemyTeam)
      ) {
        return CRISIS_TARGET_PRIORITY_BONUS;
      }
      if (r.carrierId === entity.id && (crisis.enemyTeam < 0 || r.carrierTeam === crisis.enemyTeam)) {
        return CRISIS_TARGET_PRIORITY_BONUS;
      }
    }
    return 0;
  }

  if (crisis.kind === 'wonder') {
    if (entity.type !== 'wonder') return 0;
    const knownStage = perceptionSnap?.knownEnemyBuildings?.get?.(entity.id)?.wonderStage;
    const stage = entity.wonderStage ?? knownStage ?? 0;
    const isActiveCountdown = Number.isFinite(crisis.timeLeft);
    if (
      stage >= 3 ||
      (isActiveCountdown &&
        ((crisis.targetBuildingId != null && entity.id === crisis.targetBuildingId) ||
          crisis.enemyTeam < 0 ||
          entity.team === crisis.enemyTeam))
    ) {
      return CRISIS_TARGET_PRIORITY_BONUS;
    }
    if (stage >= 2 && (crisis.enemyTeam < 0 || entity.team === crisis.enemyTeam)) {
      return STAGE2_WONDER_ALERT_BONUS;
    }
    return 0;
  }

  if (crisis.kind === 'sacred') {
    const sites = perceptionSnap?.knownSacredSites || [];
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (!s) continue;
      const matchesTeam = crisis.enemyTeam >= 0 ? s.owner === crisis.enemyTeam : s.owner >= 0;
      if (!matchesTeam) continue;
      if (Math.hypot(entity.x - s.x, entity.z - s.z) <= SACRED_DEFENDER_RADIUS) {
        return CRISIS_TARGET_PRIORITY_BONUS;
      }
    }
    if (
      crisis.targetPos &&
      Math.hypot(entity.x - crisis.targetPos.x, entity.z - crisis.targetPos.z) <= SACRED_DEFENDER_RADIUS
    ) {
      return CRISIS_TARGET_PRIORITY_BONUS;
    }
    return 0;
  }

  if (crisis.kind === 'siege_clock') {
    if (crisis.targetBuildingId != null && entity.id === crisis.targetBuildingId) {
      return CRISIS_TARGET_PRIORITY_BONUS;
    }
    if (entity.type === 'yard' && (crisis.enemyTeam < 0 || entity.team === crisis.enemyTeam)) {
      return CRISIS_TARGET_PRIORITY_BONUS;
    }
  }

  return 0;
}

/**
 * Locates the highest-value enemy `yard` or `tech` holding socketed Singularity
 * Cores strictly from perception snapshots so Sappers can execute `infiltrateSocket`.
 */
export function findCoreHeistTarget(
  perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
  isEnemyFn: EnemyCheckFn
): CoreHeistTarget | null {
  if (!perceptionSnap || typeof isEnemyFn !== 'function') return null;

  const relics = collectSnapshotRelics(perceptionSnap);
  if (relics.length === 0) return null;

  const grouped = new Map<
    number,
    { buildingId: number; x: number; z: number; coreCount: number; buildingType?: string; team: number }
  >();
  const knownBlds = perceptionSnap.knownEnemyBuildings;

  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (r.socketBuildingId == null || r.socketTeam < 0 || !isEnemyFn(r.socketTeam)) continue;
    const known = knownBlds?.get?.(r.socketBuildingId);
    if (known && known.type !== 'yard' && known.type !== 'tech') continue;

    const existing = grouped.get(r.socketBuildingId);
    if (existing) {
      existing.coreCount += 1;
    } else {
      grouped.set(r.socketBuildingId, {
        buildingId: r.socketBuildingId,
        x: known ? known.x : r.x,
        z: known ? known.z : r.z,
        coreCount: 1,
        ...(known ? { buildingType: known.type } : {}),
        team: r.socketTeam,
      });
    }
  }

  let best: CoreHeistTarget | null = null;
  for (const cand of grouped.values()) {
    if (!best) {
      best = cand;
      continue;
    }
    if (cand.coreCount !== best.coreCount) {
      if (cand.coreCount > best.coreCount) best = cand;
      continue;
    }
    // Prefer scouted tech/yard over unscouted, and tech over yard on tie (softer heist target)
    const candRank = cand.buildingType === 'tech' ? 2 : cand.buildingType === 'yard' ? 1 : 0;
    const bestRank = best.buildingType === 'tech' ? 2 : best.buildingType === 'yard' ? 1 : 0;
    if (candRank > bestRank) {
      best = cand;
    }
  }
  return best;
}
