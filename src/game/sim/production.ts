/**
 * Unit/building production queues, research upgrades, veterancy promotion, unit spawning, and visual queue sync.
 */

import {
  commandCoreOffer,
  decommissionTarget,
  queuedPopulation,
  retireCommandVehicle,
  validCommandCore,
} from './commandCore.js';
import { LOGISTICS } from './logisticsConfig.js';
import { movementHeight } from './movementHeight.js';
import { popupText } from '../simTextKeys.js';
import { TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { BIOME } from '../map/constants.js';
import {
  BUILDINGS,
  CHITIN_ACID_SURGE_HP_MULT,
  UNITS,
  RESEARCH,
  VETERANCY,
  getDefName,
  getDefShort,
  getUnitSelfRepairDroneCount,
  getUnitVetXpThreshold,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveResearchDef,
  resolveUnitDef,
} from '../config.js';
import {
  FACTION_MECHANICS_CONSTANTS,
  initPersonalAegisShield,
  type FactionMechanicsSimLike,
} from './factionMechanics.js';
import { WaveSurvivalSystem } from '../waveSurvivalSystem.js';
import type { SimBuildingState, SimUnitState, Simulation } from '../simulation.js';
import type { AirPassenger, CommandFailure } from '../types.js';
import { HARV_STATE, SALVAGER_STATE } from './harvesters.js';
import { defaultStance } from './pursuit.js';
import { DOUBLE_ZERO, initialDouble, unitGridTeamMasks, unitTeamBit } from './simHelpers.js';
import {
  getCampaignBuildingFailureReason,
  getCampaignProductionFailureReason,
  getCampaignResearchFailureReason,
  type CampaignRosterSimLike,
} from '../campaign/chapterRoster.js';

function initializeUnitStatus(unit: SimUnitState): void {
  // Reserve the existing optional properties in a consistent order. Otherwise
  // first movement, damage, fog and faction updates create different object
  // layouts for units in the same hot loops. Keep undefined until first use:
  // zero/false would change the first-tick and snapshot fallback behavior.
  unit._simIdx = undefined;
  unit._pendingGarrisonId = undefined;
  unit._bioHealTimer = undefined;
  unit._activeMicroDrones = undefined;
  unit._microDronesReturning = undefined;
  unit._prevAnchorTarget = undefined;
  unit._prevAnchored = undefined;
  unit._prevMorphing = undefined;
  unit._prevScrapTier = undefined;
  unit.inStealthPark = undefined;
  unit.inSteamCloud = undefined;
  unit.inCryoLeak = undefined;
  unit._engagedTargetId = undefined;
  unit._lastArrivedTick = undefined;
  unit.pathBlocked = undefined;
  unit.pathBlockedReason = undefined;
  unit.firingRevealTimer = undefined;
  unit.wasVisibleToLocal = undefined;
  unit.lastSeenLocalTime = undefined;
  unit.stealthed = undefined;
  unit.cloakTimer = undefined;
  unit.maxShieldHp = undefined;
  unit.shieldHp = undefined;
  unit.shieldRegenDelay = undefined;
  unit.shieldHitFlash = undefined;
  unit.leapCooldown = undefined;
  unit.pounceCooldown = undefined;
  unit._lastHitTick = undefined;
  unit._lastHitType = undefined;
  unit._lastHitDirX = undefined;
  unit._lastHitDirZ = undefined;
  unit.overshield = undefined;
  unit.overshieldTimer = undefined;
  unit._blockedSec = undefined;
  unit._blockedRepathAt = undefined;
  unit._blockedGridVer = undefined;

  // Guest interpolation and replicated status fields.
  unit._netX = undefined;
  unit._netY = undefined;
  unit._netZ = undefined;
  unit._netYaw = undefined;
  unit._netTurretYaw = undefined;
  unit.towingTargetId = undefined;
  unit.towingTargetKind = undefined;
  unit.anchorTarget = undefined;
  unit.anchored = undefined;
  unit.anchorProgress = undefined;
  unit.cloaked = undefined;
  unit.exposedTimer = undefined;
  unit.harpoonCooldown = undefined;
  unit.harpoonedTimer = undefined;
  unit.harpoonedById = undefined;
  unit.xp = undefined;
  unit.preyHuntTimer = undefined;
  unit.preySpeedMult = undefined;
  unit.orbitalMirrorTimer = undefined;
  unit.orbitalMirrorDmgMult = undefined;
  unit.orbitalMirrorRangeMult = undefined;
  unit.thermalMarkMult = undefined;
  unit.bountyMarkTeam = undefined;
  unit.bountyTimer = undefined;
  unit.thermalMarkTimer = undefined;
  unit.preyMarkTimer = undefined;
  unit.burnTimer = undefined;
  unit.burnDps = undefined;
  unit.morphTargetType = undefined;
  unit.morphProgress = undefined;
  unit.packedBuildingType = undefined;
  unit.mirageDecoyCooldown = undefined;
  unit.isDecoy = undefined;
  unit.decoyTimer = undefined;
  unit.decoyOwnerId = undefined;
  unit.isBroodling = undefined;
  unit.broodlingTimer = undefined;
  unit.scrapTier = undefined;
  unit.corrosionStacks = undefined;
  unit.corrosionTimer = undefined;
  unit._baseMaxHp = undefined;
  unit.scrapRofMult = undefined;
  unit.scrapDmgMult = undefined;
  unit.volatileNitroCore = undefined;
  unit.cryoChillTimer = undefined;
  unit.garrisonedIn = undefined;
  unit._wallTick = undefined;
  unit._wallBldVer = undefined;
  unit._wallX = undefined;
  unit._wallZ = undefined;
  unit._wallBehind = undefined;
  unit._baseSpeedBeforeRelic = undefined;
  unit.hasRelicId = undefined;
  unit.relicSpeedMult = undefined;
  unit.isStealth = undefined;
  unit.stealthBlocked = undefined;
  unit.canBoardTransport = undefined;
  unit.relicExposed = undefined;
}

/** True for the Mobile Construction Vehicle (it deploys into a Construction Yard). */
export function isMcvType(type: string | null | undefined): boolean {
  return type === 'mcv' || Boolean(type && UNITS[type]?.isMcv);
}

/** True when a Chitin unit receives the Acid Seep Surge +5% max HP bonus. */
function isChitinAcidSurgeActive(sim: Simulation, factionId: string | null | undefined): boolean {
  if (factionId !== 'chitin') return false;
  const s = sim as Simulation & { acidSurgeActive?: boolean; disasters?: { acidSurgeActive?: boolean } | null };
  return Boolean(s.acidSurgeActive || s.disasters?.acidSurgeActive);
}

const PRODUCTION_LANES: ReadonlyArray<readonly [string, string]> = [
  ['droid', 'droidbay'],
  ['vehicle', 'factory'],
  ['vehicle', 'helipad'],
];

function canEmitFactoryRollout(sim: Simulation, team: number, cooldownSec = 0.75): boolean {
  const map = sim._rolloutCueTimers;
  const now = sim.time;
  const last = map.get(team);
  if (last !== undefined && last <= now && now - last < cooldownSec) {
    return false;
  }
  map.set(team, now);
  return true;
}

function isOnlineTrainer(b: SimBuildingState | undefined, team: number, trainerType: string): b is SimBuildingState {
  return Boolean(
    b &&
    b.team === team &&
    b.hp > 0 &&
    (b.buildProgress ?? 1.0) >= 1.0 &&
    !b.poweredOff &&
    !b.packing &&
    b.type === trainerType
  );
}

function isChitinTwinMantis(sim: Simulation, team: number, type: string): boolean {
  return (
    type === 'droid' &&
    sim.teams[team]?.faction === 'chitin' &&
    Boolean(sim.strategy?.getDoctrineBonuses?.(team)?.twinMantis)
  );
}

function checkBuildingPrereqsAndFunds(
  sim: Simulation,
  team: number,
  def: { prereq?: string[]; cost: number; alloyCost?: number }
): CommandFailure | null {
  if (!sim.hasPrereqs(team, def.prereq)) {
    return { code: 'MISSING_PREREQ', missing: sim._missingPrereqs(team, def.prereq) };
  }
  return sim._fundsFailure(
    team,
    sim.getEffectiveCost(team, def.cost, 'building'),
    sim.getEffectiveCost(team, def.alloyCost || 0, 'building')
  );
}

function refundRemovedQueueItem(
  ts: Simulation['teams'][number],
  q: Array<{ cost?: number; alloyCost?: number }> | undefined,
  index: number
): boolean {
  if (!q || index < 0 || index >= q.length) return false;
  const [removed] = q.splice(index, 1);
  if (removed) {
    ts.credits += removed.cost ?? 0;
    ts.alloy += removed.alloyCost || 0;
  }
  return true;
}

export const productionMethods = {
  _collectOnlineTrainers(
    this: Simulation,
    team: number,
    trainerType: string,
    out: SimBuildingState[],
    skipSabotaged = false
  ): SimBuildingState[] {
    out.length = 0;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (isOnlineTrainer(b, team, trainerType) && (!skipSabotaged || !this.strategy?.isBuildingSabotaged?.(b))) {
        out.push(b);
      }
    }
    return out;
  },

  _countOnlineTrainers(this: Simulation, team: number, trainerType: string): number {
    let count = 0;
    for (let i = 0; i < this.buildings.length; i++) {
      if (isOnlineTrainer(this.buildings[i], team, trainerType)) count++;
    }
    return count;
  },

  getOnlineTrainers(this: Simulation, team: number, trainerType: string): SimBuildingState[] {
    return this._collectOnlineTrainers(team, trainerType, [], false);
  },

  canQueueProduction(this: Simulation, team: number, category: string, type: string): boolean {
    return this.getProductionFailureReason(team, category, type) === null;
  },

  /**
   * True when `team` is stranded without a base: it has no Construction Yard in any state (finished,
   * deploying or packing) and no live MCV. The population cap is 0 then, and the MCV is the only way
   * back to a cap above 0. Read-only and derived from buildings and units alone (nothing saved).
   */
  _needsMcvRecovery(this: Simulation, team: number): boolean {
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b && b.team === team && b.hp > 0 && b.type === 'yard') return false;
    }
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u && u.team === team && u.hp > 0 && isMcvType(u.type)) return false;
    }
    return true;
  },

  /**
   * True when `team` may queue an MCV past the population cap: it needs one to recover (see
   * `_needsMcvRecovery`) and has no MCV in its queues yet, so at most one is queued or in flight. A
   * guest's pending (unconfirmed) entry does not count, as in `getPopUsage`. Every other unit stays
   * held by the cap. Read-only.
   */
  isMcvPopCapExempt(this: Simulation, team: number, type: string): boolean {
    if (!isMcvType(type)) return false;
    const ts = this.teams[team];
    if (!ts || !this._needsMcvRecovery(team)) return false;
    for (const cat of ['droid', 'vehicle'] as const) {
      const q = ts.queues?.[cat] || [];
      for (let i = 0; i < q.length; i++) {
        if ((q[i] as { _optCreatedAt?: number })._optCreatedAt !== undefined) continue;
        if (isMcvType(q[i].type)) return false;
      }
    }
    return true;
  },

  /** The prerequisites in `prereqs` that `team` does not have yet (read-only). */
  _missingPrereqs(this: Simulation, team: number, prereqs?: string[]): string[] {
    const out: string[] = [];
    for (const req of prereqs || []) if (!this.hasPrereqs(team, [req])) out.push(req);
    return out;
  },

  /** Credits then Alloy against effective costs; null when the team can pay (read-only). */
  _fundsFailure(this: Simulation, team: number, credits: number, alloy: number): CommandFailure | null {
    const ts = this.teams[team];
    if (!ts) return { code: 'REJECTED' };
    if (ts.credits < credits) return { code: 'INSUFFICIENT_CREDITS', have: Math.floor(ts.credits), need: credits };
    if ((ts.alloy ?? 0) < alloy) return { code: 'INSUFFICIENT_ALLOY', have: Math.floor(ts.alloy ?? 0), need: alloy };
    return null;
  },

  /**
   * Why `queueProduction(team, category, type)` would refuse, or null. Pure read: no popups, alerts or
   * audio (`queueProduction` keeps its own failure feedback). Checks run in the order
   * `canQueueProduction` always used, which is defined as this returning null.
   */
  getProductionFailureReason(this: Simulation, team: number, category: string, type: string): CommandFailure | null {
    const ts = this.teams[team];
    if (!ts) return { code: 'REJECTED' };
    if (this.tacticalGauntlet?.active) return { code: 'ZERO_BASE_MODE' };
    const rosterFail = getCampaignProductionFailureReason(
      this as unknown as CampaignRosterSimLike,
      team,
      category,
      type
    );
    if (rosterFail) return rosterFail;

    if (category === 'building') {
      const def = resolveBuildingDef(type, ts.faction);
      if (!def || !def.buildable || !isAllowedForFaction(def, ts.faction)) return { code: 'UNKNOWN_TYPE' };
      const capFail =
        this.nomadic?.getBuildingCapFailure?.(team, type) ||
        this.doomsday?.getCatalystCapFailure?.(team, type, { includeReadyAndQueue: true });
      if (capFail) return capFail;
      if (ts.readyBuilding || ts.queues.building.length > 0) return { code: 'BUILD_PENDING' };
      return checkBuildingPrereqsAndFunds(this, team, def);
    }

    const def = resolveUnitDef(type, ts.faction);
    if (!def || def.category !== category || !isAllowedForFaction(def, ts.faction)) return { code: 'UNKNOWN_TYPE' };
    const trainerType = def.trainer || (category === 'droid' ? 'droidbay' : 'factory');
    const trainerCount = Math.max(1, this._countOnlineTrainers(team, trainerType));
    const maxQueue = Math.min(30, 5 * trainerCount);
    let laneCount = 0;
    const catQueue = ts.queues[category] || [];
    if (category === 'vehicle') {
      for (let i = 0; i < catQueue.length; i++) {
        const qTrainer = resolveUnitDef(catQueue[i].type, ts.faction)?.trainer || 'factory';
        if (qTrainer === trainerType) laneCount++;
      }
    } else {
      laneCount = catQueue.length;
    }
    // A team without a yard may queue one MCV past the cap, even behind a lane of units the cap holds.
    const mcvExempt = this.isMcvPopCapExempt(team, type);
    if (laneCount >= maxQueue && !mcvExempt) return { code: 'QUEUE_FULL', have: laneCount, need: maxQueue };
    if (!this.hasPrereqs(team, def.prereq)) {
      return { code: 'MISSING_PREREQ', missing: this._missingPrereqs(team, def.prereq) };
    }
    const order = type === 'leviathan' ? commandCoreOffer(this, team) : null;
    if (order?.coreId === null) return { code: 'MISSING_PREREQ', missing: ['singularity_core'] };
    const popCost = order?.popCost ?? def.popCost ?? 1;
    const pop = this.getPopUsage(team);
    if (popCost > 0 && !mcvExempt && pop.used + pop.queued + popCost > pop.cap) {
      return { code: 'POP_CAP', have: pop.cap - pop.used - pop.queued, need: popCost };
    }
    const twinMult = isChitinTwinMantis(this, team, type) ? 1.45 : 1.0;
    const price = order ?? def;
    return this._fundsFailure(
      team,
      this.getEffectiveCost(team, Math.round(price.cost * twinMult), 'unit'),
      this.getEffectiveCost(team, Math.round((price.alloyCost || 0) * twinMult), 'unit')
    );
  },

  /**
   * Prerequisites and funds for placing `type` straight from the build menu (not from a finished
   * queue item, which is already paid). Read-only; null when the team can place and pay.
   */
  getBuildCostFailureReason(this: Simulation, team: number, type: string): CommandFailure | null {
    const ts = this.teams[team];
    if (!ts) return { code: 'REJECTED' };
    const def = resolveBuildingDef(type, ts.faction);
    if (this.tacticalGauntlet?.active) return { code: 'ZERO_BASE_MODE' };
    const rosterFail = getCampaignBuildingFailureReason(this as unknown as CampaignRosterSimLike, team, type);
    if (rosterFail) return rosterFail;
    if (!def || !def.buildable || !isAllowedForFaction(def, ts.faction)) return { code: 'UNKNOWN_TYPE' };
    if (ts.readyBuilding === type) return null;
    const capFail =
      this.nomadic?.getBuildingCapFailure?.(team, type) ||
      this.doomsday?.getCatalystCapFailure?.(team, type, { includeReadyAndQueue: false });
    if (capFail) return capFail;
    return checkBuildingPrereqsAndFunds(this, team, def);
  },

  queueProduction(this: Simulation, team: number, category: string, type: string): boolean {
    if (!this.canQueueProduction(team, category, type)) {
      if (this.tacticalGauntlet?.active) return false;
      if (getCampaignProductionFailureReason(this as unknown as CampaignRosterSimLike, team, category, type) !== null) {
        return false;
      }
      const tsCheck = this.teams[team];
      const defCheck =
        category === 'building' ? resolveBuildingDef(type, tsCheck?.faction) : resolveUnitDef(type, tsCheck?.faction);
      if (
        tsCheck &&
        defCheck &&
        isAllowedForFaction(defCheck, tsCheck.faction) &&
        team === (this.localTeam ?? 0) &&
        this.hasPrereqs(team, defCheck.prereq)
      ) {
        if (category !== 'building') {
          const uDefCheck = resolveUnitDef(type, tsCheck.faction);
          const popCost = type === 'leviathan' ? commandCoreOffer(this, team).popCost : (uDefCheck?.popCost ?? 1);
          const pop = this.getPopUsage(team);
          if (popCost > 0 && !this.isMcvPopCapExempt(team, type) && pop.used + pop.queued + popCost > pop.cap) {
            if (this._simInitialized && this.time - (this._popCapWarnAt ?? -999) >= 3.0) {
              this._popCapWarnAt = this.time;
              const yard = this.buildings.find((b) => b.team === team && b.type === 'yard' && b.hp > 0);
              const yardFac = this._getTeamFactionId(team);
              this.popups.push({
                ...popupText('popup.popCap', {
                  name: getDefShort(BUILDINGS.yard, yardFac),
                  buildingId: 'yard',
                  faction: yardFac,
                }),
                x: yard?.x ?? 24,
                y: (yard?.y ?? 0) + 3.4,
                z: yard?.z ?? 24,
                team,
                color: '#ff6b4a',
                life: 1.6,
                maxLife: 1.6,
              });
              this.pushAlert(
                'popcap',
                `Population Cap reached — Upgrade ${getDefName(BUILDINGS.yard, yardFac)}!`,
                yard?.x ?? 24,
                yard?.z ?? 24,
                team,
                {
                  key: 'popup.popCap',
                  params: { name: getDefName(BUILDINGS.yard, yardFac), buildingId: 'yard', faction: yardFac },
                }
              );
            }
            return false;
          }
        }
        const costKind = category === 'building' ? 'building' : 'unit';
        const twinMult = category !== 'building' && isChitinTwinMantis(this, team, type) ? 1.45 : 1.0;
        const price = type === 'leviathan' ? commandCoreOffer(this, team) : defCheck;
        if (
          tsCheck.credits < this.getEffectiveCost(team, Math.round(price.cost * twinMult), costKind) ||
          (tsCheck.alloy ?? 0) < this.getEffectiveCost(team, Math.round((price.alloyCost || 0) * twinMult), costKind)
        ) {
          this._emitInsufficientFunds(team);
        }
      }
      return false;
    }
    const ts = this.teams[team];
    const costKind = category === 'building' ? 'building' : 'unit';
    const def = category === 'building' ? resolveBuildingDef(type, ts.faction) : resolveUnitDef(type, ts.faction);
    if (!def) return false;
    const twinMult = category !== 'building' && isChitinTwinMantis(this, team, type) ? 1.45 : 1.0;
    const order = type === 'leviathan' ? commandCoreOffer(this, team) : null;
    if (order?.coreId === null) return false;
    const price = order ?? def;
    const creditCost = this.getEffectiveCost(team, Math.round(price.cost * twinMult), costKind);
    const alloyCost = this.getEffectiveCost(team, Math.round((price.alloyCost || 0) * twinMult), costKind);
    ts.credits -= creditCost;
    ts.alloy -= alloyCost;

    // AI commanders place foundations directly on the ground to construct in place (no double build timer)
    if (category === 'building' && !ts.isHuman) {
      ts.readyBuilding = type;
      ts.readyBuildingFree = false;
      ts._readyFromAI = true;
      ts._readyPaidCredits = creditCost;
      ts._readyPaidAlloy = alloyCost;
      return true;
    }

    const timeMult = category === 'building' ? (this.doomsday?.getBuildTimeMult?.('building', type) ?? 1.0) : 1.0;
    ts.queues[category].push({
      type,
      ...(order?.coreId != null ? { commandCoreId: order.coreId } : {}),
      cost: creditCost,
      alloyCost,
      progress: 0,
      buildTime: def.buildTime * timeMult,
    });
    return true;
  },

  decommissionLeviathan(this: Simulation, team: number, unitId: number): boolean {
    if (this.isNetClient) return false;
    const target = decommissionTarget(this, team, unitId);
    if (!target || !this.relics.trySocket(target.unit, target.socket, true)) return false;
    retireCommandVehicle(this, target.unit);
    return true;
  },

  cancelProduction(this: Simulation, team: number, category: string, index = 0): boolean {
    const ts = this.teams[team];
    if (!ts) return false;
    if (category === 'building' && ts.readyBuilding && ts.queues.building.length === 0) {
      const def = resolveBuildingDef(ts.readyBuilding, ts.faction);
      if (def && !ts.readyBuildingFree) {
        ts.credits += ts._readyPaidCredits ?? this.getEffectiveCost(team, def.cost, 'building');
        ts.alloy += ts._readyPaidAlloy ?? this.getEffectiveCost(team, def.alloyCost || 0, 'building');
      }
      ts.readyBuilding = null;
      ts.readyBuildingFree = false;
      ts._readyFromAI = false;
      ts._readyPaidCredits = 0;
      ts._readyPaidAlloy = 0;
      return true;
    }
    return refundRemovedQueueItem(ts, ts.queues[category], index);
  },

  canQueueResearch(this: Simulation, team: number, researchId: string): boolean {
    return this.getResearchFailureReason(team, researchId) === null;
  },

  /** Why `queueResearch(team, researchId)` would refuse, or null (read-only, same order as before). */
  getResearchFailureReason(this: Simulation, team: number, researchId: string): CommandFailure | null {
    const ts = this.teams[team];
    if (!ts) return { code: 'REJECTED' };
    const rosterFail = getCampaignResearchFailureReason(this as unknown as CampaignRosterSimLike, team, researchId);
    if (rosterFail) return rosterFail;
    const def = resolveResearchDef(researchId, ts.faction);
    if (!def || !isAllowedForFaction(def, ts.faction)) return { code: 'UNKNOWN_TYPE' };
    if (ts.research.has(researchId)) return { code: 'ALREADY_RESEARCHED' };
    if (ts.queues.research.some((r) => r.id === researchId || r.type === researchId)) {
      return { code: 'ALREADY_QUEUED' };
    }
    if (ts.queues.research.length >= 6) return { code: 'QUEUE_FULL', have: ts.queues.research.length, need: 6 };
    if (!this.hasPrereqs(team, def.prereq)) {
      return { code: 'MISSING_PREREQ', missing: this._missingPrereqs(team, def.prereq) };
    }
    const resMult = this.strategy?.getDirectiveBonuses?.(team)?.researchCostMult ?? 1.0;
    return this._fundsFailure(team, Math.round(def.cost * resMult), def.alloyCost || 0);
  },

  queueResearch(this: Simulation, team: number, researchId: string): boolean {
    const resMult = this.strategy?.getDirectiveBonuses?.(team)?.researchCostMult ?? 1.0;
    if (!this.canQueueResearch(team, researchId)) {
      if (getCampaignResearchFailureReason(this as unknown as CampaignRosterSimLike, team, researchId) !== null) {
        return false;
      }
      const tsCheck = this.teams[team];
      const defCheck = resolveResearchDef(researchId, tsCheck?.faction);
      const creditCost = defCheck ? Math.round(defCheck.cost * resMult) : 0;
      if (
        tsCheck &&
        defCheck &&
        isAllowedForFaction(defCheck, tsCheck.faction) &&
        team === (this.localTeam ?? 0) &&
        !tsCheck.research.has(researchId) &&
        this.hasPrereqs(team, defCheck.prereq) &&
        (tsCheck.credits < creditCost || (tsCheck.alloy ?? 0) < (defCheck.alloyCost || 0))
      ) {
        this._emitInsufficientFunds(team);
      }
      return false;
    }
    const ts = this.teams[team];
    const def = resolveResearchDef(researchId, ts.faction);
    if (!def) return false;
    const creditCost = Math.round(def.cost * resMult);
    const alloyCost = def.alloyCost || 0;
    ts.credits -= creditCost;
    ts.alloy -= alloyCost;

    const timeMult = this.doomsday?.getBuildTimeMult?.('research', researchId) ?? 1.0;
    ts.queues.research.push({
      id: researchId,
      type: researchId,
      cost: creditCost,
      alloyCost,
      progress: 0,
      buildTime: def.buildTime * timeMult,
    });
    return true;
  },

  cancelResearch(this: Simulation, team: number, index = 0): boolean {
    const ts = this.teams[team];
    if (!ts) return false;
    return refundRemovedQueueItem(ts, ts.queues.research, index);
  },

  _recalcUnitStats(this: Simulation, u: SimUnitState): void {
    const ts = this.teams[u.team];
    const def = resolveUnitDef(u.type, ts?.faction);
    if (!def || !ts) return;
    const faction = this.getFaction(u.team);
    const docBonus = this.strategy?.getDoctrineBonuses?.(u.team);
    const docHpMult = docBonus?.hpMult ?? 1.0;
    const vet = VETERANCY[u.vetRank || 0] || VETERANCY[0];
    const armorMult = u.type !== 'harvester' && u.type !== 'salvager' && ts.research.has('upg_armor_hp') ? 1.2 : 1.0;
    const overdriveHpMult =
      ts.isWaveDirector && this.waveSurvival ? WaveSurvivalSystem.computeOverdriveStatMult(this.waveSurvival.wave) : 1;
    const scrapTier = u.scrapTier ?? 0;
    const scrapHpMult =
      scrapTier >= 2
        ? FACTION_MECHANICS_CONSTANTS.rustborn.scrapTier2HpMult
        : scrapTier >= 1
          ? FACTION_MECHANICS_CONSTANTS.rustborn.scrapTier1HpMult
          : 1.0;

    const acidSurgeHpMult = isChitinAcidSurgeActive(this, ts.faction) ? CHITIN_ACID_SURGE_HP_MULT : 1.0;

    const oldMax = u.maxHp || def.hp;
    const basePreVet = Math.round(def.hp * faction.hpMult * docHpMult * armorMult * overdriveHpMult * acidSurgeHpMult);
    const baseMax = Math.round(basePreVet * vet.hpMult);
    u._baseMaxHp = baseMax;
    const newMax = Math.round(baseMax * scrapHpMult);
    if (newMax > oldMax) {
      u.hp = Math.min(newMax, u.hp + (newMax - oldMax));
    } else if (u.hp > newMax) {
      u.hp = newMax;
    }
    u.maxHp = newMax;

    u.sight = def.sight + (ts.research.has('upg_sensors') ? 3 : 0) + (ts.research.has('upg_sat_optics') ? 4 : 0);

    if (faction.vitrixImmune) {
      u.radResist = 1.0;
    } else if (u.category === 'droid' && ts.research.has('upg_rad_shield')) {
      u.radResist = Math.min(1.0, def.radResist + 0.75);
    } else {
      u.radResist = def.radResist;
    }

    if (u.type === 'harvester') {
      const harvBoost = ts.research.has('upg_harv_boost');
      u.harvestRate = (def.harvestRate ?? 0) * (harvBoost ? 1.35 : 1.0);
      u.cargoCapacity = (def.cargoCapacity ?? 0) + (harvBoost ? 15 : 0);
    } else if (u.type === 'salvager' || u.isSalvager) {
      const harvBoost = ts.research.has('upg_harv_boost');
      u.gatherRate = (def.gatherRate ?? 0) * (harvBoost ? 1.35 : 1.0);
      const boostedCap = (def.cargoCap ?? def.cargoCapacity ?? 32) + (harvBoost ? 15 : 0);
      u.cargoCap = boostedCap;
      u.cargoCapacity = boostedCap;
    }
  },

  _applyResearchBonuses(this: Simulation, team: number, researchId: string): void {
    const ts = this.teams[team];
    if (!ts) return;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u && u.team === team && u.hp > 0) {
        this._recalcUnitStats(u);
      }
    }

    if (researchId === 'upg_sensors' || researchId === 'upg_sat_optics') {
      const bonus = (ts.research.has('upg_sensors') ? 3 : 0) + (ts.research.has('upg_sat_optics') ? 4 : 0);
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (b && b.team === team && b.hp > 0) {
          const def = resolveBuildingDef(b.type, ts.faction);
          if (def) b.sight = def.sight + bonus;
        }
      }
      const lt = this.localTeam ?? 0;
      if (lt < 0 || this.isAllyTeam(lt, team)) this._updateFog();
    }

    if (
      researchId === 'upg_power_grid' ||
      researchId === 'upg_crystal_cracking' ||
      researchId === 'upg_scrap_smelting' ||
      researchId === 'upg_logistics_net'
    ) {
      this.recalculateEconomy();
    }

    if (researchId === 'upg_wall_t2' || researchId === 'upg_wall_t3') {
      const newTier = this.getWallTier(team);
      let sampleBld: SimBuildingState | null = null;
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.team !== team || b.hp <= 0) continue;
        if (b.type === 'yard') sampleBld = b;
        if (BUILDINGS[b.type]?.isWall) {
          this._applyWallTierStats(b, newTier);
          if (!sampleBld) sampleBld = b;
        }
      }
      if (sampleBld && team === (this.localTeam ?? 0)) {
        this.popups.push({
          ...popupText(newTier >= 3 ? 'popup.walls3' : 'popup.walls2'),
          x: sampleBld.x,
          y: (sampleBld.y ?? 0) + 3.2,
          z: sampleBld.z,
          team,
          color: '#f5c438',
          life: 1.8,
          maxLife: 1.8,
        });
      }
    }

    if (
      researchId === 'upg_edict_overdrive' ||
      researchId === 'upg_edict_silent_grid' ||
      researchId === 'upg_edict_scorched'
    ) {
      if (team === (this.localTeam ?? 0)) {
        const anchorBld =
          this.buildings.find((b) => b && b.team === team && b.hp > 0 && b.type === 'yard') ||
          this.buildings.find((b) => b && b.team === team && b.hp > 0);
        const rDef = RESEARCH[researchId];
        if (anchorBld) {
          this.popups.push({
            ...popupText('popup.unlocked', {
              name: rDef?.short || 'EDICT',
              researchId,
              faction: this._getTeamFactionId(team),
            }),
            x: anchorBld.x,
            y: (anchorBld.y ?? 0) + 3.4,
            z: anchorBld.z,
            team,
            color: '#c842ff',
            life: 2.2,
            maxLife: 2.2,
          });
        }
      }
    }
  },

  _checkVeterancy(this: Simulation, unit: SimUnitState): void {
    if (!unit || unit.kind !== 'unit' || unit.hp <= 0 || unit.isDecoy) return;
    const fac = this.teams[unit.team]?.faction;
    const unitBaseHp = resolveUnitDef(unit.type, fac)?.hp ?? UNITS[unit.type]?.hp ?? 300;
    const vetXp = unit.vetXp || 0;
    let targetRank = unit.vetRank || 0;
    for (let i = VETERANCY.length - 1; i >= 1; i--) {
      const threshold = getUnitVetXpThreshold(unitBaseHp, i);
      if (threshold > 0 && vetXp >= threshold) {
        if (VETERANCY[i].rank > targetRank) targetRank = VETERANCY[i].rank;
        break;
      }
    }
    if (targetRank > (unit.vetRank || 0)) {
      unit.vetRank = targetRank;
      this._recalcUnitStats(unit);
      this.popups.push({
        ...popupText('popup.promoted'),
        x: unit.x,
        y: (unit.y ?? 0) + 2.6,
        z: unit.z,
        team: unit.team,
        color: '#f5c438',
        life: 1.8,
        maxLife: 1.8,
      });
      this.pushAudioEvent('promote', {
        x: unit.x,
        z: unit.z,
        team: unit.team,
        rank: targetRank,
      });
    }
  },

  _updateProduction(this: Simulation, dt: number): void {
    for (let t = 0; t < this.teams.length; t++) {
      const ts = this.teams[t];
      if (!ts || ts.defeated) continue;
      const faction = this.getFaction(t);
      const docBonus = this.strategy?.getDoctrineBonuses?.(t);
      const dirBonus = this.strategy?.getDirectiveBonuses?.(t);
      const wonderBonus = this.strategy?.getWonderBonuses?.(t);
      const logBoost = this.strategy?.getLogisticsBoost?.(t) ?? 1.0;
      const buildSpeedMult =
        (faction.buildSpeedMult ?? 1.0) *
        (this.relics?.getTeamBonuses?.(t)?.buildSpeedMult ?? 1.0) *
        (docBonus?.buildSpeedMult ?? 1.0) *
        (dirBonus?.prodSpeedMult ?? 1.0) *
        (wonderBonus?.prodSpeedMult ?? 1.0) *
        logBoost *
        this._getUnfairAiMult(t, 'buildRateMult');
      const rate = dt * ts.powerFactor * buildSpeedMult;
      const teamFreezeMult =
        (ts.regulatoryFreezeTimer ?? 0) > 0
          ? (ts.regulatoryFreezeMult ?? FACTION_MECHANICS_CONSTANTS.aurelia.regulatoryFreezeQueueMult)
          : 1.0;
      const queueRate = rate * teamFreezeMult;

      // Building queue
      if (!ts.readyBuilding && ts.queues.building.length > 0) {
        const item = ts.queues.building[0];
        item.progress += queueRate;
        if (item.progress >= item.buildTime) {
          const bDef = resolveBuildingDef(item.type, ts.faction);
          ts.readyBuilding = item.type;
          ts.readyBuildingFree = false;
          ts._readyFromAI = false;
          ts._readyPaidCredits = item.cost ?? this.getEffectiveCost(t, bDef?.cost || 0, 'building');
          ts._readyPaidAlloy = item.alloyCost ?? this.getEffectiveCost(t, bDef?.alloyCost || 0, 'building');
          ts.queues.building.shift();
          this.pushAudioEvent('build_complete', { type: item.type, team: t });
          const lt = this.localTeam ?? 0;
          if (lt >= 0 && t === lt) {
            const yard = this.buildings.find((b) => b.team === t && b.type === 'yard');
            const bName =
              getDefName(bDef || BUILDINGS[item.type], this._getTeamFactionId(t)) || BUILDINGS[item.type].name;
            this.pushAlert('ready', `${bName} ready to place`, yard?.x || 24, yard?.z || 134, t, {
              key: 'alert.buildingReady',
              params: { building: bName, buildingId: item.type, faction: this._getTeamFactionId(t) },
            });
          }
        }
      }

      // Research queue
      if (ts.queues.research.length > 0) {
        const hasAnyBuilding = this.buildings.some((b) => b.team === t && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0);
        if (hasAnyBuilding) {
          const item = ts.queues.research[0];
          item.progress += queueRate;
          if (item.progress >= item.buildTime) {
            ts.queues.research.shift();
            const resId = item.id ?? item.type;
            ts.research.add(resId);
            this._applyResearchBonuses(t, resId);
            this._emitAudioEvent({ kind: 'research_complete', team: t });
            if (t === (this.localTeam ?? 0)) {
              const yard = this.buildings.find((b) => b.team === t && b.hp > 0);
              const rDef = resolveResearchDef(resId, ts.faction) || RESEARCH[resId];
              const rName = (rDef && getDefName(rDef, this._getTeamFactionId(t))) || rDef?.name || resId;
              this.pushAlert('research', `${rName} complete!`, yard?.x || 24, yard?.z || 134, t, {
                key: 'alert.researchComplete',
                params: { research: rName, researchId: resId, faction: this._getTeamFactionId(t) },
              });
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'research_complete',
                faction: this._getTeamFactionId(t),
                wx: yard?.x || 24,
                wz: yard?.z || 134,
                label: 'RESEARCH COMPLETE',
              });
            }
          }
        }
      }

      // Catch stale jobs (including saves predating Core reservations) even while every Factory is offline.
      for (let i = ts.queues.vehicle.length - 1; i >= 0; i--) {
        const item = ts.queues.vehicle[i];
        if (item.type === 'leviathan' && !validCommandCore(this, t, item.commandCoreId)) {
          refundRemovedQueueItem(ts, ts.queues.vehicle, i);
        }
      }

      // Per-trainer-lane independent queues: multiple buildings multiply speed & spawn round-robin
      if (!ts._trainerRoundRobin) ts._trainerRoundRobin = {};
      for (let li = 0; li < PRODUCTION_LANES.length; li++) {
        const [cat, trainerType] = PRODUCTION_LANES[li];
        const q = ts.queues[cat];
        if (!q || q.length === 0) continue;

        let activeIdx = -1;
        for (let qi = 0; qi < q.length; qi++) {
          const uDef = resolveUnitDef(q[qi].type, ts.faction);
          const needTrainer = uDef?.trainer || (cat === 'droid' ? 'droidbay' : 'factory');
          if (needTrainer === trainerType) {
            activeIdx = qi;
            break;
          }
        }
        if (activeIdx < 0) continue;
        // Without a yard the cap is 0 and holds every unit at the head of the lane, so a queued MCV
        // (the way back to a cap) builds first. The queue order itself is left alone.
        let mcvIdx = -1;
        for (let qi = activeIdx; qi < q.length; qi++) {
          if (!isMcvType(q[qi].type)) continue;
          const needTrainer =
            resolveUnitDef(q[qi].type, ts.faction)?.trainer || (cat === 'droid' ? 'droidbay' : 'factory');
          if (needTrainer === trainerType) {
            mcvIdx = qi;
            break;
          }
        }
        const mcvRecovery = mcvIdx >= 0 && this._needsMcvRecovery(t);
        if (mcvRecovery) activeIdx = mcvIdx;

        const trainers = this._collectOnlineTrainers(t, trainerType, this._onlineTrainersBuf, true);
        if (trainers.length === 0) continue;

        let trainerSpeed = 0;
        for (let ti = 0; ti < trainers.length; ti++) {
          const tr = trainers[ti];
          const adj = this.strategy?.getAdjacencyBonus?.(tr);
          let trMult = adj?.prodSpeedMult ?? 1.0;
          if (ts.faction === 'ironbloom' && trMult === 1.0 && (tr.furnaceStacks ?? 0) > 0) {
            trMult *=
              tr.furnaceStacks! >= 2
                ? FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier2ProductionMult
                : FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier1ProductionMult;
          }
          const trFreezeMult =
            (tr.freezeTimer ?? 0) > 0 ? FACTION_MECHANICS_CONSTANTS.aurelia.regulatoryFreezeQueueMult : teamFreezeMult;
          trainerSpeed += trMult * trFreezeMult * (this.legends?.production(tr) ?? 1);
        }
        const item = q[activeIdx];
        item.progress += rate * trainerSpeed;
        if (item.progress >= item.buildTime) {
          const uDef = resolveUnitDef(item.type, ts.faction);
          const popCost = queuedPopulation(item, uDef?.popCost ?? 1);
          const pop = this.getPopUsage(t);
          if (popCost > 0 && !mcvRecovery && pop.used + popCost > pop.cap) {
            item.progress = item.buildTime;
            continue;
          }
          const rr = ts._trainerRoundRobin[trainerType] || 0;
          const activeTrainer = trainers[rr % trainers.length];
          ts._trainerRoundRobin[trainerType] = (rr + 1) % trainers.length;

          // A shuttle needs a reachable meeting point for its first squad. Keep explicit
          // rally orders (including over water), but avoid a default rally over a blocked tile.
          const shuttle = item.type === 'dropship';
          const exitTile = uDef?.flying && !shuttle ? null : this.findExitTileNearBuilding(activeTrainer);
          const exitWorld = exitTile
            ? this.map.tileToWorld(exitTile.tx, exitTile.tz)
            : { x: activeTrainer.x, z: activeTrainer.z + (uDef?.flying ? 0 : activeTrainer.h) };
          const unit = this.spawnUnit(t, item.type, exitWorld.x, exitWorld.z, activeTrainer.turretYaw);
          if (!unit) {
            item.progress = item.buildTime;
            continue;
          }
          if (
            item.type === 'leviathan' &&
            item.commandCoreId &&
            !this.relics.installCommandCore(unit, item.commandCoreId)
          ) {
            retireCommandVehicle(this, unit);
            this.stats[t].unitsBuilt--;
            refundRemovedQueueItem(ts, q, activeIdx);
            continue;
          }
          q.splice(activeIdx, 1);
          const spawnTwin = Boolean(unit && isChitinTwinMantis(this, t, item.type));
          let twinUnit: SimUnitState | null = null;
          if (spawnTwin && unit) {
            unit.popCost = 0.5;
            twinUnit = this.spawnUnit(t, item.type, exitWorld.x + 1.1, exitWorld.z + 0.5, activeTrainer.turretYaw);
            if (twinUnit) twinUnit.popCost = 0.5;
          }
          const rally = activeTrainer.rallyPoint;
          if (
            unit &&
            unit.type !== 'harvester' &&
            unit.type !== 'salvager' &&
            !unit.isSalvager &&
            rally &&
            (!shuttle ||
              activeTrainer.rallyCustomized ||
              this.pathfinder.isWorldWalkableFast(rally.x, rally.z, this._getAlliance(t), 0, t))
          ) {
            const rallyIds = twinUnit ? [unit.id, twinUnit.id] : [unit.id];
            this.issueMove(rallyIds, rally.x, rally.z, { attackMove: true });
            this.strategy?.noteRallyOrder?.(unit.id);
            if (twinUnit) this.strategy?.noteRallyOrder?.(twinUnit.id);
          }
          if (
            (activeTrainer.type === 'factory' || activeTrainer.type === 'droidbay') &&
            canEmitFactoryRollout(this, t)
          ) {
            const facId = this._getTeamFactionId(t);
            this.pushAudioEvent('factory_bay_rollout', {
              team: t,
              type: item.type,
              trainerType: activeTrainer.type,
              x: activeTrainer.x,
              z: activeTrainer.z,
            });
            this._emitAudioEvent({
              kind: 'factory_bay_rollout',
              team: t,
              faction: facId,
              wx: activeTrainer.x,
              wz: activeTrainer.z,
            });
          }
          if (unit) this._emitAudioEvent({ kind: 'unit_ready', team: t, wx: unit.x, wz: unit.z });
          if (t === (this.localTeam ?? 0)) {
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'unit_ready',
              faction: this._getTeamFactionId(t),
              wx: unit?.x ?? exitWorld.x,
              wz: unit?.z ?? exitWorld.z,
              label: 'UNIT READY',
            });
          }
        }
      }
    }
  },

  spawnUnit(
    this: Simulation,
    team: number,
    type: string,
    wx: number,
    wz: number,
    yaw = 0,
    returning?: AirPassenger
  ): SimUnitState | null {
    const ts = this.teams[team];
    const def = resolveUnitDef(type, ts?.faction);
    if (!def) return null;
    const faction = this.getFaction(team);
    const flying = !!def.flying;
    const hoverHeight = def.hoverHeight || 0;
    const canCrossWater = Boolean(def.canCrossWater);
    const movementClass = def.movementClass || (flying ? 'air' : def.maglev || canCrossWater ? 'hover' : 'ground');

    let sx = clamp(wx, 1.0, WORLD_SIZE - 1.0);
    let sz = clamp(wz, 1.0, WORLD_SIZE - 1.0);
    const alliance = this._getAlliance(team);
    if (!flying && !this.pathfinder.isWorldWalkable(sx, sz, { teamAlliance: alliance, teamId: team, movementClass })) {
      const t = this.map.worldToTile(sx, sz);
      // An orbital drop or spawn request can land more than eight tiles
      // from shore. Search out to dry ground instead of creating a stranded
      // vehicle in a deep lake or toxic pool.
      const biome = this.map.biomes[t.tz * this.map.size + t.tx];
      const inWater = biome === BIOME.WATER || biome === BIOME.SEEP;
      const safe = this.pathfinder.findNearestWalkable(t.tx, t.tz, inWater ? this.map.size : 8, t.tx, t.tz, {
        teamAlliance: alliance,
        teamId: team,
        movementClass,
      });
      if (safe) {
        const w = this.map.tileToWorld(safe.tx, safe.tz);
        sx = w.x;
        sz = w.z;
      } else if (inWater) return null;
    }

    const sy = movementHeight(this, def, sx, sz);
    const docHpMult = this.strategy?.getDoctrineBonuses?.(team)?.hpMult ?? 1.0;
    const armorMult = type !== 'harvester' && type !== 'salvager' && ts?.research?.has('upg_armor_hp') ? 1.2 : 1.0;
    const overdriveHpMult =
      ts?.isWaveDirector && this.waveSurvival ? WaveSurvivalSystem.computeOverdriveStatMult(this.waveSurvival.wave) : 1;
    const acidSurgeHpMult = isChitinAcidSurgeActive(this, ts?.faction) ? CHITIN_ACID_SURGE_HP_MULT : 1.0;
    const maxHp = Math.round(def.hp * faction.hpMult * docHpMult * armorMult * overdriveHpMult * acidSurgeHpMult);
    const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
    const radResist = faction.vitrixImmune
      ? 1.0
      : def.category === 'droid' && ts?.research?.has('upg_rad_shield')
        ? Math.min(1.0, def.radResist + 0.75)
        : def.radResist;
    const isSalvager = type === 'salvager' || !!def.isSalvager;
    const harvBoost = (type === 'harvester' || isSalvager) && Boolean(ts?.research?.has('upg_harv_boost'));

    const hasDrones = type === 'swarmer' || (def.droneMax ?? 0) > 0;
    const droneMax = hasDrones ? (def.droneMax ?? 120) : 0;
    const selfRepairDronesMax = getUnitSelfRepairDroneCount(def);
    const hp = initialDouble(maxHp);

    const unit: SimUnitState = {
      id: returning?.id ?? this.nextEntityId++,
      kind: 'unit',
      type,
      category: def.category,
      team,
      flying,
      hoverHeight,
      movementClass,
      canCrossWater,
      popCost: def.popCost ?? 1,
      maglev: !!def.maglev,
      hoverOffset: def.hoverOffset || 0,
      isEngineer: !!def.isEngineer,
      x: sx,
      y: sy,
      z: sz,
      prevX: sx,
      prevZ: sz,
      vx: DOUBLE_ZERO,
      vz: DOUBLE_ZERO,
      yaw,
      prevYaw: yaw,
      turretYaw: yaw,
      roll: DOUBLE_ZERO,
      windRoll: 0,
      snowCover: 0,
      hitFlash: DOUBLE_ZERO,
      empTimer: 0,
      kills: 0,
      vetRank: 0,
      vetXp: 0,
      hp,
      maxHp,
      speed: def.speed * faction.speedMult,
      turnRate: def.turnRate,
      radius: def.radius,
      sight: def.sight + sightBonus,
      radResist,
      weapon: def.weapon && type !== 'leviathan' && type !== 'logistics' ? { ...def.weapon } : null,
      cooldown: DOUBLE_ZERO,
      recoil: DOUBLE_ZERO,
      walkPhase: returning?.walkPhase ?? this.rng.range(0, Math.PI * 2),
      takingRad: false,
      droneMax,
      droneReserve: droneMax,
      droneDeployed: 0,
      droneRegenRate: hasDrones ? (def.droneRegenRate ?? 4.5) : 0,
      droneSortieSize: hasDrones ? (def.droneSortieSize ?? 24) : 0,
      droneLossMin: hasDrones ? (def.droneLossMin ?? 0.22) : 0,
      droneLossMax: hasDrones ? (def.droneLossMax ?? 0.35) : 0,

      // Orders, Stances, Waypoints & Patrol
      stance: defaultStance(ts),
      guardAnchor: null,
      state: type === 'harvester' ? HARV_STATE.SEEK_CRYSTAL : isSalvager ? SALVAGER_STATE.SEEK_SCRAP : 'IDLE',
      path: [],
      waypoints: [],
      patrolPoints: [],
      patrolIndex: 0,
      attackMove: false,
      attackTargetId: null,
      attackPropId: null,
      engineerTargetId: null,
      moveGoal: null,
      stuckTimer: DOUBLE_ZERO,
      lastDistToWaypoint: Infinity,

      // Harvester & Salvager fields
      isSalvager,
      cargoCapacity: def.cargoCapacity
        ? def.cargoCapacity + (harvBoost ? 15 : 0)
        : def.cargoCap
          ? def.cargoCap + (harvBoost ? 15 : 0)
          : 0,
      cargoCap: def.cargoCap
        ? def.cargoCap + (harvBoost ? 15 : 0)
        : def.cargoCapacity
          ? def.cargoCapacity + (harvBoost ? 15 : 0)
          : 0,
      harvestRate: def.harvestRate ? def.harvestRate * (harvBoost ? 1.35 : 1.0) : 0,
      gatherRate: def.gatherRate ? def.gatherRate * (harvBoost ? 1.35 : 1.0) : 0,
      unloadTime: def.unloadTime || (isSalvager ? 2.6 : 3.0),
      selfRepair: def.selfRepair || 0,
      selfRepairCooldown: DOUBLE_ZERO,
      selfRepairActive: false,
      selfRepairDrones: selfRepairDronesMax,
      selfRepairDronesMax,
      _prevHp: hp,
      cargo: 0,
      cargoValue: 0,
      cargoViridian: 0,
      cargoVoltaic: 0,
      cargoStarfire: undefined,
      cargoVariant: 0,
      harvestAccum: 0,
      scoopPhase: 0,
      sparkTimer: 0,
      unloadTimer: 0,
      targetCrystal: null,
      harvestAnchor: null,
      targetRefineryId: null,
      badCrystalCooldown: new Map(),
      targetScrapId: null,
      targetSmelterId: null,
      badScrapCooldown: new Map(),
    };
    initializeUnitStatus(unit);
    if (type === 'logistics') unit.logisticsSlots = Array<number>(LOGISTICS.droneCount).fill(LOGISTICS.droneHp);

    if (type === 'dropship') {
      unit.passengerCount = 0;
      unit.liftCooldown = 0;
    }

    // Aurelia Directorate personal Aegis shield initialization
    initPersonalAegisShield(this as unknown as FactionMechanicsSimLike, unit);

    // Rustborn Nomads spawnScrapTier1 doctrine: vehicles spawning within 8 tiles of friendly Tow-Rig or Smelter start at Scrap Tier 1.
    if (
      ts?.faction === 'rustborn' &&
      def.category === 'vehicle' &&
      !flying &&
      this.strategy?.getDoctrineBonuses?.(team)?.spawnScrapTier1
    ) {
      const scrapRadius = 8 * TILE_SIZE;
      const scrapRadius2 = scrapRadius * scrapRadius;
      let nearSupport = false;
      for (let i = 0; i < this.units.length; i++) {
        const other = this.units[i];
        if (!other || other.hp <= 0 || other.team !== team || other.type !== 'towrig') continue;
        const dx = other.x - sx;
        const dz = other.z - sz;
        if (dx * dx + dz * dz <= scrapRadius2) {
          nearSupport = true;
          break;
        }
      }
      if (!nearSupport) {
        for (let i = 0; i < this.buildings.length; i++) {
          const b = this.buildings[i];
          if (!b || b.hp <= 0 || b.team !== team || b.type !== 'extractor' || (b.buildProgress ?? 1.0) < 1.0) continue;
          const dx = b.x - sx;
          const dz = b.z - sz;
          if (dx * dx + dz * dz <= scrapRadius2) {
            nearSupport = true;
            break;
          }
        }
      }
      if (nearSupport) {
        unit._baseMaxHp = unit.maxHp;
        unit.scrapTier = 1;
        unit.maxHp = Math.round(unit._baseMaxHp * FACTION_MECHANICS_CONSTANTS.rustborn.scrapTier1HpMult);
        unit.hp = unit.maxHp;
        unit._prevHp = unit.maxHp;
        unit.scrapRofMult = FACTION_MECHANICS_CONSTANTS.rustborn.scrapTier1RofMult;
        unit.scrapDmgMult = 1.0;
        unit._prevScrapTier = 1;
      }
    }

    this.units.push(unit);
    this.unitById.set(unit.id, unit);
    if (this._unitGridBuiltTick === this.tick) {
      unit._simIdx = this.units.length - 1;
      const invCell = 1.0 / this._unitGridCellSize;
      const dim = this._unitGridDim;
      const maxC = dim - 1;
      const cx = clamp(Math.floor(unit.x * invCell) || 0, 0, maxC);
      const cz = clamp(Math.floor(unit.z * invCell) || 0, 0, maxC);
      const cIdx = cz * dim + cx;
      const cell = this._unitGridCells?.[cIdx];
      if (cell) {
        const teams = unitGridTeamMasks.get(this._unitGridCells);
        if (teams) teams[cIdx] |= unitTeamBit(unit.team) || 0xff;
        if (cell.length === 0) this._unitGridDirtyCells.push(cIdx);
        cell.push(unit);
        if (unit.flying) this._unitGridAirCells[cIdx].push(unit);
        else this._unitGridGroundCells[cIdx].push(unit);
      }
    }
    if (!returning) this.stats[team].unitsBuilt++;
    return unit;
  },

  _updateVisualQueues(this: Simulation, dt: number): void {
    // Ensure externally pushed effects (e.g. crystalSim voltaic_burst) carry monotonic IDs & profiles
    for (let i = 0; i < this.effects.length; i++) {
      const fx = this.effects[i];
      if (fx && fx.id == null) {
        fx.id = this._fxSeq++;
        if (fx.type === 'voltaic_burst' && !fx.blastProfile) {
          fx.blastProfile = 'crystal_vitrix';
          fx.shake = fx.shake ?? 0.48;
        }
      }
    }
    expire(this.beams, dt);
    expire(this.effects, dt);
    expire(this.popups, dt);
    expire(this.alerts, dt);
    expire(this.lights, dt);
    for (let i = 0; i < this.popups.length; i++) {
      this.popups[i].y += dt * 1.4;
    }
  },
};

// Stable compaction keeps the draw order of translucent effects.
function expire<T extends { life: number }>(items: T[], dt: number) {
  let kept = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    item.life -= dt;
    if (item.life > 0) items[kept++] = item;
  }
  items.length = kept;
}
