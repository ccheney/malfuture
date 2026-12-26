import {
  COMBAT_RULES,
  AI_DIFFICULTIES,
  BUILDINGS,
  FACTIONS,
  UNITS,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveUnitDef,
} from '../config.js';
import { distToSegment } from '../map/constants.js';
import type { SimTeamState } from '../simulation.js';
import { AEGIS_SHIELD_RADIUS } from '../strategySystem.js';
import type { BuildingDef, UnitDef, WeaponDef } from '../types.js';
import { isEnemyTeamFor } from './aiHelpers.js';
import { canFundSoon } from './buildingUpgrades.js';
import { finalCoreVault } from './coreMissions.js';
import { friendlyCountdown, friendlyObjectives, ownWonderSite, type FriendlyCountdown } from './objectiveDefense.js';
import { UNIT_MEMORY_DECAY_SEC } from './perception.js';
import type {
  AIBuildingState,
  AIPerceptionSnapshot,
  AISimulationLike,
  AITeamState,
  AIUnitState,
  ObservedThreats,
} from './perception.js';
import type { AIBrainState } from './utilityBrain.js';

type Point = { x: number; z: number };
type Snapshot = Partial<AIPerceptionSnapshot> | null;
type TrainerStatus = (AISimulationLike['strategy'] & { isBuildingSabotaged?: (id: number) => boolean }) | null;
const quiet: ObservedThreats = { air: 0, swarm: 0, heavy: 0, walls: 0, infantry: 0, hover: 0, sleepers: 0 };

export interface CounterPlan {
  pressure: ObservedThreats;
  defense: ObservedThreats;
  enemy: string;
  antiAir: number;
  fortifications: number;
  raids: boolean;
  air: number;
  hold: FriendlyCountdown | null;
  homeWonder?: AIBuildingState;
  assaultSeconds: number;
  target: Point | null;
  targetRadius?: number;
  finalVault: boolean;
}

// Production shares work within a lane and rotates its exits. A gunship
// ordered alongside a tank advances only the helipad's rotation.
function trainingLane(
  trainer: string,
  ts: AITeamState & Pick<SimTeamState, '_trainerRoundRobin'>,
  buildings: readonly AIBuildingState[],
  strategy?: TrainerStatus
) {
  const sources = buildings.filter(
    (b) =>
      b.type === trainer &&
      (ts.id == null || b.team === ts.id) &&
      b.hp > 0 &&
      !b.poweredOff &&
      !b.packing &&
      (b.buildProgress ?? 1) >= 1 &&
      !strategy?.isBuildingSabotaged?.(b.id)
  );
  let cursor = ts._trainerRoundRobin?.[trainer] ?? 0;
  let work = 0;
  const infantry = trainer === 'droidbay';
  const queue = infantry ? ts.queues?.droid : ts.queues?.vehicle;
  for (const q of queue ?? []) {
    if (!infantry && (resolveUnitDef(q.type, ts.faction)?.trainedAt ?? 'factory') !== trainer) continue;
    work += Math.max(0, q.buildTime - q.progress);
    cursor++;
  }
  return { count: sources.length, next: sources.length ? sources[cursor % sources.length] : undefined, work };
}

// Only sightings can establish the flight corridor. Retain the aggregate
// estimate when the commander has no location data for the launch or threats.
function approachAntiAir(sim: AISimulationLike, team: number, snap: Snapshot, target: Point, fallback: number): number {
  if (!snap?.myBuildings?.length) return fallback;
  const start =
    trainingLane('helipad', sim.teams?.[team] ?? {}, snap.myBuildings, sim.strategy).next ??
    snap.myBuildings.find((b) => b.type === 'yard' && b.hp > 0);
  if (!start || !Number.isFinite(start.x) || !Number.isFinite(start.z)) return fallback;
  const { x, z } = start;
  const now = snap.time ?? sim.time ?? 0;
  let located = false;
  let risk = 0;
  function consider(contact: Point & { team: number }, weapon: WeaponDef | null | undefined, confidence: number) {
    if (!weapon?.canHitAir || !(confidence > 0 && confidence <= 1) || !isEnemyTeamFor(sim, team, contact.team)) return;
    if (!Number.isFinite(contact.x) || !Number.isFinite(contact.z)) return;
    located = true;
    // Allow for enemy optics and the spread of the attacking formation.
    const reach = weapon.range * 1.2 + 8;
    if (distToSegment(contact.x, contact.z, x, z, target.x, target.z) <= reach) {
      risk += confidence * (weapon.airOnly ? 1 : 0.5);
    }
  }
  for (const b of snap.knownEnemyBuildings?.values() ?? []) {
    if (b.poweredOff || b.empDisabled || b.constructing || b.hpEst <= 0 || now - b.lastSeen > 100) continue;
    consider(b, BUILDINGS[b.type]?.weapon, 1);
  }
  for (const u of snap.knownEnemyUnits?.values() ?? []) {
    if (u.isDecoy || u.isHarvester || u.isMcv || u.hpEst <= 0) continue;
    consider(u, UNITS[u.type]?.weapon, 1 - (now - u.lastSeen) / UNIT_MEMORY_DECAY_SEC);
  }
  return located ? risk : fallback;
}

/** Keep one opponent's stronghold separate from attacks on our own harvesters. */
export function assessCounters(
  sim: AISimulationLike,
  team: number,
  snap: Snapshot,
  goal: AIBrainState | null,
  enabled: boolean,
  myBuildings = snap?.myBuildings ?? []
): CounterPlan {
  const intel =
    enabled &&
    snap?.counterIntel &&
    (snap.counterIntel.focusTeam >= 0 || snap.knownEnemyBuildings?.size || snap.knownEnemyUnits?.size)
      ? snap.counterIntel
      : null;
  const fallback = (enabled && snap?.observedThreats) || quiet;
  const defense = intel?.defense ?? (snap?.underAttack ? fallback : quiet);
  const skirmish = enabled && sim.gameMode === 'skirmish';
  const winning = friendlyCountdown(sim, team);
  const hold = skirmish ? winning : null;
  const seconds = goal?.crisisTimeLeft ?? goal?.crisisState?.timeLeft;
  const kind = goal?.contestKind ?? goal?.crisisState?.kind;
  const assaultSeconds =
    skirmish &&
    !hold &&
    (kind === 'wonder' || kind === 'relic') &&
    seconds !== undefined &&
    seconds > 0 &&
    Number.isFinite(seconds)
      ? seconds
      : 0;
  const target = assaultSeconds ? (goal?.crisisTargetPos ?? goal?.crisisState?.targetPos ?? null) : null;
  const targetId = goal?.crisisTargetBuildingId ?? goal?.crisisState?.targetBuildingId;
  const objective = kind === 'wonder' ? BUILDINGS.wonder : targetId != null && snap?.knownEnemyBuildings?.get(targetId);
  const targetTeam = goal?.crisisState?.enemyTeam ?? -1;
  const focus = intel?.rivals.get(intel.focusTeam);
  const rival = assaultSeconds && targetTeam >= 0 ? intel?.rivals.get(targetTeam) : focus;
  const pressure = assaultSeconds && rival ? rival.pressure : (intel?.pressure ?? fallback);
  let antiAir = rival?.antiAir ?? 0;
  let fortifications = rival?.fortifications ?? 0;
  if (target && snap?.knownEnemyBuildings) {
    // The timer reveals no defenders. Only count defenses already seen near the target.
    let batteries = 0;
    let guns = 0;
    for (const b of snap.knownEnemyBuildings.values()) {
      if (b.poweredOff || b.empDisabled || b.constructing || (targetTeam >= 0 && b.team !== targetTeam)) continue;
      if ((sim.time ?? 0) - b.lastSeen > 100 || Math.hypot(b.x - target.x, b.z - target.z) > 44) continue;
      if (b.type === 'sam') batteries++;
      else if (b.isDefense || b.type === 'aegis_dome') guns++;
    }
    antiAir = Math.max(antiAir, batteries);
    fortifications = Math.max(fortifications, guns);
  }
  if (target) antiAir = approachAntiAir(sim, team, snap, target, antiAir);
  const raids = defense.infantry >= 4 || (defense.infantry >= 1 && (focus?.harassment ?? 0) >= 0.3);
  const air = Math.max(pressure.air, defense.air);
  const vault = skirmish && !hold && !assaultSeconds ? finalCoreVault(sim, team, snap) : null;
  return {
    pressure,
    defense,
    enemy: rival?.faction ?? '',
    antiAir,
    fortifications,
    raids,
    air: air >= 1 ? air : 0,
    hold,
    homeWonder: ownWonderSite(sim, team, myBuildings, winning),
    assaultSeconds,
    target,
    // Combat measures reach from the center plus a portion of the footprint.
    targetRadius: objective ? Math.max(objective.w ?? 1, objective.h ?? 1) * 0.8 : 0,
    finalVault: Boolean(vault && vault.hpEst > 0 && !vault.constructing && (sim.time ?? 0) - vault.lastSeen <= 45),
  };
}

/** A fresh sighting of the last socket can justify one Sapper ahead of the
 * next vehicle. A queued squad cannot escort it yet. */
export function canSupportHeist(
  counters: CounterPlan,
  goal: AIBrainState | null,
  ts: AITeamState,
  buildings: readonly AIBuildingState[],
  units: readonly AIUnitState[]
): boolean {
  const threats = counters.defense;
  if (
    !counters.finalVault ||
    goal?.allInPush ||
    ts.lowPower ||
    counters.raids ||
    threats.air >= 2 ||
    threats.heavy >= 2 ||
    (threats.siege ?? 0) >= 1 ||
    threats.swarm >= 2 ||
    ts.queues?.droid?.some((q) => q.type === 'engineer')
  )
    return false;
  let radar = false;
  let bay = false;
  let yard = false;
  for (const b of buildings) {
    if (b.hp <= 0 || b.packing || b.poweredOff || (b.buildProgress ?? 1) < 1) continue;
    if (b.type === 'yard' && b.hp >= b.maxHp * 0.75) yard = true;
    if (b.type === 'radar') radar = true;
    if (b.type === 'droidbay') bay = true;
  }
  if (!yard || !radar || !bay) return false;
  let escort = 0;
  let harvesters = 0;
  let salvagers = 0;
  for (const u of units) {
    if (u.hp <= 0 || u.isDecoy) continue;
    if (u.type === 'engineer') return false;
    if (
      u.hp < u.maxHp * 0.5 ||
      u.hasRelicId != null ||
      u.garrisonedIn ||
      u.isBroodling ||
      u.morphing ||
      u.boardTargetId != null ||
      (u.empTimer ?? 0) > 1.5
    )
      continue;
    if (u.type === 'harvester') harvesters++;
    else if (u.type === 'salvager') salvagers++;
    else if (!u.flying && !u.anchored && u.type !== 'towrig' && UNITS[u.type]?.weapon) escort++;
  }
  return harvesters >= 2 && salvagers >= 1 && escort >= (goal?.shouldDefend ? 6 : 3);
}

function travelSeconds(order: CounterPlan, start: Point, ts: AITeamState, def: UnitDef): number {
  if (!order.target) return 0;
  const distance = Math.hypot(start.x - order.target.x, start.z - order.target.z);
  const reach =
    (def.weapon?.range ?? 0) * (ts.research?.has('upg_sat_optics') ? COMBAT_RULES.research.opticsRangeMult : 1) +
    (order.targetRadius ?? 0);
  const speed = def.speed * (FACTIONS[ts.faction ?? 'ironbloom']?.speedMult ?? 1);
  // Allow for the same ground detours and arrival margin as the assault.
  return (Math.max(0, distance - reach) * (def.flying ? 1 : 1.25)) / speed + 5;
}

/** Estimated seconds left after the order, pending work on its lane and the trip.
 * Only a public ping or seen objective supplies a destination. */
export function reinforcementWindow(
  order: CounterPlan,
  ts: AITeamState,
  buildings: readonly AIBuildingState[],
  strategy?: TrainerStatus
): ((def: UnitDef) => number) | undefined {
  const target = order.target;
  if (!order.assaultSeconds || !target || !buildings.length) return;
  const faction = FACTIONS[ts.faction ?? 'ironbloom'];
  const rate =
    (faction?.buildSpeedMult ?? 1) *
    (ts.powerFactor ?? 1) *
    (ts.difficulty === 'unfair' && !ts.isHuman ? AI_DIFFICULTIES.unfair.buildRateMult : 1);
  const foundry = trainingLane('factory', ts, buildings, strategy);
  const flight = trainingLane('helipad', ts, buildings, strategy);
  const droids = trainingLane('droidbay', ts, buildings, strategy);
  return (def) => {
    const row = def.category === 'droid' ? droids : def.trainedAt === 'helipad' ? flight : foundry;
    if (!row.next || !rate) return -Infinity;
    return (
      order.assaultSeconds - (row.work + def.buildTime) / (row.count * rate) - travelSeconds(order, row.next, ts, def)
    );
  };
}

interface Response {
  type: string;
  reason: string;
  site?: Point;
}

/** A targeted response can preempt routine construction, but it must be
 * buildable, fundable soon and useful before the clock expires. */
export function counterBuilding(
  sim: AISimulationLike,
  team: number,
  ts: AITeamState,
  buildings: AIBuildingState[],
  units: AIUnitState[],
  snap: Snapshot,
  plan: CounterPlan,
  advanced: boolean,
  powerMargin: number,
  cost: (def: BuildingDef) => { credits: number; alloy: number }
): Response | null {
  if (sim.gameMode !== 'skirmish') return null;
  const { defense, pressure, assaultSeconds, hold } = plan;
  const airRaid = defense.air >= 1 || plan.air >= 4;
  const battery = (defense.siege ?? 0) >= 2 || defense.heavy >= 5;
  const assault = assaultSeconds > 0;
  const breach = pressure.heavy >= 5 || plan.fortifications >= 3 || pressure.walls >= 5;
  if (!(airRaid || battery || plan.raids || hold || assault || breach || defense.swarm >= 2)) return null;
  const has = (type: string) => buildings.some((b) => b.type === type && b.hp > 0);
  const home = buildings.find((b) => b.type === 'yard');
  if (!home || !has('refinery') || (!has('droidbay') && !has('radar'))) return null;
  const clock = hold?.timeLeft ?? (assaultSeconds || Infinity);
  const inRange = (b: AIBuildingState, site: Point) => {
    const range = b.type === 'aegis_dome' ? AEGIS_SHIELD_RADIUS : (BUILDINGS[b.type]?.weapon?.range ?? 0);
    return !b.poweredOff && b.hp > 0 && Math.hypot(b.x - site.x, b.z - site.z) <= range;
  };
  let site: Point = home;
  if (hold) {
    let least = Infinity;
    for (const objective of friendlyObjectives(sim, team, hold, snap, buildings)) {
      if (objective.team !== team || !objective.building) continue;
      const coverage = buildings.reduce((n, b) => n + Number(inRange(b, objective)), 0);
      if (coverage < least) {
        least = coverage;
        site = objective;
      }
    }
  } else if (snap?.baseThreatPos) {
    const threat = snap.baseThreatPos;
    const distance = (b: Point) => Math.hypot(b.x - threat.x, b.z - threat.z);
    for (const b of buildings) {
      if (b.type !== 'refinery' && b.type !== 'extractor' && b.type !== 'yard') continue;
      if (distance(b) < distance(site)) site = b;
    }
  }
  let pendingDraw = 0;
  let turrets = 0;
  let sams = 0;
  let totalSam = 0;
  let totalEmp = 0;
  let totalArtillery = 0;
  let totalTurrets = 0;
  let shielded = false;
  let artillery = false;
  let emp = false;
  for (const b of buildings) {
    if ((b.buildProgress ?? 1) < 1) pendingDraw += Math.max(0, -(BUILDINGS[b.type]?.power ?? 0));
    if (b.type === 'sam') totalSam++;
    if (b.type === 'emptower') totalEmp++;
    if (b.type === 'artillery') totalArtillery++;
    if (b.type === 'turret') totalTurrets++;
    if (!inRange(b, site)) continue;
    if (b.type === 'sam') sams++;
    if (b.type === 'aegis_dome') shielded = true;
    if (b.type === 'artillery') artillery = true;
    if (b.type === 'emptower') emp = true;
    if (b.type === 'turret' || b.type === 'wallturret' || b.type === 'obelisk') turrets++;
  }
  const faction = ts.faction ?? 'ironbloom';
  const tryBuild = (type: string, reason: string, guard = false, leadTime = 0): Response | null => {
    // A change in which outpost was hit last should not consume every
    // delivery. A winning site still gets its own defensive coverage.
    if (
      !hold &&
      ((type === 'turret' && totalTurrets >= 5) ||
        (type === 'emptower' && totalEmp >= 2) ||
        (type === 'artillery' && totalArtillery >= (advanced ? 3 : 1)))
    )
      return null;
    const def = resolveBuildingDef(type, faction);
    if (!def || !isAllowedForFaction(def, faction) || !sim.hasPrereqs?.(team, def.prereq)) return null;
    const price = cost(def);
    if (!canFundSoon(ts, price.credits, price.alloy)) return null;
    const duration = def.buildTime / (FACTIONS[faction]?.buildSpeedMult ?? 1);
    if (Number.isFinite(clock)) {
      const gap = (need: number, bank = 0, rate = 0) => (need > bank ? (need - bank) / rate : 0);
      const wait = Math.max(
        gap(price.credits, ts.credits, (ts.vtxProcessRate ?? 0) + (ts.vtxRelayIncome ?? 0)),
        gap(price.alloy, ts.alloy, ts.alloyIncome)
      );
      if (wait + duration + leadTime >= clock) return null;
    }
    if (powerMargin - pendingDraw < -(def.power || 0)) return { type: 'power', reason: 'response_power' };
    return { type, reason, site: guard ? site : undefined };
  };
  // A first turret is cheaper and available before radar. Do not repeatedly
  // buy turrets while saving for the next layer of coverage.
  if (!turrets && !sams && (plan.raids || (airRaid && !has('radar')))) {
    const perimeter = tryBuild('turret', 'raid_guard', true);
    if (perimeter) return perimeter;
  }
  const samTarget = Math.min(advanced ? 5 : 2, Math.max(1, Math.ceil(plan.air / 3)));
  // Radar can still support an air defense after losing the foundry.
  if (airRaid && !sams && has('radar') && totalSam < samTarget + 2) {
    const sam = tryBuild('sam', 'air_cover', true);
    if (sam) return sam;
    if (!turrets) return tryBuild('turret', 'raid_guard', true);
  }
  if (
    assault &&
    !has('extractor') &&
    snap?.knownScrapFields?.length &&
    (ts.alloyIncome ?? 0) < 2 &&
    (ts.alloy ?? 0) < (BUILDINGS.tech.alloyCost ?? 0)
  ) {
    const smelter = tryBuild('extractor', 'restore_smelting', false, 90);
    if (smelter) return smelter;
  }
  if (!has('factory')) {
    return assault ? tryBuild('factory', 'vehicle_unlock', false, 40) : null;
  }
  if (!has('radar')) return tryBuild('radar', 'response_radar', false, 45);
  if (hold && !shielded && has('tech')) {
    const shield = tryBuild('aegis_dome', 'objective_shield', true);
    if (shield) return shield;
  }
  if (assault) {
    const lead = (u: UnitDef) => u.buildTime + travelSeconds(plan, home, ts, u);
    if (
      !has('tech') &&
      (plan.fortifications > 0 || pressure.walls >= 2 || plan.antiAir >= 2 || assaultSeconds >= 135)
    ) {
      const lab = tryBuild('tech', 'siege_unlock', false, lead(UNITS.siege));
      if (lab) return lab;
    }
    const fieldingSiege = units.some((u) => u.type === 'siege') || ts.queues?.vehicle?.some((q) => q.type === 'siege');
    const fundBatteryFirst = has('tech') && !fieldingSiege && lead(UNITS.siege) < assaultSeconds;
    // Break a covered base from range once the ground column is funded.
    // Never save for a cannon by draining the last vehicles from the front.
    if (
      fieldingSiege &&
      has('tech') &&
      !has('superweapon') &&
      plan.fortifications >= 3 &&
      units.filter((u) => u.weapon && !u.weapon.airOnly && u.hp > 0 && !u.isDecoy).length >= 10 &&
      (ts.credits ?? 0) >= BUILDINGS.superweapon.cost &&
      (ts.alloy ?? 0) >= (BUILDINGS.superweapon.alloyCost ?? 0)
    ) {
      const cannon = tryBuild('superweapon', 'breach_fortress', false, 12);
      if (cannon) return cannon;
    }
    if (!fundBatteryFirst && !has('helipad') && plan.antiAir < 3)
      return tryBuild('helipad', 'flight_unlock', false, lead(UNITS.gunship));
    return null;
  }
  if (airRaid && !has('helipad') && plan.air >= 3) {
    const hangar = tryBuild('helipad', 'flight_unlock', false, UNITS.interceptor.buildTime);
    if (hangar) return hangar;
  }
  if (airRaid && sams < samTarget && totalSam < samTarget + 2) {
    const sam = tryBuild('sam', 'air_cover', true);
    if (sam) return sam;
  }
  if ((battery || hold) && !artillery) {
    const gun = tryBuild('artillery', 'counter_battery', true);
    if (gun) return gun;
  }
  if ((plan.raids || defense.swarm >= 2 || defense.air >= 5) && !emp) {
    const tower = tryBuild('emptower', 'raid_guard', true);
    if (tower) return tower;
  }
  if (hold && !turrets) return tryBuild('turret', 'objective_guard', true);
  if (breach && !has('tech')) return tryBuild('tech', 'siege_unlock');
  return null;
}
