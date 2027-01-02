import { allowsImpact } from './targetRules.js';
/**
 * Weapon damage resolution, splash damage, unit/building destruction, crystal bursts, and wreckage scrap drops.
 */

import { depositKillRecoveryScrap, dropUnitSalvage, isVolatileWreck, recoverVehicleScrap } from './wreckage.js';
import { FINISH } from '../destructionStyle.js';
import { finishAt } from './blackHole.js';
import { beginBreakup, beginUnitBreakup } from './structuralDebris.js';
import { spillCargo } from './cargoSpill.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import {
  COMBAT_RULES,
  FACTION_MECHANICS_CONSTANTS,
  REPAIR_CONFIG,
  BUILDINGS,
  STRUCTURE_BREACHER_MULT,
  STRUCTURE_DIRECT_ARMOR_MULT,
  STRUCTURE_ROCKET_MULT,
  STRUCTURE_SMALL_ARMS_MULT,
  UNITS,
  getDefName,
  resolveBuildingDef,
} from '../config.js';
import type { DestructionKind } from '../types.js';
import { CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC } from '../crystalSim.js';
import {
  absorbPersonalShield,
  applyCorrosiveBile,
  awardRustbornRaidBounty,
  claimRustbornBountyMark,
  digestChitinBiomass,
  getCorrosionDamageTakenMult,
  getDirectionalArmorMultiplier,
  getThermalVulnerabilityMult,
  spawnChitinDeathSporelings,
  triggerMoltenSlagBreach,
  triggerRustbornNitroCoreBlast,
  tryTriggerMirageDecoy,
  type FactionMechanicsSimLike,
} from './factionMechanics.js';
import type {
  SimBuildingState,
  SimScrapField,
  SimTarget,
  SimUnitState,
  Simulation,
  WeaponLike,
} from '../simulation.js';
import { coverFieldMultiplierAfterWall, getCoverDamageMultiplier } from './combat.js';
import { combatCueTeam } from './combatCues.js';
import { losePassengers } from './airlift.js';
import { isAirOnly } from './airCombat.js';
import { loseFlight } from './logistics.js';
import { LOGISTICS } from './logisticsConfig.js';
import { noteHullDamage } from './logisticsTriage.js';
import { isSupportVehicle } from './supportOrders.js';
import {
  applyRadiusFalloff,
  ensureUnitSpatialGrid,
  forEachAoeBuilding,
  forEachSpatialUnitInRadius,
  recordKillCredit,
  recordLastHitInfo,
} from './simHelpers.js';

function unitDestruction(unit: SimUnitState, heavy: boolean): DestructionKind {
  if (unit.flying || unit.type === 'gunship') return 'aircraft';
  if (unit.type === 'harvester') return 'harvester';
  if (unit.category === 'droid') return 'droid';
  return heavy || unit.type === 'mcv' ? 'armor' : 'vehicle';
}

export interface DamageMeta {
  isRadiation?: boolean;
  isCrystalBlast?: boolean;
  projectile?: string;
  attackerType?: string;
  empShieldMult?: number;
  bypassArmor?: boolean;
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
  if (weaponInfo && 'isCrystalBlast' in weaponInfo && weaponInfo.isCrystalBlast) return 'crystal_blast';
  if (weaponInfo && 'isRadiation' in weaponInfo && weaponInfo.isRadiation) return 'radiation';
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

function alertPatrol(sim: Simulation, victim: SimUnitState | SimBuildingState, attacker: AttackerLike | null) {
  if (attacker?.team != null && sim.isEnemyTeam(victim.team, attacker.team))
    sim.strategy?.ugvPatrol?.alert(victim.team, victim.x, victim.z);
}

function awardUnitVetXp(
  sim: Simulation,
  attacker: AttackerLike | null | undefined,
  victimTeam: number,
  realDamage: number
): void {
  if (realDamage <= 0 || !attacker || attacker.kind !== 'unit' || attacker.team === undefined) return;
  if (!sim.isEnemyTeam(attacker.team, victimTeam)) return;
  const attackerUnit = attacker as SimUnitState;
  if (attackerUnit.hp <= 0 || attackerUnit.isDecoy || sim.legends?.special(attackerUnit.id)) return;
  attackerUnit.vetXp = (attackerUnit.vetXp || 0) + realDamage;
  sim._checkVeterancy(attackerUnit);
}

export const combatDamageMethods = {
  _applyWeaponDamage(
    this: Simulation,
    target: SimTarget | null | undefined,
    baseDmg: number,
    weaponInfo: WeaponLike | null | undefined,
    attacker: AttackerLike | null | undefined
  ): void {
    if (!target || (!target.flying && isAirOnly(weaponInfo))) return;
    if (target.kind === 'neutral') {
      this.caches?.damageNeutralEntity(
        target._rawId ?? target.id,
        baseDmg,
        attacker,
        resolveProjectileKind(weaponInfo, attacker)
      );
      return;
    }
    if (target.kind === 'garrison') {
      const garMult =
        weaponInfo && 'bonusVsGarrison' in weaponInfo && weaponInfo.bonusVsGarrison ? weaponInfo.bonusVsGarrison : 1.0;
      this.worldMechanics?.damageGarrison(target._rawId ?? target.id, baseDmg * garMult, attacker, weaponInfo);
      return;
    }
    if (target.kind === 'bridge') {
      this.worldMechanics?.damageBridge(target._rawId ?? target.id, baseDmg, weaponInfo, attacker?.team);
      return;
    }
    if (target.kind === 'choke') {
      this.worldMechanics?.damageChoke(
        target._rawId ?? target.id,
        baseDmg,
        attacker,
        resolveProjectileKind(weaponInfo, attacker)
      );
      return;
    }
    if (target.kind === 'maglev') {
      const proj = resolveProjectileKind(weaponInfo, attacker);
      this.worldMechanics?.damageTrain(baseDmg, {
        isEmp: proj === 'emp' || proj === 'emp_pulse',
        projectile: proj,
      });
      return;
    }
    if (target.kind === 'prop') {
      const prop = target._propRef || (target.propId != null ? this._propById.get(target.propId) : undefined);
      if (prop && prop.state === 'intact') {
        const mult = weaponInfo?.bonusVsBuilding || 1.0;
        this.damageProp(prop, baseDmg * mult, attacker, resolveProjectileKind(weaponInfo, attacker));
      }
      return;
    }
    if (target.kind === 'repair_drone') {
      const mult = weaponInfo?.bonusVsAir || 1.0;
      this.damageRepairDrone(
        target,
        baseDmg * mult,
        attacker,
        Boolean(weaponInfo && 'bypassArmor' in weaponInfo && weaponInfo.bypassArmor)
      );
      return;
    }
    if (target.kind === 'unit_repair_drone') {
      const mult = weaponInfo?.bonusVsAir || 1.0;
      this.damageUnitRepairDrone(
        target,
        baseDmg * mult,
        attacker,
        Boolean(weaponInfo && 'bypassArmor' in weaponInfo && weaponInfo.bypassArmor)
      );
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
      const bonusVsSiege = (weaponInfo as { bonusVsSiege?: number } | null | undefined)?.bonusVsSiege;
      if (bonusVsSiege && (target.type === 'siege' || target.type === 'railgun' || target.type === 'swarmer')) {
        mult *= bonusVsSiege;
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
    const empShieldMult =
      weaponInfo && 'empShieldMult' in weaponInfo && weaponInfo.empShieldMult ? weaponInfo.empShieldMult : undefined;
    const corrosiveStacks =
      weaponInfo && 'corrosiveStacks' in weaponInfo && weaponInfo.corrosiveStacks ? weaponInfo.corrosiveStacks : 0;
    const burnDps = weaponInfo && 'burnDps' in weaponInfo && weaponInfo.burnDps ? weaponInfo.burnDps : 0;
    const burnDuration =
      weaponInfo && 'burnDuration' in weaponInfo && weaponInfo.burnDuration
        ? weaponInfo.burnDuration
        : COMBAT_RULES.status.defaultBurnSec;
    const hitMeta: DamageMeta = {
      projectile: proj,
      attackerType,
      ...(empShieldMult ? { empShieldMult } : {}),
    };
    if (target.kind === 'unit') {
      this.damageUnit(target, dmg, attacker, hitMeta);
      if (target.hp > 0) {
        if (corrosiveStacks > 0) applyCorrosiveBile(target, corrosiveStacks);
        if (burnDps > 0) {
          target.burnDps = Math.max(target.burnDps ?? 0, burnDps);
          target.burnTimer = Math.max(target.burnTimer ?? 0, burnDuration);
        }
      }
    } else if (target.kind === 'building') {
      this.damageBuilding(target, dmg, attacker, hitMeta);
      if (target.hp > 0 && corrosiveStacks > 0) {
        applyCorrosiveBile(target, corrosiveStacks);
      }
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
    const airOnly = isAirOnly(weaponInfo);
    const attackerTeam = attacker?.team ?? (airOnly && weaponInfo && 'team' in weaponInfo ? weaponInfo.team : -1);
    const canHitAir = Boolean(weaponInfo?.canHitAir);
    const matchedUnits = this._acquireAoeUnitsBuf();
    try {
      this._querySpatialUnits(wx, wz, radius + 2.5, canHitAir, matchedUnits, airOnly);
      for (let i = 0; i < matchedUnits.length; i++) {
        const u = matchedUnits[i];
        if (!u || u.hp <= 0 || u.id === excludeId || (airOnly && !u.flying)) continue;
        if (!allowsImpact(this, weaponInfo, attackerTeam, u.team)) continue;
        const lim = radius + u.radius;
        const dx = u.x - wx;
        const dz = u.z - wz;
        if (dx * dx + dz * dz <= lim * lim) {
          const d = Math.sqrt(dx * dx + dz * dz);
          const falloff = 1.0 - COMBAT_RULES.splash.unitFalloff * clamp(d / lim, 0, 1);
          this._applyWeaponDamage(u, splashDmg * falloff, weaponInfo, attacker);
        }
      }
    } finally {
      this._releaseAoeUnitsBuf(matchedUnits);
    }

    if (!airOnly) {
      forEachAoeBuilding(this, wx, wz, radius + 5.0, excludeId, (b) => {
        if (!allowsImpact(this, weaponInfo, attackerTeam, b.team)) return;
        const lim = radius + Math.max(b.w, b.h);
        const falloff = applyRadiusFalloff(b.x - wx, b.z - wz, lim);
        if (falloff !== null) {
          this._applyWeaponDamage(b, splashDmg * falloff, weaponInfo, attacker);
        }
      });
    }
    if (this.repairDrones?.length) {
      // Low-flying rig drones can catch fragments without making ground fire
      // target aircraft. Air-capable attacks use the original damage path once.
      const kind = resolveProjectileKind(weaponInfo, attacker);
      const fragments =
        kind === 'artillery' || kind === 'mortar'
          ? LOGISTICS.artillerySplash
          : kind === 'shell'
            ? LOGISTICS.shellSplash
            : 0;
      const source = attackerTeam >= 0 ? attackerTeam : weaponInfo && 'team' in weaponInfo ? weaponInfo.team : -1;
      for (let i = 0; i < this.repairDrones.length; i++) {
        const dr = this.repairDrones[i];
        if (!dr || dr.hp <= 0 || dr.id === excludeId) continue;
        if (!canHitAir && (!fragments || dr.ownerUnitId == null || airOnly)) continue;
        if (!allowsImpact(this, weaponInfo, source, dr.team)) continue;
        const d = Math.hypot(dr.x - wx, dr.z - wz);
        if (d <= radius + (dr.radius || 0.45)) {
          const falloff = 1.0 - COMBAT_RULES.splash.unitFalloff * clamp(d / (radius + (dr.radius || 0.45)), 0, 1);
          this._applyWeaponDamage(dr, splashDmg * falloff * (canHitAir ? 1 : fragments), weaponInfo, attacker);
        }
      }
    }
    if (this.unitRepairDrones && this.unitRepairDrones.length > 0) {
      for (let i = 0; i < this.unitRepairDrones.length; i++) {
        const dr = this.unitRepairDrones[i];
        if (!dr || dr.hp <= 0 || dr.id === excludeId) continue;
        if (!allowsImpact(this, weaponInfo, attackerTeam, dr.team)) continue;
        const d = Math.hypot(dr.x - wx, dr.z - wz);
        if (d <= radius + (dr.radius || 0.22)) {
          const falloff = 1.0 - COMBAT_RULES.splash.unitFalloff * clamp(d / (radius + (dr.radius || 0.22)), 0, 1);
          this._applyWeaponDamage(dr, splashDmg * falloff, weaponInfo, attacker);
        }
      }
    }
    // Aerial bursts cannot hit the scenery or trigger secondary explosions beneath them.
    if (!airOnly) this._splashScenery(wx, wz, radius, splashDmg, attacker, weaponInfo, attackerTeam);
  },

  /** City buildings, traffic, neutral sites and crossings: everything a blast hits that no team commands. */
  _splashScenery(
    this: Simulation,
    wx: number,
    wz: number,
    radius: number,
    splashDmg: number,
    attacker: AttackerLike | null = null,
    weaponInfo: WeaponLike | null = null,
    attackerTeam = attacker?.team ?? -1
  ): void {
    this._damageNearbyProps(
      wx,
      wz,
      radius + 0.6,
      splashDmg * COMBAT_RULES.splash.propMult,
      attacker,
      resolveProjectileKind(weaponInfo, attacker)
    );
    this._damageGroundTrafficInRadius(wx, wz, radius + 1.0, splashDmg, attackerTeam);
    this.caches?.damageNeutralEntitiesInRadius?.(
      wx,
      wz,
      radius,
      splashDmg,
      attacker,
      resolveProjectileKind(weaponInfo, attacker)
    );
    if (this.worldMechanics) {
      for (let i = 0; i < this.worldMechanics.garrisons.length; i++) {
        const g = this.worldMechanics.garrisons[i];
        if (!g || g.destroyed || !g.occupants?.length) continue;
        if (!allowsImpact(this, weaponInfo, attackerTeam, g.owner)) continue;
        const d = Math.hypot(g.x - wx, g.z - wz);
        if (d <= radius + (g.radius || 2.2)) {
          const garMult =
            weaponInfo && 'bonusVsGarrison' in weaponInfo && weaponInfo.bonusVsGarrison
              ? weaponInfo.bonusVsGarrison
              : 1.0;
          this.worldMechanics.damageGarrison(
            g.id,
            splashDmg * garMult * (1.0 - COMBAT_RULES.splash.garrisonFalloff * clamp(d / (radius + 2.2), 0, 1)),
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
          this.worldMechanics.damageBridge(
            b.id,
            splashDmg * COMBAT_RULES.splash.bridgeMult,
            weaponInfo,
            attacker?.team
          );
        }
      }
      for (let i = 0; i < this.worldMechanics.collapsibleChokes.length; i++) {
        const c = this.worldMechanics.collapsibleChokes[i];
        if (!c || c.state !== 'intact') continue;
        const d = Math.hypot(c.x - wx, c.z - wz);
        if (d <= radius + 2.8) {
          this.worldMechanics.damageChoke(
            c.id,
            splashDmg * COMBAT_RULES.splash.chokeMult,
            attacker,
            resolveProjectileKind(weaponInfo, attacker)
          );
        }
      }
    }
    if (this.hazards?.streetTransformers) {
      for (let i = 0; i < this.hazards.streetTransformers.length; i++) {
        const st = this.hazards.streetTransformers[i];
        if (!st || st.destroyed || st.hp <= 0) continue;
        if (Math.hypot(st.x - wx, st.z - wz) <= radius + 1.6) {
          this.hazards.damageTransformer(st.id, splashDmg, attacker, resolveProjectileKind(weaponInfo, attacker));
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
    // Chitin Voltaic-Symbiont doctrine: friendly Chitin units ignore Voltaic chain-blast damage.
    if (meta.isCrystalBlast && this.strategy?.getDoctrineBonuses?.(unit.team)?.voltaicImmune) {
      return;
    }

    let finalAmount = amount;
    const unitFaction = this.teams[unit.team]?.faction;
    const behindWall = !meta.isRadiation && this.isUnitBehindFriendlyWall(unit);
    if (behindWall) {
      // Ironbloom Tier-3 Citadel walls grant -40% cover (0.6x); standard walls grant -30% (0.7x).
      const wallMult =
        unitFaction === 'ironbloom' && this.getWallTier(unit.team) >= 3
          ? FACTION_MECHANICS_CONSTANTS.ironbloom.citadelWallCoverMult
          : COMBAT_RULES.wall.coverMult;
      finalAmount *= wallMult;
    }
    if (!meta.isRadiation) {
      // Cover field (#112): every hit but radiation; does not stack with wall cover, the stronger applies
      const fieldMult = getCoverDamageMultiplier(this, unit);
      if (fieldMult < 1) {
        if (behindWall && unitFaction === 'ironbloom' && this.getWallTier(unit.team) >= 3) {
          finalAmount *= Math.min(1, fieldMult / FACTION_MECHANICS_CONSTANTS.ironbloom.citadelWallCoverMult);
        } else {
          finalAmount *= coverFieldMultiplierAfterWall(fieldMult, behindWall);
        }
      }
      // Ironbloom directional front (0.75x) / rear (1.15x) armor on heavy hulls
      if (!meta.bypassArmor && attacker && typeof attacker.x === 'number' && typeof attacker.z === 'number') {
        finalAmount *= getDirectionalArmorMultiplier(unit, { x: attacker.x, z: attacker.z }, unitFaction);
      }
      // Chitin Cocoon Morph shell damage reduction
      if (!meta.bypassArmor && (unit.morphArmorMult ?? 1.0) > 1.0) {
        finalAmount /= unit.morphArmorMult!;
      }
      // Chitin upg_rad_shield (Mycelial Carapace): +15% damage resistance while standing on Vitrix roots/crystals
      if (
        unitFaction === 'chitin' &&
        !unit.flying &&
        this.crystalSim &&
        this.teams[unit.team]?.research?.has('upg_rad_shield')
      ) {
        const tx = clamp(Math.floor(unit.x / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(unit.z / TILE_SIZE), 0, MAP_SIZE - 1);
        const cIdx = tz * MAP_SIZE + tx;
        if (
          this.crystalSim.roots[cIdx] > FACTION_MECHANICS_CONSTANTS.chitin.carapaceRootThreshold ||
          this.crystalSim.amount[cIdx] > 0
        ) {
          finalAmount *= FACTION_MECHANICS_CONSTANTS.chitin.carapaceDamageMult;
        }
      }
      // Corrosive Bile (+12%/stack) and Ironbloom Thermal Recon (+15%) vulnerability multipliers
      finalAmount *= getCorrosionDamageTakenMult(unit) * getThermalVulnerabilityMult(unit);
    }
    const armorMult =
      (this.relics?.getTeamBonuses?.(unit.team)?.armorMult ?? 1.0) *
      (this.strategy?.getDoctrineBonuses?.(unit.team)?.armorMult ?? 1.0) *
      (this.strategy?.getLeviathanAura?.(unit)?.armorMult ?? 1.0);
    if (armorMult > 1.0 && !meta.isRadiation && !meta.bypassArmor) {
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
        this._emitAudioEvent({ kind: 'shield_break', wx: unit.x, wz: unit.z, team: unit.team });
      }
      if (finalAmount <= 0) return;
    }
    let shieldAbsorbed = 0;
    if (!meta.isRadiation && (unit.shieldHp ?? 0) > 0) {
      const prevShield = unit.shieldHp ?? 0;
      finalAmount = absorbPersonalShield(unit, finalAmount, meta);
      shieldAbsorbed = Math.max(0, prevShield - (unit.shieldHp ?? 0));
      if (shieldAbsorbed > 0) {
        this.legends?.hurt(unit);
        this._emitAudioEvent({
          kind: unit.shieldHp ? 'aegis_pulse' : 'shield_break',
          wx: unit.x,
          wz: unit.z,
          team: unit.team,
        });
      }
      if (finalAmount <= 0) {
        if (shieldAbsorbed > 0 && !unit.isDecoy) {
          awardUnitVetXp(this, attacker, unit.team, shieldAbsorbed);
          alertPatrol(this, unit, attacker);
        }
        if (
          shieldAbsorbed > 0 &&
          this.waveSurvival &&
          attacker &&
          attacker.team !== undefined &&
          this.teams[unit.team]?.isWaveDirector &&
          !this.teams[attacker.team]?.isWaveDirector
        ) {
          this.waveSurvival.onDamageDealt?.(attacker.team, shieldAbsorbed);
        }
        recordLastHitInfo(unit, this.tick, attacker, meta);
        return;
      }
    }
    const prevHp = unit.hp;
    if (this.legends?.active) finalAmount = this.legends.intercept(unit, attacker, finalAmount);
    if (finalAmount > 0) this.legends?.hurt(unit);
    // Round only at the damage boundary. Sub-nanopoint variation from terrain
    // and angular falloff must not affect a later lethal hit.
    unit.hp = Math.round((unit.hp - finalAmount) * 1e9) / 1e9;
    noteHullDamage(this, unit, finalAmount);
    const realUnitDamage = Math.min(prevHp, finalAmount) + shieldAbsorbed;
    if (realUnitDamage > 0 && !unit.isDecoy && !meta.isRadiation) {
      awardUnitVetXp(this, attacker, unit.team, realUnitDamage);
      alertPatrol(this, unit, attacker);
    }
    if (unit.hp > 0 && !meta.isRadiation && !this.legends?.special(unit.id)) {
      tryTriggerMirageDecoy(this as unknown as FactionMechanicsSimLike, unit);
    }
    if (
      this.waveSurvival &&
      attacker &&
      attacker.team !== undefined &&
      this.teams[unit.team]?.isWaveDirector &&
      !this.teams[attacker.team]?.isWaveDirector
    ) {
      this.waveSurvival.onDamageDealt?.(attacker.team, realUnitDamage);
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
        this.damageUnitRepairDrone(nearestDrone, finalAmount * COMBAT_RULES.attack.droneCollateralMult, attacker);
      }
    }
    if (!meta.isRadiation) {
      unit.hitFlash = 1.0;
    }
    recordLastHitInfo(unit, this.tick, attacker, meta);
    const lt = this.localTeam ?? 0;
    if (unit.team === lt && !meta.isRadiation) {
      this.pushAlert('attack', 'UNDER ATTACK!', unit.x, unit.z, lt, { key: 'alert.underAttack' });
      if (this._simInitialized) {
        if (unit.type === 'harvester') {
          const harvName = getDefName(UNITS.harvester, this._getTeamFactionId(unit.team)).toUpperCase();
          this.pushAlertPing('unit_attack', unit.x, unit.z, `${harvName} UNDER ATTACK`, 'harvester_under_attack', 5.5, {
            textKey: 'alert.harvesterUnderAttack',
            textParams: { unit: harvName },
          });
        } else {
          this.pushAlertPing('unit_attack', unit.x, unit.z, 'UNIT UNDER ATTACK', 'unit_under_attack', 5.5, {
            textKey: 'alert.unitUnderAttack',
          });
        }
      }
    }
    if (unit.hp <= 0) {
      unit.hp = 0;
      this.killUnit(unit, attacker, resolveProjectileKind(meta, attacker));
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
    const proj = meta?.projectile || attacker?.weapon?.projectile || '';
    const attackerType = attacker?.type || meta?.attackerType || '';
    if (BUILDINGS[building.type]?.isWall) {
      const isSiegeHit =
        proj === 'mortar' ||
        proj === 'artillery' ||
        proj === 'catalyst' ||
        attackerType === 'siege' ||
        attackerType === 'leviathan';
      const isLightHit =
        proj === 'tracer' ||
        proj === 'chem' ||
        proj === 'swarm' ||
        proj === 'laser' ||
        proj === 'emp' ||
        proj === 'emp_pulse' ||
        attackerType === 'skimmer';
      const wall = COMBAT_RULES.wall;
      const armorMult = isSiegeHit ? wall.siegeMult : isLightHit ? wall.lightMult : wall.directMult;
      const tier = building.wallTier || 1;
      const tierMult = tier >= 3 ? wall.tier3Mult : tier === 2 ? wall.tier2Mult : 1.0;
      finalAmount *= armorMult * tierMult;
      if ((building.armorFractureTimer ?? 0) > 0) {
        finalAmount *= wall.fracturedMult;
      }
    } else if (!meta?.bypassArmor) {
      const isTrueSiege =
        proj === 'mortar' ||
        proj === 'artillery' ||
        proj === 'catalyst' ||
        attackerType === 'siege' ||
        attackerType === 'leviathan';
      if (!isTrueSiege) {
        if (proj === 'flame' || proj === 'chem') {
          finalAmount *= STRUCTURE_BREACHER_MULT;
        } else if (
          proj === 'tracer' ||
          proj === 'swarm' ||
          proj === 'emp' ||
          proj === 'emp_pulse' ||
          proj === 'laser' ||
          attackerType === 'skimmer'
        ) {
          finalAmount *= STRUCTURE_SMALL_ARMS_MULT;
        } else if (proj === 'missile' && attackerType === 'rocket') {
          finalAmount *= STRUCTURE_ROCKET_MULT;
        } else if (proj === 'shell' || proj === 'rail' || proj === 'prism' || proj === 'missile') {
          finalAmount *= STRUCTURE_DIRECT_ARMOR_MULT;
        }
      }
    }
    finalAmount *= getCorrosionDamageTakenMult(building) * getThermalVulnerabilityMult(building);
    if (this.strategy?.isBuildingLockedDown?.(building)) {
      finalAmount *= COMBAT_RULES.structure.lockdownMult;
    }
    const bastionArmor = this.strategy?.getAdjacencyBonus?.(building)?.bastionArmorMult ?? 1.0;
    if (bastionArmor > 1.0) {
      finalAmount /= bastionArmor;
    }
    if (this.strategy?.absorbDomeDamage) {
      finalAmount = this.strategy.absorbDomeDamage(building, finalAmount).remainingDmg;
      if (finalAmount <= 0) return;
    }
    let shieldAbsorbed = 0;
    if (building.type !== 'aegis_dome' && (building.shieldHp ?? 0) > 0) {
      const prevShield = building.shieldHp ?? 0;
      finalAmount = absorbPersonalShield(building, finalAmount, meta);
      shieldAbsorbed = Math.max(0, prevShield - (building.shieldHp ?? 0));
      if (shieldAbsorbed > 0) {
        this._emitAudioEvent({
          kind: building.shieldHp ? 'aegis_pulse' : 'shield_break',
          wx: building.x,
          wz: building.z,
          team: building.team,
        });
      }
      if (finalAmount <= 0) {
        if (shieldAbsorbed > 0) {
          awardUnitVetXp(this, attacker, building.team, shieldAbsorbed);
          alertPatrol(this, building, attacker);
        }
        recordLastHitInfo(building, this.tick, attacker, meta);
        return;
      }
    }
    const prevHp = building.hp;
    if (this.legends?.active) finalAmount = this.legends.intercept(building, attacker, finalAmount);
    building.hp -= finalAmount;
    const realBuildingDamage = Math.min(prevHp, finalAmount) + shieldAbsorbed;
    if (realBuildingDamage > 0) {
      awardUnitVetXp(this, attacker, building.team, realBuildingDamage);
      alertPatrol(this, building, attacker);
    }
    building.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
    building.selfRepairActive = false;
    building.hitFlash = 1.0;
    recordLastHitInfo(building, this.tick, attacker, meta);
    const lt = this.localTeam ?? 0;
    if (building.team === lt) {
      this.pushAlert('attack', 'BASE UNDER ATTACK!', building.x, building.z, lt, { key: 'alert.baseUnderAttack' });
      if (this._simInitialized) {
        // A yard hit keeps its ping, toast and sound; yard_under_attack / yard_critical own the yard's voice
        this.pushAlertPing('attack', building.x, building.z, 'BASE UNDER ATTACK', 'under_attack', undefined, {
          voiced: building.type !== 'yard',
          textKey: 'alert.baseUnderAttackPing',
        });
      }
    }
    if (building.hp <= 0) {
      building.hp = 0;
      this.killBuilding(building, attacker, resolveProjectileKind(meta, attacker));
    }
  },

  killUnit(
    this: Simulation,
    unit: SimUnitState,
    attacker: AttackerLike | null = null,
    projectile = attacker?.weapon?.projectile
  ): void {
    if (unit._deadHandled) return;
    unit._deadHandled = true;
    if (unit.type === 'logistics') loseFlight(this, unit);
    this._clearUnitRepairDronesForOwner(unit.id, true);
    unit.hp = 0;
    // Glassbone Mirage Decoys vanish cleanly without kill stats, wreckage, or bounties.
    if (unit.isDecoy) {
      this.pushEffect({
        type: 'emp_ring',
        x: unit.x,
        y: unit.y + 0.6,
        z: unit.z,
        radius: 1.8,
        color: '#6ff6ff',
        life: 0.35,
        maxLife: 0.35,
      });
      return;
    }
    if (unit.passengers?.length) losePassengers(this, unit, attacker);
    // Unit Death Vision Linger: losing a real unit briefly holds 6-tile vision for 2.5s.
    if (unit.team >= 0 && !unit.isBroodling && unit.type !== 'broodling' && !this.teams[unit.team]?.isWaveDirector) {
      this.addVisionReveal(unit.team, unit.x, unit.z, 6, 2.5, 'death');
    }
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
    recordKillCredit(this, attacker, unit.team);
    this.waveSurvival?.onHostileKilled?.(unit, attacker);

    const finish = finishAt(this, unit.x, unit.z, projectile);
    // The hole keeps what it kills: no wreck, no salvage and no crash site.
    const swallowed = finish === FINISH.gravity;
    beginUnitBreakup(this, unit, finish, combatCueTeam(attacker));
    const blastProfile = this._getBlastProfile(unit);
    const isVehicle = unit.category === 'vehicle';
    const support = isSupportVehicle(unit.type);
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
      destruction: unitDestruction(unit, big),
      finish,
      loadFraction: unit.type === 'harvester' ? clamp(unit.cargo / Math.max(1, unit.cargoCapacity), 0, 1) : undefined,
      variant: unit.type === 'harvester' && unit.cargo > 0 ? unit.cargoVariant || CRYSTAL_VIRIDIAN : undefined,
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
      if (!unit.flying) recoverVehicleScrap(this, unit, attacker?.team);
      this.pushAudioEvent('explosion', {
        x: unit.x,
        z: unit.z,
        radius: fxRadius,
        big,
        team: combatCueTeam(attacker),
        victimTeam: unit.team,
      });
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: blastProfile,
        size: big ? 'large' : isVehicle ? 'medium' : 'small',
        faction: this._getTeamFactionId(unit.team),
        team: combatCueTeam(attacker),
        victimTeam: unit.team,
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
    }
    // Aircraft leave ground debris and deal collateral damage only on impact.
    if (isVehicle && !unit.flying && !swallowed) {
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
      } else if (!support) {
        this._damageNearbyProps(unit.x, unit.z, 2.8, 30, attacker);
      }
    }

    if (unit.type === 'harvester' && unit.cargo > 0) {
      this._scatterCrystalBurst(unit.x, unit.z, unit.cargoVariant || CRYSTAL_VIRIDIAN, 0, 38);
      if (!swallowed) spillCargo(this, unit);
    }
    const pile =
      !unit.flying && !swallowed && !this.legends?.special(unit.id)
        ? dropUnitSalvage(this, unit, isVehicle, attacker?.team)
        : null;
    this.legends?.onDeath(unit, pile?.id);
    const mechSim = this as unknown as FactionMechanicsSimLike;
    // A support chassis cannot be converted into an offensive death burst by a doctrine.
    if (!unit.flying && !support) triggerRustbornNitroCoreBlast(mechSim, unit, attacker);
    awardRustbornRaidBounty(mechSim, unit, attacker);
    claimRustbornBountyMark(mechSim, unit);
    if (!support) spawnChitinDeathSporelings(mechSim, unit);
    digestChitinBiomass(mechSim, unit, attacker);
    this.relics?.onUnitDeath?.(unit);
    if (!unit.flying && !support && isVolatileWreck(this, unit.team)) {
      this._applyCollateralAoE(unit.x, unit.z, 3.2, 65, unit, unit.id, 0, true);
    }
  },

  killBuilding(
    this: Simulation,
    building: SimBuildingState,
    attacker: AttackerLike | null = null,
    projectile = attacker?.weapon?.projectile
  ): void {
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
    recordKillCredit(this, attacker, building.team);

    const finish = finishAt(this, building.x, building.z, projectile);
    beginBreakup(this, building, attacker?.team, finish);
    const blastProfile = this._getBlastProfile(building);
    const expRadius = Math.max(building.w, building.h) * 1.6;
    this.pushEffect({
      type: 'explosion',
      blastProfile,
      destruction: 'building',
      finish,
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
    this.pushAudioEvent('explosion', {
      x: building.x,
      z: building.z,
      radius: expRadius,
      big: true,
      team: combatCueTeam(attacker),
      victimTeam: building.team,
    });
    this._emitAudioEvent({
      kind: 'explosion',
      blastKind: blastProfile,
      size: 'large',
      faction: this._getTeamFactionId(building.team),
      team: combatCueTeam(attacker),
      victimTeam: building.team,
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
    const swallowed = finish === FINISH.gravity;
    if (!swallowed) {
      this._pushRubble(building.x, building.z, clamp(Math.max(building.w, building.h) * 0.45, 0.85, 1.38));
    }
    this._applyCollateralAoE(building.x, building.z, 4.8, 50, attacker, building.id);
    this._damageNearbyProps(building.x, building.z, 5.2, 90, attacker);
    this._alertCivilians(building.x, building.z, 22);
    if (building.team === this.localTeam) {
      this._rebuildInfluenceField();
    }

    const def = resolveBuildingDef(building.type, this.teams[building.team]?.faction) || BUILDINGS[building.type];
    if (
      attacker &&
      attacker.team !== undefined &&
      this.isEnemyTeam(attacker.team, building.team) &&
      this.teams[attacker.team]
    ) {
      const wreckMult = this.getFaction(attacker.team).wreckRecoveryMult ?? 1.0;
      const salvageScrap = Math.round(((def?.tier ?? 1) >= 3 ? 45 : 25) * wreckMult);
      depositKillRecoveryScrap(this, attacker.team, salvageScrap, building.x, building.y + 3.0, building.z, 1.3);
    }
    if (def?.volatileOnDeath) {
      this._scatterCrystalBurst(building.x, building.z, CRYSTAL_VOLTAIC, 5, 45);
    }
    if ((def?.alloyCost || 0) > 0 && !swallowed) {
      this._dropWreckageScrap(building.x, building.z, Math.max(12, Math.round(def.alloyCost * 0.15)));
    }
    this.relics?.releaseFromBuilding?.(building, 'destroyed');
    if (this.tacticalGauntlet?.active) {
      this.tacticalGauntlet.onPowerGridChanged?.();
    }
    const mechSim = this as unknown as FactionMechanicsSimLike;
    triggerMoltenSlagBreach(mechSim, building, attacker);
    awardRustbornRaidBounty(mechSim, building, attacker);
    claimRustbornBountyMark(mechSim, building);
    if (building.type === 'sleeper') {
      spawnChitinDeathSporelings(mechSim, building);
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

    ensureUnitSpatialGrid(this);
    const matched = this._aoeUnitsBuf;
    matched.length = 0;
    const r2 = radius * radius;
    forEachSpatialUnitInRadius(this, wx, wz, radius, this._unitGridGroundCells, (u) => {
      if (!u || u.hp <= 0) return;
      const dx = u.x - wx;
      const dz = u.z - wz;
      if (dx * dx + dz * dz <= r2) matched.push(u);
    });
    if (matched.length > 1) matched.sort((a, b) => (a._simIdx ?? 0) - (b._simIdx ?? 0));
    for (let i = 0; i < matched.length; i++) {
      const u = matched[i];
      const d = Math.hypot(u.x - wx, u.z - wz);
      this.damageUnit(u, blastDamage * (1 - 0.5 * (d / radius)), null, { isCrystalBlast: true });
    }

    this.createCrater(wx, wz, 3.4, 0.95);
    this._damageNearbyProps(wx, wz, radius, blastDamage * COMBAT_RULES.splash.crystalPropMult, null);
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
      variant,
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
      if (!sf || sf.amount <= 0 || sf.hulkPieceId != null) continue;
      if (Math.hypot(sf.x - wx, sf.z - wz) <= 4.5) {
        sf.amount += amt;
        sf.maxAmount = Math.max(sf.maxAmount || sf.amount, sf.amount);
        return sf;
      }
    }
    if (!this.scrapFields) this.scrapFields = [];
    if (this.scrapFields.length >= 64 && this.scrapFields.filter((sf) => sf.hulkPieceId == null).length >= 64)
      return null;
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
