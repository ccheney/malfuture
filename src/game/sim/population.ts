import { EXPANSION_YARD_POP_BONUS, MAX_TOTAL_POP_CAP, YARD_TIERS } from '../config.js';
import type { BuildingState } from '../types.js';

export function capacityLimit(maxYards?: number): number {
  if (maxYards == null) return MAX_TOTAL_POP_CAP;
  return Math.min(MAX_TOTAL_POP_CAP, YARD_TIERS[4].popCap + Math.max(0, maxYards - 1) * EXPANSION_YARD_POP_BONUS);
}

/** Use the same completed yards for current capacity and the preview of a single upgrade. */
export function yardCapacity(buildings: readonly Partial<BuildingState>[], team: number, upgradeId?: number): number {
  let count = 0,
    highest = 0;
  for (const b of buildings) {
    if (!b || b.team !== team || b.type !== 'yard' || (b.hp ?? 0) <= 0 || b.packing || (b.buildProgress ?? 1) < 1)
      continue;
    count++;
    const bonus = upgradeId != null && b.id === upgradeId ? 1 : 0;
    highest = Math.max(highest, Math.max(1, Math.min(4, Math.floor(b.yardTier || 1) + bonus)));
  }
  if (!count) return 0;
  return Math.min(MAX_TOTAL_POP_CAP, YARD_TIERS[highest].popCap + (count - 1) * EXPANSION_YARD_POP_BONUS);
}
