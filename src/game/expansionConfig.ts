/**
 * MALFUTURE Expansion Configuration:
 * - Skirmish Mutators (defaults & UI option metadata)
 * - 5 Expansion Maps (Orbital Graveyard, Maglev Ringline, Shattered Causeway, Resonator Spire, Blackout Megaplex)
 * - Tactical Feature Definitions (Tech Landmarks, Supply Caches, Relic Tiers, Disasters, Garrisons, Collapsible Chokes, Starfire Vitrix)
 */

import { MAP_SIZE, TILE_SIZE } from '../engine/math.js';
import type {
  CitadelTier,
  FactionId,
  GameModeId,
  GauntletCheckpoint,
  GauntletConfig,
  GauntletLoadoutId,
  GauntletLoadoutSpec,
  GauntletMedalThresholds,
  GauntletObjective,
  GauntletObjectiveKind,
  GauntletObjectivePriority,
  MonolithDefenderResources,
  MonolithSiegeConfig,
  MonolithSiegeDurationSec,
  NomadicConfig,
  NomadicDepletionRate,
  NomadicMaxYardCount,
  SiegeConfig,
  SiegeDefeatRule,
  SiegeDifficulty,
  SiegeVariant,
  SuperweaponCatalystCap,
  SuperweaponEconomyPace,
  SuperweaponRaceConfig,
  WaveThreatClass,
} from './types.js';

export const MUTATOR_DEFAULTS = {
  relics: true,
  relicVictory: true,
  caches: 'standard',
  disasters: 'standard',
  bridges: true,
  sacredVictory: true,
  wonders: true,
  sceneRules: true,
  diplomacy: true,
  exploredMap: false,
};

export const MUTATOR_OPTIONS = [
  {
    id: 'relics',
    key: 'relics',
    label: 'Singularity Relics',
    shortLabel: 'Relics',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.relics,
    desc: 'Secure up to three tiers of bonuses by claiming the map’s 3–5 Singularity Cores. You can even steal Cores from rival vaults.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
  {
    id: 'relicVictory',
    key: 'relicVictory',
    label: 'Relic Ascendance Victory',
    shortLabel: 'Relic Win',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.relicVictory,
    dependsOn: 'relics',
    desc: 'Hold every active Singularity Core for 300s to win by Relic Ascendance.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
  {
    id: 'caches',
    key: 'caches',
    label: 'Supply Caches',
    shortLabel: 'Caches',
    type: 'select',
    default: MUTATOR_DEFAULTS.caches,
    desc: 'Look for salvage along the roads and supply pods dropping from orbit. In Crate Chaos, some caches are Voltaic decoys.',
    choices: [
      { id: 'off', value: 'off', label: 'Off' },
      { id: 'standard', value: 'standard', label: 'Standard' },
      { id: 'chaos', value: 'chaos', label: 'Crate Chaos' },
    ],
  },
  {
    id: 'disasters',
    key: 'disasters',
    label: 'Cataclysm Disasters',
    shortLabel: 'Disasters',
    type: 'select',
    default: MUTATOR_DEFAULTS.disasters,
    desc: 'Orbital wrecks crash to the ground, Vitrix Ion Storms sweep the map and Acid Seeps overflow.',
    choices: [
      { id: 'off', value: 'off', label: 'Off' },
      { id: 'rare', value: 'rare', label: 'Rare' },
      { id: 'standard', value: 'standard', label: 'Standard' },
      { id: 'chaos', value: 'chaos', label: 'Chaos' },
    ],
  },
  {
    id: 'bridges',
    key: 'bridges',
    label: 'Destructible Bridges',
    shortLabel: 'Bridges',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.bridges,
    desc: 'Blow the highway bridges over acid chasms to cut off a pursuit. Sappers can hack a ruined span to open a hard-light crossing.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
  {
    id: 'sacredVictory',
    key: 'sacredVictory',
    label: 'Sacred Resonators Victory',
    shortLabel: 'KOTH Win',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.sacredVictory,
    desc: 'Hold all 3 Sacred Resonators in the center for 360s to win King of the Hill.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
  {
    id: 'wonders',
    key: 'wonders',
    label: 'Wonders',
    shortLabel: 'Wonders',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.wonders,
    desc: 'Build a Wonder in 3 stages, then defend it for 240s to win by Wonder Ascendance.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
  {
    id: 'sceneRules',
    key: 'sceneRules',
    label: 'Scene Rules & Anchors',
    shortLabel: 'Scene Rules',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.sceneRules,
    desc: 'Capture Substations for power or Watch Posts for radar. Troops can hold Fortified Ruins, seal Cryo Leaks and bring down Tunnel portals.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
  {
    id: 'diplomacy',
    key: 'diplomacy',
    label: 'Diplomacy',
    shortLabel: 'Diplomacy',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.diplomacy,
    desc: 'In matches with at least 3 players and 2 humans, human rivals can declare war, call a truce, form alliances or put bounties on each other. AI commanders keep their lobby allegiances.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
  {
    id: 'exploredMap',
    key: 'exploredMap',
    label: 'Explored Map',
    shortLabel: 'Explored',
    type: 'boolean',
    default: MUTATOR_DEFAULTS.exploredMap,
    desc: 'Start with the terrain, roads, bridges and neutral resources mapped out. You still have to scout for enemy bases and units.',
    choices: [
      { id: 'on', value: true, label: 'Enabled' },
      { id: 'off', value: false, label: 'Off' },
    ],
  },
];

/**
 * Returns true when an anchor belongs to the Phase 2b scene-rules set gated by `mutators.sceneRules`.
 */
export function isNewSceneRuleItem(
  kind: 'techLandmark' | 'garrison' | 'choke',
  item: { type?: string; kind?: string } | null | undefined
): boolean {
  if (!item) return false;
  if (kind === 'techLandmark') return item.type === 'substation' || item.type === 'watch_post';
  if (kind === 'garrison') return item.type === 'fortified_ruin';
  if (kind === 'choke') return item.kind === 'tunnel' || item.type === 'tunnel_portal';
  return false;
}

export const EXPANSION_MAPS = [
  {
    id: 'orbital_graveyard',
    name: 'Orbital Graveyard',
    shortName: 'Graveyard',
    players: 4,
    configurablePlayers: [2, 4],
    supportedPlayers: [2, 4],
    size: MAP_SIZE,
    theme: 'voltaic_caldera',
    badge: 'Relic Crater',
    tag: 'Relic Crater',
    tagline: 'Pre-Fracture dreadnought crater spine packed with 5 Singularity Cores and Starfire pockets',
    subtitle: 'Pre-Fracture dreadnought crater spine packed with 5 Singularity Cores and Starfire pockets',
    desc: 'A dreadnought tore through the caldera before the Fracture, leaving a trench where five Singularity Cores lie among veins of Starfire Vitrix.',
    teamsHint: '2v2 across the dreadnought trench or 4P FFA',
    suggestedAlliances: ['2v2', 'FFA'],
    layout: 'dreadnought_trench',
    terrainFeatures: {
      dreadnoughtTrench: true,
      starfirePockets: true,
      relicCount: 5,
      craters: true,
      elevatedRims: true,
    },
    expansion: true,
  },
  {
    id: 'maglev_ringline',
    name: 'Maglev Ringline',
    shortName: 'Ringline',
    players: 4,
    configurablePlayers: [4, 6],
    supportedPlayers: [4, 6],
    size: MAP_SIZE,
    theme: 'megacity',
    badge: 'Transit Loop',
    tag: 'Transit Loop',
    tagline: 'Multi-district city encircled by an elevated Maglev Freight Loop with 4 Waystations',
    subtitle: 'Multi-district city encircled by an elevated Maglev Freight Loop with 4 Waystations',
    desc: 'Capture Waystations along the elevated Maglev loop for a share of each freight run, or derail the armored train to cut off rival income.',
    teamsHint: '2v2, 3v3, or 4P/6P FFA',
    suggestedAlliances: ['2v2', '3v3', 'FFA'],
    layout: 'maglev_ring',
    terrainFeatures: {
      maglevLoop: true,
      waystationCount: 4,
      garrisonPrecincts: true,
      urbanGrid: true,
    },
    expansion: true,
  },
  {
    id: 'shattered_causeway',
    name: 'Shattered Causeway',
    shortName: 'Causeway',
    players: 2,
    configurablePlayers: [2, 4],
    supportedPlayers: [2, 4],
    size: MAP_SIZE,
    theme: 'acid_marsh',
    badge: '5-Bridge Sea',
    tag: '5-Bridge Sea',
    tagline: 'Five destructible highway bridges spanning a wide glowing acid sea and island vaults',
    subtitle: 'Five destructible highway bridges spanning a wide glowing acid sea and island vaults',
    desc: 'Five highway bridges cross the acid sea. Blowing a span can stop an advance, but it may cost you a route to the island vaults.',
    teamsHint: '1v1 or 2v2 cross-sea warfare',
    suggestedAlliances: ['1v1', '2v2'],
    layout: 'acid_sea_bridges',
    terrainFeatures: {
      acidChasm: true,
      bridgeCount: 5,
      islandVaults: true,
      destructibleBridges: true,
    },
    expansion: true,
  },
  {
    id: 'resonator_spire',
    name: 'Resonator Spire',
    shortName: 'Resonator',
    players: 6,
    configurablePlayers: [3, 6],
    supportedPlayers: [3, 6],
    size: MAP_SIZE,
    theme: 'voltaic_caldera',
    badge: 'King of the Hill',
    tag: 'King of the Hill',
    tagline: 'Terraced hill climbing to 3 central elevated Sacred Resonators for King-of-the-Hill',
    subtitle: 'Terraced hill climbing to 3 central elevated Sacred Resonators for King-of-the-Hill',
    desc: 'Fire from the upper terraces reaches farther down the slope, giving you cover as you take all three Sacred Resonators for a King-of-the-Hill victory.',
    teamsHint: '3v3, 2v2v2, or 3P/6P FFA',
    suggestedAlliances: ['3v3', '2v2v2', 'FFA'],
    layout: 'terraced_citadel',
    terrainFeatures: {
      terracedPlateau: true,
      elevatedSacredPads: true,
      rampApproaches: true,
      sacredSiteCount: 3,
    },
    expansion: true,
  },
  {
    id: 'pentad_ringline',
    name: 'Pentad Ringline',
    shortName: 'Pentad',
    players: 5,
    configurablePlayers: [5],
    supportedPlayers: [5],
    size: MAP_SIZE,
    theme: 'megacity',
    badge: '5P Transit Loop',
    tag: '5P Transit Loop',
    tagline: 'Five corporate arcology wards orbiting an elevated pentagonal Maglev Freight Loop with 5 Waystations',
    subtitle: 'Five corporate arcology wards orbiting an elevated pentagonal Maglev Freight Loop with 5 Waystations',
    desc: 'Each of the five Waystations pays out as freight passes. A garrison on the inner ring can defend the approaches to the line.',
    teamsHint: '5P FFA or asymmetric alliance skirmish',
    suggestedAlliances: ['FFA'],
    layout: 'pent_maglev',
    terrainFeatures: {
      maglevLoop: true,
      waystationCount: 5,
      garrisonPrecincts: true,
      urbanGrid: true,
    },
    expansion: true,
  },
  {
    id: 'blackout_megaplex',
    name: 'Blackout Megaplex',
    shortName: 'Blackout',
    players: 2,
    configurablePlayers: [2, 4],
    supportedPlayers: [2, 4],
    size: MAP_SIZE,
    theme: 'megacity',
    badge: 'Ion Blackout',
    tag: 'Ion Blackout',
    tagline: 'Neon-rain night megaplex with Overwatch Sensor Spires and frequent Ion Storms',
    subtitle: 'Neon-rain night megaplex with Overwatch Sensor Spires and frequent Ion Storms',
    desc: 'Overwatch Sensor Spires keep watch through the blackout when Vitrix Ion Storms ground aircraft and charge the Voltaic fields.',
    teamsHint: '1v1, 2v2, or 4P FFA',
    suggestedAlliances: ['1v1', '2v2', 'FFA'],
    layout: 'neon_blackout_city',
    terrainFeatures: {
      forceNight: true,
      neonRain: true,
      ionStormBias: 'frequent',
      overwatchSpireFocus: true,
    },
    expansion: true,
  },
];

export const TECH_LANDMARKS = {
  overwatch_spire: {
    id: 'overwatch_spire',
    name: 'Overwatch Sensor Spire',
    short: 'OVERWATCH',
    radarRadiusTiles: 24,
    captureTime: 6.0,
    hp: 1400,
    desc: 'While you hold the spire, its radar covers a 24-tile radius.',
  },
  nano_gantry: {
    id: 'nano_gantry',
    name: 'Nano-Repair Gantry',
    short: 'NANO GANTRY',
    repairPerSec: 2.5,
    captureTime: 6.0,
    hp: 1400,
    desc: 'Restores +2.5 HP/s to units and completed buildings out of combat using Alloy. Wonders need separate repairs.',
  },
  skydrop_pad: {
    id: 'skydrop_pad',
    name: 'Sky-Drop Beacon Pad',
    short: 'SKYDROP PAD',
    cooldown: 90,
    squadCount: 3,
    captureTime: 6.0,
    hp: 1400,
    desc: 'Every 90s you can call in a free infantry squad by orbital drop pod.',
  },
  geo_reactor: {
    id: 'geo_reactor',
    name: 'Geothermal Sub-Reactor',
    short: 'GEO REACTOR',
    powerBonus: 90,
    captureTime: 6.0,
    hp: 1400,
    desc: 'The reactor supplies 90 power to your grid.',
  },
  substation: {
    id: 'substation',
    name: 'Grid Substation',
    short: 'SUBSTATION',
    powerBonus: 60,
    captureTime: 6.0,
    hp: 1400,
    desc: 'The substation supplies 60 power to your grid.',
  },
  watch_post: {
    id: 'watch_post',
    name: 'Frontier Watch Post',
    short: 'WATCH POST',
    radarRadiusTiles: 10,
    captureTime: 6.0,
    hp: 1400,
    desc: 'While you hold the post, its radar covers a 10-tile radius.',
  },
};

export const CACHE_TYPES = {
  alloy_pallet: {
    id: 'alloy_pallet',
    name: 'Alloy Pallet',
    minAmount: 120,
    maxAmount: 260,
    weight: 22,
    chaosOnly: false,
    desc: 'Collect +120 to +260 Alloy for your reserves.',
  },
  vitrix_canister: {
    id: 'vitrix_canister',
    name: 'Vitrix Canister',
    minAmount: 400,
    maxAmount: 850,
    weight: 24,
    chaosOnly: false,
    desc: 'Adds 400–850 refined Vitrix credits to your reserves.',
  },
  nano_kit: {
    id: 'nano_kit',
    name: 'Nano-Repair Kit',
    healPct: 1.0,
    overshieldDuration: 15,
    overshieldPct: 0.35,
    radius: 8.0,
    weight: 16,
    chaosOnly: false,
    desc: 'The unit that opens the kit and nearby allies get a full repair and a 15s overshield.',
  },
  combat_chip: {
    id: 'combat_chip',
    name: 'Combat Telemetry Chip',
    rankGain: 1,
    xpBonus: 100,
    radius: 8.0,
    weight: 15,
    chaosOnly: false,
    desc: 'The unit that collects the chip and nearby allies gain half the XP threshold for their next rank, up to Elite.',
  },
  recon_burst: {
    id: 'recon_burst',
    name: 'Recon Burst',
    duration: 15,
    radiusTiles: 22,
    weight: 12,
    chaosOnly: false,
    desc: 'Radar reveals everything within 22 tiles of the cache for 15s.',
  },
  droid_squad: {
    id: 'droid_squad',
    name: 'Stranded Droid Squad',
    countMin: 2,
    countMax: 3,
    weight: 11,
    chaosOnly: false,
    desc: 'A scout or 2–3 stranded Enforcer Droids join your force.',
  },
  voltaic_decoy: {
    id: 'voltaic_decoy',
    name: 'Voltaic Decoy',
    fuseSeconds: 1.5,
    blastRadius: 6.5,
    blastDamage: 115,
    weight: 14,
    chaosOnly: true,
    desc: 'In Crate Chaos, the klaxon gives you 1.5s to get clear of the Voltaic blast.',
  },
};

export const RELIC_TIERS = [
  {
    tier: 1,
    minCores: 1,
    id: 'industrial_overdrive',
    name: 'Industrial Overdrive',
    yieldMult: 1.2,
    buildSpeedMult: 1.15,
    desc: 'You harvest 20% more Vitrix and Alloy and produce units 15% faster.',
  },
  {
    tier: 2,
    minCores: 2,
    id: 'apex_protocol',
    name: 'Apex Protocol',
    dropBunkerCooldown: 75,
    ironbloomArmorBonus: 0.2,
    factionBonuses: {
      ironbloom:
        'Siege rounds deal splash damage, armor increases by 20%, and you can call in an Orbital Drop-Bunker every 75s.',
      glassbone: 'Beam and railgun shots arc to a second enemy close to the first.',
      chitin: 'Vitrix heals the swarm twice as fast, and fallen combat units release volatile mini-sporelings.',
    },
    desc: 'Your faction gains its Apex Doctrine bonuses and tactical calldowns.',
  },
  {
    tier: 3,
    minCores: 3,
    id: 'singularity_supercharge',
    name: 'Singularity Supercharge',
    superweaponCooldownMult: 0.6,
    defenseDmgMult: 1.25,
    defenseFireRateMult: 1.25,
    victoryCountdown: 300,
    desc: 'Your superweapons recharge in 40% less time while towers fire 25% faster and deal 25% more damage. Hold every active Core for 300s to win by Relic Ascendance.',
  },
];

export const DISASTER_MODES = {
  off: {
    id: 'off',
    label: 'Off',
    enabled: false,
    firstWindow: Infinity,
    cycleInterval: Infinity,
    ionBiasMult: 1.0,
  },
  rare: {
    id: 'rare',
    label: 'Rare',
    enabled: true,
    firstWindow: 2700,
    cycleInterval: 2700,
    ionBiasMult: 1.0,
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    enabled: true,
    firstWindow: 950,
    cycleInterval: 900,
    ionBiasMult: 1.0,
  },
  chaos: {
    id: 'chaos',
    label: 'Chaos',
    enabled: true,
    firstWindow: 400,
    cycleInterval: 370,
    ionBiasMult: 1.25,
  },
};

export const GARRISON_TYPES = {
  garrison_strongpoint: {
    id: 'garrison_strongpoint',
    name: 'Urban Strongpoint',
    maxOccupants: 4,
    hp: 1100,
    armor: 0,
    rangeBonus: 2.5,
    fireRateMult: 1.15,
    allowedRoles: ['infantry', 'rocket'],
    desc: 'Up to 4 Enforcer or Rocket Droids can garrison this reinforced bunker.',
  },
  precinct_bunker: {
    id: 'precinct_bunker',
    name: 'Precinct Watchhouse',
    maxOccupants: 4,
    hp: 1100,
    armor: 0,
    rangeBonus: 2.5,
    fireRateMult: 1.15,
    allowedRoles: ['infantry', 'rocket'],
    desc: 'Infantry in this hardened precinct can cover the surrounding intersections.',
  },
  fortified_ruin: {
    id: 'fortified_ruin',
    name: 'Fortified Ruin',
    maxOccupants: 3,
    hp: 850,
    armor: 0,
    rangeBonus: 1.5,
    fireRateMult: 1.05,
    allowedRoles: ['infantry', 'rocket'],
    desc: 'Up to 3 infantry can shelter here. These ruins have less HP, shorter range and a slower rate of fire than a strongpoint.',
  },
};

export const COLLAPSIBLE_TYPES = {
  collapsible_gantry: {
    id: 'collapsible_gantry',
    name: 'Overhead Gantry Arch',
    hp: 240,
    debrisHp: 350,
    clearTime: 45,
    blockRadius: 1.5,
    desc: 'Bring down the gantry to block the street until the debris clears.',
  },
  holo_arch: {
    id: 'holo_arch',
    name: 'Megaplex Holo-Arch',
    hp: 240,
    debrisHp: 350,
    clearTime: 40,
    blockRadius: 1.5,
    desc: 'Drop the illuminated arch to block the avenue.',
  },
};

export const STARFIRE_CONFIG = {
  variantId: 3,
  name: 'Starfire Vitrix',
  creditValue: 24,
  maxAmount: 100,
  radDps: 9.5,
  spreadInterval: 2.8,
  volatileBlastRadius: 6.2,
  volatileBlastDamage: 68,
  colorHex: '#ffe680',
  accentHex: '#ff48d8',
};

export interface SiegeVariantSpec {
  id: SiegeVariant;
  label: string;
  targetWaves: number | null;
  allowWonderVictory: boolean;
  suppressRelicVictory: boolean;
}

export interface SiegeDifficultySpec {
  id: SiegeDifficulty;
  label: string;
  graceSec: number;
  baseBudget: number;
  budgetGrowthLinear: number;
  budgetGrowthQuad: number;
  budgetMult: number;
  veterancyChance: number;
  eliteChance: number;
  multiVectorProb: number;
}

export interface SiegeDefeatRuleSpec {
  id: SiegeDefeatRule;
  label: string;
  desc: string;
}

export interface SiegePhasePoolSpec {
  phase: number;
  id: string;
  name: string;
  minWave: number;
  maxWave: number | null;
  threatClass: WaveThreatClass;
  minVectors: number;
  maxVectors: number;
  units: readonly string[];
  bossUnit?: string;
}

export interface SiegeFactionTraitSpec {
  id: FactionId;
  name: string;
  shortName: string;
  traitName: string;
  traitDesc: string;
  color: string;
  secondaryColor: string;
  preferredUnits: readonly string[];
}

export const SIEGE_VALID_UNITS = [
  'droid',
  'rocket',
  'scout',
  'tank',
  'flamer',
  'skimmer',
  'engineer',
  'gunship',
  'swarmer',
  'empwalker',
  'purge',
  'siege',
  'railgun',
  'leviathan',
] as const;

export const SIEGE_PROTOCOL_CONFIG: {
  defaults: SiegeConfig;
  variants: Record<SiegeVariant, SiegeVariantSpec>;
  difficulties: Record<SiegeDifficulty, SiegeDifficultySpec>;
  defeatRules: Record<SiegeDefeatRule, SiegeDefeatRuleSpec>;
  coopMultipliers: Record<1 | 2 | 3 | 4, number>;
  timing: {
    telegraphSec: number;
    lullBaseSec: number;
    lullDecayPerWaveSec: number;
    lullMinSec: number;
    subWaveSpanMinSec: number;
    subWaveSpanMaxSec: number;
    bossFirstWave: number;
    bossIntervalWaves: number;
  };
  unitRoster: readonly (typeof SIEGE_VALID_UNITS)[number][];
  phases: readonly SiegePhasePoolSpec[];
  factions: Record<FactionId, SiegeFactionTraitSpec>;
  factionRotation: readonly FactionId[];
} = {
  defaults: {
    variant: 'endless',
    difficulty: 'standard',
    defeatRule: 'essential',
  },
  variants: {
    endless: {
      id: 'endless',
      label: 'Endless Siege',
      targetWaves: null,
      allowWonderVictory: false,
      suppressRelicVictory: true,
    },
    holdout_15: {
      id: 'holdout_15',
      label: 'Holdout — 15 Waves',
      targetWaves: 15,
      allowWonderVictory: true,
      suppressRelicVictory: false,
    },
    holdout_20: {
      id: 'holdout_20',
      label: 'Holdout — 20 Waves',
      targetWaves: 20,
      allowWonderVictory: true,
      suppressRelicVictory: false,
    },
  },
  difficulties: {
    standard: {
      id: 'standard',
      label: 'Standard',
      graceSec: 180,
      baseBudget: 1000,
      budgetGrowthLinear: 0.3,
      budgetGrowthQuad: 0.045,
      budgetMult: 1.0,
      veterancyChance: 0.05,
      eliteChance: 0.0,
      multiVectorProb: 0.25,
    },
    hard: {
      id: 'hard',
      label: 'Hard',
      graceSec: 160,
      baseBudget: 1200,
      budgetGrowthLinear: 0.32,
      budgetGrowthQuad: 0.048,
      budgetMult: 1.2,
      veterancyChance: 0.15,
      eliteChance: 0.03,
      multiVectorProb: 0.45,
    },
    brutal: {
      id: 'brutal',
      label: 'Brutal',
      graceSec: 140,
      baseBudget: 1450,
      budgetGrowthLinear: 0.35,
      budgetGrowthQuad: 0.052,
      budgetMult: 1.45,
      veterancyChance: 0.3,
      eliteChance: 0.1,
      multiVectorProb: 0.65,
    },
    nightmare: {
      id: 'nightmare',
      label: 'Nightmare',
      graceSec: 120,
      baseBudget: 1750,
      budgetGrowthLinear: 0.38,
      budgetGrowthQuad: 0.056,
      budgetMult: 1.75,
      veterancyChance: 0.5,
      eliteChance: 0.22,
      multiVectorProb: 0.85,
    },
  },
  defeatRules: {
    essential: {
      id: 'essential',
      label: 'Essential Base',
      desc: 'You lose when your last essential structure and your last MCV are gone.',
    },
    all_buildings: {
      id: 'all_buildings',
      label: 'Every Structure',
      desc: 'You stay in the fight as long as you have any structure or MCV left.',
    },
  },
  coopMultipliers: {
    1: 1.0,
    2: 1.75,
    3: 2.45,
    4: 3.1,
  },
  timing: {
    telegraphSec: 30,
    lullBaseSec: 95,
    lullDecayPerWaveSec: 3.5,
    lullMinSec: 30,
    subWaveSpanMinSec: 15,
    subWaveSpanMaxSec: 25,
    bossFirstWave: 10,
    bossIntervalWaves: 5,
  },
  unitRoster: SIEGE_VALID_UNITS,
  phases: [
    {
      phase: 1,
      id: 'probes',
      name: 'Perimeter Probes',
      minWave: 1,
      maxWave: 3,
      threatClass: 'probe',
      minVectors: 1,
      maxVectors: 1,
      units: ['droid', 'rocket', 'scout'],
    },
    {
      phase: 2,
      id: 'armor_breach',
      name: 'Armor & Breach',
      minWave: 4,
      maxWave: 6,
      threatClass: 'armor',
      minVectors: 1,
      maxVectors: 2,
      units: ['tank', 'flamer', 'skimmer', 'engineer', 'droid', 'rocket'],
    },
    {
      phase: 3,
      id: 'electronic_air',
      name: 'Electronic & Air Warfare',
      minWave: 7,
      maxWave: 10,
      threatClass: 'air_emp',
      minVectors: 2,
      maxVectors: 2,
      units: ['gunship', 'swarmer', 'empwalker', 'purge', 'tank', 'rocket'],
      bossUnit: 'leviathan',
    },
    {
      phase: 4,
      id: 'heavy_siege',
      name: 'Heavy Siege & Bosses',
      minWave: 11,
      maxWave: 15,
      threatClass: 'siege',
      minVectors: 2,
      maxVectors: 3,
      units: ['siege', 'railgun', 'tank', 'gunship', 'swarmer', 'empwalker', 'purge', 'flamer'],
      bossUnit: 'leviathan',
    },
    {
      phase: 5,
      id: 'endless_overdrive',
      name: 'Endless Overdrive',
      minWave: 16,
      maxWave: null,
      threatClass: 'overdrive',
      minVectors: 3,
      maxVectors: 4,
      units: SIEGE_VALID_UNITS,
      bossUnit: 'leviathan',
    },
  ],
  factionRotation: ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'],
  factions: {
    ironbloom: {
      id: 'ironbloom',
      name: 'Ironbloom Syndicate',
      shortName: 'IRONBLOOM',
      traitName: 'Blast-Plate Spearhead',
      traitDesc: 'Ironbloom siege columns can trade fire longer with 15% more hull strength and 5% more firepower.',
      color: '#e25236',
      secondaryColor: '#e8b339',
      preferredUnits: ['tank', 'siege', 'droid', 'leviathan'],
    },
    glassbone: {
      id: 'glassbone',
      name: 'Glassbone Collective',
      shortName: 'GLASSBONE',
      traitName: 'Prism Blitzkrieg',
      traitDesc: 'Glassbone flankers, skimmers and beam batteries move 15% faster, so watch both ends of your line.',
      color: '#2b9bf0',
      secondaryColor: '#f5c438',
      preferredUnits: ['scout', 'skimmer', 'railgun', 'gunship'],
    },
    chitin: {
      id: 'chitin',
      name: 'Chitin Covenant',
      shortName: 'CHITIN',
      traitName: 'Symbiotic Swarm Tide',
      traitDesc: 'A wounded swarm can recover on Vitrix fields as the next wave closes in.',
      color: '#c842ff',
      secondaryColor: '#9eff38',
      preferredUnits: ['droid', 'swarmer', 'purge', 'flamer'],
    },
    aurelia: {
      id: 'aurelia',
      name: 'Aurelia Directorate',
      shortName: 'AURELIA',
      traitName: 'Orbital Precision Wing',
      traitDesc: 'Aurelia sends hover-skimmers and EMP disruptors ahead of coordinated gunship strikes.',
      color: '#dce8f5',
      secondaryColor: '#f2c144',
      preferredUnits: ['skimmer', 'gunship', 'empwalker', 'railgun'],
    },
    rustborn: {
      id: 'rustborn',
      name: 'Rustborn Nomads',
      shortName: 'RUSTBORN',
      traitName: 'Convoy Demolition',
      traitDesc: 'Rustborn sappers and thermite crews open the way for heavy diesel siege crawlers.',
      color: '#d96326',
      secondaryColor: '#f2a92c',
      preferredUnits: ['flamer', 'tank', 'engineer', 'siege'],
    },
  },
};

export function normalizeSiegeConfig(raw?: Partial<SiegeConfig> | null): SiegeConfig {
  const def = SIEGE_PROTOCOL_CONFIG.defaults;
  const variant: SiegeVariant =
    raw?.variant && Object.hasOwn(SIEGE_PROTOCOL_CONFIG.variants, raw.variant) ? raw.variant : def.variant;
  const difficulty: SiegeDifficulty =
    raw?.difficulty && Object.hasOwn(SIEGE_PROTOCOL_CONFIG.difficulties, raw.difficulty)
      ? raw.difficulty
      : def.difficulty;
  const defeatRule: SiegeDefeatRule =
    raw?.defeatRule && Object.hasOwn(SIEGE_PROTOCOL_CONFIG.defeatRules, raw.defeatRule)
      ? raw.defeatRule
      : def.defeatRule;
  const out: SiegeConfig = { variant, difficulty, defeatRule };
  if (typeof raw?.graceSec === 'number' && Number.isFinite(raw.graceSec) && raw.graceSec >= 0) {
    out.graceSec = raw.graceSec;
  }
  return out;
}

export function getSiegeTargetWaves(variant: SiegeVariant | undefined | null): number | null {
  if (!variant || !Object.hasOwn(SIEGE_PROTOCOL_CONFIG.variants, variant)) return null;
  return SIEGE_PROTOCOL_CONFIG.variants[variant].targetWaves;
}

export function getSiegeCoopMultiplier(defenderCount: number): number {
  const clamped = Math.max(1, Math.min(4, Math.floor(Number.isFinite(defenderCount) ? defenderCount : 1))) as
    | 1
    | 2
    | 3
    | 4;
  return SIEGE_PROTOCOL_CONFIG.coopMultipliers[clamped] ?? 1.0;
}

export const MONOLITH_SIEGE_VALID_DURATIONS: readonly MonolithSiegeDurationSec[] = [900, 1200, 1500] as const;

export const MONOLITH_SIEGE_CONFIG = {
  defaults: {
    siegeDurationSec: 1200 as MonolithSiegeDurationSec,
    citadelTier: 'standard' as CitadelTier,
    defenderResources: 'boosted' as MonolithDefenderResources,
  },
  durations: {
    900: { sec: 900 as MonolithSiegeDurationSec, label: '15 Min Siege', shortLabel: '15m' },
    1200: { sec: 1200 as MonolithSiegeDurationSec, label: '20 Min Siege', shortLabel: '20m' },
    1500: { sec: 1500 as MonolithSiegeDurationSec, label: '25 Min Siege', shortLabel: '25m' },
  },
  citadelTiers: {
    standard: {
      id: 'standard' as CitadelTier,
      label: 'Standard Citadel',
      desc: 'T2 Construction Yard, T2 Bastion Walls, 2 Gates, 2 Wall Turrets, 2 Flak Bunkers, 2 Garrison Strongpoints, Power, Refinery, Smelter, Droid Bay & Repair Depot.',
      yardTier: 2,
      wallTier: 2,
      powerCount: 2,
      turretCount: 2,
      wallTurretCount: 2,
      gateCount: 2,
      garrisonStrongpointCount: 2,
      garrisonInfantryPerStrongpoint: 2,
    },
    fortified: {
      id: 'fortified' as CitadelTier,
      label: 'Fortified Citadel',
      desc: 'T3 Megaplex Yard, T2 Bastion Walls, 3 Gates, 4 Wall Turrets, 3 Flak Bunkers, 3 Garrison Strongpoints, 3 Power Plants, Refinery, Smelter, Droid Bay & Repair Depot.',
      yardTier: 3,
      wallTier: 2,
      powerCount: 3,
      turretCount: 3,
      wallTurretCount: 4,
      gateCount: 3,
      garrisonStrongpointCount: 3,
      garrisonInfantryPerStrongpoint: 3,
    },
  },
  defenderResources: {
    standard: {
      id: 'standard' as MonolithDefenderResources,
      label: 'Standard Reserves',
      defenderCredits: 2200,
      defenderAlloy: 450,
      attackerCredits: 1500,
      attackerAlloy: 200,
      internalCrystalCapFrac: 0.45,
      internalScrapCapFrac: 0.45,
      outerCrystalBoostMult: 1.35,
      outerScrapBoostMult: 1.35,
    },
    boosted: {
      id: 'boosted' as MonolithDefenderResources,
      label: 'Boosted Reserves',
      defenderCredits: 3000,
      defenderAlloy: 700,
      attackerCredits: 1500,
      attackerAlloy: 200,
      internalCrystalCapFrac: 0.4,
      internalScrapCapFrac: 0.4,
      outerCrystalBoostMult: 1.4,
      outerScrapBoostMult: 1.4,
    },
    abundant: {
      id: 'abundant' as MonolithDefenderResources,
      label: 'Abundant Reserves',
      defenderCredits: 4000,
      defenderAlloy: 1000,
      attackerCredits: 1800,
      attackerAlloy: 300,
      internalCrystalCapFrac: 0.55,
      internalScrapCapFrac: 0.5,
      outerCrystalBoostMult: 1.4,
      outerScrapBoostMult: 1.4,
    },
  },
  dualEconomy: {
    internalDepositRadiusTiles: 26,
    attackerDepositRadiusTiles: 26,
    minCappedCrystalTileAmount: 10,
    maxCappedCrystalTileAmount: 36,
    minCappedScrapAmount: 450,
    maxCappedScrapAmount: 900,
  },
};

export function normalizeMonolithSiegeConfig(raw?: Partial<MonolithSiegeConfig> | null): MonolithSiegeConfig {
  const def = MONOLITH_SIEGE_CONFIG.defaults;
  const rawDur = raw?.siegeDurationSec;
  const siegeDurationSec: MonolithSiegeDurationSec =
    rawDur === 900 || rawDur === 1200 || rawDur === 1500 ? rawDur : def.siegeDurationSec;
  const citadelTier: CitadelTier =
    raw?.citadelTier === 'standard' || raw?.citadelTier === 'fortified' ? raw.citadelTier : def.citadelTier;
  const defenderResources: MonolithDefenderResources =
    raw?.defenderResources === 'standard' ||
    raw?.defenderResources === 'boosted' ||
    raw?.defenderResources === 'abundant'
      ? raw.defenderResources
      : def.defenderResources;
  return {
    siegeDurationSec,
    citadelTier,
    defenderResources,
  };
}

export function normalizeGameModeId(raw: unknown): GameModeId {
  if (
    raw === 'siege_protocol' ||
    raw === 'monolith_siege' ||
    raw === 'nomadic_mcv' ||
    raw === 'superweapon_race' ||
    raw === 'tactical_gauntlet'
  ) {
    return raw;
  }
  return 'skirmish';
}

export const NOMADIC_PROTOCOL_CONFIG = {
  defaults: {
    depletionRate: 'fast' as NomadicDepletionRate,
    suddenDeathMcv: true,
    maxYardCount: 1 as NomadicMaxYardCount,
    buildingCap: 14,
    packDurationSec: 4.0,
    salvageRefundMult: 0.85,
  },
  depletionRates: {
    fast: {
      id: 'fast' as NomadicDepletionRate,
      label: 'Fast Depletion (45%)',
      reserveScale: 0.45,
      suppressRegrowth: true,
      suppressTrickle: true,
    },
    extreme: {
      id: 'extreme' as NomadicDepletionRate,
      label: 'Extreme Depletion (35%)',
      reserveScale: 0.35,
      suppressRegrowth: true,
      suppressTrickle: true,
    },
  },
  caravanStart: {
    startingCredits: 2200,
    startingAlloy: 400,
    baseStorage: 2500,
    baseAlloyStorage: 1200,
    deployDurationSec: 2.0,
    droids: 2,
    scouts: 1,
    harvesters: 1,
    salvagers: 1,
  },
  limits: {
    minBuildingCap: 6,
    maxBuildingCap: 40,
    minPackDurationSec: 1.0,
    maxPackDurationSec: 12.0,
    minSalvageRefundMult: 0.5,
    maxSalvageRefundMult: 1.0,
  },
} as const;

export function getNomadicReserveScale(rate: NomadicDepletionRate | undefined | null): number {
  if (rate === 'extreme') return NOMADIC_PROTOCOL_CONFIG.depletionRates.extreme.reserveScale;
  return NOMADIC_PROTOCOL_CONFIG.depletionRates.fast.reserveScale;
}

export function normalizeNomadicConfig(raw?: Partial<NomadicConfig> | null): NomadicConfig {
  const def = NOMADIC_PROTOCOL_CONFIG.defaults;
  const lim = NOMADIC_PROTOCOL_CONFIG.limits;
  const depletionRate: NomadicDepletionRate =
    raw?.depletionRate === 'fast' || raw?.depletionRate === 'extreme' ? raw.depletionRate : def.depletionRate;
  const suddenDeathMcv = raw?.suddenDeathMcv !== undefined ? Boolean(raw.suddenDeathMcv) : def.suddenDeathMcv;
  const maxYardCount: NomadicMaxYardCount =
    raw?.maxYardCount === 1 || raw?.maxYardCount === 2 ? raw.maxYardCount : def.maxYardCount;
  const rawCap = raw?.buildingCap;
  const buildingCap =
    typeof rawCap === 'number' && Number.isFinite(rawCap)
      ? Math.max(lim.minBuildingCap, Math.min(lim.maxBuildingCap, Math.round(rawCap)))
      : def.buildingCap;
  const rawPack = raw?.packDurationSec;
  const packDurationSec =
    typeof rawPack === 'number' && Number.isFinite(rawPack)
      ? Math.round(Math.max(lim.minPackDurationSec, Math.min(lim.maxPackDurationSec, rawPack)) * 100) / 100
      : def.packDurationSec;
  const rawRefund = raw?.salvageRefundMult;
  const salvageRefundMult =
    typeof rawRefund === 'number' && Number.isFinite(rawRefund)
      ? Math.round(Math.max(lim.minSalvageRefundMult, Math.min(lim.maxSalvageRefundMult, rawRefund)) * 100) / 100
      : def.salvageRefundMult;
  return {
    depletionRate,
    suddenDeathMcv,
    maxYardCount,
    buildingCap,
    packDurationSec,
    salvageRefundMult,
  };
}

export const SUPERWEAPON_RACE_CONFIG = {
  defaults: {
    economyPace: 'fast' as SuperweaponEconomyPace,
    catalystCap: 2 as SuperweaponCatalystCap,
    catalystCooldownSec: 45,
    wonderCountdownSec: 150,
    globalTelemetry: true,
  },
  economyPaces: {
    fast: {
      id: 'fast' as SuperweaponEconomyPace,
      label: 'Fast Arms-Race (1.75×)',
      economyMult: 1.75,
      techTimeMult: 0.6,
    },
    overdrive: {
      id: 'overdrive' as SuperweaponEconomyPace,
      label: 'Overdrive (2.25×)',
      economyMult: 2.25,
      techTimeMult: 0.6,
    },
  },
  catalystCaps: [1, 2, 'unlimited'] as readonly SuperweaponCatalystCap[],
  wonderCountdowns: [120, 150, 240] as readonly number[],
  strikeWindupSec: 2.5,
  limits: {
    minCatalystCooldownSec: 15,
    maxCatalystCooldownSec: 180,
    minWonderCountdownSec: 60,
    maxWonderCountdownSec: 360,
  },
} as const;

export function getSuperweaponEconomyMult(pace: SuperweaponEconomyPace | undefined | null): number {
  if (pace === 'overdrive') return SUPERWEAPON_RACE_CONFIG.economyPaces.overdrive.economyMult;
  return SUPERWEAPON_RACE_CONFIG.economyPaces.fast.economyMult;
}

export function getSuperweaponTechTimeMult(pace: SuperweaponEconomyPace | undefined | null): number {
  if (pace === 'overdrive') return SUPERWEAPON_RACE_CONFIG.economyPaces.overdrive.techTimeMult;
  return SUPERWEAPON_RACE_CONFIG.economyPaces.fast.techTimeMult;
}

export function getSuperweaponCatalystCapLimit(cap: SuperweaponCatalystCap | undefined | null): number | null {
  if (cap === 'unlimited') return null;
  if (cap === 1) return 1;
  return 2;
}

export function normalizeSuperweaponRaceConfig(raw?: Partial<SuperweaponRaceConfig> | null): SuperweaponRaceConfig {
  const def = SUPERWEAPON_RACE_CONFIG.defaults;
  const lim = SUPERWEAPON_RACE_CONFIG.limits;
  const economyPace: SuperweaponEconomyPace =
    raw?.economyPace === 'fast' || raw?.economyPace === 'overdrive' ? raw.economyPace : def.economyPace;
  const catalystCap: SuperweaponCatalystCap =
    raw?.catalystCap === 1 || raw?.catalystCap === 2 || raw?.catalystCap === 'unlimited'
      ? raw.catalystCap
      : def.catalystCap;
  const rawCd = raw?.catalystCooldownSec;
  const catalystCooldownSec =
    typeof rawCd === 'number' && Number.isFinite(rawCd)
      ? Math.round(Math.max(lim.minCatalystCooldownSec, Math.min(lim.maxCatalystCooldownSec, rawCd)) * 100) / 100
      : def.catalystCooldownSec;
  const rawWonder = raw?.wonderCountdownSec;
  const wonderCountdownSec =
    typeof rawWonder === 'number' && Number.isFinite(rawWonder)
      ? Math.round(Math.max(lim.minWonderCountdownSec, Math.min(lim.maxWonderCountdownSec, rawWonder)) * 100) / 100
      : def.wonderCountdownSec;
  const globalTelemetry = raw?.globalTelemetry !== undefined ? Boolean(raw.globalTelemetry) : def.globalTelemetry;
  return {
    economyPace,
    catalystCap,
    catalystCooldownSec,
    wonderCountdownSec,
    globalTelemetry,
  };
}

export const GAUNTLET_LOADOUTS: Record<GauntletLoadoutId, GauntletLoadoutSpec> = {
  combined_arms: {
    id: 'combined_arms',
    name: 'Combined Arms Spearhead',
    shortName: 'COMBINED ARMS',
    desc: 'A Recon Buggy scouts ahead of two Tanks backed by Rocket and Enforcer Droids, a Sapper and a Tow-Rig.',
    units: [
      { type: 'scout', count: 1 },
      { type: 'tank', count: 2 },
      { type: 'rocket', count: 2 },
      { type: 'droid', count: 2 },
      { type: 'engineer', count: 1 },
      { type: 'towrig', count: 1 },
    ],
    totalUnits: 9,
  },
  stealth_specops: {
    id: 'stealth_specops',
    name: 'Stealth Spec-Ops Detachment',
    shortName: 'STEALTH SPEC-OPS',
    desc: 'Two amphibious Skimmers and two Sappers join an EMP Stalker, Purge troopers, Rocket Droids and a Tow-Rig.',
    units: [
      { type: 'skimmer', count: 2 },
      { type: 'empwalker', count: 1 },
      { type: 'purge', count: 2 },
      { type: 'rocket', count: 2 },
      { type: 'engineer', count: 2 },
      { type: 'towrig', count: 1 },
    ],
    totalUnits: 10,
  },
  heavy_breacher: {
    id: 'heavy_breacher',
    name: 'Heavy Breacher Column',
    shortName: 'HEAVY BREACHER',
    desc: 'A Siege Tank and two Medium Tanks lead the assault. A Flamer clears garrisons while a Swarmer, Sapper and Tow-Rig provide support.',
    units: [
      { type: 'siege', count: 1 },
      { type: 'tank', count: 2 },
      { type: 'flamer', count: 1 },
      { type: 'swarmer', count: 1 },
      { type: 'engineer', count: 1 },
      { type: 'towrig', count: 1 },
    ],
    totalUnits: 7,
  },
};

export const TACTICAL_GAUNTLET_CONFIG = {
  defaults: {
    loadout: 'combined_arms' as GauntletLoadoutId,
    operationId: 'custom',
    difficulty: 'standard',
    allowSapperCapture: true,
    allowSkydrop: true,
    medalThresholds: {
      goldMaxTimeSec: 420,
      silverMaxTimeSec: 720,
      goldMinPreservationPct: 70,
      silverMinPreservationPct: 40,
      goldMinSecondaryPct: 100,
      silverMinSecondaryPct: 0,
    } as GauntletMedalThresholds,
  },
  loadoutOrder: ['combined_arms', 'stealth_specops', 'heavy_breacher'] as readonly GauntletLoadoutId[],
  loadouts: GAUNTLET_LOADOUTS,
  encounterDefaults: {
    sectorRadius: 32,
    leashRadius: 40,
    alarmDurationSec: 4.5,
    skydropDelaySec: 1.5,
    contactHoldSec: 2.5,
  },
} as const;

export function normalizeGauntletLoadoutId(raw: unknown): GauntletLoadoutId {
  if (raw === 'combined_arms' || raw === 'stealth_specops' || raw === 'heavy_breacher') {
    return raw;
  }
  return TACTICAL_GAUNTLET_CONFIG.defaults.loadout;
}

export function getGauntletLoadoutSpec(loadout: unknown): GauntletLoadoutSpec {
  return GAUNTLET_LOADOUTS[normalizeGauntletLoadoutId(loadout)];
}

/**
 * Splits a Gauntlet Strike Loadout deterministically across 1..N co-op player teams.
 * Even unit counts split equally first; odd/singleton units alternate round-robin across players
 * so every co-op player receives a playable strike slice with support/specialist balance.
 */
export function splitGauntletLoadout(loadout: unknown, playerCount = 1): string[][] {
  const count = Math.max(1, Math.min(6, Math.floor(Number.isFinite(playerCount) ? playerCount : 1)));
  const spec = getGauntletLoadoutSpec(loadout);
  const buckets: string[][] = Array.from({ length: count }, () => []);
  let remainderCursor = 0;

  for (let i = 0; i < spec.units.length; i++) {
    const entry = spec.units[i];
    const perPlayer = Math.floor(entry.count / count);
    const rem = entry.count % count;
    for (let p = 0; p < count; p++) {
      for (let k = 0; k < perPlayer; k++) {
        buckets[p].push(entry.type);
      }
    }
    for (let r = 0; r < rem; r++) {
      buckets[remainderCursor % count].push(entry.type);
      remainderCursor++;
    }
  }
  return buckets;
}

export function normalizeGauntletObjective(
  raw: Partial<GauntletObjective> | null | undefined,
  idx = 0
): GauntletObjective | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind: GauntletObjectiveKind =
    raw.kind === 'destroy' || raw.kind === 'capture' || raw.kind === 'reach' || raw.kind === 'blackout'
      ? raw.kind
      : 'destroy';
  const priority: GauntletObjectivePriority = raw.priority === 'secondary' ? 'secondary' : 'primary';
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `obj_${idx + 1}`;
  const objectiveId = typeof raw.objectiveId === 'string' && raw.objectiveId.trim() ? raw.objectiveId.trim() : id;
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : `Objective ${idx + 1}`;
  const out: GauntletObjective = {
    id,
    objectiveId,
    label,
    priority,
    kind,
    completed: Boolean(raw.completed),
    failed: Boolean(raw.failed),
    current: typeof raw.current === 'number' && Number.isFinite(raw.current) ? Math.max(0, raw.current) : 0,
    target: typeof raw.target === 'number' && Number.isFinite(raw.target) ? Math.max(0, raw.target) : 1,
    progress:
      typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? Math.max(0, Math.min(1, raw.progress)) : 0,
    completedAtSec:
      typeof raw.completedAtSec === 'number' && Number.isFinite(raw.completedAtSec) ? raw.completedAtSec : null,
  };
  if (typeof raw.desc === 'string') out.desc = raw.desc;
  if (typeof raw.sectorId === 'string') out.sectorId = raw.sectorId;
  if (typeof raw.tx === 'number' && Number.isFinite(raw.tx)) out.tx = raw.tx;
  if (typeof raw.tz === 'number' && Number.isFinite(raw.tz)) out.tz = raw.tz;
  if (typeof raw.x === 'number' && Number.isFinite(raw.x)) {
    out.x = raw.x;
  } else if (out.tx !== undefined) {
    out.x = (out.tx + 0.5) * TILE_SIZE;
  }
  if (typeof raw.z === 'number' && Number.isFinite(raw.z)) {
    out.z = raw.z;
  } else if (out.tz !== undefined) {
    out.z = (out.tz + 0.5) * TILE_SIZE;
  }
  if (typeof raw.radius === 'number' && Number.isFinite(raw.radius) && raw.radius > 0) {
    out.radius = raw.radius;
  } else if (kind === 'reach') {
    out.radius = 8;
  }
  if (raw.requireAll !== undefined) out.requireAll = Boolean(raw.requireAll);
  if (typeof raw.targetCount === 'number' && Number.isFinite(raw.targetCount) && raw.targetCount > 0) {
    out.targetCount = Math.round(raw.targetCount);
  }
  if (typeof raw.targetBuildingType === 'string' && raw.targetBuildingType) {
    out.targetBuildingType = raw.targetBuildingType;
  }
  if (Array.isArray(raw.targetBuildingTypes)) {
    out.targetBuildingTypes = raw.targetBuildingTypes.filter((s): s is string => typeof s === 'string' && s.length > 0);
  }
  if (Array.isArray(raw.targetBuildingIds)) {
    out.targetBuildingIds = raw.targetBuildingIds.filter(
      (n): n is number => typeof n === 'number' && Number.isFinite(n)
    );
  }
  if (Array.isArray(raw.targetUnitIds)) {
    out.targetUnitIds = raw.targetUnitIds.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  }
  if (Array.isArray(raw.targetUnitTypes)) {
    out.targetUnitTypes = raw.targetUnitTypes.filter((s): s is string => typeof s === 'string' && s.length > 0);
  }
  if (typeof raw.targetLandmarkType === 'string' && raw.targetLandmarkType) {
    out.targetLandmarkType = raw.targetLandmarkType;
  }
  if (Array.isArray(raw.targetLandmarkIds)) {
    out.targetLandmarkIds = raw.targetLandmarkIds.filter(
      (v): v is number | string => typeof v === 'number' || typeof v === 'string'
    );
  }
  if (Array.isArray(raw.targetSalvageIds)) {
    out.targetSalvageIds = raw.targetSalvageIds.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  }
  if (Array.isArray(raw.targetTransformerIds)) {
    out.targetTransformerIds = raw.targetTransformerIds.filter(
      (v): v is number | string => typeof v === 'number' || typeof v === 'string'
    );
  }
  return out;
}

export function normalizeGauntletCheckpoint(
  raw: Partial<GauntletCheckpoint> | null | undefined,
  idx = 0
): GauntletCheckpoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const tx = typeof raw.tx === 'number' && Number.isFinite(raw.tx) ? raw.tx : undefined;
  const tz = typeof raw.tz === 'number' && Number.isFinite(raw.tz) ? raw.tz : undefined;
  const x = typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : tx !== undefined ? (tx + 0.5) * TILE_SIZE : 0;
  const z = typeof raw.z === 'number' && Number.isFinite(raw.z) ? raw.z : tz !== undefined ? (tz + 0.5) * TILE_SIZE : 0;
  const radius = typeof raw.radius === 'number' && Number.isFinite(raw.radius) && raw.radius > 0 ? raw.radius : 8;
  const cpId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `cp_${idx + 1}`;
  const checkpointId = typeof raw.checkpointId === 'string' && raw.checkpointId.trim() ? raw.checkpointId.trim() : cpId;
  const cp: GauntletCheckpoint = {
    id: cpId,
    checkpointId,
    x,
    z,
    radius,
    reached: Boolean(raw.reached),
    reachedAtSec: typeof raw.reachedAtSec === 'number' && Number.isFinite(raw.reachedAtSec) ? raw.reachedAtSec : null,
  };
  if (typeof raw.label === 'string' && raw.label.trim()) cp.label = raw.label.trim();
  if (tx !== undefined) cp.tx = tx;
  if (tz !== undefined) cp.tz = tz;
  if (typeof raw.reachedByTeam === 'number' || raw.reachedByTeam === null) cp.reachedByTeam = raw.reachedByTeam;
  if (typeof raw.sectorId === 'string') cp.sectorId = raw.sectorId;
  if (typeof raw.reinforcementType === 'string') cp.reinforcementType = raw.reinforcementType;
  if (Array.isArray(raw.reinforcementSquad)) {
    const clean = raw.reinforcementSquad.filter((s): s is string => typeof s === 'string' && s.length > 0);
    if (clean.length > 0) cp.reinforcementSquad = clean;
  }
  if (raw.grantNanoKit !== undefined) cp.grantNanoKit = Boolean(raw.grantNanoKit);
  if (typeof raw.skydropDelaySec === 'number' && Number.isFinite(raw.skydropDelaySec) && raw.skydropDelaySec > 0) {
    cp.skydropDelaySec = raw.skydropDelaySec;
  }
  return cp;
}

export function normalizeGauntletConfig(raw?: Partial<GauntletConfig> | null): GauntletConfig {
  const def = TACTICAL_GAUNTLET_CONFIG.defaults;
  const defMedals = def.medalThresholds;
  const loadout = normalizeGauntletLoadoutId(raw?.loadout);
  const operationId =
    typeof raw?.operationId === 'string' && raw.operationId.trim() ? raw.operationId.trim() : def.operationId;
  const difficulty =
    typeof raw?.difficulty === 'string' && raw.difficulty.trim() ? raw.difficulty.trim() : def.difficulty;
  const rawMedals = raw?.medalThresholds;
  const goldMaxTimeSec =
    typeof rawMedals?.goldMaxTimeSec === 'number' &&
    Number.isFinite(rawMedals.goldMaxTimeSec) &&
    rawMedals.goldMaxTimeSec > 0
      ? rawMedals.goldMaxTimeSec
      : defMedals.goldMaxTimeSec;
  const silverMaxTimeSec =
    typeof rawMedals?.silverMaxTimeSec === 'number' &&
    Number.isFinite(rawMedals.silverMaxTimeSec) &&
    rawMedals.silverMaxTimeSec >= goldMaxTimeSec
      ? rawMedals.silverMaxTimeSec
      : Math.max(goldMaxTimeSec, defMedals.silverMaxTimeSec);
  const goldMinPreservationPct =
    typeof rawMedals?.goldMinPreservationPct === 'number' && Number.isFinite(rawMedals.goldMinPreservationPct)
      ? Math.max(0, Math.min(100, rawMedals.goldMinPreservationPct))
      : defMedals.goldMinPreservationPct;
  const silverMinPreservationPct =
    typeof rawMedals?.silverMinPreservationPct === 'number' && Number.isFinite(rawMedals.silverMinPreservationPct)
      ? Math.max(0, Math.min(goldMinPreservationPct, rawMedals.silverMinPreservationPct))
      : Math.min(goldMinPreservationPct, defMedals.silverMinPreservationPct);
  const goldMinSecondaryPct =
    typeof rawMedals?.goldMinSecondaryPct === 'number' && Number.isFinite(rawMedals.goldMinSecondaryPct)
      ? Math.max(0, Math.min(100, rawMedals.goldMinSecondaryPct))
      : defMedals.goldMinSecondaryPct;
  const silverMinSecondaryPct =
    typeof rawMedals?.silverMinSecondaryPct === 'number' && Number.isFinite(rawMedals.silverMinSecondaryPct)
      ? Math.max(0, Math.min(goldMinSecondaryPct, rawMedals.silverMinSecondaryPct))
      : Math.min(goldMinSecondaryPct, defMedals.silverMinSecondaryPct);

  const objectives: GauntletObjective[] = [];
  if (Array.isArray(raw?.objectives)) {
    for (let i = 0; i < raw.objectives.length; i++) {
      const obj = normalizeGauntletObjective(raw.objectives[i], i);
      if (obj) objectives.push(obj);
    }
  }
  const checkpoints: GauntletCheckpoint[] = [];
  if (Array.isArray(raw?.checkpoints)) {
    for (let i = 0; i < raw.checkpoints.length; i++) {
      const cp = normalizeGauntletCheckpoint(raw.checkpoints[i], i);
      if (cp) checkpoints.push(cp);
    }
  }

  return {
    loadout,
    operationId,
    difficulty,
    objectives,
    checkpoints,
    medalThresholds: {
      goldMaxTimeSec,
      silverMaxTimeSec,
      goldMinPreservationPct,
      silverMinPreservationPct,
      goldMinSecondaryPct,
      silverMinSecondaryPct,
    },
    allowSapperCapture:
      raw?.allowSapperCapture !== undefined ? Boolean(raw.allowSapperCapture) : def.allowSapperCapture,
    allowSkydrop: raw?.allowSkydrop !== undefined ? Boolean(raw.allowSkydrop) : def.allowSkydrop,
  };
}
