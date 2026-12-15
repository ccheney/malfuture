/** A heavy drone exists as a combat target only while airborne. The parent bay owns
 * its HP, even when docked. Reservations are derived from active locks each scan. */
import { REPAIR_CONFIG, normalizeFactionId } from '../config.js';
import type { SimRepairDrone, SimUnitState, Simulation } from '../simulation.js';
import { LEVIATHAN_DRONE_SPEED_MULT } from '../strategySystem.js';
import { LOGISTICS } from './logisticsConfig.js';
import {
  assignPatients,
  currentPatient,
  distanceSquared,
  expireDamage,
  inReach,
  type Bay,
  type Patient,
} from './logisticsTriage.js';
import { spendRepairAlloy } from './repairCost.js';

function launch(sim: Simulation, rig: SimUnitState, slot: number): SimRepairDrone {
  const { x, z, yaw, team } = rig;
  const y = rig.y + 0.8;
  // Interpolate lift-off from the corresponding cradle, keeping travel and range independent
  // of faction geometry. Unit meshes face +Z and use a 0.66 world scale.
  const faction = normalizeFactionId(sim._getTeamFactionId(team));
  const bearing = (slot * Math.PI * 2) / 3;
  const port = faction === 'aurelia' ? 0.645 * Math.sin(bearing) : 0;
  const fore = {
    ironbloom: -0.112 + (slot - 1) * 0.371,
    glassbone: 0.163 + (slot - 1) * 0.405,
    chitin: (slot - 1) * 0.472,
    aurelia: 0.645 * Math.cos(bearing),
    rustborn: -0.811 + slot * 0.387,
  }[faction];
  const d: SimRepairDrone = {
    id: sim.nextEntityId++,
    kind: 'repair_drone',
    team,
    depotId: 0,
    ownerUnitId: rig.id,
    slotIndex: slot,
    x,
    y,
    z,
    prevX: x + 0.66 * (fore * Math.sin(yaw) + port * Math.cos(yaw)),
    prevY: y,
    prevZ: z + 0.66 * (fore * Math.cos(yaw) - port * Math.sin(yaw)),
    yaw,
    hp: rig.logisticsSlots![slot],
    maxHp: LOGISTICS.droneHp,
    speed: LOGISTICS.droneSpeed,
    healRate: LOGISTICS.healRate,
    radius: 0.52,
    flying: true,
    hitFlash: 0,
    empTimer: 0,
    phase: 'outbound',
    beamActive: false,
    beamX: x,
    beamY: y,
    beamZ: z,
  };
  sim.repairDrones.push(d);
  sim.repairDroneById.set(d.id, d);
  return d;
}

function removeDrone(sim: Simulation, index: number): void {
  const d = sim.repairDrones[index];
  d.beamActive = false;
  d.targetId = null;
  d.hp = 0;
  d._deadHandled = true;
  sim.repairDroneById.delete(d.id);
  sim.repairDrones.splice(index, 1);
}

export function loseFlight(sim: Simulation, rig: SimUnitState): void {
  let lost = false;
  for (let i = sim.repairDrones.length - 1; i >= 0; i--) {
    const d = sim.repairDrones[i];
    if (d.ownerUnitId !== rig.id) continue;
    if (d.hp > 0) lost = true;
    // Owner loss creates only a visual fall. No per-drone kill, loot or crash damage.
    removeDrone(sim, i);
  }
  rig.logisticsSlots?.fill(0);
  rig.logisticsRebuild = 0;
  if (lost)
    sim._emitAudioEvent({
      kind: 'logistics_down',
      team: rig.team,
      faction: sim._getTeamFactionId(rig.team),
      wx: rig.x,
      wz: rig.z,
    });
}

function prepareBays(rig: SimUnitState, dt: number, funded: boolean): Bay[] {
  const slots = (rig.logisticsSlots ??= Array<number>(LOGISTICS.droneCount).fill(LOGISTICS.droneHp));
  const empty = slots.indexOf(0);
  const cooldown = rig.logisticsCooldown ?? 0;
  rig.logisticsDry = funded ? 0 : Math.min(1, (rig.logisticsDry ?? 0) + dt);
  rig.logisticsCooldown = Math.max(0, cooldown - dt);
  if (empty >= 0 && rig.empTimer <= 0) {
    rig.logisticsRebuild = (rig.logisticsRebuild ?? 0) + Math.max(0, dt - cooldown);
    if (rig.logisticsRebuild + 1e-8 >= LOGISTICS.rebuildSeconds) {
      slots[empty] = LOGISTICS.droneHp;
      rig.logisticsRebuild = 0;
    }
  }
  const bays: Bay[] = [];
  for (let slot = 0; slot < slots.length; slot++) if (slots[slot] > 0) bays.push({ rig, slot });
  return bays;
}

function setTarget(d: SimRepairDrone, target?: Patient): void {
  if (d.targetId !== target?.id) {
    d.beamActive = false;
    d.lockTime = 0;
    d.approachTime = 0;
    d.approachDistance = undefined;
  }
  d.targetId = target?.id;
  d.targetKind = target?.kind;
  d.phase = target ? 'outbound' : 'returning';
}

function fly(sim: Simulation, d: SimRepairDrone, dt: number, x: number, y: number, z: number): void {
  const dx = x - d.x,
    dz = z - d.z;
  const distance = Math.hypot(dx, dz);
  const boosted = sim.strategy?.getLeviathanAura?.(d)?.active;
  const step = LOGISTICS.droneSpeed * dt * (boosted ? LEVIATHAN_DRONE_SPEED_MULT : 1);
  if (distance > 1e-6) {
    const blend = Math.min(1, step / distance);
    d.x += dx * blend;
    d.z += dz * blend;
    d.yaw = Math.atan2(dx, dz);
  }
  d.y += (Math.max(sim.map.getHeightAtWorld(d.x, d.z) + 0.8, y) - d.y) * Math.min(1, dt * 9);
}

function pursue(sim: Simulation, d: SimRepairDrone, target: Patient, side: number, dt: number): void {
  d.lockTime = (d.lockTime ?? 0) + dt;
  const inRange = distanceSquared(d, target) <= LOGISTICS.beamRange ** 2;
  const offset = inRange ? side * (target.radius + 1.25) : 0;
  // Hold separate shoulders. A drone repairing another drone must never chase its altitude upward.
  const y = target.kind === 'unit' ? target.y + 2.6 : sim.map.getHeightAtWorld(target.x, target.z) + 3.2;
  // Two damaged drones can help each other. Do not let a mutual lock drag both out of reach.
  if (inRange && target.kind === 'repair_drone' && target.ownerUnitId != null && target.targetId === d.id)
    fly(sim, d, dt, d.x, y, d.z);
  else fly(sim, d, dt, target.x + offset, y, target.z + Math.abs(offset) * 0.35);
  const dist = Math.sqrt(distanceSquared(d, target));
  if (dist <= LOGISTICS.beamRange) {
    d.phase = 'repairing';
    d.yaw = Math.atan2(target.x - d.x, target.z - d.z);
    d.approachTime = 0;
  } else {
    d.phase = 'outbound';
    d.approachTime = dist < (d.approachDistance ?? Infinity) - 0.01 ? 0 : (d.approachTime ?? 0) + dt;
    if (d.approachTime >= 0.6) setTarget(d);
  }
  d.approachDistance = dist;
}

function transfer(
  sim: Simulation,
  d: SimRepairDrone,
  target: Patient,
  rate: number,
  side: number,
  dt: number
): boolean {
  const want = Math.min(rate * dt, target.maxHp - target.hp);
  const paid = spendRepairAlloy(sim, d.team, want, REPAIR_CONFIG.fieldAlloyPerHp, dt);
  if (paid <= 0) return false;
  target.hp = Math.min(target.maxHp, target.hp + paid);
  if (!d.beamActive)
    sim._emitAudioEvent({
      kind: 'logistics_lock',
      team: d.team,
      faction: sim._getTeamFactionId(d.team),
      wx: d.x,
      wz: d.z,
    });
  d.beamX = target.x + target.radius * side * 0.47;
  d.beamY = target.y + (target.kind === 'unit' ? (target.flying ? 0.15 : 0.55) : 0);
  d.beamZ = target.z;
  d.healRate = rate;
  return true;
}

export function updateLogistics(sim: Simulation, dt: number): void {
  let flights: Map<SimUnitState, Bay[]> | undefined;
  for (const rig of sim.units) {
    expireDamage(rig, sim.time);
    if (rig.type !== 'logistics' || rig.hp <= 0 || rig._deadHandled || rig.isDecoy || rig.garrisonedIn != null)
      continue;
    (flights ??= new Map()).set(rig, prepareBays(rig, dt, sim.teams[rig.team].alloy > 0));
  }
  for (let i = sim.repairDrones.length - 1; i >= 0; i--) {
    const d = sim.repairDrones[i];
    expireDamage(d, sim.time);
    if (d.ownerUnitId == null) continue;
    const owner = sim.unitById.get(d.ownerUnitId);
    const bay = owner && flights?.get(owner)?.find((b) => b.slot === d.slotIndex);
    if (!bay || d.hp <= 0 || d.team !== owner.team) {
      removeDrone(sim, i);
      continue;
    }
    bay.drone = d;
  }
  for (const d of sim.unitRepairDrones) expireDamage(d, sim.time);
  if (!flights) return;
  const scan = sim.tick % 2 === 0;
  if (scan) {
    // The normal fog step only refreshes the local player (or every team for spectators).
    // Guest commanders and opposing AA also need live vision when no AI is thinking.
    if (sim.localTeam >= 0) {
      for (let team = 0; team < sim.teams.length; team++) {
        if (team !== sim.localTeam && !sim.teams[team].defeated) sim.updateTeamFog(team);
      }
    }
    assignPatients(sim, flights);
  }

  const perches = new Set<number>();
  const ready: { d: SimRepairDrone; target: Patient; side: number }[] = [];
  for (const [rig, bays] of flights)
    for (const bay of bays) {
      let d = bay.drone;
      if (!d && !bay.target) continue;
      d ??= launch(sim, rig, bay.slot);
      const dry = rig.logisticsDry ?? 0;
      if (rig.empTimer > 0 || (d.empTimer ?? 0) > 0 || (dry > 0 && dry < 1)) {
        d.beamActive = false;
        setTarget(d);
        continue;
      }
      const target = scan ? bay.target : currentPatient(sim, rig, d);
      setTarget(d, target);
      if (!target) continue;
      const side = perches.has(target.id) ? 1 : -1;
      perches.add(target.id);
      pursue(sim, d, target, side, dt);
      if (d.phase === 'repairing') ready.push({ d, target, side });
      else d.beamActive = false;
    }

  // Movement is complete before any transfer. A drone in flight to a patient or blocked
  // by EMP cannot consume its first-beam rate, and displaced patients are checked again.
  const served = new Map<number, number>();
  for (const { d, target, side } of ready) {
    const n = served.get(target.id) ?? 0;
    const rate = n === 0 ? LOGISTICS.healRate : LOGISTICS.secondHealRate;
    const rig = sim.unitById.get(d.ownerUnitId!)!;
    d.beamActive =
      n < 2 &&
      inReach(sim, rig, target) &&
      distanceSquared(d, target) <= LOGISTICS.beamRange ** 2 &&
      transfer(sim, d, target, rate, side, dt);
    if (d.beamActive) served.set(target.id, n + 1);
  }
  // A second beam can finish a patient while the first is still lit.
  for (const { d, target } of ready) if (target.hp >= target.maxHp) d.beamActive = false;
  for (let i = sim.repairDrones.length - 1; i >= 0; i--) {
    const d = sim.repairDrones[i];
    if (d.ownerUnitId == null) continue;
    const rig = sim.unitById.get(d.ownerUnitId)!;
    rig.logisticsSlots![d.slotIndex!] = d.hp;
    if (d.phase !== 'returning' || rig.empTimer > 0 || (d.empTimer ?? 0) > 0) continue;
    const dry = rig.logisticsDry ?? 0;
    if (dry > 0 && dry < 1) continue;
    if (d.hp < d.maxHp && perches.has(d.id)) continue;
    fly(sim, d, dt, rig.x, rig.y + 0.9, rig.z);
    if (distanceSquared(d, rig) <= 1) removeDrone(sim, i);
  }
}
