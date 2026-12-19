/**
 * Authoritative Game Design Data Tables for MALFUTURE.
 * 3-Tier RTS Tech Tree, Factions, Maps, Research, Commander Powers & Mutators.
 */

import { EXPANSION_MAPS } from './expansionConfig.js';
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
  WAVE2_FACTIONS,
  WAVE2_FACTION_PALETTES,
  WAVE2_BUILDING_ORDER,
  WAVE2_BUILDINGS,
  WAVE2_UNIT_ORDER,
  WAVE2_UNITS,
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

export const SIM_TICK_HZ = 20;
export const SIM_DT = 1 / SIM_TICK_HZ;
export const EMP_FIRE_THRESHOLD = 1.5;
export const UNIT_FIRE_REVEAL_SEC = 2;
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
export const STRUCTURE_SMALL_ARMS_MULT = 0.25;
export const STRUCTURE_ROCKET_MULT = 0.35;
export const STRUCTURE_DIRECT_ARMOR_MULT = 0.55;
export const STRUCTURE_BREACHER_MULT = 0.85;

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

export const FACTIONS: Record<string, FactionDef> = {
  ironbloom: {
    id: 'ironbloom',
    name: 'Ironbloom Syndicate',
    shortName: 'IRONBLOOM',
    tagline: 'Armored blast-plate unionists. +15% unit & building HP, +5% firepower.',
    costMult: 1.0,
    buildSpeedMult: 1.0,
    hpMult: 1.15,
    speedMult: 1.0,
    damageMult: 1.05,
    harvestMult: 1.0,
    harvestRateMult: 1.0,
    vitrixImmune: false,
    vitrixRegen: 0,
    color: '#e25236',
    secondaryColor: '#e8b339',
  },
  glassbone: {
    id: 'glassbone',
    name: 'Glassbone Collective',
    shortName: 'GLASSBONE',
    tagline: 'Fragile hyper-mobile prism runners. +15% speed, +20% harvest, -14% HP, splitting beams.',
    costMult: 1.0,
    buildSpeedMult: 1.0,
    hpMult: 0.86,
    speedMult: 1.15,
    damageMult: 1.0,
    harvestMult: 1.2,
    harvestRateMult: 1.2,
    vitrixImmune: false,
    vitrixRegen: 0,
    color: '#2b9bf0',
    secondaryColor: '#f5c438',
  },
  chitin: {
    id: 'chitin',
    name: 'Chitin Covenant',
    shortName: 'CHITIN',
    tagline: 'Bio-synthetic Vitrix symbionts. Swarm fast, harvest rich, and heal rapidly on crystal fields.',
    costMult: 0.85,
    buildSpeedMult: 1.28,
    hpMult: 0.88,
    speedMult: 1.1,
    damageMult: 0.96,
    harvestMult: 1.25,
    harvestRateMult: 1.25,
    vitrixImmune: true,
    vitrixRegen: 8.0,
    color: '#c842ff',
    secondaryColor: '#9eff38',
  },
  ...WAVE2_FACTIONS,
};

export const FACTION_ORDER: FactionId[] = ['ironbloom', 'glassbone', 'chitin', ...(WAVE2_FACTION_ORDER as FactionId[])];

/** Max HP multiplier granted to Chitin units while an Acid Seep Surge disaster is active. */
export const CHITIN_ACID_SURGE_HP_MULT = 1.05;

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

export const BUILDINGS: Record<string, BuildingDef> = {
  // ---- TIER 1 ----
  yard: {
    id: 'yard',
    name: 'Construction Yard',
    short: 'CYARD',
    tier: 1,
    uiCategory: 'economy',
    w: 4,
    h: 4,
    cost: 0,
    alloyCost: 0,
    buildTime: 0,
    hp: 4800,
    power: 40,
    sight: 22,
    influenceRadius: 22,
    storage: 500,
    alloyStorage: 600,
    prereq: [],
    buildable: false,
    desc: 'Core command hub. Supplies +40 Power, +500 VTX cap, +600 Alloy cap, +0.5 Alloy/s orbital drop-tether, and projects a 22-tile base influence zone. Upgradeable to Tier 4 for higher pop cap; pack into an MCV [U] to relocate.',
  },
  power: {
    id: 'power',
    name: 'Turbine Plant',
    short: 'TURBINE',
    tier: 1,
    uiCategory: 'economy',
    w: 3,
    h: 2,
    cost: 550,
    alloyCost: 0,
    buildTime: 7,
    hp: 1650,
    power: 100,
    sight: 12,
    influenceRadius: 13,
    storage: 0,
    prereq: ['yard'],
    buildable: true,
    desc: 'Generates +100 Grid Power. Low power halves build & defense speed.',
  },
  refinery: {
    id: 'refinery',
    name: 'Vitrix Refinery',
    short: 'REFINERY',
    tier: 1,
    uiCategory: 'economy',
    w: 4,
    h: 3,
    cost: 2000,
    alloyCost: 0,
    buildTime: 18,
    hp: 2800,
    power: -35,
    sight: 13,
    influenceRadius: 13,
    storage: 1500,
    prereq: ['yard'],
    buildable: true,
    spawnsHarvester: true,
    desc: 'Refines raw Vitrix into Credits (20/s base, upgradable to T3, +1500 VTX cap). Includes 1 free Bulk Harvester.',
  },
  silo: {
    id: 'silo',
    name: 'Crystal Silo',
    short: 'SILO',
    tier: 1,
    uiCategory: 'economy',
    nonEssentialForVictory: true,
    w: 2,
    h: 3,
    cost: 450,
    alloyCost: 0,
    buildTime: 8,
    hp: 1250,
    power: -10,
    sight: 10,
    influenceRadius: 10,
    storage: 5000,
    prereq: ['refinery'],
    buildable: true,
    volatileOnDeath: true,
    desc: 'Adds +5000 VTX credit capacity (upgradable to +10000 at Tier 2). Volatile bio-mineral blast on destruction.',
  },
  extractor: {
    id: 'extractor',
    name: 'Scrap Smelter',
    short: 'SMELTER',
    tier: 1,
    uiCategory: 'economy',
    w: 3,
    h: 2,
    cost: 1200,
    alloyCost: 0,
    buildTime: 13,
    hp: 2100,
    power: -20,
    sight: 12,
    influenceRadius: 12,
    storage: 0,
    alloyStorage: 300,
    prereq: ['refinery'],
    buildable: true,
    alloyRate: 0,
    spawnsSalvager: true,
    desc: 'Smelts raw Scrap into Alloy (5/s base, upgradable to T3, +300 Alloy cap). Spare capacity smelts overflow VTX into Alloy (4 VTX : 1 Alloy, up to 1/s) while VTX storage is 90% full or more. Includes 1 free Salvage Crawler.',
  },
  alloysilo: {
    id: 'alloysilo',
    name: 'Alloy Vault',
    short: 'ALLOY VAULT',
    tier: 1,
    uiCategory: 'economy',
    nonEssentialForVictory: true,
    w: 3,
    h: 2,
    cost: 500,
    alloyCost: 0,
    buildTime: 9,
    hp: 1750,
    power: -10,
    sight: 10,
    influenceRadius: 10,
    storage: 0,
    alloyStorage: 5000,
    prereq: ['refinery'],
    buildable: true,
    desc: 'Reinforced salvage ingot vault. Adds +5000 Alloy storage capacity (upgradable to +10000 at Tier 2).',
  },
  droidbay: {
    id: 'droidbay',
    name: 'Droid Assembly',
    short: 'DROID BAY',
    tier: 1,
    uiCategory: 'production',
    w: 3,
    h: 4,
    cost: 900,
    alloyCost: 0,
    buildTime: 9,
    hp: 2100,
    power: -20,
    sight: 13,
    influenceRadius: 13,
    storage: 0,
    prereq: ['power'],
    buildable: true,
    trains: 'droid',
    desc: 'Fabricates Enforcer, Arc-Rocket, Sapper, and Purge Droids.',
  },
  wall: {
    id: 'wall',
    name: 'Fortified Wall',
    short: 'WALL',
    tier: 1,
    uiCategory: 'fortifications',
    nonEssentialForVictory: true,
    w: 1,
    h: 1,
    cost: 55,
    alloyCost: 0,
    buildTime: 1.5,
    hp: 2000,
    power: 0,
    sight: 7,
    influenceRadius: 8,
    storage: 0,
    prereq: ['yard'],
    buildable: true,
    isWall: true,
    continuousPlace: true,
    desc: 'Cheap heavy perimeter wall. Bulldozes terrain obstacles, shelters nearby defenders (-30% damage, +15% range), and upgrades to T2/T3 Citadel Walls.',
  },
  wallgate: {
    id: 'wallgate',
    name: 'Fortress Gate',
    short: 'GATE',
    tier: 1,
    uiCategory: 'fortifications',
    nonEssentialForVictory: true,
    w: 1,
    h: 1,
    cost: 120,
    alloyCost: 0,
    buildTime: 2.5,
    hp: 1850,
    power: 0,
    sight: 8,
    influenceRadius: 8,
    storage: 0,
    prereq: ['yard'],
    buildable: true,
    isWall: true,
    isGate: true,
    continuousPlace: false,
    desc: 'Allied pass-through fortress gate. Opens automatically for friendly forces & harvesters while locking out enemies. Click onto a wall to convert.',
  },
  wallturret: {
    id: 'wallturret',
    name: 'Wall Bastion Turret',
    short: 'WALL GUN',
    tier: 1,
    uiCategory: 'fortifications',
    nonEssentialForVictory: true,
    w: 1,
    h: 1,
    cost: 780,
    alloyCost: 195,
    buildTime: 9.5,
    hp: 2500,
    power: -22,
    sight: 16,
    influenceRadius: 8,
    storage: 0,
    prereq: ['wall'],
    buildable: true,
    requiresPower: true,
    isWall: true,
    continuousPlace: false,
    weapon: {
      damage: 34,
      range: 16.5,
      cooldown: 0.72,
      projectile: 'shell',
      speed: 38,
      splash: 0.4,
      canHitAir: true,
      bonusVsVehicle: 1.2,
    },
    desc: 'Fortified perimeter bastion segment crowned with a long-range autocannon turret. Best placed sparingly at key wall angles.',
  },
  turret: {
    id: 'turret',
    name: 'Flak Bunker',
    short: 'FLAK BUNKER',
    tier: 1,
    uiCategory: 'defenses',
    nonEssentialForVictory: true,
    w: 2,
    h: 2,
    cost: 580,
    alloyCost: 120,
    buildTime: 9.0,
    hp: 2500,
    power: -15,
    sight: 16,
    influenceRadius: 10,
    storage: 0,
    prereq: ['droidbay'],
    buildable: true,
    weapon: {
      damage: 36,
      range: 16.0,
      cooldown: 0.65,
      projectile: 'tracer',
      speed: 36,
      splash: 0,
      canHitAir: true,
    },
    factionOverrides: {
      rustborn: {
        weapon: {
          splash: 1.8,
        },
      },
    },
    desc: 'Twin autocannon perimeter defense. Targets ground and air.',
  },

  // ---- TIER 2 ----
  factory: {
    id: 'factory',
    name: 'War Foundry',
    short: 'FOUNDRY',
    tier: 2,
    uiCategory: 'production',
    w: 5,
    h: 3,
    cost: 2200,
    alloyCost: 360,
    buildTime: 20,
    hp: 3200,
    power: -40,
    sight: 13,
    influenceRadius: 13,
    storage: 0,
    prereq: ['refinery'],
    buildable: true,
    trains: 'vehicle',
    desc: 'Produces Bulk Harvesters, Salvage Crawlers, MCVs, Recon Buggies, Thermite Crawlers, Scrapper Tanks, Hive Carriers, Aegis Disruptors, Siege Striders & Maglev Rail-Tanks.',
  },
  radar: {
    id: 'radar',
    name: 'Orbital Sat-Link Uplink',
    short: 'SAT-LINK',
    tier: 2,
    uiCategory: 'tech',
    w: 3,
    h: 2,
    cost: 1400,
    alloyCost: 340,
    buildTime: 16,
    hp: 1900,
    power: -25,
    sight: 26,
    influenceRadius: 16,
    storage: 0,
    prereq: ['droidbay'],
    buildable: true,
    requiresPower: true,
    desc: 'LEO satellite & radar uplink. Unlocks Orbital Sat-Scan, Orbital Launchpad, Drone Helipad, Swarm Hive Turret, Aegis EMP Pylon, Counter-Battery Artillery & Sapper Droids.',
  },
  launchpad: {
    id: 'launchpad',
    name: 'Orbital Launchpad',
    short: 'LAUNCHPAD',
    tier: 2,
    uiCategory: 'tech',
    w: 4,
    h: 4,
    cost: 1100,
    alloyCost: 120,
    buildTime: 18,
    hp: 2800,
    power: -45,
    sight: 14,
    influenceRadius: 14,
    storage: 0,
    prereq: ['refinery', 'radar'],
    buildable: true,
    requiresPower: true,
    desc: 'Reusable two-stage Starship & Mechazilla spaceport. Build a reusable Starship stack once, load 5 Starshield satellites per launch, catch both stages, and sweep FoW across 2 passes.',
  },
  hive: {
    id: 'hive',
    name: 'Swarm Hive Turret',
    short: 'SWARM HIVE',
    tier: 2,
    uiCategory: 'defenses',
    nonEssentialForVictory: true,
    w: 2,
    h: 2,
    cost: 1750,
    alloyCost: 580,
    buildTime: 18,
    hp: 1950,
    power: -30,
    sight: 17,
    influenceRadius: 10,
    storage: 0,
    prereq: ['factory', 'radar'],
    buildable: true,
    requiresPower: true,
    droneMax: 80,
    droneSortieSize: 18,
    droneLossMin: 0.22,
    droneLossMax: 0.35,
    droneRegenRate: 3.5,
    factionOverrides: {
      chitin: {
        droneMax: 110,
        droneRegenRate: 4.8,
      },
    },
    weapon: {
      damage: 11,
      salvoCount: 8,
      range: 18.5,
      cooldown: 2.3,
      projectile: 'swarm',
      speed: 20,
      splash: 1.3,
      canHitAir: true,
      bonusVsVehicle: 1.2,
      bonusVsDroid: 1.25,
    },
    desc: 'Autonomous VLS swarm turret (80-drone reserve). Launches returning micro-drone sorties and fabricates replacements over time.',
  },
  emptower: {
    id: 'emptower',
    name: 'Aegis EMP Pylon',
    short: 'EMP PYLON',
    tier: 2,
    uiCategory: 'defenses',
    nonEssentialForVictory: true,
    w: 2,
    h: 2,
    cost: 1650,
    alloyCost: 540,
    buildTime: 17,
    hp: 1850,
    power: -35,
    sight: 17,
    influenceRadius: 10,
    storage: 0,
    prereq: ['radar'],
    buildable: true,
    requiresPower: true,
    weapon: {
      damage: 36,
      range: 16.5,
      cooldown: 2.4,
      projectile: 'emp_pulse',
      speed: 0,
      splash: 16.5,
      empDuration: 3.5,
      interceptsSwarms: true,
      canHitAir: true,
      bonusVsAir: 2.2,
      bonusVsDroid: 1.8,
    },
    desc: 'High-power microwave dome tower. Vaporizes incoming drone swarms/missiles & EMP-stuns machines.',
  },
  artillery: {
    id: 'artillery',
    name: 'Counter-Battery Artillery',
    short: 'ARTILLERY',
    tier: 2,
    uiCategory: 'defenses',
    nonEssentialForVictory: true,
    w: 2,
    h: 2,
    cost: 1950,
    alloyCost: 620,
    buildTime: 19,
    hp: 2400,
    power: -40,
    sight: 18,
    influenceRadius: 11,
    storage: 0,
    prereq: ['factory', 'radar'],
    buildable: true,
    requiresPower: true,
    weapon: {
      damage: 145,
      range: 23.5,
      minRange: 6.0,
      cooldown: 3.4,
      projectile: 'artillery',
      speed: 17,
      splash: 2.8,
      canHitAir: false,
      bonusVsVehicle: 1.35,
      bonusVsSiege: 1.5,
    },
    desc: 'Long-range counter-battery artillery emplacement (23.5 range, 6.0 min blind spot). Ground-only; punishes unescorted siege units and armor columns.',
  },
  repairbay: {
    id: 'repairbay',
    name: 'Repair Depot',
    short: 'REP. DEPOT',
    tier: 2,
    uiCategory: 'economy',
    w: 4,
    h: 3,
    cost: 2500,
    alloyCost: 500,
    buildTime: 22,
    hp: 2600,
    power: -45,
    sight: 14,
    influenceRadius: 14,
    storage: 0,
    prereq: ['factory'],
    buildable: true,
    requiresPower: true,
    healRadius: 28.0,
    healRate: 44,
    droneMax: 6,
    droneRegenRate: 0.14,
    droneHp: 65,
    droneSpeed: 18,
    droneHoverHeight: 2.4,
    desc: 'Dispatches 6 destroyable repair drones (44 HP/s each, costs Alloy) across your entire base area of influence to repair vehicles, walls, and structures. Destroyed drones slowly regenerate.',
  },
  sam: {
    id: 'sam',
    name: 'SAM Missile Battery',
    short: 'SAM SITE',
    tier: 2,
    uiCategory: 'defenses',
    nonEssentialForVictory: true,
    w: 2,
    h: 2,
    cost: 1350,
    alloyCost: 380,
    buildTime: 14,
    hp: 1750,
    power: -25,
    sight: 17,
    influenceRadius: 10,
    storage: 0,
    prereq: ['radar'],
    buildable: true,
    requiresPower: true,
    weapon: {
      damage: 68,
      range: 19.0,
      cooldown: 1.6,
      projectile: 'missile',
      speed: 26,
      splash: 0.9,
      canHitAir: true,
      airOnly: true,
      bonusVsAir: 1.85,
    },
    desc: 'Homing missile battery. Targets aircraft only.',
  },
  helipad: {
    id: 'helipad',
    name: 'Drone Helipad',
    short: 'HELIPAD',
    tier: 2,
    uiCategory: 'production',
    w: 4,
    h: 3,
    cost: 1650,
    alloyCost: 460,
    buildTime: 16,
    hp: 2200,
    power: -35,
    sight: 13,
    influenceRadius: 13,
    storage: 0,
    prereq: ['factory', 'radar'],
    buildable: true,
    trains: 'vehicle',
    desc: 'Flight deck for gunships, interceptors and troop dropships.',
  },

  // ---- TIER 3 ----
  tech: {
    id: 'tech',
    name: 'Resonance Lab',
    short: 'RES. LAB',
    tier: 3,
    uiCategory: 'tech',
    w: 4,
    h: 3,
    cost: 2800,
    alloyCost: 850,
    buildTime: 24,
    hp: 2400,
    power: -50,
    sight: 16,
    influenceRadius: 16,
    storage: 0,
    prereq: ['factory', 'radar'],
    buildable: true,
    desc: 'Tier-3 research core. Unlocks Maglev Rail-Tanks, Purge Droids, Siege Striders, Prism Obelisk & Catalyst Cannon.',
  },
  obelisk: {
    id: 'obelisk',
    name: 'Prism Obelisk',
    short: 'OBELISK',
    tier: 3,
    uiCategory: 'defenses',
    nonEssentialForVictory: true,
    w: 2,
    h: 2,
    cost: 2300,
    alloyCost: 760,
    buildTime: 20,
    hp: 2900,
    power: -60,
    sight: 17,
    influenceRadius: 10,
    storage: 0,
    prereq: ['tech'],
    buildable: true,
    requiresPower: true,
    weapon: {
      damage: 195,
      range: 19.5,
      cooldown: 2.5,
      projectile: 'prism',
      speed: 0,
      splash: 1.0,
      canHitAir: true,
      bonusVsVehicle: 1.35,
    },
    factionOverrides: {
      ironbloom: {
        weapon: {
          burnDps: 14,
          burnDuration: 3.5,
        },
      },
      glassbone: {
        weapon: {
          prismSplitCount: 2,
        },
      },
      chitin: {
        weapon: {
          corrosiveStacks: 2,
        },
      },
      aurelia: {
        weapon: {
          range: 18.0,
        },
      },
      rustborn: {
        weapon: {
          range: 17.5,
          splash: 2.8,
          damage: 175,
        },
      },
    },
    desc: 'High-energy Vitrix beam tower. Offline during low power.',
  },
  superweapon: {
    id: 'superweapon',
    name: 'Catalyst Cannon',
    short: 'CATALYST',
    tier: 3,
    uiCategory: 'tech',
    w: 5,
    h: 4,
    cost: 5800,
    alloyCost: 1850,
    buildTime: 32,
    hp: 3800,
    power: -80,
    sight: 16,
    influenceRadius: 16,
    storage: 0,
    prereq: ['tech'],
    buildable: true,
    requiresPower: true,
    volatileOnDeath: true,
    desc: 'Orbital Vitrix accelerator. Unlocks devastating Catalyst Strike every 90s.',
  },
  ...WAVE2_BUILDINGS,
  geotap: {
    ...WAVE2_BUILDINGS.geotap,
    w: 3,
    h: 3,
    sight: 12,
    influenceRadius: 12,
  },
  sleeper: {
    ...WAVE2_BUILDINGS.sleeper,
    sight: 14,
  },
  relay_pylon: {
    ...WAVE2_BUILDINGS.relay_pylon,
    sight: 16,
  },
  aegis_dome: {
    ...WAVE2_BUILDINGS.aegis_dome,
    w: 3,
    h: 3,
    sight: 15,
    influenceRadius: Math.max(WAVE2_BUILDINGS.aegis_dome.influenceRadius || 10, 10),
  },
  wonder: {
    ...WAVE2_BUILDINGS.wonder,
    w: 5,
    h: 5,
    sight: 20,
    influenceRadius: 18,
  },
};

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

export const UNITS: Record<string, UnitDef> = {
  // ---- DROIDS ----
  droid: {
    id: 'droid',
    name: 'Enforcer Droid',
    short: 'ENFORCER',
    tier: 1,
    category: 'droid',
    uiCategory: 'combat',
    prereq: ['droidbay'],
    cost: 180,
    alloyCost: 0,
    popCost: 1,
    buildTime: 4.5,
    hp: 310,
    speed: 4.5,
    turnRate: 8.5,
    radius: 0.36,
    sight: 12,
    radResist: 0.0,
    weapon: {
      damage: 16,
      range: 10.0,
      cooldown: 0.6,
      projectile: 'tracer',
      speed: 32,
      splash: 0,
      bonusVsDroid: 1.45,
      canHitAir: false,
    },
    factionOverrides: {
      glassbone: {
        movementClass: 'hover',
        canCrossWater: true,
      },
    },
    desc: 'Agile pulse-carbine droid. Exposed servos corrode inside dense Vitrix fields.',
  },
  rocket: {
    id: 'rocket',
    name: 'Arc-Rocket Droid',
    short: 'ROCKET',
    tier: 1,
    category: 'droid',
    uiCategory: 'combat',
    prereq: ['droidbay'],
    cost: 320,
    alloyCost: 55,
    popCost: 1,
    buildTime: 6.8,
    hp: 340,
    speed: 3.9,
    turnRate: 7.5,
    radius: 0.38,
    sight: 14,
    radResist: 0.15,
    weapon: {
      damage: 54,
      range: 13.0,
      cooldown: 1.7,
      projectile: 'missile',
      speed: 24,
      splash: 0.9,
      canHitAir: true,
      bonusVsVehicle: 1.55,
      bonusVsAir: 1.65,
    },
    factionOverrides: {
      rustborn: {
        weapon: {
          empShieldMult: 1.6,
          empDuration: 0.9,
        },
      },
    },
    desc: 'Dual shoulder-pod anti-armor & anti-air missile droid.',
  },
  engineer: {
    id: 'engineer',
    name: 'Sapper Droid',
    short: 'SAPPER',
    tier: 2,
    category: 'droid',
    uiCategory: 'specialist',
    prereq: ['droidbay', 'radar'],
    cost: 500,
    alloyCost: 160,
    popCost: 1,
    buildTime: 8.5,
    hp: 400,
    speed: 4.6,
    turnRate: 8.0,
    radius: 0.38,
    sight: 12,
    radResist: 0.75,
    isEngineer: true,
    weapon: null,
    desc: 'Repairs friendly buildings with Alloy. Captures enemy buildings on contact.',
  },
  purge: {
    id: 'purge',
    name: 'Purge Droid',
    short: 'PURGE',
    tier: 3,
    category: 'droid',
    uiCategory: 'specialist',
    prereq: ['droidbay', 'tech'],
    cost: 440,
    alloyCost: 210,
    popCost: 1,
    buildTime: 7.8,
    hp: 520,
    speed: 4.2,
    turnRate: 7.5,
    radius: 0.42,
    sight: 12,
    radResist: 1.0,
    weapon: {
      damage: 30,
      range: 7.8,
      cooldown: 0.8,
      projectile: 'chem',
      speed: 22,
      splash: 1.6,
      bonusVsBuilding: 1.25,
      bonusVsDroid: 1.2,
      canHitAir: false,
    },
    factionOverrides: {
      chitin: {
        weapon: {
          corrosiveStacks: 2,
        },
      },
    },
    desc: 'Rad-hardened chem-sprayer droid. 100% Vitrix immune; suppresses bio-mineral growth.',
  },

  // ---- VEHICLES & AIR ----
  harvester: {
    id: 'harvester',
    name: 'Bulk Harvester',
    short: 'HARV',
    tier: 1,
    category: 'vehicle',
    uiCategory: 'economy',
    prereq: ['factory'],
    cost: 1050,
    alloyCost: 0,
    popCost: 0.5,
    buildTime: 11.0,
    hp: 1650,
    speed: 4.0,
    turnRate: 4.0,
    radius: 0.92,
    sight: 11,
    radResist: 1.0,
    cargoCapacity: 26,
    harvestRate: 2.8,
    unloadTime: 3.0,
    selfRepair: 0.5,
    weapon: null,
    factionOverrides: {
      glassbone: {
        unloadTime: 2.6,
      },
      aurelia: {
        movementClass: 'hover',
        canCrossWater: true,
      },
    },
    desc: 'Autonomous Raw Vitrix collector. Immune to corrosion; explodes if destroyed loaded.',
  },
  salvager: {
    id: 'salvager',
    name: 'Salvage Crawler',
    short: 'SALVAGER',
    category: 'vehicle',
    cost: 520,
    alloyCost: 0,
    popCost: 0.5,
    buildTime: 8.0,
    hp: 1350,
    speed: 4.4,
    turnRate: 4.2,
    sight: 11,
    radius: 0.95,
    radResist: 1.0,
    cargoCap: 32,
    cargoCapacity: 32,
    gatherRate: 4.0,
    unloadTime: 2.6,
    selfRepair: 0.5,
    isSalvager: true,
    trainedAt: 'factory',
    trainer: 'factory',
    prereq: ['factory'],
    uiCategory: 'economy',
    tier: 1,
    weapon: null,
    desc: 'Autonomous Raw Scrap collector. Gathers finite scrap from world scrap yards and battlefield wreckage and delivers it to Scrap Smelters.',
  },
  mcv: {
    id: 'mcv',
    name: 'Mobile Construction Vehicle',
    short: 'MCV',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'economy',
    prereq: ['factory'],
    cost: 2600,
    alloyCost: 550,
    popCost: 1,
    buildTime: 22.0,
    hp: 3000,
    speed: 3.1,
    turnRate: 3.0,
    radius: 1.05,
    sight: 16,
    radResist: 1.0,
    selfRepair: 0.5,
    isMcv: true,
    weapon: null,
    desc: 'Heavy mobile command rig. Drive to clear 3×3 terrain and Deploy [U] into a new Construction Yard to establish expansion bases.',
  },
  scout: {
    id: 'scout',
    name: 'Recon Buggy',
    short: 'BUGGY',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'combat',
    prereq: ['factory'],
    cost: 440,
    alloyCost: 80,
    popCost: 1,
    buildTime: 8.0,
    hp: 560,
    speed: 8.6,
    turnRate: 6.5,
    radius: 0.65,
    sight: 19,
    radResist: 0.7,
    weapon: {
      damage: 22,
      range: 9.5,
      cooldown: 0.55,
      projectile: 'tracer',
      speed: 36,
      splash: 0,
      canHitAir: true,
      bonusVsSiege: 1.65,
    },
    factionOverrides: {
      ironbloom: {
        hp: 660,
      },
      aurelia: {
        movementClass: 'hover',
        canCrossWater: true,
      },
      rustborn: {
        cost: 380,
      },
    },
    desc: 'Fast flanker, Salvage Relay capturer, and siege-hunting light interceptor.',
  },
  flamer: {
    id: 'flamer',
    name: 'Thermite Crawler',
    short: 'THERMITE',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'combat',
    prereq: ['factory'],
    cost: 660,
    alloyCost: 140,
    popCost: 2,
    buildTime: 11.0,
    hp: 1150,
    speed: 5.8,
    turnRate: 5.2,
    radius: 0.76,
    sight: 13,
    radResist: 0.95,
    weapon: {
      damage: 38,
      range: 7.2,
      cooldown: 0.75,
      projectile: 'flame',
      speed: 22,
      splash: 2.0,
      bonusVsDroid: 1.6,
      bonusVsBuilding: 1.35,
      canHitAir: false,
    },
    factionOverrides: {
      ironbloom: {
        weapon: {
          burnsVitrix: true,
          bonusVsGarrison: 1.5,
          burnDps: 10,
          burnDuration: 3.5,
        },
      },
      chitin: {
        weapon: {
          range: 8.5,
          corrosiveStacks: 3,
        },
      },
      rustborn: {
        speed: 6.4,
      },
    },
    desc: 'Armored incendiary crawler. Melts droid squads and entrenched buildings.',
  },
  tank: {
    id: 'tank',
    name: 'Scrapper Tank',
    short: 'TANK',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'combat',
    prereq: ['factory'],
    cost: 820,
    alloyCost: 180,
    popCost: 2.5,
    buildTime: 12.5,
    hp: 1450,
    speed: 5.2,
    turnRate: 4.2,
    radius: 0.82,
    sight: 14,
    radResist: 0.85,
    weapon: {
      damage: 62,
      range: 11.0,
      cooldown: 1.45,
      projectile: 'shell',
      speed: 28,
      splash: 1.2,
      canHitAir: false,
    },
    factionOverrides: {
      glassbone: {
        hp: 1050,
        speed: 5.8,
        weapon: {
          projectile: 'prism',
          prismSplitCount: 2,
          damage: 52,
          range: 11.5,
          cooldown: 1.75,
          speed: 40,
          splash: 0.8,
        },
      },
      aurelia: {
        movementClass: 'hover',
        canCrossWater: true,
        weapon: {
          fireOnMove: true,
        },
      },
    },
    desc: 'Heavy armored battle tank. High-explosive shells can trigger Voltaic detonations.',
  },
  siege: {
    id: 'siege',
    name: 'Siege Strider',
    short: 'STRIDER',
    tier: 3,
    category: 'vehicle',
    uiCategory: 'combat',
    prereq: ['factory', 'tech'],
    cost: 1350,
    alloyCost: 380,
    popCost: 3,
    buildTime: 18.5,
    hp: 620,
    speed: 3.2,
    turnRate: 2.4,
    radius: 0.94,
    sight: 14,
    radResist: 0.9,
    weapon: {
      damage: 135,
      range: 21.0,
      minRange: 5.5,
      cooldown: 2.5,
      projectile: 'mortar',
      speed: 18,
      splash: 3.4,
      bonusVsBuilding: 1.75,
      canHitAir: false,
    },
    factionOverrides: {
      chitin: {
        weapon: {
          corrosiveStacks: 2,
        },
      },
    },
    desc: 'Fragile long-range artillery walker (5.5 min blind spot). Crushes bases and detonates Voltaic fields; requires escort.',
  },
  gunship: {
    id: 'gunship',
    name: 'Wasp Gunship',
    short: 'GUNSHIP',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'drone_air',
    trainer: 'helipad',
    flying: true,
    hoverHeight: 3.8,
    prereq: ['helipad'],
    cost: 1100,
    alloyCost: 310,
    popCost: 2.5,
    buildTime: 15.0,
    hp: 780,
    speed: 9.2,
    turnRate: 5.5,
    radius: 0.78,
    sight: 18,
    radResist: 1.0,
    weapon: {
      damage: 34,
      range: 11.5,
      cooldown: 0.65,
      projectile: 'tracer',
      speed: 38,
      splash: 0.5,
      canHitAir: true,
      bonusVsVehicle: 1.35,
      bonusVsSiege: 1.65,
    },
    factionOverrides: {
      chitin: {
        weapon: {
          corrosiveStacks: 1,
        },
      },
    },
    desc: 'VTOL hover-drone. Flies directly over cliffs & acid rivers to raid harvesters and hunt siege columns.',
  },
  interceptor: {
    id: 'interceptor',
    name: 'Falcon Interceptor',
    short: 'FIGHTER',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'drone_air',
    trainer: 'helipad',
    flying: true,
    hoverHeight: 4.5,
    prereq: ['helipad'],
    cost: 950,
    alloyCost: 280,
    popCost: 1.5,
    buildTime: 13.5,
    hp: 600,
    speed: 13.4,
    turnRate: 7.8,
    radius: 0.71,
    sight: 20,
    radResist: 1.0,
    weapon: {
      damage: 86,
      range: 13.5,
      cooldown: 1.05,
      projectile: 'missile',
      speed: 34,
      splash: 1.2,
      canHitAir: true,
      airOnly: true,
      fireOnMove: true,
    },
    factionOverrides: {
      ironbloom: { hp: 690, speed: 12.2 },
      glassbone: { hp: 520, weapon: { range: 14.5 } },
      chitin: { weapon: { damage: 74, cooldown: 0.92, corrosiveStacks: 1 } },
      aurelia: { speed: 14.8, weapon: { splash: 0.85 } },
      rustborn: { cost: 820, alloyCost: 250, hp: 530 },
    },
    desc: 'Fast escort fighter. Fires on the move and targets aircraft only.',
  },
  dropship: {
    id: 'dropship',
    name: 'Atlas Dropship',
    short: 'DROPSHIP',
    tier: 3,
    category: 'vehicle',
    uiCategory: 'drone_air',
    trainer: 'helipad',
    flying: true,
    hoverHeight: 3.45,
    prereq: ['helipad', 'tech'],
    cost: 2200,
    alloyCost: 650,
    popCost: 2,
    buildTime: 24,
    hp: 1220,
    speed: 7.6,
    turnRate: 3.9,
    radius: 1.06,
    sight: 17,
    radResist: 1.0,
    weapon: null,
    factionOverrides: {
      ironbloom: { hp: 1420, speed: 6.8 },
      glassbone: { hp: 1080, sight: 20 },
      chitin: { hp: 1150, selfRepair: 1 },
      aurelia: { speed: 8.5, hp: 1120 },
      rustborn: { cost: 1950, alloyCost: 590, hp: 1070 },
    },
    desc: 'Unarmed transport for 4 infantry. Loaded radius 48u. Refuels for 25s after landing. Passengers die in a crash.',
  },
  logistics: {
    id: 'logistics',
    name: 'Combat Logistics Rig',
    short: 'LOGISTICS',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'drone_air',
    trainer: 'factory',
    prereq: ['factory', 'radar'],
    cost: 1000,
    alloyCost: 280,
    popCost: 2,
    buildTime: 15,
    hp: 1000,
    speed: 5.4,
    turnRate: 4.5,
    radius: 0.86,
    sight: 14,
    radResist: 0.85,
    weapon: null,
    factionOverrides: {
      aurelia: { movementClass: 'hover', canCrossWater: true, maglev: true, hoverOffset: 0.42 },
      glassbone: { movementClass: 'hover', canCrossWater: true, maglev: true, hoverOffset: 0.42 },
    },
    desc: 'Three armored drones repair allied units and drones under fire. Uses Alloy.',
  },
  swarmer: {
    id: 'swarmer',
    name: 'Hive Carrier',
    short: 'CARRIER',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'drone_air',
    prereq: ['factory', 'radar'],
    cost: 980,
    alloyCost: 280,
    popCost: 2.5,
    buildTime: 14.5,
    hp: 920,
    speed: 5.1,
    turnRate: 4.4,
    radius: 0.85,
    sight: 14,
    radResist: 0.85,
    droneMax: 120,
    droneSortieSize: 24,
    droneLossMin: 0.22,
    droneLossMax: 0.35,
    droneRegenRate: 4.5,
    weapon: {
      damage: 10,
      salvoCount: 8,
      range: 16.0,
      cooldown: 2.4,
      projectile: 'swarm',
      speed: 20,
      splash: 1.25,
      canHitAir: true,
      bonusVsVehicle: 1.2,
      bonusVsDroid: 1.25,
    },
    factionOverrides: {
      chitin: {
        droneMax: 160,
        droneRegenRate: 5.4,
        weapon: {
          corrosiveStacks: 1,
        },
      },
    },
    desc: 'Mobile swarm carrier (120-drone reserve). Launches returning micro-drone sorties that redock after striking and regenerates lost drones.',
  },
  empwalker: {
    id: 'empwalker',
    name: 'Aegis Disruptor',
    short: 'DISRUPTOR',
    tier: 2,
    category: 'vehicle',
    uiCategory: 'drone_air',
    prereq: ['factory', 'radar'],
    cost: 920,
    alloyCost: 240,
    popCost: 2,
    buildTime: 13.0,
    hp: 1100,
    speed: 4.8,
    turnRate: 5.0,
    radius: 0.8,
    sight: 15,
    radResist: 0.9,
    weapon: {
      damage: 28,
      range: 13.0,
      cooldown: 1.9,
      projectile: 'emp',
      speed: 30,
      splash: 3.2,
      empDuration: 3.0,
      interceptsSwarms: true,
      canHitAir: true,
      bonusVsAir: 2.0,
      bonusVsDroid: 1.6,
    },
    desc: 'Mobile EMP pulse mech. Intercepts enemy drone swarms mid-air and disables hostile weapons & servos.',
  },
  railgun: {
    id: 'railgun',
    name: 'Maglev Rail-Tank',
    short: 'RAIL-TANK',
    tier: 3,
    category: 'vehicle',
    uiCategory: 'combat',
    maglev: true,
    hoverOffset: 0.35,
    prereq: ['factory', 'tech'],
    cost: 1700,
    alloyCost: 500,
    popCost: 3,
    buildTime: 19.5,
    hp: 780,
    speed: 4.3,
    turnRate: 4.6,
    radius: 0.88,
    sight: 15,
    radResist: 0.95,
    weapon: {
      damage: 140,
      range: 17.5,
      cooldown: 3.0,
      projectile: 'rail',
      speed: 0,
      splash: 0.5,
      canHitAir: false,
      bonusVsVehicle: 1.45,
      bonusVsSiege: 1.35,
    },
    factionOverrides: {
      ironbloom: {
        weapon: {
          piercingLine: true,
        },
      },
      glassbone: {
        weapon: {
          prismSplitCount: 2,
        },
      },
      aurelia: {
        movementClass: 'hover',
        canCrossWater: true,
      },
    },
    desc: 'Low-hovering maglev railgun tank destroyer. Fragile chassis firing hypersonic bolts that shred heavy armor & siege units.',
  },
  ...WAVE2_UNITS,
  towrig: {
    ...WAVE2_UNITS.towrig,
    sight: 14,
  },
  skimmer: {
    ...WAVE2_UNITS.skimmer,
    sight: 18,
  },
  leviathan: {
    ...WAVE2_UNITS.leviathan,
    sight: 18,
  },
};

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
    desc: '+35% gather speed and +15 cargo capacity on both Bulk Harvesters and Salvage Crawlers.',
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
    desc: '+25% Refinery VTX/s processing cap and +15% Crystal Purity (more Credits per raw Vitrix).',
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
    desc: '+25% Scrap Smelter Alloy/s processing cap and +15% Scrap Reclamation (more Alloy per raw Scrap).',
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
    desc: '-35% Harvester & Salvager unload time, +50% raw hopper cap, and +10% efficiency on 2nd–4th facilities.',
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
    desc: 'Infuses shells & beams with Vitrix charge: +25% weapon damage.',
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
    desc: '+3 sight range on all units & buildings; -35% Orbital Sat-Scan cooldown.',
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
    desc: '+30% Power output on Construction Yards & Turbine Plants, and +20% Prism Obelisk fire rate.',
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
    desc: 'LEO satellite visor uplink: +20% weapon range, +4 sight & faster orbital passes.',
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
    desc: 'Predictive battlefield AI telemetry: +20% fire rate & live targeting brackets on hostile units.',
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
    desc: '+4 swarm cloud clusters per Swarm Hive Turret / Hive Carrier salvo, +30% swarm speed/splash, & -25% EMP Shockwave cooldown.',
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
    desc: 'Upgrades all Walls & Wall Turrets to Tier 2: +75% max HP, reactive armor (-20% all damage), +15% Wall Turret damage & +1.5 range.',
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
    desc: 'Upgrades all Walls & Wall Turrets to Tier 3 Citadel armor: +160% total HP, -32% incoming damage, +14 HP/s self-repair, +25% Wall Turret firepower & +3.0 range.',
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
    desc: 'Unlocks the Martial Overdrive Commander Edict (+20% unit speed, fire rate & production speed for 45s at -10% power grid efficiency; 90s cooldown).',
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
    desc: 'Unlocks the Silent Grid Commander Edict (-40% enemy detection radius & -25% research VTX cost for 45s; 90s cooldown).',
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
    desc: 'Unlocks the Scorched Earth Commander Edict (+25% siege & structural damage + volatile exploding unit wrecks for 45s; 90s cooldown).',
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
    desc: 'Orbits thermal & SAR recon over an 18-tile sector through Fog of War for 15s.',
  },
  emp_shockwave: {
    id: 'emp_shockwave',
    name: 'EMP Shockwave',
    short: 'EMP PULSE',
    prereq: ['emptower'],
    cooldown: 45,
    reducedCooldown: 34,
    radius: 10.5,
    damage: 85,
    empDuration: 5.0,
    desc: 'Leonidas microwave dome: vaporizes enemy swarms/missiles in flight and EMP-stuns machines for 5s.',
  },
  catalyst_strike: {
    id: 'catalyst_strike',
    name: 'Catalyst Strike',
    short: 'CATALYST',
    prereq: ['superweapon'],
    cooldown: 90,
    radius: 7.5,
    damage: 800,
    desc: 'Orbital Vitrix beam: 800 AoE damage and seeds volatile Voltaic vents.',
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
    desc: 'Overgrown terracotta ridges flanking a luminous acid-seep valley with twin bridge crossings.',
    layout: 'diagonal_river',
  },
  {
    id: 'bridgehead',
    name: 'Acid Bridgehead',
    players: 2,
    theme: 'acid_marsh',
    tag: 'Chokepoint Assault',
    subtitle: 'Industrial highway causeways spanning a glowing Vitrix chasm',
    desc: 'Industrial highway causeways spanning a glowing Vitrix chasm; dominate the bridges to choke rival convoys.',
    layout: 'chasm_bridges',
  },
  {
    id: 'caldera',
    name: 'Twin Seep Caldera',
    players: 2,
    theme: 'voltaic_caldera',
    tag: 'Voltaic Risk',
    subtitle: 'Volatile central Voltaic crater ringed by mossy terraces',
    desc: 'Volatile central Voltaic crater ringed by mossy terraces and twin crystal vents.',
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
    desc: 'Three heavy smelter districts converging on a dense central megacity foundry plaza.',
    layout: 'tri_radial',
  },
  {
    id: 'hex_crossing',
    name: 'Hex-Core Crossing',
    players: 3,
    theme: 'voltaic_caldera',
    tag: 'Crystal Hub',
    subtitle: 'Tri-axis transit boulevards radiating from a hexagonal Vitrix nexus',
    desc: 'Tri-axis transit boulevards radiating from a volatile hexagonal Vitrix nexus.',
    layout: 'tri_spokes',
  },
  {
    id: 'slag_delta',
    name: 'Slag Delta',
    players: 3,
    theme: 'acid_marsh',
    tag: 'Tri-River Basin',
    subtitle: 'Three-branching acid estuary dividing overgrown industrial districts',
    desc: 'Three-branching acid estuary dividing sprawling industrial districts and rich marsh pockets.',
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
    desc: 'Four fortified megacity quadrants linked by orthogonal neon boulevards and central salvage plazas.',
    layout: 'quad_grid',
  },
  {
    id: 'fourway_overpass',
    name: 'Four-Way Overpass',
    players: 4,
    theme: 'acid_marsh',
    tag: 'Bridge Skirmish',
    subtitle: 'Cruciform acid canals crossed by four elevated highway causeways',
    desc: 'Cruciform acid canals crossed by four elevated highway causeways ideal for 2v2 or 4P FFA.',
    layout: 'quad_cross',
  },
  {
    id: 'vitrix_basin',
    name: 'Vitrix Basin',
    players: 4,
    theme: 'voltaic_caldera',
    tag: 'Crystal Bowl',
    subtitle: 'Four outer command plateaus overlooking a sunken Vitrix super-deposit',
    desc: 'Four outer command plateaus overlooking a sunken Vitrix super-deposit primed for chain blasts.',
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
    desc: 'Five symmetrical perimeter arcology districts orbiting a pentagonal ring boulevard and contested megacity interchange.',
    layout: 'pent_ring',
  },
  {
    id: 'pentagon_caldera',
    name: 'Pentagon Caldera',
    players: 5,
    theme: 'voltaic_caldera',
    tag: '5P Voltaic Bowl',
    subtitle: 'Five elevated basalt command ridges overlooking a volatile pentagonal Vitrix crater',
    desc: 'Five terraced basalt command ridges converge on a sunken Voltaic super-crater ringed by high-yield crystal vents.',
    layout: 'pent_caldera',
  },
  {
    id: 'fivefold_estuary',
    name: 'Fivefold Estuary',
    players: 5,
    theme: 'acid_marsh',
    tag: '5-Bridge Island',
    subtitle: 'Five-armed glowing acid estuary bridged by five highway causeways into a central refinery island',
    desc: 'Five branching acid estuary channels isolate five sectors around a central refinery island linked by five bridgeable causeways.',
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
    desc: 'Six outer perimeter districts orbiting a ring boulevard and contested megacity core.',
    layout: 'hex_ring',
  },
  {
    id: 'spire_citadel_hex',
    name: 'Spire Citadel Hex',
    players: 6,
    theme: 'voltaic_caldera',
    tag: 'Voltaic Citadel',
    subtitle: 'Six symmetrical bastions converging on an elevated Voltaic citadel',
    desc: 'Six symmetrical bastions converging on an elevated Voltaic citadel packed with Salvage Relays.',
    layout: 'hex_citadel',
  },
  {
    id: 'grand_causeway',
    name: 'Grand Causeway',
    players: 6,
    theme: 'acid_marsh',
    tag: '3v3 Split Theater',
    subtitle: 'Three western and three eastern strongholds split by a bridged acid canal',
    desc: 'Three western and three eastern strongholds separated by a grand bridged acid canal.',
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
    desc: 'Radially terraced Solarpunk eco-city built from scratch for balanced 2P, 3P, 4P, 5P, and 6P skirmishes.',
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
    desc: 'Generate a custom seeded battlefield with configurable player count, biome, resources, city density, and water.',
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
    { id: 'megacity', label: 'Megacity', desc: 'Dense cyberpunk urban blocks, neon avenues, and concrete plazas.' },
    { id: 'wasteland', label: 'Wasteland', desc: 'Sun-baked ochre ridges, rusted outposts, and open flanking lanes.' },
    {
      id: 'acid_marsh',
      label: 'Acid Marsh',
      desc: 'Saturated acid channels, fertile Vitrix marshes, and bridge chokepoints.',
    },
    {
      id: 'voltaic_caldera',
      label: 'Voltaic Caldera',
      desc: 'High-yield volatile Voltaic vents and rugged basalt terraces.',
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
