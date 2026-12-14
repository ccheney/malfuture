import { MAP_SIZE, TILE_SIZE } from '../../engine/math.js';
import { BUILD_RADIUS_TILES, BUILDINGS, UNITS } from '../config.js';
import type { AIBuildingState, AIFogLike, AISimulationLike, AITeamState, AIUnitState } from './perception.js';

type Collector = 'harvester' | 'salvager';

export interface WorkforcePlan {
  next: Collector | null;
  replace: boolean;
  priority: boolean;
}

export const RAW_SATURATION = 0.8;

/** A base without a foundry can still replace a lost worker with a new refinery. */
export function vitrixRecovery(
  sim: AISimulationLike,
  team: number,
  buildings: AIBuildingState[],
  units: AIUnitState[]
): { type: 'harvester' | 'refinery'; credits: number; alloy: number } | null {
  if (sim.gameMode !== 'skirmish') return null;
  const hasRefinery = buildings.some((b) => b.type === 'refinery' && b.hp > 0);
  if (
    hasRefinery &&
    (units.some((u) => u.type === 'harvester' && u.hp > 0) ||
      sim.teams?.[team]?.queues?.vehicle?.some((q) => q.type === 'harvester') ||
      buildings.some((b) => b.type === 'refinery' && b.hp > 0 && (b.buildProgress ?? 1) < 1))
  )
    return null;
  if (!buildings.some((b) => b.type === 'yard' && b.hp > 0)) return null;
  const canTrain = hasRefinery && buildings.some((b) => b.type === 'factory' && b.hp > 0);
  const cost = canTrain ? UNITS.harvester.cost : BUILDINGS.refinery.cost;
  return {
    type: canTrain ? 'harvester' : 'refinery',
    credits: sim.getEffectiveCost?.(team, cost, canTrain ? 'unit' : 'building') ?? cost,
    alloy: 0,
  };
}

/** Only probe a short haul when every tile the pathfinder could inspect is visible. */
export function hasClearScrapApproach(
  sim: AISimulationLike,
  team: number,
  fog: AIFogLike | null | undefined,
  exitX: number,
  exitZ: number,
  pile: { tx: number; tz: number }
): boolean {
  // The south apron stays clear after construction. A straight line north
  // from it could pass through the smelter's own future footprint.
  if (pile.tz < exitZ || !fog?.isVisible || !sim.pathfinder?.hasLineOfSight) return false;
  const left = Math.min(exitX, pile.tx);
  const right = Math.max(exitX, pile.tx);
  for (let z = exitZ; z <= pile.tz; z++) {
    for (let x = left; x <= right; x++) {
      if (!fog.isVisible(x, z)) return false;
    }
  }
  return sim.pathfinder.hasLineOfSight(exitX, exitZ, pile.tx, pile.tz, { teamId: team });
}

/** Favor a visible bulk deposit without an existing nearby drop-off. */
export function findRefineryBasin(
  crystals: AISimulationLike['crystalSim'],
  fog: AIFogLike | null | undefined,
  buildings: AIBuildingState[],
  homeX: number,
  homeZ: number
): { tx: number; tz: number } | null {
  if (!crystals?.amount || !crystals.activeCrystalTiles || !fog?.isWorldVisible) return null;
  const refs = buildings.filter((b) => b.type === 'refinery');
  let bestIndex = -1;
  let bestScore = 0;
  const maxDistance = BUILD_RADIUS_TILES + 6;
  for (let i = 0; i < (crystals.activeCrystalCount ?? 0); i++) {
    const idx = crystals.activeCrystalTiles[i];
    const tx = idx % MAP_SIZE;
    const tz = (idx - tx) / MAP_SIZE;
    const x = (tx + 0.5) * TILE_SIZE;
    const z = (tz + 0.5) * TILE_SIZE;
    const distanceSq = (tx - homeX) ** 2 + (tz - homeZ) ** 2;
    if (distanceSq > maxDistance ** 2 || !fog.isWorldVisible(x, z)) continue;
    const amount = crystals.amount[idx];
    if (amount < 80) continue;
    const score = amount / (Math.sqrt(distanceSq) + 1);
    if (score < bestScore || (score === bestScore && idx >= bestIndex)) continue;
    if (refs.some((r) => Math.hypot(r.x - x, r.z - z) <= 8 * TILE_SIZE)) continue;
    bestIndex = idx;
    bestScore = score;
  }
  return bestIndex < 0 ? null : { tx: bestIndex % MAP_SIZE, tz: Math.floor(bestIndex / MAP_SIZE) };
}

/** Count queued workers and the free worker due with each new processor only once. */
export function planWorkforce(
  team: AITeamState,
  buildings: AIBuildingState[],
  harvesters: number,
  salvagers: number,
  knownPiles: number,
  difficulty: string,
  targetHarvesters: number,
  siegeRole: 'attacker' | 'defender' | null
): WorkforcePlan {
  let refineries = 0;
  let smelters = 0;
  let refiningTiers = 0;
  let smeltingTiers = 0;
  for (const b of buildings) {
    if (b.type !== 'refinery' && b.type !== 'extractor') continue;
    if ((b.buildProgress ?? 1) < 1) {
      if (b.type === 'refinery') harvesters++;
      else salvagers++;
      continue;
    }
    if (b.type === 'refinery') {
      refineries++;
      refiningTiers += b.yardTier || 1;
    } else {
      smelters++;
      smeltingTiers += b.yardTier || 1;
    }
  }

  const easy = difficulty === 'easy';
  const fast = difficulty === 'hard' || difficulty === 'brutal' || difficulty === 'unfair';
  const faction = team.faction || team.factionId;
  const vtxBackedUp = (team.rawVtxCap || 0) > 0 && (team.rawVtx || 0) > (team.rawVtxCap || 0) * RAW_SATURATION;
  const lowSupply = (team.rawVtxCap || 0) > 0 && (team.rawVtx || 0) < (team.rawVtxCap || 0) * 0.3;
  const scrapBackedUp = (team.rawScrapCap || 0) > 0 && (team.rawScrap || 0) > (team.rawScrapCap || 0) * RAW_SATURATION;

  // Two workers can feed the initial processor. Scale with each new tier or
  // facility, leaving a congested dock alone until processing catches up.
  let vtxTarget = fast
    ? Math.min(targetHarvesters, 1 + refiningTiers + Number(lowSupply))
    : easy
      ? Math.min(2, targetHarvesters)
      : targetHarvesters + Number(refiningTiers > refineries) + Number(faction === 'chitin');
  if (siegeRole === 'attacker') vtxTarget = Math.max(vtxTarget, easy ? 2 : fast ? 4 : 3);
  if (siegeRole === 'defender') vtxTarget = Math.min(vtxTarget, 3);
  if (vtxBackedUp) vtxTarget = Math.min(vtxTarget, Math.max(2, refineries));
  let scrapTarget = fast
    ? Math.min(difficulty === 'hard' ? 4 : 5, 1 + smeltingTiers + Number(faction === 'rustborn'))
    : easy
      ? Math.min(2, smelters)
      : Math.min(3, knownPiles, smeltingTiers + 1);
  if (scrapBackedUp) scrapTarget = Math.min(scrapTarget, smelters);

  const needVtx = refineries > 0 && harvesters < vtxTarget;
  const needScrap = smelters > 0 && knownPiles > 0 && salvagers < scrapTarget;
  let next: Collector | null = null;
  if (needVtx && (!needScrap || harvesters <= salvagers)) next = 'harvester';
  else if (needScrap) next = 'salvager';
  const count = next === 'harvester' ? harvesters : salvagers;
  const priorityCount = next === 'harvester' ? (fast && lowSupply ? 3 : 2) : fast ? 2 : 1;
  return {
    next,
    replace: next !== null && count === 0,
    priority: next !== null && count < priorityCount,
  };
}
