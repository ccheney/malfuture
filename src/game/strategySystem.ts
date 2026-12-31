/**
 * Wave 2 — Grand Strategy & Base Engineering Simulation System (StrategySystem)
 * Standalone, zero-DOM ES module managing:
 *  1. Adjacency District Bonuses (`getAdjacencyBonus`, `getTeamPowerBonus`)
 *  2. Base Logistics Drones (`this.logisticsDrones`, `getLogisticsBoost`)
 *  3. Power Conduits (`relay_pylon` -> `getExtraInfluenceSources`) & Shield Domes (`aegis_dome` -> `absorbDomeDamage`)
 *  4. Corporate Directives / Edicts (`activateDirective`, `getDirectiveBonuses`)
 *  5. Dynamic Black-Market Exchange (`tradeMarket`)
 *  6. Branching Mid-Match Doctrines (`chooseDoctrine`, `getDoctrineBonuses`)
 *  7. Salvage Tow-Rig (`towTarget`) & Blueprint Buff (`+10%` dmg for 60s)
 *  8. Tier-4 Mobile Command Leviathan Aura (`getLeviathanAura`)
 *  9. Compound Lockdowns (`triggerLockdown`) & Factory Sabotage (`sabotageFactory`)
 * 10. 3-Stage Wonders (`advanceWonder`) -> 240s Wonder Ascendance countdown (`wonderVictory`)
 * 11. 3P–6P Live Diplomacy (`setDiplomacy`) & Public Bounties (`postBounty`), between human players only
 *     and only while the `diplomacy` match rule is on (`canUseDiplomacy`)
 */

import { displaceGroundUnit, type GroundMotionFinder } from './sim/groundMotion.js';
import { spendRepairAlloy } from './sim/repairCost.js';
import { LEVIATHAN_AURA_RADIUS } from './wave2Factions.js';
import { hullField, debitHull, HULL_LOAD, towPosition } from './sim/hulkSalvage.js';
import { popupText, type PopupText } from './simTextKeys.js';
import { TILE_SIZE, WORLD_SIZE, clamp, lerp } from '../engine/math.js';
import {
  FACTION_MECHANICS_CONSTANTS,
  BUILDINGS,
  FACTIONS,
  REPAIR_CONFIG,
  UNITS,
  getDefName,
  getDefShort,
  getDirectiveText,
  resolveBuildingDef,
} from './config.js';
import type {
  BlueprintBuff,
  BuildingState,
  CommandFailure,
  LeviathanAuraBonuses,
  SimulationLike,
  TeamState,
  UnitState,
} from './types.js';
import { TowRigAutomation } from './towRigAutomation.js';
import type {
  TowAutoEntry,
  TowAutoFailRow,
  TowAutoHotRow,
  TowAutoNetRow,
  TowAutoSim,
  TowAutoTargetKind,
} from './towRigAutomation.js';
import { UgvPatrolAutomation } from './ugvPatrolAutomation.js';
import type { UgvPatrolEntry, UgvPatrolNetRow, UgvPatrolSim } from './ugvPatrolAutomation.js';
import { emitWorldPopup, getGroundY, isTeamAlly } from './worldSystemHelpers.js';

export interface StrategyAdjacencyResult {
  powerBonus: number;
  prodSpeedMult: number;
  bastionFireRateMult: number;
  bastionArmorMult: number;
  wallBastionBonus: boolean;
  furnaceStacks: number;
  neighborCount: number;
  tags: string[];
  [key: string]: unknown;
}

export interface StrategyDirectiveResult {
  activeId: string | null;
  activeTimer: number;
  cooldownTimer: number;
  speedMult: number;
  rofMult: number;
  prodSpeedMult: number;
  powerEffMult: number;
  detectRadiusMult: number;
  researchCostMult: number;
  siegeDmgMult: number;
  volatileWrecks: boolean;
  [key: string]: unknown;
}

export interface StrategyDoctrineResult {
  doctrineId: string | null;
  branch: string | null;
  name: string | null;
  damageMult: number;
  armorMult: number;
  speedMult: number;
  hpMult: number;
  buildSpeedMult: number;
  powerMult: number;
  salvageMult: number;
  shieldMult: number;
  rangeMult: number;
  regenMult: number;
  costMult: number;
  unitCostOnly?: boolean;
  dropBunkerBaseline: boolean;
  wallWeldAura: boolean;
  rammingPlow: boolean;
  tankSlagPools: boolean;
  mobilePrismConduit: boolean;
  domeReflectPct: number;
  fastCloak: boolean;
  mirageDecoy: boolean;
  voltaicImmune: boolean;
  twinMantis: boolean;
  deathSporelingsAll: boolean;
  shieldCap50Pct: boolean;
  combatShieldRegen: boolean;
  orbitalDropPods: boolean;
  eliteAntiHeavy: boolean;
  fastPackConvoy: boolean;
  spawnScrapTier1: boolean;
  nitroCharge: boolean;
  permanentVolatileWrecks: boolean;
  doubleRaidBounty: boolean;
  [key: string]: unknown;
}

export type DiplomacyStance = 'war' | 'ceasefire' | 'ally';
export type TowTargetKind = 'unit' | 'wreck' | 'hulk';

export interface DirectiveDef {
  readonly id: string;
  readonly name: string;
  readonly desc: string;
  readonly requiredResearch: string;
  readonly duration: number;
  readonly cooldown: number;
  readonly speedMult: number;
  readonly rofMult: number;
  readonly prodSpeedMult: number;
  readonly powerEffMult: number;
  readonly detectRadiusMult: number;
  readonly researchCostMult: number;
  readonly siegeDmgMult: number;
  readonly volatileWrecks: boolean;
}

export interface DoctrineDef {
  readonly id: string;
  readonly faction: string;
  readonly branch: string;
  readonly name: string;
  readonly desc: string;
  readonly armorMult: number;
  readonly hpMult: number;
  readonly damageMult: number;
  readonly speedMult: number;
  readonly buildSpeedMult: number;
  readonly powerMult: number;
  readonly salvageMult: number;
  readonly shieldMult: number;
  readonly rangeMult: number;
  readonly regenMult: number;
  readonly costMult: number;
  readonly unitCostOnly?: boolean;
  readonly dropBunkerBaseline?: boolean;
  readonly wallWeldAura?: boolean;
  readonly rammingPlow?: boolean;
  readonly tankSlagPools?: boolean;
  readonly mobilePrismConduit?: boolean;
  readonly domeReflectPct?: number;
  readonly fastCloak?: boolean;
  readonly mirageDecoy?: boolean;
  readonly voltaicImmune?: boolean;
  readonly twinMantis?: boolean;
  readonly deathSporelingsAll?: boolean;
  readonly shieldCap50Pct?: boolean;
  readonly combatShieldRegen?: boolean;
  readonly orbitalDropPods?: boolean;
  readonly eliteAntiHeavy?: boolean;
  readonly fastPackConvoy?: boolean;
  readonly spawnScrapTier1?: boolean;
  readonly nitroCharge?: boolean;
  readonly permanentVolatileWrecks?: boolean;
  readonly doubleRaidBounty?: boolean;
}

export interface LogisticsDrone {
  id: number;
  team: number;
  fromId: number | null;
  toId: number | null;
  t: number;
  speed: number;
  cargoType: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ShieldDomeState {
  buildingId: number;
  team: number;
  shieldHp: number;
  maxShieldHp: number;
  rechargeDelay: number;
}

export interface DirectiveTeamState {
  activeId: string | null;
  activeTimer: number;
  cooldownTimer: number;
}

export interface TowEntry {
  hullScrap?: number;
  rigId: number;
  team: number;
  targetKind: TowTargetKind;
  targetId: number;
  x: number;
  z: number;
}

export interface LockdownState {
  team: number;
  timer: number;
  cooldown: number;
  dr: number;
}

export interface SabotageState {
  team: number;
  byTeam: number;
  timer: number;
}

export interface WonderVictoryState {
  active: boolean;
  team: number;
  alliance: number;
  buildingId: number | null;
  timeLeft: number;
  duration: number;
}

export interface DiplomacyEntry {
  stance: DiplomacyStance;
  cooldown: number;
}

export interface BountyPool {
  total: number;
  contributors: Record<string, number>;
}

export interface InfluenceSource {
  x: number;
  z: number;
  tx: number;
  tz: number;
  radiusTiles: number;
  radiusWorld: number;
  sourceType: string;
  buildingId: number;
}

export interface StrategyTeamLike extends Omit<
  TeamState,
  'alloyStorageCap' | 'storageCap' | 'alloy' | 'credits' | 'allianceTeam' | 'defeated' | 'lowPower'
> {
  credits: number;
  alloy?: number;
  alloyStorageCap?: number;
  storageCap?: number;
  allianceTeam?: number;
  defeated?: boolean;
  lowPower?: boolean;
  faction: string;
}

export interface StrategyBuildingLike extends Omit<
  BuildingState,
  'tx' | 'tz' | 'w' | 'h' | 'buildProgress' | 'y' | 'poweredOff' | 'empTimer'
> {
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  y?: number;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  buildProgress?: number;
  poweredOff?: boolean;
  empTimer?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  lockedDown?: boolean;
  lockdownTimer?: number;
  lockdownArmorMult?: number;
  trains?: unknown;
  sabotaged?: boolean;
  sabotageTimer?: number;
  wonderStage?: number;
  furnaceStacks?: number;
}

export interface StrategyUnitLike extends Omit<
  UnitState,
  'y' | 'yaw' | 'empTimer' | 'towingTargetId' | 'towingTargetKind'
> {
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  y?: number;
  yaw?: number;
  empTimer?: number;
  towingTargetId?: number | null;
  towingTargetKind?: string | null;
  shieldHp?: number;
  maxShieldHp?: number;
  harpoonCooldown?: number;
  harpoonedTimer?: number;
  harpoonedById?: number | null;
  _deadHandled?: boolean;
  isLeviathan?: boolean;
}

export interface StrategyWreckLike {
  id: number;
  x: number;
  z: number;
  y?: number;
  [key: string]: unknown;
}

export interface StrategyHulkLike {
  id: number;
  x?: number;
  z?: number;
  y?: number;
  wx?: number;
  wz?: number;
  wy?: number;
  scrapped?: boolean;
  salvaged?: boolean;
  hp?: number;
  pieces?: Array<{ towId?: number; x: number; y: number; z: number; [key: string]: unknown }>;
  bridgePos?: { x: number; y: number; z: number };
  [key: string]: unknown;
}

export interface StrategySimLike extends Omit<SimulationLike, 'teams' | 'buildings' | 'units'> {
  pathfinder?: GroundMotionFinder | null;
  teams?: StrategyTeamLike[];
  buildings?: StrategyBuildingLike[];
  units?: StrategyUnitLike[];
  wreckage?: StrategyWreckLike[];
  wreckageVersion?: number;
  _dropWreckageScrap?: (wx: number, wz: number, amount: number) => unknown;

  disasters?: { crashedHulks?: StrategyHulkLike[]; [key: string]: unknown };
  map?: { getHeightAtWorld?: (x: number, z: number) => number; [key: string]: unknown };
  popups?: Array<Record<string, unknown>>;
  stats?: Array<{ kills?: number; [key: string]: unknown }>;
  localTeam?: number;
  gameOver?: boolean;
  victoryReason?: string;
  winner?: number;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  isEnemyTeam?: (a: number, b: number) => boolean;
  isAllyTeam?: (a: number, b: number) => boolean;
  _rebuildDiplomacyMatrices?: () => void;
  _getAlliance?: (team: number) => number;
  _recalcUnitStats?: (unit: StrategyUnitLike) => void;
  _recordNetEvent?: (ev: Record<string, unknown>) => void;
  getEffectiveCost?: (team: number, baseCost: number, kind?: 'unit' | 'building' | 'other') => number;
  pushAudioEvent?: (kind: string, data?: Record<string, unknown>) => void;
  _emitAudioEvent?: (ev: Record<string, unknown>) => void;
  pushAlert?: (kind: string, msg: string, x: number, z: number, team?: number) => void;
  pushAlertPing?: (kind: string, x: number, z: number, label: string, subkind?: string) => void;
  recalculateEconomy?: () => void;
  depositCredits?: (team: number, amount: number, x?: number, z?: number) => void;
  depositAlloy?: (team: number, amount: number, opts?: { silent?: boolean }) => void;
  depositRawScrap?: (
    team: number,
    amount: number,
    opts?: { silent?: boolean; worldX?: number; worldZ?: number }
  ) => number;
  [key: string]: unknown;
}

export interface StrategySerializedState {
  nextDroneId?: number;
  logisticsDrones?: LogisticsDrone[];
  shieldDomes?: ShieldDomeState[];
  directives?: Record<string, DirectiveTeamState>;
  doctrines?: Record<string, string>;
  blueprintBuffs?: Record<string, { timer: number; damageMult: number }>;
  activeTows?: TowEntry[];
  towAuto?: TowAutoEntry[];
  towAutoFailed?: TowAutoFailRow[];
  towAutoHot?: TowAutoHotRow[];
  ugvPatrol?: UgvPatrolEntry[];
  lockdowns?: Record<string, LockdownState>;
  sabotages?: Record<string, SabotageState>;
  sapperCooldowns?: Record<string, number>;
  wonderStages?: Record<string, number>;
  wonderVictory?: Partial<WonderVictoryState>;
  marketPrice?: number;
  marketDemand?: number;
  marketTime?: number;
  diplomacy?: Record<string, DiplomacyEntry>;
  bounties?: Record<string, BountyPool>;
}

export interface StrategyNetData {
  marketPrice: number;
  logisticsDrones: Array<[number, number, number, number, number, number, string]>;
  shieldDomes: Array<[number, number, number, number]>;
  directives: Array<[number, string | null, number, number]>;
  doctrines: Record<string, string>;
  wonderStages: Record<string, number>;
  wonderVictory: [number] | [number, number, number, number | null, number];
  bounties: Array<[number, number]>;
  diplomacy: Array<[string, DiplomacyStance, number]>;
  lockdowns?: Array<[number, number, number, number, number]>;
  sabotages?: Array<[number, number, number, number]>;
  blueprintBuffs?: Array<[number, number, number]>;
  activeTows?: Array<[number, number, TowTargetKind, number, number, number, number?]>;
  towAuto?: TowAutoNetRow[];
  towAutoFailed?: TowAutoFailRow[];
  towAutoHot?: TowAutoHotRow[];
  ugvPatrol?: UgvPatrolNetRow[];
}

export const ADJACENCY_MAX_GAP_TILES = 2.1;
export const FURNACE_OVERPRESSURE_MAX_GAP_TILES = 3.0;
export const ADJACENCY_STEP_BONUS = 0.15;
export const ADJACENCY_MAX_BONUS = 0.45;
export const ADJACENCY_POWER_BONUS_PER_NEIGHBOR = 15;
export const WALL_BASTION_STEP = 0.15;
export const WALL_BASTION_MAX = 0.3;

export const RELAY_PYLON_INFLUENCE_TILES = 16;
export const AEGIS_SHIELD_MAX_HP = 2600;
export const AEGIS_SHIELD_RADIUS = 14.0;
export const AEGIS_RECHARGE_RATE = 38.0;
export const AEGIS_RECHARGE_DELAY = 4.0;
export const AEGIS_UNIT_SHIELD_RECHARGE_RATE = 12.0;

export const TOWRIG_HARPOON_RANGE = 7.5;
export const TOWRIG_HARPOON_DURATION = 4.5;
export const TOWRIG_HARPOON_COOLDOWN = 14.0;
export const TOWRIG_HARPOON_SLOW_MULT = 0.4;

export const DIRECTIVE_DURATION = 45.0;
export const DIRECTIVE_COOLDOWN = 90.0;

export const MARKET_BASE_PRICE = 365; // VTX per 100 Alloy
export const MARKET_MIN_PRICE = 240;
export const MARKET_MAX_PRICE = 520;

export const BLUEPRINT_BUFF_DURATION = 60.0;
export const BLUEPRINT_DAMAGE_MULT = 1.1;
export { LEVIATHAN_AURA_RADIUS };
export const LEVIATHAN_DAMAGE_MULT = 1.3;
export const LEVIATHAN_ARMOR_MULT = 4 / 3;
export const LEVIATHAN_DRONE_SPEED_MULT = 1.2;

export const LOCKDOWN_DURATION = 12.0;
export const LOCKDOWN_COOLDOWN = 30.0;
export const LOCKDOWN_DR = 0.6;
export const SABOTAGE_DURATION = 15.0;
export const SABOTAGE_COOLDOWN = 15.0;

export const WONDER_ASCENDANCE_DURATION = 240.0;
export const DIPLOMACY_COOLDOWN = 30.0;

export const DIRECTIVES = Object.freeze({
  martial_overdrive: Object.freeze({
    id: 'martial_overdrive',
    name: 'Martial Overdrive',
    desc: 'Trade 10% grid efficiency for +20% unit speed, fire rate and production speed for 45s. (90s cooldown)',
    requiredResearch: 'upg_edict_overdrive',
    duration: DIRECTIVE_DURATION,
    cooldown: DIRECTIVE_COOLDOWN,
    speedMult: 1.2,
    rofMult: 1.2,
    prodSpeedMult: 1.2,
    powerEffMult: 0.9,
    detectRadiusMult: 1.0,
    researchCostMult: 1.0,
    siegeDmgMult: 1.0,
    volatileWrecks: false,
  }),
  silent_grid: Object.freeze({
    id: 'silent_grid',
    name: 'Silent Grid',
    desc: 'For 45s, enemy detection range shrinks by 40% and research costs 25% less VTX. (90s cooldown)',
    requiredResearch: 'upg_edict_silent_grid',
    duration: DIRECTIVE_DURATION,
    cooldown: DIRECTIVE_COOLDOWN,
    speedMult: 1.0,
    rofMult: 1.0,
    prodSpeedMult: 1.0,
    powerEffMult: 1.0,
    detectRadiusMult: 0.6,
    researchCostMult: 0.75,
    siegeDmgMult: 1.0,
    volatileWrecks: false,
  }),
  scorched_earth: Object.freeze({
    id: 'scorched_earth',
    name: 'Scorched Earth',
    desc: 'For 45s, your attacks deal 25% more damage to buildings and your wrecks explode. (90s cooldown)',
    requiredResearch: 'upg_edict_scorched',
    duration: DIRECTIVE_DURATION,
    cooldown: DIRECTIVE_COOLDOWN,
    speedMult: 1.0,
    rofMult: 1.0,
    prodSpeedMult: 1.0,
    powerEffMult: 1.0,
    detectRadiusMult: 1.0,
    researchCostMult: 1.0,
    siegeDmgMult: 1.25,
    volatileWrecks: true,
  }),
});

export const DOCTRINES = Object.freeze({
  ironbloom_bastion: Object.freeze({
    id: 'ironbloom_bastion',
    faction: 'ironbloom',
    branch: 'defense',
    name: 'Bastion Foundry',
    desc: 'Call in Drop-Bunkers and unlock the Blast Wall auto-weld aura. +18% armor, +15% HP, +5% damage.',
    armorMult: 1.18,
    hpMult: 1.15,
    damageMult: 1.05,
    speedMult: 1.0,
    buildSpeedMult: 1.0,
    powerMult: 1.0,
    salvageMult: 1.0,
    shieldMult: 1.0,
    rangeMult: 1.0,
    regenMult: 1.0,
    costMult: 1.0,
    dropBunkerBaseline: true,
    wallWeldAura: true,
  }),
  ironbloom_armored_spearhead: Object.freeze({
    id: 'ironbloom_armored_spearhead',
    faction: 'ironbloom',
    branch: 'offense',
    name: 'Armored Spearhead',
    desc: 'Vehicles get Ramming Plows and Anvils leave pools of slag. +18% damage, +10% speed, +5% armor.',
    armorMult: 1.05,
    hpMult: 1.0,
    damageMult: 1.18,
    speedMult: 1.1,
    buildSpeedMult: 1.0,
    powerMult: 1.0,
    salvageMult: 1.0,
    shieldMult: 1.0,
    rangeMult: 1.0,
    regenMult: 1.0,
    costMult: 1.0,
    rammingPlow: true,
    tankSlagPools: true,
  }),
  glassbone_prism_grid: Object.freeze({
    id: 'glassbone_prism_grid',
    faction: 'glassbone',
    branch: 'defense',
    name: 'Prism Capacitor Grid',
    desc: 'Mobile prism conduits split beams and domes reflect 25% of incoming damage. +20% power, +15% shields and range, +5% armor, HP and damage.',
    armorMult: 1.05,
    hpMult: 1.05,
    damageMult: 1.05,
    speedMult: 1.0,
    buildSpeedMult: 1.0,
    powerMult: 1.2,
    salvageMult: 1.0,
    shieldMult: 1.15,
    rangeMult: 1.15,
    regenMult: 1.0,
    costMult: 1.0,
    mobilePrismConduit: true,
    domeReflectPct: 0.25,
  }),
  glassbone_phantom_raiders: Object.freeze({
    id: 'glassbone_phantom_raiders',
    faction: 'glassbone',
    branch: 'offense',
    name: 'Phantom Raiders',
    desc: 'Cloak again sooner and deploy holographic Mirage Decoys. +15% damage and speed, +5% build speed and range.',
    armorMult: 1.0,
    hpMult: 1.0,
    damageMult: 1.15,
    speedMult: 1.15,
    buildSpeedMult: 1.05,
    powerMult: 1.0,
    salvageMult: 1.0,
    shieldMult: 1.0,
    rangeMult: 1.05,
    regenMult: 1.0,
    costMult: 1.0,
    fastCloak: true,
    mirageDecoy: true,
  }),
  chitin_symbiosis: Object.freeze({
    id: 'chitin_symbiosis',
    faction: 'chitin',
    branch: 'defense',
    name: 'Bio-Vitrix Symbiosis',
    desc: 'The brood can survive Voltaic blasts unharmed. +35% Vitrix regeneration, +15% HP, +12% armor, +5% build speed.',
    armorMult: 1.12,
    hpMult: 1.15,
    damageMult: 1.0,
    speedMult: 1.0,
    buildSpeedMult: 1.05,
    powerMult: 1.0,
    salvageMult: 1.0,
    shieldMult: 1.0,
    rangeMult: 1.0,
    regenMult: 1.35,
    costMult: 1.0,
    voltaicImmune: true,
  }),
  chitin_brood_swarm: Object.freeze({
    id: 'chitin_brood_swarm',
    faction: 'chitin',
    branch: 'offense',
    name: 'Hyper-Brood Swarm',
    desc: 'Mantises hatch in pairs and all combat units release sporelings when they die. +18% speed, +15% build speed, +12% damage, −8% cost.',
    armorMult: 1.0,
    hpMult: 1.0,
    damageMult: 1.12,
    speedMult: 1.18,
    buildSpeedMult: 1.15,
    powerMult: 1.0,
    salvageMult: 1.0,
    shieldMult: 1.0,
    rangeMult: 1.0,
    regenMult: 1.0,
    costMult: 0.92,
    twinMantis: true,
    deathSporelingsAll: true,
  }),
  aurelia_orbital_aegis: Object.freeze({
    id: 'aurelia_orbital_aegis',
    faction: 'aurelia',
    branch: 'defense',
    name: 'Orbital Aegis Protocol',
    desc: 'Shields recharge under fire and can absorb up to 50% of a unit’s max HP. +25% dome shields, +15% power, +10% armor, +5% HP and range.',
    armorMult: 1.1,
    hpMult: 1.05,
    damageMult: 1.0,
    speedMult: 1.0,
    buildSpeedMult: 1.0,
    powerMult: 1.15,
    salvageMult: 1.0,
    shieldMult: 1.25,
    rangeMult: 1.05,
    regenMult: 1.0,
    costMult: 1.0,
    shieldCap50Pct: true,
    combatShieldRegen: true,
  }),
  aurelia_precision_strike: Object.freeze({
    id: 'aurelia_precision_strike',
    faction: 'aurelia',
    branch: 'offense',
    name: 'Precision Vector Strike',
    desc: 'Call in orbital drop pods and hit heavy targets harder. +20% damage, +12% range, +8% speed.',
    armorMult: 1.0,
    hpMult: 1.0,
    damageMult: 1.2,
    speedMult: 1.08,
    buildSpeedMult: 1.0,
    powerMult: 1.0,
    salvageMult: 1.0,
    shieldMult: 1.0,
    rangeMult: 1.12,
    regenMult: 1.0,
    costMult: 1.0,
    orbitalDropPods: true,
    eliteAntiHeavy: true,
  }),
  rustborn_scrap_fortress: Object.freeze({
    id: 'rustborn_scrap_fortress',
    faction: 'rustborn',
    branch: 'defense',
    name: 'Scrap Fortress',
    desc: 'Convoys pack up faster and new units start at Scrap Tier 1. +25% salvage, +16% armor, +15% regeneration, +12% HP.',
    armorMult: 1.16,
    hpMult: 1.12,
    damageMult: 1.0,
    speedMult: 1.0,
    buildSpeedMult: 1.0,
    powerMult: 1.0,
    salvageMult: 1.25,
    shieldMult: 1.0,
    rangeMult: 1.0,
    regenMult: 1.15,
    costMult: 1.0,
    fastPackConvoy: true,
    spawnScrapTier1: true,
  }),
  rustborn_diesel_convoy: Object.freeze({
    id: 'rustborn_diesel_convoy',
    faction: 'rustborn',
    branch: 'offense',
    name: 'Diesel War Convoy',
    desc: 'Unlock Nitro Charge, double your raid bounty and leave wrecks that stay volatile. +18% damage, −10% unit cost, +10% salvage, +8% speed.',
    armorMult: 1.05,
    hpMult: 1.05,
    damageMult: 1.18,
    speedMult: 1.08,
    buildSpeedMult: 1.05,
    powerMult: 1.0,
    salvageMult: 1.1,
    shieldMult: 1.0,
    rangeMult: 1.0,
    regenMult: 1.0,
    costMult: 0.9,
    unitCostOnly: true,
    nitroCharge: true,
    permanentVolatileWrecks: true,
    doubleRaidBounty: true,
  }),
});

const POWER_ADJACENCY_TARGETS = new Set(['tech', 'refinery', 'factory', 'droidbay', 'helipad']);
const WALL_TYPES = new Set(['wall', 'wallgate', 'wallturret']);
const TURRET_TYPES = new Set(['turret', 'sam', 'hive', 'obelisk', 'emptower', 'wallturret', 'artillery']);
const LOGISTICS_NODE_TYPES = new Set(['yard', 'refinery', 'factory', 'droidbay', 'helipad', 'extractor']);
const SABOTAGE_TARGETS = new Set(['factory', 'droidbay', 'helipad', 'superweapon', 'tech']);

interface SpatialBoundsLike {
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  x: number;
  z: number;
}

function getBuildingGapTiles(a: SpatialBoundsLike, b: SpatialBoundsLike): number {
  if (
    a.tx !== undefined &&
    a.tz !== undefined &&
    b.tx !== undefined &&
    b.tz !== undefined &&
    Number.isFinite(a.tx) &&
    Number.isFinite(a.tz) &&
    Number.isFinite(b.tx) &&
    Number.isFinite(b.tz)
  ) {
    const aw = a.w || 2;
    const ah = a.h || 2;
    const bw = b.w || 2;
    const bh = b.h || 2;
    const dx = Math.max(0, Math.max(a.tx - (b.tx + bw), b.tx - (a.tx + aw)));
    const dz = Math.max(0, Math.max(a.tz - (b.tz + bh), b.tz - (a.tz + ah)));
    return Math.hypot(dx, dz);
  }
  const ahw = (a.w || 2) * TILE_SIZE * 0.5;
  const ahh = (a.h || 2) * TILE_SIZE * 0.5;
  const bhw = (b.w || 2) * TILE_SIZE * 0.5;
  const bhh = (b.h || 2) * TILE_SIZE * 0.5;
  const dx = Math.max(0, Math.abs(a.x - b.x) - ahw - bhw);
  const dz = Math.max(0, Math.abs(a.z - b.z) - ahh - bhh);
  return Math.hypot(dx, dz) / TILE_SIZE;
}

/** The `diplomacy` match rule; on unless the host turned it off (old saves and configs read as on). */
export function isDiplomacyRuleOn(sim: Pick<StrategySimLike, 'mutators'> | null | undefined): boolean {
  return sim?.mutators?.diplomacy !== false;
}

/** Number of teams a human plays. */
export function countHumanTeams(sim: Pick<StrategySimLike, 'teams'> | null | undefined): number {
  const teams = sim?.teams || [];
  let n = 0;
  for (let i = 0; i < teams.length; i++) {
    if (teams[i]?.isHuman) n++;
  }
  return n;
}

/** VTX and Alloy one Wonder stage costs `team`, after cost modifiers; the HUD shows the same numbers. */
export function getWonderStageCost(
  sim:
    | { getEffectiveCost?: (team: number, baseCost: number, kind?: 'unit' | 'building' | 'other') => number }
    | null
    | undefined,
  team: number
): { vtx: number; alloy: number } {
  const def = BUILDINGS.wonder as { stageCost?: number; stageAlloyCost?: number } | undefined;
  const baseVtx = def?.stageCost ?? 2200;
  const baseAlloy = def?.stageAlloyCost ?? 750;
  if (typeof sim?.getEffectiveCost !== 'function') return { vtx: baseVtx, alloy: baseAlloy };
  return {
    vtx: sim.getEffectiveCost(team, baseVtx, 'building'),
    alloy: sim.getEffectiveCost(team, baseAlloy, 'building'),
  };
}
/**
 * Diplomacy exists in a match when the rule is on, there are three or more teams and at least two of
 * them are human. The HUD shows the Diplomacy panel only then.
 */
export function isDiplomacyAvailable(
  sim: (Pick<StrategySimLike, 'teams' | 'mutators'> & { gameMode?: string }) | null | undefined
): boolean {
  const gm = sim?.gameMode;
  if (gm === 'siege_protocol' || gm === 'monolith_siege' || gm === 'tactical_gauntlet') return false;
  if (!isDiplomacyRuleOn(sim)) return false;
  if ((sim?.teams?.length || 0) < 3) return false;
  return countHumanTeams(sim) >= 2;
}

/**
 * True when `team` may change its stance toward, or post a bounty on, `targetTeam`: diplomacy is
 * available and both teams are human. Every relationship that involves an AI team keeps the stance
 * the lobby gave it for the whole match.
 */
export function canUseDiplomacy(
  sim: Pick<StrategySimLike, 'teams' | 'mutators'> | null | undefined,
  team: number,
  targetTeam: number
): boolean {
  if (!Number.isInteger(team) || !Number.isInteger(targetTeam)) return false;
  if (team === targetTeam || team < 0 || targetTeam < 0) return false;
  if (!isDiplomacyAvailable(sim)) return false;
  const teams = sim?.teams;
  return Boolean(teams?.[team]?.isHuman && teams?.[targetTeam]?.isHuman);
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

const DOCTRINE_ALIASES = Object.freeze({
  ironbloom_fortress_protocol: 'ironbloom_bastion',
  ironbloom_shock_foundry: 'ironbloom_armored_spearhead',
  glassbone_prism_dominance: 'glassbone_prism_grid',
  glassbone_stealth_protocol: 'glassbone_phantom_raiders',
  chitin_symbiotic_carapace: 'chitin_symbiosis',
  chitin_brood_surge: 'chitin_brood_swarm',
  aurelia_aegis_protocols: 'aurelia_orbital_aegis',
  aurelia_orbital_lance: 'aurelia_precision_strike',
  rustborn_scrap_titans: 'rustborn_scrap_fortress',
  rustborn_diesel_stampede: 'rustborn_diesel_convoy',
});

export class StrategySystem {
  sim: StrategySimLike;
  logisticsDrones: LogisticsDrone[];
  _nextDroneId: number;
  shieldDomes: Map<number, ShieldDomeState>;
  directives: Record<string, DirectiveTeamState>;
  doctrines: Record<string, string>;
  blueprintBuffs: Record<string, { timer: number; damageMult: number }>;
  activeTows: TowEntry[];
  /** Human teams' tow rigs fetching wrecks and guarding harvesters on their own. */
  towAuto: TowRigAutomation;
  /** Idle combat UGVs patrolling the base between commander orders. */
  ugvPatrol: UgvPatrolAutomation;
  lockdowns: Record<string, LockdownState>;
  sabotages: Record<string, SabotageState>;
  sapperCooldowns: Record<string, number>;
  wonderStages: Record<string, number>;
  wonderVictory: WonderVictoryState;
  marketPrice: number;
  marketDemand: number;
  marketTime: number;
  diplomacy: Record<string, DiplomacyEntry>;
  bounties: Record<string, BountyPool>;
  _adjCache: Map<number, StrategyAdjacencyResult>;
  _adjCacheInfVer: number;
  _doctrineCache: Map<number, StrategyDoctrineResult>;
  _directiveCache: Map<number, StrategyDirectiveResult>;
  _blueprintCache: Map<number, BlueprintBuff>;
  _activeLeviathans: StrategyUnitLike[];
  _levSyncTick: number;
  _levSyncLen: number;
  _domeSyncTick: number;
  _domeSyncLen: number;
  private readonly domeCandidates: StrategyUnitLike[] = [];
  private readonly nodesByTeam = new Map<number, StrategyBuildingLike[]>();
  private readonly activeLogisticsBuildings = new Map<number, StrategyBuildingLike>();
  private readonly aliveDomeIds = new Set<number>();
  _rechargedUnitIds: Set<number>;
  _furnaceSyncInfVer: number;
  _netVer: number;

  constructor(sim: StrategySimLike) {
    this.sim = sim;
    this._netVer = 1;
    this.logisticsDrones = [];
    this._nextDroneId = 1;

    this.shieldDomes = new Map(); // buildingId -> { buildingId, team, shieldHp, maxShieldHp, rechargeDelay }
    this.directives = {}; // team -> { activeId, activeTimer, cooldownTimer }
    this.doctrines = {}; // team -> doctrineId
    this.blueprintBuffs = {}; // team -> { timer, damageMult }
    this.activeTows = []; // { rigId, team, targetKind, targetId, x, z }
    // Getters, not copies: restore() and applyNet() replace `activeTows` with a new array.
    const self = this;
    this.towAuto = new TowRigAutomation({
      get sim() {
        return self.sim as unknown as TowAutoSim | null;
      },
      get activeTows() {
        return self.activeTows;
      },
      towTarget: (rig, target) => self.towTarget(rig as unknown as StrategyUnitLike, target),
      markNetDirty: () => self.markNetDirty(),
    });
    this.ugvPatrol = new UgvPatrolAutomation({
      get sim() {
        return self.sim as unknown as UgvPatrolSim | null;
      },
      markNetDirty: () => self.markNetDirty(),
    });
    this.lockdowns = {}; // buildingId -> { team, timer, cooldown }
    this.sabotages = {}; // buildingId -> { team, byTeam, timer }
    this.sapperCooldowns = {}; // unitId -> timer
    this.wonderStages = {}; // buildingId -> stage (1..3)
    const wonderDur = this._getWonderVictoryDuration();
    this.wonderVictory = {
      active: false,
      team: -1,
      alliance: -1,
      buildingId: null,
      timeLeft: wonderDur,
      duration: wonderDur,
    };

    this.marketPrice = MARKET_BASE_PRICE;
    this.marketDemand = 0;
    this.marketTime = 0;

    this.diplomacy = {}; // "a:b" -> { stance: 'war'|'ceasefire'|'ally', cooldown: 0 }
    this.bounties = {}; // targetTeam -> { total: number, contributors: { [team]: amount } }

    this._adjCache = new Map();
    this._adjCacheInfVer = -1;
    this._doctrineCache = new Map();
    this._directiveCache = new Map();
    this._blueprintCache = new Map();
    this._activeLeviathans = [];
    this._levSyncTick = -999;
    this._levSyncLen = -1;
    this._domeSyncTick = -999;
    this._domeSyncLen = -1;
    this._rechargedUnitIds = new Set();
    this._furnaceSyncInfVer = -1;

    this._initDiplomacy();
  }

  _initDiplomacy(): void {
    const teams = this.sim?.teams || [];
    for (let a = 0; a < teams.length; a++) {
      for (let b = a + 1; b < teams.length; b++) {
        const allied =
          teams[a]?.allianceTeam !== undefined &&
          teams[b]?.allianceTeam !== undefined &&
          teams[a].allianceTeam === teams[b].allianceTeam;
        this.diplomacy[pairKey(a, b)] = {
          stance: allied ? 'ally' : 'war',
          cooldown: 0,
        };
      }
    }
  }

  _isEnemy(teamA: number, teamB: number): boolean {
    if (teamA === undefined || teamB === undefined || teamA < 0 || teamB < 0) return false;
    if (teamA === teamB) return false;
    const entry = this.diplomacy[pairKey(teamA, teamB)];
    if (entry) {
      return entry.stance === 'war';
    }
    if (typeof this.sim?.isEnemyTeam === 'function') {
      return this.sim.isEnemyTeam(teamA, teamB);
    }
    return teamA !== teamB;
  }

  _isAlly(teamA: number, teamB: number): boolean {
    if (teamA === undefined || teamB === undefined || teamA < 0 || teamB < 0) return false;
    if (teamA === teamB) return true;
    const entry = this.diplomacy[pairKey(teamA, teamB)];
    if (entry) {
      return entry.stance === 'ally';
    }
    return isTeamAlly(this.sim, teamA, teamB);
  }

  _emitPopup(text: string | PopupText, x: number, z: number, team = 0, color = '#7ef0ff'): void {
    emitWorldPopup(this.sim, text, x, z, team, color);
  }

  _emitAudio(kind: string, data: Record<string, unknown> = {}): void {
    if (typeof this.sim?.pushAudioEvent === 'function') {
      this.sim.pushAudioEvent(kind, data);
    }
    if (typeof this.sim?._emitAudioEvent === 'function') {
      const teamIdx =
        typeof data.team === 'number' ? data.team : typeof data.killerTeam === 'number' ? data.killerTeam : undefined;
      const faction =
        typeof data.faction === 'string' && data.faction
          ? data.faction
          : teamIdx !== undefined
            ? this.sim?.teams?.[teamIdx]?.faction
            : undefined;
      this.sim._emitAudioEvent({
        kind,
        ...(faction ? { faction } : {}),
        ...data,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 1. Adjacency District Bonuses
  // -------------------------------------------------------------------------
  getAdjacencyBonus(building: StrategyBuildingLike | null | undefined): StrategyAdjacencyResult {
    if (!building || building.hp <= 0 || (building.buildProgress ?? 1.0) < 1.0) {
      return {
        powerBonus: 0,
        prodSpeedMult: 1.0,
        bastionFireRateMult: 1.0,
        bastionArmorMult: 1.0,
        wallBastionBonus: false,
        furnaceStacks: 0,
        neighborCount: 0,
        tags: [],
      };
    }

    const infVer = this.sim?._influenceVersion as number | undefined;
    const canCache = typeof infVer === 'number';
    if (canCache) {
      if (this._adjCacheInfVer !== infVer) {
        this._adjCache.clear();
        this._adjCacheInfVer = infVer;
      } else {
        const cached = this._adjCache.get(building.id);
        if (cached) return cached;
      }
    }

    const buildings = this.sim?.buildings || [];
    const teamFaction = this.sim?.teams?.[building.team]?.faction;
    const isIronbloom = teamFaction === 'ironbloom';
    const canTakeFurnace =
      isIronbloom &&
      (POWER_ADJACENCY_TARGETS.has(building.type) || TURRET_TYPES.has(building.type) || building.type === 'extractor');

    let powerNeighbors = 0;
    let hubNeighbors = 0;
    let wallNeighbors = 0;
    let relayNeighbors = 0;
    let furnacePowerNeighbors = 0;

    for (let i = 0; i < buildings.length; i++) {
      const other = buildings[i];
      if (!other || other === building || other.id === building.id) continue;
      if (other.hp <= 0 || (other.buildProgress ?? 1.0) < 1.0) continue;
      if (other.team !== building.team) continue;

      const gap = getBuildingGapTiles(building, other);
      if (
        canTakeFurnace &&
        other.type === 'power' &&
        !other.poweredOff &&
        (other.empTimer || 0) <= 0 &&
        gap <= FURNACE_OVERPRESSURE_MAX_GAP_TILES
      ) {
        furnacePowerNeighbors++;
      }

      if (gap > ADJACENCY_MAX_GAP_TILES) continue;

      if (building.type === 'power' && POWER_ADJACENCY_TARGETS.has(other.type)) {
        hubNeighbors++;
      } else if (POWER_ADJACENCY_TARGETS.has(building.type) && other.type === 'power') {
        powerNeighbors++;
      }
      if (TURRET_TYPES.has(building.type) && WALL_TYPES.has(other.type)) {
        wallNeighbors++;
      }
      if (
        TURRET_TYPES.has(building.type) &&
        other.type === 'relay_pylon' &&
        !other.poweredOff &&
        (other.empTimer || 0) <= 1.5
      ) {
        relayNeighbors++;
      }
    }

    const tags: string[] = [];
    let powerBonus = 0;
    let prodSpeedMult = 1.0;
    let bastionFireRateMult = 1.0;
    let bastionArmorMult = 1.0;
    let wallBastionBonus = false;
    const furnaceStacks = Math.min(FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceMaxStacks, furnacePowerNeighbors);

    if (building.type === 'power' && hubNeighbors > 0) {
      const capped = Math.min(3, hubNeighbors);
      powerBonus = capped * ADJACENCY_POWER_BONUS_PER_NEIGHBOR;
      tags.push('power_district');
    }
    if (POWER_ADJACENCY_TARGETS.has(building.type) && powerNeighbors > 0) {
      const boost = Math.min(ADJACENCY_MAX_BONUS, powerNeighbors * ADJACENCY_STEP_BONUS);
      prodSpeedMult = 1.0 + boost;
      tags.push('powered_hub');
    }
    if (TURRET_TYPES.has(building.type) && wallNeighbors > 0) {
      const bBoost = Math.min(WALL_BASTION_MAX, wallNeighbors * WALL_BASTION_STEP);
      bastionFireRateMult = 1.0 + bBoost;
      bastionArmorMult = 1.0 + bBoost;
      wallBastionBonus = true;
      tags.push('wall_bastion');
    }
    if (TURRET_TYPES.has(building.type) && relayNeighbors > 0) {
      bastionFireRateMult *= 1.15;
      tags.push('relay_boost');
    }
    if (furnaceStacks > 0) {
      if (POWER_ADJACENCY_TARGETS.has(building.type)) {
        const furnaceProdMult =
          furnaceStacks >= 2
            ? FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier2ProductionMult
            : FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier1ProductionMult;
        prodSpeedMult = Math.max(prodSpeedMult, furnaceProdMult);
      }
      if (TURRET_TYPES.has(building.type)) {
        bastionFireRateMult *=
          furnaceStacks >= 2
            ? FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier2RateMult
            : FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier1RateMult;
      }
      tags.push('furnace_overpressure');
    }

    const result: StrategyAdjacencyResult = {
      powerBonus,
      prodSpeedMult,
      bastionFireRateMult,
      bastionArmorMult,
      wallBastionBonus,
      furnaceStacks,
      neighborCount: hubNeighbors + powerNeighbors + wallNeighbors + relayNeighbors,
      tags,
    };
    if (canCache) {
      this._adjCache.set(building.id, result);
    }
    return result;
  }

  _syncFurnaceStacks(): void {
    const infVer = (this.sim?._influenceVersion as number | undefined) ?? -1;
    if (infVer >= 0 && this._furnaceSyncInfVer === infVer) return;
    this._furnaceSyncInfVer = infVer;
    const buildings = this.sim?.buildings || [];
    const teams = this.sim?.teams;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (teams?.[b.team]?.faction !== 'ironbloom') {
        if (b.furnaceStacks) b.furnaceStacks = 0;
        continue;
      }
      if (!POWER_ADJACENCY_TARGETS.has(b.type) && !TURRET_TYPES.has(b.type) && b.type !== 'extractor') {
        if (b.furnaceStacks) b.furnaceStacks = 0;
        continue;
      }
      b.furnaceStacks = this.getAdjacencyBonus(b).furnaceStacks;
    }
  }

  getTeamPowerBonus(team: number): number {
    const buildings = this.sim?.buildings || [];
    let adjBonus = 0;
    let basePowerSum = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.team !== team || b.hp <= 0 || b.poweredOff || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (b.type === 'power') {
        adjBonus += this.getAdjacencyBonus(b).powerBonus;
        basePowerSum += 100;
      }
    }
    const doc = this.getDoctrineBonuses(team);
    const dir = this.getDirectiveBonuses(team);
    const docExtra = doc.powerMult > 1.0 ? Math.round(basePowerSum * (doc.powerMult - 1.0)) : 0;
    const dirPenalty = dir.powerEffMult < 1.0 ? -Math.round((basePowerSum + adjBonus) * (1.0 - dir.powerEffMult)) : 0;
    return adjBonus + docExtra + dirPenalty;
  }

  // -------------------------------------------------------------------------
  // 2. Base Logistics Drones
  // -------------------------------------------------------------------------
  _updateLogisticsDrones(dt: number): void {
    const sim = this.sim;
    const teams = sim?.teams || [];
    const buildings = sim?.buildings || [];

    const nodesByTeam = this.nodesByTeam;
    for (const list of nodesByTeam.values()) list.length = 0;
    const bldById = this.activeLogisticsBuildings;
    bldById.clear();
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      bldById.set(b.id, b);
      if (LOGISTICS_NODE_TYPES.has(b.type)) {
        let list = nodesByTeam.get(b.team);
        if (!list) {
          list = [];
          nodesByTeam.set(b.team, list);
        }
        list.push(b);
      }
    }

    // Prune invalid drones and move active drones
    for (let i = this.logisticsDrones.length - 1; i >= 0; i--) {
      const d = this.logisticsDrones[i];
      const from = d.fromId !== null ? bldById.get(d.fromId) : undefined;
      const to = d.toId !== null ? bldById.get(d.toId) : undefined;
      if (!from || !to || from.team !== d.team || to.team !== d.team) {
        this.logisticsDrones.splice(i, 1);
        this._netVer++;
        continue;
      }
      const dist = Math.max(4.0, Math.hypot(to.x - from.x, to.z - from.z));
      d.t += (d.speed * dt) / dist;
      if (d.t >= 1.0) {
        d.t = 0;
        const nodes = nodesByTeam.get(d.team) || [];
        d.fromId = to.id;
        if (nodes.length >= 2) {
          const nextIdx = (nodes.findIndex((n) => n.id === to.id) + 1) % nodes.length;
          d.toId = nodes[nextIdx].id === to.id ? from.id : nodes[nextIdx].id;
        } else {
          d.toId = from.id;
        }
      }
      const curFrom = (d.fromId !== null ? bldById.get(d.fromId) : undefined) || from;
      const curTo = (d.toId !== null ? bldById.get(d.toId) : undefined) || to;
      const arcY = Math.sin(clamp(d.t, 0, 1) * Math.PI) * 1.4 + 2.8;
      d.x = lerp(curFrom.x, curTo.x, d.t);
      d.z = lerp(curFrom.z, curTo.z, d.t);
      d.y = Math.max(curFrom.y || 0, curTo.y || 0) + arcY;
      d.yaw = Math.atan2(curTo.x - curFrom.x, curTo.z - curFrom.z);
      this._netVer++;
    }

    // Spawn drones up to target count per team
    for (let t = 0; t < teams.length; t++) {
      if (teams[t]?.defeated) continue;
      const nodes = nodesByTeam.get(t) || [];
      if (nodes.length < 2) continue;
      const desired = Math.min(4, Math.floor(nodes.length / 2) + 1);
      let current = 0;
      for (let i = 0; i < this.logisticsDrones.length; i++) {
        if (this.logisticsDrones[i].team === t) current++;
      }
      while (current < desired) {
        const from = nodes[current % nodes.length];
        const to = nodes[(current + 1) % nodes.length];
        this.logisticsDrones.push({
          id: this._nextDroneId++,
          team: t,
          fromId: from.id,
          toId: to.id,
          t: (current * 0.33) % 1,
          speed: 9.5,
          x: from.x,
          y: (from.y || 0) + 2.8,
          z: from.z,
          yaw: Math.atan2(to.x - from.x, to.z - from.z),
          cargoType: current % 2 === 0 ? 'alloy' : 'ammo',
        });
        this._netVer++;
        current++;
      }
    }
  }

  getLogisticsBoost(team: number): number {
    let count = 0;
    for (let i = 0; i < this.logisticsDrones.length; i++) {
      if (this.logisticsDrones[i].team === team) count++;
    }
    return 1.0 + Math.min(0.15, count * 0.05);
  }

  // -------------------------------------------------------------------------
  // 3. Power Conduits (relay_pylon) & Shield Domes (aegis_dome)
  // -------------------------------------------------------------------------
  getExtraInfluenceSources(team: number): InfluenceSource[] {
    const sources: InfluenceSource[] = [];
    const buildings = this.sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.type !== 'relay_pylon' || b.team !== team) continue;
      if (b.hp <= 0 || b.poweredOff || (b.buildProgress ?? 1.0) < 1.0) continue;
      if ((b.empTimer || 0) > 1.5) continue;
      const tx = b.tx !== undefined && Number.isFinite(b.tx) ? b.tx + (b.w || 1) * 0.5 : b.x / TILE_SIZE;
      const tz = b.tz !== undefined && Number.isFinite(b.tz) ? b.tz + (b.h || 1) * 0.5 : b.z / TILE_SIZE;
      sources.push({
        x: b.x,
        z: b.z,
        tx,
        tz,
        radiusTiles: RELAY_PYLON_INFLUENCE_TILES,
        radiusWorld: RELAY_PYLON_INFLUENCE_TILES * TILE_SIZE,
        sourceType: 'relay_pylon',
        buildingId: b.id,
      });
    }
    return sources;
  }

  _syncShieldDomes(dt: number): void {
    const buildings = this.sim?.buildings || [];
    this._domeSyncTick = (this.sim?.tick as number | undefined) ?? -1;
    this._domeSyncLen = buildings.length;
    const aliveDomeIds = this.aliveDomeIds;
    aliveDomeIds.clear();
    this._rechargedUnitIds.clear();
    const shieldRadSq = AEGIS_SHIELD_RADIUS * AEGIS_SHIELD_RADIUS;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.type !== 'aegis_dome' || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      aliveDomeIds.add(b.id);
      const doc = this.getDoctrineBonuses(b.team);
      const facId = this.sim?.teams?.[b.team]?.faction;
      const facObj = facId ? (FACTIONS as Record<string, { buildingShieldMult?: number }>)[facId] : undefined;
      const domeDef = resolveBuildingDef('aegis_dome', facId);
      const baseShieldHp = domeDef?.shieldHp ?? AEGIS_SHIELD_MAX_HP;
      const baseShieldRegen = domeDef?.shieldRegen ?? AEGIS_RECHARGE_RATE;
      const relicBonus = this.sim?.relics?.getTeamBonuses?.(b.team);
      const relicShieldMult =
        typeof relicBonus?.shieldRechargeMult === 'number' && Number.isFinite(relicBonus.shieldRechargeMult)
          ? relicBonus.shieldRechargeMult
          : 1.0;
      const shieldMult = (facObj?.buildingShieldMult ?? 1.0) * doc.shieldMult;
      const maxPool = Math.round(baseShieldHp * shieldMult);
      let dome = this.shieldDomes.get(b.id);
      if (!dome) {
        dome = {
          buildingId: b.id,
          team: b.team,
          shieldHp: b.shieldHp !== undefined && Number.isFinite(b.shieldHp) ? Math.min(maxPool, b.shieldHp) : maxPool,
          maxShieldHp: maxPool,
          rechargeDelay: 0,
        };
        this.shieldDomes.set(b.id, dome);
        this._netVer++;
      } else {
        if (dome.team !== b.team || dome.maxShieldHp !== maxPool) this._netVer++;
        dome.team = b.team;
        dome.maxShieldHp = maxPool;
        dome.shieldHp = Math.min(maxPool, dome.shieldHp);
      }

      const ts = this.sim?.teams?.[b.team];
      const online = !b.poweredOff && !b.lowPower && !ts?.lowPower && (b.empTimer || 0) <= 1.5;
      let remDt = dt;
      if (dome.rechargeDelay > 0) {
        const used = Math.min(remDt, dome.rechargeDelay);
        dome.rechargeDelay = Math.max(0, dome.rechargeDelay - used);
        remDt -= used;
      }
      if (dome.rechargeDelay <= 0 && remDt > 0 && online && dome.shieldHp < dome.maxShieldHp) {
        dome.shieldHp = Math.min(
          dome.maxShieldHp,
          dome.shieldHp + baseShieldRegen * shieldMult * relicShieldMult * remDt
        );
        this._netVer++;
      }

      // Aurelia Celestial Aegis Projector also recharges nearby friendly units' personal shieldHp (+12/s)
      if (dt > 0 && online && facId === 'aurelia') {
        const unitRegen = AEGIS_UNIT_SHIELD_RECHARGE_RATE * relicShieldMult * dt;
        const sim = this.sim as StrategySimLike & {
          _querySpatialUnits?: (
            x: number,
            z: number,
            r: number,
            air: boolean,
            out: StrategyUnitLike[]
          ) => StrategyUnitLike[];
        };
        const units =
          sim._querySpatialUnits?.(b.x, b.z, AEGIS_SHIELD_RADIUS, true, this.domeCandidates) ?? sim.units ?? [];
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0 || u.garrisonedIn) continue;
          const uMaxShield = typeof u.maxShieldHp === 'number' ? u.maxShieldHp : 0;
          if (uMaxShield <= 0) continue;
          const uCurShield = typeof u.shieldHp === 'number' ? u.shieldHp : 0;
          if (uCurShield >= uMaxShield) continue;
          if (this._rechargedUnitIds.has(u.id)) continue;
          if (!this._isAlly(b.team, u.team)) continue;
          const dx = u.x - b.x;
          const dz = u.z - b.z;
          if (dx * dx + dz * dz <= shieldRadSq) {
            u.shieldHp = Math.min(uMaxShield, uCurShield + unitRegen);
            this._rechargedUnitIds.add(u.id);
          }
        }
      }

      b.shieldHp = dome.shieldHp;
      b.maxShieldHp = dome.maxShieldHp;
    }

    for (const id of this.shieldDomes.keys()) {
      if (!aliveDomeIds.has(id)) {
        this.shieldDomes.delete(id);
        this._netVer++;
      }
    }
  }

  absorbDomeDamage(
    buildingOrUnit: { id?: number; team: number; x?: number; z?: number } | null | undefined,
    dmg: number
  ): { absorbed: number; remainingDmg: number; domeId: number | null; shieldHp: number } {
    if (!buildingOrUnit || !Number.isFinite(dmg) || dmg <= 0) {
      return { absorbed: 0, remainingDmg: Math.max(0, dmg || 0), domeId: null, shieldHp: 0 };
    }
    const buildings = this.sim?.buildings || [];
    const tick = (this.sim?.tick as number | undefined) ?? -1;
    if (this._domeSyncTick !== tick || this._domeSyncLen !== buildings.length) {
      this._syncShieldDomes(0);
    }
    if (this.shieldDomes.size === 0) {
      return { absorbed: 0, remainingDmg: dmg, domeId: null, shieldHp: 0 };
    }

    const bMap = this.sim?.buildingById as Map<number, StrategyBuildingLike> | undefined;
    let bestDome: ShieldDomeState | null = null;
    let bestBuilding: StrategyBuildingLike | null = null;
    let bestPool = 0;

    for (const dome of this.shieldDomes.values()) {
      if (dome.shieldHp <= 0) continue;
      if (!this._isAlly(dome.team, buildingOrUnit.team)) continue;
      const b = bMap ? bMap.get(dome.buildingId) : buildings.find((item) => item && item.id === dome.buildingId);
      if (!b || b.type !== 'aegis_dome' || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (b.poweredOff || b.lowPower || (b.empTimer || 0) > 1.5) continue;
      if (
        this.sim?.gameMode === 'superweapon_race' &&
        b.requiresPower !== false &&
        this.sim?.teams?.[b.team]?.lowPower
      ) {
        continue;
      }

      const isSelf = buildingOrUnit === b || buildingOrUnit.id === b.id;
      const distSq = isSelf ? 0 : ((buildingOrUnit.x ?? 0) - b.x) ** 2 + ((buildingOrUnit.z ?? 0) - b.z) ** 2;
      if (distSq <= AEGIS_SHIELD_RADIUS * AEGIS_SHIELD_RADIUS && dome.shieldHp > bestPool) {
        bestPool = dome.shieldHp;
        bestDome = dome;
        bestBuilding = b;
      }
    }

    if (!bestDome || !bestBuilding) {
      return { absorbed: 0, remainingDmg: dmg, domeId: null, shieldHp: 0 };
    }

    const absorbed = Math.min(bestDome.shieldHp, dmg);
    bestDome.shieldHp -= absorbed;
    bestDome.rechargeDelay = AEGIS_RECHARGE_DELAY;
    bestBuilding.shieldHp = bestDome.shieldHp;
    this._emitAudio(bestDome.shieldHp > 0 ? 'aegis_pulse' : 'shield_break', {
      team: bestDome.team,
      x: buildingOrUnit.x ?? bestBuilding.x,
      z: buildingOrUnit.z ?? bestBuilding.z,
    });
    this._netVer++;

    return {
      absorbed,
      remainingDmg: dmg - absorbed,
      domeId: bestBuilding.id,
      shieldHp: bestDome.shieldHp,
    };
  }

  // -------------------------------------------------------------------------
  // 4. Corporate Directives / Edicts
  // -------------------------------------------------------------------------
  isDirectiveUnlocked(team: number, edictId: string): boolean {
    const def = (DIRECTIVES as Record<string, DirectiveDef>)[edictId];
    if (!def || team === undefined || team === null || team < 0) return false;
    const ts = this.sim?.teams?.[team];
    if (!ts) return false;
    const req = def.requiredResearch;
    if (!req) return true;
    const research = ts.research as Set<string> | string[] | Record<string, boolean> | undefined;
    if (!research) return false;
    if (research instanceof Set) return research.has(req);
    if (Array.isArray(research)) return research.includes(req);
    return Boolean(research[req]);
  }

  getUnlockedDirectives(team: number): string[] {
    return Object.keys(DIRECTIVES).filter((id) => this.isDirectiveUnlocked(team, id));
  }

  activateDirective(
    team: number,
    edictId: string
  ): false | { ok: true; team: number; edictId: string; activeTimer: number; cooldownTimer: number } {
    const def = (DIRECTIVES as Record<string, DirectiveDef>)[edictId];
    if (!def || team === undefined || team === null || team < 0) return false;
    if (this.sim?.teams && !this.sim.teams[team]) return false;
    if (!this.isDirectiveUnlocked(team, def.id)) return false;

    const state = this.directives[team] || {
      activeId: null,
      activeTimer: 0,
      cooldownTimer: 0,
    };
    if (state.activeTimer > 0 || state.cooldownTimer > 0) {
      return false;
    }

    state.activeId = def.id;
    state.activeTimer = def.duration;
    state.cooldownTimer = def.cooldown;
    this.directives[team] = state;
    this._directiveCache.delete(team);
    this._netVer++;

    this.sim?.recalculateEconomy?.();
    this._emitAudio('directive_activated', { team, edictId: def.id });
    const fac = this.sim?.teams?.[team]?.faction || 'ironbloom';
    const dirLore = getDirectiveText(def.id, fac);
    this.sim?.pushAlert?.(
      'directive',
      `EDICT: ${(dirLore.name || def.name).toUpperCase()}`,
      WORLD_SIZE * 0.5,
      WORLD_SIZE * 0.5,
      team
    );
    return { ok: true, team, edictId: def.id, activeTimer: state.activeTimer, cooldownTimer: state.cooldownTimer };
  }

  getDirectiveBonuses(team: number): StrategyDirectiveResult {
    const state = this.directives[team];
    const activeId = state && state.activeId && state.activeTimer > 0 ? state.activeId : null;
    const activeTimer = activeId ? state!.activeTimer : 0;
    const cooldownTimer = state?.cooldownTimer || 0;

    let cached = this._directiveCache.get(team);
    if (cached && cached.activeId === activeId) {
      cached.activeTimer = activeTimer;
      cached.cooldownTimer = cooldownTimer;
      return cached;
    }

    if (!activeId) {
      cached = {
        activeId: null,
        activeTimer: 0,
        cooldownTimer,
        speedMult: 1.0,
        rofMult: 1.0,
        prodSpeedMult: 1.0,
        powerEffMult: 1.0,
        detectRadiusMult: 1.0,
        researchCostMult: 1.0,
        siegeDmgMult: 1.0,
        volatileWrecks: false,
      };
    } else {
      const def = (DIRECTIVES as Record<string, DirectiveDef>)[activeId];
      cached = {
        activeId: def.id,
        activeTimer,
        cooldownTimer,
        speedMult: def.speedMult,
        rofMult: def.rofMult,
        prodSpeedMult: def.prodSpeedMult,
        powerEffMult: def.powerEffMult,
        detectRadiusMult: def.detectRadiusMult,
        researchCostMult: def.researchCostMult,
        siegeDmgMult: def.siegeDmgMult,
        volatileWrecks: def.volatileWrecks,
      };
    }
    this._directiveCache.set(team, cached);
    return cached;
  }

  // -------------------------------------------------------------------------
  // 5. Dynamic Black-Market Exchange
  // -------------------------------------------------------------------------
  _recomputeMarketPrice(): number {
    const prev = this.marketPrice;
    const wave = Math.sin(this.marketTime * 0.045) * 55 + Math.cos(this.marketTime * 0.019) * 30;
    this.marketPrice = Math.round(
      clamp(MARKET_BASE_PRICE + wave + this.marketDemand, MARKET_MIN_PRICE, MARKET_MAX_PRICE)
    );
    if (this.marketPrice !== prev) this._netVer++;
    return this.marketPrice;
  }

  /**
   * Why `tradeMarket(team, action, amount)` would refuse, or null (#167). Read-only: it uses the last
   * computed price and changes nothing. `buy_alloy` spends `amount` credits; `sell_alloy` sells
   * `amount` alloy.
   */
  getTradeFailureReason(team: number, action: string, vtxOrAlloyAmount: number): CommandFailure | null {
    const ts = this.sim?.teams?.[team];
    if (!ts) return { code: 'REJECTED' };
    if (action !== 'buy_alloy' && action !== 'sell_alloy') return { code: 'UNKNOWN_TYPE' };
    if (!Number.isFinite(vtxOrAlloyAmount) || vtxOrAlloyAmount <= 0) return { code: 'INVALID_AMOUNT' };
    if (action === 'buy_alloy') {
      if (Math.min(vtxOrAlloyAmount, ts.credits || 0) < 1) {
        return { code: 'INSUFFICIENT_CREDITS', have: Math.floor(ts.credits || 0), need: 1 };
      }
      if ((ts.alloyStorageCap || 1000) - (ts.alloy || 0) <= 0) return { code: 'ALLOY_STORAGE_FULL' };
      return null;
    }
    if (Math.min(vtxOrAlloyAmount, ts.alloy || 0) <= 0) {
      return { code: 'INSUFFICIENT_ALLOY', have: Math.floor(ts.alloy || 0), need: 1 };
    }
    if ((ts.storageCap || 2000) - (ts.credits || 0) <= 0) return { code: 'CREDIT_STORAGE_FULL' };
    return null;
  }

  tradeMarket(
    team: number,
    action: string,
    vtxOrAlloyAmount: number
  ): false | { ok: true; action: string; creditsDelta: number; alloyDelta: number; marketPrice: number } {
    const ts = this.sim?.teams?.[team];
    if (!ts || !Number.isFinite(vtxOrAlloyAmount) || vtxOrAlloyAmount <= 0) return false;
    const price = this._recomputeMarketPrice(); // VTX per 100 Alloy

    if (action === 'buy_alloy') {
      const maxVtx = Math.min(vtxOrAlloyAmount, ts.credits || 0);
      if (maxVtx < 1) return false;
      const alloyCap = ts.alloyStorageCap || 1000;
      const room = Math.max(0, alloyCap - (ts.alloy || 0));
      if (room <= 0) return false;

      let boughtAlloy = (maxVtx / price) * 100;
      let spentVtx = maxVtx;
      if (boughtAlloy > room) {
        boughtAlloy = room;
        spentVtx = Math.round((boughtAlloy / 100) * price);
      }
      if (spentVtx <= 0 || boughtAlloy <= 0 || ts.credits < spentVtx) return false;

      ts.credits -= spentVtx;
      ts.alloy = (ts.alloy || 0) + boughtAlloy;
      this.marketDemand = clamp(this.marketDemand + Math.min(45, boughtAlloy * 0.15), -85, 85);
      this._recomputeMarketPrice();
      this._emitAudio('market_trade', { team, action, creditsDelta: -spentVtx, alloyDelta: boughtAlloy });
      return {
        ok: true,
        action,
        creditsDelta: -spentVtx,
        alloyDelta: Math.round(boughtAlloy * 10) / 10,
        marketPrice: this.marketPrice,
      };
    }

    if (action === 'sell_alloy') {
      const sellAlloy = Math.min(vtxOrAlloyAmount, ts.alloy || 0);
      if (sellAlloy <= 0) return false;
      const cap = ts.storageCap || 2000;
      const room = Math.max(0, cap - (ts.credits || 0));
      if (room <= 0) return false;

      let gainedVtx = Math.round((sellAlloy / 100) * price);
      let usedAlloy = sellAlloy;
      if (gainedVtx > room) {
        gainedVtx = room;
        usedAlloy = (gainedVtx / price) * 100;
      }
      if (gainedVtx <= 0 || usedAlloy <= 0) return false;

      ts.alloy = Math.max(0, (ts.alloy || 0) - usedAlloy);
      ts.credits += gainedVtx;
      this.marketDemand = clamp(this.marketDemand - Math.min(45, usedAlloy * 0.15), -85, 85);
      this._recomputeMarketPrice();
      this._emitAudio('market_trade', { team, action, creditsDelta: gainedVtx, alloyDelta: -usedAlloy });
      return {
        ok: true,
        action,
        creditsDelta: gainedVtx,
        alloyDelta: -Math.round(usedAlloy * 10) / 10,
        marketPrice: this.marketPrice,
      };
    }

    return false;
  }

  // -------------------------------------------------------------------------
  // 6. Branching Mid-Match Doctrines
  // -------------------------------------------------------------------------
  chooseDoctrine(
    team: number,
    doctrineId: string
  ): false | { ok: true; team: number; doctrineId: string; doctrine: DoctrineDef } {
    if (this.doctrines[team]) return false; // 1 permanent choice per match
    const canonicalId = (DOCTRINE_ALIASES as Record<string, string>)[doctrineId] || doctrineId;
    const doc = (DOCTRINES as Record<string, DoctrineDef>)[canonicalId];
    if (!doc) return false;

    const ts = this.sim?.teams?.[team];
    if (!ts) return false;
    if ((FACTIONS as Record<string, unknown>)[ts.faction] && doc.faction !== ts.faction) {
      // Only enforce faction lock if the faction actually has doctrines in DOCTRINES
      const hasFactionDoc = Object.values(DOCTRINES).some((d) => d.faction === ts.faction);
      if (hasFactionDoc) return false;
    }

    const buildings = this.sim?.buildings || [];
    const hasTechLab = buildings.some(
      (b) => b && b.team === team && b.type === 'tech' && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0
    );
    if (!hasTechLab) return false;

    this.doctrines[team] = doc.id;
    this._doctrineCache.delete(team);
    this._netVer++;
    if (typeof this.sim?._recalcUnitStats === 'function' && Array.isArray(this.sim?.units)) {
      for (let i = 0; i < this.sim.units.length; i++) {
        const u = this.sim.units[i];
        if (u && u.hp > 0 && u.team === team) {
          this.sim._recalcUnitStats(u);
        }
      }
    }
    this.sim?.recalculateEconomy?.();
    this._emitAudio('doctrine_chosen', { team, doctrineId: doc.id });
    this.sim?.pushAlert?.('doctrine', `DOCTRINE: ${doc.name.toUpperCase()}`, WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, team);
    return { ok: true, team, doctrineId: doc.id, doctrine: doc };
  }

  getDoctrineBonuses(team: number): StrategyDoctrineResult {
    const id = this.doctrines[team];
    const cached = this._doctrineCache.get(team);
    if (cached && cached.doctrineId === (id || null)) {
      return cached;
    }
    const doc = id ? (DOCTRINES as Record<string, DoctrineDef>)[id] : null;
    const res: StrategyDoctrineResult = !doc
      ? {
          doctrineId: null,
          branch: null,
          name: null,
          damageMult: 1.0,
          armorMult: 1.0,
          speedMult: 1.0,
          hpMult: 1.0,
          buildSpeedMult: 1.0,
          powerMult: 1.0,
          salvageMult: 1.0,
          shieldMult: 1.0,
          rangeMult: 1.0,
          regenMult: 1.0,
          costMult: 1.0,
          unitCostOnly: false,
          dropBunkerBaseline: false,
          wallWeldAura: false,
          rammingPlow: false,
          tankSlagPools: false,
          mobilePrismConduit: false,
          domeReflectPct: 0,
          fastCloak: false,
          mirageDecoy: false,
          voltaicImmune: false,
          twinMantis: false,
          deathSporelingsAll: false,
          shieldCap50Pct: false,
          combatShieldRegen: false,
          orbitalDropPods: false,
          eliteAntiHeavy: false,
          fastPackConvoy: false,
          spawnScrapTier1: false,
          nitroCharge: false,
          permanentVolatileWrecks: false,
          doubleRaidBounty: false,
        }
      : {
          doctrineId: doc.id,
          branch: doc.branch,
          name: doc.name,
          damageMult: doc.damageMult,
          armorMult: doc.armorMult,
          speedMult: doc.speedMult,
          hpMult: doc.hpMult,
          buildSpeedMult: doc.buildSpeedMult,
          powerMult: doc.powerMult,
          salvageMult: doc.salvageMult,
          shieldMult: doc.shieldMult,
          rangeMult: doc.rangeMult,
          regenMult: doc.regenMult,
          costMult: doc.costMult,
          unitCostOnly: Boolean(doc.unitCostOnly),
          dropBunkerBaseline: Boolean(doc.dropBunkerBaseline),
          wallWeldAura: Boolean(doc.wallWeldAura),
          rammingPlow: Boolean(doc.rammingPlow),
          tankSlagPools: Boolean(doc.tankSlagPools),
          mobilePrismConduit: Boolean(doc.mobilePrismConduit),
          domeReflectPct: doc.domeReflectPct ?? 0,
          fastCloak: Boolean(doc.fastCloak),
          mirageDecoy: Boolean(doc.mirageDecoy),
          voltaicImmune: Boolean(doc.voltaicImmune),
          twinMantis: Boolean(doc.twinMantis),
          deathSporelingsAll: Boolean(doc.deathSporelingsAll),
          shieldCap50Pct: Boolean(doc.shieldCap50Pct),
          combatShieldRegen: Boolean(doc.combatShieldRegen),
          orbitalDropPods: Boolean(doc.orbitalDropPods),
          eliteAntiHeavy: Boolean(doc.eliteAntiHeavy),
          fastPackConvoy: Boolean(doc.fastPackConvoy),
          spawnScrapTier1: Boolean(doc.spawnScrapTier1),
          nitroCharge: Boolean(doc.nitroCharge),
          permanentVolatileWrecks: Boolean(doc.permanentVolatileWrecks),
          doubleRaidBounty: Boolean(doc.doubleRaidBounty),
        };
    this._doctrineCache.set(team, res);
    return res;
  }

  // -------------------------------------------------------------------------
  // 7. Salvage Tow-Rig & Blueprint Buff
  // -------------------------------------------------------------------------
  towTarget(
    rigUnit: StrategyUnitLike | null | undefined,
    targetId: number | { id: number; kind?: string } | null | undefined
  ): false | { ok: true; rigId: number; targetKind: TowTargetKind; targetId: number } {
    if (!rigUnit || rigUnit.hp <= 0) return false;
    if (rigUnit.towingTargetId !== undefined && rigUnit.towingTargetId !== null) return false;

    const sim = this.sim;
    // The target is always looked up by a finite numeric id.
    const rawId: unknown = typeof targetId === 'object' && targetId ? targetId.id : targetId;
    if (typeof rawId !== 'number' || !Number.isFinite(rawId)) return false;

    // Search EMP-stunned enemy mechs/vehicles first
    let foundKind: TowTargetKind | null = null;
    let foundObj: StrategyUnitLike | StrategyWreckLike | StrategyHulkLike | null = null;

    // A `{ id, kind }` reference names the kind, since wreck, hulk and unit ids can collide.
    const kindHint = typeof targetId === 'object' && targetId ? targetId.kind : undefined;
    const units = sim?.units || [];
    const uMap = sim?.unitById as Map<number, StrategyUnitLike> | undefined;
    const targetUnit =
      kindHint === 'wreck' || kindHint === 'hulk'
        ? undefined
        : uMap
          ? uMap.get(rawId)
          : units.find((u) => u && u.id === rawId);
    if (
      targetUnit &&
      targetUnit.hp > 0 &&
      this._isEnemy(rigUnit.team, targetUnit.team) &&
      (targetUnit.empTimer || 0) > 0
    ) {
      foundKind = 'unit';
      foundObj = targetUnit;
    } else if (
      targetUnit &&
      targetUnit.hp > 0 &&
      rigUnit.type === 'towrig' &&
      sim?.teams?.[rigUnit.team]?.faction === 'rustborn' &&
      this._isEnemy(rigUnit.team, targetUnit.team) &&
      !targetUnit.flying &&
      !targetUnit.garrisonedIn &&
      targetUnit.category === 'vehicle'
    ) {
      const harpoonRes = this.harpoonTarget(rigUnit, targetUnit.id);
      if (harpoonRes) {
        return { ok: true, rigId: rigUnit.id, targetKind: 'unit', targetId: targetUnit.id };
      }
      return false;
    }

    if (!foundObj && kindHint !== 'unit' && kindHint !== 'hulk' && Array.isArray(sim?.wreckage)) {
      const w = sim.wreckage.find((item) => item && item.id === rawId);
      if (w) {
        foundKind = 'wreck';
        foundObj = w;
      }
    }

    if (!foundObj && kindHint !== 'unit' && kindHint !== 'wreck' && Array.isArray(sim?.disasters?.crashedHulks)) {
      const piece = hullField(sim, rawId);
      if (piece) {
        foundKind = 'hulk';
        foundObj = { id: rawId, x: piece.x, z: piece.z };
      }
    }

    if (!foundObj || !foundKind) return false;

    const fx = foundObj.x ?? (foundObj as StrategyHulkLike).wx ?? 0;
    const fz = foundObj.z ?? (foundObj as StrategyHulkLike).wz ?? 0;
    const rigDef = UNITS[rigUnit.type] as (typeof UNITS)[string] & { towRange?: number };
    const maxTowDist = rigDef?.towRange ?? 6.5;
    const dist = Math.hypot(fx - rigUnit.x, fz - rigUnit.z);
    if (dist > maxTowDist) {
      // Ground access may be at the far side of a collapsed or flooded tile.
      // A rig already beside the physical section can still latch directly.
      if (
        foundKind !== 'hulk' ||
        !sim?.disasters?.crashedHulks?.some((h) =>
          h.pieces?.some((p) => p.towId === rawId && Math.hypot(p.x - rigUnit.x, p.z - rigUnit.z) <= maxTowDist)
        )
      )
        return false;
    }

    let hullScrap: number | undefined;
    if (foundKind === 'hulk') {
      if (!sim) return false;
      const piece = hullField(sim, foundObj.id);
      if (!piece?.amount) return false;
      hullScrap = Math.min(HULL_LOAD, piece.amount);
      piece.amount -= hullScrap;
      debitHull(sim, piece, hullScrap);
    }
    rigUnit.towingTargetId = foundObj.id;
    rigUnit.towingTargetKind = foundKind;
    this.activeTows.push({
      rigId: rigUnit.id,
      team: rigUnit.team,
      targetKind: foundKind,
      ...(hullScrap != null ? { hullScrap } : {}),
      targetId: foundObj.id,
      x: fx,
      z: fz,
    });
    this._netVer++;
    this.towAuto.noteLatched(rigUnit.id);
    this._emitAudio('tow_hook', { team: rigUnit.team, x: fx, z: fz });
    this._emitPopup(popupText('popup.tow'), rigUnit.x, rigUnit.z, rigUnit.team, '#ffc14d');
    return { ok: true, rigId: rigUnit.id, targetKind: foundKind, targetId: foundObj.id };
  }

  /** Rustborn Tow-Rig live-vehicle harpoon: latches enemy ground/hover vehicle within 7.5 range (4.5s drag & -60% slow, 14s CD). */
  harpoonTarget(
    rigUnit: StrategyUnitLike | null | undefined,
    targetId: number | { id: number } | null | undefined
  ): false | { ok: true; rigId: number; targetId: number; duration: number; cooldown: number } {
    if (!rigUnit || rigUnit.hp <= 0 || rigUnit.type !== 'towrig') return false;
    if ((rigUnit.empTimer || 0) > 0) return false;
    if (rigUnit.towingTargetId !== undefined && rigUnit.towingTargetId !== null) return false;
    if (this.sim?.teams?.[rigUnit.team]?.faction !== 'rustborn') return false;
    if ((rigUnit.harpoonCooldown || 0) > 0) return false;

    const rawId: unknown = typeof targetId === 'object' && targetId ? targetId.id : targetId;
    if (typeof rawId !== 'number' || !Number.isFinite(rawId)) return false;

    const units = this.sim?.units || [];
    const uMap = this.sim?.unitById as Map<number, StrategyUnitLike> | undefined;
    const target = uMap ? uMap.get(rawId) : units.find((u) => u && u.id === rawId);
    if (!target || target.hp <= 0 || target.flying || target.garrisonedIn) return false;
    if (target.category !== 'vehicle') return false;
    if (!this._isEnemy(rigUnit.team, target.team)) return false;

    const dist = Math.hypot(target.x - rigUnit.x, target.z - rigUnit.z);
    if (dist > TOWRIG_HARPOON_RANGE) return false;

    target.harpoonedTimer = TOWRIG_HARPOON_DURATION;
    target.harpoonedById = rigUnit.id;
    rigUnit.harpoonCooldown = TOWRIG_HARPOON_COOLDOWN;
    this._netVer++;
    this._emitPopup(popupText('popup.harpooned'), target.x, target.z, rigUnit.team, '#ff8533');
    this._emitAudio('tow_harpoon', {
      team: rigUnit.team,
      rigId: rigUnit.id,
      targetId: target.id,
      x: target.x,
      z: target.z,
    });
    return {
      ok: true,
      rigId: rigUnit.id,
      targetId: target.id,
      duration: TOWRIG_HARPOON_DURATION,
      cooldown: TOWRIG_HARPOON_COOLDOWN,
    };
  }

  getHarpoonSpeedMult(unit: { harpoonedTimer?: number } | null | undefined): number {
    return unit && (unit.harpoonedTimer || 0) > 0 ? TOWRIG_HARPOON_SLOW_MULT : 1.0;
  }

  /** A player order reached these units; tow rigs among them leave auto-salvage until they sit idle. */
  noteManualTowOrder(unitIds: number | readonly number[]): void {
    this.towAuto.noteManualOrder(unitIds);
    this.ugvPatrol.noteManualOrder(unitIds);
  }

  /** A new unit set off for its factory's rally point; a UGV sent inside the base keeps patrolling. */
  noteRallyOrder(unitId: number): void {
    this.ugvPatrol.noteRallyOrder(unitId);
  }

  /** Sends a rig after a wreck, hulk or stunned enemy beyond tow range; false for AI teams or a bad target. */
  orderTowFetch(
    rigUnit: StrategyUnitLike | null | undefined,
    target: { id: number; kind?: TowAutoTargetKind | string } | null | undefined
  ): boolean {
    if (!rigUnit || !target || typeof target.id !== 'number') return false;
    return this.towAuto.orderFetch(rigUnit, target);
  }

  _updateTows(dt: number): void {
    const sim = this.sim;
    const units = sim?.units || [];
    const buildings = sim?.buildings || [];
    const uMap = sim?.unitById as Map<number, StrategyUnitLike> | undefined;

    for (let i = this.activeTows.length - 1; i >= 0; i--) {
      const tow = this.activeTows[i];
      this._netVer++;
      const rigCand = uMap ? uMap.get(tow.rigId) : units.find((u) => u && u.id === tow.rigId);
      const rig = rigCand && rigCand.hp > 0 ? rigCand : undefined;
      if (!rig) {
        if (tow.hullScrap) sim?._dropWreckageScrap?.(tow.x, tow.z, tow.hullScrap);
        this.activeTows.splice(i, 1);
        continue;
      }

      let towed: StrategyUnitLike | null = null;
      let targetObj: {
        id: number;
        x?: number;
        z?: number;
        y?: number;
        hp?: number;
        empTimer?: number;
        _deadHandled?: boolean;
      } | null = null;
      if (tow.targetKind === 'unit') {
        const tCand = uMap ? uMap.get(tow.targetId) : units.find((u) => u && u.id === tow.targetId);
        towed = tCand && tCand.hp > 0 ? tCand : null;
        targetObj = towed;
      } else if (tow.targetKind === 'wreck') {
        targetObj = (sim?.wreckage || []).find((w) => w && w.id === tow.targetId) || null;
      } else if (tow.targetKind === 'hulk' && tow.hullScrap) {
        // Only the extracted load follows the truck. Never write to the crash site here.
        targetObj = { id: tow.targetId };
      }
      const hitch = towPosition(rig);
      // The back of a turning rig can swing over the bank. Shorten the
      // tether on a tight turn and release it if a barrier cuts both paths.
      if (
        !targetObj ||
        (towed &&
          !towed.flying &&
          !displaceGroundUnit(sim, towed, hitch.x, hitch.z) &&
          !displaceGroundUnit(sim, towed, rig.x, rig.z))
      ) {
        rig.towingTargetId = null;
        rig.towingTargetKind = null;
        this.activeTows.splice(i, 1);
        continue;
      }
      if (tow.targetKind === 'wreck' || towed?.flying) {
        targetObj.x = hitch.x;
        targetObj.z = hitch.z;
        targetObj.y = getGroundY(sim, hitch.x, hitch.z);
      }
      tow.x = towed?.x ?? hitch.x;
      tow.z = towed?.z ?? hitch.z;
      if (tow.targetKind === 'unit') {
        targetObj.empTimer = Math.max(Number(targetObj.empTimer) || 0, 1.0);
      }

      // Check delivery to nearest friendly Refinery / Yard / Extractor
      let deliveredTo: StrategyBuildingLike | null = null;
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        if (!b || b.hp <= 0 || b.team !== rig.team || (b.buildProgress ?? 1.0) < 1.0) continue;
        if (b.type !== 'refinery' && b.type !== 'yard' && b.type !== 'extractor') continue;
        const halfW = (b.w || 2) * TILE_SIZE * 0.5;
        const halfH = (b.h || 2) * TILE_SIZE * 0.5;
        const edgeDist = Math.hypot(
          Math.max(0, Math.abs(rig.x - b.x) - halfW),
          Math.max(0, Math.abs(rig.z - b.z) - halfH)
        );
        if (edgeDist <= 3.5 || Math.hypot(rig.x - b.x, rig.z - b.z) <= 5.0) {
          deliveredTo = b;
          break;
        }
      }

      if (deliveredTo) {
        const doc = this.getDoctrineBonuses(rig.team);
        const facId = sim?.teams?.[rig.team]?.faction || '';
        const facObj = facId
          ? (FACTIONS as Record<string, { wreckRecoveryMult?: number; salvageMult?: number }>)[facId]
          : undefined;
        const factionSalvage = facObj?.wreckRecoveryMult ?? facObj?.salvageMult ?? (facId === 'rustborn' ? 1.25 : 1.0);
        const rigDef = UNITS[rig.type] as (typeof UNITS)[string] & { salvageBonus?: number };
        const rigBonus = 1 + (rigDef?.salvageBonus ?? 0);
        const baseScrap = tow.targetKind === 'unit' ? 100 : (tow.hullScrap ?? 60);
        const doomsdayMult = sim?.doomsday?.getEconomyYieldMult?.() ?? 1.0;
        const awardScrap = Math.round(baseScrap * doc.salvageMult * factionSalvage * rigBonus * doomsdayMult);

        if (typeof sim?.depositRawScrap === 'function') {
          const addedScrap = sim.depositRawScrap(rig.team, awardScrap, {
            silent: true,
            worldX: deliveredTo.x,
            worldZ: deliveredTo.z,
          });
          const overflow = Math.round(awardScrap - addedScrap);
          if (overflow >= 5 && typeof sim._dropWreckageScrap === 'function') {
            (sim._dropWreckageScrap as (wx: number, wz: number, amt: number) => void)(
              deliveredTo.x,
              deliveredTo.z,
              overflow
            );
          }
        } else if (typeof sim?.depositAlloy === 'function') {
          sim.depositAlloy(rig.team, awardScrap, { silent: true });
        } else if (sim?.teams?.[rig.team]) {
          const ts = sim.teams[rig.team];
          ts.alloy = Math.min(ts.alloyStorageCap || 1000, (ts.alloy || 0) + awardScrap);
        }
        (
          sim as { waveSurvival?: { onWreckageReclaimed?: (team: number, amount: number) => void } } | null | undefined
        )?.waveSurvival?.onWreckageReclaimed?.(rig.team, awardScrap);

        if (tow.targetKind === 'unit') {
          targetObj.hp = 0;
          targetObj._deadHandled = true;
        } else if (tow.targetKind === 'wreck' && Array.isArray(sim?.wreckage)) {
          const idx = sim.wreckage.indexOf(targetObj as StrategyWreckLike);
          if (idx >= 0) {
            sim.wreckage.splice(idx, 1);
            if (sim.wreckageVersion !== undefined) sim.wreckageVersion++;
            sim._recordNetEvent?.({ k: 'removeWreck', id: targetObj.id, x: targetObj.x, z: targetObj.z });
          }
        }

        this.blueprintBuffs[rig.team] = {
          timer: BLUEPRINT_BUFF_DURATION,
          damageMult: BLUEPRINT_DAMAGE_MULT,
        };
        this._netVer++;
        rig.towingTargetId = null;
        rig.towingTargetKind = null;
        this.activeTows.splice(i, 1);
        this._emitPopup(
          popupText('popup.blueprint', { amount: awardScrap }),
          deliveredTo.x,
          deliveredTo.z,
          rig.team,
          '#ffd94a'
        );
        this._emitAudio('salvage_scrapped', { team: rig.team, alloy: awardScrap, x: deliveredTo.x, z: deliveredTo.z });
      }
    }

    // Tick live-harpoon cooldowns & drag/slow timers + Rustborn auto-harpoon acquisition
    const maxBreakDist = TOWRIG_HARPOON_RANGE * 1.5;
    const harpoonRangeSq = TOWRIG_HARPOON_RANGE * TOWRIG_HARPOON_RANGE;
    for (let ui = 0; ui < units.length; ui++) {
      const u = units[ui];
      if (!u || u.hp <= 0) continue;
      if ((u.harpoonCooldown || 0) > 0) {
        u.harpoonCooldown = Math.max(0, (u.harpoonCooldown || 0) - dt);
      }
      if ((u.harpoonedTimer || 0) > 0) {
        u.harpoonedTimer = Math.max(0, (u.harpoonedTimer || 0) - dt);
        const rigId = u.harpoonedById;
        const rig =
          typeof rigId === 'number'
            ? uMap
              ? uMap.get(rigId)
              : units.find((cand) => cand && cand.id === rigId)
            : undefined;
        if (!rig || rig.hp <= 0 || u.harpoonedTimer <= 0 || u.garrisonedIn || u.flying) {
          u.harpoonedTimer = 0;
          u.harpoonedById = null;
        } else {
          const dx = rig.x - u.x;
          const dz = rig.z - u.z;
          const dist = Math.hypot(dx, dz);
          if (dist > maxBreakDist) {
            u.harpoonedTimer = 0;
            u.harpoonedById = null;
          } else if (dist > 2.5) {
            const pull = Math.min(dist - 2.5, 1.8 * dt);
            const nx = clamp(u.x + (dx / dist) * pull, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
            const nz = clamp(u.z + (dz / dist) * pull, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
            displaceGroundUnit(sim, u, nx, nz);
          }
        }
      }
    }

    // Idle Tow-Rigs field-repair nearby allied non-flying vehicles (and Rustborn Tow-Rigs harpoon live enemy vehicles)
    for (let ui = 0; ui < units.length; ui++) {
      const rig = units[ui];
      if (!rig || rig.type !== 'towrig' || rig.hp <= 0 || (rig.empTimer || 0) > 0) continue;
      if (rig.towingTargetId !== undefined && rig.towingTargetId !== null) continue;
      if (sim?.teams?.[rig.team]?.faction === 'rustborn' && (rig.harpoonCooldown || 0) <= 0) {
        let bestFoe: StrategyUnitLike | null = null;
        let bestFoeDistSq = harpoonRangeSq;
        for (let ej = 0; ej < units.length; ej++) {
          const foe = units[ej];
          if (!foe || foe.hp <= 0 || foe.flying || foe.garrisonedIn || foe.category !== 'vehicle') continue;
          if ((foe.harpoonedTimer || 0) > 0) continue;
          if (!this._isEnemy(rig.team, foe.team)) continue;
          const dSq = (foe.x - rig.x) ** 2 + (foe.z - rig.z) ** 2;
          if (dSq <= bestFoeDistSq) {
            bestFoeDistSq = dSq;
            bestFoe = foe;
          }
        }
        if (bestFoe) {
          this.harpoonTarget(rig, bestFoe.id);
        }
      }
      const rigDef = UNITS[rig.type] as (typeof UNITS)[string] & { repairRate?: number; towRange?: number };
      const repairRate = rigDef?.repairRate ?? 0;
      const repairRange = rigDef?.towRange ?? 6.5;
      if (repairRate <= 0 || (sim?.teams?.[rig.team]?.alloy ?? 0) <= 0) continue;
      let bestAlly: StrategyUnitLike | null = null;
      let bestDistSq = repairRange * repairRange;
      for (let aj = 0; aj < units.length; aj++) {
        const other = units[aj];
        if (
          !other ||
          other.id === rig.id ||
          other.hp <= 0 ||
          typeof other.maxHp !== 'number' ||
          other.hp >= other.maxHp
        )
          continue;
        if (other.flying || other.garrisonedIn || other.category !== 'vehicle') continue;
        if (!this._isAlly(rig.team, other.team)) continue;
        const dSq = (other.x - rig.x) ** 2 + (other.z - rig.z) ** 2;
        if (dSq <= bestDistSq) {
          bestDistSq = dSq;
          bestAlly = other;
        }
      }
      if (bestAlly && typeof bestAlly.maxHp === 'number') {
        const requested = Math.min(bestAlly.maxHp - bestAlly.hp, repairRate * dt);
        bestAlly.hp += spendRepairAlloy(sim, rig.team, requested, REPAIR_CONFIG.fieldAlloyPerHp, dt);
      }
    }

    // Decay blueprint buffs
    for (const teamKey in this.blueprintBuffs) {
      const buff = this.blueprintBuffs[teamKey];
      if (!buff) continue;
      buff.timer = Math.max(0, buff.timer - dt);
      this._netVer++;
      if (buff.timer <= 0) {
        delete this.blueprintBuffs[teamKey];
      }
    }
  }

  getBlueprintBuff(team: number): BlueprintBuff {
    const b = this.blueprintBuffs[team];
    const active = Boolean(b && b.timer > 0);
    let slot = this._blueprintCache.get(team);
    if (!slot) {
      slot = { active: false, timer: 0, damageMult: 1.0 };
      this._blueprintCache.set(team, slot);
    }
    if (!active) {
      slot.active = false;
      slot.timer = 0;
      slot.damageMult = 1.0;
    } else {
      slot.active = true;
      slot.timer = b!.timer;
      slot.damageMult = b!.damageMult || BLUEPRINT_DAMAGE_MULT;
    }
    return slot;
  }

  _syncActiveLeviathans(units: StrategyUnitLike[], tick: number, len: number): void {
    this._levSyncTick = tick;
    this._levSyncLen = len;
    this._activeLeviathans.length = 0;
    for (let i = 0; i < len; i++) {
      const u = units[i];
      if (u && !u.isDecoy && (u.type === 'leviathan' || u.isLeviathan)) {
        this._activeLeviathans.push(u);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 8. Tier-4 Mobile Command Leviathan Aura
  // -------------------------------------------------------------------------
  getLeviathanAura(
    unit:
      | (Pick<UnitState, 'team' | 'x' | 'z' | 'hp'> & {
          kind?: string;
          type?: string;
          isLeviathan?: boolean;
          garrisonedIn?: unknown;
        })
      | null
      | undefined
  ): LeviathanAuraBonuses {
    if (
      !unit ||
      unit.hp <= 0 ||
      unit.type === 'leviathan' ||
      unit.isLeviathan ||
      unit.garrisonedIn ||
      (unit.kind && !['unit', 'repair_drone', 'unit_repair_drone'].includes(unit.kind))
    ) {
      return { active: false, damageMult: 1.0, armorMult: 1.0, sourceId: null };
    }
    const units = this.sim?.units || [];
    const tick = (this.sim?.tick as number | undefined) ?? -1;
    if (this._levSyncTick !== tick || this._levSyncLen !== units.length) {
      this._syncActiveLeviathans(units, tick, units.length);
    }
    const levs = this._activeLeviathans;
    if (levs.length === 0) {
      return { active: false, damageMult: 1.0, armorMult: 1.0, sourceId: null };
    }
    let best = LEVIATHAN_AURA_RADIUS ** 2;
    let sourceId: number | null = null;
    for (let i = 0; i < levs.length; i++) {
      const cand = levs[i];
      if (!cand || cand.hp <= 0 || cand.garrisonedIn || (cand.empTimer || 0) > 0) continue;
      if (!this._isAlly(cand.team, unit.team)) continue;
      const dx = cand.x - unit.x;
      const dz = cand.z - unit.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best || (d2 === best && (sourceId == null || cand.id < sourceId))) {
        best = d2;
        sourceId = cand.id;
      }
    }
    if (sourceId != null)
      return { active: true, damageMult: LEVIATHAN_DAMAGE_MULT, armorMult: LEVIATHAN_ARMOR_MULT, sourceId };
    return { active: false, damageMult: 1.0, armorMult: 1.0, sourceId: null };
  }

  // -------------------------------------------------------------------------
  // 9. Compound Lockdowns & Factory Sabotage
  // -------------------------------------------------------------------------
  private _resolveBuilding(buildingId: number | StrategyBuildingLike): StrategyBuildingLike | undefined {
    if (typeof buildingId === 'object') return buildingId;
    const bMap = this.sim?.buildingById as Map<number, StrategyBuildingLike> | undefined;
    if (bMap) return bMap.get(buildingId);
    const buildings = this.sim?.buildings || [];
    return buildings.find((item) => item && item.id === buildingId);
  }

  triggerLockdown(
    team: number,
    buildingId: number | StrategyBuildingLike
  ): false | { ok: true; buildingId: number; timer: number; armorDR: number } {
    const b = this._resolveBuilding(buildingId);
    if (!b || b.hp <= 0 || b.team !== team || (b.buildProgress ?? 1.0) < 1.0) return false;

    const existing = this.lockdowns[b.id];
    if (existing && (existing.timer > 0 || existing.cooldown > 0)) return false;

    this.lockdowns[b.id] = {
      team,
      timer: LOCKDOWN_DURATION,
      cooldown: LOCKDOWN_DURATION + LOCKDOWN_COOLDOWN,
      dr: LOCKDOWN_DR,
    };
    this._netVer++;
    b.lockedDown = true;
    b.lockdownTimer = LOCKDOWN_DURATION;
    b.lockdownArmorMult = 1.0 / (1.0 - LOCKDOWN_DR);

    this._emitPopup(popupText('popup.lockdown'), b.x, b.z, team, '#78c8ff');
    this._emitAudio('building_lockdown', { team, buildingId: b.id, x: b.x, z: b.z });
    return { ok: true, buildingId: b.id, timer: LOCKDOWN_DURATION, armorDR: LOCKDOWN_DR };
  }

  isBuildingLockedDown(buildingOrId: number | StrategyBuildingLike | null | undefined): boolean {
    const id = typeof buildingOrId === 'object' ? buildingOrId?.id : buildingOrId;
    if (id === undefined || id === null) return false;
    const ld = this.lockdowns[id];
    return Boolean(ld && ld.timer > 0);
  }

  sabotageFactory(
    sapper: StrategyUnitLike | null | undefined,
    enemyFactory: StrategyBuildingLike | null | undefined
  ): false | { ok: true; buildingId: number; sabotageTimer: number; leakedCredits: number } {
    if (!sapper || sapper.hp <= 0 || !enemyFactory || enemyFactory.hp <= 0) return false;
    if (!this._isEnemy(sapper.team, enemyFactory.team)) return false;
    if (!SABOTAGE_TARGETS.has(enemyFactory.type) && !enemyFactory.trains) return false;
    if ((this.sapperCooldowns[sapper.id] || 0) > 0) return false;

    const halfW = (enemyFactory.w || 2) * TILE_SIZE * 0.5;
    const halfH = (enemyFactory.h || 2) * TILE_SIZE * 0.5;
    const edgeDist = Math.hypot(
      Math.max(0, Math.abs(sapper.x - enemyFactory.x) - halfW),
      Math.max(0, Math.abs(sapper.z - enemyFactory.z) - halfH)
    );
    if (edgeDist > 3.5 && Math.hypot(sapper.x - enemyFactory.x, sapper.z - enemyFactory.z) > 5.5) {
      return false;
    }

    this.sabotages[enemyFactory.id] = {
      team: enemyFactory.team,
      byTeam: sapper.team,
      timer: SABOTAGE_DURATION,
    };
    this.sapperCooldowns[sapper.id] = SABOTAGE_COOLDOWN;
    this._netVer++;
    enemyFactory.sabotaged = true;
    enemyFactory.sabotageTimer = SABOTAGE_DURATION;

    // Stall victim team queue timers if present
    const victimTs = this.sim?.teams?.[enemyFactory.team];
    let leakedCredits = 0;
    if (victimTs) {
      const leakAmt = Math.min(victimTs.credits || 0, Math.max(75, Math.round((victimTs.credits || 0) * 0.12)));
      if (leakAmt > 0) {
        victimTs.credits -= leakAmt;
        leakedCredits = leakAmt;
        if (typeof this.sim?.depositCredits === 'function') {
          this.sim.depositCredits(sapper.team, leakAmt, enemyFactory.x, enemyFactory.z);
        } else if (this.sim?.teams?.[sapper.team]) {
          const attackerTs = this.sim.teams[sapper.team];
          attackerTs.credits = Math.min(attackerTs.storageCap || 2000, attackerTs.credits + leakAmt);
        }
      }
    }

    this._emitPopup(
      popupText('popup.sabotage', { amount: leakedCredits }),
      enemyFactory.x,
      enemyFactory.z,
      sapper.team,
      '#ff9f43'
    );
    this._emitAudio('factory_sabotaged', {
      team: sapper.team,
      victimTeam: enemyFactory.team,
      buildingId: enemyFactory.id,
    });
    return {
      ok: true,
      buildingId: enemyFactory.id,
      sabotageTimer: SABOTAGE_DURATION,
      leakedCredits,
    };
  }

  isBuildingSabotaged(buildingOrId: number | StrategyBuildingLike | null | undefined): boolean {
    const id = typeof buildingOrId === 'object' ? buildingOrId?.id : buildingOrId;
    if (id === undefined || id === null) return false;
    const sab = this.sabotages[id];
    return Boolean(sab && sab.timer > 0);
  }

  // -------------------------------------------------------------------------
  // 10. 3-Stage Wonders
  // -------------------------------------------------------------------------
  advanceWonder(
    team: number,
    buildingId: number | StrategyBuildingLike
  ): false | { ok: true; buildingId: number; stage: number; ascendanceActive: boolean } {
    const campaignWonderAllowed = Boolean((this.sim as { campaignRuntime?: unknown } | null)?.campaignRuntime);
    if (this.sim?.mutators?.wonders === false && !campaignWonderAllowed) return false;
    const b = this._resolveBuilding(buildingId);
    if (!b || b.type !== 'wonder' || b.hp <= 0 || b.team !== team) return false;
    if ((b.buildProgress ?? 1.0) < 1.0) return false;

    const currentStage = this.wonderStages[b.id] ?? b.wonderStage ?? 1;
    if (currentStage >= 3) {
      // Ensure countdown is active if already stage 3
      this._activateWonderVictory(team, b);
      return { ok: true, buildingId: b.id, stage: 3, ascendanceActive: true };
    }

    const { vtx: vtxCost, alloy: alloyCost } = getWonderStageCost(this.sim, team);
    const ts = this.sim?.teams?.[team];
    if (!ts || (ts.credits ?? 0) < vtxCost || (ts.alloy ?? 0) < alloyCost) {
      return false;
    }
    ts.credits -= vtxCost;
    ts.alloy = (ts.alloy ?? 0) - alloyCost;

    const nextStage = currentStage + 1;
    this.wonderStages[b.id] = nextStage;
    b.wonderStage = nextStage;
    this._netVer++;

    const fac = this.sim?.teams?.[team]?.faction || 'ironbloom';
    const wonderShort = getDefShort(BUILDINGS.wonder, fac).toUpperCase();
    const wonderName = getDefName(BUILDINGS.wonder, fac).toUpperCase();
    this._emitPopup(
      popupText('popup.wonder', { name: wonderShort, stage: nextStage, buildingId: 'wonder', faction: fac }),
      b.x,
      b.z,
      team,
      '#ffe866'
    );
    this._emitAudio('wonder_stage', { team, buildingId: b.id, stage: nextStage, x: b.x, z: b.z });
    (
      this.sim?.doomsday as
        | { onWonderStageAdvanced?: (team: number, b: StrategyBuildingLike, stage: number) => void }
        | null
        | undefined
    )?.onWonderStageAdvanced?.(team, b, nextStage);

    if (nextStage >= 3) {
      this._activateWonderVictory(team, b, wonderName, wonderShort);
    }

    return {
      ok: true,
      buildingId: b.id,
      stage: nextStage,
      ascendanceActive: nextStage >= 3,
    };
  }

  getWonderBonuses(team: number): {
    stage: number;
    active: boolean;
    damageMult: number;
    prodSpeedMult: number;
  } {
    const buildings = this.sim?.buildings || [];
    let bestStage = 0;
    let stage3Online = false;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.type !== 'wonder' || b.team !== team || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      const st = this.wonderStages[b.id] ?? b.wonderStage ?? 1;
      if (st > bestStage) bestStage = st;
      if (st >= 3 && !b.poweredOff && (b.empTimer || 0) <= 1.5) {
        stage3Online = true;
      }
    }
    return {
      stage: bestStage,
      active: stage3Online,
      damageMult: stage3Online ? 1.1 : 1.0,
      prodSpeedMult: stage3Online ? 1.1 : 1.0,
    };
  }

  _getWonderVictoryDuration(): number {
    if (this.sim?.gameMode === 'superweapon_race') {
      const custom = this.sim?.superweaponConfig?.wonderCountdownSec;
      if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) {
        return custom;
      }
      return 150.0;
    }
    return WONDER_ASCENDANCE_DURATION;
  }

  _activateWonderVictory(
    team: number,
    building: StrategyBuildingLike,
    wonderName = 'WONDER',
    wonderShort = 'WONDER'
  ): void {
    if (
      this.sim?.mutators?.wonders === false ||
      (this.sim?.gameMode === 'siege_protocol' && this.sim?.siegeConfig?.variant === 'endless') ||
      this.sim?.gameMode === 'monolith_siege'
    ) {
      return;
    }
    const alliance = this.sim?._getAlliance?.(team) ?? this.sim?.teams?.[team]?.allianceTeam ?? team;
    const dur = this._getWonderVictoryDuration();
    if (!this.wonderVictory.active || this.wonderVictory.buildingId !== building.id) {
      this.wonderVictory.active = true;
      this.wonderVictory.team = team;
      this.wonderVictory.alliance = alliance;
      this.wonderVictory.buildingId = building.id;
      this.wonderVictory.duration = dur;
      this.wonderVictory.timeLeft = dur;
      this._netVer++;
      this.sim?.pushAlert?.('wonder', `${wonderName} ASCENDANCE COUNTDOWN INITIATED!`, building.x, building.z, team);
      this.sim?.pushAlertPing?.(
        'wonder',
        building.x,
        building.z,
        `STAGE-3 ${wonderShort} ASCENDANCE`,
        'wonder_ascendance'
      );
      (this.sim as { _updateFog?: () => void } | null)?._updateFog?.();
    }
  }

  _updateWonders(dt: number): void {
    const buildings = this.sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.type !== 'wonder' || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (this.wonderStages[b.id] === undefined) {
        this.wonderStages[b.id] = b.wonderStage ?? 1;
        b.wonderStage = this.wonderStages[b.id];
        this._netVer++;
      }
    }

    if (
      !this.wonderVictory.active ||
      this.sim?.gameOver ||
      (this.sim?.gameMode === 'siege_protocol' && this.sim?.siegeConfig?.variant === 'endless') ||
      this.sim?.gameMode === 'monolith_siege'
    ) {
      return;
    }

    const wonderBld = buildings.find(
      (b) => b && b.id === this.wonderVictory.buildingId && b.hp > 0 && b.team === this.wonderVictory.team
    );
    if (!wonderBld) {
      const dur = this._getWonderVictoryDuration();
      this.wonderVictory.active = false;
      this.wonderVictory.team = -1;
      this.wonderVictory.alliance = -1;
      this.wonderVictory.buildingId = null;
      this.wonderVictory.duration = dur;
      this.wonderVictory.timeLeft = dur;
      this._netVer++;
      return;
    }

    this.wonderVictory.timeLeft = Math.max(0, this.wonderVictory.timeLeft - dt);
    this._netVer++;
    if (this.wonderVictory.timeLeft <= 0 && this.sim) {
      const lt = this.sim.localTeam ?? 0;
      this.sim.gameOver = true;
      this.sim.victoryReason = 'wonder_ascendance';
      this.sim.winningTeam = this.wonderVictory.team;
      this.sim.winningAlliance = this.wonderVictory.alliance;
      if (this.sim.isAllyTeam?.(lt, this.wonderVictory.team)) {
        this.sim.winner = lt;
      } else if ((this.sim.teams?.length || 2) === 2) {
        this.sim.winner = this.wonderVictory.team;
      } else {
        this.sim.winner = this.wonderVictory.alliance;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 11. 3P–6P Live Diplomacy & Public Bounties
  // -------------------------------------------------------------------------
  getDiplomacy(teamA: number, teamB: number): DiplomacyStance {
    if (teamA === teamB) return 'ally';
    const entry = this.diplomacy[pairKey(teamA, teamB)];
    if (entry) return entry.stance;
    return this._isAlly(teamA, teamB) ? 'ally' : 'war';
  }

  setDiplomacy(
    team: number,
    targetTeam: number,
    stance: string,
    opts: { force?: boolean } = {}
  ): false | { ok: true; team: number; targetTeam: number; stance: DiplomacyStance; cooldown: number } {
    if (!canUseDiplomacy(this.sim, team, targetTeam)) return false;
    const normStance = stance === 'truce' ? 'ceasefire' : stance;
    if (normStance !== 'war' && normStance !== 'ceasefire' && normStance !== 'ally') return false;
    const teams = this.sim?.teams;
    if (teams && (!teams[team] || !teams[targetTeam])) return false;

    const key = pairKey(team, targetTeam);
    const entry = this.diplomacy[key] || { stance: 'war', cooldown: 0 };
    if (!opts.force && entry.cooldown > 0 && entry.stance !== normStance) {
      return false;
    }

    entry.stance = normStance;
    entry.cooldown = opts.force ? 0 : DIPLOMACY_COOLDOWN;
    this.diplomacy[key] = entry;
    this._netVer++;

    // `allianceTeam` stays the lobby record: the stance map alone drives isAllyTeam / isEnemyTeam,
    // so a human-to-human change never moves either team's relationship with an AI teammate.
    this.sim?._rebuildDiplomacyMatrices?.();

    const faction = this.sim?.teams?.[team]?.faction;
    const targetFaction = this.sim?.teams?.[targetTeam]?.faction;
    this._emitAudio('diplomacy_changed', {
      team,
      targetTeam,
      stance: normStance,
      ...(faction ? { faction } : {}),
      ...(targetFaction ? { targetFaction } : {}),
    });
    return { ok: true, team, targetTeam, stance: normStance, cooldown: entry.cooldown };
  }

  /**
   * Puts every pair that involves a non-human team back to its lobby stance (same `allianceTeam`:
   * ally, otherwise war). Runs when a human team is handed to the AI and when a save is restored, so
   * a truce or alliance made with a human, or one an AI made in an older build, cannot outlive it.
   */
  resetAiStances(): boolean {
    const teams = this.sim?.teams;
    if (!teams) return false;
    let changed = false;
    for (let a = 0; a < teams.length; a++) {
      for (let b = a + 1; b < teams.length; b++) {
        const ta = teams[a];
        const tb = teams[b];
        if (!ta || !tb || (ta.isHuman && tb.isHuman)) continue;
        const allied =
          ta.allianceTeam !== undefined && tb.allianceTeam !== undefined && ta.allianceTeam === tb.allianceTeam;
        const lobby: DiplomacyStance = allied ? 'ally' : 'war';
        const key = pairKey(a, b);
        const entry = this.diplomacy[key];
        if (entry && entry.stance === lobby && entry.cooldown === 0) continue;
        this.diplomacy[key] = { stance: lobby, cooldown: 0 };
        changed = true;
      }
    }
    if (changed) {
      this._netVer++;
      this.sim?._rebuildDiplomacyMatrices?.();
    }
    return changed;
  }

  postBounty(
    team: number,
    targetTeam: number,
    vtxAmount: number
  ): false | { ok: true; targetTeam: number; amount: number; totalBounty: number } {
    if (!canUseDiplomacy(this.sim, team, targetTeam)) return false;
    if (!Number.isFinite(vtxAmount) || vtxAmount <= 0) return false;
    const teams = this.sim?.teams;
    const poster = teams?.[team];
    const target = teams?.[targetTeam];
    if (!poster || !target || poster.credits < vtxAmount) return false;

    const amt = Math.round(vtxAmount);
    poster.credits -= amt;

    if (!this.bounties[targetTeam]) {
      this.bounties[targetTeam] = { total: 0, contributors: {} };
    }
    this.bounties[targetTeam].total += amt;
    this.bounties[targetTeam].contributors[team] = (this.bounties[targetTeam].contributors[team] || 0) + amt;
    this._netVer++;

    const faction = this.sim?.teams?.[team]?.faction;
    const targetFaction = this.sim?.teams?.[targetTeam]?.faction;
    this._emitAudio('bounty_posted', {
      team,
      targetTeam,
      amount: amt,
      ...(faction ? { faction } : {}),
      ...(targetFaction ? { targetFaction } : {}),
    });
    this.sim?.pushAlert?.(
      'bounty',
      `BOUNTY $${amt} ON TEAM ${targetTeam + 1}`,
      WORLD_SIZE * 0.5,
      WORLD_SIZE * 0.5,
      team
    );
    return { ok: true, targetTeam, amount: amt, totalBounty: this.bounties[targetTeam].total };
  }

  awardBounty(targetTeam: number, killerTeam: number): number {
    const pool = this.bounties[targetTeam];
    if (!pool || pool.total <= 0) return 0;
    if (killerTeam === undefined || killerTeam === null || killerTeam < 0 || killerTeam === targetTeam) return 0;

    const payout = pool.total;
    delete this.bounties[targetTeam];
    this._netVer++;

    if (typeof this.sim?.depositCredits === 'function') {
      this.sim.depositCredits(killerTeam, payout, WORLD_SIZE * 0.5, WORLD_SIZE * 0.5);
    } else if (this.sim?.teams?.[killerTeam]) {
      const ts = this.sim.teams[killerTeam];
      ts.credits = Math.min(ts.storageCap || 2000, ts.credits + payout);
    }
    this._emitAudio('bounty_claimed', { killerTeam, targetTeam, payout });
    return payout;
  }

  _checkBounties(): void {
    const sim = this.sim;
    if (!sim) return;
    const units = sim.units || [];
    const buildings = sim.buildings || [];

    for (const targetKey in this.bounties) {
      const targetTeam = Number(targetKey);
      const pool = this.bounties[targetTeam];
      if (!pool || pool.total <= 0) continue;

      const ts = sim.teams?.[targetTeam];
      const hasCommandAssets =
        buildings.some((b) => b && b.team === targetTeam && b.hp > 0 && (b.type === 'yard' || b.type === 'wonder')) ||
        units.some(
          (u) => u && u.team === targetTeam && u.hp > 0 && (u.type === 'leviathan' || u.isLeviathan || u.type === 'mcv')
        );

      if (ts?.defeated || !hasCommandAssets) {
        // Award to team with highest kills against enemy or last recorded killer
        let killerTeam = -1;
        let bestKills = -1;
        const stats = sim.stats || [];
        for (let t = 0; t < (sim.teams?.length || 0); t++) {
          if (t === targetTeam || !this._isEnemy(t, targetTeam)) continue;
          const k = stats[t]?.kills || 0;
          if (k > bestKills) {
            bestKills = k;
            killerTeam = t;
          }
        }
        if (killerTeam >= 0) {
          this.awardBounty(targetTeam, killerTeam);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Main Tick, HUD & Serialization
  // -------------------------------------------------------------------------
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.marketTime += dt;
    // Mean-revert supply/demand pressure gradually
    if (this.marketDemand !== 0) {
      const decay = Math.min(Math.abs(this.marketDemand), dt * 0.6);
      this.marketDemand -= Math.sign(this.marketDemand) * decay;
    }
    this._recomputeMarketPrice();

    // Update Directives
    let dirty = false;
    for (const teamKey in this.directives) {
      const d = this.directives[teamKey];
      if (!d) continue;
      if (d.activeTimer > 0) {
        d.activeTimer = Math.max(0, d.activeTimer - dt);
        dirty = true;
        if (d.activeTimer <= 0) {
          d.activeId = null;
          this.sim?.recalculateEconomy?.();
        }
      }
      if (d.cooldownTimer > 0) {
        d.cooldownTimer = Math.max(0, d.cooldownTimer - dt);
        dirty = true;
      }
    }

    // Update Lockdowns & Sabotages without allocating per-tick Map when empty
    const bMap = this.sim?.buildingById as Map<number, StrategyBuildingLike> | undefined;
    const getBld = (id: number): StrategyBuildingLike | undefined => {
      if (bMap) return bMap.get(id);
      const buildings = this.sim?.buildings || [];
      for (let i = 0; i < buildings.length; i++) {
        if (buildings[i]?.id === id) return buildings[i];
      }
      return undefined;
    };

    for (const bIdKey in this.lockdowns) {
      const ld = this.lockdowns[bIdKey];
      if (!ld) continue;
      if (ld.timer > 0 || ld.cooldown > 0) dirty = true;
      ld.timer = Math.max(0, ld.timer - dt);
      ld.cooldown = Math.max(0, ld.cooldown - dt);
      const b = getBld(Number(bIdKey));
      if (b) {
        b.lockedDown = ld.timer > 0;
        b.lockdownTimer = ld.timer;
        b.lockdownArmorMult = ld.timer > 0 ? 1.0 / (1.0 - ld.dr) : 1.0;
      }
      if (ld.cooldown <= 0 && ld.timer <= 0) {
        delete this.lockdowns[bIdKey];
        dirty = true;
      }
    }

    // Update Sabotages & Sapper Cooldowns
    for (const bIdKey in this.sabotages) {
      const sab = this.sabotages[bIdKey];
      if (!sab) continue;
      if (sab.timer > 0) dirty = true;
      sab.timer = Math.max(0, sab.timer - dt);
      const b = getBld(Number(bIdKey));
      if (b) {
        b.sabotaged = sab.timer > 0;
        b.sabotageTimer = sab.timer;
      }
      if (sab.timer <= 0) {
        delete this.sabotages[bIdKey];
        dirty = true;
      }
    }
    for (const uIdKey in this.sapperCooldowns) {
      this.sapperCooldowns[uIdKey] = Math.max(0, this.sapperCooldowns[uIdKey] - dt);
      if (this.sapperCooldowns[uIdKey] <= 0) delete this.sapperCooldowns[uIdKey];
    }

    // Update Diplomacy Cooldowns
    for (const k in this.diplomacy) {
      const entry = this.diplomacy[k];
      if (entry && entry.cooldown > 0) {
        entry.cooldown = Math.max(0, entry.cooldown - dt);
        dirty = true;
      }
    }
    if (dirty) this._netVer++;

    this._syncFurnaceStacks();
    this._updateLogisticsDrones(dt);
    this._syncShieldDomes(dt);
    this.towAuto.update(dt);
    this._updateTows(dt);
    this.ugvPatrol.update(dt);
    this._updateWonders(dt);
    this._checkBounties();
  }

  getHudSummary(team: number = this.sim?.localTeam ?? 0) {
    const dir = this.getDirectiveBonuses(team);
    const doc = this.getDoctrineBonuses(team);
    const bp = this.getBlueprintBuff(team);

    const domes: Array<{ buildingId: number; shieldHp: number; maxShieldHp: number }> = [];
    for (const d of this.shieldDomes.values()) {
      if (d.team === team) {
        domes.push({
          buildingId: d.buildingId,
          shieldHp: Math.round(d.shieldHp),
          maxShieldHp: d.maxShieldHp,
        });
      }
    }

    return {
      marketPrice: this.marketPrice,
      directive: dir,
      unlockedDirectives: this.getUnlockedDirectives(team),
      doctrine: doc,
      blueprintBuff: bp,
      logisticsDronesCount: this.logisticsDrones.filter((d) => d.team === team).length,
      logisticsBoost: this.getLogisticsBoost(team),
      shieldDomes: domes,
      wonderVictory: { ...this.wonderVictory },
      bounties: Object.fromEntries(Object.entries(this.bounties).map(([t, v]) => [t, v.total])),
      diplomacy: Object.fromEntries(
        Object.entries(this.diplomacy).map(([k, v]) => [
          k,
          { stance: v.stance, cooldown: Math.round(v.cooldown * 10) / 10 },
        ])
      ),
    };
  }

  serialize(): Required<StrategySerializedState> {
    return {
      nextDroneId: this._nextDroneId,
      logisticsDrones: this.logisticsDrones.map((d) => ({ ...d })),
      shieldDomes: Array.from(this.shieldDomes.values()).map((d) => ({ ...d })),
      directives: JSON.parse(JSON.stringify(this.directives)) as Record<string, DirectiveTeamState>,
      doctrines: { ...this.doctrines },
      blueprintBuffs: JSON.parse(JSON.stringify(this.blueprintBuffs)) as Record<
        string,
        { timer: number; damageMult: number }
      >,
      activeTows: this.activeTows.map((t) => ({ ...t })),
      towAuto: this.towAuto.serialize(),
      towAutoFailed: this.towAuto.serializeFailed(),
      towAutoHot: this.towAuto.serializeHotZones(),
      ugvPatrol: this.ugvPatrol.serialize(),
      lockdowns: JSON.parse(JSON.stringify(this.lockdowns)) as Record<string, LockdownState>,
      sabotages: JSON.parse(JSON.stringify(this.sabotages)) as Record<string, SabotageState>,
      sapperCooldowns: { ...this.sapperCooldowns },
      wonderStages: { ...this.wonderStages },
      wonderVictory: { ...this.wonderVictory },
      marketPrice: this.marketPrice,
      marketDemand: this.marketDemand,
      marketTime: this.marketTime,
      diplomacy: JSON.parse(JSON.stringify(this.diplomacy)) as Record<string, DiplomacyEntry>,
      bounties: JSON.parse(JSON.stringify(this.bounties)) as Record<string, BountyPool>,
    };
  }

  restore(data: StrategySerializedState | Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    const s = data as StrategySerializedState;
    this._nextDroneId = s.nextDroneId !== undefined && Number.isFinite(s.nextDroneId) ? s.nextDroneId : 1;
    this.logisticsDrones = Array.isArray(s.logisticsDrones) ? s.logisticsDrones.map((d) => ({ ...d })) : [];
    this.shieldDomes = new Map();
    if (Array.isArray(s.shieldDomes)) {
      for (let i = 0; i < s.shieldDomes.length; i++) {
        const d = s.shieldDomes[i];
        this.shieldDomes.set(d.buildingId, { ...d });
      }
    }
    this.directives = s.directives
      ? (JSON.parse(JSON.stringify(s.directives)) as Record<string, DirectiveTeamState>)
      : {};
    this.doctrines = { ...(s.doctrines || {}) };
    this.blueprintBuffs = s.blueprintBuffs
      ? (JSON.parse(JSON.stringify(s.blueprintBuffs)) as Record<string, { timer: number; damageMult: number }>)
      : {};
    this.activeTows = Array.isArray(s.activeTows) ? s.activeTows.map((t) => ({ ...t })) : [];
    this.towAuto.restore(s.towAuto);
    this.towAuto.restoreFailed(s.towAutoFailed);
    this.towAuto.restoreHotZones(s.towAutoHot);
    this.ugvPatrol.restore(s.ugvPatrol);
    this.lockdowns = s.lockdowns ? (JSON.parse(JSON.stringify(s.lockdowns)) as Record<string, LockdownState>) : {};
    this.sabotages = s.sabotages ? (JSON.parse(JSON.stringify(s.sabotages)) as Record<string, SabotageState>) : {};
    this.sapperCooldowns = { ...(s.sapperCooldowns || {}) };
    this.wonderStages = { ...(s.wonderStages || {}) };
    if (s.wonderVictory) {
      this.wonderVictory = { ...this.wonderVictory, ...s.wonderVictory };
      if (s.wonderVictory.duration === undefined) {
        this.wonderVictory.duration = this._getWonderVictoryDuration();
      }
    }
    this.marketPrice =
      s.marketPrice !== undefined && Number.isFinite(s.marketPrice) ? s.marketPrice : MARKET_BASE_PRICE;
    this.marketDemand = s.marketDemand !== undefined && Number.isFinite(s.marketDemand) ? s.marketDemand : 0;
    this.marketTime = s.marketTime !== undefined && Number.isFinite(s.marketTime) ? s.marketTime : 0;
    this.diplomacy = s.diplomacy ? (JSON.parse(JSON.stringify(s.diplomacy)) as Record<string, DiplomacyEntry>) : {};
    this.bounties = s.bounties ? (JSON.parse(JSON.stringify(s.bounties)) as Record<string, BountyPool>) : {};
    this._doctrineCache.clear();
    this._directiveCache.clear();
    this._blueprintCache.clear();
    this._adjCache.clear();
    this._furnaceSyncInfVer = -1;
    this._levSyncTick = -999;
    this._domeSyncTick = -999;
    this.sim?._rebuildDiplomacyMatrices?.();
    // Saves from builds where the AI made truces come back with every AI pair at its lobby stance.
    this.resetAiStances();
    this._syncEntityMirrorFields();
    this._netVer++;
    return true;
  }

  markNetDirty(): void {
    this._netVer++;
  }

  _syncEntityMirrorFields(): void {
    const buildings = this.sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b) continue;
      const sd = this.shieldDomes.get(b.id);
      if (sd) {
        b.shieldHp = sd.shieldHp;
        b.maxShieldHp = sd.maxShieldHp;
      }
      const ld = this.lockdowns[b.id];
      if (ld && ld.timer > 0) {
        b.lockedDown = true;
        b.lockdownTimer = ld.timer;
        b.lockdownArmorMult = 1.0 / (1.0 - ld.dr);
      } else {
        b.lockedDown = false;
        b.lockdownTimer = 0;
        b.lockdownArmorMult = 1.0;
      }
      const sab = this.sabotages[b.id];
      if (sab && sab.timer > 0) {
        b.sabotaged = true;
        b.sabotageTimer = sab.timer;
      } else {
        b.sabotaged = false;
        b.sabotageTimer = 0;
      }
      if (b.type === 'wonder' && this.wonderStages[b.id] !== undefined) {
        b.wonderStage = this.wonderStages[b.id];
      }
    }
    const units = this.sim?.units || [];
    const towByRig = new Map<number, TowEntry>();
    for (let i = 0; i < this.activeTows.length; i++) {
      const t = this.activeTows[i];
      if (t) towByRig.set(t.rigId, t);
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u) continue;
      const tow = towByRig.get(u.id);
      if (tow) {
        u.towingTargetId = tow.targetId;
        u.towingTargetKind = tow.targetKind;
      }
    }
  }

  packNet(): StrategyNetData {
    const r1 = (n: number): number => Math.round((n || 0) * 10) / 10;
    const r2 = (n: number): number => Math.round((n || 0) * 100) / 100;
    return {
      marketPrice: this.marketPrice,
      logisticsDrones: this.logisticsDrones.map((d) => [
        d.id,
        d.team,
        r1(d.x),
        r1(d.y),
        r1(d.z),
        r2(d.yaw),
        d.cargoType,
      ]),
      shieldDomes: Array.from(this.shieldDomes.values()).map((d) => [
        d.buildingId,
        d.team,
        Math.round(d.shieldHp),
        d.maxShieldHp,
      ]),
      directives: Object.entries(this.directives).map(([t, v]) => [
        Number(t),
        v.activeId,
        r1(v.activeTimer),
        r1(v.cooldownTimer),
      ]),
      doctrines: { ...this.doctrines },
      wonderStages: { ...this.wonderStages },
      wonderVictory: this.wonderVictory.active
        ? [
            1,
            this.wonderVictory.team,
            this.wonderVictory.alliance,
            this.wonderVictory.buildingId,
            r1(this.wonderVictory.timeLeft),
          ]
        : [0],
      bounties: Object.entries(this.bounties).map(([t, v]) => [Number(t), v.total]),
      diplomacy: Object.entries(this.diplomacy).map(([k, v]) => [k, v.stance, r1(v.cooldown)]),
      lockdowns: Object.entries(this.lockdowns).map(([bId, ld]) => [
        Number(bId),
        ld.team,
        r1(ld.timer),
        r1(ld.cooldown),
        r2(ld.dr),
      ]),
      sabotages: Object.entries(this.sabotages).map(([bId, sab]) => [Number(bId), sab.team, sab.byTeam, r1(sab.timer)]),
      blueprintBuffs: Object.entries(this.blueprintBuffs).map(([team, buff]) => [
        Number(team),
        r1(buff.timer),
        r2(buff.damageMult),
      ]),
      activeTows: this.activeTows.map((t) => {
        const row: NonNullable<StrategyNetData['activeTows']>[number] = [
          t.rigId,
          t.team,
          t.targetKind,
          t.targetId,
          r1(t.x),
          r1(t.z),
        ];
        if (t.hullScrap != null) row.push(t.hullScrap);
        return row;
      }),
      towAuto: this.towAuto.packNet(),
      towAutoFailed: this.towAuto.serializeFailed(),
      towAutoHot: this.towAuto.serializeHotZones(),
      ugvPatrol: this.ugvPatrol.packNet(),
    };
  }

  applyNet(data: Partial<StrategyNetData> | Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    const d = data as Partial<StrategyNetData>;
    if (d.marketPrice !== undefined && Number.isFinite(d.marketPrice)) this.marketPrice = d.marketPrice;
    if (Array.isArray(d.logisticsDrones)) {
      this.logisticsDrones = d.logisticsDrones.map((row) => ({
        id: row[0],
        team: row[1],
        x: row[2],
        y: row[3],
        z: row[4],
        yaw: row[5],
        cargoType: row[6],
        fromId: null,
        toId: null,
        t: 0,
        speed: 9.5,
      }));
    }
    if (Array.isArray(d.shieldDomes)) {
      this.shieldDomes.clear();
      const bMap = this.sim?.buildingById as Map<number, StrategyBuildingLike> | undefined;
      for (let i = 0; i < d.shieldDomes.length; i++) {
        const row = d.shieldDomes[i];
        this.shieldDomes.set(row[0], {
          buildingId: row[0],
          team: row[1],
          shieldHp: row[2],
          maxShieldHp: row[3],
          rechargeDelay: 0,
        });
        const b = bMap ? bMap.get(row[0]) : this.sim?.buildings?.find((item) => item && item.id === row[0]);
        if (b) {
          b.shieldHp = row[2];
          b.maxShieldHp = row[3];
        }
      }
    }
    if (Array.isArray(d.directives)) {
      this.directives = {};
      for (let i = 0; i < d.directives.length; i++) {
        const row = d.directives[i];
        this.directives[row[0]] = {
          activeId: row[1],
          activeTimer: row[2] || 0,
          cooldownTimer: row[3] || 0,
        };
      }
    }
    if (d.doctrines) {
      this.doctrines = { ...d.doctrines };
      this._doctrineCache.clear();
    }
    this._directiveCache.clear();
    this._blueprintCache.clear();
    if (d.wonderStages) {
      this.wonderStages = { ...d.wonderStages };
      const buildings = this.sim?.buildings || [];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (b && b.type === 'wonder' && this.wonderStages[b.id] !== undefined) {
          b.wonderStage = this.wonderStages[b.id];
        }
      }
    }
    if (Array.isArray(d.wonderVictory)) {
      const dur = this._getWonderVictoryDuration();
      this.wonderVictory.duration = dur;
      if (d.wonderVictory[0]) {
        this.wonderVictory.active = true;
        this.wonderVictory.team = d.wonderVictory[1] ?? -1;
        this.wonderVictory.alliance = d.wonderVictory[2] ?? -1;
        this.wonderVictory.buildingId = d.wonderVictory[3] ?? null;
        this.wonderVictory.timeLeft = d.wonderVictory[4] ?? dur;
      } else {
        this.wonderVictory.active = false;
        this.wonderVictory.timeLeft = dur;
      }
    }
    if (Array.isArray(d.bounties)) {
      this.bounties = {};
      for (let i = 0; i < d.bounties.length; i++) {
        const row = d.bounties[i];
        this.bounties[row[0]] = { total: row[1], contributors: {} };
      }
    }
    if (Array.isArray(d.diplomacy)) {
      this.diplomacy = {};
      for (let i = 0; i < d.diplomacy.length; i++) {
        const row = d.diplomacy[i];
        this.diplomacy[row[0]] = { stance: row[1], cooldown: row[2] || 0 };
      }
      this.sim?._rebuildDiplomacyMatrices?.();
    }
    if (Array.isArray(d.lockdowns)) {
      this.lockdowns = {};
      for (let i = 0; i < d.lockdowns.length; i++) {
        const row = d.lockdowns[i];
        this.lockdowns[row[0]] = {
          team: row[1],
          timer: row[2] || 0,
          cooldown: row[3] || 0,
          dr: row[4] || 0,
        };
      }
    }
    if (Array.isArray(d.sabotages)) {
      this.sabotages = {};
      for (let i = 0; i < d.sabotages.length; i++) {
        const row = d.sabotages[i];
        this.sabotages[row[0]] = {
          team: row[1],
          byTeam: row[2],
          timer: row[3] || 0,
        };
      }
    }
    if (Array.isArray(d.blueprintBuffs)) {
      this.blueprintBuffs = {};
      for (let i = 0; i < d.blueprintBuffs.length; i++) {
        const row = d.blueprintBuffs[i];
        this.blueprintBuffs[row[0]] = {
          timer: row[1] || 0,
          damageMult: row[2] || 1,
        };
      }
    }
    if (Array.isArray(d.activeTows)) {
      this.activeTows = d.activeTows.map((row) => ({
        rigId: row[0],
        team: row[1],
        targetKind: row[2],
        targetId: row[3],
        x: row[4] || 0,
        z: row[5] || 0,
        ...(row[6] != null ? { hullScrap: row[6] } : {}),
      }));
    }
    if (Array.isArray(d.towAuto)) this.towAuto.applyNet(d.towAuto);
    if (Array.isArray(d.towAutoFailed)) this.towAuto.restoreFailed(d.towAutoFailed);
    if (Array.isArray(d.towAutoHot)) this.towAuto.restoreHotZones(d.towAutoHot);
    if (Array.isArray(d.ugvPatrol)) this.ugvPatrol.applyNet(d.ugvPatrol);
    this._syncEntityMirrorFields();
    this._furnaceSyncInfVer = -1;
    this._netVer++;
    return true;
  }
}
