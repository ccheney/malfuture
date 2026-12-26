/**
 * Deterministic 20 Hz Faction Mechanical Asymmetry Submodule for MALFUTURE.
 * Implements all 5 faction-unique mechanics + 15 asymmetric Commander Powers:
 *   1. Ironbloom Syndicate — Blast-Stack Furnace adjacency, Molten Slag Breach,
 *      Directional Front/Rear Armor, Siege Anchor, Slag Pools & Burns,
 *      Cybertruck Weld Aura, Line-Piercing Sabot.
 *   2. Glassbone Collective — Photonic Lattice Conduits, Optical Cloak & Ambush Burst,
 *      Prism Feeder Amplification & Beam Splitting, Mirage Decoy.
 *   3. Chitin Covenant — Mycelial Vitrix Cultivation & Structure Regen, Corrosive Bile,
 *      Mantis Stalker Pounce Leap, Cocoon Morph, Death Sporelings, Biomass Digestion.
 *   4. Aurelia Directorate — Personal Aegis Shields, EMP Shield Vulnerability,
 *      Helios Surplus Regen & Power Dividends.
 *   5. Rustborn Nomads — Battlefield Scrap Crates & Tier Progression, Bootleg Power Siphon,
 *      Raid Bounties, Pack/Deploy Mobile Facilities, Magnetic Harpoon Tether.
 *   6. 15 Asymmetric Commander Powers (Recon, EMP, Catalyst x 5 factions).
 */

import { displaceGroundUnit, type GroundMotionFinder } from './groundMotion.js';
import { groundMoveCode, movementHeight } from './movementHeight.js';
import { spendRepairAlloy } from './repairCost.js';
import type { BridgeSpan } from '../map/bridgeGeometry.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS, CRYSTAL_CONFIG, FACTIONS, REPAIR_CONFIG, UNITS, resolveUnitDef } from '../config.js';
import { CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC } from '../crystalSim.js';
import type { BuildingState, FactionId, PowerDef, TeamState, UnitState, WeaponDef } from '../types.js';
import {
  canExecuteChitinMorph,
  canPackRustbornFacility,
  type CampaignRosterSimLike,
} from '../campaign/chapterRoster.js';

// ============================================================================
// Constants
// ============================================================================

export const FACTION_MECHANICS_CONSTANTS = Object.freeze({
  ironbloom: Object.freeze({
    furnaceMaxTileGap: 3,
    furnaceMaxStacks: 2,
    slagBreachDamage: 130,
    slagBreachRadius: 4.5,
    slagBreachDuration: 6.0,
    slagDps: 14,
    slagSlowMult: 0.75, // -25% enemy ground speed
    slagRootScorchRate: 0.35,
    slagCrystalScorchRate: 6.0,
    maxSlagPools: 32,
    frontArmorDotThreshold: 0.5, // front 120 deg (±60 deg)
    frontArmorMult: 0.75,
    rearArmorDotThreshold: -0.707, // rear 90 deg (±45 deg from behind)
    rearArmorMult: 1.15,
    heavyHullTypes: Object.freeze(['tank', 'flamer', 'railgun', 'leviathan'] as const),
    siegeAnchorTransitionSec: 1.5,
    siegeAnchorRangeMult: 1.35,
    siegeAnchorSplashBonus: 1.4,
    siegeAnchorSlagDuration: 3.5,
    siegeAnchorSlagRadius: 3.5,
    weldAuraRadius: 4.0,
    weldAuraHealPerSec: 6.0,
    sabotPerpRadius: 1.1,
    sabotSecondaryMult: 0.75,
    thermalMarkDamageMult: 1.15,
    magneticSlowDuration: 6.0,
    magneticSlowMult: 0.5,
    catalystDamage: 960,
    catalystArmorFractureReduction: 0.4,
    catalystArmorFractureDuration: 12.0,
    catalystVoltaicVents: 4,
  }),
  glassbone: Object.freeze({
    photonicLinkMaxTiles: 16,
    photonicMaxTier: 3,
    photonicNodeTypes: Object.freeze(['yard', 'power', 'relay_pylon', 'obelisk'] as const),
    opticalVeilTiles: 10,
    cloakDelaySec: 4.0,
    fastCloakDelaySec: 1.8,
    cloakBurstMult: 1.35,
    fastCloakBurstMult: 1.5,
    stealthUnitTypes: Object.freeze(['droid', 'scout', 'tank', 'gunship'] as const),
    prismFeederMaxCount: 2,
    prismFeederRadiusTiles: 11,
    prismFeederBonusPerNode: 0.25,
    prismFeederObeliskCooldown: 0.8,
    prismBaseSplitCount: 2,
    prismBonusSplitCount: 1,
    prismSplitRadiusTiles: 6.5,
    prismSplitDamageMult: 0.45,
    mirageDecoyHpThreshold: 0.4,
    mirageDecoyDuration: 6.0,
    mirageDecoyCooldown: 30.0,
    mirageDecoyHpFrac: 0.35,
    mirageDecoyDamageMult: 0.2,
    orbitalMirrorDmgMult: 1.2,
    orbitalMirrorRangeMult: 1.15,
    empSightJamMult: 0.45,
    catalystVectorTiles: 11,
    catalystVectorHalfWidth: 2.6,
  }),
  chitin: Object.freeze({
    cultivationRadiiTiles: Object.freeze({
      yard: 12,
      refinery: 10,
      relay_pylon: 9,
      sleeper: 8,
      leviathan: 8,
    }),
    rootSeedFloor: 0.35,
    germinationIntervalSec: 2.5,
    germinationSeedAmount: 8,
    germinationGrowAmount: 6,
    structureRegenBase: 6.0,
    structureRegenOnRoots: 12.0,
    corrosionMaxStacks: 3,
    corrosionDuration: 5.0,
    corrosionDamageTakenPerStack: 0.12,
    corrosionDpsPerStack: 6.0,
    pounceLungeTiles: 6.0,
    pounceRangeTiles: 7.0,
    pounceCooldownSec: 8.0,
    morphDurationSec: 4.5,
    morphCocoonArmorMult: 1.5,
    sporelingRadius: 3.8,
    sporelingDamage: 34,
    sporelingCorrosionStacks: 1,
    sporelingNativeTypes: Object.freeze(['tank', 'swarmer', 'sleeper'] as const),
    biomassDigestFraction: 0.2,
    preyChaseSpeedMult: 1.2,
    empBioHealAmount: 65,
    empCorrosionStacks: 2,
    catalystTerraformTiles: 4,
    catalystBroodlingBursts: 6,
  }),
  aurelia: Object.freeze({
    baseShieldCapFrac: 0.35,
    doctrineShieldCapFrac: 0.5,
    empShieldDamageMult: 2.5,
    empShieldRegenDelay: 8.0,
    standardShieldRegenDelay: 5.0,
    baseShieldRegenPerSec: 18.0,
    combatRegenRateFrac: 0.3,
    heliosTier1Power: 50,
    heliosTier2Power: 150,
    heliosTier1RegenMult: 1.2,
    heliosTier2RegenMult: 1.35,
    heliosTier1VtxPerSec: 4.0,
    heliosTier2VtxPerSec: 8.0,
    heliosTier2AlloyPerSec: 0.8,
    regulatoryFreezeQueueMult: 0.75,
    catalystLanceCount: 3,
    catalystLanceDamage: 400,
    catalystLanceShieldMult: 1.5,
  }),
  rustborn: Object.freeze({
    maxScrapCrates: 48,
    scrapCrateLifeSec: 60.0,
    scrapPickupRadius: 3.2,
    scrapHealFrac: 0.25,
    scrapTier1HpMult: 1.15,
    scrapTier1RofMult: 1.15,
    scrapTier2HpMult: 1.3,
    scrapTier2DmgMult: 1.25,
    scrapTier2NitroBlastDmg: 85,
    scrapTier2NitroBlastRadius: 4.0,
    bootlegSiphonRadiusTiles: 5,
    bootlegSiphonPower: 45,
    baseRaidBountyFrac: 0.2,
    doubleRaidBountyFrac: 0.4,
    facilityPackSec: 3.5,
    fastFacilityPackSec: 1.75,
    packableFacilityTypes: Object.freeze(['factory', 'droidbay'] as const),
    harpoonRange: 7.5,
    harpoonCooldownSec: 14.0,
    harpoonDurationSec: 4.5,
    harpoonSlowMult: 0.4, // -60% speed
    harpoonPullSpeed: 1.8,
    bountyMarkVtx: 50,
    bountyMarkAlloy: 20,
    empMagneticPullTiles: 2.5,
    catalystShellCount: 14,
    catalystShellDamage: 100,
    catalystShellRadius: 3.2,
    catalystMineCount: 6,
    catalystMineDamage: 75,
    catalystMineRadius: 2.5,
    catalystMineLifeSec: 45.0,
    maxCraterMines: 32,
  }),
});

const IRONBLOOM_HEAVY_HULLS: ReadonlySet<string> = new Set(FACTION_MECHANICS_CONSTANTS.ironbloom.heavyHullTypes);
const PHOTONIC_NODE_TYPES: ReadonlySet<string> = new Set(FACTION_MECHANICS_CONSTANTS.glassbone.photonicNodeTypes);
const GLASSBONE_STEALTH_UNITS: ReadonlySet<string> = new Set(FACTION_MECHANICS_CONSTANTS.glassbone.stealthUnitTypes);
const CHITIN_NATIVE_SPORELING_TYPES: ReadonlySet<string> = new Set(
  FACTION_MECHANICS_CONSTANTS.chitin.sporelingNativeTypes
);
const RUSTBORN_PACKABLE_TYPES: ReadonlySet<string> = new Set(
  FACTION_MECHANICS_CONSTANTS.rustborn.packableFacilityTypes
);

// ============================================================================
// Types & Structural Contracts
// ============================================================================

export interface SlagPoolEntry {
  id: number;
  team: number;
  x: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
  dps: number;
  slowMult: number;
}

export interface PhotonicLinkEntry {
  team: number;
  fromId: number;
  toId: number;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  tier: number;
}

export interface ScrapCrateEntry {
  id: number;
  x: number;
  y: number;
  z: number;
  amount: number;
  life: number;
  maxLife: number;
}

export interface CraterMineEntry {
  id: number;
  team: number;
  x: number;
  z: number;
  radius: number;
  damage: number;
  life: number;
  maxLife: number;
}

export interface FactionDoctrineFlags {
  fastCloak?: boolean;
  mobilePrismConduit?: boolean;
  mirageDecoy?: boolean;
  voltaicImmune?: boolean;
  deathSporelingsAll?: boolean;
  shieldCap50Pct?: boolean;
  combatShieldRegen?: boolean;
  doubleRaidBounty?: boolean;
  fastPackConvoy?: boolean;
  [key: string]: unknown;
}

export interface FactionDamageMeta {
  isRadiation?: boolean;
  isCrystalBlast?: boolean;
  projectile?: string;
  attackerType?: string;
  empShieldMult?: number;
  bypassArmor?: boolean;
}

export interface FactionUnitLike extends Partial<UnitState> {
  id: number;
  kind?: 'unit';
  type: string;
  team: number;
  x: number;
  z: number;
  y?: number;
  vx?: number;
  vz?: number;
  yaw?: number;
  hp: number;
  maxHp: number;
  radius?: number;
  faction?: FactionId | string;
  anchored?: boolean;
  anchorTarget?: boolean;
  anchorProgress?: number;
  burnTimer?: number;
  burnDps?: number;
  slagSlowTimer?: number;
  slagSlowMult?: number;
  cloakTimer?: number;
  isDecoy?: boolean;
  decoyTimer?: number;
  decoyDamageMult?: number;
  decoyOwnerId?: number | null;
  mirageDecoyCooldown?: number;
  corrosionStacks?: number;
  corrosionTimer?: number;
  leapCooldown?: number;
  pounceCooldown?: number;
  morphTargetType?: string | null;
  morphTarget?: string | null;
  morphProgress?: number;
  morphing?: boolean;
  morphArmorMult?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  shieldRegenDelay?: number;
  shieldHitFlash?: number;
  scrapTier?: number;
  scrapRofMult?: number;
  scrapDmgMult?: number;
  volatileNitroCore?: boolean;
  _baseMaxHp?: number;
  packedBuildingType?: 'factory' | 'droidbay' | null;
  harpoonCooldown?: number;
  harpoonTargetId?: number | null;
  harpoonedById?: number | null;
  harpoonedTimer?: number;
  harpoonTimer?: number;
  harpoonSlowMult?: number;
  thermalMarkTimer?: number;
  thermalMarkMult?: number;
  orbitalMirrorTimer?: number;
  orbitalMirrorDmgMult?: number;
  orbitalMirrorRangeMult?: number;
  preyMarkTimer?: number;
  preyHuntTimer?: number;
  preySpeedMult?: number;
  bountyTimer?: number;
  bountyMarkTeam?: number | null;
  magneticSlowTimer?: number;
  magneticSlowMult?: number;
  sightJamTimer?: number;
  sightJamMult?: number;
}

export interface FactionBuildingLike extends Partial<BuildingState> {
  id: number;
  kind?: 'building';
  type: string;
  team: number;
  x: number;
  z: number;
  y?: number;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  hp: number;
  maxHp: number;
  cooldown?: number;
  furnaceStacks?: number;
  harmonicTier?: number;
  siphonPower?: number;
  corrosionStacks?: number;
  corrosionTimer?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  shieldRegenDelay?: number;
  shieldHitFlash?: number;
  packDuration?: number;
  thermalMarkTimer?: number;
  thermalMarkMult?: number;
  orbitalMirrorTimer?: number;
  orbitalMirrorDmgMult?: number;
  orbitalMirrorRangeMult?: number;
  bountyTimer?: number;
  bountyMarkTeam?: number | null;
  sightJamTimer?: number;
  sightJamMult?: number;
  freezeTimer?: number;
  armorFractureTimer?: number;
  armorFractureReduction?: number;
  _cultivateAccum?: number;
}

export interface FactionTeamLike extends Partial<TeamState> {
  id: number;
  faction: FactionId | string;
  credits: number;
  alloy?: number;
  storageCap?: number;
  alloyStorageCap?: number;
  powerProduced?: number;
  powerConsumed?: number;
  defeated?: boolean;
  allianceTeam?: number;
  heliosTier?: number;
  regulatoryFreezeTimer?: number;
  regulatoryFreezeMult?: number;
}

export interface FactionCrystalSimLike {
  roots: Float32Array;
  amount: Uint16Array;
  variant: Uint8Array;
  rootVariant?: Uint8Array;
  growthScale?: Float32Array;
  _dirty?: boolean;
  canTileGrowCrystal?: (
    tx: number,
    tz: number,
    buildingGrid?: Uint8Array | null,
    obstructGrid?: Uint8Array | null,
    allowSpread?: boolean
  ) => boolean;
  rebuildRenderData?: () => void;
}

export interface FactionBeamLike {
  kind: string;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  team: number;
  life: number;
  maxLife: number;
}

export interface FactionMechanicsSimLike {
  legends?: { special(id: number): boolean };
  tick?: number;
  time?: number;
  rng?: { next: () => number; range?: (min: number, max: number) => number };
  nextEntityId?: number;
  _nextFactionMechId?: number;
  teams: FactionTeamLike[];
  units: FactionUnitLike[];
  buildings: FactionBuildingLike[];
  unitById?: Map<number, FactionUnitLike>;
  buildingById?: Map<number, FactionBuildingLike>;
  beams?: FactionBeamLike[];
  reconZones?: Array<Record<string, unknown>>;
  slagPools?: SlagPoolEntry[];
  photonicLinks?: PhotonicLinkEntry[];
  scrapCrates?: ScrapCrateEntry[];
  craterMines?: CraterMineEntry[];
  salvageNodes?: Array<{ id?: number; x: number; z: number; owner?: number }>;
  _querySpatialUnits?: (x: number, z: number, r: number, air: boolean, out: FactionUnitLike[]) => FactionUnitLike[];
  _querySpatialBuildings?: (x: number, z: number, r: number, out: FactionBuildingLike[]) => FactionBuildingLike[];
  crystalSim?: FactionCrystalSimLike | null;
  crystalObstructGrid?: Uint8Array | null;
  _getAlliance?: (team: number) => number;
  pathfinder?:
    | (GroundMotionFinder & {
        buildingGrid?: Uint8Array | null;
        propGrid?: Uint8Array | null;
        isTileWalkable?: (tx: number, tz: number) => boolean;
        updateBuildingObstacles?: (buildings: unknown[], teams: unknown[]) => void;
      })
    | null;
  map?: {
    inBounds?: (tx: number, tz: number) => boolean;
    walkGrid?: Uint8Array;
    worldToTile?: (wx: number, wz: number) => { tx: number; tz: number };
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
    getHeightAtWorld?: (wx: number, wz: number) => number;
  } | null;
  strategy?: {
    getDoctrineBonuses?: (team: number) => FactionDoctrineFlags | null;
  } | null;
  relics?: {
    getTeamBonuses?: (team: number) => { coreCount?: number; tier?: number } | null;
  } | null;
  hazards?: {
    streetTransformers?: Array<{ id?: number | string; x: number; z: number; destroyed?: boolean; hp?: number }>;
  } | null;
  worldMechanics?: {
    bridges?: readonly BridgeSpan[];
    techLandmarks?: Array<{ id?: number | string; type?: string; x: number; z: number; owner?: number }>;
  } | null;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  isAllyTeam?: (teamA: number, teamB: number) => boolean;
  getFaction?: (team: number) => { id?: string; hpMult?: number; costMult?: number } | undefined;
  getEffectiveCost?: (team: number, baseCost: number, category?: string) => number;
  depositCredits?: (team: number, amount: number, opts?: { silent?: boolean }) => number;
  depositAlloy?: (team: number, amount: number, opts?: { silent?: boolean }) => number;
  damageUnit?: (unit: FactionUnitLike, amount: number, attacker?: unknown, meta?: FactionDamageMeta) => void;
  damageBuilding?: (
    building: FactionBuildingLike,
    amount: number,
    attacker?: unknown,
    meta?: FactionDamageMeta
  ) => void;
  _applyWeaponDamage?: (
    target: FactionUnitLike | FactionBuildingLike,
    dmg: number,
    weapon: Partial<WeaponDef> | null | undefined,
    attacker: unknown
  ) => void;
  spawnUnit?: (team: number, type: string, x: number, z: number, yaw?: number) => FactionUnitLike | null;
  canPlaceBuilding?: (
    team: number,
    type: string,
    tx: number,
    tz: number,
    opts?: { ignoreInfluence?: boolean; free?: boolean }
  ) => boolean;
  placeBuilding?: (
    team: number,
    type: string,
    tx: number,
    tz: number,
    opts?: { free?: boolean; instant?: boolean; ignoreInfluence?: boolean; buildDuration?: number }
  ) => FactionBuildingLike | null;
  recalculateEconomy?: () => void;
  createCrater?: (wx: number, wz: number, radius: number, depth: number) => void;
  pushEffect?: (effect: Record<string, unknown>) => void;
  _recordNetEvent?: (ev: Record<string, unknown>) => void;
  _emitAudioEvent?: (ev: Record<string, unknown>) => void;
}

export interface PrismRefractionResult {
  amplifiedDmg: number;
  bonusDmg: number;
  feederCount: number;
  splitTargetIds: number[];
}

export interface RaidBountyResult {
  credits: number;
  alloy: number;
}

export interface SiegeAnchorModifiers {
  speedMult: number;
  rangeMult: number;
  splashBonus: number;
  spawnsSlagDuration: number;
}

// ============================================================================
// Internal Defensive Helpers (100% Deterministic, Zero Browser Globals)
// ============================================================================

function getTeamFaction(sim: FactionMechanicsSimLike, team: number): string {
  const ts = sim.teams?.[team];
  if (ts?.faction) return String(ts.faction);
  const f = sim.getFaction?.(team);
  if (f?.id) return String(f.id);
  return 'ironbloom';
}

function isEnemy(sim: FactionMechanicsSimLike, teamA: number, teamB: number): boolean {
  if (teamA === teamB) return false;
  if (typeof sim.isEnemyTeam === 'function') return sim.isEnemyTeam(teamA, teamB);
  if (typeof sim.isAllyTeam === 'function') return !sim.isAllyTeam(teamA, teamB);
  const a = sim.teams?.[teamA];
  const b = sim.teams?.[teamB];
  if (a?.allianceTeam !== undefined && b?.allianceTeam !== undefined) {
    return a.allianceTeam !== b.allianceTeam;
  }
  return teamA !== teamB;
}

function isBuildingOnline(b: FactionBuildingLike | null | undefined): boolean {
  if (!b || b.hp <= 0) return false;
  if ((b.buildProgress ?? 1.0) < 1.0) return false;
  if (b.poweredOff) return false;
  if ((b.empTimer ?? 0) > 0) return false;
  return true;
}

function getBuildingTileRect(b: FactionBuildingLike): { tx: number; tz: number; w: number; h: number } {
  const def = BUILDINGS[b.type];
  const w = b.w ?? def?.w ?? 2;
  const h = b.h ?? def?.h ?? 2;
  const tx = b.tx !== undefined ? b.tx : Math.floor(b.x / TILE_SIZE - w * 0.5);
  const tz = b.tz !== undefined ? b.tz : Math.floor(b.z / TILE_SIZE - h * 0.5);
  return { tx, tz, w, h };
}

function getBuildingEdgeTileGap(a: FactionBuildingLike, b: FactionBuildingLike): number {
  const ra = getBuildingTileRect(a);
  const rb = getBuildingTileRect(b);
  const gapX = Math.max(0, Math.max(rb.tx - (ra.tx + ra.w), ra.tx - (rb.tx + rb.w)));
  const gapZ = Math.max(0, Math.max(rb.tz - (ra.tz + ra.h), ra.tz - (rb.tz + rb.h)));
  return Math.hypot(gapX, gapZ);
}

function isProdOrDefenseBuilding(b: FactionBuildingLike): boolean {
  const def = BUILDINGS[b.type];
  if (def?.trains || def?.weapon) return true;
  return (
    b.type === 'factory' ||
    b.type === 'droidbay' ||
    b.type === 'helipad' ||
    b.type === 'turret' ||
    b.type === 'aaturret' ||
    b.type === 'obelisk' ||
    b.type === 'emptower' ||
    b.type === 'sleeper' ||
    b.type === 'superweapon'
  );
}

function getDoctrine(sim: FactionMechanicsSimLike, team: number): FactionDoctrineFlags | null {
  return sim.strategy?.getDoctrineBonuses?.(team) ?? null;
}

function getRelicCoreCount(sim: FactionMechanicsSimLike, team: number): number {
  const b = sim.relics?.getTeamBonuses?.(team);
  if (!b) return 0;
  return Math.max(b.coreCount ?? 0, b.tier ?? 0);
}

function getHeightSafe(sim: FactionMechanicsSimLike, wx: number, wz: number): number {
  return sim.map?.getHeightAtWorld?.(wx, wz) ?? 0;
}

function tileAxis(n: number) {
  return clamp(Math.floor(n / TILE_SIZE), 0, MAP_SIZE - 1);
}

interface MechanicsBuffers {
  units: FactionUnitLike[];
  buildings: FactionBuildingLike[];
  surplus: number[];
  degrees: Map<number, number>;
}
const buffers = new WeakMap<FactionMechanicsSimLike, MechanicsBuffers>();
function scratch(sim: FactionMechanicsSimLike) {
  let entry = buffers.get(sim);
  if (!entry) {
    entry = { units: [], buildings: [], surplus: [], degrees: new Map() };
    buffers.set(sim, entry);
  }
  return entry;
}
// The simulation's spatial queries return candidates in simulation order.
// Tiny scenario hosts have only the live rosters. Always recheck exact range.
function nearbyUnits(sim: FactionMechanicsSimLike, x: number, z: number, r: number) {
  return sim._querySpatialUnits?.(x, z, r, true, scratch(sim).units) ?? sim.units ?? [];
}
function nearbyBuildings(sim: FactionMechanicsSimLike, x: number, z: number, r: number) {
  return sim._querySpatialBuildings?.(x, z, r, scratch(sim).buildings) ?? sim.buildings ?? [];
}

function tileToWorldSafe(sim: FactionMechanicsSimLike, tx: number, tz: number): { x: number; z: number } {
  if (sim.map?.tileToWorld) return sim.map.tileToWorld(tx, tz);
  return { x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE };
}

function inBoundsSafe(sim: FactionMechanicsSimLike, tx: number, tz: number): boolean {
  if (sim.map?.inBounds) return sim.map.inBounds(tx, tz);
  return tx >= 0 && tz >= 0 && tx < MAP_SIZE && tz < MAP_SIZE;
}

function nextMechanicId(sim: FactionMechanicsSimLike): number {
  const next = (sim._nextFactionMechId ?? 0) + 1;
  sim._nextFactionMechId = next;
  return next;
}

function nextEntityIdSafe(sim: FactionMechanicsSimLike): number {
  if (typeof sim.nextEntityId === 'number') {
    const id = sim.nextEntityId;
    sim.nextEntityId = id + 1;
    return id;
  }
  return 100000 + nextMechanicId(sim);
}

function rngNext(sim: FactionMechanicsSimLike, fallback = 0.5): number {
  if (sim.rng && typeof sim.rng.next === 'function') return sim.rng.next();
  return fallback;
}

function dealUnitDamage(
  sim: FactionMechanicsSimLike,
  unit: FactionUnitLike,
  amount: number,
  attacker: unknown = null,
  meta: FactionDamageMeta = {}
): void {
  if (!unit || unit.hp <= 0 || amount <= 0) return;
  if (typeof sim.damageUnit === 'function') {
    sim.damageUnit(unit, amount, attacker, meta);
  } else {
    unit.hp = Math.max(0, unit.hp - amount);
  }
}

function dealBuildingDamage(
  sim: FactionMechanicsSimLike,
  building: FactionBuildingLike,
  amount: number,
  attacker: unknown = null,
  meta: FactionDamageMeta = {}
): void {
  if (!building || building.hp <= 0 || amount <= 0) return;
  if (typeof sim.damageBuilding === 'function') {
    sim.damageBuilding(building, amount, attacker, meta);
  } else {
    building.hp = Math.max(0, building.hp - amount);
  }
}

function dealWeaponHit(
  sim: FactionMechanicsSimLike,
  target: FactionUnitLike | FactionBuildingLike,
  amount: number,
  weapon: Partial<WeaponDef> | null | undefined,
  attacker: unknown
): void {
  if (!target || target.hp <= 0 || amount <= 0) return;
  if (typeof sim._applyWeaponDamage === 'function') {
    sim._applyWeaponDamage(target, amount, weapon, attacker);
    return;
  }
  const isBld = target.kind === 'building' || (!target.kind && target.type in BUILDINGS && !(target.type in UNITS));
  if (isBld) {
    dealBuildingDamage(sim, target as FactionBuildingLike, amount, attacker, { projectile: weapon?.projectile });
  } else {
    dealUnitDamage(sim, target as FactionUnitLike, amount, attacker, { projectile: weapon?.projectile });
  }
}

function creditResources(sim: FactionMechanicsSimLike, team: number, vtx: number, alloy: number): void {
  const ts = sim.teams?.[team];
  if (!ts) return;
  if (vtx > 0) {
    if (typeof sim.depositCredits === 'function') {
      sim.depositCredits(team, vtx, { silent: true });
    } else {
      const cap = ts.storageCap;
      const next = (ts.credits ?? 0) + vtx;
      ts.credits = typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? Math.min(cap, next) : next;
    }
  }
  if (alloy > 0) {
    if (typeof sim.depositAlloy === 'function') {
      sim.depositAlloy(team, alloy, { silent: true });
    } else {
      const cap = ts.alloyStorageCap;
      const next = (ts.alloy ?? 0) + alloy;
      ts.alloy = typeof cap === 'number' && Number.isFinite(cap) && cap > 0 ? Math.min(cap, next) : next;
    }
  }
}

function pushBeamSafe(sim: FactionMechanicsSimLike, beam: FactionBeamLike): void {
  if (!sim.beams) sim.beams = [];
  sim.beams.push(beam);
  sim._recordNetEvent?.({ k: 'beam', ...beam });
}

function pushSlagPool(
  sim: FactionMechanicsSimLike,
  team: number,
  x: number,
  z: number,
  radius: number,
  duration: number
): SlagPoolEntry {
  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  if (!sim.slagPools) sim.slagPools = [];
  while (sim.slagPools.length >= C.maxSlagPools) {
    sim.slagPools.shift();
  }
  const pool: SlagPoolEntry = {
    id: nextMechanicId(sim),
    team,
    x: clamp(x, 1, WORLD_SIZE - 1),
    z: clamp(z, 1, WORLD_SIZE - 1),
    radius,
    life: duration,
    maxLife: duration,
    dps: C.slagDps,
    slowMult: C.slagSlowMult,
  };
  sim.slagPools.push(pool);
  return pool;
}

function pointToSegmentDistAndT(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { dist: number; t: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-8) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = ((px - ax) * vx + (pz - az) * vz) / lenSq;
  const cx = ax + t * vx;
  const cz = az + t * vz;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

function isCombatUnit(u: FactionUnitLike): boolean {
  return u.weapon != null || UNITS[u.type]?.weapon != null;
}

function isVehicleUnit(u: FactionUnitLike): boolean {
  return u.category === 'vehicle' || UNITS[u.type]?.category === 'vehicle';
}

function getBuildingApproxRadius(b: FactionBuildingLike, scale = 0.6): number {
  const def = BUILDINGS[b.type];
  return Math.max(b.w ?? def?.w ?? 2, b.h ?? def?.h ?? 2) * scale;
}

interface RadialFilter {
  team?: number;
  relation?: 'enemy' | 'ally' | 'any';
  groundOnly?: boolean;
  excludeId?: number | null;
  cx?: number;
  cz?: number;
  radius?: number;
  radiusScale?: number;
}

function matchesRelation(sim: FactionMechanicsSimLike, filter: RadialFilter, entityTeam: number): boolean {
  if (filter.team === undefined || !filter.relation || filter.relation === 'any') return true;
  const enemy = isEnemy(sim, filter.team, entityTeam);
  return filter.relation === 'enemy' ? enemy : !enemy;
}

function forEachAliveUnit(
  sim: FactionMechanicsSimLike,
  filter: RadialFilter,
  visitor: (u: FactionUnitLike, dist: number, lim: number) => boolean | void
): boolean {
  const list = sim.units || [];
  const hasCircle = filter.cx !== undefined && filter.cz !== undefined && filter.radius !== undefined;
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    if (!u || u.hp <= 0) continue;
    if (filter.excludeId != null && u.id === filter.excludeId) continue;
    if (filter.groundOnly && u.flying) continue;
    if (!matchesRelation(sim, filter, u.team)) continue;
    if (hasCircle) {
      const lim = filter.radius! + (filter.radiusScale === 0 ? 0 : (u.radius ?? 0.5));
      const d = Math.hypot(u.x - filter.cx!, u.z - filter.cz!);
      if (d > lim) continue;
      if (visitor(u, d, lim) === true) return true;
    } else if (visitor(u, 0, 0) === true) {
      return true;
    }
  }
  return false;
}

function forEachAliveBuilding(
  sim: FactionMechanicsSimLike,
  filter: RadialFilter,
  visitor: (b: FactionBuildingLike, dist: number, lim: number) => boolean | void
): boolean {
  const list = sim.buildings || [];
  const hasCircle = filter.cx !== undefined && filter.cz !== undefined && filter.radius !== undefined;
  const scale = filter.radiusScale ?? 1.0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (!b || b.hp <= 0) continue;
    if (filter.excludeId != null && b.id === filter.excludeId) continue;
    if (!matchesRelation(sim, filter, b.team)) continue;
    if (hasCircle) {
      const lim = filter.radius! + (scale === 0 ? 0 : getBuildingApproxRadius(b, scale));
      const d = Math.hypot(b.x - filter.cx!, b.z - filter.cz!);
      if (d > lim) continue;
      if (visitor(b, d, lim) === true) return true;
    } else if (visitor(b, 0, 0) === true) {
      return true;
    }
  }
  return false;
}

function forEachDiscTile(
  sim: FactionMechanicsSimLike,
  centerTx: number,
  centerTz: number,
  rTiles: number,
  circular: boolean,
  visitor: (tx: number, tz: number, idx: number) => void
): void {
  const r2 = rTiles * rTiles;
  for (let dz = -rTiles; dz <= rTiles; dz++) {
    for (let dx = -rTiles; dx <= rTiles; dx++) {
      if (circular && dx * dx + dz * dz > r2) continue;
      const tx = centerTx + dx;
      const tz = centerTz + dz;
      if (!inBoundsSafe(sim, tx, tz)) continue;
      visitor(tx, tz, tz * MAP_SIZE + tx);
    }
  }
}

function applySporelingBurstAt(
  sim: FactionMechanicsSimLike,
  team: number,
  bx: number,
  bz: number,
  attacker: unknown,
  excludeId: number | null = null
): number {
  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  let count = 0;
  forEachAliveUnit(
    sim,
    { team, relation: 'enemy', groundOnly: true, excludeId, cx: bx, cz: bz, radius: C.sporelingRadius },
    (u) => {
      dealUnitDamage(sim, u, C.sporelingDamage, attacker, { projectile: 'sporeling' });
      applyCorrosiveBile(u, C.sporelingCorrosionStacks);
      count++;
    }
  );
  forEachAliveBuilding(
    sim,
    { team, relation: 'enemy', excludeId, cx: bx, cz: bz, radius: C.sporelingRadius, radiusScale: 0.6 },
    (b) => {
      dealBuildingDamage(sim, b, C.sporelingDamage, attacker, { projectile: 'sporeling' });
      applyCorrosiveBile(b, C.sporelingCorrosionStacks);
      count++;
    }
  );
  sim.pushEffect?.({
    type: 'sporeling_burst',
    x: bx,
    y: getHeightSafe(sim, bx, bz) + 0.5,
    z: bz,
    radius: C.sporelingRadius,
    life: 0.65,
    maxLife: 0.65,
  });
  return count;
}

function tickEntityCorrosion(
  sim: FactionMechanicsSimLike,
  entity: FactionUnitLike | FactionBuildingLike,
  isBuilding: boolean,
  dt: number
): void {
  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  if ((entity.corrosionStacks ?? 0) <= 0 || (entity.corrosionTimer ?? 0) <= 0) return;
  const stacks = clamp(entity.corrosionStacks!, 0, C.corrosionMaxStacks);
  const stepDt = Math.min(dt, entity.corrosionTimer!);
  const dmg = C.corrosionDpsPerStack * stacks * stepDt;
  const meta: FactionDamageMeta = { projectile: 'corrosion', bypassArmor: true };
  if (isBuilding) {
    dealBuildingDamage(sim, entity as FactionBuildingLike, dmg, null, meta);
  } else {
    dealUnitDamage(sim, entity as FactionUnitLike, dmg, null, meta);
  }
  entity.corrosionTimer = Math.max(0, entity.corrosionTimer! - dt);
  if (entity.corrosionTimer <= 0) {
    entity.corrosionStacks = 0;
    entity.corrosionTimer = 0;
  }
}

// ============================================================================
// 1. IRONBLOOM SYNDICATE
// ============================================================================

/**
 * Counts online friendly `power` buildings within 3 tile-gap (<= 3 tiles edge-to-edge)
 * for Ironbloom Syndicate, returning 0, 1, or 2.
 */
export function computeFurnaceStacks(
  sim: FactionMechanicsSimLike,
  building: FactionBuildingLike | null | undefined
): 0 | 1 | 2 {
  if (!sim || !building) return 0;
  if (getTeamFaction(sim, building.team) !== 'ironbloom') return 0;
  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  const buildings = sim.buildings || [];
  let stacks = 0;
  for (let i = 0; i < buildings.length; i++) {
    const other = buildings[i];
    if (!other || other.id === building.id) continue;
    if (other.team !== building.team || other.type !== 'power') continue;
    if (!isBuildingOnline(other)) continue;
    if (getBuildingEdgeTileGap(building, other) <= C.furnaceMaxTileGap) {
      stacks++;
      if (stacks >= C.furnaceMaxStacks) return 2;
    }
  }
  return stacks as 0 | 1 | 2;
}

/**
 * If an Ironbloom `power` building with furnaceStacks >= 1 (or adjacent to 1+ friendly
 * production/defense structures) is destroyed, deals 130 AoE damage in 4.5 radius and
 * creates a 6.0s molten slag ground zone (14 DPS, -25% enemy ground speed).
 */
export function triggerMoltenSlagBreach(
  sim: FactionMechanicsSimLike,
  building: FactionBuildingLike | null | undefined,
  attacker: unknown = null
): boolean {
  if (!sim || !building) return false;
  if (building.type !== 'power') return false;
  if (getTeamFaction(sim, building.team) !== 'ironbloom') return false;

  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  let shouldBreach = (building.furnaceStacks ?? 0) >= 1 || computeFurnaceStacks(sim, building) >= 1;
  if (!shouldBreach) {
    const buildings = sim.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const other = buildings[i];
      if (!other || other.id === building.id || other.hp <= 0 || other.team !== building.team) continue;
      if (!isProdOrDefenseBuilding(other)) continue;
      if (getBuildingEdgeTileGap(building, other) <= C.furnaceMaxTileGap) {
        shouldBreach = true;
        break;
      }
    }
  }
  if (!shouldBreach) return false;

  const radius = C.slagBreachRadius;
  const baseDmg = C.slagBreachDamage;
  forEachAliveUnit(sim, { groundOnly: true, cx: building.x, cz: building.z, radius }, (u, d, lim) => {
    const falloff = 1.0 - 0.4 * clamp(d / lim, 0, 1);
    dealUnitDamage(sim, u, baseDmg * falloff, attacker, { projectile: 'slag_breach' });
  });
  forEachAliveBuilding(sim, { excludeId: building.id }, (b) => {
    const def = BUILDINGS[b.type];
    const halfW = (b.w ?? def?.w ?? 2) * TILE_SIZE * 0.5;
    const halfH = (b.h ?? def?.h ?? 2) * TILE_SIZE * 0.5;
    const edgeDist = Math.hypot(
      Math.max(0, Math.abs(building.x - b.x) - halfW),
      Math.max(0, Math.abs(building.z - b.z) - halfH)
    );
    if (edgeDist <= radius) {
      const falloff = 1.0 - 0.4 * clamp(edgeDist / Math.max(0.01, radius), 0, 1);
      dealBuildingDamage(sim, b, baseDmg * falloff, attacker, { projectile: 'slag_breach' });
    }
  });

  pushSlagPool(sim, building.team, building.x, building.z, radius, C.slagBreachDuration);
  sim.pushEffect?.({
    type: 'slag_breach',
    x: building.x,
    y: getHeightSafe(sim, building.x, building.z) + 0.4,
    z: building.z,
    radius,
    big: true,
    shake: 0.65,
    life: 0.85,
    maxLife: 0.85,
  });
  return true;
}

/**
 * Directional armor multiplier for Ironbloom heavy hulls (`tank`, `flamer`, `railgun`, `leviathan`).
 * Front 120° (`dot >= 0.5`) => 0.75, rear 90° (`dot <= -0.707`) => 1.15, flanks => 1.0.
 */
export function getDirectionalArmorMultiplier(
  unit: Pick<FactionUnitLike, 'type' | 'x' | 'z' | 'yaw' | 'faction'> | null | undefined,
  attackerPos: { x: number; z: number } | null | undefined,
  factionOverride?: string
): number {
  if (!unit || !attackerPos) return 1.0;
  const faction = factionOverride ?? unit.faction;
  if (faction !== undefined && faction !== 'ironbloom') return 1.0;
  if (!IRONBLOOM_HEAVY_HULLS.has(unit.type)) return 1.0;

  const dx = attackerPos.x - unit.x;
  const dz = attackerPos.z - unit.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-5) return 1.0;

  const yaw = unit.yaw ?? 0;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const dot = (fx * dx + fz * dz) / len;
  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  if (dot >= C.frontArmorDotThreshold) return C.frontArmorMult;
  if (dot <= C.rearArmorDotThreshold) return C.rearArmorMult;
  return 1.0;
}

/**
 * Toggles Siege Anchor deployment on Ironbloom `siege` units (1.5s transition; when anchored:
 * speed = 0, range +35%, splash +1.4, shells spawn 3.5s Molten Slag Pools).
 */
export function toggleSiegeAnchor(
  sim: FactionMechanicsSimLike,
  team: number,
  unitIds: number | readonly number[]
): boolean {
  if (!sim || getTeamFaction(sim, team) !== 'ironbloom') return false;
  const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
  if (ids.length === 0) return false;

  const idSet = new Set<number>(ids);
  const units = sim.units || [];
  const targets: FactionUnitLike[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0 || u.team !== team || u.type !== 'siege') continue;
    if (!idSet.has(u.id)) continue;
    targets.push(u);
  }
  if (targets.length === 0) return false;

  const anyAnchoredOrAnchoring = targets.some((u) => Boolean(u.anchored || u.anchorTarget === true));
  const shouldAnchor = !anyAnchoredOrAnchoring;
  for (let i = 0; i < targets.length; i++) {
    const u = targets[i];
    if (!shouldAnchor) {
      u.anchorTarget = false;
      u.anchored = false;
      u.anchorProgress = clamp(u.anchorProgress ?? 1.0, 0, 1);
    } else {
      u.anchorTarget = true;
      u.anchored = false;
      u.anchorProgress = clamp(u.anchorProgress ?? 0, 0, 1);
      u.moveGoal = null;
      if (Array.isArray(u.path)) u.path = [];
      u.vx = 0;
      u.vz = 0;
    }
  }
  return true;
}

/** Steps 1.5s anchor transitions for Ironbloom Siege units. */
export function stepSiegeAnchors(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const dur = FACTION_MECHANICS_CONSTANTS.ironbloom.siegeAnchorTransitionSec;
  const units = sim.units || [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0 || u.type !== 'siege') continue;
    if (getTeamFaction(sim, u.team) !== 'ironbloom') continue;

    if (u.anchorTarget === true) {
      const next = Math.min(1.0, (u.anchorProgress ?? 0) + dt / dur);
      u.anchorProgress = next;
      u.vx = 0;
      u.vz = 0;
      u.moveGoal = null;
      if (next >= 1.0) {
        u.anchored = true;
      }
    } else if (u.anchorTarget === false && (u.anchorProgress ?? 0) > 0) {
      u.anchored = false;
      u.anchorProgress = Math.max(0, (u.anchorProgress ?? 0) - dt / dur);
    }
  }
}

/** Returns combat/movement modifiers for an Ironbloom Siege unit's anchor state. */
export function getSiegeAnchorModifiers(u: FactionUnitLike | null | undefined): SiegeAnchorModifiers {
  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  if (!u || u.type !== 'siege') {
    return { speedMult: 1.0, rangeMult: 1.0, splashBonus: 0, spawnsSlagDuration: 0 };
  }
  if (u.anchored) {
    return {
      speedMult: 0,
      rangeMult: C.siegeAnchorRangeMult,
      splashBonus: C.siegeAnchorSplashBonus,
      spawnsSlagDuration: C.siegeAnchorSlagDuration,
    };
  }
  if ((u.anchorProgress ?? 0) > 0 || u.anchorTarget === true) {
    return { speedMult: 0, rangeMult: 1.0, splashBonus: 0, spawnsSlagDuration: 0 };
  }
  return { speedMult: 1.0, rangeMult: 1.0, splashBonus: 0, spawnsSlagDuration: 0 };
}

/** Spawns a 3.5s Molten Slag Pool when an anchored Ironbloom Siege shell impacts. */
export function spawnSiegeAnchorSlagPool(
  sim: FactionMechanicsSimLike,
  attacker: FactionUnitLike | null | undefined,
  x: number,
  z: number
): SlagPoolEntry | null {
  if (!sim || !attacker || attacker.type !== 'siege' || !attacker.anchored) return null;
  if (getTeamFaction(sim, attacker.team) !== 'ironbloom') return null;
  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  return pushSlagPool(sim, attacker.team, x, z, C.siegeAnchorSlagRadius, C.siegeAnchorSlagDuration);
}

/**
 * Steps active `sim.slagPools` (damages enemy ground units 14 DPS, applies -25% slow,
 * scorches Chitin Vitrix roots & crystals on impacted tiles) and steps `unit.burnTimer` / `burnDps`.
 */
export function stepSlagPoolsAndBurns(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  const units = sim.units || [];
  const pools = sim.slagPools;

  // Decay existing slag slow timers & burn DoTs first so units currently in a pool remain slowed
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0) continue;
    if ((u.burnTimer ?? 0) > 0) {
      const burnDt = Math.min(dt, u.burnTimer!);
      const dps = u.burnDps ?? 12;
      if (burnDt > 0 && dps > 0) {
        dealUnitDamage(sim, u, dps * burnDt, null, { projectile: 'flame' });
      }
      u.burnTimer = Math.max(0, u.burnTimer! - dt);
      if (u.burnTimer <= 0) u.burnDps = 0;
    }
    if ((u.slagSlowTimer ?? 0) > 0) {
      u.slagSlowTimer = Math.max(0, u.slagSlowTimer! - dt);
      if (u.slagSlowTimer <= 0) u.slagSlowMult = 1.0;
    }
  }

  if (Array.isArray(pools) && pools.length > 0) {
    const cs = sim.crystalSim;
    for (let i = pools.length - 1; i >= 0; i--) {
      const pool = pools[i];
      if (!pool) {
        pools.splice(i, 1);
        continue;
      }
      const stepDt = Math.min(dt, Math.max(0, pool.life));
      pool.life -= dt;
      if (stepDt > 0) {
        const dps = pool.dps ?? C.slagDps;
        const slowMult = pool.slowMult ?? C.slagSlowMult;
        const units = nearbyUnits(sim, pool.x, pool.z, pool.radius + 3);
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0 || u.flying) continue;
          if (!isEnemy(sim, pool.team, u.team)) continue;
          const lim = pool.radius + (u.radius ?? 0.5);
          if (Math.hypot(u.x - pool.x, u.z - pool.z) <= lim) {
            dealUnitDamage(sim, u, dps * stepDt, null, { projectile: 'slag' });
            u.slagSlowTimer = Math.max(u.slagSlowTimer ?? 0, 0.35);
            u.slagSlowMult = Math.min(u.slagSlowMult ?? 1.0, slowMult);
          }
        }

        // Scorch Vitrix roots and crystals on impacted tiles
        if (cs) {
          const centerX = tileAxis(pool.x),
            centerZ = tileAxis(pool.z);
          let scorched = false;
          forEachDiscTile(sim, centerX, centerZ, Math.ceil(pool.radius / TILE_SIZE), false, (cx, cz, idx) => {
            const w = tileToWorldSafe(sim, cx, cz);
            if (Math.hypot(w.x - pool.x, w.z - pool.z) > pool.radius) return;
            if (cs.roots[idx] > 0) {
              cs.roots[idx] = Math.max(0, cs.roots[idx] - C.slagRootScorchRate * stepDt);
              scorched = true;
            }
            if (cs.amount[idx] > 0) {
              const sub = Math.max(1, Math.round(C.slagCrystalScorchRate * stepDt));
              const nextAmt = Math.max(0, cs.amount[idx] - sub);
              cs.amount[idx] = nextAmt;
              if (nextAmt === 0) {
                cs.variant[idx] = 0;
                if (cs.growthScale) cs.growthScale[idx] = 0;
              }
              scorched = true;
            }
          });
          if (scorched) cs._dirty = true;
        }
      }
      if (pool.life <= 0) {
        pools.splice(i, 1);
      }
    }
  }
}

/**
 * Ironbloom `scout` heals nearby damaged friendly vehicles within 4.0 units at +6 HP/s.
 * Returns total HP healed during this tick.
 */
export function applyCybertruckWeldAura(
  sim: FactionMechanicsSimLike,
  u: FactionUnitLike | null | undefined,
  dt: number,
  candidates: readonly FactionUnitLike[] = sim?.units ?? []
): number {
  if (!sim || !u || u.hp <= 0 || dt <= 0) return 0;
  if (u.type !== 'scout') return 0;
  if (getTeamFaction(sim, u.team) !== 'ironbloom') return 0;
  if ((u.empTimer ?? 0) > 0) return 0;

  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  const maxHeal = C.weldAuraHealPerSec * dt;
  let totalHealed = 0;
  const units = candidates;
  for (let i = 0; i < units.length; i++) {
    const other = units[i];
    if (!other || other.id === u.id || other.hp <= 0 || other.hp >= other.maxHp) continue;
    const dx = other.x - u.x,
      dz = other.z - u.z;
    if (Math.abs(dx) > C.weldAuraRadius || Math.abs(dz) > C.weldAuraRadius) continue;
    // A ceasefire does not authorize spending Alloy on the other army.
    if (other.team !== u.team) {
      const allied = sim.isAllyTeam?.(u.team, other.team) ?? !isEnemy(sim, u.team, other.team);
      if (!allied) continue;
    }
    if (!isVehicleUnit(other)) continue;
    if (Math.hypot(dx, dz) <= C.weldAuraRadius) {
      const requested = Math.min(other.maxHp - other.hp, maxHeal);
      const healed = spendRepairAlloy(sim, u.team, requested, REPAIR_CONFIG.fieldAlloyPerHp, dt);
      if (healed <= 0) break;
      other.hp += healed;
      totalHealed += healed;
    }
  }
  return totalHealed;
}

/**
 * Ironbloom `railgun` damages every enemy unit & building within 1.1 perpendicular distance
 * along the segment from muzzle to target (with 0.75x falloff on secondary pierced targets).
 * Returns IDs of all secondary pierced targets.
 */
export function applyLinePiercingSabot(
  sim: FactionMechanicsSimLike,
  attacker: FactionUnitLike | null | undefined,
  weapon: Partial<WeaponDef> | null | undefined,
  target: FactionUnitLike | FactionBuildingLike | null | undefined,
  dmg: number
): number[] {
  if (!sim || !attacker || !target || dmg <= 0) return [];
  if (attacker.type !== 'railgun' || getTeamFaction(sim, attacker.team) !== 'ironbloom') return [];

  const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
  const dx = target.x - attacker.x;
  const dz = target.z - attacker.z;
  const totalLen = Math.hypot(dx, dz);
  if (totalLen < 1e-4) return [];

  const muzzleOffset = Math.min(totalLen * 0.25, (attacker.radius ?? 0.88) + 0.5);
  const mx = attacker.x + (dx / totalLen) * muzzleOffset;
  const mz = attacker.z + (dz / totalLen) * muzzleOffset;
  const secondaryDmg = dmg * C.sabotSecondaryMult;
  const piercedIds: number[] = [];

  forEachAliveUnit(
    sim,
    { team: attacker.team, relation: 'enemy', groundOnly: !weapon?.canHitAir, excludeId: target.id },
    (u) => {
      if (u.id === attacker.id) return;
      const { dist, t } = pointToSegmentDistAndT(u.x, u.z, mx, mz, target.x, target.z);
      if (t >= 0 && t <= 1 && dist <= C.sabotPerpRadius) {
        dealWeaponHit(sim, u, secondaryDmg, weapon, attacker);
        piercedIds.push(u.id);
      }
    }
  );

  forEachAliveBuilding(sim, { team: attacker.team, relation: 'enemy', excludeId: target.id }, (b) => {
    const { dist, t } = pointToSegmentDistAndT(b.x, b.z, mx, mz, target.x, target.z);
    if (t >= 0 && t <= 1 && dist <= C.sabotPerpRadius) {
      dealWeaponHit(sim, b, secondaryDmg, weapon, attacker);
      piercedIds.push(b.id);
    }
  });

  return piercedIds;
}

// ============================================================================
// 2. GLASSBONE COLLECTIVE
// ============================================================================

/**
 * Rebuilds deterministic list of Photonic Lattice conduit links (<= 16 tiles) between online
 * Glassbone `yard`, `power`, `relay_pylon`, and `obelisk` structures, assigning `harmonicTier` (0..3)
 * on each node and updating `sim.photonicLinks`.
 */
export function rebuildPhotonicLattice(sim: FactionMechanicsSimLike, team: number): PhotonicLinkEntry[] {
  if (!sim) return [];
  const C = FACTION_MECHANICS_CONSTANTS.glassbone;
  const existing = sim.photonicLinks || [];
  const preserved: PhotonicLinkEntry[] = [];
  for (let i = 0; i < existing.length; i++) {
    if (existing[i] && existing[i].team !== team) preserved.push(existing[i]);
  }

  const buildings = sim.buildings || [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && b.team === team) b.harmonicTier = 0;
  }

  if (getTeamFaction(sim, team) !== 'glassbone') {
    sim.photonicLinks = preserved;
    return [];
  }

  const nodes: FactionBuildingLike[] = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.team !== team || !isBuildingOnline(b)) continue;
    if (PHOTONIC_NODE_TYPES.has(b.type)) nodes.push(b);
  }
  nodes.sort((a, b) => a.id - b.id);

  const maxWorldDist = C.photonicLinkMaxTiles * TILE_SIZE;
  const degree = scratch(sim).degrees;
  degree.clear();
  const teamLinks: PhotonicLinkEntry[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      if (Math.hypot(b.x - a.x, b.z - a.z) <= maxWorldDist) {
        degree.set(a.id, (degree.get(a.id) ?? 0) + 1);
        degree.set(b.id, (degree.get(b.id) ?? 0) + 1);
        teamLinks.push({
          team,
          fromId: a.id,
          toId: b.id,
          x0: a.x,
          y0: (a.y ?? getHeightSafe(sim, a.x, a.z)) + 2.2,
          z0: a.z,
          x1: b.x,
          y1: (b.y ?? getHeightSafe(sim, b.x, b.z)) + 2.2,
          z1: b.z,
          tier: 1,
        });
      }
    }
  }

  const tierById = degree;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const t = clamp(degree.get(n.id) ?? 0, 0, C.photonicMaxTier);
    n.harmonicTier = t;
    tierById.set(n.id, t);
  }
  for (let i = 0; i < teamLinks.length; i++) {
    const lk = teamLinks[i];
    lk.tier = clamp(Math.max(tierById.get(lk.fromId) ?? 1, tierById.get(lk.toId) ?? 1), 1, C.photonicMaxTier);
  }

  sim.photonicLinks = [...preserved, ...teamLinks];
  return teamLinks;
}

/**
 * Manages Optical Cloak for Glassbone stealth units (`droid`, `scout`, `tank`, `gunship`)
 * or any Glassbone unit stationary inside a friendly `relay_pylon`'s 10-tile Optical Veil.
 */
export function stepOpticalCloak(
  sim: FactionMechanicsSimLike,
  u: FactionUnitLike | null | undefined,
  dt: number
): boolean {
  if (!sim || !u || u.hp <= 0 || dt < 0) return false;
  if (getTeamFaction(sim, u.team) !== 'glassbone') return false;

  const C = FACTION_MECHANICS_CONSTANTS.glassbone;
  const revealed =
    (u.exposedTimer ?? 0) > 0 || (u.firingRevealTimer ?? 0) > 0 || u.hasRelicId != null || (u.empTimer ?? 0) > 0;
  if (revealed) {
    u.stealthed = false;
    u.cloakTimer = 0;
    return false;
  }

  let eligible = GLASSBONE_STEALTH_UNITS.has(u.type);
  if (!eligible) {
    const stationary = !u.moveGoal && Math.hypot(u.vx ?? 0, u.vz ?? 0) < 0.15;
    if (stationary) {
      const veilWorld = C.opticalVeilTiles * TILE_SIZE;
      const buildings = nearbyBuildings(sim, u.x, u.z, veilWorld);
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b || b.type !== 'relay_pylon' || !isBuildingOnline(b)) continue;
        if (isEnemy(sim, u.team, b.team)) continue;
        if (Math.hypot(b.x - u.x, b.z - u.z) <= veilWorld) {
          eligible = true;
          break;
        }
      }
    }
  }

  if (!eligible) {
    u.stealthed = false;
    u.cloakTimer = 0;
    return false;
  }

  const doc = getDoctrine(sim, u.team);
  const delay = doc?.fastCloak ? C.fastCloakDelaySec : C.cloakDelaySec;
  u.cloakTimer = Math.min(delay, (u.cloakTimer ?? 0) + dt);
  if (u.cloakTimer >= delay) {
    u.stealthed = true;
    return true;
  }
  u.stealthed = false;
  return false;
}

/**
 * Consumes Optical Cloak on first attack breaking stealth, returning 1.35x (or 1.50x with `fastCloak`).
 */
export function consumeCloakBurstMult(
  u: FactionUnitLike | null | undefined,
  doc: FactionDoctrineFlags | null | undefined = null
): number {
  if (!u || !u.stealthed) return 1.0;
  const C = FACTION_MECHANICS_CONSTANTS.glassbone;
  u.stealthed = false;
  u.cloakTimer = 0;
  u.firingRevealTimer = Math.max(u.firingRevealTimer ?? 0, 2.0);
  return doc?.fastCloak ? C.fastCloakBurstMult : C.cloakBurstMult;
}

/**
 * Resolves Glassbone Prism feeder amplification (up to 2 idle friendly `obelisk`/`relay_pylon`
 * within 11 tiles adding +25% damage each) and native beam splitting (2 secondary enemies,
 * +1 with 2 Singularity Cores or `mobilePrismConduit` doctrine, within 6.5 tiles for 45% dmg each).
 */
export function resolveGlassbonePrismRefraction(
  sim: FactionMechanicsSimLike,
  attacker: (FactionUnitLike | FactionBuildingLike) | null | undefined,
  weapon: Partial<WeaponDef> | null | undefined,
  primaryTarget: (FactionUnitLike | FactionBuildingLike) | null | undefined,
  dmg: number
): PrismRefractionResult {
  const noop: PrismRefractionResult = { amplifiedDmg: dmg, bonusDmg: 0, feederCount: 0, splitTargetIds: [] };
  if (!sim || !attacker || !weapon || !primaryTarget || dmg <= 0) return noop;
  if (getTeamFaction(sim, attacker.team) !== 'glassbone') return noop;
  if (weapon.projectile !== 'prism' && weapon.projectile !== 'rail') return noop;

  const C = FACTION_MECHANICS_CONSTANTS.glassbone;
  const feederMaxDist = C.prismFeederRadiusTiles * TILE_SIZE;
  const buildings = sim.buildings || [];
  const candidateFeeders: Array<{ b: FactionBuildingLike; dist: number }> = [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.id === attacker.id || b.team !== attacker.team || !isBuildingOnline(b)) continue;
    const isIdleObelisk = b.type === 'obelisk' && (b.cooldown ?? 0) <= 0;
    const isRelay = b.type === 'relay_pylon';
    if (!isIdleObelisk && !isRelay) continue;
    const dist = Math.hypot(b.x - attacker.x, b.z - attacker.z);
    if (dist <= feederMaxDist) {
      candidateFeeders.push({ b, dist });
    }
  }
  candidateFeeders.sort((a, b) => a.dist - b.dist || a.b.id - b.b.id);

  const feeders = candidateFeeders.slice(0, C.prismFeederMaxCount);
  const ay = (attacker.y ?? getHeightSafe(sim, attacker.x, attacker.z)) + 2.0;
  for (let i = 0; i < feeders.length; i++) {
    const f = feeders[i].b;
    const fy = (f.y ?? getHeightSafe(sim, f.x, f.z)) + 2.6;
    pushBeamSafe(sim, {
      kind: 'prism',
      x0: f.x,
      y0: fy,
      z0: f.z,
      x1: attacker.x,
      y1: ay,
      z1: attacker.z,
      team: attacker.team,
      life: 0.24,
      maxLife: 0.24,
    });
    if (f.type === 'obelisk') {
      f.cooldown = Math.max(f.cooldown ?? 0, C.prismFeederObeliskCooldown);
    }
  }

  const amplifiedDmg = dmg * (1 + C.prismFeederBonusPerNode * feeders.length);
  const doc = getDoctrine(sim, attacker.team);
  const bonusSplit =
    getRelicCoreCount(sim, attacker.team) >= 2 || Boolean(doc?.mobilePrismConduit) ? C.prismBonusSplitCount : 0;
  const maxSplits = C.prismBaseSplitCount + bonusSplit;
  const splitMaxDist = C.prismSplitRadiusTiles * TILE_SIZE;

  const candidates: Array<{ entity: FactionUnitLike | FactionBuildingLike; dist: number }> = [];
  forEachAliveUnit(
    sim,
    {
      team: attacker.team,
      relation: 'enemy',
      groundOnly: !weapon.canHitAir,
      excludeId: primaryTarget.id,
      cx: primaryTarget.x,
      cz: primaryTarget.z,
      radius: splitMaxDist,
      radiusScale: 0,
    },
    (u, dist) => {
      candidates.push({ entity: u, dist });
    }
  );
  forEachAliveBuilding(
    sim,
    {
      team: attacker.team,
      relation: 'enemy',
      excludeId: primaryTarget.id,
      cx: primaryTarget.x,
      cz: primaryTarget.z,
      radius: splitMaxDist,
      radiusScale: 0,
    },
    (b, dist) => {
      candidates.push({ entity: b, dist });
    }
  );
  candidates.sort((a, b) => a.dist - b.dist || a.entity.id - b.entity.id);

  const splitDmg = amplifiedDmg * C.prismSplitDamageMult;
  const py = (primaryTarget.y ?? getHeightSafe(sim, primaryTarget.x, primaryTarget.z)) + 1.0;
  const splitTargetIds: number[] = [];
  const splitBeamKind = weapon.projectile === 'rail' ? 'rail' : 'prism';

  for (let i = 0; i < Math.min(maxSplits, candidates.length); i++) {
    const sec = candidates[i].entity;
    const sy = (sec.y ?? getHeightSafe(sim, sec.x, sec.z)) + 0.9;
    pushBeamSafe(sim, {
      kind: splitBeamKind,
      x0: primaryTarget.x,
      y0: py,
      z0: primaryTarget.z,
      x1: sec.x,
      y1: sy,
      z1: sec.z,
      team: attacker.team,
      life: 0.28,
      maxLife: 0.28,
    });
    dealWeaponHit(sim, sec, splitDmg, weapon, attacker);
    splitTargetIds.push(sec.id);
  }

  return {
    amplifiedDmg,
    bonusDmg: amplifiedDmg - dmg,
    feederCount: feeders.length,
    splitTargetIds,
  };
}

/**
 * Under `mirageDecoy` doctrine, when a Glassbone `tank`/`railgun` drops below 40% HP
 * with `mirageDecoyCooldown <= 0`, spawns a 6.0s low-damage holographic decoy unit nearby
 * and immediately cloaks the real unit (30s cooldown).
 */
export function tryTriggerMirageDecoy(
  sim: FactionMechanicsSimLike,
  unit: FactionUnitLike | null | undefined
): FactionUnitLike | null {
  if (!sim || !unit || unit.hp <= 0 || unit.isDecoy) return null;
  if (getTeamFaction(sim, unit.team) !== 'glassbone') return null;
  if (unit.type !== 'tank' && unit.type !== 'railgun') return null;

  const doc = getDoctrine(sim, unit.team);
  if (!doc?.mirageDecoy) return null;

  const C = FACTION_MECHANICS_CONSTANTS.glassbone;
  if (unit.hp >= unit.maxHp * C.mirageDecoyHpThreshold) return null;
  if ((unit.mirageDecoyCooldown ?? 0) > 0) return null;

  unit.mirageDecoyCooldown = C.mirageDecoyCooldown;
  unit.stealthed = true;
  unit.cloakTimer = C.cloakDelaySec;
  unit.firingRevealTimer = 0;
  unit.exposedTimer = 0;

  const angle = (unit.yaw ?? 0) + (rngNext(sim, 0.5) >= 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5);
  const dx = clamp(unit.x + Math.sin(angle) * 2.2, 2, WORLD_SIZE - 2);
  const dz = clamp(unit.z + Math.cos(angle) * 2.2, 2, WORLD_SIZE - 2);

  let decoy: FactionUnitLike | null = null;
  if (typeof sim.spawnUnit === 'function') {
    decoy = sim.spawnUnit(unit.team, unit.type, dx, dz, unit.yaw ?? 0);
  } else {
    const def = UNITS[unit.type];
    decoy = {
      id: nextEntityIdSafe(sim),
      kind: 'unit',
      type: unit.type,
      category: unit.category ?? def?.category ?? 'vehicle',
      team: unit.team,
      x: dx,
      y: getHeightSafe(sim, dx, dz),
      z: dz,
      yaw: unit.yaw ?? 0,
      hp: Math.max(1, Math.round(unit.maxHp * C.mirageDecoyHpFrac)),
      maxHp: Math.max(1, Math.round(unit.maxHp * C.mirageDecoyHpFrac)),
      radius: unit.radius ?? def?.radius ?? 0.82,
      speed: unit.speed ?? def?.speed ?? 5.0,
      weapon: def?.weapon ? { ...def.weapon } : unit.weapon ? { ...unit.weapon } : null,
      stealthed: false,
    };
    sim.units.push(decoy);
    sim.unitById?.set(decoy.id, decoy);
  }

  if (!decoy) return null;
  decoy.isDecoy = true;
  decoy.decoyTimer = C.mirageDecoyDuration;
  decoy.decoyDamageMult = C.mirageDecoyDamageMult;
  decoy.decoyOwnerId = unit.id;
  decoy.maxHp = Math.max(1, Math.round(unit.maxHp * C.mirageDecoyHpFrac));
  decoy.hp = decoy.maxHp;
  decoy.popCost = 0;
  decoy.stealthed = false;
  return decoy;
}

/** Ticks Mirage Decoy lifetimes & unit decoy cooldowns. */
export function stepMirageDecoys(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const units = sim.units || [];
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i];
    if (!u) continue;
    if ((u.mirageDecoyCooldown ?? 0) > 0) {
      u.mirageDecoyCooldown = Math.max(0, u.mirageDecoyCooldown! - dt);
    }
    if (u.isDecoy && u.hp > 0) {
      u.decoyTimer = Math.max(0, (u.decoyTimer ?? 0) - dt);
      if (u.decoyTimer <= 0) {
        u.hp = 0;
        sim.unitById?.delete(u.id);
        units.splice(i, 1);
      }
    }
  }
}

// ============================================================================
// 3. CHITIN COVENANT
// ============================================================================

// Cache only disc geometry. Root health, terrain and obstacles can change
// every tick, including immediately after an explosion at a stationary base.
const rootDiscs = new WeakMap<object, { cx: number; cz: number; rTiles: number; indices: number[] }>();
function seedRootsInRadius(
  owner: object,
  sim: FactionMechanicsSimLike,
  cx: number,
  cz: number,
  rTiles: number,
  floor: number
): void {
  const cs = sim.crystalSim;
  if (!cs) return;
  const f32Floor = Math.fround(floor) < floor ? Math.fround(floor + 1e-6) : floor;
  const walkGrid = sim.map?.walkGrid;
  const bldGrid = sim.pathfinder?.buildingGrid;
  const { roots, rootVariant } = cs;
  let disc = rootDiscs.get(owner);
  if (!disc || disc.cx !== cx || disc.cz !== cz || disc.rTiles !== rTiles) {
    disc = { cx, cz, rTiles, indices: disc?.indices ?? [] };
    disc.indices.length = 0;
    for (let dz = -rTiles; dz <= rTiles; dz++) {
      const z = cz + dz;
      if (z < 0 || z >= MAP_SIZE) continue;
      const extent = Math.floor(Math.sqrt(rTiles * rTiles - dz * dz));
      const end = Math.min(MAP_SIZE - 1, cx + extent);
      for (let x = Math.max(0, cx - extent); x <= end; x++)
        if (inBoundsSafe(sim, x, z)) disc.indices.push(z * MAP_SIZE + x);
    }
    rootDiscs.set(owner, disc);
  }
  let dirty = false;
  for (const idx of disc.indices) {
    if (!(roots[idx] < f32Floor)) continue;
    if ((walkGrid && walkGrid[idx] === 0) || (bldGrid && bldGrid[idx] !== 0)) continue;
    roots[idx] = f32Floor;
    if (rootVariant && rootVariant[idx] === 0) rootVariant[idx] = CRYSTAL_VIRIDIAN;
    dirty = true;
  }
  if (dirty) cs._dirty = true;
}

function germinateViridianNear(sim: FactionMechanicsSimLike, cx: number, cz: number, rTiles: number): boolean {
  const cs = sim.crystalSim;
  if (!cs) return false;
  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  const bldGrid = sim.pathfinder?.buildingGrid ?? null;
  const obsGrid = sim.crystalObstructGrid ?? sim.pathfinder?.propGrid ?? null;
  const walkGrid = sim.map?.walkGrid;

  const candidates: number[] = [];
  for (let dz = -rTiles; dz <= rTiles; dz++) {
    for (let dx = -rTiles; dx <= rTiles; dx++) {
      const d2 = dx * dx + dz * dz;
      if (d2 < 4 || d2 > rTiles * rTiles) continue;
      const tx = cx + dx;
      const tz = cz + dz;
      if (!inBoundsSafe(sim, tx, tz)) continue;
      const idx = tz * MAP_SIZE + tx;
      if (cs.canTileGrowCrystal && !cs.canTileGrowCrystal(tx, tz, bldGrid, obsGrid, true)) continue;
      if (!cs.canTileGrowCrystal) {
        if (walkGrid && walkGrid[idx] === 0) continue;
        if (bldGrid && bldGrid[idx] !== 0) continue;
      }
      if (cs.variant[idx] !== 0 && cs.variant[idx] !== CRYSTAL_VIRIDIAN) continue;
      if (cs.amount[idx] < CRYSTAL_CONFIG.viridianMaxAmount) {
        candidates.push(idx);
      }
    }
  }
  if (candidates.length === 0) return false;
  const pickIdx = candidates[Math.floor(rngNext(sim, 0) * candidates.length) % candidates.length];
  if (cs.amount[pickIdx] === 0) {
    cs.amount[pickIdx] = C.germinationSeedAmount;
    cs.variant[pickIdx] = CRYSTAL_VIRIDIAN;
    if (cs.rootVariant) cs.rootVariant[pickIdx] = CRYSTAL_VIRIDIAN;
    if (cs.growthScale) cs.growthScale[pickIdx] = 0.35;
  } else {
    cs.amount[pickIdx] = Math.min(CRYSTAL_CONFIG.viridianMaxAmount, cs.amount[pickIdx] + C.germinationGrowAmount);
  }
  cs.roots[pickIdx] = Math.max(cs.roots[pickIdx], 0.55);
  cs._dirty = true;
  return true;
}

/**
 * Chitin `yard`, `refinery`, `relay_pylon`, `sleeper`, and moving `leviathan` seed
 * `crystalSim.roots` (>= 0.35) in an 8..12 tile radius, slowly germinate harvestable
 * Viridian Vitrix crystals around `refinery` and `relay_pylon` (2x with `voltaicImmune`),
 * and passively heal all Chitin structures +6 HP/s (+12 HP/s on roots).
 */
export function stepChitinMycelialCultivation(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  const cs = sim.crystalSim;

  forEachAliveBuilding(sim, {}, (b) => {
    if (getTeamFaction(sim, b.team) !== 'chitin') return;

    // Passive structure regeneration (+6 HP/s base, +12 HP/s on Vitrix roots)
    if (b.type !== 'wonder' && (b.buildProgress ?? 1.0) >= 1.0 && b.hp < b.maxHp) {
      let onRoots = false;
      if (cs) {
        const tileX = tileAxis(b.x),
          tileZ = tileAxis(b.z);
        const idx = tileZ * MAP_SIZE + tileX;
        if (cs.roots[idx] >= 0.15 || cs.amount[idx] > 0) {
          onRoots = true;
        }
      }
      const regenRate = onRoots ? C.structureRegenOnRoots : C.structureRegenBase;
      b.hp += spendRepairAlloy(sim, b.team, Math.min(b.maxHp - b.hp, regenRate * dt), REPAIR_CONFIG.selfAlloyPerHp, dt);
    }

    if (!isBuildingOnline(b) || !cs) return;
    const radius = C.cultivationRadiiTiles[b.type as keyof typeof C.cultivationRadiiTiles];
    if (!radius) return;

    const tileX = tileAxis(b.x),
      tileZ = tileAxis(b.z);
    seedRootsInRadius(b, sim, tileX, tileZ, radius, C.rootSeedFloor);

    if (b.type === 'refinery' || b.type === 'relay_pylon') {
      const doc = getDoctrine(sim, b.team);
      const speedMult = doc?.voltaicImmune ? 2.0 : 1.0;
      b._cultivateAccum = (b._cultivateAccum ?? 0) + dt * speedMult;
      while (b._cultivateAccum >= C.germinationIntervalSec) {
        b._cultivateAccum -= C.germinationIntervalSec;
        germinateViridianNear(sim, tileX, tileZ, radius);
      }
    }
  });

  // Moving Chitin Leviathan seeds roots in 8-tile radius
  if (cs) {
    forEachAliveUnit(sim, {}, (u) => {
      if (u.type !== 'leviathan' || getTeamFaction(sim, u.team) !== 'chitin') return;
      const moving = Math.hypot(u.vx ?? 0, u.vz ?? 0) > 0.1 || u.moveGoal != null;
      if (!moving) return;
      const tileX = tileAxis(u.x),
        tileZ = tileAxis(u.z);
      seedRootsInRadius(u, sim, tileX, tileZ, C.cultivationRadiiTiles.leviathan, C.rootSeedFloor);
    });
  }
}

/**
 * Adds up to 3 Corrosive Bile stacks (`corrosionTimer = 5.0`).
 */
export function applyCorrosiveBile(
  target: Pick<FactionUnitLike, 'corrosionStacks' | 'corrosionTimer'> | null | undefined,
  stacks = 1
): number {
  if (!target) return 0;
  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  const add = Math.max(0, Math.floor(stacks));
  const next = clamp((target.corrosionStacks ?? 0) + add, 0, C.corrosionMaxStacks);
  target.corrosionStacks = next;
  if (next > 0) {
    target.corrosionTimer = C.corrosionDuration;
  }
  return next;
}

/**
 * Returns `1 + 0.12 * corrosionStacks` (up to 1.36x damage taken, bypassing armor).
 */
export function getCorrosionDamageTakenMult(
  target: Pick<FactionUnitLike, 'corrosionStacks'> | null | undefined
): number {
  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  const stacks = clamp(Math.floor(target?.corrosionStacks ?? 0), 0, C.corrosionMaxStacks);
  return 1 + C.corrosionDamageTakenPerStack * stacks;
}

// Combat's spatial grid predates separation, airlifts, and deaths. Re-index
// ground targets lazily after corrosion. Include one full leap in each cell
// so later droids still see earlier leapers in the adjacent nine cells.
const CHITIN = FACTION_MECHANICS_CONSTANTS.chitin;
const POUNCE_CELL_SIZE = (CHITIN.pounceRangeTiles + CHITIN.pounceLungeTiles) * TILE_SIZE + 1e-6;
const POUNCE_DIM = Math.ceil(WORLD_SIZE / POUNCE_CELL_SIZE);
interface PounceIndex {
  heads: Int32Array;
  next: Int32Array;
}
const pounceIndices = new WeakMap<FactionUnitLike[], PounceIndex>();

function pounceCell(coord: number): number {
  return clamp(Math.floor(coord / POUNCE_CELL_SIZE), 0, POUNCE_DIM - 1);
}

function indexPounceTargets(units: FactionUnitLike[]): PounceIndex {
  let index = pounceIndices.get(units);
  if (!index) {
    index = { heads: new Int32Array(POUNCE_DIM * POUNCE_DIM), next: new Int32Array(units.length) };
    pounceIndices.set(units, index);
  }
  if (index.next.length < units.length) index.next = new Int32Array(units.length * 2);
  const { heads, next } = index;
  heads.fill(-1);
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0 || u.flying) continue;
    const cell = pounceCell(u.z) * POUNCE_DIM + pounceCell(u.x);
    next[i] = heads[cell];
    heads[cell] = i;
  }
  return index;
}

function findPounceTarget(
  sim: FactionMechanicsSimLike,
  u: FactionUnitLike,
  index: PounceIndex
): FactionUnitLike | null {
  const { heads, next } = index;
  const cx = pounceCell(u.x);
  const cz = pounceCell(u.z);
  let bestIdx = -1;
  let bestDist = CHITIN.pounceRangeTiles * TILE_SIZE;
  for (let z = Math.max(0, cz - 1); z <= Math.min(POUNCE_DIM - 1, cz + 1); z++) {
    for (let x = Math.max(0, cx - 1); x <= Math.min(POUNCE_DIM - 1, cx + 1); x++) {
      for (let j = heads[z * POUNCE_DIM + x]; j >= 0; j = next[j]) {
        const other = sim.units[j];
        if (other.team === u.team) continue;
        const dx = other.x - u.x;
        const dz = other.z - u.z;
        if (Math.abs(dx) > bestDist || Math.abs(dz) > bestDist) continue;
        if (!isEnemy(sim, u.team, other.team)) continue;
        const d = Math.hypot(dx, dz);
        // The ordered scan picks the last unit on an exact tie.
        if (d > 1.8 && (d < bestDist || (d === bestDist && j > bestIdx))) {
          bestDist = d;
          bestIdx = j;
        }
      }
    }
  }
  return bestIdx < 0 ? null : sim.units[bestIdx];
}

// A cocoon keeps its unit id. Both the host and a guest that already owns
// the old row need the same chassis a fresh spawn or save restore gets.
export function applyChitinForm(u: FactionUnitLike, type: string, research?: ReadonlySet<string>) {
  const def = resolveUnitDef(type, 'chitin');
  if (!def) return;
  u.type = type;
  u.category = def.category;
  u.speed = def.speed * FACTIONS.chitin.speedMult;
  u.turnRate = def.turnRate;
  u.radius = def.radius;
  u.sight = def.sight + (research?.has('upg_sensors') ? 3 : 0) + (research?.has('upg_sat_optics') ? 4 : 0);
  u.radResist = FACTIONS.chitin.vitrixImmune ? 1 : def.radResist;
  u.popCost = def.popCost;
  u.weapon = def.weapon ? { ...def.weapon } : null;
  u.maglev = !!def.maglev;
  u.hoverOffset = def.hoverOffset || 0;
  u.canCrossWater = !!def.canCrossWater;
  u.movementClass = groundMoveCode(def) ? 'hover' : 'ground';
  return def;
}

/**
 * Ticks Corrosive Bile (6 DPS per stack), runs Chitin Mantis Stalker (`droid`) auto
 * Pounce Leap (6.0-tile lunge onto targets within 7.0 range, 8.0s CD), and ticks
 * Cocoon Morph (`4.5s` armored cocoon turning `droid` -> `purge` or `tank` -> `siege`/`railgun`).
 */
export function stepChitinCombatPassives(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  const units = sim.units || [];

  // 1. Tick Corrosive Bile on units & buildings
  forEachAliveUnit(sim, {}, (u) => tickEntityCorrosion(sim, u, false, dt));
  forEachAliveBuilding(sim, {}, (b) => tickEntityCorrosion(sim, b, true, dt));

  // 2. Mantis Stalker Pounce Leap & Cocoon Morphing
  let pounceIndex: PounceIndex | undefined;
  const pounceMaxLunge = C.pounceLungeTiles * TILE_SIZE;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0) continue;
    if (getTeamFaction(sim, u.team) !== 'chitin') continue;

    // Cocoon Morph tick
    const morphDest = u.morphTargetType ?? u.morphTarget;
    if (morphDest && (u.morphing || (u.morphProgress ?? 0) > 0)) {
      u.vx = 0;
      u.vz = 0;
      u.moveGoal = null;
      if (Array.isArray(u.path)) u.path = [];
      u.morphArmorMult = C.morphCocoonArmorMult;
      const nextProg = Math.min(1.0, (u.morphProgress ?? 0) + dt / C.morphDurationSec);
      u.morphProgress = nextProg;

      if (nextProg >= 1.0) {
        const def = applyChitinForm(u, morphDest, sim.teams[u.team]?.research);
        const hpRatio = clamp(u.hp / Math.max(1, u.maxHp), 0.1, 1.0);
        const facHpMult = sim.getFaction?.(u.team)?.hpMult ?? 1.0;
        if (def) {
          u.maxHp = Math.round(def.hp * facHpMult);
          u.hp = Math.max(1, Math.round(u.maxHp * hpRatio));
          u.y = movementHeight(sim, u, u.x, u.z);
        }
        u.morphTargetType = null;
        u.morphTarget = null;
        u.morphProgress = 0;
        u.morphing = false;
        u.morphArmorMult = 1.0;
        sim.pushEffect?.({
          type: 'morph_complete',
          x: u.x,
          y: getHeightSafe(sim, u.x, u.z) + 0.6,
          z: u.z,
          radius: 2.0,
          life: 0.55,
          maxLife: 0.55,
        });
      }
      continue;
    }

    // Mantis Stalker (droid) auto Pounce Leap
    if (u.type === 'droid' && (u.empTimer ?? 0) <= 0) {
      const nextLeapCd = Math.max(0, (u.leapCooldown ?? u.pounceCooldown ?? 0) - dt);
      u.leapCooldown = nextLeapCd;
      u.pounceCooldown = nextLeapCd;
      if (nextLeapCd <= 0) {
        pounceIndex ??= indexPounceTargets(units);
        const bestTarget = findPounceTarget(sim, u, pounceIndex);
        if (bestTarget) {
          const dx = bestTarget.x - u.x;
          const dz = bestTarget.z - u.z;
          const dist = Math.hypot(dx, dz);
          const stopPad = (u.radius ?? 0.36) + (bestTarget.radius ?? 0.5) + 0.35;
          const lunge = Math.min(pounceMaxLunge, Math.max(0, dist - stopPad));
          if (lunge > 0.2) {
            const x = clamp(u.x + (dx / dist) * lunge, 1, WORLD_SIZE - 1);
            const z = clamp(u.z + (dz / dist) * lunge, 1, WORLD_SIZE - 1);
            if (!displaceGroundUnit(sim, u, x, z, true)) continue;
            u.yaw = Math.atan2(dx, dz);
            u.leapCooldown = C.pounceCooldownSec;
            u.pounceCooldown = C.pounceCooldownSec;
            sim.pushEffect?.({
              type: 'pounce_leap',
              x: u.x,
              y: (u.y ?? 0) + 0.5,
              z: u.z,
              radius: 1.4,
              life: 0.35,
              maxLife: 0.35,
            });
          }
        }
      }
    }
  }
}

/**
 * Validates Chitin team, charges delta VTX/Alloy cost, and initiates 4.5s armored cocoon morph:
 * `droid` -> `purge`, `tank` -> `siege` | `railgun`.
 */
export function startChitinMorph(
  sim: FactionMechanicsSimLike,
  team: number,
  unitIds: number | readonly number[],
  morphType: 'purge' | 'siege' | 'railgun' | string
): boolean {
  if (!sim || getTeamFaction(sim, team) !== 'chitin') return false;
  const ts = sim.teams?.[team];
  const toDef = UNITS[morphType];
  if (!ts || !toDef) return false;

  const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
  if (ids.length === 0) return false;
  const idSet = new Set<number>(ids);

  const C = FACTION_MECHANICS_CONSTANTS.chitin;
  let startedAny = false;
  const units = sim.units || [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0 || u.team !== team || !idSet.has(u.id)) continue;
    if (u.morphing || (u.morphProgress ?? 0) > 0) continue;

    const validPath =
      (u.type === 'droid' && morphType === 'purge') ||
      (u.type === 'tank' && (morphType === 'siege' || morphType === 'railgun'));
    if (!validPath) continue;
    if (!canExecuteChitinMorph(sim as unknown as CampaignRosterSimLike, team, u.type, morphType)) continue;

    const fromDef = UNITS[u.type];
    const fromVtx =
      typeof sim.getEffectiveCost === 'function'
        ? sim.getEffectiveCost(team, fromDef?.cost ?? 0, 'unit')
        : (fromDef?.cost ?? 0);
    const toVtx =
      typeof sim.getEffectiveCost === 'function' ? sim.getEffectiveCost(team, toDef.cost, 'unit') : toDef.cost;
    const fromAlloy =
      typeof sim.getEffectiveCost === 'function'
        ? sim.getEffectiveCost(team, fromDef?.alloyCost ?? 0, 'unit')
        : (fromDef?.alloyCost ?? 0);
    const toAlloy =
      typeof sim.getEffectiveCost === 'function'
        ? sim.getEffectiveCost(team, toDef.alloyCost ?? 0, 'unit')
        : (toDef.alloyCost ?? 0);

    const deltaCredits = Math.max(0, toVtx - fromVtx);
    const deltaAlloy = Math.max(0, toAlloy - fromAlloy);
    if ((ts.credits ?? 0) < deltaCredits || (ts.alloy ?? 0) < deltaAlloy) continue;

    ts.credits -= deltaCredits;
    ts.alloy = (ts.alloy ?? 0) - deltaAlloy;
    u.morphTargetType = morphType;
    u.morphTarget = morphType;
    u.morphing = true;
    u.morphProgress = 0.001;
    u.morphArmorMult = C.morphCocoonArmorMult;
    u.moveGoal = null;
    if (Array.isArray(u.path)) u.path = [];
    u.vx = 0;
    u.vz = 0;
    startedAny = true;
  }
  return startedAny;
}

/**
 * Volatile broodling death burst (3.8 radius, 34 damage + 1 Corrosive Bile stack) on Chitin
 * `tank`, `swarmer`, `sleeper` deaths (and all Chitin combat units under `deathSporelingsAll`
 * doctrine or 2+ Relics/Cores).
 */
export function spawnChitinDeathSporelings(
  sim: FactionMechanicsSimLike,
  unit: (FactionUnitLike | FactionBuildingLike) | null | undefined
): boolean {
  if (!sim || !unit) return false;
  if (getTeamFaction(sim, unit.team) !== 'chitin') return false;

  const doc = getDoctrine(sim, unit.team);
  const allCombatEligible = Boolean(doc?.deathSporelingsAll) || getRelicCoreCount(sim, unit.team) >= 2;
  const isNative = CHITIN_NATIVE_SPORELING_TYPES.has(unit.type);
  const isCombat = unit.kind !== 'building' && isCombatUnit(unit as FactionUnitLike);
  if (!isNative && !(allCombatEligible && isCombat)) return false;

  applySporelingBurstAt(sim, unit.team, unit.x, unit.z, unit, unit.id);
  return true;
}

/**
 * When Chitin kills an enemy unit standing on Vitrix roots/crystals, deposits 20% of victim
 * VTX cost directly to Chitin credits. Returns VTX credited.
 */
export function digestChitinBiomass(
  sim: FactionMechanicsSimLike,
  victim: FactionUnitLike | null | undefined,
  attacker: { team?: number } | null | undefined
): number {
  if (!sim || !victim || !attacker || attacker.team === undefined) return 0;
  if (getTeamFaction(sim, attacker.team) !== 'chitin') return 0;
  if (!isEnemy(sim, attacker.team, victim.team)) return 0;

  const cs = sim.crystalSim;
  if (!cs) return 0;
  const tileX = tileAxis(victim.x),
    tileZ = tileAxis(victim.z);
  const idx = tileZ * MAP_SIZE + tileX;
  if ((cs.roots[idx] ?? 0) <= 0.05 && (cs.amount[idx] ?? 0) <= 0) return 0;

  const baseCost = UNITS[victim.type]?.cost ?? 0;
  const creditGain = Math.round(baseCost * FACTION_MECHANICS_CONSTANTS.chitin.biomassDigestFraction);
  if (creditGain <= 0) return 0;

  creditResources(sim, attacker.team, creditGain, 0);
  return creditGain;
}

// ============================================================================
// 4. AURELIA DIRECTORATE
// ============================================================================

/**
 * Initializes personal Aegis shield (`maxShieldHp` = 35% of `maxHp`, or 50% under
 * `shieldCap50Pct` doctrine, and `shieldHp = maxShieldHp`) on Aurelia combat units and structures.
 */
export function initPersonalAegisShield(
  sim: FactionMechanicsSimLike,
  entity: (FactionUnitLike | FactionBuildingLike) | null | undefined
): number {
  if (!sim || !entity) return 0;
  if (getTeamFaction(sim, entity.team) !== 'aurelia') return 0;

  const isBuilding =
    entity.kind === 'building' || (!entity.kind && entity.type in BUILDINGS && !(entity.type in UNITS));
  if (!isBuilding && !isCombatUnit(entity as FactionUnitLike)) return 0;

  const C = FACTION_MECHANICS_CONSTANTS.aurelia;
  const doc = getDoctrine(sim, entity.team);
  const frac = doc?.shieldCap50Pct ? C.doctrineShieldCapFrac : C.baseShieldCapFrac;
  const maxShield = Math.max(1, Math.round(entity.maxHp * frac));
  entity.maxShieldHp = maxShield;
  entity.shieldHp = maxShield;
  entity.shieldRegenDelay = 0;
  entity.shieldHitFlash = 0;
  return maxShield;
}

/**
 * Absorbs incoming non-radiation damage into `entity.shieldHp`.
 * EMP (`meta.projectile === 'emp' | 'emp_pulse'` or `meta.empShieldMult > 1`) multiplies
 * shield damage by 2.5x (or `meta.empShieldMult`) and sets `shieldRegenDelay = 8.0` (else `5.0`).
 * Returns remaining hull damage.
 */
export function absorbPersonalShield(
  entity: Pick<FactionUnitLike, 'shieldHp' | 'maxShieldHp' | 'shieldRegenDelay' | 'shieldHitFlash'> | null | undefined,
  amount: number,
  meta: FactionDamageMeta | null | undefined = null
): number {
  if (!entity || amount <= 0) return Math.max(0, amount);
  if (meta?.isRadiation) return amount;

  const C = FACTION_MECHANICS_CONSTANTS.aurelia;
  const isEmp = meta?.projectile === 'emp' || meta?.projectile === 'emp_pulse' || (meta?.empShieldMult ?? 1) > 1;
  const regenDelay = isEmp ? C.empShieldRegenDelay : C.standardShieldRegenDelay;

  const curShield = entity.shieldHp ?? 0;
  if (curShield <= 0) {
    if ((entity.maxShieldHp ?? 0) > 0) {
      entity.shieldRegenDelay = Math.max(entity.shieldRegenDelay ?? 0, regenDelay);
    }
    return amount;
  }

  const empMult = isEmp
    ? meta?.empShieldMult && meta.empShieldMult > 1
      ? meta.empShieldMult
      : C.empShieldDamageMult
    : 1.0;

  const effectiveShieldDmg = amount * empMult;
  entity.shieldRegenDelay = regenDelay;
  entity.shieldHitFlash = 1.0;

  if (curShield >= effectiveShieldDmg) {
    entity.shieldHp = curShield - effectiveShieldDmg;
    return 0;
  }

  const rawAbsorbed = curShield / empMult;
  entity.shieldHp = 0;
  return Math.max(0, amount - rawAbsorbed);
}

/**
 * Recharges Aurelia personal `shieldHp` (18/s scaled by Helios Surplus +20%/+35%,
 * and 30% rate in combat under `combatShieldRegen` doctrine) and pays Helios Surplus
 * Dividends (+4 VTX/s at >= +50 excess power; +8 VTX/s & +0.8 Alloy/s at >= +150 excess power).
 */
export function stepAureliaShieldsAndDividends(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const C = FACTION_MECHANICS_CONSTANTS.aurelia;
  const teams = sim.teams || [];
  const surplusRegenByTeam = scratch(sim).surplus;
  surplusRegenByTeam.length = 0;

  for (let t = 0; t < teams.length; t++) {
    const ts = teams[t];
    if (!ts || ts.defeated || getTeamFaction(sim, t) !== 'aurelia') continue;

    const excess = (ts.powerProduced ?? 0) - (ts.powerConsumed ?? 0);
    if (excess >= C.heliosTier2Power) {
      ts.heliosTier = 2;
      surplusRegenByTeam[t] = C.heliosTier2RegenMult;
      creditResources(sim, t, C.heliosTier2VtxPerSec * dt, C.heliosTier2AlloyPerSec * dt);
    } else if (excess >= C.heliosTier1Power) {
      ts.heliosTier = 1;
      surplusRegenByTeam[t] = C.heliosTier1RegenMult;
      creditResources(sim, t, C.heliosTier1VtxPerSec * dt, 0);
    } else {
      ts.heliosTier = 0;
      surplusRegenByTeam[t] = 1.0;
    }
  }

  if (!surplusRegenByTeam.length) return;

  const units = sim.units || [];
  for (let i = 0; i < units.length; i++) stepEntityShield(sim, dt, surplusRegenByTeam, units[i]);
  const buildings = sim.buildings || [];
  for (let i = 0; i < buildings.length; i++) stepEntityShield(sim, dt, surplusRegenByTeam, buildings[i]);
}

// ============================================================================
// 5. RUSTBORN NOMADS
// ============================================================================

/**
 * Spawns a collectible Scrap Crate in `sim.scrapCrates` (max 48, FIFO eviction) when vehicles die.
 */
export function spawnScrapCrate(sim: FactionMechanicsSimLike, x: number, z: number, amount = 1): ScrapCrateEntry {
  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  if (!sim.scrapCrates) sim.scrapCrates = [];
  while (sim.scrapCrates.length >= C.maxScrapCrates) {
    sim.scrapCrates.shift();
  }
  const cx = clamp(x, 1, WORLD_SIZE - 1);
  const cz = clamp(z, 1, WORLD_SIZE - 1);
  const crate: ScrapCrateEntry = {
    id: nextMechanicId(sim),
    x: cx,
    y: getHeightSafe(sim, cx, cz),
    z: cz,
    amount: Math.max(1, Math.round(amount)),
    life: C.scrapCrateLifeSec,
    maxLife: C.scrapCrateLifeSec,
  };
  sim.scrapCrates.push(crate);
  return crate;
}

/**
 * Triggers Tier-2 Volatile Nitro-Core 85 AoE blast on a Rustborn unit's death.
 */
export function triggerRustbornNitroCoreBlast(
  sim: FactionMechanicsSimLike,
  unit: FactionUnitLike | null | undefined,
  attacker: unknown = null
): boolean {
  if (!sim || !unit) return false;
  if (getTeamFaction(sim, unit.team) !== 'rustborn') return false;
  if ((unit.scrapTier ?? 0) < 2 && !unit.volatileNitroCore) return false;

  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  const blastR = C.scrapTier2NitroBlastRadius;
  const blastDmg = C.scrapTier2NitroBlastDmg;
  const src = attacker ?? unit;
  forEachAliveUnit(
    sim,
    {
      team: unit.team,
      relation: 'enemy',
      groundOnly: true,
      excludeId: unit.id,
      cx: unit.x,
      cz: unit.z,
      radius: blastR,
    },
    (other) => {
      dealUnitDamage(sim, other, blastDmg, src, { projectile: 'nitro_core' });
    }
  );
  forEachAliveBuilding(
    sim,
    { team: unit.team, relation: 'enemy', cx: unit.x, cz: unit.z, radius: blastR, radiusScale: 0.6 },
    (b) => {
      dealBuildingDamage(sim, b, blastDmg, src, { projectile: 'nitro_core' });
    }
  );
  sim.pushEffect?.({
    type: 'explosion',
    x: unit.x,
    y: getHeightSafe(sim, unit.x, unit.z) + 0.6,
    z: unit.z,
    radius: C.scrapTier2NitroBlastRadius,
    big: true,
    life: 0.65,
    maxLife: 0.65,
  });
  return true;
}

/**
 * Collects Scrap Crates for Rustborn combat units within 2.2 units (scrapTier 0 -> 1 -> 2,
 * +20% heal, Tier 1: +15% max HP & +15% ROF, Tier 2: +30% max HP, +25% damage, Volatile
 * Nitro-Core 85 blast on death) and computes Bootleg Power Siphon (+45 Power) for Rustborn
 * `relay_pylon` within 5 tiles of neutral Substations or enemy powered structures.
 */
export function stepRustbornScrapCratesAndBootlegPower(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt < 0) return;
  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  const buildings = sim.buildings || [];

  // 1. Scrap Crate pickups & lifetime decay
  const crates = sim.scrapCrates;
  if (Array.isArray(crates) && crates.length > 0) {
    for (let i = crates.length - 1; i >= 0; i--) {
      const crate = crates[i];
      if (!crate) {
        crates.splice(i, 1);
        continue;
      }
      crate.life -= dt;
      if (crate.life <= 0) {
        crates.splice(i, 1);
        continue;
      }

      let picker: FactionUnitLike | null = null;
      let bestDist: number = C.scrapPickupRadius;
      const candidates = nearbyUnits(sim, crate.x, crate.z, C.scrapPickupRadius);
      for (const u of candidates) {
        if (!u || u.hp <= 0 || u.flying || getTeamFaction(sim, u.team) !== 'rustborn' || !isCombatUnit(u)) continue;
        const dx = u.x - crate.x,
          dz = u.z - crate.z;
        if (Math.abs(dx) > bestDist || Math.abs(dz) > bestDist) continue;
        const canBenefit = (u.scrapTier ?? 0) < 2 || u.hp < u.maxHp;
        if (!canBenefit) continue;
        const d = Math.hypot(dx, dz);
        if (d <= bestDist) {
          bestDist = d;
          picker = u;
        }
      }

      if (picker) {
        const curTier = picker.scrapTier ?? 0;
        const baseMaxHp = picker._baseMaxHp ?? picker.maxHp;
        picker._baseMaxHp = baseMaxHp;

        if (curTier === 0) {
          const prevMax = picker.maxHp;
          picker.scrapTier = 1;
          picker.maxHp = Math.round(baseMaxHp * C.scrapTier1HpMult);
          picker.hp = Math.min(picker.maxHp, picker.hp + (picker.maxHp - prevMax));
          picker.scrapRofMult = C.scrapTier1RofMult;
          picker.scrapDmgMult = 1.0;
        } else if (curTier === 1) {
          const prevMax = picker.maxHp;
          picker.scrapTier = 2;
          picker.maxHp = Math.round(baseMaxHp * C.scrapTier2HpMult);
          picker.hp = Math.min(picker.maxHp, picker.hp + (picker.maxHp - prevMax));
          picker.scrapRofMult = C.scrapTier1RofMult;
          picker.scrapDmgMult = C.scrapTier2DmgMult;
          picker.volatileNitroCore = true;
        }
        picker.hp = Math.min(picker.maxHp, picker.hp + picker.maxHp * C.scrapHealFrac);
        crates.splice(i, 1);
      }
    }
  }

  // 2. Bootleg Power Siphon (+45 Power) for Rustborn relay_pylon within 5 tiles
  const siphonWorldRadius = C.bootlegSiphonRadiusTiles * TILE_SIZE;
  const transformers = sim.hazards?.streetTransformers || [];
  const landmarks = sim.worldMechanics?.techLandmarks || [];
  const salvageNodes = sim.salvageNodes || [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.type !== 'relay_pylon') continue;
    if (getTeamFaction(sim, b.team) !== 'rustborn') continue;
    if (!isBuildingOnline(b)) {
      b.siphonPower = 0;
      continue;
    }

    let foundSource = false;

    // Neutral substations / street transformers
    for (let j = 0; j < transformers.length && !foundSource; j++) {
      const st = transformers[j];
      if (!st || st.destroyed || (st.hp !== undefined && st.hp <= 0)) continue;
      if (Math.hypot(st.x - b.x, st.z - b.z) <= siphonWorldRadius) foundSource = true;
    }
    for (let j = 0; j < landmarks.length && !foundSource; j++) {
      const lm = landmarks[j];
      if (!lm) continue;
      const isSubstation = !lm.type || /substation|power|relay|transformer/i.test(lm.type);
      if (isSubstation && (lm.owner === undefined || lm.owner < 0 || isEnemy(sim, b.team, lm.owner))) {
        if (Math.hypot(lm.x - b.x, lm.z - b.z) <= siphonWorldRadius) foundSource = true;
      }
    }
    for (let j = 0; j < salvageNodes.length && !foundSource; j++) {
      const sn = salvageNodes[j];
      if (!sn) continue;
      if (sn.owner === undefined || sn.owner < 0) {
        if (Math.hypot(sn.x - b.x, sn.z - b.z) <= siphonWorldRadius) foundSource = true;
      }
    }

    // Enemy powered structures
    const sources = foundSource ? buildings : nearbyBuildings(sim, b.x, b.z, siphonWorldRadius);
    for (let j = 0; j < sources.length && !foundSource; j++) {
      const other = sources[j];
      if (!other || other.id === b.id || other.hp <= 0 || other.poweredOff) continue;
      if (!isEnemy(sim, b.team, other.team)) continue;
      const def = BUILDINGS[other.type];
      const isPoweredStructure = Boolean(other.requiresPower || def?.requiresPower || (def?.power ?? 0) !== 0);
      if (!isPoweredStructure) continue;
      if (Math.hypot(other.x - b.x, other.z - b.z) <= siphonWorldRadius) foundSource = true;
    }

    b.siphonPower = foundSource ? C.bootlegSiphonPower : 0;
  }
}

/**
 * Pays 20% (40% under `doubleRaidBounty` doctrine) of a destroyed enemy building or
 * harvester's VTX & Alloy cost immediately to Rustborn.
 */
export function awardRustbornRaidBounty(
  sim: FactionMechanicsSimLike,
  victim: (FactionUnitLike | FactionBuildingLike) | null | undefined,
  attacker: { team?: number } | null | undefined
): RaidBountyResult {
  const zero: RaidBountyResult = { credits: 0, alloy: 0 };
  if (!sim || !victim || !attacker || attacker.team === undefined) return zero;
  if (getTeamFaction(sim, attacker.team) !== 'rustborn') return zero;
  if (!isEnemy(sim, attacker.team, victim.team)) return zero;

  const isBuilding =
    victim.kind === 'building' || (!victim.kind && victim.type in BUILDINGS && !(victim.type in UNITS));
  const isHarvester = !isBuilding && (victim.type === 'harvester' || victim.type === 'salvager');
  if (!isBuilding && !isHarvester) return zero;

  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  const doc = getDoctrine(sim, attacker.team);
  const frac = doc?.doubleRaidBounty ? C.doubleRaidBountyFrac : C.baseRaidBountyFrac;
  const def = isBuilding ? BUILDINGS[victim.type] : UNITS[victim.type];
  if (!def) return zero;

  const credits = Math.round((def.cost ?? 0) * frac);
  const alloy = Math.round((def.alloyCost ?? 0) * frac);
  creditResources(sim, attacker.team, credits, alloy);
  return { credits, alloy };
}

/**
 * Begins packing a Rustborn `factory` or `droidbay` into a mobile MCV-class trailer unit
 * in 3.5s (1.75s with `fastPackConvoy` doctrine).
 */
export function packRustbornFacility(sim: FactionMechanicsSimLike, team: number, buildingId: number): boolean {
  if (!sim || getTeamFaction(sim, team) !== 'rustborn') return false;
  const b = sim.buildingById?.get(buildingId) ?? sim.buildings?.find((item) => item && item.id === buildingId) ?? null;
  if (!b || b.team !== team || b.hp <= 0) return false;
  if (!RUSTBORN_PACKABLE_TYPES.has(b.type)) return false;
  if (!canPackRustbornFacility(sim as unknown as CampaignRosterSimLike, team, b.type)) return false;
  if (b.packing || (b.buildProgress ?? 1.0) < 1.0) return false;

  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  const doc = getDoctrine(sim, team);
  b.packing = true;
  b.packProgress = 0;
  b.packDuration = doc?.fastPackConvoy ? C.fastFacilityPackSec : C.facilityPackSec;
  return true;
}

/**
 * Advances packing progress for Rustborn `factory` / `droidbay` buildings and spawns
 * the mobile trailer unit (`packedBuildingType`) upon completion.
 */
export function stepRustbornFacilityPacking(sim: FactionMechanicsSimLike, dt: number): FactionUnitLike[] {
  if (!sim || dt <= 0) return [];
  const spawned: FactionUnitLike[] = [];
  const buildings = sim.buildings || [];

  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i];
    if (!b || b.hp <= 0 || !b.packing) continue;
    if (!RUSTBORN_PACKABLE_TYPES.has(b.type)) continue;
    if (getTeamFaction(sim, b.team) !== 'rustborn') continue;

    const dur = Math.max(0.25, b.packDuration ?? FACTION_MECHANICS_CONSTANTS.rustborn.facilityPackSec);
    b.packProgress = Math.min(1.0, (b.packProgress ?? 0) + dt / dur);
    if (b.packProgress >= 1.0) {
      const hpRatio = clamp(b.hp / Math.max(1, b.maxHp), 0.1, 1.0);
      const packedType = b.type as 'factory' | 'droidbay';
      const bx = b.x;
      const bz = b.z;
      const team = b.team;

      buildings.splice(i, 1);
      sim.buildingById?.delete(b.id);
      sim.pathfinder?.updateBuildingObstacles?.(buildings, sim.teams);
      sim.recalculateEconomy?.();

      let trailer: FactionUnitLike | null = null;
      if (typeof sim.spawnUnit === 'function') {
        trailer = sim.spawnUnit(team, 'mcv', bx, bz, 0);
      } else {
        const mcvDef = UNITS.mcv;
        trailer = {
          id: nextEntityIdSafe(sim),
          kind: 'unit',
          type: 'mcv',
          category: 'vehicle',
          team,
          x: bx,
          y: getHeightSafe(sim, bx, bz),
          z: bz,
          yaw: 0,
          hp: Math.max(1, Math.round((mcvDef?.hp ?? 1500) * hpRatio)),
          maxHp: mcvDef?.hp ?? 1500,
          speed: mcvDef?.speed ?? 3.1,
          radius: mcvDef?.radius ?? 1.05,
          weapon: null,
        };
        sim.units.push(trailer);
        sim.unitById?.set(trailer.id, trailer);
      }

      if (trailer) {
        trailer.packedBuildingType = packedType;
        trailer.hp = Math.max(1, Math.round(trailer.maxHp * hpRatio));
        spawned.push(trailer);
      }
    }
  }
  return spawned;
}

function isFootprintClearForTrailer(
  sim: FactionMechanicsSimLike,
  team: number,
  bType: string,
  tx: number,
  tz: number,
  ignoreUnitId: number
): boolean {
  const def = BUILDINGS[bType];
  if (!def) return false;
  if (!inBoundsSafe(sim, tx, tz) || !inBoundsSafe(sim, tx + def.w - 1, tz + def.h - 1)) return false;

  if (typeof sim.canPlaceBuilding === 'function') {
    return sim.canPlaceBuilding(team, bType, tx, tz, { ignoreInfluence: true, free: true });
  }

  const walkGrid = sim.map?.walkGrid;
  for (let dz = 0; dz < def.h; dz++) {
    for (let dx = 0; dx < def.w; dx++) {
      const cx = tx + dx;
      const cz = tz + dz;
      if (walkGrid && walkGrid[cz * MAP_SIZE + cx] === 0) return false;
    }
  }

  const blockedByBld = forEachAliveBuilding(sim, {}, (b) => {
    const r = getBuildingTileRect(b);
    return tx < r.tx + r.w && tx + def.w > r.tx && tz < r.tz + r.h && tz + def.h > r.tz;
  });
  if (blockedByBld) return false;

  const minX = tx * TILE_SIZE;
  const maxX = (tx + def.w) * TILE_SIZE;
  const minZ = tz * TILE_SIZE;
  const maxZ = (tz + def.h) * TILE_SIZE;
  const units = sim.units || [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0 || u.flying || u.id === ignoreUnitId) continue;
    if (!isEnemy(sim, team, u.team)) continue;
    const ur = u.radius ?? 0.5;
    if (u.x >= minX - ur && u.x <= maxX + ur && u.z >= minZ - ur && u.z <= maxZ + ur) return false;
  }
  return true;
}

/**
 * Deploys a packed Rustborn trailer unit (`packedBuildingType: 'factory' | 'droidbay'`)
 * back into the full building on valid clear tiles.
 */
export function deployRustbornTrailer(
  sim: FactionMechanicsSimLike,
  team: number,
  unitId: number
): FactionBuildingLike | null {
  if (!sim || getTeamFaction(sim, team) !== 'rustborn') return null;
  const units = sim.units || [];
  const uIdx = units.findIndex((u) => u && u.id === unitId && u.team === team && u.hp > 0);
  if (uIdx < 0) return null;

  const u = units[uIdx];
  const bType = u.packedBuildingType;
  if (!bType || !RUSTBORN_PACKABLE_TYPES.has(bType)) return null;
  const def = BUILDINGS[bType];
  if (!def) return null;

  const baseTx = Math.floor(u.x / TILE_SIZE - def.w * 0.5);
  const baseTz = Math.floor(u.z / TILE_SIZE - def.h * 0.5);

  const offsets: Array<[number, number, number]> = [];
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      offsets.push([dx, dz, dx * dx + dz * dz]);
    }
  }
  offsets.sort((a, b) => a[2] - b[2] || Math.abs(a[0]) - Math.abs(b[0]) || Math.abs(a[1]) - Math.abs(b[1]));

  let spot: { tx: number; tz: number } | null = null;
  for (let i = 0; i < offsets.length; i++) {
    const candTx = baseTx + offsets[i][0];
    const candTz = baseTz + offsets[i][1];
    if (isFootprintClearForTrailer(sim, team, bType, candTx, candTz, u.id)) {
      spot = { tx: candTx, tz: candTz };
      break;
    }
  }
  if (!spot) return null;

  const hpRatio = clamp(u.hp / Math.max(1, u.maxHp), 0.1, 1.0);
  units.splice(uIdx, 1);
  sim.unitById?.delete(u.id);

  let deployed: FactionBuildingLike | null = null;
  if (typeof sim.placeBuilding === 'function') {
    deployed = sim.placeBuilding(team, bType, spot.tx, spot.tz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
  } else {
    const bx = (spot.tx + def.w * 0.5) * TILE_SIZE;
    const bz = (spot.tz + def.h * 0.5) * TILE_SIZE;
    deployed = {
      id: nextEntityIdSafe(sim),
      kind: 'building',
      type: bType,
      team,
      tx: spot.tx,
      tz: spot.tz,
      w: def.w,
      h: def.h,
      x: bx,
      y: getHeightSafe(sim, bx, bz),
      z: bz,
      hp: Math.max(1, Math.round(def.hp * hpRatio)),
      maxHp: def.hp,
      buildProgress: 1.0,
      buildAnim: 1.0,
      constructing: false,
      poweredOff: false,
    };
    sim.buildings.push(deployed);
    sim.buildingById?.set(deployed.id, deployed);
    sim.pathfinder?.updateBuildingObstacles?.(sim.buildings, sim.teams);
    sim.recalculateEconomy?.();
  }

  if (deployed) {
    deployed.hp = Math.max(1, Math.round(deployed.maxHp * hpRatio));
    deployed.buildProgress = 1.0;
    deployed.constructing = false;
  }
  return deployed;
}

/**
 * Active 7.5-range magnetic harpoon tether (14s CD) from a Rustborn `towrig`:
 * slows enemy ground/hover vehicle -60% for 4.5s and gently reels it toward `rig`.
 */
export function fireRustbornHarpoon(
  sim: FactionMechanicsSimLike,
  rig: FactionUnitLike | null | undefined,
  targetUnit: FactionUnitLike | null | undefined
): boolean {
  if (!sim || !rig || !targetUnit) return false;
  if (rig.hp <= 0 || rig.type !== 'towrig' || (rig.empTimer ?? 0) > 0) return false;
  if (getTeamFaction(sim, rig.team) !== 'rustborn') return false;
  if ((rig.harpoonCooldown ?? 0) > 0) return false;
  if (targetUnit.hp <= 0 || targetUnit.flying || !isVehicleUnit(targetUnit)) return false;
  if (!isEnemy(sim, rig.team, targetUnit.team)) return false;

  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  const dx = rig.x - targetUnit.x;
  const dz = rig.z - targetUnit.z;
  const dist = Math.hypot(dx, dz);
  if (dist > C.harpoonRange) return false;

  rig.harpoonCooldown = C.harpoonCooldownSec;
  rig.harpoonTargetId = targetUnit.id;
  targetUnit.harpoonedById = rig.id;
  targetUnit.harpoonedTimer = C.harpoonDurationSec;
  targetUnit.harpoonTimer = C.harpoonDurationSec;
  targetUnit.harpoonSlowMult = C.harpoonSlowMult;

  // Initial gentle tug toward rig
  const minDist = (rig.radius ?? 0.84) + (targetUnit.radius ?? 0.8) + 0.6;
  if (dist > minDist) {
    const tug = Math.min(0.45, dist - minDist);
    const x = clamp(targetUnit.x + (dx / dist) * tug, 1, WORLD_SIZE - 1);
    const z = clamp(targetUnit.z + (dz / dist) * tug, 1, WORLD_SIZE - 1);
    displaceGroundUnit(sim, targetUnit, x, z);
  }
  return true;
}

/** Ticks active Rustborn harpoon tethers (continuous gentle reeling & cooldown decay). */
export function stepRustbornHarpoons(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  const units = sim.units || [];
  const byId = sim.unitById;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0) continue;
    if ((u.harpoonCooldown ?? 0) > 0) {
      u.harpoonCooldown = Math.max(0, u.harpoonCooldown! - dt);
    }
    const curHarpoonTimer = u.harpoonedTimer ?? u.harpoonTimer ?? 0;
    if (curHarpoonTimer > 0) {
      const nextTimer = Math.max(0, curHarpoonTimer - dt);
      u.harpoonedTimer = nextTimer;
      u.harpoonTimer = nextTimer;
      const rigId = u.harpoonedById;
      const rig = rigId != null ? (byId?.get(rigId) ?? units.find((cand) => cand && cand.id === rigId)) : null;
      if (!rig || rig.hp <= 0 || nextTimer <= 0) {
        u.harpoonedById = null;
        u.harpoonedTimer = 0;
        u.harpoonTimer = 0;
        u.harpoonSlowMult = 1.0;
      } else {
        const dx = rig.x - u.x;
        const dz = rig.z - u.z;
        const dist = Math.hypot(dx, dz);
        const minDist = (rig.radius ?? 0.84) + (u.radius ?? 0.8) + 0.6;
        if (dist > minDist && dist <= C.harpoonRange * 1.5) {
          const pull = Math.min(C.harpoonPullSpeed * dt, dist - minDist);
          const x = clamp(u.x + (dx / dist) * pull, 1, WORLD_SIZE - 1);
          const z = clamp(u.z + (dz / dist) * pull, 1, WORLD_SIZE - 1);
          displaceGroundUnit(sim, u, x, z);
        }
      }
    }
  }
}

/** Steps Rustborn Catalyst crater mines, detonating when enemy ground units step inside radius. */
export function stepRustbornCraterMines(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0 || !Array.isArray(sim.craterMines) || sim.craterMines.length === 0) return;
  for (let i = sim.craterMines.length - 1; i >= 0; i--) {
    const mine = sim.craterMines[i];
    if (!mine) {
      sim.craterMines.splice(i, 1);
      continue;
    }
    mine.life -= dt;
    if (mine.life <= 0) {
      sim.craterMines.splice(i, 1);
      continue;
    }
    let triggered = false;
    for (const u of nearbyUnits(sim, mine.x, mine.z, mine.radius + 3)) {
      if (!u || u.hp <= 0 || u.flying || !isEnemy(sim, mine.team, u.team)) continue;
      if (Math.hypot(u.x - mine.x, u.z - mine.z) > mine.radius + (u.radius ?? 0.5)) continue;
      triggered = true;
      dealUnitDamage(sim, u, mine.damage, { team: mine.team }, { projectile: 'mine' });
    }
    if (triggered) {
      sim.pushEffect?.({
        type: 'explosion',
        x: mine.x,
        y: getHeightSafe(sim, mine.x, mine.z) + 0.4,
        z: mine.z,
        radius: mine.radius,
        life: 0.45,
        maxLife: 0.45,
      });
      sim._emitAudioEvent?.({ kind: 'explosion', wx: mine.x, wz: mine.z, team: mine.team });
      sim.craterMines.splice(i, 1);
    }
  }
}

/** Claims Rustborn Bounty Mark (+50 VTX / +20 Alloy + Scrap Crate) when a marked victim dies. */
export function claimRustbornBountyMark(
  sim: FactionMechanicsSimLike,
  victim: (FactionUnitLike | FactionBuildingLike) | null | undefined
): RaidBountyResult {
  const zero: RaidBountyResult = { credits: 0, alloy: 0 };
  if (!sim || !victim) return zero;
  if ((victim.bountyTimer ?? 0) <= 0 || victim.bountyMarkTeam == null) return zero;

  const markTeam = victim.bountyMarkTeam;
  if (!isEnemy(sim, markTeam, victim.team)) return zero;

  const C = FACTION_MECHANICS_CONSTANTS.rustborn;
  victim.bountyTimer = 0;
  victim.bountyMarkTeam = null;
  creditResources(sim, markTeam, C.bountyMarkVtx, C.bountyMarkAlloy);
  spawnScrapCrate(sim, victim.x, victim.z, 1);
  return { credits: C.bountyMarkVtx, alloy: C.bountyMarkAlloy };
}

// ============================================================================
// 6. 15 ASYMMETRIC COMMANDER POWERS (3 Powers x 5 Factions)
// ============================================================================

/**
 * Applies faction-specific Recon Sweep bonus effects at `(gx, gz)` over `radius` (world units) for `duration` seconds:
 * - Ironbloom: Thermal Vulnerability Mark (+15% incoming damage) on enemies
 * - Glassbone: Orbital Mirror boost (+20% dmg, +15% range) on friendly forces in sector
 * - Chitin: Prey Scent mark on enemies + +20% chase speed on Chitin forces
 * - Aurelia: Regulatory Freeze (-25% enemy production queue speed)
 * - Rustborn: Bounty Mark (+50 VTX / +20 Alloy & Scrap Crate on kill)
 */
export function applyFactionReconEffect(
  sim: FactionMechanicsSimLike,
  team: number,
  gx: number,
  gz: number,
  radius: number,
  duration: number
): { faction: string; affectedCount: number } {
  const faction = getTeamFaction(sim, team);
  if (!sim || radius <= 0 || duration <= 0) return { faction, affectedCount: 0 };

  let affectedCount = 0;
  const enemyCircle: RadialFilter = { team, relation: 'enemy', cx: gx, cz: gz, radius, radiusScale: 1.0 };

  if (faction === 'ironbloom') {
    const mult = FACTION_MECHANICS_CONSTANTS.ironbloom.thermalMarkDamageMult;
    const markThermal = (e: FactionUnitLike | FactionBuildingLike): void => {
      e.thermalMarkTimer = Math.max(e.thermalMarkTimer ?? 0, duration);
      e.thermalMarkMult = mult;
      affectedCount++;
    };
    forEachAliveUnit(sim, enemyCircle, markThermal);
    forEachAliveBuilding(sim, enemyCircle, markThermal);
    return { faction, affectedCount };
  }

  if (faction === 'glassbone') {
    const C = FACTION_MECHANICS_CONSTANTS.glassbone;
    const allyCircle: RadialFilter = { team, relation: 'ally', cx: gx, cz: gz, radius, radiusScale: 1.0 };
    const buffMirror = (e: FactionUnitLike | FactionBuildingLike): void => {
      e.orbitalMirrorTimer = Math.max(e.orbitalMirrorTimer ?? 0, duration);
      e.orbitalMirrorDmgMult = C.orbitalMirrorDmgMult;
      e.orbitalMirrorRangeMult = C.orbitalMirrorRangeMult;
      affectedCount++;
    };
    forEachAliveUnit(sim, allyCircle, buffMirror);
    forEachAliveBuilding(sim, allyCircle, buffMirror);
    return { faction, affectedCount };
  }

  if (faction === 'chitin') {
    const chaseMult = FACTION_MECHANICS_CONSTANTS.chitin.preyChaseSpeedMult;
    forEachAliveUnit(sim, enemyCircle, (u) => {
      u.preyMarkTimer = Math.max(u.preyMarkTimer ?? 0, duration);
      affectedCount++;
    });
    forEachAliveUnit(sim, { team, relation: 'ally' }, (u) => {
      if (u.team !== team) return;
      u.preyHuntTimer = Math.max(u.preyHuntTimer ?? 0, duration);
      u.preySpeedMult = chaseMult;
    });
    return { faction, affectedCount };
  }

  if (faction === 'aurelia') {
    const freezeMult = FACTION_MECHANICS_CONSTANTS.aurelia.regulatoryFreezeQueueMult;
    const hitTeams = new Set<number>();
    forEachAliveBuilding(sim, enemyCircle, (b) => {
      b.freezeTimer = Math.max(b.freezeTimer ?? 0, duration);
      hitTeams.add(b.team);
      affectedCount++;
    });
    forEachAliveUnit(sim, enemyCircle, (u) => {
      hitTeams.add(u.team);
    });
    for (const enemyTeam of hitTeams) {
      const ets = sim.teams?.[enemyTeam];
      if (ets) {
        ets.regulatoryFreezeTimer = Math.max(ets.regulatoryFreezeTimer ?? 0, duration);
        ets.regulatoryFreezeMult = freezeMult;
      }
    }
    return { faction, affectedCount: Math.max(affectedCount, hitTeams.size) };
  }

  if (faction === 'rustborn') {
    const markBounty = (e: FactionUnitLike | FactionBuildingLike): void => {
      e.bountyTimer = Math.max(e.bountyTimer ?? 0, duration);
      e.bountyMarkTeam = team;
      affectedCount++;
    };
    forEachAliveUnit(sim, enemyCircle, markBounty);
    forEachAliveBuilding(sim, enemyCircle, markBounty);
    return { faction, affectedCount };
  }

  return { faction, affectedCount };
}

/**
 * Applies faction-specific EMP Shockwave bonus effects at `(gx, gz)`:
 * - Ironbloom: 6s magnetic ground slow (-50% enemy ground speed)
 * - Glassbone: enemy sight reduction + instant cloak for friendly units in radius
 * - Chitin: bio-static healing (+65 HP) for friendly units/buildings + 2 Corrosive Bile stacks on enemies
 * - Aurelia: global-FoW orbital EMP column + 100% shield strip on enemies
 * - Rustborn: 100% shield strip + 2.5-tile inward magnetic pull on enemy ground/hover units
 */
export function applyFactionEmpEffect(
  sim: FactionMechanicsSimLike,
  team: number,
  gx: number,
  gz: number,
  radius: number,
  empDur: number
): { faction: string; affectedCount: number } {
  const faction = getTeamFaction(sim, team);
  if (!sim || radius <= 0) return { faction, affectedCount: 0 };

  let affectedCount = 0;
  const enemyCircle: RadialFilter = { team, relation: 'enemy', cx: gx, cz: gz, radius, radiusScale: 1.0 };
  const allyCircle: RadialFilter = { team, relation: 'ally', cx: gx, cz: gz, radius, radiusScale: 1.0 };

  if (faction === 'ironbloom') {
    const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
    forEachAliveUnit(sim, { ...enemyCircle, groundOnly: true }, (u) => {
      u.magneticSlowTimer = Math.max(u.magneticSlowTimer ?? 0, C.magneticSlowDuration);
      u.magneticSlowMult = C.magneticSlowMult;
      affectedCount++;
    });
    return { faction, affectedCount };
  }

  if (faction === 'glassbone') {
    const C = FACTION_MECHANICS_CONSTANTS.glassbone;
    const jamSight = (e: FactionUnitLike | FactionBuildingLike): void => {
      e.sightJamTimer = Math.max(e.sightJamTimer ?? 0, empDur);
      e.sightJamMult = C.empSightJamMult;
      affectedCount++;
    };
    forEachAliveUnit(sim, enemyCircle, jamSight);
    forEachAliveBuilding(sim, enemyCircle, jamSight);
    forEachAliveUnit(sim, allyCircle, (u) => {
      if (u.hasRelicId != null) return;
      u.stealthed = true;
      u.cloakTimer = C.cloakDelaySec;
      u.exposedTimer = 0;
      u.firingRevealTimer = 0;
      affectedCount++;
    });
    return { faction, affectedCount };
  }

  if (faction === 'chitin') {
    const C = FACTION_MECHANICS_CONSTANTS.chitin;
    const corrode = (e: FactionUnitLike | FactionBuildingLike): void => {
      applyCorrosiveBile(e, C.empCorrosionStacks);
      affectedCount++;
    };
    const bioHeal = (e: FactionUnitLike | FactionBuildingLike): void => {
      if (e.type === 'wonder') return;
      e.hp = Math.min(e.maxHp, e.hp + C.empBioHealAmount);
      affectedCount++;
    };
    forEachAliveUnit(sim, enemyCircle, corrode);
    forEachAliveBuilding(sim, enemyCircle, corrode);
    forEachAliveUnit(sim, allyCircle, bioHeal);
    forEachAliveBuilding(sim, allyCircle, bioHeal);
    return { faction, affectedCount };
  }

  if (faction === 'aurelia') {
    const CA = FACTION_MECHANICS_CONSTANTS.aurelia;
    if (Array.isArray(sim.reconZones)) {
      const tileX = tileAxis(gx),
        tileZ = tileAxis(gz);
      sim.reconZones.push({
        team,
        x: gx,
        z: gz,
        tx: tileX,
        tz: tileZ,
        radiusTiles: Math.max(4, Math.ceil(radius / TILE_SIZE)),
        life: Math.max(2.0, empDur),
        maxLife: Math.max(2.0, empDur),
      });
    }
    const stripAndStun = (e: FactionUnitLike | FactionBuildingLike): void => {
      e.shieldHp = 0;
      e.shieldRegenDelay = Math.max(e.shieldRegenDelay ?? 0, CA.empShieldRegenDelay);
      e.empTimer = Math.max(e.empTimer ?? 0, empDur);
      affectedCount++;
    };
    forEachAliveUnit(sim, enemyCircle, stripAndStun);
    forEachAliveBuilding(sim, enemyCircle, stripAndStun);
    return { faction, affectedCount };
  }

  if (faction === 'rustborn') {
    const CR = FACTION_MECHANICS_CONSTANTS.rustborn;
    const CA = FACTION_MECHANICS_CONSTANTS.aurelia;
    const pullWorld = CR.empMagneticPullTiles * TILE_SIZE;
    forEachAliveUnit(sim, enemyCircle, (u, d) => {
      u.shieldHp = 0;
      u.shieldRegenDelay = Math.max(u.shieldRegenDelay ?? 0, CA.empShieldRegenDelay);
      if (!u.flying && d > 0.25) {
        const step = Math.min(pullWorld, d);
        const x = clamp(u.x + ((gx - u.x) / d) * step, 1, WORLD_SIZE - 1);
        const z = clamp(u.z + ((gz - u.z) / d) * step, 1, WORLD_SIZE - 1);
        displaceGroundUnit(sim, u, x, z);
      }
      affectedCount++;
    });
    forEachAliveBuilding(sim, enemyCircle, (b) => {
      b.shieldHp = 0;
      b.shieldRegenDelay = Math.max(b.shieldRegenDelay ?? 0, CA.empShieldRegenDelay);
      affectedCount++;
    });
    return { faction, affectedCount };
  }

  return { faction, affectedCount };
}

/**
 * Applies faction-specific Catalyst Strike superweapon effects at `(gx, gz)`:
 * - Ironbloom: 520 slag-hammer fracturing enemy walls (-40% armor) + 4 Voltaic vents
 * - Glassbone: sweeping 11-tile vector laser line
 * - Chitin: Vitrix crystal bed terraforming + 6 volatile broodling bursts
 * - Aurelia: 3-shot tracking pinpoint orbital lances on highest-value targets
 * - Rustborn: 14-shell staggered cluster barrage + crater mines
 */
export function applyFactionCatalystEffect(
  sim: FactionMechanicsSimLike,
  team: number,
  gx: number,
  gz: number,
  def: Partial<PowerDef> | null | undefined = null
): {
  faction: string;
  hits: number;
  seededVents?: number;
  lancesFired?: number;
  shellsFired?: number;
  minesPlaced?: number;
} {
  const faction = getTeamFaction(sim, team);
  if (!sim) return { faction, hits: 0 };

  const radius = def?.radius ?? 7.5;
  const attacker = { team, kind: 'building', type: 'superweapon', kills: 0 };
  const buildings = sim.buildings || [];
  let hits = 0;

  if (faction === 'ironbloom') {
    const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
    const baseDmg = C.catalystDamage;
    forEachAliveUnit(sim, { team, relation: 'enemy', cx: gx, cz: gz, radius }, (u, d, lim) => {
      const falloff = 1.0 - 0.35 * clamp(d / lim, 0, 1);
      dealUnitDamage(sim, u, baseDmg * falloff, attacker, { projectile: 'catalyst' });
      hits++;
    });
    forEachAliveBuilding(sim, { team, relation: 'enemy', cx: gx, cz: gz, radius, radiusScale: 0.8 }, (b, d, lim) => {
      b.armorFractureTimer = Math.max(b.armorFractureTimer ?? 0, C.catalystArmorFractureDuration);
      b.armorFractureReduction = C.catalystArmorFractureReduction;
      const falloff = 1.0 - 0.35 * clamp(d / lim, 0, 1);
      const fractureMult = BUILDINGS[b.type]?.isWall ? 1.0 / (1.0 - C.catalystArmorFractureReduction) : 1.0;
      dealBuildingDamage(sim, b, baseDmg * falloff * fractureMult, attacker, { projectile: 'catalyst' });
      hits++;
    });
    pushSlagPool(sim, team, gx, gz, radius * 0.7, C.slagBreachDuration);

    let seededVents = 0;
    const cs = sim.crystalSim;
    if (cs) {
      const centerX = tileAxis(gx),
        centerZ = tileAxis(gz);
      const offsets: ReadonlyArray<readonly [number, number]> = [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
        [2, 2],
        [-2, -2],
        [2, -2],
        [-2, 2],
      ];
      for (let i = 0; i < offsets.length && seededVents < C.catalystVoltaicVents; i++) {
        const tx = centerX + offsets[i][0];
        const tz = centerZ + offsets[i][1];
        if (!inBoundsSafe(sim, tx, tz)) continue;
        const idx = tz * MAP_SIZE + tx;
        cs.roots[idx] = Math.max(cs.roots[idx], 0.85);
        cs.amount[idx] = Math.max(cs.amount[idx], 28);
        cs.variant[idx] = CRYSTAL_VOLTAIC;
        if (cs.rootVariant) cs.rootVariant[idx] = CRYSTAL_VOLTAIC;
        if (cs.growthScale) cs.growthScale[idx] = 0.45;
        seededVents++;
      }
      cs._dirty = true;
      cs.rebuildRenderData?.();
    }
    return { faction, hits, seededVents };
  }

  if (faction === 'glassbone') {
    const C = FACTION_MECHANICS_CONSTANTS.glassbone;
    const halfLen = C.catalystVectorTiles * TILE_SIZE * 0.5;
    const halfWidth = C.catalystVectorHalfWidth;
    const baseDmg = def?.damage ?? 800;

    const home = buildings.find((b) => b && b.team === team && b.hp > 0);
    let dirX = 1;
    let dirZ = 0;
    if (home) {
      const vx = gx - home.x;
      const vz = gz - home.z;
      const vLen = Math.hypot(vx, vz);
      if (vLen > 0.5) {
        dirX = vx / vLen;
        dirZ = vz / vLen;
      }
    }
    const ax = clamp(gx - dirX * halfLen, 1, WORLD_SIZE - 1);
    const az = clamp(gz - dirZ * halfLen, 1, WORLD_SIZE - 1);
    const bx = clamp(gx + dirX * halfLen, 1, WORLD_SIZE - 1);
    const bz = clamp(gz + dirZ * halfLen, 1, WORLD_SIZE - 1);

    pushBeamSafe(sim, {
      kind: 'prism',
      x0: ax,
      y0: getHeightSafe(sim, ax, az) + 1.4,
      z0: az,
      x1: bx,
      y1: getHeightSafe(sim, bx, bz) + 1.4,
      z1: bz,
      team,
      life: 1.1,
      maxLife: 1.1,
    });

    forEachAliveUnit(sim, { team, relation: 'enemy' }, (u) => {
      const { dist, t } = pointToSegmentDistAndT(u.x, u.z, ax, az, bx, bz);
      if (t >= 0 && t <= 1 && dist <= halfWidth + (u.radius ?? 0.5)) {
        dealUnitDamage(sim, u, baseDmg, attacker, { projectile: 'prism' });
        hits++;
      }
    });
    forEachAliveBuilding(sim, { team, relation: 'enemy' }, (b) => {
      const { dist, t } = pointToSegmentDistAndT(b.x, b.z, ax, az, bx, bz);
      if (t >= 0 && t <= 1 && dist <= halfWidth + getBuildingApproxRadius(b, 0.6)) {
        dealBuildingDamage(sim, b, baseDmg, attacker, { projectile: 'catalyst' });
        hits++;
      }
    });
    return { faction, hits };
  }

  if (faction === 'chitin') {
    const C = FACTION_MECHANICS_CONSTANTS.chitin;
    const cs = sim.crystalSim;
    if (cs) {
      const centerX = tileAxis(gx),
        centerZ = tileAxis(gz);
      forEachDiscTile(sim, centerX, centerZ, C.catalystTerraformTiles, true, (_tx, _tz, idx) => {
        cs.roots[idx] = Math.max(cs.roots[idx], 0.95);
        if (cs.amount[idx] < 45) {
          cs.amount[idx] = 45;
          cs.variant[idx] = CRYSTAL_VIRIDIAN;
          if (cs.rootVariant) cs.rootVariant[idx] = CRYSTAL_VIRIDIAN;
          if (cs.growthScale) cs.growthScale[idx] = 0.65;
        }
      });
      cs._dirty = true;
      cs.rebuildRenderData?.();
    }

    for (let k = 0; k < C.catalystBroodlingBursts; k++) {
      const ang = (k / C.catalystBroodlingBursts) * Math.PI * 2;
      const bx = clamp(gx + Math.cos(ang) * 4.2, 1, WORLD_SIZE - 1);
      const bz = clamp(gz + Math.sin(ang) * 4.2, 1, WORLD_SIZE - 1);
      hits += applySporelingBurstAt(sim, team, bx, bz, attacker);
    }
    return { faction, hits };
  }

  if (faction === 'aurelia') {
    const C = FACTION_MECHANICS_CONSTANTS.aurelia;
    const scanR = radius * 2.4;
    const candidates: Array<{ entity: FactionUnitLike | FactionBuildingLike; value: number; isBuilding: boolean }> = [];
    const scanFilter: RadialFilter = { team, relation: 'enemy', cx: gx, cz: gz, radius: scanR, radiusScale: 0 };

    forEachAliveUnit(sim, scanFilter, (u) => {
      const uDef = UNITS[u.type];
      candidates.push({
        entity: u,
        value: (uDef?.cost ?? 200) + (uDef?.alloyCost ?? 0) * 2 + u.hp * 0.25,
        isBuilding: false,
      });
    });
    forEachAliveBuilding(sim, scanFilter, (b) => {
      const bDef = BUILDINGS[b.type];
      candidates.push({
        entity: b,
        value: (bDef?.cost ?? 400) + (bDef?.alloyCost ?? 0) * 2 + b.hp * 0.2,
        isBuilding: true,
      });
    });
    candidates.sort((a, b) => b.value - a.value || a.entity.id - b.entity.id);

    let lancesFired = 0;
    for (let s = 0; s < C.catalystLanceCount; s++) {
      const pick = candidates[s] ?? candidates[0] ?? null;
      const lx = pick && pick.entity.hp > 0 ? pick.entity.x : gx;
      const lz = pick && pick.entity.hp > 0 ? pick.entity.z : gz;
      const ly = getHeightSafe(sim, lx, lz);
      pushBeamSafe(sim, {
        kind: 'rail',
        x0: lx,
        y0: ly + 32,
        z0: lz,
        x1: lx,
        y1: ly + 0.6,
        z1: lz,
        team,
        life: 0.7,
        maxLife: 0.7,
      });
      if (pick && pick.entity.hp > 0) {
        const meta: FactionDamageMeta = { projectile: 'catalyst', empShieldMult: C.catalystLanceShieldMult };
        if (pick.isBuilding) {
          dealBuildingDamage(sim, pick.entity as FactionBuildingLike, C.catalystLanceDamage, attacker, meta);
        } else {
          dealUnitDamage(sim, pick.entity as FactionUnitLike, C.catalystLanceDamage, attacker, meta);
        }
        hits++;
      }
      lancesFired++;
    }
    return { faction, hits, lancesFired };
  }

  if (faction === 'rustborn') {
    const C = FACTION_MECHANICS_CONSTANTS.rustborn;
    const goldenAngle = 2.399963229728653;
    let shellsFired = 0;

    for (let s = 0; s < C.catalystShellCount; s++) {
      const frac = (s + 0.5) / C.catalystShellCount;
      const rDist = Math.sqrt(frac) * radius * (0.75 + 0.25 * rngNext(sim, 0.5));
      const ang = s * goldenAngle;
      const sx = clamp(gx + Math.cos(ang) * rDist, 1, WORLD_SIZE - 1);
      const sz = clamp(gz + Math.sin(ang) * rDist, 1, WORLD_SIZE - 1);

      sim.createCrater?.(sx, sz, 2.2, 0.55);
      forEachAliveUnit(
        sim,
        { team, relation: 'enemy', groundOnly: true, cx: sx, cz: sz, radius: C.catalystShellRadius },
        (u) => {
          dealUnitDamage(sim, u, C.catalystShellDamage, attacker, { projectile: 'mortar' });
          hits++;
        }
      );
      forEachAliveBuilding(
        sim,
        { team, relation: 'enemy', cx: sx, cz: sz, radius: C.catalystShellRadius, radiusScale: 0.6 },
        (b) => {
          dealBuildingDamage(sim, b, C.catalystShellDamage, attacker, { projectile: 'mortar' });
          hits++;
        }
      );
      shellsFired++;
    }

    if (!sim.craterMines) sim.craterMines = [];
    let minesPlaced = 0;
    for (let m = 0; m < C.catalystMineCount; m++) {
      while (sim.craterMines.length >= C.maxCraterMines) {
        sim.craterMines.shift();
      }
      const ang = (m / C.catalystMineCount) * Math.PI * 2;
      const mx = clamp(gx + Math.cos(ang) * (radius * 0.55), 1, WORLD_SIZE - 1);
      const mz = clamp(gz + Math.sin(ang) * (radius * 0.55), 1, WORLD_SIZE - 1);
      sim.craterMines.push({
        id: nextMechanicId(sim),
        team,
        x: mx,
        z: mz,
        radius: C.catalystMineRadius,
        damage: C.catalystMineDamage,
        life: C.catalystMineLifeSec,
        maxLife: C.catalystMineLifeSec,
      });
      minesPlaced++;
    }
    return { faction, hits, shellsFired, minesPlaced };
  }

  return { faction, hits };
}

// ============================================================================
// Status Timer Helpers & Unified Tick Driver + Simulation Mixin
// ============================================================================

export function getThermalVulnerabilityMult(
  entity: Pick<FactionUnitLike, 'thermalMarkTimer' | 'thermalMarkMult'> | null | undefined
): number {
  if (!entity || (entity.thermalMarkTimer ?? 0) <= 0) return 1.0;
  return entity.thermalMarkMult ?? FACTION_MECHANICS_CONSTANTS.ironbloom.thermalMarkDamageMult;
}

export function getPreyChaseSpeedMult(
  unit: Pick<FactionUnitLike, 'preyHuntTimer' | 'preySpeedMult'> | null | undefined
): number {
  if (!unit || (unit.preyHuntTimer ?? 0) <= 0) return 1.0;
  return unit.preySpeedMult ?? FACTION_MECHANICS_CONSTANTS.chitin.preyChaseSpeedMult;
}

/** Ticks down all faction power debuff/buff timers on teams, units, and buildings. */
export function stepFactionStatusTimers(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  const teams = sim.teams || [];
  for (let i = 0; i < teams.length; i++) {
    const ts = teams[i];
    if (!ts) continue;
    if ((ts.regulatoryFreezeTimer ?? 0) > 0) {
      ts.regulatoryFreezeTimer = Math.max(0, ts.regulatoryFreezeTimer! - dt);
      if (ts.regulatoryFreezeTimer <= 0) ts.regulatoryFreezeMult = 1.0;
    }
  }
  const units = sim.units || [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u) continue;
    if ((u.thermalMarkTimer ?? 0) > 0) {
      u.thermalMarkTimer = Math.max(0, u.thermalMarkTimer! - dt);
      if (u.thermalMarkTimer <= 0) u.thermalMarkMult = 1.0;
    }
    if ((u.orbitalMirrorTimer ?? 0) > 0) {
      u.orbitalMirrorTimer = Math.max(0, u.orbitalMirrorTimer! - dt);
      if (u.orbitalMirrorTimer <= 0) {
        u.orbitalMirrorDmgMult = 1.0;
        u.orbitalMirrorRangeMult = 1.0;
      }
    }
    if ((u.preyMarkTimer ?? 0) > 0) u.preyMarkTimer = Math.max(0, u.preyMarkTimer! - dt);
    if ((u.preyHuntTimer ?? 0) > 0) {
      u.preyHuntTimer = Math.max(0, u.preyHuntTimer! - dt);
      if (u.preyHuntTimer <= 0) u.preySpeedMult = 1.0;
    }
    if ((u.bountyTimer ?? 0) > 0) {
      u.bountyTimer = Math.max(0, u.bountyTimer! - dt);
      if (u.bountyTimer <= 0) u.bountyMarkTeam = null;
    }
    if ((u.magneticSlowTimer ?? 0) > 0) {
      u.magneticSlowTimer = Math.max(0, u.magneticSlowTimer! - dt);
      if (u.magneticSlowTimer <= 0) u.magneticSlowMult = 1.0;
    }
    if ((u.sightJamTimer ?? 0) > 0) {
      u.sightJamTimer = Math.max(0, u.sightJamTimer! - dt);
      if (u.sightJamTimer <= 0) u.sightJamMult = 1.0;
    }
  }
  const buildings = sim.buildings || [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    if ((b.thermalMarkTimer ?? 0) > 0) {
      b.thermalMarkTimer = Math.max(0, b.thermalMarkTimer! - dt);
      if (b.thermalMarkTimer <= 0) b.thermalMarkMult = 1.0;
    }
    if ((b.orbitalMirrorTimer ?? 0) > 0) {
      b.orbitalMirrorTimer = Math.max(0, b.orbitalMirrorTimer! - dt);
      if (b.orbitalMirrorTimer <= 0) {
        b.orbitalMirrorDmgMult = 1.0;
        b.orbitalMirrorRangeMult = 1.0;
      }
    }
    if ((b.bountyTimer ?? 0) > 0) {
      b.bountyTimer = Math.max(0, b.bountyTimer! - dt);
      if (b.bountyTimer <= 0) b.bountyMarkTeam = null;
    }
    if ((b.sightJamTimer ?? 0) > 0) {
      b.sightJamTimer = Math.max(0, b.sightJamTimer! - dt);
      if (b.sightJamTimer <= 0) b.sightJamMult = 1.0;
    }
    if ((b.freezeTimer ?? 0) > 0) {
      b.freezeTimer = Math.max(0, b.freezeTimer! - dt);
    }
    if ((b.armorFractureTimer ?? 0) > 0) {
      b.armorFractureTimer = Math.max(0, b.armorFractureTimer! - dt);
      if (b.armorFractureTimer <= 0) b.armorFractureReduction = 0;
    }
  }
}

/**
 * Unified 20 Hz tick driver for all 5 factions' continuous simulation mechanics.
 */
export function stepFactionMechanics(sim: FactionMechanicsSimLike, dt: number): void {
  if (!sim || dt <= 0) return;
  stepFactionStatusTimers(sim, dt);
  stepSiegeAnchors(sim, dt);
  stepSlagPoolsAndBurns(sim, dt);
  stepMirageDecoys(sim, dt);
  if (sim.teams.some((team) => team?.faction === 'chitin')) stepChitinMycelialCultivation(sim, dt);
  stepChitinCombatPassives(sim, dt);
  stepAureliaShieldsAndDividends(sim, dt);
  stepRustbornScrapCratesAndBootlegPower(sim, dt);
  stepRustbornFacilityPacking(sim, dt);
  stepRustbornHarpoons(sim, dt);
  stepRustbornCraterMines(sim, dt);

  const units = sim.units || [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.hp <= 0) continue;
    if (sim.legends?.special(u.id)) continue;
    const fac = getTeamFaction(sim, u.team);
    if (fac === 'ironbloom' && u.type === 'scout') {
      if ((sim.teams[u.team]?.alloy ?? 0) <= 0) continue;
      applyCybertruckWeldAura(
        sim,
        u,
        dt,
        nearbyUnits(sim, u.x, u.z, FACTION_MECHANICS_CONSTANTS.ironbloom.weldAuraRadius)
      );
    } else if (fac === 'glassbone') {
      stepOpticalCloak(sim, u, dt);
    }
  }
}

/**
 * Simulation prototype mixin facade wrapping all faction mechanic commands & step hooks.
 */
export const factionMechanicsMethods = {
  computeFurnaceStacks(this: FactionMechanicsSimLike, building: FactionBuildingLike): 0 | 1 | 2 {
    return computeFurnaceStacks(this, building);
  },
  triggerMoltenSlagBreach(
    this: FactionMechanicsSimLike,
    building: FactionBuildingLike,
    attacker: unknown = null
  ): boolean {
    return triggerMoltenSlagBreach(this, building, attacker);
  },
  toggleSiegeAnchor(this: FactionMechanicsSimLike, team: number, unitIds: number | readonly number[]): boolean {
    return toggleSiegeAnchor(this, team, unitIds);
  },
  rebuildPhotonicLattice(this: FactionMechanicsSimLike, team: number): PhotonicLinkEntry[] {
    return rebuildPhotonicLattice(this, team);
  },
  startChitinMorph(
    this: FactionMechanicsSimLike,
    team: number,
    unitIds: number | readonly number[],
    morphType: 'purge' | 'siege' | 'railgun' | string
  ): boolean {
    return startChitinMorph(this, team, unitIds, morphType);
  },
  packRustbornFacility(this: FactionMechanicsSimLike, team: number, buildingId: number): boolean {
    return packRustbornFacility(this, team, buildingId);
  },
  deployRustbornTrailer(this: FactionMechanicsSimLike, team: number, unitId: number): FactionBuildingLike | null {
    return deployRustbornTrailer(this, team, unitId);
  },
  fireRustbornHarpoon(this: FactionMechanicsSimLike, rig: FactionUnitLike, targetUnit: FactionUnitLike): boolean {
    return fireRustbornHarpoon(this, rig, targetUnit);
  },
  stepFactionMechanics(this: FactionMechanicsSimLike, dt: number): void {
    stepFactionMechanics(this, dt);
  },
};

function stepEntityShield(
  sim: FactionMechanicsSimLike,
  dt: number,
  surplusRegenByTeam: number[],
  e: FactionUnitLike | FactionBuildingLike
): void {
  const C = FACTION_MECHANICS_CONSTANTS.aurelia;
  if (!e || e.hp <= 0 || (e.maxShieldHp ?? 0) <= 0) return;
  if (getTeamFaction(sim, e.team) !== 'aurelia') return;
  if ((e.shieldHitFlash ?? 0) > 0) {
    e.shieldHitFlash = Math.max(0, e.shieldHitFlash! - dt * 3.0);
  }
  if ((e.empTimer ?? 0) > 0) return;

  const regenMult = surplusRegenByTeam[e.team] ?? 1.0;
  const doc = getDoctrine(sim, e.team);
  const inCombatDelay = (e.shieldRegenDelay ?? 0) > 0;
  if (inCombatDelay) {
    e.shieldRegenDelay = Math.max(0, e.shieldRegenDelay! - dt);
    if (doc?.combatShieldRegen && (e.shieldHp ?? 0) < e.maxShieldHp!) {
      e.shieldHp = Math.min(
        e.maxShieldHp!,
        (e.shieldHp ?? 0) + C.baseShieldRegenPerSec * C.combatRegenRateFrac * regenMult * dt
      );
    }
    return;
  }

  if ((e.shieldHp ?? 0) < e.maxShieldHp!) {
    e.shieldHp = Math.min(e.maxShieldHp!, (e.shieldHp ?? 0) + C.baseShieldRegenPerSec * regenMult * dt);
  }
}
