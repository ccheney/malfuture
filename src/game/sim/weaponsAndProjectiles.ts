/**
 * Weapon firing, projectile flight/interception, and projectile detonation.
 */

import { TILE_SIZE, MAP_SIZE, clamp } from '../../engine/math.js';
import { VETERANCY } from '../config.js';
import { detonateCrystal, CRYSTAL_VOLTAIC, type CrystalSimLike } from '../crystalSim.js';
import type { WeaponDef } from '../types.js';
import type { SimBuildingState, SimProjectile, SimTarget, SimUnitState, Simulation } from '../simulation.js';

export const weaponsAndProjectilesMethods = {
  _interceptProjectilesInRadius(
    this: Simulation,
    wx: number,
    wz: number,
    radius: number,
    friendlyTeam: number
  ): number {
    let killed = 0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p || !this.isEnemyTeam(friendlyTeam, p.team) || !p.interceptable) continue;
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
        this.damageRepairDrone(d, 120, null);
        killed++;
      }
    }
    for (let i = this.unitRepairDrones.length - 1; i >= 0; i--) {
      const d = this.unitRepairDrones[i];
      if (!d || d.hp <= 0 || !this.isEnemyTeam(friendlyTeam, d.team)) continue;
      if (Math.hypot(d.x - wx, d.z - wz) <= radius + 1.0) {
        this.damageUnitRepairDrone(d, 120, null);
        killed++;
      }
    }
    return killed;
  },

  _fireWeapon(this: Simulation, attacker: SimUnitState | SimBuildingState, weapon: WeaponDef, target: SimTarget): void {
    // Finite drone magazine check BEFORE triggering cooldown or muzzle flash
    if (weapon.projectile === 'swarm') {
      const avail = Math.floor(attacker.droneReserve || 0);
      if (avail < 6) {
        attacker.cooldown = 0.25;
        return;
      }
    }

    const ts = this.teams[attacker.team];
    const relicBonuses = this.relics?.getTeamBonuses?.(attacker.team);
    const stratDir = this.strategy?.getDirectiveBonuses?.(attacker.team);
    const stratDoc = this.strategy?.getDoctrineBonuses?.(attacker.team);
    const stratAdj = attacker.kind === 'building' ? this.strategy?.getAdjacencyBonus?.(attacker) : null;
    const obeliskRateMult =
      attacker.kind === 'building' && attacker.type === 'obelisk' && ts?.research?.has('upg_power_grid') ? 1.2 : 1.0;
    const aiRateMult = ts?.research?.has('upg_ai_telemetry') ? 1.2 : 1.0;
    const relicDefRateMult = attacker.kind === 'building' ? (relicBonuses?.defenseFireRateMult ?? 1.0) : 1.0;
    const stratRateMult = (stratDir?.rofMult ?? 1.0) * (stratAdj?.bastionFireRateMult ?? 1.0);
    attacker.cooldown = weapon.cooldown / (obeliskRateMult * aiRateMult * relicDefRateMult * stratRateMult);
    attacker.recoil = -0.35;
    if (attacker.kind === 'unit') attacker.firingRevealTimer = 2.0;

    const faction = this.getFaction(attacker.team);
    const ammoMult = ts?.research?.has('upg_voltaic_ammo') ? 1.25 : 1.0;
    const vetDmgMult = attacker.kind === 'unit' ? VETERANCY[attacker.vetRank || 0]?.dmgMult || 1.0 : 1.0;
    const hgBonus = this.worldMechanics?.getHighGroundBonus?.(attacker, target);
    const relicDefDmgMult = attacker.kind === 'building' ? (relicBonuses?.defenseDamageMult ?? 1.0) : 1.0;
    const leviAura = attacker.kind === 'unit' ? (this.strategy?.getLeviathanAura?.(attacker)?.damageMult ?? 1.0) : 1.0;
    const blueprintMult = this.strategy?.getBlueprintBuff?.(attacker.team)?.damageMult ?? 1.0;
    const wonderDmgMult =
      attacker.kind === 'unit' ? (this.strategy?.getWonderBonuses?.(attacker.team)?.damageMult ?? 1.0) : 1.0;
    const ambushMult =
      attacker.kind === 'building' && attacker.type === 'sleeper' && (attacker.ambushShotsRemaining || 0) > 0
        ? (weapon.ambushBonusMult ?? 1.5)
        : 1.0;
    if (attacker.kind === 'building' && ambushMult > 1.0) {
      attacker.ambushShotsRemaining = Math.max(0, (attacker.ambushShotsRemaining || 0) - 1);
      (this.sleepers as { markNetDirty?: () => void } | undefined)?.markNetDirty?.();
    }
    const hazAccMult = this.hazards?.getAccuracyMult?.(attacker) ?? 1.0;
    const dmg =
      weapon.damage *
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
      hazAccMult;

    const isFlyingAttacker = attacker.kind === 'unit' && attacker.flying;
    const muzzleDist = attacker.kind === 'building' ? 0.9 : (attacker.radius || 0.5) + 0.5;
    const muzzleY = attacker.y + (attacker.kind === 'building' ? 2.6 : isFlyingAttacker ? 0.2 : 1.1);
    const mx = attacker.x + Math.sin(attacker.turretYaw) * muzzleDist;
    const mz = attacker.z + Math.cos(attacker.turretYaw) * muzzleDist;

    this.pushEffect({
      type: 'muzzle',
      x: mx,
      y: muzzleY,
      z: mz,
      yaw: attacker.turretYaw,
      projectile: weapon.projectile,
      life: 0.12,
      maxLife: 0.12,
    });
    if (weapon.projectile !== 'swarm') {
      this._emitAudioEvent({
        kind: 'weapon',
        weaponType: weapon.projectile,
        faction: this._getTeamFactionId(attacker.team),
        wx: mx,
        wz: mz,
      });
    }

    // Aegis EMP Pylon microwave dome: intercepts hostile swarms/missiles & EMP-stuns machines in radius
    if (weapon.projectile === 'emp_pulse') {
      const pulseR = this._getEffectiveRange(attacker.team, weapon);
      const gy = this.map.getHeightAtWorld(attacker.x, attacker.z);
      const killed = this._interceptProjectilesInRadius(attacker.x, attacker.z, pulseR, attacker.team);

      if (this._unitGridBuiltTick !== this.tick && this.units.length > 0) {
        this._rebuildUnitSpatialGrid();
      }
      const invCell = 1.0 / this._unitGridCellSize;
      const dim = this._unitGridDim;
      const maxC = dim - 1;
      const searchR = pulseR + 2.5;
      const minCx = clamp(Math.floor((attacker.x - searchR) * invCell), 0, maxC);
      const maxCx = clamp(Math.floor((attacker.x + searchR) * invCell), 0, maxC);
      const minCz = clamp(Math.floor((attacker.z - searchR) * invCell), 0, maxC);
      const maxCz = clamp(Math.floor((attacker.z + searchR) * invCell), 0, maxC);
      const allCells = this._unitGridCells;
      const matched = this._aoeUnitsBuf;
      matched.length = 0;
      for (let cz = minCz; cz <= maxCz; cz++) {
        const rowOff = cz * dim;
        for (let cx = minCx; cx <= maxCx; cx++) {
          const cell = allCells[rowOff + cx];
          for (let i = 0; i < cell.length; i++) {
            const u = cell[i];
            if (!u || u.hp <= 0 || !this.isEnemyTeam(attacker.team, u.team)) continue;
            const lim = pulseR + (u.radius || 0.5);
            const dx = u.x - attacker.x;
            const dz = u.z - attacker.z;
            if (dx * dx + dz * dz <= lim * lim) matched.push(u);
          }
        }
      }
      if (matched.length > 1) matched.sort((a, b) => (b._simIdx ?? 0) - (a._simIdx ?? 0));
      for (let i = 0; i < matched.length; i++) {
        const u = matched[i];
        u.empTimer = Math.max(u.empTimer || 0, weapon.empDuration || 3.5);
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
          text: `SWARM DOWN ×${killed}`,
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
      this._applyWeaponDamage(target, dmg, weapon, attacker);
      const railChain = this.relics?.getChainTarget?.(attacker, target);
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
        this._applyWeaponDamage(railChain, dmg * 0.65, weapon, attacker);
      }
      this.createCrater(target.x, target.z, 2.0, 0.45);
      this._damageNearbyProps(target.x, target.z, Math.max(1.8, weapon.splash || 1.4), dmg * 0.75, attacker);
      if (weapon.splash > 0) {
        this._applySplash(target.x, target.z, weapon.splash, dmg * 0.55, attacker, target.id, weapon);
        const tile = this.map.worldToTile(target.x, target.z);
        const rTiles = Math.ceil(weapon.splash / TILE_SIZE);
        for (let dz = -rTiles; dz <= rTiles; dz++) {
          for (let dx = -rTiles; dx <= rTiles; dx++) {
            const cx = tile.tx + dx;
            const cz = tile.tz + dz;
            if (!this.map.inBounds(cx, cz)) continue;
            const idx = cz * MAP_SIZE + cx;
            if (this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && this.crystalSim.amount[idx] > 0) {
              const detCount = detonateCrystal(cx, cz, 1.15, this as unknown as CrystalSimLike);
              if (detCount > 0) {
                const cw = this.map.tileToWorld(cx, cz);
                this.createCrater(cw.x, cw.z, 3.6, 0.52);
                this._damageNearbyProps(cw.x, cw.z, 5.2, 65, attacker);
              }
            }
          }
        }
      }
      this.pushAudioEvent('rail', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    if (weapon.projectile === 'prism') {
      const ty = target.y + 1.0;
      const prismBeam = {
        kind: 'prism',
        x0: mx,
        y0: muzzleY + 1.1,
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
      this._applyWeaponDamage(target, dmg, weapon, attacker);
      const prismChain = this.relics?.getChainTarget?.(attacker, target);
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
        this._applyWeaponDamage(prismChain, dmg * 0.65, weapon, attacker);
      }
      this._damageNearbyProps(target.x, target.z, Math.max(1.6, weapon.splash || 1.0), dmg * 0.7, attacker);
      if (weapon.splash > 0) {
        this._applySplash(target.x, target.z, weapon.splash, dmg * 0.5, attacker, target.id, weapon);
      }
      this.pushAudioEvent('prism', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    // Returning Autonomous Micro-Drone Swarm Sortie (outbound -> attacking -> returning -> redock)
    if (weapon.projectile === 'swarm') {
      const hasSwarmUpgrade = Boolean(ts?.research?.has('upg_swarm_ai'));
      const baseSortie = attacker.droneSortieSize || (attacker.kind === 'building' ? 18 : 24);
      const desiredCount = baseSortie + (hasSwarmUpgrade ? 6 : 0);
      const count = Math.min(desiredCount, Math.floor(attacker.droneReserve || 0));
      if (count < 6) {
        attacker.cooldown = 0.25;
        return;
      }
      attacker.droneReserve = Math.max(0, (attacker.droneReserve || 0) - count);
      attacker.droneDeployed = (attacker.droneDeployed || 0) + count;

      const swarmSpeed = (weapon.speed || 20) * (hasSwarmUpgrade ? 1.3 : 1.0);
      const swarmSplash = (weapon.splash || 1.25) * (hasSwarmUpgrade ? 1.3 : 1.0);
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
        bonusVsDroid: weapon.bonusVsDroid || 1.0,
        bonusVsBuilding: weapon.bonusVsBuilding || 1.0,
      });

      this.pushAudioEvent('swarm', { x: mx, z: mz, team: attacker.team });
      this._emitAudioEvent({
        kind: 'drone_launch',
        faction: this._getTeamFactionId(attacker.team),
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

    this.projectiles.push({
      type: weapon.projectile,
      projectile: weapon.projectile,
      attackerType: attacker.type,
      team: attacker.team,
      attackerId: attacker.id,
      fromPurge: attacker.kind === 'unit' && attacker.type === 'purge',
      interceptable: weapon.projectile === 'missile',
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
      speed: weapon.speed || 25,
      progress: 0,
      duration: Math.max(0.05, travelTime),
      damage: dmg,
      splash:
        (weapon.splash || 0) +
        (weapon.splash > 0 &&
        (weapon.projectile === 'mortar' || weapon.projectile === 'shell' || attacker.type === 'siege')
          ? (relicBonuses?.siegeSplashBonus ?? 0)
          : 0),
      empDuration: weapon.empDuration || 0,
      canHitAir: !!weapon.canHitAir,
      bonusVsAir: weapon.bonusVsAir || 1.0,
      bonusVsVehicle: weapon.bonusVsVehicle || 1.0,
      bonusVsDroid: weapon.bonusVsDroid || 1.0,
      bonusVsBuilding: weapon.bonusVsBuilding || 1.0,
    });
  },

  _updateProjectiles(this: Simulation, dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p) continue;
      if (p.type !== 'mortar' && p.targetId) {
        const tgt = this.findEntityById(p.targetId);
        if (tgt && tgt.hp > 0) {
          p.tx = tgt.x;
          p.ty = tgt.y + (tgt.flying ? 0.1 : 0.6);
          p.tz = tgt.z;
        }
      }

      p.progress += dt / p.duration;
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
          p.type === 'mortar'
            ? Math.sin(t * Math.PI) * 5.5
            : p.type === 'shell'
              ? Math.sin(t * Math.PI) * 0.7
              : p.type === 'missile'
                ? Math.sin(t * Math.PI) * 0.55
                : 0;
        p.y = p.startY + (p.ty - p.startY) * t + arc;
      }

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

  _detonateProjectile(this: Simulation, p: SimProjectile): void {
    const attacker = this.findEntityById(p.attackerId);
    const target = this.findEntityById(p.targetId);

    if (p.targetPropId != null) {
      const prop = this._propById.get(p.targetPropId);
      if (prop && prop.state === 'intact') {
        const mult = p.bonusVsBuilding || 1.0;
        this.damageProp(prop, p.damage * mult, attacker);
      }
    }

    if (target && target.hp > 0) {
      const d = Math.hypot(target.x - p.tx, target.z - p.tz);
      if (d <= 2.2) {
        this._applyWeaponDamage(target, p.damage, p, attacker);
        if (p.empDuration > 0 && target.kind === 'unit') {
          target.empTimer = Math.max(target.empTimer || 0, p.empDuration);
        }
      }
    }

    if (p.type === 'emp') {
      const empR = Math.max(2.6, p.splash || 3.2);
      const empDur = p.empDuration || 3.0;
      this._interceptProjectilesInRadius(p.tx, p.tz, empR + 1.5, p.team);
      if (this._unitGridBuiltTick !== this.tick && this.units.length > 0) {
        this._rebuildUnitSpatialGrid();
      }
      const invCell = 1.0 / this._unitGridCellSize;
      const dim = this._unitGridDim;
      const maxC = dim - 1;
      const searchR = empR + 2.5;
      const uMinCx = clamp(Math.floor((p.tx - searchR) * invCell), 0, maxC);
      const uMaxCx = clamp(Math.floor((p.tx + searchR) * invCell), 0, maxC);
      const uMinCz = clamp(Math.floor((p.tz - searchR) * invCell), 0, maxC);
      const uMaxCz = clamp(Math.floor((p.tz + searchR) * invCell), 0, maxC);
      const allCells = this._unitGridCells;
      for (let cz = uMinCz; cz <= uMaxCz; cz++) {
        const rowOff = cz * dim;
        for (let cx = uMinCx; cx <= uMaxCx; cx++) {
          const cell = allCells[rowOff + cx];
          for (let i = 0; i < cell.length; i++) {
            const u = cell[i];
            if (!u || u.hp <= 0 || !this.isEnemyTeam(p.team, u.team)) continue;
            const lim = empR + (u.radius || 0.5);
            const dx = u.x - p.tx;
            const dz = u.z - p.tz;
            if (dx * dx + dz * dz <= lim * lim) {
              u.empTimer = Math.max(u.empTimer || 0, empDur);
            }
          }
        }
      }
      this._ensureBuildingSpatialGrid();
      const bSearchR = empR + 4.0;
      const bMinCx = clamp(Math.floor((p.tx - bSearchR) * invCell), 0, maxC);
      const bMaxCx = clamp(Math.floor((p.tx + bSearchR) * invCell), 0, maxC);
      const bMinCz = clamp(Math.floor((p.tz - bSearchR) * invCell), 0, maxC);
      const bMaxCz = clamp(Math.floor((p.tz + bSearchR) * invCell), 0, maxC);
      const bCells = this._bldGridCells;
      const visitSeq = ++this._bldVisitSeq;
      for (let cz = bMinCz; cz <= bMaxCz; cz++) {
        const rowOff = cz * dim;
        for (let cx = bMinCx; cx <= bMaxCx; cx++) {
          const cell = bCells[rowOff + cx];
          for (let i = 0; i < cell.length; i++) {
            const b = cell[i];
            if (b._visitSeq === visitSeq) continue;
            b._visitSeq = visitSeq;
            if (b.hp <= 0 || !this.isEnemyTeam(p.team, b.team)) continue;
            const lim = empR + Math.max(b.w, b.h) * 0.6;
            const dx = b.x - p.tx;
            const dz = b.z - p.tz;
            if (dx * dx + dz * dz <= lim * lim) {
              b.empTimer = Math.max(b.empTimer || 0, empDur * 0.7);
            }
          }
        }
      }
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
      this.pushAudioEvent('emp_pulse', { x: p.tx, z: p.tz, team: p.team, big: false });
    }

    // Heavy direct ordnance damages nearby destructible city props & craters ground
    if (p.type === 'mortar') {
      this.createCrater(p.tx, p.tz, 2.6, 0.65);
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.8, p.splash || 3.0), p.damage * 0.55, attacker);
      this._alertCivilians(p.tx, p.tz, 18);
    } else if (p.type === 'shell') {
      this.createCrater(p.tx, p.tz, 1.8, 0.38);
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.5, p.splash || 1.2), p.damage * 0.55, attacker);
    } else if (p.type === 'missile') {
      this.createCrater(p.tx, p.tz, 1.5, 0.38);
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.4, p.splash || 1.2), p.damage * 0.5, attacker);
    } else if (p.type === 'flame') {
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.4, p.splash || 1.2), p.damage * 0.5, attacker);
    }

    if (p.splash > 0) {
      this._applySplash(p.tx, p.tz, p.splash, p.damage * 0.75, attacker, target?.id, p);

      // Heavy explosive shells & mortars detonate Voltaic crystals
      if (p.type === 'shell' || p.type === 'mortar') {
        const tile = this.map.worldToTile(p.tx, p.tz);
        const rTiles = Math.ceil(p.splash / TILE_SIZE);
        for (let dz = -rTiles; dz <= rTiles; dz++) {
          for (let dx = -rTiles; dx <= rTiles; dx++) {
            const cx = tile.tx + dx;
            const cz = tile.tz + dz;
            if (!this.map.inBounds(cx, cz)) continue;
            const idx = cz * MAP_SIZE + cx;
            if (this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && this.crystalSim.amount[idx] > 0) {
              const detCount = detonateCrystal(
                cx,
                cz,
                p.type === 'mortar' ? 1.25 : 1.0,
                this as unknown as CrystalSimLike
              );
              if (detCount > 0) {
                const cw = this.map.tileToWorld(cx, cz);
                this.createCrater(cw.x, cw.z, 3.6, 0.52);
                this._damageNearbyProps(cw.x, cw.z, 5.2, 65, attacker);
                this._alertCivilians(cw.x, cw.z, 18);
              }
            }
          }
        }
      }
    }

    if (p.type === 'flame' || p.type === 'mortar') {
      this.hazards?.triggerFlashBoil?.(p.tx, p.tz, Math.max(2.0, p.splash || 2.0));
    }

    // Purge Droid chem splash slightly reduces crystal density without detonating Voltaic
    const attackerIsPurge = attacker && 'type' in attacker && attacker.type === 'purge';
    if (p.type === 'chem' && (p.fromPurge || attackerIsPurge)) {
      const tile = this.map.worldToTile(p.tx, p.tz);
      const rTiles = Math.max(0, Math.floor((p.splash || 0) / TILE_SIZE));
      let changed = false;
      for (let dz = -rTiles; dz <= rTiles; dz++) {
        for (let dx = -rTiles; dx <= rTiles; dx++) {
          const cx = tile.tx + dx;
          const cz = tile.tz + dz;
          if (!this.map.inBounds(cx, cz)) continue;
          const idx = cz * MAP_SIZE + cx;
          const amt = this.crystalSim.amount[idx];
          if (amt > 0) {
            this.crystalSim.amount[idx] = Math.max(0, amt - 4);
            if (this.crystalSim.amount[idx] === 0) {
              this.crystalSim.variant[idx] = 0;
              this.crystalSim.growthScale[idx] = 0;
            }
            changed = true;
          }
        }
      }
      if (changed) this.crystalSim.rebuildRenderData();
    }

    const isExplosion = p.type === 'mortar' || p.type === 'shell' || p.type === 'missile' || p.type === 'swarm';
    const fxRadius = Math.max(0.8, p.splash || 0.8);
    const fxProfile =
      p.type === 'mortar' || p.type === 'shell'
        ? 'heavy_armor'
        : p.type === 'flame'
          ? 'fuel_thermobaric'
          : p.type === 'emp'
            ? 'emp_plasma'
            : p.type === 'missile' || p.type === 'swarm'
              ? 'heavy_armor'
              : undefined;
    const fxShake = p.type === 'mortar' ? 0.42 : p.type === 'shell' ? 0.16 : 0;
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
      toxic: p.type === 'chem',
      x: p.tx,
      y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.4,
      z: p.tz,
      radius: fxRadius,
      big: p.type === 'mortar',
      shake: fxShake,
      life: isExplosion ? 0.5 : 0.25,
      maxLife: isExplosion ? 0.5 : 0.25,
    });
    if (isExplosion) {
      this.pushAudioEvent('explosion', { x: p.tx, z: p.tz, radius: fxRadius, big: p.type === 'mortar' });
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: fxProfile || 'heavy_armor',
        size: p.type === 'mortar' ? 'large' : 'small',
        faction: this._getTeamFactionId(p.team),
        wx: p.tx,
        wz: p.tz,
      });
    }
  },
};
