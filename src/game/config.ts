/**
 * Authoritative Game Design Data Tables for MALFUTURE.
 * 3-Tier RTS Tech Tree, Factions, Maps, Research, Commander Powers & Mutators.
 */

import { EXPANSION_MAPS } from './expansionConfig.js';
import factionData from './data/factions.json';
import combatRules from './data/combatRules.json';
import unitData from './data/units.json';
import buildingData from './data/buildings.json';
import { freezeRules, readRoster } from './data/balance.js';
export {
  EXPANSION_MAPS,
  MUTATOR_DEFAULTS,
  MUTATOR_OPTIONS,
  TECH_LANDMARKS,
  CACHE_TYPES,
  RELIC_TIERS,
  DISASTER_MODES,
  GARRISON_TYPES,
  COLLAPSIBLE_TYPES,
  STARFIRE_CONFIG,
  SIEGE_PROTOCOL_CONFIG,
  SIEGE_VALID_UNITS,
  normalizeSiegeConfig,
  getSiegeTargetWaves,
  getSiegeCoopMultiplier,
  MONOLITH_SIEGE_CONFIG,
  MONOLITH_SIEGE_VALID_DURATIONS,
  normalizeMonolithSiegeConfig,
  NOMADIC_PROTOCOL_CONFIG,
  normalizeNomadicConfig,
  getNomadicReserveScale,
  SUPERWEAPON_RACE_CONFIG,
  normalizeSuperweaponRaceConfig,
  getSuperweaponEconomyMult,
  getSuperweaponTechTimeMult,
  getSuperweaponCatalystCapLimit,
  GAUNTLET_LOADOUTS,
  TACTICAL_GAUNTLET_CONFIG,
  normalizeGauntletLoadoutId,
  getGauntletLoadoutSpec,
  splitGauntletLoadout,
  normalizeGauntletObjective,
  normalizeGauntletCheckpoint,
  normalizeGauntletConfig,
  normalizeGameModeId,
} from './expansionConfig.js';
import {
  WAVE2_FACTION_ORDER,
  WAVE2_FACTION_PALETTES,
  WAVE2_BUILDING_ORDER,
  WAVE2_UNIT_ORDER,
} from './wave2Factions.js';
import { WAVE2_MAPS, WAVE2_HAZARD_CONFIG } from './wave2MapConfig.js';
import { SURVIVAL_MAPS, SURVIVAL_MAP_CATALOG, SURVIVAL_MAP_BY_ID } from './map/presetsSurvival.js';
import { NOMAD_MAPS, NOMAD_MAP_CATALOG, NOMAD_MAP_BY_ID } from './map/presetsNomad.js';
import { SIEGE_MAPS, SIEGE_MAP_CATALOG, SIEGE_MAP_BY_ID } from './map/presetsSiege.js';
import { GAUNTLET_MAPS, GAUNTLET_MAP_CATALOG, GAUNTLET_MAP_BY_ID } from './map/presetsGauntlet.js';
import {
  FACTION_LORE,
  PLAYABLE_FACTIONS,
  normalizeFactionId,
  getFactionLore,
  lookupFactionDefEntry,
  getFactionCallsign,
  getYardTierName,
  getVetRankName,
  getDirectiveText,
  getUiTabLabel,
  getUiCategoryLabel,
  getRoleTagLabel,
  getHoloCueMeta,
  getTechTreeEraHeaders,
} from './factionLore.js';
import type {
  BuildingDef,
  FacilityTierSpec,
  FactionDef,
  FactionId,
  GameModeId,
  MapMeta,
  PowerDef,
  ResearchDef,
  UnitDef,
  VeterancyRankSpec,
  WeaponDef,
  YardTierSpec,
} from './types.js';

export type {
  BuildingDef,
  CitadelBreachPhase,
  CitadelIntegrityTelemetry,
  CitadelTier,
  DoomsdayAnnouncement,
  DoomsdayAnnouncementKind,
  DoomsdayLauncherStatus,
  DoomsdayLauncherTelemetry,
  DoomsdayPendingStrike,
  DoomsdayTeamTelemetry,
  DoomsdayTelemetryState,
  DoomsdayTelemetryStrike,
  DoomsdayWonderTelemetry,
  FacilityTierSpec,
  FactionDef,
  FactionId,
  GameModeId,
  GauntletCheckpoint,
  GauntletConfig,
  GauntletLoadoutId,
  GauntletLoadoutSpec,
  GauntletLoadoutUnitEntry,
  GauntletMedal,
  GauntletMedalBreakdown,
  GauntletMedalThresholds,
  GauntletObjective,
  GauntletObjectiveKind,
  GauntletObjectivePriority,
  GauntletState,
  MapMeta,
  MonolithDefenderResources,
  MonolithSiegeConfig,
  MonolithSiegeDurationSec,
  MonolithSiegeState,
  NomadicConfig,
  NomadicDepletionRate,
  NomadicMaxYardCount,
  NomadicState,
  NomadicTeamStats,
  PowerDef,
  ResearchDef,
  SiegeConfig,
  SiegeDefeatRule,
  SiegeDifficulty,
  SiegePortalDef,
  SiegeRole,
  SiegeVariant,
  SuperweaponCatalystCap,
  SuperweaponEconomyPace,
  SuperweaponRaceConfig,
  UnitDef,
  VeterancyRankSpec,
  WavePhase,
  WaveScoreLedger,
  WaveSurvivalSnapshot,
  WaveThreatClass,
  YardTierSpec,
} from './types.js';

export {
  WAVE2_FACTION_PALETTES,
  WAVE2_MAPS,
  WAVE2_HAZARD_CONFIG,
  SURVIVAL_MAPS,
  SURVIVAL_MAP_CATALOG,
  SURVIVAL_MAP_BY_ID,
  NOMAD_MAPS,
  NOMAD_MAP_CATALOG,
  NOMAD_MAP_BY_ID,
  SIEGE_MAPS,
  SIEGE_MAP_CATALOG,
  SIEGE_MAP_BY_ID,
  GAUNTLET_MAPS,
  GAUNTLET_MAP_CATALOG,
  GAUNTLET_MAP_BY_ID,
  FACTION_LORE,
  PLAYABLE_FACTIONS,
  normalizeFactionId,
  getFactionLore,
  lookupFactionDefEntry,
  getFactionCallsign,
  getYardTierName,
  getVetRankName,
  getDirectiveText,
  getUiTabLabel,
  getUiCategoryLabel,
  getRoleTagLabel,
  getHoloCueMeta,
  getTechTreeEraHeaders,
};

/** Imported once for both headless simulation and clients. Keep numeric rules immutable across matches. */
export const COMBAT_RULES = freezeRules(combatRules);
export const FACTION_MECHANICS_CONSTANTS = freezeRules(factionData.mechanics);

export const SIM_TICK_HZ = 20;
export const SIM_DT = 1 / SIM_TICK_HZ;
export const EMP_FIRE_THRESHOLD = COMBAT_RULES.status.empFireThreshold;
export const UNIT_FIRE_REVEAL_SEC = COMBAT_RULES.attack.firingRevealSec;
export const RECOIL_KICK = -0.35;
export const RECOIL_DECAY = 12;
export const STARTING_CREDITS = 1500;
export const STARTING_ALLOY = 200;
export const BASE_STORAGE = 2000;
export const BASE_ALLOY_STORAGE = 1000;
export const BUILD_RADIUS_TILES = 22;
export const SALVAGE_INFLUENCE_RADIUS = 10;
export const BASE_ALLOY_TRICKLE = 0.5;
export const SALVAGE_RELAY_RATE = 2;
export const SALVAGE_RELAY_RAW_SCRAP_RATE = 6;
export const SALVAGE_RELAY_VTX_RATE = 4;
export const SALVAGE_RELAY_RAW_VTX_RATE = 8;
export const SALVAGE_SMELTER_RATE = 0;
export const BASE_RAW_SCRAP_BUFFER = 100;
export const FACILITY_DR_WEIGHTS = [1.0, 0.85, 0.65, 0.45, 0.25] as const;
export const FACILITY_DR_FLOOR = 0.15;
export const FACILITY_LOGISTICS_DR_BONUS = 0.1;

export const FACILITY_TIERS: Record<'refinery' | 'extractor', Record<number, FacilityTierSpec>> = {
  refinery: {
    1: {
      tier: 1,
      name: 'Standard Refinery',
      cost: 0,
      alloyCost: 0,
      time: 0,
      powerDelta: 0,
      hpBonus: 0,
      processRate: 20,
      rawCap: 800,
      unloadTime: 3.0,
      prereq: [],
    },
    2: {
      tier: 2,
      name: 'Thermal Cracker',
      cost: 1100,
      alloyCost: 260,
      time: 14,
      powerDelta: -15,
      hpBonus: 0.2,
      processRate: 34,
      rawCap: 1600,
      unloadTime: 2.1,
      prereq: ['factory'],
    },
    3: {
      tier: 3,
      name: 'Catalytic Refinery',
      cost: 1800,
      alloyCost: 520,
      time: 20,
      powerDelta: -20,
      hpBonus: 0.45,
      processRate: 52,
      rawCap: 2800,
      unloadTime: 1.4,
      prereq: ['tech'],
    },
  },
  extractor: {
    1: {
      tier: 1,
      name: 'Scrap Smelter',
      cost: 0,
      alloyCost: 0,
      time: 0,
      powerDelta: 0,
      hpBonus: 0,
      processRate: 5.0,
      rawCap: 1000,
      unloadTime: 2.6,
      prereq: [],
    },
    2: {
      tier: 2,
      name: 'Arc Kiln',
      cost: 750,
      alloyCost: 150,
      time: 12,
      powerDelta: -15,
      hpBonus: 0.2,
      processRate: 9.0,
      rawCap: 2500,
      unloadTime: 1.8,
      prereq: ['factory'],
    },
    3: {
      tier: 3,
      name: 'Foundry Kiln',
      cost: 1300,
      alloyCost: 320,
      time: 18,
      powerDelta: -20,
      hpBonus: 0.45,
      processRate: 14.5,
      rawCap: 5000,
      unloadTime: 1.2,
      prereq: ['tech'],
    },
  },
};

/** Cumulative extra power draw (negative) for a facility upgraded to `tier` (1..3). */
export function getFacilityPowerDelta(type: 'refinery' | 'extractor', tier: number): number {
  const table = FACILITY_TIERS[type];
  const clamped = Math.max(1, Math.min(3, Math.round(tier || 1)));
  let total = 0;
  for (let t = 2; t <= clamped; t++) {
    total += table[t]?.powerDelta ?? 0;
  }
  return total;
}
/** Share of a unit's Alloy cost left in its wreck as a salvage pile when it dies. */
export const WRECK_SALVAGE_FRACTION = 0.6;
/** Alloy in the salvage pile a destroyed city building leaves, and paid per building cleared by placement. */
export const URBAN_BUILDING_SALVAGE_ALLOY = 75;
/** Most Alloy one placement pays for the city buildings it clears. */
export const URBAN_CLEAR_SALVAGE_CAP = 225;
/**
 * Alloy Smelters smelt overflow Vitrix: while a team's VTX sits at or above this fraction of its VTX
 * storage, each finished, powered smelter turns VTX into Alloy, never taking VTX below the line.
 */
export const SMELTER_VTX_RESERVE_FRAC = 0.9;
/** Alloy per second one smelter produces from overflow VTX (halved on low power). */
export const SMELTER_ALLOY_PER_SEC = 1.0;
/** VTX consumed per Alloy smelted. */
export const SMELTER_VTX_PER_ALLOY = 4;

export const SILO_TIER2_UPGRADE = {
  silo: {
    tier: 2,
    storage: 10000,
    cost: 450,
    alloyCost: 120,
    time: 10,
    hpBonus: 0.3,
  },
  alloysilo: {
    tier: 2,
    alloyStorage: 10000,
    cost: 500,
    alloyCost: 120,
    time: 10,
    hpBonus: 0.3,
  },
} as const;

export const YARD_TIERS: Record<number, YardTierSpec> = {
  1: {
    tier: 1,
    name: 'Command Outpost',
    popCap: 75,
    cost: 0,
    alloyCost: 0,
    time: 0,
    hpBonus: 0,
    powerBonus: 0,
    desc: 'Base Tier-1 Construction Yard (75 pop cap).',
  },
  2: {
    tier: 2,
    name: 'Tactical HQ',
    popCap: 130,
    cost: 800,
    alloyCost: 250,
    time: 18,
    hpBonus: 0.15,
    powerBonus: 20,
    desc: 'Upgrades Yard to Tier 2: raises pop cap to 130, +15% Yard HP, and +20 Grid Power.',
  },
  3: {
    tier: 3,
    name: 'Megaplex Citadel',
    popCap: 200,
    cost: 1800,
    alloyCost: 650,
    time: 26,
    hpBonus: 0.35,
    powerBonus: 45,
    desc: 'Upgrades Yard to Tier 3: raises pop cap to 200, +35% Yard HP, and +45 Grid Power.',
  },
  4: {
    tier: 4,
    name: 'Sovereign Monolith',
    popCap: 280,
    cost: 3200,
    alloyCost: 1200,
    time: 34,
    hpBonus: 0.6,
    powerBonus: 75,
    desc: 'Upgrades Yard to Tier 4: raises pop cap to 280, +60% Yard HP, and +75 Grid Power.',
  },
};

export const EXPANSION_YARD_POP_BONUS = 30;
export const MAX_TOTAL_POP_CAP = 340;

/**
 * Structural armor multipliers against non-wall structures (walls have their own armor in `damageBuilding`).
 * Light raiders harass instead of leveling bases; medium direct fire grinds steadily; true siege breaks bases.
 */
export const STRUCTURE_SMALL_ARMS_MULT = COMBAT_RULES.structure.smallArmsMult;
export const STRUCTURE_ROCKET_MULT = COMBAT_RULES.structure.rocketMult;
export const STRUCTURE_DIRECT_ARMOR_MULT = COMBAT_RULES.structure.directArmorMult;
export const STRUCTURE_BREACHER_MULT = COMBAT_RULES.structure.breacherMult;

export const REPAIR_CONFIG = {
  combatDelay: 4.0,
  vehicleSelfRate: 1.5,
  structureSelfRate: 1.8,
  wallSelfRate: 2.0,
  selfAlloyPerHp: 0.008,
  depotAlloyPerHp: 0.018,
  sapperRate: 45,
  sapperAlloyPerHp: 0.04,
  wonderSapperRate: 12,
  wonderDroneMult: 0.1,
  fieldAlloyPerHp: 0.018,
  manualRate: 25,
  manualAlloyPerHp: 0.04,
  wonderAlloyPerHp: 0.1,
  unitMicroDroneHp: 22,
  unitMicroDroneRadius: 0.22,
  unitMicroDroneReturnSpeed: 4.5,
};

export function getUnitSelfRepairDroneCount(
  def: { id?: string; category?: string; radius?: number; hp?: number; popCost?: number } | null | undefined
): number {
  if (!def || def.category !== 'vehicle' || def.id === 'logistics') return 0;
  const hp = def.hp ?? 0;
  const r = def.radius ?? 0;
  const pop = def.popCost ?? 0;
  if (hp >= 3200 || r >= 1.2 || pop >= 7) return 6;
  if (hp >= 1900 || r >= 1.02) return 5;
  if (hp >= 1300 || r >= 0.9) return 4;
  if (hp >= 850 || r >= 0.8) return 3;
  return 2;
}

export const FACTIONS: Record<string, FactionDef> = factionData.definitions;

export const FACTION_ORDER: FactionId[] = ['ironbloom', 'glassbone', 'chitin', ...(WAVE2_FACTION_ORDER as FactionId[])];

/** Max HP multiplier granted to Chitin units while an Acid Seep Surge disaster is active. */
export const CHITIN_ACID_SURGE_HP_MULT = FACTION_MECHANICS_CONSTANTS.chitin.acidSurgeHpMult;

const ELITE_AI_SHARED_CAPS = {
  usesPowers: true,
  maxRefineries: 4,
  maxExtractors: 2,
  targetHarvesters: 6,
  maxFactories: 3,
  maxDroidBays: 2,
  maxHelipads: 2,
  maxWalls: 28,
  maxWallTurrets: 5,
  maxTurrets: 8,
  allowFactoryAfterSec: 0,
  allowTech: true,
  usesCounters: true,
  usesRetreatMicro: true,
  capturesRelays: true,
  maxRelays: 4,
};

export const AI_DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    incomeMult: 1.0,
    buildRateMult: 1.0,
    waveScale: 0.65,
    thinkInterval: 3.5,
    openingDelaySec: 20,
    unitProdCooldown: 7.0,
    maxCombatUnits: 18,
    minEarlyDefenders: 2,
    minWaveSize: 6,
    garrisonReserve: 2,
    scoutGraceSec: 120,
    attackGraceSec: 240,
    scoutInterval: 75,
    waveCooldownSec: 100,
    allowEarlyHarass: false,
    harvRaidChance: 0.0,
    usesPowers: false,
    maxRefineries: 2,
    maxExtractors: 1,
    targetHarvesters: 2,
    maxFactories: 1,
    maxDroidBays: 1,
    maxHelipads: 1,
    maxWalls: 8,
    maxWallTurrets: 1,
    maxTurrets: 2,
    allowFactoryAfterSec: 150,
    allowTech: false,
    usesCounters: false,
    usesRetreatMicro: false,
    capturesRelays: true,
    maxRelays: 1,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    incomeMult: 1.0,
    buildRateMult: 1.0,
    waveScale: 1.0,
    thinkInterval: 1.8,
    openingDelaySec: 6,
    unitProdCooldown: 3.0,
    maxCombatUnits: 48,
    minEarlyDefenders: 3,
    minWaveSize: 12,
    garrisonReserve: 3,
    scoutGraceSec: 55,
    attackGraceSec: 160,
    scoutInterval: 40,
    waveCooldownSec: 75,
    allowEarlyHarass: false,
    harvRaidChance: 0.15,
    usesPowers: true,
    maxRefineries: 2,
    maxExtractors: 1,
    targetHarvesters: 2,
    maxFactories: 1,
    maxDroidBays: 1,
    maxHelipads: 1,
    maxWalls: 16,
    maxWallTurrets: 3,
    maxTurrets: 6,
    allowFactoryAfterSec: 0,
    allowTech: true,
    usesCounters: true,
    usesRetreatMicro: false,
    capturesRelays: true,
    maxRelays: 2,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    incomeMult: 1.0,
    buildRateMult: 1.0,
    waveScale: 1.3,
    thinkInterval: 0.65,
    openingDelaySec: 0,
    unitProdCooldown: 0,
    maxCombatUnits: 80,
    minEarlyDefenders: 4,
    minWaveSize: 10,
    garrisonReserve: 3,
    scoutGraceSec: 42,
    attackGraceSec: 85,
    scoutInterval: 20,
    waveCooldownSec: 35,
    allowEarlyHarass: true,
    earlyHarassSec: 65,
    harvRaidChance: 0.4,
    usesPowers: true,
    maxRefineries: 3,
    maxExtractors: 2,
    targetHarvesters: 5,
    maxFactories: 2,
    maxDroidBays: 2,
    maxHelipads: 1,
    maxWalls: 22,
    maxWallTurrets: 4,
    maxTurrets: 7,
    allowFactoryAfterSec: 0,
    allowTech: true,
    usesCounters: true,
    usesRetreatMicro: true,
    capturesRelays: true,
    maxRelays: 3,
  },
  brutal: {
    id: 'brutal',
    label: 'Brutal',
    incomeMult: 1.0,
    buildRateMult: 1.0,
    waveScale: 1.6,
    thinkInterval: 0.4,
    openingDelaySec: 0,
    unitProdCooldown: 0,
    maxCombatUnits: 120,
    minEarlyDefenders: 4,
    minWaveSize: 12,
    garrisonReserve: 4,
    scoutGraceSec: 41,
    attackGraceSec: 60,
    scoutInterval: 15,
    waveCooldownSec: 26,
    allowEarlyHarass: true,
    earlyHarassSec: 50,
    harvRaidChance: 0.55,
    ...ELITE_AI_SHARED_CAPS,
  },
  unfair: {
    id: 'unfair',
    label: 'Insane (Unfair 1.4×)',
    unfair: true,
    incomeMult: 1.4,
    buildRateMult: 1.4,
    waveScale: 1.75,
    thinkInterval: 0.35,
    openingDelaySec: 0,
    unitProdCooldown: 0,
    maxCombatUnits: 145,
    minEarlyDefenders: 4,
    minWaveSize: 14,
    garrisonReserve: 4,
    scoutGraceSec: 10,
    attackGraceSec: 55,
    scoutInterval: 14,
    waveCooldownSec: 22,
    allowEarlyHarass: true,
    earlyHarassSec: 45,
    harvRaidChance: 0.6,
    ...ELITE_AI_SHARED_CAPS,
  },
};

export const AI_DIFFICULTY_ORDER = ['easy', 'normal', 'hard', 'brutal', 'unfair'];

export const BUILDINGS: Record<string, BuildingDef> = readRoster<BuildingDef>(buildingData, FACTIONS);

export const BUILDING_ORDER = [
  'power',
  'refinery',
  'silo',
  'extractor',
  'alloysilo',
  'repairbay',
  'droidbay',
  'factory',
  'helipad',
  'wall',
  'wallgate',
  'wallturret',
  'turret',
  'sam',
  'hive',
  'emptower',
  'artillery',
  'obelisk',
  'radar',
  'launchpad',
  'tech',
  'superweapon',
  ...WAVE2_BUILDING_ORDER,
];

export const LAUNCHPAD_CONFIG = {
  rocketCost: 900,
  rocketAlloy: 220,
  rocketTime: 18,
  satCost: 325,
  satAlloy: 75,
  satTime: 8,
  launchCost: 0,
  launchAlloy: 0,
  missionDuration: 23.5,
  satDeployTime: 10.0,
  finalPassBurnupProgress: 0.75,
  satCount: 5,
  maxPasses: 2,
  /** Passes a team can hold in orbit at once (3 payloads); a launch that would exceed it is refused. */
  maxOrbitPasses: 6,
  passDuration: 42,
  gapDuration: 3.5,
  burnupDuration: 4.6,
} as const;

export const UNITS: Record<string, UnitDef> = readRoster<UnitDef>(unitData, FACTIONS);

// Unit weapons are shared across spawns. A temporary range modifier
// replaces the affected unit's weapon instead of writing into this table.
for (const def of Object.values(UNITS)) if (def.weapon) Object.freeze(def.weapon);

export const UNIT_ORDER = [
  'droid',
  'rocket',
  'engineer',
  'purge',
  'harvester',
  'salvager',
  'mcv',
  'scout',
  'flamer',
  'tank',
  'siege',
  'railgun',
  'swarmer',
  'logistics',
  'empwalker',
  'gunship',
  'interceptor',
  'dropship',
  ...WAVE2_UNIT_ORDER,
];

export const RESEARCH: Record<string, ResearchDef> = {
  upg_rad_shield: {
    id: 'upg_rad_shield',
    name: 'Ceramic Rad-Plating',
    short: 'RAD-PLATE',
    uiCategory: 'combat',
    cost: 700,
    alloyCost: 150,
    buildTime: 14,
    prereq: ['droidbay'],
    factionOverrides: {
      chitin: {
        cost: 650,
        desc: 'Hardens bio-cuticle for +15% damage resistance on Vitrix roots and crystal fields.',
      },
    },
    desc: 'Grants +75% Vitrix corrosion resistance to Enforcer & Arc-Rocket Droids.',
  },
  upg_harv_boost: {
    id: 'upg_harv_boost',
    name: 'Turbo Ripper Scoops',
    short: 'TURBO SCOOP',
    uiCategory: 'economy',
    cost: 900,
    alloyCost: 230,
    buildTime: 16,
    prereq: ['refinery', 'radar'],
    desc: 'Bulk Harvesters and Salvage Crawlers gather 35% faster and carry 15 more per load.',
  },
  upg_crystal_cracking: {
    id: 'upg_crystal_cracking',
    name: 'Catalytic Cracking',
    short: 'CRACKING',
    uiCategory: 'economy',
    cost: 1050,
    alloyCost: 280,
    buildTime: 15,
    prereq: ['refinery', 'factory'],
    desc: 'Refineries process 25% more VTX per second and extract 15% more Credits from each load of raw Vitrix.',
  },
  upg_scrap_smelting: {
    id: 'upg_scrap_smelting',
    name: 'Induction Smelting',
    short: 'SMELTING',
    uiCategory: 'economy',
    cost: 950,
    alloyCost: 240,
    buildTime: 15,
    prereq: ['extractor', 'factory'],
    desc: 'Scrap Smelters can produce 25% more Alloy per second and recover 15% more from each load of Scrap.',
  },
  upg_logistics_net: {
    id: 'upg_logistics_net',
    name: 'Automated Logistics Mesh',
    short: 'LOGI MESH',
    uiCategory: 'economy',
    cost: 1400,
    alloyCost: 420,
    buildTime: 18,
    prereq: ['tech'],
    desc: 'Harvesters and Salvagers spend 35% less time unloading. Hoppers hold 50% more raw material, and the second through fourth facilities run 10% more efficiently.',
  },
  upg_armor_hp: {
    id: 'upg_armor_hp',
    name: 'Composite Chassis',
    short: 'COMPOSITE',
    uiCategory: 'combat',
    cost: 950,
    alloyCost: 290,
    buildTime: 16,
    prereq: ['factory', 'radar'],
    desc: 'Reinforces all friendly combat units with +20% maximum HP.',
  },
  upg_voltaic_ammo: {
    id: 'upg_voltaic_ammo',
    name: 'Voltaic Munitions',
    short: 'VOLTAIC AMMO',
    uiCategory: 'combat',
    cost: 1150,
    alloyCost: 400,
    buildTime: 17,
    prereq: ['tech'],
    desc: 'A Vitrix charge increases weapon damage by 25%.',
  },
  upg_sensors: {
    id: 'upg_sensors',
    name: 'Deep-Scan Optics',
    short: 'DEEP SCAN',
    uiCategory: 'tactical',
    cost: 650,
    alloyCost: 160,
    buildTime: 12,
    prereq: ['radar'],
    desc: 'Units and buildings gain 3 sight range, and Orbital Sat-Scan recharges in 22s instead of 35s.',
  },
  upg_power_grid: {
    id: 'upg_power_grid',
    name: 'Vitrix Capacitor Grid',
    short: 'CAPACITORS',
    uiCategory: 'economy',
    cost: 900,
    alloyCost: 320,
    buildTime: 14,
    prereq: ['tech'],
    desc: 'Construction Yards and Turbine Plants generate 30% more Power, while Prism Obelisks fire 20% faster.',
  },
  upg_sat_optics: {
    id: 'upg_sat_optics',
    name: 'Orbital Sat-Link HUD',
    short: 'SAT OPTICS',
    uiCategory: 'tactical',
    cost: 950,
    alloyCost: 300,
    buildTime: 16,
    prereq: ['radar'],
    desc: 'Faster satellite passes extend weapon range by 20% and sight by 4.',
  },
  upg_ai_telemetry: {
    id: 'upg_ai_telemetry',
    name: 'Palantir AI Mesh',
    short: 'AI MESH',
    uiCategory: 'tactical',
    cost: 1350,
    alloyCost: 480,
    buildTime: 18,
    prereq: ['radar', 'tech'],
    desc: 'Predictive tracking marks hostile contacts with targeting brackets and raises the rate of fire by 20%.',
  },
  upg_swarm_ai: {
    id: 'upg_swarm_ai',
    name: 'Swarm Autonomy Core',
    short: 'SWARM AI',
    uiCategory: 'tactical',
    cost: 1250,
    alloyCost: 450,
    buildTime: 17,
    prereq: ['tech'],
    desc: 'Swarm Hive Turrets and Hive Carriers send 6 more drones per salvo, with 30% more speed and a 30% wider blast radius. EMP Shockwave recharges in 34s instead of 45s.',
  },
  upg_wall_t2: {
    id: 'upg_wall_t2',
    name: 'Reinforced Bastion Walls (T2)',
    short: 'WALLS T2',
    uiCategory: 'fortifications',
    cost: 950,
    alloyCost: 300,
    buildTime: 16,
    prereq: ['factory'],
    desc: 'Tier 2 Walls and Wall Turrets gain 75% more HP and take 20% less damage. Their guns gain 15% more damage and 1.5 range.',
  },
  upg_wall_t3: {
    id: 'upg_wall_t3',
    name: 'Aegis Citadel Walls (T3)',
    short: 'WALLS T3',
    uiCategory: 'fortifications',
    cost: 1650,
    alloyCost: 580,
    buildTime: 20,
    prereq: ['tech', 'upg_wall_t2'],
    allowedFactions: ['ironbloom'],
    desc: 'Tier 3 Citadel armor gives Walls and Wall Turrets 160% more HP, 32% less incoming damage and 14 HP/s self-repair. Their guns gain 25% more damage and 3.0 range.',
  },
  upg_edict_overdrive: {
    id: 'upg_edict_overdrive',
    name: 'Edict: Martial Overdrive',
    short: 'EDICT: OVERDRIVE',
    uiCategory: 'edicts',
    cost: 750,
    alloyCost: 200,
    buildTime: 14,
    prereq: ['radar'],
    desc: 'Unlock Martial Overdrive to speed movement, fire and production by 20% for 45s. The grid loses 10% efficiency while active, and the edict has a 90s cooldown.',
  },
  upg_edict_silent_grid: {
    id: 'upg_edict_silent_grid',
    name: 'Edict: Silent Grid',
    short: 'EDICT: SILENT GRID',
    uiCategory: 'edicts',
    cost: 650,
    alloyCost: 160,
    buildTime: 12,
    prereq: ['radar'],
    desc: 'Unlock Silent Grid to shrink enemy detection radius by 40% and cut VTX research costs by 25% for 45s. The edict has a 90s cooldown.',
  },
  upg_edict_scorched: {
    id: 'upg_edict_scorched',
    name: 'Edict: Scorched Earth',
    short: 'EDICT: SCORCHED',
    uiCategory: 'edicts',
    cost: 1050,
    alloyCost: 340,
    buildTime: 16,
    prereq: ['tech'],
    desc: 'Unlock Scorched Earth to make your wrecks explode and increase damage to buildings by 25% for 45s. The edict takes 90s to recharge.',
  },
};

export const RESEARCH_ORDER = [
  'upg_harv_boost',
  'upg_crystal_cracking',
  'upg_scrap_smelting',
  'upg_logistics_net',
  'upg_power_grid',
  'upg_rad_shield',
  'upg_armor_hp',
  'upg_voltaic_ammo',
  'upg_wall_t2',
  'upg_wall_t3',
  'upg_sensors',
  'upg_sat_optics',
  'upg_ai_telemetry',
  'upg_swarm_ai',
  'upg_edict_overdrive',
  'upg_edict_silent_grid',
  'upg_edict_scorched',
];

export const UI_CATEGORIES = {
  structures: [
    { id: 'economy', label: 'INFRASTRUCTURE & ECONOMY', accent: 'amber' },
    { id: 'production', label: 'PRODUCTION', accent: 'cyan' },
    { id: 'fortifications', label: 'FORTIFICATIONS', accent: 'steel' },
    { id: 'defenses', label: 'BASE DEFENSES', accent: 'red' },
    { id: 'tech', label: 'TECH & SUPERWEAPONS', accent: 'violet' },
  ],
  droids: [
    { id: 'combat', label: 'COMBAT DROIDS', accent: 'red' },
    { id: 'specialist', label: 'SPECIALIST & HAZMAT', accent: 'cyan' },
  ],
  vehicles: [
    { id: 'economy', label: 'ECONOMY & EXPANSION', accent: 'amber' },
    { id: 'combat', label: 'FRONTLINE & SIEGE', accent: 'red' },
    { id: 'drone_air', label: 'DRONE WARFARE & AIR', accent: 'cyan' },
  ],
  research: [
    { id: 'economy', label: 'ECONOMY & POWER', accent: 'amber' },
    { id: 'combat', label: 'COMBAT & ARMOR', accent: 'red' },
    { id: 'fortifications', label: 'FORTIFICATIONS', accent: 'steel' },
    { id: 'tactical', label: 'TACTICAL & DRONE AI', accent: 'cyan' },
    { id: 'edicts', label: 'COMMANDER EDICTS', accent: 'violet' },
  ],
};

export const POWERS: Record<string, PowerDef> = {
  recon_sweep: {
    id: 'recon_sweep',
    name: 'Orbital Sat-Scan',
    short: 'SAT-SCAN',
    prereq: ['radar'],
    cooldown: 35,
    reducedCooldown: 22,
    radiusTiles: 18,
    duration: 15,
    desc: 'A thermal and radar sweep reveals an 18-tile radius through the Fog of War for 15s.',
  },
  emp_shockwave: {
    id: 'emp_shockwave',
    name: 'EMP Shockwave',
    short: 'EMP PULSE',
    prereq: ['emptower'],
    cooldown: 45,
    reducedCooldown: 34,
    radiusTiles: 5.25,
    damage: 85,
    empDuration: 5.0,
    desc: 'A microwave pulse destroys incoming swarms and missiles and stuns machines for 5s.',
  },
  catalyst_strike: {
    id: 'catalyst_strike',
    name: 'Catalyst Strike',
    short: 'CATALYST',
    prereq: ['superweapon'],
    cooldown: 90,
    radiusTiles: 3.75,
    damage: 800,
    desc: 'The base strike deals 800 AoE damage. Each faction uses a different warhead to hit enemy positions.',
  },
};

export const VETERANCY: VeterancyRankSpec[] = [
  { rank: 0, name: 'Standard', kills: 0, xpMult: 0, hpMult: 1.0, dmgMult: 1.0, regen: 0 },
  { rank: 1, name: 'Veteran', kills: 5, xpMult: 4.0, hpMult: 1.15, dmgMult: 1.15, regen: 0 },
  { rank: 2, name: 'Elite', kills: 12, xpMult: 10.0, hpMult: 1.3, dmgMult: 1.3, regen: 3.0 },
];

export function getUnitVetXpThreshold(baseHp: number, rank: number): number {
  return Math.round(Math.max(100, baseHp) * (VETERANCY[rank]?.xpMult ?? 0));
}

export const CRYSTAL_CONFIG = {
  maxAmount: 100,
  viridianMaxAmount: 950,
  viridianValue: 7,
  voltaicValue: 13,
  spreadInterval: 2.1,
  moistureBoost: 2.2,
  seepPulseInterval: 14.0,
  viridianRadDps: 4.0,
  voltaicRadDps: 7.5,
  voltaicBlastRadius: 5.2,
  voltaicBlastDamage: 48,
};

export const MAP_CATALOG: MapMeta[] = [
  // ---- 2-PLAYER MAPS ----
  {
    id: 'rustbasin',
    name: 'Rustbasin Gulch',
    players: 2,
    theme: 'wasteland',
    tag: 'Classic Valley',
    subtitle: 'Overgrown terracotta ridges flanking a luminous acid-seep valley',
    desc: 'From the red ridges you can watch both bridges across the acid valley.',
    layout: 'diagonal_river',
  },
  {
    id: 'bridgehead',
    name: 'Acid Bridgehead',
    players: 2,
    theme: 'acid_marsh',
    tag: 'Chokepoint Assault',
    subtitle: 'Industrial highway causeways spanning a glowing Vitrix chasm',
    desc: 'Convoys have to cross the Vitrix chasm by highway, making the bridges a good place to catch them.',
    layout: 'chasm_bridges',
  },
  {
    id: 'caldera',
    name: 'Twin Seep Caldera',
    players: 2,
    theme: 'voltaic_caldera',
    tag: 'Voltaic Risk',
    subtitle: 'Volatile central Voltaic crater ringed by mossy terraces',
    desc: 'Two crystal vents feed the crater floor, where one stray shot can set off a field of Voltaic Vitrix.',
    layout: 'central_crater',
  },

  // ---- 3-PLAYER MAPS ----
  {
    id: 'triad_foundry',
    name: 'Triad Foundry',
    players: 3,
    theme: 'megacity',
    tag: '3-Way Industrial',
    subtitle: 'Three heavy smelter districts converging on a megacity foundry core',
    desc: 'The roads from all three smelter districts meet in the foundry plaza. Watch the third approach when you commit to a fight.',
    layout: 'tri_radial',
  },
  {
    id: 'hex_crossing',
    name: 'Hex-Core Crossing',
    players: 3,
    theme: 'voltaic_caldera',
    tag: 'Crystal Hub',
    subtitle: 'Tri-axis transit boulevards radiating from a hexagonal Vitrix nexus',
    desc: 'Three boulevards meet at a six-sided Vitrix deposit that can blow under the first column to reach it.',
    layout: 'tri_spokes',
  },
  {
    id: 'slag_delta',
    name: 'Slag Delta',
    players: 3,
    theme: 'acid_marsh',
    tag: 'Tri-River Basin',
    subtitle: 'Three-branching acid estuary dividing overgrown industrial districts',
    desc: 'Three arms of the acid estuary divide the factories, leaving rich pockets of marsh between them.',
    layout: 'tri_delta',
  },

  // ---- 4-PLAYER MAPS ----
  {
    id: 'quadrant_megaplex',
    name: 'Quadrant Megaplex',
    players: 4,
    theme: 'megacity',
    tag: 'Urban 4-Corner',
    subtitle: 'Four fortified megacity quadrants linked by orthogonal neon boulevards',
    desc: 'Four fortified districts face the same salvage plazas across long, straight avenues with little room to turn.',
    layout: 'quad_grid',
  },
  {
    id: 'fourway_overpass',
    name: 'Four-Way Overpass',
    players: 4,
    theme: 'acid_marsh',
    tag: 'Bridge Skirmish',
    subtitle: 'Cruciform acid canals crossed by four elevated highway causeways',
    desc: 'Four highways cross a pair of intersecting acid canals, giving teams a choice of fronts in 2v2 or a four-way free-for-all.',
    layout: 'quad_cross',
  },
  {
    id: 'vitrix_basin',
    name: 'Vitrix Basin',
    players: 4,
    theme: 'voltaic_caldera',
    tag: 'Crystal Bowl',
    subtitle: 'Four outer command plateaus overlooking a sunken Vitrix super-deposit',
    desc: 'All four command plateaus overlook a rich Vitrix deposit where a single blast can set off a chain reaction.',
    layout: 'quad_basin',
  },

  // ---- 5-PLAYER MAPS ----
  {
    id: 'pentad_concourse',
    name: 'Pentad Concourse',
    players: 5,
    theme: 'megacity',
    tag: '5-Way Metro Ring',
    subtitle: 'Five perimeter arcology wards orbiting a pentagonal boulevard and contested transit core',
    desc: 'A ring road connects five districts, so you can go around the fighting at the interchange and come in from the side.',
    layout: 'pent_ring',
  },
  {
    id: 'pentagon_caldera',
    name: 'Pentagon Caldera',
    players: 5,
    theme: 'voltaic_caldera',
    tag: '5P Voltaic Bowl',
    subtitle: 'Five elevated basalt command ridges overlooking a volatile pentagonal Vitrix crater',
    desc: 'Five basalt ridges overlook the Voltaic crater. Harvesters working the rich vents below are in range of fire from above.',
    layout: 'pent_caldera',
  },
  {
    id: 'fivefold_estuary',
    name: 'Fivefold Estuary',
    players: 5,
    theme: 'acid_marsh',
    tag: '5-Bridge Island',
    subtitle: 'Five-armed glowing acid estuary bridged by five highway causeways into a central refinery island',
    desc: 'Each of the five sectors has a bridge to the refinery island, and every crossing gives a rival another way in.',
    layout: 'pent_estuary',
  },

  // ---- 6-PLAYER MAPS ----
  {
    id: 'six_sector_ring',
    name: 'Six-Sector Ring',
    players: 6,
    theme: 'megacity',
    tag: '6-Way Metro Ring',
    subtitle: 'Six perimeter districts orbiting a ring boulevard and contested metro core',
    desc: 'A ring road lets forces from six districts swing around the city center and strike a neighbor’s flank.',
    layout: 'hex_ring',
  },
  {
    id: 'spire_citadel_hex',
    name: 'Spire Citadel Hex',
    players: 6,
    theme: 'voltaic_caldera',
    tag: 'Voltaic Citadel',
    subtitle: 'Six symmetrical bastions converging on an elevated Voltaic citadel',
    desc: 'Six bastions face a hilltop citadel where the Salvage Relays sit among volatile crystal deposits.',
    layout: 'hex_citadel',
  },
  {
    id: 'grand_causeway',
    name: 'Grand Causeway',
    players: 6,
    theme: 'acid_marsh',
    tag: '3v3 Split Theater',
    subtitle: 'Three western and three eastern strongholds split by a bridged acid canal',
    desc: 'Three strongholds stand on each side of the acid canal. A push across one bridge leaves the others open to a counterattack.',
    layout: 'hex_causeway',
  },

  // ---- EXPANSION MAPS ----
  ...EXPANSION_MAPS,
  ...WAVE2_MAPS,

  // ---- SOLARPUNK SKIRMISH MAP ----
  {
    id: 'helios_commons',
    name: 'Helios Commons',
    players: 4,
    supportedPlayers: [2, 3, 4, 5, 6],
    theme: 'solarpunk',
    tag: 'Solarpunk 2–6P',
    subtitle: 'Sunlit biophilic garden terraces, turquoise canals, and vertical forests around a central conservatory',
    desc: 'Garden terraces radiate from the conservatory, giving 2 to 6 players an even start along the canals.',
    layout: 'radial_terrace',
  },

  // ---- CUSTOM PROCEDURAL MODE ----
  {
    id: 'procedural',
    name: 'Custom Procedural',
    players: 0,
    configurablePlayers: [2, 3, 4, 5, 6],
    theme: 'megacity',
    tag: 'Seeded Generator',
    subtitle: 'Custom seeded battlefield with tunable biome, resources, city density, and water',
    desc: 'Choose the player count, terrain, resources, city density and water, then save the seed to play the same battlefield again.',
    layout: 'procedural',
  },
];

export const MAPS: Record<string, MapMeta> = Object.fromEntries(
  [...MAP_CATALOG, ...SURVIVAL_MAPS, ...NOMAD_MAPS, ...SIEGE_MAPS, ...GAUNTLET_MAPS].map((m) => [m.id, m])
);

/**
 * Returns the selectable player counts for a multi-player-count preset map
 * (Nomad/Siege multi-count maps and non-expansion skirmish maps with `supportedPlayers`
 * such as `helios_commons`), or `null` for fixed-count, expansion, survival, gauntlet, or procedural maps.
 */
export function getSelectableMapPlayerCounts(mapOrId: MapMeta | string | null | undefined): readonly number[] | null {
  const meta = typeof mapOrId === 'string' ? MAPS[mapOrId] : mapOrId;
  if (!meta || meta.id === 'procedural') return null;
  if (SURVIVAL_MAP_BY_ID[meta.id] || GAUNTLET_MAP_BY_ID[meta.id]) return null;
  if (SIEGE_MAP_BY_ID[meta.id] || NOMAD_MAP_BY_ID[meta.id]) {
    return Array.isArray(meta.supportedPlayers) && meta.supportedPlayers.length > 1 ? meta.supportedPlayers : null;
  }
  if (!meta.expansion && Array.isArray(meta.supportedPlayers) && meta.supportedPlayers.length > 1) {
    return meta.supportedPlayers;
  }
  return null;
}

/**
 * Returns the map catalog entries compatible with a game mode.
 * `siege_protocol` surfaces the 3 dedicated Survival maps;
 * `monolith_siege` surfaces dedicated Siege fortress maps first alongside all compatible Skirmish maps;
 * `nomadic_mcv` surfaces dedicated Nomad maps first alongside all compatible Skirmish maps;
 * `tactical_gauntlet` surfaces the 3 curated Tactical Gauntlet puzzle operations;
 * standard modes keep `MAP_CATALOG`.
 */
export function getMapsForMode(mode: GameModeId): MapMeta[] {
  if (mode === 'siege_protocol') {
    return SURVIVAL_MAPS.filter((m) => !m.modeTags || m.modeTags.includes('siege_protocol'));
  }
  if (mode === 'monolith_siege') {
    const siege = SIEGE_MAPS.filter((m) => !m.modeTags || m.modeTags.includes('monolith_siege'));
    const compatible = MAP_CATALOG.filter((m) => !m.modeTags || m.modeTags.includes('monolith_siege'));
    return [...siege, ...compatible];
  }
  if (mode === 'nomadic_mcv') {
    const nomad = NOMAD_MAPS.filter((m) => !m.modeTags || m.modeTags.includes('nomadic_mcv'));
    const compatible = MAP_CATALOG.filter((m) => !m.modeTags || m.modeTags.includes('nomadic_mcv'));
    return [...nomad, ...compatible];
  }
  if (mode === 'tactical_gauntlet') {
    return GAUNTLET_MAPS.filter((m) => !m.modeTags || m.modeTags.includes('tactical_gauntlet'));
  }
  return MAP_CATALOG.filter((m) => !m.modeTags || m.modeTags.includes(mode));
}

export const PROCEDURAL_OPTIONS = {
  players: [2, 3, 4, 5, 6],
  themes: [
    {
      id: 'megacity',
      label: 'Megacity',
      desc: 'Neon avenues cut through dense city blocks and open onto broad concrete plazas.',
    },
    {
      id: 'wasteland',
      label: 'Wasteland',
      desc: 'Open ground between the rusted outposts gives fast columns room to flank along the ochre ridges.',
    },
    {
      id: 'acid_marsh',
      label: 'Acid Marsh',
      desc: 'Rich Vitrix beds line the acid channels, funneling traffic toward the bridges.',
    },
    {
      id: 'voltaic_caldera',
      label: 'Voltaic Caldera',
      desc: 'The richest vents lie on broken basalt terraces where Voltaic crystals can erupt under fire.',
    },
  ],
  resources: [
    { id: 'scarce', label: 'Scarce', crystalMult: 0.65, salvageCount: 2 },
    { id: 'standard', label: 'Standard', crystalMult: 1.0, salvageCount: 4 },
    { id: 'rich', label: 'Rich', crystalMult: 1.4, salvageCount: 5 },
    { id: 'abundant', label: 'Abundant', crystalMult: 1.85, salvageCount: 6 },
  ],
  urbanDensity: [
    { id: 'sparse', label: 'Sparse', densityMult: 0.55 },
    { id: 'standard', label: 'Standard', densityMult: 1.0 },
    { id: 'dense', label: 'Dense', densityMult: 1.45 },
  ],
  waterLevel: [
    { id: 'dry', label: 'Dry', coverage: 0.0 },
    { id: 'rivers', label: 'Rivers', coverage: 0.45 },
    { id: 'islands', label: 'Islands', coverage: 0.8 },
  ],
  startingCredits: [1200, 1800, 3500, 8000],
  defaults: {
    players: 2,
    theme: 'megacity',
    resources: 'standard',
    urbanDensity: 'standard',
    waterLevel: 'rivers',
    startingCredits: 1800,
    seed: 1337,
  },
};

export interface DefWithFactionText {
  id?: string;
  name?: string;
  short?: string;
  desc?: string;
}

function resolveFactionDefField(
  def: DefWithFactionText | null | undefined,
  factionId: FactionId | string | null,
  field: 'name' | 'short' | 'desc'
): string | undefined {
  if (!def || !factionId) return undefined;
  return lookupFactionDefEntry(def.id, factionId)?.[field];
}

export function getDefName(
  def: DefWithFactionText | null | undefined,
  factionId: FactionId | string | null = null
): string {
  if (!def) return '';
  return resolveFactionDefField(def, factionId, 'name') || def.name || def.id || '';
}

export function getDefShort(
  def: DefWithFactionText | null | undefined,
  factionId: FactionId | string | null = null
): string {
  if (!def) return '';
  return resolveFactionDefField(def, factionId, 'short') || def.short || getDefName(def, factionId);
}

export function getDefDesc(
  def: DefWithFactionText | null | undefined,
  factionId: FactionId | string | null = null
): string {
  if (!def) return '';
  return resolveFactionDefField(def, factionId, 'desc') || def.desc || '';
}

const _factionBuildingOrderCache = new Map<string, string[]>();
const _factionUnitOrderCache = new Map<string, string[]>();
const _factionResearchOrderCache = new Map<string, string[]>();

function normalizeOptionalFactionKey(factionId: FactionId | string | null | undefined): FactionId | null {
  if (!factionId) return null;
  const key = String(factionId).toLowerCase();
  if (key === 'ironbloom' || key === 'glassbone' || key === 'chitin' || key === 'aurelia' || key === 'rustborn') {
    return key;
  }
  return null;
}

function mergeWeaponOverride(
  baseWeapon: WeaponDef | null | undefined,
  overrideWeapon: Partial<WeaponDef> | null | undefined
): WeaponDef | null | undefined {
  if (overrideWeapon === undefined) return baseWeapon;
  if (overrideWeapon === null) return null;
  if (baseWeapon) {
    return Object.freeze({ ...baseWeapon, ...overrideWeapon });
  }
  return Object.freeze({ ...overrideWeapon } as WeaponDef);
}

/**
 * Returns true if a building, unit, or research definition is available to `factionId`.
 * Definitions without `allowedFactions` are shared by all factions.
 */
export function isAllowedForFaction(
  def: { allowedFactions?: readonly FactionId[] } | null | undefined,
  factionId: FactionId | string | null | undefined
): boolean {
  if (!def) return false;
  const allowed = def.allowedFactions;
  if (!allowed || allowed.length === 0) return true;
  if (!factionId) return true;
  const key = normalizeOptionalFactionKey(factionId);
  if (!key) return false;
  return allowed.includes(key);
}

function createFactionResolver<TBase extends { factionOverrides?: Partial<Record<FactionId, object>> }>(
  table: Record<string, TBase>,
  merge: (base: TBase, over: NonNullable<NonNullable<TBase['factionOverrides']>[FactionId]>) => TBase
) {
  // Only canonical keys enter the cache. Hot lookups skip both normalization and
  // the base table. Resolve mixed-case input through the very same row.
  const cache = new Map<string, Record<string, TBase>>();
  return (id: string, factionId?: FactionId | string | null): TBase | undefined => {
    if (!factionId) return table[id];
    const cached = cache.get(factionId)?.[id];
    if (cached) return cached;
    const base = table[id];
    if (!base) return undefined;
    const key = normalizeOptionalFactionKey(factionId);
    if (!key) return base;
    let row = cache.get(key);
    if (!row) {
      row = Object.create(null) as Record<string, TBase>;
      cache.set(key, row);
    } else if (row[id]) {
      return row[id];
    }
    const over = base.factionOverrides?.[key] as
      | NonNullable<NonNullable<TBase['factionOverrides']>[FactionId]>
      | undefined;
    const resolved = over ? Object.freeze(merge(base, over)) : base;
    row[id] = resolved;
    return resolved;
  };
}

function getCachedFactionOrder(
  baseOrder: string[],
  table: Record<string, { allowedFactions?: readonly FactionId[] }>,
  cache: Map<string, string[]>,
  factionId?: FactionId | string | null
): string[] {
  const facKey = normalizeOptionalFactionKey(factionId);
  if (!facKey) return baseOrder;
  let cached = cache.get(facKey);
  if (!cached) {
    cached = baseOrder.filter((id) => isAllowedForFaction(table[id], facKey));
    cache.set(facKey, cached);
  }
  return cached;
}

/**
 * Resolves a faction-specific BuildingDef (merging `factionOverrides` and weapon overrides)
 * using an immutable per-faction cache for zero per-tick allocations.
 */
export const resolveBuildingDef = createFactionResolver(BUILDINGS, (base, over) => ({
  ...base,
  ...over,
  weapon: mergeWeaponOverride(base.weapon, over.weapon),
}));

/**
 * Resolves a faction-specific UnitDef (merging `factionOverrides` and weapon overrides)
 * using an immutable per-faction cache for zero per-tick allocations.
 */
export const resolveUnitDef = createFactionResolver(UNITS, (base, over) => ({
  ...base,
  ...over,
  weapon: mergeWeaponOverride(base.weapon, over.weapon) ?? null,
}));

/**
 * Resolves a faction-specific ResearchDef (merging `factionOverrides`)
 * using an immutable per-faction cache for zero per-tick allocations.
 */
export const resolveResearchDef = createFactionResolver(RESEARCH, (base, over) => ({
  ...base,
  ...over,
}));

/** Returns the ordered list of buildable building IDs available to `factionId`. */
export function getFactionBuildingOrder(factionId?: FactionId | string | null): string[] {
  return getCachedFactionOrder(BUILDING_ORDER, BUILDINGS, _factionBuildingOrderCache, factionId);
}

/** Returns the ordered list of unit IDs available to `factionId`. */
export function getFactionUnitOrder(factionId?: FactionId | string | null): string[] {
  return getCachedFactionOrder(UNIT_ORDER, UNITS, _factionUnitOrderCache, factionId);
}

/** Returns the ordered list of research IDs available to `factionId`. */
export function getFactionResearchOrder(factionId?: FactionId | string | null): string[] {
  return getCachedFactionOrder(RESEARCH_ORDER, RESEARCH, _factionResearchOrderCache, factionId);
}
