/**
 * Weapon damage resolution, splash damage, unit/building destruction, crystal bursts, and wreckage scrap drops.
 */

import { MAP_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { REPAIR_CONFIG, BUILDINGS, UNITS, getDefName } from '../config.js';
import { CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC } from '../crystalSim.js';
import type {
  SimBuildingState,
  SimScrapField,
  SimTarget,
  SimUnitState,
  Simulation,
  WeaponLike,
} from '../simulation.js';
import { coverFieldMultiplierAfterWall, getCoverDamageMultiplier } from './combat.js';

export interface DamageMeta {
  isRadiation?: boolean;
  isCrystalBlast?: boolean;
  projectile?: string;
  attackerType?: string;
}

export interface AttackerLike {
  team?: number;
  kind?: string;
  type?: string;
  x?: number;
  z?: number;
  kills?: number;
  weapon?: { projectile?: string } | null;
}

function resolveProjectileKind(
  weaponInfo: WeaponLike | DamageMeta | null | undefined,
  attacker: AttackerLike | null | undefined
): string | undefined {
  if (weaponInfo) {
    if ('projectile' in weaponInfo && weaponInfo.projectile) return weaponInfo.projectile;
    if ('type' in weaponInfo && weaponInfo.type) return weaponInfo.type;
    if ('totalDmg' in weaponInfo) return 'swarm';
  }
  return attacker?.weapon?.projectile;
}

function resolveAttackerType(
  weaponInfo: WeaponLike | DamageMeta | null | undefined,
  attacker: AttackerLike | null | undefined
): string | undefined {
  if (attacker?.type) return attacker.type;
  if (weaponInfo && 'attackerType' in weaponInfo && weaponInfo.attackerType) {
    return weaponInfo.attackerType;
  }
  return undefined;
}

export const combatDamageMethods = {
  _applyWeaponDamage(
    this: Simulation,
    target: SimTarget | null | undefined,
    baseDmg: number,
    weaponInfo: WeaponLike | null | undefined,
    attacker: AttackerLike | null | undefined
  ): void {
    if (!target) return;
    if (target.kind === 'neutral') {
      this.caches?.damageNeutralEntity(target._rawId ?? target.id, baseDmg, attacker);
      return;
    }
    if (target.kind === 'garrison') {
      this.worldMechanics?.damageGarrison(target._rawId ?? target.id, baseDmg, attacker, weaponInfo);
      return;
    }
    if (target.kind === 'bridge') {
      this.worldMechanics?.damageBridge(target._rawId ?? target.id, baseDmg, weaponInfo);
      return;
    }
    if (target.kind === 'choke') {
      this.worldMechanics?.damageChoke(target._rawId ?? target.id, baseDmg, attacker);
      return;
    }
    if (target.kind === 'maglev') {
      const proj = resolveProjectileKind(weaponInfo, attacker);
      this.worldMechanics?.damageTrain(baseDmg, {
        isEmp: proj === 'emp' || proj === 'emp_pulse',
      });
      return;
    }
    if (target.kind === 'prop') {
      const prop = target._propRef || (target.propId != null ? this._propById.get(target.propId) : undefined);
      if (prop && prop.state === 'intact') {
        const mult = weaponInfo?.bonusVsBuilding || 1.0;
        this.damageProp(prop, baseDmg * mult, attacker);
      }
      return;
    }
    if (target.kind === 'repair_drone') {
      const mult = weaponInfo?.bonusVsAir || 1.0;
      this.damageRepairDrone(target, baseDmg * mult, attacker);
      return;
    }
    if (target.kind === 'unit_repair_drone') {
      const mult = weaponInfo?.bonusVsAir || 1.0;
      this.damageUnitRepairDrone(target, baseDmg * mult, attacker);
      return;
    }
    let mult = 1.0;
    if (target.kind === 'unit') {
      if (target.flying && weaponInfo?.bonusVsAir) {
        mult *= weaponInfo.bonusVsAir;
      } else if (target.category === 'vehicle' && weaponInfo?.bonusVsVehicle) {
        mult *= weaponInfo.bonusVsVehicle;
      } else if (target.category === 'droid' && weaponInfo?.bonusVsDroid) {
        mult *= weaponInfo.bonusVsDroid;
      }
    } else if (target.kind === 'building' && weaponInfo?.bonusVsBuilding) {
      mult *= weaponInfo.bonusVsBuilding;
    }
    if (target.kind === 'building' && attacker?.team !== undefined) {
      mult *= this.strategy?.getDirectiveBonuses?.(attacker.team)?.siegeDmgMult ?? 1.0;
    }
    const dmg = baseDmg * mult;
    const proj = resolveProjectileKind(weaponInfo, attacker);
    const attackerType = resolveAttackerType(weaponInfo, attacker);
    if (target.kind === 'unit') {
      this.damageUnit(target, dmg, attacker, { projectile: proj, attackerType });
    } else if (target.kind === 'building') {
      this.damageBuilding(target, dmg, attacker, { projectile: proj, attackerType });
    }
  },

  _applySplash(
    this: Simulation,
    wx: number,
    wz: number,
    radius: number,
    splashDmg: number,
    attacker: AttackerLike | null,
    excludeId: number | string | null = null,
    weaponInfo: WeaponLike | null = null
  ): void {
    const attackerTeam = attacker?.team !== undefined ? attacker.team : -1;
    const canHitAir = Boolean(weaponInfo?.canHitAir);
    const matchedUnits = this._acquireAoeUnitsBuf();
    try {
      this._querySpatialUnits(wx, wz, radius + 2.5, canHitAir, matchedUnits);
      for (let i = 0; i < matchedUnits.length; i++) {
        const u = matchedUnits[i];
        if (!u || u.hp <= 0 || u.id === excludeId) continue;
        if (attackerTeam >= 0 && !this.isEnemyTeam(attackerTeam, u.team)) continue;
        const lim = radius + u.radius;
        const dx = u.x - wx;
        const dz = u.z - wz;
        if (dx * dx + dz * dz <= lim * lim) {
          const d = Math.hypot(dx, dz);
          const falloff = 1.0 - 0.5 * clamp(d / lim, 0, 1);
          this._applyWeaponDamage(u, splashDmg * falloff, weaponInfo, attacker);
        }
      }
    } finally {
      this._releaseAoeUnitsBuf(matchedUnits);
    }

    const matchedBuildings = this._acquireAoeBuildingsBuf();
    try {
      this._querySpatialBuildings(wx, wz, radius + 5.0, matchedBuildings);
      for (let i = 0; i < matchedBuildings.length; i++) {
        const b = matchedBuildings[i];
        if (!b || b.hp <= 0 || b.id === excludeId) continue;
        if (attackerTeam >= 0 && !this.isEnemyTeam(attackerTeam, b.team)) continue;
        const lim = radius + Math.max(b.w, b.h);
        const dx = b.x - wx;
        const dz = b.z - wz;
        if (dx * dx + dz * dz <= lim * lim) {
          const d = Math.hypot(dx, dz);
          const falloff = 1.0 - 0.5 * clamp(d / lim, 0, 1);
          this._applyWeaponDamage(b, splashDmg * falloff, weaponInfo, attacker);
        }
      }
    } finally {
      this._releaseAoeBuildingsBuf(matchedBuildings);
    }
    if (canHitAir && this.repairDrones && this.repairDrones.length > 0) {
      for (let i = 0; i < this.repairDrones.length; i++) {
        const dr = this.repairDrones[i];
        if (!dr || dr.hp <= 0 || dr.id === excludeId) continue;
        if (attackerTeam >= 0 && !this.isEnemyTeam(attackerTeam, dr.team)) continue;
        const d = Math.hypot(dr.x - wx, dr.z - wz);
        if (d <= radius + (dr.radius || 0.45)) {
          const falloff = 1.0 - 0.5 * clamp(d / (radius + (dr.radius || 0.45)), 0, 1);
          this._applyWeaponDamage(dr, splashDmg * falloff, weaponInfo, attacker);
        }
      }
    }
    if (this.unitRepairDrones && this.unitRepairDrones.length > 0) {
      for (let i = 0; i < this.unitRepairDrones.length; i++) {
        const dr = this.unitRepairDrones[i];
        if (!dr || dr.hp <= 0 || dr.id === excludeId) continue;
        if (attackerTeam >= 0 && !this.isEnemyTeam(attackerTeam, dr.team)) continue;
        const d = Math.hypot(dr.x - wx, dr.z - wz);
        if (d <= radius + (dr.radius || 0.22)) {
          const falloff = 1.0 - 0.5 * clamp(d / (radius + (dr.radius || 0.22)), 0, 1);
          this._applyWeaponDamage(dr, splashDmg * falloff, weaponInfo, attacker);
        }
      }
    }
    this._damageNearbyProps(wx, wz, radius + 0.6, splashDmg * 0.9, attacker);
    this._damageGroundTrafficInRadius(wx, wz, radius + 1.0, splashDmg);
    this.caches?.damageNeutralEntitiesInRadius?.(wx, wz, radius, splashDmg, attacker);
    if (this.worldMechanics) {
      for (let i = 0; i < this.worldMechanics.garrisons.length; i++) {
        const g = this.worldMechanics.garrisons[i];
        if (!g || g.destroyed || !g.occupants?.length) continue;
        if (attackerTeam >= 0 && g.owner >= 0 && !this.isEnemyTeam(attackerTeam, g.owner)) continue;
        const d = Math.hypot(g.x - wx, g.z - wz);
        if (d <= radius + (g.radius || 2.2)) {
          this.worldMechanics.damageGarrison(
            g.id,
            splashDmg * (1.0 - 0.4 * clamp(d / (radius + 2.2), 0, 1)),
            attacker,
            weaponInfo
          );
        }
      }
      for (let i = 0; i < this.worldMechanics.bridges.length; i++) {
        const b = this.worldMechanics.bridges[i];
        if (!b || b.state === 'destroyed') continue;
        const d = Math.hypot(b.x - wx, b.z - wz);
        if (d <= radius + 3.2) {
          this.worldMechanics.damageBridge(b.id, splashDmg * 0.55, weaponInfo);
        }
      }
      for (let i = 0; i < this.worldMechanics.collapsibleChokes.length; i++) {
        const c = this.worldMechanics.collapsibleChokes[i];
        if (!c || c.state !== 'intact') continue;
        const d = Math.hypot(c.x - wx, c.z - wz);
        if (d <= radius + 2.8) {
          this.worldMechanics.damageChoke(c.id, splashDmg * 0.85, attacker);
        }
      }
    }
    if (this.hazards?.streetTransformers) {
      for (let i = 0; i < this.hazards.streetTransformers.length; i++) {
        const st = this.hazards.streetTransformers[i];
        if (!st || st.destroyed || st.hp <= 0) continue;
        if (Math.hypot(st.x - wx, st.z - wz) <= radius + 1.6) {
          this.hazards.damageTransformer(st.id, splashDmg, attacker);
        }
      }
    }
    if (splashDmg >= 15) {
      this._alertCivilians(wx, wz, 18);
    }
  },

  damageUnit(
    this: Simulation,
    unit: SimUnitState,
    amount: number,
    attacker: AttackerLike | null = null,
    meta: DamageMeta = {}
  ): void {
    if (!unit || unit.hp <= 0 || amount <= 0) return;
    let finalAmount = amount;
    const behindWall = !meta.isRadiation && this.isUnitBehindFriendlyWall(unit);
    if (behindWall) {
      finalAmount *= 0.7; // -30% damage behind friendly fortress walls/gates
    }
    if (!meta.isRadiation) {
      // Cover field (#112): every hit but radiation; does not stack with wall cover, the stronger applies
      const fieldMult = getCoverDamageMultiplier(this, unit);
      if (fieldMult < 1) finalAmount *= coverFieldMultiplierAfterWall(fieldMult, behindWall);
    }
    const armorMult =
      (this.relics?.getTeamBonuses?.(unit.team)?.armorMult ?? 1.0) *
      (this.strategy?.getDoctrineBonuses?.(unit.team)?.armorMult ?? 1.0) *
      (this.strategy?.getLeviathanAura?.(unit)?.armorMult ?? 1.0);
    if (armorMult > 1.0 && !meta.isRadiation) {
      finalAmount /= armorMult;
    }
    if (!meta.isRadiation && this.strategy?.absorbDomeDamage) {
      finalAmount = this.strategy.absorbDomeDamage(unit, finalAmount).remainingDmg;
      if (finalAmount <= 0) return;
    }
    if (!meta.isRadiation && (unit.overshield ?? 0) > 0 && (unit.overshieldTimer ?? 0) > 0) {
      const absorbed = Math.min(unit.overshield!, finalAmount);
      unit.overshield = unit.overshield! - absorbed;
      finalAmount -= absorbed;
      if (unit.overshield <= 0) {
        unit.overshield = 0;
        unit.overshieldTimer = 0;
      }
      if (finalAmount <= 0) return;
    }
    const prevHp = unit.hp;
    unit.hp -= finalAmount;
    if (
      this.waveSurvival &&
      attacker &&
      attacker.team !== undefined &&
      this.teams[unit.team]?.isWaveDirector &&
      !this.teams[attacker.team]?.isWaveDirector
    ) {
      this.waveSurvival.onDamageDealt?.(attacker.team, Math.min(prevHp, finalAmount));
    }
    unit.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
    unit.selfRepairActive = false;
    if (
      !meta.isRadiation &&
      (unit._activeMicroDrones ?? 0) > 0 &&
      this.unitRepairDrones &&
      this.unitRepairDrones.length > 0
    ) {
      let nearestDrone = null;
      let nearestDist = (unit.radius || 0.7) + 1.6;
      for (let i = 0; i < this.unitRepairDrones.length; i++) {
        const dr = this.unitRepairDrones[i];
        if (!dr || dr.hp <= 0 || dr.ownerUnitId !== unit.id) continue;
        dr.phase = 'returning';
        dr.beamActive = false;
        const dd = Math.hypot(dr.x - unit.x, dr.z - unit.z);
        if (dd <= nearestDist) {
          nearestDist = dd;
          nearestDrone = dr;
        }
      }
      unit._microDronesReturning = true;
      if (nearestDrone) {
        this.damageUnitRepairDrone(nearestDrone, finalAmount * 0.45, attacker);
      }
    }
    if (!meta.isRadiation) {
      unit.hitFlash = 1.0;
    }
    const unitRec = unit as unknown as Record<string, unknown>;
    unitRec._lastHitTick = this.tick;
    unitRec._lastHitType = meta.isRadiation
      ? 'radiation'
      : meta.isCrystalBlast
        ? 'crystal_blast'
        : meta.projectile || attacker?.weapon?.projectile || 'direct';
    if (
      attacker &&
      typeof attacker.x === 'number' &&
      Number.isFinite(attacker.x) &&
      typeof attacker.z === 'number' &&
      Number.isFinite(attacker.z)
    ) {
      const dx = attacker.x - unit.x;
      const dz = attacker.z - unit.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01) {
        unitRec._lastHitDirX = dx / d;
        unitRec._lastHitDirZ = dz / d;
      }
    }
    const lt = this.localTeam ?? 0;
    if (unit.team === lt && !meta.isRadiation) {
      this.pushAlert('attack', 'UNDER ATTACK!', unit.x, unit.z, lt);
      if (this._simInitialized) {
        if (unit.type === 'harvester') {
          const harvName = getDefName(UNITS.harvester, this._getTeamFactionId(unit.team)).toUpperCase();
          this.pushAlertPing('unit_attack', unit.x, unit.z, `${harvName} UNDER ATTACK`, 'harvester_under_attack');
        } else {
          this.pushAlertPing('unit_attack', unit.x, unit.z, 'UNIT UNDER ATTACK', 'unit_under_attack');
        }
      }
    }
    if (unit.hp <= 0) {
      unit.hp = 0;
      this.killUnit(unit, attacker);
    }
  },

  damageBuilding(
    this: Simulation,
    building: SimBuildingState,
    amount: number,
    attacker: AttackerLike | null = null,
    meta: DamageMeta | null = null
  ): void {
    if (!building || building.hp <= 0 || amount <= 0) return;
    let finalAmount = amount;
    if (BUILDINGS[building.type]?.isWall) {
      const proj = meta?.projectile || attacker?.weapon?.projectile || '';
      const attackerType = attacker?.type || meta?.attackerType || '';
      const isSiegeHit =
        proj === 'mortar' ||
        proj === 'artillery' ||
        proj === 'catalyst' ||
        attackerType === 'siege' ||
        attackerType === 'railgun' ||
        attackerType === 'leviathan' ||
        (proj === 'rail' && attackerType !== 'skimmer' && attackerType !== 'sleeper');
      const isLightHit = proj === 'tracer' || proj === 'chem' || proj === 'swarm' || proj === 'laser';
      const armorMult = isSiegeHit ? 1.15 : isLightHit ? 0.45 : 0.7;
      const tier = building.wallTier || 1;
      const tierMult = tier >= 3 ? 0.68 : tier === 2 ? 0.8 : 1.0;
      finalAmount *= armorMult * tierMult;
    }
    if (this.strategy?.isBuildingLockedDown?.(building)) {
      finalAmount *= 0.4;
    }
    const bastionArmor = this.strategy?.getAdjacencyBonus?.(building)?.bastionArmorMult ?? 1.0;
    if (bastionArmor > 1.0) {
      finalAmount /= bastionArmor;
    }
    if (this.strategy?.absorbDomeDamage) {
      finalAmount = this.strategy.absorbDomeDamage(building, finalAmount).remainingDmg;
      if (finalAmount <= 0) return;
    }
    building.hp -= finalAmount;
    building.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
    building.selfRepairActive = false;
    building.hitFlash = 1.0;
    const bldRec = building as unknown as Record<string, unknown>;
    bldRec._lastHitTick = this.tick;
    bldRec._lastHitType = meta?.isRadiation
      ? 'radiation'
      : meta?.isCrystalBlast
        ? 'crystal_blast'
        : meta?.projectile || attacker?.weapon?.projectile || 'direct';
    if (
      attacker &&
      typeof attacker.x === 'number' &&
      Number.isFinite(attacker.x) &&
      typeof attacker.z === 'number' &&
      Number.isFinite(attacker.z)
    ) {
      const dx = attacker.x - building.x;
      const dz = attacker.z - building.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01) {
        bldRec._lastHitDirX = dx / d;
        bldRec._lastHitDirZ = dz / d;
      }
    }
    const lt = this.localTeam ?? 0;
    if (building.team === lt) {
      this.pushAlert('attack', 'BASE UNDER ATTACK!', building.x, building.z, lt);
      if (this._simInitialized) {
        // A yard hit keeps its ping, toast and sound; yard_under_attack / yard_critical own the yard's voice
        this.pushAlertPing('attack', building.x, building.z, 'BASE UNDER ATTACK', 'under_attack', undefined, {
          voiced: building.type !== 'yard',
        });
      }
    }
    if (building.hp <= 0) {
      building.hp = 0;
      this.killBuilding(building, attacker);
    }
  },

  killUnit(this: Simulation, unit: SimUnitState, attacker: AttackerLike | null = null): void {
    if (unit._deadHandled) return;
    unit._deadHandled = true;
    this._clearUnitRepairDronesForOwner(unit.id, true);
    unit.hp = 0;
    this.stats[unit.team].unitsLost++;
    this._recordEntityLoss(
      'unit',
      unit.id,
      unit.type,
      unit.team,
      unit.x,
      unit.z,
      attacker && attacker.team !== undefined ? attacker.team : null
    );
    if (attacker && attacker.team !== undefined && this.isEnemyTeam(attacker.team, unit.team)) {
      this.stats[attacker.team].kills++;
      attacker.kills = (attacker.kills || 0) + 1;
      if (attacker.kind === 'unit') {
        this._checkVeterancy(attacker as unknown as SimUnitState);
      }
    }
    this.waveSurvival?.onHostileKilled?.(unit, attacker);

    const blastProfile = this._getBlastProfile(unit);
    const isVehicle = unit.category === 'vehicle';
    const isHeavyVehicle =
      unit.type === 'tank' ||
      unit.type === 'siege' ||
      unit.type === 'railgun' ||
      unit.type === 'swarmer' ||
      unit.type === 'harvester';
    const isEmpWalker = unit.type === 'empwalker' || unit.type === 'emp_walker';
    const big = isHeavyVehicle || unit.type === 'flamer' || isEmpWalker;
    const fxRadius = isVehicle ? (big ? 3.0 : 2.4) : 1.3;
    const fxLife = isVehicle ? 0.72 : 0.42;
    const fxShake = isVehicle ? (big ? 0.52 : 0.32) : 0.08;

    this.pushEffect({
      type: 'explosion',
      blastProfile,
      toxic: unit.type === 'purge',
      x: unit.x,
      y: unit.y + 0.6,
      z: unit.z,
      radius: fxRadius,
      big,
      shake: fxShake,
      life: fxLife,
      maxLife: fxLife,
    });

    if (isVehicle) {
      if (
        attacker &&
        attacker.team !== undefined &&
        this.isEnemyTeam(attacker.team, unit.team) &&
        this.teams[attacker.team]
      ) {
        const wreckMult = this.getFaction(attacker.team).wreckRecoveryMult ?? 1.0;
        const wreckAlloy = Math.round(
          (unit.type === 'siege' || unit.type === 'railgun' || unit.type === 'mcv' ? 35 : 18) * wreckMult
        );
        const addedWreck = Math.round(this.depositAlloy(attacker.team, wreckAlloy, { silent: true }));
        if (addedWreck > 0) {
          this.popups.push({
            text: `+${addedWreck} ALLOY`,
            x: unit.x,
            y: unit.y + 2.0,
            z: unit.z,
            team: attacker.team,
            color: '#f5c438',
            life: 1.1,
            maxLife: 1.1,
          });
        }
      }
      this.pushAudioEvent('explosion', { x: unit.x, z: unit.z, radius: fxRadius, big });
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: blastProfile,
        size: big ? 'large' : isVehicle ? 'medium' : 'small',
        faction: this._getTeamFactionId(unit.team),
        wx: unit.x,
        wz: unit.z,
      });
      this.lights.push({
        x: unit.x,
        y: unit.y + 1.5,
        z: unit.z,
        r: blastProfile === 'emp_plasma' ? 0.35 : blastProfile === 'crystal_vitrix' ? 0.45 : 1.0,
        g: blastProfile === 'emp_plasma' ? 0.85 : blastProfile === 'crystal_vitrix' ? 1.0 : 0.55,
        b: blastProfile === 'emp_plasma' ? 1.0 : blastProfile === 'crystal_vitrix' ? 0.4 : 0.2,
        intensity: big ? 3.2 : 2.5,
        radius: big ? 10.0 : 8.0,
        life: 0.14,
        maxLife: 0.14,
      });

      // Punch real visible craters & spawn 1-2 persistent unit wreckage hulls on vehicle/gunship kills
      const craterDepth = isHeavyVehicle ? 0.85 : unit.type === 'flamer' || isEmpWalker ? 0.72 : 0.58;
      const craterRadius = isHeavyVehicle ? 2.4 : unit.type === 'flamer' || isEmpWalker ? 2.1 : 1.7;
      this.createCrater(unit.x, unit.z, craterRadius, craterDepth);

      const wreckColor = this.teams[unit.team]?.colorIndex ?? unit.team;
      const wreckScale = isHeavyVehicle ? 1.12 : unit.type === 'scout' ? 0.82 : 0.96;
      this._pushWreckage(unit.x, unit.z, wreckScale, wreckColor, unit.yaw);
      if (unit.type === 'siege' || unit.type === 'railgun' || unit.type === 'harvester') {
        const ang = this.rng.range(0, Math.PI * 2);
        this._pushWreckage(
          unit.x + Math.cos(ang) * 0.95,
          unit.z + Math.sin(ang) * 0.95,
          wreckScale * 0.72,
          wreckColor,
          ang
        );
      }
      this._alertCivilians(unit.x, unit.z, 18);

      // Material-specific collateral death AoE + urban prop destruction
      if (unit.type === 'flamer') {
        this._applyCollateralAoE(unit.x, unit.z, 4.2, 45, attacker, unit.id);
        this._damageNearbyProps(unit.x, unit.z, 4.2, 65, attacker);
      } else if (isEmpWalker) {
        this._applyCollateralAoE(unit.x, unit.z, 4.5, 25, attacker, unit.id, 2.5);
        this._damageNearbyProps(unit.x, unit.z, 4.5, 45, attacker);
      } else if (isHeavyVehicle) {
        this._applyCollateralAoE(unit.x, unit.z, 3.6, 35, attacker, unit.id);
        this._damageNearbyProps(unit.x, unit.z, 3.6, 55, attacker);
      } else {
        this._damageNearbyProps(unit.x, unit.z, 2.8, 30, attacker);
      }
    }

    if (unit.type === 'harvester' && unit.cargo > 0) {
      this._scatterCrystalBurst(unit.x, unit.z, unit.cargoVariant || CRYSTAL_VIRIDIAN, 4, 38);
    }
    const uAlloyCost = UNITS[unit.type]?.alloyCost || 0;
    if (isVehicle && uAlloyCost > 0) {
      this._dropWreckageScrap(unit.x, unit.z, Math.max(8, Math.round(uAlloyCost * 0.15)));
    }
    this.relics?.onUnitDeath?.(unit);
    if (this.strategy?.getDirectiveBonuses?.(unit.team)?.volatileWrecks) {
      this._applyCollateralAoE(unit.x, unit.z, 3.2, 65, unit, unit.id, 0, true);
    }
  },

  killBuilding(this: Simulation, building: SimBuildingState, attacker: AttackerLike | null = null): void {
    if (building._deadHandled) return;
    building._deadHandled = true;
    this._bldSpatialVer++;
    if (this.stats[building.team]) {
      this.stats[building.team].buildingsLost = (this.stats[building.team].buildingsLost || 0) + 1;
    }
    this._recordEntityLoss(
      'building',
      building.id,
      building.type,
      building.team,
      building.x,
      building.z,
      attacker && attacker.team !== undefined ? attacker.team : null
    );
    if (attacker && attacker.team !== undefined && this.isEnemyTeam(attacker.team, building.team)) {
      this.stats[attacker.team].kills++;
      attacker.kills = (attacker.kills || 0) + 1;
      if (attacker.kind === 'unit') {
        this._checkVeterancy(attacker as unknown as SimUnitState);
      }
    }

    const blastProfile = this._getBlastProfile(building);
    const expRadius = Math.max(building.w, building.h) * 1.6;
    this.pushEffect({
      type: 'explosion',
      blastProfile,
      toxic: false,
      x: building.x,
      y: building.y + 1.4,
      z: building.z,
      radius: expRadius,
      big: true,
      shake: 0.78,
      life: 0.95,
      maxLife: 0.95,
    });
    this.pushAudioEvent('explosion', { x: building.x, z: building.z, radius: expRadius, big: true });
    this._emitAudioEvent({
      kind: 'explosion',
      blastKind: blastProfile,
      size: 'large',
      faction: this._getTeamFactionId(building.team),
      wx: building.x,
      wz: building.z,
    });
    this.lights.push({
      x: building.x,
      y: building.y + 2.2,
      z: building.z,
      r: blastProfile === 'emp_plasma' ? 0.35 : blastProfile === 'crystal_vitrix' ? 0.45 : 1.0,
      g: blastProfile === 'emp_plasma' ? 0.85 : blastProfile === 'crystal_vitrix' ? 1.0 : 0.5,
      b: blastProfile === 'emp_plasma' ? 1.0 : blastProfile === 'crystal_vitrix' ? 0.4 : 0.15,
      intensity: 3.8,
      radius: 13.0,
      life: 0.2,
      maxLife: 0.2,
    });

    const bCraterR = clamp(Math.max(building.w, building.h) * 1.35, 3.0, 3.8);
    this.createCrater(building.x, building.z, bCraterR, 1.45);
    this._pushRubble(building.x, building.z, clamp(Math.max(building.w, building.h) * 0.45, 0.85, 1.38));
    this._applyCollateralAoE(building.x, building.z, 4.8, 50, attacker, building.id);
    this._damageNearbyProps(building.x, building.z, 5.2, 90, attacker);
    this._alertCivilians(building.x, building.z, 22);
    if (building.team === this.localTeam) {
      this._rebuildInfluenceField();
    }

    const def = BUILDINGS[building.type];
    if (
      attacker &&
      attacker.team !== undefined &&
      this.isEnemyTeam(attacker.team, building.team) &&
      this.teams[attacker.team]
    ) {
      const wreckMult = this.getFaction(attacker.team).wreckRecoveryMult ?? 1.0;
      const salvageAlloy = Math.round(((def?.tier ?? 1) >= 3 ? 45 : 25) * wreckMult);
      const addedSalvage = Math.round(this.depositAlloy(attacker.team, salvageAlloy, { silent: true }));
      if (addedSalvage > 0) {
        this.popups.push({
          text: `+${addedSalvage} ALLOY`,
          x: building.x,
          y: building.y + 3.0,
          z: building.z,
          team: attacker.team,
          color: '#f5c438',
          life: 1.3,
          maxLife: 1.3,
        });
      }
    }
    if (def?.volatileOnDeath) {
      this._scatterCrystalBurst(building.x, building.z, CRYSTAL_VOLTAIC, 5, 45);
    }
    if ((def?.alloyCost || 0) > 0) {
      this._dropWreckageScrap(building.x, building.z, Math.max(12, Math.round(def.alloyCost * 0.15)));
    }
    this.relics?.releaseFromBuilding?.(building, 'destroyed');
    if (this.tacticalGauntlet?.active) {
      this.tacticalGauntlet.onPowerGridChanged?.();
    }
    if (
      attacker &&
      attacker.team !== undefined &&
      building.type === 'yard' &&
      this.isEnemyTeam(attacker.team, building.team)
    ) {
      this.strategy?.awardBounty?.(building.team, attacker.team);
    }
  },

  _scatterCrystalBurst(
    this: Simulation,
    wx: number,
    wz: number,
    variant: number,
    count: number,
    blastDamage: number
  ): void {
    const center = this.map.worldToTile(wx, wz);
    const radius = 4.5;

    if (this._unitGridBuiltTick !== this.tick && this.units.length > 0) {
      this._rebuildUnitSpatialGrid();
    }
    const invCell = 1.0 / this._unitGridCellSize;
    const dim = this._unitGridDim;
    const maxC = dim - 1;
    const minCx = clamp(Math.floor((wx - radius) * invCell), 0, maxC);
    const maxCx = clamp(Math.floor((wx + radius) * invCell), 0, maxC);
    const minCz = clamp(Math.floor((wz - radius) * invCell), 0, maxC);
    const maxCz = clamp(Math.floor((wz + radius) * invCell), 0, maxC);
    const gCells = this._unitGridGroundCells;
    const matched = this._aoeUnitsBuf;
    matched.length = 0;
    const r2 = radius * radius;
    for (let cz = minCz; cz <= maxCz; cz++) {
      const rowOff = cz * dim;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cell = gCells[rowOff + cx];
        for (let i = 0; i < cell.length; i++) {
          const u = cell[i];
          if (!u || u.hp <= 0) continue;
          const dx = u.x - wx;
          const dz = u.z - wz;
          if (dx * dx + dz * dz <= r2) matched.push(u);
        }
      }
    }
    if (matched.length > 1) matched.sort((a, b) => (a._simIdx ?? 0) - (b._simIdx ?? 0));
    for (let i = 0; i < matched.length; i++) {
      const u = matched[i];
      const d = Math.hypot(u.x - wx, u.z - wz);
      this.damageUnit(u, blastDamage * (1 - 0.5 * (d / radius)), null, { isCrystalBlast: true });
    }

    this.createCrater(wx, wz, 3.4, 0.95);
    this._damageNearbyProps(wx, wz, radius, blastDamage * 1.4, null);
    this._damageGroundTrafficInRadius(wx, wz, radius + 1.0, blastDamage);
    this._alertCivilians(wx, wz, 18);

    let placed = 0;
    this._ensureCrystalObstructGrid();
    const obstructGrid = this.crystalObstructGrid || (this.pathfinder ? this.pathfinder.propGrid : null);
    for (let dz = -2; dz <= 2 && placed < count; dz++) {
      for (let dx = -2; dx <= 2 && placed < count; dx++) {
        const tx = center.tx + dx;
        const tz = center.tz + dz;
        if (!this.crystalSim.canTileGrowCrystal(tx, tz, this.pathfinder.buildingGrid, obstructGrid, true)) continue;
        const idx = tz * MAP_SIZE + tx;
        this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.65);
        if (this.crystalSim.amount[idx] === 0) {
          this.crystalSim.amount[idx] = 14;
          this.crystalSim.variant[idx] = variant;
          this.crystalSim.rootVariant[idx] = variant;
          this.crystalSim.growthScale[idx] = 0.4;
          placed++;
        }
      }
    }

    this.pushEffect({
      type: 'voltaic_burst',
      blastProfile: 'crystal_vitrix',
      x: wx,
      y: this.map.getHeightAtWorld(wx, wz) + 0.5,
      z: wz,
      radius,
      big: true,
      shake: 0.55,
      life: 0.65,
      maxLife: 0.65,
    });
    this.pushAudioEvent('voltaic_burst', { x: wx, z: wz, radius });
  },

  _dropWreckageScrap(this: Simulation, wx: number, wz: number, alloyAmount: number): SimScrapField | null {
    const amt = Math.round(alloyAmount || 0);
    if (amt <= 0) return null;
    for (let i = 0; i < (this.scrapFields || []).length; i++) {
      const sf = this.scrapFields[i];
      if (!sf || sf.amount <= 0) continue;
      if (Math.hypot(sf.x - wx, sf.z - wz) <= 4.5) {
        sf.amount += amt;
        sf.maxAmount = Math.max(sf.maxAmount || sf.amount, sf.amount);
        return sf;
      }
    }
    if (!this.scrapFields) this.scrapFields = [];
    if (this.scrapFields.length >= 64) return null;
    const { tx, tz } = this.map.worldToTile(wx, wz);
    if (!this.pathfinder.isTileWalkable(tx, tz)) return null;
    const x = clamp(wx, 2.0, WORLD_SIZE - 2.0);
    const z = clamp(wz, 2.0, WORLD_SIZE - 2.0);
    const pile: SimScrapField = {
      id: this._nextScrapFieldId++,
      tx,
      tz,
      x,
      y: this.map.getHeightAtWorld(x, z),
      z,
      amount: amt,
      maxAmount: amt,
      isStarter: false,
      isWreckagePile: true,
    };
    this.scrapFields.push(pile);
    this.scrapFieldById.set(pile.id, pile);
    return pile;
  },
};
