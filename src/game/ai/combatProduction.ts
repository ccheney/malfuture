import { isAllowedForFaction, resolveUnitDef, UNITS } from '../config.js';
import type { UnitDef } from '../types.js';
import type { ObservedThreats } from './perception.js';

const CORE_COMBAT_UNITS = new Set(['tank', 'siege', 'railgun', 'swarmer', 'empwalker', 'gunship', 'leviathan']);

export function isCoreCombatUnit(type: string): boolean {
  return CORE_COMBAT_UNITS.has(type);
}

interface ArmyPlan {
  counts: Record<string, number>;
  size: number;
  faction: string;
  threats: Partial<ObservedThreats>;
  radar: boolean;
  tech: boolean;
  canAddGunship: boolean;
  patrolSize: number;
  leviathanCap: number;
  population: number;
  credits: number;
  alloy: number;
  cost: (def: UnitDef) => { credits: number; alloy: number };
}

interface CombatPurchase {
  type: string;
  air: boolean;
  credits: number;
  alloy: number;
  population: number;
}

/**
 * Reserve one missing part of the army across all three production lanes. The
 * ordinary counter picker spends surplus funds and fills the remaining slots.
 * Count orders already placed, and bound each observed threat so a six-way
 * fight cannot turn the entire army into counters to one opponent's droids.
 */
export function nextCombatPurchase(plan: ArmyPlan): CombatPurchase | null {
  const { counts, size, faction, threats } = plan;
  let purchase: CombatPurchase | null = null;
  let largestGap = 0.5;
  function consider(type: string, target: number, weight = 1): void {
    const gap = (target - (counts[type] || 0)) * weight;
    if (gap <= largestGap) return;
    const def = resolveUnitDef(type, faction);
    if (!def || !isAllowedForFaction(def, faction)) return;
    const population = def.popCost ?? 1;
    if (population > plan.population) return;
    const { credits, alloy } = plan.cost(def);
    if (credits > plan.credits || alloy > plan.alloy) return;
    purchase = { type, air: def.trainer === 'helipad', credits, alloy, population };
    largestGap = gap;
  }

  const heavy = Math.min(1, (threats.heavy || 0) / 6);
  const fortified = Math.min(1, (threats.walls || 0) / 4);
  const swarm = Math.min(1, (threats.swarm || 0) / 3);
  const siege = Math.min(1, (threats.siege || 0) / 4);
  consider('tank', Math.max(1, size * (faction === 'ironbloom' ? 0.3 : 0.26)));
  if (plan.tech) {
    consider('railgun', size * (0.07 + heavy * 0.12) + heavy);
    consider('siege', size * (0.09 + fortified * 0.06) + fortified);
    if (size >= 12 && plan.leviathanCap > 0) {
      // Once there is an escort, value the command vehicle by the number
      // of tanks it displaces. A one-unit gap otherwise loses every time
      // the front needs two replacement tanks.
      const escorted = counts.tank >= 2 && (counts.siege || counts.railgun);
      const weight = escorted ? (UNITS.leviathan.popCost ?? 1) / (UNITS.tank.popCost ?? 1) : 1;
      consider('leviathan', Math.min(plan.leviathanCap, 1 + Math.floor(size / 30)), weight);
    }
  }
  if (plan.radar) {
    consider('swarmer', size * (faction === 'chitin' ? 0.11 : 0.07));
    consider('empwalker', size * (0.03 + swarm * 0.04) + swarm);
  }
  consider('interceptor', Math.min(plan.patrolSize, 1 + size * 0.04));
  if (plan.canAddGunship) consider('gunship', size * (faction === 'aurelia' ? 0.11 : 0.08) + siege);
  return purchase;
}
