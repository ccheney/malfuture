/**
 * Team economy state, power/storage/pop-cap calculation, yard tiers, credits/alloy deposits, sell/repair, and alert pings.
 */

import { clamp } from '../../engine/math.js';
import {
  STARTING_CREDITS,
  STARTING_ALLOY,
  BASE_STORAGE,
  BASE_ALLOY_STORAGE,
  BASE_ALLOY_TRICKLE,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_VTX_RATE,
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
  isAllowedForFaction,
  resolveBuildingDef,
  resolveUnitDef,
} from '../config.js';
import { computeFurnaceStacks, rebuildPhotonicLattice, type FactionMechanicsSimLike } from './factionMechanics.js';
import type { FactionDef, SiegeRole } from '../types.js';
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

export function createTeamState(id: number, factionId: string, meta: CreateTeamMeta = {}): SimTeamState {
  const faction = FACTIONS[factionId] ? factionId : FACTION_ORDER[id % FACTION_ORDER.length] || 'ironbloom';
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
    name: cleanName || fallbackName,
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
    vtxRelayIncome: 0,
    baseStorage,
    storageCap: baseStorage,
    baseAlloyStorage: BASE_ALLOY_STORAGE,
    alloyStorageCap: BASE_ALLOY_STORAGE,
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

        const tierPowerBonus = b.type === 'yard' ? YARD_TIERS[b.yardTier || 1]?.powerBonus || 0 : 0;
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
    let maxCap = 0;
    let yardCount = 0;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.team !== team || b.hp <= 0 || b.type !== 'yard') continue;
      if ((b.buildProgress ?? 1.0) < 1.0 || b.packing) continue;
      yardCount++;
      const tier = clamp(b.yardTier || 1, 1, 4);
      const tCap = YARD_TIERS[tier]?.popCap ?? 32;
      if (tCap > maxCap) maxCap = tCap;
    }
    if (yardCount === 0) return 0;
    return Math.min(YARD_TIERS[4]?.popCap ?? 120, maxCap);
  },

  getPopUsage(this: Simulation, team: number): { used: number; queued: number; cap: number; maxCap: number } {
    const ts = this.teams[team];
    let used = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.team !== team || u.hp <= 0) continue;
      if (u.isDecoy) continue;
      used += u.popCost ?? resolveUnitDef(u.type, ts?.faction)?.popCost ?? UNITS[u.type]?.popCost ?? 1;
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
          queued += resolveUnitDef(q[i].type, ts.faction)?.popCost ?? UNITS[q[i].type]?.popCost ?? 1;
        }
      }
    }
    const cap = this.getPopCap(team);
    return {
      used,
      queued,
      cap,
      maxCap: YARD_TIERS[4]?.popCap ?? 120,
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
    if (this.tacticalGauntlet?.active) return false;
    const ts = this.teams[team];
    if (!ts || ts.defeated) return false;
    const b = this.buildingById.get(buildingId);
    if (
      !b ||
      b.team !== team ||
      b.hp <= 0 ||
      (b.type !== 'silo' && b.type !== 'alloysilo') ||
      (b.buildProgress ?? 1.0) < 1.0
    ) {
      return false;
    }
    if ((b.yardTier || 1) >= 2 || (b.upgradingTier || 0) > 0) return false;
    const spec = SILO_TIER2_UPGRADE[b.type];
    return beginBuildingTierUpgrade(this, team, b, 2, spec.cost, spec.alloyCost);
  },

  cancelSiloUpgrade(this: Simulation, team: number, buildingId: number): boolean {
    const ts = this.teams[team];
    if (!ts) return false;
    const b = this.buildingById.get(buildingId);
    if (!b || b.team !== team || b.hp <= 0 || (b.type !== 'silo' && b.type !== 'alloysilo')) return false;
    if (!(b.upgradingTier > 0)) return false;
    const spec = SILO_TIER2_UPGRADE[b.type];
    return abortBuildingTierUpgrade(this, team, b, spec.cost, spec.alloyCost);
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
      this.pushAlert('storage', `${siloName}s needed! Credit storage full.`, alertPos?.x ?? 0, alertPos?.z ?? 0, team);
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
        `${alloySiloName} needed! Alloy storage full.`,
        alertPos?.x ?? 0,
        alertPos?.z ?? 0,
        team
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
              if (!u || u.hp <= 0) continue;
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
          if (!u || u.hp <= 0) continue;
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
          node.captureProgress = 0;
          node.captureTeam = -1;
          if (soleTeam === this.localTeam || prevOwner === this.localTeam) {
            this._rebuildInfluenceField();
          }
          const lt = this.localTeam ?? 0;
          if (lt >= 0 && soleTeam === lt) {
            this.popups.push({
              text: 'SALVAGE RELAY CAPTURED!',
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
              `SALVAGE RELAY ONLINE (+${SALVAGE_RELAY_RATE} ALLOY/s, +${SALVAGE_RELAY_VTX_RATE} VTX/s)`,
              node.x,
              node.z,
              lt
            );
            this.pushAudioEvent('relay_capture', { x: node.x, z: node.z, team: soleTeam });
            if (this._simInitialized) {
              this.pushAlertPing('capture', node.x, node.z, 'SALVAGE RELAY CAPTURED', 'relay_captured');
            }
          } else if (lt >= 0 && prevOwner === lt) {
            this.popups.push({
              text: 'RELAY LOST',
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
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.team !== t || b.poweredOff || (b.buildProgress ?? 1.0) < 1.0) continue;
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
      const logBoost = this.strategy?.getLogisticsBoost?.(t) ?? 1.0;
      const yieldMult =
        (this.relics?.getTeamBonuses?.(t)?.yieldMult ?? 1.0) *
        logBoost *
        (this.doomsday?.getEconomyYieldMult?.() ?? 1.0) *
        this._getUnfairAiMult(t, 'incomeMult');
      ts.alloyIncome = rate * yieldMult * docSalMult;
      const gained = ts.alloyIncome * dt;
      this.depositAlloy(t, gained);

      // Ironbloom Furnace Overpressure: smelters with furnaceStacks >= 1 continuously smelt 3 VTX -> 1 Alloy (0.6 Alloy/s)
      // while Alloy is below 75% cap (or VTX is above 50% cap), preventing VTX starvation once Alloy is stocked.
      if (overpressureSmelters > 0) {
        const alloyCap = ts.alloyStorageCap || BASE_ALLOY_STORAGE;
        const vtxCap = ts.storageCap || BASE_STORAGE;
        const alloyRoom = alloyCap - (ts.alloy ?? 0);
        const allowOverpressure = (ts.alloy ?? 0) < alloyCap * 0.75 || ts.credits >= vtxCap * 0.5;
        if (allowOverpressure && ts.credits > 0 && alloyRoom > 0) {
          const maxAlloy = overpressureSmelters * 0.6 * (ts.lowPower ? 0.5 : 1.0) * dt;
          const smelted = Math.min(maxAlloy, ts.credits / 3, alloyRoom);
          if (smelted > 0) {
            ts.credits -= smelted * 3;
            this.depositAlloy(t, smelted, { silent: true });
            ts.alloyIncome += smelted / dt;
          }
        }
      }

      // Standard smelters turn overflow VTX into Alloy, so a team sitting on full VTX storage can still rebuild.
      if (normalSmelters > 0) {
        const vtxCap = ts.storageCap || BASE_STORAGE;
        const spareVtx = ts.credits - vtxCap * SMELTER_VTX_RESERVE_FRAC;
        const alloyRoom = (ts.alloyStorageCap || BASE_ALLOY_STORAGE) - (ts.alloy ?? 0);
        if (spareVtx > 0 && alloyRoom > 0) {
          const maxAlloy = normalSmelters * SMELTER_ALLOY_PER_SEC * (ts.lowPower ? 0.5 : 1.0) * dt;
          const smelted = Math.min(maxAlloy, spareVtx / SMELTER_VTX_PER_ALLOY, alloyRoom);
          ts.credits -= smelted * SMELTER_VTX_PER_ALLOY;
          this.depositAlloy(t, smelted, { silent: true });
          ts.alloyIncome += smelted / dt;
        }
      }

      const vtxRate = (relayCount * SALVAGE_RELAY_VTX_RATE + vtxBuildingRate) * yieldMult;
      ts.vtxRelayIncome = vtxRate;
      if (vtxRate > 0) {
        const capRoom = Math.max(0, (ts.storageCap || BASE_STORAGE) - ts.credits);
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

  _emitAudioEvent(this: Simulation, ev: SimBusAudioEvent | null | undefined): void {
    if (!ev || !this._audioEvents) return;
    if (this._audioEvents.length >= 64) {
      this._audioEvents.shift();
    }
    this._audioEvents.push(ev);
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
      cue: cue || null,
      age: 0,
      life: duration,
      maxLife: duration,
      duration,
      time: now,
    };
    this.alertPings.push(ping);
    if (this.alertPings.length > 12) {
      this.alertPings.shift();
    }
    this._lastAlertPing = { x: ping.x, z: ping.z, kind: ping.kind, label: ping.label, cue: ping.cue, time: now };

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
      };
      if (!voiced) ev.voiced = false;
      if (typeof opts.voiceForTeam === 'number') ev.voiceForTeam = opts.voiceForTeam;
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
        this.pushAlertPing('superweapon', sw.x, sw.z, `${catName} READY`, 'superweapon_ready');
      }
    } else if (!swReady) {
      this._prevLocalSuperweaponReady = false;
    }
  },

  pushAudioEvent(this: Simulation, type: string, data: Record<string, unknown> = {}): void {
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

  pushAlert(this: Simulation, type: string, message: string, x = 0, z = 0, team = 0): void {
    const recent = this.alerts.find((a) => a.type === type && a.team === team && this.time - a.time < 4.0);
    if (recent) return;
    this.alerts.push({
      type,
      message,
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

    removeBuildingAndRefresh(this, idx, b, team);
    return true;
  },

  repairBuilding(this: Simulation, team: number, buildingId: number): boolean {
    const b = this.buildingById.get(buildingId);
    if (!b || b.team !== team || b.hp <= 0) return false;
    b.repairing = !b.repairing;
    return b.repairing;
  },
};
