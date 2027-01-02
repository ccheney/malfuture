/**
 * Team economy state, power/storage/pop-cap calculation, yard tiers, credits/alloy deposits, sell/repair, and alert pings.
 */

import { clamp } from '../../engine/math.js';
import { campaignRival } from '../campaign/runtime/opposition.js';
import { enqueueLocalSound } from './effectAudio.js';
import { isSupportVehicle } from './supportOrders.js';
import { capacityLimit, yardCapacity } from './population.js';
import { queuedPopulation } from './commandCore.js';
import { availableWonderSapper } from './structureRepair.js';
import { MAX_UPKEEP_SHORTFALL_SEC } from './upkeep.js';
import { simText, type SimTextDescriptor } from '../simTextKeys.js';
import {
  STARTING_CREDITS,
  STARTING_ALLOY,
  BASE_STORAGE,
  BASE_ALLOY_STORAGE,
  BASE_ALLOY_TRICKLE,
  BASE_RAW_SCRAP_BUFFER,
  FACILITY_DR_FLOOR,
  FACILITY_DR_WEIGHTS,
  FACILITY_LOGISTICS_DR_BONUS,
  FACILITY_TIERS,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_RAW_SCRAP_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_RELAY_RAW_VTX_RATE,
  SMELTER_VTX_RESERVE_FRAC,
  SMELTER_ALLOY_PER_SEC,
  SMELTER_VTX_PER_ALLOY,
  FACTIONS,
  FACTION_ORDER,
  AI_DIFFICULTIES,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  SILO_TIER2_UPGRADE,
  YARD_TIERS,
  getDefName,
  getFacilityPowerDelta,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveUnitDef,
} from '../config.js';
import {
  FACTION_MECHANICS_CONSTANTS,
  computeFurnaceStacks,
  rebuildPhotonicLattice,
  type FactionMechanicsSimLike,
} from './factionMechanics.js';
import type { FacilitySlotInfo, FacilityType, FactionDef, SiegeRole, TeamFacilityCaps } from '../types.js';
export type { FacilitySlotInfo, FacilityType, TeamFacilityCaps };
import type {
  AlertPingOptions,
  SimAlertPing,
  SimBuildingState,
  SimBusAudioEvent,
  SimTeamState,
  SimUnitState,
  Simulation,
} from '../simulation.js';

export interface CreateTeamMeta {
  campaignScenarioId?: string;
  name?: string;
  allianceTeam?: number;
  colorIndex?: number;
  difficulty?: string;
  isHuman?: boolean;
  isWaveDirector?: boolean;
  siegeRole?: SiegeRole;
  isHostileTeam?: boolean;
  startingCredits?: number;
  baseStorage?: number;
}

export function campaignRivalTeam(id: number, scenarioId?: string) {
  const faction = id === 1 && scenarioId ? campaignRival(scenarioId) : undefined;
  return faction ? { faction, name: FACTIONS[faction].name } : undefined;
}

export function createTeamState(id: number, factionId: string, meta: CreateTeamMeta = {}): SimTeamState {
  const rival = campaignRivalTeam(id, meta.campaignScenarioId);
  const faction =
    rival?.faction ?? (FACTIONS[factionId] ? factionId : FACTION_ORDER[id % FACTION_ORDER.length] || 'ironbloom');
  const startCredits =
    meta.startingCredits !== undefined && Number.isFinite(meta.startingCredits) && meta.startingCredits >= 0
      ? meta.startingCredits
      : STARTING_CREDITS;
  const baseStorage =
    meta.baseStorage !== undefined && Number.isFinite(meta.baseStorage) && meta.baseStorage > BASE_STORAGE
      ? meta.baseStorage
      : BASE_STORAGE;
  const rawDiff = meta.difficulty || 'normal';
  const difficulty = AI_DIFFICULTIES[rawDiff as keyof typeof AI_DIFFICULTIES] ? rawDiff : 'normal';
  const isWaveDirector = Boolean(meta.isWaveDirector);
  const isHuman = isWaveDirector ? false : meta.isHuman !== undefined ? Boolean(meta.isHuman) : id === 0;
  const cleanName = typeof meta.name === 'string' ? meta.name.trim().slice(0, 28) : '';
  const fallbackName = isWaveDirector
    ? 'Wave Director'
    : isHuman
      ? id === 0
        ? 'Commander'
        : `Commander ${id + 1}`
      : `AI Commander ${id + 1}`;
  return {
    id,
    name: rival?.name || cleanName || fallbackName,
    faction,
    allianceTeam: meta.allianceTeam !== undefined ? meta.allianceTeam : id + 1,
    colorIndex: meta.colorIndex !== undefined ? meta.colorIndex : id,
    difficulty,
    isHuman,
    ...(isWaveDirector ? { isWaveDirector: true } : {}),
    ...(meta.siegeRole ? { siegeRole: meta.siegeRole } : {}),
    ...(meta.isHostileTeam ? { isHostileTeam: true } : {}),
    defeated: false,
    credits: startCredits,
    alloy: STARTING_ALLOY,
    alloyIncome: BASE_ALLOY_TRICKLE,
    alloyDrain: 0,
    upkeepPerMinute: 0,
    upkeepShortfallSec: 0,
    vtxRelayIncome: 0,
    baseStorage,
    storageCap: baseStorage,
    baseAlloyStorage: BASE_ALLOY_STORAGE,
    alloyStorageCap: BASE_ALLOY_STORAGE,
    rawVtx: 0,
    rawVtxCap: 0,
    vtxProcessCap: 0,
    vtxProcessRate: 0,
    vtxPurityMult: 1.0,
    rawScrap: 0,
    rawScrapCap: 0,
    scrapProcessCap: 0,
    scrapProcessRate: 0,
    scrapPurityMult: 1.0,
    _rawVtxAlertCooldown: -999,
    _rawScrapAlertCooldown: -999,
    _alloyAlertCooldown: 0,
    surrendered: false,
    _trainerRoundRobin: {},
    powerProduced: 0,
    powerConsumed: 0,
    lowPower: false,
    powerFactor: 1.0,
    readyBuilding: null,
    research: new Set(),
    powerCooldowns: {
      recon_sweep: 0,
      emp_shockwave: 0,
      catalyst_strike: 0,
    },
    queues: {
      building: [],
      droid: [],
      vehicle: [],
      research: [],
    },
  };
}

/** A legacy save or full guest snapshot carries no upkeep fields. */
export function restoreTeamUpkeep(
  team: SimTeamState,
  { upkeepPerMinute, upkeepShortfallSec }: Partial<Pick<SimTeamState, 'upkeepPerMinute' | 'upkeepShortfallSec'>>
): void {
  team.upkeepPerMinute =
    typeof upkeepPerMinute === 'number' && Number.isFinite(upkeepPerMinute) ? Math.max(0, upkeepPerMinute) : 0;
  team.upkeepShortfallSec =
    typeof upkeepShortfallSec === 'number' && Number.isFinite(upkeepShortfallSec)
      ? clamp(upkeepShortfallSec, 0, MAX_UPKEEP_SHORTFALL_SEC)
      : 0;
}

function beginBuildingTierUpgrade(
  sim: Simulation,
  team: number,
  b: SimBuildingState,
  nextTier: number,
  creditCost: number,
  alloyCost: number
): boolean {
  const ts = sim.teams[team];
  if (ts.credits < creditCost || (ts.alloy ?? 0) < alloyCost) {
    sim._emitInsufficientFunds(team);
    return false;
  }
  ts.credits -= creditCost;
  ts.alloy = (ts.alloy ?? 0) - alloyCost;
  b.upgradingTier = nextTier;
  b.upgradeProgress = 0;
  b._upgradePaidCredits = creditCost;
  b._upgradePaidAlloy = alloyCost;
  return true;
}

function findUpgradableBuilding(
  sim: Simulation,
  team: number,
  buildingId: number,
  typeA: string,
  typeB: string,
  requireCompleted: boolean
): SimBuildingState | null {
  const ts = sim.teams[team];
  if (!ts || (requireCompleted && (sim.tacticalGauntlet?.active || ts.defeated))) return null;
  const b = sim.buildingById.get(buildingId);
  if (!b || b.team !== team || b.hp <= 0 || (b.type !== typeA && b.type !== typeB)) return null;
  if (requireCompleted && ((b.buildProgress ?? 1.0) < 1.0 || b.packing)) return null;
  return b;
}

function abortBuildingTierUpgrade(
  sim: Simulation,
  team: number,
  b: SimBuildingState,
  fallbackCredits: number,
  fallbackAlloy: number
): boolean {
  const ts = sim.teams[team];
  ts.credits += b._upgradePaidCredits ?? fallbackCredits;
  ts.alloy = (ts.alloy ?? 0) + (b._upgradePaidAlloy ?? fallbackAlloy);
  b.upgradingTier = 0;
  b.upgradeProgress = 0;
  b._upgradePaidCredits = 0;
  b._upgradePaidAlloy = 0;
  return true;
}

function removeBuildingAndRefresh(sim: Simulation, idx: number, b: SimBuildingState, team: number): void {
  sim.buildings.splice(idx, 1);
  sim.buildingById.delete(b.id);
  if (b.type === 'tech') sim.relics?.releaseFromBuilding?.(b, 'sold');
  sim._bldSpatialVer = (sim._bldSpatialVer || 0) + 1;
  sim._influenceVersion = (sim._influenceVersion || 0) + 1;
  sim.pathfinder.updateBuildingObstacles(sim.buildings, sim.teams);
  sim._updateWallConnections();
  sim.recalculateEconomy();
  if (team === sim.localTeam) sim._rebuildInfluenceField();
  sim._checkVictory();
}

function emitLowPowerAnnouncement(sim: Simulation, lt: number): void {
  sim._announceCooldowns.low_power = sim.time;
  const yard = sim.buildings.find((b) => b.team === lt && b.hp > 0);
  sim._emitAudioEvent({
    kind: 'announce',
    cue: 'low_power',
    faction: sim._getTeamFactionId(lt),
    wx: yard?.x ?? 0,
    wz: yard?.z ?? 0,
    label: 'LOW POWER',
    textKey: 'economy.lowPower',
  });
}

function findTeamYard(
  sim: Simulation,
  team: number,
  buildingId: number | null,
  fallbackPredicate: (item: SimBuildingState) => boolean
): SimBuildingState | undefined {
  return buildingId != null
    ? sim.buildings.find(
        (item) => item && item.id === buildingId && item.team === team && item.type === 'yard' && item.hp > 0
      )
    : sim.buildings.find(
        (item) => item && item.team === team && item.type === 'yard' && item.hp > 0 && fallbackPredicate(item)
      );
}

/** Own economy building (preferred drop-off, then yard, then any live building) for storage alert jumps. */
function findTeamEconomyAnchor(
  sim: Simulation,
  team: number,
  preferredType: 'refinery' | 'extractor'
): { x: number; z: number } | null {
  let yard: SimBuildingState | null = null;
  let anyOwn: SimBuildingState | null = null;
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!b || b.team !== team || b.hp <= 0) continue;
    if (b.type === preferredType && (b.buildProgress ?? 1.0) >= 1.0) return { x: b.x, z: b.z };
    if (!yard && b.type === 'yard') yard = b;
    if (!anyOwn) anyOwn = b;
  }
  const fallback = yard || anyOwn;
  return fallback ? { x: fallback.x, z: fallback.z } : null;
}

function getEconomyYield(sim: Simulation, team: number): number {
  const logBoost = sim.strategy?.getLogisticsBoost?.(team) ?? 1.0;
  return (
    (sim.relics?.getTeamBonuses?.(team)?.yieldMult ?? 1.0) *
    logBoost *
    (sim.doomsday?.getEconomyYieldMult?.() ?? 1.0) *
    (typeof sim._getUnfairAiMult === 'function' ? sim._getUnfairAiMult(team, 'incomeMult') : 1.0)
  );
}

interface FacilityRoster {
  refinery: SimBuildingState[];
  extractor: SimBuildingState[];
  hasYard: boolean;
  maxHarmonicTier: number;
}

function createFacilityRoster(): FacilityRoster {
  return { refinery: [], extractor: [], hasYard: false, maxHarmonicTier: 0 };
}

// Called for completed, living structures. Powered-off refineries still
// affect Glassbone purity and a powered-off yard still provides storage.
function collectFacility(roster: FacilityRoster, b: SimBuildingState): void {
  if (b.packing) return;
  if (b.type === 'yard' || b.type === 'refinery') {
    if ((b.harmonicTier ?? 0) > roster.maxHarmonicTier) roster.maxHarmonicTier = b.harmonicTier ?? 0;
    if (b.type === 'yard') roster.hasYard = true;
    else if (!b.poweredOff) roster.refinery.push(b);
  } else if (b.type === 'extractor' && !b.poweredOff) {
    roster.extractor.push(b);
  }
}

function collectFacilities(sim: Simulation, team: number, type?: FacilityType): FacilityRoster {
  const roster = createFacilityRoster();
  const buildings = sim.buildings || [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.team !== team || (type && b.type !== type && b.type !== 'yard')) continue;
    if (b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
    collectFacility(roster, b);
  }
  return roster;
}

function compareFacilityRank(a: SimBuildingState, b: SimBuildingState): number {
  return (b.yardTier || 1) - (a.yardTier || 1) || a.id - b.id;
}

function rankFacilities(online: SimBuildingState[]): void {
  // The usual one or two facilities are already in order. Insertion sort
  // keeps short lists in place, with a bounded cost for larger bases.
  if (online.length > 12) {
    online.sort(compareFacilityRank);
    return;
  }
  for (let i = 1; i < online.length; i++) {
    const b = online[i];
    let j = i;
    while (j > 0 && compareFacilityRank(b, online[j - 1]) < 0) {
      online[j] = online[j - 1];
      j--;
    }
    online[j] = b;
  }
}

function tallyFacilities(
  sim: Simulation,
  team: number,
  type: FacilityType,
  facilities: FacilityRoster,
  econSpeedMult: number,
  slots?: FacilitySlotInfo[],
  inspectedId?: number
) {
  const ts = sim.teams[team];
  const online = facilities[type];
  const researched = ts.research?.has(type === 'refinery' ? 'upg_crystal_cracking' : 'upg_scrap_smelting');
  const glassbonePurityAdd =
    type === 'refinery' && ts.faction === 'glassbone' ? 0.2 + Math.min(2, facilities.maxHarmonicTier) * 0.05 : 0;
  const purityMult = 1.0 + (researched ? 0.15 : 0) + glassbonePurityAdd;
  let rawCap = type === 'extractor' && facilities.hasYard ? BASE_RAW_SCRAP_BUFFER : 0;
  if (!online.length) return { processCap: 0, rawCap, purityMult };
  rankFacilities(online);
  const hasLogistics = Boolean(ts.research?.has('upg_logistics_net'));
  const researchRateMult = researched ? 1.25 : 1.0;
  const excessPower = (ts.powerProduced || 0) - (ts.powerConsumed || 0);
  const heliosTier =
    ts.faction === 'aurelia'
      ? excessPower >= FACTION_MECHANICS_CONSTANTS.aurelia.heliosTier2Power
        ? 2
        : excessPower >= FACTION_MECHANICS_CONSTANTS.aurelia.heliosTier1Power
          ? 1
          : 0
      : 0;
  const heliosRateMult = heliosTier >= 2 ? 1.2 : heliosTier === 1 ? 1.1 : 1.0;
  const rustbornRateMult = type === 'extractor' && ts.faction === 'rustborn' ? 1.15 : 1.0;
  const powerFactor = ts.powerFactor ?? (ts.lowPower ? (ts.faction === 'rustborn' ? 0.8 : 0.5) : 1.0);

  const hopperMult = hasLogistics ? 1.5 : 1.0;
  const unloadMult = hasLogistics ? 0.65 : 1.0;
  let processCap = 0;

  for (let rank = 0; rank < online.length; rank++) {
    const b = online[rank];
    // The inspector needs the same rank as the full list but only one rate.
    if (inspectedId !== undefined && b.id !== inspectedId) continue;
    const tier = clamp(b.yardTier || 1, 1, 3);
    const spec = FACILITY_TIERS[type][tier] || FACILITY_TIERS[type][1];
    const baseWeight = rank < FACILITY_DR_WEIGHTS.length ? FACILITY_DR_WEIGHTS[rank] : FACILITY_DR_FLOOR;
    const slotWeight = baseWeight + (hasLogistics && rank >= 1 && rank <= 3 ? FACILITY_LOGISTICS_DR_BONUS : 0);

    let furnaceMult = 1.0;
    if (type === 'extractor' && ts.faction === 'ironbloom') {
      const stacks =
        b.furnaceStacks !== undefined
          ? b.furnaceStacks
          : computeFurnaceStacks(sim as unknown as FactionMechanicsSimLike, b);
      if (stacks >= 1) furnaceMult = 1.2;
    }
    const adjMult = sim.strategy?.getAdjacencyBonus?.(b)?.prodSpeedMult ?? 1.0;
    const effectiveRate =
      spec.processRate *
      slotWeight *
      researchRateMult *
      heliosRateMult *
      rustbornRateMult *
      furnaceMult *
      adjMult *
      econSpeedMult *
      powerFactor;
    const slotRawCap = Math.round(spec.rawCap * hopperMult);

    processCap += effectiveRate;
    rawCap += slotRawCap;
    slots?.push({
      buildingId: b.id,
      type,
      tier,
      rank,
      slotWeight,
      baseRate: spec.processRate,
      effectiveRate,
      rawCap: slotRawCap,
      unloadTime: Math.round(spec.unloadTime * unloadMult * 100) / 100,
      online: true,
    });
  }

  return { processCap, rawCap, purityMult };
}

export function computeTeamFacilityCaps(sim: Simulation, team: number, type: FacilityType): TeamFacilityCaps {
  const slots: FacilitySlotInfo[] = [];
  if (!sim.teams?.[team]) return { type, processCap: 0, rawCap: 0, purityMult: 1.0, slots };
  const facilities = collectFacilities(sim, team, type);
  const totals = tallyFacilities(sim, team, type, facilities, getEconomyYield(sim, team), slots);
  return { type, processCap: totals.processCap, rawCap: totals.rawCap, purityMult: totals.purityMult, slots };
}

export function getFacilitySlotInfo(
  sim: Simulation,
  building: SimBuildingState | null | undefined
): FacilitySlotInfo | null {
  if (!building || (building.type !== 'refinery' && building.type !== 'extractor')) return null;
  const { team, type } = building;
  const ts = sim.teams?.[team];
  if (ts) {
    const slots: FacilitySlotInfo[] = [];
    const facilities = collectFacilities(sim, team, type);
    tallyFacilities(sim, team, type, facilities, getEconomyYield(sim, team), slots, building.id);
    if (slots.length) return slots[0];
  }
  const hasLogistics = Boolean(ts?.research?.has('upg_logistics_net'));
  const tier = clamp(building.yardTier || 1, 1, 3);
  const spec = FACILITY_TIERS[type][tier] || FACILITY_TIERS[type][1];
  return {
    buildingId: building.id,
    type,
    tier,
    rank: -1,
    slotWeight: 0,
    baseRate: spec.processRate,
    effectiveRate: 0,
    rawCap: Math.round(spec.rawCap * (hasLogistics ? 1.5 : 1.0)),
    unloadTime: Math.round(spec.unloadTime * (hasLogistics ? 0.65 : 1.0) * 100) / 100,
    online: false,
  };
}

function syncTeamFacilityCaps(
  sim: Simulation,
  team: number,
  yieldMult = getEconomyYield(sim, team),
  facilities = collectFacilities(sim, team)
): void {
  const ts = sim.teams[team];
  if (!ts) return;
  const vtxCaps = tallyFacilities(sim, team, 'refinery', facilities, yieldMult);
  const scrapCaps = tallyFacilities(sim, team, 'extractor', facilities, yieldMult);
  ts.rawVtxCap = vtxCaps.rawCap;
  ts.vtxProcessCap = vtxCaps.processCap;
  ts.vtxPurityMult = vtxCaps.purityMult;
  ts.rawVtx = Math.min(Math.max(0, ts.rawVtx ?? 0), ts.rawVtxCap);

  ts.rawScrapCap = scrapCaps.rawCap;
  ts.scrapProcessCap = scrapCaps.processCap;
  ts.scrapPurityMult = scrapCaps.purityMult;
  ts.rawScrap = Math.min(Math.max(0, ts.rawScrap ?? 0), ts.rawScrapCap);
}

function depositRawResource(
  sim: Simulation,
  team: number,
  kind: 'vtx' | 'scrap',
  amount: number,
  { silent = false, worldX, worldZ }: { silent?: boolean; worldX?: number; worldZ?: number } = {}
): number {
  const ts = sim.teams[team];
  if (!ts || !Number.isFinite(amount) || amount <= 0) return 0;
  const isVtx = kind === 'vtx';
  const cap = isVtx ? (ts.rawVtxCap ?? 0) : (ts.rawScrapCap ?? 0);
  const current = isVtx ? (ts.rawVtx ?? 0) : (ts.rawScrap ?? 0);
  const room = Math.max(0, cap - current);
  const added = Math.min(room, amount);
  if (added > 0) {
    if (isVtx) ts.rawVtx = current + added;
    else ts.rawScrap = current + added;
  }
  const cooldown = isVtx ? (ts._rawVtxAlertCooldown ?? -999) : (ts._rawScrapAlertCooldown ?? -999);
  if (added < amount - 1e-6 && !silent && team === (sim.localTeam ?? 0) && sim.time - cooldown >= 20) {
    if (isVtx) ts._rawVtxAlertCooldown = sim.time;
    else ts._rawScrapAlertCooldown = sim.time;
    const bType = isVtx ? 'refinery' : 'extractor';
    const facName = getDefName(BUILDINGS[bType], sim._getTeamFactionId(team)) || (isVtx ? 'Refinery' : 'Scrap Smelter');
    const hasWorldPos =
      typeof worldX === 'number' && Number.isFinite(worldX) && typeof worldZ === 'number' && Number.isFinite(worldZ);
    const alertPos = hasWorldPos ? { x: worldX, z: worldZ } : findTeamEconomyAnchor(sim, team, bType);
    sim.pushAlert(
      isVtx ? 'raw_vtx_full' : 'raw_scrap_full',
      `${facName} hopper full! Upgrade or add ${facName}s.`,
      alertPos?.x ?? 0,
      alertPos?.z ?? 0,
      team
    );
  }
  return added;
}

const NET_GLOBAL_ANNOUNCE_CUES = new Set([
  'orbital_warning',
  'ion_storm',
  'acid_surge',
  'relic_detected',
  'relic_picked_up',
  'relic_dropped',
  'relic_secured',
  'relic_stolen',
  'enemy_relic',
  'enemy_relic_socketed',
  'bridge_destroyed',
  'wonder_ascendance',
  'wonder_stage',
  'cache_drop',
  'doomsday_built',
  'doomsday_ready',
  'doomsday_launch',
  'wave_telegraph',
  'wave_start',
  'wave_boss',
  'wave_event',
  'wave_cleared',
]);

// Producers that only write to the legacy log. Mirror these once onto the
// structured bus for normal playback and network delivery.
export const LEGACY_BUS_CUES = new Set([
  'crystal_detonate',
  'voltaic_burst',
  'catalyst_strike',
  'catalyst_launch',
  'emp_shockwave',
  'recon_sweep',
  'promote',
  'unload',
  'harvest_spark',
  'crystal_bloom',
]);

const NET_LOCAL_ONLY_AUDIO_KINDS = new Set(['build_complete', 'radar_ping']);

function shouldForwardAudioEventToNet(ev: SimBusAudioEvent): boolean {
  if (!ev || typeof ev.kind !== 'string' || !ev.kind) return false;
  if (ev.kind === 'announce') {
    return typeof ev.cue === 'string' && NET_GLOBAL_ANNOUNCE_CUES.has(ev.cue);
  }
  return !NET_LOCAL_ONLY_AUDIO_KINDS.has(ev.kind);
}

function compactNetAudioEvent(ev: SimBusAudioEvent): SimBusAudioEvent {
  const r1 = (n: number): number => Math.round(n * 10) / 10;
  const out: SimBusAudioEvent = { ...ev };
  if (typeof out.wx === 'number' && Number.isFinite(out.wx)) out.wx = r1(out.wx);
  if (typeof out.wz === 'number' && Number.isFinite(out.wz)) out.wz = r1(out.wz);
  if (typeof out.x === 'number' && Number.isFinite(out.x)) out.x = r1(out.x);
  if (typeof out.z === 'number' && Number.isFinite(out.z)) out.z = r1(out.z);
  return out;
}

export function recordAlertPingEntry(sim: Simulation, ping: SimAlertPing): void {
  sim.alertPings.push(ping);
  if (sim.alertPings.length > 12) {
    sim.alertPings.shift();
  }
  sim._lastAlertPing = {
    x: ping.x,
    z: ping.z,
    kind: ping.kind,
    label: ping.label,
    ...(ping.textKey ? { textKey: ping.textKey } : {}),
    ...(ping.textParams ? { textParams: { ...ping.textParams } } : {}),
    cue: ping.cue,
    time: ping.time,
  };
}

export const economyMethods = {
  getEffectiveCost(
    this: Simulation,
    team: number,
    baseCost: number,
    kind: 'unit' | 'building' | 'other' = 'other'
  ): number {
    if (!baseCost || baseCost <= 0) return 0;
    const faction = this.getFaction(team);
    const factionMult = kind === 'unit' ? (faction.unitCostMult ?? faction.costMult ?? 1.0) : (faction.costMult ?? 1.0);
    const docBonus = this.strategy?.getDoctrineBonuses?.(team);
    const docMult = kind === 'building' && docBonus?.unitCostOnly ? 1.0 : (docBonus?.costMult ?? 1.0);
    return Math.max(0, Math.round(baseCost * factionMult * docMult));
  },

  getTeam(this: Simulation, team: number): SimTeamState | undefined {
    return this.teams[team];
  },

  getFaction(this: Simulation, team: number): FactionDef {
    return FACTIONS[this.teams[team]?.faction] || FACTIONS.ironbloom;
  },

  hasPrereqs(this: Simulation, team: number, prereqs?: string[]): boolean {
    if (!prereqs || prereqs.length === 0) return true;
    const ts = this.teams[team];
    for (let i = 0; i < prereqs.length; i++) {
      const req = prereqs[i];
      if (RESEARCH[req]) {
        if (!ts?.research?.has(req)) return false;
        continue;
      }
      const has = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === req
      );
      if (!has) return false;
    }
    return true;
  },

  canAffordBuilding(this: Simulation, team: number, type: string): boolean {
    const ts = this.teams[team];
    if (!ts) return false;
    const def = resolveBuildingDef(type, ts.faction);
    if (!def || !def.buildable || !isAllowedForFaction(def, ts.faction)) return false;
    if (!this.hasPrereqs(team, def.prereq)) return false;
    if (ts.credits < this.getEffectiveCost(team, def.cost, 'building')) return false;
    if ((ts.alloy ?? 0) < this.getEffectiveCost(team, def.alloyCost || 0, 'building')) return false;
    return true;
  },

  startBuildingQueue(this: Simulation, team: number, type: string): boolean {
    return this.queueProduction(team, 'building', type);
  },

  cancelConstruction(this: Simulation, team: number, buildingId: number): boolean {
    const idx = this.buildings.findIndex(
      (b) => b.id === buildingId && b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) < 1.0
    );
    if (idx < 0) return false;
    const b = this.buildings[idx];
    if (b.type === 'yard') return false;
    const ts = this.teams[team];
    const def = resolveBuildingDef(b.type, ts?.faction);
    const refundCredits =
      b._paidCredits != null
        ? Math.round(b._paidCredits * 0.75)
        : Math.round(this.getEffectiveCost(team, def?.cost || 0, 'building') * 0.75);
    const refundAlloy =
      b._paidAlloy != null
        ? Math.round(b._paidAlloy * 0.75)
        : Math.round(this.getEffectiveCost(team, def?.alloyCost || 0, 'building') * 0.75);

    if (ts) {
      ts.credits += refundCredits;
      ts.alloy = (ts.alloy ?? 0) + refundAlloy;
    }
    if (refundCredits > 0) {
      this.popups.push({
        text: `+$${refundCredits}`,
        x: b.x,
        y: b.y + 3.0,
        z: b.z,
        team,
        color: '#e8b339',
        life: 1.4,
        maxLife: 1.4,
      });
    }

    removeBuildingAndRefresh(this, idx, b, team);
    return true;
  },

  recalculateEconomy(this: Simulation): void {
    for (let t = 0; t < this.teams.length; t++) {
      const ts = this.teams[t];
      const hasGridUpgrade = ts.research.has('upg_power_grid');
      let produced = 0;
      let consumed = 0;
      let storage = ts.baseStorage || BASE_STORAGE;
      let alloyStorage = ts.baseAlloyStorage || BASE_ALLOY_STORAGE;
      let siphonPowerSum = 0;

      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (b.team !== t || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
        const def = resolveBuildingDef(b.type, ts.faction);
        if (!def) continue;
        if (ts.faction === 'ironbloom') {
          b.furnaceStacks = computeFurnaceStacks(this as unknown as FactionMechanicsSimLike, b);
        }
        if (b.poweredOff) continue;
        if (b.type === 'silo') {
          storage += (b.yardTier || 1) >= 2 ? SILO_TIER2_UPGRADE.silo.storage : def.storage || 0;
        } else if (def.storage) {
          storage += def.storage;
        }
        if (b.type === 'alloysilo') {
          alloyStorage += (b.yardTier || 1) >= 2 ? SILO_TIER2_UPGRADE.alloysilo.alloyStorage : def.alloyStorage || 0;
        } else if (def.alloyStorage) {
          alloyStorage += def.alloyStorage;
        }

        const tierPowerBonus =
          b.type === 'yard'
            ? YARD_TIERS[b.yardTier || 1]?.powerBonus || 0
            : b.type === 'refinery' || b.type === 'extractor'
              ? getFacilityPowerDelta(b.type, b.yardTier || 1)
              : 0;
        const effectivePow = (def.power || 0) + tierPowerBonus;
        if (effectivePow > 0) {
          const gridMult = hasGridUpgrade && (b.type === 'yard' || b.type === 'power') ? 1.3 : 1.0;
          const facPowMult = this.getFaction(t).powerOutputMult ?? 1.0;
          produced += Math.round(effectivePow * gridMult * facPowMult);
        } else if (effectivePow < 0) {
          consumed += -effectivePow;
        }

        // Rustborn Bootleg Power Siphon on relay_pylon contributes scavenged MW directly to grid output.
        if (ts.faction === 'rustborn' && b.type === 'relay_pylon' && (b.siphonPower || 0) > 0) {
          siphonPowerSum += b.siphonPower || 0;
          produced += b.siphonPower || 0;
        }
      }

      ts._lastSiphonPower = siphonPowerSum;
      produced += this.worldMechanics?.getTeamPowerBonus?.(t) || 0;
      produced += this.strategy?.getTeamPowerBonus?.(t) || 0;
      ts.powerProduced = produced;
      ts.powerConsumed = consumed;
      if (this.tacticalGauntlet?.active && this.tacticalGauntlet.managesTeamPowerGrid(t)) {
        ts.lowPower = false;
        ts.powerFactor = 1.0;
      } else {
        ts.lowPower = consumed > produced;
        // Rustborn jerry-rigged generators cap Low-Power penalty at 0.8x instead of 0.5x.
        ts.powerFactor = ts.lowPower ? (ts.faction === 'rustborn' ? 0.8 : 0.5) : 1.0;
      }
      ts.storageCap = storage;
      ts.alloyStorageCap = alloyStorage;
      if (ts.faction === 'glassbone' || (this.photonicLinks && this.photonicLinks.some((l) => l.team === t))) {
        rebuildPhotonicLattice(this as unknown as FactionMechanicsSimLike, t);
      }
      syncTeamFacilityCaps(this, t);
    }

    // Low Power announcement when localTeam flips false -> true (or persists every 32s)
    const lt = this.localTeam ?? 0;
    const isLow = lt >= 0 ? Boolean(this.teams[lt]?.lowPower) : false;
    if (lt >= 0 && this._simInitialized && isLow) {
      if (!this._prevLocalLowPower || this.time - (this._announceCooldowns.low_power ?? -999) >= 32.0) {
        emitLowPowerAnnouncement(this, lt);
      }
    }
    this._prevLocalLowPower = isLow;
  },

  getPopCap(this: Simulation, team: number): number {
    return yardCapacity(this.buildings, team);
  },

  getPopUsage(this: Simulation, team: number): { used: number; queued: number; cap: number; maxCap: number } {
    const ts = this.teams[team];
    let used = 0;
    // Read once: an observer's team view filters the whole list on every read of `units`.
    const units = this.units;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.team !== team || u.hp <= 0) continue;
      if (u.isDecoy) continue;
      used += u.popCost ?? resolveUnitDef(u.type, ts?.faction)?.popCost ?? UNITS[u.type]?.popCost ?? 1;
      if (u.passengers) {
        for (const passenger of u.passengers) used += passenger.popCost;
      }
    }
    const garrisons = this.worldMechanics?.garrisons || [];
    for (let i = 0; i < garrisons.length; i++) {
      const g = garrisons[i];
      if (!g || g.owner !== team || !g.occupants) continue;
      for (let j = 0; j < g.occupants.length; j++) {
        const occ = g.occupants[j] as { team?: number; type?: string; popCost?: number } | null | undefined;
        if (!occ || occ.team !== team) continue;
        used +=
          occ.popCost ?? resolveUnitDef(occ.type || '', ts?.faction)?.popCost ?? UNITS[occ.type || '']?.popCost ?? 1;
      }
    }
    let queued = 0;
    if (ts?.queues) {
      for (const cat of ['droid', 'vehicle'] as const) {
        const q = ts.queues[cat] || [];
        for (let i = 0; i < q.length; i++) {
          // A guest's pending (unconfirmed) entry is presentation only, not population.
          if ((q[i] as { _optCreatedAt?: number })._optCreatedAt !== undefined) continue;
          queued += queuedPopulation(
            q[i],
            resolveUnitDef(q[i].type, ts.faction)?.popCost ?? UNITS[q[i].type]?.popCost ?? 1
          );
        }
      }
    }
    const cap = this.getPopCap(team);
    return {
      used,
      queued,
      cap,
      maxCap: capacityLimit(this.nomadicConfig?.maxYardCount),
    };
  },

  _applyYardTierStats(
    this: Simulation,
    b: SimBuildingState,
    tier: number,
    { healDelta = false }: { healDelta?: boolean } = {}
  ): void {
    if (!b || b.type !== 'yard') return;
    const clampedTier = clamp(tier || 1, 1, 4);
    b.yardTier = clampedTier;
    const tierDef = YARD_TIERS[clampedTier] || YARD_TIERS[1];
    const faction = this.getFaction(b.team);
    const yardDef = resolveBuildingDef('yard', this.teams[b.team]?.faction);
    const buildingHpMult = faction?.buildingHpMult ?? faction?.hpMult ?? 1.0;
    const baseMaxHp = b._baseMaxHp || Math.round((yardDef?.hp || BUILDINGS.yard?.hp || 1800) * buildingHpMult);
    b._baseMaxHp = baseMaxHp;
    const prevMax = b.maxHp || baseMaxHp;
    const newMax = Math.round(baseMaxHp * (1 + (tierDef.hpBonus || 0)));
    b.maxHp = Math.max(1, newMax);
    if (healDelta && b.maxHp > prevMax) {
      b.hp = Math.min(b.maxHp, b.hp + (b.maxHp - prevMax));
    } else if (b.hp > b.maxHp) {
      b.hp = b.maxHp;
    }
  },

  upgradeYard(this: Simulation, team: number, buildingId: number | null = null): boolean {
    if (this.tacticalGauntlet?.active) return false;
    const ts = this.teams[team];
    if (!ts || ts.defeated) return false;
    const b = findTeamYard(
      this,
      team,
      buildingId,
      (item) => (item.yardTier || 1) < 4 && !item.upgradingTier && !item.packing && (item.buildProgress ?? 1.0) >= 1.0
    );
    if (!b || (b.buildProgress ?? 1.0) < 1.0 || b.packing) return false;
    const curTier = clamp(b.yardTier || 1, 1, 4);
    if (curTier >= 4 || (b.upgradingTier || 0) > 0) return false;

    const nextTier = curTier + 1;
    const tierDef = YARD_TIERS[nextTier];
    if (!tierDef) return false;
    return beginBuildingTierUpgrade(this, team, b, nextTier, tierDef.cost || 0, tierDef.alloyCost || 0);
  },

  cancelYardUpgrade(this: Simulation, team: number, buildingId: number | null = null): boolean {
    const ts = this.teams[team];
    if (!ts) return false;
    const b = findTeamYard(this, team, buildingId, (item) => (item.upgradingTier || 0) > 0);
    if (!b || !(b.upgradingTier > 0)) return false;
    const tierDef = YARD_TIERS[b.upgradingTier];
    return abortBuildingTierUpgrade(this, team, b, tierDef?.cost || 0, tierDef?.alloyCost || 0);
  },

  upgradeSilo(this: Simulation, team: number, buildingId: number): boolean {
    const b = findUpgradableBuilding(this, team, buildingId, 'silo', 'alloysilo', true);
    if (!b || (b.yardTier || 1) >= 2 || (b.upgradingTier || 0) > 0) return false;
    const spec = SILO_TIER2_UPGRADE[b.type as 'silo' | 'alloysilo'];
    return beginBuildingTierUpgrade(this, team, b, 2, spec.cost, spec.alloyCost);
  },

  cancelSiloUpgrade(this: Simulation, team: number, buildingId: number): boolean {
    const b = findUpgradableBuilding(this, team, buildingId, 'silo', 'alloysilo', false);
    if (!b || !(b.upgradingTier > 0)) return false;
    const spec = SILO_TIER2_UPGRADE[b.type as 'silo' | 'alloysilo'];
    return abortBuildingTierUpgrade(this, team, b, spec.cost, spec.alloyCost);
  },

  upgradeFacility(this: Simulation, team: number, buildingId: number): boolean {
    const b = findUpgradableBuilding(this, team, buildingId, 'refinery', 'extractor', true);
    if (!b) return false;
    const curTier = clamp(b.yardTier || 1, 1, 3);
    if (curTier >= 3 || (b.upgradingTier || 0) > 0) return false;
    const nextTier = curTier + 1;
    const spec = FACILITY_TIERS[b.type as FacilityType][nextTier];
    if (!spec || !this.hasPrereqs(team, spec.prereq)) return false;
    return beginBuildingTierUpgrade(this, team, b, nextTier, spec.cost, spec.alloyCost);
  },

  cancelFacilityUpgrade(this: Simulation, team: number, buildingId: number): boolean {
    const b = findUpgradableBuilding(this, team, buildingId, 'refinery', 'extractor', false);
    if (!b || !(b.upgradingTier > 0)) return false;
    const spec = FACILITY_TIERS[b.type as FacilityType][b.upgradingTier];
    return abortBuildingTierUpgrade(this, team, b, spec?.cost || 0, spec?.alloyCost || 0);
  },

  getFacilitySlotInfo(this: Simulation, building: SimBuildingState | null | undefined): FacilitySlotInfo | null {
    return getFacilitySlotInfo(this, building);
  },

  depositRawVtx(
    this: Simulation,
    team: number,
    amount: number,
    opts?: { silent?: boolean; worldX?: number; worldZ?: number }
  ): number {
    return depositRawResource(this, team, 'vtx', amount, opts);
  },

  depositRawScrap(
    this: Simulation,
    team: number,
    amount: number,
    opts?: { silent?: boolean; worldX?: number; worldZ?: number }
  ): number {
    return depositRawResource(this, team, 'scrap', amount, opts);
  },

  _getUnfairAiMult(this: Simulation, team: number, field: 'incomeMult' | 'buildRateMult'): number {
    const ts = this.teams[team];
    if (!ts || ts.isHuman || ts.difficulty !== 'unfair') return 1.0;
    const cfg = AI_DIFFICULTIES.unfair as Record<string, unknown> | undefined;
    if (!cfg?.unfair) return 1.0;
    const val = cfg[field];
    return typeof val === 'number' ? val : 1.4;
  },

  depositCredits(this: Simulation, team: number, amount: number, worldX?: number, worldZ?: number): number {
    const ts = this.teams[team];
    if (!ts || amount <= 0) return 0;
    const room = Math.max(0, ts.storageCap - ts.credits);
    const wanted = Math.round(amount);
    const added = Math.min(room, wanted);
    ts.credits += added;
    this.stats[team].earned += added;

    if (added > 0) {
      if (worldX !== undefined && worldZ !== undefined) {
        const wy = this.map.getHeightAtWorld(worldX, worldZ) + 3.2;
        this.popups.push({
          text: `+$${added}`,
          textKey: 'economy.creditsPopup',
          textParams: { amount: added },
          x: worldX,
          y: wy,
          z: worldZ,
          team,
          color: '#a8ff4a',
          life: 1.5,
          maxLife: 1.5,
        });
      }
      this.pushAudioEvent('unload', { x: worldX || 0, z: worldZ || 0, amount: added, team });
    }
    const lt = this.localTeam ?? 0;
    const hasWorldPos =
      typeof worldX === 'number' && Number.isFinite(worldX) && typeof worldZ === 'number' && Number.isFinite(worldZ);
    const alertPos = hasWorldPos ? { x: worldX, z: worldZ } : findTeamEconomyAnchor(this, team, 'refinery');
    if (added < wanted && team === lt) {
      const siloName = getDefName(BUILDINGS.silo, this._getTeamFactionId(team)) || 'Silos';
      this.pushAlert(
        'storage',
        `You need a ${siloName} to store more credits.`,
        alertPos?.x ?? 0,
        alertPos?.z ?? 0,
        team,
        simText('economy.silosNeeded', { silo: siloName })
      );
    }
    if (this._simInitialized && team === lt && ts.credits >= ts.storageCap) {
      if (this.time - (this._announceCooldowns.silos_full ?? -999) >= 30.0) {
        this._announceCooldowns.silos_full = this.time;
        this._emitAudioEvent({
          kind: 'announce',
          cue: 'silos_full',
          faction: this._getTeamFactionId(team),
          wx: alertPos?.x ?? 0,
          wz: alertPos?.z ?? 0,
          label: 'SILOS NEEDED',
          textKey: 'economy.silosNeededShort',
        });
      }
    }
    return added;
  },

  depositAlloy(
    this: Simulation,
    team: number,
    amount: number,
    { silent = false, worldX, worldZ }: { silent?: boolean; worldX?: number; worldZ?: number } = {}
  ): number {
    const ts = this.teams[team];
    if (!ts || !Number.isFinite(amount) || amount <= 0) return 0;
    const cap = ts.alloyStorageCap || BASE_ALLOY_STORAGE;
    const current = ts.alloy ?? 0;
    const room = Math.max(0, cap - current);
    const added = Math.min(room, amount);
    if (added > 0) {
      ts.alloy = current + added;
      if (this.stats[team]) {
        this.stats[team].alloyEarned = (this.stats[team].alloyEarned || 0) + added;
      }
    }
    if (
      added < amount - 1e-6 &&
      !silent &&
      team === (this.localTeam ?? 0) &&
      this.time - (ts._alloyAlertCooldown ?? -999) >= 20
    ) {
      ts._alloyAlertCooldown = this.time;
      const alloySiloName = getDefName(BUILDINGS.alloysilo, this._getTeamFactionId(team)) || 'Alloy Vaults';
      const hasWorldPos =
        typeof worldX === 'number' && Number.isFinite(worldX) && typeof worldZ === 'number' && Number.isFinite(worldZ);
      const alertPos = hasWorldPos ? { x: worldX, z: worldZ } : findTeamEconomyAnchor(this, team, 'extractor');
      this.pushAlert(
        'alloy_storage',
        `You need more Alloy storage (${alloySiloName}).`,
        alertPos?.x ?? 0,
        alertPos?.z ?? 0,
        team,
        simText('economy.alloyVaultsNeeded', { vault: alloySiloName })
      );
    }
    return added;
  },

  _updateSalvageAndAlloy(this: Simulation, dt: number): void {
    // 1. Update neutral/contested Salvage Relay capture points across all 2..6 teams
    const useGrid = this._unitGridBuiltTick === this.tick && Boolean(this._unitGridCells);
    const invCell = useGrid ? 1.0 / this._unitGridCellSize : 0;
    const maxC = useGrid ? this._unitGridDim - 1 : 0;
    const r2 = 7.5 * 7.5;
    for (let i = 0; i < this.salvageNodes.length; i++) {
      const node = this.salvageNodes[i];
      node.animPhase = (node.animPhase || 0) + dt * 1.4;
      let soleTeam = -1;
      let soleIdx = Infinity;
      let contested = false;
      if (useGrid) {
        const minCx = clamp(Math.floor((node.x - 7.5) * invCell), 0, maxC);
        const maxCx = clamp(Math.floor((node.x + 7.5) * invCell), 0, maxC);
        const minCz = clamp(Math.floor((node.z - 7.5) * invCell), 0, maxC);
        const maxCz = clamp(Math.floor((node.z + 7.5) * invCell), 0, maxC);
        for (let cz = minCz; cz <= maxCz && !contested; cz++) {
          const rowOff = cz * this._unitGridDim;
          for (let cx = minCx; cx <= maxCx && !contested; cx++) {
            const cell = this._unitGridCells[rowOff + cx];
            for (let ui = 0; ui < cell.length; ui++) {
              const u: SimUnitState = cell[ui];
              if (!u || u.hp <= 0 || isSupportVehicle(u.type)) continue;
              const dx = u.x - node.x;
              const dz = u.z - node.z;
              if (dx * dx + dz * dz <= r2) {
                const idx = u._simIdx ?? ui;
                if (soleTeam === -1) {
                  soleTeam = u.team;
                  soleIdx = idx;
                } else if (soleTeam !== u.team && !this.isAllyTeam(soleTeam, u.team)) {
                  contested = true;
                  break;
                } else if (idx < soleIdx) {
                  soleTeam = u.team;
                  soleIdx = idx;
                }
              }
            }
          }
        }
      } else {
        for (let ui = 0; ui < this.units.length; ui++) {
          const u = this.units[ui];
          if (!u || u.hp <= 0 || isSupportVehicle(u.type)) continue;
          if (Math.hypot(u.x - node.x, u.z - node.z) <= 7.5) {
            if (soleTeam === -1) {
              soleTeam = u.team;
            } else if (soleTeam !== u.team && !this.isAllyTeam(soleTeam, u.team)) {
              contested = true;
              break;
            }
          }
        }
      }

      if (!contested && soleTeam >= 0 && node.owner !== soleTeam) {
        if (node.captureTeam !== soleTeam) {
          node.captureTeam = soleTeam;
          node.captureProgress = 0;
        }
        node.captureProgress = Math.min(1, node.captureProgress + dt / 3.5);
        if (node.captureProgress >= 1) {
          const prevOwner = node.owner;
          node.owner = soleTeam;
          this._emitAudioEvent({ kind: 'relay_capture', wx: node.x, wz: node.z, team: soleTeam });
          node.captureProgress = 0;
          node.captureTeam = -1;
          if (soleTeam === this.localTeam || prevOwner === this.localTeam) {
            this._rebuildInfluenceField();
          }
          const lt = this.localTeam ?? 0;
          if (lt >= 0 && soleTeam === lt) {
            this.popups.push({
              text: 'SALVAGE RELAY CAPTURED!',
              textKey: 'economy.relayCapturedPopup',
              x: node.x,
              y: node.y + 3.4,
              z: node.z,
              team: lt,
              color: '#f5c438',
              life: 1.8,
              maxLife: 1.8,
            });
            this.pushAlert(
              'capture',
              `SALVAGE RELAY ONLINE (+${SALVAGE_RELAY_RATE} ALY & +${SALVAGE_RELAY_RAW_SCRAP_RATE} SCRAP/s, +${SALVAGE_RELAY_VTX_RATE} VTX & +${SALVAGE_RELAY_RAW_VTX_RATE} RAW/s)`,
              node.x,
              node.z,
              lt,
              simText('economy.relayOnlineAlert', {
                aly: SALVAGE_RELAY_RATE,
                scrap: SALVAGE_RELAY_RAW_SCRAP_RATE,
                vtx: SALVAGE_RELAY_VTX_RATE,
                raw: SALVAGE_RELAY_RAW_VTX_RATE,
              })
            );
            if (this._simInitialized) {
              this.pushAlertPing('capture', node.x, node.z, 'SALVAGE RELAY CAPTURED', 'relay_captured', 5.5, {
                textKey: 'economy.relayCapturedPing',
              });
            }
          } else if (lt >= 0 && prevOwner === lt) {
            this.popups.push({
              text: 'RELAY LOST',
              textKey: 'economy.relayLostPopup',
              x: node.x,
              y: node.y + 3.4,
              z: node.z,
              team: lt,
              color: '#ff463d',
              life: 1.8,
              maxLife: 1.8,
            });
          }
          this._influenceVersion = (this._influenceVersion || 0) + 1;
        }
      } else if (soleTeam === -1 && node.captureProgress > 0) {
        node.captureProgress = Math.max(0, node.captureProgress - dt * 0.25);
        if (node.captureProgress <= 0) node.captureTeam = -1;
      }
    }

    // 2. Accumulate per-second Alloy & VTX income from Yard orbital tether, Alloy Smelters & Salvage Relays
    let needPowerRecalc = false;
    for (let t = 0; t < this.teams.length; t++) {
      const ts = this.teams[t];
      if (!ts || ts.defeated) continue;
      let rate = 0;
      let vtxBuildingRate = 0;
      let relayCount = 0;
      let hasYard = false;
      let normalSmelters = 0;
      let overpressureSmelters = 0;
      let siphonPowerSum = 0;
      const facilities = createFacilityRoster();
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.team !== t || (b.buildProgress ?? 1.0) < 1.0) continue;
        collectFacility(facilities, b);
        if (b.poweredOff) continue;
        if (b.type === 'yard') {
          hasYard = true;
        } else if (b.type === 'extractor') {
          if (ts.faction === 'ironbloom') {
            const stacks =
              b.furnaceStacks !== undefined
                ? b.furnaceStacks
                : computeFurnaceStacks(this as unknown as FactionMechanicsSimLike, b);
            b.furnaceStacks = stacks;
            if (stacks >= 1) {
              overpressureSmelters++;
            } else {
              normalSmelters++;
            }
          } else {
            normalSmelters++;
          }
        }
        if (ts.faction === 'rustborn' && b.type === 'relay_pylon' && (b.siphonPower || 0) > 0) {
          siphonPowerSum += b.siphonPower || 0;
        }
        const bDef = resolveBuildingDef(b.type, ts.faction);
        if (bDef?.alloyRate) {
          rate += bDef.alloyRate * (ts.lowPower ? 0.5 : 1.0);
        }
        if (bDef?.creditsPerSec) {
          vtxBuildingRate += bDef.creditsPerSec * (ts.lowPower ? 0.5 : 1.0);
        }
      }
      if (ts.faction === 'rustborn' && siphonPowerSum !== (ts._lastSiphonPower ?? 0)) {
        needPowerRecalc = true;
      }
      if (hasYard && !this.nomadic?.suppressAlloyTrickle?.() && !this.tacticalGauntlet?.active) {
        rate += BASE_ALLOY_TRICKLE;
      }
      for (let i = 0; i < this.salvageNodes.length; i++) {
        if (this.salvageNodes[i].owner === t) {
          rate += SALVAGE_RELAY_RATE;
          relayCount++;
        }
      }
      const docSalMult = this.strategy?.getDoctrineBonuses?.(t)?.salvageMult ?? 1.0;
      const yieldMult = getEconomyYield(this, t);
      syncTeamFacilityCaps(this, t, yieldMult, facilities);

      ts.alloyIncome = rate * yieldMult * docSalMult;
      const gained = ts.alloyIncome * dt;
      this.depositAlloy(t, gained);

      // Salvage Relays also stream raw Scrap & raw Vitrix into the team's facility buffers.
      if (relayCount > 0) {
        const rawScrapGain = relayCount * SALVAGE_RELAY_RAW_SCRAP_RATE * yieldMult * docSalMult * dt;
        const rawVtxGain = relayCount * SALVAGE_RELAY_RAW_VTX_RATE * yieldMult * dt;
        if (rawScrapGain > 0) this.depositRawScrap(t, rawScrapGain, { silent: true });
        if (rawVtxGain > 0) this.depositRawVtx(t, rawVtxGain, { silent: true });
      }

      // Process Raw Vitrix -> Credits at up to team vtxProcessCap * dt (pausing cleanly when credits storage is full).
      ts.vtxProcessRate = 0;
      let vtxProcessed = 0;
      const vtxCap = ts.storageCap || BASE_STORAGE;
      const vtxRoom = Math.max(0, vtxCap - ts.credits);
      const vtxPurity = Math.max(0.01, ts.vtxPurityMult || 1.0);
      if ((ts.rawVtx ?? 0) > 0 && (ts.vtxProcessCap ?? 0) > 0 && vtxRoom > 1e-6) {
        const drain = Math.min(ts.rawVtx, ts.vtxProcessCap * dt, vtxRoom / vtxPurity);
        if (drain > 0) {
          const refined = drain * vtxPurity;
          ts.rawVtx = Math.max(0, ts.rawVtx - drain);
          ts.credits = Math.min(vtxCap, ts.credits + refined);
          if (this.stats[t]) this.stats[t].earned = (this.stats[t].earned || 0) + refined;
          vtxProcessed = refined;
          ts.vtxProcessRate = dt > 0 ? refined / dt : 0;
        }
      }

      // Process Raw Scrap -> Alloy at up to team scrapProcessCap * dt (pausing cleanly when Alloy storage is full).
      ts.scrapProcessRate = 0;
      let scrapProcessed = 0;
      const alloyCap = ts.alloyStorageCap || BASE_ALLOY_STORAGE;
      const alloyRoomForScrap = Math.max(0, alloyCap - (ts.alloy ?? 0));
      const scrapPurity = Math.max(0.01, ts.scrapPurityMult || 1.0);
      if ((ts.rawScrap ?? 0) > 0 && (ts.scrapProcessCap ?? 0) > 0 && alloyRoomForScrap > 1e-6) {
        const drain = Math.min(ts.rawScrap, ts.scrapProcessCap * dt, alloyRoomForScrap / scrapPurity);
        if (drain > 0) {
          const smelted = drain * scrapPurity;
          ts.rawScrap = Math.max(0, ts.rawScrap - drain);
          const added = this.depositAlloy(t, smelted, { silent: true });
          scrapProcessed = added;
          // Double or Nothing counts finished salvage exactly once. Neither
          // starting stock nor overflow conversion from Vitrix is a wreck.
          if (t === 0 && added > 0 && this.campaignRuntime?.scenarioId === 'rustborn-02') {
            const count = this.campaignRuntime.getFlag('dw:smelted');
            if (typeof count === 'number') this.campaignRuntime.setFlag('dw:smelted', count + added);
          }
          ts.scrapProcessRate = dt > 0 ? added / dt : 0;
          ts.alloyIncome += ts.scrapProcessRate;
        }
      }

      let overflowSmelted = 0;
      // Ironbloom Furnace Overpressure: smelters with furnaceStacks >= 1 smelt 3 VTX -> 1 Alloy (0.6 Alloy/s)
      // when raw Scrap is empty and either Alloy is below 45% cap or VTX is above 50% cap, preventing VTX starvation once Alloy is stocked.
      if (overpressureSmelters > 0 && (ts.rawScrap ?? 0) <= 0.01) {
        const alloyRoom = alloyCap - (ts.alloy ?? 0);
        const allowOverpressure = (ts.alloy ?? 0) < alloyCap * 0.45 || ts.credits >= vtxCap * 0.5;
        if (allowOverpressure && ts.credits > 0 && alloyRoom > 0) {
          const maxAlloy = overpressureSmelters * 0.6 * (ts.lowPower ? 0.5 : 1.0) * dt;
          const smelted = Math.min(maxAlloy, ts.credits / 3, alloyRoom);
          if (smelted > 0) {
            ts.credits -= smelted * 3;
            this.depositAlloy(t, smelted, { silent: true });
            ts.alloyIncome += smelted / dt;
            overflowSmelted += smelted;
          }
        }
      }

      // Standard smelters turn overflow VTX into Alloy as a spare-capacity valve (only when raw Scrap buffer is empty).
      if (normalSmelters > 0 && (ts.rawScrap ?? 0) <= 0.01) {
        const spareVtx = ts.credits - vtxCap * SMELTER_VTX_RESERVE_FRAC;
        const alloyRoom = alloyCap - (ts.alloy ?? 0);
        if (spareVtx > 0 && alloyRoom > 0) {
          const maxAlloy = normalSmelters * SMELTER_ALLOY_PER_SEC * (ts.lowPower ? 0.5 : 1.0) * dt;
          const smelted = Math.min(maxAlloy, spareVtx / SMELTER_VTX_PER_ALLOY, alloyRoom);
          if (smelted > 0) {
            ts.credits -= smelted * SMELTER_VTX_PER_ALLOY;
            this.depositAlloy(t, smelted, { silent: true });
            ts.alloyIncome += smelted / dt;
            overflowSmelted += smelted;
          }
        }
      }

      // Mark processingActive on online Refineries & Scrap Smelters for world FX and inspectors.
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.team !== t || b.hp <= 0) continue;
        if (b.type === 'refinery') {
          b.processingActive = !b.poweredOff && !b.packing && (b.buildProgress ?? 1.0) >= 1.0 && vtxProcessed > 1e-6;
        } else if (b.type === 'extractor') {
          b.processingActive =
            !b.poweredOff &&
            !b.packing &&
            (b.buildProgress ?? 1.0) >= 1.0 &&
            (scrapProcessed > 1e-6 || overflowSmelted > 1e-6);
        }
      }

      const vtxRate = (relayCount * SALVAGE_RELAY_VTX_RATE + vtxBuildingRate) * yieldMult;
      ts.vtxRelayIncome = vtxRate;
      if (vtxRate > 0) {
        const capRoom = Math.max(0, vtxCap - ts.credits);
        const vtxGain = Math.min(capRoom, vtxRate * dt);
        if (vtxGain > 0) {
          ts.credits += vtxGain;
          if (this.stats[t]) this.stats[t].earned = (this.stats[t].earned || 0) + vtxGain;
        }
      }
    }
    if (needPowerRecalc) {
      this.recalculateEconomy();
    }
  },

  _getTeamFactionId(this: Simulation, team: number): string {
    return this.teams[team]?.faction || 'ironbloom';
  },

  _queueAudioEvent(this: Simulation, ev: SimBusAudioEvent): void {
    if (!this._audioEvents) return;
    enqueueLocalSound(this._audioEvents, ev);
  },

  _emitAudioEvent(this: Simulation, ev: SimBusAudioEvent | null | undefined): void {
    if (!ev) return;
    this._queueAudioEvent(ev);
    if (!this.isNetClient && this._simInitialized && shouldForwardAudioEventToNet(ev)) {
      this._recordNetEvent({ k: 'aud', aud: compactNetAudioEvent(ev) });
    }
  },

  drainAudioEvents(this: Simulation): SimBusAudioEvent[] {
    if (!this._audioEvents || this._audioEvents.length === 0) return [];
    const out = this._audioEvents.slice();
    this._audioEvents.length = 0;
    return out;
  },

  _emitInsufficientFunds(this: Simulation, team: number): void {
    const lt = this.localTeam ?? 0;
    if (!this._simInitialized || team !== lt) return;
    if (this.time - (this._announceCooldowns.insufficient_funds ?? -999) < 5.0) return;
    this._announceCooldowns.insufficient_funds = this.time;
    const yard = this.buildings.find((b) => b.team === lt && b.hp > 0);
    this._emitAudioEvent({
      kind: 'announce',
      cue: 'insufficient_funds',
      faction: this._getTeamFactionId(lt),
      wx: yard?.x ?? 0,
      wz: yard?.z ?? 0,
      label: 'INSUFFICIENT FUNDS',
      textKey: 'economy.insufficientFunds',
    });
  },

  pushAlertPing(
    this: Simulation,
    kind: string,
    x: number,
    z: number,
    label: string,
    cue: string | null = null,
    duration = 5.5,
    opts: AlertPingOptions = {}
  ): SimAlertPing | null {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const voiced = opts.voiced !== false;
    const now = this.time;
    const dedupRadius = kind === 'enemy' ? 24 : 20;
    const isRelicMilestone = cue === 'relic_secured' || cue === 'enemy_relic_socketed' || cue === 'relic_stolen';
    const dedupCooldown =
      kind === 'enemy'
        ? 14.0
        : kind === 'attack'
          ? 12.0
          : kind === 'unit_attack'
            ? 14.0
            : kind === 'blocked'
              ? 16.0
              : kind === 'superweapon'
                ? 10.0
                : kind === 'relic' && !isRelicMilestone
                  ? 12.0
                  : 5.0;

    // Prune stale history records (> 45s old)
    for (let i = this._alertPingRecords.length - 1; i >= 0; i--) {
      if (now - this._alertPingRecords[i].time > 45.0) {
        this._alertPingRecords.splice(i, 1);
      }
    }

    // Deduplicate same kind within spatial+temporal window, suppress unit_attack near recent base attack,
    // and suppress enemy_detected pings inside active combat zones
    for (let i = 0; !opts.bypassDedup && i < this._alertPingRecords.length; i++) {
      const r = this._alertPingRecords[i];
      const d = Math.hypot(r.x - x, r.z - z);
      if (r.kind === kind && d <= dedupRadius && now - r.time < dedupCooldown) {
        return null;
      }
      if (kind === 'unit_attack' && r.kind === 'attack' && d <= 16.0 && now - r.time < 12.0) {
        return null;
      }
      if (kind === 'enemy' && (r.kind === 'attack' || r.kind === 'unit_attack') && d <= 24.0 && now - r.time < 20.0) {
        return null;
      }
    }

    this._alertPingRecords.push({ kind, x, z, time: now });
    const ping: SimAlertPing = {
      id: this._nextAlertPingId++,
      kind,
      x,
      z,
      label: label || String(kind).toUpperCase(),
      ...(opts.textKey ? { textKey: opts.textKey } : {}),
      ...(opts.textParams ? { textParams: { ...opts.textParams } } : {}),
      cue: cue || null,
      age: 0,
      life: duration,
      maxLife: duration,
      duration,
      time: now,
    };
    recordAlertPingEntry(this, ping);

    if (cue) {
      this._announceCooldowns[cue] = now;
      // The event always carries its cue so the radar ping, toast, combat music and banter
      // still fire. voiced: false asks the consumer to skip only the spoken line;
      // voiceForTeam lets it voice the line anyway for that team and its allies.
      const ev: SimBusAudioEvent = {
        kind: 'announce',
        cue,
        pingKind: kind,
        faction: this._getTeamFactionId(this.localTeam ?? 0),
        wx: x,
        wz: z,
        label: ping.label,
        ...(ping.textKey ? { textKey: ping.textKey } : {}),
        ...(ping.textParams ? { textParams: ping.textParams } : {}),
      };
      if (!voiced) ev.voiced = false;
      if (typeof opts.voiceForTeam === 'number') ev.voiceForTeam = opts.voiceForTeam;
      if (typeof opts.team === 'number') ev.team = opts.team;
      this._emitAudioEvent(ev);
    }
    return ping;
  },

  getLatestAlertPing(this: Simulation): { x: number; z: number; kind: string; label: string } | null {
    if (this.alertPings.length > 0) {
      const p = this.alertPings[this.alertPings.length - 1];
      return { x: p.x, z: p.z, kind: p.kind, label: p.label };
    }
    if (this._lastAlertPing) {
      return {
        x: this._lastAlertPing.x,
        z: this._lastAlertPing.z,
        kind: this._lastAlertPing.kind,
        label: this._lastAlertPing.label,
      };
    }
    return null;
  },

  _updateAlertPings(this: Simulation, dt: number): void {
    if (!this.alertPings || this.alertPings.length === 0) return;
    for (let i = this.alertPings.length - 1; i >= 0; i--) {
      const p = this.alertPings[i];
      p.age += dt;
      p.life -= dt;
      if (p.life <= 0) {
        this.alertPings.splice(i, 1);
      }
    }
  },

  _checkLocalAlerts(this: Simulation): void {
    if (!this._simInitialized) return;
    const lt = this.localTeam ?? 0;
    const ts = this.teams[lt];
    if (!ts || ts.defeated) return;

    // Periodic Low Power reminder every 32s while power deficit persists
    if (ts.lowPower && this.time - (this._announceCooldowns.low_power ?? -999) >= 32.0) {
      emitLowPowerAnnouncement(this, lt);
    }

    // Superweapon ready check
    const sw = this.buildings.find(
      (b) => b.team === lt && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'superweapon' && !b.poweredOff
    );
    const swReady = Boolean(sw && !ts.lowPower && (ts.powerCooldowns?.catalyst_strike || 0) <= 0);
    if (swReady && !this._prevLocalSuperweaponReady && sw) {
      this._prevLocalSuperweaponReady = true;
      if (!this.doomsday?.active) {
        const catName = getDefName(POWERS.catalyst_strike, this._getTeamFactionId(lt)).toUpperCase();
        this.pushAlertPing('superweapon', sw.x, sw.z, `${catName} READY`, 'superweapon_ready', 5.5, {
          textKey: 'alert.superweaponReady',
          textParams: { weapon: catName },
        });
      }
    } else if (!swReady) {
      this._prevLocalSuperweaponReady = false;
    }
  },

  pushAudioEvent(this: Simulation, type: string, data: Record<string, unknown> = {}): void {
    if (LEGACY_BUS_CUES.has(type)) this._emitAudioEvent({ ...data, kind: type });
    this.audioEvents.push({
      seq: this.nextAudioSeq++,
      type,
      time: this.time,
      ...data,
    });
    if (this.audioEvents.length > 64) {
      this.audioEvents.splice(0, this.audioEvents.length - 64);
    }
  },

  pushAlert(
    this: Simulation,
    type: string,
    message: string,
    x = 0,
    z = 0,
    team = 0,
    desc?: SimTextDescriptor | null
  ): void {
    const recent = this.alerts.find((a) => a.type === type && a.team === team && this.time - a.time < 4.0);
    if (recent) return;
    this.alerts.push({
      type,
      message,
      ...(desc ? { textKey: desc.key } : {}),
      ...(desc?.params ? { textParams: { ...desc.params } } : {}),
      x,
      z,
      team,
      time: this.time,
      life: 4.0,
    });
    if (type === 'attack') {
      this.pushAudioEvent('attack_alert', { x, z, team, message });
    }
  },

  sellBuilding(this: Simulation, team: number, buildingId: number): boolean {
    const idx = this.buildings.findIndex((b) => b.id === buildingId && b.team === team && b.hp > 0);
    if (idx < 0) return false;
    const b = this.buildings[idx];
    if (b.type === 'yard') {
      if (team === (this.localTeam ?? 0)) {
        this.popups.push({
          text: 'USE MCV [U] TO RELOCATE',
          textKey: 'economy.useMcvRelocate',
          x: b.x,
          y: b.y + 3.2,
          z: b.z,
          team,
          color: '#f5c438',
          life: 1.6,
          maxLife: 1.6,
        });
      }
      return false;
    }
    if (b.constructing || (b.buildProgress ?? 1.0) < 1.0) {
      return this.cancelConstruction(team, buildingId);
    }
    const def = resolveBuildingDef(b.type, this.teams[team]?.faction);
    const refundMult = this.nomadic?.active ? this.nomadic.getSalvageRefundMult() : 0.5;
    const refund = Math.round(this.getEffectiveCost(team, def?.cost || 400, 'building') * refundMult);
    const alloyCost = this.getEffectiveCost(team, def?.alloyCost || 0, 'building');
    const alloyRefund = this.nomadic?.active && alloyCost > 0 ? Math.round(alloyCost * refundMult) : 0;
    this.teams[team].credits += refund;
    if (alloyRefund > 0) {
      this.teams[team].alloy = (this.teams[team].alloy ?? 0) + alloyRefund;
    }

    const popupText = alloyRefund > 0 ? `+$${refund} +${alloyRefund}A` : `+$${refund}`;
    this.popups.push({
      text: popupText,
      x: b.x,
      y: b.y + 3.0,
      z: b.z,
      team,
      color: '#e8b339',
      life: 1.4,
      maxLife: 1.4,
    });

    this._emitAudioEvent({ kind: 'market_trade', team });
    removeBuildingAndRefresh(this, idx, b, team);
    return true;
  },

  repairBuilding(this: Simulation, team: number, buildingId: number): boolean {
    const b = this.buildingById.get(buildingId);
    if (!b || b.team !== team || b.hp <= 0) return false;
    if (b.type === 'wonder') {
      const worker = availableWonderSapper(this, team, b);
      return !!worker && this.issueEngineerAction([worker.id], b.id);
    }
    b.repairing = !b.repairing;
    if (b.repairing && b.hp < b.maxHp) this._emitAudioEvent({ kind: 'repair_weld', team, wx: b.x, wz: b.z });
    return b.repairing;
  },
};

export function reinforceFacility(sim: Simulation, b: SimBuildingState, hpBonus: number) {
  const prevMax = b.maxHp;
  const def = resolveBuildingDef(b.type, sim.teams[b.team]?.faction) || BUILDINGS[b.type];
  const fac = sim.getFaction(b.team);
  const facHpMult = fac.buildingHpMult ?? fac.hpMult ?? 1.0;
  const baseMax = b._baseMaxHp || Math.round((def?.hp || prevMax) * facHpMult);
  b._baseMaxHp = baseMax;
  const nextMax = Math.round(baseMax * (1 + hpBonus));
  b.maxHp = Math.max(prevMax, nextMax);
  if (b.maxHp > prevMax) b.hp = Math.min(b.maxHp, b.hp + (b.maxHp - prevMax));
}
