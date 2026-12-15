import { BUILDINGS, EXPANSION_YARD_POP_BONUS, MAX_TOTAL_POP_CAP, YARD_TIERS } from '../config.js';
import { getWonderStageCost } from '../strategySystem.js';
import { isCoreCombatUnit } from './combatProduction.js';
import type { AIBuildingState, AISimulationLike, AITeamState, AIUnitState } from './perception.js';
import type { AIBrainState } from './utilityBrain.js';

interface UpgradePrice {
  tier: number;
  cost: number;
  alloyCost: number;
}

export interface UpgradeCandidate {
  b: AIBuildingState;
  priority: number;
  price: UpgradePrice;
  canSave: boolean;
  nearPopCap?: boolean;
}

export interface UpgradeSaving {
  type: 'yard_upgrade' | 'facility_upgrade' | 'storage_upgrade';
  tier: number;
  credits: number;
  alloy: number;
}

/** A busy factory can spend every delivery before a store ever looks full. */
export function storageTurnover(sim: AISimulationLike, team: number, type: 'silo' | 'alloysilo'): boolean {
  const ts = sim.teams?.[team];
  const stats = sim.stats?.[team];
  const vtx = type === 'silo';
  const earned = vtx ? stats?.earned : stats?.alloyEarned;
  const capacity = vtx ? ts?.storageCap : ts?.alloyStorageCap;
  return Boolean(capacity && earned && earned >= 2 * capacity);
}

// Only the strongest Yard supplies the base cap. Expansion Yards can stay at tier one.
export function capacityYardTarget(sim: AISimulationLike): number {
  const required = 1 + Math.ceil((MAX_TOTAL_POP_CAP - YARD_TIERS[4].popCap) / EXPANSION_YARD_POP_BONUS);
  if (sim.gameMode === 'nomadic_mcv' || sim.nomadic?.active)
    return Math.min(required, sim.nomadic?.config?.maxYardCount ?? sim.nomadicConfig?.maxYardCount ?? 1);
  return required;
}

/** Count unfinished expansion sites and outbound MCVs before planning another.
 * An active tier-four yard removes the early force-size ceiling. The actual
 * population cap, resource prices and unit production cadence still apply. */
export function capacityPlan(
  sim: AISimulationLike,
  buildings: readonly AIBuildingState[],
  units: readonly AIUnitState[],
  ts: AITeamState
) {
  let yards = 0;
  let mature = false;
  let changing = false;
  for (const b of buildings) {
    if (b.type !== 'yard' || b.hp <= 0) continue;
    yards++;
    if (b.packing || (b.buildProgress ?? 1) < 1) changing = true;
    else if (b.yardTier === 4) mature = true;
  }
  const target = capacityYardTarget(sim);
  const inFlight = units.some((u) => u.type === 'mcv' && u.hp > 0) || ts.queues?.vehicle?.some((q) => q.type === 'mcv');
  return { mature, target, expand: mature && yards < target && !changing && !inFlight };
}

/** The highest completed yard sets the population limit. Other yards add a flat bonus. */
export function planYardUpgrade(
  sim: AISimulationLike,
  team: number,
  buildings: AIBuildingState[],
  developing: boolean,
  recovering: boolean,
  atForceLimit = false
): UpgradeCandidate | null {
  if (!sim.upgradeYard) return null;
  const pop = sim.getPopUsage?.(team);
  if (!pop?.cap || pop.cap >= (pop.maxCap ?? Infinity)) return null;
  const total = (pop.used ?? 0) + (pop.queued ?? 0);
  if (recovering && total < pop.cap) return null;
  const nearCap = total >= Math.max(1, Math.min(pop.cap - 14, Math.floor(pop.cap * 0.78)));
  // A well-established army may fight through several waves without all
  // those units being alive at once. The yard also gains power and health.
  const mobilized = Math.max(total, sim.stats?.[team]?.unitsBuilt ?? 0);
  if (!nearCap && !atForceLimit && !(developing && mobilized >= pop.cap * 0.5)) return null;

  let yard: AIBuildingState | undefined;
  for (const b of buildings) {
    if (b.type !== 'yard' || b.hp <= 0 || (b.buildProgress ?? 1) < 1 || b.packing) continue;
    if (b.upgradingTier) return null;
    if (!yard || (b.yardTier || 1) > (yard.yardTier || 1)) yard = b;
  }
  if (!yard) return null;
  const price = YARD_TIERS[(yard.yardTier || 1) + 1];
  return price ? { b: yard, priority: 0, price, canSave: true, nearPopCap: nearCap } : null;
}

/** Bound discretionary saving to thirty seconds of current processing and relay income. */
export function canFundSoon(team: AITeamState, credits: number, alloy: number): boolean {
  const refining = (team.vtxProcessRate ?? 0) + (team.vtxRelayIncome ?? 0);
  const smelting = Math.max(team.alloyIncome ?? 0, team.scrapProcessRate ?? 0);
  return (
    credits <= (team.storageCap ?? Infinity) &&
    alloy <= (team.alloyStorageCap ?? Infinity) &&
    (team.credits ?? 0) + 30 * refining >= credits &&
    (team.alloy ?? 0) + 30 * smelting >= alloy
  );
}

/** A rival can hold two cores for an entire match. A warning alone shouldn't
 * stop a defended skirmish base from competing for its own victory clock. */
export function planSkirmishWonder(
  sim: AISimulationLike,
  team: number,
  ts: AITeamState,
  buildings: readonly AIBuildingState[],
  units: readonly AIUnitState[],
  goal: AIBrainState | null
): { type: 'wonder'; credits: number; alloy: number; tier: number } | null {
  if (
    sim.gameMode !== 'skirmish' ||
    sim.mutators?.wonders === false ||
    ts.lowPower ||
    sim.strategy?.wonderVictory?.active ||
    goal?.allInPush ||
    goal?.deferWonder ||
    goal?.crisisStage === 'mobilize' ||
    goal?.crisisStage === 'desperation'
  )
    return null;
  const wonder = buildings.find((b) => b.type === 'wonder' && b.hp > 0);
  const stage = wonder ? (sim.strategy?.wonderStages?.[wonder.id] ?? wonder.wonderStage ?? 1) : 0;
  if (stage >= 3 || (wonder && (wonder.buildProgress ?? 1) < 1)) return null;
  const builder =
    goal?.personality === 'turtle' ||
    goal?.personality === 'boom' ||
    goal?.opener === 'fortress' ||
    goal?.opener === 'tech_boom';
  // Builders can lead the race. Other commanders get a way out of an
  // extended stalemate, after spending the midgame on mobile forces.
  if (!wonder && (sim.time ?? 0) < (builder ? 24 : 32) * 60) return null;
  if (buildings.some((b) => b.type === 'yard' && b.hp < b.maxHp * 0.75)) return null;
  let ready = 0;
  for (const u of units) {
    if (isCoreCombatUnit(u.type) && u.hp > 0 && !u.isDecoy && u.hasRelicId == null) ready++;
  }
  if (ready < (wonder ? 4 : 6)) return null;
  const cost = (amount: number) => sim.getEffectiveCost?.(team, amount, 'building') ?? amount;
  const price = wonder
    ? getWonderStageCost(sim, team)
    : {
        vtx: cost(BUILDINGS.wonder.cost),
        alloy: cost(BUILDINGS.wonder.alloyCost || 0),
      };
  if (!canFundSoon(ts, price.vtx, price.alloy)) return null;
  return { type: 'wonder', credits: price.vtx, alloy: price.alloy, tier: stage + 1 };
}

/**
 * Upgrades use the listed tier price. Recheck funding on each decision.
 * Outside a population shortage, only hold funds when current processing
 * could cover the remaining cost within about half a minute.
 */
export function payForUpgrade(
  team: AITeamState,
  candidates: UpgradeCandidate[],
  type: UpgradeSaving['type'],
  protectedFunds: { credits: number; alloy: number } | null,
  start: (buildingId: number) => boolean
): boolean | UpgradeSaving {
  const credits = (team.credits ?? 0) - (protectedFunds?.credits ?? 0);
  const alloy = (team.alloy ?? 0) - (protectedFunds?.alloy ?? 0);
  if (candidates.length > 1) candidates.sort((a, b) => b.priority - a.priority || a.b.id - b.b.id);
  for (const candidate of candidates) {
    const { b, price, canSave } = candidate;
    if (credits >= price.cost && alloy >= price.alloyCost) {
      if (start(b.id)) return true;
      continue;
    }
    if (
      !canSave ||
      protectedFunds ||
      price.cost > (team.storageCap ?? Infinity) ||
      price.alloyCost > (team.alloyStorageCap ?? Infinity)
    )
      continue;
    if (!candidate.nearPopCap && !canFundSoon(team, price.cost, price.alloyCost)) continue;
    return { type, tier: price.tier, credits: price.cost, alloy: price.alloyCost };
  }
  return false;
}
