/**
 * Building updates, power toggling, tactical commander powers, and orbital satellite lanes.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, angleDiff, lerpAngle } from '../../engine/math.js';
import { REPAIR_CONFIG, BUILDINGS, POWERS, YARD_TIERS } from '../config.js';
import { detonateCrystal, CRYSTAL_VOLTAIC, type CrystalSimLike } from '../crystalSim.js';
import type { SimOrbitalSat, Simulation } from '../simulation.js';

export const buildingsAndPowersMethods = {
  toggleBuildingPower(this: Simulation, team: number, buildingId: number): boolean {
    const b = this.buildings.find((item) => item.id === buildingId && item.team === team && item.hp > 0);
    if (!b) return false;
    b.poweredOff = !b.poweredOff;
    this.recalculateEconomy();
    return b.poweredOff;
  },

  castPower(this: Simulation, team: number, powerId: string, wx: number, wz: number): boolean {
    const ts = this.teams[team];
    const def = POWERS[powerId];
    if (!ts || !def) return false;
    if ((ts.powerCooldowns[powerId] || 0) > 0) return false;

    const gx = clamp(Number.isFinite(wx) ? wx : WORLD_SIZE * 0.5, 1.0, WORLD_SIZE - 1.0);
    const gz = clamp(Number.isFinite(wz) ? wz : WORLD_SIZE * 0.5, 1.0, WORLD_SIZE - 1.0);

    if (powerId === 'recon_sweep') {
      const hasRadar = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'radar' && !b.poweredOff
      );
      if (!hasRadar) return false;

      const cd = ts.research.has('upg_sensors') ? (def.reducedCooldown ?? def.cooldown) : def.cooldown;
      const radiusTiles = def.radiusTiles ?? 13;
      const duration = def.duration ?? 12;
      ts.powerCooldowns.recon_sweep = cd;
      const tile = this.map.worldToTile(gx, gz);
      this.reconZones.push({
        team,
        x: gx,
        z: gz,
        tx: tile.tx,
        tz: tile.tz,
        radiusTiles,
        life: duration,
        maxLife: duration,
      });

      this.pushEffect({
        type: 'recon_ring',
        x: gx,
        y: this.map.getHeightAtWorld(gx, gz) + 0.5,
        z: gz,
        radius: radiusTiles * TILE_SIZE,
        life: 1.6,
        maxLife: 1.6,
      });
      this.pushAudioEvent('recon_sweep', { x: gx, z: gz, team });
      this.sleepers?.exposeInRadius?.(gx, gz, radiusTiles * TILE_SIZE, duration, team);
      if (team === 0) this._updateFog();
      return true;
    }

    if (powerId === 'emp_shockwave') {
      const hasEmpTower = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'emptower' && !b.poweredOff
      );
      if (!hasEmpTower) return false;

      const cd = ts.research.has('upg_swarm_ai') ? (def.reducedCooldown ?? def.cooldown) : def.cooldown;
      ts.powerCooldowns.emp_shockwave = cd;
      const radius = def.radius || 10.5;
      const baseDmg = def.damage || 85;
      const empDur = def.empDuration || 5.0;
      const gy = this.map.getHeightAtWorld(gx, gz);

      const launcher =
        this.buildings.find(
          (b) =>
            b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'emptower' && !b.poweredOff
        ) ?? null;

      const killedSwarms = this._interceptProjectilesInRadius(gx, gz, radius + 2.0, team);

      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(team, u.team)) continue;
        const d = Math.hypot(u.x - gx, u.z - gz);
        if (d <= radius + (u.radius || 0.5)) {
          u.empTimer = Math.max(u.empTimer || 0, empDur);
          const falloff = 1.0 - 0.35 * clamp(d / radius, 0, 1);
          const mult = u.flying ? 2.2 : u.category === 'droid' ? 1.5 : 1.0;
          this.damageUnit(u, baseDmg * mult * falloff, launcher);
        }
      }
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || !this.isEnemyTeam(team, b.team)) continue;
        const bRadius = Math.max(b.w, b.h) * 0.8;
        const d = Math.hypot(b.x - gx, b.z - gz);
        if (d <= radius + bRadius) {
          b.empTimer = Math.max(b.empTimer || 0, empDur * 0.8);
          const falloff = 1.0 - 0.35 * clamp(d / (radius + bRadius), 0, 1);
          this.damageBuilding(b, baseDmg * 0.55 * falloff, launcher);
        }
      }

      this.pushEffect({
        type: 'emp_dome',
        blastProfile: 'emp_plasma',
        x: gx,
        y: gy + 0.35,
        z: gz,
        radius,
        shake: 0.45,
        life: 0.9,
        maxLife: 0.9,
      });
      this.lights.push({
        x: gx,
        y: gy + 3.0,
        z: gz,
        r: 0.32,
        g: 0.85,
        b: 1.0,
        intensity: 4.2,
        radius: radius * 1.4,
        life: 0.32,
        maxLife: 0.32,
      });
      if (killedSwarms > 0) {
        this.popups.push({
          text: `EMP INTERCEPT ×${killedSwarms}`,
          x: gx,
          y: gy + 2.6,
          z: gz,
          team,
          color: '#2cf6ff',
          life: 1.3,
          maxLife: 1.3,
        });
      }
      this.pushAudioEvent('emp_shockwave', { x: gx, z: gz, team, big: true });
      this.pushAlert('power', 'EMP SHOCKWAVE DEPLOYED!', gx, gz, team);
      return true;
    }

    if (powerId === 'catalyst_strike') {
      if (ts.lowPower) return false;
      const launcher = this.buildings.find(
        (b) =>
          b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'superweapon' && !b.poweredOff
      );
      if (!launcher) return false;

      const catMult = this.relics?.getTeamBonuses?.(team)?.catalystCooldownMult ?? 1.0;
      ts.powerCooldowns.catalyst_strike = def.cooldown * catMult;
      const radius = def.radius ?? 7.5;
      const baseDmg = def.damage ?? 420;
      const gy = this.map.getHeightAtWorld(gx, gz);

      // Orbital Catalyst beam & light FX
      this.pushEffect({
        type: 'catalyst_beam',
        x: gx,
        y: gy,
        z: gz,
        radius,
        shake: 0.95,
        life: 1.4,
        maxLife: 1.4,
      });
      this.pushEffect({
        type: 'voltaic_burst',
        blastProfile: 'crystal_vitrix',
        x: gx,
        y: gy + 0.5,
        z: gz,
        radius,
        big: true,
        shake: 0.95,
        life: 0.9,
        maxLife: 0.9,
      });
      this.lights.push({
        x: gx,
        y: gy + 4.0,
        z: gz,
        r: 0.3,
        g: 0.98,
        b: 1.0,
        intensity: 5.0,
        radius: 18.0,
        life: 0.35,
        maxLife: 0.35,
      });
      this.pushAudioEvent('catalyst_strike', { x: gx, z: gz, team });
      this.pushAlert('power', 'CATALYST STRIKE INBOUND!', gx, gz, team);
      this.createCrater(gx, gz, 6.0, 1.55);
      this._damageNearbyProps(gx, gz, radius + 1.5, baseDmg * 1.15, launcher);
      this._damageGroundTrafficInRadius(gx, gz, radius + 2.0, baseDmg);
      this._alertCivilians(gx, gz, 26);

      // 420 AoE damage (r = 7.5) to enemy units & buildings
      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(team, u.team)) continue;
        const d = Math.hypot(u.x - gx, u.z - gz);
        if (d <= radius + (u.radius || 0.5)) {
          const falloff = 1.0 - 0.35 * clamp(d / radius, 0, 1);
          this.damageUnit(u, baseDmg * falloff, launcher);
        }
      }
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || !this.isEnemyTeam(team, b.team)) continue;
        const bRadius = Math.max(b.w, b.h) * 0.8;
        const d = Math.hypot(b.x - gx, b.z - gz);
        if (d <= radius + bRadius) {
          const falloff = 1.0 - 0.35 * clamp(d / (radius + bRadius), 0, 1);
          this.damageBuilding(b, baseDmg * falloff, launcher);
        }
      }

      // Detonate existing Voltaic crystals inside strike radius
      const center = this.map.worldToTile(gx, gz);
      const rTiles = Math.ceil(radius / TILE_SIZE);
      for (let dz = -rTiles; dz <= rTiles; dz++) {
        for (let dx = -rTiles; dx <= rTiles; dx++) {
          const cx = center.tx + dx;
          const cz = center.tz + dz;
          if (!this.map.inBounds(cx, cz)) continue;
          const w = this.map.tileToWorld(cx, cz);
          if (Math.hypot(w.x - gx, w.z - gz) > radius) continue;
          const idx = cz * MAP_SIZE + cx;
          if (this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && this.crystalSim.amount[idx] > 0) {
            const detCount = detonateCrystal(cx, cz, 1.25, this as unknown as CrystalSimLike);
            if (detCount > 0) {
              this.createCrater(w.x, w.z, 3.6, 0.52);
              this._damageNearbyProps(w.x, w.z, 5.2, 65, launcher);
            }
          }
        }
      }

      // Seed fresh volatile Voltaic crystals around impact
      let seeded = 0;
      const obstructGrid = this.crystalObstructGrid || (this.pathfinder ? this.pathfinder.propGrid : null);
      for (let dz = -2; dz <= 2 && seeded < 6; dz++) {
        for (let dx = -2; dx <= 2 && seeded < 6; dx++) {
          const cx = center.tx + dx;
          const cz = center.tz + dz;
          if (!this.crystalSim.canTileGrowCrystal(cx, cz, this.pathfinder.buildingGrid, obstructGrid, true)) continue;
          const idx = cz * MAP_SIZE + cx;
          this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.85);
          if (this.crystalSim.amount[idx] === 0) {
            this.crystalSim.amount[idx] = 28;
            this.crystalSim.variant[idx] = CRYSTAL_VOLTAIC;
            this.crystalSim.rootVariant[idx] = CRYSTAL_VOLTAIC;
            this.crystalSim.growthScale[idx] = 0.4;
            seeded++;
          }
        }
      }
      this.crystalSim.rebuildRenderData();
      return true;
    }

    return false;
  },

  _buildTeamOrbitalLanes(this: Simulation, teamIndex: number): Array<[number, number, number, number]> {
    const spawn = this.map?.spawns?.[teamIndex];
    const cx = WORLD_SIZE * 0.5;
    const cz = WORLD_SIZE * 0.5;
    const sx = spawn ? (spawn.tx + 0.5) * TILE_SIZE : 16;
    const sz = spawn ? (spawn.tz + 0.5) * TILE_SIZE : WORLD_SIZE - 16;
    const vx = cx - sx;
    const vz = cz - sz;
    const len = Math.hypot(vx, vz);
    const dirX = len > 1 ? vx / len : Math.SQRT1_2;
    const dirZ = len > 1 ? vz / len : -Math.SQRT1_2;
    const perpX = -dirZ;
    const perpZ = dirX;
    // Keep endpoints just inside world bounds so FoW visibility & edge sweeps stay exact
    const minB = 4;
    const maxB = WORLD_SIZE - 4;

    const clipLane = (ox: number, oz: number, dx: number, dz: number): [number, number, number, number] => {
      let tMin = -1e6;
      let tMax = 1e6;
      if (Math.abs(dx) > 1e-6) {
        const tx0 = (minB - ox) / dx;
        const tx1 = (maxB - ox) / dx;
        tMin = Math.max(tMin, Math.min(tx0, tx1));
        tMax = Math.min(tMax, Math.max(tx0, tx1));
      } else if (ox < minB || ox > maxB) {
        return [minB, minB, maxB, maxB];
      }
      if (Math.abs(dz) > 1e-6) {
        const tz0 = (minB - oz) / dz;
        const tz1 = (maxB - oz) / dz;
        tMin = Math.max(tMin, Math.min(tz0, tz1));
        tMax = Math.min(tMax, Math.max(tz0, tz1));
      } else if (oz < minB || oz > maxB) {
        return [minB, minB, maxB, maxB];
      }
      if (tMax <= tMin) {
        return [sx, sz, cx + dirX * (WORLD_SIZE * 0.45), cz + dirZ * (WORLD_SIZE * 0.45)];
      }
      return [ox + tMin * dx, oz + tMin * dz, ox + tMax * dx, oz + tMax * dz];
    };

    const rotDir = (deg: number): [number, number] => {
      const rad = (deg * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      return [dirX * c - dirZ * s, dirX * s + dirZ * c];
    };

    const [d1x, d1z] = rotDir(8);
    const [d2x, d2z] = rotDir(-8);
    const [d3x, d3z] = rotDir(-12);
    const [d4x, d4z] = rotDir(12);

    return [
      // Lane 0: passes through team spawn frontier & sweeps edge-to-edge across the entire theater
      clipLane(sx + dirX * 12, sz + dirZ * 12, dirX, dirZ),
      // Lane 1: left-flank full-map sweep with +8 deg orbital precession
      clipLane(cx - perpX * (WORLD_SIZE * 0.24), cz - perpZ * (WORLD_SIZE * 0.24), d1x, d1z),
      // Lane 2: right-flank full-map sweep with -8 deg orbital precession
      clipLane(cx + perpX * (WORLD_SIZE * 0.24), cz + perpZ * (WORLD_SIZE * 0.24), d2x, d2z),
      // Lane 3: far-left outer sector pass with -12 deg precession
      clipLane(cx - perpX * (WORLD_SIZE * 0.4), cz - perpZ * (WORLD_SIZE * 0.4), d3x, d3z),
      // Lane 4: far-right outer sector pass with +12 deg precession
      clipLane(cx + perpX * (WORLD_SIZE * 0.4), cz + perpZ * (WORLD_SIZE * 0.4), d4x, d4z),
    ];
  },

  _createTeamOrbitalSat(this: Simulation, teamIndex: number): SimOrbitalSat {
    const lanes = this._buildTeamOrbitalLanes(teamIndex);
    const lane = lanes[0];
    const initProgress = 0.14;
    return {
      team: teamIndex,
      active: true,
      passIndex: 0,
      progress: initProgress,
      passDuration: 42,
      gapDuration: 6,
      gapTimer: 0,
      radiusTiles: 22,
      lanes,
      startX: lane[0],
      startZ: lane[1],
      endX: lane[2],
      endZ: lane[3],
      x: lerp(lane[0], lane[2], initProgress),
      z: lerp(lane[1], lane[3], initProgress),
    };
  },

  _updateOrbitalSatellite(this: Simulation, dt: number): void {
    const sats = this.orbitalSats;
    if (!sats || sats.length === 0) return;

    for (let t = 0; t < sats.length; t++) {
      const sat = sats[t];
      if (!sat) continue;
      const hasSatLink = this.teams[t]?.research?.has('upg_sat_optics');
      const lanes = sat.lanes && sat.lanes.length > 0 ? sat.lanes : this._buildTeamOrbitalLanes(t);

      if (sat.active) {
        sat.progress += dt / Math.max(4, sat.passDuration || 42);
        if (sat.progress >= 1.0) {
          sat.active = false;
          sat.progress = 0;
          sat.gapTimer = hasSatLink ? 3.0 : sat.gapDuration || 6;
        } else {
          sat.x = lerp(sat.startX, sat.endX, sat.progress);
          sat.z = lerp(sat.startZ, sat.endZ, sat.progress);
        }
      } else {
        sat.gapTimer = Math.max(0, sat.gapTimer - dt);
        if (sat.gapTimer <= 0) {
          sat.passIndex = (sat.passIndex + 1) % lanes.length;
          const lane = lanes[sat.passIndex];
          sat.startX = lane[0];
          sat.startZ = lane[1];
          sat.endX = lane[2];
          sat.endZ = lane[3];
          sat.x = sat.startX;
          sat.z = sat.startZ;
          sat.progress = 0;
          sat.active = true;
        }
      }
    }

    const lt = this.localTeam ?? 0;
    this.orbitalSat = sats[lt] || sats[0] || null;
  },

  _updateBuildings(this: Simulation, dt: number): void {
    const yardCounts = new Int32Array(this.teams.length);
    for (let yi = 0; yi < this.buildings.length; yi++) {
      const yb = this.buildings[yi];
      if (yb && yb.type === 'yard' && yb.hp > 0 && (yb.buildProgress ?? 1.0) >= 1.0 && !yb.poweredOff && !yb.packing) {
        if (yb.team >= 0 && yb.team < yardCounts.length) yardCounts[yb.team]++;
      }
    }

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.hp <= 0) continue;

      const ts = this.teams[b.team];
      b.animPhase += dt;
      b.recoil *= Math.exp(-dt * 12);
      b.unloading = false;

      // Packing Construction Yard -> MCV
      if (b.packing && b.type === 'yard') {
        const pDur = Math.max(0.5, b.packDuration || 3.0);
        b.packProgress = Math.min(1.0, (b.packProgress || 0) + dt / pDur);
        b.buildAnim = clamp(1.0 - b.packProgress * 0.72, 0.28, 1.0);
        if (b.packProgress >= 1.0) {
          const hpRatio = clamp(b.hp / Math.max(1, b.maxHp), 0.1, 1.0);
          const teamId = b.team;
          const oldId = b.id;
          const bx = b.x;
          const by = b.y;
          const bz = b.z;
          this.buildings.splice(i, 1);
          i--;
          this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
          this.recalculateEconomy();
          this._influenceVersion = (this._influenceVersion || 0) + 1;
          if (teamId === (this.localTeam ?? 0)) this._rebuildInfluenceField();

          const mcv = this.spawnUnit(teamId, 'mcv', bx, bz, 0);
          if (mcv) {
            mcv.yardTier = clamp(b.yardTier || 1, 1, 4);
            mcv.hp = Math.max(1, Math.round(mcv.maxHp * hpRatio));
            mcv._prevHp = mcv.hp;
            this._selectionSwaps.push({ team: teamId, oldId, newId: mcv.id });
            this._recordNetEvent({ k: 'selSwap', team: teamId, oldId, newId: mcv.id });
          }
          this.pushEffect({
            type: 'build_slam',
            x: bx,
            y: by + 0.3,
            z: bz,
            radius: 3.2,
            life: 0.45,
            maxLife: 0.45,
          });
          if (teamId === (this.localTeam ?? 0)) {
            this.popups.push({
              text: 'PACKED TO MCV!',
              x: bx,
              y: by + 2.8,
              z: bz,
              team: teamId,
              color: '#3ef7ff',
              life: 1.5,
              maxLife: 1.5,
            });
          }
        }
        continue;
      }

      // On-ground foundation-first construction progress (multiple Yards boost construction up to 2x)
      const curProg = b.buildProgress ?? b.buildAnim ?? 1.0;
      if (curProg < 1.0) {
        const dur = Math.max(0.2, b.buildDuration || 6.0);
        const deployRatio = b._deployHpRatio;
        const hasDeployRatio = deployRatio !== undefined && Number.isFinite(deployRatio);
        const powerMult = b.type === 'yard' && hasDeployRatio ? 1.0 : ts?.lowPower ? 0.55 : 1.0;
        const yardCount = Math.max(1, yardCounts[b.team] || 0);
        const yardSpeedMult = Math.min(2.0, 1.0 + Math.max(0, yardCount - 1) * 0.25);
        let nextProg = Math.min(1.0, curProg + (dt / dur) * powerMult * yardSpeedMult);
        if (nextProg >= 0.9999) nextProg = 1.0;
        const deltaProg = nextProg - curProg;
        b.buildProgress = nextProg;
        b.buildAnim = nextProg;
        const hpCapRatio = hasDeployRatio ? clamp(deployRatio, 0.1, 1.0) : 1.0;
        const targetFinalHp = Math.max(25, Math.round(b.maxHp * hpCapRatio));
        if (deltaProg > 0) {
          b.hp = Math.min(targetFinalHp, b.hp + deltaProg * targetFinalHp * 0.85);
        }

        if (nextProg >= 1.0) {
          b.buildProgress = 1.0;
          b.buildAnim = 1.0;
          b.constructing = false;
          if (hasDeployRatio) {
            b.hp = Math.max(25, Math.round(b.maxHp * clamp(deployRatio, 0.1, 1.0)));
            delete b._deployHpRatio;
          }
          const def = BUILDINGS[b.type];
          if (b.type === 'sleeper') {
            this.sleepers?.registerSleeper?.(b);
          }
          this.pushEffect({
            type: 'build_slam',
            x: b.x,
            y: b.y + 0.2,
            z: b.z,
            radius: Math.max(b.w, b.h) * TILE_SIZE * 0.55,
            life: 0.45,
            maxLife: 0.45,
          });
          this.recalculateEconomy();
          this._influenceVersion = (this._influenceVersion || 0) + 1;
          if (b.team === this.localTeam) this._rebuildInfluenceField();
          this.pushAudioEvent('build_complete', { type: b.type, team: b.team, x: b.x, z: b.z });
          const bFaction = this._getTeamFactionId(b.team);
          this._emitAudioEvent({
            kind: 'build_complete',
            faction: bFaction,
            wx: b.x,
            wz: b.z,
          });
          if (b.team === (this.localTeam ?? 0)) {
            if (b.type === 'superweapon' && !ts?.lowPower && (ts?.powerCooldowns?.catalyst_strike || 0) <= 0) {
              this._prevLocalSuperweaponReady = true;
              this.pushAlertPing('superweapon', b.x, b.z, 'CATALYST STRIKE READY', 'superweapon_ready');
            } else {
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'construction_complete',
                faction: bFaction,
                wx: b.x,
                wz: b.z,
                label: 'CONSTRUCTION COMPLETE',
              });
            }
          }
          if (def?.spawnsHarvester) {
            const dockTile = this.findExitTileNearBuilding(b) || { tx: b.tx, tz: b.tz + b.h };
            const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
            this.spawnUnit(b.team, 'harvester', dockWorld.x, dockWorld.z, b.turretYaw);
          }
          if (def?.spawnsSalvager) {
            const dockTile = this.findExitTileNearBuilding(b) || { tx: b.tx, tz: b.tz + b.h };
            const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
            this.spawnUnit(b.team, 'salvager', dockWorld.x, dockWorld.z, b.turretYaw);
          }
        } else {
          b.constructing = true;
          continue;
        }
      } else if (b.constructing) {
        b.constructing = false;
      }

      // 4-Tier Construction Yard Upgrade progress
      if (b.type === 'yard' && (b.upgradingTier || 0) >= 2 && (b.upgradingTier || 0) <= 4) {
        const nextTier = b.upgradingTier;
        const tierDef = YARD_TIERS[nextTier];
        const dur = Math.max(1.0, tierDef?.time || 20);
        const powerMult = ts?.lowPower ? 0.55 : 1.0;
        const buildSpeedMult =
          (this.getFaction(b.team).buildSpeedMult ?? 1.0) *
          (this.relics?.getTeamBonuses?.(b.team)?.buildSpeedMult ?? 1.0) *
          this._getUnfairAiMult(b.team, 'buildRateMult');
        b.upgradeProgress = Math.min(1.0, (b.upgradeProgress || 0) + (dt / dur) * powerMult * buildSpeedMult);
        if (b.upgradeProgress >= 1.0) {
          b.yardTier = nextTier;
          b.upgradingTier = 0;
          b.upgradeProgress = 0;
          b._upgradePaidCredits = 0;
          b._upgradePaidAlloy = 0;
          this._applyYardTierStats(b, nextTier, { healDelta: true });
          this.recalculateEconomy();
          this.pushEffect({
            type: 'build_slam',
            x: b.x,
            y: b.y + 0.3,
            z: b.z,
            radius: Math.max(b.w, b.h) * TILE_SIZE * 0.65,
            life: 0.55,
            maxLife: 0.55,
          });
          const bFaction = this._getTeamFactionId(b.team);
          this.pushAudioEvent('build_complete', { type: b.type, team: b.team, x: b.x, z: b.z, yardTier: nextTier });
          this._emitAudioEvent({
            kind: 'build_complete',
            faction: bFaction,
            wx: b.x,
            wz: b.z,
          });
          if (b.team === (this.localTeam ?? 0)) {
            this.popups.push({
              text: `${(tierDef?.name || `TIER ${nextTier}`).toUpperCase()} ONLINE (${tierDef?.popCap || 32} POP)!`,
              x: b.x,
              y: b.y + 3.6,
              z: b.z,
              team: b.team,
              color: '#f5c438',
              life: 2.0,
              maxLife: 2.0,
            });
            this.pushAlert(
              'ready',
              `${tierDef?.name || `HQ Tier ${nextTier}`} complete — Pop Cap ${tierDef?.popCap}`,
              b.x,
              b.z,
              b.team
            );
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'construction_complete',
              faction: bFaction,
              wx: b.x,
              wz: b.z,
              label: 'CONSTRUCTION COMPLETE',
            });
          }
        }
      }

      // Passive self-repair on Chitin Ramparts/Maw-Gates (+6 HP/s) & Citadel Tier 3 Walls (+14 HP/s)
      const wallDef = BUILDINGS[b.type];
      if (wallDef?.isWall && b.hp < b.maxHp) {
        const wallFactionId = this._getTeamFactionId(b.team);
        const wallRegenMult = this.relics?.getTeamBonuses?.(b.team)?.vitrixRegenMult ?? 1.0;
        const wallRegenRate = Math.min(
          28.0,
          ((wallFactionId === 'chitin' ? 6.0 : 0) + ((b.wallTier || 1) >= 3 ? 14.0 : 0)) * wallRegenMult
        );
        if (wallRegenRate > 0) {
          b.hp = Math.min(b.maxHp, b.hp + wallRegenRate * dt);
        }
      }

      // Fortress Gate automatic ally pass-through door animation
      if (wallDef?.isGate) {
        let allyNear = false;
        let enemyNear = false;
        for (let ui = 0; ui < this.units.length; ui++) {
          const u = this.units[ui];
          if (!u || u.hp <= 0 || u.flying) continue;
          const d = Math.hypot(u.x - b.x, u.z - b.z);
          if (this.isAllyTeam(b.team, u.team)) {
            if (d <= 4.8) allyNear = true;
          } else if (this.isEnemyTeam(b.team, u.team)) {
            if (d <= 4.2) enemyNear = true;
          }
        }
        const shouldOpen = allyNear && !enemyNear;
        b.gateOpen = clamp((b.gateOpen || 0) + (shouldOpen ? 1 : -1) * dt * 4.5, 0, 1);
      }

      // Regenerate ONLY destroyed drones in Hive Pod / Repair Depot magazines
      if (b.droneMax > 0 && !b.poweredOff && (b.droneRegenRate ?? 0) > 0) {
        const deployed = b.droneDeployed || 0;
        const reserve = b.droneReserve || 0;
        const missing = Math.max(0, b.droneMax - reserve - deployed);
        if (missing > 0) {
          const pwrMult = b.requiresPower && ts.lowPower ? 0.5 : 1.0;
          const maxCap = Math.max(0, b.droneMax - deployed);
          b.droneReserve = Math.min(maxCap, reserve + Math.min(missing, (b.droneRegenRate ?? 0) * pwrMult * dt));
        }
      }

      // Built-in self-repair micro-drones on structures & walls (after 4s out-of-combat delay, costs Alloy)
      if (b.hp < (b._prevHp ?? b.hp)) {
        b.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
        b.selfRepairActive = false;
      }
      b.selfRepairCooldown = Math.max(0, (b.selfRepairCooldown || 0) - dt);

      // Building self-repair (manual wrench toggle, uses credits)
      if (b.repairing && b.hp < b.maxHp) {
        const heal = Math.min(b.maxHp - b.hp, 25 * dt);
        if (ts.credits > 0) {
          const def = BUILDINGS[b.type];
          const repairCost = (heal / b.maxHp) * (def?.cost || 500) * 0.35;
          if (ts.credits >= repairCost) {
            ts.credits -= repairCost;
            b.hp += heal;
          } else {
            b.repairing = false;
          }
        } else {
          b.repairing = false;
        }
      } else if (b.hp >= b.maxHp) {
        b.repairing = false;
      }

      if (b.hp < b.maxHp && b.selfRepairCooldown <= 0) {
        const selfRate = wallDef?.isWall ? REPAIR_CONFIG.wallSelfRate : REPAIR_CONFIG.structureSelfRate;
        const wantHeal = Math.min(b.maxHp - b.hp, selfRate * dt);
        const actualHeal = this._consumeRepairAlloy(b.team, wantHeal, REPAIR_CONFIG.selfAlloyPerHp, dt);
        if (actualHeal > 0) {
          b.hp = Math.min(b.maxHp, b.hp + actualHeal);
          b.selfRepairActive = true;
        } else {
          b.selfRepairActive = false;
        }
      } else {
        b.selfRepairActive = false;
      }
      b._prevHp = b.hp;

      // Repair Depot dispatches autonomous destroyable repair drones across connected base area of influence
      if (b.type === 'repairbay') {
        b.dispatchCooldown = Math.max(0, (b.dispatchCooldown || 0) - dt);
        const online = !b.poweredOff && !ts.lowPower && (b.empTimer || 0) <= 1.5;
        const canFund = (ts.alloy ?? 0) > 0.25;
        if (online && canFund && Math.floor(b.droneReserve || 0) >= 1 && b.dispatchCooldown <= 0) {
          const target = this._findRepairDroneTarget(b, null);
          if (target) {
            const def = BUILDINGS.repairbay;
            const droneHp = def.droneHp || 65;
            const hoverH = def.droneHoverHeight || 2.4;
            b.droneReserve = Math.max(0, (b.droneReserve || 0) - 1);
            b.droneDeployed = (b.droneDeployed || 0) + 1;
            b.dispatchCooldown = 0.18;
            this.repairDrones.push({
              id: this.nextEntityId++,
              kind: 'repair_drone',
              team: b.team,
              depotId: b.id,
              targetId: target.id,
              targetKind: target.kind,
              x: b.x,
              y: b.y + hoverH,
              z: b.z,
              prevX: b.x,
              prevY: b.y + hoverH,
              prevZ: b.z,
              yaw: 0,
              hp: droneHp,
              maxHp: droneHp,
              speed: def.droneSpeed || 18,
              healRate: def.healRate || 26,
              hoverHeight: hoverH,
              radius: 0.45,
              flying: true,
              hitFlash: 0,
              empTimer: 0,
              phase: 'outbound',
              sparkTimer: 0,
              orbitPhase: this.rng.range(0, Math.PI * 2),
              beamActive: false,
              beamX: target.x,
              beamY: target.y + 0.8,
              beamZ: target.z,
            });
          }
        }
      }

      // Defensive structures (Turret, SAM, Hive Pod, EMP Pylon & Prism Obelisk)
      if (b.weapon) {
        if (b.poweredOff || (b.requiresPower && ts.lowPower)) {
          b.charge = Math.max(0, b.charge - dt * 1.5);
          continue;
        }

        const empRate = (b.empTimer || 0) > 0 ? 0.35 : 1.0;
        const obeliskMult = b.type === 'obelisk' && ts.research.has('upg_power_grid') ? 1.2 : 1.0;
        const aiRateMult = ts.research.has('upg_ai_telemetry') ? 1.2 : 1.0;
        const relicDefRate = this.relics?.getTeamBonuses?.(b.team)?.defenseFireRateMult ?? 1.0;
        const effectiveCd = b.weapon.cooldown / (obeliskMult * aiRateMult * relicDefRate);
        b.cooldown = Math.max(0, b.cooldown - dt * ts.powerFactor * empRate);
        if (b.requiresPower) {
          b.charge = clamp(1.0 - b.cooldown / effectiveCd, 0, 1);
        }

        if ((b.empTimer || 0) > 1.5) continue;

        const effRange = this._getEffectiveRange(b.team, b.weapon);
        const target = this._findBestTarget(b.x, b.z, b.team, effRange, b.weapon);

        // Active EMP Pylon also auto-pulses if hostile swarm/missile projectiles or active drone swarms enter range
        let incomingSwarm: (typeof this.activeSwarms)[number] | (typeof this.projectiles)[number] | undefined;
        if (!target && b.weapon.interceptsSwarms && b.cooldown <= 0) {
          incomingSwarm =
            this.activeSwarms.find(
              (s) => s && this.isEnemyTeam(b.team, s.team) && Math.hypot(s.x - b.x, s.z - b.z) <= effRange
            ) ||
            this.projectiles.find(
              (p) =>
                p && this.isEnemyTeam(b.team, p.team) && p.interceptable && Math.hypot(p.x - b.x, p.z - b.z) <= effRange
            );
        }

        if (target) {
          const targetYaw = Math.atan2(target.x - b.x, target.z - b.z);
          b.turretYaw = lerpAngle(b.turretYaw, targetYaw, clamp(6.0 * dt, 0, 1));
          const isOmni = b.weapon.projectile === 'emp_pulse' || b.weapon.projectile === 'swarm';
          if (b.cooldown <= 0 && (isOmni || Math.abs(angleDiff(b.turretYaw, targetYaw)) < 0.45)) {
            this._fireWeapon(b, b.weapon, target);
          }
        } else if (incomingSwarm) {
          const fallbackTarget = {
            id: null as unknown as number,
            kind: 'neutral' as const,
            x: incomingSwarm.x,
            y: incomingSwarm.y,
            z: incomingSwarm.z,
            hp: 1,
          };
          this._fireWeapon(b, b.weapon, fallbackTarget);
        }
      }
    }
  },
};
