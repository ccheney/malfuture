import { isAllowedForFaction, RESEARCH, resolveResearchDef, UNITS } from '../config.js';
import {
  getMonolithSiegeContext,
  type AISimulationLike,
  type AITeamState,
  type AIBuildingState,
  type AIUnitState,
} from './perception.js';
import type { AIBrainState } from './utilityBrain.js';
import { canFundSoon } from './buildingUpgrades.js';
import type { CounterPlan } from './counterProduction.js';

const DEFAULT_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_crystal_cracking',
  'upg_scrap_smelting',
  'upg_armor_hp',
  'upg_wall_t2',
  'upg_rad_shield',
  'upg_logistics_net',
  'upg_sat_optics',
  'upg_edict_overdrive',
  'upg_edict_silent_grid',
  'upg_voltaic_ammo',
  'upg_sensors',
  'upg_ai_telemetry',
  'upg_swarm_ai',
  'upg_edict_scorched',
  'upg_power_grid',
  'upg_wall_t3',
];

const IRONBLOOM_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_scrap_smelting',
  'upg_crystal_cracking',
  'upg_armor_hp',
  'upg_wall_t2',
  'upg_wall_t3',
  'upg_logistics_net',
  'upg_voltaic_ammo',
  'upg_rad_shield',
  'upg_sat_optics',
  'upg_edict_overdrive',
  'upg_power_grid',
  'upg_ai_telemetry',
  'upg_sensors',
  'upg_edict_scorched',
  'upg_swarm_ai',
  'upg_edict_silent_grid',
];

const CHITIN_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_crystal_cracking',
  'upg_rad_shield',
  'upg_scrap_smelting',
  'upg_swarm_ai',
  'upg_armor_hp',
  'upg_logistics_net',
  'upg_edict_overdrive',
  'upg_wall_t2',
  'upg_voltaic_ammo',
  'upg_edict_silent_grid',
  'upg_ai_telemetry',
  'upg_sat_optics',
  'upg_sensors',
  'upg_edict_scorched',
  'upg_power_grid',
];

const GLASSBONE_RESEARCH_PRIORITY = [
  'upg_crystal_cracking',
  'upg_harv_boost',
  'upg_sensors',
  'upg_edict_silent_grid',
  'upg_scrap_smelting',
  'upg_voltaic_ammo',
  'upg_sat_optics',
  'upg_ai_telemetry',
  'upg_power_grid',
  'upg_logistics_net',
  'upg_armor_hp',
  'upg_rad_shield',
  'upg_edict_overdrive',
  'upg_wall_t2',
  'upg_swarm_ai',
  'upg_edict_scorched',
];

const AURELIA_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_sat_optics',
  'upg_power_grid',
  'upg_crystal_cracking',
  'upg_scrap_smelting',
  'upg_ai_telemetry',
  'upg_sensors',
  'upg_edict_silent_grid',
  'upg_armor_hp',
  'upg_logistics_net',
  'upg_voltaic_ammo',
  'upg_edict_overdrive',
  'upg_rad_shield',
  'upg_wall_t2',
  'upg_edict_scorched',
  'upg_swarm_ai',
];

const RUSTBORN_RESEARCH_PRIORITY = [
  'upg_scrap_smelting',
  'upg_harv_boost',
  'upg_crystal_cracking',
  'upg_edict_overdrive',
  'upg_voltaic_ammo',
  'upg_edict_scorched',
  'upg_logistics_net',
  'upg_armor_hp',
  'upg_rad_shield',
  'upg_wall_t2',
  'upg_sensors',
  'upg_ai_telemetry',
  'upg_sat_optics',
  'upg_swarm_ai',
  'upg_power_grid',
  'upg_edict_silent_grid',
];

const ATTACKER_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_crystal_cracking',
  'upg_scrap_smelting',
  'upg_sensors',
  'upg_sat_optics',
  'upg_armor_hp',
  'upg_logistics_net',
  'upg_edict_scorched',
  'upg_voltaic_ammo',
  'upg_edict_overdrive',
  'upg_ai_telemetry',
  'upg_rad_shield',
  'upg_power_grid',
  'upg_swarm_ai',
  'upg_edict_silent_grid',
];

const DEFENDER_RESEARCH_PRIORITY = [
  'upg_wall_t2',
  'upg_wall_t3',
  'upg_armor_hp',
  'upg_power_grid',
  'upg_edict_overdrive',
  'upg_harv_boost',
  'upg_scrap_smelting',
  'upg_crystal_cracking',
  'upg_logistics_net',
  'upg_voltaic_ammo',
  'upg_ai_telemetry',
  'upg_rad_shield',
  'upg_sensors',
  'upg_sat_optics',
  'upg_swarm_ai',
  'upg_edict_silent_grid',
  'upg_edict_scorched',
];

const DOOMSDAY_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_crystal_cracking',
  'upg_scrap_smelting',
  'upg_power_grid',
  'upg_logistics_net',
  'upg_sat_optics',
  'upg_sensors',
  'upg_armor_hp',
  'upg_edict_silent_grid',
  'upg_rad_shield',
  'upg_voltaic_ammo',
  'upg_ai_telemetry',
  'upg_swarm_ai',
  'upg_edict_overdrive',
  'upg_edict_scorched',
  'upg_wall_t2',
  'upg_wall_t3',
];

const processing = new Set(['upg_harv_boost', 'upg_crystal_cracking', 'upg_scrap_smelting']);
const fieldUpgrades = new Set(['upg_armor_hp', 'upg_sat_optics', 'upg_voltaic_ammo', 'upg_ai_telemetry']);

interface ResearchPlan {
  id: string;
  credits: number;
  alloy: number;
  ready: boolean;
}

/** Start one legal technology or save for a shortfall at current income.
 * Evaluate again on every decision, including after a loss or a price change. */
export function planResearch(
  sim: AISimulationLike,
  team: number,
  ts: AITeamState,
  buildings: readonly AIBuildingState[],
  units: readonly AIUnitState[],
  brainState: AIBrainState | null,
  allowTech: boolean,
  reserve: { type?: string; tier?: number; credits: number; alloy: number } | null,
  counters?: CounterPlan
): ResearchPlan | null {
  const factionId = ts.faction || ts.factionId || 'ironbloom';
  const siegeRole = getMonolithSiegeContext(sim, team)?.role ?? null;
  const isDoomsday = sim.gameMode === 'superweapon_race';
  const factionBaseList =
    factionId === 'chitin'
      ? CHITIN_RESEARCH_PRIORITY
      : factionId === 'glassbone'
        ? GLASSBONE_RESEARCH_PRIORITY
        : factionId === 'aurelia'
          ? AURELIA_RESEARCH_PRIORITY
          : factionId === 'rustborn'
            ? RUSTBORN_RESEARCH_PRIORITY
            : factionId === 'ironbloom'
              ? IRONBLOOM_RESEARCH_PRIORITY
              : DEFAULT_RESEARCH_PRIORITY;
  const baseList =
    siegeRole === 'attacker'
      ? ATTACKER_RESEARCH_PRIORITY
      : siegeRole === 'defender'
        ? DEFENDER_RESEARCH_PRIORITY
        : isDoomsday
          ? DOOMSDAY_RESEARCH_PRIORITY
          : factionBaseList;
  const rawPriority = !allowTech
    ? ['upg_rad_shield', 'upg_harv_boost', 'upg_crystal_cracking', 'upg_scrap_smelting', 'upg_wall_t2']
    : baseList;
  const priority = rawPriority.filter((id) => !ts.research?.has(id) && isAllowedForFaction(RESEARCH[id], factionId));

  // Modulate research priority by seeded opener & personality so matches vary naturally across all 17 techs
  const promoteTech = (id: string, targetIdx: number): void => {
    const cur = priority.indexOf(id);
    if (cur > targetIdx) {
      priority.splice(cur, 1);
      priority.splice(Math.min(targetIdx, priority.length), 0, id);
    }
  };
  const opener = brainState?.opener;
  const pers = brainState?.personality;
  if (allowTech && !siegeRole && !isDoomsday) {
    if (opener === 'raider_tempo' || pers === 'harass') {
      promoteTech('upg_edict_overdrive', 3);
      promoteTech('upg_voltaic_ammo', 4);
    } else if (opener === 'fortress' || pers === 'turtle') {
      promoteTech('upg_wall_t2', 3);
      promoteTech('upg_armor_hp', 4);
      promoteTech('upg_power_grid', 5);
    } else if (opener === 'air_striker') {
      promoteTech('upg_sensors', 3);
      promoteTech('upg_sat_optics', 4);
      promoteTech('upg_ai_telemetry', 5);
    } else if (opener === 'tech_boom') {
      promoteTech('upg_edict_silent_grid', 3);
      promoteTech('upg_power_grid', 4);
    } else if (pers === 'siege') {
      promoteTech('upg_edict_scorched', 3);
      promoteTech('upg_ai_telemetry', 4);
    }
  }

  let soldiers = 0;
  let workers = 0;
  let swarm = 0;
  for (const u of units) {
    if (u.hp <= 0 || u.isDecoy) continue;
    if (u.type === 'harvester' || u.type === 'salvager') workers++;
    else if (UNITS[u.type]?.weapon) soldiers++;
    if (u.type === 'swarmer') swarm++;
  }
  const skirmish = allowTech && sim.gameMode === 'skirmish';
  if (skirmish) {
    // Preserve faction preferences within each group. A buff on the army
    // already in the field is worth more than a second optional edict.
    const score = (id: string) => {
      if (ts.lowPower && id === 'upg_power_grid') return 5;
      if (processing.has(id)) return 4;
      if (soldiers >= 3 && counters) {
        // Range and spotting help a column survive the trip into static fire.
        if (
          (counters.fortifications >= 2 ||
            (counters.pressure.siege ?? 0) >= 2 ||
            counters.air >= 3 ||
            counters.pressure.heavy >= 5) &&
          id === 'upg_sat_optics'
        )
          return 3.8;
        if (counters.raids && id === 'upg_armor_hp') return 3.8;
        if (counters.air >= 3 && id === 'upg_ai_telemetry') return 3.6;
        if (swarm >= 2 && counters.air >= 3 && id === 'upg_swarm_ai') return 3.5;
        if (counters.hold && (id === 'upg_wall_t2' || id === 'upg_wall_t3')) return 3.4;
      }
      if (soldiers >= 3 && fieldUpgrades.has(id)) return 3;
      if (workers >= 4 && id === 'upg_logistics_net') return 2;
      if (swarm >= 2 && id === 'upg_swarm_ai') return 2;
      return 0;
    };
    priority.sort((a, b) => score(b) - score(a));
  }
  const scrap = ts.rawScrap ?? 0;
  if ((ts.rawScrapCap && scrap > ts.rawScrapCap * 0.45) || (ts.scrapProcessCap && scrap >= 30 * ts.scrapProcessCap))
    promoteTech('upg_scrap_smelting', 0);
  if (ts.rawVtxCap && (ts.rawVtx ?? 0) > ts.rawVtxCap * 0.45) promoteTech('upg_crystal_cracking', 0);

  const factory = buildings.some((b) => b.type === 'factory' && (b.buildProgress ?? 1) >= 1);
  const initialProcessing =
    allowTech &&
    !isDoomsday &&
    (ts.research?.size ?? 0) < 2 &&
    factory &&
    !reserve?.tier &&
    reserve?.type !== 'power' &&
    reserve?.type !== 'droidbay' &&
    reserve?.type !== 'harvester' &&
    reserve?.type !== 'salvager' &&
    (reserve?.type !== 'refinery' || buildings.some((b) => b.type === 'refinery'));
  const discount = sim.strategy?.getDirectiveBonuses?.(team)?.researchCostMult ?? 1;
  for (const id of priority) {
    const def = resolveResearchDef(id, factionId);
    if (!def || !sim.hasPrereqs?.(team, def.prereq)) continue;
    const credits = Math.round(def.cost * discount);
    const alloy = def.alloyCost || 0;
    if (
      reserve &&
      !(initialProcessing && processing.has(id)) &&
      ((ts.credits ?? 0) < credits + reserve.credits || (ts.alloy ?? 0) < alloy + reserve.alloy)
    )
      continue;
    if (sim.canQueueResearch?.(team, id)) return { id, credits, alloy, ready: true };

    // A cheaper, unrelated technology can otherwise consume each delivery
    // just before a permanent bonus becomes affordable. Never hold up a
    // replacement worker, a building upgrade or emergency reinforcements.
    if (
      allowTech &&
      factory &&
      soldiers >= 4 &&
      !reserve &&
      !brainState?.shouldDefend &&
      (!skirmish || processing.has(id) || fieldUpgrades.has(id) || id === 'upg_logistics_net') &&
      canFundSoon(ts, credits, alloy)
    )
      return { id, credits, alloy, ready: false };
  }
  return null;
}
