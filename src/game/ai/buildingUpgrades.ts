import { YARD_TIERS } from '../config.js';
import type { AIBuildingState, AISimulationLike, AITeamState } from './perception.js';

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

/** The highest completed yard sets the population limit. Other yards add a flat bonus. */
export function planYardUpgrade(
  sim: AISimulationLike,
  team: number,
  buildings: AIBuildingState[],
  developing: boolean,
  recovering: boolean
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
  if (!nearCap && !(developing && mobilized >= pop.cap * 0.5)) return null;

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
