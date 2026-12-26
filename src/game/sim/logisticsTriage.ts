import { EMP_FIRE_THRESHOLD } from '../config.js';
import type {
  SimBuildingState,
  SimRepairDrone,
  SimTarget,
  SimUnitRepairDrone,
  SimUnitState,
  Simulation,
} from '../simulation.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../visibilityHelpers.js';
import { canAttackLayer } from './airCombat.js';
import { LOGISTICS } from './logisticsConfig.js';
import { ensureUnitSpatialGrid, forEachSpatialUnitInRadius } from './simHelpers.js';

export type Patient = SimUnitState | SimRepairDrone | SimUnitRepairDrone;

export interface Bay {
  rig: SimUnitState;
  slot: number;
  drone?: SimRepairDrone;
  target?: Patient;
}

export function distanceSquared(a: Patient | SimBuildingState, b: Patient): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

// Cache only the short list of potential providers. Positions, life and diplomacy stay live.
// A fight with no local support should have no damage-history bytes in the snapshot.
const activeRigs = new WeakMap<SimUnitState[], { tick: number; length: number; rigs: SimUnitState[] }>();
function hasNearbyRig(sim: Simulation, patient: Patient): boolean {
  let index = activeRigs.get(sim.units);
  if (!index) activeRigs.set(sim.units, (index = { tick: -1, length: 0, rigs: [] }));
  if (index.tick !== sim.tick || index.length !== sim.units.length) {
    index.tick = sim.tick;
    index.length = sim.units.length;
    index.rigs.length = 0;
    for (const unit of sim.units) if (unit.type === 'logistics' && !unit.isDecoy) index.rigs.push(unit);
  }
  for (const rig of index.rigs)
    if (
      rig.hp > 0 &&
      rig.id !== patient.id &&
      distanceSquared(rig, patient) <= LOGISTICS.radius ** 2 &&
      sim.isAllyTeam(rig.team, patient.team)
    )
      return true;
  return false;
}

export function expireDamage(patient: Patient, now: number): void {
  const hits = patient.recentHullDamage;
  if (hits && hits[hits.length - 2] <= now - 1) patient.recentHullDamage = undefined;
}

// Only hull damage is observable here. Do not store attackers or use shield drain or net HP change.
export function noteHullDamage(sim: Simulation, patient: Patient, amount: number): void {
  if (amount <= 0 || patient.hp <= 0) return;
  if (patient.kind === 'unit' && patient.type === 'logistics') patient.logisticsCooldown = LOGISTICS.quietSeconds;
  if (!hasNearbyRig(sim, patient)) return;
  const hits = (patient.recentHullDamage ??= []);
  while (hits.length && hits[0] <= sim.time - 1) hits.splice(0, 2);
  if (hits.length && hits[hits.length - 2] === sim.time) hits[hits.length - 1] += amount;
  else hits.push(sim.time, amount);
}

function recentDamage(patient: Patient, now: number): number {
  const hits = patient.recentHullDamage;
  let sum = 0;
  if (hits) {
    for (let i = hits.length - 2; i >= 0 && hits[i] > now - 1; i -= 2) sum += hits[i + 1];
  }
  return sum;
}

export function inReach(sim: Simulation, rig: SimUnitState, patient: Patient): boolean {
  if (patient.hp <= 0 || patient._deadHandled || patient.id === rig.id) return false;
  // Boarding and garrisoning can remove a unit between the spatial-grid build and dispatch.
  if (
    patient.kind === 'unit' &&
    (patient.isDecoy || patient.garrisonedIn != null || sim.unitById.get(patient.id) !== patient)
  )
    return false;
  return (
    distanceSquared(rig, patient) <= LOGISTICS.radius ** 2 &&
    sim.isAllyTeam(rig.team, patient.team) &&
    Boolean(sim.getTeamFog(rig.team)?.isWorldVisible?.(patient.x, patient.z))
  );
}

/** Explicit orders, automatic AA, and in-flight tracking all lose the same lock in fog. */
export function canTargetHeavyDrone(
  sim: Simulation,
  team: number,
  target: SimTarget,
  hostileAtLaunch?: boolean
): boolean {
  return (
    target.kind !== 'repair_drone' ||
    target.ownerUnitId == null ||
    (target.hp > 0 &&
      (hostileAtLaunch ?? sim.isEnemyTeam(team, target.team)) &&
      Boolean(sim.getTeamFog(team)?.isWorldVisible?.(target.x, target.z)))
  );
}

function lookup(sim: Simulation, id: number): Patient | undefined {
  return sim.unitById.get(id) ?? sim.repairDroneById.get(id) ?? sim.unitRepairDroneById.get(id);
}

export function currentPatient(sim: Simulation, rig: SimUnitState, drone: SimRepairDrone): Patient | undefined {
  if (typeof drone.targetId !== 'number' || drone.targetId === drone.id) return;
  const patient = lookup(sim, drone.targetId);
  return patient && inReach(sim, rig, patient) ? patient : undefined;
}

// A defense has no persistent attack order. Its chosen target is valid only on the
// current simulation tick, rebuilt by the defense pass before each triage scan.
const defenseLocks = new WeakMap<SimBuildingState, { tick: number; id: number }>();
export function recordDefenseLock(
  building: SimBuildingState,
  id: number | string | null | undefined,
  tick: number
): void {
  if (typeof id !== 'number') return;
  const lock = defenseLocks.get(building);
  if (lock) {
    lock.tick = tick;
    lock.id = id;
  } else defenseLocks.set(building, { tick, id });
}

// Once per provider team per scan. A chase outside effective range is not focus fire.
function pressureIndex(sim: Simulation, team: number): Map<number, number> {
  const counts = new Map<number, number>();
  const fog = sim.getTeamFog(team);
  const consider = (enemy: SimUnitState | SimBuildingState, id: number | string | null | undefined) => {
    if (
      typeof id !== 'number' ||
      !enemy.weapon ||
      enemy.hp <= 0 ||
      enemy.empTimer > EMP_FIRE_THRESHOLD ||
      !sim.isEnemyTeam(team, enemy.team) ||
      !fog?.isWorldVisible?.(enemy.x, enemy.z)
    )
      return;
    if (
      enemy.kind === 'unit'
        ? isEnemyUnitConcealedToViewer(enemy, sim, team)
        : isEnemySleeperHiddenToViewer(enemy, sim, team)
    )
      return;
    const patient = lookup(sim, id);
    if (
      !patient ||
      !sim.isAllyTeam(team, patient.team) ||
      !sim.isEnemyTeam(enemy.team, patient.team) ||
      !canAttackLayer(enemy.weapon, patient.flying)
    )
      return;
    const range = sim._getEffectiveRange(enemy.team, enemy.weapon, enemy) + patient.radius;
    const d2 = distanceSquared(enemy, patient);
    if (d2 > range ** 2 || d2 < (enemy.weapon.minRange ?? 0) ** 2) return;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  };
  for (const enemy of sim.units) {
    if (!enemy.morphing && enemy.state !== 'ATTACK_PROP') consider(enemy, enemy._engagedTargetId);
  }
  for (const building of sim.buildings) {
    const lock = defenseLocks.get(building);
    if (lock?.tick === sim.tick) consider(building, lock.id);
  }
  return counts;
}

interface Offer {
  bay: Bay;
  patient: Patient;
  priority: number;
  survival: number;
  fraction: number;
  focus: number;
  travel: number;
  assigned: number;
}

function compareOffers(a: Offer, b: Offer): number {
  return (
    a.priority - b.priority ||
    a.survival - b.survival ||
    a.fraction - b.fraction ||
    b.focus - a.focus ||
    a.travel - b.travel ||
    a.patient.id - b.patient.id ||
    a.bay.rig.id - b.bay.rig.id ||
    a.bay.slot - b.bay.slot
  );
}

/** Bid for first and second beams across all rigs in one pass. Each winning bay consumes
 * exactly one reservation, including a drone still on its way to the patient. */
export function assignPatients(sim: Simulation, flights: Map<SimUnitState, Bay[]>): void {
  const byTeam = new Map<number, Map<number, number>>();
  const offers: Offer[] = [];
  ensureUnitSpatialGrid(sim);
  for (const [rig, bays] of flights) {
    if (rig.empTimer > 0 || (sim.teams[rig.team]?.alloy ?? 0) <= 0) continue;
    let pressure = byTeam.get(rig.team);
    if (!pressure) {
      pressure = pressureIndex(sim, rig.team);
      byTeam.set(rig.team, pressure);
    }
    const consider = (patient: Patient) => {
      const focus = pressure.get(patient.id) ?? 0;
      const standby = patient.hp >= patient.maxHp;
      if ((standby && focus < 3) || !inReach(sim, rig, patient)) return;
      const fraction = patient.hp / patient.maxHp;
      const damage = recentDamage(patient, sim.time);
      const survival = damage > 0 ? patient.hp / damage : Infinity;
      const urgent = !standby && (fraction <= 0.25 || focus >= 3 || survival <= 2);
      const double = !standby && patient.kind === 'unit' && patient.type !== 'logistics';
      for (const bay of bays) {
        const drone = bay.drone;
        if (drone && (drone.id === patient.id || (drone.empTimer ?? 0) > 0)) continue;
        const current = drone?.targetId === patient.id;
        // Routine locks get a 400ms minimum hold and a ten-point margin afterwards.
        // An emergency always outranks routine work, even during the hold.
        const margin = current && !urgent ? ((drone?.lockTime ?? 0) < 0.4 ? 2 : 0.1) : 0;
        const offer: Offer = {
          bay,
          patient,
          priority: standby ? 4 : urgent ? 0 : 2,
          survival: urgent ? survival : Infinity,
          fraction: fraction - margin,
          focus,
          travel: current ? -1 : distanceSquared(drone ?? rig, patient),
          assigned: 0,
        };
        offers.push(offer);
        if (double) offers.push({ ...offer, priority: urgent && (damage > 0 || focus > 0) ? 1 : 3, assigned: 1 });
      }
    };
    // Include a margin for separation steering since the last grid rebuild.
    forEachSpatialUnitInRadius(sim, rig.x, rig.z, LOGISTICS.radius + 2, sim._unitGridCells, consider);
    for (const drone of sim.repairDrones) consider(drone);
    for (const drone of sim.unitRepairDrones) consider(drone);
  }
  offers.sort(compareOffers);
  const reservations = new Map<number, number>();
  for (const { bay, patient, assigned } of offers) {
    if (bay.target || (reservations.get(patient.id) ?? 0) !== assigned) continue;
    bay.target = patient;
    reservations.set(patient.id, assigned + 1);
  }
}
