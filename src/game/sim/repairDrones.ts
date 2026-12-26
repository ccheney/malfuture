/**
 * Self-repair micro-drone swarms and Repair Depot automated drone dispatch/combat.
 */

import { TILE_SIZE, clamp, lerp, SeededRNG } from '../../engine/math.js';
import { REPAIR_CONFIG, BUILDINGS, UNITS, getUnitSelfRepairDroneCount } from '../config.js';
import type {
  InfluenceSource,
  SimBuildingState,
  SimRepairDrone,
  SimTarget,
  SimUnitRepairDrone,
  SimUnitState,
  Simulation,
} from '../simulation.js';
import type { AttackerLike } from './combatDamage.js';
import { recordKillCredit } from './simHelpers.js';
import { spendRepairAlloy } from './repairCost.js';
import { LOGISTICS } from './logisticsConfig.js';
import { canTargetHeavyDrone, noteHullDamage } from './logisticsTriage.js';

function refreshSwarmTargetPos(
  sim: Simulation,
  s: Simulation['activeSwarms'][number]
): { tgt: SimTarget | null; prop: ReturnType<Simulation['_propById']['get']> | null } {
  let tgt = s.targetId != null ? sim.findEntityById(s.targetId) : null;
  if (tgt && !canTargetHeavyDrone(sim, s.team, tgt)) {
    tgt = null;
    s.targetId = null;
  }
  const prop = s.targetPropId != null ? sim._propById.get(s.targetPropId) : null;
  if (tgt && tgt.hp > 0) {
    s.targetX = tgt.x;
    s.targetY = (tgt.y ?? sim.map.getHeightAtWorld(tgt.x, tgt.z)) + (tgt.flying ? 0.2 : 0.9);
    s.targetZ = tgt.z;
  } else if (prop && prop.state === 'intact') {
    s.targetX = prop.x;
    s.targetY = (prop.y ?? 0) + 1.0;
    s.targetZ = prop.z;
  }
  return { tgt, prop };
}

function applyDroneDamage<T extends { hp: number; hitFlash: number }>(
  drone: T,
  amount: number,
  onKill: () => void
): void {
  if (!drone || drone.hp <= 0 || amount <= 0) return;
  drone.hp -= amount;
  drone.hitFlash = 1.0;
  if (drone.hp <= 0) {
    drone.hp = 0;
    onKill();
  }
}

function steerRepairDroneToward(
  sim: Simulation,
  d: SimRepairDrone,
  dx: number,
  dz: number,
  dist: number,
  empSpeedMult: number,
  dt: number,
  refGroundY: number,
  hoverHeight: number
): void {
  const step = Math.min(dist, (d.speed || 18) * empSpeedMult * dt);
  if (dist > 0.001) {
    d.x += (dx / dist) * step;
    d.z += (dz / dist) * step;
    d.yaw = Math.atan2(dx, dz);
  }
  const gY = sim.map.getHeightAtWorld(d.x, d.z);
  const desiredY = Math.max(gY, refGroundY) + hoverHeight;
  d.y = lerp(d.y, desiredY, clamp(dt * 8.0, 0, 1));
}

export function isUnitInCombatForSelfRepair(u: SimUnitState): boolean {
  return (
    u.state === 'ATTACKING' || u.state === 'ATTACK_PROP' || u.state === 'ATTACK_MOVE' || (u.firingRevealTimer ?? 0) > 0
  );
}

function pickMicroDronePerch(sim: Simulation, u: SimUnitState, drone: SimUnitRepairDrone): void {
  const unitRadius = Math.max(0.42, u.radius || 0.7);
  const slotFrac = (drone.slotIndex + 0.5) / Math.max(1, drone.slotCount);
  // Wide angular wander around the vehicle silhouette + erratic radial & vertical jitter
  const ang = drone.orbitSeed * Math.PI * 2 + slotFrac * Math.PI * 2 + (sim.rng.next() - 0.5) * Math.PI * 1.45;
  const perchR = unitRadius * (0.76 + sim.rng.next() * 0.44);
  const baseHoverY = (u.flying ? 0.42 : 0.62) + unitRadius * 0.24;
  drone.targetOffX = Math.cos(ang) * perchR;
  drone.targetOffZ = Math.sin(ang) * perchR;
  drone.targetOffY = baseHoverY + (sim.rng.next() - 0.35) * 0.38;

  // Target specific surface armor / wheel-well / turret patch on the unit's hull
  const weldAng = ang + (sim.rng.next() - 0.5) * 0.7;
  const weldR = unitRadius * (0.28 + sim.rng.next() * 0.36);
  drone.weldOffX = Math.cos(weldAng) * weldR;
  drone.weldOffZ = Math.sin(weldAng) * weldR;
  drone.weldOffY = (u.flying ? 0.08 : 0.22) + sim.rng.next() * Math.max(0.24, unitRadius * 0.36);
}

export const repairDronesMethods = {
  _updateActiveSwarms(this: Simulation, dt: number): void {
    if (!this.activeSwarms || this.activeSwarms.length === 0) return;
    for (let i = this.activeSwarms.length - 1; i >= 0; i--) {
      const s = this.activeSwarms[i];
      if (!s) {
        this.activeSwarms.splice(i, 1);
        continue;
      }
      s.prevX = s.x;
      s.prevY = s.y;
      s.prevZ = s.z;
      s.timer += dt;
      s.sparkTimer = Math.max(0, (s.sparkTimer || 0) - dt);

      const launcher = s.launcherId != null ? this.findEntityById(s.launcherId) : null;

      if (s.phase === 'outbound') {
        refreshSwarmTargetPos(this, s);

        const dx = s.targetX - s.x;
        const dz = s.targetZ - s.z;
        const dist = Math.hypot(dx, dz);
        const step = Math.min(dist, (s.speed || 20) * dt);
        if (dist > 0.001) {
          s.x += (dx / dist) * step;
          s.z += (dz / dist) * step;
        }
        const totalDist = Math.max(1.0, Math.hypot(s.targetX - (s.launchX ?? s.x), s.targetZ - (s.launchZ ?? s.z)));
        const frac = clamp(1.0 - dist / totalDist, 0, 1);
        const groundY = this.map.getHeightAtWorld(s.x, s.z);
        const arcLift = Math.sin(frac * Math.PI) * 2.6 + 1.4;
        s.y = Math.max(groundY + 1.2, lerp(s.launchY ?? groundY + 1.8, s.targetY ?? groundY + 0.9, frac) + arcLift);

        if (dist <= 1.6 || s.timer > 6.0) {
          s.phase = 'attacking';
          s.timer = 0;
          s.dmgApplied = 0;
          s.lostSoFar = 0;
          const lossMin = s.lossMin ?? 0.22;
          const lossMax = s.lossMax ?? 0.35;
          const lossFrac = lossMin + this.rng.next() * Math.max(0, lossMax - lossMin);
          s.targetLost = Math.max(1, Math.min(s.maxCount - 1, Math.round(s.maxCount * lossFrac)));
        }
        continue;
      }

      if (s.phase === 'attacking') {
        const { tgt, prop } = refreshSwarmTargetPos(this, s);

        const orbitAng = s.timer * 10.5 + (s.weaveSeed || 0);
        s.x = s.targetX + Math.cos(orbitAng) * 0.65;
        s.z = s.targetZ + Math.sin(orbitAng) * 0.65;
        s.y = (s.targetY ?? 0.9) + 0.9 + Math.sin(s.timer * 22.0 + (s.weaveSeed || 0)) * 0.3;

        const dur = s.attackDuration || 0.65;
        const frac = clamp(s.timer / dur, 0, 1);
        const wantedDmg = (s.totalDmg ?? 0) * frac;
        const stepDmg = wantedDmg - (s.dmgApplied || 0);
        if (stepDmg > 0) {
          s.dmgApplied = wantedDmg;
          const attackerRef: AttackerLike =
            launcher && launcher.hp > 0 ? launcher : { team: s.team, kind: s.launcherIsBuilding ? 'building' : 'unit' };
          if (tgt && tgt.hp > 0) {
            this._applyWeaponDamage(tgt, stepDmg, s, attackerRef);
            if ((s.splash || 0) > 0) {
              this._applySplash(s.targetX, s.targetZ, s.splash!, stepDmg * 0.35, attackerRef, tgt.id, s);
            }
          } else if (prop && prop.state === 'intact') {
            this.damageProp(prop, stepDmg * (s.bonusVsBuilding || 1.0), attackerRef, 'swarm');
          } else if ((s.splash || 0) > 0) {
            this._applySplash(s.targetX, s.targetZ, s.splash!, stepDmg * 0.55, attackerRef, null, s);
          }
        }

        // Progressive partial attrition (only 22%–35% of sortie lost in crisp micro-sparks)
        const wantedLost = Math.floor((s.targetLost || 0) * frac);
        if (wantedLost > (s.lostSoFar || 0)) {
          s.lostSoFar = wantedLost;
          s.count = Math.max(1, s.maxCount - s.lostSoFar);
          if (s.sparkTimer <= 0) {
            s.sparkTimer = 0.11;
            // A cosmetic sample must never advance the stream used by the next sortie.
            const sparks = new SeededRNG(this.seed ^ Math.imul(s.id, 0x9e3779b1) ^ wantedLost);
            this.pushEffect({
              type: 'impact',
              blastProfile: 'cyber_droid',
              x: s.x + (sparks.next() - 0.5) * 0.9,
              y: s.y,
              z: s.z + (sparks.next() - 0.5) * 0.9,
              radius: 0.65,
              life: 0.22,
              maxLife: 0.22,
            });
          }
        }

        if (s.timer >= dur) {
          s.count = Math.max(1, s.maxCount - (s.targetLost || 0));
          s.phase = 'returning';
          s.timer = 0;
        }
        continue;
      }

      // phase === 'returning': surviving 65–78% fly back to parent launcher & redock!
      const isLauncherUnitOrBld =
        launcher && (launcher.kind === 'unit' || launcher.kind === 'building') ? launcher : null;
      if (!isLauncherUnitOrBld || isLauncherUnitOrBld.hp <= 0 || isLauncherUnitOrBld._deadHandled) {
        this.pushEffect({
          type: 'emp_zap',
          blastProfile: 'emp_plasma',
          x: s.x,
          y: s.y,
          z: s.z,
          radius: 1.5,
          life: 0.4,
          maxLife: 0.4,
        });
        this.activeSwarms.splice(i, 1);
        continue;
      }

      const dockY =
        (isLauncherUnitOrBld.y ?? this.map.getHeightAtWorld(isLauncherUnitOrBld.x, isLauncherUnitOrBld.z)) +
        (isLauncherUnitOrBld.kind === 'building' ? 2.4 : 1.1);
      const dx = isLauncherUnitOrBld.x - s.x;
      const dz = isLauncherUnitOrBld.z - s.z;
      const dist = Math.hypot(dx, dz);
      const retSpeed = (s.speed || 20) * 1.15;
      const step = Math.min(dist, retSpeed * dt);
      if (dist > 0.001) {
        s.x += (dx / dist) * step;
        s.z += (dz / dist) * step;
      }
      const groundY = this.map.getHeightAtWorld(s.x, s.z);
      const desiredY = Math.max(groundY + 1.1, dockY + Math.min(2.2, dist * 0.18));
      s.y = lerp(s.y, desiredY, clamp(dt * 8.0, 0, 1));

      if (dist < 1.6 || s.timer > 8.0) {
        isLauncherUnitOrBld.droneDeployed = Math.max(0, (isLauncherUnitOrBld.droneDeployed || 0) - s.maxCount);
        const cap = Math.max(0, (isLauncherUnitOrBld.droneMax || 120) - isLauncherUnitOrBld.droneDeployed);
        isLauncherUnitOrBld.droneReserve = Math.min(cap, (isLauncherUnitOrBld.droneReserve || 0) + s.count);
        this._emitAudioEvent({
          kind: 'drone_return',
          faction: this._getTeamFactionId(isLauncherUnitOrBld.team),
          wx: isLauncherUnitOrBld.x,
          wz: isLauncherUnitOrBld.z,
        });
        this.activeSwarms.splice(i, 1);
      }
    }
  },

  _consumeRepairAlloy(this: Simulation, team: number, hpToHeal: number, alloyPerHp: number, dt: number): number {
    return spendRepairAlloy(this, team, hpToHeal, alloyPerHp, dt);
  },

  _getDepotInfluenceSources(this: Simulation, depot: SimBuildingState): InfluenceSource[] {
    if (!depot) return [];
    const curVer = this._influenceVersion || 0;
    if (depot._infSources && depot._infVer === curVer && this.tick - (depot._infTick || -999) < 20) {
      return depot._infSources;
    }
    const all = this.getInfluenceSources(depot.team);
    const seedRadius = Math.max(depot.w || 2, depot.h || 2) * TILE_SIZE * 0.5;
    const visited = new Uint8Array(all.length);
    const queue: InfluenceSource[] = [];
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      if (Math.hypot(s.x - depot.x, s.z - depot.z) <= s.radiusWorld + seedRadius + 1.0) {
        visited[i] = 1;
        queue.push(s);
      }
    }
    const connected: InfluenceSource[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      connected.push(cur);
      for (let i = 0; i < all.length; i++) {
        if (visited[i]) continue;
        const cand = all[i];
        if (Math.hypot(cand.x - cur.x, cand.z - cur.z) <= cur.radiusWorld + cand.radiusWorld + 2.0) {
          visited[i] = 1;
          queue.push(cand);
        }
      }
    }
    depot._infSources = connected;
    depot._infTick = this.tick;
    depot._infVer = curVer;
    return connected;
  },

  isEntityInDepotInfluence(
    this: Simulation,
    depot: SimBuildingState,
    entity: SimUnitState | SimBuildingState | SimTarget
  ): boolean {
    if (!depot || !entity) return false;
    const healR = BUILDINGS.repairbay?.healRadius || 28.0;
    if (Math.hypot(entity.x - depot.x, entity.z - depot.z) <= healR) return true;
    const pad =
      entity.kind === 'building' ? Math.max(entity.w || 1, entity.h || 1) * TILE_SIZE * 0.5 : entity.radius || 0.6;
    const sources = this._getDepotInfluenceSources(depot);
    for (let i = 0; i < sources.length; i++) {
      const src = sources[i];
      if (Math.hypot(entity.x - src.x, entity.z - src.z) <= src.radiusWorld + pad) {
        return true;
      }
    }
    return false;
  },

  _findRepairDroneTarget(
    this: Simulation,
    depot: SimBuildingState,
    nearEntity: { x: number; z: number } | null = null
  ): SimUnitState | SimBuildingState | null {
    if (!depot) return null;
    const counts = this._repairDroneTargetCounts;
    counts.clear();
    for (let i = 0; i < this.repairDrones.length; i++) {
      const rd = this.repairDrones[i];
      if (!rd || rd.ownerUnitId != null || rd.hp <= 0 || rd.phase === 'returning' || rd.targetId == null) continue;
      counts.set(rd.targetId, (counts.get(rd.targetId) || 0) + 1);
    }

    const refX = nearEntity ? nearEntity.x : depot.x;
    const refZ = nearEntity ? nearEntity.z : depot.z;
    const maxDist = nearEntity ? 35.0 : Infinity;

    let bestUnserved: SimUnitState | SimBuildingState | null = null;
    let bestUnservedScore = Infinity;
    let bestSecond: SimUnitState | SimBuildingState | null = null;
    let bestSecondScore = Infinity;

    const consider = (ent: SimUnitState | SimBuildingState): void => {
      if (!ent || ent.hp <= 0 || ent.hp >= ent.maxHp) return;
      if (!this.isAllyTeam(depot.team, ent.team)) return;
      if (ent.kind === 'building' && (ent.buildProgress ?? 1.0) < 1.0) return;
      const dist = Math.hypot(ent.x - refX, ent.z - refZ);
      if (dist > maxDist) return;
      if (!this.isEntityInDepotInfluence(depot, ent)) return;

      const assigned = counts.get(ent.id) || 0;
      const hpFrac = ent.hp / Math.max(1, ent.maxHp);
      if (assigned >= 2) return;
      if (assigned === 1 && hpFrac >= 0.75) return;

      const kindBias = ent.kind === 'unit' ? (ent.category === 'vehicle' ? -6.0 : -2.0) : -3.5;
      const score = dist * 0.6 + hpFrac * 24.0 + kindBias;
      if (assigned === 0) {
        if (score < bestUnservedScore) {
          bestUnservedScore = score;
          bestUnserved = ent;
        }
      } else if (score < bestSecondScore) {
        bestSecondScore = score;
        bestSecond = ent;
      }
    };

    for (let i = 0; i < this.units.length; i++) consider(this.units[i]);
    for (let i = 0; i < this.buildings.length; i++) consider(this.buildings[i]);
    return bestUnserved || bestSecond;
  },

  damageRepairDrone(
    this: Simulation,
    drone: SimRepairDrone,
    amount: number,
    attacker: AttackerLike | null = null,
    bypassArmor = false
  ): void {
    if (drone.hp <= 0 || amount <= 0) return;
    const owner = drone.ownerUnitId != null ? this.unitById.get(drone.ownerUnitId) : undefined;
    if (!bypassArmor) {
      if (drone.ownerUnitId != null) amount *= 1 - LOGISTICS.armorReduction;
      amount /= this.strategy?.getLeviathanAura?.(drone)?.armorMult ?? 1;
    }
    applyDroneDamage(drone, amount, () => this.killRepairDrone(drone, attacker));
    noteHullDamage(this, drone, amount);
    if (owner && owner.logisticsSlots && drone.slotIndex != null) {
      owner.logisticsSlots[drone.slotIndex] = drone.hp;
      owner.logisticsCooldown = LOGISTICS.quietSeconds;
    }
  },

  killRepairDrone(this: Simulation, drone: SimRepairDrone, attacker: AttackerLike | null = null): void {
    if (!drone || drone._deadHandled) return;
    drone._deadHandled = true;
    drone.hp = 0;
    drone.beamActive = false;
    if (drone.ownerUnitId != null && drone.slotIndex != null) {
      const rig = this.unitById.get(drone.ownerUnitId);
      if (rig?.logisticsSlots) {
        rig.logisticsSlots[drone.slotIndex] = 0;
        rig.logisticsCooldown = LOGISTICS.quietSeconds;
      }
    }
    const candDepot = this.buildingById.get(drone.depotId);
    const depot = candDepot && candDepot.hp > 0 ? candDepot : undefined;
    if (depot) {
      // Do NOT refund droneReserve on destruction so the depot must slowly regenerate lost drones
      depot.droneDeployed = Math.max(0, (depot.droneDeployed || 0) - 1);
    }
    this.pushEffect({
      type: 'impact',
      blastProfile: 'cyber_droid',
      x: drone.x,
      y: drone.y,
      z: drone.z,
      radius: 1.0,
      life: 0.35,
      maxLife: 0.35,
    });
    recordKillCredit(this, attacker, drone.team);
  },

  _updateRepairDrones(this: Simulation, dt: number): void {
    if (!this.repairDrones || this.repairDrones.length === 0) return;
    const def = BUILDINGS.repairbay || {};

    for (let i = this.repairDrones.length - 1; i >= 0; i--) {
      const d = this.repairDrones[i];
      if (!d || d.hp <= 0 || d._deadHandled) {
        if (d) this.repairDroneById.delete(d.id);
        this.repairDrones.splice(i, 1);
        continue;
      }
      if (d.ownerUnitId != null) continue;
      const candDepot = this.buildingById.get(d.depotId);
      const depot = candDepot && candDepot.hp > 0 && candDepot.type === 'repairbay' ? candDepot : undefined;
      if (!depot) {
        this.killRepairDrone(d, null);
        this.repairDroneById.delete(d.id);
        this.repairDrones.splice(i, 1);
        continue;
      }

      const ts = this.teams[d.team];
      const depotOnline = !depot.poweredOff && !ts?.lowPower && (depot.empTimer || 0) <= 1.5;
      const canFund = (ts?.alloy ?? 0) > 0.01;
      if (!depotOnline || !canFund) {
        d.phase = 'returning';
        d.beamActive = false;
      }

      d.sparkTimer = Math.max(0, (d.sparkTimer || 0) - dt);
      const empSpeedMult = (d.empTimer || 0) > 0 ? 0.35 : 1.0;

      if (d.phase !== 'returning') {
        const rawTgt = d.targetId != null ? this.findEntityById(d.targetId) : null;
        let tgt: SimUnitState | SimBuildingState | null =
          rawTgt && (rawTgt.kind === 'unit' || rawTgt.kind === 'building') ? rawTgt : null;
        const tgtValid =
          tgt !== null &&
          tgt.hp > 0 &&
          tgt.hp < tgt.maxHp &&
          this.isAllyTeam(d.team, tgt.team) &&
          (tgt.kind !== 'building' || (tgt.buildProgress ?? 1.0) >= 1.0) &&
          this.isEntityInDepotInfluence(depot, tgt);

        if (!tgtValid) {
          const nextTgt = this._findRepairDroneTarget(depot, { x: d.x, z: d.z });
          if (nextTgt) {
            tgt = nextTgt;
            d.targetId = nextTgt.id;
            d.targetKind = nextTgt.kind;
            d.phase = 'outbound';
          } else {
            d.phase = 'returning';
            d.beamActive = false;
            tgt = null;
          }
        }

        if (tgt) {
          const baseDesiredR =
            tgt.kind === 'building'
              ? Math.max(tgt.w || 1, tgt.h || 1) * TILE_SIZE * 0.45 + 0.9
              : (tgt.radius || 0.7) + 0.9;
          const dx = tgt.x - d.x;
          const dz = tgt.z - d.z;
          const dist = Math.hypot(dx, dz);
          const hoverH = d.hoverHeight || def.droneHoverHeight || 2.4;
          const tgtGround = tgt.y ?? this.map.getHeightAtWorld(tgt.x, tgt.z);

          if (dist <= baseDesiredR + 1.6) {
            d.phase = 'repairing';
            d.orbitPhase = (d.orbitPhase || 0) + dt * 2.1;
            const ox = tgt.x + Math.cos(d.orbitPhase) * baseDesiredR;
            const oz = tgt.z + Math.sin(d.orbitPhase) * baseDesiredR;
            const stepMax = (d.speed || 18) * empSpeedMult * dt;
            const odx = ox - d.x;
            const odz = oz - d.z;
            const odist = Math.hypot(odx, odz);
            if (odist > 0.001) {
              const s = Math.min(odist, stepMax);
              d.x += (odx / odist) * s;
              d.z += (odz / odist) * s;
              d.yaw = Math.atan2(tgt.x - d.x, tgt.z - d.z);
            }
            const desiredY = tgtGround + hoverH + Math.sin(d.orbitPhase * 1.7) * 0.16;
            d.y = lerp(d.y, desiredY, clamp(dt * 8.0, 0, 1));

            if ((d.empTimer || 0) <= 1.5) {
              const wonder = tgt.kind === 'building' && tgt.type === 'wonder';
              const healRate = (d.healRate || def.healRate || 26) * (wonder ? REPAIR_CONFIG.wonderDroneMult : 1);
              const wantHeal = Math.min(tgt.maxHp - tgt.hp, healRate * dt);
              const healed = this._consumeRepairAlloy(
                d.team,
                wantHeal,
                wonder ? REPAIR_CONFIG.wonderAlloyPerHp : REPAIR_CONFIG.depotAlloyPerHp,
                dt
              );
              if (healed > 0) {
                tgt.hp = Math.min(tgt.maxHp, tgt.hp + healed);
                d.beamActive = true;
                d.beamX = tgt.x;
                d.beamY = tgtGround + (tgt.kind === 'building' ? 1.15 : 0.65);
                d.beamZ = tgt.z;
                if (d.sparkTimer <= 0) {
                  d.sparkTimer = 0.32;
                  this.pushEffect({
                    type: 'repair_spark',
                    x: d.x,
                    y: d.y,
                    z: d.z,
                    tx: d.beamX,
                    ty: d.beamY,
                    tz: d.beamZ,
                    life: 0.28,
                    maxLife: 0.28,
                  });
                }
              } else {
                d.beamActive = false;
                d.phase = 'returning';
              }
            } else {
              d.beamActive = false;
            }
          } else {
            d.phase = 'outbound';
            d.beamActive = false;
            steerRepairDroneToward(this, d, dx, dz, dist, empSpeedMult, dt, tgtGround, hoverH);
          }
          continue;
        }
      }

      // phase === 'returning': return to parent Repair Depot & redock (+1 reserve)
      d.beamActive = false;
      const dx = depot.x - d.x;
      const dz = depot.z - d.z;
      const dist = Math.hypot(dx, dz);
      steerRepairDroneToward(
        this,
        d,
        dx,
        dz,
        dist,
        empSpeedMult,
        dt,
        depot.y,
        d.hoverHeight || def.droneHoverHeight || 2.4
      );

      if (dist < 1.5) {
        depot.droneDeployed = Math.max(0, (depot.droneDeployed || 0) - 1);
        const cap = Math.max(0, (depot.droneMax || 6) - depot.droneDeployed);
        depot.droneReserve = Math.min(cap, (depot.droneReserve || 0) + 1);
        this.repairDroneById.delete(d.id);
        this.repairDrones.splice(i, 1);
      }
    }
  },

  _ensureUnitRepairDronesDeployed(this: Simulation, unit: SimUnitState): void {
    if (!unit || unit.hp <= 0 || unit.category !== 'vehicle' || unit.type === 'logistics') return;
    if (unit.selfRepairDronesMax === undefined) {
      const def = UNITS[unit.type];
      unit.selfRepairDronesMax = getUnitSelfRepairDroneCount(def);
      if (unit.selfRepairDrones === undefined) {
        unit.selfRepairDrones = unit.selfRepairDronesMax;
      }
    }
    const desiredCount = Math.max(0, Math.min(unit.selfRepairDrones ?? 0, unit.selfRepairDronesMax ?? 0));
    if (desiredCount <= 0) return;
    const knownCount = unit._activeMicroDrones ?? 0;
    if (knownCount >= desiredCount && !unit._microDronesReturning) {
      return;
    }

    let existingSlotMask = 0;
    if (knownCount > 0) {
      for (let i = 0; i < this.unitRepairDrones.length; i++) {
        const dr = this.unitRepairDrones[i];
        if (!dr || dr.hp <= 0 || dr.ownerUnitId !== unit.id) continue;
        dr.slotCount = desiredCount;
        if (dr.phase === 'returning') {
          dr.phase = 'darting';
          dr.phaseTimer = 0.45 + this.rng.next() * 0.45;
          pickMicroDronePerch(this, unit, dr);
        }
        existingSlotMask |= 1 << dr.slotIndex;
      }
    }
    unit._microDronesReturning = false;

    const baseY = (unit.y ?? this.map.getHeightAtWorld(unit.x, unit.z)) + (unit.flying ? 0.3 : 0.48);
    let activeCount = 0;
    for (let m = existingSlotMask; m !== 0; m &= m - 1) activeCount++;
    for (let slot = 0; slot < desiredCount; slot++) {
      if (activeCount >= desiredCount) break;
      if ((existingSlotMask & (1 << slot)) !== 0) continue;
      const microHp = REPAIR_CONFIG.unitMicroDroneHp || 22;
      const drone: SimUnitRepairDrone = {
        id: this.nextEntityId++,
        kind: 'unit_repair_drone',
        team: unit.team,
        ownerUnitId: unit.id,
        slotIndex: slot,
        slotCount: desiredCount,
        x: unit.x,
        y: baseY,
        z: unit.z,
        prevX: unit.x,
        prevY: baseY,
        prevZ: unit.z,
        yaw: unit.yaw + ((slot + 0.5) / desiredCount) * Math.PI * 2,
        hp: microHp,
        maxHp: microHp,
        radius: REPAIR_CONFIG.unitMicroDroneRadius || 0.22,
        flying: true,
        hitFlash: 0,
        empTimer: 0,
        phase: 'deploying',
        phaseTimer: 0.15 + (slot % 4) * 0.12 + this.rng.next() * 0.15,
        orbitSeed: this.rng.next(),
        targetOffX: 0,
        targetOffY: 0.6,
        targetOffZ: 0,
        weldOffX: 0,
        weldOffY: 0.3,
        weldOffZ: 0,
        beamActive: false,
        beamX: unit.x,
        beamY: baseY,
        beamZ: unit.z,
      };
      pickMicroDronePerch(this, unit, drone);
      this.unitRepairDrones.push(drone);
      this.unitRepairDroneById.set(drone.id, drone);
      unit._activeMicroDrones = (unit._activeMicroDrones || 0) + 1;
      existingSlotMask |= 1 << slot;
      activeCount++;
    }
  },

  damageUnitRepairDrone(
    this: Simulation,
    drone: SimUnitRepairDrone,
    amount: number,
    attacker: AttackerLike | null = null,
    bypassArmor = false
  ): void {
    if (!bypassArmor) amount /= this.strategy?.getLeviathanAura?.(drone)?.armorMult ?? 1;
    applyDroneDamage(drone, amount, () => this.killUnitRepairDrone(drone, attacker));
    noteHullDamage(this, drone, amount);
  },

  killUnitRepairDrone(this: Simulation, drone: SimUnitRepairDrone, _attacker: AttackerLike | null = null): void {
    if (!drone || drone._deadHandled) return;
    drone._deadHandled = true;
    drone.hp = 0;
    drone.beamActive = false;

    const owner = this.unitById.get(drone.ownerUnitId);
    if (owner) {
      owner.selfRepairDrones = Math.max(0, (owner.selfRepairDrones ?? 1) - 1);
      owner._activeMicroDrones = Math.max(0, (owner._activeMicroDrones ?? 1) - 1);
      owner._microDronesReturning = true;
      if (owner.selfRepairDrones <= 0) {
        owner.selfRepairActive = false;
      }
    }

    this.pushEffect({
      type: 'impact',
      blastProfile: 'cyber_droid',
      x: drone.x,
      y: drone.y,
      z: drone.z,
      radius: 0.44,
      life: 0.22,
      maxLife: 0.22,
    });
  },

  _clearUnitRepairDronesForOwner(this: Simulation, unitId: number, fizzle = true): void {
    const owner = this.unitById.get(unitId);
    if (owner) {
      owner._activeMicroDrones = 0;
      owner._microDronesReturning = false;
    }
    if (!this.unitRepairDrones || this.unitRepairDrones.length === 0) return;
    for (let i = this.unitRepairDrones.length - 1; i >= 0; i--) {
      const dr = this.unitRepairDrones[i];
      if (!dr || dr.ownerUnitId !== unitId) continue;
      if (fizzle && !dr._deadHandled) {
        this.pushEffect({
          type: 'impact',
          blastProfile: 'cyber_droid',
          x: dr.x,
          y: dr.y,
          z: dr.z,
          radius: 0.42,
          life: 0.22,
          maxLife: 0.22,
        });
      }
      this.unitRepairDroneById.delete(dr.id);
      this.unitRepairDrones.splice(i, 1);
    }
  },

  _updateUnitRepairDrones(this: Simulation, dt: number): void {
    if (!this.unitRepairDrones || this.unitRepairDrones.length === 0) return;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u && u.hp > 0 && !u._deadHandled) {
        u.selfRepairActive = false;
      }
    }

    const retSpeed = REPAIR_CONFIG.unitMicroDroneReturnSpeed || 4.5;

    for (let i = this.unitRepairDrones.length - 1; i >= 0; i--) {
      const d = this.unitRepairDrones[i];
      if (!d || d.hp <= 0 || d._deadHandled) {
        if (d) {
          if (!d._deadHandled) {
            const o = this.unitById.get(d.ownerUnitId);
            if (o) o._activeMicroDrones = Math.max(0, (o._activeMicroDrones ?? 1) - 1);
          }
          this.unitRepairDroneById.delete(d.id);
        }
        this.unitRepairDrones.splice(i, 1);
        continue;
      }
      const rawOwner = this.unitById.get(d.ownerUnitId);
      const owner = rawOwner && rawOwner.hp > 0 && !rawOwner._deadHandled ? rawOwner : null;
      if (!owner) {
        this.pushEffect({
          type: 'impact',
          blastProfile: 'cyber_droid',
          x: d.x,
          y: d.y,
          z: d.z,
          radius: 0.42,
          life: 0.2,
          maxLife: 0.2,
        });
        this.unitRepairDroneById.delete(d.id);
        this.unitRepairDrones.splice(i, 1);
        continue;
      }

      const ts = this.teams[owner.team];
      const canStayOut =
        owner.hp < owner.maxHp &&
        (owner.selfRepairCooldown ?? 0) <= 0 &&
        (owner.selfRepairDrones ?? 0) > 0 &&
        !isUnitInCombatForSelfRepair(owner) &&
        (ts?.alloy ?? 0) > 0.005;

      if (!canStayOut) {
        d.phase = 'returning';
        d.beamActive = false;
        owner._microDronesReturning = true;
      }

      const ownerY = owner.y ?? this.map.getHeightAtWorld(owner.x, owner.z);
      const hullY = ownerY + (owner.flying ? 0.3 : 0.48);

      if (d.phase === 'returning') {
        const dx = owner.x - d.x;
        const dy = hullY - d.y;
        const dz = owner.z - d.z;
        const dist = Math.hypot(dx, dy, dz);
        const step = Math.min(dist, retSpeed * dt);
        if (dist > 0.001) {
          d.x += (dx / dist) * step;
          d.y += (dy / dist) * step;
          d.z += (dz / dist) * step;
          d.yaw = Math.atan2(dx, dz);
        }
        if (dist <= 0.38) {
          owner._activeMicroDrones = Math.max(0, (owner._activeMicroDrones ?? 1) - 1);
          this.unitRepairDroneById.delete(d.id);
          this.unitRepairDrones.splice(i, 1);
        }
        continue;
      }

      d.phaseTimer -= dt;
      const empMult = (d.empTimer || 0) > 0 ? 0.25 : 1.0;

      if (d.phase === 'deploying' && d.phaseTimer <= 0) {
        d.phase = 'welding';
        d.phaseTimer = 1.25 + this.rng.next() * 1.05;
      } else if (d.phase === 'darting' && d.phaseTimer <= 0) {
        d.phase = 'welding';
        d.phaseTimer = 1.25 + this.rng.next() * 1.05;
      } else if (d.phase === 'welding' && d.phaseTimer <= 0) {
        pickMicroDronePerch(this, owner, d);
        d.phase = 'darting';
        d.phaseTimer = 0.4 + this.rng.next() * 0.4;
      }

      // Organic figure-8 / Lissajous micro-weave layered around the chosen hull perch
      const weaveT = this.time * (3.1 + (d.slotIndex % 3) * 0.65) + d.orbitSeed * 19.7;
      const wobbleAmp = d.phase === 'darting' ? 0.22 : 0.08;
      const desiredX = owner.x + d.targetOffX + Math.sin(weaveT * 1.37) * wobbleAmp;
      const desiredZ = owner.z + d.targetOffZ + Math.cos(weaveT * 1.13) * wobbleAmp;
      const desiredY =
        ownerY + d.targetOffY + Math.sin(weaveT * 2.15 + d.slotIndex) * (d.phase === 'darting' ? 0.14 : 0.06);

      const moveRate = (d.phase === 'darting' ? 7.8 : 6.2) * empMult;
      const blend = clamp(dt * moveRate, 0, 1);
      const stepDx = (desiredX - d.x) * blend;
      const stepDz = (desiredZ - d.z) * blend;
      d.x += stepDx;
      d.y = lerp(d.y, desiredY, clamp(dt * 7.5 * empMult, 0, 1));
      d.z += stepDz;

      if (d.phase === 'darting' && Math.hypot(stepDx, stepDz) > 0.008) {
        d.yaw = Math.atan2(stepDx, stepDz);
      } else {
        d.yaw = Math.atan2(owner.x + d.weldOffX - d.x, owner.z + d.weldOffZ - d.z);
      }

      // Slow trickle heal split across unit's max drone complement so losing drones slows & eventually stops repair
      const isEmpped = (d.empTimer || 0) > 1.2;
      if (!isEmpped) {
        const perDroneRate = REPAIR_CONFIG.vehicleSelfRate / Math.max(1, owner.selfRepairDronesMax || 1);
        const wantHeal = Math.min(owner.maxHp - owner.hp, perDroneRate * dt);
        const healed = this._consumeRepairAlloy(owner.team, wantHeal, REPAIR_CONFIG.selfAlloyPerHp, dt);
        if (healed > 0) {
          owner.hp = Math.min(owner.maxHp, owner.hp + healed);
          owner.selfRepairActive = true;
          const welding = d.phase === 'welding' || d.phase === 'deploying';
          if (welding && !d.beamActive && d.slotIndex === 0) {
            this._emitAudioEvent({ kind: 'repair_weld', team: owner.team, wx: owner.x, wz: owner.z });
          }
          d.beamActive = welding;
          d.beamX = owner.x + d.weldOffX + Math.sin(weaveT * 2.4) * 0.04;
          d.beamY = ownerY + d.weldOffY;
          d.beamZ = owner.z + d.weldOffZ + Math.cos(weaveT * 2.1) * 0.04;
        } else {
          d.beamActive = false;
          d.phase = 'returning';
          owner._microDronesReturning = true;
        }
      } else {
        d.beamActive = false;
      }
    }
  },
};
