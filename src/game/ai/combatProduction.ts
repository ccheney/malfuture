import { isAllowedForFaction, resolveUnitDef, UNITS } from '../config.js';
import type { UnitDef } from '../types.js';
import type { CounterPlan } from './counterProduction.js';

const CORE_COMBAT_UNITS = new Set(['tank', 'siege', 'railgun', 'swarmer', 'empwalker', 'gunship', 'leviathan']);

export function isCoreCombatUnit(type: string): boolean {
  return CORE_COMBAT_UNITS.has(type);
}

interface ArmyPlan {
  counts: Record<string, number>;
  size: number;
  faction: string;
  counters: CounterPlan;
  droidBay: boolean;
  recoverCore: boolean;
  canArrive?: (def: UnitDef) => number;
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
  lane: 'vehicle' | 'helipad' | 'droid';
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
  const { counts, size, faction, counters } = plan;
  const { pressure: threats, defense, enemy, air, fortifications, antiAir, raids } = counters;
  let purchase: CombatPurchase | null = null;
  let largestGap = 0.5;
  function consider(type: string, target: number, weight = 1): void {
    const gap = (target - (counts[type] || 0)) * weight;
    if (gap <= largestGap) return;
    const def = resolveUnitDef(type, faction);
    if (!def || !isAllowedForFaction(def, faction) || (plan.canArrive && plan.canArrive(def) < 0)) return;
    const population = def.popCost ?? 1;
    if (population > plan.population) return;
    const { credits, alloy } = plan.cost(def);
    if (credits > plan.credits || alloy > plan.alloy) return;
    const lane = def.category === 'droid' ? 'droid' : def.trainer === 'helipad' ? 'helipad' : 'vehicle';
    purchase = { type, lane, credits, alloy, population };
    largestGap = gap;
  }

  if (plan.recoverCore) {
    consider('engineer', 1);
    if (purchase) return purchase;
  }
  const heavy = Math.min(1, Math.max(threats.heavy, defense.heavy) / 6);
  const fortified = Math.min(1, (threats.walls + fortifications) / 4);
  const swarm = Math.min(1, Math.max(threats.swarm, defense.swarm) / 3);
  const siege = Math.min(1, Math.max(threats.siege || 0, defense.siege || 0) / 4);
  const breach = counters.assaultSeconds > 0;
  const jets = Math.min(1, air / 6);
  const harassment = raids || defense.swarm >= 2;
  const screens = (counts.rocket || 0) + (counts.empwalker || 0) + (counts.swarmer || 0);

  // Buy a screen out of the droid bay while the first pad or radar is still
  // coming online. Most of the army must remain able to attack ground targets.
  if (plan.droidBay && air >= 2 && screens < Math.min(6, Math.ceil(air / 2))) {
    consider('rocket', Math.min(5, Math.ceil(air / 2)), screens === 0 ? 1.6 : 0.75);
  }
  if (harassment) {
    consider('flamer', Math.min(4, 1 + defense.infantry / 4), enemy === 'chitin' || faction === 'rustborn' ? 1.5 : 1);
  }
  consider('tank', Math.max(1, size * (faction === 'ironbloom' ? 0.3 : 0.26)));
  if (plan.tech) {
    consider('railgun', size * (0.07 + heavy * 0.12) + heavy, faction === 'glassbone' && heavy ? 1.12 : 1);
    // A defended countdown is a demolition mission even if there are no
    // perimeter walls. Keep a line of armor in front of the siege vehicles.
    const battery = breach ? Math.min(6, 1.5 + size * 0.12 + fortified) : fortified;
    consider('siege', size * (0.09 + fortified * 0.06) + battery, breach && !counts.tank ? 0.28 : 1);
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
    consider('swarmer', size * (faction === 'chitin' ? 0.11 : 0.07) + jets + (harassment ? 0.7 : 0));
    const disrupt = Math.max(swarm, jets, Math.min(1, threats.hover / 4), breach && fortified ? 1 : 0);
    consider('empwalker', size * (0.03 + disrupt * 0.05) + disrupt * (jets || harassment ? 2 : 1));
    // Skimmers can flank a siege line under anti-air coverage without
    // sending gunships through it.
    if (siege && antiAir >= 2) {
      consider('skimmer', siege * (1 + size * 0.12), faction === 'aurelia' || faction === 'glassbone' ? 1.3 : 1);
    }
  }
  consider('interceptor', plan.patrolSize, defense.air >= 2 ? 1.3 : 1);
  if (plan.canAddGunship) {
    const strike = breach ? (counters.assaultSeconds <= 75 ? 3 : 1.5) : 0;
    consider('gunship', size * (faction === 'aurelia' ? 0.11 : 0.08) + siege + strike);
  }
  return purchase;
}
