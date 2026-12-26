import { allowsImpact, hostileTarget, hostileTeamsAtLaunch } from './targetRules.js';
/**
 * Weapon firing, projectile flight/interception, and projectile detonation.
 */

import { popupText } from '../simTextKeys.js';
import { withDeferredCargoSpills } from './cargoSpill.js';
import { TILE_SIZE, clamp } from '../../engine/math.js';
import {
  COMBAT_RULES,
  BUILDINGS,
  RECOIL_KICK,
  UNIT_FIRE_REVEAL_SEC,
  UNITS,
  VETERANCY,
  resolveBuildingDef,
  resolveUnitDef,
} from '../config.js';
import { detonateCrystal, CRYSTAL_VOLTAIC, type CrystalSimLike } from '../crystalSim.js';
import type { WeaponDef } from '../types.js';
import { WaveSurvivalSystem } from '../waveSurvivalSystem.js';
import type { SimBuildingState, SimProjectile, SimTarget, SimUnitState, Simulation } from '../simulation.js';
import { getStarshieldPositions } from './buildingsAndPowers.js';
import { combatCueTeam } from './combatCues.js';
import { airCombatSource, isAirOnly } from './airCombat.js';
import { canTargetHeavyDrone } from './logisticsTriage.js';
import {
  FACTION_MECHANICS_CONSTANTS,
  applyLinePiercingSabot,
  consumeCloakBurstMult,
  getSiegeAnchorModifiers,
  resolveGlassbonePrismRefraction,
  spawnSiegeAnchorSlagPool,
  type FactionMechanicsSimLike,
} from './factionMechanics.js';
import {
  ensureUnitSpatialGrid,
  forEachRadiusTile,
  forEachSpatialBuildingInRadius,
  forEachSpatialUnitInRadius,
} from './simHelpers.js';

function isIlluminatedByAlliedStarshield(sim: Simulation, team: number, x: number, z: number): boolean {
  const sats = sim.orbitalSats;
  if (!Array.isArray(sats) || sats.length === 0) return false;
  for (let t = 0; t < sats.length; t++) {
    const sat = sats[t];
    if (!sat || !sat.active || !sim.isAllyTeam(team, t)) continue;
    const satRTiles = sim.teams[t]?.research?.has('upg_sat_optics')
      ? FACTION_MECHANICS_CONSTANTS.aurelia.starshieldOpticsRadiusTiles
      : Math.round((sat.radiusTiles || 22) * FACTION_MECHANICS_CONSTANTS.aurelia.starshieldRadiusMult);
    const satRWorld = satRTiles * TILE_SIZE;
    const r2 = satRWorld * satRWorld;
    const nodes = getStarshieldPositions(sat);
    for (let k = 0; k < nodes.length; k++) {
      const dx = x - nodes[k].x;
      const dz = z - nodes[k].z;
      if (dx * dx + dz * dz <= r2) return true;
    }
  }
  return false;
}

function getTargetTier(sim: Simulation, target: SimTarget): number {
  if (target.kind === 'unit') {
    const fac = sim.teams[target.team]?.faction;
    return resolveUnitDef(target.type, fac)?.tier ?? UNITS[target.type]?.tier ?? 1;
  }
  if (target.kind === 'building') {
    const fac = sim.teams[target.team]?.faction;
    return resolveBuildingDef(target.type, fac)?.tier ?? BUILDINGS[target.type]?.tier ?? 1;
  }
  return 1;
}

function resolveGlassboneBeamHit(
  sim: Simulation,
  attacker: SimUnitState | SimBuildingState,
  weapon: WeaponDef,
  target: SimTarget,
  baseDmg: number,
  factionId: string | undefined
): { shotDmg: number; usedGlassbonePrism: boolean } {
  if (factionId !== 'glassbone' || (target.kind !== 'unit' && target.kind !== 'building')) {
    return { shotDmg: baseDmg, usedGlassbonePrism: false };
  }
  const refr = resolveGlassbonePrismRefraction(
    sim as unknown as FactionMechanicsSimLike,
    attacker,
    weapon,
    target,
    baseDmg
  );
  if (refr.feederCount > 0 || refr.splitTargetIds.length > 0) {
    sim._emitAudioEvent({
      kind: 'prism_refract',
      x: target.x,
      z: target.z,
      team: attacker.team,
      feeders: refr.feederCount,
      splits: refr.splitTargetIds.length,
    });
  }
  return { shotDmg: refr.amplifiedDmg, usedGlassbonePrism: true };
}

function detonateVoltaicCrystalsInSplash(
  sim: Simulation,
  wx: number,
  wz: number,
  splashRadius: number,
  powerMult: number,
  attacker: SimUnitState | SimBuildingState | SimTarget | null,
  alertCivilians: boolean
): void {
  const tile = sim.map.worldToTile(wx, wz);
  const rTiles = Math.ceil(splashRadius / TILE_SIZE);
  forEachRadiusTile(sim.map, tile.tx, tile.tz, rTiles, (cx, cz, idx) => {
    if (sim.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && sim.crystalSim.amount[idx] > 0) {
      const detCount = detonateCrystal(cx, cz, powerMult, sim as unknown as CrystalSimLike);
      if (detCount > 0) {
        const cw = sim.map.tileToWorld(cx, cz);
        sim.createCrater(cw.x, cw.z, 3.6, 0.52);
        sim._damageNearbyProps(cw.x, cw.z, 5.2, 65, attacker);
        if (alertCivilians) sim._alertCivilians(cw.x, cw.z, 18);
      }
    }
  });
}

export function advanceProjectileTrajectory(sim: Simulation, p: SimProjectile, dt: number): number {
  if (p.type !== 'mortar' && p.type !== 'artillery' && p.targetId) {
    const tgt = sim.findEntityById(p.targetId);
    if (tgt && !canTargetHeavyDrone(sim, p.team, tgt)) p.targetId = null;
    else if (tgt && tgt.hp > 0 && (tgt.flying || p.type !== 'missile' || !isAirOnly(p))) {
      p.tx = tgt.x;
      p.ty = tgt.y + (tgt.flying ? 0.1 : 0.6);
      p.tz = tgt.z;
    }
  }
  p.progress += dt / Math.max(0.05, p.duration || 0.2);
  const t = clamp(p.progress, 0, 1);
  if (p.type === 'swarm') {
    const dx = p.tx - p.startX;
    const dz = p.tz - p.startZ;
    const len = Math.hypot(dx, dz) || 1;
    const px = -dz / len;
    const pz = dx / len;
    const env = Math.sin(t * Math.PI);
    const weave = Math.sin(t * Math.PI * 3.0 + (p.weavePhase || 0)) * (p.weaveAmp || 1.4) * env;
    p.x = p.startX + dx * t + px * weave;
    p.z = p.startZ + dz * t + pz * weave;
    p.y = p.startY + (p.ty - p.startY) * t + env * (p.liftHeight || 2.6);
  } else {
    p.x = p.startX + (p.tx - p.startX) * t;
    p.z = p.startZ + (p.tz - p.startZ) * t;
    const arc =
      p.type === 'artillery'
        ? Math.sin(t * Math.PI) * 7.2
        : p.type === 'mortar'
          ? Math.sin(t * Math.PI) * 5.5
          : p.type === 'shell'
            ? Math.sin(t * Math.PI) * 0.7
            : p.type === 'missile'
              ? Math.sin(t * Math.PI) *
                (p.attackerType === 'sam' ? 1.85 : p.attackerType === 'interceptor' ? 0.95 : 0.55)
              : 0;
    p.y = p.startY + (p.ty - p.startY) * t + arc;
  }
  return t;
}

export const weaponsAndProjectilesMethods = {
  _interceptProjectilesInRadius(
    this: Simulation,
    wx: number,
    wz: number,
    radius: number,
    friendlyTeam: number,
    empDuration = COMBAT_RULES.status.defaultEmpPulseSec
  ): number {
    let killed = 0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      // A truce cannot disarm the pylon against a missile that can still hit it.
      if (!p || !p.interceptable || !allowsImpact(this, p, p.team, friendlyTeam)) continue;
      if (Math.hypot(p.x - wx, p.z - wz) <= radius) {
        this.pushEffect({
          type: 'emp_zap',
          blastProfile: 'emp_plasma',
          x: p.x,
          y: p.y ?? 1.5,
          z: p.z,
          radius: 1.1,
          life: 0.35,
          maxLife: 0.35,
        });
        this.projectiles.splice(i, 1);
        killed++;
      }
    }
    for (let i = this.activeSwarms.length - 1; i >= 0; i--) {
      const s = this.activeSwarms[i];
      if (!s || !this.isEnemyTeam(friendlyTeam, s.team)) continue;
      if (Math.hypot(s.x - wx, s.z - wz) <= radius + 1.2) {
        this.pushEffect({
          type: 'emp_zap',
          blastProfile: 'emp_plasma',
          x: s.x,
          y: s.y ?? 1.8,
          z: s.z,
          radius: 1.6,
          life: 0.42,
          maxLife: 0.42,
        });
        const launcher = this.findEntityById(s.launcherId);
        if (launcher && launcher.hp > 0 && (launcher.kind === 'unit' || launcher.kind === 'building')) {
          launcher.droneDeployed = Math.max(0, (launcher.droneDeployed || 0) - (s.maxCount || s.count || 0));
        }
        this.activeSwarms.splice(i, 1);
        killed++;
      }
    }
    for (let i = this.repairDrones.length - 1; i >= 0; i--) {
      const d = this.repairDrones[i];
      if (!d || d.hp <= 0 || !this.isEnemyTeam(friendlyTeam, d.team)) continue;
      if (Math.hypot(d.x - wx, d.z - wz) <= radius + 1.0) {
        this.damageRepairDrone(d, COMBAT_RULES.status.empDroneDamage, null);
        if (d.hp <= 0) killed++;
        else if (d.ownerUnitId != null) {
          d.empTimer = Math.max(d.empTimer ?? 0, empDuration);
          d.beamActive = false;
        }
      }
    }
    for (let i = this.unitRepairDrones.length - 1; i >= 0; i--) {
      const d = this.unitRepairDrones[i];
      if (!d || d.hp <= 0 || !this.isEnemyTeam(friendlyTeam, d.team)) continue;
      if (Math.hypot(d.x - wx, d.z - wz) <= radius + 1.0) {
        this.damageUnitRepairDrone(d, COMBAT_RULES.status.empDroneDamage, null);
        killed++;
      }
    }
    return killed;
  },

  _fireWeapon(this: Simulation, attacker: SimUnitState | SimBuildingState, weapon: WeaponDef, target: SimTarget): void {
    if (!hostileTarget(this, attacker.team, target) || !canTargetHeavyDrone(this, attacker.team, target)) return;
    if (weapon.airOnly && !target.flying) return;
    // Finite drone magazine check BEFORE triggering cooldown or muzzle flash
    if (weapon.projectile === 'swarm') {
      const avail = Math.floor(attacker.droneReserve || 0);
      if (avail < COMBAT_RULES.attack.minimumSortie) {
        attacker.cooldown = COMBAT_RULES.attack.emptyMagazineRetrySec;
        return;
      }
    }

    const ts = this.teams[attacker.team];
    const relicBonuses = this.relics?.getTeamBonuses?.(attacker.team);
    const stratDir = this.strategy?.getDirectiveBonuses?.(attacker.team);
    const stratDoc = this.strategy?.getDoctrineBonuses?.(attacker.team);
    const stratAdj = attacker.kind === 'building' ? this.strategy?.getAdjacencyBonus?.(attacker) : null;
    const obeliskRateMult =
      attacker.kind === 'building' && attacker.type === 'obelisk' && ts?.research?.has('upg_power_grid')
        ? COMBAT_RULES.research.obeliskRateMult
        : 1.0;
    const aiRateMult = ts?.research?.has('upg_ai_telemetry') ? COMBAT_RULES.research.telemetryRateMult : 1.0;
    const relicDefRateMult = attacker.kind === 'building' ? (relicBonuses?.defenseFireRateMult ?? 1.0) : 1.0;
    const scrapRateMult =
      attacker.kind === 'unit' && (attacker.scrapTier ?? 0) >= 1
        ? (attacker.scrapRofMult ?? FACTION_MECHANICS_CONSTANTS.rustborn.scrapTier1RofMult)
        : 1.0;
    let bastionRateMult = stratAdj?.bastionFireRateMult ?? 1.0;
    if (
      attacker.kind === 'building' &&
      ts?.faction === 'ironbloom' &&
      bastionRateMult === 1.0 &&
      (attacker.furnaceStacks ?? 0) > 0
    ) {
      bastionRateMult =
        attacker.furnaceStacks! >= 2
          ? FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier2RateMult
          : FACTION_MECHANICS_CONSTANTS.ironbloom.furnaceTier1RateMult;
    }
    const stratRateMult = (stratDir?.rofMult ?? 1.0) * bastionRateMult * scrapRateMult;
    attacker.cooldown = weapon.cooldown / (obeliskRateMult * aiRateMult * relicDefRateMult * stratRateMult);
    attacker.recoil = RECOIL_KICK;
    if (attacker.kind === 'unit') attacker.firingRevealTimer = UNIT_FIRE_REVEAL_SEC;

    // Fire-from-Fog Reveal: shooting at an enemy reveals the firing position for 3.0s (4-tile radius).
    const attackerIsDecoy = attacker.kind === 'unit' && Boolean(attacker.isDecoy);
    const targetOwner = (target as { owner?: unknown }).owner;
    const victimTeam =
      typeof target.team === 'number' ? target.team : typeof targetOwner === 'number' ? targetOwner : -1;
    if (
      !attackerIsDecoy &&
      attacker.team >= 0 &&
      victimTeam >= 0 &&
      attacker.team !== victimTeam &&
      !this.isAllyTeam(attacker.team, victimTeam)
    ) {
      this.addVisionReveal(
        victimTeam,
        attacker.x,
        attacker.z,
        COMBAT_RULES.attack.revealRadius,
        COMBAT_RULES.attack.revealDurationSec,
        'fire'
      );
    }

    // Ironbloom Redline Turrets (furnaceStacks >= 2) gain incendiary burn on shots.
    const redlineBurn =
      attacker.kind === 'building' && ts?.faction === 'ironbloom' && (attacker.furnaceStacks ?? 0) >= 2;
    const effWeapon: WeaponDef = redlineBurn
      ? {
          ...weapon,
          burnDps: Math.max(weapon.burnDps ?? 0, FACTION_MECHANICS_CONSTANTS.ironbloom.redlineBurnDps),
          burnDuration: Math.max(weapon.burnDuration ?? 0, FACTION_MECHANICS_CONSTANTS.ironbloom.redlineBurnSec),
        }
      : weapon;

    const faction = this.getFaction(attacker.team);
    const ammoMult = ts?.research?.has('upg_voltaic_ammo') ? COMBAT_RULES.research.voltaicAmmoMult : 1.0;
    const vetDmgMult = attacker.kind === 'unit' ? VETERANCY[attacker.vetRank || 0]?.dmgMult || 1.0 : 1.0;
    const hgBonus = this.worldMechanics?.getHighGroundBonus?.(attacker, target);
    const relicDefDmgMult = attacker.kind === 'building' ? (relicBonuses?.defenseDamageMult ?? 1.0) : 1.0;
    const leviAura = attacker.kind === 'unit' ? (this.strategy?.getLeviathanAura?.(attacker)?.damageMult ?? 1.0) : 1.0;
    const blueprintMult = this.strategy?.getBlueprintBuff?.(attacker.team)?.damageMult ?? 1.0;
    const wonderDmgMult =
      attacker.kind === 'unit' ? (this.strategy?.getWonderBonuses?.(attacker.team)?.damageMult ?? 1.0) : 1.0;
    const ambushMult =
      attacker.kind === 'building' && attacker.type === 'sleeper' && (attacker.ambushShotsRemaining || 0) > 0
        ? (effWeapon.ambushBonusMult ?? COMBAT_RULES.attack.defaultAmbushMult)
        : 1.0;
    if (attacker.kind === 'building' && ambushMult > 1.0) {
      attacker.ambushShotsRemaining = Math.max(0, (attacker.ambushShotsRemaining || 0) - 1);
      (this.sleepers as { markNetDirty?: () => void } | undefined)?.markNetDirty?.();
    }
    const hazAccMult = this.hazards?.getAccuracyMult?.(attacker) ?? 1.0;
    const overdriveDmgMult =
      ts?.isWaveDirector && this.waveSurvival
        ? WaveSurvivalSystem.computeOverdriveStatMult(this.waveSurvival.wave)
        : 1.0;
    const cloakBurstMult = attacker.kind === 'unit' ? consumeCloakBurstMult(attacker, stratDoc) : 1.0;
    const decoyDmgMult =
      attacker.kind === 'unit' && attacker.isDecoy
        ? (attacker.decoyDamageMult ?? FACTION_MECHANICS_CONSTANTS.glassbone.mirageDecoyDamageMult)
        : 1.0;
    const orbitalMirrorDmgMult =
      (attacker.orbitalMirrorTimer ?? 0) > 0
        ? (attacker.orbitalMirrorDmgMult ?? FACTION_MECHANICS_CONSTANTS.glassbone.orbitalMirrorDmgMult)
        : 1.0;
    const blindFlashDmgMult = (attacker.blindFlashTimer ?? 0) > 0 ? COMBAT_RULES.status.blindFlashDamageMult : 1.0;
    const scrapDmgMult =
      attacker.kind === 'unit' && (attacker.scrapTier ?? 0) >= 2
        ? (attacker.scrapDmgMult ?? FACTION_MECHANICS_CONSTANTS.rustborn.scrapTier2DmgMult)
        : 1.0;
    const eliteAntiHeavyMult =
      ts?.faction === 'aurelia' && stratDoc?.eliteAntiHeavy && getTargetTier(this, target) >= 3
        ? FACTION_MECHANICS_CONSTANTS.aurelia.eliteAntiHeavyMult
        : 1.0;
    const starshieldLockMult =
      ts?.faction === 'aurelia' && isIlluminatedByAlliedStarshield(this, attacker.team, target.x, target.z)
        ? FACTION_MECHANICS_CONSTANTS.aurelia.starshieldLockMult
        : 1.0;
    const dmg =
      effWeapon.damage *
      faction.damageMult *
      ammoMult *
      vetDmgMult *
      (hgBonus?.damageMult ?? hgBonus?.dmgMult ?? 1.0) *
      relicDefDmgMult *
      (stratDoc?.damageMult ?? 1.0) *
      leviAura *
      blueprintMult *
      wonderDmgMult *
      ambushMult *
      hazAccMult *
      overdriveDmgMult *
      cloakBurstMult *
      decoyDmgMult *
      orbitalMirrorDmgMult *
      blindFlashDmgMult *
      scrapDmgMult *
      eliteAntiHeavyMult *
      starshieldLockMult;

    const isFlyingAttacker = attacker.kind === 'unit' && attacker.flying;
    const muzzleDist = attacker.kind === 'building' ? 0.9 : (attacker.radius || 0.5) + 0.5;
    const muzzleY = attacker.y + (attacker.kind === 'building' ? 2.6 : isFlyingAttacker ? 0.2 : 1.1);
    const mx = attacker.x + Math.sin(attacker.turretYaw) * muzzleDist;
    const mz = attacker.z + Math.cos(attacker.turretYaw) * muzzleDist;
    const airSource = airCombatSource(attacker.type);

    this.pushEffect({
      type: 'muzzle',
      team: attacker.team,
      sourceUnitId: attacker.kind === 'unit' ? attacker.id : undefined,
      x: mx,
      y: muzzleY,
      z: mz,
      yaw: attacker.turretYaw,
      projectile: airSource ?? weapon.projectile,
      life: 0.12,
      maxLife: 0.12,
    });
    if (weapon.projectile !== 'swarm') {
      this._emitAudioEvent({
        kind: 'weapon',
        weaponType: airSource ?? weapon.projectile,
        ...(weapon.projectile === 'rail' || weapon.projectile === 'prism' ? { tx: target.x, tz: target.z } : {}),
        faction: this._getTeamFactionId(attacker.team),
        team: attacker.team,
        victimTeam: combatCueTeam(target),
        wx: mx,
        wz: mz,
      });
    }

    // Aegis EMP Pylon microwave dome: intercepts hostile swarms/missiles & EMP-stuns machines in radius
    if (weapon.projectile === 'emp_pulse') {
      const pulseR = this._getEffectiveRange(attacker.team, weapon);
      const gy = this.map.getHeightAtWorld(attacker.x, attacker.z);
      const killed = this._interceptProjectilesInRadius(
        attacker.x,
        attacker.z,
        pulseR,
        attacker.team,
        weapon.empDuration || COMBAT_RULES.status.defaultEmpPulseSec
      );

      ensureUnitSpatialGrid(this);
      const matched = this._aoeUnitsBuf;
      matched.length = 0;
      forEachSpatialUnitInRadius(this, attacker.x, attacker.z, pulseR + 2.5, this._unitGridCells, (u) => {
        if (!u || u.hp <= 0 || !this.isEnemyTeam(attacker.team, u.team)) return;
        const lim = pulseR + (u.radius || 0.5);
        const dx = u.x - attacker.x;
        const dz = u.z - attacker.z;
        if (dx * dx + dz * dz <= lim * lim) matched.push(u);
      });
      if (matched.length > 1) matched.sort((a, b) => (b._simIdx ?? 0) - (a._simIdx ?? 0));
      for (let i = 0; i < matched.length; i++) {
        const u = matched[i];
        u.empTimer = Math.max(u.empTimer || 0, weapon.empDuration || COMBAT_RULES.status.defaultEmpPulseSec);
        if (!attackerIsDecoy && attacker.team >= 0 && u.team >= 0 && u.team !== victimTeam) {
          this.addVisionReveal(
            u.team,
            attacker.x,
            attacker.z,
            COMBAT_RULES.attack.revealRadius,
            COMBAT_RULES.attack.revealDurationSec,
            'fire'
          );
        }
        this._applyWeaponDamage(u, dmg, weapon, attacker);
      }

      this.pushEffect({
        type: 'emp_dome',
        blastProfile: 'emp_plasma',
        x: attacker.x,
        y: gy + 0.35,
        z: attacker.z,
        radius: pulseR,
        shake: 0.22,
        life: 0.65,
        maxLife: 0.65,
      });
      this.lights.push({
        x: attacker.x,
        y: attacker.y + 3.0,
        z: attacker.z,
        r: 0.28,
        g: 0.88,
        b: 1.0,
        intensity: 3.4,
        radius: pulseR * 1.2,
        life: 0.24,
        maxLife: 0.24,
      });
      if (killed > 0) {
        this.popups.push({
          ...popupText('popup.swarmDown', { count: killed }),
          x: attacker.x,
          y: attacker.y + 3.4,
          z: attacker.z,
          team: attacker.team,
          color: '#2cf6ff',
          life: 1.2,
          maxLife: 1.2,
        });
      }
      this.pushAudioEvent('emp_pulse', { x: attacker.x, z: attacker.z, team: attacker.team, big: false });
      return;
    }

    // Maglev Rail-Tank hypersonic rail beam
    if (weapon.projectile === 'rail') {
      const ty = target.y + (target.flying ? 0.1 : 0.8);
      const railBeam = {
        kind: 'rail',
        x0: mx,
        y0: muzzleY + 0.15,
        z0: mz,
        x1: target.x,
        y1: ty,
        z1: target.z,
        team: attacker.team,
        life: 0.36,
        maxLife: 0.36,
      };
      this.beams.push(railBeam);
      this._recordNetEvent({ k: 'beam', ...railBeam });
      this.lights.push({
        x: mx,
        y: muzzleY + 0.5,
        z: mz,
        r: 0.35,
        g: 0.96,
        b: 1.0,
        intensity: 3.2,
        radius: 10.0,
        life: 0.16,
        maxLife: 0.16,
      });
      const { shotDmg: railDmg, usedGlassbonePrism } = resolveGlassboneBeamHit(
        this,
        attacker,
        effWeapon,
        target,
        dmg,
        ts?.faction
      );
      this._applyWeaponDamage(target, railDmg, effWeapon, attacker);
      if (
        effWeapon.piercingLine &&
        attacker.kind === 'unit' &&
        (target.kind === 'unit' || target.kind === 'building')
      ) {
        applyLinePiercingSabot(this as unknown as FactionMechanicsSimLike, attacker, effWeapon, target, railDmg);
      }
      const railChain = !usedGlassbonePrism ? this.relics?.getChainTarget?.(attacker, target) : null;
      if (railChain) {
        const cBeam = {
          kind: 'rail',
          x0: target.x,
          y0: ty,
          z0: target.z,
          x1: railChain.x,
          y1: railChain.y + (railChain.flying ? 0.1 : 0.8),
          z1: railChain.z,
          team: attacker.team,
          life: 0.3,
          maxLife: 0.3,
        };
        this.beams.push(cBeam);
        this._recordNetEvent({ k: 'beam', ...cBeam });
        this._applyWeaponDamage(railChain, railDmg * COMBAT_RULES.rail.chainMult, effWeapon, attacker);
      }
      this.createCrater(target.x, target.z, 2.0, 0.45);
      this._damageNearbyProps(
        target.x,
        target.z,
        Math.max(1.8, effWeapon.splash || 1.4),
        railDmg * COMBAT_RULES.rail.propMult,
        attacker
      );
      if (effWeapon.splash > 0) {
        this._applySplash(
          target.x,
          target.z,
          effWeapon.splash,
          railDmg * COMBAT_RULES.rail.splashMult,
          attacker,
          target.id,
          effWeapon
        );
        detonateVoltaicCrystalsInSplash(
          this,
          target.x,
          target.z,
          effWeapon.splash,
          COMBAT_RULES.rail.crystalMult,
          attacker,
          false
        );
      }
      this.pushAudioEvent('rail', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    if (weapon.projectile === 'prism') {
      const ty = target.y + 1.0;
      const prismBeam = {
        kind: 'prism',
        x0: mx,
        y0: muzzleY + (attacker.kind === 'building' ? 1.1 : 0),
        z0: mz,
        x1: target.x,
        y1: ty,
        z1: target.z,
        team: attacker.team,
        life: 0.3,
        maxLife: 0.3,
      };
      this.beams.push(prismBeam);
      this._recordNetEvent({ k: 'beam', ...prismBeam });
      this.lights.push({
        x: mx,
        y: muzzleY + 1.2,
        z: mz,
        r: 0.2,
        g: 0.95,
        b: 1.0,
        intensity: 3.0,
        radius: 9.0,
        life: 0.15,
        maxLife: 0.15,
      });
      const { shotDmg: prismDmg, usedGlassbonePrism } = resolveGlassboneBeamHit(
        this,
        attacker,
        effWeapon,
        target,
        dmg,
        ts?.faction
      );
      this._applyWeaponDamage(target, prismDmg, effWeapon, attacker);
      const prismChain = !usedGlassbonePrism ? this.relics?.getChainTarget?.(attacker, target) : null;
      if (prismChain) {
        const pChain = {
          kind: 'prism',
          x0: target.x,
          y0: ty,
          z0: target.z,
          x1: prismChain.x,
          y1: prismChain.y + (prismChain.flying ? 0.1 : 0.9),
          z1: prismChain.z,
          team: attacker.team,
          life: 0.28,
          maxLife: 0.28,
        };
        this.beams.push(pChain);
        this._recordNetEvent({ k: 'beam', ...pChain });
        this._applyWeaponDamage(prismChain, prismDmg * COMBAT_RULES.prism.chainMult, effWeapon, attacker);
      }
      this._damageNearbyProps(
        target.x,
        target.z,
        Math.max(1.6, effWeapon.splash || 1.0),
        prismDmg * COMBAT_RULES.prism.propMult,
        attacker
      );
      if (effWeapon.splash > 0) {
        this._applySplash(
          target.x,
          target.z,
          effWeapon.splash,
          prismDmg * COMBAT_RULES.prism.splashMult,
          attacker,
          target.id,
          effWeapon
        );
      }
      this.pushAudioEvent('prism', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    // Returning Autonomous Micro-Drone Swarm Sortie (outbound -> attacking -> returning -> redock)
    if (weapon.projectile === 'swarm') {
      const hasSwarmUpgrade = Boolean(ts?.research?.has('upg_swarm_ai'));
      const baseSortie = attacker.droneSortieSize || (attacker.kind === 'building' ? 18 : 24);
      const desiredCount = baseSortie + (hasSwarmUpgrade ? COMBAT_RULES.research.swarmBonusCount : 0);
      const count = Math.min(desiredCount, Math.floor(attacker.droneReserve || 0));
      if (count < COMBAT_RULES.attack.minimumSortie) {
        attacker.cooldown = COMBAT_RULES.attack.emptyMagazineRetrySec;
        return;
      }
      attacker.droneReserve = Math.max(0, (attacker.droneReserve || 0) - count);
      attacker.droneDeployed = (attacker.droneDeployed || 0) + count;

      const swarmSpeed = (weapon.speed || 20) * (hasSwarmUpgrade ? COMBAT_RULES.research.swarmSpeedMult : 1.0);
      const swarmSplash = (weapon.splash || 1.25) * (hasSwarmUpgrade ? COMBAT_RULES.research.swarmSplashMult : 1.0);
      const totalDmg = dmg * (weapon.salvoCount || 8) * (count / baseSortie);
      const startY = muzzleY + 0.6;
      const targetY = (target.y ?? this.map.getHeightAtWorld(target.x, target.z)) + (target.flying ? 0.2 : 0.9);

      this.activeSwarms.push({
        id: this._nextSwarmId++,
        launcherId: attacker.id,
        launcherIsBuilding: attacker.kind === 'building',
        team: attacker.team,
        faction: this.teams[attacker.team]?.faction || 'ironbloom',
        x: mx,
        y: startY,
        z: mz,
        prevX: mx,
        prevY: startY,
        prevZ: mz,
        launchX: mx,
        launchY: startY,
        launchZ: mz,
        targetId: target.id ?? null,
        targetPropId: target.kind === 'prop' ? (target.propId ?? null) : null,
        targetIsBuilding: target.kind === 'building',
        targetX: target.x,
        targetY,
        targetZ: target.z,
        count,
        maxCount: count,
        phase: 'outbound',
        timer: 0,
        attackDuration: 0.65,
        speed: swarmSpeed,
        splash: swarmSplash,
        totalDmg,
        dmgApplied: 0,
        lossMin: attacker.droneLossMin ?? 0.22,
        lossMax: attacker.droneLossMax ?? 0.35,
        targetLost: 0,
        lostSoFar: 0,
        sparkTimer: 0,
        weaveSeed: this.rng.range(0, Math.PI * 2),
        projectile: weapon.projectile,
        attackerType: attacker.type,
        canHitAir: !!weapon.canHitAir,
        bonusVsAir: weapon.bonusVsAir || 1.0,
        bonusVsVehicle: weapon.bonusVsVehicle || 1.0,
        bonusVsDroid: effWeapon.bonusVsDroid || 1.0,
        bonusVsBuilding: effWeapon.bonusVsBuilding || 1.0,
        corrosiveStacks: effWeapon.corrosiveStacks || 0,
      });

      this.pushAudioEvent('swarm', { x: mx, z: mz, team: attacker.team });
      this._emitAudioEvent({
        kind: 'drone_launch',
        faction: this._getTeamFactionId(attacker.team),
        team: attacker.team,
        victimTeam: combatCueTeam(target),
        wx: mx,
        wz: mz,
      });
      return;
    }

    this.pushAudioEvent('muzzle', { x: mx, z: mz, projectile: weapon.projectile, team: attacker.team });

    const dx = target.x - mx;
    const dz = target.z - mz;
    const dist = Math.hypot(dx, dz) || 1;
    const travelTime = dist / (weapon.speed || 25);

    const anchorSplashBonus = attacker.kind === 'unit' ? getSiegeAnchorModifiers(attacker).splashBonus : 0;
    const spawnsSlag =
      attacker.kind === 'unit' &&
      ts?.faction === 'ironbloom' &&
      ((attacker.type === 'siege' && Boolean(attacker.anchored)) ||
        (attacker.type === 'tank' && Boolean(stratDoc?.tankSlagPools)));

    const projEntry: SimProjectile & { bonusVsSiege?: number } = {
      hostileTeams: hostileTeamsAtLaunch(this, attacker.team),
      type: effWeapon.projectile,
      projectile: effWeapon.projectile,
      attackerType: attacker.type,
      team: attacker.team,
      attackerId: attacker.id,
      fromPurge: attacker.kind === 'unit' && attacker.type === 'purge',
      interceptable: effWeapon.projectile === 'missile',
      targetId: target.id,
      targetPropId: target.kind === 'prop' ? (target.propId ?? null) : null,
      x: mx,
      y: muzzleY,
      z: mz,
      prevX: mx,
      prevY: muzzleY,
      prevZ: mz,
      startX: mx,
      startY: muzzleY,
      startZ: mz,
      tx: target.x,
      ty: target.y + (target.flying ? 0.1 : 0.6),
      tz: target.z,
      speed: effWeapon.speed || 25,
      progress: 0,
      duration: Math.max(0.05, travelTime),
      damage: dmg,
      splash:
        (effWeapon.splash || 0) +
        anchorSplashBonus +
        (effWeapon.splash > 0 &&
        (effWeapon.projectile === 'mortar' ||
          effWeapon.projectile === 'artillery' ||
          effWeapon.projectile === 'shell' ||
          attacker.type === 'siege')
          ? (relicBonuses?.siegeSplashBonus ?? 0)
          : 0),
      empDuration: effWeapon.empDuration || 0,
      canHitAir: !!effWeapon.canHitAir,
      bonusVsAir: effWeapon.bonusVsAir || 1.0,
      bonusVsVehicle: effWeapon.bonusVsVehicle || 1.0,
      bonusVsDroid: effWeapon.bonusVsDroid || 1.0,
      bonusVsBuilding: effWeapon.bonusVsBuilding || 1.0,
      bonusVsSiege: effWeapon.bonusVsSiege,
      bonusVsGarrison: effWeapon.bonusVsGarrison,
      empShieldMult: effWeapon.empShieldMult,
      corrosiveStacks: effWeapon.corrosiveStacks,
      burnDps: effWeapon.burnDps,
      burnDuration: effWeapon.burnDuration,
      burnsVitrix: effWeapon.burnsVitrix,
      spawnsSlag,
    };
    this.projectiles.push(projEntry);
    if (!this.isNetClient) {
      const r1 = (n: number): number => Math.round(n * 10) / 10;
      const r2 = (n: number): number => Math.round(n * 100) / 100;
      this._recordNetEvent({
        k: 'proj',
        hostileTeams: projEntry.hostileTeams,
        attackerType: airSource,
        // The guest draws the flash on the visible shooter's animated barrel.
        id: attacker.kind === 'unit' ? attacker.id : undefined,
        kind: projEntry.type,
        team: projEntry.team,
        x0: r1(projEntry.startX),
        y0: r1(projEntry.startY),
        z0: r1(projEntry.startZ),
        x1: r1(projEntry.tx),
        y1: r1(projEntry.ty),
        z1: r1(projEntry.tz),
        dur: r2(projEntry.duration),
        ...(projEntry.splash > 0 ? { r: r1(projEntry.splash) } : {}),
        ...(typeof projEntry.targetId === 'number' ? { tid: projEntry.targetId } : {}),
      });
    }
  },

  _updateProjectiles(this: Simulation, dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p) continue;
      advanceProjectileTrajectory(this, p, dt);

      if (p.progress >= 1.0) {
        this._detonateProjectile(p);
        // Check bounds because _detonateProjectile on EMP can splice projectiles
        if (i < this.projectiles.length && this.projectiles[i] === p) {
          this.projectiles.splice(i, 1);
        } else {
          const idx = this.projectiles.indexOf(p);
          if (idx >= 0) this.projectiles.splice(idx, 1);
        }
      }
    }
  },

  _detonateProjectile: withDeferredCargoSpills(function (this: Simulation, p: SimProjectile): void {
    const attacker = this.findEntityById(p.attackerId);
    const target = this.findEntityById(p.targetId);
    const airOnly = isAirOnly(p);
    // Discard a legacy SAM shot aimed at a surface target before it reaches any damage path.
    if (airOnly && (p.targetPropId != null || (target && !target.flying))) return;

    if (p.targetPropId != null) {
      const prop = this._propById.get(p.targetPropId);
      if (prop && prop.state === 'intact') {
        const mult = p.bonusVsBuilding || 1.0;
        this.damageProp(prop, p.damage * mult, attacker, p.type);
      }
    }

    if (
      target &&
      target.hp > 0 &&
      allowsImpact(this, p, p.team, target.team) &&
      canTargetHeavyDrone(this, p.team, target, true)
    ) {
      const d = Math.hypot(target.x - p.tx, target.z - p.tz);
      if (d <= 2.2) {
        this._applyWeaponDamage(target, p.damage, p, attacker);
        if (p.empDuration > 0 && target.kind === 'unit') {
          target.empTimer = Math.max(target.empTimer || 0, p.empDuration);
        }
      }
    }

    if (airOnly) {
      if (p.splash > 0)
        this._applySplash(p.tx, p.tz, p.splash, p.damage * COMBAT_RULES.splash.projectileMult, attacker, target?.id, p);
      this.pushEffect({
        type: 'airburst',
        team: p.team,
        x: p.tx,
        y: p.ty,
        z: p.tz,
        radius: p.splash,
        life: 0.48,
        maxLife: 0.48,
      });
      // Route the aerial crack through the same visibility gate as the launch.
      this._emitAudioEvent({
        kind: 'weapon',
        weaponType: 'airburst',
        faction: this._getTeamFactionId(p.team),
        team: p.team,
        victimTeam: combatCueTeam(target),
        wx: p.tx,
        wz: p.tz,
      });
      return;
    }

    if (p.type === 'emp') {
      const empR = Math.max(2.6, p.splash || 3.2);
      const empDur = p.empDuration || COMBAT_RULES.status.defaultEmpImpactSec;
      this._interceptProjectilesInRadius(p.tx, p.tz, empR + 1.5, p.team, empDur);
      ensureUnitSpatialGrid(this);
      forEachSpatialUnitInRadius(this, p.tx, p.tz, empR + 2.5, this._unitGridCells, (u) => {
        if (!u || u.hp <= 0 || !allowsImpact(this, p, p.team, u.team)) return;
        const lim = empR + (u.radius || 0.5);
        const dx = u.x - p.tx;
        const dz = u.z - p.tz;
        if (dx * dx + dz * dz <= lim * lim) {
          u.empTimer = Math.max(u.empTimer || 0, empDur);
        }
      });
      forEachSpatialBuildingInRadius(this, p.tx, p.tz, empR + 4.0, (b) => {
        if (b.hp <= 0 || !allowsImpact(this, p, p.team, b.team)) return;
        const lim = empR + Math.max(b.w, b.h) * 0.6;
        const dx = b.x - p.tx;
        const dz = b.z - p.tz;
        if (dx * dx + dz * dz <= lim * lim) {
          b.empTimer = Math.max(b.empTimer || 0, empDur * COMBAT_RULES.status.empBuildingDurationMult);
        }
      });
      this.pushEffect({
        type: 'emp_dome',
        blastProfile: 'emp_plasma',
        x: p.tx,
        y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.35,
        z: p.tz,
        radius: empR,
        shake: 0.25,
        life: 0.48,
        maxLife: 0.48,
      });
      this._emitAudioEvent({ kind: 'emp_pulse', wx: p.tx, wz: p.tz, team: p.team });
    }

    // Heavy direct ordnance damages nearby destructible city props & craters ground
    const isHeavyArtillery = p.type === 'mortar' || p.type === 'artillery';
    if (isHeavyArtillery) {
      this.createCrater(p.tx, p.tz, p.type === 'artillery' ? 2.8 : 2.6, 0.65);
      this._damageNearbyProps(
        p.tx,
        p.tz,
        Math.max(1.8, p.splash || 3.0),
        p.damage * COMBAT_RULES.splash.explosivePropMult,
        attacker,
        p.type
      );
      this._alertCivilians(p.tx, p.tz, 18);
    } else if (p.type === 'shell') {
      this.createCrater(p.tx, p.tz, 1.8, 0.38);
      this._damageNearbyProps(
        p.tx,
        p.tz,
        Math.max(1.5, p.splash || 1.2),
        p.damage * COMBAT_RULES.splash.explosivePropMult,
        attacker,
        p.type
      );
    } else if (p.type === 'missile') {
      this.createCrater(p.tx, p.tz, 1.5, 0.38);
      this._damageNearbyProps(
        p.tx,
        p.tz,
        Math.max(1.4, p.splash || 1.2),
        p.damage * COMBAT_RULES.splash.lightPropMult,
        attacker,
        p.type
      );
    } else if (p.type === 'flame') {
      this._damageNearbyProps(
        p.tx,
        p.tz,
        Math.max(1.4, p.splash || 1.2),
        p.damage * COMBAT_RULES.splash.lightPropMult,
        attacker,
        p.type
      );
    }

    if (p.splash > 0) {
      this._applySplash(p.tx, p.tz, p.splash, p.damage * COMBAT_RULES.splash.projectileMult, attacker, target?.id, p);

      // Heavy explosive shells, mortars & artillery detonate Voltaic crystals
      if (p.type === 'shell' || isHeavyArtillery) {
        detonateVoltaicCrystalsInSplash(
          this,
          p.tx,
          p.tz,
          p.splash,
          isHeavyArtillery ? COMBAT_RULES.splash.artilleryCrystalMult : 1.0,
          attacker,
          true
        );
      }
    }

    if (p.type === 'flame' || isHeavyArtillery) {
      this.hazards?.triggerFlashBoil?.(p.tx, p.tz, Math.max(2.0, p.splash || 2.0));
    }

    // Ironbloom Siege Anchor & tankSlagPools doctrine: spawn burning molten slag pool on impact.
    if (p.spawnsSlag) {
      const spawned =
        attacker && attacker.kind === 'unit' && attacker.type === 'siege' && attacker.anchored
          ? spawnSiegeAnchorSlagPool(this as unknown as FactionMechanicsSimLike, attacker, p.tx, p.tz)
          : null;
      if (!spawned) {
        const C = FACTION_MECHANICS_CONSTANTS.ironbloom;
        if (!this.slagPools) this.slagPools = [];
        if (this.slagPools.length >= C.maxSlagPools) this.slagPools.shift();
        this._nextFactionMechId = (this._nextFactionMechId ?? 1) + 1;
        this.slagPools.push({
          id: this._nextFactionMechId,
          team: p.team,
          x: p.tx,
          z: p.tz,
          radius: C.siegeAnchorSlagRadius,
          life: C.siegeAnchorSlagDuration,
          maxLife: C.siegeAnchorSlagDuration,
          dps: C.slagDps,
          slowMult: C.slagSlowMult,
        });
      }
    }

    // Incendiary / defoliant weapons with burnsVitrix scorch Vitrix roots & crystals cleanly without detonating Voltaic.
    if (p.burnsVitrix && this.crystalSim) {
      const tile = this.map.worldToTile(p.tx, p.tz);
      const rTiles = Math.max(1, Math.ceil((p.splash || 2.0) / TILE_SIZE));
      let burned = false;
      forEachRadiusTile(this.map, tile.tx, tile.tz, rTiles, (_cx, _cz, idx) => {
        if (this.crystalSim.roots[idx] > 0) {
          this.crystalSim.roots[idx] = Math.max(0, this.crystalSim.roots[idx] - 0.45);
          if (this.crystalSim.roots[idx] <= 0.01) {
            this.crystalSim.roots[idx] = 0;
            this.crystalSim.rootVariant[idx] = 0;
          }
          burned = true;
        }
        if (this.crystalSim.amount[idx] > 0) {
          this.crystalSim.amount[idx] = Math.max(0, this.crystalSim.amount[idx] - 8);
          if (this.crystalSim.amount[idx] === 0) {
            this.crystalSim.variant[idx] = 0;
            this.crystalSim.growthScale[idx] = 0;
          }
          burned = true;
        }
      });
      if (burned) this.crystalSim.rebuildRenderData();
    }

    // Purge Droid chem splash slightly reduces crystal density without detonating Voltaic
    const attackerIsPurge = attacker && 'type' in attacker && attacker.type === 'purge';
    if (p.type === 'chem' && (p.fromPurge || attackerIsPurge)) {
      const tile = this.map.worldToTile(p.tx, p.tz);
      const rTiles = Math.max(0, Math.floor((p.splash || 0) / TILE_SIZE));
      let changed = false;
      forEachRadiusTile(this.map, tile.tx, tile.tz, rTiles, (_cx, _cz, idx) => {
        const amt = this.crystalSim.amount[idx];
        if (amt > 0) {
          this.crystalSim.amount[idx] = Math.max(0, amt - 4);
          if (this.crystalSim.amount[idx] === 0) {
            this.crystalSim.variant[idx] = 0;
            this.crystalSim.growthScale[idx] = 0;
          }
          changed = true;
        }
      });
      if (changed) this.crystalSim.rebuildRenderData();
    }

    const isExplosion = isHeavyArtillery || p.type === 'shell' || p.type === 'missile' || p.type === 'swarm';
    const fxRadius = Math.max(0.8, p.splash || 0.8);
    const fxProfile =
      isHeavyArtillery || p.type === 'shell'
        ? 'heavy_armor'
        : p.type === 'flame'
          ? 'fuel_thermobaric'
          : p.type === 'emp'
            ? 'emp_plasma'
            : p.type === 'missile' || p.type === 'swarm'
              ? 'heavy_armor'
              : undefined;
    const fxShake = isHeavyArtillery ? 0.42 : p.type === 'shell' ? 0.16 : 0;
    this.pushEffect({
      type: isExplosion
        ? 'explosion'
        : p.type === 'emp'
          ? 'emp_zap'
          : p.type === 'chem'
            ? 'chem_splash'
            : p.type === 'flame'
              ? 'flame_burst'
              : 'impact',
      blastProfile: fxProfile,
      ...(p.attackerType === 'gunship' ? { projectile: p.attackerType, team: p.team } : {}),
      toxic: p.type === 'chem',
      x: p.tx,
      y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.4,
      z: p.tz,
      radius: fxRadius,
      big: isHeavyArtillery,
      shake: fxShake,
      life: isExplosion ? 0.5 : 0.25,
      maxLife: isExplosion ? 0.5 : 0.25,
    });
    if (p.type === 'chem' || p.type === 'flame') {
      this._emitAudioEvent({ kind: p.type === 'chem' ? 'chem_splash' : 'flame_burst', wx: p.tx, wz: p.tz });
    }
    if (isExplosion) {
      this.pushAudioEvent('explosion', {
        x: p.tx,
        z: p.tz,
        radius: fxRadius,
        big: isHeavyArtillery,
        team: p.team,
        victimTeam: combatCueTeam(target),
      });
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: fxProfile || 'heavy_armor',
        size: isHeavyArtillery ? 'large' : 'small',
        faction: this._getTeamFactionId(p.team),
        team: p.team,
        victimTeam: combatCueTeam(target),
        wx: p.tx,
        wz: p.tz,
      });
    }
  }),
};
